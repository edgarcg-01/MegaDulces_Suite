/**
 * `[PQ.203]` «Se le compra a» — a quién se le compra un producto cuya línea no es quien lo entrega (FASE_PQ §23).
 * Los costos van SIN impuestos, como `unit_cost` de la requisición.
 */

/** De dónde salió el costo del renglón: la última entrada del elegido, o lo tecleó el comprador (D61). */
export type BuyFromCostSource = 'last_receipt' | 'captured';

/** Por qué se propone a ese proveedor, o por qué a ninguno (D59, D66). */
export type BuyFromReason = 'line' | 'last_supplier' | 'no_receipts' | 'code_changed_owner';

/** Por qué el costo está «por revisar» y lo tiene que capturar el comprador (D61). */
export type BuyFromCostIssue =
  | 'no_receipts' | 'no_cost' | 'looks_taxed' | 'looks_other_unit' | 'code_changed_owner' | 'no_box_factor';

export interface BuyFromReceipt { branch: string; folio: string; date: string }

export type BuyFromCost =
  /** `verified: false` = ninguna otra entrada cercana lo confirma. */
  | { status: 'ok'; box_cost: number; base_cost: number; verified: boolean; receipt: BuyFromReceipt }
  /** `last_box_cost` = lo que dice esa entrada, sólo de referencia: nunca se usa como costo. */
  | { status: 'review'; issue: BuyFromCostIssue; receipt: BuyFromReceipt | null; last_box_cost?: number | null };

/** Lo último que alguien capturó para ese proveedor: se propone hasta 30 días y el comprador lo confirma en cada pedido. */
export interface BuyFromCaptured { supplier_id: string; box_cost: number; date: string; by: string | null }

export interface BuyFromOption {
  /** `null` = entregó en Kepler y no tiene ficha en la Suite: se muestra y no se puede elegir. */
  supplier_id: string | null;
  code: string;
  name: string | null;
  last_receipt: BuyFromReceipt;
  cost: BuyFromCost;
}

export interface BuyFromProduct {
  product_id: string;
  warehouse_id: string;
  line: { supplier_id: string; code: string; name: string };
  proposed: { code: string | null; reason: BuyFromReason; receipt: BuyFromReceipt | null };
  options: BuyFromOption[];
  captured?: BuyFromCaptured[];
}

/** `enabled: false` = ninguna de las líneas pedidas está encendida (o falta la migración): todo sale como siempre. */
export interface BuyFromResponse { enabled: boolean; products: BuyFromProduct[]; suppliers: BuyFromLineSupplier[] }

/** Quién ha entregado ALGO de la línea en el año: a él también se le puede pedir un producto que nunca trajo (D57). */
export interface BuyFromLineSupplier { line_supplier_id: string; supplier_id: string; name: string }

/** `warehouse_id` = la sucursal del renglón: su caja convierte el costo. */
export interface BuyFromQueryDto { items?: Array<{ product_id: string; warehouse_id: string }> }

export interface OpenSupplierLine {
  supplier_id: string; code: string; name: string; enabled_at: string; enabled_by: string | null;
}
/** `available: false` = falta aplicar la migración. */
export interface OpenSupplierLinesResponse { available: boolean; lines: OpenSupplierLine[] }
