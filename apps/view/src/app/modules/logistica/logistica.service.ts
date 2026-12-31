import { HttpClient, HttpParams } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable } from 'rxjs';
import { map } from 'rxjs/operators';
import { environment } from '../../../environments/environment';
import type {
  PagosDeLaCatorcena,
  KeplerTripList, NuevoEmbarqueHoja, GuiaRepartoBusqueda, GuiaRepartoHoja, GuiaRepartoViajes, TomaKeplerBody, TomaKeplerResultado, NuevaGuiaBody, RevisionGps, CompletarGuiaBody, GuiaCompletada, MismoViajeBody, MismoViajeGuardado, TripulacionGuardada, TripulacionGuiaBody, ReabrirGuiaBody, GuiaReabierta, LiberarGuiaBody, GuiaLiberada,
  CierreDeEmbarque, CerrarParadaBody, ParadaCierre, AltaRapidaBody, AltaRapidaResultado,
  ReporteDePagos, DesgloseDeOperacion,
  ResumenCostoUnidad, DetalleUnidadCosto, LineaGastoFlota, PeriodoCosto, AsignacionGasto, CambiosFicha, FichaUnidad,
  PresupuestoAnio, CeldaPresupuesto, NominaAdministrativaMes, LecturaOdometro, AlcanceBandeja,
  AyudanteExtra,
} from '@megadulces/contracts';
import { PARAM_CHOFER_VISTO } from '@megadulces/contracts';

/**
 * `[EMB.SIN-TRIPULACION]` El chofer que la pantalla tenía a la vista, como condición para guardar la
 * tripulación (va en la query, `PARAM_CHOFER_VISTO`): si otra persona ya lo cambió, la API responde 409 y
 * no escribe. null = la guía no tenía chofer. Sin `visto` no se manda y la API no compara.
 */
function conChoferVisto(visto: string | null | undefined): { params?: HttpParams } {
  return visto === undefined ? {} : { params: new HttpParams().set(PARAM_CHOFER_VISTO, visto ?? '') };
}

/** `[FCU]` La bandeja de gastos sin unidad: los renglones y las unidades a las que se pueden asignar. */
export interface PendientesCostoUnidad {
  periodo: PeriodoCosto;
  lineas: LineaGastoFlota[];
  unidades: Array<{ vehicle_id: string; nombre: string; plate: string; economic_number: string | null }>;
}

// ── Tipos ────────────────────────────────────────────────────────────────

export type VehicleStatus = 'disponible' | 'en_ruta' | 'mantenimiento' | 'baja';
export type DriverRole = 'chofer' | 'ayudante' | 'cargador';
export type DriverStatus = 'activo' | 'inactivo' | 'suspendido';
export type ShipmentStatus =
  | 'programado'
  | 'checklist_salida'
  | 'en_ruta'
  | 'entregado'
  | 'checklist_llegada'
  | 'costos_pendientes'
  | 'cerrado'
  | 'cancelado';
export type ShipmentType = 'entrega' | 'traspaso' | 'recoleccion';
export type GuideStatus = 'pendiente' | 'en_ruta' | 'entregada' | 'cancelada';
export type RecipientStatus = 'pendiente' | 'entregado' | 'no_entregado' | 'rechazado';
export type PeriodStatus = 'abierto' | 'calculado' | 'pagado' | 'cerrado';
export type LiquidationStatus = 'calculado' | 'revisado' | 'pagado' | 'anulado';
export type ConfigCategory = 'factor' | 'costo_km' | 'tarifa_maniobra' | 'viatico' | 'otro';

export interface Vehicle {
  economic_number?: string | null;
  vin?: string | null;
  engine_number?: string | null;
  color?: string | null;
  current_odometer?: number | null;
  id: string;
  plate: string;
  model?: string | null;
  brand?: string | null;
  year?: number | null;
  fuel_efficiency_km_l?: number | null;
  capacity_boxes?: number | null;
  capacity_kg?: number | null;
  status: VehicleStatus;
  active: boolean;
  notes?: string | null;
}

export type BloodType = 'O+' | 'O-' | 'A+' | 'A-' | 'B+' | 'B-' | 'AB+' | 'AB-';

export interface Driver {
  id: string;
  full_name: string;
  roles: DriverRole[];
  employee_type: 'interno' | 'externo';
  status: DriverStatus;
  nss?: string | null;
  phone?: string | null;
  emergency_contact?: string | null;
  emergency_phone?: string | null;
  user_id?: string | null;
  active: boolean;
  notes?: string | null;
  curp?: string | null;
  rfc?: string | null;
  blood_type?: BloodType | null;
  federal_license?: string | null;
  hire_date?: string | null;
  base_salary_biweekly?: number | null;
}

export interface ConfigItem {
  id: string;
  key: string;
  category: ConfigCategory;
  description?: string | null;
  value: number;
  unit?: string | null;
  active: boolean;
}

/** `[EMB.28.1]` Un cambio de tarifa en la bitácora (`logistics.tariff_changes`). */
export interface TariffChange {
  id: string;
  entity: 'route' | 'config';
  entity_id: string;
  entity_label: string;
  field: string;
  old_value: string | null;
  new_value: string | null;
  autorizado: boolean;
  changed_by_username: string | null;
  changed_at: string;
  /** `[EMB.49]` Desde qué día rige, si no es el del registro (YYYY-MM-DD). */
  effective_from?: string | null;
}

export interface Shipment {
  id: string;
  folio: string;
  shipment_date: string;
  vehicle_id?: string | null;
  route_id?: string | null;
  order_id?: string | null;
  origin?: string | null;
  destination?: string | null;
  actual_km?: number | null;
  freight_revenue: number;
  cargo_value: number;
  boxes_count: number;
  total_weight_kg: number;
  type: ShipmentType;
  status: ShipmentStatus;
  departure_at?: string | null;
  arrival_at?: string | null;
  closed_at?: string | null;
  notes?: string | null;
  /** EMB.12 — llave del viaje de Kepler que este embarque tomó (null = embarque propio de la app). */
  kepler_sucursal?: string | null;
  kepler_guia?: string | null;
  delivery_type?: 'route' | 'long_trip' | null;
  // Campos opcionales que vienen de JOIN (my-driver endpoint, ?include=...)
  vehicle_plate?: string | null;
  vehicle_model?: string | null;
  route_name?: string | null;
  order_code?: string | null;
  customer_name?: string | null;
}

// ── EMB.12 — «Nuevo embarque» desde Kepler ────────────────────────────────

// EMB.12 — «Nuevo embarque» desde Kepler: la forma la define el contrato compartido con el
// servidor (ADR-052). Se reexporta para que los componentes sigan importando de este servicio.
export type {
  KeplerTripRow, KeplerTripList, NuevoEmbarqueParada, NuevoEmbarqueHoja, TomaKeplerBody, TomaKeplerResultado,
} from '@megadulces/contracts';

export interface ShipmentsPage {
  items: Shipment[];
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
}

/** J13 — conteo por estado para la tira de status-chips. */
export interface ShipmentCounts {
  total: number;
  byStatus: Partial<Record<ShipmentStatus, number>>;
}

/** J.7.1 — pedido confirmed esperando shipment. */
export interface PendingOrder {
  id: string;
  code: string;
  created_at: string;
  confirmed_at: string | null;
  total: number;
  delivery_type: 'route' | 'long_trip';
  customer_id: string;
  customer_name: string | null;
  customer_code: string | null;
  warehouse_id: string;
  warehouse_name: string | null;
}

export interface GuideRecipient {
  id: string;
  guide_id: string;
  customer_id?: string | null;
  customer_name: string;
  address?: string | null;
  boxes_count: number;
  weight_kg: number;
  value: number;
  status: RecipientStatus;
  delivered_at?: string | null;
  delivered_to?: string | null;
  proof_photo_url?: string | null;
  gps_lat?: number | null;
  gps_lng?: number | null;
  notes?: string | null;
  /** LM-K / EMB.12 — el documento de Kepler de esta parada. */
  kepler_folio?: string | null;
  kepler_serie?: string | null;
  kepler_warehouse_code?: string | null;
}

export interface DeliveryGuide {
  id: string;
  number: string;
  shipment_id: string;
  type: string;
  status: GuideStatus;
  driver_id?: string | null;
  driver_commission: number;
  helper1_id?: string | null;
  helper1_commission: number;
  helper2_id?: string | null;
  helper2_commission: number;
  /** `[EMB.MAS-AYUDANTES]` Del ayudante 3 en adelante, en orden, con su comisión. Omitido = ninguno. */
  extra_helpers?: AyudanteExtra[];
  /** EMB.19 — el horario del que salieron los viáticos (`HH:MM:SS` como lo devuelve Postgres). */
  departure_time?: string | null;
  arrival_time?: string | null;
  overnight: boolean;
  per_diem_total: number;
  per_diem_breakdown?: any;
  notes?: string | null;
  recipients?: GuideRecipient[];
}

export interface ShipmentExpense {
  id?: string;
  shipment_id: string;
  fuel: number;
  tolls: number;
  lodging: number;
  parking: number;
  permits: number;
  repairs: number;
  external_helpers: number;
  handling: number;
  driver_per_diem: number;
  other: number;
  operating_subtotal: number;
  fixed_cost_per_km: number;
  total_cost: number;
  extras?: Array<{ label: string; amount: number }> | null;
  notes?: string | null;
}

export interface PayrollPeriod {
  id: string;
  number: number;
  year: number;
  start_date: string;
  end_date: string;
  payment_date: string;
  status: PeriodStatus;
  notes?: string | null;
}

export interface Liquidation {
  id: string;
  driver_id: string;
  driver_name?: string;
  employee_type?: string;
  period_id: string;
  per_diem_amount: number;
  commissions_amount: number;
  load_unload_amount: number;
  bonuses: number;
  deductions: number;
  subtotal: number;
  net_amount: number;
  status: LiquidationStatus;
  paid_at?: string | null;
  notes?: string | null;
}

export type AdjustmentType = 'anticipo' | 'prestamo' | 'multa' | 'falta' | 'bono';

export interface PayrollAdjustment {
  id: string;
  driver_id: string;
  driver_name?: string;
  period_id: string;
  type: AdjustmentType;
  amount: number;
  date: string;
  notes?: string | null;
  created_at?: string;
}

export interface CreateAdjustmentBody {
  driver_id: string;
  period_id: string;
  type: AdjustmentType;
  amount: number;
  date: string;
  notes?: string;
}

// ── J.8 (migración repo origen) ──────────────────────────────────────────

export type ChecklistType = 'salida' | 'llegada';
export type ChecklistStatus = 'pendiente' | 'completado';

export interface ChecklistItem {
  id: string;
  label: string;
  required?: boolean;
  group?: string;
}

export interface ChecklistResponse {
  ok: boolean;
  comment?: string;
  photo_url?: string;
}

export interface Checklist {
  id: string;
  shipment_id: string;
  type: ChecklistType;
  status: ChecklistStatus;
  items: ChecklistItem[];
  responses?: Record<string, ChecklistResponse> | null;
  driver_id?: string | null;
  signed_by_user_id?: string | null;
  completed_at?: string | null;
  notes?: string | null;
  created_at: string;
  updated_at: string;
}

export type PhotoCategory =
  | 'loading'
  | 'transit'
  | 'delivery'
  | 'incident'
  | 'checklist'
  | 'other';

export interface ShipmentPhoto {
  id: string;
  shipment_id: string;
  guide_id?: string | null;
  driver_id?: string | null;
  uploaded_by_user_id?: string | null;
  category: PhotoCategory;
  url: string;
  cloudinary_public_id?: string | null;
  description?: string | null;
  gps_lat?: number | null;
  gps_lng?: number | null;
  captured_at?: string | null;
  uploaded_at: string;
}

export interface UploadPhotoBody {
  shipment_id: string;
  category?: PhotoCategory;
  description?: string;
  image_base64?: string; // o data URL
  external_url?: string;
  cloudinary_public_id?: string;
  guide_id?: string;
  driver_id?: string;
  gps_lat?: number;
  gps_lng?: number;
  captured_at?: string;
}

// J.9 — Analytics overview (dashboard ops)
/** J14 — KPIs del dashboard con micro-gráficas. */
export interface KpiCard {
  value: number;
  /** `[FCO.R.1]` `null` = el periodo previo no tiene base: no hay cambio que dibujar. */
  delta_pct: number | null;
  series: number[];
}
/** `[FCO.R.1]` Cuántos embarques cerrados hay y cuántos traen flete y gasto capturados. */
export interface KpiCoverage {
  realized: number;
  with_revenue: number;
  with_expenses: number;
}
/** `[FCO.R.1]` Viajes de Kepler del rango (guía de embarque). */
export interface KeplerTripsCount {
  count: number;
  with_vehicle: number;
  vehicles: number;
}
export interface KpiCards {
  range: { from: string; to: string };
  currency: string;
  shipments: KpiCard;
  revenue: KpiCard;
  cost: KpiCard;
  margin: KpiCard & { pct: number };
  coverage: KpiCoverage;
  /** `null` = no se pudieron contar (nunca 0). */
  kepler_trips: KeplerTripsCount | null;
}

export interface AnalyticsOverview {
  period: { from: string | null; to: string | null };
  currency: string;
  shipments: {
    count: number;
    with_revenue: number;
    with_expenses: number;
    total_boxes: number;
    total_km: number;
    avg_km_per_shipment: number;
  };
  revenue: { freight: number; cargo_value_moved: number };
  cost: { total: number; operating: number; per_km: number };
  margin: { gross: number; gross_pct: number };
}

export interface ShipmentProfitabilityRow {
  id: string;
  folio: string;
  shipment_date: string;
  vehicle_plate?: string;
  route_name?: string;
  /** `[FCO.R.1]` El backend manda `actual_km` (decía `km`: la columna Km salía vacía). */
  actual_km: number | null;
  revenue: number;
  cost: number;
  margin: number;
  margin_pct: number;
  revenue_per_km?: number;
  cost_per_km?: number;
}

/**
 * `[FCO.R.1]` Los nombres son los que manda `fleetUtilization()` del backend. Esta interfaz
 * decía `shipments_count` y `margin`, que el backend nunca mandó: las columnas «Embarques» y
 * «Margen» de Dashboard y Reportes (y el PDF) salían vacías en las 58 unidades.
 */
export interface FleetUtilizationRow {
  vehicle_id: string;
  plate: string;
  model?: string;
  brand?: string;
  status?: string;
  shipments_realized: number;
  total_km: number;
  total_revenue: number;
  total_cost: number;
  gross_margin: number;
  margin_pct: number;
}

export interface PendingByRouteRow {
  route_id: string | null;
  route_name: string;
  orders_count: number;
  orders_confirmed: number;
  orders_pending_approval: number;
  /** `[FCO.R.1]` Pedidos ligados a su documento de Kepler: los únicos de los que se sabría si ya salieron. */
  orders_linked_kepler: number;
  /** Con impuestos (`commercial.orders.total` = subtotal + impuestos). */
  total_value: number;
  oldest_order_at: string;
}

export interface ExpenseRow {
  id: string;
  shipment_id: string;
  shipment_folio: string;
  shipment_date: string;
  destination?: string | null;
  actual_km?: number | null;
  shipment_status: string;
  vehicle_plate?: string | null;
  fuel: number;
  tolls: number;
  lodging: number;
  parking: number;
  permits: number;
  repairs: number;
  external_helpers: number;
  handling: number;
  driver_per_diem: number;
  other: number;
  operating_subtotal: number;
  fixed_cost_per_km: number;
  total_cost: number;
}

export interface ExpenseSummary {
  fuel: number;
  tolls: number;
  lodging: number;
  parking: number;
  permits: number;
  repairs: number;
  external_helpers: number;
  handling: number;
  driver_per_diem: number;
  other: number;
  operating_subtotal: number;
  total_cost: number;
  count: number;
}

// J.9.9 — Vehicle usage log
export interface VehicleUsageLog {
  id: string;
  vehicle_id: string;
  vehicle_plate?: string;
  vehicle_model?: string;
  driver_id?: string | null;
  driver_name?: string | null;
  shipment_id?: string | null;
  shipment_folio?: string | null;
  check_in_at: string;
  check_in_km: number;
  check_out_at?: string | null;
  check_out_km?: number | null;
  fuel_loaded_liters?: number | null;
  check_in_notes?: string | null;
  check_out_notes?: string | null;
  status: 'en_uso' | 'cerrado';
}

// J.9.9 — Vehicle maintenance
export interface VehicleMaintenance {
  id: string;
  vehicle_id: string;
  vehicle_plate?: string;
  vehicle_model?: string;
  type: 'preventivo' | 'correctivo' | 'inspeccion';
  service_date: string;
  km_at_service?: number | null;
  vendor?: string | null;
  description: string;
  cost: number;
  next_service_date?: string | null;
  next_service_km?: number | null;
  notes?: string | null;
}

// J.9.8 — routes (Comisiones por ruta)
export interface Route {
  id: string;
  name: string;
  origin?: string | null;
  destination?: string | null;
  estimated_km?: number | null;
  driver_commission: number;
  helper_commission: number;
  active: boolean;
  notes?: string | null;
  /** `[EMB.33]` Traslado local: la ruta no paga comisión (la guía va en $0). */
  sin_comision?: boolean;
}

export interface KpiSummary {
  period: { from: string; to: string };
  shipments: {
    total: number;
    cerrados: number;
    cancelados: number;
    activos: number;
  };
  operations: {
    km_total: number;
    cajas: number;
  };
  financial: {
    revenue: number;
    total_costos: number;
    combustible: number;
    casetas: number;
    comisiones: number;
    viaticos: number;
    margen: number;
    costo_promedio_km: number;
  };
}

export interface CalculatePeriodResult {
  period_id: string;
  period: string;
  liquidations_processed: number;
  results: Array<{
    driver_id: string;
    full_name: string;
    subtotal: number;
    net_amount: number;
    action: 'created' | 'updated';
  }>;
}

// ── J12.0 Carta Porte ──────────────────────────────────────────────────────
export interface EmisorProfile {
  id?: string;
  rfc: string;
  legal_name: string;
  regimen_fiscal: string;
  cp_expedicion: string;
  sct_permit_type?: string | null;
  sct_permit_number?: string | null;
  fiscal_address?: Record<string, unknown> | null;
}
export interface CartaPorteGap {
  field: string;
  detail: string;
}
export type CartaPorteStatus = 'borrador' | 'timbrado' | 'cancelado' | 'error';
export interface CartaPorteDocument {
  id: string;
  shipment_id: string;
  cfdi_type: 'traslado' | 'ingreso';
  status: CartaPorteStatus;
  uuid_fiscal?: string | null;
  serie?: string | null;
  folio?: string | null;
  total_distance_km?: number | null;
  pac_provider?: string | null;
  error_message?: string | null;
  stamped_at?: string | null;
  created_at: string;
}

export interface CustomerLite {
  id: string;
  code: string;
  name: string;
  billing_address?: Record<string, any> | null;
  shipping_address?: Record<string, any> | null;
}

export interface OrderLite {
  id: string;
  code: string;
  total: number;
  status: string;
}

// ── J12.1 Rastreo en vivo ───────────────────────────────────────────────────
export interface LiveShipment {
  shipment_id: string;
  folio: string;
  destination?: string | null;
  driver_name: string;
  vehicle_plate?: string | null;
  lat: number;
  lng: number;
  accuracy_m?: number | null;
  captured_at: string;
}

// ── LT Rastreo de flota GPS ──────────────────────────────────────────────────
export type TrackerStatus = 'moving' | 'stopped' | 'offline' | 'unknown';

export interface TrackerLive {
  id: string;
  imei: string;
  external_name: string | null;
  protocol: string | null;
  route_code: string | null;
  route_number: number | null;
  vendor_name: string | null;
  vehicle_id: string | null;
  vehicle_plate: string | null;
  last_lat: number | null;
  last_lng: number | null;
  last_speed_kmh: number | null;
  last_heading: number | null;
  last_ignition: boolean | null;
  last_status: TrackerStatus | null;
  last_status_text: string | null;
  last_seen_at: string | null;
  last_synced_at: string | null;
}

// ── LTV.19 Cockpit de flota del día (Mapa en Vivo) ───────────────────────────
export interface FleetCockpitUnit {
  vehicle_id: string;
  vehicle_plate: string | null;
  route_number: number | null;
  km_driven: number;
  moving_min: number;
  stopped_min: number;
  idle_min: number;
  offline_min: number;
  dead_min: number;
  dead_stops: number;
  off_store_stops: number;
  customer_stops: number;
  store_stops: number;
  stops_count: number;
  first_move_at: string | null;
  last_stop_at: string | null;
  work_min: number | null;
  max_speed_kmh: number | null;
  speeding: boolean;
  liters: number;
  fuel_cost: number;
  km_per_liter: number | null;
  cost_per_km: number | null;
}
export interface FleetDeadStop {
  vehicle_id: string;
  vehicle_plate: string | null;
  route_number: number | null;
  lat: number;
  lng: number;
  arrived_at: string;
  left_at: string | null;
  minutes: number;
}
export interface FleetCockpitBundle {
  date: string;
  units: FleetCockpitUnit[];
  dead_stops: FleetDeadStop[];
  totals: {
    units: number;
    km: number;
    idle_min: number;
    dead_min: number;
    liters: number;
    fuel_cost: number;
    off_store_stops: number;
  };
}

export interface FleetAlertRow {
  id: string;
  tracker_id: string;
  vehicle_id: string | null;
  kind: 'offline' | 'speed';
  severity: 'warn' | 'danger';
  message: string;
  value: number | null;
  status: 'open' | 'ack' | 'resolved';
  external_name: string | null;
  route_code: string | null;
  first_seen_at: string;
  last_seen_at: string;
}

export interface RouteAdherence {
  vehicle_id: string;
  day: string;
  route_ids: string[];
  evaluable: boolean;
  planned_count: number;
  planned_with_coords: number;
  visited_count: number;
  captured_count: number;
  skipped_count: number;
  off_route_count: number;
  coverage_pct: number | null;
  planned: Array<{ customer_id: string; code: string | null; name: string | null; visit_sequence: number | null; has_coords: boolean; lat: number | null; lng: number | null; visited: boolean; captured: boolean }>;
  skipped: Array<{ customer_id: string; code: string | null; name: string | null }>;
  off_route_stops: Array<{ arrived_at: string; minutes: number; lat: number; lng: number }>;
}

// ── LTV.16 Detalle de auditoría de un vehículo/día (traza + tickets ubicados) ─
export interface AuditPathPoint {
  lat: number;
  lng: number;
  captured_at: string;
  speed_kmh: number | null;
}
export interface AuditStop {
  seq: number;
  arrived_at: string;
  left_at: string;
  minutes: number;
  lat: number;
  lng: number;
  matched_store_id: string | null;
  store_name: string | null;
  in_plan: boolean;
  kind: 'plan_store' | 'off_route' | 'unmatched';
}

export interface AuditRoute {
  coordinates: [number, number][]; // [lng, lat] (orden GeoJSON)
  low_confidence: boolean;
  point_count: number;
}
export interface AuditTicket {
  id: string;
  ticket_type: 'venta' | 'carga' | 'combustible';
  ticket_time: string | null;
  ticket_date: string;
  total: number | null;
  corte_number: string | null;
  reference: string | null;
  liters: number | null;
  photo_url: string | null;
  photo_preview_url: string | null;
  created_at: string;
  route_code: string;
  at_lat: number | null;
  at_lng: number | null;
  gps_gap_min: number | null;
  near_store_name: string | null;
  located: boolean;
}
export interface VehicleAuditDetail {
  vehicle_id: string;
  day: string;
  route_numbers: number[];
  path: AuditPathPoint[];
  stops: AuditStop[];
  tickets: AuditTicket[];
}

export interface FleetAdherenceRow extends RouteAdherence {
  vehicle_plate: string | null;
  route_number: number | null;
}

/** Multi-ruta — bundle geográfico por unidad para el mapa principal de auditoría. */
export interface FleetAuditUnit {
  vehicle_id: string;
  vehicle_plate: string | null;
  route_number: number | null;
  coverage_pct: number | null;
  visited_count: number;
  planned_with_coords: number;
  planned: RouteAdherence['planned'];
  path: AuditPathPoint[];
  stops: AuditStop[];
  tickets: AuditTicket[];
  // Venta real de la ruta ese día (fuente = ventas-por-ruta: v_route_sales_lines).
  sales_docs: number;
  sales_total: number;
  sales_units: number;
  located_sales: LocatedSale[]; // ventas ubicadas por hora vs GPS (B/C)
}

export interface LocatedSale {
  consecutivo: string;
  source_branch: string;
  ts: string | null;
  hora: string | null;
  total: number;
  units: number;
  cliente: string | null;
  at_lat: number | null;
  at_lng: number | null;
  gps_gap_min: number | null;
  near_store_id: string | null;
  near_store_name: string | null;
  located: boolean;
  source: string;
}

export interface AdherenceDiagnostic {
  positions_day: number;
  last_position_at: string | null;
  route_trucks: number;
  trucks_with_activity: number;
  store_stops_built: number;
  stores_with_route: number;
  reason: string;
}

export interface TrackerHistoryPoint {
  captured_at: string;
  lat: number;
  lng: number;
  speed_kmh: number | null;
  heading: number | null;
  ignition: boolean | null;
  status: TrackerStatus | null;
}

// ── LTV.0 Viajes/paradas + LTV.5 Productividad ───────────────────────────────
export interface VehicleDaySummary {
  vehicle_id: string;
  vehicle_plate: string | null;
  day: string;
  km_driven: number;
  moving_min: number;
  stopped_min: number;
  offline_min: number;
  stops_count: number;
  customer_stops: number;
  first_move_at: string | null;
  last_stop_at: string | null;
  max_speed_kmh: number | null;
}

export interface FleetProductivityRow {
  vehicle_id: string;
  vehicle_plate: string | null;
  day: string;
  km_driven: number;
  moving_min: number;
  stopped_min: number;
  dead_min: number;
  offline_min: number;
  stops_count: number;
  customer_stops: number;
  dead_stops: number;
  km_per_customer_stop: number | null;
  store_stops: number;
  captured_stops: number;
  uncaptured_stops: number;
}

export interface VehicleStop {
  id: string;
  vehicle_id: string;
  arrived_at: string;
  left_at: string;
  minutes: number;
  lat: number;
  lng: number;
  matched_customer_id: string | null;
  matched_store_id: string | null;
  match_distance_m: number | null;
  is_customer: boolean;
  customer_name: string | null;
  customer_code: string | null;
  store_name: string | null;
  captured: boolean;
}

export interface RebuildResult {
  vehicle_id: string;
  day: string;
  fixes: number;
  stops: number;
  customer_stops: number;
  km_driven: number;
}

@Injectable({ providedIn: 'root' })
export class LogisticaService {
  private readonly http = inject(HttpClient);
  private readonly base = `${environment.apiUrl}/logistics`;

  // ── Config ───────────────────────────────────────────────────────────────
  listConfig(category?: ConfigCategory, active?: boolean): Observable<ConfigItem[]> {
    let p = new HttpParams();
    if (category) p = p.set('category', category);
    if (active !== undefined) p = p.set('active', String(active));
    return this.http.get<ConfigItem[]>(`${this.base}/config`, { params: p });
  }
  createConfig(body: Partial<ConfigItem>) {
    return this.http.post<ConfigItem>(`${this.base}/config`, body);
  }
  updateConfig(id: string, body: Partial<ConfigItem>) {
    return this.http.patch<ConfigItem>(`${this.base}/config/${id}`, body);
  }
  deleteConfig(id: string) {
    return this.http.delete<{ deleted: boolean }>(`${this.base}/config/${id}`);
  }

  // J.9.8 — Routes (Comisiones por ruta)
  listRoutes(opts: { active?: boolean; search?: string } = {}): Observable<Route[]> {
    let p = new HttpParams();
    if (opts.active !== undefined) p = p.set('active', String(opts.active));
    if (opts.search) p = p.set('search', opts.search);
    return this.http.get<Route[]>(`${this.base}/config/routes/list`, { params: p });
  }
  createRoute(body: Partial<Route>) {
    return this.http.post<Route>(`${this.base}/config/routes`, body);
  }
  updateRoute(id: string, body: Partial<Route>) {
    return this.http.patch<Route>(`${this.base}/config/routes/${id}`, body);
  }
  deleteRoute(id: string) {
    return this.http.delete<{ deleted: boolean }>(`${this.base}/config/routes/${id}`);
  }

  // ── Fleet: vehicles ──────────────────────────────────────────────────────
  listVehicles(opts: { active?: boolean; status?: string } = {}): Observable<Vehicle[]> {
    let p = new HttpParams();
    if (opts.active !== undefined) p = p.set('active', String(opts.active));
    if (opts.status) p = p.set('status', opts.status);
    return this.http.get<Vehicle[]>(`${this.base}/fleet/vehicles`, { params: p });
  }
  getVehicle(id: string) {
    return this.http.get<Vehicle>(`${this.base}/fleet/vehicles/${id}`);
  }
  createVehicle(body: Partial<Vehicle>) {
    return this.http.post<Vehicle>(`${this.base}/fleet/vehicles`, body);
  }
  updateVehicle(id: string, body: Partial<Vehicle>) {
    return this.http.patch<Vehicle>(`${this.base}/fleet/vehicles/${id}`, body);
  }
  deleteVehicle(id: string) {
    return this.http.delete<{ deleted: boolean }>(`${this.base}/fleet/vehicles/${id}`);
  }

  // ── Fleet: drivers ───────────────────────────────────────────────────────
  listDrivers(opts: { active?: boolean; role?: DriverRole; search?: string } = {}): Observable<Driver[]> {
    let p = new HttpParams();
    if (opts.active !== undefined) p = p.set('active', String(opts.active));
    if (opts.role) p = p.set('role', opts.role);
    if (opts.search) p = p.set('search', opts.search);
    return this.http.get<Driver[]>(`${this.base}/fleet/drivers`, { params: p });
  }
  createDriver(body: Partial<Driver>) {
    return this.http.post<Driver>(`${this.base}/fleet/drivers`, body);
  }
  /** `[EMB.32]` Alta rápida de ayudante o cargador desde la guía o el cierre (no duplica). */
  altaRapidaPersona(body: AltaRapidaBody) {
    return this.http.post<AltaRapidaResultado>(`${this.base}/fleet/drivers/alta-rapida`, body);
  }
  updateDriver(id: string, body: Partial<Driver>) {
    return this.http.patch<Driver>(`${this.base}/fleet/drivers/${id}`, body);
  }
  deleteDriver(id: string) {
    return this.http.delete<{ deleted: boolean }>(`${this.base}/fleet/drivers/${id}`);
  }

  // J.9.9 — Vehicle usage (check-in / check-out)
  vehicleCheckIn(body: { vehicle_id: string; driver_id?: string; shipment_id?: string; check_in_km: number; check_in_notes?: string }) {
    return this.http.post<VehicleUsageLog>(`${this.base}/fleet/usage/check-in`, body);
  }
  vehicleCheckOut(usageId: string, body: { check_out_km: number; fuel_loaded_liters?: number; check_out_notes?: string }) {
    return this.http.post<VehicleUsageLog>(`${this.base}/fleet/usage/${usageId}/check-out`, body);
  }
  listVehicleUsage(opts: { vehicle_id?: string; status?: string; limit?: number } = {}): Observable<VehicleUsageLog[]> {
    let p = new HttpParams();
    Object.entries(opts).forEach(([k, v]) => { if (v !== undefined && v !== null && v !== '') p = p.set(k, String(v)); });
    return this.http.get<VehicleUsageLog[]>(`${this.base}/fleet/usage`, { params: p });
  }

  // J.9.9 — Vehicle maintenance
  createMaintenance(body: Partial<VehicleMaintenance>) {
    return this.http.post<VehicleMaintenance>(`${this.base}/fleet/maintenance`, body);
  }
  listMaintenance(opts: { vehicle_id?: string; type?: string; limit?: number } = {}): Observable<VehicleMaintenance[]> {
    let p = new HttpParams();
    Object.entries(opts).forEach(([k, v]) => { if (v !== undefined && v !== null && v !== '') p = p.set(k, String(v)); });
    return this.http.get<VehicleMaintenance[]>(`${this.base}/fleet/maintenance`, { params: p });
  }
  deleteMaintenance(id: string) {
    return this.http.delete<{ deleted: boolean }>(`${this.base}/fleet/maintenance/${id}`);
  }

  // ── Shipments + state machine ────────────────────────────────────────────
  listShipments(opts: {
    status?: ShipmentStatus;
    vehicle_id?: string;
    driver_id?: string;
    order_id?: string;
    from?: string;
    to?: string;
    page?: number;
    pageSize?: number;
  } = {}): Observable<ShipmentsPage> {
    let p = new HttpParams();
    Object.entries(opts).forEach(([k, v]) => { if (v !== undefined && v !== null && v !== '') p = p.set(k, String(v)); });
    return this.http.get<ShipmentsPage>(`${this.base}/shipments`, { params: p });
  }
  /** J13 — conteo de shipments por estado (alimenta la tira de status-chips). */
  shipmentCounts(opts: {
    vehicle_id?: string;
    driver_id?: string;
    order_id?: string;
    from?: string;
    to?: string;
  } = {}): Observable<ShipmentCounts> {
    let p = new HttpParams();
    Object.entries(opts).forEach(([k, v]) => { if (v !== undefined && v !== null && v !== '') p = p.set(k, String(v)); });
    return this.http.get<ShipmentCounts>(`${this.base}/shipments/counts`, { params: p });
  }
  /**
   * J.7.1 — pedidos confirmed sin shipment activo asociado (bandeja de logística).
   * Devuelve array directo (no paginado — la cola raramente excede decenas).
   */
  listPendingOrders(): Observable<PendingOrder[]> {
    return this.http.get<PendingOrder[]>(`${this.base}/shipments/pending-orders`);
  }
  /** J.9.7 — shipments del chofer logueado (mobile-first). */
  listMyDriverShipments(opts: { status?: ShipmentStatus; from?: string; to?: string } = {}): Observable<Shipment[]> {
    let p = new HttpParams();
    Object.entries(opts).forEach(([k, v]) => { if (v !== undefined && v !== null && v !== '') p = p.set(k, String(v)); });
    return this.http.get<Shipment[]>(`${this.base}/shipments/my-driver`, { params: p });
  }
  getShipment(id: string) {
    return this.http.get<Shipment>(`${this.base}/shipments/${id}`);
  }
  createShipment(body: Partial<Shipment>) {
    return this.http.post<Shipment>(`${this.base}/shipments`, body);
  }

  // ── EMB.12 — «Nuevo embarque» toma el viaje de Kepler ────────────────────
  /** Viajes (guías) de Kepler de un día, con si ya se tomaron en la Suite y a dónde van. */
  listKeplerTrips(opts: { fecha?: string; sucursal?: string | null; solo_sin_tomar?: boolean; limit?: number } = {}) {
    let p = new HttpParams().set('limit', String(opts.limit ?? 200));
    if (opts.fecha) p = p.set('fecha', opts.fecha);
    if (opts.sucursal) p = p.set('sucursal', opts.sucursal);
    if (opts.solo_sin_tomar) p = p.set('solo_sin_tomar', 'true');
    return this.http.get<KeplerTripList>(`${this.base}/erp-shipments/trips`, { params: p });
  }
  /** La hoja de un viaje de Kepler: lo que ya capturó almacén + tarifa sugerida + si ya se tomó. */
  getNuevoEmbarque(sucursal: string, guia: string) {
    return this.http.get<NuevoEmbarqueHoja>(
      `${this.base}/erp-shipments/trips/${encodeURIComponent(sucursal)}/${encodeURIComponent(guia)}/nuevo-embarque`);
  }
  /** `[EMB.56]` Los viajes del día (de la sucursal de quien entra), para imprimir la guía de reparto. */
  getGuiaRepartoViajes(fecha: string) {
    return this.http.get<GuiaRepartoViajes>(`${this.base}/guia-reparto/viajes`, { params: new HttpParams().set('fecha', fecha) });
  }
  /** `[EMB.56]` Una guía por su número (para reimprimirla). Puede dar varios viajes: el número es por sucursal. */
  buscarGuiaReparto(guia: string) {
    return this.http.get<GuiaRepartoBusqueda>(`${this.base}/guia-reparto/buscar`, { params: new HttpParams().set('guia', guia) });
  }
  /** `[EMB.56]` La guía de reparto de un viaje: paradas en orden, domicilio, bultos y folios. Sin importes. */
  getGuiaReparto(sucursal: string, guia: string) {
    return this.http.get<GuiaRepartoHoja>(`${this.base}/guia-reparto/${encodeURIComponent(sucursal)}/${encodeURIComponent(guia)}`);
  }
  /** Crea el embarque con la llave de la guía + la guía de entrega + un destinatario por parada. */
  createShipmentFromKepler(sucursal: string, guia: string, body: TomaKeplerBody) {
    return this.http.post<TomaKeplerResultado>(
      `${this.base}/shipments/from-kepler/${encodeURIComponent(sucursal)}/${encodeURIComponent(guia)}`, body);
  }
  updateShipment(id: string, body: Partial<Shipment>) {
    return this.http.patch<Shipment>(`${this.base}/shipments/${id}`, body);
  }
  shipmentDepart(id: string) { return this.http.post<Shipment>(`${this.base}/shipments/${id}/depart`, {}); }
  shipmentDeliver(id: string) { return this.http.post<Shipment>(`${this.base}/shipments/${id}/deliver`, {}); }
  shipmentClose(id: string) { return this.http.post<Shipment>(`${this.base}/shipments/${id}/close`, {}); }
  shipmentCancel(id: string, reason?: string) {
    return this.http.post<Shipment>(`${this.base}/shipments/${id}/cancel`, { reason });
  }
  deleteShipment(id: string) { return this.http.delete<{ deleted: boolean }>(`${this.base}/shipments/${id}`); }
  // J.8 — transiciones nuevas del state machine extendido
  shipmentStartSalidaChecklist(id: string) {
    return this.http.post<Shipment>(`${this.base}/shipments/${id}/start-salida-checklist`, {});
  }
  shipmentStartLlegadaChecklist(id: string) {
    return this.http.post<Shipment>(`${this.base}/shipments/${id}/start-llegada-checklist`, {});
  }
  shipmentMarkCostsPending(id: string) {
    return this.http.post<Shipment>(`${this.base}/shipments/${id}/mark-costs-pending`, {});
  }

  // ── J.8 Checklists ───────────────────────────────────────────────────────
  getChecklistTemplate(type: 'salida' | 'llegada') {
    return this.http.get<{ type: 'salida' | 'llegada'; items: ChecklistItem[] }>(
      `${this.base}/checklists/template/${type}`,
    );
  }
  createChecklist(body: {
    shipment_id: string;
    type: 'salida' | 'llegada';
    items: ChecklistItem[];
    driver_id?: string;
  }) {
    return this.http.post<Checklist>(`${this.base}/checklists`, body);
  }
  listChecklistsByShipment(shipmentId: string): Observable<Checklist[]> {
    return this.http.get<Checklist[]>(`${this.base}/checklists/shipment/${shipmentId}`);
  }
  getChecklist(id: string) {
    return this.http.get<Checklist>(`${this.base}/checklists/${id}`);
  }
  completeChecklist(id: string, body: { responses: Record<string, ChecklistResponse>; notes?: string }) {
    return this.http.post<Checklist>(`${this.base}/checklists/${id}/complete`, body);
  }

  // ── J.8 Photos ───────────────────────────────────────────────────────────
  uploadPhoto(body: UploadPhotoBody) {
    return this.http.post<ShipmentPhoto>(`${this.base}/photos`, body);
  }
  listPhotosByShipment(shipmentId: string, category?: PhotoCategory): Observable<ShipmentPhoto[]> {
    let p = new HttpParams();
    if (category) p = p.set('category', category);
    return this.http.get<ShipmentPhoto[]>(`${this.base}/photos/shipment/${shipmentId}`, { params: p });
  }
  listPhotosByGuide(guideId: string): Observable<ShipmentPhoto[]> {
    return this.http.get<ShipmentPhoto[]>(`${this.base}/photos/guide/${guideId}`);
  }
  deletePhoto(id: string) {
    return this.http.delete<{ deleted: boolean }>(`${this.base}/photos/${id}`);
  }

  // ── J.8 Reports ──────────────────────────────────────────────────────────
  shipmentPdfUrl(id: string): string {
    return `${this.base}/reports/shipment/${id}/pdf`;
  }
  kpiSummary(from?: string, to?: string): Observable<KpiSummary> {
    let p = new HttpParams();
    if (from) p = p.set('from', from);
    if (to) p = p.set('to', to);
    return this.http.get<KpiSummary>(`${this.base}/reports/kpi`, { params: p });
  }
  kpiPdfUrl(from?: string, to?: string): string {
    const params: string[] = [];
    if (from) params.push(`from=${from}`);
    if (to) params.push(`to=${to}`);
    return `${this.base}/reports/kpi/pdf${params.length ? '?' + params.join('&') : ''}`;
  }
  downloadShipmentPdf(id: string): Observable<Blob> {
    return this.http.get(`${this.base}/reports/shipment/${id}/pdf`, { responseType: 'blob' });
  }
  downloadKpiPdf(from?: string, to?: string): Observable<Blob> {
    let p = new HttpParams();
    if (from) p = p.set('from', from);
    if (to) p = p.set('to', to);
    return this.http.get(`${this.base}/reports/kpi/pdf`, { params: p, responseType: 'blob' });
  }

  // ── J.9 Analytics (Dashboard ops) ────────────────────────────────────────
  analyticsOverview(from?: string, to?: string): Observable<AnalyticsOverview> {
    let p = new HttpParams();
    if (from) p = p.set('from', from);
    if (to) p = p.set('to', to);
    return this.http.get<AnalyticsOverview>(`${this.base}/analytics/overview`, { params: p });
  }
  /** J14 — KPIs del dashboard con value + delta% + serie diaria para micro-gráficas. */
  analyticsKpiCards(from?: string, to?: string): Observable<KpiCards> {
    let p = new HttpParams();
    if (from) p = p.set('from', from);
    if (to) p = p.set('to', to);
    return this.http.get<KpiCards>(`${this.base}/analytics/kpi-cards`, { params: p });
  }
  shipmentProfitability(opts: {
    from?: string; to?: string; vehicle_id?: string; route_id?: string; limit?: number;
  } = {}): Observable<ShipmentProfitabilityRow[]> {
    let p = new HttpParams();
    Object.entries(opts).forEach(([k, v]) => { if (v !== undefined && v !== null && v !== '') p = p.set(k, String(v)); });
    return this.http.get<ShipmentProfitabilityRow[]>(`${this.base}/analytics/shipment-profitability`, { params: p });
  }
  fleetUtilization(from?: string, to?: string): Observable<FleetUtilizationRow[]> {
    let p = new HttpParams();
    if (from) p = p.set('from', from);
    if (to) p = p.set('to', to);
    return this.http.get<FleetUtilizationRow[]>(`${this.base}/analytics/fleet-utilization`, { params: p });
  }
  pendingByRoute(): Observable<PendingByRouteRow[]> {
    return this.http.get<PendingByRouteRow[]>(`${this.base}/analytics/pending-by-route`);
  }

  // ── `[CGU.5]` Costo por GUÍA del ERP ─────────────────────────────────────
  //
  // Tres niveles: las guías con su costo atribuido → esa guía concepto por concepto → los
  // renglones de póliza reales. Sólo los dos primeros son atribuidos; el tercero es dinero
  // tal cual lo asentó Contabilidad.
  //
  // ⚠️ `costo` puede venir `null` y eso NO es cero: significa que no se registró gasto para ese
  // canal en esa ventana. La pantalla tiene que pintarlo como "sin medir", porque un 0 dice
  // "ese viaje fue gratis" — y de ahí sale un ROI infinito.
  /** El catálogo de TODO el filtro en un viaje: tipos de gasto, sucursales y unidades. */
  guideCostFiltros(opts: { from?: string; to?: string; canal?: string } = {})
    : Observable<GuideCostFiltros> {
    let p = new HttpParams();
    Object.entries(opts).forEach(([k, v]) => {
      if (v !== undefined && v !== null && v !== '') p = p.set(k, String(v));
    });
    return this.http.get<GuideCostFiltros>(
      `${this.base}/erp-shipments/costs/filtros`, { params: p });
  }
  guideCosts(opts: {
    from?: string; to?: string; canal?: string; sucursal?: string; concepto?: string;
    unidad?: string; guia?: string; min_costo?: number; solo_sin_costo?: boolean;
    orden?: string; limit?: number;
  } = {})
    : Observable<GuideCostList> {
    let p = new HttpParams();
    Object.entries(opts).forEach(([k, v]) => {
      if (v !== undefined && v !== null && v !== '') p = p.set(k, String(v));
    });
    return this.http.get<GuideCostList>(`${this.base}/erp-shipments/costs`, { params: p });
  }
  guideCostBreakdown(sucursal: string, guia: string, from?: string, to?: string)
    : Observable<GuideCostBreakdown> {
    let p = new HttpParams();
    if (from) p = p.set('from', from);
    if (to) p = p.set('to', to);
    return this.http.get<GuideCostBreakdown>(
      `${this.base}/erp-shipments/costs/${encodeURIComponent(sucursal)}/${encodeURIComponent(guia)}`,
      { params: p });
  }
  guideCostLines(sucursal: string, guia: string, concepto: string, from?: string, to?: string)
    : Observable<GuideCostLines> {
    let p = new HttpParams();
    if (from) p = p.set('from', from);
    if (to) p = p.set('to', to);
    return this.http.get<GuideCostLines>(
      `${this.base}/erp-shipments/costs/${encodeURIComponent(sucursal)}/`
      + `${encodeURIComponent(guia)}/${encodeURIComponent(concepto)}`, { params: p });
  }

  // ── J.9 Expenses summary (Costs page KPI) ────────────────────────────────
  expensesSummary(from?: string, to?: string): Observable<ExpenseSummary> {
    let p = new HttpParams();
    if (from) p = p.set('from', from);
    if (to) p = p.set('to', to);
    return this.http.get<ExpenseSummary>(`${this.base}/expenses/summary`, { params: p });
  }
  listExpenses(opts: { from?: string; to?: string; limit?: number } = {}): Observable<ExpenseRow[]> {
    let p = new HttpParams();
    Object.entries(opts).forEach(([k, v]) => { if (v !== undefined && v !== null && v !== '') p = p.set(k, String(v)); });
    return this.http.get<ExpenseRow[]>(`${this.base}/expenses`, { params: p });
  }

  // ── Guides + recipients ──────────────────────────────────────────────────
  listGuides(shipmentId?: string): Observable<DeliveryGuide[]> {
    let p = new HttpParams();
    if (shipmentId) p = p.set('shipment_id', shipmentId);
    return this.http.get<DeliveryGuide[]>(`${this.base}/guides`, { params: p });
  }
  getGuide(id: string) {
    return this.http.get<DeliveryGuide>(`${this.base}/guides/${id}`);
  }
  /** EMB.19 — sólo tripulación y horario: comisión y viáticos los calcula la API. */
  createGuide(body: NuevaGuiaBody) {
    return this.http.post<DeliveryGuide>(`${this.base}/guides`, body);
  }
  /** EMB.22 — completar UNA vez la guía de un viaje de Kepler (tripulación y horario). `visto`: `conChoferVisto`. */
  completeGuide(id: string, body: CompletarGuiaBody, visto?: string | null) {
    return this.http.post<GuiaCompletada>(`${this.base}/guides/${id}/complete`, body, conChoferVisto(visto));
  }
  /** `[CML.J]` Confirmar (o deshacer con `null`) que la guía es el mismo viaje que otra: se paga una vez. */
  confirmSameTrip(id: string, body: MismoViajeBody) {
    return this.http.post<MismoViajeGuardado>(`${this.base}/guides/${id}/mismo-viaje`, body);
  }
  /** `[CML.HV]` Al salir: la tripulación sola, sin horario (no calcula nada; se corrige hasta el horario). `visto`: `conChoferVisto`. */
  saveGuideCrew(id: string, body: TripulacionGuiaBody, visto?: string | null) {
    return this.http.post<TripulacionGuardada>(`${this.base}/guides/${id}/tripulacion`, body, conChoferVisto(visto));
  }
  /** `[CML.5]` Liberar de la bandeja un viaje cerrado que no cuadró, con motivo: el reporte lo paga. */
  releaseGuide(id: string, body: LiberarGuiaBody) {
    return this.http.post<GuiaLiberada>(`${this.base}/guides/${id}/liberar`, body);
  }
  /** `[CML.K]` Reabrir un viaje cerrado, con motivo: borra horario y montos calculados. */
  reopenGuide(id: string, body: ReabrirGuiaBody) {
    return this.http.post<GuiaReabierta>(`${this.base}/guides/${id}/reabrir`, body);
  }
  updateGuide(id: string, body: Partial<DeliveryGuide>) {
    return this.http.patch<DeliveryGuide>(`${this.base}/guides/${id}`, body);
  }
  deleteGuide(id: string) {
    return this.http.delete<{ deleted: boolean }>(`${this.base}/guides/${id}`);
  }
  addRecipient(guideId: string, body: Partial<GuideRecipient> & { customer_name: string }) {
    return this.http.post<GuideRecipient>(`${this.base}/guides/${guideId}/recipients`, body);
  }
  markRecipientDelivered(recipientId: string, body: Partial<GuideRecipient>) {
    return this.http.post<GuideRecipient>(`${this.base}/guides/recipients/${recipientId}/deliver`, body);
  }
  removeRecipient(recipientId: string) {
    return this.http.delete<{ deleted: boolean }>(`${this.base}/guides/recipients/${recipientId}`);
  }

  // ── EMB.24–27 Cierre del viaje (ADR-091) ────────────────────────────────
  getCierre(shipmentId: string) {
    return this.http.get<CierreDeEmbarque>(`${this.base}/trip-closure/shipments/${shipmentId}`);
  }
  cerrarParada(recipientId: string, body: CerrarParadaBody) {
    return this.http.post<ParadaCierre>(`${this.base}/trip-closure/paradas/${recipientId}/cierre`, body);
  }
  setCargadores(shipmentId: string, driverIds: string[]) {
    return this.http.put<CierreDeEmbarque>(`${this.base}/trip-closure/shipments/${shipmentId}/cargadores`, { driver_ids: driverIds });
  }

  // ── `[EMB.47]` Logística › Pagos de viaje ───────────────────────────────
  /** La catorcena operación por operación: cajas, quién fue y cuánto le toca a cada quien. */
  getReportePagos(corte?: { desde: string; hasta: string }, sucursal?: string | null): Observable<ReporteDePagos> {
    let p = new HttpParams();
    if (corte) p = p.set('desde', corte.desde).set('hasta', corte.hasta);
    if (sucursal) p = p.set('sucursal', sucursal);
    return this.http.get<ReporteDePagos>(`${this.base}/trip-closure/reporte`, { params: p });
  }
  /** `[EMB.50]` Una operación documento por documento: cajas, quién surtió/checó/embarcó, recepción. */
  getDesgloseOperacion(sucursal: string, guia: string): Observable<DesgloseDeOperacion> {
    return this.http.get<DesgloseDeOperacion>(
      `${this.base}/trip-closure/operaciones/${encodeURIComponent(sucursal)}/${encodeURIComponent(guia)}/desglose`);
  }
  /** `[CML.P]` El pago de la catorcena por persona: por pagar → en vale → pagado (lo dice Kepler). */
  getPagosCatorcena(corte: { desde: string; hasta: string }): Observable<PagosDeLaCatorcena> {
    return this.http.get<PagosDeLaCatorcena>(`${this.base}/trip-closure/pagos`, { params: new HttpParams().set('desde', corte.desde).set('hasta', corte.hasta) });
  }
  // ── `[FCU]` Logística › Costo por unidad ─────────────────────────────────
  costoUnidadResumen(desde: string, hasta: string): Observable<ResumenCostoUnidad> {
    return this.http.get<ResumenCostoUnidad>(`${this.base}/costo-unidad/resumen`, { params: new HttpParams().set('desde', desde).set('hasta', hasta) });
  }
  costoUnidadDetalle(vehicleId: string, desde: string, hasta: string): Observable<DetalleUnidadCosto> {
    return this.http.get<DetalleUnidadCosto>(`${this.base}/costo-unidad/unidades/${encodeURIComponent(vehicleId)}`, { params: new HttpParams().set('desde', desde).set('hasta', hasta) });
  }
  costoUnidadPendientes(desde: string, hasta: string, alcance: AlcanceBandeja): Observable<PendientesCostoUnidad> {
    return this.http.get<PendientesCostoUnidad>(`${this.base}/costo-unidad/pendientes`, { params: new HttpParams().set('desde', desde).set('hasta', hasta).set('alcance', alcance) });
  }
  costoUnidadAsignar(items: AsignacionGasto[]): Observable<{ guardadas: number }> {
    return this.http.put<{ guardadas: number }>(`${this.base}/costo-unidad/asignaciones`, { items });
  }
  costoUnidadGuardarFicha(vehicleId: string, cambios: CambiosFicha): Observable<FichaUnidad> {
    return this.http.put<FichaUnidad>(`${this.base}/costo-unidad/unidades/${encodeURIComponent(vehicleId)}/ficha`, cambios);
  }
  costoUnidadPresupuesto(anio: number): Observable<PresupuestoAnio> {
    return this.http.get<PresupuestoAnio>(`${this.base}/costo-unidad/presupuesto`, { params: new HttpParams().set('anio', String(anio)) });
  }
  costoUnidadGuardarPresupuesto(anio: number, celdas: CeldaPresupuesto[]): Observable<PresupuestoAnio> {
    return this.http.put<PresupuestoAnio>(`${this.base}/costo-unidad/presupuesto/${anio}`, { celdas });
  }
  costoUnidadNomina(anio: number): Observable<NominaAdministrativaMes[]> {
    return this.http.get<NominaAdministrativaMes[]>(`${this.base}/costo-unidad/nomina`, { params: new HttpParams().set('anio', String(anio)) });
  }
  costoUnidadGuardarNomina(mes: NominaAdministrativaMes): Observable<NominaAdministrativaMes[]> {
    return this.http.put<NominaAdministrativaMes[]>(`${this.base}/costo-unidad/nomina`, mes);
  }
  costoUnidadRegistrarLectura(vehicleId: string, lectura: { read_on: string; odometer_km: number; notes?: string | null }): Observable<LecturaOdometro[]> {
    return this.http.post<LecturaOdometro[]>(`${this.base}/costo-unidad/unidades/${encodeURIComponent(vehicleId)}/odometro`, lectura);
  }
  costoUnidadBorrarLectura(vehicleId: string, lecturaId: string): Observable<LecturaOdometro[]> {
    return this.http.delete<LecturaOdometro[]>(`${this.base}/costo-unidad/unidades/${encodeURIComponent(vehicleId)}/odometro/${encodeURIComponent(lecturaId)}`);
  }

  /** `[EMB.28.1]` Quién cambió una tarifa, cuándo, y qué tenía antes. */
  historialTarifa(entity: 'config' | 'route', id: string): Observable<TariffChange[]> {
    const ruta = entity === 'route' ? `config/routes/${id}/historial` : `config/${id}/historial`;
    return this.http.get<TariffChange[]>(`${this.base}/${ruta}`);
  }

  // ── Expenses ─────────────────────────────────────────────────────────────
  getExpense(shipmentId: string): Observable<ShipmentExpense> {
    return this.http.get<ShipmentExpense>(`${this.base}/expenses/shipments/${shipmentId}`);
  }
  upsertExpense(shipmentId: string, body: Partial<ShipmentExpense> & { apply_config_km?: boolean }) {
    return this.http.put<ShipmentExpense>(`${this.base}/expenses/shipments/${shipmentId}`, body);
  }
  expenseSummary(from?: string, to?: string): Observable<Record<string, number>> {
    let p = new HttpParams();
    if (from) p = p.set('from', from);
    if (to) p = p.set('to', to);
    return this.http.get<Record<string, number>>(`${this.base}/expenses/summary`, { params: p });
  }

  // ── Payroll ──────────────────────────────────────────────────────────────
  listPeriods(year?: number): Observable<PayrollPeriod[]> {
    let p = new HttpParams();
    if (year) p = p.set('year', String(year));
    return this.http.get<PayrollPeriod[]>(`${this.base}/payroll/periods`, { params: p });
  }
  createPeriod(body: Partial<PayrollPeriod>) {
    return this.http.post<PayrollPeriod>(`${this.base}/payroll/periods`, body);
  }
  updatePeriod(id: string, body: Partial<PayrollPeriod>) {
    return this.http.patch<PayrollPeriod>(`${this.base}/payroll/periods/${id}`, body);
  }
  calculatePeriod(id: string) {
    return this.http.post<CalculatePeriodResult>(`${this.base}/payroll/periods/${id}/calculate`, {});
  }
  listLiquidations(periodId: string): Observable<Liquidation[]> {
    return this.http.get<Liquidation[]>(`${this.base}/payroll/periods/${periodId}/liquidations`);
  }
  updateLiquidation(id: string, body: Partial<Liquidation>) {
    return this.http.patch<Liquidation>(`${this.base}/payroll/liquidations/${id}`, body);
  }

  // ── Payroll adjustments ────────────────────────────────────────────────
  listAdjustments(filters: { driver_id?: string; period_id?: string }): Observable<PayrollAdjustment[]> {
    let p = new HttpParams();
    if (filters.driver_id) p = p.set('driver_id', filters.driver_id);
    if (filters.period_id) p = p.set('period_id', filters.period_id);
    return this.http.get<PayrollAdjustment[]>(`${this.base}/payroll/adjustments`, { params: p });
  }
  createAdjustment(body: CreateAdjustmentBody) {
    return this.http.post<PayrollAdjustment>(`${this.base}/payroll/adjustments`, body);
  }
  deleteAdjustment(id: string) {
    return this.http.delete<{ deleted: boolean; id: string }>(`${this.base}/payroll/adjustments/${id}`);
  }

  // ── J12.0 Carta Porte ────────────────────────────────────────────────────
  getEmisorProfile(): Observable<EmisorProfile | null> {
    return this.http.get<EmisorProfile | null>(`${this.base}/cartaporte/emisor`);
  }
  upsertEmisorProfile(body: EmisorProfile): Observable<EmisorProfile> {
    return this.http.put<EmisorProfile>(`${this.base}/cartaporte/emisor`, body);
  }
  validateCartaPorte(shipmentId: string): Observable<CartaPorteGap[]> {
    return this.http.get<CartaPorteGap[]>(`${this.base}/cartaporte/shipment/${shipmentId}/validate`);
  }
  stampCartaPorte(shipmentId: string): Observable<CartaPorteDocument> {
    return this.http.post<CartaPorteDocument>(`${this.base}/cartaporte/shipment/${shipmentId}/stamp`, {});
  }
  listCartaPorteByShipment(shipmentId: string): Observable<CartaPorteDocument[]> {
    return this.http.get<CartaPorteDocument[]>(`${this.base}/cartaporte/shipment/${shipmentId}`);
  }

  // ── J12.1 Rastreo en vivo ──────────────────────────────────────────────────
  liveShipments(): Observable<LiveShipment[]> {
    return this.http.get<LiveShipment[]>(`${this.base}/shipments/live`);
  }

  // ── LT Rastreo de flota GPS (MagniTracking) ────────────────────────────────
  // fleet: 'route' = camionetas de ruta (dominio Venta al detalle),
  // 'logistics' = flota logística (foráneas/embarques). Separación estricta.
  liveTracking(fleet?: 'route' | 'logistics'): Observable<TrackerLive[]> {
    let params = new HttpParams();
    if (fleet) params = params.set('fleet', fleet);
    return this.http.get<TrackerLive[]>(`${this.base}/tracking/live`, { params });
  }
  // LTV.19 — Cockpit de flota del día (productividad + combustible + idle + paradas fuera de tienda).
  fleetCockpit(date: string, fleet?: 'route' | 'logistics'): Observable<FleetCockpitBundle> {
    let params = new HttpParams().set('date', date);
    if (fleet) params = params.set('fleet', fleet);
    return this.http.get<FleetCockpitBundle>(`${this.base}/tracking/cockpit`, { params });
  }
  trackerHistory(trackerId: string, from?: string, to?: string): Observable<TrackerHistoryPoint[]> {
    let params = new HttpParams();
    if (from) params = params.set('from', from);
    if (to) params = params.set('to', to);
    return this.http.get<TrackerHistoryPoint[]>(`${this.base}/tracking/trackers/${trackerId}/history`, { params });
  }
  trackingSyncNow(): Observable<{ objects: number; created: number; updated: number; linked: number; positions: number; ms: number }> {
    return this.http.post<{ objects: number; created: number; updated: number; linked: number; positions: number; ms: number }>(`${this.base}/tracking/sync-now`, {});
  }
  trackingBootstrapVehicles(): Observable<{ created: number; linked: number; skipped: number }> {
    return this.http.post<{ created: number; linked: number; skipped: number }>(`${this.base}/tracking/bootstrap-vehicles`, {});
  }
  trackingSyncRoutes(): Observable<{ operators: number; travels: number; linked: number }> {
    return this.http.post<{ operators: number; travels: number; linked: number }>(`${this.base}/tracking/sync-routes`, {});
  }
  trackAdherence(vehicleId: string, date: string): Observable<RouteAdherence> {
    let params = new HttpParams().set('vehicle_id', vehicleId).set('date', date);
    return this.http.get<RouteAdherence>(`${this.base}/tracking/adherence`, { params });
  }
  fleetAdherence(date: string): Observable<FleetAdherenceRow[]> {
    const params = new HttpParams().set('date', date);
    return this.http.get<FleetAdherenceRow[]>(`${this.base}/tracking/adherence/day`, { params });
  }
  fleetAdherenceDiagnostic(date: string): Observable<AdherenceDiagnostic> {
    const params = new HttpParams().set('date', date);
    return this.http.get<AdherenceDiagnostic>(`${this.base}/tracking/adherence/diagnostic`, { params });
  }
  /** LTV.16 — traza GPS + paradas + tickets ubicados de un vehículo en un día. */
  vehicleAuditDetail(vehicleId: string, date: string): Observable<VehicleAuditDetail> {
    const params = new HttpParams().set('vehicle_id', vehicleId).set('date', date);
    return this.http.get<VehicleAuditDetail>(`${this.base}/tracking/audit-detail`, { params });
  }
  /** LTV.17 — recorrido pegado a calles (Mapbox Map Matching) de un vehículo/día. */
  vehicleAuditRoute(vehicleId: string, date: string): Observable<AuditRoute> {
    const params = new HttpParams().set('vehicle_id', vehicleId).set('date', date);
    return this.http.get<AuditRoute>(`${this.base}/tracking/audit-detail/route`, { params });
  }
  /** LTV.18 — detalle geográfico multi-ruta del día (mapa principal). `routes` opcional filtra. */
  fleetAuditDetail(date: string, routes?: number[]): Observable<FleetAuditUnit[]> {
    let params = new HttpParams().set('date', date);
    if (routes && routes.length) params = params.set('routes', routes.join(','));
    return this.http.get<FleetAuditUnit[]>(`${this.base}/tracking/fleet-audit-detail`, { params });
  }
  fleetAlerts(): Observable<FleetAlertRow[]> {
    return this.http.get<FleetAlertRow[]>(`${this.base}/tracking/alerts`);
  }
  ackFleetAlert(id: string): Observable<{ id: string; status: string }> {
    return this.http.patch<{ id: string; status: string }>(`${this.base}/tracking/alerts/${id}/ack`, {});
  }
  linkTracker(trackerId: string, vehicleId: string | null): Observable<{ id: string; vehicle_id: string | null }> {
    return this.http.patch<{ id: string; vehicle_id: string | null }>(`${this.base}/tracking/trackers/${trackerId}/link`, { vehicle_id: vehicleId });
  }
  setTrackerRoute(trackerId: string, routeNumber: number | null): Observable<{ id: string; route_number: number | null; route_manual: boolean }> {
    return this.http.patch<{ id: string; route_number: number | null; route_manual: boolean }>(`${this.base}/tracking/trackers/${trackerId}/route`, { route_number: routeNumber });
  }
  // ── LTV.0 / LTV.5 Actividad de flota ───────────────────────────────────────
  fleetProductivity(date: string, fleet?: 'route' | 'logistics'): Observable<FleetProductivityRow[]> {
    let params = new HttpParams().set('date', date);
    if (fleet) params = params.set('fleet', fleet);
    return this.http.get<FleetProductivityRow[]>(`${this.base}/tracking/productivity`, { params });
  }
  fleetDaySummary(date: string, fleet?: 'route' | 'logistics'): Observable<VehicleDaySummary[]> {
    let params = new HttpParams().set('date', date);
    if (fleet) params = params.set('fleet', fleet);
    return this.http.get<VehicleDaySummary[]>(`${this.base}/tracking/trips/day-summary`, { params });
  }
  vehicleStops(vehicleId: string, date: string): Observable<VehicleStop[]> {
    const params = new HttpParams().set('date', date);
    return this.http.get<VehicleStop[]>(`${this.base}/tracking/trips/${vehicleId}/stops`, { params });
  }
  rebuildTrips(date: string, vehicleId?: string): Observable<RebuildResult[] | RebuildResult> {
    let params = new HttpParams().set('date', date);
    if (vehicleId) params = params.set('vehicle_id', vehicleId);
    return this.http.post<RebuildResult[] | RebuildResult>(`${this.base}/tracking/trips/rebuild`, {}, { params });
  }

  // ── J12.3 Optimización de ruta ─────────────────────────────────────────────
  optimizeShipmentRoute(shipmentId: string): Observable<{ order: string[]; total_km: number; located: number; unlocated: number }> {
    return this.http.post<{ order: string[]; total_km: number; located: number; unlocated: number }>(
      `${this.base}/routing/optimize-shipment/${shipmentId}`, {});
  }

  // ── EMB.21 Revisión con GPS ───────────────────────────────────────────────
  /** Lo capturado en la guía (horario, km, viáticos) contra el GPS de la unidad. */
  shipmentGpsReview(shipmentId: string): Observable<RevisionGps> {
    return this.http.get<RevisionGps>(`${this.base}/shipments/${shipmentId}/gps-review`);
  }

  // ── J12.4 ETA ──────────────────────────────────────────────────────────────
  shipmentEta(shipmentId: string): Observable<ShipmentEta> {
    return this.http.get<ShipmentEta>(`${this.base}/shipments/${shipmentId}/eta`);
  }

  // ── J12 Semáforo de preparación ─────────────────────────────────────────────
  shipmentReadiness(shipmentId: string): Observable<ShipmentReadiness> {
    return this.http.get<ShipmentReadiness>(`${this.base}/shipments/${shipmentId}/readiness`);
  }

  // ── J12.3 Planner ──────────────────────────────────────────────────────────
  shipmentRoutePlan(shipmentId: string): Observable<RoutePlan> {
    return this.http.get<RoutePlan>(`${this.base}/routing/shipment/${shipmentId}/plan`);
  }
  buildShipmentFromOrders(body: { vehicle_id: string; order_ids: string[]; shipment_date: string; driver_id?: string; origin?: string; destination?: string }): Observable<BuildShipmentResult> {
    return this.http.post<BuildShipmentResult>(`${this.base}/routing/build-shipment`, body);
  }

  // ── FC.1 Derecho de uso + acta de asignación (área de Flotilla) ────────────
  assignmentTemplate(): Observable<AssignmentTemplate> {
    return this.http.get<AssignmentTemplate>(`${this.base}/fleet/assignment-template`);
  }
  /** Lookup angosto de cuentas para vincular a una ficha (mín. 2 caracteres). */
  linkableUsers(search: string): Observable<LinkableUser[]> {
    return this.http.get<LinkableUser[]>(`${this.base}/fleet/linkable-users`, {
      params: new HttpParams().set('search', search),
    });
  }
  entitlementsByDriver(onlyWithRights = false): Observable<DriverEntitlements[]> {
    const p = onlyWithRights ? new HttpParams().set('only_with_rights', 'true') : undefined;
    return this.http.get<DriverEntitlements[]>(`${this.base}/fleet/entitlements`, { params: p });
  }
  entitlementsOfVehicle(vehicleId: string): Observable<VehicleEntitlement[]> {
    return this.http.get<VehicleEntitlement[]>(`${this.base}/fleet/vehicles/${vehicleId}/entitlements`);
  }
  grantEntitlement(body: {
    driver_id: string; vehicle_id: string; capacity?: EntitlementCapacity; notes?: string;
  }): Observable<VehicleEntitlement> {
    return this.http.post<VehicleEntitlement>(`${this.base}/fleet/entitlements`, body);
  }
  revokeEntitlement(id: string): Observable<VehicleEntitlement> {
    return this.http.delete<VehicleEntitlement>(`${this.base}/fleet/entitlements/${id}`);
  }
  listAssignments(opts: { vehicle_id?: string; driver_id?: string; status?: string } = {}): Observable<VehicleAssignment[]> {
    let p = new HttpParams();
    if (opts.vehicle_id) p = p.set('vehicle_id', opts.vehicle_id);
    if (opts.driver_id) p = p.set('driver_id', opts.driver_id);
    if (opts.status) p = p.set('status', opts.status);
    return this.http.get<VehicleAssignment[]>(`${this.base}/fleet/assignments`, { params: p });
  }
  createAssignment(body: Partial<VehicleAssignment> & { folio: string; vehicle_id: string; assigned_on: string; grant_entitlements?: boolean }): Observable<VehicleAssignment> {
    return this.http.post<VehicleAssignment>(`${this.base}/fleet/assignments`, body);
  }
  returnAssignment(id: string, body: { released_on?: string; observations?: string } = {}): Observable<VehicleAssignment> {
    return this.http.post<VehicleAssignment>(`${this.base}/fleet/assignments/${id}/return`, body);
  }

  // ── J12.6 Mantenimiento + combustible ──────────────────────────────────────
  maintenanceDue(): Observable<MaintenanceDue[]> {
    return this.http.get<MaintenanceDue[]>(`${this.base}/fleet/maintenance/due`);
  }
  fuelEfficiency(): Observable<FuelEfficiencyReport> {
    return this.http.get<FuelEfficiencyReport>(`${this.base}/fleet/fuel-efficiency`);
  }
  vehicleOdometer(vehicleId: string): Observable<{ vehicle_id: string; odometer: number | null }> {
    return this.http.get<{ vehicle_id: string; odometer: number | null }>(`${this.base}/fleet/vehicles/${vehicleId}/odometer`);
  }

  // ── J12.6 Cargas de combustible ────────────────────────────────────────────
  createFuel(body: { vehicle_id: string; driver_id?: string; liters: number; amount?: number; odometer_km?: number; station?: string; loaded_at?: string; notes?: string }): Observable<FuelTransaction> {
    return this.http.post<FuelTransaction>(`${this.base}/fleet/fuel`, body);
  }
  listFuel(opts: { vehicle_id?: string; limit?: number } = {}): Observable<FuelTransaction[]> {
    let p = new HttpParams();
    if (opts.vehicle_id) p = p.set('vehicle_id', opts.vehicle_id);
    if (opts.limit) p = p.set('limit', String(opts.limit));
    return this.http.get<FuelTransaction[]>(`${this.base}/fleet/fuel`, { params: p });
  }
  deleteFuel(id: string): Observable<{ deleted: boolean; id: string }> {
    return this.http.delete<{ deleted: boolean; id: string }>(`${this.base}/fleet/fuel/${id}`);
  }

  // ── J12 autorelleno: búsqueda de clientes para destinatarios ────────────────
  searchCustomers(search: string): Observable<CustomerLite[]> {
    let p = new HttpParams().set('pageSize', '10');
    if (search) p = p.set('search', search);
    return this.http.get<{ items: CustomerLite[] }>(`${environment.apiUrl}/commercial/customers`, { params: p })
      .pipe(map((r) => r.items || []));
  }
  /** Pedidos entregables del cliente (para ligar order_id en el destinatario). */
  customerOrders(customerId: string): Observable<OrderLite[]> {
    const p = new HttpParams()
      .set('customer_id', customerId)
      .set('statuses', 'confirmed,pending_approval')
      .set('pageSize', '20');
    return this.http.get<{ items: OrderLite[] }>(`${environment.apiUrl}/commercial/orders`, { params: p })
      .pipe(map((r) => r.items || []));
  }

  // ── J12.7 ROI ──────────────────────────────────────────────────────────────
  analyticsRoi(from?: string, to?: string): Observable<RoiSummary> {
    let p = new HttpParams();
    if (from) p = p.set('from', from);
    if (to) p = p.set('to', to);
    return this.http.get<RoiSummary>(`${this.base}/analytics/roi`, { params: p });
  }

  /** KV.8 — Embarques REALES del ERP (histórico read-only), agregados por dimensión. */
  erpShipments(q: { group_by?: string; from?: string; to?: string; route?: string; status?: string } = {}): Observable<ErpShipmentsResponse> {
    let p = new HttpParams();
    if (q.group_by) p = p.set('group_by', q.group_by);
    if (q.from) p = p.set('from', q.from);
    if (q.to) p = p.set('to', q.to);
    if (q.route) p = p.set('route', q.route);
    if (q.status) p = p.set('status', q.status);
    return this.http.get<ErpShipmentsResponse>(`${this.base}/analytics/erp-shipments`, { params: p });
  }
}

export interface ErpShipmentsResponse {
  group_by: string;
  period: { from: string | null; to: string | null };
  source: string;
  totals: { folios: number; embarcados: number; lines: number; units: number; date_from: string | null; date_to: string | null };
  rows: { label: string; folios: number; lines: number; units: number }[];
}

export interface RoiSummary {
  period: { from: string | null; to: string | null };
  currency: string;
  shipments: number;
  km: number;
  revenue_freight: number;
  cost_total: number;
  cost_per_km: number;
  margin: number;
  margin_pct: number;
  fuel_cost: number;
  fuel_pct_of_operating: number;
  maintenance_cost: number;
  km_saved_optimization?: number;
  cost_breakdown: { fuel: number; tolls: number; driver_per_diem: number; handling: number; repairs: number; otros: number };
}

export interface FuelTransaction {
  id: string;
  vehicle_id: string;
  vehicle_plate?: string | null;
  driver_id?: string | null;
  driver_name?: string | null;
  liters: number;
  amount: number;
  odometer_km?: number | null;
  station?: string | null;
  loaded_at: string;
  notes?: string | null;
}

export interface MaintenanceDue {
  vehicle_id: string;
  plate: string;
  model?: string | null;
  brand?: string | null;
  odometer?: number | null;
  next_service_km?: number | null;
  next_service_date?: string | null;
  last_description?: string | null;
  reasons: string[];
}
export interface FuelEfficiency {
  vehicle_id: string;
  plate: string;
  model?: string | null;
  km: number;
  liters: number;
  /** Litros desagregados por escritor: las tres fuentes que conviven. */
  liters_by_source: { usage_log: number; fuel_transaction: number; route_expense: number };
  trips: number;
  real_km_l: number | null;
  spec_km_l: number | null;
  deviation_pct: number | null;
  /** Por qué no hay rendimiento, cuando `real_km_l` es null. */
  no_medible: string | null;
  flag: boolean;
}

/**
 * El endpoint dejó de devolver un array pelado: ahora declara cobertura y el
 * combustible que NO se puede atribuir a ninguna unidad, en vez de omitirlo.
 */
export interface FuelEfficiencyReport {
  items: FuelEfficiency[];
  coverage: { vehicles_total: number; vehicles_medibles: number };
  unattributed: { liters: number; amount: number; rows: number; detail: string };
}

export interface EtaStop {
  recipient_id: string;
  customer_name: string;
  sequence_order: number;
  leg_km: number;
  cumulative_km: number;
  eta: string;
}
export interface ShipmentEta {
  from_source?: 'driver_ping' | 'first_stop';
  speed_kmh?: number;
  speed_source?: 'calibrated' | 'config' | 'default';
  service_minutes?: number;
  stops: EtaStop[];
  total_km: number;
  total_minutes: number;
}

export interface ReadinessCheck {
  key: string;
  label: string;
  status: 'ok' | 'warn' | 'pending';
  detail: string;
}
export interface ShipmentReadiness {
  shipment_id: string;
  folio: string;
  shipment_status: string;
  ready: boolean;
  checks: ReadinessCheck[];
}

export interface RoutePlanStop {
  recipient_id: string;
  customer_name: string;
  status: string;
  sequence_order: number | null;
  lat: number;
  lng: number;
}
export interface RoutePlan {
  folio: string;
  origin: { lat: number; lng: number; name?: string } | null;
  optimized: boolean;
  stops: RoutePlanStop[];
  unlocated: number;
}
export interface BuildShipmentResult {
  shipment_id: string;
  folio: string;
  guide_number: string;
  recipients: number;
  located: number;
  unlocated: number;
  total_units: number;
  capacity_boxes: number | null;
  over_capacity: boolean;
  optimized_km: number;
}

// ── FC.1 Asignación vehicular ────────────────────────────────────────────────

export type EntitlementCapacity = 'chofer' | 'responsable_administrativo' | 'ayudante';

export interface LinkableUser { id: string; username: string; nombre: string; }
export type ConditionGrade = 'M' | 'R' | 'B';

export interface AssignmentTemplate {
  version: string;
  grades: { value: ConditionGrade; label: string }[];
  items: { id: string; label: string; section: 'interiores' | 'exteriores' | 'accesorios' }[];
}

export interface VehicleEntitlement {
  id?: string;
  entitlement_id?: string;
  driver_id?: string;
  full_name?: string;
  vehicle_id?: string;
  plate?: string;
  brand?: string | null;
  model?: string | null;
  economic_number?: string | null;
  capacity: EntitlementCapacity;
  valid_from?: string;
}

/** Agrupado por colaborador: la respuesta a "¿a qué unidades tiene derecho?". */
export interface DriverEntitlements {
  driver_id: string;
  full_name: string;
  roles: string[];
  status: string;
  vehicles: VehicleEntitlement[];
}

export interface VehicleAssignment {
  id: string;
  folio: string;
  vehicle_id: string;
  plate?: string;
  brand?: string | null;
  model?: string | null;
  economic_number?: string | null;
  responsible_driver_id?: string | null;
  responsible_name?: string | null;
  driver_id?: string | null;
  driver_name?: string | null;
  area?: string | null;
  warehouse_code?: string | null;
  odometer?: number | null;
  assigned_on: string;
  released_on?: string | null;
  condition?: Record<string, ConditionGrade> | null;
  condition_template?: string | null;
  observations?: string | null;
  scan_url?: string | null;
  status: 'vigente' | 'devuelto' | 'cancelado';
}

// ── `[CGU.5]` Tipos del costo por guía ─────────────────────────────────────────────────
//
// ⚠️ `costo`, `costo_por_parada` y `mercancia` son `number | null` a propósito. El null viaja
// crudo desde el backend y significa "no se midió", no "cero". Tipar esto como `number` obliga
// a un `?? 0` en la plantilla, y ese cero es el que produce el ROI infinito.

export interface GuideCostRow {
  dia: string;
  sucursal: string;
  guia: string;
  canal: 'cliente' | 'carga_ruta' | 'traspaso';
  paradas: number;
  mercancia: number | null;
  costo: number | null;
  /** El gasto cuyo DEPARTAMENTO es este canal: se sabe de quién es. */
  costo_directo: number | null;
  /** El bucket administrativo que no declara canal y se asigna por actividad. */
  costo_prorrateado: number | null;
  costo_por_parada: number | null;
  costo_estado: 'atribuido' | 'no_medido';
  costo_motivo: string | null;
  conceptos: number | null;
  /** Si alguna parte del costo se repartió, el total NO se puede presentar como directo. */
  origen_peor: 'directo' | 'atribuido' | null;
  /** Qué porcentaje del costo viene del bucket administrativo prorrateado. */
  pct_admin: number | null;
  transporte_clave: string | null;
  unidades: number;
}

export interface MargenDeclarado {
  disponible: false;
  motivo: string;
  requiere: string;
  en_su_lugar?: string;
}

/** Una opción de filtro. `guias` es la población: un filtro que ofrece y devuelve cero hace
    perder el tiempo, así que el conteo va a la vista antes del clic. */
export interface GuideCostFiltroOpcion {
  valor: string;
  detalle?: string;
  guias: number;
  paradas?: number;
  total?: number;
}

export interface GuideCostFiltros {
  conceptos: GuideCostFiltroOpcion[];
  sucursales: GuideCostFiltroOpcion[];
  unidades: GuideCostFiltroOpcion[];
}

/** Totales del SERVIDOR sobre el rango completo — NO se suman en el cliente. */
export interface GuideCostTotales {
  guias: number; guias_con_costo: number; paradas: number;
  costo: number; mercancia: number; costo_por_parada: number | null;
  /** La misma cifra partida por NATURALEZA: lo que se sabe vs lo que se reparte. */
  costo_directo: number; costo_prorrateado: number; pct_prorrateado: number | null;
  mostradas: number;
  /** true = la lista está paginada y sumarla daría menos que `costo`. */
  truncado: boolean;
}

export interface GuideCostRetorno {
  /** costo logístico / mercancía movida. NO es margen. */
  erosion_pct: number | null;
  pesos_movidos_por_peso_gastado: number | null;
  nota: string;
}

/** La mercancía va en su propio bloque: es lo que VALE lo movido, no lo que cuesta moverlo. */
export interface GuideCostMercancia {
  valor: number;
  naturaleza: string;
  nota: string;
}

export interface GuideCostList {
  guias: GuideCostRow[];
  totales: GuideCostTotales;
  mercancia: GuideCostMercancia;
  retorno: GuideCostRetorno;
  cobertura: { measured: boolean; pct: number | null; note: string };
  margen_declarado: MargenDeclarado;
}

export interface GuideCostConcepto {
  concepto: string;
  familia_costo: string;
  /** Las cuentas contables donde vive ese concepto (puede ser más de una). */
  cuentas: string;
  ventanas: string;
  /** Las dos vías por las que llega el gasto, separadas en vez de partir el renglón. */
  de_departamento: number;
  de_prorrateo: number;
  renglones: number;
  origen: 'directo' | 'atribuido';
  paradas_guia: number;
  paradas_bucket: number;
  n_guias_bucket: number;
  atribuido: number;
  /** paradas_guia / paradas_bucket — publicado para que el reparto sea auditable. */
  share: number | null;
  pct_del_total: number | null;
  dia: string;
}

/** Una familia de costo con sus conceptos adentro — el agrupador que hace encontrable el gasto. */
export interface GuideCostFamilia {
  familia: string;
  total: number;
  directo: number;
  prorrateado: number;
  pct_del_total: number | null;
  conceptos: GuideCostConcepto[];
}

export interface GuideCostBreakdown {
  sucursal: string;
  guia: string;
  total: number;
  familias: GuideCostFamilia[];
  /** La lista plana se conserva: el drill a pólizas trabaja sobre el concepto. */
  conceptos: GuideCostConcepto[];
  margen_declarado: MargenDeclarado;
}

export interface GuideCostPolizaLine {
  fecha: string;
  doc_tipo: string;
  doc_folio: string;
  linea: number;
  sucursal: string;
  cuenta: string;
  cuenta_nombre: string | null;
  beneficiario: string | null;
  comentario: string | null;
  dpto_nombre: string | null;
  /** El importe de la PÓLIZA COMPLETA, no la parte de esta guía. La parte = importe × share. */
  importe: number;
}

export interface GuideCostLines {
  sucursal: string;
  guia: string;
  concepto: string;
  bucket: {
    canal: string;
    ventana: 'diario' | 'mes';
    fuente: string;
    dia: string;
    total_bucket: number;
    atribuido_a_esta_guia: number;
    share: number | null;
    paradas_guia: number;
    paradas_bucket: number;
    nota: string;
  } | null;
  lineas: GuideCostPolizaLine[];
}
