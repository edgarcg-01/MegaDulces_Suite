import type { Knex } from 'knex';
import type {
  ActoPorRevisar, AutorizoEnPanel, CajaDelPanel, DetalleTicket, DetalleTurno, EstadoTicket, FiltroEstadoTicket, PanelBase,
  PanelResumen, PanelTickets, PanelTurnos, PanelVentas, TicketDelPanel, TurnoDelPanel,
} from '@megadulces/contracts/pos/panel-caja';
import { TICKETS_POR_PAGINA, TURNOS_POR_PAGINA } from '@megadulces/contracts/pos/panel-caja';
import { EXCEPCIONES_CAJA_TOPE } from '@megadulces/contracts/pos/protocolo-caja';
import { COLUMNAS_AUTORIZO, actosDeExcepcion, autorizacionDelActo, nombreDe } from './pos-excepciones';

/**
 * `[PDV.PV]` DM — Punto de venta: lo que pasa en las cajas de la Suite, SÓLO de su libro (`commercial.pos_events`), sin Kepler.
 *
 *  · **Un solo universo de ventas.** El resumen, la lista de tickets y las tres vistas de ventas salen de la misma lectura
 *    ({@link tickets}): un ticket cobrado que después se devolvió no es venta en ninguna.
 *  · **El turno se arma con su libro**, con la misma cuenta que hace la caja (`turno-del-libro.ts`): fondo + cobrado en
 *    efectivo − devuelto en efectivo − retirado. Lo que la caja anotó como esperado en su corte viaja aparte, para poder
 *    decir si no coincide.
 *  · **El corte es ciego:** el turno abierto de quien pregunta no lleva cobrado, devuelto ni esperado. Una encargada que está
 *    cobrando no puede leer aquí cuánto debe contar.
 *  · Simulación y real nunca se suman (`practica`).
 *
 * Los días son de México sobre la hora de la caja (`occurred_at`), inclusivos.
 *
 * ⚠️ Techo: sin sucursal elegida, el periodo se lee recorriendo el libro completo (su índice empieza por sucursal). Con
 * cientos de miles de actos hará falta un índice por fecha.
 */
type Trx = Knex | Knex.Transaction;
type Fila = Record<string, unknown>;

export interface FiltroPanel {
  tenantId: string;
  desde: string;
  hasta: string;
  /** `null` = todas las del alcance; `[]` = ninguna. */
  sucs: string[] | null;
  practica: boolean;
  /** Quien pregunta, como lo guarda el libro. */
  yo: string;
}

const MX = `'America/Mexico_City'`;
const DESDE = `((:desde)::date::timestamp AT TIME ZONE ${MX})`;
const HASTA = `(((:hasta)::date + 1)::timestamp AT TIME ZONE ${MX})`;
/** El tramo de antes: igual de largo y pegado. Si el periodo no ha terminado, llega hasta la misma hora que éste. */
const DIAS = `make_interval(days => (:hasta)::date - (:desde)::date + 1)`;
const ANTES_DESDE = `(((:desde)::date::timestamp - ${DIAS}) AT TIME ZONE ${MX})`;
const ANTES_HASTA = `((least(now(), ${HASTA}) AT TIME ZONE ${MX} - ${DIAS}) AT TIME ZONE ${MX})`;
const EN_ALCANCE = (col: string) => `((:sucs)::text[] IS NULL OR ${col} = ANY((:sucs)::text[]))`;
const PRACTICA = (e: string) => `coalesce((${e}.payload->>'practica')::boolean, false) = :practica`;
const LISTA = (e: string, campo: string) => `CASE WHEN jsonb_typeof(${e}.payload->'${campo}') = 'array' THEN ${e}.payload->'${campo}' ELSE '[]'::jsonb END`;
/** Sin acentos ni mayúsculas, de los dos lados: «mazapan» encuentra MAZAPÁN. Las mayúsculas con acento van aparte: `lower` no las baja en una base con orden C. */
const PLANO = (x: string) => `translate(lower(${x}), 'áéíóúüñÁÉÍÓÚÜÑ', 'aeiouunaeiouun')`;

const r2 = (v: unknown) => Math.round(Number(v ?? 0) * 100) / 100;
const iso = (v: unknown) => new Date(v as string).toISOString();
const txt = (v: unknown) => (v == null || v === '' ? null : String(v));
const deFiltro = (f: FiltroPanel) => ({ t: f.tenantId, desde: f.desde, hasta: f.hasta, sucs: f.sucs, practica: f.practica, yo: f.yo });

/** Los tickets de un tramo: uno por ticket cobrado o cancelado, con en qué terminó. */
const tickets = (desde: string, hasta: string) => `
  SELECT e.tenant_id, e.device_id, e.seq, e.warehouse_code, e.actor, e.occurred_at, e.payload, e.payload->>'ticket_id' AS ticket_id,
         coalesce((e.payload->>'total_con_impuestos')::numeric, 0) AS total,
         CASE WHEN e.kind = 'ticket_cancelado' THEN 'cancelado'
              WHEN EXISTS (SELECT 1 FROM commercial.pos_events d
                            WHERE d.tenant_id = e.tenant_id AND d.device_id = e.device_id AND d.kind = 'ticket_devuelto'
                              AND d.payload->>'ticket_id' = e.payload->>'ticket_id') THEN 'devuelto'
              ELSE 'cobrado' END AS estado
    FROM commercial.pos_events e
   WHERE e.tenant_id = :t AND e.kind IN ('ticket_cerrado', 'ticket_cancelado')
     AND e.occurred_at >= ${desde} AND e.occurred_at < ${hasta}
     AND ${EN_ALCANCE('e.warehouse_code')} AND ${PRACTICA('e')}`;

/** Los turnos cuya apertura (`ab`) cumple `cuales`, con su efectivo. Un turno termina en su corte, en su cierre o donde abre el siguiente. */
const turnos = (cuales: string) => `
  SELECT ab.device_id, ab.seq, ab.warehouse_code, d.label, ab.actor AS cajera, ${nombreDe('ab.actor', 'ab.tenant_id')} AS cajera_nombre,
         ab.occurred_at AS abierto_at, coalesce(fin.occurred_at, sig.occurred_at) AS cerrado_at,
         coalesce(fin.seq, sig.seq) AS fin_seq,
         (fin.seq IS NULL AND sig.seq IS NULL AND ab.actor = :yo) AS propio,
         (coalesce(fin.seq, sig.seq) IS NOT NULL AND fin.kind IS DISTINCT FROM 'corte') AS sin_corte,
         coalesce((ab.payload->>'fondo')::numeric, 0) AS fondo, m.cobrado, m.devuelto, m.retirado, m.tickets,
         coalesce((ab.payload->>'fondo')::numeric, 0) + m.cobrado - m.devuelto - m.retirado AS esperado,
         CASE WHEN fin.kind = 'corte' THEN (fin.payload->>'contado')::numeric END AS contado,
         CASE WHEN fin.kind = 'corte' THEN (fin.payload->>'esperado')::numeric END AS esperado_en_el_corte
    FROM commercial.pos_events ab
    JOIN commercial.pos_devices d ON d.tenant_id = ab.tenant_id AND d.id = ab.device_id
    LEFT JOIN LATERAL (
      SELECT n.seq, n.occurred_at FROM commercial.pos_events n
       WHERE n.tenant_id = ab.tenant_id AND n.device_id = ab.device_id AND n.seq > ab.seq AND n.kind = 'turno_abierto'
       ORDER BY n.seq LIMIT 1) sig ON true
    LEFT JOIN LATERAL (
      SELECT c.seq, c.kind, c.occurred_at, c.payload FROM commercial.pos_events c
       WHERE c.tenant_id = ab.tenant_id AND c.device_id = ab.device_id AND c.seq > ab.seq AND (sig.seq IS NULL OR c.seq < sig.seq)
         AND c.kind IN ('corte', 'turno_cerrado')
       ORDER BY c.seq LIMIT 1) fin ON true
    CROSS JOIN LATERAL (
      SELECT count(*) FILTER (WHERE x.kind = 'ticket_cerrado')::int AS tickets,
             coalesce(sum((SELECT sum((p->>'aplicado')::numeric) FROM jsonb_array_elements(${LISTA('x', 'pagos')}) p
                            WHERE p->>'forma' = 'efectivo')) FILTER (WHERE x.kind = 'ticket_cerrado'), 0) AS cobrado,
             coalesce(sum((x.payload->>'efectivo')::numeric) FILTER (WHERE x.kind = 'ticket_devuelto'), 0) AS devuelto,
             coalesce(sum((x.payload->>'monto')::numeric) FILTER (WHERE x.kind = 'retiro'), 0) AS retirado
        FROM commercial.pos_events x
       WHERE x.tenant_id = ab.tenant_id AND x.device_id = ab.device_id AND x.seq > ab.seq
         AND (coalesce(fin.seq, sig.seq) IS NULL OR x.seq < coalesce(fin.seq, sig.seq))
         AND x.kind IN ('ticket_cerrado', 'ticket_devuelto', 'retiro')) m
   WHERE ab.tenant_id = :t AND ab.kind = 'turno_abierto' AND ${EN_ALCANCE('ab.warehouse_code')} AND ${PRACTICA('ab')} AND (${cuales})`;

/** Los que tocaron el periodo: abiertos en él, o abiertos antes y que llegaron a él. */
const DEL_PERIODO = `
  SELECT * FROM (${turnos(`
      (ab.occurred_at >= ${DESDE} AND ab.occurred_at < ${HASTA})
      OR ab.seq = (SELECT max(a.seq) FROM commercial.pos_events a
                    WHERE a.tenant_id = ab.tenant_id AND a.device_id = ab.device_id AND a.kind = 'turno_abierto' AND a.occurred_at < ${DESDE})`)}) q
   WHERE q.cerrado_at IS NULL OR q.cerrado_at >= ${DESDE}`;

function turno(r: Fila): TurnoDelPanel {
  const propio = r['propio'] === true;
  const contado = r['contado'] == null ? null : r2(r['contado']);
  const esperado = r2(r['esperado']);
  return {
    device_id: String(r['device_id']), seq: Number(r['seq']), warehouse_code: String(r['warehouse_code']).trim(), caja: String(r['label']),
    cajera: String(r['cajera']), cajera_nombre: txt(r['cajera_nombre']), propio,
    abierto_at: iso(r['abierto_at']), cerrado_at: r['cerrado_at'] ? iso(r['cerrado_at']) : null,
    fondo: r2(r['fondo']), cobrado: propio ? null : r2(r['cobrado']), devuelto: propio ? null : r2(r['devuelto']), retirado: r2(r['retirado']),
    esperado: propio ? null : esperado, sin_corte: r['sin_corte'] === true,
    contado, diferencia: contado === null ? null : r2(contado - esperado),
    esperado_en_el_corte: r['esperado_en_el_corte'] == null ? null : r2(r['esperado_en_el_corte']),
  };
}

function autorizo(r: Fila): AutorizoEnPanel | null {
  const a = autorizacionDelActo(r);
  return a.autorizacion_comprobada ? { autorizo: a.autorizo ?? null, comprobada: a.autorizacion_comprobada, a_distancia: a.a_distancia === true } : null;
}

/** ¿Simulación? Mientras la central no tenga un solo acto real. */
export async function soloHaySimulacion(trx: Trx, tenantId: string): Promise<boolean> {
  const { rows } = await trx.raw(
    `/* pdv:panel-modo */ SELECT NOT EXISTS (SELECT 1 FROM commercial.pos_events e
      WHERE e.tenant_id = ? AND coalesce((e.payload->>'practica')::boolean, false) = false) AS practica`, [tenantId]);
  return rows[0].practica === true;
}

/** Cuándo llegó a la central lo último de esas sucursales. */
export async function ultimoRecibido(trx: Trx, f: FiltroPanel): Promise<string | null> {
  const { rows } = await trx.raw(
    `/* pdv:panel-edad */ SELECT max(e.received_at) AS u FROM commercial.pos_events e WHERE e.tenant_id = :t AND ${EN_ALCANCE('e.warehouse_code')}`, deFiltro(f));
  return rows[0].u ? iso(rows[0].u) : null;
}

/** Las sucursales del alcance que tienen caja registrada. */
export async function sucursalesConCaja(trx: Trx, tenantId: string, alcance: string[] | null): Promise<string[]> {
  const { rows } = await trx.raw(
    `/* pdv:panel-sucursales */ SELECT DISTINCT btrim(d.warehouse_code) AS s FROM commercial.pos_devices d
      WHERE d.tenant_id = :t AND ((:alcance)::text[] IS NULL OR btrim(d.warehouse_code) = ANY((:alcance)::text[])) ORDER BY 1`, { t: tenantId, alcance });
  return rows.map((s: Fila) => String(s['s']));
}

export async function resumenDelPanel(trx: Trx, f: FiltroPanel): Promise<Omit<PanelResumen, keyof PanelBase>> {
  const b = deFiltro(f);
  const { rows: [v] } = await trx.raw(
    `/* pdv:panel-resumen */ WITH v AS (${tickets(DESDE, HASTA)}), a AS (${tickets(ANTES_DESDE, ANTES_HASTA)})
     SELECT count(*) FILTER (WHERE estado = 'cobrado')::int AS tickets, coalesce(sum(total) FILTER (WHERE estado = 'cobrado'), 0) AS vendido,
            count(*) FILTER (WHERE estado = 'cancelado')::int AS cancelados, coalesce(sum(total) FILTER (WHERE estado = 'cancelado'), 0) AS cancelado,
            count(*) FILTER (WHERE estado = 'devuelto')::int AS devueltos, coalesce(sum(total) FILTER (WHERE estado = 'devuelto'), 0) AS devuelto,
            (SELECT coalesce(sum(a.total), 0) FROM a WHERE a.estado = 'cobrado') AS antes
       FROM v`, b);
  // Las cajas dadas de baja sólo salen si cobraron en el periodo: si no, sus tickets quedarían sin renglón.
  const { rows: cajas } = await trx.raw(
    `/* pdv:panel-cajas */ WITH v AS (SELECT device_id, count(*)::int AS n, sum(total) AS vendido FROM (${tickets(DESDE, HASTA)}) x WHERE estado = 'cobrado' GROUP BY 1),
          u AS (${turnos(`ab.seq = (SELECT max(a.seq) FROM commercial.pos_events a WHERE a.tenant_id = ab.tenant_id AND a.device_id = ab.device_id AND a.kind = 'turno_abierto' AND ${PRACTICA('a')})`)})
     SELECT d.id AS caja_id, btrim(d.warehouse_code) AS suc, d.label AS caja_nombre, coalesce(v.n, 0) AS n, coalesce(v.vendido, 0) AS vendido, u.*
       FROM commercial.pos_devices d LEFT JOIN v ON v.device_id = d.id LEFT JOIN u ON u.device_id = d.id
      WHERE d.tenant_id = :t AND ${EN_ALCANCE('btrim(d.warehouse_code)')} AND (d.retired_at IS NULL OR v.n > 0)
      ORDER BY btrim(d.warehouse_code), d.label, d.id`, b);
  const { rows: delPeriodo } = await trx.raw(`/* pdv:panel-cortes */ ${DEL_PERIODO} ORDER BY cerrado_at DESC NULLS FIRST, device_id, seq`, b);
  const conCorte = (delPeriodo as Fila[]).map(turno).filter((x) => x.contado !== null);
  const difs = conCorte.filter((x) => x.diferencia !== 0);
  const { excepciones, completas } = await actosDeExcepcion(
    trx, f.tenantId, { desde: f.desde, hasta: f.hasta, warehouse_codes: f.sucs }, EXCEPCIONES_CAJA_TOPE, { practica: f.practica });
  return {
    tickets: Number(v.tickets), vendido: r2(v.vendido), vendido_antes: r2(v.antes),
    cancelados: { tickets: Number(v.cancelados), importe: r2(v.cancelado) },
    devueltos: { tickets: Number(v.devueltos), importe: r2(v.devuelto) },
    cajas: cajas.map((r: Fila): CajaDelPanel => {
      const u = r['seq'] == null ? null : turno(r);
      return {
        device_id: String(r['caja_id']), warehouse_code: String(r['suc']), nombre: String(r['caja_nombre']), tickets: Number(r['n']), vendido: r2(r['vendido']),
        turno: u && { seq: u.seq, cajera: u.cajera, cajera_nombre: u.cajera_nombre, abierto_at: u.abierto_at, cerrado_at: u.cerrado_at },
        en_gaveta: u && !u.cerrado_at ? u.esperado : null, propio: u?.propio === true,
      };
    }),
    cortes: {
      total: conCorte.length, con_diferencia: difs.length,
      faltante: r2(difs.reduce((a, x) => a + Math.max(0, -(x.diferencia ?? 0)), 0)), sobrante: r2(difs.reduce((a, x) => a + Math.max(0, x.diferencia ?? 0), 0)),
    },
    actos: excepciones as ActoPorRevisar[], actos_completos: completas, cortes_por_revisar: difs,
  };
}

/** `producto` es el código exacto (así se llega desde «Por producto»); `q` busca en folio, producto y cajera. */
export interface FiltroTickets { q?: string; producto?: string; forma?: string; estado?: FiltroEstadoTicket; hora?: number; offset?: number }

const CON_CAJA = `v.*, d.label, ${nombreDe('v.actor', 'v.tenant_id')} AS cajera_nombre,
            (SELECT count(*)::int FROM jsonb_array_elements(${LISTA('v', 'renglones')}) r WHERE jsonb_typeof(r->'quitado') IS DISTINCT FROM 'object') AS productos,
            ARRAY(SELECT DISTINCT p->>'forma' FROM jsonb_array_elements(${LISTA('v', 'pagos')}) p WHERE p->>'forma' IS NOT NULL ORDER BY 1) AS formas`;

function ticket(r: Fila): TicketDelPanel {
  return {
    device_id: String(r['device_id']), ticket_id: String(r['ticket_id']), folio: String((r['payload'] as Fila)['folio'] ?? ''), at: iso(r['occurred_at']),
    warehouse_code: String(r['warehouse_code']).trim(), caja: String(r['label'] ?? ''), cajera: String(r['actor']), cajera_nombre: txt(r['cajera_nombre']),
    productos: Number(r['productos']), formas: (r['formas'] as string[]) ?? [], total: r2(r['total']), estado: r['estado'] as EstadoTicket,
  };
}

export async function ticketsDelPanel(trx: Trx, f: FiltroPanel, x: FiltroTickets): Promise<Omit<PanelTickets, keyof PanelBase>> {
  const q = (x.q ?? '').trim(), offset = x.offset ?? 0;
  const donde = [
    x.estado === 'no_vendido' ? `v.estado <> 'cobrado'` : x.estado ? 'v.estado = :estado' : '',
    x.forma ? `EXISTS (SELECT 1 FROM jsonb_array_elements(${LISTA('v', 'pagos')}) p WHERE p->>'forma' = :forma)` : '',
    x.producto ? `EXISTS (SELECT 1 FROM jsonb_array_elements(${LISTA('v', 'renglones')}) r WHERE jsonb_typeof(r->'quitado') IS DISTINCT FROM 'object' AND r->>'codigo' = :producto)` : '',
    x.hora === undefined ? '' : `extract(hour FROM v.occurred_at AT TIME ZONE ${MX}) = :hora`,
    q ? `(${PLANO(`v.payload->>'folio'`)} LIKE ${PLANO(':q')} OR ${PLANO('v.actor')} LIKE ${PLANO(':q')}
          OR ${PLANO(`coalesce(${nombreDe('v.actor', 'v.tenant_id')}, '')`)} LIKE ${PLANO(':q')}
          OR EXISTS (SELECT 1 FROM jsonb_array_elements(${LISTA('v', 'renglones')}) r
                      WHERE jsonb_typeof(r->'quitado') IS DISTINCT FROM 'object'
                        AND (r->>'codigo' = :codigo OR ${PLANO(`r->>'nombre'`)} LIKE ${PLANO(':q')})))` : '',
  ].filter(Boolean).join(' AND ') || 'true';
  const b = {
    ...deFiltro(f), estado: x.estado ?? null, forma: x.forma ?? null, hora: x.hora ?? null, producto: x.producto ?? null, codigo: q,
    q: '%' + q.replace(/[\\%_]/g, (c) => '\\' + c) + '%', limite: TICKETS_POR_PAGINA, offset,
  };
  const base = `WITH v AS (SELECT v.* FROM (${tickets(DESDE, HASTA)}) v WHERE ${donde})`;
  const { rows: [n] } = await trx.raw(
    `/* pdv:panel-tickets-total */ ${base} SELECT count(*)::int AS n, coalesce(sum(total) FILTER (WHERE estado = 'cobrado'), 0) AS vendido FROM v`, b);
  const { rows } = await trx.raw(
    `/* pdv:panel-tickets */ ${base} SELECT ${CON_CAJA} FROM v LEFT JOIN commercial.pos_devices d ON d.tenant_id = v.tenant_id AND d.id = v.device_id
      ORDER BY v.occurred_at DESC, v.device_id, v.seq DESC LIMIT :limite OFFSET :offset`, b);
  return { total: Number(n.n), vendido: r2(n.vendido), offset, tickets: rows.map(ticket) };
}

/** Un ticket con todo lo que le pasó, o `null` si no existe, no se ha cobrado o está fuera del alcance. */
export async function detalleDeTicket(trx: Trx, f: Pick<FiltroPanel, 'tenantId' | 'sucs'>, deviceId: string, ticketId: string): Promise<DetalleTicket | null> {
  const { rows } = await trx.raw(
    `/* pdv:panel-ticket */
     SELECT e.tenant_id, e.kind, e.device_id, e.seq, e.warehouse_code, e.actor, e.occurred_at, e.payload, d.label,
            ${nombreDe('e.actor', 'e.tenant_id')} AS cajera_nombre, ${COLUMNAS_AUTORIZO}
       FROM commercial.pos_events e LEFT JOIN commercial.pos_devices d ON d.tenant_id = e.tenant_id AND d.id = e.device_id
      WHERE e.tenant_id = :t AND e.device_id = (:device)::uuid AND e.payload->>'ticket_id' = :ticket AND ${EN_ALCANCE('e.warehouse_code')}
      ORDER BY e.seq`, { t: f.tenantId, sucs: f.sucs, device: deviceId, ticket: ticketId });
  const evs = rows as (Fila & { kind: string; payload: Fila })[];
  const de = (k: string) => evs.filter((e) => e.kind === k);
  const cancelado = de('ticket_cancelado')[0], ev = de('ticket_cerrado')[0] ?? cancelado;
  if (!ev) return null;
  const devuelto = de('ticket_devuelto')[0], fin = devuelto ?? (ev === cancelado ? cancelado : undefined);
  const lista = (k: string) => (Array.isArray(ev.payload[k]) ? (ev.payload[k] as Fila[]) : []);
  const renglones = lista('renglones').filter((r) => !r['quitado']).map((r) => ({
    codigo: String(r['codigo'] ?? ''), nombre: String(r['nombre'] ?? ''), unidad: String(r['unidad'] ?? ''), cantidad: Number(r['cantidad'] ?? 0),
    precio: r2(r['precio_con_impuestos']), importe: r2(r['importe_con_impuestos']),
  }));
  const pagos = lista('pagos').map((p) => ({
    forma: String(p['forma'] ?? ''), recibido: r2(p['recibido']), aplicado: r2(p['aplicado']), cambio: r2(p['cambio']), referencia: txt(p['referencia']),
  }));
  return {
    ...ticket({
      ...ev, ticket_id: ticketId, total: ev.payload['total_con_impuestos'], productos: renglones.length, formas: [...new Set(pagos.map((p) => p.forma))].sort(),
      estado: devuelto ? 'devuelto' : ev === cancelado ? 'cancelado' : 'cobrado',
    }),
    seq: Number(ev['seq']), cliente: txt((ev.payload['cliente'] as Fila | null)?.['nombre']), renglones, pagos,
    cierre: fin ? { at: iso(fin['occurred_at']), motivo: txt(fin.payload['motivo']), ...(autorizo(fin) ?? {}) } : null,
    quitados: de('renglon_quitado').map((e) => {
      const r = (e.payload['renglon'] ?? {}) as Fila, una = e.payload['accion'] === 'bajar';
      return {
        at: iso(e['occurred_at']), nombre: String(r['nombre'] ?? ''), importe: r2(una ? r['precio_con_impuestos'] : r['importe_con_impuestos']), motivo: txt(e.payload['motivo']),
        una_pieza: una, corregido: e.payload['autorizacion'] === 'correccion_inmediata', ...(autorizo(e) ?? {}),
      };
    }),
    copias: de('ticket_impreso').filter((e) => Number(e.payload['copia']) > 0).length, estuvo_en_espera: de('ticket_en_espera').length > 0,
  };
}

export async function turnosDelPanel(trx: Trx, f: FiltroPanel, x: { solo_diferencia?: boolean; offset?: number }): Promise<Omit<PanelTurnos, keyof PanelBase>> {
  const offset = x.offset ?? 0;
  const { rows } = await trx.raw(
    `/* pdv:panel-turnos */ SELECT z.*, count(*) OVER ()::int AS todos FROM (${DEL_PERIODO}) z
      ${x.solo_diferencia ? 'WHERE z.contado IS NOT NULL AND z.contado <> z.esperado' : ''}
      ORDER BY z.abierto_at DESC, z.device_id, z.seq DESC LIMIT :limite OFFSET :offset`, { ...deFiltro(f), limite: TURNOS_POR_PAGINA, offset });
  return { total: rows.length ? Number(rows[0].todos) : 0, offset, turnos: rows.map(turno) };
}

/** El turno en que cayó el acto `seq` de esa caja (el suyo de apertura, o cualquiera de adentro). */
export async function detalleDeTurno(
  trx: Trx, f: Pick<FiltroPanel, 'tenantId' | 'sucs' | 'yo'>, deviceId: string, seq: number,
): Promise<DetalleTurno | null> {
  const b = { t: f.tenantId, sucs: f.sucs, yo: f.yo, device: deviceId, seq };
  const sinModo = turnos(`ab.device_id = (:device)::uuid AND ab.seq = (SELECT max(a.seq) FROM commercial.pos_events a
      WHERE a.tenant_id = :t AND a.device_id = (:device)::uuid AND a.kind = 'turno_abierto' AND a.seq <= :seq)`).replace(`AND ${PRACTICA('ab')}`, '');
  const { rows: [r] } = await trx.raw(`/* pdv:panel-turno */ ${sinModo}`, b);
  if (!r) return null;
  const { rows: actos } = await trx.raw(
    `/* pdv:panel-turno-actos */ SELECT e.kind, e.seq, e.actor, e.occurred_at, e.payload, ${nombreDe('e.actor', 'e.tenant_id')} AS quien, ${COLUMNAS_AUTORIZO}
       FROM commercial.pos_events e
      WHERE e.tenant_id = :t AND e.device_id = (:device)::uuid AND e.seq >= :ini AND ((:fin)::bigint IS NULL OR e.seq <= (:fin)::bigint)
        AND (e.kind IN ('retiro', 'corte') OR e.seq = :ini) ORDER BY e.seq`, { ...b, ini: r.seq, fin: r.fin_seq });
  const evs = actos as (Fila & { kind: string; payload: Fila })[];
  const corte = evs.find((e) => e.kind === 'corte');
  return {
    ...turno(r), tickets: Number(r.tickets), contado_por: corte ? (txt(corte['quien']) ?? String(corte['actor'])) : null,
    apertura: autorizo(evs[0]), corte: corte ? autorizo(corte) : null,
    retiros: evs.filter((e) => e.kind === 'retiro').map((e) => ({
      folio: String(e.payload['folio'] ?? ''), monto: r2(e.payload['monto']), at: iso(e['occurred_at']), ...(autorizo(e) ?? {}),
    })),
  };
}

export async function ventasDelPanel(trx: Trx, f: FiltroPanel): Promise<Omit<PanelVentas, keyof PanelBase>> {
  const b = deFiltro(f), base = `WITH v AS (SELECT * FROM (${tickets(DESDE, HASTA)}) x WHERE estado = 'cobrado')`;
  const { rows: horas } = await trx.raw(
    `/* pdv:panel-por-hora */ ${base} SELECT extract(hour FROM occurred_at AT TIME ZONE ${MX})::int AS hora, count(*)::int AS n, sum(total) AS vendido FROM v GROUP BY 1 ORDER BY 1`, b);
  const { rows: productos } = await trx.raw(
    `/* pdv:panel-por-producto */ ${base} SELECT r->>'codigo' AS codigo, max(r->>'nombre') AS nombre, count(DISTINCT (v.device_id, v.ticket_id))::int AS n,
            sum((r->>'importe_con_impuestos')::numeric) AS vendido
       FROM v, jsonb_array_elements(${LISTA('v', 'renglones')}) r WHERE jsonb_typeof(r->'quitado') IS DISTINCT FROM 'object'
      GROUP BY 1 ORDER BY 4 DESC, 1`, b);
  const { rows: formas } = await trx.raw(
    `/* pdv:panel-por-forma */ ${base} SELECT p->>'forma' AS forma, count(DISTINCT (v.device_id, v.ticket_id))::int AS n, sum((p->>'aplicado')::numeric) AS vendido
       FROM v, jsonb_array_elements(${LISTA('v', 'pagos')}) p GROUP BY 1 ORDER BY 3 DESC, 1`, b);
  return {
    vendido: r2(horas.reduce((a: number, h: Fila) => a + Number(h['vendido']), 0)), tickets: horas.reduce((a: number, h: Fila) => a + Number(h['n']), 0),
    por_hora: horas.map((h: Fila) => ({ hora: Number(h['hora']), tickets: Number(h['n']), vendido: r2(h['vendido']) })),
    por_producto: productos.map((p: Fila) => ({ codigo: String(p['codigo'] ?? ''), nombre: String(p['nombre'] ?? ''), tickets: Number(p['n']), vendido: r2(p['vendido']) })),
    por_forma: formas.map((p: Fila) => ({ forma: String(p['forma'] ?? ''), tickets: Number(p['n']), vendido: r2(p['vendido']) })),
  };
}
