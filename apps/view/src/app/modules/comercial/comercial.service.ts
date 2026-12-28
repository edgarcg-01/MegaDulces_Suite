import { HttpClient, HttpParams } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable } from 'rxjs';
import { environment } from '../../../environments/environment';
// [VP.2.1] La forma de la procedencia la define el contrato, no cada consumidor.
import type { CasillaAntesDelCambio, CasillaPedida, ResultadoCambioFicha, Freshness, ExpenseFamilia, DefinicionVista, CaducidadUnidad, CaducidadUnidadesProducto, FefoMotivo } from '@megadulces/contracts';
import type { PeriodCoverageWire, PeriodComparativoWire } from '@megadulces/contracts';
import type { ActaDeCorteDelFolio, CodigoSinProducto, PreparacionDeSucursal, ProductoSinLugar } from '@megadulces/contracts';
import type {
  BusquedaMaestro,
  ResultadoCambioEstadoCliente,
  VistaDelMaestro,
} from '@megadulces/contracts';
import type { AltaPorDia, ResumenDeCartera } from '@megadulces/contracts';

/** `[ICR.Z0.1]` Lo que devuelve abrir un folio (total o cíclico): un total trae sus negativos y su hora de corte. */
export type FolioAbierto = InventoryCount & { expected_items: number; expected_negative_items?: number | null; cut_at?: string | null; /** `[ICR.Z.PRUEBA]` Los anaqueles del folio de prueba, por su rótulo. */ test_aisles?: string[] };

/** `[ICR.Z.PRUEBA]` Un anaquel del mapa que se puede elegir para un folio de prueba (`GET counts/test-aisles`). */
export interface AnaquelParaPrueba { id: string; code: string; name: string; zona: string | null; walk_sequence: number | null; niveles: number; productos: number; /** `[ICR.FL.M5]` Todos sus niveles son de bodega. */ bodega?: boolean; }
/** `[ICR.Z.PRUEBA]` Tope de anaqueles de un folio de prueba (el servidor y la tabla lo repiten). */
export const MAX_ANAQUELES_PRUEBA = 3;
import type { ViajesTlmkResponse } from '@megadulces/contracts';
// `[ICR.Z1.16]` Ayuda por niveles: los tipos viven con sus reglas (sin Angular, probadas).
import type { AyudaDeLaCola, MiParteCerrada, RepartoDeLaCola } from './pages/conteo-ayuda';
import type { EstadoDeLaSucursal } from './pages/inventario-real';
import type { GeneracionRD } from './pages/comisiones-generacion.logic';
import type { CatalogoDelTelefono } from '../../core/services/inventory-offline.service';
import type { IncomeGroupBy as IncomeGroupByT, IncomeReport as IncomeReportT, IncomeTree as IncomeTreeT, IncomeTreeChildren as IncomeTreeChildrenT, IncomeDocumento as IncomeDocumentoT, IncomeSources as IncomeSourcesT, IncomeRecon as IncomeReconT, IncomeReconDetalle as IncomeReconDetalleT, IncomeGrain as IncomeGrainT } from '@megadulces/contracts';

// ── Tipos compartidos ────────────────────────────────────────────────
export interface AddressJsonb {
  line1?: string;
  line2?: string;
  city?: string;
  state?: string;
  zip?: string;
  country?: string;
}

export interface Customer {
  id: string;
  code: string;
  name: string;
  legal_name?: string | null;
  rfc?: string | null;
  /** FE.5 — régimen fiscal SAT del receptor (CFDI 4.0). */
  regimen_fiscal?: string | null;
  /** FE.5 — uso CFDI por defecto del cliente. */
  uso_cfdi?: string | null;
  email?: string | null;
  phone?: string | null;
  whatsapp?: string | null;
  sales_route?: string | null;
  billing_address?: AddressJsonb | null;
  shipping_address?: AddressJsonb | null;
  store_id?: string | null;
  default_price_list_id?: string | null;
  route_id?: string | null;
  route_name?: string | null;
  credit_limit?: number;
  payment_terms_days?: number;
  active?: boolean;
  notes?: string | null;
  /** Username del acceso Portal B2B enlazado (null si no tiene). Read-only. */
  portal_username?: string | null;
  created_at?: string;
  updated_at?: string;
  deleted_at?: string | null;
}

/** Respuesta de crear/resetear acceso Portal B2B (password one-time). */
export interface PortalAccessResult {
  user_id: string;
  username: string;
  temporary_password: string;
  message: string;
}

/**
 * Tienda (PdV) de Trade Marketing. Se enlaza opcionalmente a un customer
 * comercial vía `commercial.customers.store_id`. Por ahora la lista viene
 * del endpoint legacy `/api/stores` (DB legacy); post-cutover, mismo endpoint
 * resolverá contra la nueva DB.
 */
export interface Store {
  id: string;
  nombre: string;
  direccion?: string | null;
  latitud?: string | null;
  longitud?: string | null;
  activo?: boolean;
  zona_id?: string | null;
  zona?: string | null;
  ruta_id?: string | null;
  ruta_nombre?: string | null;
}

export interface Warehouse {
  id: string;
  code: string;
  name: string;
  address?: string | null;
  is_default?: boolean;
  active?: boolean;
  /** 'central' (sucursal/CEDIS físico) | 'truck' (camión de ruta del vendedor). */
  kind?: string;
  created_at?: string;
}

export interface PriceList {
  id: string;
  code: string;
  name: string;
  currency?: string;
  is_default?: boolean;
  active?: boolean;
  created_at?: string;
}

/**
 * Producto del catálogo (admin view). Mapea a `public.products` + JOINs a
 * brand/category. Trae todos los campos M.6.2 del importer Mega_Dulces.
 */
export interface Product {
  id: string;
  sku: string | null;
  barcode: string | null;
  nombre: string;
  description: string | null;
  brand_id: string | null;
  brand_name?: string | null;
  category_id: string | null;
  category_name?: string | null;
  supplier_id?: string | null;
  supplier_name?: string | null;
  unit_purchase: string | null;
  unit_sale: string | null;
  factor_purchase: number | null;
  factor_sale: number | null;
  iva_rate: number | null;
  ieps_rate: number | null;
  cost_base: number | null;
  cost_with_tax: number | null;
  cost_per_case: number | null;
  /** `[CAT.1]` Precio AL CLIENTE, lista BASE-MXN (la que coincide con lo que cobra la caja). */
  price_customer: number | null;
  price_min_qty: number | null;
  /** Cuando se actualizo ese precio. La pantalla lo publica: un precio viejo no se disimula. */
  price_updated_at: string | null;
  /**
   * [PR.1] Las cifras que el RESTO de la Suite ya usa, para que esta pantalla diga lo mismo.
   *
   * `uxc` = factor de caja del resolvedor con veredicto (`v_product_box_factor_consensus`), NO
   * `factor_sale`. `null` = no se puede afirmar, y `uxc_veredicto` dice por qué.
   * `costo_erp` = el árbitro (`analytics.v_erp_unit_cost`, mediana entre almacenes).
   *
   * ⛔ `cost_base` NO se reemplaza: es con lo que se valúa el inventario (ADR-051). Se muestran
   * los dos y `costo_difiere` declara la brecha — medido: 5,382 de 11,239 productos (48%) no
   * coinciden con el árbitro.
   */
  uxc?: number | null;
  uxc_veredicto?: 'consenso' | 'difiere_entre_plazas' | 'sin_testigo' | null;
  uxc_rango?: string | null;
  costo_erp?: number | null;
  costo_erp_almacenes?: number;
  costo_difiere?: boolean;
  location: string | null;
  location_warehouse: string | null;
  loyalty_points: number | null;
  activo: boolean;
  updated_at?: string;
  // Solo en findById:
  prices_count?: number;
  total_on_hand?: number;
  total_reserved?: number;
  total_available?: number;
}

export interface ProductsPage {
  data: Product[];
  pagination: { page: number; pageSize: number; total: number; pageCount: number };
}

export interface ProductSupplierOption {
  id: string;
  name: string;
  product_count: number;
}

/**
 * `[CAT.7]` Un renglón del **reporte de precios por proveedor**.
 *
 * Sale de `commercial.product_label_prices` — la misma fila que imprime la etiqueta del anaquel y
 * que lee el verificador del mostrador. Los `numeric` de Postgres llegan como **texto**: formatear
 * siempre con los helpers de `catalogo-reporte-columnas.ts`, nunca concatenando.
 *
 * ⚠️ `piece_price` es el precio de la unidad BASE (`unit_base`), que no siempre es la pieza: en los
 * SKUs con base `PAQ` ya es el paquete.
 */
export interface PriceReportRow {
  product_id: string;
  sku: string | null;
  nombre: string;
  activo: boolean;
  cost_base: string | number | null;
  supplier_id: string | null;
  supplier_name: string | null;
  brand_name: string | null;
  /** Plaza de la que salió el precio. En modo consolidado puede diferir entre renglones. */
  sucursal: string | null;
  unit_base: string | null;
  content: string | null;
  barcode: string | null;
  sold_by_kg: boolean | null;
  piece_price: string | number | null;
  wholesale_piece_min_qty: number | null;
  wholesale_piece_price: string | number | null;
  pack_size: number | null;
  pack_price: string | number | null;
  wholesale_pack_min_qty: number | null;
  wholesale_pack_price: string | number | null;
  box_size: number | null;
  box_price: string | number | null;
  computed_at: string | null;
}

/** Lo que la hoja impresa tiene que DECIR sobre sí misma: de qué plaza es y qué le falta. */
export interface PriceReportMeta {
  total: number;
  mostrados: number;
  /** La lista se cortó en `limite`. Un recorte mudo se lee como "el proveedor no tiene más". */
  truncado: boolean;
  limite: number;
  sucursal: string | null;
  sucursal_nombre: string | null;
  /** `true` = precio consolidado (la plaza que representa a la red), NO el de una sucursal. */
  consolidado: boolean;
  sin_precio: number;
  /** Cuándo se computaron estos precios. `null` = no se pudo medir, que NO es "hoy". */
  precios_al: string | null;
}

export interface PriceReportResponse {
  rows: PriceReportRow[];
  meta: PriceReportMeta;
}

/** Una plaza con precio cargado (las únicas que sirven para el reporte). */
export interface PriceReportBranch {
  sucursal: string;
  nombre: string;
  productos: number;
  computed_at: string | null;
}

export interface ProductStats {
  total: number;
  active: number;
  inactive: number;
  with_cost: number;
  with_location: number;
  with_price: number;
  /**
   * `[CAT.PRECIO]` Fecha del precio mas reciente de **la lista completa**, siempre — el buscador no
   * la toca. Alimenta el aviso de rezago.
   *
   * ⛔ Antes salia del universo FILTRADO: buscar el SKU 44430 imprimia «Precios actualizados el
   * 6 oct» cuando la lista se habia movido 13 minutos antes (medido en prod, 2026-10-09), y con un
   * producto de mas de 7 dias la pantalla acusaba a toda la red de tener la lista parada.
   *
   * ⚠️ Es un UPSERT sin churn: dice cuando cambio **algun** precio, no cuando se **verifico** la
   * lista. Es un piso de frescura, no una medicion del carril.
   */
  price_updated_at: string | null;
  /**
   * `[CAT.PRECIO]` Fecha del precio mas reciente **de lo que se esta viendo**. `null` cuando no hay
   * busqueda: ahi no existe un subconjunto del que hablar, y repetir el mismo numero se leeria como
   * dos mediciones distintas (ADR-056).
   */
  price_updated_at_filtrado: string | null;
  brands: number;
  categories: number;
  top_brands: { name: string; sku_count: number }[];
}

/** Un alta que comparte el codigo de barras con otra. */
export interface DupProduct {
  sku: string; nombre: string | null; unit: string | null; activo: boolean | null;
  supplier_name: string | null; precio_min: number | null; precio_max: number | null;
  sucursales: number;
  /** `[CAT.6]` A qué precio sale ESA alta en CADA plaza. Vacío = no se pudo saber. */
  por_sucursal: { sucursal: string; precio: number | null }[];
}

export interface DupBarcodeRow {
  barcode: string;
  /** Cuantos productos distintos escanean con este codigo. */
  altas: number;
  /**
   * `[CAT.4]` Las sucursales donde ese codigo escanea como 2+ productos.
   *
   * ⚠️ Vacio significa **no consta**, NO "en ninguna": `catalog.product_barcodes` no guarda plaza,
   * y el rastro sale de `product_label_prices`, que solo tiene el codigo de PIEZA. Si el duplicado
   * vive en el codigo de paquete o de caja, no deja rastro. La pantalla los distingue.
   */
  sucursales: string[];
  productos: DupProduct[];
  precio_min: number | null;
  precio_max: number | null;
  /** `false` = no se pudo saber el precio. NO significa que sea gratis. */
  precio_conocido: boolean;
  cobran_distinto: boolean;
}

export interface DupBarcodeResponse {
  total: number;
  /** Declara si el CONTEXTO de precio pudo calcularse. El defecto se detecta igual sin el. */
  precios_disponibles: boolean;
  /** `true` = el precio viene con grano por sucursal, asi que el rango es dispersion real. */
  precio_por_sucursal: boolean;
  rows: DupBarcodeRow[];
}

/** El precio de un producto en UNA sucursal. */
export interface PrecioSucursal {
  sucursal: string;
  pieza: number | null;
  mayoreo: number | null;
  /** Desde cuántas piezas aplica el mayoreo. */
  desde: number | null;
}

export interface PriceGapRow {
  sku: string;
  nombre: string | null;
  barcode: string | null;
  activo: boolean;
  supplier_name: string | null;
  sucursales: number;
  /** Las plazas donde está cada extremo del precio de pieza. */
  suc_barata: string | null;
  suc_cara: string | null;
  /** Una plaza cobra 3× lo de otra: casi siempre es que una capturó por pieza y otra por caja. */
  sospecha_unidad: boolean;
  pieza_min: number | null;
  pieza_max: number | null;
  pieza_pct: number;
  mayoreo_min: number | null;
  mayoreo_max: number | null;
  mayoreo_pct: number;
  por_sucursal: PrecioSucursal[];
}

export interface PriceGapResponse {
  total: number;
  /** `false` = esta base no tiene el precio con grano por sucursal: no hay nada que comparar. */
  comparable: boolean;
  rows: PriceGapRow[];
}

export interface UpdateProductDto {
  description?: string | null;
  location?: string | null;
  location_warehouse?: string | null;
  loyalty_points?: number | null;
  activo?: boolean;
}

export interface ProductPrice {
  id: string;
  price_list_id?: string;
  product_id: string;
  product_name?: string;
  product_description?: string | null;
  sku?: string | null;
  barcode?: string | null;
  brand_id?: string;
  brand_name?: string;
  category_id?: string | null;
  category_name?: string | null;
  cost_base?: number | null;
  cost_with_tax?: number | null;
  location?: string | null;
  loyalty_points?: number | null;
  price: number;
  tax_rate?: number;
  min_qty?: number;
  stock_available?: number | null;
  /** Rotación real: unidades vendidas 30d + tier del ERP. Dice si un precio importa. */
  sales_units_30d?: number | null;
  rotation_tier?: string | null;
  cost_per_case?: number | null;
}

/**
 * Diagnóstico de precio. Espejo de `PriceHealthFlag` del backend — los cuatro
 * son disjuntos, así que los contadores suman sin traslaparse.
 */
export type PriceHealthFlag = 'sentinel' | 'below_cost' | 'thin' | 'no_cost';

/** Qué filas pide la tabla de precios. */
export type PriceScope = 'priced' | 'unpriced' | 'all';

/** Contadores por lista. `catalog === priced + unpriced` siempre. */
export interface PriceListHealth {
  price_list_id: string;
  catalog: number;
  priced: number;
  unpriced: number;
  sentinel: number;
  /** Derivados del costo: ausentes para customer_b2b. */
  below_cost?: number;
  thin?: number;
  no_cost?: number;
  /** Último `updated_at` de la lista. Null = nunca se le cargó un precio. */
  last_price_update?: string | null;
}

export interface ProductPricesPage {
  data: ProductPrice[];
  pagination: { page: number; pageSize: number; total: number; pageCount: number };
}

export type OrderStatus = 'draft' | 'pending_approval' | 'confirmed' | 'fulfilled' | 'cancelled';
export type DeliveryType = 'route' | 'long_trip';

/** J16 — serie diaria de pedidos para sparkline de KPI. */
export interface OrderKpiSeries {
  range: { from: string; to: string };
  dates: string[];
  amount: number[];
  count: number[];
}

export interface Order {
  id: string;
  folio: string;
  customer_id: string;
  customer_name?: string;
  warehouse_id: string;
  warehouse_name?: string;
  status: OrderStatus;
  /** J.6.6 — tipo de entrega definido al crear el pedido. */
  delivery_type: DeliveryType;
  subtotal: number;
  discount_total?: number;
  tax_total?: number;
  total: number;
  notes?: string | null;
  user_id?: string;
  user_username?: string;
  route_id?: string | null;
  route_name?: string | null;
  created_at: string;
  confirmed_at?: string | null;
  fulfilled_at?: string | null;
  cancelled_at?: string | null;
  /** FE.5 — UUID del CFDI emitido para este pedido (null si aún no facturado). */
  cfdi_uuid?: string | null;
}

export interface OrderLine {
  id: string;
  order_id: string;
  product_id: string;
  product_name?: string;
  brand_name?: string;
  quantity: number;
  /** Cantidad original que pidió el cliente (snapshot al confirmar). */
  requested_quantity?: number | string | null;
  unit_price: number;
  discount_percent: number;
  line_total: number;
  notes?: string | null;
  /** Stock total en el almacén del pedido (no descontado por reservas). */
  stock_quantity?: number | string;
  /** Stock reservado por TODOS los pedidos en pending_approval/confirmed (incluye éste). */
  stock_reserved?: number | string;
  /** Máximo al que se puede subir esta línea sin exceder stock disponible. */
  stock_available?: number | string;
}

export interface OrderDetail extends Order {
  lines: OrderLine[];
}

export interface OrderHistoryEntry {
  id: string;
  order_id: string;
  from_status: OrderStatus | null;
  to_status: OrderStatus;
  changed_by_user_id: string;
  changed_by_username: string;
  reason?: string | null;
  snapshot?: any;
  created_at: string;
}

export interface StockRow {
  warehouse_id: string;
  warehouse_code?: string;
  warehouse_name?: string;
  product_id: string;
  product_name?: string;
  sku?: string | null;
  brand_id?: string;
  brand_name?: string;
  /** M.6.2 — costos del producto (Mega_Dulces) para mostrar valor + margen. */
  cost_base?: number | null;
  cost_with_tax?: number | null;
  location?: string | null;
  /** Valor del stock disponible al costo (qty_available × cost_base). */
  available_value?: number;
  available: number;
  reserved: number;
  on_hand: number;
}

/** [CANON.7.4a] Resumen de existencia por almacén, agregado en el servidor (`/inventory/stock/summary`). */
export interface StockSummaryWarehouse {
  warehouse_id: string;
  warehouse_name: string | null;
  lines: number;
  units: number;
  value: number;
  without_cost: number;
  healthy: number;
  critical: number;
  zero: number;
}

/** [CANON.7.4a] El resumen de TODA la selección, no de una página (antes se sumaban 500 filas en el navegador). */
export interface StockSummary {
  lines: number;
  units: number;
  value: number;
  without_cost: number;
  healthy: number;
  critical: number;
  zero: number;
  critical_threshold: number;
  by_warehouse: StockSummaryWarehouse[];
}

/**
 * Tipos de promoción soportados. Coinciden 1:1 con el CHECK del backend.
 */
export type PromotionType =
  | 'percent_off_product'
  | 'percent_off_basket'
  | 'nxm'
  | 'volume_discount'
  | 'bundle_fixed_price'
  | 'cross_sell_discount';

export interface PromotionVolumeTier {
  min_qty: number;
  percent: number;
}

export interface PromotionBundleItem {
  product_id: string;
  quantity: number;
}

/**
 * Config shape POR TIPO en el JSONB `rules`. Discriminated union — el UI
 * adapta el form según `promotion_type`.
 */
export type PromotionRules =
  | { product_id: string; percent: number } // percent_off_product
  | { percent: number } // percent_off_basket
  | { product_id: string; n_buy: number; m_pay: number } // nxm
  | { product_id: string; tiers: PromotionVolumeTier[] } // volume_discount
  | { items: PromotionBundleItem[]; price: number } // bundle_fixed_price
  | { trigger_product_id: string; target_product_id: string; percent: number }; // cross_sell_discount

export interface Promotion {
  id: string;
  code: string;
  name: string;
  description?: string | null;
  banner_url?: string | null;
  promotion_type: PromotionType;
  rules: PromotionRules;
  priority: number;
  starts_at?: string | null;
  ends_at?: string | null;
  usage_limit?: number | null;
  usage_count: number;
  min_order_amount?: number | null;
  applies_to: 'all_customers' | 'specific_customers';
  applies_to_customer_ids?: string[] | null;
  active: boolean;
  created_at: string;
  updated_at: string;
  deleted_at?: string | null;
}

export type StockMovementType = 'in' | 'out' | 'adjust' | 'reserve' | 'release' | 'sale';

export interface StockMovement {
  id: string;
  warehouse_id: string;
  warehouse_name?: string;
  product_id: string;
  product_name?: string;
  movement_type: StockMovementType;
  quantity: number;
  reference_type?: string | null;
  reference_id?: string | null;
  notes?: string | null;
  created_at: string;
  created_by_username?: string;
}

export interface ExpiringLot {
  id: string;
  lot_code: string;
  expiry_date: string;
  quantity: number | string;
  warehouse_id: string;
  warehouse_code: string;
  product_id: string;
  sku: string | null;
  product_name: string | null;
  days_to_expiry: number;
  value_at_cost: number | string;
  /** `[CE.3.1]` La sucursal de Kepler del almacén (para casar el juicio). Opcional: servidores previos no la traen. */
  plaza?: string | null;
  /**
   * `[CE.1.4] · [CE.1.7]` Lo SIN fecha del mismo producto en el mismo almacén = existencia de Kepler (ODS)
   * − lo fechado. Negativo = lo fechado excede la existencia. NULL/ausente = no se leyó.
   */
  na_qty?: number | string | null;
  /** `[CE.1.7]` Existencia de Kepler de la celda (ODS). NULL/ausente = no se leyó. */
  stock_erp?: number | string | null;
  /** `[CE.1.7]` Lo fechado (lotes con caducidad) de la celda. */
  dated_qty?: number | string | null;
  /**
   * `[CE.1.4]` true = puede estar ya vendido (la venta descuenta primero lo sin fecha). NULL/ausente = no se
   * sabe: nunca se pinta como cierto.
   */
  dated_may_be_stale?: boolean | null;
}

// ── P2.6 — Control de Caducidades ──────────────────────────────────
export interface ReviewFile { role: string; url: string; public_id?: string; kind?: string; name?: string;
  /** Firma efímera que devuelve /upload solo para la vista previa; no se persiste. */
  preview_url?: string; }

/** Un producto candidato para un código escaneado/tecleado (GET /expiry-reviews/resolve). */
export interface ResolveHit {
  id: string;
  sku: string | null;
  nombre: string | null;
  brand_id: string | null;
  brand_name: string | null;
  barcode: string | null;
  /** Presentacion de venta del catalogo (`unit_sale` x `factor_sale`). */
  unit_sale: string | null;
  factor_sale: number | null;
  /** Ubicacion de anaquel que el catalogo ya conoce (`products.location`). */
  location: string | null;
  /** Unidad a la que apunta el código leído (PZA | CJA | PAQ…). */
  scanned_unit: string | null;
  factor: number | null;
  /** Unidad de la hoja sugerida por el código: el EAN de caja pide "caja". */
  unit_hint: CaducidadUnidad | null;
}

export interface ResolveResult {
  code: string;
  match: ResolveHit | null;
  candidates: ResolveHit[];
  source: 'barcode' | 'sku' | 'legacy_barcode' | 'none';
  out_of_scope: boolean;
}

export interface ExpiryReview {
  id: string;
  warehouse_id: string;
  warehouse_code?: string;
  warehouse_name?: string;
  review_date: string;
  responsible_name?: string | null;
  status: 'draft' | 'submitted';
  notes?: string | null;
  default_location?: string | null;
  submitted_at?: string | null;
  created_at?: string;
  line_count?: number;
}

export interface ExpiryReviewLine {
  id: string;
  product_id?: string | null;
  product_code_raw?: string | null;
  product_name_raw?: string | null;
  sku?: string | null;
  product_name?: string | null;
  quantity: number | string;
  expiry_date?: string | null;
  condition?: 'bueno' | 'regular' | 'malo' | null;
  observations?: string | null;
  action?: string | null;
  location?: string | null;
  files?: ReviewFile[];
  fed_to_fefo?: boolean;
  /** Lo fechado en FEFO, en la unidad CAPTURADA (se compara contra `quantity`). */
  fefo_qty?: number | string;
  /** `[P2.9 paso 4]` Lo fechado en la unidad BASE del producto. `null` = renglón anterior al paso 4. */
  fefo_base_qty?: number | string | null;
  /** `[P2.9 paso 4]` Unidades base por unidad capturada que se usó (la base = 1). */
  fefo_factor?: number | string | null;
  /** `[P2.9 paso 4]` Por qué no fechó, o no fechó todo (lo dice el servidor). `null` = fechó todo o es anterior. */
  fefo_motivo?: FefoMotivo | null;
  /** Unidad en que se contó el renglón: una de las 7 de `caducidad-unidad`. */
  unit?: CaducidadUnidad | null;
}

export interface ExpiryReviewDetail extends ExpiryReview {
  lines: ExpiryReviewLine[];
}

/**
 * Una caducidad dada de alta desde tienda (captura directa, 2026-09-08).
 *
 * Es **el mismo objeto** que una hoja del expediente (`ExpiryHoja`), visto desde
 * la pantalla que lo acaba de crear: al guardar, el renglón ya recibe su folio y
 * queda archivado. Alias y no una interfaz aparte justamente para que no puedan
 * divergir — si el expediente gana un campo, la captura lo tiene.
 */
export type ExpiryEntry = ExpiryHoja;

export interface ExpiryWarehouseOption { id: string; code: string; name: string }

/**
 * Una hoja del expediente = un producto dado de alta, con su folio citable
 * (`CAD-03-2026-00001`) y quién la levantó. Archivada bajo su sucursal.
 */
export interface ExpiryHoja extends ExpiryReviewLine {
  folio?: string | null;
  review_id?: string;
  review_date?: string;
  warehouse_id?: string;
  warehouse_code?: string | null;
  warehouse_name?: string | null;
  brand_name?: string | null;
  responsible_name?: string | null;
  /** Quién levantó ESTA hoja (el `created_by` del renglón, no el del encabezado). */
  levantada_por?: string | null;
  /** Días entre hoy y la caducidad, calculados en la base. Negativo = vencido. */
  dias_a_vencer?: number | null;
  created_at?: string;
}

/** Portada del expediente: una fila por sucursal. */
export interface ExpedienteBranch {
  id: string;
  code: string;
  name: string;
  hojas: number;
  vencidos: number;
  riesgosos: number;
  ultima_captura: string | null;
}

/** Un día en que una sucursal subió hojas. Los días sin fila = sin captura. */
export interface ExpedienteDia {
  /** `YYYY-MM-DD`. */
  fecha: string;
  /** Llave canónica de sucursal (2 dígitos), la misma que emite `app-sucursal-picker`. */
  sucursal: string;
  warehouse_name: string;
  hojas: number;
  capturistas: string[];
  /** Medidos contra HOY, no contra ese día. */
  vencidos: number;
  riesgosos: number;
}

/** La última vez que una sucursal subió hojas (sin importar la ventana), o `null` si nunca. */
export interface ExpedienteUltima {
  sucursal: string;
  warehouse_name: string;
  /** `YYYY-MM-DD`. */
  ultima: string | null;
}

/** Respuesta de «Capturas por día»: los días con hojas + la última captura de cada sucursal. */
export interface ExpedienteDiasResponse {
  from: string;
  to: string;
  /** El «hoy» del server: contra él se mide cuánto lleva una sucursal sin capturar. */
  hoy: string;
  data: ExpedienteDia[];
  ultimas: ExpedienteUltima[];
}

/**
 * Contexto de captura de caducidades.
 *  `own`  → una sola sucursal (la de su ficha): se muestra como dato, sin picker.
 *  `many` → su alcance incluye varias: elige de `options`.
 *  `all`  → admin: elige de todas las sucursales.
 *  `none` → su usuario no tiene sucursal asignada: no hay dónde capturar.
 */
export interface ExpiryCaptureContext {
  mode: 'own' | 'many' | 'all' | 'none';
  warehouse: ExpiryWarehouseOption | null;
  options: ExpiryWarehouseOption[];
}

/** Producto del buscador propio de caducidades (no exige permiso de catálogo). */
export interface ExpiryProductHit {
  id: string;
  sku: string | null;
  nombre: string | null;
  brand_id: string | null;
  brand_name: string | null;
}

export interface ExpiryLineInput {
  product_id?: string | null;
  product_code_raw?: string;
  product_name_raw?: string;
  quantity?: number;
  expiry_date?: string | null;
  condition?: 'bueno' | 'regular' | 'malo';
  observations?: string;
  action?: string;
  location?: string;
  files?: ReviewFile[];
  /** Unidad de medida del renglón: caja | pieza | bulto | kg. */
  unit?: CaducidadUnidad | null;
}

export interface AbcRow {
  warehouse_id: string;
  warehouse_code: string;
  product_id: string;
  sku: string | null;
  product_name: string | null;
  abc_class: 'A' | 'B' | 'C';
  annual_value: number | string;
  units_window: number | string;
  value_share: number | string;
  window_days: number;
  computed_at: string;
  /** [ABC.6] POR QUÉ tiene esa clase. Es la columna CANÓNICA `clase_motivo` (KE.4b), no una
   *  derivación del frontend. `sin_demanda` = el ALMACÉN entero no vende (el CEDIS). */
  motivo_clase?: 'pareto' | 'sin_demanda' | 'sin_costo';
  /** [ABC.6] El hecho que el motivo canónico no distingue: esta FILA no movió una unidad.
   *  Medido: 5,865 filas con demanda 0 en almacenes que SÍ venden quedan rotuladas `pareto`. */
  sin_demanda_en_fila?: boolean;
}

/** [ABC.6] El criterio, con la data: lo que la pantalla necesita para explicar la letra. */
export interface AbcCriterio {
  metrica: string; demanda: string; costo: string; corte: string;
  ventana_dias: number; cadencia_dias: Record<'A' | 'B' | 'C', number>;
}

/** [ABC.6] `listAbc` devolvía un array con `LIMIT 2000` MUDO sobre 39,480 filas. */
export interface AbcListResult {
  items: AbcRow[];
  total: number;
  mostradas: number;
  limit: number;
  truncado: boolean;
  criterio: AbcCriterio;
}

export interface AbcSummary {
  by_class: Record<'A' | 'B' | 'C', { count: number; value: number }>;
  total_count: number;
  total_value: number;
  computed_at: string | null;
}

export interface CycleDueItem {
  warehouse_id: string;
  warehouse_code: string;
  product_id: string;
  sku: string | null;
  product_name: string | null;
  abc_class: 'A' | 'B' | 'C';
  annual_value: number | string;
  units_window?: number | string;
  value_share?: number | string;
  window_days?: number;
  computed_at?: string;
  /** [ABC.6] Ver `AbcRow.motivo_clase`. */
  motivo_clase?: 'pareto' | 'sin_demanda' | 'sin_costo';
  sin_demanda_en_fila?: boolean;
  last_counted_at: string | null;
  cadence_days: number;
  next_due: string | null;
  is_due: boolean;
  days_overdue: number | null;
}

/** `[IC.24]` Una fila de la selección, con todo su porqué. */
export interface CountSelectionItem {
  product_id: string;
  sku: string;
  nombre: string;
  location: string | null;
  /** Por qué fue elegido: el dinero que se mueve al día (COGS real de 30 d). */
  cogs_dia: number | null;
  udia: number | null;
  /** El esfuerzo que cuesta contarlo. */
  on_hand: number | null;
  days_cover: number | null;
  /** ⚠️ false = `on_hand` y la demanda pueden venir en peldaños distintos (ADR-057). */
  cobertura_confiable: boolean;
  /** Por qué tiene esa letra. */
  abc_class: 'A' | 'B' | 'C' | null;
  clase_motivo: string | null;
  rango_almacen: number | null;
  skus_en_almacen: number | null;
  aporte_individual: number | null;
  annual_value: number | null;
  distancia_al_corte: number | null;
  /** ⚠️ false = el costo no tiene testigo de compra: la letra se apoya en un número flojo. */
  tiene_testigo: boolean | null;
  /** Cuándo se contó por última vez, y quién lo contó. */
  reloj_estado: 'nunca_contado' | 'al_dia' | 'vencido' | 'sin_cadencia' | null;
  reloj_fuente: 'folio_propio' | 'kepler' | null;
  last_counted_at: string | null;
  next_due: string | null;
}

export interface CountSelectionResult {
  items: CountSelectionItem[];
  ritmo: 'diario' | 'mensual';
  limit: number;
  esfuerzo: {
    skus: number;
    piezas: number;
    /** ⛔ Siempre null: piezas por hora por persona NO existe — nunca se cerró un folio. */
    minutos_estimados: number | null;
    minutos_motivo: string;
  };
  cobertura: {
    cogs_dia_seleccion: number;
    cogs_dia_almacen: number;
    pct: number | null;
  };
  criterio: {
    motor: string;
    por_que_no_el_score: string;
    orden: string;
    filtro_velocidad: string | null;
    cupo: string;
  };
}

export interface CountSelectionDetail {
  eventos: {
    fecha: string;
    veces_contado: number | null;
    veces_descuadro: number | null;
    pesos_abs: number | null;
    pesos_neto: number | null;
    retencion: number | null;
    patron: string | null;
    importe_evento: number | null;
    cantidad_evento: number | null;
    unidad_erp: string | null;
    rf_veredicto: string | null;
    flujo_dominante: string | null;
    /** ⭐ La frase que dice por qué ese descuadre pudo NO ser merma (ej. `costo_de_caja`). */
    explicacion: string | null;
  }[];
  capital: {
    capital: number | null;
    capital_class: 'A' | 'B' | 'C' | null;
    costo_unitario: number | null;
    rango_almacen: number | null;
    skus_en_almacen: number | null;
    aporte_individual: number | null;
    costo_source: string | null;
    tiene_testigo: boolean | null;
    costo_veredicto: string | null;
  } | null;
  sin_historia: boolean;
  sin_capital_motivo: string | null;
  fuentes: { historia: string; capital: string };
}

export interface CycleDueResult {
  cadence_days: Record<'A' | 'B' | 'C', number>;
  only_due: boolean;
  /** [ABC.6] El total REAL de vencidas. Antes era el de la PÁGINA: con las 4,987 A comiéndose
   *  el `LIMIT 2000`, la pantalla publicaba «2,000 · A 2000 · B 0 · C 0» con 6,822 B y 27,671 C
   *  esperando. Subdeclaraba el trabajo en 95% y afirmaba dos ceros falsos. */
  count: number;
  by_class: Record<'A' | 'B' | 'C', number>;
  /** Cuántas filas viajan en esta respuesta. */
  mostradas: number;
  limit: number;
  /** Se declara: una página recortada y un universo chico se leen igual sin esto. */
  truncado: boolean;
  items: CycleDueItem[];
}

export interface AisleTeamPerson { user_id: string; name: string; }
export interface AisleTeam {
  aisle_id: string; code: string; name: string;
  grid_row: number; grid_col: number; span_rows: number; span_cols: number;
  supervisor: AisleTeamPerson | null;
  counters: AisleTeamPerson[];
}
export interface AisleTeamBoard { warehouse_id: string; status: string; aisles: AisleTeam[]; }

export interface Paged<T> {
  data: T[];
  total_amount?: number;
  pagination: { page: number; pageSize: number; total: number; pageCount: number };
}

/** TC.2 — Thot Chat (analítica conversacional). */
export interface ThotChatTurn {
  role: 'user' | 'assistant';
  content: string;
}
export interface ThotToolTrace {
  name: string;
  input: any;
  result: any;
}
export interface ThotChatResult {
  answer: string;
  source: 'llm' | 'no_api_key' | 'error';
  tools_used: ThotToolTrace[];
  iterations: number;
}

@Injectable({ providedIn: 'root' })
export class ComercialService {
  private readonly http = inject(HttpClient);
  private readonly base = `${environment.apiUrl}/commercial`;

  // ── Thot Chat ──────────────────────────────────────────────────────
  thotChat(
    history: ThotChatTurn[],
    message: string,
    opts?: { think?: boolean; deepSearch?: boolean; image?: { mediaType: string; data: string } | null },
  ): Observable<ThotChatResult> {
    return this.http.post<ThotChatResult>(`${this.base}/intelligence/thot/chat`, {
      history,
      message,
      think: opts?.think ?? false,
      deep_search: opts?.deepSearch ?? false,
      image: opts?.image ? { media_type: opts.image.mediaType, data: opts.image.data } : undefined,
    });
  }

  /** Dictado por voz → texto (Groq Whisper). `audio` = base64 sin prefijo data:. */
  transcribe(audio: string, mime: string): Observable<{ text: string; error?: string }> {
    return this.http.post<{ text: string; error?: string }>(
      `${this.base}/intelligence/thot/transcribe`,
      { audio, mime },
    );
  }

  // ── Customers ──────────────────────────────────────────────────────
  listCustomers(opts: { page?: number; pageSize?: number; search?: string; active?: boolean } = {}): Observable<Paged<Customer>> {
    let params = new HttpParams();
    if (opts.page) params = params.set('page', String(opts.page));
    if (opts.pageSize) params = params.set('pageSize', String(opts.pageSize));
    if (opts.search) params = params.set('search', opts.search);
    if (opts.active !== undefined) params = params.set('active', String(opts.active));
    return this.http.get<Paged<Customer>>(`${this.base}/customers`, { params });
  }
  getCustomer(id: string) {
    return this.http.get<Customer>(`${this.base}/customers/${id}`);
  }
  /**
   * `[AUD-UI.10]` El resumen de la cartera, contado por el servidor sobre TODAS las fichas.
   * ⛔ No se arma sumando lo que devuelve `listCustomers`: ése topa en 200 filas por página.
   */
  resumenDeCartera(): Observable<ResumenDeCartera> {
    return this.http.get<ResumenDeCartera>(`${this.base}/customers/stats/summary`);
  }
  /** Altas de clientes por día. Los días sin altas vienen en cero: la serie no tiene huecos. */
  newCustomersDaily(days = 30): Observable<AltaPorDia[]> {
    const params = new HttpParams().set('days', String(days));
    return this.http.get<AltaPorDia[]>(`${this.base}/customers/stats/new-daily`, { params });
  }
  createCustomer(body: Partial<Customer>) {
    return this.http.post<Customer>(`${this.base}/customers`, body);
  }
  updateCustomer(id: string, body: Partial<Customer>) {
    return this.http.patch<Customer>(`${this.base}/customers/${id}`, body);
  }
  // ── [ALC.7.14] El maestro de clientes (D26 a) ──────────────────────
  /**
   * Las claves del maestro de Kepler (3,177), con lo que la Suite guarda de cada una.
   * ⛔ No reemplaza a `listCustomers`: ése lo consume la app del vendedor y su respuesta no cambia.
   */
  buscarEnMaestro(
    opts: { q?: string; vista?: VistaDelMaestro; page?: number; pageSize?: number } = {},
  ) {
    let params = new HttpParams();
    if (opts.q) params = params.set('q', opts.q);
    // `todas` no se manda: es el valor por omisión del servidor y ensuciaría la URL.
    if (opts.vista && opts.vista !== 'todas') params = params.set('vista', opts.vista);
    if (opts.page) params = params.set('page', String(opts.page));
    if (opts.pageSize) params = params.set('pageSize', String(opts.pageSize));
    return this.http.get<BusquedaMaestro>(`${this.base}/customers/maestro`, { params });
  }
  /** `[ALC.7.13]` Dar de baja una clave del maestro. Asienta el acto; el motivo es obligatorio. */
  darDeBajaClave(clave: string, motivo: string, confirmarAvisos = false) {
    return this.http.post<ResultadoCambioEstadoCliente>(
      `${this.base}/customers/by-erp/${encodeURIComponent(clave)}/deactivate`,
      { motivo, confirmar_avisos: confirmarAvisos },
    );
  }
  /** `[ALC.7.2]` Qué dice cada casilla de identidad EN CADA SUCURSAL, antes de corregir. */
  casillasDeFicha(clave: string) {
    return this.http.get<CasillaAntesDelCambio[]>(
      `${this.base}/customers/by-erp/${encodeURIComponent(clave)}/fields`,
    );
  }
  /** `[ALC.7.2]` Corregir la identidad de una ficha. Deja todas las sucursales diciendo lo mismo. */
  corregirFicha(clave: string, cambios: CasillaPedida[], motivo: string, confirmarAvisos = false) {
    return this.http.post<ResultadoCambioFicha>(
      `${this.base}/customers/by-erp/${encodeURIComponent(clave)}/fields`,
      { cambios, motivo, confirmar_avisos: confirmarAvisos },
    );
  }
  /** `[ALC.7.13]` Revertir una baja. No se corrige el evento: se asienta otro. */
  reactivarClave(clave: string, motivo: string, confirmarAvisos = false) {
    return this.http.post<ResultadoCambioEstadoCliente>(
      `${this.base}/customers/by-erp/${encodeURIComponent(clave)}/reactivate`,
      { motivo, confirmar_avisos: confirmarAvisos },
    );
  }

  deleteCustomer(id: string) {
    return this.http.delete<{ ok: true }>(`${this.base}/customers/${id}`);
  }
  /** J.6.3 — crea user Portal B2B vinculado al customer. */
  createPortalAccess(customerId: string, body: { username?: string; password?: string } = {}) {
    return this.http.post<PortalAccessResult>(
      `${this.base}/customers/${customerId}/portal-access`,
      body,
    );
  }
  /** J.6.3b — resetea el password del acceso Portal B2B (devuelve nuevo temporal). */
  resetPortalAccess(customerId: string, body: { password?: string } = {}) {
    return this.http.post<PortalAccessResult>(
      `${this.base}/customers/${customerId}/portal-access/reset-password`,
      body,
    );
  }

  // ── Stores (Trade Marketing) ───────────────────────────────────────
  // Endpoint legacy: NO está bajo /commercial. Lo usamos read-only para
  // enlazar customers comerciales con PdV físicos auditados.
  listStores(): Observable<Store[]> {
    return this.http.get<Store[]>(`${environment.apiUrl}/stores`);
  }

  // ── Catálogo de productos (Trade Marketing) ────────────────────────
  // Devuelve brands con productos anidados. Usado para selectors en promociones.
  listProductCatalog(): Observable<Array<{ id: string; nombre: string; productos: Array<{ id: string; nombre: string; activo: boolean }> }>> {
    return this.http.get<any[]>(`${environment.apiUrl}/planograms/brands`);
  }

  // ── Warehouses ─────────────────────────────────────────────────────
  listWarehouses(active?: boolean) {
    let params = new HttpParams();
    if (active !== undefined) params = params.set('active', String(active));
    // Backend retorna array directo (mismo patrón que listPriceLists).
    return this.http.get<Warehouse[]>(`${this.base}/warehouses`, { params });
  }
  createWarehouse(body: Partial<Warehouse>) {
    return this.http.post<Warehouse>(`${this.base}/warehouses`, body);
  }
  updateWarehouse(id: string, body: Partial<Warehouse>) {
    return this.http.patch<Warehouse>(`${this.base}/warehouses/${id}`, body);
  }
  deleteWarehouse(id: string) {
    return this.http.delete<{ ok: true }>(`${this.base}/warehouses/${id}`);
  }

  // ── Pricing ────────────────────────────────────────────────────────
  listPriceLists(active?: boolean) {
    let params = new HttpParams();
    if (active !== undefined) params = params.set('active', String(active));
    // Backend retorna array directo (no envuelto en { data }). Era bug:
    // el component hacía `r.data || []` y siempre caía al fallback vacío.
    return this.http.get<PriceList[]>(`${this.base}/price-lists`, { params });
  }
  createPriceList(body: Partial<PriceList>) {
    return this.http.post<PriceList>(`${this.base}/price-lists`, body);
  }
  updatePriceList(id: string, body: Partial<PriceList>) {
    return this.http.patch<PriceList>(`${this.base}/price-lists/${id}`, body);
  }
  deletePriceList(id: string) {
    return this.http.delete<{ ok: true }>(`${this.base}/price-lists/${id}`);
  }
  /** Salud de todas las listas (índice + chips-filtro de /comercial/pricing). */
  listPriceListsHealth() {
    return this.http.get<{ data: PriceListHealth[] }>(`${this.base}/price-lists/health`);
  }
  listPrices(
    priceListId: string,
    opts: {
      warehouseId?: string;
      page?: number;
      pageSize?: number;
      search?: string;
      /** `'priced'` = sólo con precio en esta lista · `'unpriced'` = falta preciar. */
      scope?: PriceScope;
      flag?: PriceHealthFlag;
      sort?: string;
      dir?: 'asc' | 'desc';
    } = {},
  ) {
    let params = new HttpParams();
    if (opts.warehouseId) params = params.set('warehouse_id', opts.warehouseId);
    if (opts.page != null) params = params.set('page', opts.page);
    if (opts.pageSize != null) params = params.set('pageSize', opts.pageSize);
    if (opts.search?.trim()) params = params.set('search', opts.search.trim());
    if (opts.scope === 'priced') params = params.set('priced_only', 'true');
    if (opts.scope === 'unpriced') params = params.set('unpriced_only', 'true');
    if (opts.flag) params = params.set('flag', opts.flag);
    if (opts.sort) params = params.set('sort', opts.sort).set('dir', opts.dir ?? 'asc');
    return this.http.get<ProductPricesPage>(`${this.base}/price-lists/${priceListId}/prices`, { params });
  }
  // El precio de venta lo escribe el feed de Kepler, no el frontend: no hay
  // wrapper de bulk-upsert ni de delete a propósito. `/comercial/pricing` es
  // de lectura y lo que se tecleaba ahí lo revertía la corrida siguiente.
  // Los endpoints siguen existiendo en la API para uso administrativo.

  // ── Products (admin catalog) ───────────────────────────────────────
  listProducts(opts: {
    page?: number;
    pageSize?: number;
    search?: string;
    brand_id?: string;
    brand_ids?: string[];
    category_id?: string;
    supplier_id?: string;
    active?: boolean;
    with_cost?: boolean;
    without_price?: boolean;
  } = {}) {
    let params = new HttpParams();
    if (opts.page != null) params = params.set('page', opts.page);
    if (opts.pageSize != null) params = params.set('pageSize', opts.pageSize);
    if (opts.search?.trim()) params = params.set('search', opts.search.trim());
    if (opts.brand_id) params = params.set('brand_id', opts.brand_id);
    if (opts.brand_ids?.length) params = params.set('brand_ids', opts.brand_ids.join(','));
    if (opts.category_id) params = params.set('category_id', opts.category_id);
    if (opts.supplier_id) params = params.set('supplier_id', opts.supplier_id);
    if (opts.active !== undefined) params = params.set('active', String(opts.active));
    if (opts.with_cost) params = params.set('with_cost', 'true');
    if (opts.without_price) params = params.set('without_price', 'true');
    return this.http.get<ProductsPage>(`${this.base}/products`, { params });
  }
  /**
   * `[CAT.2]` Codigos de barras repetidos. NO depende de que haya precios: el defecto vive en el
   * catalogo de codigos y el precio solo dice si ademas cobran distinto.
   */
  duplicateBarcodes(opts: { search?: string; limit?: number } = {}) {
    let params = new HttpParams();
    if (opts.search?.trim()) params = params.set('search', opts.search.trim());
    if (opts.limit != null) params = params.set('limit', opts.limit);
    return this.http.get<DupBarcodeResponse>(`${this.base}/products/duplicate-barcodes`, { params });
  }

  /**
   * `[CAT.3]` Productos cuyo precio al cliente no es el mismo en todas las sucursales.
   */
  priceDiscrepancies(opts: { search?: string; minPct?: number; kind?: string; limit?: number } = {}) {
    let params = new HttpParams();
    if (opts.search?.trim()) params = params.set('search', opts.search.trim());
    if (opts.minPct) params = params.set('min_pct', opts.minPct);
    if (opts.kind) params = params.set('kind', opts.kind);
    if (opts.limit != null) params = params.set('limit', opts.limit);
    return this.http.get<PriceGapResponse>(`${this.base}/products/price-discrepancies`, { params });
  }

  /** Proveedores con productos (para el filtro de /comercial/products). */
  productSuppliers() {
    return this.http.get<ProductSupplierOption[]>(`${this.base}/products/suppliers`);
  }
  /**
   * `[CAT.7]` Reporte imprimible de precios por proveedor (matriz unidad/mayoreo/paquete/caja).
   *
   * `sucursal` vacío = forma consolidada. La respuesta dice en `meta.consolidado` cuál de las dos
   * es, y la hoja lo imprime: un precio de papel sin plaza es el que se cobra mal en el mostrador.
   */
  priceReport(opts: {
    supplier_ids?: string[];
    sucursal?: string | null;
    search?: string;
    only_with_price?: boolean;
    limit?: number;
  } = {}) {
    let params = new HttpParams();
    if (opts.supplier_ids?.length) params = params.set('supplier_ids', opts.supplier_ids.join(','));
    if (opts.sucursal) params = params.set('sucursal', opts.sucursal);
    if (opts.search?.trim()) params = params.set('search', opts.search.trim());
    if (opts.only_with_price) params = params.set('only_with_price', 'true');
    if (opts.limit != null) params = params.set('limit', opts.limit);
    return this.http.get<PriceReportResponse>(`${this.base}/products/price-report`, { params });
  }

  /** Plazas CON precio cargado. No se ofrece una plaza sin datos: daría una hoja en blanco. */
  priceReportBranches() {
    return this.http.get<PriceReportBranch[]>(`${this.base}/products/price-report/sucursales`);
  }

  productStats(search?: string) {
    let params = new HttpParams();
    if (search?.trim()) params = params.set('search', search.trim());
    return this.http.get<ProductStats>(`${this.base}/products/stats`, { params });
  }
  findProduct(id: string) {
    return this.http.get<Product>(`${this.base}/products/${id}`);
  }
  updateProduct(id: string, body: UpdateProductDto) {
    return this.http.patch<Product>(`${this.base}/products/${id}`, body);
  }

  // ── Inventory ──────────────────────────────────────────────────────
  listStock(opts: { warehouse_id?: string; product_id?: string; page?: number; pageSize?: number } = {}) {
    let params = new HttpParams();
    if (opts.warehouse_id) params = params.set('warehouse_id', opts.warehouse_id);
    if (opts.product_id) params = params.set('product_id', opts.product_id);
    if (opts.page) params = params.set('page', String(opts.page));
    if (opts.pageSize) params = params.set('pageSize', String(opts.pageSize));
    return this.http.get<Paged<StockRow>>(`${this.base}/inventory/stock`, { params });
  }
  stockSummary(opts: { warehouse_id?: string } = {}) {
    let params = new HttpParams();
    if (opts.warehouse_id) params = params.set('warehouse_id', opts.warehouse_id);
    return this.http.get<StockSummary>(`${this.base}/inventory/stock/summary`, { params });
  }
  recordMovement(body: { warehouse_id: string; product_id: string; movement_type: StockMovementType; quantity: number; notes?: string }) {
    return this.http.post<StockMovement>(`${this.base}/inventory/movements`, body);
  }
  listMovements(opts: { warehouse_id?: string; product_id?: string; movement_type?: StockMovementType; page?: number; pageSize?: number } = {}) {
    let params = new HttpParams();
    if (opts.warehouse_id) params = params.set('warehouse_id', opts.warehouse_id);
    if (opts.product_id) params = params.set('product_id', opts.product_id);
    if (opts.movement_type) params = params.set('movement_type', opts.movement_type);
    if (opts.page) params = params.set('page', String(opts.page));
    if (opts.pageSize) params = params.set('pageSize', String(opts.pageSize));
    return this.http.get<Paged<StockMovement>>(`${this.base}/inventory/movements`, { params });
  }
  /** P2.2 — lotes próximos a vencer / vencidos (FEFO), con valor en riesgo al costo. */
  listExpiringLots(opts: { days?: number; warehouse_id?: string } = {}) {
    let params = new HttpParams();
    if (opts.days != null) params = params.set('days', String(opts.days));
    if (opts.warehouse_id) params = params.set('warehouse_id', opts.warehouse_id);
    return this.http.get<ExpiringLot[]>(`${this.base}/inventory/expiring`, { params });
  }

  // ── P2.6 — Control de Caducidades ──────────────────────────────────
  private readonly expiryBase = `${this.base}/expiry-reviews`;

  listExpiryReviews(opts: { warehouse_id?: string; status?: string; from?: string; to?: string; page?: number; pageSize?: number } = {}) {
    let params = new HttpParams();
    if (opts.warehouse_id) params = params.set('warehouse_id', opts.warehouse_id);
    if (opts.status) params = params.set('status', opts.status);
    if (opts.from) params = params.set('from', opts.from);
    if (opts.to) params = params.set('to', opts.to);
    if (opts.page != null) params = params.set('page', String(opts.page));
    if (opts.pageSize != null) params = params.set('pageSize', String(opts.pageSize));
    return this.http.get<Paged<ExpiryReview>>(this.expiryBase, { params });
  }
  /**
   * Código → producto. Un solo endpoint para los tres caminos de captura: la
   * pistola de la cajera (teclea + Enter), la cámara del teléfono, y el código
   * tecleado a mano. Nunca 404 por "no existe": devuelve match null y la hoja
   * guarda el renglón raw.
   */
  resolveExpiryCode(code: string) {
    return this.http.get<ResolveResult>(`${this.expiryBase}/resolve`, { params: new HttpParams().set('code', code) });
  }
  getExpiryReview(id: string) {
    return this.http.get<ExpiryReviewDetail>(`${this.expiryBase}/${id}`);
  }
  createExpiryReview(body: { warehouse_id: string; review_date?: string; notes?: string; default_location?: string }) {
    return this.http.post<ExpiryReview>(this.expiryBase, body);
  }
  addExpiryLine(reviewId: string, body: ExpiryLineInput) {
    return this.http.post<ExpiryReviewLine>(`${this.expiryBase}/${reviewId}/lines`, body);
  }
  updateExpiryLine(lineId: string, body: ExpiryLineInput) {
    return this.http.patch<ExpiryReviewLine>(`${this.expiryBase}/lines/${lineId}`, body);
  }
  deleteExpiryLine(lineId: string) {
    return this.http.delete<{ deleted: boolean }>(`${this.expiryBase}/lines/${lineId}`);
  }
  uploadExpiryFile(file_base64: string, role = 'evidencia') {
    return this.http.post<ReviewFile>(`${this.expiryBase}/upload`, { file_base64, role });
  }
  submitExpiryReview(id: string) {
    return this.http.post<{ status: string; fed_lines: number; total_lines: number }>(`${this.expiryBase}/${id}/submit`, {});
  }

  // ── Captura de tienda: una caducidad a la vez ──────────────────────
  // El colaborador no crea "hojas" ni elige sucursal: da de alta un producto y
  // se guarda solo, en la sucursal de su ficha. `warehouse_id` va solo cuando
  // quien captura tiene alcance de todas las sucursales (admin) y la eligió.

  /**
   * Dónde captura esta persona, resuelto por el server. Se pide al abrir la
   * pantalla: el JWT solo trae el código de 2 dígitos, y con eso no se puede
   * mostrar el nombre de la sucursal ni saber si hay que ofrecer un picker.
   */
  expiryCaptureContext() {
    return this.http.get<ExpiryCaptureContext>(`${this.expiryBase}/entries/context`);
  }
  createExpiryEntry(body: ExpiryLineInput & { warehouse_id?: string }) {
    return this.http.post<ExpiryEntry>(`${this.expiryBase}/entries`, body);
  }
  /** Lo que YO capturé hoy — el eco del turno, para revisar y corregir. */
  myExpiryEntries(limit?: number) {
    let params = new HttpParams();
    if (limit != null) params = params.set('limit', String(limit));
    return this.http.get<{ data: ExpiryEntry[] }>(`${this.expiryBase}/entries/mine`, { params });
  }
  updateExpiryEntry(lineId: string, body: ExpiryLineInput) {
    return this.http.patch<ExpiryEntry>(`${this.expiryBase}/entries/${lineId}`, body);
  }
  deleteExpiryEntry(lineId: string) {
    return this.http.delete<{ deleted: boolean }>(`${this.expiryBase}/entries/${lineId}`);
  }
  /**
   * Buscador de producto DEL módulo de caducidades. Existe porque
   * `GET /commercial/products` exige `COMMERCIAL_PRODUCTS_VER`, y el colaborador
   * de tienda solo tiene `COMMERCIAL_EXPIRY_CAPTURAR`: con el buscador general
   * no podía escribir el nombre de lo que estaba mirando en el anaquel.
   */
  // ── Expediente: una hoja por producto, archivada por sucursal ──

  /** Portada: una fila por sucursal con lo que tiene archivado. */
  expedienteBranches() {
    return this.http.get<{ data: ExpedienteBranch[] }>(`${this.expiryBase}/expediente/sucursales`);
  }
  /** Días con capturas por sucursal. `from`/`to` = `YYYY-MM-DD`; el server devuelve la ventana que usó. */
  expedienteDias(opts: { sucursal?: string; from?: string; to?: string; dias?: number } = {}) {
    let params = new HttpParams();
    if (opts.sucursal) params = params.set('sucursal', opts.sucursal);
    if (opts.dias != null) params = params.set('dias', String(opts.dias));
    if (opts.from) params = params.set('from', opts.from);
    if (opts.to) params = params.set('to', opts.to);
    return this.http.get<ExpedienteDiasResponse>(`${this.expiryBase}/expediente/dias`, { params });
  }
  listExpediente(opts: { warehouse_id?: string; from?: string; to?: string; plazo?: string; search?: string; page?: number; pageSize?: number } = {}) {
    let params = new HttpParams();
    if (opts.warehouse_id) params = params.set('warehouse_id', opts.warehouse_id);
    if (opts.from) params = params.set('from', opts.from);
    if (opts.to) params = params.set('to', opts.to);
    if (opts.plazo) params = params.set('plazo', opts.plazo);
    if (opts.search?.trim()) params = params.set('search', opts.search.trim());
    if (opts.page != null) params = params.set('page', String(opts.page));
    if (opts.pageSize != null) params = params.set('pageSize', String(opts.pageSize));
    return this.http.get<Paged<ExpiryHoja>>(`${this.expiryBase}/expediente`, { params });
  }
  /** Una hoja por folio (`CAD-03-2026-00001`) o por id de renglón. */
  getExpiryHoja(folioOrId: string) {
    return this.http.get<ExpiryHoja>(`${this.expiryBase}/hoja/${encodeURIComponent(folioOrId)}`);
  }

  /** `[P2.9 paso 3]` En qué unidades se cuenta el producto (acota el selector). `unidades: null` = no se supo → las 7. */
  expiryUnidadesProducto(sku: string, warehouseId?: string | null) {
    let params = new HttpParams();
    if (warehouseId) params = params.set('warehouse_id', warehouseId);
    return this.http.get<CaducidadUnidadesProducto>(`${this.expiryBase}/products/${encodeURIComponent(sku)}/unidades`, { params });
  }

  searchExpiryProducts(q: string, limit = 12) {
    const params = new HttpParams().set('q', q).set('limit', String(limit));
    return this.http.get<{ data: ExpiryProductHit[] }>(`${this.expiryBase}/products`, { params });
  }

  // ── P2.6 — Promotores de marca propia ──────────────────────────────
  private readonly promoterBase = `${this.base}/promoter-brands`;
  /** Marcas del usuario logueado (vacío = no es promotor → ve todo). */
  myBrands() {
    return this.http.get<{ brand_ids: string[]; brands: { id: string; nombre: string }[] }>(`${this.promoterBase}/mine`);
  }
  listPromoters() {
    return this.http.get<{ user_id: string; username: string; nombre?: string; brands: { id: string; nombre: string }[] }[]>(this.promoterBase);
  }
  assignableBrands(search?: string) {
    let params = new HttpParams();
    if (search?.trim()) params = params.set('search', search.trim());
    return this.http.get<{ id: string; nombre: string }[]>(`${this.promoterBase}/brands`, { params });
  }
  promoterCandidateUsers(search?: string) {
    let params = new HttpParams();
    if (search?.trim()) params = params.set('search', search.trim());
    return this.http.get<{ id: string; username: string; nombre?: string; role_name?: string }[]>(`${this.promoterBase}/users`, { params });
  }
  setPromoterBrands(userId: string, brand_ids: string[]) {
    return this.http.put<{ user_id: string; brand_ids: string[] }>(`${this.promoterBase}/${userId}`, { brand_ids });
  }

  // ── ABC + conteo cíclico (Fase ABC) ─────────────────────────────────
  abcSummary(warehouseId?: string) {
    let params = new HttpParams();
    if (warehouseId) params = params.set('warehouse_id', warehouseId);
    return this.http.get<AbcSummary>(`${this.base}/inventory/abc/summary`, { params });
  }
  listAbc(opts: { warehouse_id?: string; abc_class?: string; limit?: number } = {}) {
    let params = new HttpParams();
    if (opts.warehouse_id) params = params.set('warehouse_id', opts.warehouse_id);
    if (opts.abc_class) params = params.set('abc_class', opts.abc_class);
    if (opts.limit != null) params = params.set('limit', String(opts.limit));
    return this.http.get<AbcListResult>(`${this.base}/inventory/abc`, { params });
  }
  refreshAbc(windowDays?: number) {
    return this.http.post<{ classified: number; window_days: number; by_class: Record<string, { count: number; value: number }> }>(
      `${this.base}/inventory/abc/refresh`, { window_days: windowDays });
  }
  cycleDue(opts: { warehouse_id?: string; abc_class?: string; only_due?: boolean; limit?: number } = {}) {
    let params = new HttpParams();
    if (opts.warehouse_id) params = params.set('warehouse_id', opts.warehouse_id);
    if (opts.abc_class) params = params.set('abc_class', opts.abc_class);
    if (opts.only_due === false) params = params.set('only_due', 'false');
    if (opts.limit != null) params = params.set('limit', String(opts.limit));
    return this.http.get<CycleDueResult>(`${this.base}/inventory/abc/cycle-due`, { params });
  }
  /**
   * `[IC.24]` La SELECCIÓN del conteo con el porqué de cada producto.
   * `dias_cobertura: null` apaga el filtro de velocidad (el mensual mira lo que NO rota).
   */
  countSelection(opts: {
    warehouse_id: string;
    ritmo?: 'diario' | 'mensual';
    dias_cobertura?: number | null;
    limit?: number;
  }) {
    let params = new HttpParams().set('warehouse_id', opts.warehouse_id);
    if (opts.ritmo) params = params.set('ritmo', opts.ritmo);
    if (opts.dias_cobertura === null) params = params.set('dias_cobertura', 'off');
    else if (opts.dias_cobertura != null) params = params.set('dias_cobertura', String(opts.dias_cobertura));
    if (opts.limit != null) params = params.set('limit', String(opts.limit));
    return this.http.get<CountSelectionResult>(`${this.base}/inventory/abc/seleccion`, { params });
  }

  /** `[IC.24]` El porqué PROFUNDO de un SKU: historia de conteos y capital. */
  countSelectionDetail(productId: string, warehouseId: string) {
    const params = new HttpParams().set('warehouse_id', warehouseId);
    return this.http.get<CountSelectionDetail>(
      `${this.base}/inventory/abc/seleccion/${productId}`, { params });
  }

  generateCycleFolios(body: { warehouse_id?: string; max_items?: number }) {
    return this.http.post<{ warehouses_due: number; folios_created: number; skipped: number; errors: number }>(
      `${this.base}/inventory/abc/generate-cycle-folios`, body);
  }

  // ── Cola de racks del conteo (`[ICR.M8]`) ───────────────────────────
  //
  // ⭐ El contador NO elige rack: el sistema se lo entrega. `rackNext` lo pide, `rackFinish` lo
  // cierra y devuelve el siguiente en la MISMA respuesta (un viaje, no dos), `rackRelease` lo
  // suelta sin cerrarlo y `rackJoin` se suma a uno ocupado cuando ya no quedan libres.
  rackNext(countId: string) {
    return this.http.post<TomarSiguienteRackRespuesta>(`${this.base}/inventory/counts/${countId}/rack/next`, {});
  }
  /**
   * `[ICR.Z1.15]` `vacio: true` = «Está vacío»: se cierra como 0 a propósito. 409
   * `RACK_VACIO_CON_CAPTURAS` si ya tiene capturas (el rack sigue siendo tuyo).
   */
  rackFinish(countId: string, aisleId: string | null, opciones: { vacio?: boolean; niveles_vacios?: string[]; por_subir?: number; confirmados?: string[] } = {}) {
    // ⭐ `[ICR.8E.13]` `confirmados` (aunque sea []) dice que la pantalla sabe contestar: el servidor puede preguntar
    //    antes de cerrar (409 CONFIRMA_EL_CIERRE con `avisos`); aquí regresan las claves de lo ya contestado.
    const contestado = opciones.confirmados === undefined ? {} : { confirmados: opciones.confirmados };
    // ⭐ `[ICR.Z1.3]` `niveles_vacios` (aunque sea []) dice que la pantalla cuenta por nivel: el servidor
    //    exige cada nivel contado o declarado (409 NIVELES_SIN_DECLARAR con la lista).
    // ⛔ `[ICR.13+13.O5]` (D5) `por_subir` = cuántas capturas de este folio no han subido. En un 13+13 el servidor
    //    no cierra sin el dato (409 CIERRE_SIN_POR_SUBIR) ni con más de cero (409 CAPTURAS_POR_SUBIR). Viaja TAL
    //    CUAL y sólo si se dio: aquí no se inventa un cero.
    const porSubir = opciones.por_subir === undefined ? {} : { por_subir: opciones.por_subir };
    return this.http.post<CerrarRackRespuesta>(`${this.base}/inventory/counts/${countId}/rack/finish`,
      opciones.vacio ? { aisle_id: aisleId, vacio: true, ...porSubir, ...contestado }
        : opciones.niveles_vacios ? { aisle_id: aisleId, niveles_vacios: opciones.niveles_vacios, ...porSubir, ...contestado }
          : { aisle_id: aisleId, ...porSubir, ...contestado });
  }
  /** `[ICR.Z0.8]` Lo que el conteo agrega al mapa y lo que propone quitar, por rack (supervisor). */
  inventoryCountMap(countId: string) {
    return this.http.get<MapaDelConteo>(`${this.base}/inventory/counts/${countId}/map`);
  }
  /** `[ICR.Z0.8]` Agrega al mapa todo lo encontrado donde no estaba (idempotente). */
  inventoryCountMapApply(countId: string) {
    return this.http.post<{ agregadas: number; ya_estaban: number; no_agregables: number }>(
      `${this.base}/inventory/counts/${countId}/map/apply`, {});
  }
  /** `[ICR.Z0.8]` Aprueba quitar lo propuesto en UN rack (todo, o sólo `assignment_ids`). */
  inventoryCountMapRemove(countId: string, aisleId: string, assignmentIds?: string[]) {
    return this.http.post<{ quitadas: number; siguen_propuestas: number }>(
      `${this.base}/inventory/counts/${countId}/map/remove`,
      assignmentIds?.length ? { aisle_id: aisleId, assignment_ids: assignmentIds } : { aisle_id: aisleId });
  }
  rackJoin(countId: string, aisleId: string | null) {
    return this.http.post<{ ok: true; rack: RackDeLaCola; retomado: boolean; soy_el_dueno: boolean }>(
      `${this.base}/inventory/counts/${countId}/rack/join`, { aisle_id: aisleId });
  }
  rackRelease(countId: string, aisleId: string | null, reason?: string) {
    return this.http.post<{ ok: true; rack: RackDeLaCola; capturas_conservadas: number }>(
      `${this.base}/inventory/counts/${countId}/rack/release`, { aisle_id: aisleId, reason });
  }
  rackBoard(countId: string) {
    return this.http.get<InventoryRackBoard>(`${this.base}/inventory/counts/${countId}/rack/board`);
  }
  /**
   * ⭐ `[ICR.Z1.16]` Sólo lee: mi anaquel con su reparto (quién me ayuda) o la ayuda que estoy dando.
   * La pantalla lo consulta cada tanto para avisar «Te ayuda Pedro con los niveles 4 y 5».
   */
  rackReparto(countId: string) {
    return this.http.get<{ lista: boolean; rack: RackDeLaCola | null; reparto: RepartoDeLaCola | null; ayuda: AyudaDeLaCola | null }>(
      `${this.base}/inventory/counts/${countId}/rack/reparto`);
  }
  /** `[ICR.Z1.16]` Supervisor («Atiende ahora»): quién pasó a recontador y sigue sin trabajo. */
  rackEnEspera(countId: string) {
    return this.http.get<{ user_id: string; nombre: string; desde: string; ultima_vez: string }[]>(
      `${this.base}/inventory/counts/${countId}/rack/en-espera`);
  }

  /** `[ICR.Z0.4]` Acta de corte del folio TOTAL (409 en un cíclico: no tiene corte). */
  inventoryCutAct(countId: string) {
    return this.http.get<ActaDeCorteDelFolio>(`${this.base}/inventory/counts/${countId}/cut-act`);
  }

  // ── Tablero de equipos por folio (Fase PA.3) ────────────────────────
  inventoryAisleTeams(countId: string) {
    return this.http.get<AisleTeamBoard>(`${this.base}/inventory/counts/${countId}/aisle-teams`);
  }
  inventoryGenerateTeams(countId: string, body: { supervisor_ids: string[]; counter_ids: string[]; aisle_ids?: string[] }) {
    return this.http.post<{ ok: boolean; aisles: number; supervisors_used: number; counters_assigned: number; aisles_without_supervisor: number; teams: AisleTeam[] }>(`${this.base}/inventory/counts/${countId}/generate-teams`, body);
  }
  inventorySetAisleTeams(countId: string, body: { teams: { aisle_id: string; supervisor_id?: string | null; counter_ids?: string[] }[] }) {
    return this.http.post<{ ok: boolean; teams: AisleTeam[] }>(`${this.base}/inventory/counts/${countId}/aisle-teams`, body);
  }

  // ── Orders ─────────────────────────────────────────────────────────
  listOrders(opts: { status?: OrderStatus; customer_id?: string; from?: string; to?: string; page?: number; pageSize?: number } = {}) {
    let params = new HttpParams();
    if (opts.status) params = params.set('status', opts.status);
    if (opts.customer_id) params = params.set('customer_id', opts.customer_id);
    if (opts.from) params = params.set('from', opts.from);
    if (opts.to) params = params.set('to', opts.to);
    if (opts.page) params = params.set('page', String(opts.page));
    if (opts.pageSize) params = params.set('pageSize', String(opts.pageSize));
    return this.http.get<Paged<Order>>(`${this.base}/orders`, { params });
  }
  /** Conteo de pedidos por status en 1 request (reemplaza el N+1 de los chips). */
  orderCounts(opts: { customer_id?: string; from?: string; to?: string; mine?: boolean } = {}) {
    let params = new HttpParams();
    if (opts.customer_id) params = params.set('customer_id', opts.customer_id);
    if (opts.from) params = params.set('from', opts.from);
    if (opts.to) params = params.set('to', opts.to);
    if (opts.mine) params = params.set('mine', 'true');
    return this.http.get<{ counts: Record<string, number>; total: number }>(`${this.base}/orders/counts`, { params });
  }
  /** J16 — serie diaria de monto/conteo para el sparkline del KPI hero. */
  orderKpiSeries(opts: { customer_id?: string; from?: string; to?: string; mine?: boolean } = {}) {
    let params = new HttpParams();
    if (opts.customer_id) params = params.set('customer_id', opts.customer_id);
    if (opts.from) params = params.set('from', opts.from);
    if (opts.to) params = params.set('to', opts.to);
    if (opts.mine) params = params.set('mine', 'true');
    return this.http.get<OrderKpiSeries>(`${this.base}/orders/kpi-series`, { params });
  }
  getOrder(id: string) {
    return this.http.get<OrderDetail>(`${this.base}/orders/${id}`);
  }
  getOrderHistory(id: string) {
    return this.http.get<{ data: OrderHistoryEntry[] }>(`${this.base}/orders/${id}/history`);
  }
  confirmOrder(id: string) {
    return this.http.post<Order>(`${this.base}/orders/${id}/confirm`, {});
  }
  approveOrder(id: string) {
    return this.http.post<Order>(`${this.base}/orders/${id}/approve`, {});
  }
  fulfillOrder(id: string) {
    return this.http.post<Order>(`${this.base}/orders/${id}/fulfill`, {});
  }
  /** `[MCP.72.1]` `ticketReviewed`: quien cancela ya revisó el ticket posible que avisó el 409 `ticket_posible`. */
  cancelOrder(id: string, reason?: string, ticketReviewed = false) {
    return this.http.post<Order>(`${this.base}/orders/${id}/cancel`, { reason, ...(ticketReviewed ? { ticket_reviewed: true } : {}) });
  }
  /** FE.5 — emite y timbra el CFDI (nominativa) de un pedido entregado. */
  facturarOrder(id: string) {
    return this.http.post<{ uuid: string; serie: string; folio: string; total: number }>(
      `${this.base}/orders/${id}/facturar`, {},
    );
  }
  updateOrderLine(orderId: string, lineId: string, body: { quantity?: number; discount_percent?: number; notes?: string }) {
    return this.http.patch<OrderLine>(`${this.base}/orders/${orderId}/lines/${lineId}`, body);
  }
  removeOrderLine(orderId: string, lineId: string) {
    return this.http.delete<{ deleted: boolean; id: string }>(`${this.base}/orders/${orderId}/lines/${lineId}`);
  }

  // ── Promotions ─────────────────────────────────────────────────────
  listPromotions(opts: {
    page?: number;
    pageSize?: number;
    active?: boolean;
    promotion_type?: PromotionType;
    onlyActive?: boolean;
  } = {}): Observable<Paged<Promotion>> {
    let params = new HttpParams();
    if (opts.page) params = params.set('page', String(opts.page));
    if (opts.pageSize) params = params.set('pageSize', String(opts.pageSize));
    if (opts.active !== undefined) params = params.set('active', String(opts.active));
    if (opts.promotion_type) params = params.set('promotion_type', opts.promotion_type);
    if (opts.onlyActive) params = params.set('onlyActive', 'true');
    return this.http.get<Paged<Promotion>>(`${this.base}/promotions`, { params });
  }
  getPromotion(id: string) {
    return this.http.get<Promotion>(`${this.base}/promotions/${id}`);
  }
  createPromotion(body: Partial<Promotion>) {
    return this.http.post<Promotion>(`${this.base}/promotions`, body);
  }
  updatePromotion(id: string, body: Partial<Promotion>) {
    return this.http.patch<Promotion>(`${this.base}/promotions/${id}`, body);
  }
  setPromotionActive(id: string, active: boolean) {
    return this.http.patch<Promotion>(`${this.base}/promotions/${id}/active`, { active });
  }
  deletePromotion(id: string) {
    return this.http.delete<{ ok: true }>(`${this.base}/promotions/${id}`);
  }

  // ── Cierre de ruta (admin) ──
  listRouteTickets(opts: {
    ticket_type?: 'venta' | 'carga' | 'combustible';
    route_code?: string;
    date_from?: string;
    date_to?: string;
    page?: number;
    pageSize?: number;
  } = {}): Observable<{ data: RouteTicketAdmin[]; total: number; page: number; pageSize: number }> {
    let p = new HttpParams().set('pageSize', String(opts.pageSize ?? 50));
    if (opts.page) p = p.set('page', String(opts.page));
    if (opts.ticket_type) p = p.set('ticket_type', opts.ticket_type);
    if (opts.route_code) p = p.set('route_code', opts.route_code);
    if (opts.date_from) p = p.set('date_from', opts.date_from);
    if (opts.date_to) p = p.set('date_to', opts.date_to);
    return this.http.get<{ data: RouteTicketAdmin[]; total: number; page: number; pageSize: number }>(
      `${this.base}/route-tickets/all`,
      { params: p },
    );
  }

  routeResumen(opts: { date_from?: string; date_to?: string } = {}): Observable<RouteResumen> {
    let p = new HttpParams();
    if (opts.date_from) p = p.set('date_from', opts.date_from);
    if (opts.date_to) p = p.set('date_to', opts.date_to);
    return this.http.get<RouteResumen>(`${this.base}/route-tickets/reports/resumen`, { params: p });
  }

  routePorRuta(opts: { date_from?: string; date_to?: string } = {}): Observable<RoutePorRutaRow[]> {
    let p = new HttpParams();
    if (opts.date_from) p = p.set('date_from', opts.date_from);
    if (opts.date_to) p = p.set('date_to', opts.date_to);
    return this.http.get<RoutePorRutaRow[]>(`${this.base}/route-tickets/reports/por-ruta`, { params: p });
  }

  // ── Ventas de vendedor (ticket OCR de la captura) ──
  vendorSalesPorCaptura(opts: { date_from?: string; date_to?: string; store_id?: string } = {}): Observable<VendorSaleCapture[]> {
    let p = new HttpParams();
    if (opts.date_from) p = p.set('date_from', opts.date_from);
    if (opts.date_to) p = p.set('date_to', opts.date_to);
    if (opts.store_id) p = p.set('store_id', opts.store_id);
    return this.http.get<VendorSaleCapture[]>(`${this.base}/vendor-sales/reports/por-captura`, { params: p });
  }

  vendorSaleLines(captureRef: string): Observable<VendorSaleLine[]> {
    const p = new HttpParams().set('capture_ref', captureRef);
    return this.http.get<VendorSaleLine[]>(`${this.base}/vendor-sales/reports/captura-lines`, { params: p });
  }

  // ── Inventario físico (Fase I) ──────────────────────────────────────
  listInventoryCounts(warehouseId?: string) {
    let params = new HttpParams();
    if (warehouseId) params = params.set('warehouse_id', warehouseId);
    return this.http.get<InventoryCount[]>(`${this.base}/inventory/counts`, { params });
  }

  /**
   * Folio TOTAL (todo el almacén). ⚠️ `type:'cycle'` sin subconjunto lo **rechaza el
   * backend** desde `[IC.13]`: sin `product_ids` el snapshot es el almacén entero, o sea
   * un folio total con la etiqueta equivocada. Para cíclico → `openCycleInventoryCount`.
   */
  openInventoryCount(body: { warehouse_id: string; type?: 'full' | 'cycle'; freeze_movements?: boolean; blind_double_count?: boolean; recount_threshold_pct?: number; /** `[ICR.M7]` Obligatorio cuando el umbral es 0: declara que se eligió apagar las dos protecciones. */ recount_threshold_ack?: boolean; notes?: string; /** `[ICR.Z0.4]` Capitán del inventario TOTAL (opcional). */ captain_user_id?: string | null; /** `[ICR.Z.PRUEBA]` 1 a 3 anaqueles: folio de PRUEBA (sólo total). */ aisle_ids?: string[]; /** `[ICR.13+13.O6.C3]` El método del total; `trece_mas_trece` no lleva doble vuelta. */ method?: 'dos_vueltas' | 'trece_mas_trece'; /** `[ICR.13+13]` Quién firma el acta del 13+13. */ signer_user_id?: string | null }) {
    // `[ICR.Z0.1]` Un folio total devuelve además cuántos renglones entraron con teórico NEGATIVO.
    return this.http.post<FolioAbierto>(`${this.base}/inventory/counts/open`, body);
  }

  /** `[ICR.Z.PRUEBA]` Los anaqueles del mapa del almacén, para elegir los del folio de prueba. */
  inventoryTestAisles(warehouseId: string) {
    return this.http.get<AnaquelParaPrueba[]>(`${this.base}/inventory/counts/test-aisles`, { params: new HttpParams().set('warehouse_id', warehouseId) });
  }

  /** `[ICR.8E.24]` Qué le falta a una sucursal para poder contarse. */
  prepararSucursal(warehouseId: string) {
    return this.http.get<PreparacionDeSucursal>(`${this.base}/inventory/preparation/${encodeURIComponent(warehouseId)}`);
  }

  /** `[ICR.8E.25]` Productos con existencia en Kepler y sin lugar en el mapa, primero los que más valor guardan. */
  productosSinLugar(warehouseId: string) {
    return this.http.get<ProductoSinLugar[]>(`${this.base}/inventory/preparation/${encodeURIComponent(warehouseId)}/unplaced`);
  }

  /** `[ICR.8E.26]` Códigos leídos en inventarios reales que el catálogo no conoce, primero los de esta sucursal. */
  codigosSinProducto(warehouseId: string) {
    return this.http.get<CodigoSinProducto[]>(`${this.base}/inventory/preparation/${encodeURIComponent(warehouseId)}/unknown-codes`);
  }

  /** `[ICR.R6c]` (D43) Si el inventario real está encendido en la sucursal de este almacén. */
  inventarioReal(warehouseId: string) {
    return this.http.get<EstadoDeLaSucursal>(`${this.base}/inventory/counts/real/${encodeURIComponent(warehouseId)}`);
  }

  /** `[ICR.R6c]` (D43) Encender (con su porqué) o apagar el inventario real de la sucursal de este almacén. */
  cambiarInventarioReal(warehouseId: string, body: { encendida: boolean; nota: string | null }) {
    return this.http.put<EstadoDeLaSucursal>(`${this.base}/inventory/counts/real/${encodeURIComponent(warehouseId)}`, body);
  }

  /**
   * `[IC.13]` Folio CÍCLICO acotado por clase ABC (ABC.2). Es el camino real del conteo
   * parcial: el backend resuelve el subconjunto y **no congela el almacén por default**.
   */
  openCycleInventoryCount(body: { warehouse_id: string; abc_class?: 'A' | 'B' | 'C'; product_ids?: string[]; max_items?: number; freeze_movements?: boolean; blind_double_count?: boolean; recount_threshold_pct?: number; /** `[ICR.M7]` Obligatorio cuando el umbral es 0: declara que se eligió apagar las dos protecciones. */ recount_threshold_ack?: boolean; notes?: string }) {
    return this.http.post<FolioAbierto>(`${this.base}/inventory/counts/open-cycle`, body);
  }

  inventoryCountProgress(countId: string) {
    return this.http.get<InventoryCounterProgress>(`${this.base}/inventory/counts/${countId}/count-progress`);
  }

  myCountingFolios() {
    return this.http.get<InventoryCount[]>(`${this.base}/inventory/counts/mine`);
  }

  /** Catálogo blind-safe del folio (sku/barcode/nombre/ubic., sin existencia) para pre-cache offline. */
  inventoryCounterCatalog(countId: string) {
    return this.http.get<InventoryCatalogRow[]>(`${this.base}/inventory/counts/${countId}/catalog`);
  }
  /**
   * ⭐ `[ICR.Z1.19]` El catálogo del TELÉFONO (red lenta): con códigos de caja, unidades con factor
   * verificado y unidad por omisión, para reconocer un escaneo sin esperar al servidor. Ciego.
   */
  inventoryCatalogoDelTelefono(countId: string) {
    return this.http.get<CatalogoDelTelefono[]>(`${this.base}/inventory/counts/${countId}/catalog/telefono`);
  }

  /**
   * `[ICR.Z1.18]` La hoja «Buscar producto» del contador: productos DEL FOLIO por nombre, SKU o código;
   * con `aisleId`, los del anaquel primero, y sin texto los lista para hojear. Ciega: sin existencia.
   */
  buscarProductosDelFolio(countId: string, q: string, aisleId?: string | null, limit = 20) {
    let params = new HttpParams().set('q', q).set('limit', String(limit));
    if (aisleId) params = params.set('aisle_id', aisleId);
    return this.http.get<BuscadorDelFolioRespuesta>(`${this.base}/inventory/counts/${countId}/products/search`, { params });
  }

  /**
   * `[ICR.M49]` Identificación del producto para el contador. El **folio va siempre** que se
   * sepa: sin él el servidor no puede buscar por nombre (ese nivel sólo mira los productos
   * del folio). `productId` sirve para cuando la persona ya eligió entre varios candidatos.
   */
  resolveInventoryProduct(barcode: string, opciones?: { countId?: string | null; productId?: string | null }) {
    let params = new HttpParams().set('barcode', barcode);
    if (opciones?.countId) params = params.set('count_id', opciones.countId);
    if (opciones?.productId) params = params.set('product_id', opciones.productId);
    return this.http.get<ResolvedProduct>(`${this.base}/inventory/counts/resolve`, { params });
  }

  inventoryAssignableUsers(role: 'counter' | 'supervisor') {
    return this.http.get<AssignableUser[]>(`${this.base}/inventory/counts/assignable-users`, { params: new HttpParams().set('role', role) });
  }

  inventoryListAssignments(countId: string) {
    return this.http.get<InventoryAssignment[]>(`${this.base}/inventory/counts/${countId}/assignments`);
  }

  /** `[ICR.Z1.29]` El capitán del folio (ve todas las zonas, reparte zonas y firma el acta). */
  inventoryCaptain(countId: string) {
    return this.http.get<CapitanDelFolio>(`${this.base}/inventory/counts/${countId}/captain`);
  }

  /** `[ICR.Z1.29]` Cambia el capitán del folio (sólo en conteo o revisión). */
  inventorySetCaptain(countId: string, userId: string) {
    return this.http.post<CapitanDelFolio>(`${this.base}/inventory/counts/${countId}/captain`, { user_id: userId });
  }

  /** `[ICR.13+13.O6.C3]` `recounter` = recontador de fuera, sólo en un 13+13 (el servidor lo niega en otro folio). */
  inventorySetAssignments(countId: string, role: 'counter' | 'supervisor' | 'recounter', userIds: string[]) {
    return this.http.post<{ ok: boolean; role: string; count: number }>(`${this.base}/inventory/counts/${countId}/assignments`, { role, user_ids: userIds });
  }

  /** `[ICR.PB.2]` Reserva tipos de ubicación a un contador del folio (la lista completa; `[]` la quita). */
  inventorySetReservation(countId: string, userId: string, classes: string[]) {
    return this.http.post<{ ok: true; user_id: string; reserved_classes: string[] | null }>(
      `${this.base}/inventory/counts/${countId}/assignments/reservation`,
      { user_id: userId, classes },
    );
  }

  /** `[ICR.PB.8]` Los pasillos que reparte el folio. `measured: false` = la base aún no guarda equipos. */
  inventoryAisles(countId: string) {
    return this.http.get<{ measured: boolean; aisles: { key: string; racks: number }[] }>(`${this.base}/inventory/counts/${countId}/aisles`);
  }

  /** `[ICR.PB.8]` Equipos por pasillo: la lista completa; quien no viene queda sin pasillo. */
  inventorySetCounterAisles(countId: string, teams: { user_id: string; aisles: string[] }[]) {
    return this.http.post<{ ok: true; teams: number }>(`${this.base}/inventory/counts/${countId}/assignments/aisles`, { teams });
  }

  // Supervisor / reconciliador
  inventorySupervisorProgress(countId: string) {
    return this.http.get<InventorySupervisorProgress>(`${this.base}/inventory/counts/${countId}/progress`);
  }

  /** `[IC.F5]` `search` es la salida al tope de 2,000 del servidor: busca en TODO el folio. */
  inventoryCountItems(countId: string, status?: string, search?: string) {
    let params = new HttpParams();
    if (status) params = params.set('status', status);
    if (search) params = params.set('search', search);
    return this.http.get<InventoryCountItem[]>(`${this.base}/inventory/counts/${countId}/items`, { params });
  }

  inventoryComputeDiscrepancies(countId: string) {
    return this.http.post<{ status: string; resolved: number; discrepancies: number }>(`${this.base}/inventory/counts/${countId}/compute`, {});
  }

  inventoryResolveItem(countId: string, itemId: string, body: { final_qty: number; notes?: string; reason_code?: string }) {
    return this.http.post<{ ok: boolean; item_id: string; final_qty: number; variance: number; reason_code: string | null }>(`${this.base}/inventory/counts/${countId}/items/${itemId}/resolve`, body);
  }

  inventoryVarianceReasons() {
    return this.http.get<{ code: string; label: string }[]>(`${this.base}/inventory/counts/variance-reasons`);
  }

  inventoryIra(params: { warehouse_id?: string; from?: string; to?: string; tolerance_pct?: number } = {}) {
    let p = new HttpParams();
    if (params.warehouse_id) p = p.set('warehouse_id', params.warehouse_id);
    if (params.from) p = p.set('from', params.from);
    if (params.to) p = p.set('to', params.to);
    if (params.tolerance_pct != null) p = p.set('tolerance_pct', String(params.tolerance_pct));
    return this.http.get<InventoryIra>(`${this.base}/inventory/counts/ira`, { params: p });
  }

  // ── [IC.0] Diferencias del conteo físico de Kepler ────────────────────────────────────
  // El descuadre del trimestral existe desde nov-2025 y no se veía en ninguna pantalla.
  inventoryVarianceSummary(params: {
    warehouse_id?: string; date_from?: string; date_to?: string; include_initial_load?: boolean;
  } = {}) {
    let p = new HttpParams();
    if (params.warehouse_id) p = p.set('warehouse_id', params.warehouse_id);
    if (params.date_from) p = p.set('date_from', params.date_from);
    if (params.date_to) p = p.set('date_to', params.date_to);
    if (params.include_initial_load) p = p.set('include_initial_load', 'true');
    // [IC.12] Devuelve `{ items, freshness }` y no un array suelto: sale de una matview que se
    // refresca una vez al día, y un número materializado se publica con la hora en que se
    // calculó o no se publica (ADR-056).
    return this.http.get<{ items: InventoryVarianceEvent[]; freshness: RollforwardFreshness }>(
      `${this.base}/inventory/variance`, { params: p });
  }

  inventoryVarianceDetail(params: {
    warehouse_id: string; fecha: string; signo?: 'sobrante' | 'faltante';
    explicacion?: string; limit?: number;
  }) {
    let p = new HttpParams().set('warehouse_id', params.warehouse_id).set('fecha', params.fecha);
    if (params.signo) p = p.set('signo', params.signo);
    if (params.explicacion) p = p.set('explicacion', params.explicacion);
    if (params.limit != null) p = p.set('limit', String(params.limit));
    return this.http.get<InventoryVarianceLine[]>(`${this.base}/inventory/variance/detail`, { params: p });
  }

  /** [EXP.2] El expediente de UN renglón: todo lo que la plataforma sabe, en un viaje. */
  inventoryVarianceExpediente(params: {
    warehouse_id: string; sku: string; fecha: string;
  }) {
    const p = new HttpParams()
      .set('warehouse_id', params.warehouse_id).set('sku', params.sku).set('fecha', params.fecha);
    return this.http.get<InventoryVarianceExpediente>(
      `${this.base}/inventory/variance/expediente`, { params: p });
  }

  /** [EXP.1b] El embudo: cuánto del descuadre cae en cada explicación. */
  inventoryVarianceEmbudo(params: {
    warehouse_id?: string; date_from?: string; date_to?: string;
  } = {}) {
    let p = new HttpParams();
    if (params.warehouse_id) p = p.set('warehouse_id', params.warehouse_id);
    if (params.date_from) p = p.set('date_from', params.date_from);
    if (params.date_to) p = p.set('date_to', params.date_to);
    return this.http.get<{ items: InventoryVarianceEmbudoRow[]; freshness: RollforwardFreshness }>(
      `${this.base}/inventory/variance/embudo`, { params: p });
  }

  inventoryVarianceCoverage(warehouse_id: string, fecha: string) {
    const p = new HttpParams().set('warehouse_id', warehouse_id).set('fecha', fecha);
    return this.http.get<InventoryVarianceCoverage>(`${this.base}/inventory/variance/coverage`, { params: p });
  }

  // ── [IC.5/IC.8] Programa de conteo y KPI ──────────────────────────────────────────────
  inventoryCountPlan(params: { warehouse_id: string; ola?: number; top_n?: number; limit?: number }) {
    let p = new HttpParams().set('warehouse_id', params.warehouse_id);
    if (params.ola != null) p = p.set('ola', String(params.ola));
    if (params.top_n != null) p = p.set('top_n', String(params.top_n));
    if (params.limit != null) p = p.set('limit', String(params.limit));
    return this.http.get<InventoryCountPlan>(`${this.base}/inventory/variance/plan`, { params: p });
  }

  inventoryWaveCoverage(warehouseId: string) {
    const p = new HttpParams().set('warehouse_id', warehouseId);
    return this.http.get<InventoryWaveCoverage>(`${this.base}/inventory/variance/plan/coverage`, { params: p });
  }

  inventoryVarianceKpi(warehouseId?: string) {
    let p = new HttpParams();
    if (warehouseId) p = p.set('warehouse_id', warehouseId);
    return this.http.get<InventoryVarianceKpi>(`${this.base}/inventory/variance/kpi`, { params: p });
  }

  /** [IC.3b] Reincidencia por SKU. Sin `warehouse_id` cuesta ~1.1 s; con almacén, ~0.65 s. */
  inventoryReincidencia(params: { warehouse_id?: string; patron?: string; limit?: number } = {}) {
    let p = new HttpParams();
    if (params.warehouse_id) p = p.set('warehouse_id', params.warehouse_id);
    if (params.patron) p = p.set('patron', params.patron);
    if (params.limit) p = p.set('limit', String(params.limit));
    return this.http.get<InventoryReincidencia>(
      `${this.base}/inventory/variance/reincidencia`, { params: p });
  }

  /** [IC.11] Los períodos conciliables + los almacenes sin par. */
  inventoryRollforwardPeriodos() {
    return this.http.get<RollforwardPeriodos>(
      `${this.base}/inventory/variance/rollforward/periodos`);
  }

  /** [IC.11] La conciliación de un período. Los totales son del PERÍODO, no de la página. */
  inventoryRollforward(params: {
    warehouse_id: string; desde: string; hasta: string; veredicto?: string; limit?: number;
  }) {
    let p = new HttpParams()
      .set('warehouse_id', params.warehouse_id)
      .set('desde', params.desde)
      .set('hasta', params.hasta);
    if (params.veredicto) p = p.set('veredicto', params.veredicto);
    if (params.limit) p = p.set('limit', String(params.limit));
    return this.http.get<{
      totales: RollforwardTotales; items: RollforwardItem[]; freshness: RollforwardFreshness;
    }>(
      `${this.base}/inventory/variance/rollforward`, { params: p });
  }

  inventoryReconcile(countId: string) {
    return this.http.post<{ status: string; folio: string; items_adjusted: number; net_delta: number }>(`${this.base}/inventory/counts/${countId}/reconcile`, {});
  }

  inventoryCancelCount(countId: string, reason?: string) {
    return this.http.post<{ status: string; folio: string }>(`${this.base}/inventory/counts/${countId}/cancel`, { reason });
  }

  // Integridad: el contador reporta que salió de la app (background/lock).
  recordInventoryInterruption(
    countId: string,
    body: { left_at: string; returned_at?: string; duration_seconds?: number; source?: string },
  ) {
    return this.http.post<{ recorded: boolean; id?: string; reason?: string }>(
      `${this.base}/inventory/counts/${countId}/interruption`, body);
  }

  inventoryInterruptions(countId: string) {
    return this.http.get<InventoryInterruptions>(`${this.base}/inventory/counts/${countId}/interruptions`);
  }

  // Fases estrictas + sesiones de jornada del contador.
  inventoryStartSession(countId: string) {
    return this.http.post<{ ok: boolean; current_pass: number; status: string }>(`${this.base}/inventory/counts/${countId}/session/start`, {});
  }

  inventoryFinishSession(countId: string) {
    return this.http.post<{ ok: boolean; pass: number }>(`${this.base}/inventory/counts/${countId}/session/finish`, {});
  }

  inventorySessions(countId: string) {
    return this.http.get<InventoryCountSession[]>(`${this.base}/inventory/counts/${countId}/sessions`);
  }

  /**
   * `[ICR.M38]` Con `forzar` avanza aunque falten productos por contar. No afloja el dinero:
   * `reconcile` sigue frenado mientras haya un renglón sin valor final.
   * `[ICR.T0]` Forzar exige `motivo` (≥10 caracteres); el servidor lo guarda en el folio.
   * `desdeFase` es la fase que la pantalla está viendo: si el folio ya avanzó, 409 `FASE_YA_AVANZO`.
   */
  inventoryAdvancePass(countId: string, forzar = false, motivo?: string, desdeFase?: number) {
    return this.http.post<{ current_pass: number; status: string; next: string }>(
      `${this.base}/inventory/counts/${countId}/advance-pass`,
      { forzar, ...(forzar ? { motivo } : {}), ...(desdeFase ? { desde_fase: desdeFase } : {}) },
    );
  }

  // Stock muerto (analytics)
  deadStock(warehouseId?: string, limit?: number) {
    let params = new HttpParams();
    if (warehouseId) params = params.set('warehouse_id', warehouseId);
    if (limit) params = params.set('limit', String(limit));
    return this.http.get<DeadStockReport>(`${this.base}/analytics/dead-stock`, { params });
  }

  // KV.5/KV.3/KV.6 — analytics de venta real Kepler
  inventoryHealth(warehouseId?: string, status?: string) {
    let params = new HttpParams();
    if (warehouseId) params = params.set('warehouse_id', warehouseId);
    if (status) params = params.set('status', status);
    return this.http.get<InventoryHealthResponse>(`${this.base}/analytics/inventory-health`, { params });
  }
  erpCustomers(search?: string, limit = 200) {
    let params = new HttpParams().set('limit', String(limit));
    if (search) params = params.set('search', search);
    return this.http.get<ErpCustomerRow[]>(`${this.base}/analytics/erp-customers`, { params });
  }
  /** `null` = la venta de esa clave está sumada con la de otra y no se separa (no es «sin compras»). */
  erpCustomerProducts(code: string) {
    return this.http.get<ErpCustomerProduct[] | null>(`${this.base}/analytics/erp-customers/${encodeURIComponent(code)}/products`);
  }
  erpPromotions() {
    return this.http.get<ErpPromoRow[]>(`${this.base}/analytics/erp-promotions`);
  }

  // ── Fase RS — Generador Sell-Out por empresa ──
  sellOutBrands(search?: string) {
    let params = new HttpParams();
    if (search) params = params.set('search', search);
    return this.http.get<SellOutBrandRow[]>(`${this.base}/analytics/sell-out/brands`, { params });
  }

  sellOutWarehouses(from?: string, to?: string) {
    let params = new HttpParams();
    if (from) params = params.set('from', from);
    if (to) params = params.set('to', to);
    return this.http.get<SellOutWarehouseRow[]>(`${this.base}/analytics/sell-out/warehouses`, { params });
  }

  // ── Fase SAL — Salidas/Ventas por Producto ──
  salidas(p: SalidasParams) {
    return this.http.get<SalidasReport>(`${this.base}/analytics/salidas`, { params: this.salidasParams(p) });
  }

  salidasDownloadXlsx(p: SalidasParams) {
    return this.http.get(`${this.base}/analytics/salidas.xlsx`, {
      params: this.salidasParams(p), responseType: 'blob', observe: 'response',
    });
  }

  /** SAL — categorías de compra (sourcing) para el filtro de Salidas. */
  salidasCategories() {
    return this.http.get<SalidasCategoryOption[]>(`${this.base}/analytics/salidas/categories`);
  }

  private salidasParams(p: SalidasParams): HttpParams {
    let params = new HttpParams();
    if (p.from && p.to) params = params.set('from', p.from).set('to', p.to);
    else params = params.set('year', String(p.year ?? new Date().getFullYear()));
    if (p.warehouses?.length) params = params.set('warehouses', p.warehouses.join(','));
    if (p.brand_id) params = params.set('brand_id', p.brand_id);
    if (p.supplier_id) params = params.set('supplier_id', p.supplier_id);
    if (p.category_id) params = params.set('category_id', p.category_id);
    if (p.search) params = params.set('search', p.search);
    return params;
  }

  // ── Fase RR — Ventas por Ruta ──
  salesByRoute(p: SalesByRouteParams) {
    return this.http.get<SalesByRouteReport>(`${this.base}/analytics/sales-by-route`, { params: this.salesByRouteParams(p) });
  }

  /**
   * `[AUD-DAT.18]` Los bloques REALES de `/dashboard/ventas-detalle` para un rango: serie diaria,
   * top productos, top clientes y la COBERTURA DEL COSTO. Reemplaza tres bloques que el frontend
   * inventaba. Pide el periodo elegido, no el anio entero.
   */
  salesByRouteDashboard(from: string, to: string, scope: SalesByRouteDashboardScope = {}) {
    return this.http.get<SalesByRouteDashboard>(`${this.base}/analytics/sales-by-route/dashboard`, {
      params: this.routeDashboardParams(from, to, scope),
    });
  }

  /** `[AUD-DAT.20]` Top productos y top clientes. Se pide APARTE y DESPUES: ver el tipo. */
  salesByRouteTops(from: string, to: string, scope: SalesByRouteDashboardScope = {}) {
    return this.http.get<SalesByRouteTops>(`${this.base}/analytics/sales-by-route/tops`, {
      params: this.routeDashboardParams(from, to, scope),
    });
  }

  private routeDashboardParams(from: string, to: string, scope: SalesByRouteDashboardScope): HttpParams {
    let params = new HttpParams().set('from', from).set('to', to);
    for (const [key, value] of Object.entries(scope)) {
      if (value) params = params.set(key, value);
    }
    return params;
  }

  // ── RD.10 — Inventario de los camiones de Ruta Directa ──
  routeInventory(from?: string, to?: string) {
    let params = new HttpParams();
    if (from) params = params.set('from', from);
    if (to) params = params.set('to', to);
    return this.http.get<RouteInventoryReport>(`${this.base}/analytics/route-inventory`, { params });
  }

  routeInventoryDetail(routeNo: string, from?: string, to?: string) {
    let params = new HttpParams().set('route_no', routeNo);
    if (from) params = params.set('from', from);
    if (to) params = params.set('to', to);
    return this.http.get<RouteInventoryDetail>(`${this.base}/analytics/route-inventory/detail`, { params });
  }

  // ── RD.45 — la pantalla de CONTEO de un camión ──
  /** Las 11 rutas con su foto y su último conteo. La que no reportó viene con `renglones: 0`. */
  routeCountSheets() {
    return this.http.get<RouteCountSheetRow[]>(`${this.base}/analytics/route-inventory/count-sheets`);
  }

  /** La hoja completa de una ruta: lo que hoy se imprime en papel, sin tope de renglones. */
  routeCountSheet(routeNo: string) {
    return this.http.get<RouteCountSheet>(`${this.base}/analytics/route-inventory/count-sheet`, {
      params: new HttpParams().set('route_no', routeNo),
    });
  }

  /** `[RD.48]` Un día de la comparativa, abierto: qué se le cargó y qué vendió. */
  routeDayBreakdown(routeNo: string, fecha: string) {
    return this.http.get<RouteDayBreakdown>(`${this.base}/analytics/route-inventory/day`, {
      params: new HttpParams().set('route_no', routeNo).set('fecha', fecha),
    });
  }

  /**
   * `[RD.31]` Cierra el conteo. ⚠️ **RESETEA**: lo que no viaja en `lines` queda en CERO, así que
   * sólo se manda una hoja completa — la pantalla lo exige antes de habilitar el botón.
   */
  registerRouteCount(body: RouteCountInput) {
    return this.http.post<RouteCountResult>(`${this.base}/analytics/route-inventory/count`, body);
  }

  routeSeries(routeNo: string, from?: string, to?: string) {
    return this.http.get<RouteSeriesPoint[]>(`${this.base}/analytics/route-inventory/series`,
      { params: this.routeParams(routeNo, from, to) });
  }

  routeShipments(routeNo: string, from?: string, to?: string) {
    return this.http.get<RouteShipment[]>(`${this.base}/analytics/route-inventory/shipments`,
      { params: this.routeParams(routeNo, from, to) });
  }

  routeShipmentLines(routeNo: string, folio: string, serie?: string | null) {
    let params = new HttpParams().set('route_no', routeNo).set('folio', folio);
    if (serie) params = params.set('serie', serie);
    return this.http.get<RouteShipmentLine[]>(`${this.base}/analytics/route-inventory/shipment-lines`, { params });
  }

  routeNegatives(routeNo: string, from?: string, to?: string) {
    return this.http.get<RouteNegativeRow[]>(`${this.base}/analytics/route-inventory/negatives`,
      { params: this.routeParams(routeNo, from, to) });
  }

  /** `[RD.62]` Lo que el camión carga y NO vende: el candidato a bajarle el tope. */
  routeStale(routeNo: string, from?: string, to?: string) {
    return this.http.get<RouteStaleReport>(`${this.base}/analytics/route-inventory/stale`,
      { params: this.routeParams(routeNo, from, to) });
  }

  private routeParams(routeNo: string, from?: string, to?: string): HttpParams {
    let p = new HttpParams().set('route_no', routeNo);
    if (from) p = p.set('from', from);
    if (to) p = p.set('to', to);
    return p;
  }

  salesByRouteRoutes() {
    return this.http.get<SalesByRouteOption[]>(`${this.base}/analytics/sales-by-route/routes`);
  }

  salesByRouteProducts() {
    return this.http.get<{ value: string; label: string }[]>(`${this.base}/analytics/sales-by-route/products`);
  }

  salesByRouteClients() {
    return this.http.get<{ value: string; label: string }[]>(`${this.base}/analytics/sales-by-route/clients`);
  }

  salesByRouteDetail(routeCode: string, year: number, opts?: { from?: string; to?: string; sku?: string; client?: string; unit?: string }) {
    let params = new HttpParams().set('route', routeCode).set('year', String(year));
    if (opts?.from) params = params.set('from', opts.from);
    if (opts?.to) params = params.set('to', opts.to);
    if (opts?.sku) params = params.set('sku', opts.sku);
    if (opts?.client) params = params.set('client', opts.client);
    if (opts?.unit) params = params.set('unit', opts.unit);
    return this.http.get<SalesByRouteDetail>(`${this.base}/analytics/sales-by-route/detail`, { params });
  }

  salesByRouteDownloadXlsx(p: SalesByRouteParams) {
    return this.http.get(`${this.base}/analytics/sales-by-route.xlsx`, {
      params: this.salesByRouteParams(p), responseType: 'blob', observe: 'response',
    });
  }

  /** RR2 — Tickets de una ruta (paginado server-side). */
  salesByRouteTickets(p: SalesByRouteTicketsParams) {
    let params = new HttpParams().set('route', p.route);
    if (p.year) params = params.set('year', String(p.year));
    if (p.from) params = params.set('from', p.from);
    if (p.to) params = params.set('to', p.to);
    if (p.client) params = params.set('client', p.client);
    if (p.sku) params = params.set('sku', p.sku);
    if (p.unit) params = params.set('unit', p.unit);
    if (p.paymentMethod) params = params.set('payment_method', p.paymentMethod);
    if (p.docType) params = params.set('doc_type', p.docType);
    if (p.minRevenue != null) params = params.set('min_revenue', String(p.minRevenue));
    if (p.maxRevenue != null) params = params.set('max_revenue', String(p.maxRevenue));
    if (p.q) params = params.set('q', p.q);
    if (p.sort) params = params.set('sort', p.sort);
    if (p.dir) params = params.set('dir', p.dir);
    if (p.limit != null) params = params.set('limit', String(p.limit));
    if (p.offset != null) params = params.set('offset', String(p.offset));
    return this.http.get<SalesByRouteTicketsPage>(`${this.base}/analytics/sales-by-route/tickets`, { params });
  }

  /** RR2 — Un ticket con sus renglones (unidad, precio, cajas, margen, impuestos). */
  salesByRouteTicket(key: string) {
    return this.http.get<SalesByRouteTicketDetail>(`${this.base}/analytics/sales-by-route/ticket`, {
      params: new HttpParams().set('key', key),
    });
  }

  /** RR-PROMO — Evalúa una mecánica de incentivo de ruta desde un enunciado en lenguaje natural. */
  routePromo(body: RoutePromoBody) {
    return this.http.post<RoutePromoResult>(`${this.base}/analytics/sales-by-route/promo`, body);
  }
  /** RR-PROMO — Descarga el incentivo en XLSX/PDF (mismo body). */
  routePromoDownload(body: RoutePromoBody, fmt: 'xlsx' | 'pdf') {
    return this.http.post(`${this.base}/analytics/sales-by-route/promo.${fmt}`, body, { responseType: 'blob', observe: 'response' });
  }

  /** RR — Conciliación de cierre de ruta (corte vendedor vs venta real). Histórico D+1. */
  routeClosureReconciliation(from?: string, to?: string) {
    let params = new HttpParams();
    if (from) params = params.set('from', from);
    if (to) params = params.set('to', to);
    return this.http.get<RouteClosureReconciliation>(`${this.base}/analytics/sales-by-route/closure-reconciliation`, { params });
  }

  /**
   * `[VEC.10]` — La venta vecinal contra el dinero que se contó en SU caja (arqueo).
   *
   * `[VEC.12.1]` Con `route`, cada fila trae además `vecinal_ruta`: lo que ESA ruta vendió en esa
   * caja ese día. Sin `route` llega `null`, que es lo correcto para el panel global.
   */
  vecinalConciliacion(from?: string, to?: string, route?: string) {
    let params = new HttpParams();
    if (from) params = params.set('from', from);
    if (to) params = params.set('to', to);
    if (route) params = params.set('route', route);
    return this.http.get<VecinalConciliacion>(`${this.base}/analytics/sales-by-route/vecinal-reconciliation`, { params });
  }

  /**
   * `[VEC.21]` — La venta a CRÉDITO de la ruta (`U-D-8`, que Kepler registra como cargo en
   * cartera) con su cobro aplicado y la cuenta de tesorería donde entró el dinero.
   *
   * ⚠️ Por omisión son **90 días**, no 45: una factura a crédito vive mientras no se cobre.
   */
  routeCreditSales(from?: string, to?: string, route?: string) {
    let params = new HttpParams();
    if (from) params = params.set('from', from);
    if (to) params = params.set('to', to);
    if (route) params = params.set('route', route);
    return this.http.get<RouteCreditSales>(`${this.base}/analytics/sales-by-route/credit`, { params });
  }

  private salesByRouteParams(p: SalesByRouteParams): HttpParams {
    let params = new HttpParams().set('year', String(p.year));
    if (p.routes?.length) params = params.set('routes', p.routes.join(','));
    if (p.sku) params = params.set('sku', p.sku);
    if (p.client) params = params.set('client', p.client);
    return params;
  }

  // ── Fase T — Traspasos (no es venta) ──
  transfers(p: TransfersParams) {
    return this.http.get<TransfersReport>(`${this.base}/analytics/transfers`, { params: this.transfersParams(p) });
  }

  transfersDownloadXlsx(p: TransfersParams) {
    return this.http.get(`${this.base}/analytics/transfers.xlsx`, {
      params: this.transfersParams(p), responseType: 'blob', observe: 'response',
    });
  }

  private transfersParams(p: TransfersParams): HttpParams {
    let params = new HttpParams().set('year', String(p.year));
    if (p.warehouses?.length) params = params.set('warehouses', p.warehouses.join(','));
    return params;
  }

  sellOut(opts: SellOutParams) {
    return this.http.get<SellOutReport>(`${this.base}/analytics/sell-out`, {
      params: this.sellOutParams(opts),
    });
  }

  /** RS.4 — Sell-Out por vendedor (solo Wincaja). Mismo shape SellOutReport. */
  sellOutByVendor(opts: SellOutParams) {
    let params = new HttpParams().set('from', opts.from).set('to', opts.to);
    if (opts.brand_id) params = params.set('brand_id', opts.brand_id);
    if (opts.search?.trim()) params = params.set('search', opts.search.trim());
    if (opts.cells?.length) params = params.set('cells', opts.cells.join(','));
    return this.http.get<SellOutReport>(`${this.base}/analytics/sell-out/by-vendor`, { params });
  }

  /** BI.3 — Explica el cambio: descomposición del delta por dimensión (marca/sucursal/canal). */
  sellOutExplain(opts: SellOutExplainParams) {
    let params = new HttpParams().set('from', opts.from).set('to', opts.to).set('dim', opts.dim).set('compare', opts.compare);
    if (opts.brand_id) params = params.set('brand_id', opts.brand_id);
    if (opts.measure) params = params.set('measure', opts.measure);
    if (opts.promo && opts.promo !== 'sin') params = params.set('promo', opts.promo);
    if (opts.search?.trim()) params = params.set('search', opts.search.trim());
    if (opts.warehouses?.length) params = params.set('warehouses', opts.warehouses.join(','));
    if (opts.channel) params = params.set('channel', opts.channel);
    return this.http.get<SellOutExplainReport>(`${this.base}/analytics/sell-out/explain`, { params });
  }

  /** BI.9 — Metas del mes vs lo real. */
  sellOutTargets(month?: string) {
    let params = new HttpParams();
    if (month) params = params.set('month', month);
    return this.http.get<SelloutTargetsReport>(`${this.base}/analytics/sell-out/targets`, { params });
  }
  /** BI.9 — Captura/edita una meta. */
  sellOutTargetUpsert(body: { scope: string; scope_key?: string; year_month: string; target_monto: number }) {
    return this.http.post<{ ok: true }>(`${this.base}/analytics/sell-out/targets`, body);
  }

  // ── RD.6 · comisiones de Ruta Directa ────────────────────────────────────────
  /** Quincenas del año, cada una con su corrida viva si la tiene. */
  /**
   * RD.22 — el tablero del año en UNA consulta sobre tablas, **sin calcular nada**. Es lo único
   * que la pantalla pide al abrir. Medido contra prod: **2.7 ms**, contra los 5,762 ms que
   * cuesta calcular una quincena. Lee valores ya congelados; no los deriva al mirarlos.
   */
  commissionBoard(anio: number) {
    return this.http.get<CommissionBoard>(`${this.base}/commissions/board`,
      { params: new HttpParams().set('anio', String(anio)) });
  }
  commissionPeriods(anio?: number) {
    let params = new HttpParams();
    if (anio) params = params.set('anio', String(anio));
    return this.http.get<CommissionPeriod[]>(`${this.base}/commissions/periods`, { params });
  }
  /** Calcula el periodo SIN persistir, para cuadrarlo antes de crear la corrida. */
  commissionPreview(periodId: string) {
    return this.http.post<CommissionRunPayload>(`${this.base}/commissions/preview`, { period_id: periodId });
  }
  /** Crea la corrida en estado borrador. `replace` sólo funciona si ya hay una en borrador. */
  commissionCompute(periodId: string, replace = false) {
    return this.http.post<CommissionRunPayload>(`${this.base}/commissions/compute`, { period_id: periodId, replace });
  }
  commissionRun(runId: string) {
    return this.http.get<CommissionRunDetail>(`${this.base}/commissions/runs/${runId}`);
  }
  /** `[RD.C2.4]` Las solicitudes de gasto de comisiones que se teclearon para pagar la catorcena. */
  commissionSolicitudesTecleadas(periodId: string) {
    return this.http.get<SolicitudTecleadaRD[]>(`${this.base}/commissions/periods/${periodId}/solicitudes-tecleadas`);
  }
  /** `[RD.C2.5]` El cotejo guardado de la catorcena (pareja de cada solicitud y explicación de cada renglón). */
  commissionCotejo(periodId: string) {
    return this.http.get<CotejoRD>(`${this.base}/commissions/periods/${periodId}/cotejo`);
  }
  /** `[RD.C2.5]` Guarda con qué tecleada se compara una solicitud de la Suite (`proof_id: null` = ninguna). */
  commissionCotejoPareja(periodId: string, body: { group_key: string; proof_id: string | null; idempotency_key: string }) {
    return this.http.post<CotejoRD>(`${this.base}/commissions/periods/${periodId}/cotejo/pairings`, body);
  }
  /** `[RD.C2.5]` Guarda por qué difiere un renglón (`reason_code: null` quita la explicación). */
  commissionCotejoExplicacion(periodId: string, body: {
    group_key: string; row_key: string; route_code: string | null; proof_id: string | null; line_no: number | null;
    suite_amount: number | null; typed_amount: number | null; reason_code: MotivoDiferenciaRD | null; note: string | null;
    idempotency_key: string;
  }) {
    return this.http.post<CotejoRD>(`${this.base}/commissions/periods/${periodId}/cotejo/explanations`, body);
  }
  /** `[RD.C2.6]` A dónde va cada solicitud de la Suite en esta catorcena (sucursal, proyecto, departamento). */
  commissionDestinos(periodId: string) {
    return this.http.get<DestinosRD>(`${this.base}/commissions/periods/${periodId}/destinos`);
  }
  /** `[RD.C2.6]` Proyectos y departamentos de Kepler de una sucursal, marcados contra la fecha de pago. */
  commissionDestinosCatalogo(periodId: string, sucursal: string) {
    const params = new HttpParams().set('sucursal', sucursal);
    return this.http.get<CatalogoDestinoRD>(`${this.base}/commissions/periods/${periodId}/destinos/catalogo`, { params });
  }
  /** `[RD.C2.6]` Decide a dónde va una solicitud desde esta catorcena. La anterior queda en el historial. */
  commissionGuardarDestino(periodId: string, body: {
    group_key: string; sucursal: string; project_code: string; department_code: string; note: string | null; idempotency_key: string;
  }) {
    return this.http.post<DestinosRD>(`${this.base}/commissions/periods/${periodId}/destinos`, body);
  }
  /** `[RD.111]` Por qué una ruta cobra lo que cobra: escalones, bonos y la venta día por día. */
  commissionDesglose(routeCode: string, periodId: string, scaleId: string | null | undefined) {
    let params = new HttpParams().set('route_code', routeCode).set('period_id', periodId);
    if (scaleId) params = params.set('scale_id', scaleId);
    return this.http.get<CommissionDesglose>(`${this.base}/commissions/desglose`, { params });
  }
  /** `[RD.111]` Los tickets de una ruta en un día, cada uno con sus renglones. */
  commissionDesgloseTickets(routeCode: string, dia: string) {
    return this.http.get<CommissionDesgloseTickets>(`${this.base}/commissions/desglose/tickets`, {
      params: new HttpParams().set('route_code', routeCode).set('dia', dia),
    });
  }
  /** `[RD.C2.7]` La revisión de Prevención de una corrida: la vigente y el historial de la catorcena. */
  commissionRevision(runId: string) {
    return this.http.get<RevisionDeCorridaRD>(`${this.base}/commissions/runs/${runId}/revision`);
  }
  /** `[RD.C2.7]` Prevención da su visto bueno o la devuelve con su motivo. Sólo agrega. */
  commissionRevisar(runId: string, body: { verdict: 'visto_bueno' | 'devuelta'; note: string | null; idempotency_key: string }) {
    return this.http.post<RevisionDeCorridaRD>(`${this.base}/commissions/runs/${runId}/revision`, body);
  }
  /** `[RD.C3.15]` Las solicitudes de gasto que generó la autorización de la corrida. */
  commissionSolicitudesGeneradas(runId: string) {
    return this.http.get<GeneracionRD>(`${this.base}/commissions/runs/${runId}/solicitudes-generadas`);
  }
  /** `[RD.C3.15]` Vuelve a pedir las que fallaron. Repetir no duplica: el vale es el mismo. */
  commissionReintentarSolicitudes(runId: string) {
    return this.http.post<GeneracionRD>(`${this.base}/commissions/runs/${runId}/solicitudes-generadas/reintentar`, {});
  }
  /** borrador → aprobado → pagado. El motor calcula; aprobar es humano. */
  commissionSetStatus(runId: string, accion: 'approve' | 'pay' | 'void') {
    return this.http.post<CommissionRunDetail>(`${this.base}/commissions/runs/${runId}/${accion}`, {});
  }
  /** RD.17 — el universo DERIVADO de rutas, con el veredicto de cada una. */
  commissionUniverse() {
    return this.http.get<CommissionUniverseRow[]>(`${this.base}/commissions/universe`);
  }

  /**
   * `[RD.84]` El padrón **editable**. ⛔ No es `commissionUniverse()`: aquél es el universo
   * DERIVADO del ERP —todas las rutas que existen, comisionen o no— y es de sólo lectura. Esto
   * devuelve las filas de `commission_route_config`, que son las únicas que se pueden cambiar.
   * Mezclarlos haría creer que una ruta `camion_sin_config` se edita desde acá, cuando lo que
   * hay que hacer con ella es **darla de alta**.
   */
  commissionPadron() {
    return this.http.get<PadronRuta[]>(`${this.base}/commissions/routes`);
  }
  /** `[DP.3.2]` Las preguntas de negocio de las que depende la nómina RD, con su estado y su dueño. */
  commissionDefiniciones() {
    return this.http.get<DefinicionVista[]>(`${this.base}/commissions/definitions`);
  }
  /** `[RD.100]` La nómina de banco vigente de cada supervisor del padrón (`null` = sin configurar). */
  commissionSupervisores() {
    return this.http.get<SupervisorNomina[]>(`${this.base}/commissions/supervisors`);
  }
  /** `[RD.100]` Fija la nómina de un supervisor desde una fecha: abre una versión nueva. */
  commissionFijarNominaSupervisor(body: { nombre: string; nomina_banco: number; valid_from: string; notes?: string | null }) {
    return this.http.post<SupervisorNomina[]>(`${this.base}/commissions/supervisors`, body);
  }
  /**
   * `[RD.86]` Las versiones del tabulador. ⛔ Hasta el 2026-10-20 **ninguna pantalla lo
   * consumía**: el endpoint existía desde `[RD.66]` y el número que decide el porcentaje de cada
   * peso sólo se podía cambiar por curl.
   */
  commissionScales() {
    return this.http.get<EscalasRD>(`${this.base}/commissions/scales`);
  }
  /** Qué pasaría con este tabulador, **antes** de guardarlo. No escribe nada. */
  commissionScaleSimular(tiers: TierRD[]) {
    return this.http.post<SimulacionEscalaRD>(`${this.base}/commissions/scales/simulate`, { tiers });
  }
  commissionScaleEstrenar(body: {
    valid_from: string; nombre?: string; share_supervisor_pct?: number; tiers: TierRD[];
    /** `[RD.103.5]` Por omisión el servidor la toma de Ruta Directa. */
    familia?: FamiliaTabulador; gate_field?: 'venta' | 'subtotal' | 'markup';
    piso_chofer_venta?: number | null;
  }) {
    return this.http.post<{
      id: string; valid_from: string; cerro_a: string | null;
      escalones: number; bonos_heredados: number;
    }>(`${this.base}/commissions/scales`, body);
  }

  /**
   * `[RD.85]` Los bonos de la escala VIGENTE. ⛔ Los criterios del objetivo mensual no se
   * administran por acá: viven en `/objective`, donde la regla de que los pesos sumen 100 %
   * ya está escrita — y escribirla dos veces es como las dos se desincronizan.
   */
  commissionBonos() {
    return this.http.get<BonoRD[]>(`${this.base}/commissions/bonuses`);
  }
  commissionBonoAlta(dto: BonoAlta) {
    return this.http.post<BonoRD>(`${this.base}/commissions/bonuses`, dto);
  }
  /** Un bono se APAGA (`activo:false`), no se borra: apagado conserva su configuración. */
  commissionBonoEditar(id: string, dto: BonoEdicion) {
    return this.http.patch<BonoRD>(`${this.base}/commissions/bonuses/${id}`, dto);
  }

  commissionPadronAlta(dto: PadronAlta) {
    return this.http.post<PadronRuta>(`${this.base}/commissions/routes`, dto);
  }
  /**
   * La **baja** es un caso de esto: `{ activo:false, activo_hasta, notes }`, las tres juntas.
   * ⚠️ Si la vigencia toca una quincena ya pagada el servidor devuelve **409** nombrando
   * cuáles y por cuánto; se repite con `confirmar: true` cuando esa corrección es la intención.
   */
  commissionPadronEditar(id: string, dto: PadronEdicion) {
    return this.http.patch<{ fila: PadronRuta; aviso: PadronAvisoPagadas | null }>(
      `${this.base}/commissions/routes/${id}`, dto);
  }
  /**
   * RD.22 — calcula esa quincena y todas las cerradas que le siguen. Es el único camino que
   * escribe. **No toca lo pagado** (lo salta con su motivo y sigue) ni lo aprobado. No aprueba.
   */
  commissionRecalculateFrom(periodId: string) {
    return this.http.post<CommissionRecalcResult>(
      `${this.base}/commissions/recalculate-from`, { period_id: periodId });
  }

  /**
   * RD.52 — el libro contra el motor, por ruta-periodo. **Lee tabla, no calcula**: el cruce lo
   * hace `analytics.v_rd_commission_contrast` y responde en milisegundos.
   */
  commissionContrast(anio: number) {
    return this.http.get<CommissionContrast>(
      `${this.base}/commissions/contrast`, { params: new HttpParams().set('anio', String(anio)) });
  }

  /** `[RD.57]` Quincenas que tienen renglones para abrir en Rentabilidad de Ruta Directa. */
  routeProfitPeriodos() {
    return this.http.get<RouteProfitPeriodo[]>(`${this.base}/route-profit/periods`);
  }

  /** `[RD.59]` La configuración del bono por objetivo: criterios, pesos y estado. */
  objetivoConfig() {
    return this.http.get<ObjetivoConfig>(`${this.base}/commissions/objective`);
  }

  /** `[RD.59]` El resultado del mes por ruta: lo medido, lo marcado y lo que nadie resolvió. */
  objetivoResultado(anio: number, mes: number) {
    return this.http.get<ObjetivoResultado>(`${this.base}/commissions/objective/result`,
      { params: new HttpParams().set('anio', String(anio)).set('mes', String(mes)) });
  }

  /** `[RD.59]` Cambiar umbral, importe, peso, comparador o encender/apagar un criterio. */
  objetivoEditarCriterio(id: string, cambios: Partial<{ umbral: number; monto: number; peso_pct: number; comparador: string; activo: boolean }>) {
    return this.http.patch<ObjetivoCriterio>(`${this.base}/commissions/objective/criteria/${id}`, cambios);
  }

  /** `[RD.59]` La marca humana del criterio que nadie puede derivar. El motivo es obligatorio. */
  objetivoMarcar(dto: { bonus_id: string; route_code: string; anio: number; mes: number; cumplido: boolean; motivo: string }) {
    return this.http.post(`${this.base}/commissions/objective/marks`, dto);
  }

  /** `[RD.60]` El gasto de la quincena, renglón por renglón. */
  routeProfitGasto(anio: number, periodNo: number) {
    return this.http.get<RouteProfitGasto>(`${this.base}/route-profit/expenses`,
      { params: new HttpParams().set('anio', String(anio)).set('period_no', String(periodNo)) });
  }

  /** `[RD.60]` La flota de Ruta Directa: lo que se sabe de cada camioneta, y lo que no. */
  routeProfitFlota() {
    return this.http.get<RouteProfitFlota>(`${this.base}/route-profit/fleet`);
  }

  /** `[RD.58]` La serie del año y la tendencia por ruta. */
  routeProfitSerie(anio?: number) {
    const params = anio ? new HttpParams().set('anio', String(anio)) : undefined;
    return this.http.get<RouteProfitSerie>(`${this.base}/route-profit/series`, params ? { params } : {});
  }

  /**
   * `[FCT.2.1]` Los viajes de entrega de Telemarketing: venta de Kepler + lo capturado del viaje en
   * Logística. Sin rango, el mes en curso (el servidor lo decide).
   */
  viajesTlmk(q: { desde?: string; hasta?: string; sucursal?: string | null }) {
    let params = new HttpParams();
    if (q.desde) params = params.set('desde', q.desde);
    if (q.hasta) params = params.set('hasta', q.hasta);
    if (q.sucursal) params = params.set('sucursal', q.sucursal);
    return this.http.get<ViajesTlmkResponse>(`${this.base}/route-profit/tlmk`, { params });
  }

  /** `[RD.57]` El tablero de una quincena. Sin `periodId` abre la última con renglones. */
  routeProfit(periodId?: string) {
    const params = periodId ? new HttpParams().set('period_id', periodId) : undefined;
    return this.http.get<RouteProfit>(`${this.base}/route-profit`, params ? { params } : {});
  }

  /**
   * RD.52 / `[RD.98]` — corre el MOTOR sobre UNA quincena con libro y guarda su resultado
   * (~12 s). La pantalla va de a una: el año entero en una sola petición (`{ anio }`) no termina
   * detrás del túnel de Cloudflare, que corta a los 100 s.
   */
  commissionContrastRunPeriod(periodId: string) {
    return this.http.post<{ period_id: string; lineas: number; duracion_ms: number }>(
      `${this.base}/commissions/contrast/run`, { period_id: periodId });
  }

  /**
   * RD.56 — **lo que faltó**: cuánto le faltó a cada ruta para el siguiente escalón o bono.
   * El tabulador es escalonado, así que quedarse corto por poco no paga «un poco menos»:
   * paga el escalón de abajo o **cero**. Lee vista — 16 ms medidos.
   */
  commissionHeadroom(anio: number) {
    return this.http.get<CommissionHeadroom>(
      `${this.base}/commissions/headroom`, { params: new HttpParams().set('anio', String(anio)) });
  }

  /** BI.4 — Serie mensual (tendencia). */
  sellOutSeries(opts: { to_month?: string; months?: number; brand_id?: string; channel?: string }) {
    let params = new HttpParams();
    if (opts.to_month) params = params.set('to_month', opts.to_month);
    if (opts.months) params = params.set('months', String(opts.months));
    if (opts.brand_id) params = params.set('brand_id', opts.brand_id);
    if (opts.channel) params = params.set('channel', opts.channel);
    return this.http.get<SelloutSeriesReport>(`${this.base}/analytics/sell-out/series`, { params });
  }

  /** BI.4 — Pareto/ABC por contribución. */
  sellOutPareto(opts: { month?: string; dim?: string; n?: number; channel?: string }) {
    let params = new HttpParams();
    if (opts.month) params = params.set('month', opts.month);
    if (opts.dim) params = params.set('dim', opts.dim);
    if (opts.n) params = params.set('n', String(opts.n));
    if (opts.channel) params = params.set('channel', opts.channel);
    return this.http.get<SelloutParetoReport>(`${this.base}/analytics/sell-out/pareto`, { params });
  }

  /** BI.6 — Radar: anomalías del sell-out (cada miembro vs su propio promedio). */
  sellOutAnomalies(opts: { month?: string; dim?: string; lookback?: number }) {
    let params = new HttpParams();
    if (opts.month) params = params.set('month', opts.month);
    if (opts.dim) params = params.set('dim', opts.dim);
    if (opts.lookback) params = params.set('lookback', String(opts.lookback));
    return this.http.get<SelloutAnomaliesReport>(`${this.base}/analytics/sell-out/anomalies`, { params });
  }

  /** BI.5 — Pregúntale al Sell-Out: pregunta en lenguaje natural, respuesta con números de la DB. */
  sellOutAsk(body: { message: string; history?: { role: 'user' | 'assistant'; content: string }[]; think?: boolean }) {
    return this.http.post<SelloutChatResult>(`${this.base}/analytics/sell-out/ask`, body);
  }

  sellOutCanales(from?: string, to?: string) {
    let params = new HttpParams();
    if (from) params = params.set('from', from);
    if (to) params = params.set('to', to);
    return this.http.get<SellOutTreeGroup[]>(`${this.base}/analytics/sell-out/canales`, { params });
  }
  /** [VSO.1] Canales de NEGOCIO del resolvedor. El front no los enumera: enumerarlos acá y en el
   *  backend fue lo que dejó `mayoreo` ($21.4M/90d) sin casilla de filtro durante semanas. */
  sellOutChannels() {
    return this.http.get<{ channels: { value: string; label: string }[]; from_db: boolean }>(
      `${this.base}/analytics/sell-out/channels`,
    );
  }
  sellOutVendors(from?: string, to?: string) {
    let params = new HttpParams();
    if (from) params = params.set('from', from);
    if (to) params = params.set('to', to);
    return this.http.get<SellOutTreeGroup[]>(`${this.base}/analytics/sell-out/vendors`, { params });
  }

  /** Descarga XLSX/PDF vía blob (respeta el interceptor de auth). */
  sellOutDownload(opts: SellOutParams, fmt: 'xlsx' | 'pdf') {
    return this.http.get(`${this.base}/analytics/sell-out.${fmt}`, {
      params: this.sellOutParams(opts),
      responseType: 'blob',
      observe: 'response',
    });
  }

  private sellOutParams(opts: SellOutParams): HttpParams {
    let params = new HttpParams()
      .set('from', opts.from)
      .set('to', opts.to);
    if (opts.brand_id) params = params.set('brand_id', opts.brand_id);
    if (opts.group_by) params = params.set('group_by', opts.group_by);
    if (opts.view && opts.view !== 'product') params = params.set('view', opts.view);
    if (opts.channels?.length) params = params.set('channels', opts.channels.join(','));
    if (opts.warehouses?.length) params = params.set('warehouses', opts.warehouses.join(','));
    if (opts.cells?.length) params = params.set('cells', opts.cells.join(','));
    if (opts.mode) params = params.set('mode', opts.mode);
    if (opts.include_zeros) params = params.set('include_zeros', 'true');
    if (opts.search?.trim()) params = params.set('search', opts.search.trim());
    if (opts.promo && opts.promo !== 'sin') params = params.set('promo', opts.promo);
    if (opts.layout === 'plaza') params = params.set('layout', 'plaza');
    // Sin esto el XLSX ignoraba la Medida: 'plaza' salía siempre en cajas y la matriz siempre cajas+monto.
    if (opts.measure) params = params.set('measure', opts.measure);
    // [MKT.61] Sin esto el archivo salía en cajas aunque la pantalla se leyera en la unidad del ERP.
    if (opts.unidad === 'base') params = params.set('unidad', 'base');
    // `[MKT.66]` Lo marcado en «Agregar al Excel». Sin nada marcado no viaja: el reporte de siempre.
    if (opts.extras?.length) params = params.set('extras', opts.extras.join(','));
    return params;
  }

  // ── Fase GX v2 — Egresos contables (motor dinámico) ──
  // ─── IG — Ingresos contables (pólizas 401, sólo CEDIS y sólo UD1301) ───
  income(p: IncomeParams) {
    return this.http.get<IncomeReportT>(`${this.base}/analytics/income`, { params: this.incomeParams(p) });
  }
  incomeTree(p: IncomeParams & { grain?: IncomeGrainT }) {
    let q = this.incomeParams(p);
    if (p.grain) q = q.set('grain', p.grain);
    return this.http.get<IncomeTreeT>(`${this.base}/analytics/income/tree`, { params: q });
  }
  /**
   * `[IG.9]` Los hijos de un nodo del arbol, al abrirlo. Sin `folio` devuelve los documentos de
   * ese canal en ese dia; con `folio`, cada deposito que se caso contra el.
   */
  incomeTreeChildren(a: {
    canal: string; plaza?: string | null; fecha?: string | null; folio?: string | null;
    from?: string; to?: string; grain?: IncomeGrainT;
  }) {
    let q = new HttpParams().set('canal', a.canal);
    if (a.plaza) q = q.set('plaza', a.plaza);
    if (a.fecha) q = q.set('fecha', a.fecha);
    if (a.folio) q = q.set('folio', a.folio);
    if (a.from) q = q.set('from', a.from);
    if (a.to) q = q.set('to', a.to);
    if (a.grain) q = q.set('grain', a.grain);
    return this.http.get<IncomeTreeChildrenT>(`${this.base}/analytics/income/tree/children`, { params: q });
  }
  /** `[IG.10]` El documento detras de un folio: encabezado, renglon y sus cobros uno por uno. */
  incomeDocumento(folio: string, fecha: string) {
    const q = new HttpParams().set('folio', folio).set('fecha', fecha);
    return this.http.get<IncomeDocumentoT>(`${this.base}/analytics/income/documento`, { params: q });
  }
  incomeSources(p: IncomeParams) {
    return this.http.get<IncomeSourcesT>(`${this.base}/analytics/income/sources`, { params: this.incomeParams(p) });
  }
  /** `[IG.6]` Conciliación vendido vs cobrado por sucursal. `grain` = dia | mes | trimestre. */
  incomeRecon(p: IncomeParams & { grain?: IncomeGrainT }) {
    let q = this.incomeParams(p);
    if (p.grain) q = q.set('grain', p.grain);
    return this.http.get<IncomeReconT>(`${this.base}/analytics/income/conciliacion`, { params: q });
  }
  /**
   * `[IG.12]` Los documentos de UNA celda de la conciliación. Se pide al abrir el renglón.
   *
   * ⚠️ Van el `from`/`to` de la pantalla: el servidor recorta el período de la celda a ese rango
   * para que el desglose sume exactamente lo que dice el renglón que se abrió.
   */
  incomeReconDetalle(a: {
    periodo: string; canal: string; plaza?: string;
    from?: string; to?: string; grain?: IncomeGrainT;
  }) {
    let q = new HttpParams().set('periodo', a.periodo).set('canal', a.canal);
    if (a.plaza) q = q.set('plaza', a.plaza);
    if (a.from) q = q.set('from', a.from);
    if (a.to) q = q.set('to', a.to);
    if (a.grain) q = q.set('grain', a.grain);
    return this.http.get<IncomeReconDetalleT>(`${this.base}/analytics/income/conciliacion/detalle`, { params: q });
  }
  private incomeParams(p: IncomeParams): HttpParams {
    let q = new HttpParams();
    if (p.from) q = q.set('from', p.from);
    if (p.to) q = q.set('to', p.to);
    if (p.group_by) q = q.set('group_by', p.group_by);
    if (p.compare) q = q.set('compare', 'true');
    if (p.canal?.length) q = q.set('canal', p.canal.join(','));
    if (p.plaza) q = q.set('plaza', p.plaza);
    if (p.concepto) q = q.set('concepto', p.concepto);
    if (p.min_importe != null) q = q.set('min_importe', String(p.min_importe));
    return q;
  }

  expenses(p: ExpensesParams) {
    return this.http.get<ExpensesReport>(`${this.base}/analytics/expenses`, { params: this.expensesParams(p) });
  }
  expensesTree(p: ExpensesParams) {
    return this.http.get<ExpensesTree>(`${this.base}/analytics/expenses/tree`, { params: this.expensesParams(p) });
  }
  expenseDocuments(p: ExpensesParams) {
    return this.http.get<ExpenseDocRow[]>(`${this.base}/analytics/expenses/documents`, { params: this.expensesParams(p) });
  }
  expensesFilters() {
    return this.http.get<ExpensesFilters>(`${this.base}/analytics/expenses/filters`);
  }
  expensesSucursales() {
    return this.http.get<{ code: string; name: string | null }[]>(`${this.base}/analytics/expenses/sucursales`);
  }
  /** GX.6 — Solicitudes de gasto (XA1501) con estado + aplicada/pendiente + KPIs. */
  expenseRequests(p: ExpenseRequestsParams) {
    let params = new HttpParams();
    if (p.from) params = params.set('from', p.from);
    if (p.to) params = params.set('to', p.to);
    if (p.sucursal?.length) params = params.set('sucursal', p.sucursal.join(','));
    if (p.estado) params = params.set('estado', p.estado);
    if (p.solicitante?.trim()) params = params.set('solicitante', p.solicitante.trim());
    if (p.aplicada != null) params = params.set('aplicada', String(p.aplicada));
    if (p.search?.trim()) params = params.set('search', p.search.trim());
    if (p.grupo?.length) params = params.set('grupo', p.grupo.join(','));
    if (p.min_importe) params = params.set('min_importe', String(p.min_importe));
    if (p.mias) params = params.set('mias', 'true');
    if (p.limit) params = params.set('limit', String(p.limit));
    return this.http.get<ExpenseRequestsReport>(`${this.base}/analytics/expenses/requests`, { params });
  }
  expenseDocument(sucursal: string, doc_tipo: string, folio: string) {
    const params = new HttpParams().set('sucursal', sucursal).set('doc_tipo', doc_tipo).set('folio', folio);
    return this.http.get<ExpenseDocumentDetail>(`${this.base}/analytics/expenses/document`, { params });
  }
  apProviders(p: { search?: string; sucursal?: string[]; limit?: number } = {}) {
    let params = new HttpParams();
    if (p.search?.trim()) params = params.set('search', p.search.trim());
    if (p.sucursal?.length) params = params.set('sucursal', p.sucursal.join(','));
    if (p.limit) params = params.set('limit', String(p.limit));
    return this.http.get<ApProvider[]>(`${this.base}/analytics/expenses/providers`, { params });
  }
  expenseFindings(p: { tipo?: string; sucursal?: string[]; limit?: number } = {}) {
    let params = new HttpParams();
    if (p.tipo) params = params.set('tipo', p.tipo);
    if (p.sucursal?.length) params = params.set('sucursal', p.sucursal.join(','));
    if (p.limit) params = params.set('limit', String(p.limit));
    return this.http.get<ExpenseFindingsReport>(`${this.base}/analytics/expenses/findings`, { params });
  }
  expenseProvider(key: string, opts: { sucursal?: string[] } = {}) {
    let params = new HttpParams().set('key', key);
    if (opts.sucursal?.length) params = params.set('sucursal', opts.sucursal.join(','));
    return this.http.get<ExpenseProvider360>(`${this.base}/analytics/expenses/provider`, { params });
  }
  private expensesParams(p: ExpensesParams): HttpParams {
    let params = new HttpParams();
    if (p.from) params = params.set('from', p.from);
    if (p.to) params = params.set('to', p.to);
    if (p.group_by) params = params.set('group_by', p.group_by);
    if (p.compare) params = params.set('compare', 'true');
    if (p.sucursal?.length) params = params.set('sucursal', p.sucursal.join(','));
    if (p.familia) params = params.set('familia', p.familia);
    if (p.doc_tipo) params = params.set('doc_tipo', p.doc_tipo);
    if (p.cuenta) params = params.set('cuenta', p.cuenta);
    if (p.cuenta_mayor) params = params.set('cuenta_mayor', p.cuenta_mayor);
    if (p.area) params = params.set('area', p.area);
    if (p.area_null) params = params.set('area_null', 'true');
    if (p.dpto) params = params.set('dpto', p.dpto);
    if (p.dpto_null) params = params.set('dpto_null', 'true');
    if (p.concepto) params = params.set('concepto', p.concepto);
    if (p.concepto_null) params = params.set('concepto_null', 'true');
    if (p.beneficiario?.trim()) params = params.set('beneficiario', p.beneficiario.trim());
    if (p.beneficiario_eq) params = params.set('beneficiario_eq', p.beneficiario_eq);
    if (p.beneficiario_null) params = params.set('beneficiario_null', 'true');
    if (p.min_importe != null) params = params.set('min_importe', String(p.min_importe));
    if (p.max_importe != null) params = params.set('max_importe', String(p.max_importe));
    return params;
  }

  // ── Fase W — Wincaja (POS Access, sucursales ciegas 30/32/50) ──
  wincajaOverview(): Observable<WincajaBranchKpi[]> {
    return this.http.get<WincajaBranchKpi[]>(`${this.base}/wincaja/overview`);
  }
  wincajaLostDemand(branch?: string, limit = 50): Observable<WincajaLostRow[]> {
    let params = new HttpParams().set('limit', String(limit));
    if (branch) params = params.set('branch', branch);
    return this.http.get<WincajaLostRow[]>(`${this.base}/wincaja/lost-demand`, { params });
  }
  wincajaCartera(branch?: string, limit = 100): Observable<WincajaCarteraRow[]> {
    let params = new HttpParams().set('limit', String(limit));
    if (branch) params = params.set('branch', branch);
    return this.http.get<WincajaCarteraRow[]>(`${this.base}/wincaja/cartera`, { params });
  }
}

// ── Fase W — Wincaja tipos ──
export interface WincajaBranchKpi {
  source_branch: string;
  branch_name: string;
  warehouse_code: string;
  status: string;
  wincaja_only: boolean;
  venta_total: number;
  unidades: number;
  inventario_valor: number;
  skus_stock: number;
  cartera: number;
  cartera_clientes: number;
  venta_perdida: number;
  faltantes: number;
}
export interface WincajaLostRow {
  sku: string;
  veces: number;
  importe_perdido: number;
  qty_faltante: number;
  in_kepler_catalog: boolean;
}
export interface WincajaCarteraRow {
  source_branch: string;
  cliente: string;
  nombre: string;
  rfc: string | null;
  vendedor: string | null;
  saldo: number;
  limite_credito: number | null;
  sobre_limite: boolean;
  bloqueado: boolean;
}

// ── Fase RS — Sell-Out ──
export interface SellOutBrandRow {
  id: string;
  nombre: string;
  code: string | null;
  products: number;
}

export type SellOutView = 'product' | 'month_columns' | 'month_summary';

export interface SellOutParams {
  brand_id?: string;
  from: string;
  to: string;
  group_by?: 'branch' | 'branch_channel';
  view?: SellOutView;
  channels?: string[];
  warehouses?: string[];
  /** RS.4 — filtro CANAL jerárquico: tokens "<canal>|<warehouse>" o "<canal>|*". */
  cells?: string[];
  /** RS.4 — modo del reporte para exportación: 'canal' | 'vendedor'. */
  mode?: 'canal' | 'vendedor';
  include_zeros?: boolean;
  search?: string;
  /** RS — filtro de promos: 'sin' (default) | 'solo' | 'todo'. */
  promo?: 'sin' | 'solo' | 'todo';
  /** RS.13 — layout de columnas: 'plaza' = formato estándar (plaza × SUCURSAL/MAYOREO/RUTAS). */
  layout?: 'plaza';
  /** RS — medida elegida en pantalla. Solo aplica al EXPORT (la matriz filtra en cliente). */
  measure?: 'cajas' | 'monto' | 'ambas';
  /** [MKT.61] Unidad elegida en pantalla (Cajas / Unidad del ERP). Solo aplica al EXPORT. */
  unidad?: 'caja' | 'base';
  /** `[MKT.66]` «Agregar al Excel»: lo que se suma al archivo (y `vecinal` también a «Por plaza» en pantalla). */
  extras?: SellOutExtra[];
}

export interface SellOutWarehouseRow {
  code: string;
  name: string;
}

/** RS.4 — nodo de árbol para los slicers CANAL y VENDEDOR. */
export interface SellOutTreeGroup {
  group: string;
  group_label: string;
  leaves: { channel?: string; code: string; name: string }[];
}

// ── Fase SAL ──
export interface SalidasParams {
  year?: number;
  from?: string;
  to?: string;
  warehouses?: string[];
  brand_id?: string;
  supplier_id?: string;
  category_id?: string; // RA-PRO.12 — categoría de compra (sourcing)
  search?: string;
}
export interface SalidasCategoryOption { id: string; code?: string | null; name: string; n_products: number; }

export interface SalidasRow {
  warehouse_code: string;
  warehouse_name: string;
  product_id: string;
  sku: string;
  nombre: string;
  uxc: number | null;
  unit_sale: string | null;
  pack_size: number | null;
  box_size: number | null;
  supplier: string | null;
  brand: string | null;
  categoria: string | null;
  rotation_tier: string | null;
  costo_civa: number | null;
  costo_caja: number | null;
  exist_paq: number;
  exist_paquete: number | null;
  exist_caja: number | null;
  costo_existencia: number;
  monthly: Record<string, { venta: number; costo: number }>;
  venta_total: number;
  costo_total: number;
  venta_paquetes: number | null;
  venta_cajas: number | null;
  dias_cobertura: number | null;
  venta_prev: number | null;
  venta_delta_pct: number | null;
}

export interface SalidasReport {
  mode: 'year' | 'range';
  year?: number;
  from?: string;
  to?: string;
  dias_periodo: number;
  has_trend: boolean;
  months: string[];
  rows: SalidasRow[];
  generated_at: string;
  freshness: Freshness;
}

// ── Fase RR — Ventas por Ruta ──
/**
 * RD.10 — una ruta en el cuadre de inventario. Las DOS columnas cierran:
 * `carga_* − (cogs_costo | venta_cliente) − inventario_* = 0`.
 */
export interface RouteInventoryRow {
  route_no: string;
  plaza: string;
  carga_desde: string | null;
  /** Ultimo dia con carga o venta. Es lo que delata a una ruta parada. */
  ultimo_movimiento: string | null;
  /**
   * Lo que se le subio al camion AYER. `null` = NO hubo embarque, que no es lo mismo que
   * haberle cargado $0: por eso no se colapsa a cero. Cargan 6 de 11 rutas por dia.
   */
  cargado_ayer_costo: number | null;
  cargado_ayer_qty: number | null;
  /** El ultimo dia que se le cargo algo. Contesta "y si no fue ayer, cuando?". */
  ultima_carga: string | null;
  /** El ultimo dia que vendio algo, y cuanto. El domingo es inhabil: "ayer" no sirve de pregunta. */
  ultima_venta: string | null;
  ultima_carga_imp: number | null;
  ultima_venta_imp: number | null;
  /** Tope de inventario del camion, en pesos al costo. NULL = sin tope declarado. */
  tope_inventario: number | null;
  /**
   * [RD.63] El tope que la operacion de ESTE camion justifica: venta diaria x lead +
   * Z(95%) x sigma x raiz(lead), al costo. NULL **con motivo** cuando no se puede
   * dimensionar (ruta parada, pocos dias): un numero ahi seria inventado.
   */
  tope_sugerido: number | null;
  tope_sugerido_motivo: string | null;
  /** Las tres piezas, para que el numero se discuta en vez de creerse. */
  venta_diaria_costo: number | null;
  sigma_diaria: number | null;
  lead_dias: number | null;
  /** Lo que el cliente pago DE VERDAD. Viaja aparte del vendido que cierra la identidad. */
  cobrado_real: number | null;
  carga_costo: number; cogs_costo: number; inventario_costo: number;
  inventario_costo_pos: number; inventario_costo_neg: number; delta_costo: number;
  carga_venta: number; venta_cliente: number; inventario_venta: number;
  inventario_venta_pos: number; inventario_venta_neg: number; delta_venta: number;
  /** Linea de CONTRASTE: el `c62` del ERP. Mide otra cosa que `cogs_costo`; no se suman. */
  cogs_erp: number | null;
  pares: number; pares_pos: number; pares_neg: number;
  pares_sin_costo: number; venta_sin_costo: number | null;
  pares_sin_precio: number; carga_sin_precio: number | null;
  /** Cobertura del contraste del ERP. Por pares da 77.7% y en dinero 31.6%: manda el dinero. */
  pares_vendidos: number; pares_sin_cogs_erp: number;
  venta_sin_cogs_erp: number | null;
  /**
   * RD.40 - hasta donde se puede creer `delta_costo` en esta ruta. `sin_medir_costo` es cuanto
   * puede mover el ARTEFACTO de medicion, en la misma moneda que el descuadre: carga que entro
   * antes de que el push trajera ventas (pide `current_date - 15 dias`) y venta que el ledger
   * descarta por caer antes de su ventana. Si tapa al descuadre, la cifra no significa nada
   * sola -- por eso la pantalla DECLARA en vez de publicar.
   */
  sin_medir_costo: number;
  carga_sin_medir: number;
  venta_sin_medir: number;
  descuadre_medible: boolean;
  sin_medir_motivo: string | null;
}

export interface RouteInventoryDetailRow {
  sku: string; unidad: string; producto: string;
  qty_carga: number; qty_venta: number; saldo: number;
  costo_unitario: number | null; precio_unitario: number | null;
  saldo_costo: number | null; saldo_venta: number | null;
  /** Por que no hay cifra, si no la hay. Ortogonal a `ya_lo_traia`: una fila puede ser las dos. */
  veredicto: 'ok' | 'sin_costo' | 'sin_precio';
  /** Vendio mas de lo que se le cargo en la ventana: mercancia previa al primer embarque. */
  ya_lo_traia: boolean;
}

/** RD.18 - un dia de la serie. Las dos valuaciones viajan juntas; la pantalla elige una. */
export interface RouteSeriesPoint {
  fecha: string;
  /** Las DOS valuaciones, cada una consistente consigo misma. La pantalla elige una. */
  cargado_costo: number; vendido_costo: number;
  cargado_venta: number; vendido_venta: number;
  /** El saldo acumulado en la MISMA moneda que las columnas de arriba. */
  saldo_costo_acum: number; saldo_venta_acum: number;
  cargado_qty: number; vendido_qty: number;
  /** Saldo del camion al cierre de ese dia. Cuando cruza a negativo, ahi empezo el rojo. */
  saldo_qty_acum: number;
  /**
   * RD.42 - el AJUSTE del conteo de ese dia, en las tres monedas. Entra al acumulado y NO a
   * "cargado": no se le subio nada al camion, se midio lo que ya traia. Viaja visible porque
   * sin el, "cargado - vendido" no da el saldo de al lado y nada lo explica.
   */
  conteo_qty: number; conteo_costo: number; conteo_venta: number;
  /**
   * RD.42 - lo que el cliente pago DE VERDAD ese dia. Es un hecho y viaja aparte: no cierra la
   * identidad, la acompana. Las columnas de arriba se valuan con el unitario resuelto para que
   * "cargado + conteo - vendido" de el saldo; mezclar las dos cosas fue el defecto.
   */
  cobrado_real: number;
}

/** RD.19 - un embarque. El documento es la unidad: se firma y se reclama por su folio. */
export interface RouteShipment {
  fecha: string; serie: string | null; folio: string;
  lineas: number; importe: number; unidades: number;
}

export interface RouteShipmentLine {
  sku: string; producto: string; unidad: string;
  qty: number; costo_unitario: number; importe: number;
  costo_mediano: number | null;
  /** El costo de esta linea salta >=2x contra el mediano del SKU: huele a cambio de peldano. */
  salto_peldano: boolean;
}

/** RD.20 - un numero rojo, con su familia y desde cuando lo es. */
/**
 * `[RD.62]` Un producto que el camión carga y no vende.
 *
 * ⭐ `cargas > 1` es la fila que más duele: se lo siguieron cargando sin que vendiera una sola.
 */
export interface RouteStaleRow {
  sku: string; producto: string; unidad: string;
  desde: string; dias: number;
  ultima_carga: string; cargas: number; cargado: number;
  /** `null` = el embarque no trajo costo. No es cero: es sin medir. */
  costo: number | null;
}

export interface RouteStaleReport {
  rows: RouteStaleRow[];
  /** Días tras los cuales no venderse deja de ser normal. Sale del dato, no del pulgar. */
  umbral_dias: number;
  /** El % de lo cargado que se vende dentro del umbral: la razón del número de arriba. */
  cobertura_pct: number;
  costo_total: number | null;
  sin_costo: number;
}

export interface RouteNegativeRow {
  sku: string; producto: string; unidad: string;
  saldo: number;
  /** `nunca_cargado` no se puede valuar: sin carga no hay costo. No es cero, es sin medir. */
  familia: 'nunca_cargado' | 'se_acabo';
  desde: string | null; dias_en_rojo: number | null;
  valor_costo: number | null;
}

/** El detalle con su TOTAL, para que la pantalla declare si el tope corto. */
export interface RouteInventoryDetail {
  rows: RouteInventoryDetailRow[];
  total: number;
  truncado: boolean;
}

// ── RD.45 — la hoja de conteo de un camion (espejo del contrato del backend) ──

/** Una ruta en el indice de conteo. `foto_fecha: null` = la camioneta no reporto. */
export interface RouteCountSheetRow {
  route_no: string;
  foto_fecha: string | null;
  renglones: number;
  importe: number | null;
  aceptada: boolean | null;
  motivo: string | null;
  ultimo_conteo: string | null;
  /** `null` = NUNCA se conto. Distinto de `0`, y la pantalla los pinta distinto. */
  dias_desde_conteo: number | null;
}

/** Un renglon de la hoja: el producto y lo que el camion dice que trae. */
export interface RouteCountSheetLine {
  sku: string;
  unidad: string;
  producto: string;
  esperado: number;
  costo_unitario: number | null;
  importe: number | null;
  /** Para SALTAR al renglon escaneandolo. No resuelve productos: ubica dentro de la hoja. */
  barcode: string | null;
}

/**
 * `[RD.48]` Un renglon del desglose de un dia.
 *
 * ⚠️ `costo`/`precio` salen del MISMO resolvedor que la serie; `costo_doc`/`venta_doc` son lo
 * que declaro el documento y viajan aparte para CONTRASTAR, nunca para sumarse con los otros.
 */
export interface RouteDayLine {
  clase: 'carga' | 'venta';
  sku: string;
  unidad: string;
  producto: string;
  qty: number;
  costo: number | null;
  precio: number | null;
  costo_doc: number | null;
  venta_doc: number | null;
}

export interface RouteDayBreakdown {
  route_no: string;
  fecha: string;
  cargado: RouteDayLine[];
  vendido: RouteDayLine[];
  carga_costo: number; carga_precio: number;
  venta_costo: number; venta_precio: number;
  /** Renglones que se muestran con el SKU pelado porque el catalogo no les da nombre. */
  sin_nombre: number;
  /** Renglones sin valuacion, que por eso NO entran en los totales. */
  sin_valuar: number;
}

export interface RouteCountSheet extends RouteCountSheetRow {
  lines: RouteCountSheetLine[];
  /** Hoy en TZ MX resuelto por el SERVIDOR: el reloj del navegador no decide la fecha del ancla. */
  hoy: string;
}

/** Un renglon que se MANDA al cerrar el conteo. `qty` es lo CONTADO, no lo esperado. */
export interface RouteCountLineInput {
  sku: string;
  unidad: string;
  qty: number;
  descripcion?: string | null;
  costo_unitario?: number | null;
  importe?: number | null;
}

export interface RouteCountInput {
  route_no: string;
  count_date: string;
  lines: RouteCountLineInput[];
  source?: 'excel' | 'manual' | 'kepler';
  declared_total?: number | null;
  note?: string | null;
  counted_by_username?: string | null;
}

export interface RouteCountResult {
  count_id: string;
  route_no: string;
  count_date: string;
  renglones: number;
  importe_sumado: number;
  importe_declarado: number | null;
  cuadra: boolean | null;
  aviso: string;
}

export interface RouteInventoryReport {
  desde: string; hasta: string;
  /** El dia que la pantalla llama "ayer", resuelto en TZ MX por el servidor, no por el navegador. */
  ayer: string;
  /** De cuantas rutas se tiene embarque de ayer. Se cuenta sobre el nulo, no sobre la suma. */
  rutas_cargaron_ayer: number;
  rutas_totales: number;
  /** RD.40 - de cuantas rutas NO se puede publicar el descuadre. Va al lado del total, no en su lugar. */
  rutas_sin_medir: number;
  /** Frescura del DATO: hasta que dia hay movimiento. */
  data_as_of: string | null;
  /** Frescura de la COPIA: cuando termino el ultimo refresco de matvistas. `poblado != fresco`. */
  copia_al: string | null;
  copia_status: 'ok' | 'error' | 'sin_medir';
  copia_edad_min: number | null;
  routes: RouteInventoryRow[];
  totales: Record<string, number>;
  /** Ternario: no cuadrar y no haber podido comprobarlo son cosas distintas. */
  cuadra: 'cierra' | 'no_cierra' | 'sin_medir';
  declara: { sin_ancla: string; costo: string; faltante: string; fuera_de_alcance: string };
}

export interface SalesByRouteParams {
  year: number;
  /** Claves compuestas `warehouse_code|route_code` (route_code de Kepler repite entre sucursales). */
  routes?: string[];
  /** Filtro por producto (SKU exacto) — re-agrega desde la tabla-hecho. */
  sku?: string;
  /** Filtro por cliente (código exacto) — re-agrega desde la tabla-hecho. */
  client?: string;
}

export interface SalesByRouteDashboardScope {
  channel?: 'rd' | 'vecinal';
  warehouse_code?: string;
  route_code?: string;
}

/**
 * `[AUD-DAT.43]` De donde salio el costo: `del_dia` estandar vigente el dia de la venta (camionetas),
 * `hoy` estandar actual (vecinal), `registrado` el que trae la venta (Wincaja), `otro` uno que el API
 * no reconoce.
 */
export type CostOrigin = 'del_dia' | 'hoy' | 'registrado' | 'otro';

export interface SalesByRouteDashboard {
  /** ⚠️ `lines` son RENGLONES, no unidades: la fuente hace `count(*)`, nunca `sum(qty)`. */
  series: Array<{ date: string; revenue: number; lines: number; tickets: number; cost: number | null }>;
  /**
   * `[AUD-DAT.21]` Desglose por ruta **del mismo rango de fechas**. Antes se derivaba del rollup
   * MENSUAL redondeando el rango a meses enteros y prorrateando por `días/30`.
   */
  by_route: Array<{
    route_code: string; route_no: string;
    warehouse_code: string; warehouse_name: string;
    revenue: number; subtotal: number; lines: number; tickets: number;
    channel: 'rd' | 'vecinal';
    cost: number | null; revenue_with_cost: number; subtotal_with_cost: number;
    /** `[AUD-DAT.43]` De donde salio el costo de esta ruta. Opcional: un API anterior no lo manda. */
    cost_origins?: CostOrigin[];
  }>;
  /**
   * El hueco del COSTO, declarado: el margen se calcula sobre `revenue_with_cost` y NUNCA sobre
   * la venta total. `margin_pct` es `null` cuando no hay costo con que calcularlo. Medido en prod
   * el 2026-09-29: el costo solo existia en el 12.4 % de la venta de ruta. `[AUD-DAT.43]` Desde el
   * 2026-12-11 la venta a bordo trae el costo estandar del dia (~80 % en 30 dias).
   */
  coverage: {
    revenue: number; revenue_with_cost: number; cost: number | null;
    subtotal_with_cost: number; includes_standard_cost: boolean;
    /** `[AUD-DAT.43]` De donde salio el costo. Opcional: un API anterior no lo manda. */
    cost_origins?: CostOrigin[];
    margin_pct: number | null; cost_coverage_pct: number;
    data_as_of: string | null;
    /** DESDE cuándo alcanza la fuente (200 días). Si el rango pide más, hay que decirlo. */
    data_from: string | null;
  };
}

/**
 * `[AUD-DAT.20]` Las dos listas pesadas, en su propia llamada porque cuestan tres ordenes de
 * magnitud mas que el resto del tablero (7 ms contra 3,941 ms medidos) y viven debajo del pliegue.
 */
export interface SalesByRouteTops {
  top_products: Array<{ sku: string; name: string; revenue: number; units: number | null; unit: string | null; share_pct: number }>;
  top_clients: Array<{ code: string; name: string; revenue: number; tickets: number }>;
  unidentified_revenue: number | null;
  /** Con que se calcularon: si Wincaja entro en el universo y por que. */
  fuente: { incluye_wincaja: boolean; wincaja_ultimo_dia: string | null; motivo: string };
}

export interface SalesByRouteOption {
  value: string;
  label: string;
  warehouse_code: string;
  warehouse_name: string;
  route_code: string;
  route_no: string;
}

export interface SalesByRouteDetail {
  route_no: string;
  route_code: string;
  warehouse_name: string;
  year: number;
  /** `lines` habilita units/lines = profundidad (cuánto se llevan de cada producto). */
  totals: { revenue: number; units: number; tickets: number; skus: number; clients: number; lines: number };
  /** RR4 — Promedios POR CLIENTE identificado (un cliente = una observación), no por ticket.
   *  El público ("Mostrador a bordo") no tiene identidad → fuera del promedio y declarado en `public_pct`. */
  per_client: {
    clients: number; revenue: number; public_revenue: number; public_pct: number;
    avg_revenue: number | null; avg_skus: number | null; avg_tickets: number | null;
    avg_lines: number | null; avg_units: number | null;
    avg_value_per_article: number | null;
    avg_unit_value: number | null;
  };
  products: { sku: string; name: string; units: number; revenue: number; share_pct: number; lines: number; units_per_line: number }[];
  daily: { date: string; revenue: number; units: number; tickets: number }[];
  clients: { code: string; name: string; revenue: number; units: number; tickets: number; is_public: boolean }[];
  tickets: { folio: string; date: string; lines: number; units: number; revenue: number }[];
  /** RR2 — Mezcla por unidad de medida en la que se vendió. `unidad: null` = SKU sin catálogo. */
  units_mix: { unidad: string | null; lines: number; units: number; revenue: number; share_pct: number }[];
  /** RR2 — `coverage_pct` = % del importe que trae costo en la fuente (el push no lo trae). */
  margin: { revenue_with_cost: number; cost: number; margin_pct: number | null; coverage_pct: number };
}

// ── RR2 — Desglose por ticket ──
export interface SalesByRouteTicketsParams {
  route: string;
  year?: number;
  from?: string;
  to?: string;
  client?: string;
  sku?: string;
  unit?: string;
  paymentMethod?: string;
  docType?: string;
  minRevenue?: number | null;
  maxRevenue?: number | null;
  q?: string;
  sort?: 'date' | 'revenue' | 'units' | 'lines' | 'margin';
  dir?: 'asc' | 'desc';
  limit?: number;
  offset?: number;
}

export interface SalesByRouteTicket {
  key: string;
  source: 'wincaja' | 'push' | 'kepler_vecinal';
  route_no: string;
  folio: string;
  date: string;
  time: string | null;
  doc_type: string | null;
  client_code: string | null;
  client_name: string | null;
  is_public: boolean;
  payment_method: string | null;
  payment_method_label: string | null;
  seller: string | null;
  lines: number;
  skus: number;
  units: number;
  revenue: number;
  cost: number | null;
  margin_pct: number | null;
}

export interface SalesByRouteTicketsPage {
  rows: SalesByRouteTicket[];
  total: number;
  limit: number;
  offset: number;
  totals: { revenue: number; units: number; tickets: number; avg_ticket: number };
  generated_at: string;
  freshness: Freshness;
}

export interface SalesByRouteTicketLine {
  sku: string;
  name: string | null;
  unidad: string | null;
  unidad_origen: string | null;
  qty: number;
  boxes: number | null;
  box_factor: number | null;
  precio_unitario: number | null;
  importe: number;
  costo: number | null;
  margin_pct: number | null;
  iva: number | null;
  ieps: number | null;
}

export interface SalesByRouteTicketDetail extends SalesByRouteTicket {
  warehouse_name: string | null;
  lines_detail: SalesByRouteTicketLine[];
}

export interface SalesByRouteCell {
  revenue: number;
  units: number;
  tickets: number;
}

export interface SalesByRouteRow {
  warehouse_code: string;
  warehouse_name: string;
  route_code: string;
  route_no: string;
  label: string;
  /** `[VEC.41]`/`[MKT.29]` Chofer de hoy (comisión de RD; si no, la asignación de la Suite; si no, la persona que Kepler pone en una vecinal). `null` = nadie lo sabe. */
  driver_name?: string | null;
  driver_source?: 'comision' | 'asignacion' | 'kepler' | null;
  monthly: Record<string, SalesByRouteCell>;
  revenue_total: number;
  units_total: number;
  tickets_total: number;
  share_pct: number;
}

export interface SalesByRouteReport {
  year: number;
  months: string[];
  rows: SalesByRouteRow[];
  totals: SalesByRouteCell;
  monthly_totals: Record<string, SalesByRouteCell>;
  generated_at: string;
  freshness: Freshness;
}

// ── RR-PROMO — Evaluador de mecánicas de incentivo por enunciado (agente AI) ──
export type PromoMetric = 'clientes_distintos' | 'piezas' | 'tickets' | 'monto';
export interface RoutePromoBody { enunciado?: string; sku?: string; year?: number; from?: string; to?: string; rule?: Partial<PromoRule>; /** Pide el desglose cliente×producto (cuesta ~9 s: sólo al abrirlo). */ detalle?: boolean; }
export type PromoCanal = 'ruta' | 'vecinal' | 'mayoreo' | 'mostrador';
export interface PromoRule {
  canal: 'ruta' | 'todos';
  /** Alcance de la mercancía: un SKU o toda una marca/proveedor. */
  alcance?: 'sku' | 'marca';
  marca_texto?: string | null;
  /** Canales cuyos vendedores participan. */
  canales?: PromoCanal[];
  /** Umbral en pesos por cliente ("al que se le venda $500"). 0 = sin umbral de dinero. */
  min_importe?: number;
  sku: string | null;
  producto_texto: string | null;
  metric: PromoMetric;
  rate: number;
  min_qty: number;
  descripcion: string;
  supuestos: string;
  date_from?: string | null;   // vigencia detectada por el AI (auto-inteligente)
  date_to?: string | null;
  periodo_texto?: string | null;
}
export interface PromoRouteRow { canal: PromoCanal; vendedor: string; vendedor_nombre: string | null; source_branch: string; sucursal_nombre: string | null; warehouse_code: string; warehouse_name: string; route_no: string; label: string; clientes: number; clientes_indeterminados: number; unidades: number; unidades_sin_resolver: number; importe: number; base: number; payout: number; }
/** Qué se le vendió a un cliente, por producto, con su unidad declarada. */
export interface PromoClientItem { sku: string; nombre: string; unidades: number; unidad: string | null; unidades_sin_resolver: number; importe: number; }
export interface PromoClientRow {
  canal: PromoCanal; vendedor: string;
  warehouse_name: string; route_no: string; route_label: string;
  cliente: string; nombre: string;
  /** El código se repite entre sucursales: el nombre puede ser de otro cliente. */
  nombre_ambiguo: boolean;
  unidades: number; importe: number; tickets: number;
  califica: boolean;
  items: PromoClientItem[];
}
/** Estado de la unidad de medida del cálculo — se muestra siempre, salga limpia o no. */
export interface PromoUnitInfo {
  unit_base: string | null;
  is_weight: boolean;
  sin_escalera: boolean;
  lineas_sin_resolver: number;
  unidades_sin_resolver: number;
  importe_sin_resolver: number;
  confiable: boolean;
  /** ¿Se puede sumar la cantidad entre productos? Con marca casi nunca (PAQ + PZA). */
  unidades_sumables: boolean;
  nota: string;
}
export interface RoutePromoResult {
  enunciado: string;
  rule: PromoRule;
  product: { sku: string; nombre: string } | null;
  candidates?: { sku: string; nombre: string }[];
  period: { from: string; to: string; label: string };
  metric_label: string;
  base_label: string;
  unit: PromoUnitInfo;
  rows: PromoRouteRow[];
  clientes_detalle: PromoClientRow[];
  total_base: number;
  total_payout: number;
  total_clientes: number;
  total_clientes_indeterminados: number;
  total_unidades: number;
  total_importe: number;
  note: string;
  generated_at: string;
  freshness: Freshness;
}

// ── RR — Conciliación de cierre de ruta ──
export interface RouteClosureIncidencia {
  route_no: number;
  date: string;
  real_revenue: number;
  corte: number;
  diff: number;
  diff_pct: number | null;
  tickets: number;
  status: 'cierre_faltante' | 'descuadre' | 'cierre_sin_venta';
}
export interface RouteClosureReconciliation {
  period: { from: string; to: string };
  summary: {
    routes: number;
    real_total: number;
    corte_total: number;
    cierre_faltante: number;
    descuadre: number;
    cierre_sin_venta: number;
    ok: number;
  };
  incidencias: RouteClosureIncidencia[];
}

// ── `[VEC.10]` — La vecinal contra el dinero que se contó en SU caja ──
export type VecinalVeredicto =
  | 'cuadra' | 'faltante' | 'sobrante' | 'contado_en_cero'
  | 'vecinal_excede_arqueo' | 'sin_arqueo' | 'arqueo_abierto' | 'dia_en_curso';

export interface VecinalConciliacionFila {
  warehouse_code: string;
  warehouse_name: string;
  caja: number;
  date: string;
  rutas: string[];
  /** ⛔ Lo vecinal de TODA la caja, sumando las rutas que la comparten. NO es de una ruta. */
  vecinal: number;
  tickets: number;
  /**
   * `[VEC.12.1]` Lo que vendió la ruta por la que se preguntó, en esta caja y este día.
   * `null` = no se pidió por ruta. Nunca 0 por ausencia: un 0 diría «no vendió».
   */
  vecinal_ruta: number | null;
  /** NULL = no hay arqueo. Nunca 0: la ausencia no se dibuja como cero. */
  arqueo_venta: number | null;
  otros_en_la_caja: number | null;
  /** 100 = la caja es sólo de la vecinal → el descuadre ES de ella. */
  vecinal_pct: number | null;
  efectivo_esperado: number | null;
  efectivo_contado: number | null;
  efectivo_diff: number | null;
  veredicto: VecinalVeredicto;
}

/** Lleva código de ruta vecinal y NO es venta de la caja. Se declara, NO se suma. */
export interface VecinalNoSuma {
  refactura: number;
  refactura_docs: number;
  telemarketing: number;
  telemarketing_docs: number;
}

/**
 * `[VEC.11]` El puente Kepler ↔ Suite: la aritmética que une lo que publica esta pantalla con lo
 * que publica el sell-out. Todos los sumandos salen de la vista de LÍNEAS y `sellout` se MIDE en
 * la matvista — mezclar granos fue lo que impidió que cerrara en la primera versión.
 */
export interface VecinalPuente {
  /** Lo que publica esta pantalla: `U-D-10` al grano de documento. */
  pagina: number;
  pagina_docs: number;
  /** Δ cabecera ↔ línea del mismo `U-D-10` (el descuento se prorratea por renglón). */
  prorrateo: number;
  /** `U-D-8`: venta REAL de otro canal, que no pasa por la caja de la vecinal. */
  telemarketing: number;
  telemarketing_docs: number;
  /** `U-D-12`: re-emite el mismo ticket. NO es venta. */
  espejo: number;
  espejo_docs: number;
  kepler_total: number;
  /** Lo que la matvista nocturna todavía no tiene. No es descuadre. */
  por_refrescar: number;
  sellout: number;
  sellout_hasta: string | null;
  /** Lo que no cierra. Se declara; nunca se absorbe en otro renglón. */
  residuo: number;
  /**
   * `[VEC.14]` El eje del IMPUESTO. Todo lo de arriba está en BRUTO (el precio del renglón de
   * Kepler ya trae impuestos). El negocio cuenta en neto. Tasas arbitradas por el dinero:
   * IVA 16% (`c14`), IEPS 8% (`c15`). Netear sólo por IVA deja el IEPS adentro.
   */
  iva: number;
  ieps: number;
  neto: number;
}

export interface VecinalConciliacion {
  period: { from: string; to: string };
  summary: {
    dia_caja: number;
    vecinal_total: number;
    arqueo_total: number;
    con_arqueo: number;
    cobertura_pct: number;
    por_veredicto: Record<string, number>;
    efectivo_diff: number;
    /** DOS frescuras: la venta va en vivo, el arqueo lo cierra la sucursal horas después. */
    venta_hasta: string | null;
    arqueo_hasta: string | null;
  };
  no_suma: VecinalNoSuma;
  puente: VecinalPuente;
  filas: VecinalConciliacionFila[];
}

// ── `[VEC.21]` La venta a CRÉDITO de la ruta y el dinero que la saldó ──
/**
 * Un abono aplicado a la factura. ⚠️ `medio`/`cuenta` en `null` NO quiere decir «efectivo»:
 * quiere decir que el cobro no se pudo resolver contra tesorería, y se declara.
 */
export interface RouteCreditAbono {
  folio: string;
  monto: number;
  tipo: string;
  medio: string | null;
  cuenta: string | null;
  fecha: string | null;
}

/** CUATRO estados. `sin_vencimiento` no es `vigente`: es que no hay con qué juzgarlo. */
export type RouteCreditCobranza = 'cobrada' | 'vigente' | 'vencida' | 'sin_vencimiento';

export interface RouteCreditSaleRow {
  warehouse_code: string;
  warehouse_name: string;
  route_no: string;
  route_name: string | null;
  folio: string;
  fecha: string;
  vence: string | null;
  cliente_code: string | null;
  importe: number;
  neto: number;
  cobrado: number;
  saldo: number;
  cobranza: RouteCreditCobranza;
  /** `null` sin vencimiento. Nunca 0: un 0 diría «vence hoy». */
  dias_vencida: number | null;
  abonos: RouteCreditAbono[];
}

export interface RouteCreditSales {
  period: { from: string; to: string };
  summary: {
    facturas: number;
    facturado: number;
    neto: number;
    cobrado: number;
    saldo: number;
    vencido: number;
    facturas_vencidas: number;
    por_estado: Record<string, number>;
    /** Cobertura de la liga con tesorería: «0 con cuenta» y «sin abonos» no se leen igual. */
    abonos: number;
    abonos_con_cuenta: number;
  };
  filas: RouteCreditSaleRow[];
}

// ── Fase T — Traspasos (no es venta) ──
export interface TransfersParams {
  year: number;
  warehouses?: string[];
}

export interface TransfersCell {
  value: number;
  units: number;
  docs: number;
}

export interface TransfersRow {
  warehouse_code: string;
  warehouse_name: string;
  kind: string;
  kind_label: string;
  dest_label: string;
  monthly: Record<string, TransfersCell>;
  value_total: number;
  units_total: number;
  docs_total: number;
  share_pct: number;
}

export interface TransfersReport {
  year: number;
  months: string[];
  rows: TransfersRow[];
  totals: TransfersCell;
  monthly_totals: Record<string, TransfersCell>;
  by_kind: { kind: string; kind_label: string; value: number; share_pct: number }[];
  generated_at: string;
  freshness: Freshness;
}

export interface SellOutColumn {
  key: string;
  branch_code: string;
  branch_name: string;
  channel?: string;
  channel_label?: string;
  /** RS.5 — fuente separada: 'kepler' | 'wincaja'. */
  source?: 'kepler' | 'wincaja';
  source_label?: string;
  /** Vista month_columns: mes ISO 'YYYY-MM' de la columna. */
  month?: string;
}

/** `[MKT.66]` Lo que se puede sumar al sell-out desde «Agregar al Excel». */
export type SellOutExtra = 'vecinal' | 'vendedores' | 'promociones' | 'clientes' | 'perdidos' | 'neto';

export interface SellOutCell {
  cajas: number;
  monto: number;
  /**
   * [SO.U] La cantidad en la UNIDAD BASE del ERP, sin convertir (`sales_daily.units`: en Kepler su
   * `c9`, en Wincaja su unidad de venta). El rótulo va en `SellOutRow.base_label`.
   *
   * ⛔ Sólo tiene sentido en CELDAS y en el total de la FILA. Los totales de columna y el gran
   * total llegan en **0 a propósito**: suman productos distintos y ahí no hay una sola unidad que
   * nombrar — en modo unidad base la pantalla los deja en cajas y los rotula.
   */
  units: number;
  /** [SO.U] Rótulo de la unidad de ESTA celda (`PZA`, `PAQ`, `KG`, `500`…). La unidad es de la
   *  celda, no de la fila: la columna es una sucursal y una sucursal corre UN ERP. Medido en prod
   *  (ago-2026): el 49% de los renglones y el **70% del dinero** mezclan dos unidades entre
   *  columnas, casi siempre `PAQ / PZA` (Kepler base vs Wincaja unidad de venta, ADR-055). */
  unit?: string | null;
  /** `[MKT.65]` La celda junta renglones en unidades distintas: su `units` no se publica. */
  unit_mixta?: boolean;
}

export interface SellOutRow {
  product_id: string;
  sku: string;
  nombre: string;
  /**
   * [UXC.1] Piezas por caja del resolvedor CANÓNICO, no de `catalog.products.factor_sale`.
   * `null` = no se puede afirmar, y `uxc_veredicto` dice por qué — nunca dibujar un 1.
   */
  uxc: number | null;
  /** [UXC.1] `consenso` · `difiere_entre_plazas` (488 productos) · `sin_testigo` (2,197). */
  uxc_veredicto?: 'consenso' | 'difiere_entre_plazas' | 'sin_testigo' | null;
  /** [UXC.1] Rango observado cuando las plazas discrepan, p.ej. `1–20`. */
  uxc_rango?: string | null;
  unit_kind?: 'piece' | 'weight';
  /** [SO.U] Rótulo de la unidad base de los `units` de esta fila (`PZA`, `KG`, `PAQ`…), del
   *  resolvedor `analytics.v_unit_truth`. `null` = nadie lo declara **o** las columnas no coinciden. */
  base_label?: string | null;
  /** [SO.U] `true` = las columnas de la fila NO están en la misma unidad base (mezcla Kepler con
   *  Wincaja, ADR-055) → el total de la fila no se publica en unidad base. */
  base_label_mixto?: boolean;
  cells: Record<string, SellOutCell>;
  total: SellOutCell;
}

export interface SellOutReport {
  brand: { id: string | null; nombre: string; code: string | null };
  period: { from: string; to: string };
  group_by: 'branch' | 'branch_channel';
  view: SellOutView;
  row_dim: 'brand' | 'product' | 'month';
  columns: SellOutColumn[];
  rows: SellOutRow[];
  column_totals: Record<string, SellOutCell>;
  grand_total: SellOutCell;
  /** [VP.0.6] `measured: false` = este eje no se midió (no que no falte nada). Ver el backend. */
  coverage: { branches_with_data: string[]; branches_missing: string[]; branches_out_of_scope?: string[]; note: string; measured: boolean };
  /**
   * [VP.0.3] Edad del DATO (las matviews que arman el reporte), no de la consulta. `generated_at`
   * dice cuándo respondió el servidor — sobre matviews de hace seis días responde igual de rápido.
   */
  freshness: Freshness;
  /**
   * [U.7] Venta cuya cantidad NO se pudo expresar en cajas (fila sin método de conversión en
   * `analytics.v_unit_truth`): el `monto` SÍ cuenta en el total, pero las `cajas` de esas filas van
   * en 0. Se DECLARA (ADR-056/057), no se dibuja como cero mudo. Opcional: un backend previo a U.7
   * responde sin el campo. `monto > 0` → la columna Cajas está incompleta por ese monto.
   */
  sin_metodo?: { skus: number; unidades: number; monto: number };
  generated_at: string;
}

// ─── BI.3 "Explica el cambio" ───
export type SellOutExplainDim = 'brand' | 'branch' | 'channel';
export type SellOutExplainCompare = 'prev' | 'yoy';
export interface SellOutExplainParams {
  from: string;
  to: string;
  dim: SellOutExplainDim;
  compare: SellOutExplainCompare;
  brand_id?: string;
  measure?: 'monto' | 'neto';
  promo?: 'sin' | 'solo' | 'todo';
  search?: string;
  warehouses?: string[];
  channel?: string;
}
export interface SellOutMover {
  key: string;
  label: string;
  code: string | null;
  prev: number;
  curr: number;
  delta: number;
  delta_pct: number | null;
  kind: 'nuevo' | 'perdido' | 'crecio' | 'cayo' | 'igual';
}
export interface SellOutExplainReport {
  dimension: SellOutExplainDim;
  compare: SellOutExplainCompare;
  measure: 'monto' | 'monto_neto';
  period: { from: string; to: string };
  mirror: { from: string; to: string };
  total: { curr: number; prev: number; delta: number; delta_pct: number | null };
  movers: SellOutMover[];
  otros: { count: number; delta: number };
  narrative: string;
  freshness: Freshness;
  generated_at: string;
}

// ─── BI.9 objetivos ───
export interface SelloutTargetRow { scope: 'total' | 'branch' | 'channel' | 'route'; scope_key: string; label: string; target: number; actual: number; pct: number | null; }
export interface SelloutTargetsReport { month: string; total: SelloutTargetRow; branches: SelloutTargetRow[]; channels: SelloutTargetRow[]; routes: SelloutTargetRow[]; generated_at: string; freshness: Freshness; }

// ─── BI.4 gráficas ───
export interface SelloutSeriesPoint { month: string; monto: number; }
export interface SelloutSeriesReport { months: SelloutSeriesPoint[]; brand_id: string | null; generated_at: string; freshness: Freshness; }
export interface SelloutParetoRow { key: string; label: string; monto: number; share: number; cum_share: number; abc: 'A' | 'B' | 'C'; }
export interface SelloutParetoReport { month: string; dim: SellOutExplainDim; total: number; rows: SelloutParetoRow[]; generated_at: string; freshness: Freshness; }

// ─── BI.6 "Radar" ───
export interface SelloutAnomaly {
  key: string;
  label: string;
  current: number;
  baseline: number;
  deviation: number;
  deviation_pct: number | null;
  kind: 'caida' | 'pico' | 'perdido' | 'nuevo';
  reason: string;
}
export interface SelloutAnomaliesReport {
  month: string;
  baseline_months: string[];
  dim: SellOutExplainDim;
  anomalies: SelloutAnomaly[];
  generated_at: string;
  freshness: Freshness;
}

// ─── BI.5 "Pregúntale al Sell-Out" ───
export interface SelloutChatBlock {
  tool: string;
  input: any;
  result: any;
}
export interface SelloutChatResult {
  narrative: string;
  blocks: SelloutChatBlock[];
  suggestions: string[];
  source: 'llm' | 'no_api_key' | 'error';
  model?: string;
  tokens?: { in: number; out: number };
}

export interface InventoryHealthRow {
  warehouse_code: string;
  sku: string;
  product_name: string;
  brand_name: string | null;
  on_hand: number;
  avg_daily_units: number;
  days_cover: number | null;
  status: string;
}
export interface InventoryHealthResponse {
  summary: { status: string; n: number }[];
  items: InventoryHealthRow[];
}
export interface ErpCustomerRow {
  erp_code: string;
  name: string;
  rfc: string | null;
  city: string | null;
  last_purchase: string | null;
  /** null = sin dato: su venta está sumada con la de otra clave y no se reparte. */
  rev_180d: number | null;
  products: number | null;
}
export interface ErpCustomerProduct {
  sku: string;
  product_name: string;
  units_90d: number;
  revenue_90d: number;
  units_180d: number;
  revenue_180d: number;
  last_purchase_date: string | null;
}
/** `[MKT.7]` Regla de promoción vigente en Kepler (`v_erp_discount_rules`, todas las tiendas). */
export interface ErpPromoRow {
  sku: string;
  product_name: string;
  promo_type: string;
  /** Presentación a la que aplica (PAQ, CJA, PZA…): el umbral se cuenta en ella. */
  unit: string | null;
  threshold: number | null;
  /** false en los mecanismos por MONTO: su unidad no tiene testigo. */
  threshold_verified: boolean;
  /** pct = % de descuento · free_qty = cantidad regalada. */
  benefit_kind: 'pct' | 'free_qty';
  benefit: number | null;
  free_product_name: string | null;
  free_unit: string | null;
  valid_from: string | null;
  valid_to: string | null;
  /** Nombre de la tienda (el campo conserva su nombre histórico). */
  warehouse_code: string | null;
}

export interface DeadStockItem {
  warehouse_code: string;
  warehouse_name: string;
  sku: string;
  product_name: string;
  brand_name: string | null;
  rotation_tier: string | null;
  unit_sale: string | null;
  quantity: number;
  /** [KE.3] Costo ARBITRADO (analytics.v_erp_unit_cost): testigo del MISMO ERP y almacén. */
  costo_unitario: number | null;
  /** De dónde salió ese costo: kepler_kdik · wincaja_costo_promedio · catalogo_* · sin_costo. */
  costo_source: string | null;
  /** NULL cuando no hay costo — nunca 0, que se leería como "no vale nada". */
  capital_parado: number | null;
}

export interface DeadStockReport {
  warehouse_id: string | null;
  total_skus: number;
  total_capital_parado: number;
  /** [KE.3] Con qué se valuó y sobre cuánto — un total sobre el 60% de los SKUs no se
   *  puede leer igual que uno sobre el 100% (ADR-056). */
  costo?: {
    resolver: string;
    skus: number;
    con_testigo_erp: number;
    sin_costo: number;
    cobertura_pct: number | null;
  };
  by_warehouse: { warehouse_code: string; warehouse_name: string; skus: number; skus_con_testigo?: number; skus_sin_costo?: number; capital_parado: number | string }[];
  items: DeadStockItem[];
}

/** `[ICR.Z1.29]` El capitán de un folio. */
export interface CapitanDelFolio {
  captain_user_id: string | null;
  username: string | null;
  nombre: string | null;
}

export interface InventoryCount {
  id: string;
  folio: string;
  warehouse_id: string;
  warehouse_code?: string;
  warehouse_name?: string;
  type: 'full' | 'cycle';
  /**
   * ⚠️ `open` y `ready_to_reconcile` están en el CHECK de la tabla pero **ningún escritor
   * del backend los produce** (medido 2026-10-06, `commercial_inv_counts_status_valid` vs
   * los `insert`/`update` de `inventory-count.service.ts`): la máquina real es
   * `counting → review → reconciled | cancelled`. Se conservan en el tipo —y su etiqueta en
   * pantalla— porque el CHECK los admite y un folio viejo podría traerlos; lo que no se
   * hace es prometerlos como parte del flujo.
   */
  status: 'open' | 'counting' | 'review' | 'ready_to_reconcile' | 'reconciled' | 'cancelled';
  /** `[ICR.13+13.O6.C3]` `trece_mas_trece` o `dos_vueltas`. Ausente en un deploy viejo: se lee como dos vueltas. */
  method?: string;
  /** `[ICR.8E.33]` De un folio cerrado con lista de Prevención: si le falta, si terminó o si se atrasó. */
  etapa_cierre?: 'parcial' | 'finalizado' | 'vencido' | null;
  freeze_movements?: boolean;
  blind_double_count?: boolean;
  started_at?: string;
  closed_at?: string;
  created_at?: string;
  /** `[IC.13]` Última vez que el folio cambió de estado o fase (acción del supervisor). */
  updated_at?: string;
  /** `[IC.13]` SKUs del snapshot de apertura. */
  items_total?: number;
  /** `[IC.13]` SKUs con **primer** conteo registrado. ⛔ En un folio de doble conteo ciego
   * esto NO es el avance: es la mitad del trabajo. Para el avance se usa `items_counted_2`
   * junto con éste — ver `[ICR.M23]`. */
  items_counted?: number;
  /**
   * `[ICR.M23]` SKUs con **segundo** conteo registrado. Sólo tiene sentido cuando
   * `blind_double_count` es verdadero; en un folio de una sola vuelta llega en 0.
   */
  items_counted_2?: number;
  /** `[ICR.M23]` En qué vuelta va el folio (1 o 2). */
  current_pass?: number;
  /**
   * `[IC.13]` Último escaneo REAL del folio. **NULL = nadie contó nunca** — no se rellena
   * con `started_at`, que daría una "última actividad" inventada.
   */
  last_count_at?: string | null;
  /** `[ICR.Z.PRUEBA]` Folio de prueba por anaqueles: se etiqueta PRUEBA y no va a Kepler. */
  es_prueba?: boolean;
}

/**
 * `[IC.27]` Una persona que se puede sumar al equipo de un conteo. Para `counter` la lista es
 * UNIVERSAL (todos los activos internos, promotoras incluidas): la llave para contar la da la
 * asignación, no el rol. Los tres campos de abajo son lo que la pantalla necesita para elegir
 * con criterio y no sólo un nombre suelto.
 */
export interface AssignableUser {
  id: string;
  username: string;
  nombre: string | null;
  role_name: string;
  /** Sucursal de la persona, o `null` si es de oficina (las 90 promotoras no tienen). */
  warehouse_code?: string | null;
  /** ¿Trae la clave `CONTAR` por su rol? Informativo: sin ella igual puede contar si se le asigna. */
  puede_contar?: boolean;
  /** Folio ABIERTO donde ya está asignada como contadora, si lo hay. */
  folio_vivo?: string | null;
}

export interface InventoryCatalogRow {
  product_id: string | null;
  sku: string | null;
  barcode: string | null;
  product_name: string | null;
  location: string | null;
}

export interface InventoryAssignment {
  user_id: string;
  /** `recounter` = recontador de fuera de un 13+13 (`[ICR.13+13.O6.C3]`). */
  assignment_role: 'counter' | 'supervisor' | 'recounter';
  username: string | null;
  nombre: string | null;
  /** `[ICR.PB.2]` Tipos de ubicación reservados a este contador (`bodega`…). null = sin reserva o sin la migración. */
  reserved_classes?: string[] | null;
  /** `[ICR.PB.8]` Los pasillos («TA») que este contador recibe primero. null = sin equipo o sin la migración. */
  assigned_aisles?: string[] | null;
}

export interface InventoryCounterProgress {
  folio: string;
  status: string;
  current_pass: number;
  total: number;
  counted: number;
  remaining: number;
  mine: number;
}

export interface InventoryCountSession {
  id: string;
  user_id: string;
  username: string | null;
  /** `[ICR.UI.17]` El nombre de la persona (`identity.users.nombre`). Ausente en un deploy viejo. */
  nombre?: string | null;
  pass: number;
  started_at: string;
  finished_at: string | null;
  status: 'active' | 'finished';
  items_counted: number;
  units_counted: number;
  interruptions: number;
  interrupt_seconds: number;
}

/** `[IC.F24]` Una unidad en que se puede contar un producto, con su factor contra la nativa. */
export interface UnidadDeConteo {
  unit: string;
  /**
   * ⛔ `[ICR.M55]` Unidades NATIVAS por cada una de ésta. La nativa vale 1, y **`null` es
   * QUE NO SE SABE** — no 1. Medido: de 42 códigos de CAJA del folio vivo, sólo 3 traen factor.
   */
  factor: number | null;
  /** `[ICR.M56]` De donde salio ese factor: nativa (=1) · codigo · erp · catalogo · null (no se sabe). */
  factor_origen?: 'nativa' | 'codigo' | 'erp' | 'catalogo' | null;
  /** `true` si es la del código que viene con el SKU: la unidad del teórico. */
  es_nativa: boolean;
}

export interface ResolvedProduct {
  product_id: string;
  sku: string | null;
  product_name: string | null;
  brand_name: string | null;
  location: string | null;
  unit_sale: string | null;
  /**
   * `[IC.F24]` La unidad del código que viene con el SKU — la misma en que está el teórico.
   * `null` cuando el producto no tiene código primario (15 % de los artículos): entonces la
   * pantalla lo DECLARA en vez de suponer una.
   */
  unit_default?: string | null;
  /** Todas las unidades en que ese SKU tiene código de barras. */
  units_available?: UnidadDeConteo[];
}

export interface InventoryCountResult {
  ok: boolean;
  item_id: string;
  slot: string;
  product_id: string;
  sku: string | null;
  product_name: string | null;
  location: string | null;
  quantity: number;
  /**
   * ⭐⭐ `[ICR.M13]` Lo que sigue **ya lo devolvía el servidor** y el contrato no lo declaraba, así
   * que TypeScript lo hacía invisible y la pantalla lo tiraba. Medido el 2026-11-30: `submitCount`
   * devuelve ~20 campos y acá había **8**. Entre los perdidos estaba el aviso que Edgar pidió el
   * 2026-11-27 (*«podemos dar un aviso: contado en otro rack, ¿estás seguro de agregar?, pero no
   * negarlo, sólo advertirlo»*) — construido en el servidor y descartado en la frontera.
   */
  capture_mode?: 'first' | 'correction' | 'added';
  /**
   * Quién más contó este producto en ESTE folio y en qué rack. Vacío si nadie.
   * ⛔ **Sin la cantidad, a propósito**: el conteo es ciego y ver el número del otro lo anularía.
   */
  other_captures?: {
    aisle_id: string | null;
    aisle_code: string | null;
    counted_by: string | null;
    counted_by_name: string | null;
    counted_at: string | null;
  }[];
  /** Lo que yo mismo tenía capturado antes en este rack, cuando esto es una corrección. */
  previous_own_qty?: number | null;
  /** El rack donde quedó registrada la captura. */
  aisle_code?: string | null;
  /** La unidad en que se escaneó (pieza, caja, paquete) y su factor. */
  scanned_unit?: string | null;
  units_available?: UnidadDeConteo[];
}

/** `[ICR.M8]` Un rack tal como la cola se lo entrega a la persona. */
export interface RackDeLaCola {
  /** `null` = el montón «sin rack»: lo que no tiene ubicación también se cuenta. */
  aisle_id: string | null;
  code: string;
  name: string | null;
  /** La vuelta DE ESTE RACK. Se manda como `capture_pass` al capturar. */
  pass: number;
  walk_sequence: number | null;
  taken_at: string | null;
  /** Qué productos ya se contaron acá en esta vuelta — sin cantidades: el conteo es ciego. */
  ya_contado?: { product_id: string | null; product_sku: string | null; name: string | null }[];
  /**
   * ⭐ `[ICR.Z1.3]` Los niveles del rack (del mapa) y el estado de cada uno en esta vuelta. Vacío o
   * ausente = el rack no tiene niveles en el mapa (o es el montón): no se pregunta nivel.
   */
  niveles?: { bin_id: string; code: string; nivel: number | null; estado: 'contado' | 'vacio' | 'pendiente' }[];
  /** ⭐ `[ICR.Z1.16]` El anaquel se partió para dar ayuda: mis niveles y quién más cuenta aquí. */
  reparto?: RepartoDeLaCola;
}

/** `[ICR.Z0.8]` `GET counts/:id/map`: el mapa que deja el conteo. Sin cantidades. */
export interface MapaDelConteo {
  folio: string;
  status: string;
  puede_escribir: boolean;
  motivo: string | null;
  agregar: { product_id: string; sku: string | null; nombre: string | null; bin_id: string; bin_code: string; aisle_id: string; rack_code: string; papel: string; presentacion: number; presentacion_rotulo: string | null }[];
  ya_estaban: number;
  no_agregables: { product_id: string; sku: string | null; nombre: string | null; bin_id: string; bin_code: string; motivo: string; unidad?: string | null }[];
  quitar: { aisle_id: string; rack_code: string; asignaciones: { assignment_id: string; product_id: string; sku: string | null; nombre: string | null; bin_id: string; bin_code: string; papel: string; presentacion: number; medido: 'nivel' | 'rack' }[] }[];
  agregadas_por_este_folio: number;
  quitadas_por_este_folio: number;
}

export interface TomarSiguienteRackRespuesta {
  /** `[ICR.Z1.16]` `ayuda` = te tocaron niveles de un anaquel tomado · `recontador` = no había qué repartir. */
  /** `[ICR.PB.4]` `preconteo` = el folio está en preconteo de bodega y quien pide no tiene reserva: cuenta tras el corte. */
  estado: 'asignado' | 'ya_era_tuyo' | 'sin_libres' | 'terminado' | 'ayuda' | 'recontador' | 'pausado' | 'preconteo';
  /** `[ICR.13+13.O6.C3]` Sólo en `pausado` (alto temprano de un 13+13): hasta cuándo no se reparten anaqueles. */
  pausa?: { hasta: string; motivo: string | null };
  /** `[ICR.Z1.16]` Sólo en `ayuda`. */
  ayuda?: AyudaDeLaCola;
  rack: RackDeLaCola | null;
  libres: number;
  puedes_unirte: { aisle_id: string | null; code: string; holder: string | null; desde: string | null }[];
  motivo?: string;
}

export interface CerrarRackRespuesta {
  ok: true;
  cerrado: {
    aisle_id: string | null;
    pass: number;
    /**
     * ⭐ `[ICR.M20]` Productos que el catálogo ubica en ese rack y que **no** contaste en esta
     * vuelta. `null` = no se puede saber (montón «sin rack» o rack sin catálogo) y entonces la
     * pantalla **no afirma nada**. ⛔ Nunca trae cantidades: el conteo sigue ciego.
     */
    faltan_del_catalogo: number | null;
    /** `[ICR.Z1.15]` Se cerró «vacío a propósito» (0 a propósito, no saltado). */
    vacio?: boolean;
    /** `[ICR.Z1.3]` Niveles del rack al cerrar: total, contados y declarados vacíos (`null` = sin niveles). */
    niveles?: { total: number; contados: number; vacios: number } | null;
    /** ⭐ `[ICR.Z1.16]` Anaquel compartido: se cerraron sólo MIS niveles y alguien sigue contando ahí. */
    mi_parte?: MiParteCerrada;
  };
  siguiente: TomarSiguienteRackRespuesta;
}

/** `[ICR.M8]` El tablero del supervisor: cada rack con su estado y quién lo tiene. */
export interface InventoryRackBoard {
  folio: string;
  status: string;
  current_pass: number;
  blind_double_count: boolean;
  /** Se publica a propósito: sin recorrido capturado la cola entrega en un orden que NO es el del almacén. */
  sin_orden_de_recorrido: boolean;
  racks: {
    aisle_id: string | null;
    code: string;
    name: string | null;
    pass: number;
    status: string;
    walk_sequence: number | null;
    holder: { user_id: string; name: string } | null;
    taken_at: string | null;
    minutos_tomado: number | null;
    finished_at: string | null;
    released_at: string | null;
    release_reason: string | null;
    personas: number;
    productos_capturados: number;
    /** `[ICR.M54]` Cuándo entró la última captura de este anaquel en esta vuelta. */
    ultima_captura: string | null;
    /** `[ICR.M54]` Minutos de silencio: lo que distingue «contando» de «detenido». */
    minutos_sin_capturar: number | null;
    /** `[ICR.Z1.15]` Cerrado vacío a propósito; `null` = todavía no se cierra. */
    closed_empty?: boolean | null;
  }[];
  resumen: { libres: number; tomados: number; terminados: number; vacios?: number };
}

export interface InventorySupervisorProgress {
  folio: string;
  status: string;
  /** `[ICR.UI.17]` La sucursal del folio (código y nombre). Ausentes en un deploy viejo. */
  warehouse_code?: string | null;
  warehouse_name?: string | null;
  /** `[ICR.UI.17]` Cuándo se cerró (reconciliado o cancelado); `null` mientras sigue abierto. */
  closed_at?: string | null;
  /** `[ICR.UI.17]` Resueltos con diferencia y SIN costo: en el valor en riesgo suman $0. */
  resolved_sin_costo?: number;
  /** `[ICR.Z1.6]` `full` = inventario total (acta de cobertura, ajuste a Kepler). Ausente en un deploy viejo. */
  type?: string;
  /** `[ICR.Z.PRUEBA]` Folio de prueba por anaqueles: el encabezado lo etiqueta PRUEBA. */
  es_prueba?: boolean;
  /** `[ICR.13+13.O6.C3]` `trece_mas_trece` o `dos_vueltas`. Ausente en un deploy viejo. */
  method?: string;
  current_pass: number;
  blind_double_count: boolean;
  coverage_pct: number;
  pass_coverage_pct: number;
  total: number;
  counted_once: number;
  counted_pass: number;
  uncounted: number;
  discrepancies: number;
  resolved: number;
  value_at_variance: number | string;
  /**
   * `[IC.UB1]` Artículos del folio con ubicación asignada en `/almacen/ubicaciones`.
   * Llega `undefined` desde un deploy viejo, y entonces NO se declara nada (ADR-056):
   * un cero dibujado diría «ninguno tiene ubicación», que es otra afirmación.
   */
  located?: number;
  /** [CNT.1] Lo que impide cerrar el folio, en el mismo orden en que `reconcile()` los evalúa
   *  — y con el MISMO método, no una copia. Antes esto sólo se sabía apretando el botón y
   *  recibiendo un 409, después de haber contado o de haber abandonado. */
  bloqueos?: { code: string; items: number; mensaje: string }[];
  /** Vacío + folio abierto = se puede reconciliar. No es una opinión de la pantalla. */
  puede_reconciliar?: boolean;
  /** `[ICR.T0]` Notas del folio, una por línea (`[Avance forzado]`, `[Cancelado]`). `null` = sin notas. */
  notes?: string | null;
  /**
   * `[ICR.R3d]` Cada cambio de estado del folio, viejo → nuevo: cuándo, de qué estado (`null` = nació), a cuál,
   * quién (su nombre; `null` = nadie lo declaró) y por qué. Ausente en un deploy viejo.
   */
  historial?: { en: string; de: string | null; a: string; quien: string | null; motivo: string | null }[];
  /** `[ICR.R3d]` `false` = el folio es de antes del historial: lo anterior no quedó registrado. */
  historial_completo?: boolean;
  by_counter: { user_id: string; counts: number; discrepancies: number }[];
}

export interface InventoryInterruptionEvent {
  id: string;
  user_id: string;
  username: string | null;
  left_at: string;
  returned_at: string | null;
  duration_seconds: number | null;
  source: 'visibility' | 'appstate';
}

export interface InventoryInterruptions {
  events: InventoryInterruptionEvent[];
  by_user: {
    user_id: string;
    username: string | null;
    count: number;
    total_seconds: number;
    max_seconds: number;
  }[];
}

export interface InventoryCountItem {
  id: string;
  product_id: string;
  sku: string | null;
  product_name: string | null;
  brand_name: string | null;
  location: string | null;
  /**
   * `[ICR.0.3]` El pedazo de recorrido donde el producto se encuentra **primero** al caminar
   * (`zona-pasillo`: `T-A`, con `T` = tienda y `B` = bodega). `null` = sin ubicación asignada,
   * que es el tramo «sin ubicar» y hoy se lleva casi todo el folio.
   */
  tramo?: string | null;
  /**
   * `[ICR.0.4]` Cuántos tramos distintos ocupa el producto. ⭐ **`> 1` importa**: contar sólo
   * donde dice `tramo` dejaría mercancía del mismo producto sin contar en otra parte.
   */
  tramos?: number;
  expected_qty: number | string;
  count_1: number | string | null;
  count_2: number | string | null;
  count_3: number | string | null;
  final_qty: number | string | null;
  variance: number | string | null;
  status: 'pending' | 'counted' | 'discrepancy' | 'resolved';
  notes: string | null;
  reason_code: string | null;
  cost_base: number | string | null;
  /**
   * `[IC.F24]` En qué unidad DIJO contar cada persona. Las cifras de `count_N` ya vienen
   * normalizadas a la unidad del teórico; esto es el testigo de la conversión, para que el
   * supervisor no resuelva una diferencia sin saber que alguien contó en cajas.
   */
  count_1_unit?: string | null;
  count_2_unit?: string | null;
  count_3_unit?: string | null;
}

/** [IC.0] Un evento de conteo físico de Kepler (almacén × fecha) con su descuadre. */
export interface InventoryVarianceEvent {
  warehouse_id: string;
  warehouse_code: string;
  warehouse_name: string;
  fecha: string;
  /** `carga_inicial` = migración de ERP, NO es descuadre. Ver FASE_IC §1.4. */
  tipo_evento: 'conteo' | 'carga_inicial';
  skus_sobrante: number;
  skus_faltante: number;
  pesos_sobrante: number;
  pesos_faltante: number;
  pesos_neto: number;
  /** [IC.12] Renglones cuyo costo es >= 2x el que la captura de ese mismo día implica — o sea
   *  valuados en otro peldaño de la escalera (el factor de caja MÍNIMO del catálogo es 2.00).
   *  `pesos_peldano` es lo PUBLICADO; `pesos_peldano_contado`, lo que valdrían al costo contado. */
  skus_peldano: number;
  pesos_peldano: number;
  pesos_peldano_contado: number;
  /** Lo que no se pudo juzgar: el SKU no aparece en la captura de ese día. Nunca cuenta como
   *  "coincide" — no medido no es medido bien (ADR-056). */
  skus_sin_testigo: number;
  pesos_sin_testigo: number;
}

export interface InventoryVarianceLine {
  sku: string;
  product_id: string | null;
  descripcion: string;
  unidad_erp: string;
  signo: 'sobrante' | 'faltante';
  cantidad: number;
  costo_unitario: number;
  importe: number;
  folio: string;
  kepler_sucursal: string;
  kepler_almacen: string;
  tipo_evento: 'conteo' | 'carga_inicial';
  /** [IC.0c] DERIVADO (contado −/+ diferencia). Kepler NO guarda el teórico: se revisaron las
   *  38 columnas de la línea de captura y no está. NULL cuando el ajuste excede lo capturado
   *  — medido: reconstruye el 100% de los faltantes y el 81% de los sobrantes. */
  teorico?: number | null;
  /** Lo CONTADO, dato directo de la captura N-A-45. */
  contado?: number | null;
  /** Por qué no hay teórico, cuando no lo hay. Nunca se rellena con un número. */
  teorico_salvedad?: string | null;
  /** [IC.12] El costo que implica la captura de ese día para ese SKU (importe/unidades). Es el
   *  testigo CONTEMPORÁNEO contra el que se juzga `costo_unitario`. */
  costo_contado?: number | null;
  /** `costo_unitario / costo_contado`. Va expuesta para poder juzgar la fila sin creerle a la
   *  etiqueta: un 10.0 o un 12.0 clavado es un peldaño, un 1.03 es deriva de costo. */
  razon_costo?: number | null;
  /** Cinco estados, y ninguno es "todo bien por omisión". */
  costo_veredicto?: 'coincide' | 'difiere' | 'peldano_arriba' | 'peldano_abajo' | 'sin_testigo';
  /** Lo que el renglón valdría al costo que la captura implica. NO reemplaza a `importe`. */
  importe_en_costo_contado?: number | null;
  /** Dónde cae `costo_unitario` en la ficha de Kepler (`kdii`). Corrobora; no arbitra: la ficha
   *  es la de HOY y los conteos llegan a diez meses atrás. */
  ficha_peldano?: 'base' | 'caja' | 'ninguno' | 'sin_ficha';
  ficha_costo_base?: number | null;
  ficha_costo_caja?: number | null;
  ficha_factor_caja?: number | null;

  // ── [EXP.1b] Las señales, por SKU ──────────────────────────────────────────────────
  /** La partición de causas. ⛔ `no_medido` NO es «no hay causa»: es que falta un testigo. */
  explicacion?: InventoryVarianceExplicacion | null;
  /** Qué testigo faltó, cuando faltó. Vacío ⟺ se consultaron todos. */
  testigos_faltantes?: string[] | null;
  /** El mismo SKU ajustado como sobrante Y faltante el mismo día. 504 pares en el histórico,
   *  todos en el almacén 02 entre nov-2025 y ene-2026, con $4,376,696 que se cancelan solos. */
  signos_mezclados?: boolean | null;
  /** Cuántas líneas del ajuste trae este SKU en este evento. */
  lineas?: number | null;
  /** Con signo (la variación real del SKU) y sin signo (cuadra con la tabla por línea). */
  importe_neto?: number | null;
  importe_bruto?: number | null;
  rf_veredicto?: 'cuadra' | 'merma' | 'sobrante' | 'no_recontado' | null;
  rf_no_explicado?: number | null;
  rf_importe_no_explicado?: number | null;
  veces_contado?: number | null;
  veces_descuadro?: number | null;
  /** |neto| / bruto del histórico: separa el error de captura de la merma. */
  retencion?: number | null;
  patron?: 'merma' | 'sobra' | 'se_compensa' | 'mixto' | 'sin_dinero' | null;
  demanda_diaria?: number | null;
  /** Por qué no hay días de venta, cuando no los hay. Nunca se rellena con cero. */
  demanda_motivo?: 'medida' | 'sin_demanda_registrada' | 'conteo_anterior_a_la_ventana'
    | 'sin_venta_en_90d' | null;
  dias_de_venta?: number | null;
  /** ⚠️ PISTA, no explicación: su placebo dispara en el 10.1% de los faltantes, donde no
   *  explica nada. Sirve para ORDENAR la pila accionable, no para vaciarla. */
  excede_la_venta?: boolean | null;
  oe_fecha?: string | null;
  oe_folio?: string | null;
  oe_unidad?: string | null;
  oe_costo_unitario?: number | null;
  oe_cantidad?: number | null;
  /** El ajuste declara una unidad y la compra otra: sospechoso por construcción. */
  oe_unidad_discrepa?: boolean | null;
}

export type InventoryVarianceExplicacion =
  | 'costo_de_caja' | 'movimientos_lo_explican' | 'merma_sostenida' | 'sobra_sostenida'
  | 'se_compensa' | 'sin_explicacion' | 'no_medido'
  // [EXP.3] Documentos de Kepler que el motor de conciliación no sumaba, arbitrados uno
  // por uno contra el cuadre del roll-forward.
  | 'salida_de_almacen' | 'devolucion_de_cliente' | 'devolucion_de_compra';

/**
 * [EXP.2] Un bloque que el perfil del usuario NO alcanza.
 *
 * ⛔ Nunca se omite en silencio: un panel al que le faltan tres secciones sin decir por qué se
 * lee como «no hay nada que ver», que es justo lo contrario de lo que pasa.
 */
export interface BloqueOculto {
  oculto: true;
  permiso: string;
  motivo: string;
}

export const esOculto = (b: unknown): b is BloqueOculto =>
  !!b && typeof b === 'object' && (b as BloqueOculto).oculto === true;

/** [EXP.2] El expediente del renglón: ocho secciones en un solo viaje. */
export interface InventoryVarianceExpediente {
  encontrado: boolean;
  /** Por qué no hay expediente, cuando no lo hay. */
  motivo?: string;
  senal?: InventoryVarianceLine & Record<string, unknown>;
  /** Las líneas del ajuste en este evento — acá se ven los dos signos del mismo SKU. */
  lineas?: Record<string, unknown>[];
  /** ⭐ La trayectoria del SKU entre conteos. Sale de la misma matvista de señales. */
  eventos?: Record<string, unknown>[];
  rollforward?: Record<string, unknown>[];
  movimientos?: {
    items: Record<string, unknown>[];
    ventana: { desde: string | null; hasta: string; origen: 'conteo_anterior' | 'noventa_dias' };
    /** ⛔ El piso del feed POR ALMACÉN: sin esto «ese almacén no alimentaba» se lee igual
     *  que «no hubo movimientos». De 5 almacenes hasta dic-2025 a 8 desde ene-2026. */
    feed_desde: string | null;
    feed_cubre: boolean | null;
  } | BloqueOculto;
  entradas?: { items: Record<string, unknown>[] } | BloqueOculto;
  existencia?: { datos: Record<string, unknown> | null; motivo: string | null } | BloqueOculto;
  prevencion?: { items: Record<string, unknown>[] } | BloqueOculto;
}

/** [EXP.1b] Una fila del embudo: (almacén, fecha, explicación). */
export interface InventoryVarianceEmbudoRow {
  warehouse_id: string;
  warehouse_code: string;
  fecha: string;
  explicacion: InventoryVarianceExplicacion;
  skus: number;
  /** Se agrega sobre el NETO por SKU, no sobre el bruto por línea. */
  pesos_abs: number;
  pesos_sobrante: number;
  pesos_faltante: number;
  con_pista: number;
  signos_mezclados: number;
}

export interface InventoryVarianceCoverage {
  contados: number;
  sin_contar: number;
  con_existencia: number;
  con_diferencia: number;
  dias_desde_conteo: number;
  /** NULL cuando no se pudo medir — no es lo mismo que cobertura cero. */
  pct_cubierto: number | null;
}

/** [IC.5] El plan del mes: la ola rotativa + el top. */
export interface InventoryCountPlan {
  ola: number;
  ola_origen: 'explicita' | 'del_mes';
  total: number;
  del_top: number;
  de_la_ola: number;
  /** Si el LIMIT recortó. Un plan truncado en silencio deja SKUs sin contar. */
  truncado: boolean;
  items: {
    product_id: string; sku: string; abc_class: string | null;
    score: number; senales_usadas: number;
    score_salvedad: string | null; ola: number; es_top: boolean; motivo: 'top' | 'ola';
  }[];
}

export interface InventoryWaveCoverage {
  total: number;
  olas: { ola: number; skus: number; pct: number | null }[];
  cubre_todo: boolean;
  desvio_max_pct: number | null;
}

/** [IC.8] El KPI: ¿el parcial hace que el trimestral encuentre menos? */
export interface InventoryVarianceKpi {
  periodos: {
    periodo: string; eventos: number; almacenes: number; codigos: string[];
    sobrante: string; faltante: string; valor_contado: string;
    pct_descuadre: number | null;
    /** `denominador_incompleto` = el % es imposible y no entra a la tendencia. */
    salvedad: string | null;
  }[];
  tendencia: {
    de: string; a: string;
    pct_antes: number | null; pct_despues: number | null;
    /** NULL cuando no se puede comparar — no es lo mismo que "no cambió". */
    delta_pp: number | null;
    comparable: boolean; motivo: string | null; almacenes_comunes: string[];
  } | null;
  veredicto: 'mejora' | 'sin_mejora' | 'sin_base_de_comparacion';
  periodos_descartados: number;
}

/**
 * [IC.3b] Reincidencia: qué SKU descuadra una y otra vez, con DOS ejes.
 *
 * `patron` dice si el dinero vuelve (`se_compensa` = error de captura o unidad) o se queda
 * (`merma` / `sobra`). `forma` dice si eso pasó UNA vez o pasa siempre. Hacen falta los dos:
 * el SKU que encabeza la lista por dinero retenido es un sobrante de 30 toneladas de rollo de
 * plástico capturado una sola vez — retención perfecta y cero mercancía perdida.
 */
export interface InventoryReincidenciaItem {
  warehouse_id: string; warehouse_code: string; sku: string;
  veces_contado: number; veces_descuadro: number;
  veces_sobrante: number; veces_faltante: number;
  /** NULL con menos de 2 observaciones — no es lo mismo que 0. */
  tasa_descuadre: string | null; tasa_motivo: string | null;
  pesos_abs: string; pesos_neto: string; ultimo_descuadre: string | null;
  patron: 'se_compensa' | 'merma' | 'sobra' | 'mixto' | 'sin_dinero';
  /** |neto| / bruto: cuánto del descuadre NO se compensó entre conteos. */
  retencion: number | null;
  eventos_con_descuadre: number | null;
  mayor_evento: string | null;
  /** mayor evento / |neto|. >= 0.9 = un solo hecho explica casi todo. */
  concentracion: number | null;
  forma: 'evento_aislado' | 'sostenido' | 'sin_medir';
}

export interface InventoryReincidencia {
  items: InventoryReincidenciaItem[];
  resumen: { patron: string; skus: number; pesos_abs: string; pesos_neto: string }[];
  min_conteos: number;
  umbrales: { se_compensa: number; persiste: number; un_solo_evento: number };
  /** Lo que NO se puede juzgar. Se muestra: esconderlo se lee como "no tiene problema". */
  sin_base: { skus: number; pesos_abs: string; almacenes: string; motivo: string };
}

/**
 * [IC.11] Conciliación entre dos conteos — a dónde se fue la mercancía.
 *
 * `esperado = contado_inicio + compras + recibido − vendido − enviado`, contra `contado_fin`.
 * Lo que la resta no explica es la merma real del período: mercancía que estaba, se movió y no
 * llegó. Es distinto del descuadre contra el ERP, que arrastra errores de captura viejos.
 */
export interface RollforwardItem {
  sku: string; product_id: string | null; descripcion: string | null;
  contado_inicio: string; compras: string; recibido: string;
  vendido: string; enviado: string; esperado: string;
  /** NULL = el SKU no se volvió a contar. Su merma es DESCONOCIDA, no cero. */
  contado_fin: string | null;
  no_explicado: string | null;
  importe_no_explicado: string | null;
  costo_unitario: string | null;
  veredicto: 'cuadra' | 'merma' | 'sobrante' | 'no_recontado';
  /** El 'debía quedar' dio NEGATIVO: salió más de lo que había. Falta una entrada que no
   *  capturamos, así que su sobrante no es mercancía que apareció. */
  esperado_imposible?: boolean;
  kepler_sucursal: string; kepler_almacen: string;
}

export interface RollforwardTotales {
  skus: number; dias: number;
  contado_inicio: string; compras: string; recibido: string; vendido: string; enviado: string;
  esperado: string; contado_fin: string; no_explicado: string;
  importe_merma: string; importe_sobrante: string;
  cuadra: number; merma: number; sobrante: number;
  /** Los que NO se volvieron a contar. Va en el encabezado: si son la mayoría, el total no mide el almacén. */
  sin_recontar: number;
  /** Filas con 'debía quedar' negativo. NO son simétricas: inflan el sobrante y nunca la merma. */
  imposibles: number;
  importe_imposible: string;
}

/** [VP/ADR-056] El veredicto es TERNARIO: un booleano no puede decir "no sé". */
export interface RollforwardFreshness {
  data_as_of: string | null;
  status: 'fresh' | 'stale' | 'unknown';
  motivo: string | null;
}

export interface RollforwardPeriodo {
  warehouse_id: string; warehouse_code: string; warehouse_name: string;
  desde: string; hasta: string; dias: number;
  skus: string; skus_merma: number; sin_recontar: number; importe_merma: string;
}

export interface RollforwardPeriodos {
  periodos: RollforwardPeriodo[];
  /** Almacenes que NO se pueden conciliar, con su motivo. Se muestran: esconderlos miente. */
  sin_par: { code: string; name: string; capturas: number; motivo: string }[];
}

export interface InventoryIra {
  tolerance_pct: number;
  folios: number;
  total_items: number;
  accurate_items: number;
  ira_pct: number | null;
  value_accuracy_pct: number | null;
  /** [IRA.1] NULL cuando no hay un solo ítem: "cero pesos de variación" y "no hay con qué
   *  calcularla" se leen igual en una tarjeta de dinero, y son cosas distintas. */
  net_variance_value: number | null;
  abs_variance_value: number | null;
  expected_value: number | null;
  /** [IRA.1] Ítems cuyo costo no resolvió. Entran valuados en CERO, así que una diferencia sin
   *  costo se ve como si no hubiera diferencia e INFLA `value_accuracy_pct`. */
  items_sin_costo: number;
  /** [IRA.1] Lo que el IRA no mira: todo folio que no llegó a `reconciled`. Medido en prod:
   *  6 folios cancelados, 18,845 renglones, 9 contados — y la pantalla no lo decía. */
  sin_reconciliar: {
    status: string; folios: number; renglones: number; tocados: number;
    desde: string | null; hasta: string | null; almacenes: string;
  }[];
  by_reason: { reason_code: string; items: number; units: number; value: number }[];
  recent_folios: {
    count_id: string; folio: string; warehouse_id: string; warehouse_code: string | null;
    reconciled_at: string; items: number; accurate: number; ira_pct: number | null; net_variance_value: number;
  }[];
}

export interface RouteTicketAdmin {
  id: string;
  ticket_type: 'venta' | 'carga' | 'combustible';
  route_code: string;
  ticket_date: string;
  ticket_time: string | null; // hora impresa HH:MM[:SS]
  total: number | null;
  corte_number: string | null;
  reference: string | null;
  folio: string | null;
  liters: number | null;
  vendor_user_id: string;
  vendor_name?: string | null;
  vendor_username?: string | null;
  photo_url?: string | null;
  created_at: string;
}

export interface RouteResumen {
  por_tipo: { ticket_type: string; tickets: number; total: number }[];
  ventas: number;
  gasto: number;
  rentabilidad: number;
  tickets: number;
}

export interface RoutePorRutaRow {
  route_code: string;
  total: number | string;
  tickets: number | string;
}

export interface VendorSaleCapture {
  capture_ref: string;
  store_id: string;
  store_name?: string | null;
  route_id?: string | null;
  route_name?: string | null;
  vendor_user_id: string;
  vendor_name?: string | null;
  vendor_username?: string | null;
  sale_date: string;
  lineas: number | string;
  unidades: number | string;
  ticket_photo_url?: string | null;
  daily_capture_id?: string | null;
  created_at?: string;
}

export interface VendorSaleLine {
  id: string;
  sku: string;
  product_name?: string | null;
  quantity: number | string;
  confidence?: string | null;
  product_id?: string | null;
}

// ── Fase GX v2 — Egresos contables ──
/**
 * [IG] Ingresos contables — la forma del wire vive en `@megadulces/contracts`, no acá.
 *
 * Se re-exporta para que los consumidores de esta app la importen del mismo lugar que el resto,
 * pero la definición es UNA (ADR-052). Declararla otra vez de este lado es exactamente cómo el tipo
 * `Freshness` terminó copiado a mano tres días después de nacer.
 */
export type {
  IncomeGroupBy, IncomeCanalRow, IncomeRow, IncomeSeriesPoint, IncomeReport,
  IncomeTreeNode, IncomeTree, IncomeDocumento, IncomeDocLinea, IncomeSourceRow, IncomeSources,
  IncomeGrain, IncomeKind, IncomeBridgeItem, IncomeReconRow, IncomeRecon, IncomeReconDoc, IncomeReconDetalle,
} from '@megadulces/contracts';

/** Parámetros de consulta (no son wire de respuesta: los arma esta app). */
export interface IncomeParams {
  from?: string; to?: string; group_by?: IncomeGroupByT; compare?: boolean;
  canal?: string[]; plaza?: string; concepto?: string; min_importe?: number;
}

export type ExpenseGroupBy = 'cuenta' | 'cuenta_mayor' | 'beneficiario' | 'sucursal' | 'doc_tipo' | 'area' | 'dpto' | 'mes';
export interface ExpensesParams {
  from?: string;
  to?: string;
  group_by?: ExpenseGroupBy;
  compare?: boolean;
  sucursal?: string[];
  /** [GX.9] 1=activo no circulante · 5=compras · 6=gastos · 7=financieros e impuestos. */
  familia?: ExpenseFamilia;
  doc_tipo?: string;
  cuenta?: string;
  cuenta_mayor?: string;
  area?: string;
  area_null?: boolean;
  dpto?: string;
  dpto_null?: boolean;
  concepto?: string;
  concepto_null?: boolean;
  beneficiario?: string;
  beneficiario_eq?: string;
  beneficiario_null?: boolean;
  min_importe?: number;
  max_importe?: number;
}
export interface ExpenseFamiliaRow { familia: string; label: string; total: number; movs: number; }
export interface ExpenseRow {
  key: string;
  label: string;
  familia: string | null;
  total: number;
  movs: number;
  share_pct: number;
  prev_total: number | null;
  delta_pct: number | null;
}
/** [GX.9] Una clave por familia contable (ver EXPENSE_FAMILIA_SERIES_KEY en contracts). */
export interface ExpenseSeriesPoint {
  mes: string; total: number; compras: number; gastos: number; financiero: number; activo: number;
  /** [GX.19] El rango corta ese mes → su barra es más baja por calendario, no por gasto. */
  parcial: boolean;
  /** Sucursales que reportaron ese mes. Un escalón acá explica un escalón en el total. */
  sucursales: number;
}
/** [GX.19] Cobertura declarada — la FORMA es `Coverage` de `@megadulces/contracts`, más el detalle. */
/**
 * [IG.1] La cobertura de EGRESOS usa el mismo motor y la misma forma que la de ingresos
 * (`period-coverage.ts` los sirve a los dos), así que la forma vive en `@megadulces/contracts` y
 * acá sólo se le pone el alias del dominio. El grupo es la **sucursal** de este lado.
 *
 * ⚠️ Los campos se llamaban `sucursales*` y pasaron a `grupos*` al generalizar el motor. No era
 * cosmético: TypeScript **no puede ver** un desajuste entre una interfaz declarada a mano y el JSON
 * que llega, así que el build seguía en verde mientras `cov.sucursales_todos.length` iba a reventar
 * en el navegador. Por eso la forma se importa y no se re-declara.
 */
export type ExpenseCoverage = PeriodCoverageWire;
export type ExpenseComparativo = PeriodComparativoWire;

export interface ExpensesReport {
  from: string;
  to: string;
  prev_from: string;
  prev_to: string;
  /** [GX.19] Con qué se calculó: edad del feed nocturno + de la tabla. Nunca se asume fresco. */
  freshness: Freshness;
  coverage: ExpenseCoverage;
  comparativo: ExpenseComparativo | null;
  group_by: string;
  total: number;
  movimientos: number;
  by_familia: ExpenseFamiliaRow[];
  rows: ExpenseRow[];
  series: ExpenseSeriesPoint[];
}
export interface ExpenseTreeNode {
  key: string;
  label: string;
  level: string;
  total: number;
  movs: number;
  share_pct: number;
  children?: ExpenseTreeNode[];
}
export interface ExpensesTree { from: string; to: string; total: number; tree: ExpenseTreeNode[]; }
export interface ExpenseDocRow {
  fecha: string;
  sucursal: string;
  sucursal_nombre: string | null;
  doc_tipo: string;
  doc_folio: string;
  beneficiario: string | null;
  beneficiario_doc: string | null;
  cuenta: string;
  cuenta_nombre: string | null;
  concepto_nombre: string | null;
  comentario: string | null;
  area: string | null;
  importe: number;
}
export interface ExpensesFilters {
  doc_tipos: string[];
  areas: string[];
  mayores: { code: string; nombre: string | null }[];
  dptos: { code: string; nombre: string | null }[];
  conceptos: string[];
}
// GX v3 — drill al documento fuente
export interface ExpenseDocHeader {
  sucursal: string;
  sucursal_nombre: string | null;
  doc_tipo: string;
  doc_folio: string;
  fecha: string | null;
  fecha_doc: string | null;
  beneficiario: string | null;
  rfc: string | null;
  concepto: string | null;
  area: string | null;
  importe: number;
  iva: number;
  usuario: string | null;
  clase: string | null;
  solicitud_tipo: string | null;
  solicitud_folio: string | null;
}
export interface ExpensePosting {
  linea: number;
  cuenta: string;
  cuenta_nombre: string | null;
  cuenta_mayor: string | null;
  familia: string | null;
  concepto_nombre: string | null;
  comentario: string | null;
  beneficiario_doc: string | null;
  importe: number;
}
export interface ExpenseProductLine {
  linea: number;
  sku: string | null;
  producto: string | null;
  cantidad: number | null;
  presentacion: string | null;
  costo_unitario: number | null;
  importe: number;
}
// GX.4.3b — cadena de aprovisionamiento (orden→recepción→factura→pago); null hasta que exista el feed
export interface ExpenseDocChain {
  orden_folio: string | null;
  orden_fecha: string | null;
  recepcion_folio: string | null;
  recepcion_fecha: string | null;
  factura_folio: string | null;
  factura_fecha: string | null;
  pago_folio: string | null;
  pago_fecha: string | null;
  lead_days: number | null;
  pago_days: number | null;
}
export interface ExpenseRequestsParams {
  from?: string; to?: string; sucursal?: string[]; estado?: string;
  solicitante?: string; aplicada?: boolean; search?: string;
  /** Grupo de gasto (prefijo de la cuenta Kepler c10): GN nómina, GG caja chica, GF combustible… */
  grupo?: string[];
  /** Piso de importe: el autorizador mira primero lo grande. */
  min_importe?: number;
  /** Sólo las mías (áreas asignadas al usuario + su propio nombre como solicitante). */
  mias?: boolean;
  /**
   * `[GZ.5]` Cuántas filas traer. El servidor acota a 5000 y usa 2000 si no se manda;
   * la pantalla lo manda explícito para poder comparar lo cargado contra `kpis.total`
   * —que es un `COUNT(*)` del universo— y declarar el tope en vez de callarlo.
   */
  limit?: number;
}
export interface ExpenseRequestRow {
  folio: string;
  sucursal: string;
  sucursal_nombre: string | null;
  fecha: string | null;
  importe: number;
  solicitante: string | null;
  beneficiario: string | null;
  concepto: string | null;
  estado: string | null;
  aplicada: boolean;
  gasto_folio: string | null;
  gasto_fecha: string | null;
  lead_days: number | null;
  // Campos que Kepler siempre tuvo y la vista dejó de esconder (mig 20260821200000).
  // Opcionales: si la migración todavía no corrió, el backend no los manda.
  cuenta_clave?: string | null;
  cuenta_grupo?: string | null;
  acreedor?: string | null;
  acreedor_rfc?: string | null;
  rfc?: string | null;
  iva?: number | null;
  forma_pago?: string | null;
  autoriza?: string | null;
  referencia?: string | null;
}
export interface ExpenseRequestsReport {
  kpis: { total: number; importe: number; pendientes: number; pendientes_importe: number; aplicadas: number };
  rows: ExpenseRequestRow[];
  /** Contra qué resuelve "mío" este usuario. `keys` vacío = no hay con qué resolverlo. */
  mi_scope?: { keys: string[]; areas: number; nombre: string | null };
  /**
   * `[GZ.3b]` Qué sucursales alcanza esta persona. `todas` = la empresa entera; `algunas` =
   * sólo esos códigos; `ninguna` = no se pudo resolver su alcance. La pantalla lo DICE: una
   * lista acotada que no declara estarlo se lee como «no hubo gastos».
   */
  mi_alcance?: { modo: 'todas' | 'algunas' | 'ninguna'; sucursales: string[]; porque: string };
}
/** GX.6 — solicitud (XA1501) que originó un gasto (XA1001). */
export interface ExpenseRequest {
  folio: string;
  fecha: string | null;
  importe: number;
  solicitante: string | null;
  beneficiario: string | null;
  concepto: string | null;
  estado: string | null;
  usuario: string | null;
  aplicada: boolean;
  lead_days: number | null;
}
export interface ExpenseDocumentDetail {
  header: ExpenseDocHeader | null;
  postings: ExpensePosting[];
  lines: ExpenseProductLine[];
  chain?: ExpenseDocChain | null;
  request?: ExpenseRequest | null;
}
// GX v3 — proveedores (201) + hallazgos
export interface ApProvider {
  proveedor: string;
  compra_12m: number;
  pagos_12m: number;
  saldo: number;
  num_facturas: number;
  ultima_compra: string | null;
  dpo_dias: number | null;
  share_pct: number;
}
export interface ExpenseFinding {
  fecha: string | null;
  sucursal: string;
  sucursal_nombre: string | null;
  doc_tipo: string;
  doc_folio: string;
  beneficiario: string | null;
  cuenta: string | null;
  importe: number;
  nota: string | null;
}
export interface ExpenseFindingsReport {
  summary: { tipo: string; num: number; total: number }[];
  tipo: string | null;
  rows: ExpenseFinding[];
}
// GX.4.2 — Proveedor 360
export interface ExpenseProviderSummary {
  proveedor: string;
  compra_12m: number;
  pagos_12m: number;
  saldo: number;
  num_facturas: number;
  dpo_dias: number | null;
  ultima_compra: string | null;
}
export interface ExpenseProviderProduct {
  sku: string | null;
  producto: string | null;
  cantidad: number | null;
  importe: number;
  docs: number;
}
export interface ExpenseProvider360 {
  summary: ExpenseProviderSummary | null;
  top_products: ExpenseProviderProduct[];
}

// ── RD.6 · comisiones de Ruta Directa ──────────────────────────────────────────
/** RD.19 — el resultado de una compuerta de la corrida. `bloquea` impide aprobar. */
export interface CommissionGate {
  gate: string; estado: 'pasa' | 'advierte' | 'bloquea' | 'no_medido'; detalle: string;
}
/** RD.19 — el neto POR PERSONA: la deducción del supervisor no es por ruta. */
export interface CommissionBeneficiario {
  beneficiario: 'chofer' | 'supervisor'; nombre: string; rutas: string[];
  comision: number; bonos: number; bruto: number;
  deduccion: number; deduccion_status: 'aplicada' | 'sin_configurar' | 'no_aplica'; neto: number;
}
/** RD.17 — lo que vende y NO comisiona. Antes se caía sin aparecer. */
export interface CommissionFuera {
  route_code: string; veredicto: string; route_kind: string | null;
  subtotal: number | null; venta: number | null;
}
export interface CommissionPeriod {
  id: string; anio: number; period_no: number; date_from: string; date_to: string; pay_date: string | null;
  run: {
    run_id: string; status: string;
    total_a_pagar: string | number; total_neto: string | number | null;
    rutas_sin_dato: number; rutas_fuera: number | null;
    gates: CommissionGate[] | null; origen: string | null;
  } | null;
}
export interface CommissionLine {
  route_code: string; beneficiario: 'chofer' | 'supervisor';
  chofer_nombre?: string | null; supervisor_nombre?: string | null;
  /** RD.21 — a quién se le paga, CONGELADO en la línea. Es lo que lee la pantalla. */
  beneficiario_nombre?: string | null;
  zona?: string | null;
  subtotal: number | null; venta: number | null; costo: number | null;
  cogs_ruta: number | null; cogs_erp: number | null;
  /** ⚠️ Es MARKUP sobre costo, no margen. Los umbrales del bono están calibrados contra ésta. */
  markup_sobre_costo_pct: number | null;
  margen_sobre_venta_pct: number | null;
  /** Las capturas que compusieron el periodo (wincaja/push/kepler_vecinal), unidas por +. */
  fuentes: string | null; costo_veredicto: string | null; dias_multifuente: number;
  /**
   * ⭐ RD.23 — días con venta de ESTA ruta, contra la mediana de sus hermanas de plaza en el
   * mismo periodo. Medido contra el libro (Q10–Q20, 125 ruta-periodo): de las **17** que
   * difieren más de 5%, **14 es que le faltan días a la fuente**. Y el error no es
   * proporcional — el tramo más bajo arranca en $189,999.99 de venta, así que perder días no
   * baja el pago, lo tira al piso.
   *
   * ⚠️ Se declara y no se corrige: el motor no distingue *"el camión no salió"* de *"se perdió
   * el día"*, porque la fuente es el único testigo de las dos.
   */
  dias_con_venta: number | null;
  dias_esperados: number | null;
  pct_aplicado: number | null; comision: number; bonos: number;
  bonos_detalle: { nombre: string; monto: number; metrica: string; umbral: number }[];
  bono_veredicto: string | null;
  nomina_banco: number; deduccion_status: string | null;
  a_pagar: number; motivo_no_pago: string | null;
  /** `[RD.103.2]` Con qué tabulador se calculó. Nulo en las corridas anteriores (toda la Q21). */
  scale_id?: string | null;
}
/** `[RD.111]` El desglose de una ruta en un periodo. Misma fuente que el motor. */
export interface CommissionDesglose {
  route_code: string;
  period: { id: string; anio: number; period_no: number; date_from: string; date_to: string };
  escala: {
    id: string; code: string; familia: string; base_field: string; gate_field: string;
    share_supervisor_pct: number; piso_chofer_venta: number | null;
    /** `linea` = el que guardó la corrida · `vigente_al_cierre` = la línea no lo guardó. */
    origen: 'linea' | 'vigente_al_cierre' | null;
    escalones: { min_amount: number; max_amount: number | null; pct: number }[];
  } | null;
  bonos: { nombre: string; metrica: string; comparador: string; umbral: number; monto: number;
    solo_esta_ruta: boolean; gate_venta_min: number | null }[];
  dias: { dia: string; venta: number; subtotal: number; tickets: number | null; fuentes_dia: string | null }[];
}
export interface CommissionDesgloseRenglon {
  sku: string; producto: string | null; unidad: string | null; qty: number;
  precio_unitario: number | null; importe: number; venta: number;
}
export interface CommissionDesgloseTicket {
  clave: string; source: string; consecutivo: string; doc_ref: string | null; cliente: string | null;
  hora: string | null; forma_pago: string | null; venta: number; renglones: CommissionDesgloseRenglon[];
}
export interface CommissionDesgloseTickets { route_code: string; dia: string; tickets: CommissionDesgloseTicket[] }
export interface CommissionRunPayload {
  run_id: string | null; status: string;
  period: { id: string; anio: number; period_no: number; date_from: string; date_to: string; pay_date: string | null };
  scale: { id: string; code: string; base_field: string; gate_field: string; share_supervisor_pct: number };
  total_subtotal: number; total_venta: number; total_comision: number;
  /** Bruto. El neto es `total_neto`. */
  total_a_pagar: number; total_deduccion: number | null; total_neto: number | null;
  dias_multifuente: number;
  rutas_con_dato: number; rutas_sin_dato: number; rutas_fuera: number;
  data_as_of: string | null;
  gates: CommissionGate[];
  beneficiarios: CommissionBeneficiario[];
  fuera: CommissionFuera[];
  lines: CommissionLine[];
}
/**
 * `[RD.C2.4]` Una solicitud de gasto de comisiones tecleada en la catorcena. Sus renglones NO dicen
 * a quién se paga: el orden de captura es lo único que hay para ponerlos frente a una persona.
 */
export interface SolicitudTecleadaRD {
  proof_id: string;
  folio_solicitud: string | null;
  sucursal: string | null;
  status: string;
  created_at: string;
  comentarios: string | null;
  importe: number | null;
  kepler_expense_folio: string | null;
  kepler_expense_status: string | null;
  renglones: { line_no: number; amount: number; project_code: string | null; department_code: string | null }[];
}

/** `[RD.C2.6]` El destino vigente de una solicitud de la Suite para una catorcena. */
export interface DestinoRD {
  group_key: string;
  sucursal: string;
  project_code: string;
  project_name: string | null;
  department_code: string;
  department_name: string | null;
  valid_from: string;
  period_no: number | null;
  note: string | null;
  created_at: string;
  created_by_name: string | null;
  /** Por qué Kepler la rechazaría por el año del presupuesto, o null. */
  otro_ano: string | null;
}

export interface DestinosRD {
  pay_date: string;
  destinos: DestinoRD[];
  nombres: { proyectos: Record<string, string>; departamentos: Record<string, string> };
}

export interface CatalogoDestinoRD {
  sucursal: string;
  pay_date: string;
  proyectos: { codigo: string; nombre: string; de_otro_ano?: string }[];
  departamentos: { codigo: string; nombre: string }[];
}

/** `[RD.C2.5]` Por qué difiere un renglón. Los mismos códigos que el CHECK de la base. */
export type MotivoDiferenciaRD =
  'rounding' | 'other_deduction' | 'different_person' | 'not_in_suite' | 'typing_error' | 'suite_error' | 'other';

/** `[RD.C2.5]` El cotejo guardado de una catorcena: la pareja vigente de cada solicitud y cada explicación vigente. */
export interface CotejoRD {
  parejas: { group_key: string; proof_id: string | null; created_at: string; created_by_name: string | null }[];
  explicaciones: ExplicacionRD[];
}
export interface ExplicacionRD {
  group_key: string; row_key: string; route_code: string | null; proof_id: string | null; line_no: number | null;
  /** Los montos con los que se explicó, sin impuestos. Si hoy son otros, la explicación ya no vale. */
  suite_amount: number | string | null; typed_amount: number | string | null;
  reason_code: MotivoDiferenciaRD | null; note: string | null; created_at: string; created_by_name: string | null;
}
/** `[RD.C1.6]` Una revisión de Prevención. Los totales son los que se revisaron, sin impuestos. */
export interface RevisionRD {
  id: string;
  run_id: string;
  verdict: 'visto_bueno' | 'devuelta';
  note: string | null;
  total_a_pagar: number | null;
  total_neto: number | null;
  created_at: string;
  created_by: string;
  created_by_name: string | null;
}
export interface RevisionDeCorridaRD {
  run_id: string;
  run_status: string;
  /** La última revisión de ESTA corrida; null = nadie la ha revisado. */
  vigente: RevisionRD | null;
  /** Las de toda la catorcena, la más nueva primero (las de corridas anteriores traen otro run_id). */
  historial: RevisionRD[];
}

export interface CommissionRunDetail {
  id: string; status: string; total_subtotal: string | number; total_venta: string | number;
  total_comision: string | number; total_a_pagar: string | number;
  total_deduccion: string | number | null; total_neto: string | number | null;
  dias_multifuente: number | null;
  rutas_con_dato: number; rutas_sin_dato: number; rutas_fuera: number | null;
  data_as_of: string | null; gates: CommissionGate[] | null; origen: string | null;
  /**
   * `[RD.83]` El sello del trámite. `getRun` devuelve la fila entera, así que estos campos
   * YA viajaban — lo que faltaba era declararlos para poder pintarlos.
   *
   * ⚠️ Medido contra prod el 2026-10-20: las **20** corridas tienen `approved_at` en NULL.
   * No es un hueco de pintura: entraron como espejo del libro (`origen = 'libro'`) y el paso
   * de aprobación no se ejerció nunca. La pantalla lo DECLARA en vez de callarlo.
   */
  approved_at?: string | null; paid_at?: string | null;
  /**
   * `[RD.101]` Quién la calculó (el último: recalcular borra e inserta). El servidor rechaza que
   * esa persona la apruebe; la pantalla sólo deja de ofrecerle el botón. Nulo = la dejó el cron.
   */
  created_by?: string | null;
  /** Cuándo se calculó esta corrida. La pantalla lo publica: una cifra sin su hora no se defiende. */
  updated_at: string | null;
  notes: string | null;
  period?: { anio: number; period_no: number; date_from: string; date_to: string; pay_date: string | null };
  lines: (CommissionLine & { id: string })[];
}
/**
 * RD.22 — el tablero del año.
 *
 * ⛔ Acá venía `motor`: el latido del cron que calculaba la quincena, para que la pantalla
 * vacía pudiera explicarse. **Ya no hay cron.** Una quincena cerrada es un valor estático que
 * se calcula una vez, así que el hueco se declara donde de verdad está — en el periodo que
 * cerró y no tiene número — y no en un sensor que mira si un reloj despertó.
 */
export interface CommissionBoard {
  periodos: CommissionBoardRow[];
  /** Las quincenas que ya cerraron y todavía no tienen número. Vacío = no falta nada. */
  sin_calcular: { period_id: string; period_no: number; date_to: string }[];
}
/**
 * RD.22 — lo que devuelve recalcular desde una quincena.
 *
 * ⚠️ `saltadas` no es ruido: son las quincenas que el motor **se negó** a tocar porque ya
 * están pagadas o aprobadas. Esconderlas haría leer "listo" donde quedó trabajo sin hacer.
 */
export interface CommissionRecalcResult {
  desde: { anio: number; period_no: number };
  revisados: number;
  calculadas: { anio: number; period_no: number; run_id: string; status: string; gates: string[] }[];
  saltadas: { anio: number; period_no: number; run_status: string; motivo: string }[];
  fallas: string[];
  duracion_ms: number;
}
/**
 * RD.21 — una quincena del tablero, con su corrida si la tiene. Es la forma que devuelve
 * `GET /commissions/board`: una fila por periodo, ya resuelta en el servidor.
 *
 * ⚠️ Las fechas llegan como **texto `YYYY-MM-DD`**, no como ISO con hora. El servidor las
 * formatea con `to_char` a propósito: `pg` devuelve `date` como objeto `Date` y convertirlo a
 * texto en el cliente lo imprime en UTC, o sea con el **día cambiado** en hora de México — el
 * defecto que `[LC.16]` ya pagó una vez.
 */
/**
 * `RD.52` El contraste libro↔motor. ⭐ El **veredicto lo emite el servidor**, en la vista
 * `analytics.v_rd_commission_contrast` y en un solo lugar: la pantalla lo pinta, no lo decide.
 *
 * Cinco estados y no dos, porque se arreglan distinto: `el_motor_no_paga` es el acantilado del
 * tramo (la venta no llega a $189,999.99 y la comisión cae a CERO, no "a menos"), y
 * `sin_corrida_del_motor` es que nadie lo midió todavía — que **no** es que cuadre.
 */
export interface CommissionContrastRow {
  period_no: number; route_code: string;
  beneficiario_nombre: string | null; zona: string | null;
  libro_a_pagar: number | null; motor_a_pagar: number | null;
  libro_venta: number | null; motor_venta: number | null;
  libro_pct: number | null; motor_pct: number | null;
  delta_a_pagar: number | null;
  dias_con_venta: number | null; dias_esperados: number | null;
  veredicto: 'cuadra' | 'difiere_poco' | 'difiere' | 'el_motor_no_paga'
    | 'solo_el_motor_paga' | 'ninguno_paga' | 'sin_corrida_del_motor' | 'solo_el_motor';
  /** `faltan_dias_en_la_fuente` explica 14 de 17; el resto es `sin_explicar`, no se adivina. */
  causa: 'faltan_dias_en_la_fuente' | 'cobertura_no_medida' | 'sin_explicar' | null;
  libro_motivo: string | null; motor_motivo: string | null;
  computed_at: string | null;
}
export interface CommissionContrastSummary {
  veredicto: string; n: number; libro: number; motor: number; delta: number;
}
export interface CommissionContrast {
  resumen: CommissionContrastSummary[];
  filas: CommissionContrastRow[];
}

/**
 * `RD.56` **Lo que faltó.** El tabulador NO es proporcional: por debajo de $189,999.99 de venta
 * la comisión es **cero**, no «menos». Por eso `sin_cobrar_por_poco` no es un grado de
 * `al_alcance` — es el acantilado, y se lee distinto: a esa persona le faltaron unos pesos y
 * cobró nada. `en_el_tope` dice dónde **no** hay nada que perseguir, que también es información.
 */
export interface CommissionHeadroomRow {
  period_no: number; route_code: string;
  beneficiario_nombre: string | null; zona: string | null;
  venta: number | null; pct_aplicado: number | null;
  a_pagar: number | null; motivo_no_pago: string | null;
  escalon_umbral: number | null; escalon_pct: number | null;
  escalon_falta: number | null;
  /** ⚠️ Mantiene el subtotal FIJO: es el PISO de lo que se habría ganado, no una proyección. */
  escalon_ganancia: number | null;
  bono_nombre: string | null; bono_umbral: number | null;
  bono_falta: number | null; bono_monto: number | null;
  oportunidad: number | null;
  cercania: 'sin_cobrar_por_poco' | 'sin_cobrar' | 'al_alcance' | 'cerca' | 'lejos' | 'en_el_tope';
}
export interface CommissionHeadroomSummary { cercania: string; n: number; oportunidad: number }
export interface CommissionHeadroom {
  resumen: CommissionHeadroomSummary[];
  filas: CommissionHeadroomRow[];
}

export interface CommissionBoardRow {
  period_id: string; period_no: number;
  date_from: string; date_to: string; pay_date: string | null;
  run_id: string | null;
  status: 'en_curso' | 'borrador' | 'bloqueada' | 'aprobado' | 'pagado' | null;
  /**
   * ⭐ CUATRO estados, no dos. `sin_calcular` y `en_curso` llegan los dos sin cifra y **no son
   * lo mismo**: al primero le falta que alguien lo calcule, al segundo que termine el periodo.
   * Pintarlos igual es lo que hacía que una quincena olvidada se viera normal.
   */
  estado_calculo: 'calculada' | 'sin_calcular' | 'en_curso' | 'futura';
  origen: string | null;
  total_subtotal: number | null; total_comision: number | null;
  total_a_pagar: number | null; total_deduccion: number | null; total_neto: number | null;
  rutas_con_dato: number | null; rutas_sin_dato: number | null; rutas_fuera: number | null;
  gates: CommissionGate[] | null;
  data_as_of: string | null;
  updated_at: string | null;
}
/** RD.17 — una fila del universo derivado de rutas. */
/**
 * `[RD.84]` Una fila del padrón **editable**, con lo que ya produjo al lado.
 *
 * ⭐ `quincenas_pagadas` y `pagado_historico` no son decoración: son lo que convierte una baja
 * en una decisión informada. Dar de baja una ruta que pagó $19,096.84 y una que nunca pagó nada
 * son dos actos distintos, y sin la cifra al lado se ven iguales.
 */
/**
 * `[RD.100]` La nómina de banco de un supervisor (D3: 20 % de sus rutas + bonos − esta nómina).
 * `nomina_banco: null` = sin configurar a hoy: el motor declara su neto como no calculable.
 */
export interface SupervisorNomina {
  nombre: string;
  rutas: string[];
  activo: boolean;
  id: string | null;
  nomina_banco: number | null;
  valid_from: string | null;
  notes: string | null;
  updated_at: string | null;
  updated_by: string | null;
  historia: { nomina_banco: number; valid_from: string; valid_to: string | null; notes: string | null }[];
}
export interface PadronRuta {
  id: string; route_code: string; scale_id: string; zona: string | null;
  /** `[RD.103.2]` Ausente en una API anterior: se lee como Ruta Directa. */
  familia?: FamiliaTabulador;
  chofer_nombre: string | null; supervisor_nombre: string | null;
  nomina_banco: string | number; activo: boolean; notes: string | null;
  /** `YYYY-MM-DD`. NULL = «desde siempre» / «sin cierre». Ver `[RD.84.0]`. */
  activo_desde: string | null; activo_hasta: string | null;
  updated_at: string | null; updated_by: string | null;
  quincenas_pagadas: number; pagado_historico: string | number;
}
export interface PadronAlta {
  route_code: string; nomina_banco: number; activo_desde: string;
  zona?: string | null; chofer_nombre?: string | null;
  supervisor_nombre?: string | null; notes?: string | null;
  /** `[RD.103.2]` Obligatoria para un código vecinal (`2V001`): el servidor no la deduce. */
  familia?: FamiliaTabulador;
}
/** `[RD.103]` Con qué tabulador cobra una ruta. TLMK existe en la base y todavía no tiene motor. */
export type FamiliaTabulador = 'ruta_directa' | 'vecinal' | 'tlmk';
export interface PadronEdicion {
  zona?: string | null; chofer_nombre?: string | null; supervisor_nombre?: string | null;
  nomina_banco?: number; activo?: boolean;
  activo_desde?: string | null; activo_hasta?: string | null;
  notes?: string | null; confirmar?: boolean;
}
/** Lo que una vigencia nueva dejaría fuera, en quincenas ya PAGADAS y en pesos. */
export interface PadronAvisoPagadas { quincenas: number; pagado: string; detalle: string }

/** `[RD.86]` Un escalón. `max_amount: null` = sin techo. `min` inclusivo, `max` exclusivo. */
export interface TierRD { min_amount: number; max_amount: number | null; pct: number }
export interface EscalaRD {
  id: string; code: string; nombre: string;
  valid_from: string; valid_to: string | null; vigente: boolean;
  base_field: string; gate_field: string; share_supervisor_pct: string | number;
  notes: string | null;
  /** `[RD.103.2]` Ausente en una API anterior: se lee como Ruta Directa. */
  familia?: FamiliaTabulador;
  /** El chofer cobra sólo si la venta es MAYOR que esto. NULL = sin piso. */
  piso_chofer_venta?: string | number | null;
  tiers: { min_amount: string | number; max_amount: string | number | null; pct: string | number }[];
}
export interface EscalasRD {
  escalas: EscalaRD[];
  /** La primera fecha desde la que se puede estrenar: lo pagado NO se recalcula. */
  piso_editable: string | null;
  hoy: string;
}
/**
 * `[RD.86]` Lo que un tabulador propuesto le haría a la última quincena **pagada**.
 *
 * ⚠️ `base` no es decoración: dice sobre qué quincena se simuló. Un delta sin su base no se
 * puede citar — es el mismo defecto que un porcentaje sin denominador.
 */
export interface SimulacionEscalaRD {
  base: { anio: number; period_no: number; date_from: string; date_to: string; rutas: number };
  total_hoy: number; total_nuevo: number; delta: number;
  /** Rutas que HOY cobran y con el propuesto quedarían **sin escalón**, o sea en $0. */
  caen: number;
  suben: number;
  filas: {
    route_code: string; beneficiario_nombre: string | null;
    venta: number; subtotal: number;
    pct_hoy: number | null; pct_nuevo: number | null;
    comision_hoy: number; comision_nueva: number; delta: number;
    cae_del_acantilado: boolean; sube_al_escalon: boolean;
    motivo_no_pago: string | null;
  }[];
}

/**
 * `[RD.85]` Un bono de la escala vigente.
 *
 * ⚠️ `periodo` no es un detalle: es el filtro que impide que un bono mensual entre a las DOS
 * quincenas del mes y se pague **dos veces** (`[RD.59]`). Se pinta siempre, nunca se asume.
 */
export interface BonoRD {
  id: string; beneficiario: string; nombre: string; metrica: string; comparador: string;
  umbral: string | number; monto: string | number;
  route_code: string | null; gate_venta_min: string | number | null;
  periodo: string; grupo: string | null; peso_pct: string | number | null;
  activo: boolean; updated_at: string | null;
  escala_nombre?: string; escala_desde?: string;
}
export interface BonoAlta {
  beneficiario: 'chofer' | 'supervisor'; nombre: string;
  metrica: string; comparador: 'gt' | 'gte';
  umbral: number; monto: number; periodo: 'quincena' | 'mes';
  route_code?: string | null; gate_venta_min?: number | null;
}
export interface BonoEdicion {
  nombre?: string; metrica?: string; comparador?: 'gt' | 'gte';
  umbral?: number; monto?: number; periodo?: 'quincena' | 'mes';
  route_code?: string | null; gate_venta_min?: number | null; activo?: boolean;
}

export interface CommissionUniverseRow {
  route_code: string; comisiona: boolean; veredicto: string; route_kind: string | null;
  plaza_o_zona: string | null; en_identidad: boolean; en_config: boolean;
  chofer_nombre: string | null; supervisor_nombre: string | null;
  nomina_banco: string | number | null; carga_desde: string | null;
  /**
   * `[RD.71]` El estado de la FUENTE de cada ruta — lo que el veredicto no mira.
   *
   * `veredicto` sale de la config, así que una ruta con `activo = true` dice `comisiona`
   * **sin preguntarle nunca a la venta**. Estas cinco columnas son la otra mitad del hecho, y
   * por eso se publican por separado en vez de mezclarse en el veredicto: a quién se le paga
   * es decisión de Dirección, no de una vista.
   *
   * ⛔ `dias_sin_dato` es **NULL** cuando no hay fuente, nunca 0: un 0 se leería como
   * «reportó hoy». Y `tiene_dato_futuro` va aparte de la frescura porque una venta con fecha
   * adelantada **no es un dato fresco, es un dato imposible** — la ruta 22 tiene una fechada
   * 2026-12-06, y pegados en una sola columna el segundo hecho desaparece dentro del primero.
   */
  ultimo_dia_con_dato: string | null;
  dias_sin_dato: number | null;
  subtotal_30d: string | number;
  fuente_estado: 'viva' | 'rezagada' | 'muerta' | 'sin_fuente';
  tiene_dato_futuro: boolean;
}

// ─────────────────────────────────────────────────────────────────────────────────────────
// `[RD.57]` Rentabilidad de Ruta Directa. Tres bloques que NO se suman entre sí: la ruta
// (venta, costo, comisión, km del GPS), la plaza (el gasto del departamento, que no baja al
// camión) y el contraste de la comisión, que destapa lo que la contabilidad no registra.
// ─────────────────────────────────────────────────────────────────────────────────────────

export interface RouteProfitPeriodo {
  id: string; anio: number; period_no: number;
  date_from: string; date_to: string;
  status: string; origen: string; rutas: number;
}

export interface RouteProfitRuta {
  route_code: string;
  chofer: string | null;
  /** Texto comercial («Zamora, Michoacán»). ⛔ NO sirve para unir con la plaza. */
  zona: string | null;
  /** La plaza EXACTA, del resolvedor por `route_code`. NULL = el resolvedor no la ubica. */
  plaza: string | null;
  subtotal: string; venta: string; costo: string;
  utilidad_bruta: string;
  margen_pct: string | null;
  comision: string; bonos: string;
  despues_de_su_comision: string;
  motivo_no_pago: string | null;
  pct_aplicado: string | null;
  subtotal_origen: string | null;
  costo_status: string | null;
  km: string | null;
  dias_medidos: number | null;
  dias_con_senal: number | null;
  dias_quieto: number | null;
  /**
   * ⭐ TRES estados, no dos. `sin_gps` es una camioneta sin rastreador — el dato no existe —
   * y `parcial` es una que sí lo tiene pero tuvo días sin cobertura. Pintarlos igual
   * convertiría una ausencia de aparato en un bajo kilometraje.
   */
  /** Mismo nombre y mismos valores que en la serie: un concepto, una palabra. */
  cobertura_km: 'completa' | 'parcial' | 'sin_gps';
  dias_de_la_quincena: number;
  venta_por_km: string | null;
  utilidad_por_km: string | null;
}

export interface RouteProfitPlaza {
  plaza: string | null; dpto: string | null; dpto_norm: string | null;
  veredicto_plaza: string;
  rutas: number; subtotal: number; costo: number; utilidad_bruta: number;
  gasto: number;
  gasto_por_familia: { familia: string; importe: number; lineas: number }[];
  /** NULL cuando la plaza no tiene rutas: sin utilidad que restar no hay resultado, hay un hueco. */
  resultado: number | null;
}

export interface RouteProfitConcepto {
  dpto: string; dpto_norm: string;
  concepto: string; concepto_norm: string; familia: string;
  lineas: number; importe: string;
}

export interface RouteProfitHueco { clave: string; detalle: string }

export interface RouteProfit {
  periodo: { id: string; anio: number; period_no: number; date_from: string; date_to: string; cerrado: boolean };
  rutas: RouteProfitRuta[];
  plazas: RouteProfitPlaza[];
  gasto_por_concepto: RouteProfitConcepto[];
  contraste_comision: { libro: number; contabilidad: number; delta: number };
  totales: {
    subtotal: number; costo: number; utilidad_bruta: number; comision: number; km: number;
    margen_pct: number | null; gasto_departamento: number;
  };
  procedencia: { gasto_calculado_at: string | null; km_desde: string | null; km_hasta: string | null };
  huecos: RouteProfitHueco[];
}

// ─────────────────────────────────────────────────────────────────────────────────────────
// `[RD.58]` La serie y la tendencia: quién viene empeorando. Una foto de una quincena no lo dice.
// ─────────────────────────────────────────────────────────────────────────────────────────

export interface RouteProfitTendencia {
  reciente: number | null;
  previo: number | null;
  delta: number | null;
  /** Cuántas quincenas entraron de cada lado de la comparación. */
  quincenas: number;
  /** Cuántos puntos con cifra tenía la serie entera. */
  puntos: number;
  /** ⛔ `sin_base` NO es «no cambió»: es que no hay con qué comparar. */
  veredicto: 'empeora' | 'mejora' | 'estable' | 'sin_base';
}

export interface RouteProfitSeriePunto {
  period_no: number;
  subtotal: number; costo: number; utilidad_bruta: number;
  margen_pct: number | null;
  comision: number;
  motivo_no_pago: string | null;
  km: number | null;
  dias_medidos: number | null;
  dias_con_senal: number | null;
  dias_de_la_quincena: number;
  /**
   * ⛔ `parcial` significa que el denominador está incompleto y por eso **no se publica
   * `venta_por_km`**: dividir la venta de catorce días entre tres de kilómetros daba $373
   * contra los ~$210 de una quincena entera, y hacía que las seis rutas con GPS salieran
   * «empeorando» a la vez.
   */
  cobertura_km: 'completa' | 'parcial' | 'sin_gps';
  venta_por_km: number | null;
}

export interface RouteProfitSerieRuta {
  route_code: string;
  chofer: string | null;
  zona: string | null;
  puntos: RouteProfitSeriePunto[];
  margen: RouteProfitTendencia;
  venta_por_km: RouteProfitTendencia;
}

export interface RouteProfitSerie {
  anio: number;
  rutas: RouteProfitSerieRuta[];
  huecos: RouteProfitHueco[];
}

// ─────────────────────────────────────────────────────────────────────────────────────────
// `[RD.59]` El bono por objetivo mensual: configurable, y lo que se puede medir se mide.
// ─────────────────────────────────────────────────────────────────────────────────────────

export interface ObjetivoCriterio {
  id: string; nombre: string; metrica: string; comparador: string;
  umbral: string; monto: string; peso_pct: string | null;
  route_code: string | null; activo: boolean; beneficiario: string;
  updated_at: string;
  escala?: string; escala_nombre?: string;
}

export interface ObjetivoConfig {
  grupo: string;
  criterios: ObjetivoCriterio[];
  /** El peso NOMINAL de los criterios configurados, encendidos o no. */
  peso_total: number;
  /**
   * ⭐ Lo ALCANZABLE: el peso de los **encendidos**. Si no es 100, el techo bajó — con
   * «Desarrollo de marcas» apagado una ruta perfecta llega a 75%, no a 100%. **No se
   * renormaliza**: se declara, porque renormalizar convertiría ese 75 en 100 y nadie se
   * enteraría de que falta un criterio.
   */
  peso_activo: number;
  monto_total: number;
  activos: number;
  /** ⛔ `encendido` NO es «funciona»: exige que los pesos cierren y que haya importe. */
  estado: 'sin_configurar' | 'apagado' | 'encendido_incompleto' | 'encendido';
  pendientes: string[];
  /** Hoy `false` siempre: `computeRun` sólo paga `periodo='quincena'`. */
  entra_a_nomina: boolean;
}

export interface ObjetivoCriterioFila {
  bonus_id: string; nombre: string; metrica: string;
  peso_pct: number; umbral: number; comparador: string;
  valor: number | null;
  /**
   * ⛔ TERNARIO a propósito. En el Excel la celda vacía valía `NO CUMPLIDO` y el silencio
   * castigaba; acá `null` es «nadie lo resolvió» y suma a `sin_resolver_pct`, aparte.
   */
  cumplido: boolean | null;
  motivo: string | null;
  marcado_por: string | null;
  marcado_at: string | null;
  marca_motivo: string | null;
}

export interface ObjetivoFila {
  route_code: string; chofer: string | null; zona: string | null;
  /** ⛔ `null` cuando la ventana no cubre el mes: un 0 ahí afirma que la ruta no vendió. */
  dias_con_venta: number | null;
  dias_con_venta_motivo: string | null;
  /** ⭐ Separa «no alcanzó» de «está de baja»: la bandera `comisiona` es manual y no caduca. */
  ultima_actividad: string | null;
  dias_sin_actividad: number | null;
  criterios: ObjetivoCriterioFila[];
  alcanzado_pct: number;
  sin_resolver_pct: number;
  fallado_pct: number;
}

export interface ObjetivoResultado {
  anio: number; mes: number;
  desde: string | null; hasta: string | null; cerrado: boolean;
  /** `[RD.UI.1]` Hasta donde llega la FUENTE. `hasta` es el borde del mes, no la edad del dato. */
  fuente_hasta: string | null;
  config: ObjetivoConfig;
  filas: ObjetivoFila[];
  huecos: string[];
}

// ─────────────────────────────────────────────────────────────────────────────────────────
// `[RD.60]` El gasto renglón por renglón y la flota. Lo que el tablero muestra agregado, y
// lo que de verdad se sabe de cada camioneta.
// ─────────────────────────────────────────────────────────────────────────────────────────

export interface RouteProfitGastoRenglon {
  /** La llave real del renglón, del servidor — no una concatenación de campos. */
  id: string;
  fecha: string;
  dpto: string; dpto_norm: string; plaza: string | null;
  concepto: string; concepto_norm: string; familia: string;
  cuenta: string | null; cuenta_nombre: string | null;
  beneficiario: string | null;
  /** ⭐ A veces nombra la camioneta. Se muestra como texto; NO se parsea para inferir la ruta. */
  comentario: string | null;
  doc_tipo: string | null; doc_folio: string | null;
  importe: string;
}

export interface RouteProfitGasto {
  anio: number; period_no: number;
  date_from: string | null; date_to: string | null;
  renglones: RouteProfitGastoRenglon[];
  por_familia: { familia: string; lineas: number; importe: number }[];
  /** ⛔ El total es el de la QUINCENA, no el de los renglones visibles. */
  total: number;
  truncado: boolean;
  huecos: RouteProfitHueco[];
  /** `[RD.UI.1]` Hasta donde llega el dato. Timestamps del servidor -- nunca el reloj del navegador. */
  procedencia: { gasto_calculado_at: string | null; ultimo_movimiento: string | null };
}

export interface RouteProfitUnidad {
  route_code: string;
  plaza: string | null;
  chofer: string | null;
  placa: string | null; marca: string | null; modelo: string | null;
  anio: number | null; vin: string | null; aseguradora: string | null;
  odometro: string | null;
  ultimo_visto: string | null;
  dias_sin_reportar: number | null;
  aparatos: number;
  /** ⚠️ El nombre del rastreador trae OTRA placa que la del vehículo al que cuelga. */
  vinculo_sospechoso: boolean;
  nombre_tracker: string | null;
  /** Los campos de la ficha que están vacíos, enumerados: un NULL no se explica solo. */
  sin_capturar: string[];
}

export interface RouteProfitFlota {
  unidades: RouteProfitUnidad[];
  rutas_sin_gps: string[];
  huecos: RouteProfitHueco[];
  /** `[RD.UI.1]` Frescura del GPS: hasta cuando reporto el ultimo aparato, y cuantos siguen vivos. */
  procedencia: { gps_hasta: string | null; aparatos_reportando: number };
}

/** `[ICR.Z1.18]` Una presentación del producto en el buscador del folio (`factor` = piezas que trae; `null` = no se sabe). */
export interface BuscadorPresentacion {
  unidad: string;
  factor: number | null;
  es_nativa: boolean;
}

/** `[ICR.Z1.18]` Un producto del buscador del folio. ⛔ Ciego: sin existencia, teórico, conteos ni precio. */
export interface BuscadorProducto {
  product_id: string;
  nombre: string;
  marca: string | null;
  sku: string | null;
  barcode: string | null;
  presentaciones: BuscadorPresentacion[];
  en_este_anaquel: boolean;
  por: 'codigo' | 'nombre' | 'anaquel';
}

/** `[ICR.Z1.18]` La respuesta de `GET inventory/counts/:id/products/search`. */
export interface BuscadorDelFolioRespuesta {
  q: string;
  aisle_id: string | null;
  modo: 'busqueda' | 'anaquel' | 'nada';
  productos: BuscadorProducto[];
  total: number;
  total_es_minimo: boolean;
  aproximado: boolean;
  sugerencia: string | null;
  en_el_anaquel: number | null;
}
