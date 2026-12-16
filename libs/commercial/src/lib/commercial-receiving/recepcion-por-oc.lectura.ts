import { esNumeroDeCaja } from '@megadulces/contracts/http/codigo-de-barras';
import { resolverCodigo, type KdiiFila } from '../shared/kdii-codigo';

/**
 * `[PQ.112.13]` Qué es lo que se escaneó en el andén, **dentro de una OC** (E2a, anexo R §9b). Puro: el servicio le
 * pasa las fichas de la sucursal que traen ese código, los productos de la OC y las ligas vivas del código.
 *
 * El orden decide quién manda:
 *  1. El número de una caja que ya tiene etiqueta de la Suite (DR21): no es un producto nuevo, es una caja ya contada.
 *  2. La ficha de Kepler (`kdii`): si el código está en un solo producto, es ése; si está en varios, gana el de la OC;
 *     si aun así son varios, la persona escoge (no se adivina, M7).
 *  3. La liga que hizo quien recibe (DR20), aunque Compras no la haya confirmado: el andén no se detiene.
 *     La ficha gana sobre la liga: cuando Compras da de alta el código en Kepler, la liga ya no hace falta.
 *  4. Si nada lo conoce, la persona lo liga a un producto de la OC.
 *
 * Que el producto venga o no en la OC NO detiene nada: se marca `fuera_de_oc` y se registra (DR26).
 */
export interface LigaViva {
  barcode: string;
  sku: string;
  estado: 'pendiente' | 'confirmado';
}

export type LecturaResuelta =
  | { tipo: 'producto'; sku: string; nombre: string | null; liga_pendiente: boolean; fuera_de_oc: boolean }
  | { tipo: 'ambiguo'; candidatos: Array<{ sku: string; nombre: string | null }> }
  | { tipo: 'desconocido'; codigo: string }
  | { tipo: 'caja_etiquetada'; numero: string };

const limpio = (v: string | null | undefined): string => String(v ?? '').trim().toUpperCase();

export function resolverLecturaEnLaOc(
  codigo: string,
  filas: KdiiFila[],
  skusDeLaOc: ReadonlySet<string>,
  ligas: LigaViva[],
): LecturaResuelta {
  const c = String(codigo ?? '').trim();
  if (esNumeroDeCaja(c)) return { tipo: 'caja_etiquetada', numero: c };

  const enLaOc = new Set([...skusDeLaOc].map(limpio));
  const r = resolverCodigo(c, filas, enLaOc);
  if (r.tipo === 'ok') {
    return { tipo: 'producto', sku: r.resuelto.sku, nombre: r.resuelto.nombre, liga_pendiente: false, fuera_de_oc: !enLaOc.has(limpio(r.resuelto.sku)) };
  }
  if (r.tipo === 'ambiguo') {
    const nombre = new Map(filas.map((f) => [limpio(f.sku), f.nombre]));
    return { tipo: 'ambiguo', candidatos: r.candidatos.map((sku) => ({ sku, nombre: nombre.get(limpio(sku)) ?? null })) };
  }

  const liga = ligas.find((l) => limpio(l.barcode) === limpio(c));
  if (liga) {
    return { tipo: 'producto', sku: liga.sku, nombre: null, liga_pendiente: liga.estado === 'pendiente', fuera_de_oc: !enLaOc.has(limpio(liga.sku)) };
  }
  return { tipo: 'desconocido', codigo: c };
}
