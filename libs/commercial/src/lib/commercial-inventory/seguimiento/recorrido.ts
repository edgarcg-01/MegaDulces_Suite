/**
 * `[ICR.SEG.14]` **El recorrido por pasillos del seguimiento** (C1, regla pura; anexo §S.2, DS13–DS15).
 *
 * Edgar, 2026-12-18: «que cada pasillo sea un paso […] necesito contar primero toda la tienda y luego bodega». Hoy la
 * lista va producto por producto en orden de valor, y un producto que está en tienda y en bodega obliga a cruzar.
 *
 * Las paradas NO se siembran: salen del mapa al leer (`warehouse_bins`: zona, pasillo, `pick_sequence`), y lo único que
 * se guarda es la parada ya contada (fila hija de la tarea, lista `seguimiento_parada`). Por eso las dos preguntas que
 * importan —qué falta y cuándo cierra un producto— salen de la MISMA función (`paradasDeLaTarea`): si cada una armara
 * sus paradas a su modo, un producto podría cerrar con una ubicación sin contar.
 *
 *  · DS13: se cuenta por lugar y el sistema suma; la tarea cierra cuando todas las ubicaciones de su mapa tienen parada.
 *  · DS14: la tienda completa y luego la bodega; dentro de cada zona, por pasillo y en el orden del mapa.
 *  · DS15: lo que no tiene ubicación en el mapa (o cuya ubicación no existe en este almacén) va al último paso.
 */

/** Una ubicación del mapa del almacén, tal como la trae `commercial.warehouse_bins`. */
export interface UbicacionDelMapa {
  code: string;
  /** `T` tienda · `B` bodega · otra letra en otros almacenes · `null` sin zona. */
  zona: string | null;
  pasillo: string | null;
  pick_sequence: number | null;
}

/** Una tarea viva de la persona: el producto y dónde dice el mapa que está. */
export interface TareaDelRecorrido {
  task_id: string;
  map_bins: readonly string[];
  /**
   * `[ICR.SEG.19]` **Dónde el inventario SÍ encontró el producto.** Se usa sólo como respaldo, cuando el mapa no
   * da ninguna parada. Medido en prod el 2026-12-28 sobre 8 Esquinas (INV-2026-00031): **cero** productos con
   * lugar en el mapa, y los **538** con diferencia sin recontar sí tienen guardado dónde se contaron. Sin este
   * respaldo, la lista entera caería en el único paso «Lo que no tiene lugar» y nadie sabría dónde buscar.
   */
  counted_bins?: readonly string[] | null;
}

/** Una parada ya contada: de qué tarea y en qué ubicación (`null` = «Lo que no tiene lugar»). */
export interface ParadaContada {
  task_id: string;
  bin_code: string | null;
}

export interface Parada {
  /** `null` en el último paso: el producto no tiene lugar en el mapa. */
  bin_code: string | null;
  task_ids: string[];
}

export interface Paso {
  /** `T-A`, `B-C`… o `SIN-LUGAR`: estable, para que la pantalla no salte al recargar. */
  clave: string;
  zona: string | null;
  pasillo: string | null;
  paradas: Parada[];
}

export const PASO_SIN_LUGAR = 'SIN-LUGAR';

const llave = (c: string | null | undefined): string => String(c ?? '').trim().toUpperCase();

/** Tienda, luego bodega, luego cualquier otra zona por su letra; sin zona, al final de las zonas. */
function ordenDeZona(z: string | null): [number, string] {
  const k = llave(z);
  if (k === 'T') return [0, k];
  if (k === 'B') return [1, k];
  return k ? [2, k] : [3, ''];
}

/**
 * Las paradas que una tarea necesita para cerrar: cada ubicación de su mapa que existe en este almacén, sin repetir.
 * Si el mapa no da ninguna, se usan los lugares **donde el inventario encontró el producto**; y si tampoco hay,
 * una sola parada sin ubicación (DS15). Es la ÚNICA fuente de «qué falta» y de «ya cerró».
 *
 * ⛔ Los dos orígenes **no se suman**, se usan en orden. Sumarlos cambiaría DS13: la tarea exigiría más paradas
 * para cerrar que las que el mapa define, y un producto cerraría con reglas distintas a las que vio la persona.
 */
export function paradasDeLaTarea(t: TareaDelRecorrido, mapa: ReadonlyMap<string, UbicacionDelMapa>): (string | null)[] {
  const delMapa = enElAlmacen(t.map_bins, mapa);
  if (delMapa.length) return delMapa;
  const dondeSeConto = enElAlmacen(t.counted_bins ?? [], mapa);
  return dondeSeConto.length ? dondeSeConto : [null];
}

/** Los códigos de una lista que existen en este almacén, sin repetir y con el código tal como lo escribe el mapa. */
function enElAlmacen(bins: readonly string[], mapa: ReadonlyMap<string, UbicacionDelMapa>): string[] {
  const vistas = new Set<string>();
  const paradas: string[] = [];
  for (const b of bins) {
    const k = llave(b);
    if (!k || vistas.has(k) || !mapa.has(k)) continue;
    vistas.add(k);
    paradas.push(mapa.get(k)!.code);
  }
  return paradas;
}

/** Las paradas de la tarea que todavía no se cuentan. Vacío = la tarea cierra (DS13). */
export function paradasQueFaltan(
  t: TareaDelRecorrido,
  mapa: ReadonlyMap<string, UbicacionDelMapa>,
  contadas: readonly ParadaContada[],
): (string | null)[] {
  const hechas = new Set(contadas.filter((c) => c.task_id === t.task_id).map((c) => (c.bin_code === null ? null : llave(c.bin_code))));
  return paradasDeLaTarea(t, mapa).filter((b) => !hechas.has(b === null ? null : llave(b)));
}

/** El mapa por código, en mayúsculas y sin espacios: los códigos llegan escritos de varias formas. */
export function indexarMapa(ubicaciones: readonly UbicacionDelMapa[]): Map<string, UbicacionDelMapa> {
  const m = new Map<string, UbicacionDelMapa>();
  for (const u of ubicaciones) if (llave(u.code)) m.set(llave(u.code), u);
  return m;
}

/**
 * El recorrido de la persona: los pasos en orden (DS14), cada uno con sus paradas pendientes en el orden del mapa, y al
 * final «Lo que no tiene lugar». Un paso sin nada pendiente no aparece.
 */
export function armarRecorrido(
  tareas: readonly TareaDelRecorrido[],
  mapa: ReadonlyMap<string, UbicacionDelMapa>,
  contadas: readonly ParadaContada[],
): Paso[] {
  const porUbicacion = new Map<string, string[]>();
  const sinLugar: string[] = [];
  for (const t of tareas) {
    for (const b of paradasQueFaltan(t, mapa, contadas)) {
      if (b === null) sinLugar.push(t.task_id);
      else porUbicacion.set(llave(b), [...(porUbicacion.get(llave(b)) ?? []), t.task_id]);
    }
  }

  const ubicaciones = [...porUbicacion.keys()].map((k) => mapa.get(k)!);
  ubicaciones.sort((a, b) => {
    const [za, la] = ordenDeZona(a.zona);
    const [zb, lb] = ordenDeZona(b.zona);
    if (za !== zb) return za - zb;
    if (la !== lb) return la < lb ? -1 : 1;
    const pa = llave(a.pasillo);
    const pb = llave(b.pasillo);
    if (pa !== pb) return pa === '' ? 1 : pb === '' ? -1 : pa < pb ? -1 : 1;
    const sa = a.pick_sequence ?? Number.POSITIVE_INFINITY;
    const sb = b.pick_sequence ?? Number.POSITIVE_INFINITY;
    if (sa !== sb) return sa - sb;
    return llave(a.code) < llave(b.code) ? -1 : llave(a.code) > llave(b.code) ? 1 : 0;
  });

  const pasos: Paso[] = [];
  for (const u of ubicaciones) {
    const clave = `${llave(u.zona) || '?'}-${llave(u.pasillo) || '?'}`;
    let paso = pasos[pasos.length - 1];
    if (!paso || paso.clave !== clave) {
      paso = { clave, zona: u.zona, pasillo: u.pasillo, paradas: [] };
      pasos.push(paso);
    }
    paso.paradas.push({ bin_code: u.code, task_ids: porUbicacion.get(llave(u.code))! });
  }
  if (sinLugar.length) pasos.push({ clave: PASO_SIN_LUGAR, zona: null, pasillo: null, paradas: [{ bin_code: null, task_ids: sinLugar }] });
  return pasos;
}

/** Un paso ya armado para la pantalla: sólo lo que hace falta para ordenar. */
interface PasoOrdenable {
  stops: { task_ids: string[] }[];
}

/** `[ICR.SEG.22]` Las tareas en el orden en que la pantalla las mostraría, sin repetir. */
export function ordenDeAtencion(pasos: readonly PasoOrdenable[]): string[] {
  return [...new Set(pasos.flatMap((p) => p.stops.flatMap((s) => s.task_ids)))];
}

/**
 * `[ICR.SEG.22]` **La pantalla muestra el producto que el servidor acaba de apartar.** Ella pinta la primera tarea de la
 * primera parada, así que esa posición es del apartado; lo demás conserva su orden (DS14). `ajenas` son las que otra
 * persona ganó entre leer la lista y apartar: salen de la ruta, o la pantalla las volvería a ofrecer.
 */
export function rutaConElApartado<P extends PasoOrdenable>(pasos: readonly P[], apartado: string | null, ajenas: ReadonlySet<string>): P[] {
  const limpios = pasos
    .map((p) => ({ ...p, stops: p.stops.map((s) => ({ ...s, task_ids: s.task_ids.filter((id) => !ajenas.has(id)) })).filter((s) => s.task_ids.length) }))
    .filter((p) => p.stops.length) as P[];
  if (!apartado) return limpios;
  const i = limpios.findIndex((p) => p.stops.some((s) => s.task_ids.includes(apartado)));
  if (i < 0) return limpios;
  const paso = limpios[i];
  const j = paso.stops.findIndex((s) => s.task_ids.includes(apartado));
  const parada = { ...paso.stops[j], task_ids: [apartado, ...paso.stops[j].task_ids.filter((id) => id !== apartado)] };
  return [{ ...paso, stops: [parada, ...paso.stops.filter((_, k) => k !== j)] }, ...limpios.filter((_, k) => k !== i)];
}

/**
 * DS19 (Edgar, 18-dic): **el recorrido terminó** cuando ya no queda ninguna parada de un producto que se puede contar.
 * Hasta entonces ningún producto cierra, aunque ya tenga contadas todas sus ubicaciones del mapa: un producto de tienda
 * que aparece en la bodega todavía se suma con «Lo vi en otro lugar». Un producto que no se puede contar (sin unidad en
 * Kepler) no detiene el final: se queda vivo para Prevención.
 */
export function terminoElRecorrido(pasos: readonly { stops: readonly { task_ids: readonly string[] }[] }[], contables: ReadonlySet<string>): boolean {
  return !pasos.some((p) => p.stops.some((s) => s.task_ids.some((id) => contables.has(id))));
}
