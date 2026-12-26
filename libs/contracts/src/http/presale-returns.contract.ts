/**
 * `[MCP.72]` — Devoluciones de preventa ya cobrada (anexo DV). La Suite registra, autoriza y sigue; la nota se hace en Kepler.
 *
 *   GET  warehouse/presale-returns                → `PresaleReturnsResponse`
 *   GET  warehouse/presale-returns/ticket?folio=  → `PresaleReturnTicket` (PD-… o el ticket de Kepler)
 *   POST warehouse/presale-returns                → registra
 *   POST warehouse/presale-returns/:id/code       → la encargada genera el código
 *   POST warehouse/presale-returns/:id/authorize  → se teclea el código
 *   POST warehouse/presale-returns/:id/{reject,cancel,close}
 *
 * Todo el dinero va en MXN con impuestos; las cantidades, en la unidad del renglón del ticket.
 */
export type PresaleReturnStatus = 'solicitada' | 'autorizada' | 'rechazada' | 'cancelada' | 'cerrada';
export type PresaleReturnDestination = 'venta' | 'merma';
export type PresaleRefundMethod = 'efectivo' | 'transferencia' | 'sin_dinero';
/**
 * Cómo se cobró el pedido según su guía. `sin_dato` = no salió en guía y no hay registro del cobro.
 * `[MCP.79]` R2 `otro_medio` = la vendedora declaró tarjeta o cheque (solo o con efectivo/transferencia). Una venta a
 * crédito no es cobro: cuenta como `sin_cobrar`.
 */
export type PresaleCollected = 'efectivo' | 'transferencia' | 'mixto' | 'otro_medio' | 'sin_cobrar' | 'sin_dato';

export const PRESALE_RETURN_REASONS = [
  { code: 'no_lo_quiso', label: 'El cliente ya no lo quiso' },
  { code: 'equivocado', label: 'Se mandó un producto equivocado' },
  { code: 'danado', label: 'Llegó dañado o caducado' },
  { code: 'de_mas', label: 'Se cobró de más' },
  { code: 'no_entregado', label: 'No se pudo entregar' },
  { code: 'otro', label: 'Otro' },
] as const;
export type PresaleReturnReason = (typeof PRESALE_RETURN_REASONS)[number]['code'];

export interface PresaleReturnTicketLine {
  ticket_line: number;
  sku: string;
  description: string | null;
  unit: string | null;
  sold: number;
  /** Ya en otra devolución viva o cerrada. */
  returned: number;
  available: number;
  /** Lo que se regresaría por TODO lo disponible, con su parte del descuento del ticket. */
  available_amount: number;
}

export interface PresaleReturnTicket {
  order_id: string;
  order_code: string;
  customer_name: string | null;
  branch: string;
  /** null = el pedido no tiene ticket ligado: hay que ligarlo antes. */
  ticket_folio: string | null;
  ticket_date: string | null;
  ticket_total: number | null;
  collected: PresaleCollected;
  lines: PresaleReturnTicketLine[];
  /** Por qué no se puede registrar. Vacío = sí se puede. */
  reasons: string[];
}

export interface PresaleReturnCreateRequest {
  request_id: string;
  order_id: string;
  /** El ticket que se vio: si la liga cambió, no se registra. */
  ticket_folio: string;
  reason_code: PresaleReturnReason;
  reason_note?: string | null;
  lines: Array<{ ticket_line: number; quantity: number; destination: PresaleReturnDestination }>;
}

export interface PresaleReturnNote {
  folio: string;
  date: string;
  amount: number;
}

export interface PresaleReturn {
  id: string;
  /** DEV-<número>. */
  code: string;
  order_id: string;
  order_code: string;
  customer_name: string | null;
  branch: string;
  ticket_folio: string;
  amount: number;
  status: PresaleReturnStatus;
  reason_code: PresaleReturnReason;
  reason_note: string | null;
  collected: PresaleCollected;
  /** Autorizada y con su nota: lo que hay que regresar. null = no hay registro del cobro, lo dice quien cierra. Cerrada: lo que se regresó. */
  refund_amount: number | null;
  requested_at: string;
  requested_by: string;
  /** La registró quien pregunta: no puede autorizarla. */
  requested_by_me: boolean;
  decided_at: string | null;
  decided_by: string | null;
  ended_reason: string | null;
  lines: Array<{ ticket_line: number; sku: string; description: string | null; quantity: number; unit: string | null; destination: PresaleReturnDestination; amount: number }>;
  /** Autorizada: la factura desde la que se hace la nota en Kepler. null = el ticket no tiene factura todavía. */
  invoice_folio: string | null;
  /** Autorizada: la nota de Kepler que le corresponde, si ya llegó. Cerrada: con la que cerró. */
  note: PresaleReturnNote | null;
  /** false = no se pudo leer Kepler: que no haya nota no quiere decir que no exista. */
  kepler_read: boolean;
  /** Cerrada, pero su nota ya no está viva en Kepler. null = no se pudo revisar. */
  note_missing: boolean | null;
  refund_method: PresaleRefundMethod | null;
  closed_at: string | null;
  closed_by: string | null;
}

export interface PresaleReturnsResponse {
  open: PresaleReturn[];
  /** Terminadas de los últimos `days` días. */
  ended: PresaleReturn[];
  days: number;
  /** true = hay más terminadas de las que se mandan. */
  truncated: boolean;
}

export interface PresaleReturnCode {
  /** Seis números. Viaja una sola vez y no se guarda. */
  code: string;
  expires_at: string;
  seconds: number;
}

export interface PresaleReturnCloseRequest {
  note_folio: string;
  /** Obligatorio si la nota no quedó ligada al ticket, es por menos de lo autorizado o se hizo otro día. */
  reason?: string | null;
  refund_method: PresaleRefundMethod;
}

export interface PresaleReturnOk {
  ok: true;
  id: string;
  code: string;
  status: PresaleReturnStatus;
}
