import type { Knex } from 'knex';
import {
  TOPE_REPORTE_A_DISTANCIA, leerContenido, type ActoSinSolicitud, type AutorizacionADistancia, type EnElLibro, type ReporteADistancia, type TelefonoRegistrado,
} from '@megadulces/contracts/pos/autorizacion-a-distancia';
import { estadoDe } from './pos-a-distancia';
import type { FiltroExcepciones } from './pos-excepciones';

/**
 * `[PDV.DIS]` DL — Lo que ve Prevención: cada solicitud a distancia del periodo, quién la pidió, quién contestó, cuánto tardó
 * y si lo que la caja anotó es lo que se autorizó.
 *
 * Son dos libros que se escriben por separado: el de autorizaciones (la central, al contestar) y el de la caja (el equipo, al
 * hacer el acto). El cotejo va en los dos sentidos: la autorizada sin su acto, y el acto que dice venir de una solicitud que
 * nadie autorizó. El acto se busca un día más allá del periodo: la caja puede subirlo pasada la medianoche.
 */
/** Uno para todos los renglones: crear uno en cada fecha tumbó la API (GOTCHAS 107). */
const DIA_MX = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Mexico_City' });
const enPeriodo = (v: string, f: { desde: string; hasta: string }): boolean => { const d = DIA_MX.format(new Date(v)); return d >= f.desde && d <= f.hasta; };

const ACTOS = `
  SELECT e.payload->>'autorizacion_id' AS aut_id, e.warehouse_code, e.actor, e.authorized_by, e.occurred_at, nullif(e.payload->>'folio', '') AS folio,
         CASE e.kind WHEN 'renglon_quitado' THEN e.payload->>'accion' WHEN 'ticket_cancelado' THEN 'cancelar' WHEN 'ticket_devuelto' THEN 'devolver'
                     WHEN 'turno_abierto' THEN 'apertura' ELSE e.kind END AS acto,
         CASE e.kind WHEN 'renglon_quitado' THEN (e.payload->'renglon'->>CASE WHEN e.payload->>'accion' = 'bajar' THEN 'precio_con_impuestos' ELSE 'importe_con_impuestos' END)::numeric
                     WHEN 'turno_abierto' THEN (e.payload->>'fondo')::numeric WHEN 'corte' THEN (e.payload->>'contado')::numeric
                     ELSE (e.payload->>'total_con_impuestos')::numeric END AS importe
    FROM commercial.pos_events e
   WHERE e.tenant_id = ? AND e.payload->>'autorizacion' = 'a_distancia'
     AND (e.occurred_at AT TIME ZONE 'America/Mexico_City')::date BETWEEN ?::date - 1 AND ?::date + 1`;

const iso = (v: unknown): string => new Date(v as string).toISOString();
const num = (v: unknown): number | null => (v == null ? null : Math.round(Number(v) * 100) / 100);
/** Bajar uno de un renglón de una pieza lo quita: la caja lo anota como quitar. */
const mismoActo = (pedido: string, hecho: string): boolean => pedido === hecho || (pedido === 'bajar' && hecho === 'quitar');

interface ActoDelLibro { aut_id: string; warehouse_code: string; actor: string; authorized_by: string | null; occurred_at: string; folio: string | null; acto: string; importe: string | null }

export function enElLibro(s: { acto: string; monto: number; warehouse_code: string; quien: string | null }, actos: ActoDelLibro[]): { que: EnElLibro; importe: number | null } {
  if (!actos.length) return { que: 'sin_acto', importe: null };
  const a = actos[0], importe = num(a.importe);
  if (actos.length > 1) return { que: 'repetida', importe };
  if (!mismoActo(s.acto, a.acto) || a.warehouse_code !== s.warehouse_code || a.authorized_by !== s.quien) return { que: 'otro_acto', importe };
  return { que: importe !== null && Math.abs(importe - s.monto) < 0.005 ? 'igual' : 'otro_importe', importe };
}

export async function reporteADistancia(trx: Knex | Knex.Transaction, tenantId: string, f: FiltroExcepciones): Promise<Omit<ReporteADistancia, 'generated_at'>> {
  const vacio = { desde: f.desde, hasta: f.hasta, solicitudes: [], completas: true, sin_solicitud: [], telefonos: [], data_as_of: null };
  if (f.warehouse_codes && !f.warehouse_codes.length) return vacio;
  const suc = (t: string) => (f.warehouse_codes ? ` AND ${t}.warehouse_code = ANY(?::text[])` : '');
  const params: Knex.RawBinding[] = [tenantId, f.desde, f.hasta, ...(f.warehouse_codes ? [f.warehouse_codes] : [])];

  const { rows } = await trx.raw(
    `/* pdv:a-distancia */
     SELECT r.id, r.warehouse_code, r.content, r.created_at, extract(epoch FROM r.expires_at - clock_timestamp())::float8 AS vence_en_s,
            a.outcome, extract(epoch FROM a.created_at - r.created_at)::float8 AS tardo_s,
            upper(btrim(u.username)) AS a_username, nullif(btrim(u.nombre), '') AS a_nombre
       FROM commercial.pos_approval_requests r
       LEFT JOIN commercial.pos_approval_answers a ON a.tenant_id = r.tenant_id AND a.request_id = r.id
       LEFT JOIN identity.users u ON u.tenant_id = a.tenant_id AND u.id = a.answered_by AND a.outcome <> 'cancelled'
      WHERE r.tenant_id = ? AND (r.created_at AT TIME ZONE 'America/Mexico_City')::date BETWEEN ?::date AND ?::date${suc('r')}
      ORDER BY r.created_at DESC, r.id LIMIT ${TOPE_REPORTE_A_DISTANCIA + 1}`, params);
  const { rows: actos } = (await trx.raw(`${ACTOS}${suc('e')} ORDER BY e.occurred_at DESC, e.event_id`, params)) as { rows: ActoDelLibro[] };

  const solicitudes: AutorizacionADistancia[] = rows.slice(0, TOPE_REPORTE_A_DISTANCIA).flatMap((r: Record<string, unknown>) => {
    const c = leerContenido(String(r['content']));
    if (!c) return [];
    const estado = estadoDe(r as never), quien = (r['a_username'] as string | null) ?? null;
    return [{
      id: String(r['id']), warehouse_code: String(r['warehouse_code']), pedida_at: iso(r['created_at']), acto: c.acto,
      cajera: c.cajera, cajera_nombre: c.cajera_nombre, caja: c.caja, monto: c.monto, motivo: c.motivo, folio: c.folio,
      renglones: c.renglones, renglones_de_mas: c.renglones_de_mas, de_espera: c.de_espera, estado,
      contesto: quien ? { username: quien, nombre: (r['a_nombre'] as string | null) ?? null } : null,
      tardo_s: quien ? Math.round(Number(r['tardo_s'])) : null,
      en_el_libro: estado === 'autorizada'
        ? enElLibro({ acto: c.acto, monto: c.monto, warehouse_code: String(r['warehouse_code']), quien }, actos.filter((a) => a.aut_id === r['id'])) : null,
    }];
  });

  // El acto que dice «a distancia» y no tiene detrás una solicitud autorizada, sea del día que sea.
  const ids = [...new Set(actos.map((a) => a.aut_id).filter(Boolean))];
  const buenas = new Set(ids.length ? (await trx.raw(
    `SELECT request_id::text AS id FROM commercial.pos_approval_answers WHERE tenant_id = ? AND outcome = 'approved' AND request_id::text = ANY(?::text[])`, [tenantId, ids],
  )).rows.map((x: { id: string }) => x.id) : []);
  const sin_solicitud: ActoSinSolicitud[] = actos
    .filter((a) => !buenas.has(a.aut_id) && enPeriodo(a.occurred_at, f))
    .map((a) => ({ warehouse_code: a.warehouse_code, occurred_at: iso(a.occurred_at), acto: a.acto, cajera: a.actor, importe: num(a.importe), folio: a.folio }));

  // Quien tenga la contraseña de otro podría registrar su propio teléfono: por eso cada registro se ve aquí.
  const { rows: tel } = await trx.raw(
    `SELECT upper(btrim(u.username)) AS username, nullif(btrim(u.nombre), '') AS nombre, c.label, c.created_at,
            EXISTS (SELECT 1 FROM commercial.pos_approver_credentials o WHERE o.tenant_id = c.tenant_id AND o.user_id = c.user_id AND o.kind = 'phone' AND o.created_at < c.created_at) AS reemplazo
       FROM commercial.pos_approver_credentials c JOIN identity.users u ON u.tenant_id = c.tenant_id AND u.id = c.user_id
      WHERE c.tenant_id = ? AND c.kind = 'phone' AND (c.created_at AT TIME ZONE 'America/Mexico_City')::date BETWEEN ?::date AND ?::date
      ORDER BY c.created_at DESC, c.id`, [tenantId, f.desde, f.hasta]);
  const telefonos: TelefonoRegistrado[] = tel.map((t: Record<string, unknown>) => ({
    username: String(t['username']), nombre: (t['nombre'] as string | null) ?? null, telefono: String(t['label']), registrado_at: iso(t['created_at']), reemplazo: t['reemplazo'] === true,
  }));
  const { rows: [{ u }] } = await trx.raw(
    `SELECT max(e.received_at) AS u FROM commercial.pos_events e WHERE e.tenant_id = ?${suc('e')}`, [tenantId, ...(f.warehouse_codes ? [f.warehouse_codes] : [])]);
  return { desde: f.desde, hasta: f.hasta, solicitudes, completas: rows.length <= TOPE_REPORTE_A_DISTANCIA, sin_solicitud, telefonos, data_as_of: u ? iso(u) : null };
}
