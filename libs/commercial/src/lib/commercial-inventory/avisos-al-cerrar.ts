import type { Knex } from 'knex';
import { capturasVivasConNivel, type CapturaConNivel } from './niveles-del-rack';

/**
 * ⭐⭐ `[ICR.8E.13]` `[ICR.8E.17]` **Lo que se pregunta antes de cerrar un anaquel.**
 *
 * Inventario del 27-dic: tres anaqueles de bodega se cerraron con los mismos productos y las mismas cantidades, por
 * dos personas, y nadie lo vio hasta el final. Y un nivel se cerró con productos saltados.
 *
 * Son PREGUNTAS, no prohibiciones: la persona está frente al anaquel y puede contestar que sí es otra mercancía. El
 * servidor sólo pregunta a la pantalla que sabe contestar (manda `confirmados`, aunque sea vacío); un teléfono con la
 * versión anterior cierra como siempre, y el supervisor ve el par repetido en su panel (`por-revisar.ts`).
 *
 * ⛔ El conteo sigue ciego: aquí no viaja ni una cantidad ni lo que dice Kepler. Se nombra el otro anaquel y los
 * productos que el MAPA pone en el nivel.
 */
export const CONFIRMA_EL_CIERRE = 'CONFIRMA_EL_CIERRE';

/**
 * Cuándo dos anaqueles son «el mismo»: al menos 5 productos con la misma cantidad, y que sean el 60 % o más del que
 * menos productos tiene. Medido con todos los pares de los dos inventarios 13+13 reales: los repetidos dan de 0.83 a
 * 1.00 y todos los demás, 0.15 o menos. No hay ningún par en medio.
 */
export const IGUALES_MINIMO = 5;
export const IGUALES_PARTE = 0.6;

/** Lo contado en un anaquel: producto → cantidad en su unidad base. */
export type ContadoEnAnaquel = ReadonlyMap<string, number>;

export interface AnaquelParecido {
  aisle_id: string;
  iguales: number;
}

const igual = (a: number, b: number): boolean => Math.abs(a - b) <= 0.0005;

/** ¿Son el mismo? Devuelve cuántos productos coinciden, o `null`. Puro. */
export function anaquelesIguales(a: ContadoEnAnaquel, b: ContadoEnAnaquel): number | null {
  const [chico, grande] = a.size <= b.size ? [a, b] : [b, a];
  if (chico.size < IGUALES_MINIMO) return null;
  let iguales = 0;
  for (const [producto, cantidad] of chico) {
    const otra = grande.get(producto);
    // Dos «no hay» no son una coincidencia: no dicen nada de la mercancía.
    if (otra !== undefined && cantidad !== 0 && igual(cantidad, otra)) iguales++;
  }
  return iguales >= IGUALES_MINIMO && iguales >= chico.size * IGUALES_PARTE ? iguales : null;
}

/** De lo capturado en una vuelta, qué tiene cada anaquel. Con el mismo pliegue de capturas vivas que el cierre. */
export function contadoPorAnaquel(filas: readonly CapturaConNivel[]): Map<string, Map<string, number>> {
  const r = new Map<string, Map<string, number>>();
  for (const f of capturasVivasConNivel(filas)) {
    if (!f.aisle_id) continue;
    const m = r.get(f.aisle_id) ?? new Map<string, number>();
    m.set(f.item_id, (m.get(f.item_id) ?? 0) + Number(f.quantity_native));
    r.set(f.aisle_id, m);
  }
  return r;
}

/** El anaquel que más se le parece a éste, si alguno es «el mismo». */
export function elMasParecido(aisleId: string, todos: ReadonlyMap<string, ContadoEnAnaquel>): AnaquelParecido | null {
  const mio = todos.get(aisleId);
  if (!mio) return null;
  let mejor: AnaquelParecido | null = null;
  for (const [otro, suyo] of todos) {
    if (otro === aisleId) continue;
    const iguales = anaquelesIguales(mio, suyo);
    if (iguales !== null && (!mejor || iguales > mejor.iguales)) mejor = { aisle_id: otro, iguales };
  }
  return mejor;
}

/** Los pares de anaqueles iguales del folio, cada par una vez. */
export function paresIguales(todos: ReadonlyMap<string, ContadoEnAnaquel>): { a: string; b: string; iguales: number }[] {
  const ids = [...todos.keys()];
  const r: { a: string; b: string; iguales: number }[] = [];
  for (let i = 0; i < ids.length; i++)
    for (let j = i + 1; j < ids.length; j++) {
      const iguales = anaquelesIguales(todos.get(ids[i])!, todos.get(ids[j])!);
      if (iguales !== null) r.push({ a: ids[i], b: ids[j], iguales });
    }
  return r.sort((x, y) => y.iguales - x.iguales);
}

/** Todas las capturas de una vuelta del folio, en el orden que pide el pliegue. */
export async function capturasDeLaVuelta(trx: Knex | Knex.Transaction, countId: string, pass: number): Promise<CapturaConNivel[]> {
  return trx('commercial.inventory_count_scan_log')
    .where({ count_id: countId, slot: `count_${pass}` })
    .orderBy('applied_at', 'asc')
    .orderBy('scan_uuid', 'asc')
    .select('scan_uuid', 'item_id', 'slot', 'aisle_id', 'applied_by', 'applied_at', 'quantity_native', 'capture_kind', 'undoes_scan_uuid', 'bin_id');
}

/** El código con el que la gente conoce un anaquel (`BB01`): el de su etiqueta sin el nivel. */
export async function nombresDeAnaqueles(trx: Knex | Knex.Transaction, ids: readonly string[]): Promise<Map<string, string>> {
  if (!ids.length) return new Map();
  const filas: { id: string; code: string | null; zona: string | null; pasillo: string | null; rack: number | null }[] = await trx('commercial.warehouse_bins')
    .whereIn('id', [...ids])
    .select('id', 'code', 'zona', 'pasillo', 'rack');
  return new Map(filas.map((f) => [f.id, nombreDeAnaquel(f)]));
}

/** Puro: `{zona:'B', pasillo:'B', rack:1, code:'BB011'}` → `BB01` (la base guarda el número sin el cero). Sin esas partes, el código tal cual. */
export function nombreDeAnaquel(f: { code: string | null; zona: string | null; pasillo: string | null; rack: number | null }): string {
  const corto = f.rack === null ? '' : `${f.zona ?? ''}${f.pasillo ?? ''}${String(f.rack).padStart(2, '0')}`;
  if (f.code && corto && f.code.startsWith(corto)) return corto;
  return f.code ?? 'sin código';
}

/** Una pregunta del cierre. `clave` es lo que la pantalla regresa en `confirmados`. */
export interface AvisoAlCerrar {
  clave: string;
  tipo: 'igual_a_otro' | 'nivel_vacio_con_mapa';
  texto: string;
  /** `nivel_vacio_con_mapa`: el nivel y lo que el mapa pone ahí. */
  bin_id?: string;
  productos?: string[];
}

/** Las preguntas que todavía nadie contestó. Puro. */
export function sinConfirmar(avisos: readonly AvisoAlCerrar[], confirmados: readonly string[]): AvisoAlCerrar[] {
  const ya = new Set(confirmados);
  return avisos.filter((a) => !ya.has(a.clave));
}

const PRODUCTOS_EN_EL_AVISO = 5;

/** Lo que hay que preguntar antes de cerrar este anaquel. `vacios` = los niveles que quedan declarados vacíos. */
export async function avisosAlCerrar(
  trx: Knex | Knex.Transaction,
  p: { countId: string; aisleId: string; pass: number; vacios: readonly { bin_id: string; code: string }[] },
): Promise<AvisoAlCerrar[]> {
  const avisos: AvisoAlCerrar[] = [];
  const parecido = elMasParecido(p.aisleId, contadoPorAnaquel(await capturasDeLaVuelta(trx, p.countId, p.pass)));
  if (parecido) {
    const nombre = (await nombresDeAnaqueles(trx, [parecido.aisle_id])).get(parecido.aisle_id) ?? 'otro anaquel';
    avisos.push({
      clave: `igual:${parecido.aisle_id}`,
      tipo: 'igual_a_otro',
      texto: `Esto es igual a lo contado en ${nombre}: ${parecido.iguales} productos con la misma cantidad. ¿Es otra mercancía?`,
    });
  }
  if (p.vacios.length) {
    const { rows } = (await trx.raw(
      `SELECT v.bin_id::text AS bin_id, p.nombre
         FROM commercial.v_product_bin_location v
         JOIN catalog.products p ON p.id = v.product_id
        WHERE v.bin_id = ANY(?::uuid[])
        GROUP BY v.bin_id, p.nombre
        ORDER BY p.nombre`,
      [p.vacios.map((n) => n.bin_id)],
    )) as { rows: { bin_id: string; nombre: string }[] };
    for (const n of p.vacios) {
      const suyos = rows.filter((x) => x.bin_id === n.bin_id).map((x) => x.nombre);
      if (!suyos.length) continue;
      avisos.push({
        clave: `vacio:${n.bin_id}`,
        tipo: 'nivel_vacio_con_mapa',
        texto: `${n.code}: ahí suele haber ${suyos.length === 1 ? 'un producto' : `${suyos.length} productos`}. ¿Está vacío?`,
        bin_id: n.bin_id,
        productos: suyos.slice(0, PRODUCTOS_EN_EL_AVISO),
      });
    }
  }
  return avisos;
}
