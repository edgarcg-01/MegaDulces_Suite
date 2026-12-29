/**
 * `[ICR.SEG.2]` **El seguimiento después del inventario, contra la base** (C1): sembrar la lista de un folio cerrado,
 * designar a las 1 o 2 personas de la sucursal y terminarla. Todo recibe la transacción de quien llama (el cierre del
 * 13+13, la API de C2 o una prueba) y escribe bajo el candado del folio (`candado13`).
 *
 *  · La lista es un documento con estado (ley 3): `commercial.inventory_count_followups`, `abierta` → `terminada`, con
 *    quién, cuándo y por qué. Sus tareas son recuentos de las listas `seguimiento_buscar` y `seguimiento_recontar`.
 *  · Las reglas salen de las respuestas de Dirección (ley 5) y se congelan en el encabezado: si Dirección cambia la
 *    regla mañana, la lista de hoy no cambia. Sin respuesta, no se siembra y se dice por qué (ADR-056).
 *  · Sembrar dos veces no duplica (ley 6): un encabezado por folio y una tarea por producto, con índice único.
 *  · No hay cron: la lista vence cuando alguien la toca después del plazo (`terminarSiToca`).
 */
import type { Knex } from 'knex';
import { resolverDefinicion, type RespuestaDefinicion } from '@megadulces/contracts';
import { todayMx } from '@megadulces/platform-core';
import { candado13 } from '../trece-mas-trece/reconciliador';
import {
  DEFINICION_CLASES_ABC,
  DEFINICION_DIFERENCIA_MINIMA,
  DEFINICION_PLAZO_DIAS,
  DEFINICIONES_SEGUIMIENTO,
  elegirLaLista,
  LISTA_BUSCAR,
  LISTAS_SEGUIMIENTO,
  MOTIVO_VENCIO,
  repartir,
  validarReglas,
  type ReglasDelSeguimiento,
  type RenglonDelCierre,
} from './seguimiento';

const SEG = 'commercial.inventory_count_followups';
const RECUENTOS = 'commercial.inventory_count_recounts';
const VISTA = 'commercial.v_inventory_count_followup';
const VIVAS = ['pendiente', 'tomada'];

export type Siembra =
  | { estado: 'sembrada' | 'ya_estaba'; seguimiento_id: string; buscar: number; recontar: number; vence: string }
  | { estado: 'sin_sembrar'; motivo: string };

export type ReglasLeidas = { estado: 'definidas'; reglas: ReglasDelSeguimiento } | { estado: 'sin_definir'; motivo: string };

/** Las tres reglas vigentes a `fecha` (`YYYY-MM-DD`), o por qué no se pueden usar. */
export async function leerReglas(trx: Knex.Transaction, fecha: string): Promise<ReglasLeidas> {
  const sinDefinir = (motivo: string): ReglasLeidas => ({ estado: 'sin_definir', motivo });
  const { rows } = await trx.raw(`SELECT to_regclass('platform.business_definitions')::text AS t`);
  if (!rows[0]?.t) return sinDefinir('no existe platform.business_definitions');
  const defs = (await trx('platform.business_definitions')
    .whereIn('key', [...DEFINICIONES_SEGUIMIENTO])
    .whereNull('deleted_at')
    .select('id', 'key', 'status')) as { id: string; key: string; status: 'pendiente' | 'respondida' | 'descartada' }[];
  const resp = defs.length
    ? ((await trx('platform.business_definition_answers')
        .whereIn('definition_id', defs.map((d) => d.id))
        .select('id', 'definition_id', 'value', trx.raw('valid_from::text AS valid_from'), 'note', 'answered_by', 'answered_at')) as (Omit<RespuestaDefinicion, 'valid_from' | 'answered_at'> & { valid_from: string; answered_at: string | Date })[])
    : [];
  const respuestas: RespuestaDefinicion[] = resp.map((r) => ({ ...r, valid_from: String(r.valid_from).slice(0, 10), answered_at: new Date(r.answered_at).toISOString() }));
  const valores: Record<string, unknown> = {};
  const de: Record<string, string> = {};
  const faltan: string[] = [];
  for (const key of DEFINICIONES_SEGUIMIENTO) {
    const def = defs.find((d) => d.key === key);
    if (!def) { faltan.push(`${key} (no existe la pregunta)`); continue; }
    const v = resolverDefinicion(def, respuestas, fecha);
    if (v.estado !== 'definida') { faltan.push(`${key} (${v.motivo})`); continue; }
    valores[key] = v.valor;
    de[key] = v.respuesta.id;
  }
  if (faltan.length) return sinDefinir(`Dirección no ha contestado: ${faltan.join(', ')}`);
  const diferencia = Number(valores[DEFINICION_DIFERENCIA_MINIMA]);
  const clases = valores[DEFINICION_CLASES_ABC];
  const dias = Number(valores[DEFINICION_PLAZO_DIAS]);
  const malo = validarReglas(diferencia, clases, dias);
  if (malo) return sinDefinir(malo);
  return { estado: 'definidas', reglas: { diferencia_minima: diferencia, clases: (clases as unknown[]).map(String), dias, respuestas: de } };
}

async function contar(trx: Knex.Transaction, countId: string): Promise<{ buscar: number; recontar: number }> {
  const filas = (await trx(RECUENTOS).where({ count_id: countId }).whereIn('list', [...LISTAS_SEGUIMIENTO])
    .select('list').count<{ list: string; n: string }[]>({ n: '*' }).groupBy('list'));
  const de = (l: string) => Number(filas.find((f) => f.list === l)?.n ?? 0);
  return { buscar: de(LISTA_BUSCAR), recontar: de('seguimiento_recontar') };
}

/**
 * **Sembrar la lista de un folio cerrado.** Una sola vez por folio: la segunda devuelve `ya_estaba`. Se llama al
 * cerrar el 13+13 (`sembrarAlCerrar`) y, para un folio que cerró antes de que existiera, desde la API (C2).
 */
export async function sembrarSeguimiento(trx: Knex.Transaction, countId: string, actor: string | null): Promise<Siembra> {
  await candado13(trx, countId);
  const folio = (await trx('commercial.inventory_counts').where({ id: countId }).first('id', 'status', 'warehouse_id', 'reconciled_at')) as
    | { id: string; status: string; warehouse_id: string; reconciled_at: Date | null } | undefined;
  if (!folio) return { estado: 'sin_sembrar', motivo: 'no existe el folio' };
  if (folio.status !== 'reconciled' || !folio.reconciled_at) return { estado: 'sin_sembrar', motivo: 'el folio no está cerrado' };

  const ya = (await trx(SEG).where({ count_id: countId }).first('id', 'due_at')) as { id: string; due_at: Date | string } | undefined;
  if (ya) return { estado: 'ya_estaba', seguimiento_id: ya.id, ...(await contar(trx, countId)), vence: new Date(ya.due_at).toISOString() };

  const { rows: v } = await trx.raw(`SELECT to_regclass(?)::text AS t`, [VISTA]);
  if (!v[0]?.t) return { estado: 'sin_sembrar', motivo: 'no existe la vista del seguimiento (esta base no tiene la clase ABC)' };
  const leidas = await leerReglas(trx, todayMx());
  if (leidas.estado !== 'definidas') return { estado: 'sin_sembrar', motivo: leidas.motivo };
  const reglas = leidas.reglas;

  const renglones = (await trx(VISTA).where({ count_id: countId, warehouse_id: folio.warehouse_id })
    .select('item_id', 'product_id', 'follow_up_group', 'abc_class', 'variance_value', 'counted_by', 'counted_qty')) as RenglonDelCierre[];
  if (!renglones.length) return { estado: 'sin_sembrar', motivo: 'el folio no guardó la clase de su cierre (no se cerró con el 13+13)' };
  const lista = elegirLaLista(renglones.map((r) => ({ ...r, variance_value: r.variance_value === null ? null : Number(r.variance_value) })), reglas);
  const buscar = lista.filter((t) => t.lista === LISTA_BUSCAR).length;
  const recontar = lista.length - buscar;

  // Vence al final del día, en la hora de México, `dias` después del día del cierre.
  const [enc] = (await trx(SEG)
    .insert({
      tenant_id: trx.raw('public.current_tenant_id()'),
      count_id: countId,
      warehouse_id: folio.warehouse_id,
      status: lista.length ? 'abierta' : 'terminada',
      closed_at: lista.length ? null : trx.raw('clock_timestamp()'),
      closed_by: lista.length ? null : actor,
      close_reason: lista.length ? null : 'sin_productos',
      min_variance_value: reglas.diferencia_minima,
      abc_classes: reglas.clases,
      days: reglas.dias,
      due_at: trx.raw(
        `((date_trunc('day', ?::timestamptz AT TIME ZONE 'America/Mexico_City') + make_interval(days => ?)) AT TIME ZONE 'America/Mexico_City') - interval '1 second'`,
        [folio.reconciled_at, reglas.dias + 1],
      ),
      rule_answers: JSON.stringify(reglas.respuestas),
      products_search: buscar,
      products_recount: recontar,
      created_by: actor,
      updated_by: actor,
    })
    .returning(['id', 'due_at'])) as { id: string; due_at: Date | string }[];

  if (lista.length) {
    const fecha = todayMx();
    await trx(RECUENTOS).insert(
      lista.map((t) => ({
        tenant_id: trx.raw('public.current_tenant_id()'),
        count_id: countId,
        item_id: t.item_id,
        product_id: t.product_id,
        list: t.lista,
        status: 'pendiente',
        excluded_user_ids: t.excluidos,
        recounted_at: null,
        note: `${fecha} seguimiento sembrado`,
        created_by: actor,
        updated_by: actor,
      })),
    );
  }
  return { estado: 'sembrada', seguimiento_id: enc.id, buscar, recontar, vence: new Date(enc.due_at).toISOString() };
}

/** Lo mínimo de un `Logger` de NestJS. */
export interface Bitacora { log(m: string): void; warn(m: string): void; error(m: string): void }

/**
 * La siembra dentro del cierre del 13+13: en un punto de guardado, para que una siembra que falla no tire el cierre.
 * El cierre devuelve lo que pasó y lo deja en la bitácora; la lista se puede sembrar después desde la API.
 */
export async function sembrarAlCerrar(trx: Knex.Transaction, countId: string, actor: string | null, bitacora: Bitacora): Promise<Siembra> {
  try {
    const s = await trx.transaction((sp) => sembrarSeguimiento(sp, countId, actor));
    if (s.estado === 'sin_sembrar') bitacora.warn(`[ICR.SEG.2] folio ${countId} cerrado sin lista de seguimiento: ${s.motivo}`);
    else bitacora.log(`[ICR.SEG.2] folio ${countId}: lista de seguimiento ${s.estado}, ${s.buscar} a buscar y ${s.recontar} a recontar, vence ${s.vence}`);
    return s;
  } catch (e) {
    const motivo = `la siembra falló: ${(e as Error).message}`;
    bitacora.error(`[ICR.SEG.2] folio ${countId}: ${motivo}`);
    return { estado: 'sin_sembrar', motivo };
  }
}

export interface Designacion {
  personas: string[];
  /** Cuántas tareas vivas queda teniendo cada persona. */
  carga: Record<string, number>;
  /** Tareas que cambiaron de dueño (o volvieron a pendiente). */
  movidas: number;
  /** Productos que ninguna de las personas puede recontar porque los contaron en el inventario. */
  sin_quien: string[];
}

export class ErrorDelSeguimiento extends Error {}

/**
 * **Designar a las personas de la lista.** Prevención (DS5) dice quién busca y recuenta: 1 o 2 personas. Cada tarea
 * viva queda con un solo dueño, nunca quien la contó en el inventario; quien ya tenía una y sigue en la lista la
 * conserva. Si una persona se detiene, se designa de nuevo sin ella y sus tareas pasan a la otra. Cada tarea que se
 * mueve anota en su nota quién la movió, cuándo y por qué (ley 3).
 */
export async function designarPersonas(trx: Knex.Transaction, countId: string, personas: readonly string[], actor: string, motivo: string): Promise<Designacion> {
  const lista = [...new Set(personas)];
  if (lista.length < 1 || lista.length > 2) throw new ErrorDelSeguimiento('la lista lleva una o dos personas');
  if (motivo.trim().length < 3) throw new ErrorDelSeguimiento('falta el motivo');
  await candado13(trx, countId);
  const enc = (await trx(SEG).where({ count_id: countId }).forUpdate().first('id', 'status')) as { id: string; status: string } | undefined;
  if (!enc) throw new ErrorDelSeguimiento('el folio no tiene lista de seguimiento');
  if (enc.status !== 'abierta') throw new ErrorDelSeguimiento('la lista ya terminó');
  const activas = (await trx('identity.users').whereIn('id', lista).where({ activo: true }).select('id')) as { id: string }[];
  if (activas.length !== lista.length) throw new ErrorDelSeguimiento('una de las personas no existe o no está activa');

  const tareas = (await trx(RECUENTOS)
    .where({ count_id: countId })
    .whereIn('list', [...LISTAS_SEGUIMIENTO])
    .whereIn('status', VIVAS)
    .select('id', 'item_id', 'taken_by', 'excluded_user_ids')) as
    { id: string; item_id: string; taken_by: string | null; excluded_user_ids: string[] | null }[];
  // ⛔ La vista se lee UNA vez y filtrada por folio: unida tarea por tarea, el plan la recalculaba entera por cada una
  // (todas las capturas y todo el mapa de la sucursal) y designar tardaba más de 5 s con 150 tareas en una base vacía.
  const valor = new Map(
    ((await trx(VISTA).where({ count_id: countId }).select('item_id', 'variance_value')) as { item_id: string; variance_value: string | number | null }[])
      .map((v) => [v.item_id, v.variance_value === null ? null : Number(v.variance_value)] as [string, number | null]),
  );
  const r = repartir(
    tareas.map((t) => ({ id: t.id, item_id: t.item_id, excluidos: t.excluded_user_ids ?? [], valor: valor.get(t.item_id) ?? null, dueno: t.taken_by })),
    lista,
  );
  const fecha = todayMx();
  const nota = (antes: string | null, despues: string | null) =>
    `${fecha} ${motivo.trim()}: de ${antes ?? 'nadie'} a ${despues ?? 'nadie'}, por ${actor}`;
  const antesDe = new Map(tareas.map((t) => [t.id, t.taken_by]));
  for (const [id, dueno] of r.cambios) {
    await trx(RECUENTOS).where({ id, count_id: countId }).whereIn('status', VIVAS).update({
      status: dueno ? 'tomada' : 'pendiente',
      taken_by: dueno,
      taken_at: dueno ? trx.raw('clock_timestamp()') : null,
      note: trx.raw(`concat_ws(chr(10), NULLIF(note, ''), ?::text)`, [nota(antesDe.get(id) ?? null, dueno)]),
      updated_at: trx.raw('clock_timestamp()'),
      updated_by: actor,
    });
  }
  await trx(SEG).where({ id: enc.id }).update({ assignees: lista, updated_at: trx.raw('clock_timestamp()'), updated_by: actor });
  const itemDe = new Map(tareas.map((t) => [t.id, t.item_id]));
  return { personas: lista, carga: Object.fromEntries(r.carga), movidas: r.cambios.size, sin_quien: r.sin_quien.map((id) => itemDe.get(id) ?? id) };
}

export type EstadoDelSeguimiento =
  | { estado: 'sin_lista' }
  | { estado: 'abierta'; vivas: number; vence: string; vencio: boolean }
  | { estado: 'terminada'; motivo: string; canceladas: number };

/**
 * **Terminar la lista si toca:** sólo cuando ya no le queda nada vivo (`se_conto_todo`).
 * Sin cron: lo llama quien toca la lista.
 *
 * ⛔⛔ **Vencer NO termina la lista ni cancela lo pendiente** (DS23, Edgar 2026-12-27). Hasta el
 * 2026-12-28 sí lo hacía: al pasar `due_at` marcaba `cancelada` con `MOTIVO_VENCIO` todo lo vivo y
 * cerraba el encabezado con `vencio_el_plazo`. En La Piedad eso **borró de la pantalla los 135
 * productos** sin que una sola persona los hubiera contado, y nadie se enteró. Ahora la lista vencida
 * sigue abierta, con su trabajo intacto y `vencio: true` para que Prevención la vea en rojo; cerrarla
 * es un acto de una persona, no del reloj.
 */
export async function terminarSiToca(trx: Knex.Transaction, countId: string, actor: string | null): Promise<EstadoDelSeguimiento> {
  await candado13(trx, countId);
  const enc = (await trx(SEG).where({ count_id: countId }).forUpdate()
    .first('id', 'status', 'close_reason', trx.raw('due_at::text AS due_at'), trx.raw('(clock_timestamp() >= due_at) AS vencio'))) as
    | { id: string; status: string; close_reason: string | null; due_at: string; vencio: boolean } | undefined;
  if (!enc) return { estado: 'sin_lista' };
  if (enc.status === 'terminada') return { estado: 'terminada', motivo: enc.close_reason ?? '', canceladas: 0 };
  const [{ n }] = await trx(RECUENTOS).where({ count_id: countId }).whereIn('list', [...LISTAS_SEGUIMIENTO]).whereIn('status', VIVAS).count<{ n: string }[]>({ n: '*' });
  const vivas = Number(n);
  if (vivas > 0) return { estado: 'abierta', vivas, vence: enc.due_at, vencio: enc.vencio === true };
  await trx(SEG).where({ id: enc.id }).update({
    status: 'terminada', closed_at: trx.raw('clock_timestamp()'), closed_by: actor, close_reason: 'se_conto_todo',
    updated_at: trx.raw('clock_timestamp()'), updated_by: actor,
  });
  return { estado: 'terminada', motivo: 'se_conto_todo', canceladas: 0 };
}
