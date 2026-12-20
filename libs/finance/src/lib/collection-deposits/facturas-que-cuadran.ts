/**
 * `[CC.31]` Qué factura cuadra con un depósito — la decisión pura, en su propio archivo.
 *
 * Vivía dentro de `customer-deposits.service.ts`; se movió aquí tal cual (`[CAU.1.2]`, 2026-12-12) para que la
 * propuesta de cobro desde el banco la use sin cargar el servicio, que arrastra Nest, la base y la configuración de
 * la app. El servicio la reexporta: quien la importaba de ahí no cambia.
 */

/** `[CC.31]` Una factura viva del cliente, como la ve quien va a capturar el cobro en Kepler. */
export interface FacturaQueCuadra {
  doc_code: string; folio: string; importe: number; saldo: number;
  fecha: string | null; vencimiento: string | null;
  /**
   * `[CAU.4.5]` Con qué método la timbró Kepler: `PPD`, `PUE`, o `null` sin timbre. Ausente = no se leyó, y quien no lo
   * lee no lo afirma. Sólo una `PPD` lleva complemento de pago.
   */
  metodo_pago?: string | null;
}
/**
 * `[CC.31]` Qué factura cuadra con el depósito. `modo` dice **cuánta confianza tiene la propuesta**, que es la
 * diferencia entre ayudar y afirmar: `exacta` (una, al centavo) · `una_de_varias` (hay empate, elige la persona) ·
 * `parcial` (ninguna sola cuadra; van las más viejas para que decida).
 */
export interface FacturasQueCuadran {
  modo: 'exacta' | 'una_de_varias' | 'parcial';
  monto: number;
  facturas: FacturaQueCuadra[];
}
/** Cuántas facturas se ofrecen cuando ninguna cuadra sola: las más viejas, que es por donde se cobra. */
export const FACTURAS_SI_NO_CUADRA = 6;

/**
 * `[CC.31]` La decisión, **pura**: de las facturas vivas del cliente y el importe del depósito, cuál proponer.
 *
 * ⛔ **El centavo manda.** Una factura «cuadra» si su saldo **es** el importe, no si se le parece: proponer por
 * cercanía sería el cruce por importe sin control negativo, que ya costó antes. Y **nunca se propone una
 * combinación** de dos facturas que sumen el importe — que dos sumen lo mismo no prueba nada.
 *
 * El `modo` existe para que la pantalla diga **cuánta confianza tiene** la propuesta, en vez de afirmar siempre.
 */
export function elegirFacturasQueCuadran(monto: number, vivas: FacturaQueCuadra[]): FacturasQueCuadran {
  const lista = (vivas ?? []).filter((v) => Number.isFinite(v?.saldo));
  if (!Number.isFinite(monto) || monto <= 0) return { modo: 'parcial', monto: monto || 0, facturas: [] };
  const cuadran = lista.filter((v) => Math.abs(v.saldo - monto) <= 0.005);
  if (cuadran.length === 1) return { modo: 'exacta', monto, facturas: cuadran };
  if (cuadran.length > 1) return { modo: 'una_de_varias', monto, facturas: cuadran };
  return { modo: 'parcial', monto, facturas: lista.slice(0, FACTURAS_SI_NO_CUADRA) };
}
