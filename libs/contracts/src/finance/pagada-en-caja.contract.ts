/**
 * `[PGP.266]` R1 — La factura que Caja General ya pagó en efectivo y Kepler todavía debe. El Calendario no la deja pagar
 * otra vez. La regla (qué cuenta como «Kepler ya lo tiene») vive en `pagado-en-caja.sql` del servidor; aquí, la forma que
 * viaja y los textos que el servidor y la pantalla dicen igual.
 */
import { diaYMes } from './corte-liberacion.contract';

/** `GET /payment-calendar/pagadas-en-caja` — una fila por factura con egreso vivo que Kepler no tiene. Pesos, con impuestos. */
export interface PagadaEnCajaRow {
  /** La llave de la factura (`oblig:suc|tipo|sub|folio`), la misma que trae la lista de facturas. */
  entity_ref: string;
  proveedor: string;
  sucursal: string;
  folio: string;
  /** El folio del egreso en el libro de Caja General (`CG-AAAA-NNNNN`). */
  caja_folio: string;
  /** El día del egreso en el libro (`AAAA-MM-DD`). */
  caja_fecha: string;
  /** Lo que Caja General pagó y Kepler todavía no registra. */
  pagado: number;
  /** Lo que Kepler debe hoy de la factura. */
  pendiente: number;
}

/** Hasta medio centavo es redondeo, no deuda (la misma tolerancia que la vista de por pagar). */
const NADA = 0.005;

/** Lo que de verdad falta pagar de la factura: lo que Kepler debe menos lo que ya salió de la caja. */
export function faltaPagarTrasCaja(r: Pick<PagadaEnCajaRow, 'pendiente' | 'pagado'>): number {
  const falta = Math.round((r.pendiente - r.pagado) * 100) / 100;
  return falta > NADA ? falta : 0;
}

/** Caja General ya la pagó entera: no queda nada que programar. */
export function pagadaCompletaEnCaja(r: Pick<PagadaEnCajaRow, 'pendiente' | 'pagado'>): boolean {
  return faltaPagarTrasCaja(r) === 0;
}

/** «Pagada en caja el 16 dic con CG-2026-00001; falta su pago en Kepler». */
export function textoPagadaEnCaja(r: Pick<PagadaEnCajaRow, 'caja_folio' | 'caja_fecha'>): string {
  return `Pagada en caja el ${diaYMes(r.caja_fecha)} con ${r.caja_folio}; falta su pago en Kepler`;
}

const PESOS = new Intl.NumberFormat('es-MX', { style: 'currency', currency: 'MXN', maximumFractionDigits: 2 });

/** Por qué el Calendario no deja pagarla, y qué hacer. `falta` = lo que sí se puede programar (0 = nada). */
export function motivoPagadaEnCaja(r: { caja_folio: string; caja_fecha: string; pagado: number; falta: number }): string {
  const quien = `Caja General ya pagó ${PESOS.format(r.pagado)} de esta factura en efectivo (${r.caja_folio}, ${diaYMes(r.caja_fecha)}) y falta registrarlo en Kepler.`;
  return r.falta > NADA
    ? `${quien} Sólo faltan ${PESOS.format(r.falta)} por pagar.`
    : `${quien} No se vuelve a pagar. Si ese egreso fue un error, Caja General lo cancela y la factura se libera.`;
}
