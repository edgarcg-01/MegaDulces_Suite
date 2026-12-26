/**
 * ⭐ `[ICR.RD7]` Lo que pasó a Prevención, producto por producto, para el panel del supervisor (Edgar, 2026-12-22:
 * «buena mejora, apliquémosla»).
 *
 * ⛔ El panel es ciego mientras alguien todavía puede contar: quien supervisa puede hacer un tercer conteo y no debe
 * ver lo contado ni lo de Kepler. Por eso las cantidades salen SÓLO con el recuento cerrado y sin ninguna tarea de
 * conteo pendiente ni tomada. Antes, cada producto dice qué es y dónde está, sin números.
 */
import type { MotivoPrevencion, ProductoEnPrevencion } from './modelo';

/** Lo que el recuento recontó en una unidad sin equivalencia, tal cual se tecleó (`[ICR.RD13]`). */
export interface TalCual13 {
  cantidad: number;
  unidad: string;
}

/** Un producto que pasó a Prevención, como lo lee el panel. */
export interface ProductoDePrevencion13 {
  item_id: string;
  motivo: MotivoPrevencion;
  producto: string | null;
  sku: string | null;
  /** Dónde se recontó (o, sin recuento, dónde se capturó): «nivel» o «anaquel», sin repetir. */
  lugares: string[];
  /** La unidad de las tres cantidades (la del producto en Kepler); `null` si no se pudo leer o si no hay cantidades. */
  unidad: string | null;
  /** `null` mientras no se pueden ver (ver arriba). */
  contado: number | null;
  recontado: number | null;
  kepler: number | null;
  /** Lo recontado sin equivalencia, tal cual; `null` si no hubo o si todavía no se pueden ver las cantidades. */
  tal_cual: TalCual13[] | null;
}

/** Lo que el servicio leyó de la base para cada renglón del folio. */
export interface DatosDelRenglon13 {
  producto: string | null;
  sku: string | null;
  lugares: string[];
  unidad: string | null;
  tal_cual: TalCual13[];
}

/** El orden de los motivos en el panel: lo que más pide revisar, primero. */
export const ORDEN_DE_MOTIVOS: readonly MotivoPrevencion[] = ['reconteo_no_cuadra', 'no_se_encontro', 'sobrante', 'sin_equivalencia', 'corte'];

/**
 * ¿Ya se pueden ver las cantidades? Con el recuento cerrado y ninguna tarea viva (pendiente o tomada) de ningún tipo.
 * Una sola definición: la usa el servicio y la prueba.
 */
export function cantidadesVisibles(cortado: boolean, estados: readonly (string | null)[]): boolean {
  return cortado && !estados.some((s) => s === 'pendiente' || s === 'tomada');
}

/** Arma la lista: por motivo (en `ORDEN_DE_MOTIVOS`) y, dentro, por nombre. Sin cantidades si `visibles` es falso. */
export function productosDePrevencion(
  prev: readonly ProductoEnPrevencion[],
  datos: ReadonlyMap<string, DatosDelRenglon13>,
  visibles: boolean,
): ProductoDePrevencion13[] {
  const rango = (m: MotivoPrevencion) => {
    const i = ORDEN_DE_MOTIVOS.indexOf(m);
    return i < 0 ? ORDEN_DE_MOTIVOS.length : i;
  };
  return prev
    .map((p): ProductoDePrevencion13 => {
      const d = datos.get(p.sku);
      return {
        item_id: p.sku,
        motivo: p.motivo,
        producto: d?.producto ?? null,
        sku: d?.sku ?? null,
        lugares: d?.lugares ?? [],
        unidad: visibles ? (d?.unidad ?? null) : null,
        contado: visibles ? p.contado : null,
        recontado: visibles ? p.recontado : null,
        kepler: visibles ? p.kepler : null,
        tal_cual: visibles && d?.tal_cual.length ? d.tal_cual.map((t) => ({ ...t })) : null,
      };
    })
    .sort((a, b) => rango(a.motivo) - rango(b.motivo) || (a.producto ?? a.sku ?? '').localeCompare(b.producto ?? b.sku ?? '', 'es'));
}

/** Lo que devuelve `GET :id/trece/prevencion`. `productos` vacío en un folio que no es de diferencias. */
export interface Prevencion13 {
  cantidades: boolean;
  productos: ProductoDePrevencion13[];
}
