import { BadRequestException } from '@nestjs/common';
import type { Knex } from 'knex';
import { deBase32, type ActoAutorizable } from '@megadulces/contracts/pos/autorizacion-caja';
import {
  ESCALA_A_DIRECCION_S, MAX_RENGLONES_SOLICITUD, TEXTO_NO_CONTESTA, TEXTO_NO_PIDE, VIGENCIA_SOLICITUD_S, mensajeDeRespuesta, seAutorizaADistancia,
  type ActoADistancia, type ContenidoSolicitud, type ContestarADistancia, type EstadoSolicitud, type MotivoNoContesta, type MotivoNoPide,
  type InterruptorADistancia, type PedirADistancia, type RespuestaContestar, type RespuestaPedir, type SolicitudEnCaja, type SolicitudPorContestar, type SolicitudesDeCaja,
} from '@megadulces/contracts/pos/autorizacion-a-distancia';
import { UUID, firmaBuena, vivas, type PuedeAutorizar } from './pos-autorizaciones';

/**
 * `[PDV.DIS]` DL — La caja pide autorización y contesta, desde su teléfono, el jefe de la zona o Dirección General.
 *
 * Nada se edita: la solicitud se agrega, y su respuesta (o su anulación) se agrega aparte con la solicitud como llave. Dos
 * respuestas a la vez las decide la base, no una lectura previa. Los tiempos los pone el reloj de la base, el mismo para todas las cajas.
 *
 * A quién le toca sale del PUESTO y la zona de la persona (`jefe_zona` en la zona de la sucursal, `direccion`); encima se
 * exige lo mismo que en la caja: la llave `STORE_POS_AUTORIZAR`, la sucursal en su alcance y su teléfono registrado.
 */
export interface QuienDistancia { tenantId: string; userId: string; username: string }
/** Arma quién puede autorizar en cada sucursal: la respuesta depende de la sucursal de cada solicitud. */
export type PuedeEnSucursal = (suc: string) => PuedeAutorizar;

interface Destinatario { id: string; username: string; nombre: string | null; via: 'zona' | 'direccion' }

const MX_HOY = `(clock_timestamp() AT TIME ZONE 'America/Mexico_City')::date`;
const NADIE = '00000000-0000-0000-0000-000000000000';
const nombreDe = (d: { nombre: string | null; username: string }): string => d.nombre ?? d.username;

// ── El interruptor por sucursal ──
export async function prendidaEn(trx: Knex.Transaction, tenantId: string, suc: string): Promise<boolean> {
  const f = (await trx.raw(
    `SELECT enabled FROM commercial.pos_remote_switch WHERE tenant_id = ? AND warehouse_code = ? ORDER BY created_at DESC, id LIMIT 1`, [tenantId, suc])).rows[0];
  return f?.enabled === true;
}

export async function prender(trx: Knex.Transaction, a: { tenantId: string; suc: string; enabled: unknown; motivo: unknown; quien: string }): Promise<void> {
  const motivo = String(a.motivo ?? '').trim();
  if (typeof a.enabled !== 'boolean') throw new BadRequestException('Di si se prende o se apaga.');
  if (motivo.length < 5) throw new BadRequestException('Escribe por qué se prende o se apaga.');
  // Uno a la vez por sucursal: dos cambios a la vez no dejan dos «últimos».
  await trx.raw('SELECT pg_advisory_xact_lock(hashtextextended(?, 0))', [`pos_remote_switch:${a.tenantId}:${a.suc}`]);
  if ((await prendidaEn(trx, a.tenantId, a.suc)) === a.enabled) return;
  await trx('commercial.pos_remote_switch').insert({ tenant_id: a.tenantId, warehouse_code: a.suc, enabled: a.enabled, reason: motivo.slice(0, 500), set_by: a.quien });
}

/** Cómo está cada sucursal, y a quién le llegarían las solicitudes hoy (`pidio` vacío: cualquiera de la sucursal). */
export async function interruptores(trx: Knex.Transaction, tenantId: string, sucursales: string[], puedeEn: PuedeEnSucursal): Promise<InterruptorADistancia[]> {
  const { rows } = await trx.raw(
    `SELECT DISTINCT ON (warehouse_code) warehouse_code, enabled, reason, set_by, created_at FROM commercial.pos_remote_switch
      WHERE tenant_id = ? AND warehouse_code = ANY(?::text[]) ORDER BY warehouse_code, created_at DESC, id`, [tenantId, sucursales]);
  const salida: InterruptorADistancia[] = [];
  for (const suc of sucursales) {
    const f = rows.find((r: { warehouse_code: string }) => r.warehouse_code === suc);
    const son = await destinatarios(trx, tenantId, suc, NADIE, puedeEn(suc));
    const de = (via: Destinatario['via']) => son.filter((d) => d.via === via).map(nombreDe);
    salida.push({
      warehouse_code: suc, enabled: f?.enabled === true, desde: f ? new Date(f.created_at).toISOString() : null, por: f?.set_by ?? null, motivo: f?.reason ?? null,
      zona: de('zona'), direccion: de('direccion'),
    });
  }
  return salida;
}

// ── A quién le toca ──
export async function destinatarios(trx: Knex.Transaction, tenantId: string, suc: string, pidio: string, puede: PuedeAutorizar): Promise<Destinatario[]> {
  const { rows } = await trx.raw(
    `SELECT u.id, u.role_name, upper(btrim(u.username)) AS username, nullif(btrim(u.nombre), '') AS nombre,
            CASE WHEN u.position_code = 'jefe_zona' THEN 'zona' ELSE 'direccion' END AS via
       FROM identity.users u
      WHERE u.tenant_id = ? AND u.activo AND u.deleted_at IS NULL AND u.id <> ?
        AND EXISTS (SELECT 1 FROM commercial.pos_approver_credentials c
                     WHERE c.tenant_id = u.tenant_id AND c.user_id = u.id AND c.kind = 'phone' AND c.revoked_at IS NULL)
        AND (u.position_code = 'direccion'
             OR (u.position_code = 'jefe_zona' AND u.zona_id = (SELECT z.zona_id FROM analytics.v_branch_zone z WHERE z.tenant_id = u.tenant_id AND z.branch_code = ?)))
      ORDER BY via DESC, username`, [tenantId, pidio, suc]);
  const son: Destinatario[] = [];
  for (const r of rows) if (await puede(r.id, r.role_name)) son.push({ id: r.id, username: r.username, nombre: r.nombre, via: r.via });
  return son;
}

/** D2 — El jefe de zona desde el principio; Dirección al minuto, o desde el principio si no hay jefe de zona a quien le llegue. */
export const lesLlego = (son: Destinatario[], edadS: number): Destinatario[] =>
  edadS >= ESCALA_A_DIRECCION_S || !son.some((d) => d.via === 'zona') ? son : son.filter((d) => d.via === 'zona');

// ── La solicitud y en qué va ──
interface Fila {
  id: string; warehouse_code: string; act: ActoADistancia; content: string; asked_by: string; created_at: Date | string; expires_at: Date | string;
  edad_s: number; vence_en_s: number; outcome: 'approved' | 'rejected' | 'cancelled' | null; answered_by: string | null; answered_at: Date | string | null;
  a_username: string | null; a_nombre: string | null; pedidas_hoy: number;
}
const LEE = `
  SELECT r.id, r.warehouse_code, r.act, r.content, r.asked_by, r.created_at, r.expires_at,
         extract(epoch FROM clock_timestamp() - r.created_at)::float8 AS edad_s,
         extract(epoch FROM r.expires_at - clock_timestamp())::float8 AS vence_en_s,
         a.outcome, a.answered_by, a.created_at AS answered_at,
         upper(btrim(u.username)) AS a_username, nullif(btrim(u.nombre), '') AS a_nombre,
         (SELECT count(*)::int FROM commercial.pos_approval_requests o
           WHERE o.tenant_id = r.tenant_id AND o.asked_by = r.asked_by AND o.created_at <= r.created_at
             AND (o.created_at AT TIME ZONE 'America/Mexico_City')::date = (r.created_at AT TIME ZONE 'America/Mexico_City')::date) AS pedidas_hoy
    FROM commercial.pos_approval_requests r
    LEFT JOIN commercial.pos_approval_answers a ON a.tenant_id = r.tenant_id AND a.request_id = r.id
    LEFT JOIN identity.users u ON u.tenant_id = a.tenant_id AND u.id = a.answered_by`;

const lee = async (trx: Knex.Transaction, tenantId: string, id: string): Promise<Fila | undefined> =>
  (await trx.raw(`${LEE} WHERE r.tenant_id = ? AND r.id = ?`, [tenantId, id])).rows[0];

const TERMINO = { approved: 'autorizada', rejected: 'rechazada', cancelled: 'anulada' } as const;
export const estadoDe = (f: Pick<Fila, 'outcome' | 'vence_en_s'>): EstadoSolicitud =>
  f.outcome ? TERMINO[f.outcome] : f.vence_en_s <= 0 ? 'vencida' : 'pendiente';
const contesto = (f: Fila) => (f.outcome === 'approved' || f.outcome === 'rejected' ? { username: String(f.a_username), nombre: f.a_nombre } : null);
const restan = (f: Fila): number => (f.outcome ? 0 : Math.max(0, Math.ceil(f.vence_en_s)));

async function comoLaVeLaCaja(trx: Knex.Transaction, q: QuienDistancia, f: Fila, puedeEn: PuedeEnSucursal): Promise<SolicitudEnCaja> {
  const son = await destinatarios(trx, q.tenantId, f.warehouse_code, f.asked_by, puedeEn(f.warehouse_code));
  return { id: f.id, estado: estadoDe(f), a_quien: lesLlego(son, f.edad_s).map(nombreDe), contesto: contesto(f), vence_en_s: restan(f) };
}

// ── Pedir ──
/** El detalle que manda la caja, revisado: un monto que no es un número no se le enseña a nadie. */
export function revisarDetalle(d: PedirADistancia['detalle'] | undefined): Omit<ContenidoSolicitud, 'v' | 'acto' | 'warehouse_code' | 'caja' | 'cajera' | 'cajera_nombre'> {
  const monto = d?.monto;
  if (typeof monto !== 'number' || !Number.isFinite(monto) || monto < 0 || monto > 9_999_999) throw new BadRequestException('Falta el importe de lo que se pide autorizar.');
  if (d?.renglones != null && !Array.isArray(d.renglones)) throw new BadRequestException('Los renglones no llegaron como lista.');
  const corto = (v: unknown, n: number): string | null => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, n) || null;
  const renglones = (d?.renglones ?? []).map((r) => corto(r, 140)).filter((r): r is string => !!r);
  return {
    monto: Math.round(monto * 100) / 100, motivo: corto(d?.motivo, 120), folio: corto(d?.folio, 40), renglones: renglones.slice(0, MAX_RENGLONES_SOLICITUD),
    de_espera: d?.de_espera === true, renglones_de_mas: Math.max(0, renglones.length - MAX_RENGLONES_SOLICITUD),
  };
}

export async function pedirADistancia(trx: Knex.Transaction, a: QuienDistancia & { p: PedirADistancia; puedeEn: PuedeEnSucursal }): Promise<RespuestaPedir> {
  const { p, tenantId } = a;
  if (!UUID.test(String(p?.id ?? ''))) throw new BadRequestException('Falta el identificador de la solicitud.');
  if (p.device_id && !UUID.test(p.device_id)) throw new BadRequestException('El id de la caja no es un UUID.');
  const no = (motivo: MotivoNoPide): RespuestaPedir => ({ ok: false, motivo, mensaje: TEXTO_NO_PIDE[motivo] });
  if ((p.acto as ActoAutorizable) === 'retiro') return no('acto_presencial');
  if (!seAutorizaADistancia(p.acto)) throw new BadRequestException('Ese acto no se autoriza en la caja.');
  const detalle = revisarDetalle(p.detalle);
  await trx.raw('SELECT pg_advisory_xact_lock(hashtextextended(?, 0))', [`pos_approvals:${tenantId}:${a.userId}`]);

  const ya = await lee(trx, tenantId, p.id);
  if (ya) {
    if (ya.asked_by !== a.userId || ya.act !== p.acto) throw new BadRequestException('Ese identificador ya es de otra solicitud.');
    return { ok: true, ...(await comoLaVeLaCaja(trx, a, ya, a.puedeEn)) };
  }
  if (!(await prendidaEn(trx, tenantId, p.warehouse_code))) return no('apagada');
  if (!(await destinatarios(trx, tenantId, p.warehouse_code, a.userId, a.puedeEn(p.warehouse_code))).length) return no('sin_quien');

  // Una abierta por cajera: pedir otra anula la que quedó sin contestar. Si justo la contestaron, su respuesta se respeta.
  await trx.raw(
    `INSERT INTO commercial.pos_approval_answers (tenant_id, request_id, outcome, answered_by, asked_by, expires_at)
     SELECT r.tenant_id, r.id, 'cancelled', r.asked_by, r.asked_by, r.expires_at FROM commercial.pos_approval_requests r
      WHERE r.tenant_id = ? AND r.asked_by = ? AND r.expires_at > clock_timestamp()
     ON CONFLICT (tenant_id, request_id) DO NOTHING`, [tenantId, a.userId]);

  const caja = p.device_id ? (await trx('commercial.pos_devices').where({ tenant_id: tenantId, id: p.device_id, warehouse_code: p.warehouse_code }).first('label'))?.label ?? null : null;
  const nombre = String((await trx('identity.users').where({ tenant_id: tenantId, id: a.userId }).first('nombre'))?.nombre ?? '').trim() || null;
  const contenido: ContenidoSolicitud = { v: 1, acto: p.acto, warehouse_code: p.warehouse_code, caja, cajera: a.username, cajera_nombre: nombre, ...detalle };
  await trx.raw(
    `INSERT INTO commercial.pos_approval_requests (tenant_id, id, warehouse_code, device_id, act, content, asked_by, created_at, expires_at)
     SELECT ?, ?, ?, ?, ?, ?, ?, h.t, h.t + make_interval(secs => ?) FROM (SELECT clock_timestamp() AS t) h`,
    [tenantId, p.id, p.warehouse_code, p.device_id, p.acto, JSON.stringify(contenido), a.userId, VIGENCIA_SOLICITUD_S]);
  return { ok: true, ...(await comoLaVeLaCaja(trx, a, (await lee(trx, tenantId, p.id)) as Fila, a.puedeEn)) };
}

export interface AvisoPendiente { warehouse_code: string; acto: ActoADistancia; edad_s: number; ids: string[] }
/** A quién le toca saber de esta solicitud en este momento; `null` si ya no espera respuesta. */
export async function aQuienAvisar(trx: Knex.Transaction, tenantId: string, id: string, puedeEn: PuedeEnSucursal): Promise<AvisoPendiente | null> {
  const f = await lee(trx, tenantId, id);
  if (!f || estadoDe(f) !== 'pendiente') return null;
  const son = await destinatarios(trx, tenantId, f.warehouse_code, f.asked_by, puedeEn(f.warehouse_code));
  return { warehouse_code: f.warehouse_code, acto: f.act, edad_s: f.edad_s, ids: lesLlego(son, f.edad_s).map((d) => d.id) };
}

/** En qué va la solicitud, para la caja que la pidió. `null` si no es suya. */
export async function miSolicitud(trx: Knex.Transaction, a: QuienDistancia & { id: string; puedeEn: PuedeEnSucursal }): Promise<SolicitudEnCaja | null> {
  if (!UUID.test(a.id)) return null;
  const f = await lee(trx, a.tenantId, a.id);
  return f?.asked_by === a.userId ? comoLaVeLaCaja(trx, a, f, a.puedeEn) : null;
}

/** La caja ya no la necesita. Si ya la habían contestado, gana la respuesta, y es lo que se devuelve. */
export async function anularSolicitud(trx: Knex.Transaction, a: QuienDistancia & { id: string; puedeEn: PuedeEnSucursal }): Promise<SolicitudEnCaja | null> {
  if (!UUID.test(a.id)) return null;
  await trx.raw(
    `INSERT INTO commercial.pos_approval_answers (tenant_id, request_id, outcome, answered_by, asked_by, expires_at)
     SELECT r.tenant_id, r.id, 'cancelled', r.asked_by, r.asked_by, r.expires_at FROM commercial.pos_approval_requests r
      WHERE r.tenant_id = ? AND r.id = ? AND r.asked_by = ? AND r.expires_at > clock_timestamp()
     ON CONFLICT (tenant_id, request_id) DO NOTHING`, [a.tenantId, a.id, a.userId]);
  return miSolicitud(trx, a);
}

// ── Contestar ──
/** Las de hoy que me tocan: las que esperan respuesta, la más vieja primero, y las que ya se cerraron. */
export async function solicitudesPara(trx: Knex.Transaction, a: QuienDistancia & { puedeEn: PuedeEnSucursal }): Promise<SolicitudesDeCaja> {
  const { rows } = await trx.raw(
    `${LEE} WHERE r.tenant_id = ? AND (r.created_at AT TIME ZONE 'America/Mexico_City')::date = ${MX_HOY} ORDER BY r.created_at`, [a.tenantId]);
  const mias: { f: Fila; p: SolicitudPorContestar }[] = [];
  const porSucursal = new Map<string, Promise<Destinatario[]>>();
  for (const f of rows as Fila[]) {
    const k = f.warehouse_code + '|' + f.asked_by;
    if (!porSucursal.has(k)) porSucursal.set(k, destinatarios(trx, a.tenantId, f.warehouse_code, f.asked_by, a.puedeEn(f.warehouse_code)));
    const son = await (porSucursal.get(k) as Promise<Destinatario[]>);
    // La que yo contesté se ve siempre. Una cerrada que nunca me llegó (la contestó el jefe de zona antes del minuto), no.
    const edad = f.answered_at ? (new Date(f.answered_at).getTime() - new Date(f.created_at).getTime()) / 1000 : f.edad_s;
    if (f.answered_by !== a.userId && !lesLlego(son, edad).some((d) => d.id === a.userId)) continue;
    const c = contesto(f);
    mias.push({ f, p: {
      id: f.id, contenido: f.content, estado: estadoDe(f), pedida_at: new Date(f.created_at).toISOString(), vence_en_s: restan(f), pedidas_hoy: f.pedidas_hoy,
      contesto: c && f.answered_at ? { ...c, at: new Date(f.answered_at).toISOString() } : null,
    } });
  }
  const { rows: de } = await trx.raw(
    `SELECT z.branch_code FROM analytics.v_branch_zone z JOIN identity.users u ON u.tenant_id = z.tenant_id AND u.id = ?
      WHERE z.tenant_id = ? AND (u.position_code = 'direccion' OR (u.position_code = 'jefe_zona' AND u.zona_id = z.zona_id)) ORDER BY z.branch_code`, [a.userId, a.tenantId]);
  const me_llegan_de: string[] = [], leido = new Date().toISOString();
  for (const { branch_code: suc } of de) if (await prendidaEn(trx, a.tenantId, suc)) me_llegan_de.push(suc);
  return {
    me_llegan_de,
    pendientes: mias.filter((m) => m.p.estado === 'pendiente').map((m) => m.p),
    cerradas_hoy: mias.filter((m) => m.p.estado !== 'pendiente').map((m) => m.p).reverse(),
    generated_at: leido, data_as_of: leido,
  };
}

/** ⛔ Como `autorizar`: cuando dice que no, devuelve el motivo; no lanza. */
export async function contestarADistancia(trx: Knex.Transaction, a: QuienDistancia & { id: string; b: ContestarADistancia; puedeEn: PuedeEnSucursal }): Promise<RespuestaContestar> {
  const { tenantId, b } = a;
  if (b?.decision !== 'autorizar' && b?.decision !== 'rechazar') throw new BadRequestException('Di si se autoriza o se rechaza.');
  const outcome = b.decision === 'autorizar' ? 'approved' as const : 'rejected' as const;
  const no = (motivo: MotivoNoContesta, f?: Fila): RespuestaContestar =>
    ({ ok: false, motivo, mensaje: TEXTO_NO_CONTESTA[motivo], ...(f ? { contesto: contesto(f), estado: estadoDe(f) } : {}) });
  const cerrada = (f: Fila): RespuestaContestar =>
    // Tocar dos veces (o reintentar sin red) cuenta una vez y contesta lo mismo.
    f.outcome === outcome && f.answered_by === a.userId ? { ok: true, estado: TERMINO[outcome] } : no(f.outcome ? 'ya_contestada' : 'vencida', f);

  const f = UUID.test(a.id) ? await lee(trx, tenantId, a.id) : undefined;
  if (!f) return no('no_existe');
  if (estadoDe(f) !== 'pendiente') return cerrada(f);
  if (f.asked_by === a.userId) return no('misma_persona');
  const tel = (await vivas(trx, tenantId, `AND c.kind = 'phone' AND c.user_id = ? AND c.key_code = ?`, [a.userId, String(b.key_code ?? '')]))[0];
  if (!tel) return no('sin_telefono');
  const son = await destinatarios(trx, tenantId, f.warehouse_code, f.asked_by, a.puedeEn(f.warehouse_code));
  if (!lesLlego(son, f.edad_s).some((d) => d.id === a.userId)) return no('no_te_toca');
  const firma = deBase32(String(b.firma ?? ''));
  if (!firma || firma.length !== 64 || !firmaBuena(tel.public_key as string, mensajeDeRespuesta(f.id, b.decision, f.content), firma)) return no('firma_mala');

  // Quien decide cuál respuesta llegó primero, y si llegó a tiempo, es este INSERT y no la lectura de arriba.
  const ins = await trx.raw(
    `INSERT INTO commercial.pos_approval_answers (tenant_id, request_id, outcome, answered_by, asked_by, expires_at, credential_id, signature, created_at)
     SELECT r.tenant_id, r.id, ?, ?, r.asked_by, r.expires_at, ?, ?, h.t
       FROM commercial.pos_approval_requests r, (SELECT clock_timestamp() AS t) h
      WHERE r.tenant_id = ? AND r.id = ? AND h.t <= r.expires_at
     ON CONFLICT (tenant_id, request_id) DO NOTHING RETURNING request_id`,
    [outcome, a.userId, tel.id, b.firma, tenantId, f.id]);
  if (!ins.rows.length) return cerrada((await lee(trx, tenantId, f.id)) as Fila);
  if (outcome === 'approved') {
    // Al mismo libro que las del QR y el PIN, con el mismo id: el acto de la caja se coteja igual.
    await trx.raw(
      `INSERT INTO commercial.pos_approvals (tenant_id, id, warehouse_code, device_id, act, method, asked_by, ok, credential_id, approved_by)
       SELECT r.tenant_id, r.id, r.warehouse_code, r.device_id, r.act, 'remote', r.asked_by, true, ?, ?
         FROM commercial.pos_approval_requests r WHERE r.tenant_id = ? AND r.id = ?`, [tel.id, a.userId, tenantId, f.id]);
  }
  return { ok: true, estado: TERMINO[outcome] };
}
