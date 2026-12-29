import { corteDelTicketSql } from './tickets-sin-factura.corte';
import type { ClienteKeplerCrudo, TicketConNombreCrudo } from './tickets-con-nombre';
import type { FilaConversion } from './tickets-sin-factura.pasada';
import type { ReferenciaCruda, RenglonTicketCrudo, TicketSinFacturaCrudo } from './tickets-sin-factura';

/**
 * `[CSU.35b]` **La lectura de los tickets sin factura, en consultas cortas y con la fecha adentro** (tope de 500 ms, Edgar,
 * 2026-12-29). Trae exactamente los mismos crudos que `SQL_TICKETS_SIN_FACTURA`, `SQL_TICKETS_CON_NOMBRE_SIN_FACTURA` y
 * `SQL_FACTURAS_DE_LOS_TICKETS`, que se quedan como testigo: las reglas (`armarTicketsSinFactura`, `armarTicketsConNombre`)
 * no cambian ni saben de dónde vienen.
 *
 * Lo que costaba, medido en `pg-prod` el 2026-12-29 (la 03 tardaba de 4 a 6 s):
 *  · **El corte se resolvía por ticket** (93 % del trabajo). Ahora, una vez por turno de caja y día, con la MISMA regla
 *    (`corteDelTicketSql`, como ya hace la factura global): 24 a 61 turnos por bloque contra 94 a 2,683 tickets.
 *  · **La fecha no llegaba al SQL**: abrir un día leía toda la sucursal. Ahora entra por `ix_kdm1_venta_fecha`.
 *  · **Las facturas se buscaban por su fecha (±5 días)**. Ahora, por el ticket de origen del renglón, con el índice
 *    `ix_ncc1_kdm2_origen_ticket`, sin ventana. ⛔ No se acota por fecha: 85 facturas vivas son anteriores a su ticket
 *    (hasta 205 días), y perder una haría «convertible» un ticket ya facturado.
 *  · **El costo se buscaba renglón por renglón**. Ahora, una vez por producto y sucursal.
 */

/** Corre un SQL con `?` y devuelve sus filas (`knex.raw`, dentro de una transacción del tenant). */
export type Consulta = (sql: string, parametros: readonly unknown[]) => Promise<unknown[]>;

/**
 * La misma `Consulta`, con a lo más `tope` corriendo a la vez; las demás esperan su turno. Con `1` van en fila: es lo que pide
 * una sola transacción. Con más, cada una abre la suya: el tope cuida el pool, que comparte toda la API.
 */
export function aLoMas(tope: number, consulta: Consulta): Consulta {
  let libres = tope;
  const fila: (() => void)[] = [];
  return async (sql, parametros) => {
    if (libres > 0) libres--;
    else await new Promise<void>((sigue) => fila.push(sigue));
    try {
      return await consulta(sql, parametros);
    } finally {
      const sigue = fila.shift();
      if (sigue) sigue();
      else libres++;
    }
  };
}

/** Días del ticket, inclusive. `null` = sin límite de ese lado. */
export interface RangoDeDias { desde: string | null; hasta: string | null }
export const TODOS_LOS_DIAS: RangoDeDias = { desde: null, hasta: null };
/** Los extremos que entiende Postgres cuando el rango no tiene límite: así la fecha siempre entra por el índice. */
const DESDE_SIEMPRE = '1900-01-01';
const HASTA_SIEMPRE = '9999-12-31';
const extremos = (r: RangoDeDias): [string, string] => [r.desde ?? DESDE_SIEMPRE, r.hasta ?? HASTA_SIEMPRE];

/**
 * Los tickets `U-D-10` con saldo en `A`/`N` (el mismo filtro de `sqlTicketsSinFactura`), de CONTADO en `?1` y además los de
 * un cliente con nombre en las sucursales que tienen ese interruptor (`?4`, `[CSU.46]` D3): un solo barrido para los dos.
 */
export const SQL_TICKETS_PENDIENTES = `
SELECT k.sucursal, k.c5, k.c6, k.c80::text AS c80, (k.c5)::integer AS caja, btrim(k.c6) AS folio, to_char(k.c9::date, 'YYYY-MM-DD') AS fecha,
       btrim(k.c43) AS estado, round(k.c16::numeric, 2) AS total, round(k.c42::numeric, 2) AS saldo,
       round(k.c14::numeric, 2) AS iva, round(k.c15::numeric, 2) AS ieps, ARRAY[k.c83, k.c84, k.c85, k.c86, k.c87, k.c88] AS medios,
       CASE WHEN k.c10 = 'CONTADO' THEN NULL ELSE coalesce(btrim(k.c10), '') END AS cliente, btrim(k.c32) AS nombre
  FROM kepler_ods.kdm1 k
 WHERE k.c2 = 'U' AND k.c3 = 'D' AND k.c4 = 10
   AND k.c1 = k.sucursal AND k.sucursal = ANY(?::text[]) AND k.c9::date BETWEEN ?::date AND ?::date
   AND k.c43 IN ('A', 'N') AND k.c42 > 0 AND (k.c10 = 'CONTADO' OR (k.c10 <> 'CONTADO' AND k.sucursal = ANY(?::text[])))
 ORDER BY k.sucursal, k.c9::date, (k.c5)::integer, btrim(k.c6)
`;

/** Los cortes candidatos de cada turno (`n` = posición, desde 1): la regla de `corteDelTicketSql`, una vez por turno y día. */
export const SQL_CORTES_DE_LOS_TURNOS = `
SELECT k.n::integer AS n, (SELECT json_agg(c) FROM (${corteDelTicketSql('kepler_ods')}) c) AS cierres
  FROM (SELECT x.n, x.sucursal, x.sucursal AS c1, x.c5, x.c80, x.c9
          FROM unnest(?::text[], ?::numeric[], ?::text[], ?::date[]) WITH ORDINALITY AS x(sucursal, c5, c80, c9, n)) k
`;

/** Los renglones de cada ticket (`n` = posición, desde 1), por la llave primaria: `[renglón, cantidad, pendiente, importe, producto]`. */
export const SQL_RENGLONES_DE_LOS_TICKETS = `
SELECT x.n::integer AS n, l.renglones
  FROM unnest(?::text[], ?::numeric[], ?::text[]) WITH ORDINALITY AS x(sucursal, c5, c6, n)
 CROSS JOIN LATERAL (
   SELECT json_agg(json_build_array((l.c7)::integer, l.c9, l.c24, round(l.c13::numeric, 2), btrim(l.c8)) ORDER BY l.c7) AS renglones
     FROM kepler_ods.kdm2 l
    WHERE l.sucursal = x.sucursal AND l.c1 = x.sucursal AND l.c2 = 'U' AND l.c3 = 'D' AND l.c4 = 10 AND l.c5 = x.c5 AND l.c6 = x.c6
 ) l
 WHERE l.renglones IS NOT NULL
`;

/** El costo estándar (`kdii.c77`, crudo) de cada producto en la ficha de su sucursal; sin ficha no viene. */
export const SQL_COSTOS_DE_LOS_PRODUCTOS = `
SELECT i.sucursal, i.c1 AS producto, i.c77 AS costo
  FROM unnest(?::text[], ?::text[]) AS x(sucursal, producto)
  JOIN kepler_ods.kdii i ON i.sucursal = x.sucursal AND i.c1 = x.producto
`;

/**
 * Qué factura viva apunta a cada ticket, por el ticket de origen de sus renglones: `g` el renglón que tomó una global
 * (`U-D-6`), `c` el ticket completo de una `U-D-5`/`U-D-12`. Estas dos se buscaban por su encabezado; el renglón dice lo
 * mismo (2026-12-29: 56,490 de 56,490 facturas lo traen, y 0 de 311,235 renglones nombran otro ticket) y tiene índice.
 * `OFFSET 0`: sin él, el planeador aplana la búsqueda y recorre los renglones de la sucursal.
 */
export const SQL_FACTURAS_POR_RENGLON = `
SELECT DISTINCT CASE WHEN r.tipo = 6 THEN 'g' ELSE 'c' END AS por, x.sucursal || '|' || (x.caja)::integer || '|' || btrim(x.folio) AS ticket,
       CASE WHEN r.tipo = 6 THEN r.renglon END AS renglon
  FROM unnest(?::text[], ?::numeric[], ?::text[]) AS x(sucursal, caja, folio)
 CROSS JOIN LATERAL (
   SELECT (l.c4)::integer AS tipo, (l.c23)::integer AS renglon
     FROM kepler_ods.kdm2 l
    WHERE l.sucursal = x.sucursal AND l.c21 = x.caja AND l.c22 = x.folio AND l.c1 = l.sucursal
      AND l.c2 = 'U' AND l.c3 = 'D' AND l.c19 = 'D' AND l.c20 = 10 AND l.c4 IN (5, 6, 12)
      AND EXISTS (SELECT 1 FROM kepler_ods.kdm1 h
                   WHERE h.sucursal = l.sucursal AND h.c1 = l.c1 AND h.c2 = 'U' AND h.c3 = 'D' AND h.c4 = l.c4 AND h.c5 = l.c5 AND h.c6 = l.c6
                     AND coalesce(h.c43, '') <> 'C')
   OFFSET 0
 ) r
`;

/** Las fichas (0, 1 o 2) de cada cliente y las cuentas de su grupo: lo de `SQL_CLIENTE_DEL_TICKET`, una vez por cliente. */
export const SQL_FICHAS_DE_LOS_CLIENTES = `
SELECT x.sucursal, x.cliente,
       (SELECT json_agg(json_build_object('clave', btrim(d.c2), 'nombre', btrim(d.c3), 'rfc', btrim(d.c10), 'grupo', btrim(d.c13),
                                          'cuentas', (SELECT json_agg(btrim(j.c3)) FROM kepler_ods.kduj j
                                                       WHERE j.sucursal = d.sucursal AND btrim(j.c1) = btrim(d.c13) AND btrim(d.c13) <> '')))
          FROM (SELECT * FROM kepler_ods.kdud f WHERE f.sucursal = x.sucursal AND btrim(f.c2) = x.cliente LIMIT 2) d) AS clientes
  FROM unnest(?::text[], ?::text[]) AS x(sucursal, cliente)
`;

interface TicketPendiente extends TicketSinFacturaCrudo { c5: string; c6: string; c80: string | null; cliente: string | null; nombre: string | null }

/** Un valor por llave, en el orden en que aparece: para preguntar una sola vez por turno, producto o cliente. */
function unicos<T>(xs: readonly T[], llave: (x: T) => string): Map<string, T> {
  const m = new Map<string, T>();
  for (const x of xs) { const k = llave(x); if (!m.has(k)) m.set(k, x); }
  return m;
}

export interface TicketsPendientes { contado: TicketSinFacturaCrudo[]; conNombre: TicketConNombreCrudo[]; facturas: ReferenciaCruda[] }

/**
 * Los tickets sin factura de esas sucursales y días, con todo lo que las reglas necesitan. `conNombre` = las sucursales que
 * ven además los tickets de un cliente con nombre. Lo que no depende entre sí se pide a la vez: cuántas corren juntas lo decide
 * la `Consulta` (`aLoMas`).
 */
export async function leerTicketsPendientes(
  consulta: Consulta, sucursales: readonly string[], conNombre: readonly string[], rango: RangoDeDias = TODOS_LOS_DIAS,
): Promise<TicketsPendientes> {
  if (!sucursales.length) return { contado: [], conNombre: [], facturas: [] };
  const ts = await consulta(SQL_TICKETS_PENDIENTES, [[...sucursales], ...extremos(rango), [...conNombre]]) as TicketPendiente[];
  if (!ts.length) return { contado: [], conNombre: [], facturas: [] };

  const llaveTurno = (t: TicketPendiente) => `${t.sucursal}|${t.c5}|${t.c80}|${t.fecha}`;
  const [sucs, cajas, folios] = [ts.map((t) => t.sucursal), ts.map((t) => t.c5), ts.map((t) => t.c6)];

  const leerRenglones = async (): Promise<Map<number, RenglonTicketCrudo[]>> => {
    const crudos = await consulta(SQL_RENGLONES_DE_LOS_TICKETS, [sucs, cajas, folios]) as
      { n: number; renglones: [number, number | string, number | string, number | string, string][] }[];
    const productos = [...unicos(
      crudos.flatMap((x) => x.renglones.map((r) => ({ sucursal: ts[Number(x.n) - 1].sucursal, producto: r[4] }))), (p) => `${p.sucursal}|${p.producto}`,
    ).values()];
    const costos = productos.length
      ? await consulta(SQL_COSTOS_DE_LOS_PRODUCTOS, [productos.map((p) => p.sucursal), productos.map((p) => p.producto)]) as { sucursal: string; producto: string; costo: string | null }[]
      : [];
    const costoDe = new Map(costos.map((c) => [`${c.sucursal}|${c.producto}`, c.costo]));
    return new Map(crudos.map((x) => {
      const { sucursal } = ts[Number(x.n) - 1];
      return [Number(x.n) - 1, x.renglones.map(([r, q, p, i, s]): RenglonTicketCrudo => ({ r, q, p, i, s, k: costoDe.get(`${sucursal}|${s}`) ?? null }))];
    }));
  };
  const leerCortes = async (): Promise<Map<string, TicketSinFacturaCrudo['cierres']>> => {
    const turnos = [...unicos(ts, llaveTurno)];
    const cortes = await consulta(SQL_CORTES_DE_LOS_TURNOS, [
      turnos.map(([, t]) => t.sucursal), turnos.map(([, t]) => t.c5), turnos.map(([, t]) => t.c80), turnos.map(([, t]) => t.fecha),
    ]) as { n: number; cierres: TicketSinFacturaCrudo['cierres'] }[];
    return new Map(cortes.map((c) => [turnos[Number(c.n) - 1][0], c.cierres ?? null]));
  };
  const leerFichas = async (): Promise<Map<string, ClienteKeplerCrudo[] | null>> => {
    const clientes = [...unicos(ts.filter((t) => t.cliente !== null), (t) => `${t.sucursal}|${t.cliente}`).values()];
    const fichas = clientes.length
      ? await consulta(SQL_FICHAS_DE_LOS_CLIENTES, [clientes.map((c) => c.sucursal), clientes.map((c) => c.cliente)]) as { sucursal: string; cliente: string; clientes: ClienteKeplerCrudo[] | null }[]
      : [];
    return new Map(fichas.map((x) => [`${x.sucursal}|${x.cliente}`, x.clientes]));
  };
  const [renglonesDe, cierresDe, facturas, fichasDe] = await Promise.all([
    leerRenglones(), leerCortes(), consulta(SQL_FACTURAS_POR_RENGLON, [sucs, cajas, folios]) as Promise<ReferenciaCruda[]>, leerFichas(),
  ]);

  const r: TicketsPendientes = { contado: [], conNombre: [], facturas };
  ts.forEach((t, i) => {
    const crudo = { ...t, renglones: renglonesDe.get(i) ?? [], cierres: cierresDe.get(llaveTurno(t)) ?? null };
    if (t.cliente === null) r.contado.push(crudo);
    else r.conNombre.push({ ...crudo, cliente: t.cliente, clientes: fichasDe.get(`${t.sucursal}|${t.cliente}`) ?? null });
  });
  return r;
}

// ── La bitácora de un bloque, contada en la base ─────────────────────────────────────────────────────────────────

/**
 * Lo que la bitácora dice de cada día (`?` = tenant, sucursales, desde, hasta), contado en la base. Leer renglón por renglón
 * costaba 881 ms y preguntarle a Kepler por cada factura, 671 ms más, con 29,800 escritas y ~2,300 nuevas por día hábil.
 * Aquí las `UD1201` se leen de una vez por su tramo de folios (llave primaria, serie 1), y sale el dato crudo —hallada,
 * estado, liga—: qué significa lo decide `enKeplerDe`, la misma regla de siempre.
 */
export const SQL_CONTEO_DE_LA_BITACORA = `
WITH b AS MATERIALIZED (
  SELECT w.sucursal, w.caja, w.ticket_folio, to_char(w.ticket_date, 'YYYY-MM-DD') AS ticket_date, w.status,
         CASE WHEN w.status = 'escrito' THEN nullif(w.kepler_folio, '') END AS folio
    FROM finance.ticket_invoice_kepler_writes w
   WHERE w.tenant_id = ?::uuid AND w.sucursal = ANY(?::text[]) AND w.ticket_date BETWEEN ?::date AND ?::date
), tramo AS MATERIALIZED (
  SELECT sucursal, min(folio) AS de, max(folio) AS a FROM b WHERE folio IS NOT NULL GROUP BY sucursal
), k AS MATERIALIZED (
  SELECT f.sucursal, f.c6 AS folio, btrim(coalesce(f.c43, '')) AS estado, btrim(f.c36) = 'D' AND f.c37 = 10 AS de_ticket, f.c38 AS caja, f.c39 AS ticket_folio
    FROM tramo t
    JOIN kepler_ods.kdm1 f ON f.sucursal = t.sucursal AND f.c1 = t.sucursal AND f.c2 = 'U' AND f.c3 = 'D' AND f.c4 = 12 AND f.c5 = 1
     AND f.c6 BETWEEN t.de AND t.a
)
SELECT b.sucursal, b.ticket_date, b.status, max(b.folio) AS kepler_folio, k.folio IS NOT NULL AS hallada, k.estado,
       coalesce(k.de_ticket AND k.caja = b.caja AND k.ticket_folio = b.ticket_folio, false) AS liga, count(*)::integer AS n
  FROM b LEFT JOIN k ON k.sucursal = b.sucursal AND k.folio = b.folio
 GROUP BY b.sucursal, b.ticket_date, b.status, b.folio IS NULL, 5, 6, 7
`;

/** Un grupo de renglones de la bitácora que dicen lo mismo: lo que lee `enKeplerDe`, y cuántos son. */
export type ConteoDeBitacora = Pick<FilaConversion, 'sucursal' | 'ticket_date' | 'status' | 'kepler_folio' | 'kepler_estado' | 'kepler_liga'> & { n: number };

/** El renglón de la bitácora que hace falta para decidir si un ticket sigue «por convertir». */
export type FilaDeTicket = Pick<FilaConversion, 'sucursal' | 'caja' | 'ticket_folio' | 'ticket_date' | 'status' | 'cut_key'>;

/**
 * Los renglones de la bitácora que tocan a los tickets que se van a mostrar (`?` = tenant y sus llaves), más todos los
 * rechazados de los días (`?` = tenant, sucursales, desde, hasta): si su ticket ya no está sin factura, otra lo cubrió.
 */
export const SQL_BITACORA_DE_LOS_TICKETS = `
SELECT w.sucursal, w.caja, w.ticket_folio, to_char(w.ticket_date, 'YYYY-MM-DD') AS ticket_date, w.status, w.cut_key
  FROM unnest(?::text[], ?::integer[], ?::text[]) AS x(sucursal, caja, folio)
  JOIN finance.ticket_invoice_kepler_writes w ON w.tenant_id = ?::uuid AND w.sucursal = x.sucursal AND w.caja = x.caja AND w.ticket_folio = x.folio
UNION
SELECT w.sucursal, w.caja, w.ticket_folio, to_char(w.ticket_date, 'YYYY-MM-DD'), w.status, w.cut_key
  FROM finance.ticket_invoice_kepler_writes w
 WHERE w.tenant_id = ?::uuid AND w.sucursal = ANY(?::text[]) AND w.ticket_date BETWEEN ?::date AND ?::date AND w.status = 'rechazado'
`;

/** Lo que la bitácora dice de cada día. No depende de los tickets: se puede pedir a la vez que ellos. */
export async function contarBitacora(
  consulta: Consulta, tenantId: string, sucursales: readonly string[], rango: RangoDeDias,
): Promise<ConteoDeBitacora[]> {
  const cs = await consulta(SQL_CONTEO_DE_LA_BITACORA, [tenantId, [...sucursales], ...extremos(rango)]) as
    (Pick<FilaConversion, 'sucursal' | 'ticket_date' | 'status' | 'kepler_folio'> & { hallada: boolean; estado: string | null; liga: boolean; n: number })[];
  return cs.map(({ hallada, estado, liga, n, ...c }) => ({
    ...c, n: Number(n), kepler_estado: hallada ? (estado ?? '') : null, kepler_liga: hallada ? liga : null,
  }));
}

export async function leerBitacoraDeLosTickets(
  consulta: Consulta, tenantId: string, sucursales: readonly string[], rango: RangoDeDias,
  tickets: readonly { sucursal: string; caja: number; folio: string }[],
): Promise<FilaDeTicket[]> {
  const fs = await consulta(SQL_BITACORA_DE_LOS_TICKETS, [
    tickets.map((t) => t.sucursal), tickets.map((t) => t.caja), tickets.map((t) => t.folio), tenantId, tenantId, [...sucursales], ...extremos(rango),
  ]) as FilaDeTicket[];
  return fs.map((f) => ({ ...f, caja: Number(f.caja) }));
}
