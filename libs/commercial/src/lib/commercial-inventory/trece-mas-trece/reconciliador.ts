/**
 * `[ICR.13+13.O6.C1]` El reconciliador: lo que el modelo pide, contra lo que la base tiene.
 *
 * Cada acción del piso que importa al 13+13 (cerrar un anaquel, terminar un contador, tomar o hacer un
 * recuento, barrer, buscar) llama aquí DENTRO de su transacción, después de escribir lo suyo:
 *
 *   1. candado por folio (las reconciliaciones de un folio van de una en una);
 *   2. se lee lo que la base registró y se reconstruye el folio en el modelo (`repeticion.ts`);
 *   3. las tareas VIVAS del modelo se comparan, por su llave de contenido, con las vivas de la base:
 *      la que el modelo pide y la base no tiene, se inserta pendiente; la que la base tiene y el modelo ya no
 *      pide, se cancela con su motivo;
 *   4. si el modelo disparó el alto temprano y el folio no está pausado, se pausa (D-F10).
 *
 * Es estado DESEADO contra estado REAL: correrlo dos veces seguidas no cambia nada la segunda (se prueba), y
 * un desorden de milisegundos entre dos escrituras se corrige en la siguiente reconciliación.
 *
 * ⛔ Lo que no se pudo reconstruir se devuelve (inconsistencias, no modelado, capturas que no cuadran con el
 * `count_1` del servicio) para que la pantalla del supervisor lo muestre. Nunca se calla.
 */
import type { Knex } from 'knex';
import { llaveDeTarea, VACIO, type EstadoActa, type Tarea } from './modelo';
import { METODO_13_13 } from './metodo';
import { armarRepeticion, leerParaRepetir, llaveDeFila, type LecturaParaRepetir, type RepeticionArmada } from './entradas-de-la-base';
import { repetir, type Inconsistencia, type Repeticion } from './repeticion';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const VIVA = new Set(['pendiente', 'tomada']);

export interface ResultadoReconciliacion {
  count_id: string;
  insertadas: number;
  canceladas: number;
  pausa: { hasta: string; nueva: boolean } | null;
  acta: EstadoActa;
  veredictos: { persona: string; ronda: 1 | 2; errores: number; veredicto: string }[];
  inconsistencias: { codigo: string; motivo: string; entrada: string; ref: string | null }[];
  no_modelado: string[];
  /** ⭐ Segundo testigo: la suma de las capturas que reconstruyó el modelo contra el `count_1` que escribió el servicio. */
  capturas_vs_count_1: { renglones: number; no_cuadran: { item_id: string; modelo: number; servicio: number | null }[] };
  ms: number;
}

/** La fila que se inserta para una tarea del modelo. */
export function filaDeTareaNueva(t: Tarea, o: { tenant_id: string; count_id: string; actor: string | null; productoDe: ReadonlyMap<string, string | null> }) {
  const fila: Record<string, unknown> = {
    tenant_id: o.tenant_id,
    count_id: o.count_id,
    list: t.tipo,
    status: 'pendiente',
    excluded_user_ids: t.excluidos.filter((x) => UUID.test(x)),
    created_by: o.actor,
    updated_by: o.actor,
  };
  if (t.tipo === 'dirigido' || t.tipo === 'tercer_conteo' || t.tipo === 'busqueda') {
    fila['item_id'] = t.sku;
  } else if (t.tipo === 'barrido') {
    fila['aisle_id'] = t.anaquel;
  } else {
    const [aisle, bin, sku] = t.renglon!.split('|');
    fila['aisle_id'] = aisle;
    fila['bin_id'] = bin;
    fila['item_id'] = sku === VACIO ? null : sku;
    fila['reviewed_user_id'] = t.de ?? null;
    fila['sample_round'] = t.tipo === 'muestra' ? (t.ronda ?? null) : null;
  }
  const item = fila['item_id'] as string | null | undefined;
  if (item) fila['product_id'] = o.productoDe.get(item) ?? null;
  return fila;
}

/** El candado de un folio 13+13: las escrituras van de una en una; una lectura `compartida` sólo espera a que terminen. */
export async function candado13(trx: Knex.Transaction, countId: string, modo: 'exclusivo' | 'compartido' = 'exclusivo'): Promise<void> {
  const f = modo === 'exclusivo' ? 'pg_advisory_xact_lock' : 'pg_advisory_xact_lock_shared';
  await trx.raw(`SELECT ${f}(hashtext(?))`, [`icr-13-13:${countId}`]);
}

/**
 * `[ICR.SEG.1.0]` Cerrar o cancelar un folio cancela sus recuentos VIVOS (pendientes o tomados).
 *
 * Después de cerrar nadie los puede hacer (tomar y hacer un recuento exigen un folio que se está contando), pero vivos
 * se leen como trabajo pendiente y se mezclan con el seguimiento después del inventario, que arma su propia lista.
 * Medido el 2026-12-09: Abastos se cerró con 2,284 recuentos vivos, 21 tomados por alguien, y un folio cancelado
 * conservaba 181. Una sola pieza para los cuatro caminos que cierran o cancelan un folio (ley 3: todos los caminos que
 * escriben). Quien lo tenía tomado se queda en `taken_by`: no se borra quién era. Devuelve cuántos canceló.
 */
export const MOTIVO_FOLIO_CERRADO = 'el folio se cerró';
export const MOTIVO_FOLIO_CANCELADO = 'el folio se canceló';
export async function cancelarRecuentosVivos(trx: Knex.Transaction, countId: string, motivo: string, actor: string | null): Promise<number> {
  return trx('commercial.inventory_count_recounts')
    .where({ count_id: countId })
    .whereIn('status', [...VIVA])
    .update({ status: 'cancelada', cancel_reason: motivo, updated_at: trx.raw('clock_timestamp()'), updated_by: actor });
}

/** Lo que la base registró, armado y repetido en el modelo. */
export interface Reconstruccion13 {
  l: LecturaParaRepetir;
  a: RepeticionArmada;
  r: Repeticion;
}

/**
 * ⭐ Reconstruye un folio 13+13 desde la base. Lo usan el motor (`reconciliar13`) y cada acción de recuento
 * (`recuento13.service.ts`), que pasa su comando por el modelo ANTES de escribir: una sola implementación de las
 * reglas. El candado lo toma quien llama.
 */
export async function reconstruir13(trx: Knex.Transaction, countId: string): Promise<Reconstruccion13> {
  const l = await leerParaRepetir(trx, countId);
  if (l.folio.method !== METODO_13_13) throw new Error(`folio ${l.folio.folio}: no es 13+13 (${l.folio.method})`);
  const a = armarRepeticion(l);
  return { l, a, r: repetir(a.cfg, a.entradas) };
}

/**
 * Lo que una reconstrucción dice, sin escribir nada: el desfase entre lo que el modelo pide y lo que la base tiene,
 * y lo que no se pudo reconstruir. Lo usan el reconciliador (para escribir el desfase) y el estado del supervisor
 * (para mostrarlo: un desfase que no se corrige es un motor que no corrió).
 */
export interface Diagnostico13 {
  /** Tareas que el modelo pide vivas y la base no tiene, por llave. */
  faltan: [string, Tarea][];
  /** Tareas vivas en la base que el modelo ya no pide: llave → id de la fila. */
  sobran: [string, string][];
  /** Por qué el modelo dejó de pedir una tarea, si él mismo la canceló (llave → motivo). */
  motivoDe: Map<string, string>;
  inconsistencias: ResultadoReconciliacion['inconsistencias'];
  no_modelado: string[];
  capturas_vs_count_1: ResultadoReconciliacion['capturas_vs_count_1'];
}

export function diagnosticar13({ l, a, r }: Reconstruccion13): Diagnostico13 {
  // Lo que el modelo pide vivo, y lo que la base tiene vivo, por llave.
  const pide = new Map(r.folio.pendientes().map((t) => [llaveDeTarea(t), t]));
  const tiene = new Map<string, string>();
  for (const f of l.tareas) {
    if (!VIVA.has(f.status ?? '')) continue;
    const k = llaveDeFila(f, a.anaquelDeNivel);
    if (k) tiene.set(k, f.id);
  }
  const motivoDe = new Map<string, string>();
  const llaveDeId = new Map(r.folio.todas().map((t) => [t.id, llaveDeTarea(t)]));
  for (const ev of r.folio.bitacora) if (ev.e === 'cancelar_tarea') motivoDe.set(llaveDeId.get(ev.tarea) ?? '', ev.motivo);

  // Segundo testigo: las capturas que entraron al modelo, sumadas por renglón, contra el count_1 del servicio.
  const suma = new Map<string, number>();
  for (const e of a.entradas) if (e.k === 'captura') suma.set(e.sku, (suma.get(e.sku) ?? 0) + e.cantidad);
  const no_cuadran: ResultadoReconciliacion['capturas_vs_count_1']['no_cuadran'] = [];
  for (const i of l.items) {
    const m = suma.get(i.item_id) ?? 0;
    if (i.count_1 == null ? m !== 0 : Math.abs(m - i.count_1) > 1e-6) no_cuadran.push({ item_id: i.item_id, modelo: m, servicio: i.count_1 });
  }
  const serial = (x: Inconsistencia) => ({ codigo: x.codigo, motivo: x.motivo, entrada: x.entrada.k, ref: 'ref' in x.entrada ? x.entrada.ref : null });
  return {
    faltan: [...pide].filter(([k]) => !tiene.has(k)),
    sobran: [...tiene].filter(([k]) => !pide.has(k)),
    motivoDe,
    inconsistencias: r.inconsistencias.map(serial),
    no_modelado: a.no_modelado,
    capturas_vs_count_1: { renglones: l.items.length, no_cuadran },
  };
}

export async function reconciliar13(trx: Knex.Transaction, countId: string, actor: string | null): Promise<ResultadoReconciliacion> {
  const t0 = Date.now();
  await candado13(trx, countId);
  const rec = await reconstruir13(trx, countId);
  const { l, a, r } = rec;
  const d = diagnosticar13(rec);

  /*
    ⛔ `[ICR.PB.4]` **En preconteo (folio 'open', sin corte) el motor no escribe nada.** No hay foto de Kepler: el
    teórico de un renglón es el que el libro tenía cuando alguien lo encontró, y repartir contra eso mandaría a
    recontar por una diferencia que no existe. Se reconstruye igual (la lectura del estado lo necesita), pero ni
    tareas, ni cancelaciones, ni pausa: todo eso nace al cortar, con la foto del corte.

    ⛔ `[ICR.SEG.1.0]` **En un folio cerrado o cancelado, tampoco.** El cierre canceló sus recuentos vivos
    (`cancelarRecuentosVivos`) y reconstruir otra vez no debe revivirlos: el modelo todavía los pediría.
  */
  const cerrado = l.folio.status === 'reconciled' || l.folio.status === 'cancelled';
  if ((l.folio.status === 'open' && !l.folio.cut_at) || cerrado) {
    return {
      count_id: countId,
      insertadas: 0,
      canceladas: 0,
      pausa: null,
      acta: r.folio.acta(),
      veredictos: r.folio.veredictos(),
      inconsistencias: d.inconsistencias,
      no_modelado: [...d.no_modelado, cerrado
        ? `folio ${l.folio.status === 'reconciled' ? 'cerrado' : 'cancelado'}: el motor ya no reparte`
        : 'folio en preconteo: sin foto de Kepler, el motor no reparte hasta el corte'],
      capturas_vs_count_1: d.capturas_vs_count_1,
      ms: Date.now() - t0,
    };
  }

  const productoDe = new Map(l.items.map((i) => [i.item_id, i.product_id]));
  const nuevas = d.faltan.map(([, t]) => filaDeTareaNueva(t, { tenant_id: l.folio.tenant_id, count_id: countId, actor, productoDe }));
  if (nuevas.length) {
    // `[ICR.13+13.O4]` Las tareas de una tanda nacen en el orden en que el motor las pidió, un microsegundo aparte.
    // Antes cada fila tomaba `clock_timestamp()` y la fila de recuento se ordenaba en JS, con milisegundos: dentro
    // de una tanda la «más vieja» la decidía el id (al azar), o el reloj si la tanda cruzaba un milisegundo. El
    // orden del trabajo dependía del reloj, y la misma semilla no repetía el piso. Lo encontró el simulador.
    const base = (await trx.raw(`SELECT clock_timestamp()::text AS t`)).rows[0].t as string;
    await trx('commercial.inventory_count_recounts').insert(
      nuevas.map((f, i) => {
        const nace = trx.raw(`?::timestamptz + ? * interval '1 microsecond'`, [base, i]);
        return { ...f, created_at: nace, updated_at: nace };
      }),
    );
  }
  for (const [k, id] of d.sobran) {
    await trx('commercial.inventory_count_recounts')
      .where({ id, count_id: countId })
      .whereIn('status', ['pendiente', 'tomada'])
      .update({ status: 'cancelada', cancel_reason: d.motivoDe.get(k) ?? 'la reconstrucción del folio ya no la pide', updated_at: trx.raw('clock_timestamp()'), updated_by: actor });
  }

  // Alto temprano (D-F10): se pausa una vez, y no se despausa sola.
  let pausa: ResultadoReconciliacion['pausa'] = null;
  const hasta = r.folio.altoTempranoHasta();
  if (hasta !== null) {
    const fecha = new Date(a.inicio + hasta * 60000);
    if (!l.folio.paused_until) {
      await trx('commercial.inventory_counts')
        .where({ id: countId })
        .update({ paused_until: fecha, paused_reason: 'Alto temprano (D-F10): 4 de los primeros 5 contadores escalaron. Se repasan los 3 errores más frecuentes.', updated_at: trx.raw('clock_timestamp()') });
      pausa = { hasta: fecha.toISOString(), nueva: true };
    } else pausa = { hasta: new Date(l.folio.paused_until).toISOString(), nueva: false };
  }

  return {
    count_id: countId,
    insertadas: nuevas.length,
    canceladas: d.sobran.length,
    pausa,
    acta: r.folio.acta(),
    veredictos: r.folio.veredictos(),
    inconsistencias: d.inconsistencias,
    no_modelado: d.no_modelado,
    capturas_vs_count_1: d.capturas_vs_count_1,
    ms: Date.now() - t0,
  };
}
