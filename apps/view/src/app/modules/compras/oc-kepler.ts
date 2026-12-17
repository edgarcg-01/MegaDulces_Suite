/**
 * `[RA-PRO.61]` Decisiones del PDF de la orden de compra de Kepler, sin Angular ni jsPDF, para
 * probarlas (ADR-056: lo que decide un número se prueba).
 */
import type { OcRenglonDto } from '@megadulces/contracts';
import { textoParaArchivo, fechaHoraArchivo } from './compras-pdf-comun';

/** Un renglón de la OC tal como lo manda la API: el tipo es el del contrato (ADR-052). */
export type RenglonOc = OcRenglonDto;

/**
 * Cajas de un renglón, SÓLO cuando el costo confirma la unidad.
 *
 * Kepler guarda `cantidad` en la unidad del renglón (PAQ, PZA, KG…) y `unidades_por_caja` en…
 * hay que comprobarlo: medido 2026-09-26 sobre 95,555 renglones de OC, en el 98.9%
 * `costo_caja = costo_unitario × unidades_por_caja`, o sea que el factor está en la MISMA unidad
 * del renglón y `cajas = cantidad / unidades_por_caja`. El resto son costos simbólicos ($0.0008)
 * o servicios, donde el factor no significa lo mismo.
 *
 * `[PQ.82]` **Con 1 unidad por caja NO hay caja**: Kepler declara así la línea capturada en su unidad
 * suelta (la «caja» de la línea es PZA o PAQ). El costo cuadra trivialmente (115.50 = 115.50 × 1) y el
 * PDF para el proveedor decía «5 cj» donde Kepler pide 5 PZA. Medido 2026-11-06 en 90 días: 4,345 de
 * 16,807 renglones de OC (1,312 de 2,685 OC). Se muestra la cantidad en su unidad: «5 pza».
 *
 * Por eso no se convierte a ciegas: si el costo no cuadra (±1%) o falta un dato, devuelve `null`
 * y el PDF muestra la cantidad en su unidad con las cajas "sin verificar" — nunca un número
 * de cajas inventado (CLAUDE.md: nunca adivinar una unidad).
 */
export function cajasDeRenglon(r: Pick<RenglonOc, 'cantidad' | 'unidades_por_caja' | 'costo_unitario' | 'costo_caja'> & { unidad?: string | null }): number | null {
  const upc = Number(r.unidades_por_caja);
  const cu = Number(r.costo_unitario);
  const cc = Number(r.costo_caja);
  const cant = Number(r.cantidad);
  // Cantidad negativa (ajuste/devolución capturado como OC): no hay cajas que mostrar.
  if (!Number.isFinite(cant) || cant < 0) return null;
  // [PQ.168] Un renglón capturado EN CAJAS (unidad CJA) ya son cajas: su factor es 1 y la regla de
  // [PQ.82] lo descartaba, así que el total de la OC 00-0007511 decía «15 renglón(es) sin cajas
  // verificadas» con las 15 en «cja». Medido el 2026-11-27: 4,166 renglones de OC en CJA, TODOS con factor 1.
  if (String(r.unidad ?? '').trim().toUpperCase() === 'CJA') return cant;
  if (!(upc > 0) || !(cu > 0) || !(cc > 0)) return null;
  // [PQ.82] un factor de 1 no es una caja: es la misma unidad del renglón
  if (upc === 1) return null;
  if (Math.abs(cc - cu * upc) > 0.01 * cc) return null;
  return cant / upc;
}

/**
 * `[PQ.196.2]` Lo que trae UNA caja de ese renglón: «50 pz». La columna «Cantidad» dice cuántas cajas se
 * piden; ésta, qué hay dentro — no es la repetición que `[PQ.32]` quitó, es el dato que faltaba para que el
 * proveedor y quien recibe cuenten lo mismo.
 *
 * ⛔ Afirma con EL MISMO criterio que la columna «Cantidad» y ni uno más: si `cajasDeRenglon` no creyó el
 * factor —porque el costo no lo confirma, porque vale 1, o porque el renglón ya viene en cajas— aquí dice
 * «sin dato». Así la nota de «renglones sin verificar» explica exactamente los mismos renglones, y no hace
 * falta una segunda nota que diga otra cosa.
 */
export function textoPorCajaOc(r: Pick<RenglonOc, 'cantidad' | 'unidades_por_caja' | 'costo_unitario' | 'costo_caja' | 'unidad'>): string {
  // Un renglón capturado EN CAJAS no dice qué trae la caja: su «factor 1» es la caja misma ([PQ.168]).
  if (String(r.unidad ?? '').trim().toUpperCase() === 'CJA') return 'sin dato';
  if (cajasDeRenglon(r) === null) return 'sin dato';
  const u = (r.unidad || '').trim().toLowerCase();
  const upc = (Math.round(Number(r.unidades_por_caja) * 1000) / 1000).toLocaleString('es-MX');
  return u ? `${upc} ${u}` : upc;
}

/**
 * Etiquetas del estatus de la OC en Kepler (kdm1.c43). Las lee el PDF y la pantalla de OC abiertas: un solo mapa.
 * `[PQ.112.10]` R es la OC con algo recibido y algo pendiente (anexo R §3f): «Parcial». Decía «Recibida», que
 * afirma que llegó todo.
 */
export const ESTATUS_KEPLER: Record<string, string> = {
  N: 'Pendiente', F: 'Finalizada', C: 'Cancelada', R: 'Parcial', A: 'Otro',
};

/** La referencia de Kepler viene como '0' cuando no hay: eso no se imprime. */
export function referenciaUtil(ref: string | null | undefined): string | null {
  const r = String(ref ?? '').trim();
  return r && r !== '0' ? r : null;
}

/**
 * Nombre del archivo, con el mismo control que las requisiciones:
 * `OC_<SUC>-<FOLIO>_<PROVEEDOR>_<PROVEEDOR|INTERNO>_AAAA-MM-DD-HH-MM.pdf`.
 *
 * Las dos versiones se llaman DISTINTO a propósito: si se descargan las dos, no debe poder
 * adjuntarse por error la interna (con "detenida por pago…") al correo del proveedor.
 */
export function nombreArchivoOc(sucursal: string, folio: string, proveedor: string | null, d: Date, interno: boolean): string {
  const suc = textoParaArchivo(sucursal, 5) || 'SUC';
  const fol = textoParaArchivo(folio, 30) || 'SIN-FOLIO';
  const prov = textoParaArchivo(proveedor ?? '') || 'SIN-PROVEEDOR';
  return `OC_${suc}-${fol}_${prov}_${interno ? 'INTERNO' : 'PROVEEDOR'}_${fechaHoraArchivo(d)}.pdf`;
}

/**
 * Cajas del renglón como texto, con el resto en la unidad DEL RENGLÓN (no "pz": puede ser PAQ o
 * KG): "45 cj", "44 cj + 10 paq", "10 paq" (menos de una caja). `null` si las cajas no se pueden
 * verificar (ver `cajasDeRenglon`).
 */
export function textoCajasRenglon(r: Pick<RenglonOc, 'cantidad' | 'unidades_por_caja' | 'costo_unitario' | 'costo_caja' | 'unidad'>): string | null {
  const cajas = cajasDeRenglon(r);
  if (cajas === null) return null;
  const upc = Number(r.unidades_por_caja);
  const cant = Number(r.cantidad);
  const cj = Math.floor(cajas + 1e-9);
  const resto = Math.round((cant - cj * upc) * 1000) / 1000;
  const u = (r.unidad || 'u').trim().toLowerCase();
  const restoTxt = `${resto.toLocaleString('es-MX')} ${u}`;
  if (cj && resto > 0) return `${cj.toLocaleString('es-MX')} cj + ${restoTxt}`;
  if (resto > 0) return restoTxt;
  return `${cj.toLocaleString('es-MX')} cj`;
}

/**
 * `[PQ.32]` El pie de totales de una OC, con la MISMA fórmula que Kepler: renglones + IVA (`c14`) +
 * IEPS (`c15`) = total (`c16`). Medido el 2026-10-29: cuadra en 2,550 de 2,767 OC de 90 días.
 *
 * Antes el PDF para el proveedor decía «Total» a la suma de renglones, sin impuestos: en la OC
 * 00/0007259 eso era $24,996.30 contra los $26,996.00 que el proveedor factura.
 *
 * - Si IVA e IEPS cuadran con el total de Kepler, salen por separado (cada uno sólo si es > 0).
 * - Si no cuadran o no se pudieron leer, NO se inventa el desglose: la diferencia entre el total de
 *   Kepler y la suma de renglones sale en un renglón con su nombre, para que la tabla sume.
 * El «Total» es siempre el del documento de Kepler.
 */
export interface RenglonTotal { etiqueta: string; monto: number; fuerte?: boolean }
/** `[PQ.33]` «8 %», «16 % y 0 %»: las tasas de los renglones de Kepler, en palabras. */
export function textoTasas(t: number[] | null | undefined): string | null {
  const xs = (t ?? []).filter((x) => Number.isFinite(x));
  if (!xs.length) return null;
  const f = (x: number) => `${x.toLocaleString('es-MX', { maximumFractionDigits: 2 })} %`;
  return xs.length === 1 ? f(xs[0]) : `${xs.slice(0, -1).map(f).join(', ')} y ${f(xs[xs.length - 1])}`;
}
export function totalesOc(
  sumaRenglones: number, total: number, iva: number | null | undefined, ieps: number | null | undefined,
  tasas?: { iva?: number[] | null; ieps?: number[] | null },
): RenglonTotal[] {
  const r2 = (v: number) => Math.round(v * 100) / 100;
  const sub = r2(sumaRenglones);
  const out: RenglonTotal[] = [{ etiqueta: 'Subtotal', monto: sub }];
  const leidos = iva != null && ieps != null;
  if (leidos && Math.abs(sub + Number(iva) + Number(ieps) - total) <= 1) {
    // `[PQ.33]` Con la tasa de Kepler a la vista, el impuesto se dice aunque sea 0 % («IVA (0 %)»):
    // callarlo dejaba al proveedor sin saber si estaba excluido o no aplicaba. Sin tasa conocida y
    // en 0, no se pinta: un cero sin fuente se leería como afirmación.
    const tI = textoTasas(tasas?.ieps); const tV = textoTasas(tasas?.iva);
    if (Number(ieps) > 0 || tI) out.push({ etiqueta: tI ? `IEPS (${tI})` : 'IEPS', monto: r2(Number(ieps)) });
    if (Number(iva) > 0 || tV) out.push({ etiqueta: tV ? `IVA (${tV})` : 'IVA', monto: r2(Number(iva)) });
  } else if (Math.abs(total - sub) > 0.005) {
    out.push({ etiqueta: 'Impuestos y ajustes según Kepler', monto: r2(total - sub) });
  }
  out.push({ etiqueta: 'Total', monto: r2(total), fuerte: true });
  return out;
}

/**
 * `[PQ.166]` El TOTAL de cajas de una OC (Edgar, 2026-11-27: «agreguemos en el reporte la cantidad total de
 * cajas»). Suma sólo las cajas VERIFICADAS por costo (`cajasDeRenglon`); los renglones que no se pueden
 * convertir no se suman ni se dibujan como cero: se cuentan y se dicen («120 cj + 2 renglón(es) sin verificar»).
 */
export function textoTotalCajasOc(lineas: (Pick<RenglonOc, 'cantidad' | 'unidades_por_caja' | 'costo_unitario' | 'costo_caja'> & { unidad?: string | null })[]): string {
  let cajas = 0, sinVerificar = 0;
  for (const l of lineas) {
    const c = cajasDeRenglon(l);
    if (c === null) sinVerificar++; else cajas += c;
  }
  const cj = (Math.round(cajas * 10) / 10).toLocaleString('es-MX');
  if (sinVerificar === lineas.length && lineas.length) return `${sinVerificar} renglón(es) sin cajas verificadas`;
  return `${cj} cj` + (sinVerificar ? ` + ${sinVerificar} renglón(es) sin verificar` : '');
}
