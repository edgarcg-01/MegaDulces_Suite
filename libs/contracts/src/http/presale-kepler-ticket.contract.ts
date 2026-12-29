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

/** `[MCP.89]` Un registro del cliente en Kepler, con lo que lo distingue de otro con el mismo nombre. */
export interface PresaleKeplerCustomerRecord {
  /** La clave en Kepler. */
  code: string;
  name: string;
  phone: string | null;
  /** `[MCP.89]` Su RFC en Kepler, sólo si es propio. '' = no tiene (genérico, vacío o mal capturado). Ausente = no se pudo leer. */
  rfc?: string;
  /** null = no se pudo leer o no lo tiene. */
  address: string | null;
  /** `YYYY-MM-DD` de su última compra en los últimos 60 días. null = ninguna, o no se pudo leer. */
  last_purchase: string | null;
  /** Es el registro con el que se levantó el pedido. */
  from_order: boolean;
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
  /**
   * `[MCP.70]` D-70.2: Kepler ya tiene el ticket de ESTE pedido (por su marca) y la Suite no lo ligó. La pantalla ofrece
   * «Ligar el ticket», que usa el mismo `POST`: liga ése y no escribe otro. Opcional: un servidor anterior no lo manda.
   */
  ticket_to_link?: string | null;
  /**
   * `[MCP.89]` El cliente tiene más de un registro en el Kepler de la sucursal: la cajera elige a cuál se carga. Ausente o vacío =
   * tiene uno solo. El primero es el del pedido.
   */
  customer_records?: PresaleKeplerCustomerRecord[];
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
  /**
   * `[MCP.74]` Con qué pagó el cliente. Obligatorio para escribir el ticket (D-74.3: no hay medio por omisión); ligar un
   * ticket que Kepler ya tiene no lo pide.
   */
  payment_method?: PresaleKeplerPaymentMethod;
  /** `[MCP.89]` El registro (`customer_records[].code`) al que se carga. Obligatorio si el cliente tiene más de uno. */
  customer_code?: string;
}

/**
 * `[MCP.74]` Los medios que se usan hoy en el mostrador de Kepler (`kdm1.c83`–`c88`, 30 días al 2026-12-16): efectivo
 * `c83`, tarjeta `c84`, tarjeta `c85` y transferencia `c87`. `c86` y `c88` no se usaron ni una vez y no se ofrecen.
 * ⚠️ Cuál tarjeta es de crédito y cuál de débito NO está confirmado: el ODS no trae catálogo (anexo TK §21, D-74.1).
 */
export type PresaleKeplerPaymentMethod = 'cash' | 'credit_card' | 'debit_card' | 'transfer';

export const PRESALE_KEPLER_PAYMENT_METHODS: readonly PresaleKeplerPaymentMethod[] = ['cash', 'credit_card', 'debit_card', 'transfer'];

export type PresaleKeplerTicketResponse =
  | {
    status: 'escrito';
    order_id: string;
    /** El ticket escrito y ligado (`01UD1004-0004013`). */
    folio_digital: string;
    /** La factura no fiscal (`UD1201-…`). */
    invoice: string;
    total_with_taxes: number;
    /** `[MCP.88]` IVA e IEPS incluidos en el total, tal como quedaron en el ticket. Opcionales: un servidor anterior no los manda. */
    vat_total?: number;
    excise_total?: number;
    /** La póliza de diario y su tabla del mes. */
    journal_entry: number;
    journal_table: string;
  }
  /** Kepler ya tenía el ticket de este pedido (por su marca): se ligó, no se escribió otro. */
  | { status: 'ya_estaba'; order_id: string; folio_digital: string }
  | { status: 'rechazado' | 'apagado'; order_id: string; reasons: string[] };
