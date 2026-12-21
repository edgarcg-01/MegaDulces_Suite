/**
 * `[PQ.112.5]` N2.3 — Los filtros del apartado «Vale de entrada» (Por registrar y Confirmadas), sin Angular, para
 * probarlos solos. La pantalla filtra en memoria: la bandeja ya llega entera (15 días de facturas, 30 de avisos).
 *
 * Deuda con nombre (ley 9): el rango de fechas repite el de `finanzas/pages/tickets-sin-factura.shared.ts`
 * (`Rango`, `enRango`) y el de `compras/citas-proveedores.ts` (`fechaDeIso`). Va a `libs/` cuando un tercero lo pida.
 */

/** Un rango de días de México, en ISO (`AAAA-MM-DD`); `null` en un extremo = abierto. */
export interface RangoDias { desde: string | null; hasta: string | null }
export const SIN_RANGO_DIAS: RangoDias = { desde: null, hasta: null };

export const hayRangoDias = (r: RangoDias): boolean => !!(r.desde || r.hasta);

/** ¿El día ISO cae en el rango? Compara texto: `AAAA-MM-DD` ordena igual que la fecha. */
export const enRangoDias = (diaIso: string, r: RangoDias): boolean =>
  (!r.desde || diaIso.slice(0, 10) >= r.desde) && (!r.hasta || diaIso.slice(0, 10) <= r.hasta);

const ISO = /^\d{4}-\d{2}-\d{2}$/;

/** El rango que viene en la dirección; lo que no es una fecha se ignora, y si vienen al revés se acomodan. */
export function rangoDeLaDireccion(desde: string | null, hasta: string | null): RangoDias {
  const d = desde && ISO.test(desde) ? desde : null;
  const h = hasta && ISO.test(hasta) ? hasta : null;
  return d && h && d > h ? { desde: h, hasta: d } : { desde: d, hasta: h };
}

/** Día local de un `Date` del selector, sin pasar por UTC (que lo correría un día después de las 18:00). */
export function isoDeFechaLocal(f: Date): string {
  return `${f.getFullYear()}-${String(f.getMonth() + 1).padStart(2, '0')}-${String(f.getDate()).padStart(2, '0')}`;
}

/** `AAAA-MM-DD` → `Date` local, para devolverle al selector lo que dice la dirección. */
export function fechaLocalDeIso(iso: string): Date {
  const [a, m, d] = iso.split('-').map(Number);
  return new Date(a, m - 1, d);
}

/** «del 06/12/26 al 10/12/26», «desde el …», «hasta el …»; vacío sin rango. Para la tira y la exportación. */
export function textoDelRango(r: RangoDias): string {
  const dmy = (iso: string) => { const [a, m, d] = iso.split('-'); return `${d}/${m}/${a.slice(2)}`; };
  if (r.desde && r.hasta) return r.desde === r.hasta ? `del ${dmy(r.desde)}` : `del ${dmy(r.desde)} al ${dmy(r.hasta)}`;
  if (r.desde) return `desde el ${dmy(r.desde)}`;
  if (r.hasta) return `hasta el ${dmy(r.hasta)}`;
  return '';
}

/**
 * Las formas en que alguien busca un importe: como lo pinta la pantalla («$48,215.70»), como lo dicta
 * («48215.70») y sin centavos («48215»). Así sirve pegar el total de la factura o teclearlo.
 */
export function formasDelImporte(total: number | null | undefined): string[] {
  if (total == null || !Number.isFinite(total)) return [];
  const conComas = total.toLocaleString('es-MX', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return [`$${conComas}`, total.toFixed(2), String(Math.trunc(total))];
}

/** Lo que se busca en una factura por registrar: folio, proveedor (como lo nombra el SAT y Kepler), RFC, UUID e importe. */
export function camposDeFactura(f: {
  factura: string; proveedor: string; rfc: string; uuid: string; total: number | null;
  destinos: readonly { supplier_name: string | null }[];
}): (string | null)[] {
  return [f.factura, f.proveedor, f.rfc, f.uuid, ...f.destinos.map((d) => d.supplier_name), ...formasDelImporte(f.total)];
}

/** Lo que se busca en un aviso confirmado: folio, proveedor y su clave, UUID, importe y el folio de Kepler que lo aplicó. */
export function camposDeAviso(a: {
  factura: string; proveedor: string; supplier_code: string; uuid: string; total_with_tax: number | null;
  applied: { folio: string } | null;
}): (string | null)[] {
  return [a.factura, a.proveedor, a.supplier_code, a.uuid, a.applied?.folio ?? null, ...formasDelImporte(a.total_with_tax)];
}

/** En Confirmadas: todas, las que Kepler todavía no aplica (lo que hay que seguir) o las ya aplicadas. */
export type FiltroKepler = 'todas' | 'sin-aplicar' | 'aplicadas';

export function filtroKeplerDeLaDireccion(v: string | null): FiltroKepler {
  return v === 'sin-aplicar' || v === 'aplicadas' ? v : 'todas';
}

export const cumpleFiltroKepler = (a: { applied: unknown }, k: FiltroKepler): boolean =>
  k === 'todas' || (k === 'sin-aplicar' ? !a.applied : !!a.applied);

/**
 * En compras el monto se lee como un ticket (Edgar, 2026-12-20): Subtotal, Descuento, Impuestos y Total con impuestos,
 * siempre con centavos. Los cuatro salen del CFDI; nada se calcula para tapar un hueco.
 */
export interface TicketDeFactura {
  /** SubTotal del CFDI: sin impuestos y antes del descuento. */
  subtotal: number | null;
  descuento: number | null;
  /** Trasladados menos retenidos. */
  impuestos: number | null;
  total: number | null;
}

const centavos = (v: number) => Math.round(v * 100);

/** Cuánto le falta (o sobra) a subtotal − descuento + impuestos para dar el total; `null` si falta un dato, 0 si cuadra. */
export function diferenciaDelTicket(t: TicketDeFactura): number | null {
  if (t.subtotal == null || t.impuestos == null || t.total == null) return null;
  const d = centavos(t.total) - (centavos(t.subtotal) - centavos(t.descuento ?? 0) + centavos(t.impuestos));
  return Math.abs(d) <= 1 ? 0 : d / 100;
}

/** La suma de lo que se ve, renglón por renglón en centavos. `sinDesglose` = facturas a las que les falta un dato: no suman. */
export function sumaDelTicket(filas: readonly TicketDeFactura[]): TicketDeFactura & { sinDesglose: number; noCuadran: number } {
  const completas = filas.filter((t) => diferenciaDelTicket(t) != null);
  const suma = (k: keyof TicketDeFactura) => completas.reduce((s, t) => s + centavos(t[k] ?? 0), 0) / 100;
  return {
    subtotal: suma('subtotal'), descuento: suma('descuento'), impuestos: suma('impuestos'), total: suma('total'),
    sinDesglose: filas.length - completas.length,
    noCuadran: completas.filter((t) => diferenciaDelTicket(t) !== 0).length,
  };
}
