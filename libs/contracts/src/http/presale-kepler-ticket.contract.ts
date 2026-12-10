/**
 * `[MCP.40.2.2]` — Cobrar la preventa en Kepler: la Suite escribe el ticket de caja del pedido revisado y su factura no
 * fiscal (anexo TK, ADR-132).
 *
 *   GET  warehouse/presale/:id/kepler-ticket   → `PresaleKeplerTicketPreview` (la compuerta, sin escribir nada)
 *   POST warehouse/presale/:id/kepler-ticket   → `PresaleKeplerTicketResponse`
 *
 * Los montos van CON impuestos (lo que paga el cliente): es el importe del pedido (D3).
 */

/** Un renglón del pedido tal como irá al ticket. */
export interface PresaleKeplerTicketLine {
  sku: string;
  description: string | null;
  /** En la unidad base de Kepler (la cantidad del pedido). */
  quantity: number;
  /** La presentación vendida (`qty_unit`); null = la unidad base. */
  unit: string | null;
  /**
   * `[MCP.40.3.1]` Unidades base por presentación (`qty_factor`): con él la pantalla dice «2 CJA» en vez de «50». null =
   * no se conoce (no se convierte). Opcional: un servidor anterior no lo manda.
   */
  unit_factor?: number | null;
  /** `[MCP.40.3.1b]` `order_lines.id`: con él la pantalla manda el peso de ESTE renglón. */
  line_id?: string;
  /** `[MCP.40.3.1b]` Se vende suelto en kg: la cajera lo pesa y captura el peso antes de cobrar (D10). */
  needs_weight?: boolean;
  /**
   * `[MCP.40.3.1b]` Los kg que decía el pedido, cuando `quantity` y `amount_with_taxes` ya van con el peso capturado.
   * null o ausente = todavía no se aplicó un peso a este renglón.
   */
  ordered_quantity?: number | null;
  /** Lo que paga el cliente por el renglón, con impuestos. */
  amount_with_taxes: number;
}

/** Lo que la cajera ve antes de tocar «Cobrar en Kepler»: si se puede, por qué no, y qué se va a escribir. */
export interface PresaleKeplerTicketPreview {
  order_id: string;
  order_code: string;
  /** true = la compuerta deja escribir ahora. */
  can_write: boolean;
  /** Todos los motivos por los que no se puede (vacío si se puede). */
  reasons: string[];
  /** Sucursal y caja de Kepler donde se escribiría (null si no aplica). */
  branch: string | null;
  register: number | null;
  /** La apertura abierta de la caja, leída de Kepler (null = cerrada o no se pudo preguntar). */
  opening: { number: number; opened_on: string } | null;
  /** El documento de Kepler ya ligado al pedido, si tiene. */
  linked_document: string | null;
  lines: PresaleKeplerTicketLine[];
  /** Total del ticket, con impuestos (la suma de los renglones). */
  total_with_taxes: number;
}

/**
 * `[MCP.40.3.1b]` El peso real de cada renglón a granel, en kg (D10). En el `POST` va en el cuerpo; la vista previa lo
 * recibe en `?weights=<line_id>:<kg>,<line_id>:<kg>` y devuelve el importe recalculado con el precio por kg del pedido.
 */
export interface PresaleKeplerTicketRequest {
  weights?: Array<{ line_id: string; kg: number }>;
}

export type PresaleKeplerTicketResponse =
  | {
    status: 'escrito';
    order_id: string;
    /** El ticket escrito y ligado (`01UD1004-0004013`). */
    folio_digital: string;
    /** La factura no fiscal (`UD1201-…`). */
    invoice: string;
    total_with_taxes: number;
    /** La póliza de diario y su tabla del mes. */
    journal_entry: number;
    journal_table: string;
  }
  /** Kepler ya tenía el ticket de este pedido (por su marca): se ligó, no se escribió otro. */
  | { status: 'ya_estaba'; order_id: string; folio_digital: string }
  | { status: 'rechazado' | 'apagado'; order_id: string; reasons: string[] };
