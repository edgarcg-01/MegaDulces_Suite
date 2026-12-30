/**
 * `[MCP.92]` **Mi venta**: el reporte personal del vendedor, dentro de «Pedidos». Sólo la suya (la persona sale de la
 * sesión, no hay parámetro de usuario) y sólo de consulta.
 *
 * «Cobrado» es la venta que Kepler le cobró a SU RUTA los días que la tuvo: la misma fuente y la misma regla con que el
 * tablero del supervisor mide la meta (`[MCP.3.9]`). Dinero en pesos, CON impuestos (`kdm1.c16`).
 *
 * Lo levantado sale de sus pedidos y lo cobrado sale de los tickets: son dos universos. Por eso el puente entre los dos
 * (`bridge`) lleva cada diferencia en su renglón, y siempre suma `collected.amount`.
 */
import type { Freshness } from './provenance.contract';
import type { BoardPeriod } from './supervisor-board.contract';

/** Los periodos con nombre los resuelve el servidor (la catorcena es regla suya); `custom` lleva `from` y `to`. */
export type SellerSalesPeriod = 'today' | 'fortnight' | 'previous_fortnight' | 'month' | 'custom';

/** Tope de días de un periodo a mano. */
export const SELLER_SALES_MAX_DAYS = 62;

export interface SellerSalesPart { orders: number; amount: number }

/** `raised − short − uncharged − elsewhere + adjusted + earlier + others = collected.amount`. */
export interface SellerSalesBridge {
  /** Lo que levantó en el periodo, antes de surtir. */
  raised: SellerSalesPart;
  /** Lo que bajó al surtir o en la revisión de caja. */
  short: SellerSalesPart;
  /** Sin un ticket de Kepler ligado: por cobrar, o cobrado sin ligar (entonces su ticket va en `others`). */
  uncharged: SellerSalesPart;
  /** Cobrados con un ticket que no es de estas fechas o no es de su ruta. */
  elsewhere: SellerSalesPart;
  /** Diferencia entre cómo quedó el pedido y lo que dice su ticket. */
  adjusted: number;
  /** Tickets de pedidos suyos que levantó antes del periodo. */
  earlier: { tickets: number; amount: number };
  /** Tickets de su ruta sin un pedido suyo ligado. */
  others: { tickets: number; amount: number };
}

export interface SellerSalesTicket {
  /** El folio del pedido si está ligado; si no, el del ticket de Kepler. */
  folio: string;
  linked: boolean;
  customer_name: string | null;
  amount: number;
}

export interface SellerSalesPending { folio: string; customer_name: string | null; amount: number }

export interface SellerSalesDay {
  date: string;
  /** Lo cobrado ese día (suma de `tickets`). */
  amount: number;
  tickets: SellerSalesTicket[];
  /** Pedidos levantados ese día sin ticket ligado. */
  pending: SellerSalesPending[];
}

export interface SellerSalesCustomer {
  key: string;
  /** `null` = el ticket no trae cliente. */
  name: string | null;
  tickets: number;
  amount: number;
}

export interface SellerSalesResponse {
  period: SellerSalesPeriod;
  from: string;
  to: string;
  today: string;
  /** Sólo en las catorcenas: la meta se captura por catorcena. */
  fortnight: BoardPeriod | null;
  target: number | null;
  progress_pct: number | null;
  /** `amount: null` = no se pudo medir, con su motivo. Nunca $0. */
  collected: { amount: number | null; tickets: number; customers: number; unmeasured_reason: string | null };
  /** Lo levantado se sabe aunque lo cobrado no se pueda medir. */
  raised: SellerSalesPart;
  bridge: SellerSalesBridge | null;
  days: SellerSalesDay[];
  customers: SellerSalesCustomer[];
  freshness: Freshness;
}

export interface SellerSalesProduct { sku: string; name: string | null; unit: string | null; qty: number; amount: number }

/** Va aparte porque lee los renglones de cada ticket: sólo se pide al abrir «Productos». */
export interface SellerSalesProductsResponse {
  from: string;
  to: string;
  products: SellerSalesProduct[];
  /** Lo cobrado que los renglones no explican (redondeo, o un ticket sin renglones); `products` + esto = `total`. */
  unexplained: number;
  total: number | null;
  unmeasured_reason: string | null;
}
