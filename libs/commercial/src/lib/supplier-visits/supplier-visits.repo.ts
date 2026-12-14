import type { Knex } from 'knex';
import {
  DURACION_VISITA_MIN, LIMITES_VISITA, mensajeVisita,
  type AgendarReunionDto, type ContactoVisita, type CrearOfertaVisitaDto, type EjecutivoProveedor, type HorarioOfrecido, type HorarioVisitas,
  type HuecosVisita, type ListaVisitas, type OfertaVisita, type RangoVisitas, type ReunionGuardada, type TipoReunion,
} from '@megadulces/contracts';
import { ligaWhatsApp } from '@megadulces/contracts/finance/aviso-de-pago';
import { isPlatformAdminRole, permisoEfectivoSql } from '@megadulces/platform-core';
import { areaDelPuesto } from '../supplier-meetings/supplier-meetings.domain';
import { agendar, LLAVE_AGENDAR, relojMx, type Quien } from '../supplier-meetings/supplier-meetings.repo';
import { mismoNombre } from '../supplier-contacts/supplier-contacts.domain';
import { leerEjecutivos, leerKepler, recordarContacto } from '../supplier-contacts/supplier-contacts.repo';
import {
  exigirCancelar, exigirElegir, huecosLibres, porQueFaltanHuecos, situacionOferta, validarHorario, validarNota, validarOferta,
  VisitasError, type Ocupado,
} from './supplier-visits.domain';

/**
 * `[PQ.3.13]` Compras › Proveedores › Citas › Visitas por WhatsApp — el acceso a la base (C2). Cada función recibe la
 * transacción con el tenant ya puesto (`TenantKnexService.run`): la RLS de producción aplica aquí igual que en la prueba
 * `database/tests/test-newdb-pq3-13-visitas-api.js`, que carga ESTE archivo con ts-node y escribe como `app_runtime`.
 *
 * Plan: anexo C §10.25 (DC20, DC21, DC57–DC60). La visita elegida se agenda con el `agendar` de Citas (sus mismas reglas:
 * proveedor del catálogo, gente que ve la agenda, choques), no con un INSERT propio.
 */

const HOURS = 'commercial.supplier_visit_hours';
// `[PQ.3.32.1]` El ejecutivo ya no vive aquí (`commercial.supplier_executives`, retirada): es el papel `ejecutivo` del
// directorio de contactos del proveedor (anexo C §10.27, ADR-056), el mismo que se ve y se corrige en la ficha.
const OFFERS = 'commercial.supplier_visit_offers';
const SLOTS = 'commercial.supplier_visit_offer_slots';
const MEETINGS = 'commercial.supplier_meetings';
const PARTS = 'commercial.supplier_meeting_participants';
const TZ = 'America/Mexico_City';
const ISO = (col: string) => `to_char(${col} AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"')`;
const LOCAL = `(?::date + ?::time) AT TIME ZONE '${TZ}'`;

const sumar = (f: string, n: number): string => {
  const [a, m, d] = f.split('-').map(Number);
  return new Date(Date.UTC(a, m - 1, d + n)).toISOString().slice(0, 10);
};

// ── Quién recibe ───────────────────────────────────────────────────────────────────────────────────────────────────

/** Una persona activa que AGENDA Citas (o un rol de plataforma): la única que puede recibir una visita y tener horario. */
async function persona(trx: Knex.Transaction, tenant: string, userId: string): Promise<{ user_id: string; nombre: string; role_name: string | null }> {
  const f: { id: string; nombre: string | null; role_name: string | null; activo: boolean; deleted_at: string | null; agenda: boolean } | undefined =
    await trx('identity.users as u').where('u.tenant_id', tenant).andWhere('u.id', userId)
      .select('u.id', 'u.nombre', 'u.role_name', 'u.activo', 'u.deleted_at', trx.raw(`${permisoEfectivoSql('u')} AS agenda`, [LLAVE_AGENDAR, LLAVE_AGENDAR]))
      .first();
  if (!f || !f.activo || f.deleted_at) throw new VisitasError('invalida', 'Esa persona ya no está activa en la Suite.');
  if (!f.agenda && !isPlatformAdminRole(f.role_name)) {
    throw new VisitasError('invalida', `${f.nombre ?? 'Esa persona'} no agenda Citas: sólo quien agenda recibe visitas.`);
  }
  return { user_id: String(f.id), nombre: f.nombre ?? '(sin nombre)', role_name: f.role_name };
}

// ── El horario de visitas (DC21) ──────────────────────────────────────────────────────────────────────────────────

/** `GET …/visitas/horario?user_id=` — el horario vigente de una persona y quién lo cambió por última vez. */
export async function leerHorario(trx: Knex.Transaction, tenant: string, userId: string): Promise<HorarioVisitas> {
  const u: { nombre: string | null } | undefined = await trx('identity.users').where({ tenant_id: tenant, id: userId }).first('nombre');
  if (!u) throw new VisitasError('no_encontrada', 'Esa persona no existe.');
  const { rows } = await trx.raw(`
    SELECT h.weekday, to_char(h.start_time, 'HH24:MI') AS start_time, to_char(h.end_time, 'HH24:MI') AS end_time,
           cb.nombre AS creado_por, ${ISO('h.created_at')} AS creado_at
      FROM ${HOURS} h LEFT JOIN identity.users cb ON cb.id::text = h.created_by
     WHERE h.tenant_id = ? AND h.user_id = ? AND h.removed_at IS NULL
     ORDER BY h.weekday, h.start_time`, [tenant, userId]);
  // El último cambio: la última vez que se guardó (alta o baja de rangos).
  const ult = (await trx.raw(`
    SELECT x.quien, ${ISO('x.cuando')} AS cuando FROM (
      SELECT created_by AS quien, created_at AS cuando FROM ${HOURS} WHERE tenant_id = :t AND user_id = :u
      UNION ALL
      SELECT removed_by, removed_at FROM ${HOURS} WHERE tenant_id = :t AND user_id = :u AND removed_at IS NOT NULL) x
     ORDER BY x.cuando DESC LIMIT 1`, { t: tenant, u: userId })).rows[0] as { quien: string; cuando: string } | undefined;
  let actualizado_por: string | null = null;
  if (ult) {
    const q: { nombre: string | null } | undefined = await trx('identity.users').where({ id: ult.quien }).first('nombre').catch(() => undefined);
    actualizado_por = q?.nombre ?? null;
  }
  return {
    user_id: userId, nombre: u.nombre ?? '(sin nombre)',
    rangos: (rows as RangoVisitas[]).map((r) => ({ weekday: Number(r.weekday), start_time: r.start_time, end_time: r.end_time })),
    actualizado_por, actualizado_at: ult?.cuando ?? null,
  };
}

/**
 * `POST …/visitas/horario` — quien lo guarda declara SU horario (DC21): la lista completa. Lo anterior se quita con fecha
 * (no se borra) y lo nuevo entra; guardar lo mismo no deja rastro de más.
 */
export async function guardarHorario(trx: Knex.Transaction, tenant: string, quien: Quien, dto: unknown): Promise<HorarioVisitas> {
  const rangos = validarHorario(dto);
  await persona(trx, tenant, quien.userId);
  await trx.raw(`SELECT pg_advisory_xact_lock(hashtext(?))`, [`visitas:${tenant}:${quien.userId}`]);
  const antes = await leerHorario(trx, tenant, quien.userId);
  const igual = JSON.stringify(antes.rangos) === JSON.stringify(rangos);
  if (!igual) {
    await trx(HOURS).where({ tenant_id: tenant, user_id: quien.userId }).whereNull('removed_at')
      .update({ removed_at: trx.fn.now(), removed_by: quien.userId });
    if (rangos.length) {
      await trx(HOURS).insert(rangos.map((r) => ({
        tenant_id: tenant, user_id: quien.userId, weekday: r.weekday, start_time: r.start_time, end_time: r.end_time, created_by: quien.userId,
      })));
    }
  }
  return leerHorario(trx, tenant, quien.userId);
}

// ── Los huecos (DC57, DC60) ───────────────────────────────────────────────────────────────────────────────────────

/**
 * Lo que ocupa a quien recibe entre `desde` y `hasta` (días de México): sus reuniones abiertas en Citas (organiza o va,
 * por confirmar o agendadas) y los horarios que ofreció y siguen esperando respuesta (DC57: se apartan).
 */
async function ocupadosDe(trx: Knex.Transaction, tenant: string, host: string, desde: string, hasta: string): Promise<Ocupado[]> {
  const { rows } = await trx.raw(`
    WITH x AS (
      SELECT m.starts_at, m.ends_at FROM ${MEETINGS} m
       WHERE m.tenant_id = :t AND m.status IN ('scheduled', 'to_confirm')
         AND (m.organizer_user_id = :h OR EXISTS (
               SELECT 1 FROM ${PARTS} p WHERE p.tenant_id = m.tenant_id AND p.meeting_id = m.id AND p.user_id = :h AND p.removed_at IS NULL))
      UNION ALL
      SELECT s.starts_at, s.ends_at FROM ${SLOTS} s
        JOIN ${OFFERS} o ON o.tenant_id = s.tenant_id AND o.id = s.offer_id
       WHERE s.tenant_id = :t AND o.status = 'waiting' AND o.host_user_id = :h)
    SELECT to_char(x.starts_at AT TIME ZONE '${TZ}', 'YYYY-MM-DD') AS fecha,
           (extract(hour FROM x.starts_at AT TIME ZONE '${TZ}') * 60 + extract(minute FROM x.starts_at AT TIME ZONE '${TZ}'))::int AS desde_min,
           CASE WHEN (x.ends_at AT TIME ZONE '${TZ}')::date > (x.starts_at AT TIME ZONE '${TZ}')::date THEN 1440
                ELSE (extract(hour FROM x.ends_at AT TIME ZONE '${TZ}') * 60 + extract(minute FROM x.ends_at AT TIME ZONE '${TZ}'))::int END AS hasta_min
      FROM x
     WHERE (x.starts_at AT TIME ZONE '${TZ}')::date BETWEEN :d::date AND :a::date`,
  { t: tenant, h: host, d: desde, a: hasta });
  return (rows as Ocupado[]).map((r) => ({ fecha: r.fecha, desde_min: Number(r.desde_min), hasta_min: Number(r.hasta_min) }));
}

async function calcularHuecos(trx: Knex.Transaction, tenant: string, host: { user_id: string; nombre: string }, kind: TipoReunion): Promise<HuecosVisita> {
  const { hoy } = await relojMx(trx);
  const desde = sumar(hoy, 1); // desde mañana: hoy ya no se ofrece
  const hasta = sumar(desde, LIMITES_VISITA.dias_busqueda - 1);
  const h = await leerHorario(trx, tenant, host.user_id);
  const duracion = DURACION_VISITA_MIN[kind];
  const huecos = huecosLibres({
    horario: h.rangos, ocupados: await ocupadosDe(trx, tenant, host.user_id, desde, hasta), desde,
    dias: LIMITES_VISITA.dias_busqueda, duracion_min: duracion, paso_min: LIMITES_VISITA.paso_min, cuantos: LIMITES_VISITA.horarios,
  });
  return {
    host, kind, duracion_min: duracion, huecos,
    falta: porQueFaltanHuecos({ nombre: host.nombre, horario: h.rangos, huecos: huecos.length, cuantos: LIMITES_VISITA.horarios, dias: LIMITES_VISITA.dias_busqueda }),
  };
}

/** `GET …/visitas/huecos?host=&kind=` — los tres primeros huecos de quien recibe (sin él, quien pregunta). */
export async function leerHuecos(trx: Knex.Transaction, tenant: string, quien: Quien, hostPedido: unknown, kind: unknown): Promise<HuecosVisita> {
  const tipo = (typeof kind === 'string' && kind in DURACION_VISITA_MIN ? kind : 'executive') as TipoReunion;
  const id = typeof hostPedido === 'string' && hostPedido.trim() ? hostPedido.trim().toLowerCase() : quien.userId;
  const p = await persona(trx, tenant, id);
  return calcularHuecos(trx, tenant, { user_id: p.user_id, nombre: p.nombre }, tipo);
}

// ── El ejecutivo (DC58) ──────────────────────────────────────────────────────────────────────────────────────────

async function exigirProveedor(trx: Knex.Transaction, tenant: string, code: string): Promise<string | null> {
  const f: { name: string | null } | undefined = await trx('catalog.suppliers').where({ tenant_id: tenant, code })
    .orderByRaw('(deleted_at IS NULL) DESC, updated_at DESC').first('name');
  if (!f) throw new VisitasError('invalida', `La clave ${code} no está en el catálogo de proveedores.`);
  return f.name;
}

/**
 * `[PQ.3.32.1]` El ejecutivo es el papel `ejecutivo` del directorio. Sin nombre ni WhatsApp, no hay a quién escribirle.
 * `[PQ.3.33]` Con varios ejecutivos no se adivina: no se propone ninguno (proponer el de la sucursal de quien recibe es
 * PQ.3.33.1, DC71).
 */
async function leerEjecutivo(trx: Knex.Transaction, tenant: string, code: string): Promise<EjecutivoProveedor | null> {
  const xs = await leerEjecutivos(trx, tenant, code);
  if (xs.length !== 1) return null;
  const c = xs[0];
  if (!c.nombre && !c.whatsapp) return null;
  return { supplier_code: code, name: c.nombre ?? '', whatsapp: c.whatsapp, updated_by: c.actualizado_por, updated_at: c.actualizado ?? '' };
}

/**
 * `GET …/visitas/ejecutivo/:codigo` — el ejecutivo guardado y los teléfonos de la ficha del acreedor en Kepler
 * (`kdxd.c7`–`c9`, sin repetir; `[PQ.3.32]` la misma lectura que la ficha). Kepler no dice de quién es el número: sólo
 * se muestra para copiarlo. Si Kepler no se pudo leer, `null` (nunca una lista vacía que diga «no hay»).
 */
export async function leerContacto(trx: Knex.Transaction, tenant: string, codigo: string): Promise<ContactoVisita> {
  const code = (codigo ?? '').trim();
  const supplier_name = await exigirProveedor(trx, tenant, code);
  const ejecutivo = await leerEjecutivo(trx, tenant, code);
  const k = await leerKepler(trx, code);
  return { supplier_code: code, supplier_name, ejecutivo, telefonos_kepler: k.measured ? k.telefonos : null };
}

// ── Las ofertas ────────────────────────────────────────────────────────────────────────────────────────────────────

const SELECT_OFERTA = `
  SELECT o.id, o.supplier_code, s.name AS supplier_name, o.kind, o.work_plan_year, o.origin, o.reason,
         o.host_user_id::text AS host_id, hu.nombre AS host_nombre, o.executive_name, o.executive_whatsapp, o.status, o.message,
         o.meeting_id::text AS meeting_id, o.agreement_id::text AS agreement_id,
         cb.nombre AS created_by, ${ISO('o.created_at')} AS created_at,
         xb.nombre AS closed_by, ${ISO('o.closed_at')} AS closed_at, o.closing_note
    FROM ${OFFERS} o
    LEFT JOIN LATERAL (
      SELECT x.name FROM catalog.suppliers x
       WHERE x.tenant_id = o.tenant_id AND x.code = o.supplier_code
       ORDER BY (x.deleted_at IS NULL) DESC, x.updated_at DESC LIMIT 1) s ON true
    LEFT JOIN identity.users hu ON hu.id = o.host_user_id
    LEFT JOIN identity.users cb ON cb.id::text = o.created_by
    LEFT JOIN identity.users xb ON xb.id::text = o.closed_by`;

type FilaOferta = Omit<OfertaVisita, 'host' | 'horarios' | 'situacion' | 'mensaje' | 'whatsapp_url' | 'work_plan_year'> & {
  host_id: string; host_nombre: string | null; message: string; work_plan_year: number | null;
};

async function leerOfertas(trx: Knex.Transaction, tenant: string, where: string, binds: readonly Knex.RawBinding[], orden: string, limite?: number): Promise<OfertaVisita[]> {
  const { ahora } = await relojMx(trx);
  const { rows } = await trx.raw(
    `${SELECT_OFERTA} WHERE o.tenant_id = ? AND (${where}) ORDER BY ${orden}${limite ? ` LIMIT ${Math.trunc(limite)}` : ''}`, [tenant, ...binds]);
  const filas = rows as FilaOferta[];
  const ids = filas.map((f) => f.id);
  const slots = ids.length ? (await trx.raw(`
    SELECT s.id, s.offer_id, s.position, ${ISO('s.starts_at')} AS starts_at,
           to_char(s.starts_at AT TIME ZONE '${TZ}', 'YYYY-MM-DD') AS date,
           to_char(s.starts_at AT TIME ZONE '${TZ}', 'HH24:MI') AS start_time,
           to_char(s.ends_at AT TIME ZONE '${TZ}', 'HH24:MI') AS end_time
      FROM ${SLOTS} s WHERE s.tenant_id = ? AND s.offer_id = ANY(?::uuid[]) ORDER BY s.offer_id, s.position`, [tenant, ids])).rows : [];
  const porOferta = new Map<string, (HorarioOfrecido & { starts_at: string })[]>();
  for (const s of slots as (HorarioOfrecido & { offer_id: string; starts_at: string })[]) {
    const h = { id: s.id, position: Number(s.position), date: s.date, start_time: s.start_time, end_time: s.end_time, starts_at: s.starts_at,
      paso: Date.parse(s.starts_at) <= Date.parse(ahora) };
    porOferta.set(s.offer_id, [...(porOferta.get(s.offer_id) ?? []), h]);
  }
  return filas.map((f): OfertaVisita => {
    const { host_id, host_nombre, message, work_plan_year, ...resto } = f;
    const hs = porOferta.get(f.id) ?? [];
    return {
      ...resto,
      work_plan_year: work_plan_year == null ? null : Number(work_plan_year),
      host: { user_id: host_id, nombre: host_nombre ?? '(sin nombre)' },
      horarios: hs.map((x) => ({ id: x.id, position: x.position, date: x.date, start_time: x.start_time, end_time: x.end_time, paso: x.paso })),
      situacion: situacionOferta({ status: f.status, horarios: hs }, ahora),
      mensaje: message,
      whatsapp_url: ligaWhatsApp(f.executive_whatsapp, message),
    };
  });
}

async function leerOferta(trx: Knex.Transaction, tenant: string, id: string): Promise<OfertaVisita> {
  const [o] = await leerOfertas(trx, tenant, 'o.id = ?', [id], 'o.id');
  if (!o) throw new VisitasError('no_encontrada', 'Esa oferta de horarios no existe.');
  return o;
}

/** `GET …/visitas` — lo que espera respuesta (con las vencidas, el primer horario arriba), lo último cerrado y mi horario. */
export async function leerLista(trx: Knex.Transaction, tenant: string, quien: Quien): Promise<ListaVisitas> {
  const { hoy } = await relojMx(trx);
  const primero = `(SELECT min(s.starts_at) FROM ${SLOTS} s WHERE s.tenant_id = o.tenant_id AND s.offer_id = o.id)`;
  const esperando = await leerOfertas(trx, tenant, `o.status = 'waiting'`, [], `${primero}, o.created_at`);
  const tope = LIMITES_VISITA.recientes;
  const recientes = await leerOfertas(trx, tenant, `o.status <> 'waiting'`, [], 'o.closed_at DESC, o.id', tope);
  const total = Number((await trx.raw(`SELECT count(*)::int n FROM ${OFFERS} WHERE tenant_id = ? AND status <> 'waiting'`, [tenant])).rows[0].n);
  return { hoy, esperando, recientes: { total, tope, ofertas: recientes }, mi_horario: await leerHorario(trx, tenant, quien.userId) };
}

/**
 * `POST …/visitas` — ofrecer horarios (el proveedor pidió) o pedir visita (Mega Dulces, con motivo). Calcula los huecos
 * EN EL SERVIDOR, al momento y con candado por quien recibe (dos ofertas a la vez no se llevan el mismo horario, DC57);
 * recuerda al ejecutivo (DC58) y guarda el mensaje tal como se manda. Sin huecos, 409 con el porqué.
 */
export async function crearOferta(trx: Knex.Transaction, tenant: string, quien: Quien, dto: CrearOfertaVisitaDto): Promise<OfertaVisita> {
  const o = validarOferta(dto);
  await exigirProveedor(trx, tenant, o.supplier_code);
  const host = await persona(trx, tenant, o.host_user_id ?? quien.userId);
  if (o.agreement_id) {
    const a = (await trx.raw(`
      SELECT m.supplier_code FROM commercial.supplier_agreements a
        JOIN ${MEETINGS} m ON m.tenant_id = a.tenant_id AND m.id = a.meeting_id
       WHERE a.tenant_id = ? AND a.id = ?`, [tenant, o.agreement_id])).rows[0] as { supplier_code: string } | undefined;
    if (!a) throw new VisitasError('no_encontrada', 'El acuerdo no existe.');
    if (a.supplier_code !== o.supplier_code) throw new VisitasError('invalida', 'El acuerdo es de otro proveedor.');
  }
  await trx.raw(`SELECT pg_advisory_xact_lock(hashtext(?))`, [`visitas:${tenant}:${host.user_id}`]);
  const h = await calcularHuecos(trx, tenant, { user_id: host.user_id, nombre: host.nombre }, o.kind);
  if (!h.huecos.length) throw new VisitasError('conflicto', h.falta ?? 'No hay huecos libres.');

  // El ejecutivo se recuerda en el directorio de la ficha (`[PQ.3.32.1]`): si es la misma persona, le completa el
  // WhatsApp sin borrarle el correo que le escribieron en la ficha; si es otra y hay uno solo, lo reemplaza. `[PQ.3.33]`
  // Con varios ejecutivos, a quien no es ninguno no se le adivina lugar.
  await recordarContacto(trx, tenant, quien.userId, o.supplier_code, 'ejecutivo', { nombre: o.executive.name, whatsapp: o.executive.whatsapp });

  const yo: { nombre: string | null } | undefined = await trx('identity.users').where({ tenant_id: tenant, id: quien.userId }).first('nombre');
  const message = mensajeVisita({ ejecutivo: o.executive.name, quien: yo?.nombre ?? 'Compras', origin: o.origin, reason: o.reason, huecos: h.huecos });
  const [fila] = await trx(OFFERS).insert({
    tenant_id: tenant, supplier_code: o.supplier_code, kind: o.kind, work_plan_year: o.work_plan_year, origin: o.origin, reason: o.reason,
    host_user_id: host.user_id, executive_name: o.executive.name, executive_whatsapp: o.executive.whatsapp, message,
    agreement_id: o.agreement_id, created_by: quien.userId, updated_by: quien.userId,
  }).returning('id');
  const id = String(fila?.id ?? fila);
  let pos = 0;
  for (const x of h.huecos) {
    pos += 1;
    await trx.raw(`INSERT INTO ${SLOTS} (tenant_id, offer_id, position, starts_at, ends_at) VALUES (?, ?, ?, ${LOCAL}, ${LOCAL})`,
      [tenant, id, pos, x.date, x.start_time, x.date, x.end_time]);
  }
  return leerOferta(trx, tenant, id);
}

/** La oferta bloqueada para escribirle (dos personas a la vez: la segunda espera y ve lo que hizo la primera). */
async function tomar(trx: Knex.Transaction, tenant: string, id: string) {
  const { rows } = await trx.raw(`SELECT o.id, o.status FROM ${OFFERS} o WHERE o.tenant_id = ? AND o.id = ? FOR UPDATE`, [tenant, id]);
  if (!rows[0]) throw new VisitasError('no_encontrada', 'Esa oferta de horarios no existe.');
  return leerOferta(trx, tenant, id);
}

/**
 * `POST …/visitas/:id/elegir` — el horario que eligió el ejecutivo: la visita se agenda en Citas con el `agendar` de
 * Citas (quien recibe por Mega Dulces, el ejecutivo por el proveedor; el motivo como tema) y la oferta queda agendada.
 */
export async function elegir(trx: Knex.Transaction, tenant: string, quien: Quien, id: string, dto: unknown): Promise<ReunionGuardada & { oferta: OfertaVisita }> {
  const slotId = typeof (dto as { slot_id?: unknown } | null)?.slot_id === 'string' ? String((dto as { slot_id: string }).slot_id).trim().toLowerCase() : '';
  const o = await tomar(trx, tenant, id);
  const h = o.horarios.find((x) => x.id.toLowerCase() === slotId);
  if (!h) throw new VisitasError('invalida', 'Elige uno de los horarios que se ofrecieron.');
  const { ahora } = await relojMx(trx);
  const inicio = (await trx.raw(`SELECT ${ISO('starts_at')} AS s FROM ${SLOTS} WHERE tenant_id = ? AND id = ?`, [tenant, h.id])).rows[0].s as string;
  exigirElegir(o, { starts_at: inicio }, ahora);
  const host = await persona(trx, tenant, o.host.user_id);
  // `[PQ.3.32.2]` El ejecutivo va con su papel y, si la ficha tiene a la MISMA persona con correo, con su correo: así la
  // invitación le llega. Si en la ficha ya es otra persona (se corrigió después de ofrecer), va sin papel ni correo, para
  // no reescribir la ficha con el nombre viejo. `[PQ.3.33]` Se busca entre TODOS los ejecutivos de la ficha (DC71).
  const ficha = (await leerEjecutivos(trx, tenant, o.supplier_code)).find((e) => mismoNombre(e.nombre, o.executive_name));
  const esElDeLaFicha = !!ficha;
  const reunion: AgendarReunionDto = {
    supplier_code: o.supplier_code, kind: o.kind, status: 'scheduled', date: h.date, start_time: h.start_time, end_time: h.end_time,
    mode: 'in_person', location: null, topics: o.reason ? [o.reason.slice(0, 200)] : [], work_plan_year: o.work_plan_year,
    participants: [
      { side: 'internal', user_id: host.user_id, area: areaDelPuesto(host.role_name) ?? 'compras' },
      esElDeLaFicha
        ? { side: 'supplier', name: o.executive_name, contact_role: 'ejecutivo', email: ficha?.email ?? null }
        : { side: 'supplier', name: o.executive_name },
    ],
  };
  const g = await agendar(trx, tenant, quien, reunion);
  await trx(OFFERS).where({ tenant_id: tenant, id }).update({
    status: 'scheduled', meeting_id: g.id, closed_at: trx.fn.now(), closed_by: quien.userId, updated_by: quien.userId, updated_at: trx.fn.now(),
  });
  return { ...g, oferta: await leerOferta(trx, tenant, id) };
}

/** `POST …/visitas/:id/cancelar` — ya no procede, con nota; libera sus horarios. */
export async function cancelar(trx: Knex.Transaction, tenant: string, quien: Quien, id: string, dto: unknown): Promise<OfertaVisita> {
  const note = validarNota(dto);
  const o = await tomar(trx, tenant, id);
  exigirCancelar(o);
  await trx(OFFERS).where({ tenant_id: tenant, id }).update({
    status: 'cancelled', closed_at: trx.fn.now(), closed_by: quien.userId, closing_note: note, updated_by: quien.userId, updated_at: trx.fn.now(),
  });
  return leerOferta(trx, tenant, id);
}
