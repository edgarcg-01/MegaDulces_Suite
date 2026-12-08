/**
 * `[ICR.13+13.O6.C1]` Lo que la base registró de un folio 13+13, convertido en la configuración del modelo y en
 * sus entradas EN ORDEN DE TIEMPO (`repeticion.ts`).
 *
 * El modelo trabaja con los ids de la base, sin traducir: anaquel = `aisle_id` (el rack), nivel = `bin_id`,
 * producto = `item_id` (el renglón del folio; Kepler es su `expected_qty`) y persona = `user_id`.
 *
 * Dos partes, como `bitacora-de-la-base.ts`:
 *  · `leerParaRepetir()` — sólo lectura. Lo único que toca la base.
 *  · `armarRepeticion()` — puro. No decide nada: copia, ordena y DECLARA lo que no puede representar.
 *
 * ⛔ Lo que NO entra al modelo, y se declara en `no_modelado` (nunca se dibuja como cero):
 *  · capturas sin nivel (el montón) o en un nivel que no está en el croquis activo;
 *  · capturas de un recontador (no puede ser contador y recontador a la vez);
 *  · anaqueles sin niveles y el montón sin rack (el 13+13 cuenta por nivel);
 *  · vueltas distintas de la 1 (el 13+13 es de una sola vuelta ciega).
 *
 * ⛔ `[ICR.13+13.O8]` **La cantidad de una captura es `quantity_native`, no `quantity`.** `quantity` es lo que se
 * TECLEÓ, en la unidad que eligió quien contó («7» cajas); `quantity_native` es eso convertido a la unidad de Kepler
 * («70»), y es lo que el servicio suma en `count_1`. Hasta el 2026-12-06 aquí se leía `quantity`: todo lo tecleado en
 * cajas se comparaba contra Kepler sin convertir y se iba a recontar. Lo halló el plan B al correr sobre el folio
 * real de Yurécuaro (226 renglones con unidad distinta de la nativa); el simulador nunca tecleaba en cajas.
 * Una captura SIN EQUIVALENCIA (con unidad y `unit_factor` nulo, `[ICR.M55]`) entra con el número tal como se tecleó —es lo que
 * el servicio tiene en `count_1`— y se DECLARA: no coincidirá con Kepler y saldrá a recuento, que es su remedio.
 *
 * ⚠️ El orden es el de las horas que escribió la base. Dos escrituras que corren a la vez pueden quedar en un
 * orden distinto del real por milisegundos (una transacción toma su hora al EMPEZAR). El reconciliador compara
 * estado deseado contra estado real, así que eso se corrige en la siguiente reconciliación; se declara aquí.
 */
import type { Knex } from 'knex';
import { capturasVivasConNivel, MISMO_RACK, NIVEL_ACTIVO, type CapturaConNivel } from '../niveles-del-rack';
import { VACIO, type ConfiguracionFolio, type Persona, type Sku } from './modelo';
import { leerParametrosDelMetodo } from './metodo';
import type { Entrada } from './repeticion';

/** Las listas de tarea del 13+13 en `inventory_count_recounts`. */
export const LISTAS_13 = ['dirigido', 'tercer_conteo', 'busqueda', 'muestra', 'recuento_completo', 'escalamiento', 'anaquel', 'barrido', 'barrido_hallazgo'] as const;

export interface FilaDeTarea {
  id: string;
  list: string;
  status: string | null;
  item_id: string | null;
  bin_id: string | null;
  aisle_id: string | null;
  sample_round: number | null;
  reviewed_user_id: string | null;
  excluded_user_ids: string[] | null;
  taken_by: string | null;
  taken_at: Date | string | null;
  recounted_by: string | null;
  recounted_at: Date | string | null;
  quantity: number | null;
  parent_id: string | null;
  cancel_reason: string | null;
  created_at: Date | string;
  /**
   * `[ICR.13+13.O4]` El lugar en la fila: 0 es la más vieja. Lo ordena la BASE (`created_at, id`, con sus
   * microsegundos); en JS una fecha sólo tiene milisegundos y dos tareas de la misma tanda empataban.
   */
  orden: number;
}

export interface LecturaParaRepetir {
  folio: {
    id: string;
    tenant_id: string;
    folio: string;
    status: string;
    method: string;
    method_params: unknown;
    sample_seed: string | null;
    started_at: Date | string | null;
    created_at: Date | string;
    paused_until: Date | string | null;
    /** `[ICR.PB.4]` La hora de corte; `null` = el folio sigue en preconteo (sin foto). */
    cut_at?: Date | string | null;
  };
  /** `[ICR.13+13.RC]` `full_recount_*`: la orden del supervisor de recontar todo lo de ese contador (sin la columna, ausente). */
  roles: { user_id: string; rol: string; work_finished_at: Date | string | null; full_recount_ordered_by?: string | null; full_recount_ordered_at?: Date | string | null }[];
  niveles: { aisle_id: string; bin_id: string }[];
  racks: {
    aisle_id: string | null;
    pass: number;
    status: string;
    finished_by: string | null;
    finished_at: Date | string | null;
    /** `[ICR.PB.4]` El sello de un anaquel preconteado (`null` = sin revisar, o la base sin la columna). */
    seal_status?: string | null;
  }[];
  items: { item_id: string; product_id: string | null; expected_qty: number | null; count_1: number | null }[];
  /** Con `unit` y `unit_factor` nulo = la captura quedó SIN EQUIVALENCIA a la unidad de Kepler (`[ICR.M55]`). */
  capturas: (CapturaConNivel & { unit?: string | null; unit_factor?: number | null })[];
  vacios: { aisle_id: string; bin_id: string; declared_by: string; declared_at: Date | string }[];
  vistas: { user_id: string; product_id: string | null; seen_at: Date | string }[];
  tareas: FilaDeTarea[];
}

const num = (v: unknown): number | null => (v == null ? null : Number(v));
const ms = (v: Date | string): number => (v instanceof Date ? v.getTime() : new Date(v).getTime());

/** `[ICR.PB.4]` ¿La base ya guarda el sello del anaquel? */
export async function selloExiste(db: Knex | Knex.Transaction): Promise<boolean> {
  const { rows } = (await db.raw(
    `SELECT EXISTS (SELECT 1 FROM pg_attribute WHERE attrelid = to_regclass('commercial.inventory_count_rack_state') AND attname = 'seal_status' AND NOT attisdropped) AS ok`,
  )) as { rows: { ok: boolean }[] };
  return !!rows[0]?.ok;
}

/** `[ICR.13+13.RC]` ¿La base ya guarda la orden de recuento completo del supervisor? */
export async function ordenDeRecuentoExiste(db: Knex | Knex.Transaction): Promise<boolean> {
  const { rows } = (await db.raw(
    `SELECT EXISTS (SELECT 1 FROM pg_attribute WHERE attrelid = to_regclass('commercial.inventory_count_assignments') AND attname = 'full_recount_ordered_at' AND NOT attisdropped) AS ok`,
  )) as { rows: { ok: boolean }[] };
  return !!rows[0]?.ok;
}

/** Sólo lectura. La transacción y el tenant los pone quien llama (RLS). */
export async function leerParaRepetir(db: Knex | Knex.Transaction, countId: string): Promise<LecturaParaRepetir> {
  const folio = await db('commercial.inventory_counts')
    .where({ id: countId })
    .first('id', 'tenant_id', 'folio', 'status', 'method', 'method_params', 'sample_seed', 'started_at', 'created_at', 'paused_until', 'cut_at');
  if (!folio) throw new Error(`folio ${countId} no existe`);
  // `[ICR.13+13.RC]` La orden del supervisor sólo se lee si la base ya tiene la columna (migración 20261207174528).
  const conOrden = await ordenDeRecuentoExiste(db);
  const roles = await db('commercial.inventory_count_assignments')
    .where({ count_id: countId })
    .select('user_id', 'assignment_role as rol', 'work_finished_at', ...(conOrden ? ['full_recount_ordered_by', 'full_recount_ordered_at'] : []));
  const niveles = (
    await db.raw(
      `SELECT DISTINCT s.aisle_id, b.id AS bin_id
         FROM commercial.inventory_count_rack_state s
         JOIN commercial.warehouse_bins r ON r.id = s.aisle_id AND r.rack IS NOT NULL
         JOIN commercial.warehouse_bins b ON ${MISMO_RACK} AND ${NIVEL_ACTIVO}
        WHERE s.count_id = ? AND s.pass = 1`,
      [countId],
    )
  ).rows as LecturaParaRepetir['niveles'];
  // `[ICR.PB.4]` El sello sólo se lee si la base ya tiene la columna (migración 20261207155641).
  const conSello = await selloExiste(db);
  const racks = await db('commercial.inventory_count_rack_state')
    .where({ count_id: countId })
    .select('aisle_id', 'pass', 'status', 'finished_by', 'finished_at', ...(conSello ? ['seal_status'] : []));
  const items = (await db('commercial.inventory_count_items').where({ count_id: countId }).select('id as item_id', 'product_id', 'expected_qty', 'count_1')).map(
    (r: Record<string, unknown>) => ({ item_id: r['item_id'] as string, product_id: (r['product_id'] as string) ?? null, expected_qty: num(r['expected_qty']), count_1: num(r['count_1']) }),
  );
  const capturas = (
    await db('commercial.inventory_count_scan_log')
      .where({ count_id: countId })
      .orderBy([{ column: 'applied_at' }, { column: 'scan_uuid' }])
      .select('scan_uuid', 'item_id', 'slot', 'aisle_id', 'applied_by', 'applied_at', 'quantity_native', 'unit', 'unit_factor', 'capture_kind', 'undoes_scan_uuid', 'bin_id')
  ).map((r: Record<string, unknown>) => ({ ...(r as unknown as CapturaConNivel), scan_uuid: String(r['scan_uuid']), unit: (r['unit'] as string) ?? null, unit_factor: num(r['unit_factor']) }));
  const vacios = await db('commercial.inventory_count_level_state').where({ count_id: countId, pass: 1, empty: true }).select('aisle_id', 'bin_id', 'declared_by', 'declared_at');
  const vistas = await db('commercial.inventory_count_book_views').where({ count_id: countId }).select('user_id', 'product_id', 'seen_at');
  const tareas = (
    await db('commercial.inventory_count_recounts')
      .where({ count_id: countId })
      .whereIn('list', LISTAS_13 as unknown as string[])
      .orderBy([{ column: 'created_at' }, { column: 'id' }])
      .select(
        'id',
        'list',
        'status',
        'item_id',
        'bin_id',
        'aisle_id',
        'sample_round',
        'reviewed_user_id',
        'excluded_user_ids',
        'taken_by',
        'taken_at',
        'recounted_by',
        'recounted_at',
        'quantity',
        'parent_id',
        'cancel_reason',
        'created_at',
      )
  ).map((r: Record<string, unknown>, orden: number) => ({ ...(r as unknown as FilaDeTarea), quantity: num(r['quantity']), sample_round: num(r['sample_round']), orden }));
  return { folio, roles, niveles, racks, items, capturas, vacios, vistas, tareas };
}

/** La llave de contenido de una fila de tarea de la base (la misma que `llaveDeTarea` da para el modelo). */
export function llaveDeFila(f: Pick<FilaDeTarea, 'list' | 'item_id' | 'bin_id' | 'aisle_id'>, anaquelDeNivel: ReadonlyMap<string, string>): string | null {
  switch (f.list) {
    case 'dirigido':
    case 'tercer_conteo':
    case 'busqueda':
      return f.item_id ? `${f.list}|${f.item_id}` : null;
    case 'barrido':
      return f.aisle_id ? `barrido|${f.aisle_id}` : null;
    case 'muestra':
    case 'recuento_completo':
    case 'escalamiento':
    case 'anaquel': {
      const a = f.bin_id ? anaquelDeNivel.get(f.bin_id) : undefined;
      return a ? `${f.list}|${a}|${f.bin_id}|${f.item_id ?? VACIO}` : null;
    }
    default:
      return null;
  }
}

export interface RepeticionArmada {
  cfg: ConfiguracionFolio;
  entradas: Entrada[];
  no_modelado: string[];
  /** bin_id → aisle_id (el croquis activo). */
  anaquelDeNivel: Map<string, string>;
  /** El minuto del folio de una hora (lo que el modelo llama `en`). */
  minuto: (t: Date | string) => number;
  /** El inicio del folio, en milisegundos (para volver del minuto a una hora). */
  inicio: number;
}

/** Puro: la configuración y las entradas, en orden. */
export function armarRepeticion(l: LecturaParaRepetir): RepeticionArmada {
  const no_modelado: string[] = [];
  const m = leerParametrosDelMetodo(l.folio.method_params);
  if (!l.folio.sample_seed?.trim()) throw new Error(`folio ${l.folio.folio}: 13+13 sin semilla`);
  const inicio = ms(l.folio.started_at ?? l.folio.created_at);
  const minuto = (t: Date | string) => (ms(t) - inicio) / 60000;

  // El croquis: los anaqueles de la vuelta 1 con sus niveles activos.
  const nivelesDe = new Map<string, string[]>();
  const anaquelDeNivel = new Map<string, string>();
  for (const n of l.niveles) {
    nivelesDe.set(n.aisle_id, [...(nivelesDe.get(n.aisle_id) ?? []), n.bin_id]);
    anaquelDeNivel.set(n.bin_id, n.aisle_id);
  }
  const racks1 = l.racks.filter((r) => r.pass === 1);
  for (const r of l.racks) if (r.pass !== 1) no_modelado.push(`vuelta ${r.pass} de ${r.aisle_id ?? 'montón'}: el 13+13 es de una sola vuelta`);
  const anaqueles: { id: string; niveles: string[] }[] = [];
  for (const r of racks1) {
    if (!r.aisle_id) {
      no_modelado.push('el montón sin rack: el 13+13 cuenta por nivel');
      continue;
    }
    const nv = nivelesDe.get(r.aisle_id);
    if (!nv?.length) {
      no_modelado.push(`anaquel ${r.aisle_id} sin niveles activos en el croquis`);
      continue;
    }
    anaqueles.push({ id: r.aisle_id, niveles: [...nv].sort() });
  }
  anaqueles.sort((a, b) => (a.id < b.id ? -1 : 1));
  const enElCroquis = new Set(anaqueles.map((a) => a.id));

  // Kepler: la foto del corte, por renglón del folio.
  const kepler: Record<Sku, number> = {};
  for (const i of l.items) if (i.expected_qty != null) kepler[i.item_id] = i.expected_qty;

  // Roles. ⛔ Quien capturó sin ser contador también contó: entra como contador (su muestra se sortea igual),
  // salvo que sea recontador, que no puede ser las dos cosas.
  const deRol = (r: string) => l.roles.filter((x) => x.rol === r).map((x) => x.user_id);
  const recontadores = [...new Set(deRol('recounter'))].sort();
  const supervisores = [...new Set(deRol('supervisor'))].sort();
  const contadores = new Set(deRol('counter').filter((u) => !recontadores.includes(u)));
  for (const u of deRol('counter')) if (recontadores.includes(u)) no_modelado.push(`${u} es contador Y recontador: queda como recontador`);

  type Ordenada = { t: number; o: number; id: string; e: Entrada };
  const lista: Ordenada[] = [];
  const poner = (t: Date | string, o: number, id: string, e: Entrada) => lista.push({ t: ms(t), o, id, e });

  // 1 · Capturas vivas (el mismo pliegue que el servicio), en su nivel.
  for (const c of capturasVivasConNivel(l.capturas.filter((x) => x.slot === 'count_1'))) {
    const nivel = c.bin_id ?? null;
    const anaquel = nivel ? anaquelDeNivel.get(nivel) : undefined;
    if (!nivel || !anaquel || !enElCroquis.has(anaquel)) {
      no_modelado.push(`captura ${c.scan_uuid} fuera de un nivel del croquis`);
      continue;
    }
    // ⛔ La cantidad es la CONVERTIDA a la unidad de Kepler (la que el servicio suma en count_1), no la tecleada.
    const cantidad = num(c.quantity_native);
    if (cantidad == null) continue; // el pliegue ya las saca (una captura sin cantidad no cuenta)
    if (c.unit && c.unit_factor === null) no_modelado.push(`captura ${c.scan_uuid} sin equivalencia a la unidad de Kepler: entra con el número tal como se tecleó`);
    const por = c.applied_by ?? '—';
    if (recontadores.includes(por)) {
      no_modelado.push(`captura ${c.scan_uuid} de ${por}, que es recontador`);
      continue;
    }
    contadores.add(por);
    poner(c.applied_at, 1, c.scan_uuid, { k: 'captura', en: minuto(c.applied_at), envio: `db:${c.scan_uuid}`, por, anaquel, nivel, sku: c.item_id, cantidad });
  }
  for (const c of l.capturas) if (c.slot !== 'count_1') no_modelado.push(`captura ${c.scan_uuid} en ${c.slot}`);

  // 2 · Niveles declarados vacíos.
  for (const v of l.vacios) {
    if (!enElCroquis.has(v.aisle_id) || anaquelDeNivel.get(v.bin_id) !== v.aisle_id) {
      no_modelado.push(`vacío de ${v.bin_id} fuera del croquis`);
      continue;
    }
    contadores.add(v.declared_by);
    poner(v.declared_at, 2, v.bin_id, { k: 'vacio', en: minuto(v.declared_at), por: v.declared_by, anaquel: v.aisle_id, nivel: v.bin_id });
  }

  // 3 · Anaqueles cerrados.
  for (const r of racks1) {
    if (r.status !== 'done' || !r.aisle_id || !enElCroquis.has(r.aisle_id)) continue;
    if (!r.finished_at) {
      no_modelado.push(`anaquel ${r.aisle_id} cerrado sin hora`);
      continue;
    }
    poner(r.finished_at, 3, r.aisle_id, { k: 'cierre', en: minuto(r.finished_at), por: r.finished_by ?? '—', anaquel: r.aisle_id });
  }

  // 4 · Contadores que la cola dio por terminados.
  for (const x of l.roles) {
    if (x.rol !== 'counter' || !x.work_finished_at || !contadores.has(x.user_id)) continue;
    poner(x.work_finished_at, 4, x.user_id, { k: 'termino', en: minuto(x.work_finished_at), persona: x.user_id });
  }

  // 4b · `[ICR.13+13.RC]` El supervisor ordenó recontar todo lo de un contador. Va DESPUÉS de su término (o = 8).
  for (const x of l.roles) {
    if (x.rol !== 'counter' || !x.full_recount_ordered_at || !x.full_recount_ordered_by) continue;
    poner(x.full_recount_ordered_at, 8, x.user_id, { k: 'ordenar_recuento', en: minuto(x.full_recount_ordered_at), persona: x.user_id, por: x.full_recount_ordered_by });
  }

  // 5 · Quién vio el teórico (producto NULL = la lista completa: deja de ser ciego para todo).
  const itemDeProducto = new Map(l.items.filter((i) => i.product_id).map((i) => [i.product_id!, i.item_id]));
  const todos = [...new Set([...Object.keys(kepler), ...l.capturas.map((c) => c.item_id)])].sort();
  for (const v of l.vistas) {
    const skus = v.product_id ? [itemDeProducto.get(v.product_id)].filter((x): x is string => !!x) : todos;
    if (v.product_id && !skus.length) no_modelado.push(`vista del teórico de un producto fuera del folio (${v.product_id})`);
    for (const s of skus) poner(v.seen_at, 5, `${v.user_id}|${s}`, { k: 'ver_teorico', en: minuto(v.seen_at), por: v.user_id, sku: s });
  }

  // 6, 7 · Recuentos: tomar, y lo que se hizo.
  const hijos = new Map<string, FilaDeTarea[]>();
  for (const f of l.tareas) if (f.list === 'barrido_hallazgo' && f.parent_id) hijos.set(f.parent_id, [...(hijos.get(f.parent_id) ?? []), f]);
  for (const f of l.tareas) {
    if (f.list === 'barrido_hallazgo') continue;
    const llave = llaveDeFila(f, anaquelDeNivel);
    if (!llave) {
      no_modelado.push(`tarea ${f.id} (${f.list}) sin llave: le falta producto, nivel o anaquel del croquis`);
      continue;
    }
    if (f.taken_by && f.taken_at) poner(f.taken_at, 6, f.id, { k: 'tomar', en: minuto(f.taken_at), ref: f.id, llave, por: f.taken_by });
    if (f.status !== 'hecha') continue;
    if (!f.recounted_at || !f.recounted_by) {
      no_modelado.push(`tarea ${f.id} hecha sin quién o sin hora`);
      continue;
    }
    const en = minuto(f.recounted_at);
    const por: Persona = f.recounted_by;
    if (f.list === 'busqueda') poner(f.recounted_at, 7, f.id, { k: 'busqueda', en, ref: f.id, por, encontrado: f.quantity ?? 0 });
    else if (f.list === 'barrido')
      poner(f.recounted_at, 7, f.id, {
        k: 'barrido',
        en,
        ref: f.id,
        por,
        vistos: (hijos.get(f.id) ?? []).filter((h) => h.item_id && h.bin_id && h.quantity != null).map((h) => ({ nivel: h.bin_id!, sku: h.item_id!, cantidad: h.quantity! })),
      });
    else poner(f.recounted_at, 7, f.id, { k: 'recuento', en, ref: f.id, por, cantidad: f.quantity ?? NaN });
  }

  lista.sort((a, b) => a.t - b.t || a.o - b.o || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));

  // `[ICR.PB.4]` El preconteo: lo que se cerró y se capturó ANTES del corte. Sin corte no hay preconteo que separar.
  const corte = l.folio.cut_at ? ms(l.folio.cut_at) : null;
  const sellosPendientes =
    corte === null
      ? []
      : racks1
          .filter((r) => r.aisle_id && enElCroquis.has(r.aisle_id) && r.status === 'done' && r.finished_at && ms(r.finished_at) < corte && !r.seal_status)
          .map((r) => r.aisle_id!)
          .sort();
  const precontadores =
    corte === null
      ? []
      : [...new Set(capturasVivasConNivel(l.capturas.filter((x) => x.slot === 'count_1')).filter((c) => c.applied_by && ms(c.applied_at) < corte).map((c) => c.applied_by!))].sort();

  const cfg: ConfiguracionFolio = {
    folio: l.folio.folio,
    semilla: l.folio.sample_seed!,
    anaqueles,
    kepler,
    contadores: [...contadores].sort(),
    recontadores,
    supervisores,
    firmante: m.firmante_user_id ?? '—',
    parametros: m.parametros,
    ...(sellosPendientes.length ? { sellosPendientes } : {}),
    ...(precontadores.length ? { precontadores } : {}),
  };
  return { cfg, entradas: lista.map((x) => x.e), no_modelado, anaquelDeNivel, minuto, inicio };
}
