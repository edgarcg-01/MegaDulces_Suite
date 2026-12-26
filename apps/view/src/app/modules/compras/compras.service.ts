import { Injectable, inject } from '@angular/core';
import { HttpClient, HttpResponse } from '@angular/common/http';
import { Observable } from 'rxjs';
import { environment } from '../../../environments/environment';
import { type BuyFromCostSource, type BuyFromQueryDto, type BuyFromResponse, type OpenSupplierLinesResponse, ClaseOc, EstadoCadena, FlujoComprasDto, type Freshness, MonthlySalesResponse, type OcCancelacionDisponibleDto, type OcCancelacionDto, type OcEdicionDisponibleDto, type OcEdicionDto, OcSeguimiento, type RequisicionCancelacionDisponibleDto, type RequisicionCancelacionDto, type RequisicionDocYaEnKeplerDto, type RequisicionLigadaOcDto, type ReparticionCompraDto, OcSeguimientoEstatus, OcSeguimientoGuardadoDto, OcSeguimientoInputDto, type PedidoNegociacionDto, type RecepcionDeLaOc, WorkbookSkuSignals } from '@megadulces/contracts';
import type { OcDetalle } from './oc-kepler-pdf';

/** Fase RA (ADR-030) — cliente del proyecto Compras: existencia crítica + requisiciones. */

export type TargetBasis = 'min' | 'reorder' | 'max';
/** Base del pedido en el cockpit (incluye 'cadence', que criticalStock soporta pero la requisición no persiste). */
export type OrderBasis = 'cadence' | 'reorder' | 'max' | 'min';
export type Bucket = 'agotado' | 'bajo_minimo' | 'bajo_reorden' | 'sano' | 'sobrestock';
export type ReorderSource = 'kepler' | 'computed' | 'manual';
export type RequisitionEstado = 'draft' | 'pending_approval' | 'approved' | 'ordered' | 'received' | 'cancelled';
export type SourceType = 'supplier' | 'branch';

export interface CriticalStockRow {
  product_id: string;
  warehouse_id: string;
  warehouse_code: string;
  sku: string;
  nombre: string;
  on_hand: number;
  in_transit: number;
  min_stock: number;
  reorder_point: number;
  max_stock: number;
  source: ReorderSource;
  supplier_id: string | null;
  supplier_name: string | null;
  supplier_min_boxes: number | null;  // RA.13a — pedido mínimo del proveedor en cajas
  supplier_min_amount: number | null; // RA-PRO.10 — pedido mínimo del proveedor en $
  factor_purchase: number | null;     // ⚠ roto (todo 1/null) — NO usar para cajas
  factor_sale: number | null;         // piezas/caja REAL (usar este); ver reference_box_factor_factor_sale
  box_size: number | null;            // Pz/Cja de la etiquetera CJA; MANDA si box_size=factor_sale×pack_size
  pack_size: number | null;           // RA-PRO.30 — Pz/Paq; prueba de consistencia de la etiqueta
  abc_class: string | null;
  // RA-PRO.1/2 — política profesional (safety stock por nivel de servicio + XYZ)
  xyz_class: string | null;          // X estable · Y variable · Z errático
  safety_stock: number | null;
  service_level: number | null;      // 0..1
  demand_cv: number | null;          // coeficiente de variación de demanda
  policy_method: string | null;      // 'service_level' | 'days_cover'
  lead_time_days: number | null;
  avg_daily_units: number | null;
  sales_rank: number | null;         // ranking de ventas en la sucursal (#1 = el que más vende)
  monthly_revenue: number | null;    // venta mensual estimada ($) = demanda × 30 × precio
  unit_cost: number | null;
  bucket: Bucket;
  suggested_qty: number;
  // U.2 — null = NO SE ESTÁ MIDIENDO, nunca cero: el costo de compra contradice el peldaño de la
  // cantidad (ver `rung_veredicto`), así que multiplicar cantidad × costo mezcla unidades. Se
  // dibuja como raya. Ver docs/UNIDADES_DE_MEDIDA.md §8quater.
  suggested_cost: number | null;
  // 'x1_inflada' (divisor chico → existencia se lee grande) / 'x2_deflactada' (al revés) / null.
  rung_veredicto?: 'x1_inflada' | 'x2_deflactada' | null;
  rung_base_label?: string | null; // rótulo de la unidad NATIVA del almacén (KG, PAQ, PZA…)
  // [EC.U] Las MISMAS cantidades en la unidad NATIVA del almacén, sin dividir por el factor de
  // caja. Vienen de la fuente y NO se derivan multiplicando la columna en cajas: ésa ya está
  // redondeada a 1 decimal, y re-multiplicar 0.1 por un factor de 58 inventa casi 6 unidades.
  // El rótulo de esa unidad es `rung_base_label`; sin rótulo NO se inventa uno (Kepler a veces
  // guarda ahí el gramaje, '500', que no es un nombre de unidad).
  on_hand_nat?: number | null;
  in_transit_nat?: number | null;
  min_stock_nat?: number | null;
  reorder_point_nat?: number | null;
  max_stock_nat?: number | null;
  safety_stock_nat?: number | null;
  suggested_qty_nat?: number | null;
  transfer_in_nat?: number | null;
  buy_qty_nat?: number | null;
  // RA-PRO.16 — redistribución (cruce de red): traspaso vs compra real.
  surplus_here?: number;      // sobrante en ESTE almacén (existencia − máximo) → traspasar a otra
  surplus_network?: number;   // sobrante del producto en OTRAS sucursales (disponible para traspaso)
  transfer_in?: number;       // del sugerido, cuánto se cubre con traspaso (min(sugerido, sobrante_red))
  buy_qty?: number;           // compra REAL (sugerido − traspaso)
  buy_cost?: number | null;   // $ de la compra real — null = no medible (ver suggested_cost)
  accion?: 'sobrante' | 'traspaso' | 'traspaso_parcial' | 'comprar' | 'ok';
  // RA-PRO.9 — contexto de canal/ciclo (cómo se surte y cuándo toca)
  replenish_via?: 'purchase' | 'transfer' | null;
  cadence_days?: number | null;
  next_due_date?: string | null;
  cadence_band?: 'rapida' | 'promedio' | 'mal_abasto' | null;
  source_warehouse_code?: string | null;
  caja_factor?: number; // divisor por-almacén usado para mostrar en cajas (Wincaja=factor_venta, resto=c84)
}
// RA-PRO.17 — Compra sugerida anclada en el ritmo de compra REAL (entrada X-A-40).
export interface PurchaseSuggestionRow {
  product_id: string; warehouse_id: string; warehouse_code: string;
  sku: string; nombre: string; supplier_id: string | null; supplier_name: string | null;
  uxc: number; daily_rate: number; order_days: number; last_purchase: string | null;
  on_hand_pieces: number; on_hand_units: number; in_transit_units: number;
  unit_cost: number; target_units: number; suggested_units: number; suggested_pieces: number;
  base_units?: number;   // RA-PRO.27 — necesidad neta ANTES de inflar por fill rate
  fill_rate?: number;    // RA-PRO.27 — surtido histórico del proveedor (0..1); <1 infla el sugerido
  fill_source?: string;  // RA-PRO.27 — override | sku | supplier | default
  // RA-PRO.28 — verificación de unidad de venta
  stock_unit_factor?: number; // SUF: sub-unidades de demanda por unidad de stock (>1 = granel corregido)
  price_ratio?: number;       // ratio mayoreo $/u ÷ retail $/u (señal de unidad)
  unit_source?: string;       // kepler | manual | granel | revisar | catalog  ([PQ.105] kepler = ficha de la sucursal)
  coverage_days_eff?: number; // RA-PRO.27 — cobertura aplicada (manual → cadencia Kepler+lead → auto → global)
  coverage_source?: string;   // RA-PRO.27/41 — manual | kepler | auto | global
  safety_pct_eff?: number;    // RA-PRO.27 — colchón % aplicado
  safety_source?: string;     // RA-PRO.27/41 — manual | quantil | auto | none
  season_ratio?: number;      // RA-PRO.41 — razón estacional aplicada a la demanda del horizonte
  season_src?: string | null; // RA-PRO.41 — sku | cat | global
  // U.2 — null = no medible: alguno de los almacenes que aportan a la existencia de red trae el
  // peldaño contradicho por el costo, así que la suma no está en cajas. Ver `rung_almacenes`.
  suggested_cost: number | null; days_cover: number | null;
  rung_almacenes?: number;   // cuántos almacenes del scope traen el peldaño contradicho (0 = medible)
  rung_veredicto?: 'x1_inflada' | 'x2_deflactada' | null;
  rung_arbitrado?: number | null; // existencia valuada por lo PAGADO — referencia a revisar, no publicable
  sell_daily_cajas: number; sell_month_cajas: number; // venta de la red (30d): la señal del reorden
  sell_month_mxn: number; // RA-PRO.18 — venta 30d en $
  sales_rank: number | null; // RA-PRO.18 — ranking por venta $ (red)
  abc_class: string | null;  // RA-PRO.18 — ABC de red (Pareto por venta $)
  bucket: string; // agotado | critico | bajo | sano | sobrestock (por cobertura)
}
export interface PurchaseSuggestionResponse {
  total: number; needed?: number; total_valor: number; total_revenue?: number; page: number; pageSize: number; coverage_days: number;
  rows: PurchaseSuggestionRow[];
  // U.2 — lo que el total NO incluye porque no se puede medir. `arbitrado` es la cifra del árbitro
  // (existencia × costo pagado): sirve para dimensionar el hueco, NO para publicarla como verificada.
  unit_rung?: { skus: number; arbitrado: number };
}
export interface PurchaseSuggestionQuery {
  warehouse_id?: string; warehouse_ids?: string[]; supplier_id?: string; brand_id?: string; category_id?: string;
  search?: string; coverage_days?: number; bucket?: string; scope?: string; page?: number; pageSize?: number;
  /** `[PQ.76]` Sólo los renglones de estos productos; los totales siguen siendo del filtro completo. */
  product_ids?: string[];
}

// RA-PRO.20 — traspaso preciso CEDIS→sucursal
export interface TransferSuggestionRow {
  product_id: string; sku: string; nombre: string;
  to_warehouse_id: string; to_code: string; to_name: string;
  from_warehouse_id: string; from_code: string;
  supplier_name: string | null; uxc: number;
  deficit_pieces: number; deficit_cajas: number;
  transfer_pieces: number; transfer_cajas: number; shortfall_pieces: number;
  // U.2 — null = no medible: el divisor del destino o el del origen está contradicho por el costo.
  unit_cost: number; transfer_value: number | null;
  /** `[PQ.164]` El costo de caja con impuestos, para mostrar. `unit_cost` es el que se guarda en la requisición. */
  unit_cost_ci?: number;
  rung_veredicto?: 'x1_inflada' | 'x2_deflactada' | null;
  rung_lado?: 'destino' | 'origen' | 'ambos' | null; // de qué lado viene el peldaño contradicho
}
export interface TransferSuggestionResponse {
  total: number; total_valor: number; total_cajas: number; page: number; pageSize: number; coverage_days: number;
  rows: TransferSuggestionRow[];
  // U.2 — `filas` = traspasos listados cuyo $ queda retenido. `omitidos` = traspasos que NO están
  // en la lista: con el divisor inflado la sucursal se lee abastecida y el déficit da 0, así que
  // no hay renglón que marcar. Es el lado del error que ninguna retención puede mostrar.
  unit_rung?: { filas: number; omitidos: number };
}
export interface TransferSuggestionQuery {
  warehouse_id?: string; supplier_id?: string; brand_id?: string; category_id?: string; search?: string; coverage_days?: number; page?: number; pageSize?: number;
  /** `[PQ.76]` Sólo los renglones de estos productos; los totales siguen siendo del filtro completo. */
  product_ids?: string[];
  /** `[PQ.171]` Las sucursales elegidas en el Pedido: entra el traspaso que alguna recibe o manda. */
  warehouse_ids?: string[];
}

// RA-PRO.19 — sobrestock / capital inmovilizado
export interface OverstockRow {
  product_id: string; sku: string; nombre: string;
  warehouse_id: string; warehouse_code: string; warehouse_name: string; is_hub: boolean;
  supplier_name: string | null; uxc: number;
  on_hand_pieces: number; on_hand_cajas: number;
  surplus_cajas: number; surplus_pieces: number; days_on_hand: number | null;
  // U.2 — null = no medible: el costo de compra contradice el divisor con el que se leyó la
  // existencia, así que el excedente no es una cantidad de cajas y no se puede valuar.
  unit_cost: number; immobilized_value: number | null;
  rung_veredicto?: 'x1_inflada' | 'x2_deflactada' | null;
  rung_arbitrado?: number | null; // existencia valuada por lo pagado — referencia, no publicable
}
export interface OverstockResponse {
  total: number; total_valor: number; total_cajas: number; page: number; pageSize: number; over_days: number;
  unit_rung?: { filas: number }; // U.2 — filas cuyo inmovilizado queda sin valuar
  rows: OverstockRow[];
}
export interface OverstockQuery {
  warehouse_id?: string; supplier_id?: string; brand_id?: string; category_id?: string; search?: string; over_days?: number; page?: number; pageSize?: number;
  /** `[PQ.76]` Sólo los renglones de estos productos; los totales siguen siendo del filtro completo. */
  product_ids?: string[];
  /** `[PQ.172]` La misma selección de sucursales del Pedido. */
  warehouse_ids?: string[];
}

// RA-PRO.32 — réplica del workbook del comprador (una fila por SKU, columnas por PUNTO DE COMPRA
// dinámico: la raíz de abasto resuelta por topología, sin hardcodear códigos de almacén).
export interface WorkbookTerritory { code: string; name: string; }
export interface WorkbookCell {
  vta: number; exis: number; ped: number; tran?: number;
  /** RA-PRO.47 — costo de caja DE ESE ALMACÉN (el del producto es el `max` entre almacenes y
   *  sobrevalúa a la sucursal barata). Es el que usa el desglose para valuar cada renglón. */
  cc?: number;
  /** `[PQ.162]` IVA % + IEPS % de la ficha de Kepler de ese almacén (la que copia la OC). Ausente =
   *  sin ficha: el monto con impuestos de esa celda NO se puede afirmar y se declara. */
  imp?: number;
  // U.2 — sólo viaja cuando el peldaño de unidad de ESE almacén NO está verificado
  // (`analytics.v_unit_rung_audit`). Con `rung` presente, `exis` no es confiable y la celda debe
  // mostrar `nat` + `natu` (la cantidad y el rótulo de la unidad que el ERP realmente guarda).
  rung?: 'x1_inflada' | 'x2_deflactada';
  nat?: number;    // existencia en la unidad NATIVA del almacén
  natu?: string;   // rótulo de esa unidad, declarado por el ERP dueño (KG, PAQ, CUB…)
  /** [RA-PRO.65] Máximo y punto de reorden de ESE almacén, en cajas. Ausentes = el almacén no
   *  tiene política de reorden ("sin mínimo"); NO es cero. */
  mx?: number;
  rop?: number;
  /** [PQ.44] D26: ese almacén recibe a este proveedor por TRASPASO, así que su pedido NO se infló
   *  por cumplimiento. Ausente = se compra al proveedor o no hay canal medido (sí se infla). */
  trf?: true;
  /** [PQ.44] D33: el punto de reorden frenó una cantidad que SÍ faltaba para el objetivo (por eso
   *  sale en 0). Sólo viaja ahí: arriba del reorden está la mitad de las celdas y casi a todas ya
   *  no les falta nada. */
  sr?: true;
  /**
   * `[PQ.95]` El fin de pico (AB.17) frenó ESTA sucursal: la razón con la que el motor bajó la venta
   * de 30 días a la venta normal (0.33 = pide con un tercio). Ausente = no frenó aquí.
   */
  fp?: number;
}
// [RA-PRO.65] La forma de la respuesta NO se escribe acá: vive en `libs/contracts`
// (`replenishment-monthly.contract.ts`, ADR-052), que es de donde la lee el backend. Copiarla a
// mano es como se separan las dos puntas sin que nadie se entere (VP.2.1).
export type { MonthlySalesMonth, MonthlySalesResponse, MonthlySalesWindow } from '@megadulces/contracts';
export type { SkuLostBranch, SkuLostDemandSignal, SkuMarginBranch, SkuMarginSignal, WorkbookSkuSignals } from '@megadulces/contracts';
// RA-PRO.44 — qué viene en camino de un SKU (OCs abiertas), para explicar el "Pedido 0".
export interface InTransitOc {
  folio: string; sucursal: string;
  fecha_oc: string; llega_aprox: string;
  llega_estimada: boolean;              // Kepler no guarda fecha prometida: es OC + lead derivado
  dias_abierta: number;                 // RA-PRO.45 — el dato que decide si esta OC sigue viva
  proveedor: string | null; unidad: string | null;
  cantidad: number;                     // en la unidad de la línea de la OC
  cajas: number; valor: number;
}
export interface InTransitResponse {
  product: { sku: string; nombre: string } | null;
  lead_days?: number;
  rows: InTransitOc[];
  total_cajas: number; total_valor: number;
  // `[RA.TR]` — cajas que el motor descuenta DE VERDAD, contra las que dicen los papeles. Las dos
  // salen de la misma política que el sugerido (`libs/.../transito.ts`), así que no pueden
  // contradecirlo: desde el 2026-10-09 la política es `ignorar` y esto llega en 0.
  descuenta_cajas?: number; fact_cajas?: number;
  /** Cuál de las tres reglas está vigente. Viaja para que la pantalla no la adivine. */
  politica_transito?: 'ignorar' | 'curva' | 'crudo';
  /** El motivo, en una frase, para ponerlo DONDE ESTÁ EL NÚMERO (ADR-056). */
  aviso_transito?: string;
}
// RA-PRO.45 — bandeja: las OCs de Kepler que siguen abiertas, para cerrarlas o cancelarlas.
export interface OpenOcRow {
  almacen: string; folio: string; fecha_oc: string;
  proveedor: string | null;
  /** `[PGP.143]` El código del acreedor en Kepler: con él se pide el anticipo de esta orden. */
  proveedor_codigo?: string | null;
  estatus: string;                      // c43 en Kepler: N pendiente · F finalizada · C cancelada · R recibida
  dias: number; lineas: number; valor: number;
  prob: number | null;                  // % histórico de que una OC de esa edad termine llegando
  seguimiento?: OcSeguimiento | null;   // [RA-PRO.62] registro de Compras; null = Sin revisar
  /** [RA-PRO.67] Estado demostrado por la cadena de documentos. `null` = la vista aún no lo trae. */
  estado_cadena?: EstadoCadena | null;
  /** [RA-PRO.67] La palabra del ERP (`c43 = 'N'`). Testigo distinto del de arriba. */
  pendiente_en_erp?: boolean | null;
  /** `[PQ.30]` De qué requisición salió: Suite (`id`+`folio`) y/o Kepler. `null` = sin requisición. */
  requisicion?: { id: string | null; folio: string | null; kepler: string | null } | null;
}
/** `[PQ.20]` Un renglón del interruptor: sucursal × tipo. */
export type KeplerTipo = 'compra' | 'traspaso' | 'telemarketing';
export interface KeplerSwitchRow {
  sucursal: string;
  sucursal_nombre: string | null;
  tipo: KeplerTipo;
  encendida: boolean;
  /** `null` = sin tope. */
  tope_dia: number | null;
  /** `[PQ.22]` Sólo compra: con la requisición se escribe también la orden de compra X-A-35. */
  genera_orden?: boolean;
  nota: string | null;
  updated_at: string | null;
  updated_by: string | null;
  /** El secreto de prod tiene conexión y plantilla: encendida en la Suite sin esto, rebota igual. */
  configurada: boolean;
  falta: string | null;
}
export interface KeplerSwitchResponse { migrada: boolean; rows: KeplerSwitchRow[] }

export interface OpenOcResponse {
  rows: OpenOcRow[];
  // [RA-PRO.60] Los indicadores cuentan TODAS las órdenes del filtro; `rows` trae como máximo 500
  // (las más viejas). `truncado` dice que quedaron fuera de la tabla; `total_minimo`, que ni la
  // consulta las trajo todas (el total es un mínimo). Las dos se DECLARAN en pantalla.
  total: number; mostradas: number; truncado: boolean; total_minimo: boolean;
  total_valor: number; valor_esperado: number;
  viejas: number; valor_viejas: number;
  /** [RA-PRO.62] Órdenes por estatus de seguimiento (incluye 'sin_revisar'), sobre TODAS. */
  por_seguimiento?: Record<string, number>;
  /** [RA-PRO.62] `false` mientras la migración del seguimiento no esté aplicada: no se puede editar. */
  seguimiento_habilitado?: boolean;
  /** [RA-PRO.67] Órdenes y dinero por clase, sobre TODAS. */
  por_clase?: Record<ClaseOc, number>;
  valor_por_clase?: Record<ClaseOc, number>;
  /** [RA-PRO.67] Las que no van a salir solas (`abortada` + `cerrada_sin_rastro`). */
  muertas?: number; valor_muertas?: number;
  /** [RA-PRO.67] `false` mientras la vista no traiga `estado_cadena`: la pantalla lo DECLARA. */
  clasificacion_disponible?: boolean;
  curva: Array<{ edad: number; n: number; pct: number; fallback: boolean }>;
}
export interface WorkbookRow {
  product_id: string; sku: string; nombre: string;
  /**
   * `[PQ.37]` Sin existencia, venta diaria ni tránsito en ningún almacén: entró a la lista en cero
   * (por la búsqueda o el filtro de agotados) para poder pedirlo. `ultima_venta` = su última venta
   * registrada; `null` = ninguna.
   */
  fuera_calculo?: boolean | null;
  ultima_venta?: string | null;
  /** El backend ya lo devolvía (`prod.supplier_id`); faltaba declararlo. Lo necesita la
   *  requisición, que agrupa por (proveedor × almacén). */
  supplier_id: string | null;
  supplier_name: string | null;
  uxc: number; caja_cost: number;
  unidad_base: string | null;      // RA-PRO.46 — rótulo REAL de la unidad, dicho por Kepler
                                   // (kdii.c11): PZA/PAQ, pero también 500/KG/CUB en granel.
  /** [RA-PRO.68] Rótulos de los peldaños 2 y 3 de Kepler (con 3: u2 = paquete, u3 = mayor). */
  unidad_u2?: string | null;
  unidad_u3?: string | null;
  /** [RA-PRO.70] Factor de los peldaños 2 y 3 contra la base (del costo por peldaño). Kepler repite rótulos con factor 1. */
  unidad_f2?: number | string | null;
  unidad_f3?: number | string | null;
  /** [RA-PRO.67] Margen de hoy y venta perdida (sólo en pantalla; el export no los trae). */
  signals?: WorkbookSkuSignals | null;
  box_size: number | null;         // Pz/Caja (etiqueta) — normalmente = uxc
  pack_size: number | null;        // Pz/Paquete (solo multipacks)
  packs_per_box: number | null;    // box_size ÷ pack_size (solo si divide exacto)
  cells: Record<string, WorkbookCell>;   // keyed por código de territorio (raíz)
  xyz_class: string | null;        // clase XYZ de red (peor-caso entre sucursales)
  reorder_cajas: number | null;    // punto de reorden de red, en cajas
  max_cajas: number | null;        // máximo de red, en cajas
  transito_cajas: number | null;   // RA-PRO.44 — OC abierta (lo que ya se pidió y no ha llegado)
  suma_pedido_cajas: number; pedido_valor: number;
  /** `[PQ.162]` El pedido con IVA e IEPS (lo que se va a pagar) y su tasa máxima entre almacenes.
   *  Ausentes = backend anterior. */
  pedido_valor_ci?: number; pedido_sin_tasa?: number; imp?: number | null;
  valor_venta: number;
  // U.2 — `valor_exis` es Σ de los almacenes con el peldaño VERIFICADO. Puede venir null si NINGUNO
  // lo está. Los que quedaron fuera se declaran acá abajo; nunca se dibujan como cero.
  valor_exis: number | null;
  almacenes_sin_valuar: number;          // cuántas celdas quedaron sin valuar
  // U.2 — cuántos almacenes NO aportan al pedido de red porque su peldaño está contradicho: el
  // total viene CORTO, no es que no haga falta comprar ahí.
  almacenes_sin_pedido?: number;
  valor_exis_arbitrado: number | null;   // lo que el árbitro (la compra real) sí puede afirmar
  rung_peor: 'x1_inflada' | 'x2_deflactada' | null;
  // RA-PRO.36 — Índice de Aceleración de Demanda (señal −2..+2, por SKU)
  iad: number | null;
  iad_band: string | null;         // accel_extra|accel|accel_leve|estable|desacel_leve|desacel|desacel_extra
  iad_status: string | null;       // ok|insufficient_history|insufficient_sales|no_prior
  iad_z_short: number | null;      // Welch-Z 30v30 (tooltip)
  iad_z_seasonal: number | null;   // Welch-Z YoY (tooltip)
  iad_has_seasonal: boolean | null;
  // RA-PRO.41 — estacionalidad: la demanda del horizonte YA va multiplicada por esta razón
  // (idx próximos 30d ÷ idx últimos 30d, jerárquico sku→categoría→global). 1 = mes plano.
  season_ratio: number | null;
  season_src: string | null;       // sku | cat | global | fin_pico (ver fin_pico_n: el max() lo tapa)
  /**
   * `[PQ.95]` En cuántas sucursales frenó el fin de pico (AB.17). En cuáles lo dice `cells[*].fp`.
   * Ausente = backend anterior.
   */
  fin_pico_n?: number;
  /** `[PQ.95]` La temporada confirmada del producto. `null` = ninguna confirmada en su ventana. */
  temporada?: TemporadaFila | null;
  /**
   * `[RA-DYN.U7]` — cumplimiento histórico del PROVEEDOR (0..1), medido en la cadena de Kepler
   * (`X-A-35` → `X-A-37`) sobre la ventana configurada y ponderado por dinero.
   *
   * El pedido de este renglón YA viene dividido por él (topado en `fill_max_inflate`, 1.30): si
   * surte el 86%, pedirle lo que falta entrega el 86% de lo que falta.
   *
   * `null` = el proveedor no llega al mínimo de renglones medido (25) o su nombre tiene homónimos
   * en el catálogo. **No es 1.0 ni 0**: es *no se midió*, y en ese caso el pedido no se tocó.
   */
  fill_rate: number | null;
}
export interface WorkbookResponse {
  total: number; page: number; pageSize: number; coverage_days: number;
  /** [PQ.44] D25: con qué cobertura salió cada columna ('sucursal') o una sola para todas ('fija').
   *  Ausentes = backend anterior: se lee como 'fija'. */
  coverage_mode?: 'sucursal' | 'fija';
  cobertura_columnas?: Record<string, number> | null;
  territories: WorkbookTerritory[];       // puntos de compra presentes → columnas dinámicas
  /**
   * `[RA-PRO.49]` `venta_costo` = la venta 30d **al costo**, sobre las mismas celdas verificadas
   * que `exis`. Es el denominador de los días de inventario; `venta` está a PRECIO y no sirve
   * para ese cociente. `null` = sin demanda medida — no es cero.
   */
  totals: { pedido: number; venta: number; exis: number; venta_costo?: number | null;
    /** `[PQ.162]` El pedido con impuestos y cuántas celdas con pedido no tienen tasa en Kepler. */
    pedido_ci?: number; pedido_sin_tasa?: number };
  // U.2 — el hueco del inventario valuado, declarado. `exis` de arriba es sólo lo verificado, así
  // que sin esto el total bajaría en silencio y se leería como "hay menos inventario".
  unit_rung?: { skus: number; celdas: number; arbitrado: number };
  /**
   * `[RA-PERF.8]` Con qué se calculó esto: la edad del DATO, medida por el servidor.
   *
   * Sale del latido del importer que escribe `analytics.replenishment_plan`, **no** de la columna
   * `computed_at` de esa tabla — su UPSERT es sin churn, así que esa columna dice cuándo CAMBIÓ
   * cada fila, no cuándo se verificó (medido en prod: 415 sellos distintos en 34 días sobre una
   * tabla sana). Opcional porque el backend puede no haber desplegado todavía; cuando falta, la
   * píldora declara «sin medir» en vez de esconderse.
   */
  freshness?: Freshness | null;
  /**
   * `[PQ.37]` Cuántos productos, con los mismos filtros, no tienen existencia, venta diaria ni
   * tránsito en ningún almacén y SÍ vendieron en 12 meses. Esos no salen en la lista normal.
   * `null`/ausente = no medido.
   */
  agotados_con_venta?: number | null;
  /**
   * `[PQ.95]` Dónde aplica cada regla, sobre el universo filtrado, en PRODUCTOS: con fin de pico en
   * alguna sucursal y con temporada confirmada. Iguales con el filtro «Con freno» puesto o sin él (el
   * filtro es la unión). Ausente = backend anterior: no se pinta ningún conteo.
   */
  frenos?: { fin_pico: number; temporada: number };
  rows: WorkbookRow[];
}
/**
 * `[PQ.95]` La temporada CONFIRMADA del producto (Compras › Temporadas), tal como la publica
 * `catalog.v_product_season_status`. Las fechas son `YYYY-MM-DD` de calendario (texto, sin zona).
 */
export interface TemporadaFila {
  nombre: string;
  /** Dónde está hoy respecto de su calendario. */
  estado: 'por_iniciar' | 'en_venta' | 'pasado_el_corte' | 'en_remate';
  /** `compra_unica` = se compra una vez; `hasta_corte` = se repone hasta la fecha de corte. */
  reposicion: 'compra_unica' | 'hasta_corte';
  /** Si HOY la regla de la temporada permite reponer. */
  repone: boolean;
  desde: string; hasta: string; corte: string; remate: string;
}
export interface WorkbookQuery {
  supplier_id?: string; brand_id?: string; category_id?: string; search?: string; coverage_days?: number; scope?: string;
  /** [PQ.44] D25: 'sucursal' = cada almacén con su cobertura (la de su mesa); sin esto, `coverage_days` para todos. */
  coverage_mode?: 'sucursal';
  warehouse_ids?: string[]; group?: 'branch' | 'general'; page?: number; pageSize?: number;
  iad?: 'accel' | 'decel'; only_overstock?: boolean;   // RA-PRO.36.2 filtros server-side
  /** `[PQ.37]` Sólo los agotados en toda la red que sí vendieron en 12 meses (entran en cero). */
  agotados?: boolean;
  /** `[PQ.95]` Sólo productos con freno: fin de pico en alguna sucursal o temporada confirmada. */
  freno?: boolean;
}
// RA-PRO.32 — detalle drill-down de un SKU (desglose por almacén de los 4 puntos de compra).
export interface WorkbookDetailWarehouse {
  warehouse_id: string; warehouse_code: string; warehouse_name: string; territory: string | null;
  supplier_id: string | null; unit_cost: number;
  venta_cajas: number; existencia_cajas: number; transito_cajas: number; pedido_cajas: number; cover_days: number | null;
}
export interface WorkbookDetailProduct {
  sku: string; nombre: string; supplier_name: string | null;
  uxc: number; caja_cost: number; price_ratio: number | null; unit_source: string;
  buy_rate: number | null; last_purchase: string | null; order_days: number | null;
}
export interface WorkbookDetailResponse {
  product: WorkbookDetailProduct | null; coverage_days: number; rows: WorkbookDetailWarehouse[];
}

export interface CriticalStockResponse {
  total: number;
  page: number;
  pageSize: number;
  target_basis: TargetBasis;
  rows: CriticalStockRow[];
}
export interface DeadStockRow {
  product_id: string;
  warehouse_id: string;
  warehouse_code: string;
  sku: string;
  nombre: string;
  on_hand: number;           // unidad NATIVA del almacén. 0 = descontinuado / nunca surtido acá
  // ADR-055 — la misma existencia en CAJAS (la unidad más grande) + el divisor y el rótulo de la
  // unidad suelta, para que la pantalla no tenga que adivinar en qué unidad está `on_hand`.
  on_hand_cajas: number;
  box_factor: number;        // unidades nativas por caja (1 = el producto no viene en caja)
  base_label: string;        // rótulo de la unidad suelta, tal como lo declara el ERP del almacén
  // `[RA.VA.4]` el costo sale del RESOLVEDOR CANÓNICO para valuar (`analytics.v_erp_unit_cost`,
  // VERDAD_ABSOLUTA §5) — NO de la escalera del proveedor, que contesta otra pregunta ("cuánto me
  // cobran"), ni del catálogo, que inflaba el inmovilizado 26 %.
  unit_cost: number;         // costo de la unidad NATIVA, al mismo grano que `on_hand`
  caja_cost: number;         // = unit_cost × box_factor → cuadra con `on_hand_cajas`
  /** ADR-056 — procedencia que publica el propio resolvedor: `kepler_kdik`, `wincaja_costo_promedio`, `catalogo_neto`, `sin_costo`… */
  cost_source: string;
  /** Veredicto del resolvedor sobre ese costo (`confirmado`, `precio_movido`, `contradicho_por_factor`, `sin_testigo`…). */
  cost_veredicto: string | null;
  dead_value: number;        // existencia × costo = capital inmovilizado (0 si sin stock)
  last_activity: string | null; // última venta/movimiento en el almacén; null = nunca
  created_at: string;        // alta en catálogo (fallback del "desde cuándo")
  supplier_name: string | null;
}
/** `[RA.PM]` Un veredicto de la autopsia de compra, con su dinero. */
export interface PostmortemVeredicto {
  veredicto: string; label: string;
  pares: number; comprado: number; salido: number; en_piso: number;
}
export interface PostmortemRow {
  product_id: string; sku: string; nombre: string;
  proveedor: string | null; supplier_id: string | null;
  warehouse_code: string; warehouse_name: string; no_vende: boolean;
  comprado: number;
  /** Parte de lo comprado que el documento NO atribuye a una plaza. Se declara, no se reparte. */
  comprado_sin_resolver: number;
  n_recibos: number;
  primera_compra: string | null; ultima_compra: string | null; dias_desde_compra: number | null;
  salido: number; vendido: number; traspasado: number;
  ultima_salida: string | null; valor_hoy: number;
  /** salido ÷ comprado. >1 NO es error: movió más de lo que se le compró en la ventana. */
  rotacion: number | null;
  veredicto: string;
}
export interface PostmortemResponse {
  veredictos: PostmortemVeredicto[];
  total_comprado: number; total_nunca_salio: number; total_sin_resolver: number;
  /** Fecha con la que se construyó la matvista. `null` = no se pudo leer; NO es "hoy". */
  computed_on: string | null;
  ventana_dias: number;
  rows: PostmortemRow[];
  total: number; page: number; pageSize: number;
}

/** `[RA.CAP]` El saldo de un acreedor, en corto. Sin detalle de documentos. */
export interface DeudaAcreedor {
  codigo: string; nombre: string;
  pendiente: number; vencido: number; saldo: number;
}
export interface DeudaProveedorResponse {
  /** Fecha con la que se decidió qué está vencido (hora de México). */
  al: string;
  /** ⚠️ SÓLO los que deben algo. Que un proveedor no esté acá significa «no le debemos», pero si
   *  la llamada falló entera NO significa eso — por eso el error se declara aparte. */
  acreedores: DeudaAcreedor[];
}

/** `[RA.SOB]` Un tramo de cobertura, con cuánto de él lo compramos y nunca salió. */
export interface SobranteTramo {
  tramo: string; label: string;
  pares: number; skus: number; valor: number;
  quedado: number; quedado_valor: number;
}
export interface SobranteRow {
  product_id: string; sku: string; nombre: string;
  proveedor: string | null;
  warehouse_code: string; warehouse_name: string;
  cajas: number; valor: number;
  /** `null` = sin venta. NO es cero: no hay cobertura que calcular. */
  cover_days: number | null;
  tramo: string;
  ult_compra: string | null; ult_salida: string | null;
  dias_desde_compra: number | null;
  quedado: boolean;
}
export interface SobranteResponse {
  tramos: SobranteTramo[];
  total_valor: number; total_quedado: number; total_quedado_valor: number;
  /** Ventana con la que se buscó la compra. Viaja para que el número no quede sin universo. */
  ventana_dias: number;
  rows: SobranteRow[];
  total: number; page: number; pageSize: number;
}

export interface DeadStockResponse {
  total: number;
  page: number;
  pageSize: number;
  total_value: number;       // capital inmovilizado total (con los filtros activos)
  rows: DeadStockRow[];
}
export interface ReplenishmentSummary {
  agotado: number;
  bajo_minimo: number;
  bajo_reorden: number;
  sobrestock: number;
  total_policies: number;
  sugerido_costo: number | null;
  // RA-PRO.15 — VALOR del punto de abasto (Σ umbral × costo/caja) + existencia, según el filtro.
  min_valor: number | null;
  reorden_valor: number | null;
  max_valor: number | null;
  existencia_valor: number | null;
  min_cajas: number | null;
  reorden_cajas: number | null;
  max_cajas: number | null;
  existencia_cajas: number | null;
  // RA-PRO.16 — del sugerido: cuánto se cubre por traspaso (sobrante de red) vs compra real.
  traspasable_valor: number | null;
  compra_real_valor: number | null;
  // U.2 — TODOS los importes y las cajas de arriba suman SÓLO lo medible. Esto es lo que quedó
  // fuera: una suma no puede cambiar de unidad como una celda, así que se excluye y se declara.
  sin_valuar_politicas?: number;  // filas (producto × almacén) excluidas
  sin_valuar_skus?: number;       // productos distintos involucrados
  sin_valuar_arbitrado?: number | null; // su existencia por lo PAGADO — referencia a revisar
}
export interface ReplenishmentCategory { id: string; code: string | null; name: string; n_suppliers: number; n_products: number; }
export interface CategoryAdmin extends ReplenishmentCategory { is_duplicate: boolean; }
export interface ReplenishmentFilters {
  warehouses: {
    id: string; code: string; name: string;
    /** [RA-PRO.64] central | truck … — las rutas no se ofrecen en "Agregar sucursal". */
    kind?: string | null;
    /** RA-PRO.48 — zona de COMPRA (agrupa el desglose). NO es `zone_id`, que es territorio de venta. */
    purchase_zone?: string | null;
    /** RA-PRO.48 — CEDIS donde se puede consolidar una compra (00, 01, MD-30, 06). */
    is_purchase_hub?: boolean;
    display_order?: number | null;
  }[];
  /**
   * [RA-PRO.69] ⚠️ `min_order_*` lo DERIVA `import-supplier-params.js` (RA-PRO.10) del historial:
   * es el pedido TÍPICO del almacén principal del proveedor, no un mínimo que el proveedor exija
   * (no hay columna que separe lo capturado a mano de lo derivado).
   */
  suppliers: { id: string; name: string;
    /** `[RA.CAP]` Código del proveedor = clave del acreedor en Kepler, para cruzar la deuda. */
    code?: string | null;
    min_order_boxes: number | null;
    /** `[RA-DYN.U3]` Piso en pesos por orden. `null` = no capturado, NUNCA "no tiene minimo". */
    min_order_amount: number | null }[];
  brands?: { id: string; name: string }[];
  categories?: ReplenishmentCategory[]; // RA-PRO.12 — categorías de compra (sourcing)
}
export interface CriticalStockQuery {
  warehouse_id?: string;
  warehouse_ids?: string[]; // RA.12 — multi-sucursal
  supplier_id?: string;
  category_id?: string; // RA-PRO.12 — categoría de compra (sourcing)
  abc?: string;
  xyz?: string; // RA-PRO.2
  bucket?: string;
  source?: string;
  search?: string;
  target_basis?: string;
  scope?: string;
  sort_by?: string;
  sort_dir?: 'asc' | 'desc';
  page?: number;
  pageSize?: number;
}

export interface RequisitionRow {
  id: string;
  folio: string;
  estado: RequisitionEstado;
  source_type?: SourceType;
  source_warehouse_id?: string | null;
  source_warehouse_code?: string | null;
  source_warehouse_name?: string | null;
  target_basis: TargetBasis;
  total_lines: number;
  total_units: number;
  total_cost: number;
  /** `[PQ.162]` Compra: lo que se va a pagar (con IVA e IEPS) y renglones sin tasa. `null`/ausente = traspaso o no medido. */
  total_cost_ci?: number | null;
  sin_tasa?: number | null;
  notes: string | null;
  created_at: string;
  approved_at: string | null;
  warehouse_code: string | null;
  warehouse_name: string | null;
  /** `[AB.29]` La pidió una sucursal desde Autoabasto. Ausente/false = la armó Compras. */
  requested_by_branch?: boolean;
  /** `[AB.32]` Por qué se rechazó. `null` = no se rechazó, o fue antes de que existiera la constancia. */
  rejection_reason?: string | null;
  /** `[PQ.198]` Quién la rechazó. Lo trae la ficha; `null` con el motivo «No salió a Kepler» = la cerró el sistema. */
  rejected_by?: string | null;
  rejected_at?: string | null;
  /** `[PQ.108]` Quién la generó y la sucursal asignada a esa persona. `null` = no registrado / sin sucursal. */
  created_by_name?: string | null;
  created_by_warehouse_name?: string | null;
  supplier_name: string | null;
  /**
   * `[RQ.15]` La orden de compra de Kepler que salió de esta requisición. Las DOS o ninguna.
   * ⛔ `null` en una `ordered` NO es "no tiene OC": es que se ordenó antes de que la columna
   * existiera y **no se puede seguir hasta la entrada**. La pantalla lo declara como «sin OC».
   */
  oc_sucursal?: string | null;
  oc_folio?: string | null;
  /**
   * `[KR.8]` La REQUISICIÓN `X-A-30` que esta Suite escribió en Kepler. No confundir con
   * `oc_folio`, que es la ORDEN DE COMPRA y la captura una persona: son dos documentos
   * distintos de la misma cadena.
   *
   * ⛔ Tres ausencias que NO son la misma y la pantalla no puede mezclar (ADR-056):
   * `kepler_folio` con valor = salió · `kepler_error` con texto = salió mal, lo arregla una
   * persona · los dos en `null` = **todavía no salió**, y eso se reintenta.
   */
  kepler_sucursal?: string | null;
  kepler_folio?: string | null;
  kepler_error?: string | null;
  /** `[PQ.112.4]` V0: recibida, cuántos renglones de su OC faltan por llegar en Kepler. Ausente/null = no medido. */
  recepcion_oc?: RecepcionDeLaOc | null;
  /** `[RQ.2]` Días desde que se creó, calculados por el SERVIDOR (VP.0: nunca el reloj del navegador). */
  dias?: number;
  /** `[RQ.1]` Vigencia de sus costos. `null` = no se pudo medir ninguno. */
  vigencia?: RequisitionVigencia | null;
  recalculated_at?: string | null;
}
/**
 * `[KR.5]` Qué pasó con el empuje a Kepler al aprobar. **Cinco estados, no dos**, porque
 * «no salió» tiene causas que se arreglan distinto (ADR-056):
 *
 * `entregada` el ERP ya la tiene · `ya_estaba` idempotencia, no se escribió de nuevo ·
 * `apagado` la integración no está habilitada en este despliegue · `en_lote` se aprobó en
 * masa y el lote no empuja a propósito · `no_salio` se intentó y rebotó, con `motivo`.
 */
export interface KeplerPushEstado {
  estado: 'entregada' | 'ya_estaba' | 'apagado' | 'en_lote' | 'no_salio';
  folio?: string;
  motivo?: string;
}
/** `[KR.6]` Con qué unidad salió cada renglón — o por qué no se pudo resolver. */
export interface KeplerLineaResuelta {
  sku: string;
  unidad?: string;
  unidad_caja?: string;
  por_caja?: number;
  cantidad?: number;
  motivo?: string;
}
export interface KeplerPushResult {
  ya_estaba: boolean;
  kepler?: { sucursal: string; folio: string; renglones: number };
  lineas?: KeplerLineaResuelta[];
  consolidado?: boolean;
}
export interface RequisitionLine {
  id: string;
  product_id: string;
  sku: string;
  nombre: string;
  supplier_name: string | null;
  source_type: SourceType;
  source_warehouse_id: string | null;
  source_warehouse_code?: string | null;
  source_warehouse_name?: string | null;
  /** `[PQ.23]` Para qué sucursal es el renglón de una compra consolidada. NULL antes del 2026-10-19. */
  destination_warehouse_id?: string | null;
  destination_warehouse_code?: string | null;
  destination_warehouse_name?: string | null;
  on_hand: number;
  in_transit: number;
  min_stock: number;
  reorder_point: number;
  max_stock: number;
  suggested_qty: number;
  final_qty: number;
  received_qty: number | null;
  unit_cost: number;
  line_cost: number;
  /** `[PQ.162]` IVA % + IEPS % de la ficha de Kepler y el importe con impuestos (sólo compra; null = sin medir). */
  imp?: number | null;
  line_cost_ci?: number | null;
  /** `[RQ.1]` El costo que tiene HOY este producto en este almacén. `null` = no medible, nunca 0. */
  costo_hoy?: number | null;
  /** `true` movido · `false` igual · `null` **no se pudo medir** (no es lo mismo que "igual"). */
  costo_movido?: boolean | null;
}
/**
 * `[RQ.1]` ¿Los costos de esta requisición siguen siendo los de hoy?
 *
 * `vigente` es TERNARIO: `true` medido y sin cambio · `false` medido y movido · `null` **no se
 * pudo medir**. `sin_medir` dice cuántos renglones quedaron fuera, para que un "vigente" sobre
 * 2 de 130 renglones no se lea igual que uno sobre los 130.
 */
export interface RequisitionVigencia {
  renglones: number;
  medibles: number;
  movidos: number;
  sin_medir: number;
  monto_capturado: number;
  monto_hoy: number;
  delta: number;
  vigente: boolean | null;
}
/** `[RQ.8]` Lo que devuelve crear un lote completo. */
export interface RequisitionBatchResult {
  batch_id: string;
  /** `null` cuando la migración del lote todavía no llegó: se crean igual, pero sueltas. */
  batch_folio: string | null;
  total: number;
  compras: number;
  traspasos: number;
  folios: string[];
  /** `[PQ.27]` D1: con permiso de autorizar se aprueba al generar; si no, `automatica: false`. */
  aprobacion?: {
    automatica: boolean; aprobadas: number; fallas: Array<{ folio: string; motivo: string }>;
    /** `[PQ.31]` Traspasos aprobados que NO salen (escritura apagada en su origen). `null` = no medido. */
    traspasos_sin_escritura?: number | null;
  };
}
/** `[PQ.35]` Requisiciones que esperan a quien autoriza (el aviso de la campana). */
export interface PorAprobarResumen {
  n: number;
  monto: number;
  recientes: Array<{ id: string; folio: string; created_at: string; total_cost: number; sucursal: string | null;
    que: string; pidio: string | null; de_sucursal: boolean }>;
}
/** `[RQ.8]` Una fila de la bandeja agrupada: UN «Armar», no un documento. */
export interface RequisitionBatchRow {
  lote: string;
  batch_folio: string | null;
  documentos: number;
  compras: number;
  traspasos: number;
  almacenes: number;
  proveedores: number;
  renglones: number;
  monto: number;
  /** `[PQ.162]` Como se paga: compras con impuestos, traspasos al costo. `null`/ausente = no medido. */
  monto_ci?: number | null;
  created_at: string;
  dias: number;
  /** `mixto` cuando los documentos del lote NO están todos en el mismo estado. */
  estado: RequisitionEstado | 'mixto';
  pendientes: number;
  autor: string | null;
  proveedor_muestra: string[] | null;
  almacen_muestra: string[] | null;
}
export interface RequisitionBatchListDto {
  total: number; page: number; pageSize: number; rows: RequisitionBatchRow[];
  /** `false` = falta la migración 20261006190000. La pantalla lo DECLARA en vez de salir vacía. */
  disponible: boolean;
  /**
   * `[RQ.11]` Cuántos lotes DE VERDAD existen (con `batch_id`). `0` = todavía no se armó ninguno
   * desde que existe la columna, así que cada requisición vieja sale como **lote de uno** y
   * agrupar no aporta nada — medido en prod: 619 lotes de un documento, ninguno con folio. La
   * pantalla arranca por documento y lo dice, en vez de abrir en una vista que no agrupa nada.
   */
  con_lote?: number;
}

/** `[RQ.2]` Cuántas requisiciones hay en cada estado, su monto y su antigüedad. */
export interface RequisitionResumen {
  estado: RequisitionEstado;
  n: number;
  /** `[PQ.112.4]` V0, sólo en `received`: con renglones de su OC sin llegar, y sin dato de lo que llegó. */
  n_parcial?: number;
  n_sin_dato?: number;
  monto: number;
  dias_prom: number;
  dias_max: number;
  /** `[RQ.2]` Las que pasaron los 30 días — el escalón donde el costo deja de ser el de hoy. */
  n_mas_30: number;
  monto_mas_30: number;
  /**
   * `[PQ.1]` Dentro del estado, ¿cuántas tienen documento en Kepler? Opcionales porque un
   * servidor anterior a PQ.1 no las manda, y entonces la casilla dice «sin medir», no 0.
   * `n_kepler` salió · `n_kepler_error` salió mal · `n_sin_empujar` nunca se intentó.
   */
  n_kepler?: number;
  n_kepler_error?: number;
  n_sin_empujar?: number;
  /** `[PQ.14]` De las `n_kepler_error`, cuántas son «escritura apagada» (KR), no una falla propia. */
  n_kepler_apagado?: number;
  monto_sin_kepler?: number;
  dias_max_sin_kepler?: number;
  /** `[PQ.162]` Los mismos montos como se pagan (compras con impuestos, traspasos al costo). `null`/ausente = no medido. */
  monto_ci?: number | null;
  monto_mas_30_ci?: number | null;
  monto_sin_kepler_ci?: number | null;
}
/** `[KR.7]` Un documento de Kepler leído de la réplica. `cancelada` sólo en estado C (Kepler sobrescribe quién y cuándo). */
export interface DocKepler {
  folio: string;
  /** N nueva · A pendiente · R parcial · F terminada · C cancelada. */
  estado: string;
  cancelada: { por: string | null; en: string } | null;
}

export interface RequisitionDetail extends RequisitionRow {
  lines: RequisitionLine[];
  purchase_order_id: string | null;   // RA.15 — OC generada desde esta requisición
  purchase_order_folio: string | null;
  /** `[PQ.16]`/RQ.15 — el documento de Kepler con el que se ordenó (sucursal + folio); null si se marcó sin él. */
  oc_sucursal?: string | null;
  oc_folio?: string | null;
  /**
   * `[PQ.110]` D41: su OC se canceló en Kepler desde la Suite. La requisición NO cambia de estado:
   * esto lo dice (cuándo, quién, por qué). `null` = no se canceló desde la Suite.
   */
  oc_cancelada?: { en: string; por: string | null; motivo: string; requisicion_reabierta: boolean } | null;
  /**
   * `[KR.7]` La requisición y sus OC en Kepler, leídas de la réplica: lo que pasó allá aunque se haya
   * hecho a mano. Ausente = traspaso o sin folio de Kepler; `null` = esta base no tiene la réplica.
   */
  en_kepler?: { requisicion: DocKepler | null; ocs: DocKepler[] } | null;
  /**
   * `[KR.7]` Esta requisición se canceló EN KEPLER desde la Suite: cuándo, quién y por qué (D43). La réplica
   * tarda en verla en C; con esto la ficha no dice «sigue viva» mientras tanto. `null` = no se canceló desde aquí.
   */
  kepler_cancelacion?: { en: string; por: string | null; motivo: string } | null;
  /**
   * `[PQ.174]` Los documentos de Kepler que frenan su envío (mismo proveedor, sucursal y productos): la
   * ficha ofrece ligarla a una de esas OC. `null`/ausente = no aplica; `[]` = se buscó y no hay ninguno.
   */
  ya_en_kepler?: RequisicionDocYaEnKeplerDto[] | null;
  /** `[RQ.2]` Días parada. Lo calcula el SERVIDOR, no el reloj del navegador (VP.0). */
  dias?: number;
  vigencia?: RequisitionVigencia | null;
  recalculated_at?: string | null;
  /**
   * `[RQ.8]` A dónde BAJA esta compra. Se DERIVA de la FK bajada→compra, no se copia: las
   * sucursales destino de una compra consolidada son, exactamente, los destinos de sus bajadas.
   */
  bajadas?: Array<{ id: string; folio: string; estado: string; code: string | null; name: string | null; total_cost: number }>;
  /** `[RQ.8]` De qué compra baja este traspaso. `null` cuando la bajada juntó varios proveedores. */
  origen?: { id: string; folio: string; estado: string; supplier_name: string | null } | null;
  /** `[RQ.8]` El «Armar» del que salió, y cuántos documentos más lo acompañan. */
  lote?: { documentos: number; folio: string | null } | null;
}
export interface CreateRequisitionLine {
  product_id: string;
  supplier_id?: string | null;
  source_type?: SourceType;
  source_warehouse_id?: string | null;
  /**
   * `[RA-FIX.1]` La sucursal que NECESITA esta cantidad — el renglón del desglose del que salió.
   *
   * ⛔ No es `source_warehouse_id` (el ORIGEN de un traspaso). En una compra consolidada el
   * encabezado lleva el CEDIS donde entrega el proveedor y esto la sucursal destino. Sin este
   * campo el desglose se perdía al guardar: 1,269 renglones indistinguibles del mismo SKU en 74
   * requisiciones (medido en prod el 2026-10-19).
   */
  destination_warehouse_id?: string | null;
  on_hand?: number;
  in_transit?: number;
  min_stock?: number;
  reorder_point?: number;
  max_stock?: number;
  suggested_qty?: number;
  final_qty: number;
  unit_cost?: number;
  /** `[PQ.203]` De dónde sale el costo cuando se eligió a quién comprarle. Sin él, el renglón sale como siempre. */
  supplier_cost_source?: BuyFromCostSource;
  /**
   * `[PQ.197]` Sólo el traspaso: lo que se tecleó (cantidad, rótulo de Kepler y cuántas unidades base trae una),
   * que es en lo que se escribe en Kepler. `final_qty` sigue en cajas. Las tres o ninguna.
   */
  order_qty?: number;
  order_uom?: string;
  order_uom_factor?: number;
}
export interface CreateRequisitionDto {
  warehouse_id: string;
  supplier_id?: string | null;
  source_type?: SourceType;
  source_warehouse_id?: string | null;
  target_basis?: TargetBasis;
  notes?: string;
  lines: CreateRequisitionLine[];
  /**
   * `[RQ.8]` Para un lote: el ÍNDICE dentro del arreglo que manda el navegador, de la compra que
   * origina esta bajada. Es un índice y no un id porque cuando el front arma el pedido los ids
   * todavía no existen — el servidor los resuelve al insertar, que es el único lugar donde los
   * conoce. Sólo tiene sentido en `POST /requisitions/batch`.
   *
   * ⚠️ Copiado VERBATIM del DTO del servidor (`commercial-replenishment.service.ts:171`), que ya
   * lo declaraba y lo consume. Este tipo es una copia a mano del de allá: por eso el campo pudo
   * existir de un lado y no del otro, y el build se cayó.
   */
  link_to?: number | null;
}
export interface ReceiveLine { line_id: string; received_qty: number; }

export interface NetworkNode {
  id: string;
  code: string;
  name: string;
  source_warehouse_id: string | null;
  source_code: string | null;
  is_cedis: boolean;
  // RA-PRO.25 — cadencia de surtido del CEDIS de Irapuato. ⚠️ Medida sobre Wincaja, su fuente
  // hasta el corte a Kepler del 2026-09-30: es historia, no cadencia en vivo.
  supply_cadence_days: number | null;
  supply_shipments: number | null;
  supply_last: string | null;
  supply_avg_value: number | null;
}

export interface SupplierParam {
  id: string;
  name: string;
  lead_time_days: number | null;
  min_order_boxes: number | null;
  cadence_days_override: number | null; // RA-PRO.10 — ciclo de pedido manual (días)
  colchon_days: number | null;          // RA-PRO.10 — colchón en días de demanda
  min_order_amount: number | null;      // RA-PRO.10 — mínimo de compra en $
  fill_rate_override: number | null;    // RA-PRO.27 — fill rate manual (0..1) que gana sobre el histórico
  safety_pct: number | null;            // RA-PRO.27 — colchón adicional % sobre el sugerido
  coverage_days_override: number | null; // RA-PRO.27 — días de cobertura propios del proveedor
  product_count: number;
  // RA-PRO.27.2 — ANÁLISIS AUTOMÁTICO (valor vigente cuando no hay override manual)
  auto_coverage_days?: number | null;  // cadencia real de compra + lead time
  auto_safety_pct?: number | null;     // colchón por variabilidad de demanda
  fill_rate_auto?: number | null;      // fill rate por historia de recepciones (0..1)
  fill_receptions?: number;            // # renglones en la ventana (confianza del dato)
  // WMS-REC.8 — de DÓNDE sale el fill rate y qué reclamos lo sostienen. Un número sin
  // procedencia no se discute con un proveedor.
  fill_evidence?: 'po' | 'recv' | 'po+recv' | 'none';
  claims_open?: number;                // reclamos de recepción abiertos en la ventana
  claims_amount_open?: number;         // monto estimado de esos reclamos
  fill_pct?: number | null; // UI-only: fill_rate_override expresado en % (0..100)
}
export interface SupplierOrderParamsDto {
  cadence_days_override?: number | null;
  colchon_days?: number | null;
  min_order_amount?: number | null;
  min_order_boxes?: number | null;
  fill_rate_override?: number | null;   // RA-PRO.27
  safety_pct?: number | null;           // RA-PRO.27
  coverage_days_override?: number | null; // RA-PRO.27
}
// RA-PRO.27 — parámetros globales del pedido (fill rate + cobertura) por tenant.
export interface ReplenishmentSettings {
  fill_window_days: number;
  fill_min_lines: number;
  fill_max_inflate: number;
  default_coverage_days: number;
}
export interface SupplierOrderLine {
  warehouse_code: string; warehouse_id: string; product_id: string; sku: string; nombre: string;
  on_hand: number; avg_daily: number; uxc: number; unit_cost: number;
  suggested: number; final: number; cajas: number; piezas: number; line_cost: number;
}
export interface SupplierOrder {
  supplier: { id: string; name: string; cadence_days_override: number | null; colchon_days: number | null; min_order_boxes: number | null; min_order_amount: number | null };
  padded: boolean; // se subió al mínimo
  totals: { cajas: number; amount: number; lines: number; suggested_cajas: number; suggested_amount: number };
  lines: SupplierOrderLine[];
}

// ── RA.15 (ADR-031) — Orden de Compra (OC) + Orden de Entrada (OE) ──────
export type PurchaseOrderEstado = 'open' | 'partial' | 'received' | 'cancelled';
export interface PurchaseOrderRow {
  id: string;
  folio: string;
  estado: PurchaseOrderEstado;
  source_type: SourceType;
  expected_date: string | null;
  total_lines: number;
  total_units: number;
  received_units: number;
  total_cost: number;
  created_at: string;
  closed_at: string | null;
  warehouse_code: string | null;
  /** `[OC.1]` El ID, no sólo el nombre: agrupar por nombre junta homónimos y separa variantes. */
  supplier_id: string | null;
  supplier_name: string | null;
  source_code: string | null;
}

/** `[OC.1]` Un proveedor con todo lo que se le debe, agregado en el servidor (no en la página). */
export interface OrdenesPorProveedorRow {
  supplier_id: string;
  supplier_code: string | null;
  supplier_name: string;
  ordenes: number;
  unidades: number | string;
  pendiente: number | string;
  importe: number | string;
  mas_vieja: string;
  proxima_entrega: string | null;
  estados: string[];
}

/** `[OC.2]` Una fila del pedido consolidado: el mismo SKU sumado entre las órdenes del proveedor. */
export interface ConsolidadoLinea {
  sku: string;
  nombre: string;
  /** Cantidad pedida, sumada. Numeric de Postgres → puede llegar como texto. */
  cantidad: number | string;
  /** Lo que todavía no llega (pedido − recibido, nunca negativo). */
  pendiente: number | string;
  importe: number | string;
  /** Costo por unidad, **ponderado por cantidad** cuando el SKU viene a dos precios. */
  unit_cost: number | string;
  /** ⚠️ `true` = el costo NO es único entre órdenes; el de arriba es un promedio. */
  costo_varia: boolean;
  /** Códigos de los almacenes a los que va este renglón. */
  destinos: string[];
  /** En cuántas órdenes aparece. */
  ordenes: number;
  /** `[OC.4]` Los folios de esas órdenes. La liga que la consolidación borra, para el CSV. */
  folios?: string[];
}
export interface ConsolidadoProveedor {
  supplier: { id: string; code: string | null; name: string };
  /** Qué estados se consolidaron (por omisión `open` + `partial`). */
  estados: string[];
  ordenes: Array<{ id: string; folio: string; estado: PurchaseOrderEstado; expected_date: string | null; total_cost: number | string; created_at: string; warehouse_code: string | null }>;
  lineas: ConsolidadoLinea[];
  totales: { ordenes: number; renglones: number; cantidad: number; pendiente: number; importe: number };
}
export interface PurchaseOrderLine {
  id: string;
  product_id: string;
  sku: string;
  nombre: string;
  ordered_qty: number;
  received_qty: number;
  unit_cost: number;
  line_cost: number;
}
export interface PurchaseOrderReceipt {
  id: string;
  folio: string;
  total_units: number;
  total_cost: number;
  stock_applied: boolean;
  received_at: string;
  notes: string | null;
}
export interface PurchaseOrderDetail extends PurchaseOrderRow {
  warehouse_name: string | null;
  source_warehouse_id: string | null;
  requisition_id: string | null;
  requisition_folio: string | null;
  notes: string | null;
  lines: PurchaseOrderLine[];
  receipts: PurchaseOrderReceipt[];
}
export interface CreateReceiptLine { po_line_id: string; received_qty: number; unit_cost?: number; }

export type FindingKind = 'agotado_abc' | 'bajo_reorden' | 'cadencia_lenta';
export type FindingSeverity = 'critica' | 'alta' | 'media';
export interface ReplenishmentFinding {
  id: string;
  kind: FindingKind;
  severity: FindingSeverity;
  status: 'open' | 'resolved';
  abc_class: string | null;
  on_hand: number;
  reorder_point: number;
  in_transit: number;
  suggested_qty: number;
  suggested_cost: number;
  first_seen_at: string;
  last_seen_at: string;
  sku: string;
  nombre: string;
  warehouse_code: string | null;
  supplier_name: string | null;
}

// ── RA-PRO.8 — Worklist "Qué toca" (ciclos de reabasto) ────────────────
export type ReplenishVia = 'purchase' | 'transfer';
export type CadenceBand = 'rapida' | 'promedio' | 'mal_abasto';
export interface WorklistRow {
  warehouse_id: string;
  warehouse_code: string;
  warehouse_name: string | null;
  supplier_id: string;
  supplier_name: string | null;
  via: ReplenishVia;
  source_warehouse_id: string | null;
  source_warehouse_code: string | null; // hub que surte (si via=transfer)
  cadence_days: number | null;
  health_band: CadenceBand | null;
  last_delivery_date: string | null;
  next_due_date: string | null;
  days_to_due: number | null;            // <0 vencido · 0 hoy · >0 futuro
  lead_time_days: number | null;
  n_skus: number;
  n_below: number;                       // SKUs ≤ punto de reorden
  suggested_qty: number;                 // piezas (horizonte = cadencia+lead+colchón)
  suggested_cost: number;
}
export interface WorklistResponse {
  total: number; vencidos: number; hoy: number; prox7: number;
  /** `[PQ.5]` Proveedores distintos vencidos / que tocan hoy. Opcionales: un servidor anterior no los manda. */
  prov_vencidos?: number; prov_hoy?: number;
  page: number; pageSize: number; rows: WorklistRow[];
}
/** `[PQ.4]` Una fila por proveedor en la agenda del Ciclo. */
export interface AgendaProveedorRow {
  supplier_id: string;
  supplier_name: string | null;
  n_canales: number;
  n_vencidos: number;
  n_hoy: number;
  n_prox7: number;
  next_due_date: string | null;          // la fecha más urgente entre sus canales
  days_to_due: number | null;            // <0 vencido · 0 hoy · >0 futuro
  last_delivery_date: string | null;
  cadence_days: number | null;           // promedio entre sus canales (derivada de Kepler)
  lead_time_days: number | null;
  sucursales_tocan: { id: string; code: string; days_to_due: number }[];   // vencidas u hoy
  n_skus: number;
  n_below: number;
  suggested_cost: number;
}
export interface AgendaProveedoresResponse { total: number; rows: AgendaProveedorRow[]; }
export interface WorklistQuery {
  warehouse_ids?: string[]; warehouse_id?: string; via?: string; status?: string; search?: string; target_basis?: string; category_id?: string; page?: number; pageSize?: number;
}

// ── RA-PRO — Histórico de compras al proveedor (tamaño típico de orden) ──
export interface OrderHistoryEntry { date: string; amount: number; pz: number; skus: number; }
export interface SupplierOrderHistory {
  supplier_id: string;
  warehouse_id: string | null;
  n_orders: number;
  last: OrderHistoryEntry | null;
  median_amount: number;
  typical_amount: number;   // promedio de las órdenes "reales" (≥ mediana), sin migajas de fill-in
  max_amount: number;
  since: string | null;
  until: string | null;
  recent: OrderHistoryEntry[];
}

// ── Export XLSX de un PEDIDO (cockpit/consolidado) ─────────────────────
/** Línea de un pedido exportable. Campos opcionales: el backend incluye la columna solo si
 * alguna línea la trae (así el cockpit sale rico y la requisición/OC salen limpias). */
export interface PedidoExportLine {
  /** RA-PRO.48 — CEDIS donde se entrega si la compra se consolida; ausente = directo a la sucursal. */
  deliver_to?: string | null;
  warehouse_code?: string | null;
  supplier_name?: string | null;
  sku?: string | null;
  nombre?: string | null;
  abc_class?: string | null;
  xyz_class?: string | null;
  sales_rank?: number | null;
  monthly_revenue?: number | null;
  sell_daily?: number | null;
  days_cover?: number | null;
  deficit?: number | null;
  on_hand?: number | null;
  in_transit?: number | null;
  hub_on_hand?: number | null;
  reorder_point?: number | null;
  max_stock?: number | null;
  suggested_qty?: number | null;
  uxc?: number | null;
  cajas?: number | null;
  piezas?: number | null;
  received_qty?: number | null;
  unit_cost?: number | null;
  line_cost?: number | null;
  hub_short?: boolean;
}
export interface PedidoExportPayload {
  title?: string | null;
  supplier_name?: string | null;
  warehouse_label?: string | null;
  via?: 'purchase' | 'transfer' | null;
  basis?: string | null;
  source_warehouse_code?: string | null;
  folio?: string | null;
  estado?: string | null;
  multi_warehouse?: boolean;
  by_supplier?: boolean;   // una hoja por proveedor
  lines: PedidoExportLine[];
}

/** Dispara la descarga de un XLSX recibido como blob (respeta el filename del Content-Disposition). */
export function saveXlsxResponse(resp: HttpResponse<Blob>, fallback = 'reporte.xlsx'): void {
  const blob = resp.body!;
  const cd = resp.headers.get('content-disposition') || '';
  const star = /filename\*=UTF-8''([^;]+)/i.exec(cd);
  const plain = /filename="?([^";]+)"?/i.exec(cd);
  const name = star ? decodeURIComponent(star[1]) : (plain ? plain[1] : fallback);
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = name; a.click();
  URL.revokeObjectURL(url);
}

// ── Fase RE.10 — Ajustes de compra (X-D-40 "Devolución" / X-D-55 "Nota crédito") ──
export type AdjustmentDoctype = 'XD40' | 'XD55';
/** `[RE.80]` El grupo de la vista del ODS (`v_purchase_adjustments`, RE.68), en todas las pantallas. */
export type AdjustmentGrupo = 'comercial' | 'operativo' | 'sin_clasificar';
export interface AdjustmentsBucket { key: string; n: number; monto: number; }
export interface AdjustmentsSummary {
  total: { n: number; monto: number };
  by_grupo: AdjustmentsBucket[];
  by_doctype: AdjustmentsBucket[];
  by_categoria: AdjustmentsBucket[];
}
export interface AdjustmentRow {
  doctype: AdjustmentDoctype; sucursal: string; folio: string; adjustment_date: string | null;
  proveedor_code: string | null; proveedor_nombre: string | null; proveedor_rfc: string | null;
  factura_ref: string | null; entrada_folio: string | null;
  monto: number; iva: number; motivo: string | null; categoria: string | null; grupo: AdjustmentGrupo;
}
export interface AdjustmentsListResponse { total: number; page: number; pageSize: number; rows: AdjustmentRow[]; }
export interface AdjustmentsSupplierRow { proveedor_code: string | null; proveedor_nombre: string | null; n: number; monto: number; }
export interface AdjustmentsQuery {
  doctype?: string; categoria?: string; grupo?: string; search?: string;
  date_from?: string; date_to?: string; page?: number; pageSize?: number;
}
export interface DuplicateGroup {
  proveedor_code: string | null; proveedor_nombre: string | null; monto: number;
  veces: number; copias_extra: number; monto_riesgo: number;
  desde: string; hasta: string; span_dias: number; folios: string[]; sucursales: string[];
}
export interface DuplicatesResponse { window_days: number; groups: number; total_riesgo: number; rows: DuplicateGroup[]; }

/**
 * RE.2/RE.21 — ajustes (X-D-40/55) que EXPLICAN el descuadre de una entrada.
 *
 * `match` tiene tres niveles a propósito: Kepler **no liga** la nota de crédito a la recepción
 * (`entrada_folio` viene vacío en el 96%, y en las X-D-55 en el 100%), así que `exacto` es el
 * 4% que sí liga, `monto` es fuerte pero circunstancial —el ajuste tiene el tamaño del hueco— y
 * `proveedor+fecha` es un candidato que puede ser ruido. Mezclarlos sería mentir sobre la
 * precisión.
 */
export type AdjustmentMatch = 'exacto' | 'monto' | 'proveedor+fecha';
/** `[RE.74]` El grupo de la vista `v_purchase_adjustments` (RE.68): el mismo que pinta el cajón del ajuste. */
export type AdjustmentGrupoVista = AdjustmentGrupo;
export interface AdjustmentForEntradaRow extends Omit<AdjustmentRow, 'grupo'> {
  grupo: AdjustmentGrupoVista;
  match: AdjustmentMatch;
  /** `[RE.21]` — su magnitud casa con el hueco dentro de la tolerancia. */
  explica?: boolean;
  /** `[RE.21.3]` — días entre la recepción y el ajuste. >0 = el cuadre se calculó ANTES de que existiera. */
  dias_despues?: number | null;
}
/** `[RE.21]` — el veredicto: ¿alguien explica el hueco, de qué naturaleza y con cuánta certeza? */
export interface AdjustmentExplicacion {
  delta: number;
  explicado: boolean;
  /** `negociado` (descuento/pronto pago/apoyo) vs `problema` (faltante/mal estado/…). */
  grupo: string | null;
  candidatos: number;
  confianza: 'alta' | 'media' | 'ambigua' | 'ninguna';
  /**
   * `[RE.21.3]` — días entre recibir y el ajuste que explica. Si es > 0, el `monto_match` que se
   * guardó al capturar **no pudo** tomarlo en cuenta. Es la diferencia entre "se equivocó el
   * capturista" y "todavía no existía".
   */
  dias_despues?: number | null;
}
/** `[RE.22.1]` — un renglón del ajuste: qué mercancía se devolvió. */
export interface AdjustmentLine {
  linea: string; sku: string | null; nombre: string | null; unidad: string | null;
  cantidad: number; costo_unitario: number; importe: number;
}
/**
 * `[RE.22.1]` — el desglose de un ajuste. `desglose` NO es un estado de carga:
 *  · `renglones` → hay detalle.
 *  · `no_aplica` → es nota de crédito (X-D-55): no se desglosa por producto porque es dinero, no
 *    mercancía. Medido: 1,256 documentos / $21.4M sin una sola línea en Kepler. La lista vacía es
 *    la respuesta CORRECTA y hay que decirlo, no dejar un hueco que se lee como falla.
 *  · `sin_dato`  → es una devolución que debería traer renglones y no los trae (~55 documentos).
 */
export interface AdjustmentLinesResponse {
  desglose: 'renglones' | 'no_aplica' | 'sin_dato';
  lineas: AdjustmentLine[];
  total_importe: number;
  motivo: string | null;
  categoria?: string | null;
  nota: string | null;
}
/** `[RE.81]` Una nota del mismo proveedor, sucursal y ventana que Kepler ya ligó a OTRA entrada. */
export interface AdjustmentDeOtraEntrada {
  doctype: AdjustmentDoctype; sucursal: string; folio: string; adjustment_date: string;
  entrada_folio: string; monto: number; motivo: string | null;
  categoria: string | null; grupo: AdjustmentGrupoVista;
}
export interface AdjustmentsForEntradaResponse {
  rows: AdjustmentForEntradaRow[];
  total_monto: number;
  explicacion: AdjustmentExplicacion | null;
  /** `[RE.81]` No son candidatas (tienen dueño): se listan aparte, plegadas. Opcional: API vieja. */
  de_otras_entradas?: AdjustmentDeOtraEntrada[];
}

/** RE.10 — reconciliación de los 2 canales de descuento de proveedor (pago c84 vs nota X-D-55). */
export type DiscountCanal = 'pago' | 'nota' | 'ambos';
export interface DiscountReconRow {
  proveedor_code: string | null; proveedor_nombre: string | null;
  desc_pago: number; desc_nota: number; total_desc: number; compras: number;
  pct_vs_compras: number | null; canal: DiscountCanal; n_pagos_desc: number; n_notas: number;
  /** `[RE.67]` Notas de crédito sin motivo que diga que son descuento: no se suman a `desc_nota`, se declaran. */
  nota_sin_clasificar?: number; n_sin_clasificar?: number;
}
export interface DiscountReconResponse {
  summary: { total_desc_pago: number; total_desc_nota: number; total_desc: number; suppliers: number; suppliers_ambos: number; total_nota_sin_clasificar?: number };
  rows: DiscountReconRow[];
}
/** RE.10 — "descuento no capturado" (pronto pago dejado en la mesa). */
export interface DiscountLeakageRow {
  proveedor_code: string | null; proveedor_nombre: string | null;
  rate: number; n_total: number; n_captured: number; n_uncaptured: number; monto_uncaptured: number; lost: number;
}
export interface DiscountLeakageResponse { summary: { total_lost: number; suppliers: number }; rows: DiscountLeakageRow[]; }

@Injectable({ providedIn: 'root' })
export class ComprasService {
  private readonly http = inject(HttpClient);
  private readonly base = `${environment.apiUrl}/commercial/replenishment`;

  /** TOT-C — asistente conversacional de compras (arma requisiciones). Endpoint del motor de intelligence. */
  comprasChat(history: { role: 'user' | 'assistant'; content: string }[], think = false): Observable<{ answer: string; tools_used?: { name: string; result?: any }[]; source?: string; log_id?: string }> {
    return this.http.post<{ answer: string; tools_used?: { name: string; result?: any }[]; source?: string; log_id?: string }>(
      `${environment.apiUrl}/commercial/intelligence/compras/thot/chat`, { history, think });
  }

  criticalStock(q: CriticalStockQuery): Observable<CriticalStockResponse> {
    const p = new URLSearchParams();
    if (q.warehouse_ids?.length) p.set('warehouse_ids', q.warehouse_ids.join(','));
    else if (q.warehouse_id) p.set('warehouse_id', q.warehouse_id);
    if (q.supplier_id) p.set('supplier_id', q.supplier_id);
    if (q.category_id) p.set('category_id', q.category_id);
    if (q.abc) p.set('abc', q.abc);
    if (q.xyz) p.set('xyz', q.xyz);
    if (q.bucket) p.set('bucket', q.bucket);
    if (q.source) p.set('source', q.source);
    if (q.search) p.set('search', q.search);
    if (q.target_basis) p.set('target_basis', q.target_basis);
    if (q.scope) p.set('scope', q.scope);
    if (q.sort_by) p.set('sort_by', q.sort_by);
    if (q.sort_dir) p.set('sort_dir', q.sort_dir);
    if (q.page) p.set('page', String(q.page));
    if (q.pageSize) p.set('pageSize', String(q.pageSize));
    const qs = p.toString();
    return this.http.get<CriticalStockResponse>(`${this.base}/critical-stock${qs ? '?' + qs : ''}`);
  }

  /** RA-PRO.17 — Compra sugerida anclada en el ritmo de compra REAL (entrada X-A-40). */
  purchaseSuggestion(q: PurchaseSuggestionQuery): Observable<PurchaseSuggestionResponse> {
    const p = new URLSearchParams();
    if (q.warehouse_ids?.length) p.set('warehouse_ids', q.warehouse_ids.join(','));
    else if (q.warehouse_id) p.set('warehouse_id', q.warehouse_id);
    if (q.supplier_id) p.set('supplier_id', q.supplier_id);
    if (q.category_id) p.set('category_id', q.category_id);
    if (q.search) p.set('search', q.search);
    if (q.coverage_days) p.set('coverage_days', String(q.coverage_days));
    if (q.bucket) p.set('bucket', q.bucket);
    if (q.scope) p.set('scope', q.scope);
    if (q.page) p.set('page', String(q.page));
    if (q.pageSize) p.set('pageSize', String(q.pageSize));
    if (q.brand_id) p.set('brand_id', q.brand_id);
    if (q.product_ids?.length) p.set('product_ids', q.product_ids.join(','));
    const qs = p.toString();
    return this.http.get<PurchaseSuggestionResponse>(`${this.base}/purchase-suggestion${qs ? '?' + qs : ''}`);
  }

  /** RA-PRO.32 — réplica del workbook del comprador (fila por SKU, columnas por punto de compra). */
  workbook(q: WorkbookQuery): Observable<WorkbookResponse> {
    const p = new URLSearchParams();
    if (q.supplier_id) p.set('supplier_id', q.supplier_id);
    if (q.category_id) p.set('category_id', q.category_id);
    if (q.search) p.set('search', q.search);
    if (q.coverage_days) p.set('coverage_days', String(q.coverage_days));
    if (q.coverage_mode) p.set('coverage_mode', q.coverage_mode);
    if (q.scope) p.set('scope', q.scope);
    if (q.warehouse_ids?.length) p.set('warehouse_ids', q.warehouse_ids.join(','));
    if (q.group) p.set('group', q.group);
    if (q.page) p.set('page', String(q.page));
    if (q.pageSize) p.set('pageSize', String(q.pageSize));
    if (q.iad) p.set('iad', q.iad);
    if (q.only_overstock) p.set('only_overstock', 'true');
    if (q.agotados) p.set('agotados', 'true');
    if (q.freno) p.set('freno', 'true');
    if (q.brand_id) p.set('brand_id', q.brand_id);
    const qs = p.toString();
    return this.http.get<WorkbookResponse>(`${this.base}/workbook${qs ? '?' + qs : ''}`);
  }

  /** RA-PRO.32 — detalle drill-down de un SKU (desglose por almacén + economía). */
  workbookDetail(productId: string, coverageDays?: number): Observable<WorkbookDetailResponse> {
    const qs = coverageDays ? `?coverage_days=${coverageDays}` : '';
    return this.http.get<WorkbookDetailResponse>(`${this.base}/workbook/${productId}${qs}`);
  }

  /** [RA-PRO.65] Venta por mes del SKU (24 meses) de una sucursal, o de la red si no hay `code`. */
  /** `[RA-NEG.1]` Costo, precio, margen, lo pagado y el proveedor de UN producto (panel del desglose). */
  negociacion(productId: string): Observable<PedidoNegociacionDto> {
    return this.http.get<PedidoNegociacionDto>(`${this.base}/negociacion/${productId}`);
  }

  monthlySales(productId: string, code?: string): Observable<MonthlySalesResponse> {
    const qs = code ? `?code=${encodeURIComponent(code)}` : '';
    return this.http.get<MonthlySalesResponse>(`${this.base}/workbook/${productId}/monthly${qs}`);
  }

  /** RA-PRO.44 — OCs abiertas del SKU: folio, fecha, llegada estimada y qué se pidió. */
  inTransit(productId: string): Observable<InTransitResponse> {
    return this.http.get<InTransitResponse>(`${this.base}/in-transit/${productId}`);
  }

  /** `[PQ.20]` El interruptor de la escritura a Kepler (sucursal × tipo). */
  keplerSwitch(): Observable<KeplerSwitchResponse> {
    return this.http.get<KeplerSwitchResponse>(`${this.base}/kepler-escritura`);
  }
  setKeplerSwitch(sucursal: string, tipo: KeplerTipo, body: { encendida: boolean; tope_dia: number | null; nota?: string | null; genera_orden?: boolean }): Observable<KeplerSwitchResponse> {
    return this.http.put<KeplerSwitchResponse>(`${this.base}/kepler-escritura/${sucursal}/${tipo}`, body);
  }

  /** RA-PRO.45 — todas las OCs de Kepler abiertas, por antigüedad. La vista inversa de "En camino". */
  openPurchaseOrders(q?: { sucursal?: string; min_days?: number }): Observable<OpenOcResponse> {
    const p = new URLSearchParams();
    if (q?.sucursal) p.set('sucursal', q.sucursal);
    if (q?.min_days) p.set('min_days', String(q.min_days));
    const qs = p.toString();
    return this.http.get<OpenOcResponse>(`${this.base}/open-purchase-orders${qs ? '?' + qs : ''}`);
  }

  /**
   * [RA-PRO.63] Flujo requisición → OC Kepler → entrada del periodo (liga sugerida, surtido y
   * productos negados). Solo lectura.
   */
  purchaseFlow(q?: { dias?: number; sucursal?: string }): Observable<FlujoComprasDto> {
    const p = new URLSearchParams();
    if (q?.dias) p.set('dias', String(q.dias));
    if (q?.sucursal) p.set('sucursal', q.sucursal);
    const qs = p.toString();
    return this.http.get<FlujoComprasDto>(`${this.base}/purchase-flow${qs ? '?' + qs : ''}`);
  }

  /** [RA-PRO.61] Una OC de Kepler completa (todos los renglones, recepciones, seguimiento) para su PDF. */
  openPurchaseOrderDetail(sucursal: string, folio: string): Observable<OcDetalle> {
    return this.http.get<OcDetalle>(`${this.base}/open-purchase-orders/${encodeURIComponent(sucursal)}/${encodeURIComponent(folio)}`);
  }

  /** [PQ.196] La repartición de la compra de una OC por sucursal, sin precios. Sólo lee. */
  ocReparticion(sucursal: string, folio: string): Observable<ReparticionCompraDto> {
    return this.http.get<ReparticionCompraDto>(
      `${this.base}/open-purchase-orders/${encodeURIComponent(sucursal)}/${encodeURIComponent(folio)}/allocation`);
  }

  /** [PQ.196] La repartición de una requisición por sucursal, sin precios. Sólo lee. */
  requisicionReparticion(id: string): Observable<ReparticionCompraDto> {
    return this.http.get<ReparticionCompraDto>(`${this.base}/requisitions/${encodeURIComponent(id)}/allocation`);
  }

  /** [PQ.110] ¿Se puede ofrecer «Cancelar en Kepler» para esta OC, y si no, por qué? No escribe. */
  ocCancelacion(sucursal: string, folio: string): Observable<OcCancelacionDisponibleDto> {
    return this.http.get<OcCancelacionDisponibleDto>(
      `${this.base}/open-purchase-orders/${encodeURIComponent(sucursal)}/${encodeURIComponent(folio)}/cancelacion`);
  }

  /** [PQ.160] ¿Se puede ofrecer «Editar cantidades» para esta OC, y con qué renglones? No escribe. */
  ocEdicion(sucursal: string, folio: string): Observable<OcEdicionDisponibleDto> {
    return this.http.get<OcEdicionDisponibleDto>(
      `${this.base}/open-purchase-orders/${encodeURIComponent(sucursal)}/${encodeURIComponent(folio)}/edicion`);
  }

  /** [PQ.160] Cambia en Kepler las cantidades de la OC, con motivo. Devuelve aplicada | rechazada con el porqué. */
  editarOc(sucursal: string, folio: string, renglones: Array<{ renglon: number; cantidad: number }>, motivo: string): Observable<OcEdicionDto> {
    return this.http.post<OcEdicionDto>(
      `${this.base}/open-purchase-orders/${encodeURIComponent(sucursal)}/${encodeURIComponent(folio)}/editar`, { renglones, motivo });
  }

  /** [KR.7] ¿Se puede ofrecer «Cancelar en Kepler» en la ficha de esta requisición? No escribe. */
  requisicionCancelacion(id: string): Observable<RequisicionCancelacionDisponibleDto> {
    return this.http.get<RequisicionCancelacionDisponibleDto>(`${this.base}/requisitions/${encodeURIComponent(id)}/kepler-cancellation`);
  }

  /** [KR.7] Cancela en Kepler la requisición de compra de esta ficha (D43: la de la Suite queda cancelada). */
  cancelarRequisicionKepler(id: string, motivo: string): Observable<RequisicionCancelacionDto> {
    return this.http.post<RequisicionCancelacionDto>(`${this.base}/requisitions/${encodeURIComponent(id)}/kepler-cancellation`, { motivo });
  }

  /** [PQ.110] Cancela la OC en Kepler (como Kepler). Devuelve cancelada | rechazada con el porqué. */
  cancelarOc(sucursal: string, folio: string, motivo: string): Observable<OcCancelacionDto> {
    return this.http.post<OcCancelacionDto>(
      `${this.base}/open-purchase-orders/${encodeURIComponent(sucursal)}/${encodeURIComponent(folio)}/cancelar`, { motivo });
  }

  /** [RA-PRO.62] Guarda el estatus de seguimiento de una OC (registro de Compras; no toca Kepler). */
  setPurchaseOrderFollowup(sucursal: string, folio: string, body: OcSeguimientoInputDto) {
    return this.http.put<OcSeguimientoGuardadoDto>(
      `${this.base}/open-purchase-orders/${encodeURIComponent(sucursal)}/${encodeURIComponent(folio)}/seguimiento`, body);
  }

  /**
   * RA-PRO.32.5 — Workbook del comprador a XLSX con LOS MISMOS filtros que la tabla en
   * pantalla (incluye group=desglosar/englobar + iad + sobrestock). `flat=true` → una sola
   * hoja (plano); default → una hoja por proveedor. Exporta TODO sin paginar.
   */
  exportWorkbookXlsx(q: WorkbookQuery, flat = false) {
    const p = new URLSearchParams();
    if (q.supplier_id) p.set('supplier_id', q.supplier_id);
    if (q.category_id) p.set('category_id', q.category_id);
    if (q.search) p.set('search', q.search);
    if (q.coverage_days) p.set('coverage_days', String(q.coverage_days));
    if (q.coverage_mode) p.set('coverage_mode', q.coverage_mode);
    if (q.scope) p.set('scope', q.scope);
    if (q.warehouse_ids?.length) p.set('warehouse_ids', q.warehouse_ids.join(','));
    if (q.group) p.set('group', q.group);
    if (q.iad) p.set('iad', q.iad);
    if (q.only_overstock) p.set('only_overstock', 'true');
    if (q.freno) p.set('freno', 'true');
    if (flat) p.set('flat', 'true');
    if (q.brand_id) p.set('brand_id', q.brand_id);
    const qs = p.toString();
    return this.http.get(`${this.base}/workbook.xlsx${qs ? '?' + qs : ''}`, { responseType: 'blob', observe: 'response' });
  }

  /** RA-PRO.20 — traspaso preciso CEDIS→sucursal (topología). */
  transferSuggestion(q: TransferSuggestionQuery): Observable<TransferSuggestionResponse> {
    const p = new URLSearchParams();
    if (q.warehouse_id) p.set('warehouse_id', q.warehouse_id);
    if (q.supplier_id) p.set('supplier_id', q.supplier_id);
    if (q.category_id) p.set('category_id', q.category_id);
    if (q.search) p.set('search', q.search);
    if (q.coverage_days) p.set('coverage_days', String(q.coverage_days));
    if (q.page) p.set('page', String(q.page));
    if (q.pageSize) p.set('pageSize', String(q.pageSize));
    if (q.brand_id) p.set('brand_id', q.brand_id);
    if (q.product_ids?.length) p.set('product_ids', q.product_ids.join(','));
    if (q.warehouse_ids?.length) p.set('warehouse_ids', q.warehouse_ids.join(','));
    const qs = p.toString();
    return this.http.get<TransferSuggestionResponse>(`${this.base}/transfer-suggestion${qs ? '?' + qs : ''}`);
  }

  /** RA-PRO.19 — sobrestock (capital inmovilizado) topología-aware. */
  overstock(q: OverstockQuery): Observable<OverstockResponse> {
    const p = new URLSearchParams();
    if (q.warehouse_id) p.set('warehouse_id', q.warehouse_id);
    if (q.supplier_id) p.set('supplier_id', q.supplier_id);
    if (q.category_id) p.set('category_id', q.category_id);
    if (q.search) p.set('search', q.search);
    if (q.over_days) p.set('over_days', String(q.over_days));
    if (q.page) p.set('page', String(q.page));
    if (q.pageSize) p.set('pageSize', String(q.pageSize));
    if (q.brand_id) p.set('brand_id', q.brand_id);
    if (q.product_ids?.length) p.set('product_ids', q.product_ids.join(','));
    if (q.warehouse_ids?.length) p.set('warehouse_ids', q.warehouse_ids.join(','));
    const qs = p.toString();
    return this.http.get<OverstockResponse>(`${this.base}/overstock${qs ? '?' + qs : ''}`);
  }

  /** Export XLSX con diseño (mismos filtros; exporta TODO el filtro, sin paginar). */
  criticalStockXlsx(q: CriticalStockQuery) {
    const p = new URLSearchParams();
    if (q.warehouse_ids?.length) p.set('warehouse_ids', q.warehouse_ids.join(','));
    else if (q.warehouse_id) p.set('warehouse_id', q.warehouse_id);
    if (q.supplier_id) p.set('supplier_id', q.supplier_id);
    if (q.category_id) p.set('category_id', q.category_id);
    if (q.abc) p.set('abc', q.abc);
    if (q.xyz) p.set('xyz', q.xyz);
    if (q.bucket) p.set('bucket', q.bucket);
    if (q.source) p.set('source', q.source);
    if (q.search) p.set('search', q.search);
    if (q.target_basis) p.set('target_basis', q.target_basis);
    if (q.scope) p.set('scope', q.scope);
    if (q.sort_by) p.set('sort_by', q.sort_by);
    if (q.sort_dir) p.set('sort_dir', q.sort_dir);
    const qs = p.toString();
    return this.http.get(`${this.base}/critical-stock.xlsx${qs ? '?' + qs : ''}`, {
      responseType: 'blob',
      observe: 'response',
    });
  }

  /** Export XLSX con diseño de un PEDIDO armado en el cliente (cockpit / consolidado). */
  exportPedidoXlsx(payload: PedidoExportPayload) {
    return this.http.post(`${this.base}/pedido.xlsx`, payload, { responseType: 'blob', observe: 'response' });
  }
  /** Export XLSX con diseño de una requisición ya creada (por id). */
  exportRequisitionXlsx(id: string) {
    return this.http.get(`${this.base}/requisitions/${id}/export.xlsx`, { responseType: 'blob', observe: 'response' });
  }

  deadStock(q: { warehouse_ids?: string[]; warehouse_id?: string; supplier_id?: string; search?: string; page?: number; pageSize?: number }): Observable<DeadStockResponse> {
    const p = new URLSearchParams();
    if (q.warehouse_ids?.length) p.set('warehouse_ids', q.warehouse_ids.join(','));
    else if (q.warehouse_id) p.set('warehouse_id', q.warehouse_id);
    if (q.supplier_id) p.set('supplier_id', q.supplier_id);
    if (q.search) p.set('search', q.search);
    if (q.page) p.set('page', String(q.page));
    if (q.pageSize) p.set('pageSize', String(q.pageSize));
    const qs = p.toString();
    return this.http.get<DeadStockResponse>(`${this.base}/dead-stock${qs ? '?' + qs : ''}`);
  }

  /**
   * `[RA.PM]` La autopsia de la compra: lo comprado contra lo que volvió a salir.
   *
   * ⛔ Lee una matvista que se construye de noche; si la migración `20261009133029` no está
   * aplicada, esto devuelve 42P01. Es a propósito: una pestaña rota se ve y se arregla, una
   * pestaña vacía se lee como "no hay compras que no rindieran".
   */
  postmortem(q: {
    warehouse_ids?: string[]; supplier_id?: string; search?: string;
    veredicto?: string; solo_venden?: boolean; page?: number; pageSize?: number;
  }): Observable<PostmortemResponse> {
    const p = new URLSearchParams();
    if (q.warehouse_ids?.length) p.set('warehouse_ids', q.warehouse_ids.join(','));
    if (q.supplier_id) p.set('supplier_id', q.supplier_id);
    if (q.search) p.set('search', q.search);
    if (q.veredicto) p.set('veredicto', q.veredicto);
    if (q.solo_venden === false) p.set('solo_venden', '0');
    if (q.page) p.set('page', String(q.page));
    if (q.pageSize) p.set('pageSize', String(q.pageSize));
    const qs = p.toString();
    return this.http.get<PostmortemResponse>(`${this.base}/postmortem${qs ? '?' + qs : ''}`);
  }

  /**
   * `[RA.CAP]` Lo que YA le debemos a cada acreedor, en corto, para cruzarlo con el proveedor del
   * pedido. Sale del MISMO `resumen()` que publica el estado de cuenta de Finanzas (Fase ECA), no
   * de una consulta nueva: dos cálculos de la misma deuda darían dos cifras y nadie sabría cuál.
   *
   * ⛔ Vive en `/finance/...` y no en `/commercial/...` a propósito: la deuda es de Finanzas, y
   * Compras la LEE. Lo único que se amplió es el permiso de esa ruta.
   */
  deudaPorProveedor(): Observable<DeudaProveedorResponse> {
    return this.http.get<DeudaProveedorResponse>(`${environment.apiUrl}/finance/creditor-statements/por-proveedor`);
  }

  /**
   * `[RA.SOB]` Sobrante: dónde está parado el inventario por tramo de cobertura, y qué de eso lo
   * compramos y nunca salió. Punto 2 de los tres que pidió Edgar el 2026-10-08.
   */
  sobrante(q: {
    warehouse_ids?: string[]; supplier_id?: string; search?: string;
    tramo?: string; solo_quedado?: boolean; ventana_dias?: number;
    page?: number; pageSize?: number;
  }): Observable<SobranteResponse> {
    const p = new URLSearchParams();
    if (q.warehouse_ids?.length) p.set('warehouse_ids', q.warehouse_ids.join(','));
    if (q.supplier_id) p.set('supplier_id', q.supplier_id);
    if (q.search) p.set('search', q.search);
    if (q.tramo) p.set('tramo', q.tramo);
    // ⚠️ Se manda SIEMPRE que sea `false`: omitirlo deja ganar el default del backend (true) y el
    // comprador vería el filtro apagado en pantalla y prendido en los datos.
    if (q.solo_quedado === false) p.set('solo_quedado', '0');
    if (q.ventana_dias) p.set('ventana_dias', String(q.ventana_dias));
    if (q.page) p.set('page', String(q.page));
    if (q.pageSize) p.set('pageSize', String(q.pageSize));
    const qs = p.toString();
    return this.http.get<SobranteResponse>(`${this.base}/sobrante${qs ? '?' + qs : ''}`);
  }

  summary(q: { warehouse_id?: string; warehouse_ids?: string[]; supplier_id?: string; search?: string; category_id?: string; target_basis?: string }): Observable<ReplenishmentSummary> {
    const p = new URLSearchParams();
    if (q.warehouse_ids?.length) p.set('warehouse_ids', q.warehouse_ids.join(','));
    else if (q.warehouse_id) p.set('warehouse_id', q.warehouse_id);
    if (q.supplier_id) p.set('supplier_id', q.supplier_id);
    if (q.search) p.set('search', q.search);
    if (q.category_id) p.set('category_id', q.category_id);
    if (q.target_basis) p.set('target_basis', q.target_basis);
    const qs = p.toString();
    return this.http.get<ReplenishmentSummary>(`${this.base}/critical-stock/summary${qs ? '?' + qs : ''}`);
  }

  /** `[PQ.203]` Las líneas en las que se elige a quién comprarle. */
  openSupplierLines(): Observable<OpenSupplierLinesResponse> {
    return this.http.get<OpenSupplierLinesResponse>(`${this.base}/buy-from/lines`);
  }
  setOpenSupplierLine(supplierId: string, enabled: boolean): Observable<OpenSupplierLinesResponse> {
    return this.http.put<OpenSupplierLinesResponse>(`${this.base}/buy-from/lines/${supplierId}`, { enabled });
  }
  /** A quién se propone comprarle cada producto, y el costo de cada proveedor. Sólo lee. */
  buyFromOptions(items: NonNullable<BuyFromQueryDto['items']>): Observable<BuyFromResponse> {
    return this.http.post<BuyFromResponse>(`${this.base}/buy-from/options`, { items });
  }

  filters(): Observable<ReplenishmentFilters> {
    return this.http.get<ReplenishmentFilters>(`${this.base}/filters`);
  }

  /** RA-PRO.12 — categorías de compra (normalización). */
  listCategories(search?: string): Observable<CategoryAdmin[]> {
    const qs = search ? `?search=${encodeURIComponent(search)}` : '';
    return this.http.get<CategoryAdmin[]>(`${this.base}/categories${qs}`);
  }
  renameCategory(id: string, name: string): Observable<{ id: string; name: string }> {
    return this.http.post<{ id: string; name: string }>(`${this.base}/categories/${id}/rename`, { name });
  }
  mergeCategories(into_id: string, from_ids: string[]): Observable<{ into: string; merged: number; products_repointed: number }> {
    return this.http.post<{ into: string; merged: number; products_repointed: number }>(`${this.base}/categories/merge`, { into_id, from_ids });
  }
  autoDedupCategories(): Observable<{ groups: number; merged: number; products_repointed: number }> {
    return this.http.post<{ groups: number; merged: number; products_repointed: number }>(`${this.base}/categories/auto-dedup`, {});
  }

  listRequisitions(q?: { estado?: string; warehouse_id?: string; source_type?: string; batch_id?: string; search?: string; kepler?: 'sin_documento'; de_sucursal?: boolean; page?: number; pageSize?: number }): Observable<{ total: number; page: number; pageSize: number; rows: RequisitionRow[]; resumen: RequisitionResumen[] }> {
    const p = new URLSearchParams();
    if (q?.estado) p.set('estado', q.estado);
    if (q?.warehouse_id) p.set('warehouse_id', q.warehouse_id);
    if (q?.source_type) p.set('source_type', q.source_type);
    if (q?.batch_id) p.set('batch_id', q.batch_id);
    if (q?.search) p.set('search', q.search);
    if (q?.kepler) p.set('kepler', q.kepler);   // `[PQ.1]` aprobadas sin documento en Kepler
    if (q?.de_sucursal) p.set('de_sucursal', '1');   // `[AB.32]` las que pidió una sucursal
    if (q?.page) p.set('page', String(q.page));
    if (q?.pageSize) p.set('pageSize', String(q.pageSize));
    const qs = p.toString();
    return this.http.get<{ total: number; page: number; pageSize: number; rows: RequisitionRow[]; resumen: RequisitionResumen[] }>(`${this.base}/requisitions${qs ? '?' + qs : ''}`);
  }

  /**
   * `[RQ.8]` Crea TODAS las requisiciones de un «Armar» en una sola transacción, bajo un folio de
   * lote. Reemplaza las N llamadas sueltas: con aquéllas, un fallo a la mitad dejaba medio pedido
   * creado y el aviso decía «error parcial» sin decir cuál.
   */
  /**
   * `[RA-UX.1b]` El servidor contesta 409 `LOTE_REPETIDO` si el lote repite renglones de compra que
   * la misma persona generó en la última hora. `allowDuplicate` es la confirmación explícita.
   */
  createRequisitionBatch(requisitions: CreateRequisitionDto[], allowDuplicate = false): Observable<RequisitionBatchResult> {
    return this.http.post<RequisitionBatchResult>(`${this.base}/requisitions/batch`,
      allowDuplicate ? { requisitions, allow_duplicate: true } : { requisitions });
  }
  /** `[RQ.8]` La bandeja por lote: una fila por «Armar», no por documento. */
  listRequisitionBatches(q?: { estado?: string; source_type?: string; page?: number; pageSize?: number }): Observable<RequisitionBatchListDto> {
    const p = new URLSearchParams();
    if (q?.estado) p.set('estado', q.estado);
    if (q?.source_type) p.set('source_type', q.source_type);
    if (q?.page) p.set('page', String(q.page));
    if (q?.pageSize) p.set('pageSize', String(q.pageSize));
    const qs = p.toString();
    return this.http.get<RequisitionBatchListDto>(`${this.base}/requisitions/batches${qs ? '?' + qs : ''}`);
  }

  /** `[RQ.1]` Refresca los costos contra el plan de hoy (sólo el costo, nunca la cantidad). */
  recalcularRequisicion(id: string): Observable<{ id: string; renglones_actualizados: number; total_cost: number; vigencia: RequisitionVigencia | null }> {
    return this.http.post<{ id: string; renglones_actualizados: number; total_cost: number; vigencia: RequisitionVigencia | null }>(`${this.base}/requisitions/${id}/recalculate`, {});
  }
  /** `[RQ.4]` Aprueba o rechaza varias de una; lo que no pasa vuelve con su motivo. */
  /** `[PQ.35]` Lo que espera a quien autoriza: cuántas, cuánto y las 10 más nuevas. Fuente del aviso de la campana. */
  porAprobar(): Observable<PorAprobarResumen> {
    return this.http.get<PorAprobarResumen>(`${this.base}/requisitions/por-aprobar`);
  }
  bulkRequisiciones(ids: string[], accion: 'approve' | 'reject', motivo?: string | null): Observable<{ pedidas: number; hechas: number; ok: string[]; fallas: Array<{ id: string; motivo: string }> }> {
    return this.http.post<{ pedidas: number; hechas: number; ok: string[]; fallas: Array<{ id: string; motivo: string }> }>(`${this.base}/requisitions/bulk`, { ids, accion, motivo: motivo ?? null });
  }

  getRequisition(id: string): Observable<RequisitionDetail> {
    return this.http.get<RequisitionDetail>(`${this.base}/requisitions/${id}`);
  }
  createRequisition(dto: CreateRequisitionDto): Observable<{ id: string; folio: string; estado: RequisitionEstado }> {
    return this.http.post<{ id: string; folio: string; estado: RequisitionEstado }>(`${this.base}/requisitions`, dto);
  }
  approve(id: string): Observable<{ id: string; estado: RequisitionEstado; kepler?: KeplerPushEstado }> {
    return this.http.post<{ id: string; estado: RequisitionEstado; kepler?: KeplerPushEstado }>(`${this.base}/requisitions/${id}/approve`, {});
  }
  /**
   * `[KR.4]` Reintenta escribir la requisición en Kepler. El camino normal es que salga sola al
   * aprobar; esto existe porque ese empuje es best-effort y puede rebotar.
   * Idempotente: si ya salió, devuelve el folio existente sin tocar el ERP.
   */
  pushKepler(id: string): Observable<KeplerPushResult> {
    return this.http.post<KeplerPushResult>(`${this.base}/requisitions/${id}/push-kepler`, {});
  }
  /**
   * `[PQ.174]` «Es la misma compra»: liga la requisición a una OC que ya está en Kepler y que la frena.
   * 400 si esa OC no es una de las que la frenan; 409 si ya es de otra requisición.
   */
  ligarOcKepler(id: string, oc: { oc_sucursal: string; oc_folio: string }): Observable<RequisicionLigadaOcDto> {
    return this.http.post<RequisicionLigadaOcDto>(`${this.base}/requisitions/${id}/ligar-oc-kepler`, oc);
  }
  /**
   * `[PQ.186]` **Manda la requisición aunque el freno del duplicado la detenga.** La tercera salida,
   * para cuando no hay OC que ligar porque el documento que frena ya es de otra requisición de la
   * Suite. Puede comprar dos veces: pide `COMPRAS_KEPLER_ESCRITURA` y el servidor deja constancia
   * en las notas de la requisición. 400 si no está frenada (ahí el camino es «Reintentar»).
   */
  pushKeplerForzado(id: string): Observable<KeplerPushResult> {
    return this.http.post<KeplerPushResult>(`${this.base}/requisitions/${id}/push-kepler-forzado`, {});
  }
  /** `[AB.32]` El motivo es OBLIGATORIO si la pidió una sucursal (el servidor contesta 400 sin él). */
  reject(id: string, motivo?: string | null): Observable<{ id: string; estado: RequisitionEstado }> {
    return this.http.post<{ id: string; estado: RequisitionEstado }>(`${this.base}/requisitions/${id}/reject`, { motivo: motivo ?? null });
  }
  /** RA.14 — approved → ordered (OC emitida / en tránsito). */
  /**
   * `[RQ.15]` Marcar ordenada exige decir CUÁL orden de compra de Kepler salió.
   *
   * ⚠️ Los dos campos son obligatorios y el backend devuelve 400 sin ellos. No es rigidez: la
   * junta requisición↔OC **no existía** —sólo se guardaba cuándo y quién ordenó— y por eso las 53
   * requisiciones ya ordenadas, por $11,586,824, no se pueden seguir hasta la entrada de
   * mercancía. Dejarlo opcional lo habría dejado vacío igual.
   */
  markOrdered(id: string, oc: { oc_sucursal: string; oc_folio: string }): Observable<{ id: string; estado: RequisitionEstado }> {
    return this.http.post<{ id: string; estado: RequisitionEstado }>(`${this.base}/requisitions/${id}/order`, oc);
  }
  /** RA.14 — ordered → received (+ cantidades recibidas por línea). */
  markReceived(id: string, lines?: ReceiveLine[]): Observable<{ id: string; estado: RequisitionEstado }> {
    return this.http.post<{ id: string; estado: RequisitionEstado }>(`${this.base}/requisitions/${id}/receive`, { lines });
  }
  /** RA.13a — captura del pedido mínimo del proveedor en cajas. */
  setSupplierMinBoxes(supplierId: string, boxes: number | null): Observable<{ id: string; min_order_boxes: number | null }> {
    return this.http.post<{ id: string; min_order_boxes: number | null }>(`${this.base}/suppliers/${supplierId}/min-boxes`, { boxes });
  }

  /** RA-PRO.3 — parámetros de compra por proveedor. */
  listSuppliers(search?: string): Observable<SupplierParam[]> {
    const qs = search ? `?search=${encodeURIComponent(search)}` : '';
    return this.http.get<SupplierParam[]>(`${this.base}/suppliers${qs}`);
  }
  setSupplierLeadTime(supplierId: string, days: number | null): Observable<{ id: string; lead_time_days: number | null }> {
    return this.http.post<{ id: string; lead_time_days: number | null }>(`${this.base}/suppliers/${supplierId}/lead-time`, { days });
  }
  /** RA-PRO.10/27 — parámetros de pedido (cadencia/colchón/mínimo + fill rate/colchón%/cobertura). */
  setSupplierOrderParams(supplierId: string, patch: SupplierOrderParamsDto): Observable<{ id: string }> {
    return this.http.post<{ id: string }>(`${this.base}/suppliers/${supplierId}/order-params`, patch);
  }
  /** RA-PRO.28 — override manual de unidad de venta (SUF/BF). Ambos null = vuelve a auto. */
  setProductUnitOverride(productId: string, patch: { pieces_per_unit?: number | null; box_factor?: number | null; sold_as?: string | null; note?: string | null }): Observable<{ product_id: string }> {
    return this.http.post<{ product_id: string }>(`${this.base}/products/${productId}/unit-override`, patch);
  }
  /** RA-PRO.27 — parámetros globales del pedido (fill rate + cobertura). */
  getReplenishmentSettings(): Observable<ReplenishmentSettings> {
    return this.http.get<ReplenishmentSettings>(`${this.base}/settings`);
  }
  updateReplenishmentSettings(patch: Partial<ReplenishmentSettings>): Observable<ReplenishmentSettings> {
    return this.http.post<ReplenishmentSettings>(`${this.base}/settings`, patch);
  }
  /** RA-PRO.10 — pedido consolidado al proveedor (cadencia+colchón, subido al mínimo). */
  supplierOrder(supplierId: string): Observable<SupplierOrder> {
    return this.http.get<SupplierOrder>(`${this.base}/suppliers/${supplierId}/order`);
  }

  /** RA-PRO.6 — topología de red de abasto (DRP CEDIS→sucursal). */
  networkTopology(): Observable<NetworkNode[]> {
    return this.http.get<NetworkNode[]>(`${this.base}/network`);
  }
  setWarehouseSource(warehouseId: string, sourceId: string | null): Observable<{ id: string; source_warehouse_id: string | null }> {
    return this.http.post<{ id: string; source_warehouse_id: string | null }>(`${this.base}/warehouses/${warehouseId}/source`, { source_warehouse_id: sourceId });
  }

  /** RA.8 — bandeja de hallazgos de reabastecimiento. */
  findings(q?: { status?: string; kind?: string; warehouse_id?: string; page?: number; pageSize?: number }): Observable<{ total: number; page: number; pageSize: number; status: string; rows: ReplenishmentFinding[] }> {
    const p = new URLSearchParams();
    if (q?.status) p.set('status', q.status);
    if (q?.kind) p.set('kind', q.kind);
    if (q?.warehouse_id) p.set('warehouse_id', q.warehouse_id);
    if (q?.page) p.set('page', String(q.page));
    if (q?.pageSize) p.set('pageSize', String(q.pageSize));
    const qs = p.toString();
    return this.http.get<{ total: number; page: number; pageSize: number; status: string; rows: ReplenishmentFinding[] }>(`${this.base}/findings${qs ? '?' + qs : ''}`);
  }
  scanNow(): Observable<{ findings: number }> {
    return this.http.post<{ findings: number }>(`${this.base}/scan-now`, {});
  }

  /** RA-PRO.8 — worklist "qué toca": ciclos de reabasto por almacén×proveedor. */
  worklist(q: WorklistQuery): Observable<WorklistResponse> {
    const p = new URLSearchParams();
    if (q.warehouse_ids?.length) p.set('warehouse_ids', q.warehouse_ids.join(','));
    else if (q.warehouse_id) p.set('warehouse_id', q.warehouse_id);
    if (q.via) p.set('via', q.via);
    if (q.status) p.set('status', q.status);
    if (q.search) p.set('search', q.search);
    if (q.target_basis) p.set('target_basis', q.target_basis);
    if (q.category_id) p.set('category_id', q.category_id);
    if (q.page) p.set('page', String(q.page));
    if (q.pageSize) p.set('pageSize', String(q.pageSize));
    const qs = p.toString();
    return this.http.get<WorklistResponse>(`${this.base}/worklist${qs ? '?' + qs : ''}`);
  }

  /** `[PQ.4]` La agenda del Ciclo: una fila por proveedor, mismos filtros que `worklist`, sin paginar (cabe entero). */
  worklistProveedores(q: WorklistQuery): Observable<AgendaProveedoresResponse> {
    const p = new URLSearchParams();
    if (q.warehouse_ids?.length) p.set('warehouse_ids', q.warehouse_ids.join(','));
    else if (q.warehouse_id) p.set('warehouse_id', q.warehouse_id);
    if (q.via) p.set('via', q.via);
    if (q.status) p.set('status', q.status);
    if (q.search) p.set('search', q.search);
    if (q.target_basis) p.set('target_basis', q.target_basis);
    if (q.category_id) p.set('category_id', q.category_id);
    const qs = p.toString();
    return this.http.get<AgendaProveedoresResponse>(`${this.base}/worklist/proveedores${qs ? '?' + qs : ''}`);
  }

  /** RA-PRO — histórico de compras al proveedor (tamaño típico de orden). warehouse_id opcional (el de compra; para traspasos, el hub). */
  supplierOrderHistory(supplierId: string, warehouseId?: string): Observable<SupplierOrderHistory> {
    const qs = warehouseId ? `?warehouse_id=${encodeURIComponent(warehouseId)}` : '';
    return this.http.get<SupplierOrderHistory>(`${this.base}/suppliers/${supplierId}/order-history${qs}`);
  }

  // ── RA.15 (ADR-031) — Órdenes de compra (OC) + recepción (OE) ─────────
  private readonly poBase = `${environment.apiUrl}/commercial/purchase-orders`;

  listPurchaseOrders(q?: { estado?: string; supplier_id?: string; warehouse_id?: string; page?: number; pageSize?: number }): Observable<{ total: number; page: number; pageSize: number; rows: PurchaseOrderRow[] }> {
    const p = new URLSearchParams();
    if (q?.estado) p.set('estado', q.estado);
    if (q?.supplier_id) p.set('supplier_id', q.supplier_id);
    if (q?.warehouse_id) p.set('warehouse_id', q.warehouse_id);
    if (q?.page) p.set('page', String(q.page));
    if (q?.pageSize) p.set('pageSize', String(q.pageSize));
    const qs = p.toString();
    return this.http.get<{ total: number; page: number; pageSize: number; rows: PurchaseOrderRow[] }>(`${this.poBase}${qs ? '?' + qs : ''}`);
  }
  getPurchaseOrder(id: string): Observable<PurchaseOrderDetail> {
    return this.http.get<PurchaseOrderDetail>(`${this.poBase}/${id}`);
  }
  /**
   * `[OC.1]` Las órdenes agrupadas por proveedor. Lo agrega el SERVIDOR porque la lista viene
   * paginada de 50 sobre 152 órdenes: agrupar la página daría totales de mentira.
   */
  ordenesPorProveedor(estado?: string, warehouseId?: string): Observable<{ estados: string[]; total: number; rows: OrdenesPorProveedorRow[] }> {
    const p = new URLSearchParams();
    if (estado) p.set('estado', estado);
    if (warehouseId) p.set('warehouse_id', warehouseId);
    const qs = p.toString();
    return this.http.get<{ estados: string[]; total: number; rows: OrdenesPorProveedorRow[] }>(`${this.poBase}/por-proveedor${qs ? '?' + qs : ''}`);
  }
  /**
   * `[OC.2]` Todo lo que falta pedirle a un proveedor, ya consolidado por SKU — una sola llamada.
   * Pedir el detalle de cada orden desde acá serían N viajes para un botón, y el papel saldría
   * distinto según cuál conteste primero.
   */
  consolidadoProveedor(supplierId: string, estado?: string): Observable<ConsolidadoProveedor> {
    const p = new URLSearchParams({ supplier_id: supplierId });
    if (estado) p.set('estado', estado);
    return this.http.get<ConsolidadoProveedor>(`${this.poBase}/consolidado?${p.toString()}`);
  }
  /** Export XLSX con diseño de una orden de compra (por id). */
  exportPurchaseOrderXlsx(id: string) {
    return this.http.get(`${this.poBase}/${id}/export.xlsx`, { responseType: 'blob', observe: 'response' });
  }
  /** Genera la OC desde una requisición aprobada. */
  createPOFromRequisition(requisitionId: string, body?: { expected_date?: string | null; notes?: string }): Observable<{ id: string; folio: string; estado: PurchaseOrderEstado; requisition_folio: string }> {
    return this.http.post<{ id: string; folio: string; estado: PurchaseOrderEstado; requisition_folio: string }>(`${this.poBase}/from-requisition/${requisitionId}`, body ?? {});
  }
  cancelPurchaseOrder(id: string): Observable<{ id: string; estado: PurchaseOrderEstado }> {
    return this.http.post<{ id: string; estado: PurchaseOrderEstado }>(`${this.poBase}/${id}/cancel`, {});
  }
  /** OE — registra una recepción (parcial permitido); mueve stock. */
  createReceipt(poId: string, dto: { lines: CreateReceiptLine[]; notes?: string; received_at?: string | null }): Observable<{ id: string; folio: string; po_estado: PurchaseOrderEstado; total_units: number; total_cost: number; stock_applied: boolean }> {
    return this.http.post<{ id: string; folio: string; po_estado: PurchaseOrderEstado; total_units: number; total_cost: number; stock_applied: boolean }>(`${this.poBase}/${poId}/receipts`, dto);
  }

  // ── Fase RE.10 — ajustes de compra (descuentos/apoyos + facturas duplicadas) ──
  private readonly adjBase = `${environment.apiUrl}/commercial/purchase-adjustments`;
  private adjParams(q: AdjustmentsQuery): string {
    const p = new URLSearchParams();
    if (q.doctype) p.set('doctype', q.doctype);
    if (q.categoria) p.set('categoria', q.categoria);
    if (q.grupo) p.set('grupo', q.grupo);
    if (q.search) p.set('search', q.search);
    if (q.date_from) p.set('date_from', q.date_from);
    if (q.date_to) p.set('date_to', q.date_to);
    if (q.page) p.set('page', String(q.page));
    if (q.pageSize) p.set('pageSize', String(q.pageSize));
    const qs = p.toString();
    return qs ? '?' + qs : '';
  }
  adjustmentsSummary(q: AdjustmentsQuery = {}): Observable<AdjustmentsSummary> {
    return this.http.get<AdjustmentsSummary>(`${this.adjBase}/summary${this.adjParams(q)}`);
  }
  adjustments(q: AdjustmentsQuery = {}): Observable<AdjustmentsListResponse> {
    return this.http.get<AdjustmentsListResponse>(`${this.adjBase}${this.adjParams(q)}`);
  }
  adjustmentsBySupplier(q: AdjustmentsQuery = {}): Observable<AdjustmentsSupplierRow[]> {
    return this.http.get<AdjustmentsSupplierRow[]>(`${this.adjBase}/by-supplier${this.adjParams(q)}`);
  }
  /** RE.10 — posibles facturas duplicadas (mismo proveedor + monto exacto en ≤N días). */
  adjustmentsDuplicates(windowDays?: number): Observable<DuplicatesResponse> {
    const qs = windowDays ? `?window_days=${windowDays}` : '';
    return this.http.get<DuplicatesResponse>(`${this.adjBase}/duplicates${qs}`);
  }
  /**
   * RE.2 — ajustes (X-D-40/55) que EXPLICAN el descuadre de una entrada: por
   * `entrada_folio` exacto cuando existe, si no por proveedor + ventana de fecha.
   */
  adjustmentsForEntrada(p: { sucursal?: string | null; proveedor_code?: string | null; entrada_folio?: string | null; date?: string | null; window_days?: number; delta?: number | null; tolerancia?: number }): Observable<AdjustmentsForEntradaResponse> {
    const q = new URLSearchParams();
    // `[RE.70]` Sin sucursal el servidor NO liga por folio (cada sucursal lleva su consecutivo).
    if (p.sucursal) q.set('sucursal', p.sucursal);
    if (p.proveedor_code) q.set('proveedor_code', p.proveedor_code);
    if (p.entrada_folio) q.set('entrada_folio', p.entrada_folio);
    if (p.date) q.set('date', p.date);
    if (p.window_days) q.set('window_days', String(p.window_days));
    // RE.21 — el hueco a explicar. Sin él, el server devuelve candidatos sin ranking (compat).
    if (p.delta != null && isFinite(p.delta) && p.delta !== 0) q.set('delta', String(Math.abs(p.delta)));
    if (p.tolerancia) q.set('tolerancia', String(p.tolerancia));
    const qs = q.toString();
    return this.http.get<AdjustmentsForEntradaResponse>(`${this.adjBase}/for-entrada${qs ? '?' + qs : ''}`);
  }
  /**
   * `[RE.22.1]` — renglones de UN ajuste, al expandirlo. Ver `AdjustmentLinesResponse.desglose`:
   * en una nota de crédito la lista vacía es la respuesta correcta, no un error.
   */
  adjustmentLines(p: { sucursal: string; folio: string; doctype?: string | null }): Observable<AdjustmentLinesResponse> {
    const q = new URLSearchParams();
    q.set('sucursal', p.sucursal);
    q.set('folio', p.folio);
    if (p.doctype) q.set('doctype', p.doctype);
    return this.http.get<AdjustmentLinesResponse>(`${this.adjBase}/lines?${q.toString()}`);
  }
  /** RE.10 — reconciliación descuento pago (c84) vs nota (X-D-55) por proveedor. */
  adjustmentsDiscountReconciliation(q: { date_from?: string; date_to?: string; search?: string } = {}): Observable<DiscountReconResponse> {
    const p = new URLSearchParams();
    if (q.date_from) p.set('date_from', q.date_from);
    if (q.date_to) p.set('date_to', q.date_to);
    if (q.search) p.set('search', q.search);
    const qs = p.toString();
    return this.http.get<DiscountReconResponse>(`${this.adjBase}/discount-reconciliation${qs ? '?' + qs : ''}`);
  }
  /** RE.10 — descuento no capturado (pronto pago perdido) por proveedor. */
  adjustmentsDiscountLeakage(search?: string): Observable<DiscountLeakageResponse> {
    const qs = search ? `?search=${encodeURIComponent(search)}` : '';
    return this.http.get<DiscountLeakageResponse>(`${this.adjBase}/discount-leakage${qs}`);
  }

  /** CXP.4 — Costo neto (landed cost) por proveedor: compras − descuento efectivo. */
  landedCost(q: { min_compras?: number; search?: string; date_from?: string; date_to?: string; only_anomalo?: boolean } = {}): Observable<LandedCostResponse> {
    const p = new URLSearchParams();
    if (q.min_compras) p.set('min_compras', String(q.min_compras));
    if (q.search) p.set('search', q.search);
    if (q.date_from) p.set('date_from', q.date_from);
    if (q.date_to) p.set('date_to', q.date_to);
    if (q.only_anomalo) p.set('only_anomalo', '1');
    const qs = p.toString();
    return this.http.get<LandedCostResponse>(`${this.adjBase}/landed-cost${qs ? '?' + qs : ''}`);
  }

  /** CXP.3 — "Compras 360" (el Excel): recepciones/facturas + OC + ajuste ligado exacto + neto. */
  compras360(q: Compras360Query = {}): Observable<Compras360Response> {
    const p = new URLSearchParams();
    if (q.search) p.set('search', q.search);
    if (q.sucursal) p.set('sucursal', q.sucursal);
    if (q.proveedor_code) p.set('proveedor_code', q.proveedor_code);
    if (q.date_from) p.set('date_from', q.date_from);
    if (q.date_to) p.set('date_to', q.date_to);
    if (q.ajuste) p.set('ajuste', q.ajuste);
    if (q.con_oc) p.set('con_oc', q.con_oc);
    if (q.comprobante) p.set('comprobante', q.comprobante);
    if (q.monto_min != null) p.set('monto_min', String(q.monto_min));
    if (q.monto_max != null) p.set('monto_max', String(q.monto_max));
    if (q.sort) { p.set('sort', q.sort); p.set('dir', q.dir || 'desc'); }
    if (q.page) p.set('page', String(q.page));
    if (q.pageSize) p.set('pageSize', String(q.pageSize));
    if (q.all) p.set('all', '1');
    const qs = p.toString();
    return this.http.get<Compras360Response>(`${this.adjBase}/compras-360${qs ? '?' + qs : ''}`);
  }

  /**
   * CXP.3 — catálogo de filtros de Compras 360. Los conteos son FACETAS: se le pasan los
   * filtros activos para que el "· N" del dropdown sea lo que la tabla va a devolver.
   */
  compras360Filters(q: Compras360Query = {}): Observable<Compras360Filters> {
    const p = new URLSearchParams();
    if (q.search) p.set('search', q.search);
    if (q.sucursal) p.set('sucursal', q.sucursal);
    if (q.proveedor_code) p.set('proveedor_code', q.proveedor_code);
    if (q.date_from) p.set('date_from', q.date_from);
    if (q.date_to) p.set('date_to', q.date_to);
    if (q.ajuste) p.set('ajuste', q.ajuste);
    if (q.con_oc) p.set('con_oc', q.con_oc);
    if (q.comprobante) p.set('comprobante', q.comprobante);
    if (q.monto_min != null) p.set('monto_min', String(q.monto_min));
    if (q.monto_max != null) p.set('monto_max', String(q.monto_max));
    const qs = p.toString();
    return this.http.get<Compras360Filters>(`${this.adjBase}/compras-360/filters${qs ? '?' + qs : ''}`);
  }

  /** RE.9 — evidencia (comprobante + OCR, URL de lectura prefirmada) de una orden de entrada, para el visor de Compras 360. */
  receiptEvidence(sucursal: string, folio: string): Observable<ReceiptEvidenceResponse> {
    const p = new URLSearchParams(); p.set('sucursal', sucursal); p.set('folio', folio);
    return this.http.get<ReceiptEvidenceResponse>(`${this.adjBase}/compras-360/evidence?${p.toString()}`);
  }

  /** CXP.6 — póliza contable (Kepler) de una recepción/factura: ¿cuadra? + patas. */
  polizaForReceipt(q: { sucursal: string; folio: string; tipo_pol?: string }): Observable<PolizaForReceipt> {
    const p = new URLSearchParams();
    p.set('sucursal', q.sucursal); p.set('folio', q.folio);
    if (q.tipo_pol) p.set('tipo_pol', q.tipo_pol);
    return this.http.get<PolizaForReceipt>(`${this.adjBase}/poliza-for-receipt?${p.toString()}`);
  }

  /** CXP.7 — cuadre contable por proveedor (estado de cuenta 201 de Kepler). */
  supplierLedger(q: { date_from?: string; date_to?: string; search?: string } = {}): Observable<SupplierLedgerResponse> {
    const p = new URLSearchParams();
    if (q.date_from) p.set('date_from', q.date_from);
    if (q.date_to) p.set('date_to', q.date_to);
    if (q.search) p.set('search', q.search);
    const qs = p.toString();
    return this.http.get<SupplierLedgerResponse>(`${this.adjBase}/supplier-ledger${qs ? '?' + qs : ''}`);
  }

  /** CXP.7 — desglose (auxiliar 201) de un proveedor: movimientos con folio/fecha/importe/saldo. */
  supplierLedgerDetail(q: { proveedor?: string; date_from?: string; date_to?: string }): Observable<SupplierLedgerDetailResponse> {
    const p = new URLSearchParams();
    if (q.proveedor) p.set('proveedor', q.proveedor);
    if (q.date_from) p.set('date_from', q.date_from);
    if (q.date_to) p.set('date_to', q.date_to);
    const qs = p.toString();
    return this.http.get<SupplierLedgerDetailResponse>(`${this.adjBase}/supplier-ledger/detail${qs ? '?' + qs : ''}`);
  }

  /** CXP.8 — cuadre POR FACTURA de un proveedor: entradas reales con estado de pago FIFO + cross-check vs 201. */
  supplierInvoiceLedger(q: { proveedor_code?: string; proveedor?: string }): Observable<SupplierInvoiceLedgerResponse> {
    const p = new URLSearchParams();
    if (q.proveedor_code) p.set('proveedor_code', q.proveedor_code);
    if (q.proveedor) p.set('proveedor', q.proveedor);
    const qs = p.toString();
    return this.http.get<SupplierInvoiceLedgerResponse>(`${this.adjBase}/supplier-invoice-ledger${qs ? '?' + qs : ''}`);
  }

  /** CXP.9 — tercera lente: FISCAL (ContPAQi) — proveedor en los 3 libros + evolución mensual ContPAQi. */
  supplierFiscalLedger(q: { proveedor?: string; ejercicio?: number }): Observable<SupplierFiscalLedgerResponse> {
    const p = new URLSearchParams();
    if (q.proveedor) p.set('proveedor', q.proveedor);
    if (q.ejercicio) p.set('ejercicio', String(q.ejercicio));
    const qs = p.toString();
    return this.http.get<SupplierFiscalLedgerResponse>(`${this.adjBase}/supplier-fiscal-ledger${qs ? '?' + qs : ''}`);
  }

  /** CXP.10 — "Lo que se debe" a proveedores según ContPAQi (saldo real de la 2120, balanza). */
  contpaqiPayables(q: { search?: string; only_stale?: boolean; ejercicio?: number } = {}): Observable<ContpaqiPayablesResponse> {
    const p = new URLSearchParams();
    if (q.search) p.set('search', q.search);
    if (q.only_stale) p.set('only_stale', '1');
    if (q.ejercicio) p.set('ejercicio', String(q.ejercicio));
    const qs = p.toString();
    return this.http.get<ContpaqiPayablesResponse>(`${this.adjBase}/contpaqi-payables${qs ? '?' + qs : ''}`);
  }
}

export interface SupplierLedgerMove { fecha: string | null; anio_mes: string; tipo_pol: string; tipo_label: string; folio: string; sucursal: string; cargo_abono: 'C' | 'A'; importe: number; signed: number; saldo: number; categoria: string; concepto: string | null }
export interface SupplierLedgerDetailResponse { proveedor: string | null; total: number; saldo_final: number; rows: SupplierLedgerMove[] }

export interface SupplierLedgerRow { proveedor: string | null; facturado: number; pagado: number; notas: number; devoluciones: number; otros: number; delta: number; n: number }
export interface SupplierLedgerResponse { source: string; total: number; totals: { facturado: number; pagado: number; notas: number; devoluciones: number; otros: number; delta: number }; rows: SupplierLedgerRow[] }

export type InvoiceEstado = 'pagada' | 'parcial' | 'pendiente';
export interface SupplierInvoiceRow { folio: string; sucursal: string; oc_folio: string | null; concepto: string | null; fecha: string | null; bruto: number; ajuste: number; neto: number; pagado: number; pendiente: number; estado: InvoiceEstado }
export interface SupplierInvoiceTotals {
  facturado: number; pagado: number; saldo: number; anticipo: number;
  n_facturas: number; n_pagadas: number; n_parciales: number; n_pendientes: number; pendiente_total: number; n_pagos: number;
  contable: { facturado: number; pagado: number; saldo: number } | null;
}
export interface SupplierInvoiceLedgerResponse { found: boolean; proveedor_code: string | null; proveedor_nombre: string | null; totals: SupplierInvoiceTotals | null; rows: SupplierInvoiceRow[] }

export interface FiscalBook { facturado: number; pagado: number; saldo: number }
export interface FiscalContpaqi extends FiscalBook { matched: boolean; cuentas: string[]; cuenta_nombre: string | null; saldo_ini: number; ejercicio: number | null; ejercicios?: number[]; n: number }
export interface FiscalMonth { anio_mes: string; abonos: number; cargos: number; saldo: number }
export interface SupplierFiscalLedgerResponse { proveedor: string | null; contpaqi: FiscalContpaqi; operativo: (FiscalBook & { proveedor_code: string }) | null; contable: FiscalBook | null; rows: FiscalMonth[] }

export interface ContpaqiPayableRow { cuenta: string; proveedor: string | null; proveedor_kepler: string | null; saldo: number; hasta: string; stale: boolean }
export interface ContpaqiPayablesResponse { as_of: string; ejercicio: number | null; ejercicios: number[]; total_debe: number; total_favor: number; neto: number; n: number; n_stale: number; rows: ContpaqiPayableRow[] }

export interface PolizaHeader { ejercicio: number; periodo: number; anio_mes: string; fecha: string | null; concepto: string | null; cargos: number; abonos: number; neto: number; num_lines: number }
export interface PolizaLine { ejercicio: number; periodo: number; num_movto: number; cuenta: string; cuenta_nombre: string | null; cuenta_afectable: boolean | null; cargo_abono: 'C' | 'A'; importe: number }
export interface PolizaForReceipt { found: boolean; cuadra: boolean; polizas: PolizaHeader[]; lines: PolizaLine[] }

/** `nota_sin_clasificar` (`[RE.67]`): notas de crédito sin motivo que diga que son descuento — fuera de `descuento`, declaradas aparte. */
export interface LandedCostRow { proveedor_code: string | null; proveedor_nombre: string | null; compras: number; desc_pago: number; desc_nota: number; descuento: number; rate: number; costo_neto: number; anomalo: boolean; nota_sin_clasificar?: number }
export interface LandedCostResponse { summary: { compras: number; descuento: number; costo_neto: number; rate: number; suppliers: number; nota_sin_clasificar?: number }; rows: LandedCostRow[] }

export type Compras360AjusteMode = 'con' | 'sin' | 'operativo' | 'comercial';
export type Compras360OcMode = 'con' | 'sin';
export type Compras360CompMode = 'sin' | 'con' | 'validado' | 'por_validar' | 'rechazado';
export interface Compras360Query { search?: string; sucursal?: string; proveedor_code?: string; date_from?: string; date_to?: string; ajuste?: Compras360AjusteMode; con_oc?: Compras360OcMode; comprobante?: Compras360CompMode; monto_min?: number; monto_max?: number; sort?: string; dir?: 'asc' | 'desc'; page?: number; pageSize?: number; all?: boolean }
export interface Compras360Row { sucursal: string; folio: string; receipt_date: string; proveedor_code: string; proveedor_nombre: string; oc_folio: string | null; vale_folio: string | null; factura: number; ajuste: number; n_ajuste: number;
  /** Parte del ajuste que es beneficio negociado (descuento/pronto pago/apoyo) vs la que es un problema. */
  ajuste_comercial: number; ajuste_operativo: number;
  neto: number; deposits: number; deposit_status: string | null; monto_match: boolean;
  // RE.13.4 — lente de CUMPLIMIENTO: el descuadre, quién decidió y la antigüedad. La pregunta
  // de ese lente es "¿en qué anda el proceso?", no "¿cuánto costó?".
  discrepancy_amount: number | null; decidio: string | null; dias: number }
export interface Compras360Response { total: number; page: number; pageSize: number; /** Última corrida del importer que puebla el espejo (ISO) — frescura del dato. */ data_as_of?: string | null; /** [OBS.6.3] Veredicto sobre esa frescura (tolerancia 26 h: el importer es nocturno). Sin marca = rezago, nunca ok. */ freshness?: { data_as_of: string | null; stale: boolean; age_human: string | null; inputs: { key: string; label: string; at: string | null; age_human: string | null; stale: boolean }[] }; /** El export cortó filas (all + total > tope). */ truncated?: boolean; totals: { factura: number; ajuste: number; neto: number; ajuste_comercial: number; ajuste_operativo: number; con_comprobante: number }; rows: Compras360Row[] }
export interface Compras360Filters { sucursales: { code: string; name?: string; n: number }[]; proveedores: { code: string; nombre: string | null; n: number }[]; monto_max: number }
export interface ReceiptEvidenceFile { role?: string; url: string; public_id?: string; kind?: string; name?: string }
export interface ReceiptEvidenceDeposit { id: string; files: ReceiptEvidenceFile[]; ocr_folio: string | null; ocr_fecha: string | null; ocr_proveedor: string | null; ocr_rfc: string | null; ocr_subtotal: number | null; ocr_iva: number | null; ocr_monto: number | null; ocr_status: string | null; monto_match: boolean | null; discrepancy_kind: string | null; discrepancy_amount: number | null; status: string; comentarios: string | null; validated_by: string | null; validated_at: string | null; motivo_rechazo: string | null; created_by: string | null; created_at: string }
export interface ReceiptEvidenceResponse { deposits: ReceiptEvidenceDeposit[] }
