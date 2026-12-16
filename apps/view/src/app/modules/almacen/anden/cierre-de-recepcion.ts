import type { CierreDeLaOcResponse, CierreHecho, RenglonDelCierre } from '@megadulces/contracts';

/**
 * `[PQ.112.6]` E4c — lo que dice la pantalla al cerrar la recepción de una OC, sin Angular para poder probarlo.
 * Las palabras son las de quien recibe: «vale», «orden de entrada», «Recepción la captura».
 */

/** Qué pasa con la orden de entrada de una recepción ya cerrada, en una línea. */
export function textoDelCierre(c: CierreHecho): string {
  switch (c.estado) {
    case 'escrito':
      return c.orden_folio ? `Orden de entrada ${c.orden_folio} en Kepler.` : 'Orden de entrada escrita en Kepler.';
    case 'pendiente':
    case 'escribiendo':
      return 'La orden de entrada se escribe sola en Kepler.';
    case 'en_duda':
      return 'Se revisa si la orden de entrada quedó en Kepler.';
    case 'a_mano':
    case 'apagado':
    case 'rechazado':
    default:
      return 'Recepción captura la orden de entrada en Kepler.';
  }
}

/** Lo que pasará al cerrar, en una línea; el texto del botón y si hace falta confirmar diferencias. */
export function planDelCierre(v: CierreDeLaOcResponse): { consecuencia: string; boton: string; conDiferencias: boolean; sePuede: boolean } {
  const conDiferencias = v.diferencias.length > 0;
  const sePuede = v.renglones.some((r) => r.recibido > 0);
  const escribe = v.escribe_la_suite && !conDiferencias;
  return {
    consecuencia: escribe ? 'La orden de entrada se escribe sola en Kepler.' : 'Recepción captura la orden de entrada en Kepler.',
    boton: conDiferencias ? 'Cerrar con diferencias' : 'Cerrar recepción',
    conDiferencias,
    sePuede,
  };
}

/** Una cantidad con su unidad, legible: 12.5 kg, 30 piezas. */
export function cantidadConUnidad(n: number, unidad: string | null | undefined): string {
  const u = String(unidad ?? '').trim().toUpperCase();
  const nombre = u === 'PZA' || u === 'PZ' ? (n === 1 ? 'pieza' : 'piezas')
    : u === 'KG' || u === 'KGS' ? 'kg'
      : u === 'CJA' || u === 'CAJA' ? (n === 1 ? 'caja' : 'cajas')
        : u === 'PAQ' ? (n === 1 ? 'paquete' : 'paquetes')
          : u.toLowerCase();
  const num = Number.isInteger(n) ? n.toLocaleString('es-MX') : n.toLocaleString('es-MX', { maximumFractionDigits: 3 });
  return nombre ? `${num} ${nombre}` : num;
}

/** Lo del vale en el renglón: su cantidad, o por qué no hay. */
export function textoDelVale(r: RenglonDelCierre, hayVale: boolean): string {
  if (!hayVale) return 'Sin vale';
  return r.en_vale == null ? 'No viene en el vale' : `Vale: ${cantidadConUnidad(r.en_vale, r.unidad_vale)}`;
}

/** La misma regla del servidor para comparar SKU (sin espacios, en mayúsculas). */
export const skuComparable = (v: string | null | undefined): string => String(v ?? '').trim().toUpperCase();

/** Un renglón del vale que no se recibió llega sin nombre: se busca en los productos de la OC, y el SKU sólo si tampoco está. */
export function nombreDelRenglon(r: { sku: string; nombre: string | null }, productos: readonly { sku: string; nombre: string | null }[]): string {
  if (r.nombre) return r.nombre;
  const p = productos.find((x) => skuComparable(x.sku) === skuComparable(r.sku));
  return p?.nombre || r.sku;
}
