/**
 * `[PQ.112.19]` **Lo que no cuadró al recibir, y lo que Compras decide hacer.** Las reglas que comparten el servidor (qué se
 * acepta) y la pantalla (qué se ofrece): una sola tabla, para que no se ofrezca algo que el servidor rechace.
 */

/** `faltante` … `caducidad_corta`: lo que se le reclama a quien mandó. `sobrante`: llegó de más, o algo que el vale no trae. */
export type TipoDeReclamo = 'faltante' | 'dañado' | 'producto_incorrecto' | 'caducidad_corta' | 'sobrante';

export type DecisionDeReclamo = 'nota_credito' | 'devolucion' | 'entrega_pendiente' | 'vale_mal' | 'aceptar_sobrante';

export type EstadoDeReclamo = 'open' | 'claimed' | 'accepted' | 'discarded' | 'written_off';

/** Una decisión tomada; `decisions` las guarda todas, en orden. */
export interface DecisionDelReclamo {
  decision: DecisionDeReclamo;
  by: string | null;
  /** ISO. */
  at: string;
  note: string | null;
}

/** Un reclamo como lo contestan la lista, el detalle y cada acción. */
export interface ReclamoDeRecepcion {
  id: string;
  folio: string;                 // vale VE-YYYY-NNNNN, o el folio del vale de Kepler si viene de una OC
  /** `[PQ.112.19]` La OC recibida en la Suite de la que sale; `null` en un reclamo de vale de la Suite. */
  entry_write_id: string | null;
  oc_folio: string | null;
  /** Quién contó ese producto, y quién cerró la recepción: pueden ser personas distintas. */
  counted_by: string | null;
  closed_by: string | null;
  /** Lo que Compras decidió (la vigente) y todas, en orden. */
  decision: DecisionDeReclamo | null;
  decisions: DecisionDelReclamo[];
  source_ref: string | null;     // sucursal/folio del documento del ERP
  kind: TipoDeReclamo;
  status: EstadoDeReclamo;
  sku: string | null;
  product_name: string | null;
  product_id: string | null;
  expected_qty: number;
  received_qty: number;
  /** null = falta capturarla (dañado / producto incorrecto). */
  qty_claimed: number | null;
  /** Unidad DEL DOCUMENTO (PZA/PAQ/CJA…) o 'ambigua'. Nunca se asume pieza. */
  qty_unit: string | null;
  unit_cost: number | null;
  /** Estimación para priorizar. null = sin costo en el documento (NO es $0). */
  amount: number | null;
  /** `con_impuesto`: sale del vale de Kepler. `erp_line`: del documento, SIN impuestos. No se suman juntos. */
  amount_source: 'erp_line' | 'sin_dato' | 'con_impuesto';
  responsible_kind: 'supplier' | 'branch';
  responsible_code: string | null;
  /** Nombre tal cual lo trae el documento. Nunca una sucursal deducida. */
  responsible_label: string | null;
  supplier_id: string | null;
  supplier_name: string | null;
  responsible_warehouse_id: string | null;
  responsible_warehouse_code: string | null;
  responsible_warehouse_name: string | null;
  warehouse_id: string;
  warehouse_code: string | null;
  warehouse_name: string | null;
  opened_at: string;
  claimed_at: string | null;
  claimed_by_username: string | null;
  claim_channel: string | null;
  resolved_at: string | null;
  resolved_by_username: string | null;
  resolution_note: string | null;
  notes: string | null;
  age_days: number;
  vale_closed_at?: string | null;
  vale_status?: string | null;
}

/** `POST commercial/receiving/claims/:id/decide` */
export interface DecidirReclamoRequest {
  decision: DecisionDeReclamo;
  note?: string;
  /** La decisión que veía la pantalla (`null`: ninguna). Si ya es otra, alguien se adelantó: 409. Ausente: no se revisa. */
  seen_decision?: DecisionDeReclamo | null;
}

/** `POST commercial/receiving/claims/:id/resolve` */
export interface CerrarReclamoRequest {
  resolution: 'accepted' | 'discarded' | 'written_off';
  note?: string;
  seen_decision?: DecisionDeReclamo | null;
}

/** `GET commercial/receiving/claims/undecided`: lo que cuenta la campana de Compras. */
export interface ReclamosSinDecidirResponse {
  undecided: number;
  /** `[PQ.112.23]` Órdenes que no avanzan y avisos de la recepción que esperan a Compras. Ausente: servidor anterior. */
  waiting?: number;
}

const DECISIONES: Record<TipoDeReclamo, readonly DecisionDeReclamo[]> = {
  faltante: ['nota_credito', 'entrega_pendiente', 'vale_mal'],
  sobrante: ['devolucion', 'aceptar_sobrante', 'vale_mal'],
  dañado: ['nota_credito', 'devolucion'],
  producto_incorrecto: ['nota_credito', 'devolucion'],
  caducidad_corta: ['nota_credito', 'devolucion'],
};

/** Lo que se puede decidir de un reclamo de ese tipo. */
export function decisionesPara(tipo: string | null | undefined): readonly DecisionDeReclamo[] {
  return DECISIONES[tipo as TipoDeReclamo] ?? [];
}

/**
 * En qué queda el reclamo. Pedir la nota, devolver o esperar deja algo por cumplir: sigue abierto (`claimed`) hasta que llegue.
 * Quedarse con lo que sobró lo cierra, y «el vale está mal» también: el proveedor mandó bien, y no le cuenta en contra.
 */
export function estadoDeLaDecision(d: DecisionDeReclamo): EstadoDeReclamo {
  if (d === 'vale_mal') return 'discarded';
  return d === 'aceptar_sobrante' ? 'accepted' : 'claimed';
}

/** La decisión en palabras: la misma en la lista, el detalle y el reporte. */
export const TEXTO_DE_LA_DECISION: Readonly<Record<DecisionDeReclamo, string>> = {
  nota_credito: 'Nota de crédito',
  devolucion: 'Devolución',
  entrega_pendiente: 'Llega después',
  vale_mal: 'El vale está mal',
  aceptar_sobrante: 'Nos lo quedamos',
};

/** Con qué se cierra lo que quedó por cumplir. */
export function textoDeCumplido(d: DecisionDeReclamo | null | undefined): string {
  if (d === 'nota_credito') return 'Ya llegó la nota';
  if (d === 'devolucion') return 'Ya se devolvió';
  return d === 'entrega_pendiente' ? 'Ya llegó' : 'Lo reconoció';
}
