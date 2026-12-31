import { cantidadEnPalabras, type CierreDeLaOcResponse, type CierreHecho, type RenglonDelCierre } from '@megadulces/contracts';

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

/**
 * `[PQ.112.19]` Qué pasa con lo que no cuadra: lo decide Compras. Ya cerrada dice cuántos productos tiene; `null` si no hay nada.
 * Sin un vale contra el que comparar, lo compara la Suite en cuanto lo haya.
 */
export function loDecideCompras(v: CierreDeLaOcResponse): string | null {
  if (!v.vale && !v.en_compras) return `${v.vales > 1 ? 'Cuando quede un solo vale' : 'Cuando Recepción capture el vale'} se compara, y lo que no cuadre lo decide Compras.`;
  if (v.cierre) {
    const n = v.en_compras ?? 0;
    return n ? `Compras decide qué hacer con ${n === 1 ? 'el producto que no cuadró' : `los ${n} productos que no cuadraron`}.` : null;
  }
  return v.renglones.some((r) => !r.cuadra) ? 'Compras decide qué hacer con lo que no cuadra.' : null;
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

/** La cantidad como la cuenta quien recibe: en cajas y lo suelto. Sin caja confirmada (o lo que se pesa), en su unidad. */
export function cantidadDelRenglon(n: number, unidad: string | null | undefined, caja: RenglonDelCierre['caja']): string {
  const uxc = caja?.uxc ?? 0;
  if (uxc > 0 && n === 0) return '0 cajas';
  if (!(uxc > 0) || !Number.isInteger(n) || !Number.isInteger(uxc) || n < uxc) return cantidadConUnidad(n, unidad);
  return cantidadEnPalabras({ cajas: Math.floor(n / uxc), sueltas: n % uxc, kilos: null }, unidad);
}

/** Lo que no cuadra, primero: es lo que se revisa antes de cerrar. Sin vale no hay contra qué, y se queda como viene. */
export function renglonesDelCierre(v: Pick<CierreDeLaOcResponse, 'vale' | 'renglones'>): RenglonDelCierre[] {
  return v.vale ? [...v.renglones.filter((r) => !r.cuadra), ...v.renglones.filter((r) => r.cuadra)] : v.renglones;
}

/** «2 no cuadran · 12 cuadran», o que todo cuadra; `null` sin vale. */
export function resumenDelCierre(v: Pick<CierreDeLaOcResponse, 'vale' | 'renglones'>): string | null {
  if (!v.vale || !v.renglones.length) return null;
  const no = v.renglones.filter((r) => !r.cuadra).length;
  const si = v.renglones.length - no;
  if (!no) return 'Todo cuadra con el vale.';
  return [`${no} no ${no === 1 ? 'cuadra' : 'cuadran'}`, si ? `${si} ${si === 1 ? 'cuadra' : 'cuadran'}` : ''].filter(Boolean).join(' · ');
}

/** Lo del vale en el renglón: su cantidad, o por qué no hay. */
export function textoDelVale(r: RenglonDelCierre, hayVale: boolean): string {
  if (!hayVale) return 'Sin vale';
  return r.en_vale == null ? 'No viene en el vale' : `Vale: ${cantidadDelRenglon(r.en_vale, r.unidad_vale, r.caja)}`;
}

/** La misma regla del servidor para comparar SKU (sin espacios, en mayúsculas). */
export const skuComparable = (v: string | null | undefined): string => String(v ?? '').trim().toUpperCase();

/** Un renglón del vale que no se recibió llega sin nombre: se busca en los productos de la OC, y el SKU sólo si tampoco está. */
export function nombreDelRenglon(r: { sku: string; nombre: string | null }, productos: readonly { sku: string; nombre: string | null }[]): string {
  if (r.nombre) return r.nombre;
  const p = productos.find((x) => skuComparable(x.sku) === skuComparable(r.sku));
  return p?.nombre || r.sku;
}
