import { BadRequestException, ConflictException, Inject, Injectable, Logger, NotFoundException, Optional, ServiceUnavailableException } from '@nestjs/common';
import { TenantKnexService, TenantContextService, ScopeService, TenantCacheService, applySmartSearch, applySmartSearchConCodigo, sqlSkuPorCodigoDeBarrasNombrado } from '@megadulces/platform-core';
import {
  compareWarehouseCodes, MonthlySalesResponse, OcDetalleDto, OcSeguimientoEstatus, OcSeguimientoGuardadoDto,
  WorkbookSkuSignals,
  validarSeguimiento, coberturaAutoabastoSql, coberturaAutoabasto,
  KEPLER_REQUISITION_SINK_PORT, type KeplerRequisitionSinkPort, type KeplerLineaResuelta,
  type AutoabastoEnvioKepler, conImpuestos, tasaImpuestos, warehouseName,
  type RequisicionDocYaEnKeplerDto, type RequisicionLigadaOcDto, type RecepcionDeLaOc, estadoDeRecepcion,
  unidadLevantadaDe, type UnidadLevantada, type BuyFromCostSource,
} from '@megadulces/contracts';

/**
 * `[KR.4]` Hoy en la zona del negocio, `YYYY-MM-DD`.
 *
 * ⚠️ `new Date().toISOString()` daría UTC, y entre las 18:00 y la medianoche de México eso es
 * **el día siguiente** — una requisición fechada mañana en el ERP. Es la misma trampa que
 * `[LC.16]` encontró al revés (un `date` de pg renderizado en hora local daba el día anterior).
 */
const todayMx = (): string =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Mexico_City', year: 'numeric', month: '2-digit', day: '2-digit' })
    .format(new Date());
import { Knex } from 'knex';
import { createHash, randomUUID } from 'node:crypto';
import { ReplenishmentScannerService } from './replenishment-scanner.service';
import { armarSenales } from './pedido-senales';
import { EXISTENCIA_ODS_SQL, existenciaOds } from '../commercial-inventory/stock-state';
import { AVISO_TRANSITO, POLITICA_TRANSITO, type PoliticaTransito, transitoDescontado, transitoMostrado } from './transito';
import { mensajeFraccion, renglonesSinUnidadEntera } from './fraccion-caja';
import { claveOc, recepcionDeOcs } from './recepcion-de-ocs';
import { plantillaDe, plantillaTlmkDe, urlDeServidor } from './kepler-servidores';
import { buscarLoteRepetido, mensajeLoteRepetido, type LoteRepetido } from './lote-repetido';
import { VENTANA_YA_PEDIDO_DIAS } from './ya-pedido-sucursal';
import { libreSql } from './traspaso-no-ejecutado';
import { MOTIVO_PEDIDO_REPETIDO } from './traspaso-repetido';
import { limpiarComprasSinDocumento, INICIO_ENVIO_AUTOMATICO } from './compra-sin-documento';
import { conRechazoPrevio, docsDeFila, docsYaEnKepler, docsYaEnKeplerSql, ligarAOcDeKepler, MOTIVO_FALLO_ENVIO, motivoYaEnKepler } from './ya-en-kepler';
import { bajoReorden, frenadoPorReorden, segunReorden } from './faltante';
import { FICHA_KEPLER_SQL } from './ficha-kepler';
import { juntarPorUnidad, levantadaParaGuardar, levantadosNoValidos, mensajeLevantados, type LevantadoNoValido } from './traspaso-levantado';
import { proveedorPedibleSql } from './proveedor-no-pedible';
import { leerRequisicionEnReplica, type RequisicionEnReplica } from './kepler-requisicion-replica';
import { leerCancelacionKeplerDeRequisicion } from './oc-cancelacion.service';
import { lectorColumnaOpcional, RQ_COLUMNAS_OPCIONALES, type RqColumnaOpcional } from './rq-columnas-opcionales';
import { factoresDeCaja } from './factor-de-caja';
import { comoRecordset, type ContextoComprarA, costosDeHoyElegidos, leerContexto, revisarEleccion } from './comprar-a.repo';
import { aHttp } from './comprar-a.service';
import { FRESHNESS_UNKNOWN, Freshness, composeFreshness, evalInput, laneAt } from '../shared/freshness';

/**
 * `[ZN.8]` — **El proyecto desde el que este servicio pregunta por el alcance.**
 *
 * Una constante por archivo, no un parámetro hilado por cada función: así se ve de un vistazo a
 * qué área pertenece el servicio y un `grep AREA` enumera quién declara la suya. Es el proyecto
 * `compras` de `AUTHZ_TREE` — el mismo que ya separa el menú, las migas y los permisos.
 *
 * Qué habilita: que alguien pueda tener un alcance acá distinto del que tiene en el resto. El
 * caso que lo motivó es real — una encargada de operaciones que **hace el pedido de todas las
 * sucursales** y en las demás pantallas sólo mira su plaza. Antes eso exigía mover su única
 * palanca, y su bitácora muestra cuatro cambios en quince días, cada uno arreglando una pantalla
 * y rompiendo otra.
 */
const AREA = 'compras';
import {
  clasificarRecepciones, filtroSucursalOc, OcAbierta, OcDocRow, OcFollowupRow, OcHistoryRow, OcLineRow, OcReceiptRow,
  resumenOcAbiertas, SQL_OC_ABIERTA, TOPE_CONSULTA_OC, EstadoCadena,
} from './oc-abiertas';

/**
 * RA.4/RA.7 — Fase Reabastecimiento (ADR-030). Proyecto Compras.
 *
 * Reporte de Existencia Crítica (motor determinista, LLM fuera del dinero) +
 * generación de requisiciones (HITL: pending_approval → approved/cancelled).
 *
 *   existencia ⋈ commercial.reorder_policy ⋈ catalog.products ⋈ suppliers ⋈ ABC
 *   bucket:   agotado / bajo_minimo / bajo_reorden / sano / sobrestock
 *   sugerido: max(0, objetivo − existencia − en_tránsito), objetivo = min|reorder|max
 *
 * Todo dentro de TenantKnexService.run() (SET LOCAL app.tenant_id → RLS). Une a
 * catalog.products (NO la vista public.products, que no expone supplier_id/rotación).
 * en_tránsito = 0 hasta RA.5 (feed de OC a recibir).
 */

// `[AB.15]` 'demanda' = el objetivo de /compras/pedido (venta 30 d × temporalidad × cobertura).
type TargetBasis = 'min' | 'reorder' | 'max' | 'cadence' | 'demanda';
type Bucket = 'agotado' | 'bajo_minimo' | 'bajo_reorden' | 'sano' | 'sobrestock';

/** `[RA.PM]` Un veredicto de la autopsia, con su dinero. */
export interface PostmortemVeredicto {
  veredicto: string;
  label: string;
  pares: number;
  comprado: number;
  salido: number;
  en_piso: number;
}

export interface PostmortemRow {
  product_id: string; sku: string; nombre: string;
  proveedor: string | null; supplier_id: string | null;
  warehouse_code: string; warehouse_name: string;
  no_vende: boolean;
  comprado: number;
  /** Parte de lo comprado que el documento NO pudo atribuir a una plaza. Se declara, no se reparte. */
  comprado_sin_resolver: number;
  n_recibos: number;
  primera_compra: string | null; ultima_compra: string | null;
  dias_desde_compra: number | null;
  salido: number; vendido: number; traspasado: number;
  ultima_salida: string | null;
  valor_hoy: number;
  /** salido ÷ comprado. `null` = no se pudo calcular. >1 no es error: movió más de lo comprado. */
  rotacion: number | null;
  veredicto: string;
}

export interface PostmortemResponse {
  veredictos: PostmortemVeredicto[];
  total_comprado: number;
  total_nunca_salio: number;
  /** Dinero que el documento no atribuye a una plaza: NO se reparte, se declara (ADR-056). */
  total_sin_resolver: number;
  /** Fecha con la que se construyó la matvista. `null` = no se pudo leer. */
  computed_on: string | null;
  ventana_dias: number;
  rows: PostmortemRow[];
  total: number; page: number; pageSize: number;
}

export interface PostmortemQuery {
  warehouse_id?: string;
  warehouse_ids?: string;
  supplier_id?: string;
  search?: string;
  veredicto?: string;
  /** `true` (default) deja fuera los almacenes que no venden; se miden contra su SALIDA, no la venta. */
  solo_venden?: boolean;
  page?: number; pageSize?: number;
}

/** `[RA.SOB]` Un tramo de cobertura, con cuánto de él lo compramos y nunca salió. */
export interface SobranteTramo {
  tramo: string;
  label: string;
  pares: number;
  skus: number;
  valor: number;
  /** Pares de ese tramo con una compra en la ventana y CERO salidas posteriores a ella. */
  quedado: number;
  quedado_valor: number;
}

export interface SobranteRow {
  product_id: string; sku: string; nombre: string;
  proveedor: string | null;
  warehouse_code: string; warehouse_name: string;
  cajas: number; valor: number;
  /** Días de cobertura. `null` = sin venta: no hay cobertura que calcular, y NO es cero. */
  cover_days: number | null;
  tramo: string;
  ult_compra: string | null;
  ult_salida: string | null;
  dias_desde_compra: number | null;
  quedado: boolean;
}

export interface SobranteResponse {
  tramos: SobranteTramo[];
  total_valor: number;
  total_quedado: number;
  total_quedado_valor: number;
  /** Ventana con la que se buscó la compra, en días. Viaja para que el número no quede sin universo. */
  ventana_dias: number;
  rows: SobranteRow[];
  total: number; page: number; pageSize: number;
}

/**
 * `[RA.SOB]` Lee el query param `solo_quedado`, que es un BOOLEANO EN TEXTO.
 *
 * ⛔ La trampa clásica: `Boolean('false')` es `true`, y `!!'0'` también. Un filtro que el
 * comprador apaga en la URL y el backend vuelve a prender es invisible — la pantalla muestra
 * menos filas de las pedidas y nadie sabe por qué.
 *
 * Ausente → `undefined`, para que el servicio aplique SU default (true) y no uno repetido acá.
 */
export function parseSoloQuedado(v: string | undefined | null): boolean | undefined {
  if (v == null || v === '') return undefined;
  return !(v === '0' || v.toLowerCase() === 'false' || v.toLowerCase() === 'no');
}

export interface SobranteQuery {
  warehouse_id?: string;
  warehouse_ids?: string;
  supplier_id?: string;
  search?: string;
  /** Uno de los seis tramos; vacío = todos. */
  tramo?: string;
  /** Default `true`: sólo lo que compramos y no salió. `false` = todo el inventario del tramo. */
  solo_quedado?: boolean;
  ventana_dias?: number;
  page?: number; pageSize?: number;
}

export interface CriticalStockQuery {
  warehouse_id?: string;
  warehouse_ids?: string; // RA.12 — CSV de almacenes (multi-sucursal); tiene prioridad sobre warehouse_id
  supplier_id?: string;
  category_id?: string; // RA-PRO.12 — categoría de compra (sourcing, ej. Guadalajara/Arandas)
  abc?: string;
  xyz?: string; // RA-PRO.2 — filtro por clase de variabilidad de demanda
  bucket?: string;
  source?: string;
  search?: string;
  /**
   * `[AB.14]` Búsqueda por SKU o nombre de PRODUCTO para `summary()`. Va aparte de `search`
   * porque ahí `search` filtra por nombre de PROVEEDOR (lo usa así Compras) y cambiarlo movería
   * sus KPIs. En la mesa de Autoabasto el buscador es de producto: tabla y KPIs, mismo universo.
   */
  product_search?: string;
  /** `[AB.14]` Filtro por acción (sobrante / traspaso / traspaso_parcial / comprar / ok), en el servidor. */
  accion?: string;
  target_basis?: string;
  scope?: string; // 'all' = todo; default = sólo <= punto de reorden (crítico)
  sort_by?: string;  // columna de orden (whitelist en SORTABLE); default = prioridad por valor
  sort_dir?: string; // 'asc' | 'desc'
  page?: number;
  pageSize?: number;
  export?: boolean;  // interno: sube el cap de filas para exportar TODO (XLSX). No expuesto por query param.
  /**
   * `[AB.36]` Interno, no expuesto por query param: la mesa de Autoabasto y «Mi pedido» NO leen el
   * reparto de la red (`transfer_in`, `buy_qty`, `buy_cost`, `surplus_network`, `accion` — desde D3
   * el traspaso lo decide Compras) ni la etiquetera (`box_size`, `pack_size`). Con `ligero` esas
   * columnas salen `null` («no se calculó», nunca cero) y la consulta se ahorra el sobrante de la red,
   * un agregado sobre TODO el tenant que era ~60 % de su tiempo (medido 2026-10-24, Padre Hidalgo).
   * Nada de lo que sí se devuelve depende de él: ni el sugerido, ni la posición, ni el orden.
   * Con un filtro por `accion` se ignora (ese filtro necesita el reparto).
   */
  ligero?: boolean;
}

/**
 * `[PQ.4]` Una fila de la agenda POR PROVEEDOR: el mismo universo que `worklist`, pero colapsado
 * a un renglón por proveedor en vez de uno por almacén×proveedor (237 contra 639 canales).
 *
 * ⚠️ Los `numeric` llegan como **string**: node-pg entrega `numeric` como texto. `cadence_days`
 * y `suggested_cost` se declaran `string | number` a propósito — tiparlos de `number` invita a
 * sumarlos sin convertirlos, que es como se fabrica un total equivocado que se lee bien.
 * Los `::int` del `select` sí llegan como número.
 */
export interface WorklistProveedorRow {
  supplier_id: string;
  supplier_name: string | null;
  n_canales: number;
  n_vencidos: number;
  n_hoy: number;
  n_prox7: number;
  next_due_date: Date | string | null;
  days_to_due: number | null;
  last_delivery_date: Date | string | null;
  cadence_days: string | number | null;
  lead_time_days: number | null;
  /** Las sucursales que TOCAN (vencidas u hoy), con su id para que «Armar» las deje puestas. */
  sucursales_tocan: { id: string; code: string; days_to_due: number }[];
  n_skus: number;
  n_below: number;
  suggested_cost: string | number;
}

/** `[PQ.4]` Lo que devuelve la agenda por proveedor. `total` es lo devuelto, con `LIMIT 1000`. */
export interface WorklistProveedoresResponse {
  total: number;
  rows: WorklistProveedorRow[];
}

/** `[RQ.4]` El acuse de un cambio de estado de UNA requisición: lo que quedó, no lo que se pidió. */
export interface RequisicionEstadoCambiado {
  id: string;
  estado: string;
}

/**
 * `[RQ.4]` El acuse de un «aprobar/rechazar» en LOTE.
 *
 * ⭐ Las cuatro cifras existen porque `pedidas ≠ hechas` es lo normal, no la excepción: cada
 * requisición va en su propia transacción y lo que no pasa se informa con su motivo en vez de
 * tirar abajo el resto. Publicar sólo `hechas` dejaría a quien aprueba sin saber cuál falló.
 */
export interface RequisicionesLoteResultado {
  /** Cuántas se pidieron, ya deduplicadas. */
  pedidas: number;
  /** Cuántas quedaron en el estado nuevo. */
  hechas: number;
  /** Los ids que sí pasaron. */
  ok: string[];
  /** Los que no, cada uno con su motivo — nunca una lista de ids a secas. */
  fallas: Array<{ id: string; motivo: string }>;
}

// RA-PRO.8 — worklist "qué toca" (ciclos de reabasto por almacén×proveedor).
export interface WorklistQuery {
  warehouse_id?: string;
  warehouse_ids?: string; // CSV (territorio del analista)
  via?: string;           // 'purchase' | 'transfer'
  status?: string;        // 'due' = vencido/hoy · default = todos los canales activos
  search?: string;        // nombre de proveedor
  target_basis?: string;  // base global (min|reorder|max) — igual que Existencia Crítica
  category_id?: string;   // RA-PRO.12 — solo canales con productos de esta categoría de compra
  page?: number;
  pageSize?: number;
}

// RA-PRO.17 — Compra sugerida anclada en el LEDGER de compras reales (analytics.purchase_velocity).
export interface PurchaseSuggestionQuery {
  warehouse_id?: string;
  warehouse_ids?: string;   // CSV
  supplier_id?: string;
  brand_id?: string;
  category_id?: string;
  search?: string;
  coverage_days?: number;   // horizonte de cobertura (default 30 ≈ ciclo mensual real)
  bucket?: string;          // agotado | critico | bajo | sano | sobrestock (por cobertura de red)
  scope?: string;           // 'all' = incluye lo cubierto; default = solo lo que necesita pedido (sug>0)
  page?: number;
  pageSize?: number;
  export?: boolean;
  /** `[PQ.76]` CSV de productos: sólo esos renglones viajan; los totales siguen siendo del filtro completo. */
  product_ids?: string;
}

// RA-PRO.20 — Traspaso preciso (topología-aware): déficit de sucursal ← superávit del CEDIS que la surte.
export interface TransferSuggestionQuery {
  warehouse_id?: string;    // filtro por sucursal DESTINO
  /**
   * `[PQ.171]` CSV: las sucursales que el comprador eligió en el Pedido. Entra el traspaso si la
   * que RECIBE o la que MANDA está en la selección. Sin esto, la lista traía la red entera y lo de
   * otras sucursales caía en «Ver N traspasos más» (reporte de Compras, 2026-11-30).
   */
  warehouse_ids?: string;
  supplier_id?: string;
  brand_id?: string;
  category_id?: string;
  search?: string;
  coverage_days?: number;   // horizonte del déficit de la sucursal (default 30)
  page?: number;
  pageSize?: number;
  export?: boolean;
  /** `[PQ.76]` CSV de productos: sólo esos renglones viajan; los totales siguen siendo del filtro completo. */
  product_ids?: string;
}

// RA-PRO.19 — Sobrestock (capital inmovilizado), topología-aware (el CEDIS se mide vs demanda de red).
export interface OverstockQuery {
  warehouse_id?: string;
  /** `[PQ.172]` CSV: la misma selección de sucursales del Pedido (antes el sobrestock era de toda la red). */
  warehouse_ids?: string;
  supplier_id?: string;
  brand_id?: string;
  category_id?: string;
  search?: string;
  over_days?: number;       // umbral de sobrestock: stock que excede N días de cobertura (default 90)
  page?: number;
  pageSize?: number;
  export?: boolean;
  /** `[PQ.76]` CSV de productos: sólo esos renglones viajan; los totales siguen siendo del filtro completo. */
  product_ids?: string;
}

// RA-PRO.32 — Réplica del workbook del comprador (una fila por SKU, columnas por PUNTO DE COMPRA
// territorial: PH / Morelia / Zamora + CEDIS). Mapeo por código de almacén (independiente de la
// topología source_warehouse_id → funciona igual en local y prod).
export interface WorkbookQuery {
  supplier_id?: string;
  brand_id?: string;
  category_id?: string;
  search?: string;
  coverage_days?: number;
  /** `[PQ.44]` D25: 'sucursal' = cada almacén con SU cobertura (la de la mesa, `coberturaAutoabasto`);
   *  sin esto, `coverage_days` igual para todos (el comprador la fijó). */
  coverage_mode?: string;
  scope?: string;
  warehouse_ids?: string;   // CSV de almacenes a mostrar como columnas (una/varias); vacío = todas con stock
  group?: string;           // 'general' = una sola columna agregada (red); default = por sucursal
  page?: number;
  pageSize?: number;
  export?: boolean;         // XLSX: sube el cap de filas para exportar TODO (sin paginar). No expuesto por query param.
  iad?: string;             // RA-PRO.36.2 — filtro de tendencia server-side: 'accel' (IAD≥0.25) | 'decel' (IAD≤−0.25)
  only_overstock?: boolean; // RA-PRO.36.2 — solo productos con sobrestock (algún territorio con >90 días en mano)
  agotados?: boolean;       // [PQ.37] sólo los agotados en toda la red que SÍ vendieron en 12 meses (entran en cero)
  freno?: boolean;          // [PQ.95] sólo productos con freno: fin de pico en alguna sucursal o temporada confirmada
}

/**
 * `[AB.40]` La venta de 30 días en unidad BASE (la misma de `on_hand_nat` y del objetivo, `demandTarget()`:
 * daily ÷ (SUF×BF) × DBF), sin temporada ni cobertura: es el ritmo contra el que se miden los días del
 * tope de 45. NULL = el producto no está en el plan. `a` es el alias de `analytics.replenishment_plan`.
 * `[AB.PM.3]` Exportada porque el pedido a mano mide el alcance con este mismo ritmo, no con otro.
 */
export const venta30dBaseSql = (a: string): string => `CASE WHEN ${a}.product_id IS NOT NULL
                        THEN ROUND((COALESCE(${a}.daily_pieces, 0) * 30 / (COALESCE(${a}.suf, 1) * COALESCE(${a}.bf, 1))
                                    * COALESCE(${a}.display_bf, ${a}.bf, 1))::numeric, 2)
                   END`;

interface RequisitionLineDto {
  product_id: string;
  supplier_id?: string | null;
  source_type?: string;               // RA.11 — 'supplier' (default) | 'branch' (traspaso)
  source_warehouse_id?: string | null; // RA.11 — almacén origen si source_type='branch'
  /**
   * `[RA-FIX.1]` La sucursal que NECESITA esta cantidad.
   *
   * ⛔ No es `source_warehouse_id`: ése es de dónde SALE un traspaso. En una compra consolidada
   * el encabezado dice dónde ENTREGA el proveedor (el CEDIS) y esto dice a qué sucursal va — son
   * dos almacenes distintos en la misma fila, y por no tener dónde escribir el segundo el
   * desglose por sucursal se guardaba como N renglones indistinguibles del mismo SKU (medido:
   * 1,269 renglones de más en 74 requisiciones).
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
  /**
   * `[PQ.197]` DT31 — **en qué se levantó el renglón de un traspaso**: cuánto se tecleó, el rótulo de Kepler
   * (CJA, PAQ, KG) y cuántas unidades base trae una. Obligatorias en un traspaso, porque en esa unidad se
   * escribe en Kepler. `final_qty` sigue en CAJAS y sigue mandando para el costo y el motor. En una compra
   * se ignoran: su forma en Kepler no cambia.
   */
  order_qty?: number | null;
  order_uom?: string | null;
  order_uom_factor?: number | null;
  /**
   * `[PQ.203]` En una línea encendida, de dónde sale `unit_cost` (y la señal de que el comprador eligió a quién
   * comprarle: `supplier_id` es el elegido). Obligatorio ahí; en cualquier otro renglón no viaja.
   */
  supplier_cost_source?: BuyFromCostSource | null;
}
export interface CreateRequisitionDto {
  warehouse_id: string;
  supplier_id?: string | null;
  source_type?: string;               // RA.11 — origen a nivel requisición (default supplier)
  source_warehouse_id?: string | null;
  target_basis?: string;
  notes?: string;
  lines: RequisitionLineDto[];
  /**
   * `[RQ.8]` Para un lote: el ÍNDICE dentro del arreglo que manda el navegador, de la compra que
   * origina esta bajada. Es un índice y no un id porque cuando el front arma el pedido los ids
   * todavía no existen — el servidor los resuelve al insertar, que es el único lugar donde los
   * conoce. Sólo tiene sentido en `POST /requisitions/batch`.
   */
  link_to?: number | null;
}
interface ReceiveLineDto { line_id: string; received_qty: number; }

/**
 * `[MT.6]` Una fila de la lista de requisiciones, con el origen ya resuelto.
 *
 * Los nombres que vienen de los LEFT JOIN son nullable a proposito: una requisicion a proveedor
 * no tiene almacen de origen, y una de traspaso no tiene proveedor.
 *
 * ADVERTENCIA sobre total_units y total_cost: en la base son numeric(14,3) y numeric(14,4), y este
 * repo NO configura un type parser para el OID 1700, asi que node-pg los entrega como STRING. El
 * metodo devuelve las filas CRUDAS (solo convierte el total de la paginacion), asi que el valor que
 * sale por HTTP no esta comprobado que sea numero. El frontend los declara como number
 * (apps/view/.../compras.service.ts, RequisitionRow). Las dos declaraciones NO pueden ser ciertas a
 * la vez; mientras no se mida contra la base, se declara la union en vez de elegir una y acertarle
 * de casualidad.
 */
/**
 * `[RQ.8]` Lo que devuelve un «Armar» en lote: el folio bajo el que entraron todas y el
 * desglose de lo creado. `batch_folio` es `string | null` porque el folio del lote sólo se
 * emite cuando las columnas del lote ya existen en la base (`loteColsListas`); sin ellas el
 * lote entra igual y se identifica por `batch_id`.
 */
export interface LoteRequisicionesCreado {
  batch_id: string;
  batch_folio: string | null;
  total: number;
  compras: number;
  traspasos: number;
  folios: string[];
  /**
   * `[PQ.27]` D1: si quien generó tiene `COMPRAS_REQUISICIONES_AUTORIZAR`, el lote se aprueba en el
   * mismo acto y sale a Kepler después de contestar. `automatica: false` = quedó en la cola.
   */
  aprobacion?: {
    automatica: boolean; aprobadas: number; fallas: Array<{ folio: string; motivo: string }>;
    /**
     * `[PQ.31]` De las aprobadas, los traspasos que NO van a salir porque la escritura de traspasos
     * está apagada en su sucursal de origen. Sin esto la pantalla decía «en camino a Kepler» de
     * algo que no va a ir (auditoría 2026-10-29: 0 de 9 sucursales con traspaso encendido).
     * `null` = no se pudo medir.
     */
    traspasos_sin_escritura?: number | null;
  };
}

export interface RequisitionListRowDto {
  id: string;
  folio: string;
  estado: string;
  source_type: 'supplier' | 'branch';
  source_warehouse_id: string | null;
  target_basis: string;
  total_lines: number;
  total_units: number | string;
  total_cost: number | string;
  /** `[PQ.162]` Compra: lo que se va a pagar (con IVA e IEPS) y renglones sin tasa. Traspaso o no medido: ausente/null. */
  total_cost_ci?: number | null;
  sin_tasa?: number | null;
  notes: string | null;
  created_at: Date | string;
  approved_at: Date | string | null;
  warehouse_code: string | null;
  warehouse_name: string | null;
  supplier_name: string | null;
  /**
   * `[RQ.15]` La orden de compra de Kepler que salió de esta requisición. Las DOS o ninguna.
   * ⛔ `null` en una `ordered` NO significa "no tiene OC": significa que se ordenó antes de que
   * la columna existiera y **no se puede seguir hasta la entrada de mercancía**. Se declara.
   */
  oc_sucursal?: string | null;
  oc_folio?: string | null;
  source_warehouse_code: string | null;
  source_warehouse_name: string | null;
  /** `[AB.29]` La pidió una sucursal desde Autoabasto. `false` también si la migración no se ha aplicado. */
  requested_by_branch?: boolean;
  /** `[AB.32]` Por qué se rechazó. `null` = no se rechazó, o se rechazó antes de que existiera la constancia. */
  rejection_reason?: string | null;
  rejected_at?: string | null;
  /**
   * `[PQ.108]` Quién la generó (`created_by` → `identity.users.nombre`, o su usuario si no tiene
   * nombre) y la sucursal ASIGNADA a esa persona. `null` = sin autor registrado / la persona no tiene
   * sucursal (medido 2026-11-11: 6 de los 8 que generaron en 30 días no la tienen; son de Compras).
   */
  created_by_name?: string | null;
  created_by_warehouse_name?: string | null;
  /** `[PQ.112.4]` V0: recibida, cuántos renglones de su OC faltan por llegar en Kepler. Ausente/null = no medido. */
  recepcion_oc?: RecepcionDeLaOc | null;
}

/**
 * `[RQ.1]` Veredicto de vigencia de una requisición: ¿sus costos siguen siendo los de hoy?
 *
 * `vigente` es TERNARIO a propósito (ADR-056): `true` medido y sin cambio · `false` medido y
 * movido · `null` **no se pudo medir** (ningún renglón tiene fila en el plan o alguno de los dos
 * costos es cero). `sin_medir` dice cuántos renglones quedaron fuera de la medición, para que un
 * "vigente" sobre 2 de 130 renglones no se lea igual que uno sobre los 130.
 */
export interface RequisitionVigenciaDto {
  renglones: number;
  medibles: number;
  movidos: number;
  sin_medir: number;
  monto_capturado: number;
  monto_hoy: number;
  delta: number;
  vigente: boolean | null;
}

/** `[PQ.162]` Lo que la ficha de la requisición necesita de cada renglón para ponerle impuestos (y lo que le escribe). */
interface RenglonCI {
  sku: string;
  final_qty: number | string;
  line_cost: number | string;
  imp?: number | null;
  line_cost_ci?: number;
}

/** `[RQ.2]` Conteo por estado del universo filtrado — no de la página. */
export interface RequisitionResumenDto {
  estado: string;
  n: number;
  /**
   * `[PQ.112.4]` V0, sólo en `received`: de las compras recibidas con OC, cuántas tienen renglones sin llegar en
   * Kepler y de cuántas no se pudo leer. Sin esto la casilla «Recibidas» contaba las parciales como completas.
   */
  n_parcial?: number;
  n_sin_dato?: number;
  monto: number;
  dias_prom: number;
  dias_max: number;
  /** `[RQ.2]` Las que pasaron los 30 días — el escalón donde el costo deja de ser el de hoy. */
  n_mas_30: number;
  monto_mas_30: number;
  /**
   * `[PQ.1]` Dentro del estado, ¿cuántas tienen DOCUMENTO en Kepler? Medido el 2026-10-23: 680
   * `approved` sin salida por $19.05 M (602 traspasos) y la bandeja las contaba igual que una
   * escrita en el ERP. Tres ausencias distintas (ADR-056): `n_kepler` salió · `n_kepler_error`
   * salió mal, lo arregla una persona · `n_sin_empujar` nunca se intentó.
   */
  n_kepler: number;
  n_kepler_error: number;
  n_sin_empujar: number;
  /**
   * `[PQ.14]` De las `n_kepler_error`, cuántas NO fallaron: el motivo es que la escritura a Kepler
   * está APAGADA (KR: «KEPLER_PUSH_URL sin configurar» / «escritura … apagada»). Medido el
   * 2026-10-26: 172 de 173 errores en 30 d eran ese motivo, y la bandeja los pintaba en rojo fila
   * por fila como si cada requisición hubiera fallado. Un apagado sistémico no es un error del
   * documento (DESIGN.md §10.10, fallos parciales).
   */
  n_kepler_apagado: number;
  /** Monto y antigüedad de las que NO tienen documento en Kepler (error + sin empujar). */
  monto_sin_kepler: number;
  dias_max_sin_kepler: number;
  /**
   * `[PQ.162]` Los mismos montos como se PAGAN: compras con IVA e IEPS de la ficha de Kepler,
   * traspasos al costo. `null` = sin la réplica de Kepler: no se midió, la pantalla lo dice.
   */
  monto_ci: number | null;
  monto_mas_30_ci: number | null;
  monto_sin_kepler_ci: number | null;
}

/** `[MT.6]` Pagina de requisiciones. */
export interface RequisitionListDto {
  total: number;
  page: number;
  pageSize: number;
  rows: RequisitionListRowDto[];
  /** `[RQ.2]` Cuántas hay en cada estado, su monto y su antigüedad. Sobre TODO el filtro. */
  resumen: RequisitionResumenDto[];
}

export interface ReceiveRequisitionDto { lines?: ReceiveLineDto[]; }

const BASES: TargetBasis[] = ['min', 'reorder', 'max', 'cadence', 'demanda'];
// `[AB.15]` → `[AB.22]` Los días de cobertura de la base 'demanda' ya no son 30 fijos: vienen por
// almacén de `coberturaAutoabastoSql()` en `libs/contracts` (decisión de Francisco, 2026-10-13).
const BUCKETS: Bucket[] = ['agotado', 'bajo_minimo', 'bajo_reorden', 'sano', 'sobrestock'];
/** `[AB.14]` Las acciones de la mesa, en el orden en que las resuelve `accionExpr()`. */
const ACCIONES = ['sobrante', 'traspaso', 'traspaso_parcial', 'comprar', 'ok'] as const;
/**
 * `[AB.14]` Las acciones que viven FUERA del recorte crítico por defecto (existencia ≤ reorden):
 * un sobrante está por encima del máximo por definición. Con el recorte puesto, filtrar por ellas
 * daba una lista vacía siempre — el filtro existía y nunca devolvía nada.
 */
const ACCIONES_FUERA_DE_CRITICO = ['sobrante', 'ok'];
/**
 * `[PQ.164]` **Todo el flujo de compras es con impuestos** (Edgar, 2026-11-27: «todo es con impuestos»): el
 * costo de una caja vale lo que se pagó por ella, con el IVA y el IEPS de la ficha de Kepler.
 *
 * `JOIN_IMP(wh, sku, a)` une la ficha (`kdii`) del almacén `wh` (expresión con su id) para el `sku` (expresión)
 * y la de CEDIS como respaldo — la misma regla que el pedido (`[PQ.162]`) y el sink `[PQ.21]`.
 * `FACTOR_IMP(a)` = 1 + (IVA% + IEPS%) / 100; sin ficha vale 1 (entra sin impuesto: 0.4 % de las celdas de
 * sucursal, medido el 2026-11-27). Por JOIN y no por subconsulta correlacionada: sobre las 45 mil filas
 * del plan, el JOIN cuesta 48 → 128 ms y la subconsulta 820 ms.
 */
const JOIN_IMP = (wh: string, sku: string, a: string): string => `
          LEFT JOIN commercial.warehouses ${a}w ON ${a}w.id = ${wh}
          LEFT JOIN kepler_ods.kdii ${a}k ON ${a}k.sucursal = ${a}w.code AND ${a}k.c1 = ${sku}
          LEFT JOIN kepler_ods.kdii ${a}0 ON ${a}0.sucursal = '00' AND ${a}0.c1 = ${sku}`;
const FACTOR_IMP = (a: string): string =>
  `(1 + (abs(COALESCE(${a}k.c18, ${a}0.c18, 0)) + abs(COALESCE(${a}k.c19, ${a}0.c19, 0))) / 100.0)`;

const UUID_RX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** `[CANON.5.25]` Los parámetros de pedido que deriva `import-supplier-params` y que una persona puede pisar. */
const ORDER_PARAM_FIELDS = ['cadence_days_override', 'colchon_days', 'min_order_amount', 'min_order_boxes'] as const;

/** `[PQ.76]` Los productos de `product_ids` (CSV): sólo UUIDs, sin repetidos, hasta 2,000. */
export function productIdsDe(csv?: string): string[] {
  return [...new Set(String(csv ?? '').split(',').map((x) => x.trim()).filter((x) => UUID_RX.test(x)))].slice(0, 2000);
}

/**
 * `[PQ.76]` Filtra la lista a ciertos productos SIN tocar sus totales. Las ventanas
 * (`COUNT/SUM … OVER()`) se calculan adentro, sobre todo el filtro, y el `WHERE` de afuera sólo
 * escoge qué renglones viajan. Sin productos, el SQL es el de siempre.
 *
 * Por qué existe: Pedido pedía las tres listas con `pageSize=1000`, el servidor las topaba en 500, y
 * sumaba esos 500 como si fueran el total. Medido el 2026-11-05: traspasos 500 de 4,511 y
 * sobrestock 500 de 4,605. A los productos que quedaban fuera les faltaba su traspaso en el desglose
 * y en la requisición.
 */
export function aProductos(select: string, orden: string, limite: string, ids: string[], binds: Record<string, unknown>): string {
  if (!ids.length) return `${select}
        ORDER BY ${orden}
        ${limite}`;
  ids.forEach((id, i) => { binds[`pq76_${i}`] = id; });
  // Los totales viajan en cada renglón. Si ningún producto pedido tiene renglón, la respuesta se
  // quedaría sin totales y diría 0, y ese 0 no lo es. Por eso viaja un renglón testigo
  // (`_pq76_en = false`) que `filasDeProductos` descarta después de leer los totales.
  return `SELECT * FROM (SELECT a.*, ROW_NUMBER() OVER () AS _pq76_rn,
          a.product_id IN (${ids.map((_, i) => `:pq76_${i}`).join(',')}) AS _pq76_en
          FROM (${select}) a) pq76
        WHERE pq76._pq76_en OR pq76._pq76_rn = 1
        ORDER BY pq76._pq76_en DESC, pq76.product_id
        ${limite}`;
}

/** `[PQ.76]` Quita el renglón testigo de `aProductos` (y sus marcas). Sin filtro, deja todo igual. */
export function filasDeProductos<T extends Record<string, unknown>>(rows: T[]): T[] {
  if (!rows.length || !('_pq76_en' in rows[0])) return rows;
  return rows.filter((r) => r['_pq76_en']).map((r) => { const { _pq76_en, _pq76_rn, ...x } = r; void _pq76_en; void _pq76_rn; return x as T; });
}

/**
 * Los ajustes del motor tal como LLEGAN, que es distinto de como se guardan.
 *
 * ⚠️ Reemplaza un `any`, y NO se tipa como la fila de `commercial.replenishment_settings` a
 * propósito: las fuentes son DOS y no coinciden en tipo. Una es esa fila, cuyos `numeric`
 * llegan desde pg como TEXTO; la otra es `DEFAULT_SETTINGS`, con números de verdad. Declarar
 * `number` sería mentir sobre la mitad de los casos, y de paso volvería "redundante" el
 * `Number(...)` que hacen los lectores — que es justo lo que los protege de sumar strings.
 * El tipo dice lo que se sabe: los campos están, su tipo no se conoce hasta convertirlo.
 *
 * `undefined` entra en el alias porque `.first()` no devuelve fila cuando el tenant todavía
 * no personalizó nada, y ese caso NO es un error: cae a los defaults.
 */
type SettingsLike = Record<string, unknown> | undefined;

/**
 * ADR-052 — firmas explícitas de las tres respuestas que `autoabasto.controller.ts` (AB.13) deriva
 * con `Awaited<ReturnType<…>>`. Declaran sólo lo que el código fija; las columnas de cada fila las
 * decide el SQL y viajan como `Record<string, unknown>` (lo mismo que ya recibía el exportador).
 */
export interface CriticalStockPage {
  total: number;
  page: number;
  pageSize: number;
  target_basis: TargetBasis;
  rows: Record<string, unknown>[];
  /**
   * `[AB.14]` Si el sugerido descuenta o no lo que está en camino, y el aviso para decirlo en
   * pantalla. Viaja con la página para que ninguna pantalla afirme «neto de lo que está en
   * camino» cuando la política vigente (`transito.ts`) es no restarlo.
   */
  politica_transito: PoliticaTransito;
  aviso_transito: string;
}
/** Una sola fila de agregados; `undefined` si la consulta no devolvió fila. */
export type CriticalStockSummary = Record<string, unknown> | undefined;
export interface ReplenishmentFilters {
  warehouses: { id: string; code: string; name: string; kind: string | null; purchase_zone: string | null; is_purchase_hub: boolean | null; display_order: number | null }[];
  suppliers: Record<string, unknown>[];
  brands: Record<string, unknown>[];
  categories: Record<string, unknown>[];
}

/**
 * `[KR.4]` Lo que `pushToKepler` lee para armar el documento. Los `string | null` no son
 * pereza: `kepler_code` y `origen_kepler_code` salen de un LEFT JOIN y pueden faltar — por eso
 * hay dos `throw` que lo comprueban antes de usarlos.
 */
interface CabeceraPushKepler {
  id: string;
  folio: string;
  estado: string;
  source_type: string | null;
  total_cost: string | number | null;
  kepler_sucursal: string | null;
  kepler_folio: string | null;
  /** `[PQ.174]` Ligada a una OC de Kepler (a mano, por `[PQ.69]` o por la ficha): no se escribe. */
  oc_sucursal?: string | null;
  oc_folio?: string | null;
  wcode: string | null;
  kepler_code: string | null;
  prov_code: string | null;
  prov_name: string | null;
  origen_kepler_code: string | null;
  /** `[PQ.109]` Los nombres de las dos sucursales, para que el motivo diga CUÁL Kepler no contestó. */
  wname?: string | null;
  origen_name?: string | null;
  /** `[PQ.109]` Para no prometer el reintento solo a quien no lo tiene (`reintentarKepler`). */
  approved_at?: string | Date | null;
  /** `[PQ.198]` El motivo del intento anterior: si lo hay, éste es un reintento y lleva el freno de DT38. */
  kepler_error?: string | null;
}

/**
 * `[PQ.109]` El motivo cuando el envío LANZA en vez de devolver un rechazo — hoy, un Kepler que no
 * contesta (`pool.connect()` del adapter está fuera de su try). Dice CUÁL Kepler, por nombre, y qué
 * pasa después: el reintento solo existe para compras aprobadas desde que hay escritura
 * (`reintentarKepler`); lo demás se reintenta desde la ficha. No afirma «no contestó» de una falla
 * que no es de conexión.
 */
export function motivoSinRespuesta(
  cab: { estado: string; wname?: string | null; origen_name?: string | null; approved_at?: string | Date | null },
  tipo: 'compra' | 'traspaso', sucDoc: string, e: unknown,
): string {
  const detalle = String((e as { message?: string })?.message || 'sin detalle').slice(0, 200);
  const nombre = (tipo === 'traspaso' ? cab.origen_name : cab.wname) || `la sucursal ${sucDoc}`;
  const conexion = /timeout|ECONNREFUSED|ETIMEDOUT|EHOSTUNREACH|ENETUNREACH|ENOTFOUND|terminated|connect/i.test(detalle);
  const aprobada = cab.approved_at ? new Date(cab.approved_at) : null;
  const solo = tipo === 'compra' && cab.estado === 'approved' && !!aprobada
    && aprobada.getTime() >= new Date(`${INICIO_ENVIO_AUTOMATICO}T00:00:00-06:00`).getTime();
  // `[PQ.198]` El traspaso aprobado también lo reintenta el worker, pero NO todos (sólo los que guardan su
  // unidad, dentro de su plazo y con la migración puesta): prometerlo aquí sería falso para los demás. El
  // botón de la ficha sigue sirviendo, y el apartado impide que los dos escriban a la vez.
  return `${conexion ? `El Kepler de ${nombre} no contestó` : `${MOTIVO_FALLO_ENVIO} ${nombre}`} (${detalle}); `
    + `${solo ? 'la Suite la reintenta sola cada 30 min' : 'reintenta desde la ficha'}.`;
}

/** `[KR.6]` El renglón tal como sale de la consulta: `numeric` de pg llega como string. */
interface LineaPushKepler {
  sku: string;
  nombre: string;
  final_qty: string | number;
  unit_cost: string | number | null;
  line_cost: string | number | null;
  box_factor: string | number | null;
  /** `[PQ.197]` En qué se levantó (sólo traspaso). Ausentes si la migración no está; NULL en lo anterior. */
  order_qty?: string | number | null;
  order_uom?: string | null;
  order_uom_factor?: string | number | null;
}

@Injectable()
export class CommercialReplenishmentService {
  private readonly logger = new Logger(CommercialReplenishmentService.name);

  constructor(
    private readonly tk: TenantKnexService,
    private readonly tenantCtx: TenantContextService,
    private readonly scanner: ReplenishmentScannerService,
    /** `[ZN.3.3]` El alcance de datos (ADR-050): sobre QUE sucursales, no si la pantalla abre. */
    private readonly scope: ScopeService,
    /**
     * `[KR.4]` La puerta hacia Kepler. **`@Optional()` a propósito**: sin binding —o sin
     * `KEPLER_PUSH_URL`— todo el módulo sigue funcionando igual y sólo `pushToKepler` contesta
     * que no está habilitado. Escribir al ERP es exactamente la clase de cosa que uno quiere
     * poder apagar sin tocar a quien arma la requisición.
     */
    @Optional() @Inject(KEPLER_REQUISITION_SINK_PORT) private readonly keplerSink?: KeplerRequisitionSinkPort,
    /**
     * `[RA-UX.11b]` El caché por tenant (Redis) para la consulta pesada del workbook. **`@Optional()`
     * a propósito**: sin él la pantalla funciona igual, sólo que sin caché — y un proveedor que falta
     * no tumba el arranque de la API (lo que pasó en #414 con una firma inyectada).
     */
    @Optional() private readonly cache?: TenantCacheService,
  ) {}

  /**
   * `[RA-UX.11b]` Cuánto vive el cálculo pesado del workbook en caché. Medido el 2026-10-22 con el
   * servicio real: la consulta principal tarda **2.2–2.9 s** y no baja retocándola (5 variantes, mismo
   * resultado y mismo tiempo dentro del ruido): recalcula los 5,626 productos en CADA filtro y en CADA
   * página. 60 s es menos que el ciclo del importer que lo alimenta (15 min), así que el caché no
   * cambia qué tan viejo es el dato en ningún caso que la píldora de frescura no diga ya.
   */
  static readonly WB_CACHE_MS = 60_000;

  // RA-PRO.27 — la migración 20260728170000 (settings + columnas de override) puede ir por
  // detrás del deploy del código (o quedar bloqueada por otra migración del batch). Este check
  // cacheado deja que la personalización DEGRADE a auto+global sin 500 hasta que exista el schema,
  // y se auto-cure cuando aplique. null = aún sin verificar en este proceso.
  private raPro27Ready: boolean | null = null;
  private async personalizationReady(trx: any): Promise<boolean> {
    if (this.raPro27Ready != null) return this.raPro27Ready;
    try {
      const r = await trx.raw(`SELECT to_regclass('commercial.replenishment_settings') IS NOT NULL AS t,
        EXISTS(SELECT 1 FROM information_schema.columns WHERE table_schema='catalog' AND table_name='suppliers' AND column_name='fill_rate_override') AS c`);
      this.raPro27Ready = !!(r.rows[0]?.t && r.rows[0]?.c);
    } catch { this.raPro27Ready = false; }
    if (!this.raPro27Ready) this.logger.warn('RA-PRO.27: schema de personalización ausente — pedido en modo auto+global (aplica la migración 20260728170000).');
    return this.raPro27Ready;
  }
  // `[CANON.5.25]` — la migración 20261106135431 agrega `catalog.suppliers.order_params_source`.
  // Mismo patrón que arriba: si el código llega antes que la columna, se guarda sin marcar (el
  // importer clasifica lo que encuentre sin llave) en vez de dar 500. null = aún sin verificar.
  private paramsSourceReady: boolean | null = null;
  private async orderParamsSourceReady(trx: Knex): Promise<boolean> {
    if (this.paramsSourceReady != null) return this.paramsSourceReady;
    try {
      const r = await trx.raw(`SELECT EXISTS(SELECT 1 FROM information_schema.columns
        WHERE table_schema='catalog' AND table_name='suppliers' AND column_name='order_params_source') AS c`);
      this.paramsSourceReady = !!r.rows[0]?.c;
    } catch { this.paramsSourceReady = false; }
    if (!this.paramsSourceReady) this.logger.warn('CANON.5.25: falta catalog.suppliers.order_params_source — los parámetros se guardan sin marcar «manual» (aplica la migración 20261106135431).');
    return this.paramsSourceReady;
  }
  /** `[CANON.5.25]` Marca como capturados por una persona los campos de pedido que trae `upd`. */
  private async marcarParamsManual(trx: Knex, upd: Record<string, unknown>): Promise<void> {
    const campos = ORDER_PARAM_FIELDS.filter((c) => c in upd);
    if (!campos.length) return;
    const uid = this.tenantCtx.get()?.userId;
    upd.updated_by = uid && UUID_RX.test(uid) ? uid : null;
    if (!(await this.orderParamsSourceReady(trx))) return;
    const marca = JSON.stringify(Object.fromEntries(campos.map((c) => [c, 'manual'])));
    upd.order_params_source = trx.raw(`coalesce(order_params_source, '{}'::jsonb) || ?::jsonb`, [marca]);
  }
  // `fill_min_lines_erp` (25) es el umbral de la cadena de Kepler y NO comparte el 3 de arriba:
  // ese 3 nació para la evidencia app-nativa. Ver `[RA-DYN.U7]` y la migración 20261003120000.
  private readonly DEFAULT_SETTINGS = { fill_window_days: 180, fill_min_lines: 3, fill_min_lines_erp: 25, fill_max_inflate: 1.30, default_coverage_days: 30 };


  // WMS-REC.8 (ADR-053) — el fill rate suma la EVIDENCIA DE RECEPCIÓN, no sólo las OCs.
  //
  // Hasta acá el cumplimiento se medía únicamente con `commercial.purchase_orders`
  // (`received_qty/ordered_qty`), o sea con las OCs app-nativas. La compra mayoritaria
  // nace en Kepler, así que para la mayoría de los proveedores ese denominador está vacío
  // y el fill rate salía 1.0 por falta de datos, no por buen surtido. El reclamo del vale
  // (`commercial.receiving_claims`) es la evidencia que faltaba: expected vs lo que de
  // verdad bajó del camión, con un humano pudiendo descartarlo si el error fue nuestro.
  //
  // Se UNE al mismo grano (mismos `ord`/`recv`/`n`) en vez de agregar un peldaño de
  // precedencia: la fórmula no cambia, sólo tiene más evidencia. Sin reclamos y sin vales
  // el número es idéntico al de antes.
  private claimsReady: boolean | null = null;
  private async receivingClaimsReady(trx: any): Promise<boolean> {
    if (this.claimsReady != null) return this.claimsReady;
    try {
      const r = await trx.raw(`SELECT to_regclass('commercial.receiving_claims') IS NOT NULL AS t`);
      this.claimsReady = !!r.rows[0]?.t;
    } catch { this.claimsReady = false; }
    if (!this.claimsReady)
      this.logger.warn('WMS-REC.8: falta commercial.receiving_claims — el fill rate sigue midiéndose sólo con OCs (aplica la migración 20260908150000).');
    return this.claimsReady;
  }

  /**
   * Subconsulta del fill rate por EVIDENCIA DE RECEPCIÓN (vales cerrados + reclamos).
   *
   * `ord` = lo que el documento decía traer · `recv` = eso menos lo reclamado que sigue
   * en pie (`status <> 'discarded'`) · `n` = renglones, para el mínimo de confianza.
   *
   * Detalles que no son adorno:
   *  - **Sólo origen proveedor**: los traspasos internos (`TI###`) no son cumplimiento de
   *    un tercero, y meterlos le bajaría el fill rate a un proveedor por una merma de casa.
   *  - **`COALESCE(qty_claimed, 0)`**: un `dañado` al que todavía nadie le capturó la
   *    cantidad penaliza 0. No se inventa el daño; y le da al comprador una razón concreta
   *    para teclearla.
   *  - `deleted_at IS NULL` en el proveedor: un proveedor dado de baja no arrastra historia.
   *
   * @param grain `supplier` (grano proveedor) o `product` (grano SKU × proveedor).
   */
  private recvFillSubquery(grain: 'supplier' | 'product'): string {
    const extraCol = grain === 'product' ? ', l.product_id' : '';
    const extraGroup = grain === 'product' ? ', l.product_id' : '';
    const extraWhere = grain === 'product' ? ' AND l.product_id IS NOT NULL' : '';
    return `
          SELECT sup2.id AS supplier_id${extraCol},
                 SUM(l.expected_qty) AS ord,
                 SUM(GREATEST(0, l.expected_qty - COALESCE(cl.penalizado, 0))) AS recv,
                 COUNT(*) AS n
            FROM commercial.receiving_lines l
            JOIN commercial.receiving_sessions s2
              ON s2.tenant_id = l.tenant_id AND s2.id = l.session_id
            JOIN catalog.suppliers sup2
              ON sup2.tenant_id = s2.tenant_id
             AND UPPER(TRIM(sup2.code)) = UPPER(TRIM(s2.supplier_code))
             AND sup2.deleted_at IS NULL
            LEFT JOIN (
                   SELECT receiving_line_id, SUM(COALESCE(qty_claimed, 0)) AS penalizado
                     FROM commercial.receiving_claims
                    WHERE tenant_id = :t AND status <> 'discarded'
                    GROUP BY receiving_line_id
                 ) cl ON cl.receiving_line_id = l.id
           WHERE l.tenant_id = :t
             AND s2.status = 'closed'
             AND s2.supplier_code !~* '^TI[0-9]'
             AND l.expected_qty > 0${extraWhere}
             AND COALESCE(s2.closed_at, s2.created_at) >= now() - make_interval(days => :fwin::int)
           GROUP BY sup2.id${extraGroup}`;
  }

  // `[RA-DYN.U7]` — EL CUMPLIMIENTO MEDIDO EN KEPLER ENTRA AL MOTOR.
  //
  // `[RA-DYN.U5/U6]` dejó `analytics.mv_supplier_fill_rate` en prod (86,833 renglones de la cadena
  // `X-A-35` → `X-A-37`, 329 proveedores) y servía para negociar. No tocaba el pedido. Mientras
  // tanto el motor ya tenía el mecanismo (`÷ fill rate`, RA-PRO.27) alimentado por tres fuentes
  // que, medidas contra prod el 2026-10-02, están prácticamente vacías:
  //
  //     fill_rate_override (captura manual) ...   0 de 994 proveedores
  //     nuestras OCs recibidas ................   4 proveedores,  18 renglones
  //     reclamo del andén .....................   6 proveedores,  30 renglones
  //     la cadena de Kepler (esto) ............ 329 proveedores, 86,833 renglones
  //
  // O sea: el motor corregía por cumplimiento sólo en el papel. Todos los demás proveedores
  // tomaban 1.0, que significaba *no sé*, no *me surte completo*.
  //
  // ── El grano es PROVEEDOR, y eso se midió, no se supuso ──────────────────────────────────
  // La intuición decía SKU: el faltante está concentrado (en MONDELEZ el peor 10% de los SKUs
  // carga el 49.5%, y 80 de sus 174 SKUs nunca fallaron). Pero partiendo la historia de cada
  // proveedor en dos mitades y preguntando si la primera predice la segunda:
  //
  //     grano (proveedor, SKU) ... 3,276 pares ... correlación 0.240
  //     grano proveedor .........   190 prov. ... correlación 0.495   <-- el doble
  //
  // ⭐ El faltante se amontona DENTRO de un periodo, pero **cuáles** SKUs fallan cambia entre
  // periodos. Lo que se repite es el nivel del proveedor. Cablearlo por SKU habría sido cablear
  // ruido con más resolución.
  //
  // ── ⛔ LO QUE ESTE NÚMERO NO PUEDE DISTINGUIR ────────────────────────────────────────────
  // Un renglón que **nosotros** cancelamos se ve igual que uno que el proveedor no surtió: Kepler
  // no lo marca en la línea. Por eso el inflado va **topado** por `fill_max_inflate` (1.30) y por
  // un umbral de muestra medido, y por eso la pantalla **declara** el fill rate junto al pedido en
  // vez de inflarlo en silencio. Si el faltante fuera culpa nuestra, inflar el pedido construye
  // sobrestock — y el sobrestock no grita, a diferencia del agotado.
  //
  // ── Se excluye al proveedor con nombre homónimo ──────────────────────────────────────────
  // `catalog.suppliers` tiene 202 nombres repetidos; su calificación mezcla negocios distintos.
  // Cuesta poco dejarlos fuera (3 proveedores, $2,393 del delta) y evita acusar a uno por otro.
  private erpFillOk: boolean | null = null;
  private async erpFillReady(trx: Knex.Transaction): Promise<boolean> {
    if (this.erpFillOk != null) return this.erpFillOk;
    try {
      const r = await trx.raw(`SELECT to_regclass('analytics.mv_supplier_fill_rate') IS NOT NULL AS t`);
      this.erpFillOk = !!r.rows[0]?.t;
    } catch { this.erpFillOk = false; }
    if (!this.erpFillOk)
      this.logger.warn('[RA-DYN.U7] falta analytics.mv_supplier_fill_rate — el pedido NO corrige por cumplimiento del proveedor (aplica la migración 20261002190000).');
    return this.erpFillOk;
  }

  /**
   * Fill rate por proveedor desde la cadena de Kepler, a la ventana y al umbral configurados.
   *
   * Pondera por DINERO (`importe_no_surtido / importe_pedido`), no por renglones: un faltante de
   * $5 y uno de $500,000 no pesan igual en lo que hay que volver a pedir. Las cantidades no se
   * suman entre SKUs — serían unidades distintas; el importe sí es conmensurable.
   */
  private erpFillSubquery(): string {
    return `
          SELECT supplier_id,
                 1 - sum(importe_no_surtido) / NULLIF(sum(importe_pedido), 0) AS fr,
                 count(*)::int AS n
            FROM analytics.mv_supplier_fill_rate
           WHERE supplier_id IS NOT NULL
             AND primera_entrega >= current_date - make_interval(days => :fwin::int)
           GROUP BY supplier_id
          HAVING count(*) >= :fminerp::int
             AND sum(importe_pedido) > 0
             AND NOT bool_or(supplier_ambiguo)`;
  }

  // `[PQ.169]` D49 (Edgar, 2026-11-27): «si la cobertura pide 30, lo hace en base a 30». El fill
  // rate YA NO MULTIPLICA el pedido (antes 1 ÷ fill, topado en `fill_max_inflate` ×1.30): sólo se
  // publica como dato. Por qué es seguro, medido en prod el 2026-11-27: de los 125 canales de compra
  // de los 40 proveedores que se inflaban, 117 reciben entrega cada 30 días o menos (mediana 13 d),
  // así que lo que no surten vuelve a salir en el siguiente pedido — el motor resta la existencia
  // real, no la pedida. Y el inflado no se podía arbitrar: Kepler no distingue un renglón que
  // NOSOTROS cancelamos de uno que el proveedor no surtió. Caso que lo destapó: Salsa Valentina en
  // Morelia Abastos, 30 d de cobertura → 49 d (×1.265 temporada × 1.30 surtido) → recorte a 45 d.
  // `fill_max_inflate` se queda en la tabla (no se borran columnas) pero nada lo lee.

  /** Los parámetros del fill rate que se PUBLICA, con degradación a defaults si falta la migración. */
  private fillBinds(st: SettingsLike): { fwin: number; fminerp: number } {
    return {
      fwin: Math.max(30, Number(st?.fill_window_days) || this.DEFAULT_SETTINGS.fill_window_days),
      // ⛔ NO es `fill_min_lines` (3). Ese umbral es para la evidencia app-nativa; medido contra
      // prod, debajo de 25 renglones el fill rate del ERP tiene correlación CERO con su propio
      // futuro. Ver la migración 20261003120000.
      fminerp: Math.max(25, Number(st?.fill_min_lines_erp) || this.DEFAULT_SETTINGS.fill_min_lines_erp),
    };
  }

  // RA-PRO.28 — verificación de UNIDAD DE VENTA para no inflar pedidos. Un SKU se vende en
  // unidades distintas por canal (retail pieza/kg, mayoreo caja/cubeta); el ratio de precio
  // implícito (mayoreo $/u ÷ retail $/u) revela el factor real. Deriva dos factores:
  //   SUF = sub-unidades de demanda por UNIDAD DE STOCK (granel=ratio, normal=1) → alinea
  //         la demanda (kg) con la existencia (cubetas).
  //   BF  = unidades de stock por CAJA de pedido (granel=1, bad-fs=round(ratio), normal=factor_sale).
  // Override manual por SKU en commercial.product_unit_overrides (respaldo).
  private uovReady: boolean | null = null;
  private async unitOverrideReady(trx: any): Promise<boolean> {
    if (this.uovReady != null) return this.uovReady;
    try {
      const r = await trx.raw(`SELECT to_regclass('commercial.product_unit_overrides') IS NOT NULL AS t`);
      this.uovReady = !!r.rows[0]?.t;
    } catch { this.uovReady = false; }
    return this.uovReady;
  }
  // RA-PRO.31 — la lógica de ratio de canal, SUF/BF y el factor de caja canónico (RA-PRO.30)
  // vive ahora en el feed database/importers/kepler/import-replenishment-plan.js, que precomputa
  // el fact analytics.replenishment_plan que leen purchaseSuggestion/transferPlan/overstockList.

  private basis(v?: string): TargetBasis {
    return BASES.includes(v as TargetBasis) ? (v as TargetBasis) : 'max';
  }
  private targetCol(b: TargetBasis): string {
    if (b === 'demanda') return this.demandTarget();
    return b === 'min' ? 'rp.min_stock' : b === 'reorder' ? 'rp.reorder_point' : 'rp.max_stock';
  }

  /**
   * `[AB.15]` El objetivo de /compras/pedido, en la unidad NATIVA del almacén (la de `oh`).
   *
   * `workbook()` calcula el pedido en CAJAS por celda como
   *     venta_diaria × temporalidad × cobertura ÷ (SUF × BF)  −  existencia ÷ DBF
   * con SUF = suf, BF = bf y DBF = display_bf ?? bf, todos de `analytics.replenishment_plan`.
   * Acá se devuelve el primer término multiplicado por DBF, para que al restarle `oh` y dividir
   * entre el factor del almacén salga la MISMA cantidad en cajas que ve el comprador. Se copian
   * los COALESCE de `workbook()` tal cual: si divergieran, las dos pantallas volverían a decir
   * cosas distintas del mismo producto, que es justo lo que esta base existe para evitar.
   *
   * Lo que `workbook()` aplica y esto NO:
   *  · (hasta `[PQ.169]` también el factor de cumplimiento del proveedor; desde D49 ya no infla
   *    en ningún lado, así que en eso las dos pantallas coinciden);
   *  · retener el renglón cuando el peldaño está contradicho (RUNG_OK): acá la cantidad se sigue
   *    mostrando y sólo el $ se retiene (`rungMedible()`), como en el resto de la mesa.
   *
   * Requiere `rpl` (analytics.replenishment_plan) joineado.
   */
  private demandTarget(): string {
    // `[AB.22]` La cobertura es por almacén (sucursales 21 d, rutas 2.5 d, el resto 30 d): sale del
    // mismo mapa del contrato que lee la pantalla. El código se busca desde el propio renglón del
    // plan (`rpl`) y NO desde un alias `w`: el conteo ligero y el sobrante de la red (`sbp`) usan el
    // objetivo sin unir `commercial.warehouses`, y con `w.code` las cuatro pantallas daban 500
    // (visto en local 2026-10-13). La búsqueda es por llave primaria.
    const codigo = `(SELECT aw.code FROM commercial.warehouses aw
                      WHERE aw.tenant_id = rpl.tenant_id AND aw.id = rpl.warehouse_id)`;
    return `(COALESCE(rpl.daily_pieces, 0) * COALESCE(rpl.season_ratio, 1) * ${coberturaAutoabastoSql(codigo)}
             / (COALESCE(rpl.suf, 1) * COALESCE(rpl.bf, 1)) * COALESCE(rpl.display_bf, rpl.bf, 1))`;
  }
  /**
   * RA.12 — los almacenes sobre los que corre la consulta, en uuid.
   *
   * `[ZN.3.3]` Antes esto era sólo un parser: leía `warehouse_ids`/`warehouse_id` del query y
   * devolvía los uuids válidos. O sea que **quien no filtraba, veía la red completa** — el
   * fail-open que ADR-050 retira. Ahora lo pedido se intersecta con lo que la persona alcanza
   * (`ScopeService.warehouseIds`, que además acepta el código de sucursal y lo traduce).
   *
   * Tres estados, y los tres importan:
   *   - `null` = no hay que filtrar (alcance `all` y nadie pidió nada). Es el caso del comprador
   *     de red, que es la mayoría de quien entra acá.
   *   - `[...]` = esas sucursales.
   *   - `[]` = **ninguna**, y ese `[]` TIENE que llegar al `WHERE`. El patrón viejo
   *     `if (whIds.length) ...` lo leía como "todas", que es exactamente el defecto.
   *
   * Por eso las llamadas quedaron `if (whIds)`, no `if (whIds.length)`: en SQL crudo, donde un
   * `IN ()` vacío no compila, el equivalente es un `false` explícito.
   */
  private async whIds(q: object, area: string = AREA): Promise<string[] | null> {
    // `object` y no `Record<string, unknown>`: las Query de este archivo son interfaces con
    // campos declarados, y TS no las considera asignables a un indice de string. El cast es de
    // FORMA, no de contenido — `warehouseIds` sólo lee los alias de `PARAM_ALIASES`.
    // `[AB.13]` El área la decide quien llama: Autoabasto vive en el proyecto Almacén y su
    // alcance es el del almacenista ahí, no el que tenga en Compras.
    return this.scope.warehouseIds(q as Record<string, unknown>, area === AREA ? 'compras/pedido' : 'almacen/autoabasto', area);
  }

  /** Expresiones SQL compartidas (existencia disponible, en tránsito, bucket). */
  /**
   * La existencia disponible, en la unidad nativa del almacén.
   *
   * `[AB.15]` Dos fuentes, y la base del objetivo decide cuál:
   *  · `'stock'` (Compras, default): la existencia del ODS EN VIVO (`EXISTENCIA_ODS_SQL`, alias `s`). Hasta
   *    `[CANON.7.2]` (2026-11-19) era la copia `commercial.stock` menos lo reservado, con el CEDIS congelado desde
   *    el 16-oct; la vista no tiene apartados, así que `reserved_quantity` es 0.
   *  · `'plan'` (base 'demanda' de Autoabasto): `analytics.replenishment_plan.stock_pz`, que es lo
   *    que lee `workbook()` en /compras/pedido. Sale de la vista `v_erp_stock_on_hand` (ODS de
   *    Kepler) y toma el CEDIS 00 sólo desde su corte a Kepler (30-sep-2026). La copia, en cambio,
   *    se quedó con la foto de Wincaja del CEDIS del 29-sep (196 renglones, medido 2026-10-12): con
   *    ella el almacenista y el comprador veían existencias distintas del mismo CEDIS.
   * Con `'plan'` la query tiene que joinear `rpl`.
   */
  private onHand(fuente: 'stock' | 'plan' = 'stock') {
    return fuente === 'plan'
      ? '(COALESCE(rpl.stock_pz,0))'
      : '(COALESCE(s.quantity,0) - COALESCE(s.reserved_quantity,0))';
  }
  // Factor de caja POR ALMACÉN, para mostrar cantidades en la unidad más grande (la caja). Los
  // almacenes de Wincaja guardan la existencia en SU unidad de venta (el paquete en multi-pack),
  // no en la unidad base como Kepler → dividir por el resolver canónico (c84) daba cajas ~10× bajas.
  //
  // ADR-055 — la regla ya NO vive acá: sale de `analytics.v_warehouse_box_factor`. La versión
  // anterior hardcodeaba `w.code IN ('MD-30','MD-32')`, así que dejaba fuera el CEDIS `00` (que
  // también es Wincaja), y leía `analytics.wincaja_product_box_factor`, una tabla alimentada por
  // importer — justo lo que la regla principal del proyecto retira. La vista lo deriva de
  // `wincaja.articulos.factor_venta` y de la escalera del ODS, sin importer de por medio.
  // Requiere que la query joinee `vbf` (analytics.v_warehouse_box_factor). >=1.
  private cajaFactor() {
    return 'GREATEST(COALESCE(vbf.box_factor, 1), 1)';
  }
  // OC a recibir, en UNIDADES DE STOCK (que es la unidad de `oh`/`target` acá). Sale del fact
  // `analytics.replenishment_plan`, que lo deriva del ODS en cajas → ×bf lo devuelve exacto a
  // unidades de stock (round-trip del mismo bf, sin pérdida). Antes venía de la tabla
  // `analytics.purchase_in_transit`, que se retiró junto con su importer — ver GOTCHAS §25.
  //
  // `[RA.TR]` (2026-10-09) — cuánto se RESTA lo decide `POLITICA_TRANSITO`, en un solo archivo
  // (`transito.ts`), porque seis consultas distintas hacían esta resta a mano y bastaba mover una
  // para que la tabla contradijera a su propio detalle. Hoy la política es `ignorar`: no se resta.
  // El porqué, con las 394 OC medidas, vive en `transito.ts` — acá sólo se consume.
  private transitDescuento() {
    return `(${transitoDescontado('rpl.transit_eff_cajas', 'rpl.transit_cajas')}) * COALESCE(rpl.bf, 1)`;
  }
  // Lo que se MUESTRA es el crudo, el papel que el comprador puede ir a buscar por folio — es la
  // única cifra que cuadra con el diálogo de "En camino". ⚠️ Antes acá se mostraba la cifra PESADA
  // mientras el comentario afirmaba que se mostraba la cruda: la columna y el diálogo nunca
  // cuadraron. Se corrige de paso.
  private transitMostrado() {
    return `(${transitoMostrado('rpl.transit_cajas')}) * COALESCE(rpl.bf, 1)`;
  }
  // Costo unitario para valorizar el sugerido. Canónico = cost_with_tax (costo vivo por
  // PIEZA desde kdik.c16, saneado 2026-07-15); cost_base (costo_matriz) es fallback — está
  // a escala de CAJA/PAQUETE en muchos granel, lo que inflaba el encargo ~16.6% al
  // multiplicarlo por piezas. Ambos reportes (crítica + /salidas) valorizan igual ahora.
  //
  // ✅ U.0 (2026-09-03) — "por PIEZA" CONFIRMADO con medición, no con la palabra del comentario.
  // Contra la escalera del ERP (`analytics.v_supplier_cost_ladder`), `cost_with_tax / u1_cost` se
  // agrupa en múltiplos de IMPUESTO exactos a 4 decimales sobre 6,626 SKUs / $116.8M de venta 90d:
  // 1.0000 exento (960) · 1.0800 IVA 8% (1,886 · $69.3M) · 1.1600 IVA 16% (1,507) · 1.2400 IVA+IEPS
  // (1,987 · $29.8M). La razón contra `box_cost` es 0.058. O sea `cost_with_tax = u1_cost × (1+imp)`:
  // peldaño BASE, bruto de impuesto. `import-demand-clean.js` decía "por CAJA" y estaba equivocado
  // (corregido allá). ⚠️ La cantidad que lo multiplica sigue sin declarar su peldaño — eso es lo
  // que audita `analytics.v_unit_rung_audit`. Ver docs/UNIDADES_DE_MEDIDA.md §8quater.
  //
  // ⚠️ 110 SKUs ($493k de venta 90d) dan razón mediana 3.47 contra `u1_cost`: ésos SÍ son
  // sospechosos de peldaño, no de impuesto. Van a la bandeja, no a este COALESCE.
  //
  // ⭐⭐ [VA.4] Edgar, 2026-09-11: *"quiero una verdad absoluta en Kepler, Wincaja no me importa"*.
  // El costo de la pierna KEPLER lo dice su árbitro (`analytics.v_erp_unit_cost`, KE.3), no el
  // catálogo. El catálogo da UN costo por producto cuando el 86% tiene más de uno (cada ERP
  // costea su almacén) y encima prefería el BRUTO.
  //
  // ⛔ Es un `CASE` por ERP, NO un COALESCE — el patrón de ADR-059 R1 y de KE.3: cada ERP se
  // juzga con SU evidencia. Y el ELSE cubre también `catalogo_*`, que ya ES el catálogo.
  //
  // ── Por qué Wincaja se queda como estaba, y no es pereza ──────────────────────────────────
  //
  // Se intentó cablear los dos y el antes/después lo frenó: el sugerido subía **+36.79%
  // ($17,092,646)**, todo de Wincaja, con razones pegadas EXACTAS al factor de caja (x15.99,
  // x50.00, x12.00, x20.00). En una parte de Wincaja el `costo_promedio` viene por la unidad de
  // venta (el paquete, ADR-055) mientras `rp.max_stock` está en PIEZAS.
  //
  // ⚠️ Y NO es sistémico —dividir por el factor lo empeora: la razón mediana pasa de 0.9999 a
  // 0.0600 y los pegados caen de 6,731 a 745—. O sea el 67% de Wincaja está bien y el daño lo
  // concentra un subconjunto (granel 12/25 KG, multipacks) que carga volúmenes enormes. Declarado
  // en `analytics.declared_gaps` como `costo_arbitro_no_conmensurable_reabasto`.
  //
  // ── La pierna Kepler, medida antes de cablearla ───────────────────────────────────────────
  //
  //   razon arbitro/catalogo: p10 0.8405 · mediana 0.9259 · p90 1.0014   (= 1/(1+IVA))
  //   dentro de la banda fiscal 0.80-1.05 .... 19,340 de 20,917 = 92.46%
  //   con la FIRMA de unidad cruzada ......... 0
  //
  // O sea en Kepler el cambio es SOLO la corrección de impuesto: el sugerido baja **−10.64%**
  // ($13,117,950 → $11,722,814), y esa baja es correcta porque el IVA de compra es ACREDITABLE
  // — no es un costo.
  //
  // ⛔ Sin `, 0)` en la rama Kepler: donde el árbitro dice `sin_costo` el valor sale NULL y la
  // columna queda vacía. Un costo ausente dibujado como 0 valúa en cero y se lee como "gratis".
  //
  // [AUD-DAT.31] Wincaja ya no existe (2026-11-12): el resolvedor sólo publica Kepler, así que la
  // rama `wincaja_costo_promedio` (valuaba con el catálogo) se retiró. Los renglones del plan de los
  // almacenes RUTA-* quedan sin costo: vacío, no inventado.
  private costUnit() {
    return `euc.costo_unitario`;
  }
  /**
   * U.2 — ¿se puede valuar esta fila? El costo unitario de arriba está en peldaño BASE (medido en
   * U.0); la CANTIDAD que lo multiplica está en la unidad nativa del almacén, y quien dice si esas
   * dos coinciden es `analytics.v_unit_rung_audit`: contrasta el divisor que usamos contra el que
   * implica el costo que el ERP pagó por esa MISMA unidad.
   *
   * ⚠️ Se lee del FACT (`analytics.replenishment_plan.rung_veredicto`), NO de la vista. La vista es
   * la fuente auditable pero cuesta 8.2 s / 25 s; joinearla dos veces en el plan de traspaso llevó
   * esa página de 4.5 s a 29 s. El nocturno la paga una vez y baja el veredicto al fact (mig
   * 20260903170000); todos los consumidores de acá ya traen `replenishment_plan` joineado, así que
   * esto no agrega NI UN join.
   *
   * Sólo los veredictos EN CONTRA se persisten → `IS NULL` significa "nada me impide valuar",
   * no "sin dato". `z_no_arbitrable` NO entra: es ausencia de árbitro (el SKU no tuvo compra
   * reciente que comparar), y ausencia de evidencia no es evidencia en contra.
   */
  private rungMedible() { return 'rpl.rung_veredicto IS NULL'; }
  // Venta mensual estimada ($) = demanda diaria × 30 × precio de venta (costo × (1+markup)).
  // Usa columnas ya joineadas (ih.avg_daily_units, pr.cost_with_tax, pr.markup_pct) — sin join
  // nuevo. Da el PESO en dinero del producto para priorizar junto al rank por unidades: el #1
  // por velocidad puede mover $500 o $50,000.
  // ⛔ [PQ.167] Sin markup o sin costo, NULL: antes caía al valor A COSTO dentro de una columna A
  // PRECIO, y la columna y su total mezclaban dos bases (2,138 de 11,197 productos activos sin markup,
  // medido el 2026-11-27). Base: precio CON impuestos (cost_with_tax ya los trae).
  private monthlyRevenue() {
    return `CASE WHEN pr.cost_with_tax IS NULL OR pr.markup_pct IS NULL THEN NULL
                 ELSE ROUND(COALESCE(ih.avg_daily_units,0) * 30 * pr.cost_with_tax * (1 + pr.markup_pct/100.0), 2) END`;
  }
  private bucketExpr(oh: string = this.onHand()) {
    return `CASE
      WHEN ${oh} <= 0 THEN 'agotado'
      WHEN ${oh} <= rp.min_stock THEN 'bajo_minimo'
      WHEN ${oh} <= rp.reorder_point THEN 'bajo_reorden'
      WHEN rp.max_stock > 0 AND ${oh} > rp.max_stock THEN 'sobrestock'
      ELSE 'sano' END`;
  }
  /**
   * RA-PRO.9/13 — objetivo por CADENCIA de ciclo (compartido por criticalStock y worklist):
   * nivel = demanda_diaria × (cadencia + lead efectivo) + safety; sin canal/cadencia cae al
   * máximo. Override manual por proveedor (sup.cadence_days_override, solo COMPRA) usa
   * cadencia_override + colchón. El lead de traspaso (tránsito hub→spoke) no es deducible del
   * feed → default 3d, afinable por canal (rc.lead_time_days); compra usa lead del proveedor (o 7).
   * Requiere que la query joinee rc/sup/ih/rp con esos alias.
   */
  private cadenceTarget(): string {
    const effLead = `(CASE WHEN rc.via='transfer' THEN COALESCE(rc.lead_time_days, 3) ELSE COALESCE(rc.lead_time_days, sup.lead_time_days, 7) END)`;
    return `COALESCE(
      CASE
        WHEN sup.cadence_days_override IS NOT NULL AND COALESCE(rc.via,'purchase') <> 'transfer'
          THEN ceil(COALESCE(ih.avg_daily_units,0) * (sup.cadence_days_override + COALESCE(sup.colchon_days,0)))
        WHEN rc.cadence_days IS NOT NULL
          THEN ceil(COALESCE(ih.avg_daily_units,0) * (rc.cadence_days + ${effLead}) + COALESCE(rp.safety_stock,0))
      END, rp.max_stock)`;
  }

  /**
   * [AB.12] El sobrante de la red y lo que la red le PIDE, por producto, sobre TODO el tenant.
   *
   *   surplus_total = Σ max(0, existencia − máximo)                       (lo que sobra)
   *   need_total    = Σ faltante de las sucursales que NO tienen sobrante  (lo que se pide)
   *
   * ⛔ Antes sólo existía `surplus_total`, y cada sucursal se quedaba con él ENTERO: si sobraban
   * 10 cajas y a tres sucursales les faltaban 10, las tres salían «Traspaso» por 10. Medido en
   * prod el 2026-10-07: 1,819 de 4,157 productos prometidos de más — 600,838 unidades prometidas
   * contra 445,017 que existen. En lectura era un KPI inflado; con solicitudes reales (Fase AB)
   * serían dos sucursales pidiéndole al mismo origen las mismas cajas.
   *
   * Corre sobre la red completa A PROPÓSITO, no sobre el filtro ni el alcance de quien consulta:
   * si se acotara, una sucursal sola volvería a ver todo el sobrante como suyo.
   *
   * `target` tiene que ser el MISMO objetivo que usa el renglón, o la suma de faltantes no es la
   * de la pantalla. Usa los alias del método que la llama (rp, s, rpl y, con cadencia, pr/rc/sup/ih):
   * dentro de la tabla derivada no chocan con los de afuera.
   */
  private networkSurplus(trx: Knex.Transaction, tenantId: string, target: string, cadence: boolean, oh: string = this.onHand()) {
    const surH = `GREATEST(0, ${oh} - rp.max_stock)`;
    const sug = `GREATEST(0, ${target} - ${oh} - ${this.transitDescuento()})`;
    // El objetivo por cadencia lee el canal, el proveedor y la demanda: sólo se pagan esos joins
    // cuando la base lo pide.
    const cadenceJoins = cadence ? `
      JOIN catalog.products pr ON pr.tenant_id = rp.tenant_id AND pr.id = rp.product_id
      LEFT JOIN catalog.suppliers sup ON sup.tenant_id = rp.tenant_id AND sup.id = pr.supplier_id
      LEFT JOIN analytics.inventory_health ih ON ih.tenant_id = rp.tenant_id AND ih.warehouse_id = rp.warehouse_id AND ih.product_id = rp.product_id
      LEFT JOIN commercial.replenishment_channel rc ON rc.tenant_id = rp.tenant_id AND rc.warehouse_id = rp.warehouse_id AND rc.supplier_id = pr.supplier_id` : '';
    return trx.raw(`(SELECT rp.product_id,
               SUM(${surH}) AS surplus_total,
               SUM(CASE WHEN ${surH} > 0 THEN 0 ELSE ${sug} END) AS need_total
          FROM commercial.reorder_policy rp
          LEFT JOIN ${EXISTENCIA_ODS_SQL} s ON s.tenant_id = rp.tenant_id AND s.warehouse_id = rp.warehouse_id AND s.product_id = rp.product_id
          LEFT JOIN analytics.replenishment_plan rpl ON rpl.tenant_id = rp.tenant_id AND rpl.warehouse_id = rp.warehouse_id AND rpl.product_id = rp.product_id${cadenceJoins}
         WHERE rp.tenant_id = ?
         GROUP BY rp.product_id) as sbp`, [tenantId]);
  }

  /**
   * [AB.12] Cuánto del faltante de ESTA sucursal cubre el sobrante de la red: su parte
   * PROPORCIONAL, `faltante × min(1, sobrante ÷ Σ faltantes)`.
   *
   * No se inventa el criterio: es el mismo reparto que `transferPlan()` ya aplica al stock del
   * CEDIS (RA-PRO.29.1). Proporcional y no por prioridad porque no obliga a decidir quién va
   * primero; si el negocio decide una prioridad, cambia sólo esta función.
   *
   * Una sucursal con sobrante propio no importa (sale como «sobrante», no como traspaso de entrada).
   * Requiere `sbp` joineado con networkSurplus().
   */
  private transferIn(sug: string, surH: string): string {
    return `(CASE WHEN ${surH} > 0 OR COALESCE(sbp.need_total, 0) <= 0 THEN 0
                  ELSE ${sug} * LEAST(1.0, COALESCE(sbp.surplus_total, 0) / sbp.need_total) END)`;
  }

  /**
   * `[AB.14]` La acción del renglón, en UN solo lugar: la columna que se pinta y el filtro que
   * la recorta salen de esta misma expresión. Si fueran dos, el filtro podría dejar pasar un
   * renglón que la tabla rotula distinto. Requiere `sbp` joineado (ver `transferIn()`).
   */
  private accionExpr(sug: string, surH: string, tin: string): string {
    return `(CASE
              WHEN ${surH} > 0 THEN 'sobrante'
              WHEN ${tin} > 0 AND ${sug} - ${tin} <= 0 THEN 'traspaso'
              WHEN ${tin} > 0 THEN 'traspaso_parcial'
              WHEN ${sug} > 0 THEN 'comprar'
              ELSE 'ok' END)`;
  }

  /**
   * [RA-PERF.2] Los filtros de Existencia Crítica, en UN solo lugar.
   *
   * Existe para que el CONTEO y el LISTADO no puedan divergir. El listado se arma sobre 13
   * relaciones (las necesita para ordenar y decorar); el conteo, sólo sobre las que los filtros
   * nombran. Si cada uno aplicara su propio WHERE, el total mentiría sobre la tabla el día que
   * alguien agregue un filtro y se olvide del otro lado -- el mismo defecto contra el que ya
   * advierte base() unas líneas más arriba, para list() y kpis().
   *
   * Devuelve si el filtro ABC está activo, que es el ÚNICO que obliga a sumar una relación
   * (abc_classification) al conteo. Todos los demás viven en rp, s o pr.
   *
   * ⚠️ Al agregar un filtro acá: si nombra una relación que el conteo no tiene, hay que sumarla
   * allá o el conteo revienta con "missing FROM-clause entry". Revienta, no miente -- que es
   * justamente lo que se quiere.
   */
  private criticalFilters(b: Knex.QueryBuilder, q: CriticalStockQuery, tenantId: string, whIds: string[] | null, oh: string = this.onHand()): boolean {
    b.where('rp.tenant_id', tenantId)
      .andWhere('pr.activo', true); // no sugerir reabasto de productos descontinuados

    // `[ZN.3.3]` El alcance llega RESUELTO de afuera: esto corre dos veces por request (la página
    // y el conteo) y resolverlo acá duplicaría la consulta. `null` = sin recorte - `[]` = ninguna.
    if (whIds) b.whereIn('rp.warehouse_id', whIds);
    if (q.supplier_id && UUID_RX.test(q.supplier_id)) b.andWhere('pr.supplier_id', q.supplier_id);
    if (q.category_id && UUID_RX.test(q.category_id)) b.andWhere('pr.category_id', q.category_id);
    if (q.source && ['kepler', 'computed', 'manual'].includes(q.source)) b.andWhere('rp.source', q.source);
    const abcPedido = !!(q.abc && ['A', 'B', 'C'].includes(q.abc.toUpperCase()));
    if (abcPedido) b.andWhere((w: any) => w.where('abc.abc_class', q.abc!.toUpperCase()).orWhere('rp.abc_class', q.abc!.toUpperCase()));
    if (q.xyz && ['X', 'Y', 'Z'].includes(q.xyz.toUpperCase())) b.andWhere('rp.xyz_class', q.xyz.toUpperCase());
    if (q.search && q.search.trim()) {
      // `[BU.2.7]` Motor único `applySmartSearch`: SKU o nombre, varias palabras. `fuzzy:false` (SKU exacto).
      applySmartSearch(b, q.search, { columns: ['pr.sku', 'pr.nombre'], fuzzy: false });
    }
    // Filtro por bucket / scope
    if (q.bucket && BUCKETS.includes(q.bucket as Bucket)) {
      b.andWhereRaw(`${this.bucketExpr(oh)} = ?`, [q.bucket]);
    } else if (q.scope !== 'all' && !ACCIONES_FUERA_DE_CRITICO.includes(q.accion ?? '')) {
      b.andWhereRaw(bajoReorden(oh, 'rp.reorder_point')); // default: crítico (≤ punto de reorden). [PQ.44] la misma regla que Pedido
    }
    return abcPedido;
  }

  // ── Reporte Existencia Crítica ────────────────────────────────────────
  // `area`: el proyecto cuyo alcance manda ([ZN.8]). Default Compras; Autoabasto pasa 'almacen'.
  async criticalStock(q: CriticalStockQuery, area: string = AREA): Promise<CriticalStockPage> {
    const tenantId = this.tenantCtx.requireTenantId();
    const basis = this.basis(q.target_basis);
    // `[AB.15]` Con la base 'demanda' (Autoabasto) la existencia también es la de Compras.
    const comoCompras = basis === 'demanda';
    const oh = this.onHand(comoCompras ? 'plan' : 'stock');
    const it = this.transitDescuento();      // lo que se RESTA (hoy: nada — ver transito.ts)
    const itShow = this.transitMostrado();   // lo que se MUESTRA: el papel, por folio
    const cf = this.cajaFactor(); // divisor por-almacén para MOSTRAR cantidades en cajas (display only)
    // RA-PRO.9 — base 'cadence' unifica el objetivo con Qué Toca (helper cadenceTarget()).
    // Las demás bases (min/reorden/máx) intactas.
    const target = basis === 'cadence' ? this.cadenceTarget() : this.targetCol(basis);
    const page = Math.max(1, Number(q.page) || 1);
    const cap = q.export ? 100000 : 500;
    const pageSize = Math.min(cap, Math.max(1, Number(q.pageSize) || (q.export ? cap : 50)));
    // `[ZN.3.3]` Una sola vez por request: `criticalFilters` corre dos veces (pagina + conteo).
    const whIds = await this.whIds(q, area);

    return this.tk.run(async (trx) => {
      // `[AB.36]` La mesa de Autoabasto y «Mi pedido» salen de esta consulta, y tardaba 4–6 s por
      // sucursal (medido en prod el 2026-10-24, La Piedad: 4,240 ms de mediana). Tres cambios, cada
      // uno medido contra la consulta REAL capturada del servicio, con el resultado comparado fila por
      // fila (755 renglones, mismo orden, ninguna columna distinta):
      //  · el factor de caja y el costo se leen de sus copias MATERIALIZADAS (abajo, `mv`);
      //  · el JIT se apaga: compilaba ~0.3–0.4 s en cada llamada para una consulta que corre una vez;
      //  · los precios de etiqueta (`lbl`) se leen DESPUÉS, sólo para los renglones devueltos.
      // Juntos: 4,240 → ~500 ms la consulta, + ~145 ms la decoración.
      await trx.raw('SET LOCAL jit = off');
      // Se pregunta si EXISTEN en vez de asumirlo (mismo patrón que `[RA-PERF.1]` en `workbook()`).
      //  · `mv_warehouse_box_factor` = la vista, 0 y 0 filas de diferencia en los dos sentidos
      //    (249,194 filas, 2026-10-24).
      //  · ⚠️ `mv_erp_unit_cost` NO es idéntica todo el tiempo: se refresca cada 15 min (grupo
      //    `analytics_refresh` de `AnalyticsRefreshService`, latido en `analytics.cron_runs`) y el
      //    2026-10-24 difería de la vista en 27 de 249,194 pares (costos que cambiaron después del
      //    último refresco). O sea: el $ de la mesa puede usar un costo de hasta ~15 min de antigüedad.
      //    La vista viva cuesta ~1 s aunque se filtre a un solo almacén, así que no cabe en 500 ms.
      //    Rentabilidad ya lee la misma copia.
      const mv = (await trx.raw(
        `SELECT to_regclass('analytics.mv_warehouse_box_factor') AS vbf, to_regclass('analytics.mv_erp_unit_cost') AS euc`,
      )).rows?.[0] ?? {};
      const vbfSrc = mv.vbf ? 'analytics.mv_warehouse_box_factor' : 'analytics.v_warehouse_box_factor';
      const eucSrc = mv.euc ? 'analytics.mv_erp_unit_cost' : 'analytics.v_erp_unit_cost';
      // `[AB.36]` Sin el reparto de la red ni la etiquetera (ver `CriticalStockQuery.ligero`).
      const ligero = !!q.ligero && !(ACCIONES as readonly string[]).includes(q.accion ?? '');
      // Ranking POR DINERO (venta/mes est.) RELATIVO al filtro activo: cuando se selecciona
      // un proveedor (o hay búsqueda), #1 = el producto de ESE proveedor que más VENDE EN $
      // en la sucursal — no el rank global. Antes ordenaba por unidades/día, pero la demanda
      // es tan granular (0.01–0.03/día) que empataba en masa (#4 con 3 productos, #6 con 4) y
      // no reflejaba el peso económico. El dinero discrimina y coincide con la columna Venta/mes
      // (mismo orden). Desempate por unidades para productos sin costo (money=0). Sin filtro →
      // rank global $ de la sucursal.
      const rankMoney = 'ih2.avg_daily_units * COALESCE(p2.cost_with_tax,0) * (1 + COALESCE(p2.markup_pct,0)/100.0)';
      const rankBind: any[] = [tenantId];
      let rankFilter = '';
      if (q.supplier_id && UUID_RX.test(q.supplier_id)) { rankFilter += ' AND p2.supplier_id = ?'; rankBind.push(q.supplier_id); }
      if (q.category_id && UUID_RX.test(q.category_id)) { rankFilter += ' AND p2.category_id = ?'; rankBind.push(q.category_id); }
      const rankTerm = (q.search || '').trim();
      if (rankTerm) { rankFilter += ' AND (p2.sku ILIKE ? OR p2.nombre ILIKE ?)'; rankBind.push(`%${rankTerm}%`, `%${rankTerm}%`); }
      // `[AB.36]` El ranking es POR almacén (`PARTITION BY warehouse_id`): acotarlo a los almacenes de
      // la consulta no mueve ningún rango, y deja de ordenar la venta de toda la red para uno solo.
      if (whIds) { rankFilter += ' AND ih2.warehouse_id = ANY(?::uuid[])'; rankBind.push(whIds); }
      const rankSub = trx.raw(
        `(SELECT ih2.warehouse_id, ih2.product_id,
                 DENSE_RANK() OVER (PARTITION BY ih2.warehouse_id ORDER BY ${rankMoney} DESC, ih2.avg_daily_units DESC) AS sales_rank
            FROM analytics.inventory_health ih2
            JOIN catalog.products p2 ON p2.id = ih2.product_id AND p2.tenant_id = ih2.tenant_id
           WHERE ih2.tenant_id = ? AND ih2.avg_daily_units > 0 AND p2.activo = true${rankFilter}) as sr`,
        rankBind);

      const base = trx('commercial.reorder_policy as rp')
        .leftJoin(existenciaOds(trx, 's'), (j) =>
          j.on('s.tenant_id', 'rp.tenant_id').andOn('s.warehouse_id', 'rp.warehouse_id').andOn('s.product_id', 'rp.product_id'))
        .join('catalog.products as pr', (j) => j.on('pr.tenant_id', 'rp.tenant_id').andOn('pr.id', 'rp.product_id'))
        .leftJoin('commercial.warehouses as w', (j) => j.on('w.tenant_id', 'rp.tenant_id').andOn('w.id', 'rp.warehouse_id'))
        .leftJoin('catalog.suppliers as sup', (j) => j.on('sup.tenant_id', 'rp.tenant_id').andOn('sup.id', 'pr.supplier_id'))
        .leftJoin('commercial.abc_classification as abc', (j) =>
          j.on('abc.tenant_id', 'rp.tenant_id').andOn('abc.warehouse_id', 'rp.warehouse_id').andOn('abc.product_id', 'rp.product_id'))
        // [VA.4] el costo del ARBITRO, al grano almacen x producto. Ver costUnit() para el CASE
        // por ERP y para por que Wincaja se queda con el catalogo.
        .leftJoin(`${eucSrc} as euc`, (j) =>
          j.on('euc.tenant_id', 'rp.tenant_id').andOn('euc.warehouse_id', 'rp.warehouse_id').andOn('euc.product_id', 'rp.product_id'))
        // RA.5 — tránsito desde el fact (sin RLS → tenant_id explícito en el ON)
        .leftJoin('analytics.replenishment_plan as rpl', (j) =>
          j.on('rpl.tenant_id', 'rp.tenant_id').andOn('rpl.warehouse_id', 'rp.warehouse_id').andOn('rpl.product_id', 'rp.product_id'))
        // RA-PRO.2 — analytics.inventory_health (avg diario para mostrar cobertura; sin RLS)
        .leftJoin('analytics.inventory_health as ih', (j) =>
          j.on('ih.tenant_id', 'rp.tenant_id').andOn('ih.warehouse_id', 'rp.warehouse_id').andOn('ih.product_id', 'rp.product_id'))
        // RA-PRO.9 — canal de reabasto (compra/traspaso + cadencia + próximo) por almacén×proveedor
        .leftJoin('commercial.replenishment_channel as rc', (j) =>
          j.on('rc.tenant_id', 'rp.tenant_id').andOn('rc.warehouse_id', 'rp.warehouse_id').andOn('rc.supplier_id', 'pr.supplier_id'))
        .leftJoin('commercial.warehouses as srcw', (j) =>
          j.on('srcw.tenant_id', 'rp.tenant_id').andOn('srcw.id', 'rc.source_warehouse_id'))
        // `[AB.36]` El box factor de la etiquetera (`lbl`) ya NO se une aquí: se lee después del
        // listado, sólo para sus renglones (ver abajo).
        // ADR-055 — factor de caja POR ALMACÉN para display (resolvedor canónico único).
        .leftJoin(`${vbfSrc} as vbf`, (j) =>
          j.on('vbf.tenant_id', 'rp.tenant_id').andOn('vbf.warehouse_id', 'rp.warehouse_id').andOn('vbf.product_id', 'rp.product_id'))
        // RA-PRO.16 — SUPERÁVIT DE RED por producto, y [AB.12] lo que la red le PIDE. Ver networkSurplus().
        // `[AB.36]` Con `ligero` no se une: ninguna columna que se devuelve lo nombra.
        .modify((b: Knex.QueryBuilder) => {
          if (!ligero) {
            b.leftJoin(this.networkSurplus(trx, tenantId, target, basis === 'cadence', oh),
              (j: Knex.JoinClause) => j.on('sbp.product_id', 'rp.product_id'));
          }
        })
        // Ranking POR VENTAS relativo al filtro (rankSub arriba): #1 = el que más vende
        // en la sucursal dentro del universo seleccionado. Solo los que venden reciben
        // rank (demanda 0 → NULL vía el leftJoin).
        .leftJoin(rankSub, (j: any) => j.on('sr.warehouse_id', 'rp.warehouse_id').andOn('sr.product_id', 'rp.product_id'));

      const abcPedido = this.criticalFilters(base, q, tenantId, whIds, oh);

      // ⭐ [RA-PERF.2] El CONTEO se arma con las relaciones que los filtros TOCAN, y nada más.
      //
      // Antes salía de base.clone(), así que el count(*) arrastraba los MISMOS 13 joins que el
      // listado -- incluidos los dos agregados caros: `sbp` (un GROUP BY sobre reorder_policy x
      // stock de TODO el tenant) y `sr` (un DENSE_RANK sobre todo inventory_health). Su WHERE
      // sólo toca rp, s, pr y -- si se filtra por ABC -- abc. Las otras diez relaciones no las
      // nombra ningún filtro: se pagaban enteras para devolver un entero.
      //
      // Medido en prod el 2026-09-24, almacén 00 (5,856 políticas), filtro por defecto:
      //     con los 13 joins .... 5,709 filas en 2,364 ms
      //     con las 3 que usa ... 5,709 filas en    16 ms      148x
      // La CIFRA ES LA MISMA, y no por suerte: cada LEFT JOIN retirado se midió 1:1 sobre su
      // llave (stock, abc_classification, replenishment_plan, inventory_health,
      // replenishment_channel, v_erp_unit_cost, v_warehouse_box_factor: max 1 fila por llave,
      // 0 llaves duplicadas). Un LEFT JOIN que multiplicara filas SÍ movería el conteo -- y si
      // alguna vez alguno empieza a duplicar, el listado de hoy ya estaría mostrando repetidos.
      // El candado que lo vigila es database/tests/test-newdb-critical-stock-count.js.
      //
      // ⛔ El LISTADO sí necesita los 13: ordena por sr.sales_rank, sbp.surplus_total, sup.name
      // y por el factor de caja de vbf. Esto NO es "quitarle joins a la pantalla".
      const sug = `GREATEST(0, ${target} - ${oh} - ${it})`;
      const surH = `GREATEST(0, ${oh} - rp.max_stock)`;
      const tin = this.transferIn(sug, surH);
      // `[AB.36]` Una columna que depende del reparto de la red: con `ligero` sale NULL («no se
      // calculó»), nunca cero, y la consulta no nombra `sbp`.
      const deRed = (expr: string, alias: string, tipo = 'numeric') =>
        trx.raw(ligero ? `NULL::${tipo} AS ${alias}` : `${expr} AS ${alias}`);

      // `[AB.14]` El filtro por acción va en el SERVIDOR. Antes la pantalla recortaba la página
      // ya cargada: con 50 renglones por página, «Traspaso» mostraba los traspasos de ESA página
      // y el total decía 50 o menos aunque hubiera cientos.
      //
      // La acción depende del reparto del sobrante (`sbp`) y del objetivo, así que con este
      // filtro el conteo suma SÓLO las relaciones que esa expresión nombra: `rpl` (el tránsito),
      // `sbp` y, con base por cadencia, `sup`/`ih`/`rc`. NO el ranking `sr` ni las de decorado.
      // Medido en prod (2026-10-12, almacén 01): contar sobre `base.clone()` llevaba la página de
      // 4.8 s a 9.8 s; los mismos 1:1 por llave que documenta el bloque de arriba sostienen que
      // la cifra no cambia (el candado test-newdb-critical-stock-count.js vigila que no dupliquen).
      const accion = (ACCIONES as readonly string[]).includes(q.accion ?? '') ? q.accion! : null;
      if (accion) base.andWhereRaw(`${this.accionExpr(sug, surH, tin)} = ?`, [accion]);
      // `[AB.15]` Con la base 'demanda', la vista por defecto lista SÓLO lo que tiene algo que pedir.
      // El recorte crítico (existencia ≤ reorden) sale de la tabla de reorden, y con el objetivo de
      // Compras deja pasar renglones con Falta 0: medido en La Piedad (2026-10-12), 1,155 de 2,003,
      // y 1,142 de ésos sin una venta en 30 días. Siguen a la vista con «Acción = En política».
      const soloConFalta = !accion && basis === 'demanda' && q.scope !== 'all'
        && !(q.bucket && BUCKETS.includes(q.bucket as Bucket));
      if (soloConFalta) base.andWhereRaw(`${sug} > 0`);

      const conteo = trx('commercial.reorder_policy as rp')
        .leftJoin(existenciaOds(trx, 's'), (j) =>
          j.on('s.tenant_id', 'rp.tenant_id').andOn('s.warehouse_id', 'rp.warehouse_id').andOn('s.product_id', 'rp.product_id'))
        .join('catalog.products as pr', (j) => j.on('pr.tenant_id', 'rp.tenant_id').andOn('pr.id', 'rp.product_id'));
      if (abcPedido) {
        conteo.leftJoin('commercial.abc_classification as abc', (j) =>
          j.on('abc.tenant_id', 'rp.tenant_id').andOn('abc.warehouse_id', 'rp.warehouse_id').andOn('abc.product_id', 'rp.product_id'));
      }
      // `[AB.15]` `rpl` entra ANTES de los filtros cuando lo nombra la existencia (base 'demanda'),
      // la acción o el recorte por Falta. Una sola vez: dos joins con el mismo alias revientan.
      if (comoCompras || accion || soloConFalta) {
        conteo
          .leftJoin('analytics.replenishment_plan as rpl', (j) =>
            j.on('rpl.tenant_id', 'rp.tenant_id').andOn('rpl.warehouse_id', 'rp.warehouse_id').andOn('rpl.product_id', 'rp.product_id'));
      }
      this.criticalFilters(conteo, q, tenantId, whIds, oh);
      if (accion) {
        conteo
          .leftJoin(this.networkSurplus(trx, tenantId, target, basis === 'cadence', oh),
            (j: Knex.JoinClause) => j.on('sbp.product_id', 'rp.product_id'));
        if (basis === 'cadence') {
          conteo
            .leftJoin('catalog.suppliers as sup', (j) => j.on('sup.tenant_id', 'rp.tenant_id').andOn('sup.id', 'pr.supplier_id'))
            .leftJoin('analytics.inventory_health as ih', (j) =>
              j.on('ih.tenant_id', 'rp.tenant_id').andOn('ih.warehouse_id', 'rp.warehouse_id').andOn('ih.product_id', 'rp.product_id'))
            .leftJoin('commercial.replenishment_channel as rc', (j) =>
              j.on('rc.tenant_id', 'rp.tenant_id').andOn('rc.warehouse_id', 'rp.warehouse_id').andOn('rc.supplier_id', 'pr.supplier_id'));
        }
        conteo.andWhereRaw(`${this.accionExpr(sug, surH, tin)} = ?`, [accion]);
      } else if (soloConFalta) {
        // `sug` con la base 'demanda' sólo nombra `rp`, `s` y `rpl` (objetivo y tránsito).
        conteo.andWhereRaw(`${sug} > 0`);
      }

      // `[AB.36]` Con `ligero` y exportando todo, el conteo se pide sólo si el listado llegó al tope:
      // por debajo, el total ES el número de renglones (mismos filtros, uniones 1:1 — el candado de
      // eso es test-newdb-critical-stock-count.js). Ahorra una consulta en la ruta de la mesa.
      const contar = async () => Number(((await conteo.count('* as c').first()) as { c?: string | number } | undefined)?.c || 0);
      const contarDespues = ligero && !!q.export;
      let total = contarDespues ? 0 : await contar();

      // [EC.U] Las MISMAS cantidades, sin dividir — en la unidad NATIVA del almacén.
      //
      // No se derivan en el front multiplicando la caja por el factor: la columna en cajas ya viene
      // con `ROUND(..., 1)`, y re-multiplicar un 0.1 por un factor de 58 inventa casi 6 unidades.
      // Se piden a la fuente. Son expresiones que esta consulta YA calcula (el bucket, el orden y
      // el costo trabajan sobre ellas sin dividir): agregarlas al SELECT no mueve ninguna cifra.
      // (`sug`, `surH` y `tin` se definen arriba: el filtro por acción también los usa.)
      const rows = await base.clone()
        .select(
          'rp.product_id',
          'rp.warehouse_id',
          trx.raw('w.code AS warehouse_code'),
          trx.raw('pr.sku AS sku'),
          trx.raw('pr.nombre AS nombre'),
          // Cantidades MOSTRADAS en cajas (÷ factor por-almacén). El bucket/orden/costo abajo
          // siguen en la unidad cruda (oh/target sin dividir) → clasificación y $ intactos.
          trx.raw(`ROUND((${oh}) / (${cf}), 1) AS on_hand`),
          trx.raw(`ROUND((${itShow}) / (${cf}), 1) AS in_transit`),
          trx.raw(`ROUND(rp.min_stock / (${cf}), 1) AS min_stock`),
          trx.raw(`ROUND(rp.reorder_point / (${cf}), 1) AS reorder_point`),
          trx.raw(`ROUND(rp.max_stock / (${cf}), 1) AS max_stock`),
          // [AB.3b] El objetivo que ESTA corrida usó, publicado por el motor. La pantalla necesita
          // explicar la resta (`objetivo − existencia − en camino = falta`) y **no debe adivinar
          // cuál columna fue**: con `target_basis='cadence'` el objetivo no es ninguna de las tres
          // de arriba, sino `cadenceTarget()`. Re-derivarlo en el front sería reimplementar la
          // precedencia del motor — el error que ADR-057 ya cobró. Mismo ÷cf que las demás
          // cantidades, para que la resta cuadre en pantalla sin conversiones.
          trx.raw(`ROUND((${target}) / (${cf}), 1) AS target_qty`),
          trx.raw(`(${cf}) AS caja_factor`), // divisor usado (piezas o paquetes por caja)
          // [EC.U] Lo mismo en unidad nativa. El rótulo ya viaja en `rung_base_label`.
          trx.raw(`ROUND((${oh})::numeric, 2)            AS on_hand_nat`),
          // `[AB.40]` La venta de 30 días en la MISMA unidad base que `on_hand_nat` (ver `venta30dBaseSql`).
          trx.raw(`${venta30dBaseSql('rpl')} AS venta_30d_nat`),
          trx.raw(`ROUND((${itShow})::numeric, 2)        AS in_transit_nat`),
          trx.raw(`ROUND(rp.min_stock::numeric, 2)       AS min_stock_nat`),
          trx.raw(`ROUND(rp.reorder_point::numeric, 2)   AS reorder_point_nat`),
          trx.raw(`ROUND(rp.max_stock::numeric, 2)       AS max_stock_nat`),
          trx.raw(`ROUND(rp.safety_stock::numeric, 2)    AS safety_stock_nat`),
          trx.raw(`ROUND((${sug})::numeric, 2)           AS suggested_qty_nat`),
          deRed(`ROUND((${tin})::numeric, 2)`, 'transfer_in_nat'),
          deRed(`ROUND(GREATEST(0, ${sug} - ${tin})::numeric, 2)`, 'buy_qty_nat'),
          'rp.source',
          // RA-PRO.1/2 — política profesional: safety stock por nivel de servicio + segmentación XYZ
          trx.raw(`ROUND(rp.safety_stock / (${cf}), 1) AS safety_stock`),
          trx.raw('rp.service_level AS service_level'),
          trx.raw('rp.xyz_class AS xyz_class'),
          trx.raw('rp.demand_cv AS demand_cv'),
          trx.raw('rp.policy_method AS policy_method'),
          trx.raw('rp.lead_time_days AS lead_time_days'),
          trx.raw(`ROUND(ih.avg_daily_units / (${cf}), 2) AS avg_daily_units`),
          // `[AB.15]` La venta de 30 días en CAJAS, con la MISMA cuenta que la columna «V30d» de
          // /compras/pedido (`workbook()`: venta_diaria × 30 ÷ (SUF × BF)). NULL = el producto no
          // está en el plan de reabasto (sin venta ni existencia medidas), que no es «vendió 0».
          trx.raw(`CASE WHEN rpl.product_id IS NOT NULL
                        THEN ROUND((COALESCE(rpl.daily_pieces, 0) * 30 / (COALESCE(rpl.suf, 1) * COALESCE(rpl.bf, 1)))::numeric, 1)
                   END AS venta_30d`),
          // `[AB.15]` La temporalidad que multiplica la demanda (1 = sin ajuste).
          trx.raw('ROUND(rpl.season_ratio::numeric, 3) AS season_ratio'),
          // RA-PRO.9 — contexto de canal/ciclo (para columnas y para que el detalle case con Qué Toca)
          trx.raw('rc.via AS replenish_via'),
          trx.raw('rc.cadence_days AS cadence_days'),
          trx.raw('rc.next_due_date AS next_due_date'),
          trx.raw('rc.health_band AS cadence_band'),
          trx.raw('srcw.code AS source_warehouse_code'),
          trx.raw('sr.sales_rank AS sales_rank'), // ranking de ventas en la sucursal (#1 = top)
          trx.raw(`${this.monthlyRevenue()} AS monthly_revenue`), // peso $ del producto (venta/mes est.)
          trx.raw('sup.id AS supplier_id'),
          trx.raw('sup.name AS supplier_name'),
          trx.raw('sup.min_order_boxes AS supplier_min_boxes'),
          trx.raw('sup.min_order_amount AS supplier_min_amount'),
          trx.raw('pr.factor_purchase AS factor_purchase'),
          trx.raw('pr.factor_sale AS factor_sale'), // piezas/caja REAL (factor_purchase está roto); ver reference_box_factor_factor_sale
          // `box_size` y `pack_size` (etiquetera) se agregan después del listado: ver `[AB.36]` abajo.

          trx.raw('COALESCE(abc.abc_class, rp.abc_class) AS abc_class'),
          trx.raw(`${this.costUnit()} AS unit_cost`),
          // `[AB.40c]` El costo de la caja del plan: el MISMO que Autoabasto manda a Compras en la
          // requisición y el que usa /compras/pedido. Con él se valúa lo que se muestra (D20: un solo costo).
          trx.raw('rpl.caja_cost AS caja_cost'),
          trx.raw(`${this.bucketExpr(oh)} AS bucket`),
          trx.raw(`ROUND(GREATEST(0, ${target} - ${oh} - ${it}) / (${cf}), 1) AS suggested_qty`),
          // U.2 — el $ del sugerido sólo si el costo de compra NO contradice el peldaño de la
          // cantidad. NULL = "no se está midiendo"; el veredicto viaja en la fila para declararlo.
          trx.raw(`CASE WHEN ${this.rungMedible()} THEN ROUND(GREATEST(0, ${target} - ${oh} - ${it}) * ${this.costUnit()}, 2) END AS suggested_cost`),
          trx.raw('rpl.rung_veredicto AS rung_veredicto'),
          // El rótulo de la unidad NATIVA sale del resolvedor por almacén, ya joineado como vbf.
          trx.raw('vbf.base_label AS rung_base_label'),
          // RA-PRO.16 — Redistribución: cubrir el sugerido con sobrante de OTRA sucursal antes de comprar.
          trx.raw(`ROUND(GREATEST(0, ${oh} - rp.max_stock) / (${cf}), 1) AS surplus_here`),                                  // sobrante en ESTE almacén (traspasar a otra)
          deRed(`ROUND(GREATEST(0, COALESCE(sbp.surplus_total,0) - GREATEST(0, ${oh} - rp.max_stock)) / (${cf}), 1)`, 'surplus_network'), // sobrante del producto en OTRAS sucursales
          // [AB.12] `transfer_in` es la PARTE que le toca a esta sucursal del sobrante de la red, no
          // el sobrante entero — ver transferIn(). `surplus_network` sigue siendo el total disponible.
          deRed(`ROUND((${tin}) / (${cf}), 1)`, 'transfer_in'), // cubrible por traspaso
          deRed(`ROUND(GREATEST(0, ${sug} - ${tin}) / (${cf}), 1)`, 'buy_qty'), // compra REAL (residual)
          deRed(`CASE WHEN ${this.rungMedible()} THEN ROUND(GREATEST(0, ${sug} - ${tin}) * ${this.costUnit()}, 2) END`, 'buy_cost'),
          deRed(this.accionExpr(sug, surH, tin), 'accion', 'text'),
        )
        // Dinero primero: el sugerido valorizado ($) manda. Sin esto, los 3k+
        // agotados (muchos SKUs admin/insumo con costo 0) acaparan 60+ páginas
        // con existencia 0 y la vista "parece" rota.
        .modify((qb) => {
          // Sort explícito por columna (whitelist). Si no hay, cae al orden por
          // prioridad de valor (default de negocio). El sugerido default es un
          // desempate útil aún cuando el usuario ordena por otra cosa.
          const sortExpr = this.sortableExpr(q.sort_by, target, oh, it, itShow, cf);
          if (sortExpr) {
            const dir = (q.sort_dir || '').toLowerCase() === 'asc' ? 'ASC' : 'DESC';
            qb.orderByRaw(`${sortExpr} ${dir} NULLS LAST`)
              .orderByRaw(`GREATEST(0, ${target} - ${oh} - ${it}) * ${this.costUnit()} DESC NULLS LAST`);
          } else {
            // U.2 — lo medible primero: sin esto un SKU con el peldaño contradicho (cuyo $ está
            // inflado justamente por eso) encabeza la lista del comprador con una cifra retenida.
            qb.orderByRaw(`(${this.rungMedible()}) DESC`)
              .orderByRaw(`GREATEST(0, ${target} - ${oh} - ${it}) * ${this.costUnit()} DESC NULLS LAST`)
              .orderByRaw(`CASE ${this.bucketExpr(oh)}
                  WHEN 'agotado' THEN 0 WHEN 'bajo_minimo' THEN 1 WHEN 'bajo_reorden' THEN 2 WHEN 'sobrestock' THEN 4 ELSE 3 END`)
              .orderByRaw(`GREATEST(0, ${target} - ${oh} - ${it}) DESC`);
          }
        })
        .limit(pageSize).offset((page - 1) * pageSize);
      if (contarDespues) total = rows.length < pageSize ? rows.length : await contar();

      // `[AB.36]` Box factor de la etiquetera (fallback de factor_sale para uxc canónico; ver
      // reference_box_factor_factor_sale), sólo de los productos del listado. Unido arriba, agrupaba la
      // vista ENTERA (79 mil precios de todo el tenant, ~0.5 s) para decorar dos columnas que ningún
      // filtro ni orden usa. Mismo `max()` por producto: el resultado no cambia (probado fila por fila
      // en `database/tests/test-newdb-mesa-rapida.js`). Sin dato queda `null`, como con el LEFT JOIN.
      const ids: string[] = [...new Set((rows as Array<{ product_id: string }>).map((r) => r.product_id))];
      const etiquetas = new Map<string, { bs: unknown; ps: unknown }>();
      // Con `ligero` no se lee: quien lo pide no la usa, y sale `null` («no se leyó»).
      if (ids.length && !ligero) {
        const lbl = await trx.raw(
          `SELECT product_id, max(box_size) AS bs, max(pack_size) AS ps FROM commercial.v_product_label_prices
            WHERE tenant_id = ? AND product_id = ANY(?::uuid[]) GROUP BY product_id`, [tenantId, ids]);
        for (const e of lbl.rows ?? []) etiquetas.set(e.product_id, { bs: e.bs, ps: e.ps });
      }
      for (const r of rows as Array<Record<string, unknown>>) {
        const e = etiquetas.get(String(r['product_id']));
        r['box_size'] = e?.bs ?? null;   // fallback de factor_sale para uxc (etiquetera)
        r['pack_size'] = e?.ps ?? null;  // RA-PRO.30 — Pz/Paq; prueba box_size=factor_sale×pack_size
      }

      return {
        total, page, pageSize, target_basis: basis, rows,
        politica_transito: POLITICA_TRANSITO,
        aviso_transito: AVISO_TRANSITO[POLITICA_TRANSITO],
      };
    });
  }

  /**
   * Whitelist de columnas ordenables → expresión SQL segura. Devuelve null si
   * la columna no es válida (→ orden por defecto). NUNCA interpola el input del
   * usuario en el SQL: sólo la llave del mapa decide la expresión.
   */
  /**
   * `[RA.TR]` ⛔ **`itShow` viaja APARTE de `it`, y no es ceremonia.**
   *
   * `it` es lo que se RESTA del sugerido (hoy 0, ver `transito.ts`) e `itShow` lo que se MUESTRA
   * en la columna "En camino" (el papel). Ordenar por una columna tiene que ordenar por **lo que
   * se ve**: si `in_transit` se ordenara por `it`, con la política vigente ordenaría por una
   * constante 0 — la tabla se vería ordenada y no lo estaría, sin un solo error de por medio.
   *
   * ⚠️ Lo encontró `trade-marketing-06` en `typecheck:fast`: la versión anterior usaba `itShow`
   * acá **sin recibirlo**, porque al cablear `[RA.TR]` di por hecho que esta línea vivía dentro de
   * `criticalStock`. Vive en otro método. El arreglo "obvio" —usar `it`— compilaba y rompía el
   * orden en silencio, que es peor que no compilar.
   */
  private sortableExpr(key: string | undefined, target: string, oh: string, it: string, itShow: string, cf = '1'): string | null {
    if (!key) return null;
    // Cantidades se ordenan en CAJAS (÷ factor por-almacén) para casar con lo que se muestra;
    // así ordenar por Existencia compara cajas reales entre almacenes, no unidades crudas mixtas.
    const map: Record<string, string> = {
      sku: 'pr.sku',
      nombre: 'pr.nombre',
      warehouse_code: 'w.code',
      abc_class: 'COALESCE(abc.abc_class, rp.abc_class)',
      sales_rank: 'sr.sales_rank',
      monthly_revenue: this.monthlyRevenue(),
      on_hand: `(${oh}) / (${cf})`,
      min_stock: `rp.min_stock / (${cf})`,
      reorder_point: `rp.reorder_point / (${cf})`,
      max_stock: `rp.max_stock / (${cf})`,
      safety_stock: `rp.safety_stock / (${cf})`,
      in_transit: `(${itShow}) / (${cf})`,
      suggested_qty: `GREATEST(0, ${target} - ${oh} - ${it}) / (${cf})`,
      suggested_cost: `GREATEST(0, ${target} - ${oh} - ${it}) * ${this.costUnit()}`,
      supplier_name: 'sup.name',
    };
    return map[key] ?? null;
  }

  /** KPIs por bucket (para las tarjetas de la página). */
  async summary(q: CriticalStockQuery, area: string = AREA): Promise<CriticalStockSummary> {
    const tenantId = this.tenantCtx.requireTenantId();
    const basis = this.basis(q.target_basis);
    const target = this.targetCol(basis);
    // `[AB.15]` Mismo criterio que criticalStock(): con la base 'demanda' la existencia es la de Compras.
    const oh = this.onHand(basis === 'demanda' ? 'plan' : 'stock');
    const it = this.transitDescuento();
    return this.tk.run(async (trx) => {
      const base = trx('commercial.reorder_policy as rp')
        .leftJoin(existenciaOds(trx, 's'), (j) =>
          j.on('s.tenant_id', 'rp.tenant_id').andOn('s.warehouse_id', 'rp.warehouse_id').andOn('s.product_id', 'rp.product_id'))
        .join('catalog.products as pr', (j) => j.on('pr.tenant_id', 'rp.tenant_id').andOn('pr.id', 'rp.product_id'))
        .leftJoin('commercial.warehouses as w', (j) => j.on('w.tenant_id', 'rp.tenant_id').andOn('w.id', 'rp.warehouse_id'))
        // ADR-055 — factor de caja POR ALMACÉN para display (resolvedor canónico único).
        .leftJoin('analytics.v_warehouse_box_factor as vbf', (j) =>
          j.on('vbf.tenant_id', 'rp.tenant_id').andOn('vbf.warehouse_id', 'rp.warehouse_id').andOn('vbf.product_id', 'rp.product_id'))
        .leftJoin('analytics.replenishment_plan as rpl', (j) =>
          j.on('rpl.tenant_id', 'rp.tenant_id').andOn('rpl.warehouse_id', 'rp.warehouse_id').andOn('rpl.product_id', 'rp.product_id'))
        // ⛔ [AB.12] El costo del ÁRBITRO (`costUnit()` lee `euc.*`). [VA.4] lo cableó en
        // criticalStock() y olvidó este método: desde el 2026-09-11 cada llamada a summary()
        // moría con `missing FROM-clause entry for table "euc"`, y las dos pantallas que lo
        // consumen (/compras/existencia y /almacen/autoabasto) se tragaban el 500 y dejaban los
        // KPIs en blanco. Mismo join, misma llave 1:1 que el listado.
        .leftJoin('analytics.v_erp_unit_cost as euc', (j) =>
          j.on('euc.tenant_id', 'rp.tenant_id').andOn('euc.warehouse_id', 'rp.warehouse_id').andOn('euc.product_id', 'rp.product_id'))
        // RA-PRO.16 / [AB.12] — superávit de red y lo que la red le pide. Ver networkSurplus().
        .leftJoin(this.networkSurplus(trx, tenantId, target, false, oh),
          (j: any) => j.on('sbp.product_id', 'rp.product_id'))
        .where('rp.tenant_id', tenantId)
        .andWhere('pr.activo', true); // no contar productos descontinuados en los KPIs
      const whIds = await this.whIds(q, area);
      if (whIds) base.whereIn('rp.warehouse_id', whIds);
      if (q.supplier_id && UUID_RX.test(q.supplier_id)) base.andWhere('pr.supplier_id', q.supplier_id);
      if (q.category_id && UUID_RX.test(q.category_id)) base.andWhere('pr.category_id', q.category_id);
      // Filtro por nombre de proveedor (el cockpit filtra por nombre, no por id).
      if (q.search && q.search.trim()) {
        // `[BU.2.7]` Motor único `applySmartSearch` sobre el nombre del proveedor (varias palabras).
        base.join('catalog.suppliers as sup', (j) => j.on('sup.tenant_id', 'rp.tenant_id').andOn('sup.id', 'pr.supplier_id'));
        applySmartSearch(base, q.search, { columns: ['sup.name'] });
      }
      // `[AB.14]` Por SKU o nombre de producto — el mismo criterio que `criticalFilters()` usa para
      // la tabla, para que la mesa de Autoabasto cuente lo mismo que lista.
      if (q.product_search && q.product_search.trim()) {
        // `[BU.2.7]` Motor único: SKU o nombre, varias palabras. `fuzzy:false` (SKU exacto).
        applySmartSearch(base, q.product_search, { columns: ['pr.sku', 'pr.nombre'], fuzzy: false });
      }
      const cost = this.costUnit();
      const cf = this.cajaFactor(); // divisor por-almacén para SUMar cajas reales (display)
      const medible = this.rungMedible(); // U.2 — el peldaño no está contradicho por el costo
      const sug = `GREATEST(0, ${target} - ${oh} - ${it})`;
      const tin = this.transferIn(sug, `GREATEST(0, ${oh} - rp.max_stock)`);

      const r: any = await base
        .select(
          trx.raw(`COUNT(*) FILTER (WHERE ${oh} <= 0)::int AS agotado`),
          trx.raw(`COUNT(*) FILTER (WHERE ${oh} > 0 AND ${oh} <= rp.min_stock)::int AS bajo_minimo`),
          trx.raw(`COUNT(*) FILTER (WHERE ${oh} > rp.min_stock AND ${oh} <= rp.reorder_point)::int AS bajo_reorden`),
          trx.raw(`COUNT(*) FILTER (WHERE rp.max_stock > 0 AND ${oh} > rp.max_stock)::int AS sobrestock`),
          trx.raw('COUNT(*)::int AS total_policies'),
          // U.2 — los 7 KPIs de dinero y los 4 de cajas suman SOLO las políticas cuyo peldaño el
          // costo de compra NO contradice (`medible`). Una suma no puede cambiar de unidad como la
          // celda del workbook, así que lo no medible sale del total y se DECLARA aparte abajo.
          trx.raw(`ROUND(SUM(GREATEST(0, ${target} - ${oh} - ${it}) * ${cost}) FILTER (WHERE ${medible} AND ${oh} <= rp.reorder_point), 2) AS sugerido_costo`),
          // RA-PRO.16 — del sugerido, cuánto se cubre con TRASPASO (sobrante de otra sucursal) vs COMPRA real.
          // [AB.12] Con el reparto, Σ traspasable ≤ sobrante real de la red: antes cada sucursal se
          // quedaba con el sobrante ENTERO y este KPI sumaba la misma caja varias veces.
          trx.raw(`ROUND(SUM((${tin}) * ${cost}) FILTER (WHERE ${medible}), 2) AS traspasable_valor`),
          trx.raw(`ROUND(SUM(GREATEST(0, ${sug} - ${tin}) * ${cost}) FILTER (WHERE ${medible}), 2) AS compra_real_valor`),
          // RA-PRO.15 — VALOR del punto de abasto (Σ umbral × costo/caja) + existencia actual, según el filtro.
          trx.raw(`ROUND(SUM(rp.min_stock * ${cost}) FILTER (WHERE ${medible}), 2) AS min_valor`),
          trx.raw(`ROUND(SUM(rp.reorder_point * ${cost}) FILTER (WHERE ${medible}), 2) AS reorden_valor`),
          trx.raw(`ROUND(SUM(rp.max_stock * ${cost}) FILTER (WHERE ${medible}), 2) AS max_valor`),
          trx.raw(`ROUND(SUM(${oh} * ${cost}) FILTER (WHERE ${medible}), 2) AS existencia_valor`),
          trx.raw(`ROUND(SUM(rp.min_stock / (${cf})) FILTER (WHERE ${medible}), 2) AS min_cajas`),
          trx.raw(`ROUND(SUM(rp.reorder_point / (${cf})) FILTER (WHERE ${medible}), 2) AS reorden_cajas`),
          trx.raw(`ROUND(SUM(rp.max_stock / (${cf})) FILTER (WHERE ${medible}), 2) AS max_cajas`),
          trx.raw(`ROUND(SUM(${oh} / (${cf})) FILTER (WHERE ${medible}), 2) AS existencia_cajas`),
          // Lo que quedó FUERA de los totales de arriba, para que el encabezado lo pueda decir.
          trx.raw(`COUNT(*) FILTER (WHERE NOT (${medible}))::int AS sin_valuar_politicas`),
          trx.raw(`COUNT(DISTINCT rp.product_id) FILTER (WHERE NOT (${medible}))::int AS sin_valuar_skus`),
          trx.raw(`ROUND(SUM(rpl.rung_arbitrado) FILTER (WHERE NOT (${medible})), 2) AS sin_valuar_arbitrado`),
        ).first();
      return r;
    });
  }

  // ── RA-PRO.17 — Compra sugerida (ritmo de compra REAL) ────────────────
  /**
   * Compra sugerida DEMAND-DRIVEN: la VENTA REAL de la red fija el reorden (RA-PRO.17).
   *
   *   sugerido = max(0, venta_diaria_red × cobertura − existencia_red − en_tránsito)   [en cajas]
   *   valor    = sugerido × costo_real (del ledger de compras, ponderado)
   *
   * Evolución: primero se ancló en el RITMO DE COMPRA real (entrada X-A-40) para VALIDAR contra el
   * gasto mensual real — pero eso sobre-sugería lo sobrestockeado (compraba lo que ya no rota). La
   * demanda es la señal correcta: si la existencia ya cubre el horizonte → sugerido 0. El ledger de
   * compras (analytics.purchase_velocity) se conserva solo para el COSTO REAL y el almacén de compra.
   *
   * Grano = PRODUCTO (red): el pedido a proveedor es total por producto (entra al hub y se distribuye);
   * agregarlo evita doble-conteo cuando un producto se compra en 2 hubs. Unidades: venta/existencia
   * (kdil) en PIEZAS → /uxc (factor_sale o box_size); en_tránsito (OC) ya en cajas. `piezas` = cajas × uxc.
   */
  async purchaseSuggestion(q: PurchaseSuggestionQuery) {
    const tenantId = this.tenantCtx.requireTenantId();
    const covReq = Number(q.coverage_days) > 0 ? Math.min(120, Math.max(1, Number(q.coverage_days))) : null;
    const page = Math.max(1, Number(q.page) || 1);
    const pids = productIdsDe(q.product_ids);
    const cap = q.export || pids.length ? 100000 : 500;
    const pageSize = Math.min(cap, Math.max(1, Number(q.pageSize) || (q.export ? cap : 50)));
    return this.tk.run(async (trx) => {
      // RA-PRO.27 — parámetros globales del pedido (fill rate + cobertura) configurables por tenant.
      // Degrada a defaults + sin columnas de override si la migración aún no aplicó (no 500).
      const ready = await this.personalizationReady(trx);
      // WMS-REC.8 — evidencia de recepción para el fill rate (degrada si falta la mig).
      const recvReady = await this.receivingClaimsReady(trx);
      // `[RA-DYN.U7]` — la cadena de Kepler, la única fuente con masa (degrada si falta la mig).
      const erpReady = await this.erpFillReady(trx);
      const st: any = ready ? await trx('commercial.replenishment_settings').where({ tenant_id: tenantId }).first() : this.DEFAULT_SETTINGS;
      const colFill = ready ? 'sup.fill_rate_override' : 'NULL::numeric';
      const colSafety = ready ? 'sup.safety_pct' : 'NULL::numeric';
      const colCov = ready ? 'sup.coverage_days_override' : 'NULL::int';
      const cov = covReq ?? Math.min(120, Math.max(1, Number(st?.default_coverage_days) || 30));
      const fwin = Math.max(30, Number(st?.fill_window_days) || 180);   // ventana de historia del fill rate
      const fmin = Math.max(1, Number(st?.fill_min_lines) || 3);        // mínimo de recepciones para confiar
      // `[RA-DYN.U7]` — umbral PROPIO de la cadena de Kepler (25, medido). No reusa `fmin`.
      const fminerp = this.fillBinds(st).fminerp;
      // RA-PRO.31 — LEE del fact precomputado (analytics.replenishment_plan) agregado a grano RED
      // (o por sucursal si hay filtro de almacén). suf/bf/caja_cost/price_ratio/unit_source ya vienen
      // resueltos por producto; demanda/existencia/tránsito/revenue se SUMAN sobre los almacenes del scope.
      const SUF = 'COALESCE(plan.suf, 1)';
      const BF = 'COALESCE(plan.bf, 1)';
      const sellDayPz = 'COALESCE(plan.sell_day_pz, 0)';   // venta diaria (red o sucursal) en piezas
      // ADR-055 — la existencia llega YA EN CAJAS, convertida almacén por almacén con SU propio
      // factor antes de sumarse (ver el subquery `plan`). Sumar las unidades crudas y dividir
      // después mezclaba piezas de Kepler con paquetes de Wincaja bajo un mismo divisor.
      const stockCjs = 'COALESCE(plan.stock_cjs, 0)';       // existencia de la red, en CAJAS
      const transit = 'COALESCE(plan.transit, 0)';          // OC en tránsito (cajas) — lo que se MUESTRA
      // `[RA.TR]` — lo que se DESCUENTA lo decide `POLITICA_TRANSITO` (transito.ts), no esta línea.
      // Hoy vale `ignorar`, así que esto es el literal 0 y el sugerido sale como si no hubiera nada
      // en camino. `transit` (arriba) sigue MOSTRÁNDOSE: el comprador ve el papel y decide.
      const transitEff = transitoDescontado('plan.transit_eff', 'plan.transit');
      // costo real POR CAJA — en el fact ya = costE(unidad de stock) × BF. La DEMANDA manda el reorden:
      // objetivo = venta_diaria × cobertura; sugerido = objetivo − existencia − tránsito (0 si ya cubre).
      const costCaja = 'COALESCE(plan.caja_cost, 0)';
      // RA-PRO.27 — FILL RATE PERSONALIZADO. Infla el sugerido para compensar surtido incompleto.
      // Precedencia: override manual del proveedor → historia SKU×proveedor → historia proveedor →
      // 100% (sin historia). El fill rate se toma de OCs recibidas/parciales en la ventana (fwin);
      // requiere ≥ fmin líneas para confiar. `[PQ.169]` D49: el fill rate se PUBLICA, ya no multiplica.
      // AUTOMÁTICO BAJO ANÁLISIS: cobertura y colchón se derivan de datos, sin captura manual.
      //   auto cobertura = cadencia real de compra (OCs recibidas en la ventana) + lead time.
      //   auto colchón%  = variabilidad de demanda (CV de reorder_policy): estable 0 / medio 10 / volátil 20.
      // Precedencia (ambos): override manual del proveedor → valor auto del análisis → global.
      const autoCov = `CASE WHEN scad.recs >= 2 AND scad.cadence > 0 THEN ceil(scad.cadence + COALESCE(sup.lead_time_days, 7)) END`;
      const autoSafety = `CASE WHEN scv.cv >= 1.0 THEN 20 WHEN scv.cv >= 0.5 THEN 10 ELSE 0 END`;
      // RA-PRO.41 — TODO AUTOMÁTICO desde históricos (fact):
      //   cobertura: manual → cadencia Kepler real del producto + lead time derivado del ODS → cadencia
      //              de nuestras POs → knob global. lead_days trae fallback global (~4d) desde el fact.
      //   colchón:   manual → cuantiles por clase (plan.safety_pct_q, robusto a intermitencia) → CV → 0.
      //   estación:  la demanda del horizonte se multiplica por season_ratio (idx próximos 30d ÷ idx
      //              últimos 30d, jerárquico y con banda muerta) — el trailing ya trae la estación del
      //              mes que pasó, la razón la corrige (backtest: bias enero +39.6% → −4.7%).
      const autoCovKepler = `CASE WHEN plan.order_days BETWEEN 1 AND 90
                                  THEN LEAST(120, GREATEST(7, ceil(plan.order_days + COALESCE(plan.lead_days, 4)))) END`;
      const seasonR = `COALESCE(plan.season_ratio, 1)`;
      const covEff = `COALESCE(${colCov}, ${autoCovKepler}, ${autoCov}, :cov)`;
      const safetyEff = `COALESCE(${colSafety}, plan.safety_pct_q * 100, ${autoSafety}, 0)`;
      // WMS-REC.8 — el fill rate se mide con las DOS evidencias sumadas al mismo grano:
      // las OCs app-nativas (frp/frs) y los vales de entrada con su reclamo (frrp/frr).
      // La compra mayoritaria nace en Kepler, así que sin la segunda el denominador está
      // vacío para casi todos los proveedores y el 1.0 significaba "no sé", no "surtió bien".
      const rOrdP = recvReady ? 'COALESCE(frrp.ord,0)' : '0';
      const rRecvP = recvReady ? 'COALESCE(frrp.recv,0)' : '0';
      const rNP = recvReady ? 'COALESCE(frrp.n,0)' : '0';
      const rOrdS = recvReady ? 'COALESCE(frr.ord,0)' : '0';
      const rRecvS = recvReady ? 'COALESCE(frr.recv,0)' : '0';
      const rNS = recvReady ? 'COALESCE(frr.n,0)' : '0';
      const frSku = `CASE WHEN (COALESCE(frp.n,0) + ${rNP}) >= :fmin AND (COALESCE(frp.ord,0) + ${rOrdP}) > 0
                          THEN LEAST(1.0, (COALESCE(frp.recv,0) + ${rRecvP})::numeric / (COALESCE(frp.ord,0) + ${rOrdP})) END`;
      const frSup = `CASE WHEN (COALESCE(frs.n,0) + ${rNS}) >= :fmin AND (COALESCE(frs.ord,0) + ${rOrdS}) > 0
                          THEN LEAST(1.0, (COALESCE(frs.recv,0) + ${rRecvS})::numeric / (COALESCE(frs.ord,0) + ${rOrdS})) END`;
      // `[RA-DYN.U7]` — la cadena de Kepler entra ÚLTIMA, antes del 1.0 por defecto. Va debajo de
      // nuestra propia evidencia a propósito: la OC app-nativa y el reclamo del andén los firmó
      // alguien de casa contra el camión. ⚠️ Hoy el orden decide para 6 proveedores en total (4 con
      // OC + 6 con reclamo, todos con menos de 30 renglones), así que la precedencia es una postura,
      // no un efecto: lo que mueve el número es que antes del 1.0 ahora hay 329 proveedores medidos.
      const frErp = erpReady ? 'fre.fr' : 'NULL::numeric';
      const fillRate = `COALESCE(${colFill}, ${frSku}, ${frSup}, ${frErp}, 1.0)`;
      const fillSource = `CASE WHEN ${colFill} IS NOT NULL THEN 'override' WHEN ${frSku} IS NOT NULL THEN 'sku' WHEN ${frSup} IS NOT NULL THEN 'supplier' WHEN ${frErp} IS NOT NULL THEN 'erp' ELSE 'default' END`;
      // De DÓNDE salió el número: sin esto el comprador no sabe si el fill rate viene de
      // nuestras OCs, del andén, o de las dos — y un número sin procedencia no se discute
      // con un proveedor.
      const fillEvidence = `CASE
                              WHEN (COALESCE(frp.n,0) + COALESCE(frs.n,0)) > 0 AND (${rNP} + ${rNS}) > 0 THEN 'po+recv'
                              WHEN (COALESCE(frp.n,0) + COALESCE(frs.n,0)) > 0 THEN 'po'
                              WHEN (${rNP} + ${rNS}) > 0 THEN 'recv'
                              WHEN ${erpReady ? 'COALESCE(fre.n,0)' : '0'} > 0 THEN 'erp'
                              ELSE 'none' END`;
      const covSource = `CASE WHEN ${colCov} IS NOT NULL THEN 'manual' WHEN ${autoCovKepler} IS NOT NULL THEN 'kepler' WHEN ${autoCov} IS NOT NULL THEN 'auto' ELSE 'global' END`;
      const safetySource = `CASE WHEN ${colSafety} IS NOT NULL THEN 'manual' WHEN plan.safety_pct_q IS NOT NULL THEN 'quantil' WHEN ${autoSafety} > 0 THEN 'auto' ELSE 'none' END`;
      // sugerido = necesidad × (1 + colchón% efectivo). `[PQ.169]` D49: ya NO se divide por el fill
      // rate — «si la cobertura pide 30, lo hace en base a 30»; el fill rate viaja sólo como dato.
      const fillFactor = `(1 + ${safetyEff}/100.0)`;
      // En CAJAS: demanda (sub-unidades, × estación) ÷ SUF ÷ BF; existencia ÷ BF; tránsito ya en cajas.
      const needBase = `GREATEST(0, ${sellDayPz} * ${seasonR} * ${covEff} / (${SUF} * ${BF}) - ${stockCjs} - ${transitEff})`; // necesidad neta (sin fill)
      const sug = `(${needBase} * ${fillFactor})`;                                                          // sugerido personalizado
      const filters: string[] = ['pr.tenant_id = :t', 'pr.activo = true', 'pr.deleted_at IS NULL'];
      const binds: Record<string, unknown> = { t: tenantId, cov, fwin, fmin, fminerp };
      // Almacén: seleccionar almacén en Comprar = PEDIDO PER-SUCURSAL (demanda + existencia de
      // ESE almacén), NO "productos comprados ahí". Los proveedores DIRECTOS a sucursal (Ferrero)
      // no tienen fila en el ledger de compras del almacén → con el filtro viejo (pl.product_id IS
      // NOT NULL) el pedido de una sucursal salía VACÍO. El ledger (pl) queda a nivel RED solo para
      // el costo real y el almacén primario; el scope por almacén va sobre demanda/existencia/tránsito.
      const whIds = await this.whIds(q);
      binds.selwh = whIds && whIds.length === 1 ? whIds[0] : null; // "Compra en" = la sucursal filtrada
      let planWh = ''; // scope por almacén sobre el fact (demanda/existencia/tránsito por sucursal)
      if (whIds) {
        // `[ZN.3.3]` Alcance vacío da `AND false`, no el `IN ()` que no compila ni el "sin filtro"
        // que devolvería la red entera.
        if (!whIds.length) planWh = ' AND false';
        else {
          const inList = whIds.map((_, i) => `:w${i}`).join(',');
          whIds.forEach((w, i) => { binds[`w${i}`] = w; });
          planWh = ` AND warehouse_id IN (${inList})`;
        }
      }
      if (q.supplier_id && UUID_RX.test(q.supplier_id)) { filters.push('pr.supplier_id = :sid'); binds.sid = q.supplier_id; }
      if (q.brand_id && UUID_RX.test(q.brand_id)) { filters.push('pr.brand_id = :bid'); binds.bid = q.brand_id; }
      if (q.category_id && UUID_RX.test(q.category_id)) { filters.push('pr.category_id = :cat'); binds.cat = q.category_id; }
      if (q.search && q.search.trim()) {
        // [BU.4.2] + código de barras del producto.
        const cb = sqlSkuPorCodigoDeBarrasNombrado('pr.sku', q.search, 'bu4');
        filters.push(`(pr.sku ILIKE :s OR pr.nombre ILIKE :s${cb ? ` OR ${cb.sql}` : ''})`); binds.s = `%${q.search.trim()}%`;
        if (cb) Object.assign(binds, cb.binds);
      }
      // RA-PRO.23 — no listar los SKUs ALIAS (in-and-out); su demanda/existencia/velocidad
      // se pliega en el canónico (abajo, vía commercial.product_aliases).
      filters.push('NOT EXISTS (SELECT 1 FROM commercial.product_aliases pa WHERE pa.tenant_id = :t AND pa.alias_product_id = pr.id AND pa.deleted_at IS NULL)');
      // Bucket por COBERTURA (días que aguanta la red vendiendo): agotado / crítico(<7) / bajo(<cobertura) /
      // sano / sobrestock(>90). DEFAULT = TODOS los productos (visibilidad total); scope='needed' o un
      // bucket lo acotan. Ordenado por valor del sugerido → lo accionable arriba, lo cubierto abajo.
      // Días de cobertura = existencia en CAJAS ÷ demanda diaria en CAJAS. Las dos en la misma
      // unidad; antes se dividía la existencia cruda por la demanda en piezas.
      const cover = `(${stockCjs} * ${SUF} * ${BF} / NULLIF(${sellDayPz}, 0))`;
      const bucketExpr = `CASE WHEN ${stockCjs} <= 0 AND ${sellDayPz} <= 0 THEN 'sin_dato' WHEN ${stockCjs} <= 0 THEN 'agotado' WHEN ${cover} < 7 THEN 'critico' WHEN ${cover} < ${covEff} THEN 'bajo' WHEN ${cover} > 90 THEN 'sobrestock' ELSE 'sano' END`;
      if (q.bucket && ['agotado', 'critico', 'bajo', 'sano', 'sobrestock', 'sin_dato'].includes(q.bucket)) { filters.push(`${bucketExpr} = :bkt`); binds.bkt = q.bucket; }
      else if (q.scope === 'needed') { filters.push(`${sug} > 0`); }
      const where = filters.join(' AND ');

      // ANCLA = TODO EL CATÁLOGO (activo): así se ven TODOS los productos (scope=all), no solo los que
      // necesitan pedido. RA-PRO.31: las primitivas pesadas (demanda/existencia/tránsito/econ/ratio/costo)
      // vienen del FACT precomputado agregado a grano producto (o por sucursal si hay filtro de almacén);
      // el ledger, el fill rate y la cadencia (frs/frp/scv/scad, joins chicos a nivel proveedor) van live.
      const from = `
        FROM catalog.products pr
        LEFT JOIN (
          SELECT product_id,
                 sum(daily_pieces) AS sell_day_pz, sum(stock_pz) AS stock_pz,
                 -- ADR-055: cada almacén aporta su existencia YA en cajas, con su propio factor.
                 sum(stock_pz / GREATEST(COALESCE(display_bf, bf, 1), 1)) AS stock_cjs,
                 sum(transit_cajas) AS transit,
                 sum(transit_eff_cajas) AS transit_eff,
                 sum(revenue30) AS rev30,
                 max(suf) AS suf, max(bf) AS bf, max(caja_cost) AS caja_cost,
                 max(price_ratio) AS price_ratio, max(unit_source) AS unit_source,
                 max(buy_rate) AS buy_rate, max(order_days) AS order_days, max(last_purchase) AS last_purchase,
                 min(primary_wh::text)::uuid AS primary_wh,
                 -- RA-PRO.41 — señales derivadas (grano producto: idénticas en todas las filas)
                 max(season_ratio) AS season_ratio, max(season_src) AS season_src,
                 max(safety_pct_q) AS safety_pct_q, max(lead_days) AS lead_days,
                 -- U.2 — cuántos de los almacenes que aportan a stock_cjs traen el peldaño
                 -- CONTRADICHO por el costo de compra. La suma los MEZCLA: si uno viene con el
                 -- divisor roto, el total no está en cajas ni en nada, y el sugerido que sale de él
                 -- tampoco → su dinero no se publica. Columna del propio fact: CERO joins nuevos
                 -- (la vista auditable cuesta 8-25 s; ver rungMedible()). Sólo x1/x2 se persisten,
                 -- porque z_no_arbitrable es ausencia de árbitro, no veredicto en contra.
                 count(*) FILTER (WHERE rung_veredicto IS NOT NULL) AS rung_bad,
                 max(rung_veredicto)                                AS rung_veredicto,
                 sum(rung_arbitrado)                                AS rung_arbitrado
            FROM analytics.replenishment_plan
           WHERE tenant_id = :t${planWh}
           GROUP BY product_id
        ) plan ON plan.product_id = pr.id
        LEFT JOIN catalog.suppliers sup ON sup.tenant_id = :t AND sup.id = pr.supplier_id
        LEFT JOIN (
          SELECT po.supplier_id, SUM(pol.received_qty) AS recv, SUM(pol.ordered_qty) AS ord, COUNT(*) AS n
            FROM commercial.purchase_orders po
            JOIN commercial.purchase_order_lines pol ON pol.tenant_id = po.tenant_id AND pol.purchase_order_id = po.id
           WHERE po.tenant_id = :t AND po.source_type = 'supplier' AND po.estado IN ('received','partial')
             AND po.supplier_id IS NOT NULL
             AND COALESCE(po.closed_at, po.created_at) >= now() - make_interval(days => :fwin::int)
           GROUP BY po.supplier_id
        ) frs ON frs.supplier_id = pr.supplier_id
        LEFT JOIN (
          SELECT po.supplier_id, pol.product_id, SUM(pol.received_qty) AS recv, SUM(pol.ordered_qty) AS ord, COUNT(*) AS n
            FROM commercial.purchase_orders po
            JOIN commercial.purchase_order_lines pol ON pol.tenant_id = po.tenant_id AND pol.purchase_order_id = po.id
           WHERE po.tenant_id = :t AND po.source_type = 'supplier' AND po.estado IN ('received','partial')
             AND po.supplier_id IS NOT NULL
             AND COALESCE(po.closed_at, po.created_at) >= now() - make_interval(days => :fwin::int)
           GROUP BY po.supplier_id, pol.product_id
        ) frp ON frp.supplier_id = pr.supplier_id AND frp.product_id = pr.id
        ${recvReady ? `LEFT JOIN (${this.recvFillSubquery('supplier')}
        ) frr ON frr.supplier_id = pr.supplier_id
        LEFT JOIN (${this.recvFillSubquery('product')}
        ) frrp ON frrp.supplier_id = pr.supplier_id AND frrp.product_id = pr.id` : ''}
        ${erpReady ? `LEFT JOIN (${this.erpFillSubquery()}
        ) fre ON fre.supplier_id = pr.supplier_id` : ''}
        LEFT JOIN (
          SELECT p.supplier_id, avg(rp.demand_cv) AS cv
            FROM catalog.products p
            JOIN commercial.reorder_policy rp ON rp.tenant_id = p.tenant_id AND rp.product_id = p.id
           WHERE p.tenant_id = :t AND p.supplier_id IS NOT NULL AND rp.demand_cv IS NOT NULL
           GROUP BY p.supplier_id
        ) scv ON scv.supplier_id = pr.supplier_id
        LEFT JOIN (
          SELECT po.supplier_id,
                 (max(po.closed_at::date) - min(po.closed_at::date))::numeric / NULLIF(count(*) - 1, 0) AS cadence,
                 count(*) AS recs
            FROM commercial.purchase_orders po
           WHERE po.tenant_id = :t AND po.source_type = 'supplier' AND po.estado IN ('received','partial')
             AND po.closed_at IS NOT NULL AND po.closed_at >= now() - make_interval(days => :fwin::int)
           GROUP BY po.supplier_id
        ) scad ON scad.supplier_id = pr.supplier_id
        LEFT JOIN commercial.warehouses w ON w.tenant_id = :t AND w.id = COALESCE(:selwh::uuid, plan.primary_wh)
        WHERE ${where}`;

      // RA-PRO.18 — el ranking (#) se calcula como WINDOW sobre TODO el universo filtrado (no la
      // página): rank por venta $ 30d. Capa interna = todas las columnas + rev30; capa externa
      // pagina.
      // ⚠️ [KE.4] La CLASE ya NO se calcula acá: se LEE de `analytics.v_abc_class`, que es la que
      // el motor usó para fijar el nivel de servicio. Recalcularla con otra métrica hacía que el
      // comprador viera una clase y el colchón se hubiera dimensionado con otra.
      // PERF: los totales (count/needed/valor/revenue) también salen como WINDOWS aquí en la
      // MISMA pasada — antes se ejecutaba el `from` pesado (con sus 4 subagregados) 2 veces.
      const crudas = (await trx.raw(aProductos(`
        SELECT z.*,
               COUNT(*) OVER() AS _total,
               COUNT(*) FILTER (WHERE z.suggested_units > 0) OVER() AS _needed,
               -- U.2 — SUM() ignora los NULL por sí solo: el total publica lo verificado. Lo
               -- retenido se cuenta APARTE, con la cifra del árbitro como referencia a revisar.
               ROUND(SUM(z.suggested_cost) OVER()::numeric, 2) AS _total_valor,
               COUNT(*) FILTER (WHERE z.rung_almacenes > 0) OVER() AS _sin_medir_skus,
               ROUND(COALESCE(SUM(z.rung_arbitrado) OVER(), 0)::numeric, 2) AS _sin_medir_arbitrado,
               ROUND(SUM(z.sell_month_mxn) OVER()::numeric, 2) AS _total_revenue,
               RANK() OVER (ORDER BY z.sell_month_mxn DESC NULLS LAST) AS sales_rank,
               -- [KE.4] La clase que se MUESTRA es la que USO el motor, leida de
               -- analytics.v_abc_class. Antes se recalculaba aca al vuelo, con otra metrica
               -- (venta $ del MES, grano producto) que la del nivel de servicio (demanda anual x
               -- costo arbitrado, grano almacen x producto). Medido: coincidian en 19,053 de
               -- 29,751 = 64.0%, o sea el comprador veia otra clase que la que fijo el colchon en
               -- 10,698 filas -- incluidas 261 que la pantalla llamaba C y el motor trata como A.
               COALESCE(vabc.abc_class, 'C') AS abc_class,
               -- Y por que es esa clase: una C sin_demanda (el CEDIS no vende, distribuye por
               -- traspaso) no es lo mismo que una C de bajo valor.
               vabc.clase_motivo AS abc_motivo
        FROM (
          SELECT pr.id AS product_id, COALESCE(:selwh::uuid, plan.primary_wh) AS warehouse_id, w.code AS warehouse_code,
                 pr.sku, pr.nombre, sup.id AS supplier_id, sup.name AS supplier_name,
                 ${BF} AS uxc,
                 round((${SUF})::numeric, 4) AS stock_unit_factor,   -- [PQ.200] 4 decimales: 11 / 27 = 0.4074, no 0.41
                 round(COALESCE(plan.price_ratio, 0)::numeric, 1) AS price_ratio,
                 COALESCE(plan.unit_source, 'catalog') AS unit_source,
                 round(COALESCE(plan.buy_rate,0)::numeric, 3) AS daily_rate,
                 plan.order_days, plan.last_purchase,
                 round((${stockCjs})::numeric, 1) AS on_hand_pieces,
                 round((${stockCjs})::numeric, 2) AS on_hand_units,
                 ${transit} AS in_transit_units,
                 round((${costCaja})::numeric, 4) AS unit_cost,
                 round((${sellDayPz} * ${seasonR} * ${covEff} / (${SUF} * ${BF}))::numeric, 2) AS target_units,
                 round((${seasonR})::numeric, 3) AS season_ratio,
                 plan.season_src,
                 round(${sug}::numeric, 2) AS suggested_units,
                 round(${needBase}::numeric, 2) AS base_units,
                 round((${fillRate})::numeric, 3) AS fill_rate,
                 ${fillSource} AS fill_source,
                 ${fillEvidence} AS fill_evidence,
                 ${covEff} AS coverage_days_eff,
                 ${covSource} AS coverage_source,
                 round((${safetyEff})::numeric, 0) AS safety_pct_eff,
                 ${safetySource} AS safety_source,
                 round((${sug} * ${BF})::numeric, 0) AS suggested_pieces,
                 -- U.2 — el costo del sugerido se publica SOLO si ningún almacén del scope trae el
                 -- peldaño contradicho. NULL = "no se está midiendo", no cero.
                 CASE WHEN COALESCE(plan.rung_bad, 0) = 0
                      THEN round((${sug} * ${costCaja})::numeric, 2) END AS suggested_cost,
                 COALESCE(plan.rung_bad, 0)::int AS rung_almacenes,
                 plan.rung_veredicto             AS rung_veredicto,
                 round(plan.rung_arbitrado::numeric, 2) AS rung_arbitrado,
                 round((${sellDayPz} / (${SUF} * ${BF}))::numeric, 2) AS sell_daily_cajas,
                 round((${sellDayPz} * 30 / (${SUF} * ${BF}))::numeric, 0) AS sell_month_cajas,
                 round(COALESCE(plan.rev30,0)::numeric, 2) AS sell_month_mxn,
                 round((${cover})::numeric, 0) AS days_cover,
                 ${bucketExpr} AS bucket
          ${from}
        ) z
        LEFT JOIN analytics.v_abc_class vabc
               ON vabc.tenant_id = :t AND vabc.warehouse_id = z.warehouse_id
              AND vabc.product_id = z.product_id`,
        'z.suggested_cost DESC NULLS LAST, z.sell_month_mxn DESC, z.on_hand_pieces DESC',
        `LIMIT ${pageSize} OFFSET ${(page - 1) * pageSize}`, pids, binds), binds)).rows;

      const agg: Record<string, unknown> = crudas[0] || {};
      const rows = filasDeProductos(crudas);
      return {
        total: Number(agg._total || 0),
        needed: Number(agg._needed || 0),
        total_valor: Number(agg._total_valor || 0),
        total_revenue: Number(agg._total_revenue || 0),
        // U.2 — lo que la pantalla NO puede medir, declarado en el encabezado.
        unit_rung: {
          skus: Number(agg._sin_medir_skus || 0),
          arbitrado: Number(agg._sin_medir_arbitrado || 0),
        },
        page, pageSize, coverage_days: cov, rows,
      };
    });
  }

  // ── RA-PRO.32 — Réplica del workbook del comprador (Excel) ────────────
  /**
   * Una fila por SKU con las columnas del Excel de compra: UXC (factor de caja), costo/caja,
   * y por cada PUNTO DE COMPRA territorial (PH `MD-10` / Morelia `MD-30`+`MD-32` / Zamora Canindo `06`)
   * su Venta 30d (cajas), Existencia (cajas) y Pedido sugerido (cajas); CEDIS `MD-CEDIS` solo
   * existencia; más $Pedido, Valor Venta y Valor Existencia. Lee del fact precomputado
   * (analytics.replenishment_plan) y pivotea por CÓDIGO de almacén — no depende de la topología.
   *
   *   pedido(territorio) = max(0, venta_diaria × cobertura − existencia − tránsito)   [cajas]
   */
  /**
   * `[RA-PERF.8]` Frescura del fact que publica `/compras/pedido`, con el primitivo canónico.
   *
   * El umbral es **2 h y no 15 min** con motivo: el carril corre cada 15 minutos, pero una corrida
   * cuesta ~174 s y el `flock` del runner serializa, así que marcar «viejo» al primer retraso
   * convertiría la píldora en una alarma permanente — que es exactamente como se enseña a ignorar
   * un tablero. Queda entre el `warnH: 1.5` y el `critH: 4` con los que `db-health` ya vigila ese
   * mismo carril: un solo umbral, porque es lo único que la píldora sabe mostrar.
   */
  private async frescuraDelFact(trx: Knex.Transaction): Promise<Freshness> {
    try {
      return composeFreshness([
        evalInput('fact_replenishment_plan_stock', 'Fact del pedido (existencia + demanda)',
          await laneAt(trx, 'fact_replenishment_plan_stock'), 2),
      ]);
    } catch {
      // Que falle el medidor no autoriza a afirmar lo que no se midió (regla 2 de shared/freshness).
      return FRESHNESS_UNKNOWN;
    }
  }

  async workbook(q: WorkbookQuery) {
    const tenantId = this.tenantCtx.requireTenantId();
    const cov = Math.min(120, Math.max(1, Number(q.coverage_days) || 30));
    const page = Math.max(1, Number(q.page) || 1);
    const pageSize = q.export ? 100000 : Math.min(1000, Math.max(1, Number(q.pageSize) || 100));
    const offset = (page - 1) * pageSize;
    return this.tk.run(async (trx) => {
      // `[RA-DYN.U7]` — EL CUMPLIMIENTO DEL PROVEEDOR LLEGA A LA SUPERFICIE QUE PUBLICA.
      //
      // El mecanismo de RA-PRO.27 vivía sólo en `purchaseSuggestion`, que esta pantalla usa para un
      // cruce lateral; la grilla —y por lo tanto el total, el Excel y los chips— sale de ACÁ, y acá
      // no había ningún fill rate. Cablearlo sólo del otro lado habría sido decorativo: el número
      // que el comprador lee no se habría movido un peso.
      const erpReady = await this.erpFillReady(trx);
      const stReady = await this.personalizationReady(trx);
      const stWb: SettingsLike = stReady
        ? await trx('commercial.replenishment_settings').where({ tenant_id: tenantId }).first()
        : this.DEFAULT_SETTINGS;
      const fb = this.fillBinds(stWb);
      // `[PQ.169]` D49: el fill rate (fre) sigue viajando para el chip «Surt.», pero ya no multiplica.
      // `[PQ.44]` D26: toda la columna llega por traspaso (con canal medido); la pantalla lo marca.
      const TRASPASO = `bool_and(COALESCE(b.canal_via, '') = 'transfer')`;
      // `[PQ.44]` D25: la cobertura por almacén es la de la mesa (misma expresión de libs/contracts).
      // Va por renglón de almacén y la demanda se multiplica ANTES de sumar, así la columna de red
      // (group=general) también lleva la de cada almacén. Medido el 2026-11-04: con 30 d fijos, las
      // cinco sucursales de 21 d sugerían $1.97 M de más.
      const porSucursal = q.coverage_mode === 'sucursal';
      const COV_ROW = porSucursal ? coberturaAutoabastoSql('w.code') : ':cov::numeric';
      const binds: Record<string, unknown> = { t: tenantId, cov, ...(erpReady ? fb : {}) };
      const filters = ['pr.tenant_id = :t', 'pr.activo = true', 'pr.deleted_at IS NULL',
        'NOT EXISTS (SELECT 1 FROM commercial.product_aliases pa WHERE pa.tenant_id = :t AND pa.alias_product_id = pr.id AND pa.deleted_at IS NULL)'];
      if (q.supplier_id && UUID_RX.test(q.supplier_id)) { filters.push('pr.supplier_id = :sid'); binds.sid = q.supplier_id; }
      if (q.brand_id && UUID_RX.test(q.brand_id)) { filters.push('pr.brand_id = :bid'); binds.bid = q.brand_id; }
      if (q.category_id && UUID_RX.test(q.category_id)) { filters.push('pr.category_id = :cat'); binds.cat = q.category_id; }
      if (q.search && q.search.trim()) {
        // [BU.4.2] + código de barras del producto.
        const cb = sqlSkuPorCodigoDeBarrasNombrado('pr.sku', q.search, 'bu4');
        filters.push(`(pr.sku ILIKE :s OR pr.nombre ILIKE :s${cb ? ` OR ${cb.sql}` : ''})`); binds.s = `%${q.search.trim()}%`;
        if (cb) Object.assign(binds, cb.binds);
      }
      const where = filters.join(' AND ');

      // `[PQ.37]` LO AGOTADO NO DESAPARECE. La lista sale de `replenishment_plan` y deja fuera todo
      // renglón sin existencia, sin venta diaria y sin tránsito. Un producto que se agotó deja de
      // venderse, y al dejar de venderse salía de la lista justo cuando hay que comprarlo (31101,
      // ATE AZUCAR GRANEL: última venta 3-jun, cero en toda la red; medido el 2026-10-30, 2,255
      // productos activos así que SÍ vendieron en 12 meses). Al buscar, o con el filtro
      // `agotados`, esos productos entran en CERO a las columnas de la red —sugerido 0, nada se
      // inventa— marcados `fuera`, para que se puedan pedir a mano. Sin búsqueda ni filtro la
      // consulta es la de siempre.
      const agotados = q.agotados === true;
      const conFuera = agotados || !!(q.search && q.search.trim());
      const VIVO = '(rp.stock_pz > 0 OR rp.daily_pieces > 0 OR rp.transit_cajas > 0)';
      const RP_COLS = 'tenant_id, warehouse_id, product_id, suf, bf, display_bf, caja_cost, daily_pieces, stock_pz, transit_cajas, transit_eff_cajas, revenue30, season_ratio, season_src, rung_veredicto, rung_bf_esperado, rung_arbitrado';
      // Los productos que quedaron fuera. Primero la lista pelada (barata); las dos vistas —factor y
      // costo de caja— se leen DESPUÉS y acotadas a esa lista: unidas de entrada, el planificador las
      // re-evaluaba por producto (19 s medidos en prod para 8 productos).
      const FZ0 = `SELECT pr.id AS product_id, pr.sku, pr.cost_with_tax AS cwt
                     FROM catalog.products pr
                    WHERE ${where}
                      AND NOT EXISTS (SELECT 1 FROM analytics.replenishment_plan rp
                                       WHERE rp.tenant_id = :t AND rp.product_id = pr.id AND ${VIVO})
                      ${agotados ? `AND EXISTS (SELECT 1 FROM analytics.sales_daily s WHERE s.tenant_id = :t AND s.product_id = pr.id
                                                   AND s.sale_date >= current_date - 365 AND s.units > 0)` : ''}`;
      // El costo de la caja, de Kepler (Costo Uni Mayor, misma fuente que el importer); el catálogo
      // por el factor, sólo si el SKU no tiene escalera — la misma caída que `import-replenishment-plan`.
      // La copia materializada del factor por producto (11,350 filas, EXCEPT contra la vista = 0 en los
      // dos sentidos, medido el 2026-10-30): la vista cuesta 2.5 s y no acota por producto.
      const pbfSrc = conFuera && (await trx.raw("SELECT to_regclass('analytics.mv_product_box_factor') AS a")).rows?.[0]?.a
        ? 'analytics.mv_product_box_factor' : 'analytics.v_product_box_factor';
      const rpSrc = (vbfTabla: string): string => !conFuera ? 'analytics.replenishment_plan' : `(
          WITH fz0 AS MATERIALIZED (${FZ0}),
          kb AS MATERIALIZED (SELECT product_id, max(box_factor) AS box_factor FROM ${pbfSrc}
                               WHERE tenant_id = :t AND product_id IN (SELECT product_id FROM fz0) GROUP BY product_id),
          lc AS MATERIALIZED (SELECT sku, max(box_cost) AS box_cost FROM analytics.v_supplier_cost_ladder
                               WHERE sku IN (SELECT sku FROM fz0) GROUP BY sku),
          fz AS MATERIALIZED (
            -- [PQ.200] El granel con la caja de Kepler, igual que el plan (import-replenishment-plan,
            -- GRANEL_CAJA_KEPLER): la caja es la de Kepler y suf = kg de la caja / caja.
            SELECT fz0.product_id,
                   CASE WHEN uov.sold_as = 'granel' AND uov.pieces_per_unit > 0 AND COALESCE(uov.box_factor, 1) <= 1 AND kb.box_factor > 1
                        THEN kb.box_factor ELSE GREATEST(COALESCE(uov.box_factor, kb.box_factor, 1), 1) END AS bf,
                   CASE WHEN uov.sold_as = 'granel' AND uov.pieces_per_unit > 0 AND COALESCE(uov.box_factor, 1) <= 1 AND kb.box_factor > 1
                        THEN uov.pieces_per_unit / kb.box_factor ELSE COALESCE(uov.pieces_per_unit, 1) END AS suf,
                   lc.box_cost, fz0.cwt
              FROM fz0
              LEFT JOIN kb ON kb.product_id = fz0.product_id
              LEFT JOIN lc ON lc.sku = fz0.sku
              LEFT JOIN commercial.product_unit_overrides uov ON uov.tenant_id = :t AND uov.product_id = fz0.product_id AND uov.deleted_at IS NULL)
          SELECT ${RP_COLS}, false AS fuera FROM analytics.replenishment_plan
           WHERE tenant_id = :t AND product_id NOT IN (SELECT product_id FROM fz)
             AND product_id IN (SELECT pr.id FROM catalog.products pr WHERE ${where})
             ${agotados ? 'AND false' /* el filtro deja sólo los de fuera: no se paga el plan entero */ : ''}
          UNION ALL
          -- \`[PQ.91]\`/\`[PQ.105]\` Donde la sucursal tiene ficha de Kepler y la demanda va en su
          -- unidad base, la caja de la demanda es la de la ficha, igual que el plan
          -- (import-replenishment-plan, FICHA_KEPLER). El override manual sólo queda donde no hay ficha.
          SELECT CAST(:t AS uuid), wz.warehouse_id, fz.product_id, fz.suf,
                 CASE WHEN ${FICHA_KEPLER_SQL} THEN GREATEST(db.box_factor, 1) ELSE fz.bf END,
                 GREATEST(COALESCE(db.box_factor, fz.bf), 1),
                 COALESCE(fz.box_cost, fz.cwt * CASE WHEN ${FICHA_KEPLER_SQL} THEN GREATEST(db.box_factor, 1) ELSE fz.bf END),
                 0, 0, 0, 0, 0, NULL, NULL, NULL, NULL, NULL, true
            FROM fz
           CROSS JOIN (SELECT warehouse_id FROM analytics.replenishment_plan WHERE tenant_id = :t
                        GROUP BY warehouse_id HAVING SUM(stock_pz) > 0) wz
            LEFT JOIN ${vbfTabla} db ON db.tenant_id = :t AND db.warehouse_id = wz.warehouse_id AND db.product_id = fz.product_id
        )`;
      const VIVO_O_FUERA = conFuera ? `(${VIVO} OR rp.fuera)` : VIVO;

      // Columnas = SUCURSAL (branch) o una sola GENERAL (red), a elección del usuario. Territorio = el
      // almacén MISMO (NO se colapsa a raíz — eso sobre-agrupaba todo a CEDIS en prod). Selección de
      // sucursales por warehouse_ids (una/varias); sin selección = todas las que sostienen inventario
      // (excluye rutas/vehículos/almacenes de conteo). Cero códigos hardcodeados; columnas dinámicas.
      const general = q.group === 'general';
      // `[ZN.3.3]` Antes se parseaba `warehouse_ids` acá a mano, sin pasar por el alcance.
      const whIds = await this.whIds(q);
      // `[VP.4]` PISTA DE PODA para la existencia viva de abajo. La rama de rutas de
      // `analytics.v_erp_stock_on_hand` recorre una foreign table de 149,462 filas para devolver
      // CERO cuando el alcance no tiene rutas — el planificador no puede empujarle el filtro
      // porque une por `w.code = 'RUTA-' || split_part(truck,...)`. Medido en prod el 2026-12-01:
      // **381 ms contra 39 ms** con esta pista, porque `source` es constante por rama del UNION y
      // con ella la rama entera se descarta. ⛔ Sólo se aplica cuando se SABE que el alcance no
      // incluye rutas: el plan tiene 11 almacenes `RUTA-` de 20, así que ponerla siempre perdería
      // la existencia de las camionetas. Sin selección explícita no se pone: el alcance es todo.
      const sinRutas = !!whIds?.length && !(await trx('commercial.warehouses')
        .where({ tenant_id: tenantId }).whereIn('id', whIds)
        .andWhere('code', 'like', 'RUTA-%').first());
      const PISTA_ODS = sinRutas ? " AND source <> 'runner'" : '';
      let whFilter = '';
      if (whIds) {
        if (!whIds.length) whFilter = ' AND false';
        else {
          const inList = whIds.map((_, i) => `:wh${i}`).join(',');
          whIds.forEach((w, i) => { binds[`wh${i}`] = w; });
          whFilter = ` AND rp.warehouse_id IN (${inList})`;
        }
      }
      // `[PQ.173]` Las camionetas de ruta NO son punto de compra: las surte su sucursal y su venta se
      // registra ahí (medido 2026-12-03: venta cero en los 11 almacenes `truck` del plan). Desde EX.9
      // (2026-12-01) traen existencia, y el filtro de «almacenes con existencia» las dejaba entrar al
      // desglose como renglones «sin venta · sin mínimo · pedir 0». Edgar: «quítalas del desglose».
      // En GENERAL sí entran: es el agregado de la red entera.
      if (!general) whFilter += ` AND rp.warehouse_id NOT IN (SELECT id FROM commercial.warehouses WHERE tenant_id = :t AND kind = 'truck')`;
      // Sin selección explícita: en modo POR SUCURSAL sólo almacenes que sostienen inventario
      // (evita columnas basura de rutas/vehículos sin stock). En modo GENERAL NO se filtra por
      // stock: es un único agregado de red y debe incluir TODA la venta, incluidas las camionetas
      // (kind='truck', autoventa) que venden con stock 0 — si no, la venta General queda corta.
      const stockJoin = (whIds || general) ? '' : `JOIN (
            SELECT warehouse_id FROM analytics.replenishment_plan WHERE tenant_id = :t GROUP BY warehouse_id HAVING SUM(stock_pz) > 0
          ) sw ON sw.warehouse_id = rp.warehouse_id`;
      const colExpr = general ? `'GENERAL'` : 'w.code';
      const SUF = 'COALESCE(max(b.suf),1)';
      // BF = unidades BASE de Kepler por caja. Es el divisor de la DEMANDA: `product_demand`
      // normaliza la venta de Wincaja a la unidad base (verificado: 159 de 166 multipack de MD-30
      // con razón ≈ f2 contra `analytics.sales_daily`), así que la venta ya viaja en base.
      const BF = 'COALESCE(max(b.bf),1)';
      // ADR-055 — DBF = unidades NATIVAS DE ESE ALMACÉN por caja. Es el divisor de todo lo que
      // sale de la EXISTENCIA (existencia, reorden, máximo), porque esas tres viven en la unidad
      // cruda del almacén: Kepler en su unidad base, Wincaja en su unidad de venta (el PAQUETE en
      // los multipack). Con un único factor por producto la existencia de MD-30/MD-32/00 salía
      // ~10× más chica y el motor pedía de más — $866,756 de sobre-pedido y $2.68M de inventario
      // que no se veía. Resuelto en `analytics.v_warehouse_box_factor` y materializado en el fact.
      const DBF = 'COALESCE(max(b.display_bf), max(b.bf), 1)';
      // `[PQ.44]` Lo que faltaría para el objetivo (D25 cobertura por almacén), ANTES de la regla del
      // reorden (D33). Una sola expresión para el pedido y para la marca de «frenado por el reorden»:
      // si fueran dos, podrían decir cosas distintas. `[PQ.169]` D49: sin multiplicar por el
      // cumplimiento del proveedor — la cantidad es la de la cobertura, nada más.
      const PED_CRUDO = `round(GREATEST(0, COALESCE(sum(b.daily_pieces * b.cov_dias),0) * COALESCE(max(b.season_ratio),1) / (${SUF} * ${BF}) - COALESCE(sum(b.stock_pz),0) / ${DBF} - (${transitoDescontado('sum(b.transit_eff_cajas)', 'sum(b.transit_cajas)')}))::numeric, 1)`;
      // U.2 — ¿el peldaño de este almacén está verificado? `sin_dato` cuenta como OK a propósito:
      // el detector sólo opina donde hay existencia y costo de compra; ausencia de veredicto no es
      // veredicto negativo (misma regla que `freshness.ts`: no poder MEDIR no se reporta como malo,
      // pero tampoco se castiga al 99% que nunca tuvo problema).
      const RUNG_OK = `max(b.rung_veredicto) IN ('ok', 'sin_dato', 'z_no_arbitrable')`;
      // RA-PRO.36.2 — filtros de PRODUCTO server-side (aplican sobre TODO el dataset, antes de paginar):
      // scope (con pedido) + tendencia IAD + sobrestock. Sin esto, los chips filtrarían solo la página cargada.
      const wbConds: string[] = [];
      if (q.scope === 'needed') wbConds.push('p.suma_pedido_cajas > 0');
      if (q.iad === 'accel') wbConds.push('da.iad >= 0.25');
      else if (q.iad === 'decel') wbConds.push('da.iad <= -0.25');
      if (q.only_overstock) wbConds.push('p.has_over');
      // [PQ.95] «Con freno»: donde aplica una regla que mueve el sugerido (fin de pico en alguna
      // sucursal) o donde hay una temporada confirmada. Es la UNIÓN a propósito: así el conteo por
      // etiqueta (abajo, en las ventanas) da lo mismo con el filtro puesto que sin él.
      if (q.freno) wbConds.push('(p.fin_pico_n > 0 OR tem.sku IS NOT NULL)');
      if (agotados) wbConds.push('p.fuera_calculo');
      const wbWhere = wbConds.length ? `WHERE ${wbConds.join(' AND ')}` : '';
      // `[RA-PERF.1]` La vista del factor de caja se lee de su COPIA MATERIALIZADA.
      //
      // El bloque de abajo ya midio que `vbf` hay que materializarla Y acotarla al universo de
      // la consulta -- y es cierto CUANDO HAY FILTRO. Medido en prod el 2026-10-06 SIN filtro,
      // que es como se exporta: el EXISTS sobre productos saca 4,664 de 248,402 filas, o sea el
      // 2%. Paga un hash join entero para no descartar casi nada, y ese CTE solo cuesta 15 s de
      // los 47 s que tarda la consulta (72 llamadas, 94 s la peor, contra el gate de 1 s).
      //
      // `analytics.mv_warehouse_box_factor` YA existe, se refresca sola (1,080 veces en 4 dias)
      // y tiene las 4 columnas que el CTE pide. Verificado contra prod ANTES de cambiar nada:
      //     v_warehouse_box_factor  248,402 filas   EXCEPT contra mv -> 0
      //     mv_warehouse_box_factor 248,402 filas   EXCEPT contra v  -> 0
      // y el mismo CTE con el mismo filtro: 4,721 ms contra 129 ms (36x).
      //
      // Se pregunta si EXISTE en vez de asumirlo: el codigo y el DDL viajan por caminos
      // distintos y llegan desordenados. Mismo patron que `existencia.service.ts` [EX-PERF.2],
      // que ya lo resolvio asi para esta misma vista.
      //
      // No se toca el filtro de productos: cuando SI hay proveedor o busqueda, sigue acotando.
      //
      // NO ES FRESCURA: que exista no dice que este al dia. Un materializado que dejo de
      // refrescarse sirve datos viejos sin un solo error; la edad la declara el latido.
      const vbfSrc = (await trx.raw(
        "SELECT to_regclass('analytics.mv_warehouse_box_factor') AS a",
      )).rows?.[0]?.a ? 'analytics.mv_warehouse_box_factor' : 'analytics.v_warehouse_box_factor';
      const vbfEsTabla = vbfSrc === 'analytics.mv_warehouse_box_factor';
      const inner = `
        -- ⛔ \`MATERIALIZED\` NO ES ADORNO: sin él esta pantalla devuelve 500. Medido en PROD el
        -- 2026-09-24, con **6 de 6 peticiones muertas exactas a los 120 s** de
        -- \`statement_timeout\` (proveedor FABRICAS SELECTAS, \`group=branch\`).
        --
        -- El plan lo dice:
        --     Nested Loop Left Join  (cost=33524..47302  rows=2)
        --           Join Filter: (lad.sku = (pr.sku)::text)     ← la igualdad, DEGRADADA a filtro
        --
        -- El planificador estima **2 filas** y la realidad son **732** (366× de error), así que
        -- elige un nested loop que re-evalúa \`v_supplier_cost_ladder\` por cada fila. El CTE se
        -- referencia UNA sola vez, y desde PG12 eso significa que se INLINEA: la estimación mala
        -- no se queda acá, contamina la agregación y el pivote de arriba.
        --
        -- \`MATERIALIZED\` corta la propagación: el CTE se computa una vez (2.5 s, 732 filas) y las
        -- capas de arriba reciben un conteo REAL. Mismo remedio que \`[PERF.1]\` aplicó a
        -- \`v_erp_unit_cost\` por el mismo cuadro (mig 20260923120000_v_erp_unit_cost_hash_join).
        --
        -- ⚠️ No cuesta empuje de predicados: TODOS los filtros (tenant, proveedor, almacenes,
        -- stock) ya viven DENTRO del CTE. No hay nada que empujar hacia adentro.
        -- ⛔ LAS DOS VISTAS SE MATERIALIZAN ANTES DE USARLAS. Sin esto la pantalla devuelve 500.
        --
        -- Medido en PROD el 2026-09-24 con EXPLAIN ANALYZE de la consulta REAL:
        --
        --     Rows Removed by Join Filter:  131,923,236          ← 131 MILLONES
        --     Hash Left Join  (rows=180,224  loops=732)          ← v_warehouse_box_factor
        --     Hash Right Join (rows=  9,633  loops=732)          ← v_supplier_cost_ladder
        --     Sort            (rows= 86,473  loops=732)
        --                                            total: 4 min 18 s
        --
        -- Las dos vistas se recalculaban UNA VEZ POR CADA FILA del CTE (732): 180,224 x 732 son
        -- exactamente los 131.9 M de filas que el Join Filter descarta. Cada una sola cuesta poco
        -- --1.0 s y 47 ms medidos-- pero pagarlas 732 veces es lo que revienta el timeout de 120 s.
        --
        -- ⚠️ MATERIALIZAR \`base\` NO ALCANZO, y el intento quedo escrito abajo a proposito: el
        -- nested loop no estaba ENTRE base y lo de arriba, estaba ADENTRO de base. Materializar el
        -- consumidor no arregla que el productor se re-ejecute; hay que materializar LA VISTA.
        --
        -- Se seleccionan SOLO las columnas que se usan (\`u1_label\`, \`base_label\`): materializar
        -- una vista ancha copia columnas que nadie lee.
        -- ⚠️ Y SE ACOTAN AL MISMO UNIVERSO QUE LA CONSULTA. Materializarlas enteras baja de
        -- 4m18s a 20 s, pero el nested loop SIGUE: CTE Scan on vbf con rows=180,224 y loops=732
        -- --ya no recalcula la vista, pero recorre 180 k filas 732 veces igual--. Con el mismo
        -- filtro de productos que usa el CTE base, vbf pasa de 180,224 filas a 4,864: las que de
        -- verdad se cruzan. Se materializa lo que se USA, no el catálogo entero.
        -- Medido: 20 s → 2.73 s, y el Join Filter de 131,923,236 filas baja a 3,559,716.
        -- ⚠️ SIN ACENTOS GRAVES EN ESTE COMENTARIO: va dentro de un template literal de JS y lo
        -- TERMINA. Es la séptima vez que este repo lo paga.
        --
        -- [PQ.10] lad ya no vive aca: sus rotulos solo se MUESTRAN, no deciden el pedido ni el
        -- orden, y se leen despues, para los renglones devueltos (ver rotulosDePagina). Y vbf, cuando su
        -- fuente es la copia materializada (una TABLA con indice unico), se une directo: el
        -- re-calculo por fila de arriba era de la VISTA. Medido 2026-11-04 sin filtro: el CTE
        -- copiaba 245,080 filas para cruzar 25,619.
        WITH ${erpReady ? `fre AS MATERIALIZED (${this.erpFillSubquery()}
        ), ` : ''}${vbfEsTabla ? '' : `vbf AS MATERIALIZED (
          SELECT v.tenant_id, v.warehouse_id, v.product_id, v.base_label
            FROM ${vbfSrc} v
           WHERE v.tenant_id = :t
             AND EXISTS (SELECT 1 FROM catalog.products pr WHERE pr.id = v.product_id AND ${where})
        ), `}base AS MATERIALIZED (
          SELECT pr.id AS product_id, pr.sku, pr.nombre, pr.supplier_id,
                 -- [PQ.78] El costo de caja es el que Kepler tiene HOY en la sucursal que recibe, para el
                 -- proveedor del producto: la pantalla Costos por Proveedor por Productos de ESA
                 -- sucursal, que es de donde la orden de compra toma su precio. Se lee del ODS en vivo
                 -- (llave exacta del indice: sucursal, proveedor, sku). El fact trae la MEDIANA de
                 -- las 9 sucursales y se rehace cada 15 min: un cambio guardado en una sola sucursal
                 -- no se veia nunca, y uno guardado en todas tardaba hasta 15 min. Donde la llave no
                 -- casa (rutas, Wincaja, o un proveedor distinto al de Kepler) queda el del fact.
                 -- Medido 2026-11-05: 33,444 de 34,023 renglones de sucursal casan, 0 duplicados.
                 COALESCE(kpp.c4, rp.caja_cost) AS caja_cost,
                 rp.suf, rp.bf, rp.display_bf, rp.daily_pieces,
                 -- [VP.4] La EXISTENCIA se lee del ODS en VIVO, igual que el costo de caja de
                 -- PQ.78 unas lineas arriba y por el mismo motivo: el fact se rehace cada 15 min,
                 -- asi que lo que esta pantalla mostraba era una FOTO de hasta un cuarto de hora.
                 -- Medido en prod el 2026-12-01 con la foto a 13 min: 312 celdas desviadas y 3,371
                 -- unidades en las 9 sucursales. El fact NO se toca (demanda, costos y
                 -- estacionalidad son caros y cambian lento): se reemplaza solo esta columna.
                 -- Donde el ODS no tiene fila queda el valor del fact -- misma caida que PQ.78 --
                 -- porque la vista aplica el corte de CEDIS y un COALESCE a cero dibujaria en
                 -- blanco lo que si existe. Medido: 1,100 renglones caen asi.
                 -- SIN ACENTOS GRAVES EN ESTE COMENTARIO: va dentro de un template literal de JS.
                 COALESCE(odsx.u, rp.stock_pz) AS stock_pz, rp.transit_cajas,
                 -- [RA.TR] Las dos columnas viajan CRUDAS hasta donde la politica decide (abajo,
                 -- en la columna ped). El COALESCE que vivia aca duplicaba la caida que ahora hace
                 -- transitoDescontado, y era un sexto lugar donde la regla podia divergir.
                 -- SIN ACENTOS GRAVES EN ESTE COMENTARIO: va dentro de un template literal de JS.
                 rp.transit_eff_cajas, rp.revenue30,
                 -- RA — política de reorden por (producto, almacén). reorder_point/max_stock en PIEZAS
                 -- (misma unidad que stock_pz → se dividen por BF para cajas, como la columna Exist).
                 -- ⚠️ SIN BACKTICKS EN ESTE COMENTARIO: va dentro de un template literal de JS.
                 -- reorder_point/max_stock salen de inventory_health.on_hand, que lee la vista de
                 -- existencia SIN convertir → están en la unidad NATIVA del almacén, igual que
                 -- stock_pz. Por eso se dividen por DBF, no por BF (antes se sumaban piezas de
                 -- Kepler con paquetes de Wincaja y se dividía todo por un factor de piezas).
                 rop.reorder_point AS rop_reorder, rop.max_stock AS rop_max, rop.xyz_class AS rop_xyz,
                 rp.season_ratio, rp.season_src,
                 -- U.2 — VEREDICTO DEL PELDAÑO por (producto, almacén). Cuando el divisor no
                 -- cuadra con lo que se pagó, la conversion a cajas de ESTE almacen no es
                 -- confiable: ni la cantidad ni su valuado. Se DECLARA, no se dibuja.
                 -- Ver analytics.v_unit_rung_audit (mig 20260903150000) y UNIDADES_DE_MEDIDA 8quater.
                 -- Se lee del FACT, no de la vista: la vista es la fuente auditable pero cuesta
                 -- 8-25 s (deriva escalera de costo + factor por almacén + existencia Wincaja), y
                 -- esto se evalúa por CELDA sobre todo el catálogo. El nocturno la paga una vez
                 -- y baja el veredicto a replenishment_plan (mig 20260903170000). Ver rungMedible().
                 COALESCE(rp.rung_veredicto, 'sin_dato') AS rung_veredicto,
                 -- La razón se DERIVA de los dos divisores, no se guarda repetida: cuánto se
                 -- desvía el que usamos del que implica el costo pagado.
                 CASE WHEN rp.rung_bf_esperado > 0
                      THEN GREATEST(COALESCE(rp.display_bf, rp.bf, 1), 1) / rp.rung_bf_esperado END AS rung_razon,
                 rp.rung_arbitrado                   AS rung_valor_arbitrado,
                 -- Rótulo de la unidad NATIVA del almacén: del resolvedor canónico por almacén
                 -- (v_warehouse_box_factor, 545 ms), que es el que fija el divisor.
                 vbf.base_label                      AS rung_base_label,
                 -- [RA-DYN.U7] Cumplimiento del proveedor (cadena Kepler). NULL = sin medicion
                 -- suficiente; NO es 1.0 ni 0: la ausencia se declara y el pedido no se mueve.
                 -- SIN ACENTOS GRAVES EN ESTE COMENTARIO: va dentro de un template literal de JS.
                 ${erpReady ? 'fre.fr' : 'NULL::numeric'} AS fill_erp,
                 -- [PQ.44] D26: por donde llega de verdad este proveedor a este almacen (compra o
                 -- traspaso). NULL = sin canal medido. Unico por (almacen, proveedor): no multiplica.
                 rcw.via AS canal_via,
                 ${COV_ROW} AS cov_dias,
                 ${colExpr} AS col_code, ${conFuera ? 'rp.fuera' : 'false'} AS fuera,
                 -- [PQ.162] La compra se paga CON impuestos (Edgar, 2026-11-27). La tasa es la de la
                 -- ficha de Kepler de ESE almacen (kdii.c18 IVA, c19 IEPS, en negativo): la misma que el
                 -- sink copia al renglon de la OC [PQ.21]. Formula de Kepler: total = importe x (1 +
                 -- IVA/100 + IEPS/100), medida contra c16 en 3,381 de 3,381 OC sin descuento de
                 -- encabezado (ago-nov 2026). Los almacenes RUTA no existen en Kepler: toman la de
                 -- CEDIS, que es la misma en las 9 sucursales salvo 1 SKU. NULL = sin ficha: se declara.
                 abs(COALESCE(kii.c18, k00.c18)) + abs(COALESCE(kii.c19, k00.c19)) AS imp
            FROM catalog.products pr
            JOIN ${rpSrc(vbfSrc)} rp ON rp.tenant_id = pr.tenant_id AND rp.product_id = pr.id
            JOIN commercial.warehouses w ON w.tenant_id = :t AND w.id = rp.warehouse_id
            LEFT JOIN catalog.suppliers spk ON spk.tenant_id = pr.tenant_id AND spk.id = pr.supplier_id
            LEFT JOIN kepler_ods.kdpv_prov_prod kpp
                   ON kpp.sucursal = w.code AND kpp.c1 = spk.code AND kpp.c2 = pr.sku AND kpp.c4 > 0
            -- [VP.4] La existencia VIVA del ODS. Se une por CODIGO de almacen, no por id: es la
            -- forma que el planificador puede podar (misma llave que kpp de arriba). El GROUP BY
            -- es necesario porque la vista trae una fila por FUENTE (kepler y runner), y sin el
            -- un almacen con las dos duplicaria el renglon. Medido en prod el 2026-12-01 sobre las
            -- 9 sucursales: 267 ms con la pista de poda, 679 ms sin ella.
            LEFT JOIN (SELECT warehouse_code, product_id, sum(qty_stock_units) AS u
                         FROM analytics.v_erp_stock_on_hand
                        WHERE true ${PISTA_ODS} GROUP BY warehouse_code, product_id) odsx
                   ON odsx.warehouse_code = w.code AND odsx.product_id = pr.id
            LEFT JOIN kepler_ods.kdii kii ON kii.sucursal = w.code AND kii.c1 = pr.sku
            LEFT JOIN kepler_ods.kdii k00 ON k00.sucursal = '00' AND k00.c1 = pr.sku
            LEFT JOIN commercial.reorder_policy rop ON rop.tenant_id = pr.tenant_id AND rop.product_id = pr.id AND rop.warehouse_id = rp.warehouse_id
            LEFT JOIN commercial.replenishment_channel rcw ON rcw.tenant_id = pr.tenant_id AND rcw.warehouse_id = rp.warehouse_id AND rcw.supplier_id = pr.supplier_id
            -- [RA-DYN.U7] fre es un CTE MATERIALIZED, no una subconsulta en linea, por la misma
            -- razon que lad y vbf de arriba: en esta consulta el planificador ya eligio dos veces
            -- un nested loop que re-evaluaba la relacion una vez por fila (131.9 M de filas
            -- descartadas, 4 min 18 s). Materializado se evalua UNA vez: 40 ms medidos en prod.
            -- SIN ACENTOS GRAVES EN ESTE COMENTARIO: va dentro de un template literal de JS.
            ${erpReady ? 'LEFT JOIN fre ON fre.supplier_id = pr.supplier_id' : ''}
            LEFT JOIN ${vbfEsTabla ? `${vbfSrc} vbf` : 'vbf'}
                   ON vbf.tenant_id = rp.tenant_id AND vbf.warehouse_id = rp.warehouse_id
                  AND vbf.product_id = rp.product_id
            ${stockJoin}
           WHERE ${where}${whFilter}
             AND ${VIVO_O_FUERA}
        ),
        per AS (
          SELECT b.product_id, b.sku, b.nombre, b.supplier_id, b.col_code,
                 ${BF} AS bf, round(COALESCE(max(b.caja_cost),0)::numeric, 2) AS caja_cost,
                 round((COALESCE(sum(b.daily_pieces),0) * 30 / (${SUF} * ${BF}))::numeric, 1) AS vta,
                 round((COALESCE(sum(b.stock_pz),0) / ${DBF})::numeric, 1) AS exis,
                 -- RA-PRO.41 — la demanda del horizonte lleva la estación (razón desestacionalizada).
                 -- U.2 — ⚠️ EL PEDIDO ES LO QUE SE GASTA. Resta la existencia convertida con DBF;
                 -- si el costo contradice ese divisor, la resta es entre magnitudes de peldaños
                 -- distintos y el sugerido sale mal EN LA DIRECCIÓN CARA: con el divisor 9× de más
                 -- (99089 en MD-30) la existencia se lee 1.3 cajas donde hay 12, el máximo es 10.3
                 -- y pide 6.9 cajas que ya están en el piso — $2,308 en un solo renglón.
                 -- Se retiene igual que el valuado: NULL, no un número.
                 -- [RA-DYN.U7] Y al final se corrige por CUMPLIMIENTO: si el proveedor surte el
                 -- 86%, pedirle lo que falta entrega el 86% de lo que falta. El factor es 1 / fill,
                 -- topado en fill_max_inflate (1.30), y vale 1.0 exacto para todo proveedor sin
                 -- medicion suficiente -- o sea que el 100% de los renglones sin fill rate publican
                 -- el MISMO numero que antes de esta linea.
                 -- SIN ACENTOS GRAVES EN ESTE COMENTARIO: va dentro de un template literal de JS.
                 -- [PQ.44] D33: se pide al llegar al punto de reorden, como la mesa (segunReorden).
                 -- Arriba del reorden la celda sale 0 aunque falte para el objetivo.
                 CASE WHEN ${RUNG_OK} THEN
                   ${segunReorden('COALESCE(sum(b.stock_pz),0)', 'sum(b.rop_reorder)', PED_CRUDO)}
                 END AS ped,
                 -- [PQ.44] D33: el reorden freno una cantidad que SI faltaba. Viaja para que la
                 -- pantalla diga por que sale 0 SOLO ahi, y no en la mitad de las celdas (medido:
                 -- 12,579 de 25,241 estan arriba del reorden; a 375 les falta para el objetivo).
                 ${frenadoPorReorden('COALESCE(sum(b.stock_pz),0)', 'sum(b.rop_reorder)', PED_CRUDO)} AS sobre_reorden,
                 -- [PQ.44] D26: la celda que llega por traspaso no se infla; viaja para que la
                 -- pantalla no diga que se multiplico.
                 ${TRASPASO} AS traspaso,
                 -- El fill rate viaja al front para que el inflado se VEA. Un pedido que crecio 4.8%
                 -- sin decir por que es justo lo que este repo no publica.
                 round(max(b.fill_erp)::numeric, 3) AS fill_erp,
                 -- Reorden/máximo YA EN CAJAS de este almacén, y el valuado de su existencia. Se
                 -- convierten ACÁ (por almacén, cada uno con SU factor) y no en el CTE prod: sumar
                 -- las unidades crudas de varios almacenes y dividir después mezcla las unidades.
                 round((COALESCE(sum(b.rop_reorder),0) / ${DBF})::numeric, 1) AS reorder_cjs,
                 round((COALESCE(sum(b.rop_max),0) / ${DBF})::numeric, 1) AS max_cjs,
                 -- [RA-PRO.65] El maximo de la CELDA sin COALESCE: NULL = este almacen no tiene
                 -- politica de reorden (Zamora Centro con el 83185, medido 2026-10-01). Un 0 se
                 -- leeria "maximo cero", que es otra afirmacion. jsonb_strip_nulls lo quita del
                 -- payload y el front lo declara "sin minimo".
                 round((sum(b.rop_max) / ${DBF})::numeric, 1)    AS max_cjs_cell,
                 round((sum(b.rop_reorder) / ${DBF})::numeric, 1) AS reorder_cjs_cell,
                 -- U.2 — el valuado SÓLO se publica si el peldaño de este almacén está verificado.
                 -- Si no, va NULL: sumar un valuado que el dinero contradice lo esconde. Lo que el
                 -- árbitro sí puede afirmar viaja aparte, en rung_arbitrado.
                 CASE WHEN ${RUNG_OK}
                      THEN round((COALESCE(sum(b.stock_pz),0) / ${DBF} * COALESCE(max(b.caja_cost),0) * (1 + COALESCE(max(b.imp), 0) / 100.0))::numeric, 2)
                 END                                                          AS valor_exis_col,   -- [PQ.164] con impuestos
                 -- RA-PRO.49 — la VENTA 30d valuada AL MISMO costo de caja que la existencia. Es el
                 -- denominador de los dias de inventario, y tiene que estar al costo: valor_venta
                 -- (revenue30) esta a PRECIO, y dividir inventario-al-costo entre venta-a-precio
                 -- mete el margen en el cociente y devuelve los dias cortos por ese margen (Fase MR
                 -- lo mide en ~11-13 pp). Con el mismo caja_cost arriba y abajo, el margen se cancela
                 -- y la unidad tambien: es un cociente de dinero, el arbitro del ADR-059.
                 -- Gateado por el MISMO RUNG_OK que el numerador a proposito: si se dejara pasar la
                 -- venta de una celda cuya existencia no se suma, el cociente mezclaria poblaciones
                 -- y los dias saldrian de menos. Numerador y denominador cubren las mismas celdas.
                 -- SIN BACKTICKS EN ESTE COMENTARIO: va dentro de un template literal de JS.
                 CASE WHEN ${RUNG_OK}
                      THEN round((COALESCE(sum(b.daily_pieces),0) * 30 / (${SUF} * ${BF}) * COALESCE(max(b.caja_cost),0) * (1 + COALESCE(max(b.imp), 0) / 100.0))::numeric, 2)
                 END                                                          AS valor_vta_col,   -- [PQ.164] mismo factor arriba y abajo: los dias no cambian
                 max(b.rung_veredicto)                                        AS rung_veredicto,
                 round(max(b.rung_razon)::numeric, 3)                         AS rung_razon,
                 round((max(b.rung_valor_arbitrado) * (1 + COALESCE(max(b.imp), 0) / 100.0))::numeric, 2)    AS rung_arbitrado,   -- [PQ.164]
                 max(b.rung_base_label)                                       AS rung_base_label,
                 -- La CANTIDAD suelta, que sí es verdad aunque su conversión a cajas no lo sea:
                 -- el comprador necesita saber que hay 2,679 KG ahí, no un blanco.
                 round(COALESCE(sum(b.stock_pz),0)::numeric, 0)               AS exis_nativa,
                 -- tran es el CRUDO a propósito: es lo que ve el comprador y lo que tiene que
                 -- cuadrar con los folios del diálogo "En camino". Descontar usa el pesado (arriba).
                 round(COALESCE(sum(b.transit_cajas),0)::numeric, 1) AS tran,
                 COALESCE(sum(b.revenue30),0) AS rev, COALESCE(sum(b.stock_pz),0) AS stock_pz,
                 max(b.rop_xyz) AS xyz,
                 max(b.season_ratio) AS season_ratio, max(b.season_src) AS season_src,
                 -- [PQ.95] El freno de fin de pico de ESTA celda (AB.17): la razon con la que el motor
                 -- bajo la venta de 30 dias a la venta normal. NULL = aqui no freno. Viaja aparte de
                 -- season_src porque el max() de arriba lo tapa: sku gana a fin_pico por orden de texto,
                 -- y el freno BAJA la razon, asi que el max tampoco la ve.
                 -- SIN ACENTOS GRAVES EN ESTE COMENTARIO: va dentro de un template literal de JS.
                 min(b.season_ratio) FILTER (WHERE b.season_src = 'fin_pico') AS fp_ratio,
                 bool_or(b.fuera) AS fuera,
                 -- [PQ.162] max: en GENERAL la columna junta almacenes; la tasa es la misma salvo 1 SKU
                 -- y el max no se queda corto (lo que se cuida es no pedir de mas).
                 max(b.imp) AS imp
            FROM base b
           GROUP BY b.product_id, b.sku, b.nombre, b.supplier_id, b.col_code
        ),
        prod AS (
          SELECT product_id, sku, nombre, supplier_id,
                 max(bf) AS uxc, round(max(caja_cost)::numeric, 2) AS caja_cost,
                 -- U.2 — cada celda declara su propio veredicto de peldaño. SIN BACKTICKS ACÁ: va
                 -- dentro de un template literal de JS. La clave rung sólo viaja cuando NO es
                 -- confiable, para no engordar el payload del 94% sano; el front la lee como "esta
                 -- celda no se puede convertir a cajas" y muestra la cantidad suelta con su rótulo.
                 -- RA-PRO.47 — 'cc' = costo de caja DE ESE ALMACEN. Viaja porque el desglose por
                 -- sucursal valua renglon por renglon: con el costo de producto (max sobre los
                 -- almacenes) el valor de la sucursal barata sale inflado, y la suma no cuadra
                 -- contra pedido_valor, que el backend ya calcula celda por celda.
                 jsonb_object_agg(col_code, jsonb_strip_nulls(jsonb_build_object(
                   'vta', vta, 'exis', exis, 'ped', ped, 'tran', tran, 'cc', caja_cost, 'imp', imp,
                   'mx', max_cjs_cell, 'rop', reorder_cjs_cell,
                   'trf', CASE WHEN traspaso THEN true END,
                   'sr', CASE WHEN sobre_reorden THEN true END,
                   -- En GENERAL la columna suma la venta de todas y fp seria el minimo de una sola:
                   -- la cifra de la sucursal saldria mezclada. Ahi no viaja.
                   'fp', ${general ? 'NULL' : 'round(fp_ratio::numeric, 3)'},
                   'rung', CASE WHEN rung_veredicto IN ('x1_inflada','x2_deflactada') THEN rung_veredicto END,
                   'nat',  CASE WHEN rung_veredicto IN ('x1_inflada','x2_deflactada') THEN exis_nativa END,
                   'natu', CASE WHEN rung_veredicto IN ('x1_inflada','x2_deflactada') THEN rung_base_label END
                 ))) AS cells,
                 round(sum(tran)::numeric, 1) AS transito_cajas,   -- RA-PRO.44: explica el "Pedido 0"
                 -- Reorden/Máximo de RED en cajas = Σ de las cajas ya convertidas por almacén.
                 round(sum(reorder_cjs)::numeric, 1) AS reorder_cajas,
                 round(sum(max_cjs)::numeric, 1) AS max_cajas,
                 max(xyz) AS xyz_class,
                 -- [RA-DYN.U7] El cumplimiento es del PROVEEDOR, asi que es identico en todas las
                 -- columnas del renglon; max() lo sube sin mezclar nada.
                 -- SIN ACENTOS GRAVES EN ESTE COMENTARIO: va dentro de un template literal de JS.
                 max(fill_erp) AS fill_rate,
                 -- [PQ.95] La ESTACIONALIDAD del producto (la columna Est.) sale sólo de las columnas SIN
                 -- freno. Antes el max() mezclaba las dos cosas: con la temporalidad de la categoria
                 -- (cat < fin_pico por orden de texto) bastaba UNA sucursal frenada para que el renglon
                 -- dijera fin_pico con la razon de la categoria, y la pantalla lo leia como el freno.
                 -- Todas frenadas = NULL: el freno lo dice la etiqueta del renglon, no esta columna.
                 round(max(season_ratio) FILTER (WHERE fp_ratio IS NULL)::numeric, 3) AS season_ratio,
                 max(season_src) FILTER (WHERE fp_ratio IS NULL) AS season_src,
                 -- [PQ.95] En cuantas columnas freno el fin de pico. La etiqueta del renglon dice EN
                 -- CUALES (616 de 821 productos frenan en una sola sucursal, medido 2026-11-25).
                 -- En la vista GENERAL (una sola columna de red) no se puede decir en cuales: NULL.
                 ${general ? 'NULL::int' : 'count(*) FILTER (WHERE fp_ratio IS NOT NULL)::int'} AS fin_pico_n,
                 -- U.2 — sum() ignora los NULL: el pedido de red suma SOLO los almacenes cuyo
                 -- peldaño está verificado. almacenes_sin_pedido dice cuántos quedaron fuera,
                 -- para que un total más chico no se lea como "no hace falta comprar".
                 -- ⚠️ SIN BACKTICKS ACÁ: este comentario va dentro de un template literal de JS.
                 round(sum(ped)::numeric, 1) AS suma_pedido_cajas,
                 round(sum(ped * caja_cost)::numeric, 2) AS pedido_valor,
                 -- [PQ.162] Lo que se va a PAGAR: el mismo pedido con IVA e IEPS de cada celda. Una
                 -- celda sin tasa entra sin impuesto y se CUENTA en pedido_sin_tasa: no se esconde.
                 round(sum(ped * caja_cost * (1 + COALESCE(imp, 0) / 100.0))::numeric, 2) AS pedido_valor_ci,
                 count(*) FILTER (WHERE imp IS NULL AND ped > 0)::int AS pedido_sin_tasa,
                 max(imp) AS imp,
                 count(*) FILTER (WHERE ped IS NULL)::int AS almacenes_sin_pedido,
                 round(sum(rev)::numeric, 2) AS valor_venta,
                 -- U.2 — el valuado publicado es Σ de los almacenes VERIFICADOS. Los marcados no se
                 -- suman ni se dibujan como cero: se declaran en las 3 columnas de abajo, que el
                 -- front usa para el banner ("N almacenes sin valuar") y el KPI aparte.
                 round(sum(valor_exis_col)::numeric, 2)                                  AS valor_exis,
                 -- RA-PRO.49 — Sigma de la venta 30d al costo, sobre las MISMAS celdas verificadas.
                 round(sum(valor_vta_col)::numeric, 2)                                   AS valor_vta_costo,
                 count(*) FILTER (WHERE rung_veredicto IN ('x1_inflada','x2_deflactada'))::int AS almacenes_sin_valuar,
                 round(sum(rung_arbitrado) FILTER (WHERE rung_veredicto IN ('x1_inflada','x2_deflactada'))::numeric, 2) AS valor_exis_arbitrado,
                 max(rung_veredicto) FILTER (WHERE rung_veredicto IN ('x1_inflada','x2_deflactada')) AS rung_peor,
                 bool_or(exis > 0 AND (vta <= 0 OR exis * 30.0 / NULLIF(vta, 0) > 90)) AS has_over,
                 bool_or(fuera) AS fuera_calculo
            FROM per
           GROUP BY product_id, sku, nombre, supplier_id
        )
        SELECT p.*, sup.name AS supplier_name,
               -- \`[RA-DYN.U3]\` El piso de la orden. El join a proveedores ya estaba acá por el
               -- nombre: estas dos columnas no agregan ninguna relación nueva.
               -- Viajan CRUDAS a propósito: un mínimo se cumple con la canasta entera del
               -- proveedor, no con un renglón, así que resolverlo por fila daría un número que no
               -- significa nada. Lo agrupa la pantalla, que es quien sabe qué hay seleccionado.
               sup.min_order_boxes, sup.min_order_amount,
               da.iad, da.band AS iad_band, da.status AS iad_status,
               da.z_short AS iad_z_short, da.z_seasonal AS iad_z_seasonal, da.has_seasonal AS iad_has_seasonal,
               CASE WHEN p.fuera_calculo THEN (SELECT max(z.sale_date)::text FROM (SELECT s.sale_date, s.units FROM analytics.sales_daily s
                                               WHERE s.tenant_id = :t AND s.product_id = p.product_id OFFSET 0) z WHERE z.units > 0) END AS ultima_venta,
               -- [PQ.95] La temporada CONFIRMADA del producto (Compras > Temporadas, una sola puerta de
               -- escritura), tal como la publica la vista: en venta, pasado el corte, en remate o por
               -- iniciar. Un solo objeto y NULL para el resto: 104 de los renglones la traen hoy y
               -- ocho columnas sueltas en nulo engordarian cada pagina sin decir nada.
               -- Las fechas viajan como TEXTO: un date de node-pg llega como medianoche local.
               CASE WHEN tem.sku IS NOT NULL THEN jsonb_build_object(
                 'nombre', tem.season_name, 'estado', tem.state,
                 'reposicion', tem.replenishment, 'repone', tem.replenish_allowed,
                 'desde', tem.venta_desde, 'hasta', tem.venta_hasta,
                 'corte', tem.corte, 'remate', tem.remate_desde) END AS temporada
          FROM prod p
          LEFT JOIN catalog.suppliers sup ON sup.tenant_id = :t AND sup.id = p.supplier_id
          LEFT JOIN analytics.demand_acceleration da ON da.tenant_id = :t AND da.product_id = p.product_id
          -- [PQ.95] Una temporada por producto: la que manda. Primero la que esta EN VENTA (es la que
          -- vive hoy: el remate de otra temporada no le puede decir no lo pidas en plena venta), luego
          -- pasado el corte, luego en remate, luego por iniciar; a empate, la que empieza antes.
          -- Se resuelve UNA vez y se une por la clave: nunca por renglon.
          LEFT JOIN (
            SELECT DISTINCT ON (vs.sku) vs.sku, vs.season_name, vs.state, vs.replenishment, vs.replenish_allowed,
                   to_char(vs.sale_from, 'YYYY-MM-DD') AS venta_desde,
                   to_char(vs.sale_to, 'YYYY-MM-DD') AS venta_hasta,
                   to_char(COALESCE(vs.cutoff, vs.sale_to), 'YYYY-MM-DD') AS corte,
                   to_char(COALESCE(vs.clearance_from, vs.sale_to + 1), 'YYYY-MM-DD') AS remate_desde
              FROM catalog.v_product_season_status vs
             WHERE vs.tenant_id = :t
             ORDER BY vs.sku,
                      CASE vs.state WHEN 'en_venta' THEN 0 WHEN 'pasado_el_corte' THEN 1 WHEN 'en_remate' THEN 2 ELSE 3 END,
                      vs.sale_from, vs.season_key
          ) tem ON tem.sku = p.sku
         ${wbWhere}`;

      // `[RA-PERF.4]` LOS TOTALES VIAJAN EN LA MISMA PASADA, en ventanas `OVER ()`.
      //
      // Hasta acá la pantalla pagaba el MISMO arbol de CTEs DOS veces: una para la pagina y otra
      // para el `SELECT SUM(...) FROM (inner)`. No es una sospecha: el commit de la copia
      // materializada (`257244bc`, el bloque de arriba) lo dejo escrito como pendiente, y
      // pg_stat_statements lo confirma — las dos consultas aparecen con el mismo numero de
      // llamadas (79 y 78) y practicamente el mismo promedio (49.3 s y 48.1 s).
      //
      // ⚠️ Ese bloque se rotulo `[RA-PERF.1]` y ese codigo YA estaba ocupado en el tracker por el
      // reparto de transito por ventana de `import-replenishment-plan.js`. Se deja la referencia
      // por HASH para que no haya que adivinar a cual de los dos apunta.
      //
      // Medido contra prod el 2026-10-06, YA con esa copia materializada puesta:
      //     sin filtro      pagina 2,091 ms + totales 1,337 ms = 3,428 ms   ->  2,070 ms   (-40%)
      //     con proveedor   pagina 1,100 ms + totales   812 ms = 1,912 ms   ->  1,074 ms   (-44%)
      // y verificado despues contra la forma final, en los tres escenarios que la pantalla usa
      // (sin filtro, con proveedor, y con el chip "Solo con pedido" que activa `wbWhere`): los
      // OCHO totales identicos y las mismas filas en el mismo orden.
      //
      // ⚠️ Una ventana `OVER ()` se evalua ANTES del LIMIT, asi que cuenta y suma TODO el universo
      // filtrado, no la pagina. Pero viaja PEGADA a las filas: si la pagina sale vacia no hay
      // donde leerla, y por eso abajo queda el camino viejo como respaldo para ese unico caso
      // (offset mas alla del final). Un total que desaparece cuando no hay filas se leeria como
      // "no hay nada", que es otra afirmacion.
      //
      // NO SE INVENTA EL PATRON: `transferPlan` y `overstockList`, en este mismo archivo, ya
      // publican su `_total` / `_total_valor` exactamente asi.
      const TOT_COLS = ['_c', '_total_pedido', '_total_pedido_ci', '_pedido_sin_tasa', '_total_venta', '_total_exis', '_total_venta_costo',
        '_exis_sin_valuar_skus', '_exis_sin_valuar_celdas', '_exis_sin_valuar_arbitrado',
        '_freno_fin_pico', '_freno_temporada'] as const;
      const win = `, count(*) OVER ()::int AS _c,
               round(SUM(pedido_valor) OVER ()::numeric, 2)                              AS _total_pedido,
               round(SUM(pedido_valor_ci) OVER ()::numeric, 2)                           AS _total_pedido_ci,
               (COALESCE(SUM(pedido_sin_tasa) OVER (), 0))::int                          AS _pedido_sin_tasa,
               round(SUM(valor_venta) OVER ()::numeric, 2)                               AS _total_venta,
               round(SUM(valor_exis) OVER ()::numeric, 2)                                AS _total_exis,
               round(SUM(valor_vta_costo) OVER ()::numeric, 2)                           AS _total_venta_costo,
               (COUNT(*) FILTER (WHERE almacenes_sin_valuar > 0) OVER ())::int           AS _exis_sin_valuar_skus,
               (COALESCE(SUM(almacenes_sin_valuar) OVER (), 0))::int                     AS _exis_sin_valuar_celdas,
               round(COALESCE(SUM(valor_exis_arbitrado) OVER (), 0)::numeric, 2)         AS _exis_sin_valuar_arbitrado,
               (COUNT(*) FILTER (WHERE p.fin_pico_n > 0) OVER ())::int                   AS _freno_fin_pico,
               (COUNT(*) FILTER (WHERE tem.sku IS NOT NULL) OVER ())::int                AS _freno_temporada`;
      const innerWin = inner.replace('\n          FROM prod p\n', `${win}\n          FROM prod p\n`);
      if (innerWin === inner) throw new Error('[RA-PERF.4] no se pudo inyectar el bloque de totales en la consulta del workbook');
      // [PQ.37] Los agotados no tienen venta de 30 d que ordene: van por la venta más reciente.
      const sqlFilas = `${innerWin} ORDER BY ${agotados ? 'ultima_venta DESC NULLS LAST, ' : ''}valor_venta DESC NULLS LAST, sku LIMIT ${pageSize} OFFSET ${offset}`;
      // `[RA-UX.11b]` Lo PESADO —filas, totales y sucursales— va al caché; lo que cambia al armar
      // (las señales: «ya requisado», margen, venta perdida) y la frescura se calculan SIEMPRE.
      // La llave es la SQL exacta + sus parámetros: incluye filtros, cobertura, configuración y el
      // ALCANCE de sucursales de quien pregunta (`whFilter`), así que nadie recibe el universo de
      // otro. Se guarda como TEXTO JSON: un acierto y un fallo devuelven la misma forma, y nadie
      // puede mutar una copia compartida (abajo se le pegan las señales a cada renglón).
      // Sin caché: la exportación (otra forma, se pide poco) y las páginas grandes (la casilla de
      // «todo», hasta 1,000 renglones por llamada).
      const pesado = async (): Promise<string> => {
        const filas = (await trx.raw(sqlFilas, binds)).rows as Array<Record<string, unknown>>;
        // U.2 — el total del inventario declara su propio hueco: `total_exis` es Σ de lo VERIFICADO, y
        // `exis_sin_valuar_*` dice cuántos SKUs y cuánto valor (según el árbitro) quedaron fuera. Sin
        // esto el total bajaría en silencio y se leería como "hay menos inventario", que es otra
        // mentira distinta de la que estamos quitando.
        //
        // `[RA-PERF.4]` Los totales ya vienen pegados a las filas (ventanas `OVER ()` de arriba), asi
        // que acá sólo se leen. El `SELECT SUM(...) FROM (inner)` queda SÓLO como respaldo del único
        // caso en que no hay dónde leerlos: página vacía con universo no vacío (offset más allá del
        // final). Si la página está vacía porque el filtro no casa con nada, el respaldo devuelve los
        // ceros correctos y `total` sale 0, que es lo mismo que publicaba antes.
        const w0 = filas[0];
        const totales = w0
          ? {
              c: w0._c, total_pedido: w0._total_pedido, total_venta: w0._total_venta,
              total_pedido_ci: w0._total_pedido_ci, pedido_sin_tasa: w0._pedido_sin_tasa,
              total_exis: w0._total_exis, total_venta_costo: w0._total_venta_costo,
              exis_sin_valuar_skus: w0._exis_sin_valuar_skus,
              exis_sin_valuar_celdas: w0._exis_sin_valuar_celdas,
              exis_sin_valuar_arbitrado: w0._exis_sin_valuar_arbitrado,
              freno_fin_pico: w0._freno_fin_pico, freno_temporada: w0._freno_temporada,
            }
          : (await trx.raw(`SELECT count(*)::int c,
          round(SUM(pedido_valor)::numeric,2) total_pedido,
          round(SUM(pedido_valor_ci)::numeric,2) total_pedido_ci,
          COALESCE(SUM(pedido_sin_tasa), 0)::int pedido_sin_tasa,
          round(SUM(valor_venta)::numeric,2)  total_venta,
          round(SUM(valor_exis)::numeric,2)   total_exis,
          round(SUM(valor_vta_costo)::numeric,2) total_venta_costo,
          COUNT(*) FILTER (WHERE almacenes_sin_valuar > 0)::int          exis_sin_valuar_skus,
          COALESCE(SUM(almacenes_sin_valuar), 0)::int                    exis_sin_valuar_celdas,
          round(COALESCE(SUM(valor_exis_arbitrado), 0)::numeric, 2)      exis_sin_valuar_arbitrado,
          COUNT(*) FILTER (WHERE fin_pico_n > 0)::int                    freno_fin_pico,
          COUNT(*) FILTER (WHERE temporada IS NOT NULL)::int             freno_temporada
        FROM (${inner}) z`, binds)).rows[0];
        // Los ocho acarreos salen del payload: son del CONJUNTO, no de la fila, y repetirlos en cada
        // renglón engordaría el export (hasta 100,000 filas) sin decir nada nuevo.
        for (const r of filas) for (const k of TOT_COLS) delete r[k];
        await this.rotulosDePagina(trx, tenantId, filas);
        // Columnas presentes → dinámicas. General = 1 columna; por sucursal = 1 almacén por columna.
        const sucursales = general
          ? [{ code: 'GENERAL', name: 'General (red)' }]
          : (await trx.raw(conFuera
            // [PQ.37] Los de fuera entran en cero a los almacenes con existencia: esas columnas se
            // suman sólo si hay alguno, sin volver a armar la unión entera (3 s medidos).
            ? `
            SELECT w.code, max(w.name) AS name
              FROM (${agotados ? '' : `SELECT rp.warehouse_id
                      FROM catalog.products pr
                      JOIN analytics.replenishment_plan rp ON rp.tenant_id = pr.tenant_id AND rp.product_id = pr.id
                     WHERE ${where} AND ${VIVO}
                    UNION `}
                    SELECT warehouse_id FROM analytics.replenishment_plan WHERE tenant_id = :t
                     GROUP BY warehouse_id HAVING SUM(stock_pz) > 0 AND EXISTS (${FZ0})) rp
              JOIN commercial.warehouses w ON w.tenant_id = :t AND w.id = rp.warehouse_id
              ${stockJoin}
             WHERE true${whFilter}
             GROUP BY w.code`
            : `
            SELECT w.code, max(w.name) AS name
              FROM catalog.products pr
              JOIN analytics.replenishment_plan rp ON rp.tenant_id = pr.tenant_id AND rp.product_id = pr.id
              JOIN commercial.warehouses w ON w.tenant_id = :t AND w.id = rp.warehouse_id
              ${stockJoin}
             WHERE ${where}${whFilter} AND (rp.stock_pz > 0 OR rp.daily_pieces > 0 OR rp.transit_cajas > 0)
             GROUP BY w.code
             ORDER BY SUM(rp.revenue30) DESC NULLS LAST, SUM(rp.stock_pz) DESC`, binds)).rows
            .map((t: { code: string; name: string }) => ({ code: t.code, name: t.name }))
            // Orden de PANTALLA canónico (PH · MA · MM · 8ESQ · LPA · YUR · CAN · Zamora · CEDIS),
            // compartido con el frontend vía @megadulces/contracts. El ORDER BY de arriba sólo
            // decide qué entra cuando hay tope; la secuencia de columnas la fija el negocio.
            .sort((a: { code: string }, b: { code: string }) => compareWarehouseCodes(a.code, b.code));
        // [PQ.37] Cuantos agotados que si vendian quedan fuera de ESTA lista (mismos filtros). 199 ms
        // medidos en prod sin filtros; viaja en la misma cache que la pagina.
        const agotadosConVenta = q.export ? null : Number((await trx.raw(
          `SELECT count(*)::int AS n FROM catalog.products pr
            WHERE ${where}
              AND NOT EXISTS (SELECT 1 FROM analytics.replenishment_plan rp WHERE rp.tenant_id = :t AND rp.product_id = pr.id AND ${VIVO})
              AND EXISTS (SELECT 1 FROM analytics.sales_daily s WHERE s.tenant_id = :t AND s.product_id = pr.id
                             AND s.sale_date >= current_date - 365 AND s.units > 0)`, binds)).rows[0]?.n ?? 0);
        return JSON.stringify({ rows: filas, tot: totales, territories: sucursales, agotados: agotadosConVenta });
      };
      const cacheable = !q.export && pageSize <= 200 && !!this.cache;
      const res = JSON.parse(cacheable
        ? await this.cache!.getOrSet('pedido:wb:v2:' + createHash('sha1').update(sqlFilas).update(JSON.stringify(binds)).digest('hex'),
            CommercialReplenishmentService.WB_CACHE_MS, pesado)
        : await pesado()) as { rows: Array<Record<string, unknown>>; tot: Record<string, unknown> | undefined; territories: Array<{ code: string; name: string }>; agotados?: number | null };
      const rows = res.rows;
      const tot = res.tot;
      const territories = res.territories;
      // [RA-PRO.67] Margen y venta perdida, SOLO sobre la página que se muestra (≤1000 SKUs; medido
      // 2026-10-02 con los 76 de GONAC: 225 ms el margen, 13 ms la venta perdida). El export a XLSX
      // no las necesita y pagaría el costo sobre el catálogo entero, así que se salta.
      if (!q.export && rows.length) {
        const sig = await this.skuSignals(trx, tenantId, rows as Array<{ product_id: string; sku: string; uxc?: number | string | null; pack_size?: number | string | null; caja_cost?: number | string | null }>);
        for (const r of rows as Array<{ product_id: string; signals?: WorkbookSkuSignals | null }>) r.signals = sig.get(r.product_id) ?? null;
      }
      /**
       * `[RA-PERF.8]` **La edad del DATO, no la de la consulta.**
       *
       * `/compras/pedido` mostraba una píldora `measures="fetch"` ("cargado hace N"), honesta pero
       * muda sobre el dato, y el propio componente dejaba declarado que para pasar a `"data"`
       * faltaba este campo. Al ir a buscarlo apareció la trampa:
       *
       *   ⛔ `analytics.replenishment_plan.computed_at` **NO sirve**. El UPSERT del importer es sin
       *      churn (`WHERE … IS DISTINCT FROM …`), así que esa columna dice *cuándo cambió esa
       *      fila*, no *cuándo se verificó*. Medido en prod el 2026-10-07: **415 sellos distintos
       *      repartidos en 34 días** sobre una tabla sana (31.5 % de las filas con más de un día,
       *      simplemente quietas). Un `max()` publicaría "hace 4 minutos" y un `min()` "hace 34
       *      días": las dos serían mentira, sólo que en direcciones opuestas.
       *
       * La fuente correcta es el LATIDO del importer que escribe el fact — lo que ADR-053 llama
       * medir la ENTREGA. Llave propia y no la del carril (`feed_stock`), porque
       * `run-prod-feeds.js` sólo reporta `error` si fallan TODOS sus pasos: un fallo de este paso
       * salía en verde. `LIKE` porque lo corren dos carriles con llaves distintas.
       *
       * ⚠️ Se mide **sólo el carril de 15 min** (`_stock`), no los dos. Las dos llaves existen para
       * que `db-health` vigile cada carril por separado, pero acá no son una CADENA sino
       * ALTERNATIVAS: componer las dos publicaría "hace 20 h" (el nightly) cuando el carril rápido
       * corrió hace 3 minutos. Si el de 15 min muere, la píldora se pone vieja — y eso es la verdad
       * que la pantalla tiene que decir, aunque el nightly haya refrescado la tabla.
       *
       * ⚠️ Sin latido (importer todavía sin desplegar, o que nunca cerró en `ok`) el veredicto es
       * `unknown` y la píldora dice **«datos sin medir»**: no se esconde ni se cae a `now()`, que
       * es exactamente el bug que VP.0 corrigió en 21 de 24 píldoras de la app.
       */
      const freshness = await this.frescuraDelFact(trx);

      return {
        total: Number(tot?.c || 0),
        page, pageSize, coverage_days: cov,
        // `[PQ.44]` D25: con qué cobertura salió cada columna. `coverage_days` queda como la fija.
        coverage_mode: porSucursal ? 'sucursal' as const : 'fija' as const,
        cobertura_columnas: porSucursal
          ? Object.fromEntries(territories.map((t) => [t.code, coberturaAutoabasto(t.code)]))
          : null,
        freshness,
        territories,
        agotados_con_venta: res.agotados ?? null,
        totals: {
          pedido: Number(tot?.total_pedido || 0),
          /** `[PQ.162]` Lo mismo con IVA e IEPS de la ficha de Kepler: lo que se va a pagar. */
          pedido_ci: Number(tot?.total_pedido_ci || 0),
          /** `[PQ.162]` Celdas con pedido y SIN tasa en Kepler: entran sin impuesto y se declaran. */
          pedido_sin_tasa: Number(tot?.pedido_sin_tasa || 0),
          venta: Number(tot?.total_venta || 0),
          exis: Number(tot?.total_exis || 0),
          /**
           * `[RA-PRO.49]` Venta 30d **al costo** de lo filtrado, sobre las mismas celdas
           * verificadas que `exis`. Existe para una sola cosa: ser el denominador de los días de
           * inventario. `venta` NO sirve para eso — está a precio.
           *
           * `null` cuando no hay demanda medida (no `0`): con cero abajo el cociente es infinito,
           * y publicar "0 días" o "∞ días" es peor que decir que no se midió (ADR-056). Hoy en
           * `platform_test` es exactamente este caso: `product_demand` está vacía.
           */
          venta_costo: tot?.total_venta_costo == null || Number(tot.total_venta_costo) <= 0
            ? null
            : Number(tot.total_venta_costo),
        },
        // U.2 — lo que la pantalla NO puede valuar, declarado en vez de omitido. `arbitrado` es lo
        // que el árbitro (la compra real / el costo propio de Wincaja) sí puede afirmar; es una
        // referencia para el triage, no una cifra publicable — el árbitro es un tamiz, no un
        // veredicto. Ver analytics.v_unit_rung_audit.
        unit_rung: {
          skus: Number(tot?.exis_sin_valuar_skus || 0),
          celdas: Number(tot?.exis_sin_valuar_celdas || 0),
          arbitrado: Number(tot?.exis_sin_valuar_arbitrado || 0),
        },
        /**
         * `[PQ.95]` Dónde aplica cada regla, sobre el universo filtrado: productos con fin de pico en
         * alguna sucursal y productos con temporada confirmada. Son conteos de PRODUCTOS, no de
         * sucursales. El filtro «Con freno» es la unión de los dos, así que estos números son los
         * mismos con el filtro puesto o sin él.
         */
        frenos: {
          fin_pico: Number(tot?.freno_fin_pico || 0),
          temporada: Number(tot?.freno_temporada || 0),
        },
        rows,
      };
    });
  }

  /**
   * RA-PRO.32 — Detalle (drill-down) de un SKU de la Vista Excel: economía del producto +
   * desglose POR ALMACÉN (con su punto de compra/raíz resuelto por topología, sin hardcodear códigos).
   */
  /**
   * [RA-PRO.67] Margen de hoy y venta perdida por SKU, para las filas de una página del workbook.
   * La forma y el porqué de cada fuente están en `replenishment-signals.contract.ts`.
   *
   * Margen: se LEE `margen_real_pct` / `vende_bajo_costo` de `analytics.v_kepler_standard_cost`
   * (el mismo número de /compras/costo-estandar), sin recalcularlo. La plaza 00 (oficinas, sin
   * venta) queda fuera con `es_plaza_operativa`, igual que en esa pantalla.
   */
  /**
   * `[PQ.10]` **Lo que sólo se MUESTRA, leído para los renglones que se devuelven.** Los rótulos de
   * la escalera de Kepler y la etiquetera no deciden el pedido, los totales ni el orden; dentro de
   * la consulta del workbook se calculaban para todo el catálogo. Medido en prod el 2026-11-04 sin
   * filtro: 650 ms la escalera y 370 ms la etiquetera, contra ~270 y ~90 ms para 20 renglones.
   *
   * ⛔ Van en una consulta APARTE y no unidas a la página en SQL: así se probó primero, y con
   * proveedor el planificador volvió a calcular la etiquetera una vez por renglón (185 × 110 ms =
   * 19 s). Con `= ANY(…)` no hay plan que elegir. Los valores salen de la misma expresión SQL que
   * antes, con su mismo tipo.
   */
  private async rotulosDePagina(trx: Knex.Transaction, tenantId: string, filas: Array<Record<string, unknown>>): Promise<void> {
    if (!filas.length) return;
    const skus = [...new Set(filas.map((r) => String(r['sku'])))];
    const ids = [...new Set(filas.map((r) => String(r['product_id'])))];
    const lad = new Map(((await trx.raw(`
      SELECT l.sku, l.u1_label, l.u2_label, l.u3_label,
             -- [RA-PRO.70] Factor de cada peldaño contra la base, del COSTO por peldaño (mismo
             -- criterio que factor_del_costo de v_kepler_unit_ladder): Kepler rellena los 3 rótulos
             -- aunque el artículo tenga 1 o 2 unidades (PAQ/PAQ/CJA con f2 = 1).
             CASE WHEN l.u1_cost > 0 AND l.u2_cost > 0 THEN round((l.u2_cost / l.u1_cost)::numeric, 4) END AS u2_factor,
             CASE WHEN l.u1_cost > 0 AND l.u3_cost > 0 THEN round((l.u3_cost / l.u1_cost)::numeric, 4) END AS u3_factor
        FROM analytics.v_supplier_cost_ladder l
       WHERE l.sku = ANY(?)`, [skus])).rows as Array<Record<string, unknown>>).map((r) => [String(r['sku']), r]));
    const lp = new Map(((await trx.raw(`
      SELECT product_id, box_size, pack_size,
             CASE WHEN box_size > 1 AND pack_size > 1 AND box_size % pack_size = 0
                  THEN (box_size / pack_size) ELSE NULL END AS packs_per_box
        FROM (SELECT product_id, max(box_size) box_size, max(pack_size) pack_size
                FROM commercial.v_product_label_prices
               WHERE tenant_id = ? AND product_id = ANY(?::uuid[])
               GROUP BY product_id) x`, [tenantId, ids])).rows as Array<Record<string, unknown>>).map((r) => [String(r['product_id']), r]));
    for (const r of filas) {
      const l = lad.get(String(r['sku']));
      const e = lp.get(String(r['product_id']));
      // RA-PRO.46 — el rótulo de la unidad base LO DICE KEPLER (kdii.c11 vía la vista derivada del
      // ODS); antes la pantalla escribía "pz" a mano y mentía en los productos a granel.
      r['unidad_base'] = l?.['u1_label'] ?? null;
      // [RA-PRO.68] Rótulos de los peldaños 2 y 3 (kdii.c80 / c83): con 3 peldaños el 2 es el
      // PAQUETE intermedio y el 3 la unidad mayor; con 2, el 2 es la mayor.
      r['unidad_u2'] = l?.['u2_label'] ?? null;
      r['unidad_u3'] = l?.['u3_label'] ?? null;
      r['unidad_f2'] = l?.['u2_factor'] ?? null;
      r['unidad_f3'] = l?.['u3_factor'] ?? null;
      r['box_size'] = e?.['box_size'] ?? null;
      r['pack_size'] = e?.['pack_size'] ?? null;
      r['packs_per_box'] = e?.['packs_per_box'] ?? null;
    }
  }

  private async skuSignals(
    trx: Knex.Transaction,
    tenantId: string,
    rows: Array<{ product_id: string; sku: string; uxc?: number | string | null; pack_size?: number | string | null; caja_cost?: number | string | null }>,
  ): Promise<Map<string, WorkbookSkuSignals>> {
    const skus = [...new Set(rows.map((r) => r.sku).filter((s): s is string => !!s))];
    if (!skus.length) return new Map();

    const mRows = (await trx.raw(
      `SELECT sucursal, sku, margen_real_pct, vende_bajo_costo, precio_ficha, impuesto_pct, costo_reposicion_base, venta_neta_30d, es_plaza_operativa
         FROM analytics.v_kepler_standard_cost
        WHERE sku = ANY(?)`, [skus])).rows as Array<{
      sucursal: string; sku: string; margen_real_pct: string | null; vende_bajo_costo: boolean | null;
      precio_ficha: string | null; impuesto_pct: string | null; costo_reposicion_base: string | null; venta_neta_30d: string | null; es_plaza_operativa: boolean;
    }>;
    // Lo que se pagó de verdad (testigo de la lista del proveedor), del plan nocturno: barato, y la
    // consulta en vivo contra las OCs de Kepler excede el statement_timeout (medido 2026-10-02).
    const pRows = (await trx.raw(
      `SELECT product_id, max(real_buy_cost) AS real_buy_cost, to_char(max(last_purchase), 'YYYY-MM-DD') AS last_purchase
         FROM analytics.replenishment_plan
        WHERE tenant_id = ? AND product_id = ANY(?) GROUP BY product_id`, [tenantId, rows.map((r) => r.product_id)])).rows as Array<{
      product_id: string; real_buy_cost: string | null; last_purchase: string | null;
    }>;
    // Ventana de la venta perdida: los últimos 3 meses calendario + el en curso.
    const desde = (await trx.raw(`SELECT to_char(date_trunc('month', CURRENT_DATE) - interval '3 months', 'YYYY-MM-DD') AS d`)).rows[0].d as string;
    // Un renglón por (sucursal, sku, MES): el árbitro de precio se aplica a ese grano, no a la suma
    // de la ventana (un mes inflado no debe contaminar a los demás).
    const lRows = (await trx.raw(
      `SELECT sucursal, sku, importe_perdido AS importe, unidades_perdidas AS unidades,
              reportes, to_char(ultimo_dato, 'YYYY-MM-DD') AS ultimo
         FROM analytics.v_sku_lost_demand
        WHERE tenant_id = ? AND sku = ANY(?) AND mes >= CAST(? AS date)`, [tenantId, skus, desde])).rows as Array<{
      sucursal: string; sku: string; importe: string; unidades: string; reportes: string; ultimo: string | null;
    }>;
    const fRows = (await trx.raw(
      `SELECT fs.product_id, w.code, sum(fs.times_reported) AS reportes,
              sum(COALESCE(fs.est_lost_revenue, 0)) AS importe, to_char(max(fs.last_reported_at), 'YYYY-MM-DD') AS ultimo
         FROM commercial.floor_stockouts fs
         JOIN commercial.warehouses w ON w.tenant_id = fs.tenant_id AND w.id = fs.warehouse_id
        WHERE fs.tenant_id = ? AND fs.kind = 'agotado' AND fs.product_id = ANY(?)
          AND fs.last_reported_at >= CAST(? AS date)
        GROUP BY fs.product_id, w.code`, [tenantId, rows.map((r) => r.product_id), desde])).rows as Array<{
      product_id: string; code: string; reportes: string; importe: string; ultimo: string | null;
    }>;

    // `[RA-PEND.1]` Lo ya requisado por este mismo camino y SIN APROBAR. El motor descuenta las OC
    // de Kepler y no sabe nada de sus propias requisiciones, así que el comprador veía el mismo
    // sugerido de la semana pasada y lo volvía a armar: medido el 2026-10-08, 651 combinaciones
    // (proveedor, almacén, producto) repetidas por $33.2M, con 6 días de separación media.
    // ⛔ Sólo COMPRA (`source_type='supplier'`): las bajadas de traspaso no son un pedido al proveedor.
    // ⛔ `ordered` y `received` quedan fuera a propósito — ésas ya son una OC en Kepler y el motor
    //    las descuenta por `transit_eff_cajas`; contarlas acá sería publicar lo mismo dos veces.
    const qRows = (await trx.raw(
      `SELECT l.product_id, w.code,
              sum(l.final_qty)                                     AS cajas,
              count(DISTINCT r.id)::int                            AS documentos,
              to_char(min(r.created_at), 'YYYY-MM-DD')             AS desde,
              (CURRENT_DATE - min(r.created_at)::date)::int        AS dias
         FROM commercial.purchase_requisition_lines l
         JOIN commercial.purchase_requisitions r ON r.tenant_id = l.tenant_id AND r.id = l.requisition_id
         JOIN commercial.warehouses w ON w.tenant_id = r.tenant_id AND w.id = r.warehouse_id
        WHERE l.tenant_id = ? AND l.product_id = ANY(?)
          AND r.estado IN ('pending_approval', 'approved')
          AND l.source_type = 'supplier'
          AND l.final_qty > 0
        GROUP BY l.product_id, w.code`, [tenantId, rows.map((r) => r.product_id)])).rows as Array<{
      product_id: string; code: string; cajas: string; documentos: number; desde: string | null; dias: number | null;
    }>;

    return armarSenales({ rows, mRows, pRows, lRows, fRows, qRows, desde });
  }

  /**
   * [RA-PRO.65] LA PELICULA DE 12 MESES de un SKU, para el globo de "V30d / Max" del desglose.
   *
   * Por mes: la venta en DINERO (siempre medida: es el arbitro del ADR-059 y la misma base con que
   * el motor calcula su estacionalidad, RA-PRO.41) y las CAJAS solo donde el peldano esta medido
   * (`units` de las filas con peldaño, sin mezcla). Lo que no se puede medir se DECLARA (`cajas_parcial`), no
   * se dibuja como cero. ⚠️ La razón histórica era que Wincaja dejaba `rung_factor` en NULL, pero
   * eso YA NO ES CIERTO: con el corte a Kepler cerrado (el último, el CEDIS, el 2026-09-30) la
   * cobertura medida el 2026-10-02 es del **99.9%** (1,954,385 de 1,955,704 filas a 365 d) y las 8
   * sucursales están casi completas. La declaración se conserva porque sigue siendo la regla, no
   * porque hoy falte el dato — y así nadie hereda la premisa vieja.
   *
   * La venta de las RUTAS se pliega a su sucursal madre, con el MISMO mapa que usa el fact
   * (`import-replenishment-plan.js`, CTE rmap), para que el globo cuadre con la columna V30d.
   *
   * `prorrateo_60_40` = 0.6 x venta de los ultimos 30 d + 0.4 x venta de los PROXIMOS 30 d del
   * ano anterior. Es la regla del sistema anterior del comprador; viaja como REFERENCIA, no
   * alimenta el pedido (eso lo hace la estacion del motor).
   */
  async monthlySales(productId: string, code?: string): Promise<MonthlySalesResponse> {
    const tenantId = this.tenantCtx.requireTenantId();
    if (!UUID_RX.test(productId)) throw new BadRequestException('product_id inválido');
    const whCode = (code || '').trim();
    if (whCode && !/^[A-Za-z0-9-]{1,20}$/.test(whCode)) throw new BadRequestException('código de almacén inválido');
    return this.tk.run(async (trx) => {
      const prod = (await trx('catalog.products').where({ tenant_id: tenantId, id: productId })
        .first('sku', 'nombre')) as { sku: string; nombre: string } | undefined;
      if (!prod) return { product: null, warehouse: whCode || null, bf: null, months: [], window: null };
      // ⚠️ EL DIVISOR ES EL MISMO QUE EL DE LA COLUMNA "V30d", `suf * bf` — no sólo `bf`.
      // `SUF` (RA-PRO.28) son las sub-unidades de demanda por unidad de stock: vale 1 en el
      // catálogo normal y >1 en granel. Dividir sólo por `bf` deja el globo en otra unidad que la
      // columna de la que se abre. Medido en prod el 2026-10-02 sobre 18,895 celdas con venta:
      // con `suf` el globo y la columna coinciden (razón mediana 0.99), y sin él los **15 SKUs de
      // granel** (94 celdas) salían con razón mediana **14.02×** — el 95436 mostraba 11.7 cajas
      // donde la columna decía 0.8, porque su `suf` es 11.
      const econ = (await trx.raw(
        `SELECT COALESCE(max(bf),1) AS bf, COALESCE(max(suf),1) AS suf
           FROM analytics.replenishment_plan
          WHERE tenant_id = ? AND product_id = ?
            AND (CAST(? AS text) IS NULL
                 OR warehouse_id IN (SELECT id FROM commercial.warehouses
                                      WHERE tenant_id = ? AND code = CAST(? AS text)))`,
        [tenantId, productId, whCode || null, tenantId, whCode || null])).rows[0] || {};
      const bf = Number(econ.bf) || 1;
      const suf = Number(econ.suf) || 1;
      const div = suf * bf;
      const binds: Record<string, unknown> = { t: tenantId, p: productId, bf: div, code: whCode || null };
      const base = `
        WITH rmap AS (
          SELECT route_wh, home_wh FROM (
            SELECT rw.id route_wh, m.warehouse_id home_wh,
                   row_number() OVER (PARTITION BY rw.id ORDER BY sum(m.revenue) DESC NULLS LAST) rn
              FROM commercial.warehouses rw
              JOIN analytics.sales_by_route_monthly m
                ON m.tenant_id = rw.tenant_id AND m.route_code = 'WIN-' || replace(rw.code, 'RUTA-', '')
             WHERE rw.tenant_id = :t AND rw.code LIKE 'RUTA-%' AND rw.deleted_at IS NULL
             GROUP BY rw.id, m.warehouse_id) z
           WHERE rn = 1),
        ids AS (
          SELECT CAST(:p AS uuid) AS id
          UNION
          SELECT pa.alias_product_id FROM commercial.product_aliases pa
           WHERE pa.tenant_id = :t AND pa.canonical_product_id = CAST(:p AS uuid) AND pa.deleted_at IS NULL),
        s AS (
          SELECT sd.sale_date, sd.revenue, sd.units, sd.rung_factor, sd.rung_mixed,
                 COALESCE(rm.home_wh, sd.warehouse_id) AS wh
            FROM analytics.sales_daily sd
            LEFT JOIN rmap rm ON rm.route_wh = sd.warehouse_id
           WHERE sd.tenant_id = :t AND sd.product_id IN (SELECT id FROM ids)
             AND sd.sale_date >= date_trunc('month', CURRENT_DATE) - interval '24 months'),
        f AS (
          SELECT s.* FROM s
           WHERE CAST(:code AS text) IS NULL
              OR s.wh IN (SELECT id FROM commercial.warehouses WHERE tenant_id = :t AND code = CAST(:code AS text)))`;
      // medido = la fila trae peldano y no esta mezclada. Cajas = piezas base / factor de caja.
      // `[PQ.176.1]` ⛔ Las piezas base son `units` A SECAS: los dos importers escriben `units` YA
      // convertido y `rung_factor` es el factor que YA aplicaron (mig 20260905180000: «el factor
      // aplicado»; Kepler `qty = cant × f`, Wincaja `qty × factor_venta`). Este globo hacía
      // `units × rung_factor` y convertía dos veces: invisible en Wincaja (factor 1 en el 99.7 %),
      // pero medido en prod el 2026-12-09 inflaba 31 SKUs / 147 celdas a 30 d, mediana 20× y hasta
      // 50× — el 95001 en Canindo pintaba 12,650 cj donde se vendieron 5.06. `rung_factor` sirve
      // sólo para saber si la fila está medida (`MED`), nunca para multiplicar.
      const MED = `(f.rung_factor IS NOT NULL AND NOT COALESCE(f.rung_mixed, false))`;
      const months = (await trx.raw(`${base}
        SELECT to_char(date_trunc('month', f.sale_date), 'YYYY-MM') AS mes,
               round(sum(f.revenue)::numeric, 2) AS venta,
               round((sum(f.units) FILTER (WHERE ${MED}) / :bf)::numeric, 1) AS cajas,
               bool_or(NOT ${MED}) AS cajas_parcial
          FROM f GROUP BY 1 ORDER BY 1`, binds)).rows as Array<{ mes: string; venta: string; cajas: string | null; cajas_parcial: boolean }>;
      // Ventanas del prorrateo: ultimos 30 d y los proximos 30 d de hace un ano (mismo calendario).
      const w = (await trx.raw(`${base}
        SELECT round((sum(f.units) FILTER (WHERE ${MED} AND f.sale_date >= CURRENT_DATE - 30 AND f.sale_date < CURRENT_DATE) / :bf)::numeric, 1) AS v30,
               bool_or(NOT ${MED}) FILTER (WHERE f.sale_date >= CURRENT_DATE - 30 AND f.sale_date < CURRENT_DATE) AS v30_parcial,
               round((sum(f.units) FILTER (WHERE ${MED} AND f.sale_date >= CURRENT_DATE - 365 AND f.sale_date < CURRENT_DATE - 335) / :bf)::numeric, 1) AS ly_next30,
               bool_or(NOT ${MED}) FILTER (WHERE f.sale_date >= CURRENT_DATE - 365 AND f.sale_date < CURRENT_DATE - 335) AS ly_parcial,
               count(*) FILTER (WHERE f.sale_date >= CURRENT_DATE - 365 AND f.sale_date < CURRENT_DATE - 335) AS ly_filas
          FROM f`, binds)).rows[0] || {};
      const num = (v: unknown): number | null => (v == null ? null : Number(v));
      const v30 = num(w.v30) ?? 0;
      // Sin filas el ano pasado NO es "vendio cero": puede que no existiera el SKU o la plaza. Se
      // declara y el prorrateo no se publica.
      const lyMedible = Number(w.ly_filas || 0) > 0 && !w.ly_parcial;
      const ly = lyMedible ? (num(w.ly_next30) ?? 0) : null;
      return {
        product: prod,
        warehouse: whCode || null,
        // Se publica el DIVISOR que de verdad se usó (`suf × bf`), no `bf` a secas: si el campo
        // dijera 1 mientras la cuenta dividió por 11, serían dos campos del mismo hecho
        // contradiciéndose, que es como se cuelan los errores de unidad (CE.10).
        bf: div,
        months: months.map((m) => ({ mes: m.mes, venta: Number(m.venta) || 0, cajas: num(m.cajas), cajas_parcial: !!m.cajas_parcial })),
        window: {
          v30_cajas: v30, v30_parcial: !!w.v30_parcial,
          ly_next30_cajas: ly,
          ly_motivo: lyMedible ? null : (Number(w.ly_filas || 0) === 0 ? 'sin_venta_ano_anterior' : 'peldano_no_medido'),
          prorrateo_60_40: ly == null ? null : Math.round((0.6 * v30 + 0.4 * ly) * 10) / 10,
        },
      };
    });
  }

  /**
   * RA-PRO.44 — QUÉ VIENE EN CAMINO de un SKU, con folio y fecha. Es la explicación del "Pedido 0":
   * cuando el motor no pide es casi siempre porque hay OC abierta, y hasta ahora eso era invisible
   * (el comprador veía un cero sin causa). Lee el ODS en vivo — mismo criterio que el CTE `tr` del
   * fact: OC `X-A-35` sin orden de entrada `X-A-40` aguas abajo vía su vale `X-A-37`.
   *
   * `llega_aprox` = fecha de la OC + lead time del proveedor (mediana derivada del ODS, RA-PRO.41).
   * Es una ESTIMACIÓN: Kepler no registra fecha prometida (captura la cadena de un jalón), así que
   * se marca `estimada: true` — no inventamos precisión que el ERP no tiene.
   */
  async inTransitDetail(productId: string) {
    const tenantId = this.tenantCtx.requireTenantId();
    if (!UUID_RX.test(productId)) throw new BadRequestException('product_id inválido');
    return this.tk.run(async (trx) => {
      const hasOds = (await trx.raw(`SELECT to_regclass('kepler_ods.kdm1') AS t`)).rows[0]?.t;
      const prod = (await trx('catalog.products').where({ tenant_id: tenantId, id: productId })
        .first('sku', 'nombre')) as { sku: string; nombre: string } | undefined;
      if (!hasOds || !prod) return { product: prod ?? null, rows: [], total_cajas: 0, total_valor: 0 };

      // El factor de caja y el costo salen del fact (misma fuente que el pedido) → las cantidades
      // que ve el comprador acá cuadran con la columna "En camino" de la matriz.
      const econ = (await trx.raw(
        `SELECT max(bf) AS bf, max(caja_cost) AS caja_cost, max(lead_days) AS lead_days,
                sum(transit_cajas) AS tr,
                sum(${transitoDescontado('transit_eff_cajas', 'transit_cajas')}) AS tr_eff
           FROM analytics.replenishment_plan WHERE tenant_id = ? AND product_id = ?`,
        [tenantId, productId])).rows[0] || {};
      const bf = Number(econ.bf) || 1;
      const cajaCost = Number(econ.caja_cost) || 0;
      const lead = Number(econ.lead_days) || 4;

      // RA-PRO.45.1 — lee la capa normalizada (`analytics.erp_purchase_orders` / `_doc_lines`),
      // no `kdm1` crudo: el decode de "OC abierta" y del empaque declarado vive en la vista.
      const rows = (await trx.raw(`
        SELECT oc.folio,
               oc.sucursal,
               oc.doc_date                         AS fecha_oc,
               (oc.doc_date + (?::numeric)::int)   AS llega_aprox,
               oc.dias_abierta,
               oc.proveedor_nombre                 AS proveedor,
               l.unidad,
               sum(l.cantidad)                     AS cantidad,
               round(sum(CASE
                     WHEN l.unidades_por_caja > 0 AND l.costo_caja > 0 AND ?::numeric > 0
                          AND abs(l.costo_caja - ?::numeric) <= 0.15 * (?::numeric)
                       THEN l.cantidad / l.unidades_por_caja
                     ELSE l.cantidad / (?::numeric) END)::numeric, 1) AS cajas
          FROM analytics.erp_purchase_orders oc
          JOIN analytics.erp_purchase_doc_lines l
            ON l.doctype='XA3501' AND l.sucursal=oc.sucursal AND l.folio=oc.folio
         WHERE oc.doc_date >= CURRENT_DATE - 120
           AND oc.en_camino   -- [PQ.112.10] la regla única de la vista, la misma del plan nocturno
           AND l.sku = ?
         GROUP BY oc.folio, oc.sucursal, oc.doc_date, oc.dias_abierta, oc.proveedor_nombre, l.unidad
         ORDER BY oc.doc_date`,
        [lead, cajaCost, cajaCost, cajaCost, bf, prod.sku])).rows as Array<Record<string, unknown>>;

      // [PQ.164] Con impuestos: la tasa de la ficha de Kepler de la sucursal de cada OC (o CEDIS).
      const tasas = new Map<string, number | null>();
      if ((await trx.raw(`SELECT to_regclass('kepler_ods.kdii') AS t`)).rows[0]?.t) {
        for (const x of (await trx.raw('SELECT sucursal, c18, c19 FROM kepler_ods.kdii WHERE c1 = ?', [prod.sku])).rows as Array<{ sucursal: string; c18: string; c19: string }>) {
          tasas.set(String(x.sucursal).trim(), tasaImpuestos(x.c18, x.c19));
        }
      }
      const tasaDe = (suc: string): number | null => tasas.get(suc) ?? tasas.get('00') ?? null;

      const out = rows.map((r) => ({
        folio: String(r.folio ?? '').trim(),
        sucursal: String(r.sucursal ?? '').trim(),
        fecha_oc: r.fecha_oc,
        llega_aprox: r.llega_aprox,
        llega_estimada: true,          // Kepler no guarda fecha prometida — es OC + lead derivado
        dias_abierta: Number(r.dias_abierta) || 0,
        proveedor: (r.proveedor as string) || null,
        unidad: (r.unidad as string) || null,
        cantidad: Number(r.cantidad) || 0,
        cajas: Number(r.cajas) || 0,
        valor: conImpuestos((Number(r.cajas) || 0) * cajaCost, tasaDe(String(r.sucursal ?? '').trim())),
      }));
      return {
        product: { sku: prod.sku, nombre: prod.nombre },
        lead_days: lead,
        rows: out,
        total_cajas: Math.round(out.reduce((s, r) => s + r.cajas, 0) * 10) / 10,
        total_valor: Math.round(out.reduce((s, r) => s + r.valor, 0) * 100) / 100,
        // `[RA.TR]` — lo que el motor DESCUENTA de verdad. Sale de la MISMA política que el
        // sugerido (`transito.ts`), así que no puede contradecirlo: con `ignorar` llega en 0 y el
        // diálogo dice, con todas sus letras, que esas cajas no le bajaron nada al pedido.
        // ⛔ Si este número saliera de otra expresión, el comprador vería "descuenta 180" mientras
        // el motor descuenta 0 — exactamente el tipo de mentira silenciosa que la fase evita.
        descuenta_cajas: Math.round((Number(econ.tr_eff) || 0) * 10) / 10,
        fact_cajas: Math.round((Number(econ.tr) || 0) * 10) / 10,
        politica_transito: POLITICA_TRANSITO,
        aviso_transito: AVISO_TRANSITO[POLITICA_TRANSITO],
      };
    });
  }

  /**
   * RA-PRO.45 — La vista INVERSA de "En camino": todas las OCs de Kepler que siguen abiertas,
   * ordenadas por antigüedad, con la probabilidad de que lleguen.
   *
   * Existe porque el motor ya dejó de creerles, pero alguien tiene que ir a cerrarlas o cancelarlas
   * en el ERP: mientras vivan, siguen ensuciando la cadena de compras. Las de +45 días llegan el
   * 13.6% de las veces — son papel abierto, no pipeline.
   *
   * La curva sale del propio ODS (misma que usa el fact); por eso esta consulta cuesta ~2 s y es una
   * pantalla de trabajo, no un widget de dashboard.
   */
  async openPurchaseOrders(q: { sucursal?: string; min_days?: number } = {}) {
    const tenantId = this.tenantCtx.requireTenantId();
    const minDays = Math.min(120, Math.max(0, Number(q.min_days) || 0));
    // Exactamente 2 dígitos: es la llave canónica del alcance. Con '1' el traductor del alcance lo
    // descartaba, lo pedido quedaba en [] y el alcance 'all' lo leía como "toda la red".
    const suc = /^\d{2}$/.test(String(q.sucursal ?? '')) ? String(q.sucursal) : null;
    // `[RA-PRO.60]` El alcance (`[ZN.3.3]`): antes la sucursal pedida se usaba tal cual y, sin
    // pedir ninguna, se veía la red completa. `readParam` devuelve los códigos de sucursal (la
    // misma llave que trae la OC) YA recortados a lo que la persona alcanza; `[]` = ninguna.
    const alcance = filtroSucursalOc(
      await this.scope.readParam(suc ? { warehouse_codes: suc } : {}, 'warehouse', 'compras/oc-abiertas', AREA),
    );
    const vacio = {
      ...resumenOcAbiertas([]), total_minimo: false, seguimiento_habilitado: false,
      curva: [] as Array<{ edad: number; n: number; pct: number; fallback: boolean }>,
    };
    if (!alcance.todas && !alcance.codigos.length) return vacio;
    return this.tk.run(async (trx) => {
      const hasOds = (await trx.raw(`SELECT to_regclass('kepler_ods.kdm1') AS t`)).rows[0]?.t;
      if (!hasOds) return vacio;

      // La curva NO se re-deriva acá: la escribe el importer del fact (un solo productor) — así la
      // probabilidad que ve el comprador es exactamente la que usó el motor para descontar.
      const curva = (await trx('analytics.oc_survival_curve')
        .where({ tenant_id: tenantId }).orderBy('edad')
        .select('edad', 'muestra', 'fallback', trx.raw('round(p*100, 1) AS pct'))) as Array<Record<string, unknown>>;

      // [RA-PRO.62] El seguimiento es opcional en la consulta: la tabla nace con una migración que
      // puede llegar DESPUÉS del código. Sin ella, todas salen "Sin revisar" en vez de romper la bandeja.
      const hasFu = !!(await trx.raw(`SELECT to_regclass('commercial.purchase_order_followups') AS t`)).rows[0]?.t;
      const fuCols = hasFu
        ? 'fu.estatus AS fu_estatus, fu.nota AS fu_nota, fu.updated_by_username AS fu_por, fu.updated_at AS fu_en'
        : 'NULL::text AS fu_estatus, NULL::text AS fu_nota, NULL::text AS fu_por, NULL::timestamptz AS fu_en';
      const fuJoin = hasFu
        ? 'LEFT JOIN commercial.purchase_order_followups fu ON fu.tenant_id = :t AND fu.sucursal = oc.sucursal AND fu.oc_folio = oc.folio'
        : '';

      // RA-PRO.45.1 — todo sale de `analytics.erp_purchase_orders`: el decode de "abierta" no se
      // vuelve a escribir acá. MATERIALIZED en `oc` porque la vista trae un EXISTS por fila y sin
      // la barrera el planner lo multiplica por el LATERAL de renglones.
      const rows = (await trx.raw(`
        WITH surv AS (SELECT edad, p FROM analytics.oc_survival_curve WHERE tenant_id = :t),
        oc AS MATERIALIZED (
          SELECT sucursal, folio, doc_date AS fecha_oc, proveedor_nombre AS proveedor, monto AS monto_doc,
                 -- [PGP.143] El código del acreedor: con él «Pedir anticipo» ubica al proveedor sin adivinar por nombre.
                 btrim(proveedor_code) AS proveedor_codigo,
                 estatus, dias_abierta AS dias,
                 -- [RA-PRO.67] Los dos testigos del estado real. Se leen por to_jsonb(o.*)->> y no
                 -- la columna directa porque la vista puede NO tenerlas todavía (la migración
                 -- 20261002183000 llega después del código): así la bandeja degrada a "sin
                 -- clasificar" en vez de romperse con "column does not exist".
                 to_jsonb(o.*)->>'estado_cadena'    AS estado_cadena,
                 to_jsonb(o.*)->>'pendiente_en_erp' AS pendiente_en_erp
            FROM analytics.erp_purchase_orders o
           WHERE tenant_id = :t   -- la vista no tiene RLS: el tenant se filtra explícito
             -- La regla de «OC abierta» (120 días, sin orden de entrada viva, no cancelada [PQ.29]) es UNA pieza:
             -- SQL_OC_ABIERTA en oc-abiertas.ts, que comparte con la recepción del andén [PQ.112.13].
             -- [PQ.29] Una OC CANCELADA en Kepler (c43 = 'C', monto en $0) no está abierta: no
             -- espera mercancía. Medido el 2026-10-29: 298 de las 447 que mostraba la bandeja
             -- (67 %). Acá sólo C, porque F/R con vale vivo sí esperan su entrada; desde [PQ.112.10]
             -- el motor del pedido tampoco las saca (en_camino de la vista). Y cerrada ya no cuenta
             -- una orden de entrada CANCELADA (+11 OC en esta bandeja el 2026-12-14).
             AND ${SQL_OC_ABIERTA}
             AND dias_abierta >= :mind
             -- [RA-PRO.60] alcance: la lista viaja como texto ('01,08') para no depender de cómo
             -- expande knex un arreglo en un raw con nombres. Vacía nunca llega (se corta antes).
             AND (:todas::boolean OR sucursal = ANY(string_to_array(:codigos::text, ',')))
        )
        SELECT oc.sucursal AS almacen, oc.folio, oc.fecha_oc, oc.proveedor, oc.proveedor_codigo, oc.estatus, oc.dias,
               -- [PQ.34] El valor es el TOTAL del documento de Kepler (c16, con IVA e IEPS), el mismo
               -- que muestra Kepler como «IMPORTE» y el PDF como «Total». Antes era la suma de
               -- renglones sin impuestos: OC 00/0007265 decía $72,053 en la lista y $77,817.04 en
               -- Kepler (PM, 2026-10-29, captura lado a lado). Sin total en el documento, los renglones.
               v.lineas, round(COALESCE(NULLIF(oc.monto_doc, 0), v.valor)::numeric, 2) AS valor,
               -- [PQ.112.10] Con un vale VIVO no hay probabilidad que dar: la mercancía se recibió en
               -- papel y le falta la orden de entrada (la clase «Falta orden de entrada» lo dice). Antes
               -- salía 0 %, «no llega nada», que es lo contrario. NULL = sin probabilidad: en el esperado
               -- cuenta completa, como lo que ya llegó al andén.
               -- Sin vale, el ERP manda sobre la curva: si él ya la dio por cerrada/cancelada, no llega nada.
               CASE WHEN oc.estado_cadena = 'vale_vivo' THEN NULL
                    WHEN oc.estatus IN ('F','C','R') THEN 0 ELSE round((sv.p * 100)::numeric, 1) END AS prob,
               oc.estado_cadena, oc.pendiente_en_erp,
               -- [PQ.30] De qué requisición salió (PM, 2026-10-29: «no puedo ver el folio de su
               -- requisición»). La de la Suite por su coordenada de OC (RQ.15); si la OC se hizo
               -- en Kepler desde una requisición de Kepler, el folio de ésta (c36 A · c37 30 · c39).
               rq.id AS requisicion_id, rq.folio AS requisicion_folio, NULLIF(btrim(kh.c39), '') AS requisicion_kepler,
               ${fuCols}
          FROM oc
          ${fuJoin}
          LEFT JOIN LATERAL (
            SELECT r.id, r.folio FROM commercial.purchase_requisitions r
             WHERE r.tenant_id = :t AND r.oc_sucursal = oc.sucursal AND r.oc_folio = oc.folio
             ORDER BY r.created_at LIMIT 1) rq ON true
          LEFT JOIN LATERAL (
            SELECT k.c39 FROM kepler_ods.kdm1 k
             WHERE k.sucursal = oc.sucursal AND k.c2 = 'X' AND k.c3 = 'A' AND btrim(k.c4::text) = '35'
               AND btrim(k.c6::text) = oc.folio AND k.c36 = 'A' AND btrim(k.c37::text) = '30'
             LIMIT 1) kh ON true
          -- LEFT: si el importer todavía no escribió la curva, la bandeja igual lista las OCs
          -- (con prob NULL). Una pantalla de trabajo no se queda en blanco por eso.
          LEFT JOIN surv sv ON sv.edad = (CASE WHEN oc.dias <= 3 THEN 0 WHEN oc.dias <= 7 THEN 4
                                          WHEN oc.dias <= 14 THEN 8 WHEN oc.dias <= 21 THEN 15
                                          WHEN oc.dias <= 30 THEN 22 WHEN oc.dias <= 45 THEN 31
                                          WHEN oc.dias <= 60 THEN 46 ELSE 61 END)
          JOIN LATERAL (
            SELECT count(*) AS lineas, COALESCE(sum(l.importe), 0) AS valor
              FROM analytics.erp_purchase_doc_lines l
             WHERE l.tenant_id = :t AND l.doctype='XA3501' AND l.sucursal=oc.sucursal AND l.folio=oc.folio) v ON true
         WHERE v.valor > 0
         -- [PQ.30] De la más nueva a la más vieja (PM, 2026-10-29): la orden que acaba de salir
         -- es la que se busca; antes había que reordenar con un clic. El tope corta lo más viejo.
         ORDER BY oc.fecha_oc DESC, oc.folio DESC
         LIMIT :tope`, {
        t: tenantId, mind: minDays, todas: alcance.todas, codigos: alcance.codigos.join(','), tope: TOPE_CONSULTA_OC,
      })).rows as Array<Record<string, unknown>>;

      const out: OcAbierta[] = rows.map((r) => ({
        almacen: String(r.almacen ?? '').trim(),
        folio: String(r.folio ?? '').trim(),
        fecha_oc: r.fecha_oc,
        proveedor: (r.proveedor as string) || null,
        proveedor_codigo: (r.proveedor_codigo as string) || null,
        estatus: String(r.estatus ?? 'N'),
        dias: Number(r.dias) || 0,
        lineas: Number(r.lineas) || 0,
        valor: Number(r.valor) || 0,
        prob: r.prob === null || r.prob === undefined ? null : Number(r.prob),
        // [RA-PRO.67] `to_jsonb(...)->>` los devuelve como TEXTO: 'true'/'false', o null si la
        // vista todavía no tiene las columnas. Null se propaga como null — es "no medido", no
        // "pendiente" (el que traduce eso a una clase es `clasificarOc`, en un solo lugar).
        estado_cadena: (r.estado_cadena as EstadoCadena) ?? null,
        pendiente_en_erp: r.pendiente_en_erp == null ? null : String(r.pendiente_en_erp) === 'true',
        requisicion: r.requisicion_folio
          ? { id: String(r.requisicion_id), folio: String(r.requisicion_folio), kepler: (r.requisicion_kepler as string) ?? null }
          : r.requisicion_kepler ? { id: null, folio: null, kepler: String(r.requisicion_kepler) } : null,
        seguimiento: r.fu_estatus
          ? { estatus: r.fu_estatus as OcSeguimientoEstatus, nota: (r.fu_nota as string) ?? null,
              actualizado_por: (r.fu_por as string) ?? null, actualizado_en: new Date(r.fu_en as string).toISOString() }
          : null,
      }));
      // [RA-PRO.60] Los indicadores (total, valor en papel, esperado —el valor pesado por la
      // probabilidad de llegar—, para barrer) salen de TODAS las órdenes; la tabla lleva las
      // primeras 500 y lo declara. Antes todo se calculaba sobre esos 500, sin avisar.
      if (out.length >= TOPE_CONSULTA_OC) {
        this.logger.warn(`oc-abiertas: se alcanzó el tope de ${TOPE_CONSULTA_OC} órdenes; los indicadores son un MÍNIMO`);
      }
      return {
        ...resumenOcAbiertas(out),
        // Si hasta la consulta llegó a su tope, ni el total es exacto: se dice, no se disimula.
        total_minimo: out.length >= TOPE_CONSULTA_OC,
        // [RA-PRO.62] Sin la tabla (migración pendiente) la pantalla deshabilita el cambio de estatus
        // y lo dice, en vez de dejar intentar y fallar.
        seguimiento_habilitado: hasFu,
        curva: curva.map((c) => ({ edad: Number(c.edad), n: Number(c.muestra), pct: Number(c.pct), fallback: !!c.fallback })),
      };
    });
  }

  /** `[RA-PRO.61/62]` ¿La persona alcanza esta sucursal? Mismo recorte que la lista (`[ZN.3.3]`). */
  private async alcanzaSucursalOc(sucursal: string): Promise<boolean> {
    const a = filtroSucursalOc(
      await this.scope.readParam({ warehouse_codes: sucursal }, 'warehouse', 'compras/oc-abiertas', AREA),
    );
    return a.todas || a.codigos.includes(sucursal);
  }

  /** Valida la llave de una OC de Kepler (sucursal numérica, folio alfanumérico corto). */
  private llaveOc(sucursal: string, folio: string): { sucursal: string; folio: string } {
    const s = String(sucursal ?? '').trim();
    const f = String(folio ?? '').trim();
    // 2 dígitos exactos (llave canónica): '1' no es '01', y guardarlo dejaría renglones huérfanos.
    if (!/^\d{2}$/.test(s)) throw new BadRequestException('sucursal inválida');
    if (!/^[A-Za-z0-9-]{1,30}$/.test(f)) throw new BadRequestException('folio inválido');
    return { sucursal: s, folio: f };
  }

  /**
   * `[RA-PRO.61]` Una orden de compra de Kepler completa, para su PDF de consulta: encabezado, TODOS
   * sus renglones (la ficha de documento corta en un límite), lo que ya llegó contra ella y su
   * seguimiento con historia. Lee `kepler_ods` por las vistas derivadas; no escribe nada.
   *
   * El avance "surtido" se mide en DINERO (Σ recepciones / monto), igual que la ficha de documento:
   * la OC y la recepción pueden venir en unidades distintas (caja vs pieza) y restarlas daría un
   * número falso.
   */
  async openPurchaseOrderDetail(sucursal: string, folio: string): Promise<OcDetalleDto> {
    const k = this.llaveOc(sucursal, folio);
    const tenantId = this.tenantCtx.requireTenantId();
    // Fuera de alcance responde igual que "no existe": no se confirma que la orden exista.
    if (!(await this.alcanzaSucursalOc(k.sucursal))) throw new NotFoundException('Orden de compra no encontrada');
    return this.tk.run(async (trx) => {
      const [d] = (await trx('analytics.erp_purchase_docs')
        .where({ tenant_id: tenantId, doctype: 'XA3501', sucursal: k.sucursal, folio: k.folio })
        .select('sucursal', 'folio', 'proveedor_code', 'proveedor_nombre', 'proveedor_rfc', 'concepto', 'condicion_pago',
          'referencia', 'monto', 'estatus',
          trx.raw(`to_char(doc_date,'YYYY-MM-DD') AS doc_date`), trx.raw(`to_char(due_date,'YYYY-MM-DD') AS due_date`),
          trx.raw(`(CURRENT_DATE - doc_date)::int AS dias`))
        .limit(1)) as OcDocRow[];
      if (!d) throw new NotFoundException('Orden de compra no encontrada');

      const lineas = (await trx('analytics.erp_purchase_doc_lines')
        .where({ tenant_id: tenantId, doctype: 'XA3501', sucursal: k.sucursal, folio: k.folio })
        .select('linea', 'sku', 'nombre', 'cantidad', 'unidad', 'costo_unitario', 'importe', 'unidades_por_caja', 'costo_caja')
        // Orden numérico sin castear a ciegas: un c7 vacío o no numérico no debe tirar el PDF entero.
        .orderByRaw(`NULLIF(regexp_replace(linea::text, '[^0-9]', '', 'g'), '')::int ASC NULLS LAST, linea ASC`)) as OcLineRow[];

      const citan = (await trx('analytics.erp_goods_receipts')
        .where({ tenant_id: tenantId, sucursal: k.sucursal, oc_folio: k.folio })
        .select('folio', 'monto', 'proveedor_code', trx.raw(`to_char(receipt_date,'YYYY-MM-DD') AS fecha`))
        .orderBy('receipt_date', 'asc')) as OcReceiptRow[];
      // La cadena de Kepler a veces liga una recepción de OTRO proveedor con el mismo folio: sólo
      // cuentan las del mismo proveedor y no anteriores a la orden; las demás se declaran aparte.
      const { validas, descartadas } = clasificarRecepciones(d.proveedor_code ?? null, d.doc_date ?? null,
        citan.map((r) => ({ folio: String(r.folio).trim(), fecha: r.fecha ?? null,
          monto: Number(r.monto) || 0, proveedor_code: r.proveedor_code ?? null })));

      const hasFu = !!(await trx.raw(`SELECT to_regclass('commercial.purchase_order_followups') AS t`)).rows[0]?.t;
      const [fu] = (hasFu
        ? await trx('commercial.purchase_order_followups')
          .where({ tenant_id: tenantId, sucursal: k.sucursal, oc_folio: k.folio })
          .select('estatus', 'nota', 'updated_by_username', 'updated_at').limit(1)
        : []) as OcFollowupRow[];
      const historia = (hasFu
        ? await trx('commercial.purchase_order_followup_history')
          .where({ tenant_id: tenantId, sucursal: k.sucursal, oc_folio: k.folio })
          .select('estatus_anterior', 'estatus', 'nota', 'changed_by_username', 'changed_at')
          .orderBy('changed_at', 'desc').limit(50)
        : []) as OcHistoryRow[];

      const n = (v: unknown) => Number(v) || 0;
      const monto = n(d.monto);
      const recibido = validas.reduce((s, r) => s + r.monto, 0);
      // `[PQ.32]` Los impuestos, del MISMO documento de Kepler (no se recalculan): renglones + c14 +
      // c15 = c16. Sin ellos el PDF para el proveedor decía «Total» a la suma sin impuestos
      // (OC 00/0007259: $24,996.30 contra $26,996.00 que es lo que se factura).
      // ⚠️ La sucursal va ANTES: si la lectura de impuestos fallara, su `.catch` deja la transacción
      // abortada en Postgres y cualquier consulta posterior reventaría.
      const [alm] = (await trx('commercial.warehouses')
        .where({ tenant_id: tenantId, kepler_code: k.sucursal }).whereNull('deleted_at')
        .select('name', 'address').limit(1)) as Array<{ name: string | null; address: string | null }>;
      // `[PQ.33]` Quién autorizó: la aprobación de la requisición de la Suite que dio esta OC.
      const [aut] = (await trx('commercial.purchase_requisitions as r')
        .leftJoin('identity.users as u', 'u.id', 'r.approved_by')
        .where({ 'r.tenant_id': tenantId, 'r.oc_sucursal': k.sucursal, 'r.oc_folio': k.folio })
        .whereNotNull('r.approved_at')
        .select(trx.raw(`COALESCE(NULLIF(btrim(u.nombre), ''), u.username) AS nombre`), trx.raw(`to_char(r.approved_at AT TIME ZONE 'America/Mexico_City', 'YYYY-MM-DD') AS en`))
        .orderBy('r.approved_at').limit(1)) as Array<{ nombre: string | null; en: string | null }>;
      // ⚠️ Las lecturas de kepler_ods van al final: su `.catch` deja la transacción abortada.
      const tasas = (await trx.raw(
        `SELECT array_agg(DISTINCT NULLIF(regexp_replace(c17::text, '[^0-9.]', '', 'g'), '')::numeric) AS iva,
                array_agg(DISTINCT NULLIF(regexp_replace(c18::text, '[^0-9.]', '', 'g'), '')::numeric) AS ieps
           FROM kepler_ods.kdm2
          WHERE sucursal = ? AND c1 = ? AND c2 = 'X' AND c3 = 'A' AND btrim(c4::text) = '35' AND btrim(c6::text) = ?`,
        [k.sucursal, k.sucursal, k.folio]).catch(() => ({ rows: [] }))).rows[0] as { iva: unknown[] | null; ieps: unknown[] | null } | undefined;
      const imp = (await trx.raw(
        `SELECT NULLIF(regexp_replace(c14::text, '[^0-9.-]', '', 'g'), '')::numeric AS iva,
                NULLIF(regexp_replace(c15::text, '[^0-9.-]', '', 'g'), '')::numeric AS ieps,
                NULLIF(btrim(c7::text), '') AS moneda,
                -- [PQ.34] c35 es la ciudad (OC 0007265: «LEON GUANAJUATO», igual que la pantalla de Kepler).
                NULLIF(btrim(concat_ws(', ', NULLIF(btrim(c33), ''), NULLIF(btrim(c34), ''), NULLIF(btrim(c35), ''))), '') AS direccion,
                -- [PQ.34] c90 = forma de pago con clave del SAT (03 = transferencia; la pantalla de
                -- Kepler la muestra como «Método pago: Transferencia»). 120 d: 03 · 01 · 98 · 04.
                NULLIF(btrim(c90::text), '') AS forma_pago
           FROM kepler_ods.kdm1
          WHERE sucursal = ? AND c1 = ? AND c2 = 'X' AND c3 = 'A' AND btrim(c4::text) = '35' AND btrim(c6::text) = ?
          LIMIT 1`, [k.sucursal, k.sucursal, k.folio]).catch(() => ({ rows: [] }))).rows[0] as { iva: unknown; ieps: unknown; moneda: string | null; direccion: string | null; forma_pago: string | null } | undefined;
      const tasa = (xs: unknown[] | null | undefined) =>
        xs ? [...new Set(xs.filter((x) => x != null).map((x) => Number(x)).filter((x) => Number.isFinite(x)))].sort((a, b) => b - a) : null;
      return {
        orden: {
          sucursal: String(d.sucursal).trim(), folio: String(d.folio).trim(),
          fecha: d.doc_date, vence: d.due_date, dias: n(d.dias),
          proveedor: d.proveedor_nombre || d.proveedor_code || null, proveedor_rfc: d.proveedor_rfc || null,
          condicion_pago: d.condicion_pago || null, concepto: d.concepto || null, referencia: d.referencia || null,
          estatus_kepler: String(d.estatus ?? 'N'), monto,
          iva: imp && imp.iva != null ? n(imp.iva) : null,
          ieps: imp && imp.ieps != null ? n(imp.ieps) : null,
          sucursal_nombre: alm?.name?.trim() || null,
          sucursal_direccion: alm?.address?.trim() || null,
          moneda: imp?.moneda ?? null,
          proveedor_direccion: imp?.direccion ?? null,
          forma_pago_sat: imp?.forma_pago ?? null,
          tasas_iva: tasa(tasas?.iva),
          tasas_ieps: tasa(tasas?.ieps),
          autorizo: aut?.nombre && aut.en ? { nombre: aut.nombre, en: aut.en } : null,
        },
        lineas: lineas.map((l) => ({
          linea: l.linea, sku: l.sku ? String(l.sku).trim() : null, nombre: l.nombre || null,
          cantidad: n(l.cantidad), unidad: l.unidad || null,
          costo_unitario: n(l.costo_unitario), importe: n(l.importe),
          unidades_por_caja: l.unidades_por_caja == null ? null : n(l.unidades_por_caja),
          costo_caja: l.costo_caja == null ? null : n(l.costo_caja),
        })),
        recepciones: validas.map((r) => ({ folio: r.folio, fecha: r.fecha, monto: r.monto })),
        recepciones_descartadas: {
          n: descartadas.length,
          monto: Math.round(descartadas.reduce((s, r) => s + r.monto, 0) * 100) / 100,
        },
        recibido: Math.round(recibido * 100) / 100,
        pct_surtido: monto > 0 ? Math.round((recibido / monto) * 1000) / 10 : null,
        seguimiento: fu ? { estatus: fu.estatus, nota: fu.nota ?? null, actualizado_por: fu.updated_by_username ?? null,
          actualizado_en: new Date(fu.updated_at).toISOString() } : null,
        historia: historia.map((h) => ({ estatus_anterior: h.estatus_anterior ?? null, estatus: h.estatus, nota: h.nota ?? null,
          por: h.changed_by_username ?? null, en: new Date(h.changed_at).toISOString() })),
      };
    });
  }

  /**
   * `[RA-PRO.62]` Guarda el estatus de seguimiento de una OC (registro de Compras; NO toca Kepler).
   *
   * Valida con la MISMA regla que usa la pantalla (`validarSeguimiento` de `@megadulces/contracts`)
   * y los CHECK de la tabla la repiten en la base. Estatus vigente + historia en una sola
   * transacción: o quedan las dos cosas o ninguna. No verifica que la OC siga abierta en el ERP:
   * se puede anotar una orden aunque Kepler la cierre después, y la nota sobrevive.
   */
  async setPurchaseOrderFollowup(sucursal: string, folio: string, body: { estatus?: unknown; nota?: unknown }): Promise<OcSeguimientoGuardadoDto> {
    const k = this.llaveOc(sucursal, folio);
    const v = validarSeguimiento(body?.estatus, body?.nota);
    if (!v.ok) throw new BadRequestException(v.error);
    const tenantId = this.tenantCtx.requireTenantId();
    if (!(await this.alcanzaSucursalOc(k.sucursal))) throw new NotFoundException('Orden de compra no encontrada');
    const ctx = this.tenantCtx.get();
    const userId = ctx?.userId ?? null;
    const username = ctx?.username ?? null;
    return this.tk.run(async (trx) => {
      // Migración pendiente: se dice con palabras, no con un 500 de "relation does not exist".
      if (!(await trx.raw(`SELECT to_regclass('commercial.purchase_order_followups') AS t`)).rows[0]?.t) {
        throw new ServiceUnavailableException(
          'El registro de seguimiento todavía no está habilitado: falta aplicar la migración 20260926150000.');
      }
      // Candado por orden: sin él, dos primeros guardados simultáneos ven "sin registro" los dos
      // (FOR UPDATE no bloquea un renglón que todavía no existe) y el historial del segundo
      // queda con estatus_anterior = NULL en vez del estatus que puso el primero.
      await trx.raw('SELECT pg_advisory_xact_lock(hashtext(?))', [`oc-seguimiento:${tenantId}:${k.sucursal}:${k.folio}`]);
      const [prev] = (await trx('commercial.purchase_order_followups')
        .where({ tenant_id: tenantId, sucursal: k.sucursal, oc_folio: k.folio })
        .select('estatus', 'nota', 'updated_by_username', 'updated_at').forUpdate().limit(1)) as OcFollowupRow[];
      // Sin cambio real (mismo estatus y misma nota) no se escribe ni se ensucia la historia.
      if (prev && prev.estatus === v.estatus && (prev.nota ?? null) === v.nota) {
        return { sucursal: k.sucursal, folio: k.folio, estatus: v.estatus, nota: v.nota,
          actualizado_por: prev.updated_by_username ?? null, actualizado_en: new Date(prev.updated_at).toISOString(), sin_cambio: true };
      }
      const [row] = (await trx('commercial.purchase_order_followups')
        .insert({ tenant_id: tenantId, sucursal: k.sucursal, oc_folio: k.folio, estatus: v.estatus, nota: v.nota,
          created_by: userId, updated_by: userId, updated_by_username: username })
        .onConflict(['tenant_id', 'sucursal', 'oc_folio'])
        .merge({ estatus: v.estatus, nota: v.nota, updated_by: userId, updated_by_username: username, updated_at: trx.fn.now() })
        .returning(['estatus', 'nota', 'updated_by_username', 'updated_at'])) as OcFollowupRow[];
      await trx('commercial.purchase_order_followup_history').insert({
        tenant_id: tenantId, sucursal: k.sucursal, oc_folio: k.folio,
        estatus_anterior: prev?.estatus ?? null, estatus: v.estatus, nota: v.nota,
        changed_by: userId, changed_by_username: username,
      });
      this.logger.log(`OC ${k.sucursal}-${k.folio}: seguimiento ${prev?.estatus ?? 'sin_revisar'} → ${v.estatus} por ${username ?? userId ?? 'system'}`);
      return {
        sucursal: k.sucursal, folio: k.folio, estatus: row.estatus, nota: row.nota ?? null,
        actualizado_por: row.updated_by_username ?? null, actualizado_en: new Date(row.updated_at).toISOString(),
        sin_cambio: false,
      };
    });
  }

  async workbookDetail(productId: string, coverageDays?: number) {
    const tenantId = this.tenantCtx.requireTenantId();
    if (!UUID_RX.test(productId)) throw new BadRequestException('product_id inválido');
    const cov = Math.min(120, Math.max(1, Number(coverageDays) || 30));
    return this.tk.run(async (trx) => {
      const suf = 'COALESCE(rp.suf,1)';
      const bf = 'COALESCE(rp.bf,1)';
      // ADR-055 — divisor de la EXISTENCIA de este almacén (unidades nativas por caja). Distinto
      // de `bf` (base de Kepler por caja) en los almacenes de Wincaja. La demanda sí va con `bf`.
      const dbf = 'GREATEST(COALESCE(rp.display_bf, rp.bf, 1), 1)';
      const product = (await trx.raw(`
        SELECT pr.sku, pr.nombre, sup.name AS supplier_name,
               max(rp.bf) AS uxc, round(max(rp.caja_cost)::numeric, 2) AS caja_cost,
               round(max(rp.price_ratio)::numeric, 1) AS price_ratio,
               COALESCE(max(rp.unit_source), 'catalog') AS unit_source,
               round(max(rp.buy_rate)::numeric, 3) AS buy_rate,
               max(rp.last_purchase) AS last_purchase, max(rp.order_days) AS order_days
          FROM catalog.products pr
          JOIN analytics.replenishment_plan rp ON rp.tenant_id = pr.tenant_id AND rp.product_id = pr.id
          LEFT JOIN catalog.suppliers sup ON sup.tenant_id = pr.tenant_id AND sup.id = pr.supplier_id
         WHERE pr.tenant_id = :t AND pr.id = :pid
         GROUP BY pr.sku, pr.nombre, sup.name`, { t: tenantId, pid: productId })).rows[0] || null;

      const rows = (await trx.raw(`
        SELECT w.id AS warehouse_id, w.code AS warehouse_code, w.name AS warehouse_name,
               pr.supplier_id, round(COALESCE(rp.caja_cost, 0)::numeric, 2) AS unit_cost,
               NULL::text AS territory,
               round((rp.daily_pieces * 30 / (${suf} * ${bf}))::numeric, 1) AS venta_cajas,
               round((rp.stock_pz / ${dbf})::numeric, 1) AS existencia_cajas,
               round(rp.transit_cajas::numeric, 1) AS transito_cajas,
               ${segunReorden('rp.stock_pz', 'rop.reorder_point',
                 `round(GREATEST(0, rp.daily_pieces * COALESCE(rp.season_ratio,1) * :cov / (${suf} * ${bf}) - rp.stock_pz / ${dbf} - (${transitoDescontado('rp.transit_eff_cajas', 'rp.transit_cajas')}))::numeric, 1)`)} AS pedido_cajas,
               -- días = existencia en cajas ÷ venta diaria en cajas (las dos en la misma unidad)
               round((rp.stock_pz / ${dbf} * ${suf} * ${bf} / NULLIF(rp.daily_pieces, 0))::numeric, 0) AS cover_days
          FROM analytics.replenishment_plan rp
          JOIN commercial.warehouses w ON w.tenant_id = rp.tenant_id AND w.id = rp.warehouse_id
          JOIN catalog.products pr ON pr.tenant_id = rp.tenant_id AND pr.id = rp.product_id
          LEFT JOIN commercial.reorder_policy rop ON rop.tenant_id = rp.tenant_id AND rop.product_id = rp.product_id AND rop.warehouse_id = rp.warehouse_id
         WHERE rp.tenant_id = :t AND rp.product_id = :pid
           AND (rp.stock_pz > 0 OR rp.daily_pieces > 0 OR rp.transit_cajas > 0)
         ORDER BY rp.revenue30 DESC NULLS LAST, w.code`,
        { t: tenantId, pid: productId, cov })).rows;

      return { product, coverage_days: cov, rows };
    });
  }

  // ── RA-PRO.20 — Traspaso preciso (topología-aware) ────────────────────
  /**
   * Sugiere TRASPASOS CEDIS→sucursal para cubrir el déficit de cada sucursal con el stock
   * del CEDIS que la surte (warehouses.source_warehouse_id). Grano = (producto × sucursal
   * destino). Todo por almacén (usa la demanda LIMPIA de analytics.product_demand):
   *
   *   déficit_sucursal   = max(0, venta_diaria(sucursal) × cobertura − existencia(sucursal))   [piezas]
   *   disponible_cedis   = existencia del CEDIS del producto                                    [piezas]
   *   traspaso           = déficit × min(1, disponible_cedis / Σ déficit de las sucursales)     (reparto
   *                        proporcional cuando el CEDIS no alcanza para todas)
   *   faltante (comprar) = déficit − traspaso  (lo que el CEDIS no puede cubrir → compra, RA-PRO.17)
   *
   * Unidad de salida = CAJAS (÷uxc) valuada al costo REAL de compra (purchase_velocity), igual
   * que la compra sugerida — así traspaso y compra hablan el mismo idioma. NO usa cost_with_tax ×
   * piezas (costo mixto pieza/caja → valores inflados).
   */
  async transferPlan(q: TransferSuggestionQuery) {
    const tenantId = this.tenantCtx.requireTenantId();
    const cov = Math.min(120, Math.max(1, Number(q.coverage_days) || 30));
    const page = Math.max(1, Number(q.page) || 1);
    const pids = productIdsDe(q.product_ids);
    const cap = q.export || pids.length ? 100000 : 500;
    const pageSize = Math.min(cap, Math.max(1, Number(q.pageSize) || (q.export ? cap : 50)));
    return this.tk.run(async (trx) => {
      const binds: Record<string, unknown> = { t: tenantId, cov };
      const filters: string[] = ['bd.transfer_cjs > 0'];
      // `[ZN.3.3]` El destino sale del alcance, no del query a secas: `whIds` YA trae lo pedido
      // intersectado con lo permitido (acepta `warehouse_id`, `warehouse_ids` y el código).
      const whIds = await this.whIds(q);
      if (whIds) {
        if (!whIds.length) filters.push('false');
        else {
          const lista = whIds.map((_, i) => `:zw${i}`).join(',');
          // `[PQ.171]` Con la selección del Pedido (`warehouse_ids`) entra también lo que la sucursal
          // MANDA: su existencia baja por eso. Sin selección, el destino, como siempre. El reparto no
          // cambia: el window de `bd` corre antes de este WHERE, sobre la red entera.
          filters.push(q.warehouse_ids?.trim() ? `(bd.wh IN (${lista}) OR bd.src IN (${lista}))` : `bd.wh IN (${lista})`);
          whIds.forEach((w, i) => { binds[`zw${i}`] = w; });
        }
      }
      if (q.supplier_id && UUID_RX.test(q.supplier_id)) { filters.push('bd.supplier_id = :sid'); binds.sid = q.supplier_id; }
      if (q.category_id && UUID_RX.test(q.category_id)) { filters.push('bd.category_id = :cat'); binds.cat = q.category_id; }
      if (q.search && q.search.trim()) {
        // [BU.4.2] + código de barras del producto.
        const cb = sqlSkuPorCodigoDeBarrasNombrado('bd.sku', q.search, 'bu4');
        filters.push(`(bd.sku ILIKE :s OR bd.nombre ILIKE :s${cb ? ` OR ${cb.sql}` : ''})`); binds.s = `%${q.search.trim()}%`;
        if (cb) Object.assign(binds, cb.binds);
      }
      // Marca: el fact (replenishment_plan) no trae brand_id → acotamos el universo por product_id.
      let brandScope = '';
      if (q.brand_id && UUID_RX.test(q.brand_id)) { brandScope = ' AND rp.product_id IN (SELECT id FROM catalog.products WHERE tenant_id = :t AND brand_id = :bid)'; binds.bid = q.brand_id; }
      const where = filters.join(' AND ');

      // RA-PRO.31 — LEE del fact precomputado. Reparto proporcional del stock del CEDIS vía window
      // SUM (RA-PRO.29.1). suf/bf/caja_cost del fact.
      //
      // ADR-055 — TODO EL CÁLCULO VA EN CAJAS, no en "unidades de stock". Antes restaba la demanda
      // (que viene en la unidad BASE de Kepler) menos `stock_pz` (que en los almacenes de Wincaja
      // está en unidad de venta), y además comparaba el déficit del destino contra el stock del
      // CEDIS origen — que puede tener OTRA unidad nativa. La caja es la única unidad común entre
      // los dos ERPs, así que es la que hace el cálculo comparable Y la que se muestra.
      const cte = `WITH def AS (
        SELECT rp.warehouse_id AS wh, rp.source_warehouse_id AS src, rp.product_id, rp.sku, rp.nombre,
               rp.supplier_id, rp.category_id, rp.bf AS uxc, rp.caja_cost,
               -- [PQ.164] el factor de impuestos de la ficha: el VALOR va con impuestos; el costo
               -- unitario sin ellos, porque es el que se GUARDA en el renglon de la requisicion.
               ${FACTOR_IMP('ti')} AS imp_f,
               -- RA-PRO.41: el traspaso también anticipa la estación
               -- [PQ.200] suf puede ser menor que 1 (kg por bolsa de 250 g = 0.25): subirlo a 1 dividía de más.
               rp.daily_pieces * COALESCE(rp.season_ratio,1) * :cov / (COALESCE(NULLIF(rp.suf, 0), 1) * GREATEST(rp.bf,1)) AS dem_cjs,
               rp.stock_pz / GREATEST(COALESCE(rp.display_bf, rp.bf, 1), 1) AS stock_cjs,
               COALESCE(cs.stock_pz / GREATEST(COALESCE(cs.display_bf, cs.bf, 1), 1), 0) AS avail_cjs,
               -- U.2 — el traspaso resta DOS existencias, cada una con el divisor de SU almacén.
               -- Si cualquiera de los dos está contradicho por el costo de compra, la cantidad
               -- resultante no está en cajas y su valor no se publica. El veredicto viene en el
               -- fact, así que sale de las filas que esta query YA lee (rp = destino, cs = origen):
               -- cero joins nuevos. Joinear la vista dos veces costaba 29 s. Ver rungMedible().
               COALESCE(rp.rung_veredicto, cs.rung_veredicto)   AS rung_veredicto,
               (rp.rung_veredicto IS NOT NULL) AS rung_dest, (cs.rung_veredicto IS NOT NULL) AS rung_src,
               -- La misma existencia leída con el divisor que el ÁRBITRO deduce del costo pagado.
               -- Sirve para contar lo que este plan NO PUEDE mostrar (abajo).
               rp.stock_pz / GREATEST(rp.rung_bf_esperado, 1) AS stock_cjs_arb
          FROM analytics.replenishment_plan rp
          LEFT JOIN analytics.replenishment_plan cs
                 ON cs.tenant_id = rp.tenant_id AND cs.warehouse_id = rp.source_warehouse_id AND cs.product_id = rp.product_id${JOIN_IMP('rp.warehouse_id', 'rp.sku', 'ti')}
         WHERE rp.tenant_id = :t AND rp.source_warehouse_id IS NOT NULL${brandScope}
      ),
      dx AS (
        -- U.2 — EL LADO INVISIBLE. Cuando el divisor del destino sale CHICO (x1_inflada), la
        -- existencia se lee ~16× más grande, el déficit da 0 y la fila **nunca entra al plan**:
        -- no hay cifra que retener porque no hay renglón. Medido en prod: 19 traspasos que el
        -- árbitro sí pediría, ausentes hoy (y 67 al revés — ésos sí salen, marcados). Se cuenta
        -- con un window ANTES del filtro de abajo, que es lo único que ve el resto de la query.
        SELECT *,
               GREATEST(0, dem_cjs - stock_cjs) AS deficit_cjs,
               count(*) FILTER (
                 WHERE rung_dest AND dem_cjs - stock_cjs <= 0 AND dem_cjs - stock_cjs_arb > 0
               ) OVER () AS omitidos
          FROM def
      ),
      bd AS (
        SELECT wh, src, product_id, sku, nombre, supplier_id, category_id, uxc, caja_cost, imp_f, deficit_cjs,
               rung_veredicto, rung_dest, rung_src, omitidos,
               deficit_cjs * LEAST(1.0, CASE WHEN SUM(deficit_cjs) OVER (PARTITION BY src, product_id) > 0
                                             THEN avail_cjs / SUM(deficit_cjs) OVER (PARTITION BY src, product_id) ELSE 0 END) AS transfer_cjs
          FROM dx WHERE deficit_cjs > 0
      )`;
      const from = `
        FROM bd
        JOIN commercial.warehouses dw ON dw.tenant_id = :t AND dw.id = bd.wh
        JOIN commercial.warehouses sw ON sw.tenant_id = :t AND sw.id = bd.src
        LEFT JOIN catalog.suppliers sup ON sup.tenant_id = :t AND sup.id = bd.supplier_id
        WHERE ${where}`;

      const crudas = (await trx.raw(`
        ${cte}
        ${aProductos(`SELECT bd.product_id, bd.sku, bd.nombre,
               bd.wh AS to_warehouse_id, dw.code AS to_code, dw.name AS to_name,
               bd.src AS from_warehouse_id, sw.code AS from_code,
               sup.name AS supplier_name,
               bd.uxc,
               -- Las cantidades ya vienen en CAJAS; la equivalencia en unidades base se DERIVA
               -- (× uxc), no al revés. Antes el cálculo era en unidades crudas y las cajas eran
               -- el derivado — que es justo lo que mezclaba las unidades de los dos ERPs.
               round((bd.deficit_cjs * bd.uxc)::numeric, 0) AS deficit_pieces,
               round(bd.deficit_cjs::numeric, 1) AS deficit_cajas,
               round((bd.transfer_cjs * bd.uxc)::numeric, 0) AS transfer_pieces,
               round(bd.transfer_cjs::numeric, 1) AS transfer_cajas,
               round(GREATEST(0, (bd.deficit_cjs - bd.transfer_cjs) * bd.uxc)::numeric, 0) AS shortfall_pieces,
               round(bd.caja_cost::numeric, 4) AS unit_cost,
               round((bd.caja_cost * bd.imp_f)::numeric, 4) AS unit_cost_ci,
               -- U.2 — sólo se valúa el traspaso cuyos DOS almacenes tienen el peldaño verificado.
               CASE WHEN bd.rung_veredicto IS NULL
                    THEN round((bd.transfer_cjs * bd.caja_cost * bd.imp_f)::numeric, 2) END AS transfer_value,
               bd.rung_veredicto,
               CASE WHEN bd.rung_dest AND bd.rung_src THEN 'ambos'
                    WHEN bd.rung_dest THEN 'destino' WHEN bd.rung_src THEN 'origen' END AS rung_lado,
               COUNT(*) OVER() AS _total,
               ROUND(SUM(bd.transfer_cjs * bd.caja_cost * bd.imp_f) FILTER (WHERE bd.rung_veredicto IS NULL) OVER()::numeric, 2) AS _total_valor,
               ROUND(SUM(bd.transfer_cjs) OVER()::numeric, 0) AS _total_cajas,
               COUNT(*) FILTER (WHERE bd.rung_veredicto IS NOT NULL) OVER() AS _sin_medir,
               MAX(bd.omitidos) OVER() AS _omitidos
        ${from}`,
          '(bd.rung_veredicto IS NULL) DESC, bd.transfer_cjs * bd.caja_cost DESC',
          `LIMIT ${pageSize} OFFSET ${(page - 1) * pageSize}`, pids, binds)}`, binds)).rows;

      const agg: Record<string, unknown> = crudas[0] || {};
      const rows = filasDeProductos(crudas);
      return {
        total: Number(agg._total || 0),
        total_valor: Number(agg._total_valor || 0),
        total_cajas: Number(agg._total_cajas || 0),
        // U.2 — `filas` = traspasos LISTADOS cuya cantidad sale de un divisor que el costo
        // contradice (su $ queda retenido). `omitidos` = traspasos que NO están en esta lista
        // porque el divisor hace ver la sucursal abastecida: ésos no se pueden marcar, sólo contar.
        unit_rung: { filas: Number(agg._sin_medir || 0), omitidos: Number(agg._omitidos || 0) },
        page, pageSize, coverage_days: cov, rows,
      };
    });
  }

  // ── RA-PRO.19 — Sobrestock (capital inmovilizado) ─────────────────────
  /**
   * Productos con stock por ENCIMA de `over_days` de cobertura, por almacén, con el CAPITAL
   * INMOVILIZADO ($). Topología-aware: una sucursal se mide contra SU venta; el CEDIS contra
   * la DEMANDA DE RED (Σ de las sucursales que surte) — si no, el hub (venta directa ≈ 0)
   * saldría 100% sobrestockeado cuando en realidad es buffer de distribución.
   *
   *   demanda_efectiva = sucursal→su venta diaria · CEDIS→Σ venta diaria de sus sucursales
   *   excedente_pz     = max(0, existencia − demanda_efectiva × over_days)
   *   inmovilizado     = (excedente_pz / uxc) × costo_real_de_caja   (mismo costo que compra/traspaso)
   */
  async overstockList(q: OverstockQuery) {
    const tenantId = this.tenantCtx.requireTenantId();
    const over = Math.min(365, Math.max(7, Number(q.over_days) || 90));
    const page = Math.max(1, Number(q.page) || 1);
    const pids = productIdsDe(q.product_ids);
    const cap = q.export || pids.length ? 100000 : 500;
    const pageSize = Math.min(cap, Math.max(1, Number(q.pageSize) || (q.export ? cap : 50)));
    return this.tk.run(async (trx) => {
      const binds: Record<string, unknown> = { t: tenantId, over };
      const filters: string[] = ['ov.surplus_cjs > 0'];
      // `[ZN.3.3]` idem transferPlan: el almacén lo decide el alcance.
      const whIds = await this.whIds(q);
      if (whIds) {
        if (!whIds.length) filters.push('false');
        else {
          filters.push(`ov.wh IN (${whIds.map((_, i) => `:zw${i}`).join(',')})`);
          whIds.forEach((w, i) => { binds[`zw${i}`] = w; });
        }
      }
      if (q.supplier_id && UUID_RX.test(q.supplier_id)) { filters.push('ov.supplier_id = :sid'); binds.sid = q.supplier_id; }
      if (q.category_id && UUID_RX.test(q.category_id)) { filters.push('ov.category_id = :cat'); binds.cat = q.category_id; }
      if (q.search && q.search.trim()) {
        // [BU.4.2] + código de barras del producto.
        const cb = sqlSkuPorCodigoDeBarrasNombrado('ov.sku', q.search, 'bu4');
        filters.push(`(ov.sku ILIKE :s OR ov.nombre ILIKE :s${cb ? ` OR ${cb.sql}` : ''})`); binds.s = `%${q.search.trim()}%`;
        if (cb) Object.assign(binds, cb.binds);
      }
      // Marca: el fact (replenishment_plan) no trae brand_id → acotamos el universo por product_id.
      let brandScope = '';
      if (q.brand_id && UUID_RX.test(q.brand_id)) { brandScope = ' AND rp.product_id IN (SELECT id FROM catalog.products WHERE tenant_id = :t AND brand_id = :bid)'; binds.bid = q.brand_id; }
      const where = filters.join(' AND ');

      // RA-PRO.31 — LEE del fact precomputado (analytics.replenishment_plan) en vez de recomputar
      // ur/dem/stk/econ/eff (el runner lo refresca). suf/bf/caja_cost/eff_daily ya vienen resueltos.
      // Universo = sucursales (source set) + hubs reales (is_hub), SOLO con demanda (eff_daily>0);
      // el stock sin venta va a la pestaña "Stock muerto", no a sobrestock. eff_daily en el fact es
      // demanda en PIEZAS → /suf = unidades de stock/día (igual que el recompute ov.eff_daily).
      // ADR-055 — en CAJAS, por la misma razón que transferPlan: `stock_pz` viene en la unidad
      // nativa del almacén (paquetes en Wincaja) y `eff_daily` en la unidad base de Kepler, así que
      // la resta cruda mezclaba unidades y marcaba sobrestock donde no había (o lo escondía).
      const cte = `WITH ov AS (
        SELECT rp.warehouse_id AS wh, rp.product_id, rp.sku, rp.nombre, rp.supplier_id, rp.category_id,
               rp.bf AS uxc, rp.caja_cost * ${FACTOR_IMP('oi')} AS caja_cost, rp.source_warehouse_id,   -- [PQ.164] con impuestos
               rp.eff_daily * COALESCE(rp.season_ratio,1) / (COALESCE(NULLIF(rp.suf, 0), 1) * GREATEST(rp.bf,1)) AS eff_daily_cjs,
               rp.stock_pz / GREATEST(COALESCE(rp.display_bf, rp.bf, 1), 1) AS on_hand_cjs,
               -- RA-PRO.41: el sobrestock se mide contra la demanda del HORIZONTE (un SKU navideño con
               -- pila en noviembre no es sobrestock; el mismo en enero sí).
               GREATEST(0, rp.stock_pz / GREATEST(COALESCE(rp.display_bf, rp.bf, 1), 1)
                           - rp.eff_daily * COALESCE(rp.season_ratio,1) * :over / (COALESCE(NULLIF(rp.suf, 0), 1) * GREATEST(rp.bf,1))) AS surplus_cjs,
               -- U.2 — el excedente resta existencia (divisor del almacén) menos demanda (peldaño
               -- base): si el costo de compra contradice ese divisor, el excedente no es una
               -- cantidad de cajas y no se puede valuar. Se declara, no se dibuja en cero.
               -- Columna del fact → sin joins (la vista auditable cuesta 8-25 s, ver rungMedible()).
               rp.rung_veredicto, rp.rung_arbitrado * ${FACTOR_IMP('oi')} AS rung_arbitrado
          FROM analytics.replenishment_plan rp${JOIN_IMP('rp.warehouse_id', 'rp.sku', 'oi')}
         WHERE rp.tenant_id = :t AND (rp.source_warehouse_id IS NOT NULL OR rp.is_hub) AND rp.eff_daily > 0${brandScope}
      )`;
      const from = `
        FROM ov
        JOIN commercial.warehouses w ON w.tenant_id = :t AND w.id = ov.wh
        LEFT JOIN catalog.suppliers sup ON sup.tenant_id = :t AND sup.id = ov.supplier_id
        WHERE ${where}`;

      const crudas = (await trx.raw(`
        ${cte}
        ${aProductos(`SELECT ov.product_id, ov.sku, ov.nombre,
               ov.wh AS warehouse_id, w.code AS warehouse_code, w.name AS warehouse_name,
               (w.source_warehouse_id IS NULL) AS is_hub,
               sup.name AS supplier_name, ov.uxc,
               round((ov.on_hand_cjs * ov.uxc)::numeric, 0) AS on_hand_pieces,
               round(ov.on_hand_cjs::numeric, 1) AS on_hand_cajas,
               round(ov.surplus_cjs::numeric, 1) AS surplus_cajas,
               round((ov.surplus_cjs * ov.uxc)::numeric, 0) AS surplus_pieces,
               CASE WHEN ov.eff_daily_cjs > 0 THEN round((ov.on_hand_cjs / ov.eff_daily_cjs)::numeric, 0) END AS days_on_hand,
               round(ov.caja_cost::numeric, 4) AS unit_cost,
               -- U.2 — capital inmovilizado sólo donde el peldaño está verificado.
               CASE WHEN ov.rung_veredicto IS NULL
                    THEN round((ov.surplus_cjs * ov.caja_cost)::numeric, 2) END AS immobilized_value,
               ov.rung_veredicto, round(ov.rung_arbitrado::numeric, 2) AS rung_arbitrado,
               COUNT(*) OVER() AS _total,
               ROUND(SUM(ov.surplus_cjs * ov.caja_cost) FILTER (WHERE ov.rung_veredicto IS NULL) OVER()::numeric, 2) AS _total_valor,
               ROUND(SUM(ov.surplus_cjs) OVER()::numeric, 0) AS _total_cajas,
               COUNT(*) FILTER (WHERE ov.rung_veredicto IS NOT NULL) OVER() AS _sin_medir
        ${from}`,
          '(ov.rung_veredicto IS NULL) DESC, ov.surplus_cjs * ov.caja_cost DESC',
          `LIMIT ${pageSize} OFFSET ${(page - 1) * pageSize}`, pids, binds)}`, binds)).rows;

      const agg: Record<string, unknown> = crudas[0] || {};
      const rows = filasDeProductos(crudas);
      return {
        total: Number(agg._total || 0),
        total_valor: Number(agg._total_valor || 0),
        total_cajas: Number(agg._total_cajas || 0),
        // U.2 — filas cuyo excedente sale de un divisor que el costo de compra contradice.
        unit_rung: { filas: Number(agg._sin_medir || 0) },
        page, pageSize, over_days: over, rows,
      };
    });
  }

  // ── RA-PRO.8 — Worklist "Qué toca" (ciclos de reabasto) ───────────────
  /**
   * Lista, por (almacén × proveedor) con canal ACTIVO, cuándo toca el próximo pedido
   * (next_due) y el sugerido con horizonte de ciclo: objetivo = demanda_diaria ×
   * (cadencia + lead) + colchón; el lead efectivo de un traspaso es ~1d (interno).
   * Agrega el sugerido de todos los SKUs del proveedor en ese almacén. Solo canales
   * activos (última entrega ≤ 2× cadencia) para no arrastrar proveedores muertos.
   * Scopeado por warehouse_ids (territorio del analista).
   */
  async worklist(q: WorklistQuery) {
    const tenantId = this.tenantCtx.requireTenantId();
    const page = Math.max(1, Number(q.page) || 1);
    const pageSize = Math.min(500, Math.max(1, Number(q.pageSize) || 200));
    const whIds = await this.whIds(q);
    return this.tk.run(async (trx) => {
      // `[RA.VA.2]` LA EXISTENCIA DEL CICLO SALE DEL FACT, NO DE LA COPIA `commercial.stock`.
      //
      // Acá vivía `COALESCE(s.quantity,0)-COALESCE(s.reserved_quantity,0)` — la copia que
      // **ADR-055 retiró del motor por medición** (contra el POS vivo, 2026-09-02: la vista
      // acierta 100.0 % y la copia 91.0 %, 15,324 unidades de error, porque su importer es un
      // delta contra un snapshot en disco que se desincroniza y deja fantasmas para siempre).
      // `worklist` nunca se mudó, así que la pestaña «Ciclo» contaba una existencia y la grilla
      // de al lado otra, en la MISMA pantalla.
      //
      // Medido contra prod el 2026-10-15, sobre los 36,048 pares con política de reorden:
      //     copia  2,663,275 pz        fact  2,855,692 pz     error absoluto 316,169 pz (−6.7 %)
      //     bajo reorden: 21,781 (copia) contra 21,729 (fact) — no es la misma lista de compra
      //
      // ⚠️ `reserved_quantity` se pierde y está medido: **1 fila, 15 piezas** en toda la base.
      // El fact no lleva reservas; cambiar 316,169 piezas de error por 15 de reserva es el trato.
      const oh = 'COALESCE(rpl.stock_pz,0)';
      const it = this.transitDescuento();   // `[RA.TR]` hoy: 0 — ver transito.ts
      // Base GLOBAL (como "Objetivo" de Existencia Crítica): el sugerido llena hasta el
      // nivel elegido (cadencia/máximo/reorden/mínimo) con la MISMA fórmula que criticalStock
      // (que alimenta el drill) → la columna "Costo est." y el detalle SIEMPRE coinciden y
      // reaccionan al filtro base. La cadencia sigue mandando el "cuándo" (next_due).
      const basis = this.basis(q.target_basis);
      // RA-PRO.13 — base 'cadence' (default de la pantalla): llena SOLO para el ciclo del
      // proveedor (demanda × (cadencia + lead) + safety), no hasta el máximo — que en artículos
      // lumpy (globos, CV alto) es ~1 año de cobertura e infla el pedido 5-10x. Misma fórmula
      // que criticalStock (helper cadenceTarget()). ⚠️ `cadenceTarget()` nombra los alias `rc` y
      // `sup`, así que el agregado los conserva aunque ya no sea una LATERAL (ver [RA-CICLO.2]
      // abajo): mientras los dos lean la misma álgebra, el total y el drill cuadran.
      const target = basis === 'cadence' ? this.cadenceTarget() : this.targetCol(basis);
      const sug = `GREATEST(0, ${target} - ${oh} - ${it})`;
      // `[RA.VA.3]` EL COSTO DEL CICLO ES EL DE KEPLER, EL MISMO QUE LA GRILLA.
      //
      // Acá estaba `COALESCE(pr.cost_with_tax, pr.cost_base, 0)` — el costo de CATÁLOGO que
      // **RA-PRO.46 ya había retirado** de la grilla y del pedido ("leerlo de Kepler sacó $1.1M
      // de costo inventado del catálogo"). Resultado: el mismo inventario valía distinto arriba
      // y abajo de la misma pantalla.
      //
      // Medido contra prod el 2026-10-15, 6,401 productos:
      //     catálogo $315,617.32/pz   ·   Kepler $282,757.11/pz   →  **sesgo +11.62 %**
      //     4,802 de 6,401 (75.0 %) se separan más del 5 %
      // Y en el sugerido del propio panel (base máximo, 36,048 pares):
      //     $48,569,479  →  $42,764,483   (−$5,804,996, −12.0 %)
      //
      // ⚠️ `sug` viaja en la unidad NATIVA del almacén (sale de `reorder_policy`, que se deriva
      // de la misma vista de existencia), así que el costo tiene que ser por unidad nativa:
      // `caja_cost / display_bf` — exactamente la división con la que el fact valúa la
      // existencia (`stock_pz / display_bf * caja_cost`). Dividir por `bf` acá daría el costo
      // de la unidad BASE de Kepler, que en Wincaja no es la nativa (ADR-055).
      // El catálogo queda de respaldo para los pares sin fila en el fact: 456 pares quedan en
      // costo 0 con las dos fórmulas, así que el respaldo no tapa ningún hueco nuevo.
      // [PQ.164] Con impuestos. `cost_with_tax` del catálogo YA los trae (cost_with_tax = u1_cost × (1+imp)):
      // no se multiplica — antes era la caída que mezclaba con y sin dentro de una cifra sin IVA (PQ.161 #3).
      const cost = `COALESCE(rpl.caja_cost / NULLIF(GREATEST(COALESCE(rpl.display_bf, rpl.bf, 1), 1), 0) * ${FACTOR_IMP('ci')}, pr.cost_with_tax, pr.cost_base * ${FACTOR_IMP('ci')}, 0)`;
      // RA-PRO.12 — categoría de compra: el agg (n_skus/sugerido) solo cuenta productos de la categoría.
      const catFrag = q.category_id && UUID_RX.test(q.category_id) ? 'AND pr.category_id = :cat' : '';

      const filters: string[] = [
        `rc.tenant_id = :t`,
        `rc.cadence_days IS NOT NULL`,
        // Activo = recibió dentro de 2×cadencia O de los últimos 60d (piso). Sin el piso, un canal
        // MUY vencido (dejó de comprar, ej. GONAC PH 7 semanas) cae fuera y se esconde justo cuando
        // más urge — dejando solo el traspaso chico. El piso lo mantiene visible como vencido.
        `rc.last_delivery_date >= CURRENT_DATE - GREATEST(rc.cadence_days*2, 60)::int`,
        // `[PQ.145]` El proveedor que Kepler marcó «no usar» no se ofrece (ver proveedor-no-pedible.ts).
        proveedorPedibleSql('sup'),
      ];
      const binds: Record<string, unknown> = { t: tenantId };
      if (whIds) {
        if (!whIds.length) filters.push('false');
        else { filters.push(`rc.warehouse_id IN (${whIds.map((_, i) => `:w${i}`).join(',')})`); whIds.forEach((w, i) => { binds[`w${i}`] = w; }); }
      }
      if (q.via && ['purchase', 'transfer'].includes(q.via)) { filters.push(`rc.via = :via`); binds.via = q.via; }
      if (q.status === 'due') filters.push(`rc.next_due_date <= CURRENT_DATE`);
      if (q.search && q.search.trim()) { filters.push(`sup.name ILIKE :s`); binds.s = `%${q.search.trim()}%`; }
      if (catFrag) {
        filters.push(`EXISTS (SELECT 1 FROM commercial.reorder_policy rpc JOIN catalog.products prc ON prc.tenant_id=rpc.tenant_id AND prc.id=rpc.product_id WHERE rpc.tenant_id=rc.tenant_id AND rpc.warehouse_id=rc.warehouse_id AND prc.supplier_id=rc.supplier_id AND prc.category_id=:cat AND prc.activo=true)`);
        binds.cat = q.category_id;
      }
      const where = filters.join(' AND ');

      const rows = (await trx.raw(`
        -- [RA-CICLO.2] El agregado se calcula UNA vez por (almacén, proveedor), no una vez por
        -- renglón. Acá vivía un LEFT JOIN LATERAL: por CADA canal recorría la política de reorden
        -- del almacén ENTERO y recién después filtraba por proveedor a través del join de
        -- productos, así que el mismo almacén se barría tantas veces como proveedores tuviera.
        -- Medido contra prod el 2026-10-08, los 737 canales de compra: 3,330 ms --> 251 ms.
        -- La reescritura se CRUZO con la vieja antes de reemplazarla, no después: sobre los
        -- 1,836 canales de las dos vías, 0 difieren en n_skus, 0 en n_below y 0 en costo, con
        -- el mismo total ($6,475,548). Una consulta que da otro número no es más rápida: es otra.
        -- cadenceTarget() se sigue usando TAL CUAL --necesita los alias rc y sup-- para que
        -- el "Sugerido" del Ciclo y el del Pedido salgan de la misma álgebra y no de dos copias.
        WITH canales AS (
          SELECT rc.*
            FROM commercial.replenishment_channel rc
            LEFT JOIN catalog.suppliers sup ON sup.tenant_id=rc.tenant_id AND sup.id=rc.supplier_id
           WHERE ${where}
        ),
        agg AS (
          SELECT warehouse_id, supplier_id,
                 count(*)::int n_skus,
                 count(*) FILTER (WHERE below)::int n_below,
                 COALESCE(SUM(sug),0)::numeric AS suggested_qty,
                 COALESCE(ROUND(SUM(sug*unit_cost)::numeric,2),0) AS suggested_cost
            FROM (
              SELECT rc.warehouse_id, rc.supplier_id,
                     (${oh} <= rp.reorder_point) AS below, ${sug} AS sug, ${cost} AS unit_cost
                FROM canales rc
                LEFT JOIN catalog.suppliers sup ON sup.tenant_id=rc.tenant_id AND sup.id=rc.supplier_id
                JOIN catalog.products pr ON pr.tenant_id=rc.tenant_id
                     AND pr.supplier_id=rc.supplier_id AND pr.activo=true ${catFrag}
                JOIN commercial.reorder_policy rp ON rp.tenant_id=rc.tenant_id
                     AND rp.warehouse_id=rc.warehouse_id AND rp.product_id=pr.id
                -- [RA.VA.2] commercial.stock ya NO se une acá: la existencia sale de rpl.
                -- Se quita el join además de dejar de leerlo, para que nadie lo vuelva a usar
                -- sin pasar por la medición de arriba.
                LEFT JOIN analytics.inventory_health ih ON ih.tenant_id=rp.tenant_id AND ih.warehouse_id=rp.warehouse_id AND ih.product_id=rp.product_id
                LEFT JOIN analytics.replenishment_plan rpl ON rpl.tenant_id=rp.tenant_id AND rpl.warehouse_id=rp.warehouse_id AND rpl.product_id=rp.product_id${JOIN_IMP('rp.warehouse_id', 'pr.sku', 'ci')}
            ) x
           GROUP BY 1, 2
        )
        SELECT rc.warehouse_id, w.code AS warehouse_code, w.name AS warehouse_name,
               rc.supplier_id, sup.name AS supplier_name,
               rc.via, rc.source_warehouse_id, srcw.code AS source_warehouse_code,
               rc.cadence_days, rc.health_band, rc.last_delivery_date, rc.next_due_date,
               (rc.next_due_date - CURRENT_DATE)::int AS days_to_due,
               COALESCE(rc.lead_time_days, sup.lead_time_days) AS lead_time_days,
               -- ⚠️ El LATERAL siempre devolvía UN renglón (un count() sobre vacío es 0); un LEFT
               -- JOIN sobre un GROUP BY devuelve NULL. Sin estos COALESCE un canal sin productos
               -- pasaría de "0 SKUs" a "—", que es otra afirmación.
               COALESCE(agg.n_skus, 0) AS n_skus, COALESCE(agg.n_below, 0) AS n_below,
               COALESCE(agg.suggested_qty, 0) AS suggested_qty, COALESCE(agg.suggested_cost, 0) AS suggested_cost
          FROM canales rc
          JOIN commercial.warehouses w ON w.tenant_id=rc.tenant_id AND w.id=rc.warehouse_id
          LEFT JOIN catalog.suppliers sup ON sup.tenant_id=rc.tenant_id AND sup.id=rc.supplier_id
          LEFT JOIN commercial.warehouses srcw ON srcw.tenant_id=rc.tenant_id AND srcw.id=rc.source_warehouse_id
          LEFT JOIN agg ON agg.warehouse_id=rc.warehouse_id AND agg.supplier_id=rc.supplier_id
         ORDER BY rc.next_due_date ASC NULLS LAST, COALESCE(agg.suggested_cost, 0) DESC
         LIMIT ${pageSize} OFFSET ${(page - 1) * pageSize}`, binds)).rows;

      const kpi = (await trx.raw(`
        SELECT count(*)::int total,
               count(*) FILTER (WHERE rc.next_due_date < CURRENT_DATE)::int vencidos,
               count(*) FILTER (WHERE rc.next_due_date = CURRENT_DATE)::int hoy,
               count(*) FILTER (WHERE rc.next_due_date > CURRENT_DATE AND rc.next_due_date <= CURRENT_DATE + 7)::int prox7,
               -- [PQ.5] El comprador piensa en PROVEEDORES, no en canales (proveedor × sucursal):
               -- medido el 2026-10-23, 1,049 canales de compra para 301 proveedores. El aviso de
               -- Pedido dice «te toca pedirle a N proveedores», y ese N es éste.
               count(DISTINCT rc.supplier_id) FILTER (WHERE rc.next_due_date < CURRENT_DATE)::int prov_vencidos,
               count(DISTINCT rc.supplier_id) FILTER (WHERE rc.next_due_date = CURRENT_DATE)::int prov_hoy,
               COALESCE(SUM(rc.cadence_days),0) AS _dummy
          FROM commercial.replenishment_channel rc
          LEFT JOIN catalog.suppliers sup ON sup.tenant_id=rc.tenant_id AND sup.id=rc.supplier_id
         WHERE ${where}`, binds)).rows[0];

      return { total: Number(kpi.total), vencidos: Number(kpi.vencidos), hoy: Number(kpi.hoy), prox7: Number(kpi.prox7),
        prov_vencidos: Number(kpi.prov_vencidos), prov_hoy: Number(kpi.prov_hoy), page, pageSize, rows };
    });
  }

  /**
   * `[PQ.4]` LA AGENDA: una fila por PROVEEDOR, no por canal.
   *
   * El comprador pregunta «¿a quién le toca?» y el `worklist` contesta en canales (proveedor ×
   * sucursal): 1,049 filas de compra para 301 proveedores, medido el 2026-10-23 — y la pestaña
   * las pedía de a 500 sin decir que se topaba. Acá el universo cabe entero (301) y cada fila
   * dice cuándo toca (la fecha más urgente de sus canales), en qué sucursales, cuánto sugiere
   * el motor sumando sus canales y cuántos SKUs tiene bajo reorden.
   *
   * ⚠️ Misma álgebra que `worklist`: mismos filtros (`where`), mismo `agg`. Si esto diera otro
   * sugerido que la vista por canal, serían dos números para el mismo hecho. Se reusa el SQL
   * por composición, no copiándolo.
   */
  async worklistProveedores(q: WorklistQuery): Promise<WorklistProveedoresResponse> {
    const tenantId = this.tenantCtx.requireTenantId();
    const whIds = await this.whIds(q);
    return this.tk.run(async (trx) => {
      const oh = 'COALESCE(rpl.stock_pz,0)';
      const it = this.transitDescuento();
      const basis = this.basis(q.target_basis);
      const target = basis === 'cadence' ? this.cadenceTarget() : this.targetCol(basis);
      const sug = `GREATEST(0, ${target} - ${oh} - ${it})`;
      // [PQ.164] Con impuestos. `cost_with_tax` del catálogo YA los trae (cost_with_tax = u1_cost × (1+imp)):
      // no se multiplica — antes era la caída que mezclaba con y sin dentro de una cifra sin IVA (PQ.161 #3).
      const cost = `COALESCE(rpl.caja_cost / NULLIF(GREATEST(COALESCE(rpl.display_bf, rpl.bf, 1), 1), 0) * ${FACTOR_IMP('ci')}, pr.cost_with_tax, pr.cost_base * ${FACTOR_IMP('ci')}, 0)`;
      const catFrag = q.category_id && UUID_RX.test(q.category_id) ? 'AND pr.category_id = :cat' : '';
      const filters: string[] = [
        `rc.tenant_id = :t`,
        `rc.cadence_days IS NOT NULL`,
        `rc.last_delivery_date >= CURRENT_DATE - GREATEST(rc.cadence_days*2, 60)::int`,
        // `[PQ.145]` Mismo corte que `worklist`: las dos vistas del Ciclo listan los mismos canales.
        proveedorPedibleSql('sup'),
      ];
      const binds: Record<string, unknown> = { t: tenantId };
      if (whIds) {
        if (!whIds.length) filters.push('false');
        else { filters.push(`rc.warehouse_id IN (${whIds.map((_, i) => `:w${i}`).join(',')})`); whIds.forEach((w, i) => { binds[`w${i}`] = w; }); }
      }
      if (q.via && ['purchase', 'transfer'].includes(q.via)) { filters.push(`rc.via = :via`); binds.via = q.via; }
      if (q.status === 'due') filters.push(`rc.next_due_date <= CURRENT_DATE`);
      if (q.search && q.search.trim()) { filters.push(`sup.name ILIKE :s`); binds.s = `%${q.search.trim()}%`; }
      if (catFrag) {
        filters.push(`EXISTS (SELECT 1 FROM commercial.reorder_policy rpc JOIN catalog.products prc ON prc.tenant_id=rpc.tenant_id AND prc.id=rpc.product_id WHERE rpc.tenant_id=rc.tenant_id AND rpc.warehouse_id=rc.warehouse_id AND prc.supplier_id=rc.supplier_id AND prc.category_id=:cat)`);
        binds.cat = q.category_id;
      }
      const where = filters.join(' AND ');
      const rows = (await trx.raw(`
        WITH canales AS (
          SELECT rc.*
            FROM commercial.replenishment_channel rc
            LEFT JOIN catalog.suppliers sup ON sup.tenant_id=rc.tenant_id AND sup.id=rc.supplier_id
           WHERE ${where}
        ),
        agg AS (
          SELECT warehouse_id, supplier_id,
                 count(*)::int n_skus,
                 count(*) FILTER (WHERE below)::int n_below,
                 COALESCE(ROUND(SUM(sug*unit_cost)::numeric,2),0) AS suggested_cost
            FROM (
              SELECT rc.warehouse_id, rc.supplier_id,
                     (${oh} <= rp.reorder_point) AS below, ${sug} AS sug, ${cost} AS unit_cost
                FROM canales rc
                LEFT JOIN catalog.suppliers sup ON sup.tenant_id=rc.tenant_id AND sup.id=rc.supplier_id
                JOIN catalog.products pr ON pr.tenant_id=rc.tenant_id
                     AND pr.supplier_id=rc.supplier_id AND pr.activo=true ${catFrag}
                JOIN commercial.reorder_policy rp ON rp.tenant_id=rc.tenant_id
                     AND rp.warehouse_id=rc.warehouse_id AND rp.product_id=pr.id
                LEFT JOIN analytics.inventory_health ih ON ih.tenant_id=rp.tenant_id AND ih.warehouse_id=rp.warehouse_id AND ih.product_id=rp.product_id
                LEFT JOIN analytics.replenishment_plan rpl ON rpl.tenant_id=rp.tenant_id AND rpl.warehouse_id=rp.warehouse_id AND rpl.product_id=rp.product_id${JOIN_IMP('rp.warehouse_id', 'pr.sku', 'ci')}
            ) x
           GROUP BY 1, 2
        )
        SELECT rc.supplier_id, sup.name AS supplier_name,
               count(*)::int AS n_canales,
               count(*) FILTER (WHERE rc.next_due_date < CURRENT_DATE)::int AS n_vencidos,
               count(*) FILTER (WHERE rc.next_due_date = CURRENT_DATE)::int AS n_hoy,
               count(*) FILTER (WHERE rc.next_due_date > CURRENT_DATE AND rc.next_due_date <= CURRENT_DATE + 7)::int AS n_prox7,
               min(rc.next_due_date) AS next_due_date,
               (min(rc.next_due_date) - CURRENT_DATE)::int AS days_to_due,
               max(rc.last_delivery_date) AS last_delivery_date,
               ROUND(AVG(rc.cadence_days)::numeric, 1) AS cadence_days,
               COALESCE(MAX(COALESCE(rc.lead_time_days, sup.lead_time_days)), NULL) AS lead_time_days,
               -- Las sucursales que TOCAN (vencidas u hoy), con su id para que «Armar» las deje puestas.
               COALESCE(json_agg(json_build_object('id', w.id, 'code', w.code, 'days_to_due', (rc.next_due_date - CURRENT_DATE)::int)
                 ORDER BY rc.next_due_date) FILTER (WHERE rc.next_due_date <= CURRENT_DATE), '[]'::json) AS sucursales_tocan,
               COALESCE(SUM(agg.n_skus), 0)::int AS n_skus,
               COALESCE(SUM(agg.n_below), 0)::int AS n_below,
               COALESCE(SUM(agg.suggested_cost), 0)::numeric AS suggested_cost
          FROM canales rc
          JOIN commercial.warehouses w ON w.tenant_id=rc.tenant_id AND w.id=rc.warehouse_id
          LEFT JOIN catalog.suppliers sup ON sup.tenant_id=rc.tenant_id AND sup.id=rc.supplier_id
          LEFT JOIN agg ON agg.warehouse_id=rc.warehouse_id AND agg.supplier_id=rc.supplier_id
         GROUP BY rc.supplier_id, sup.name
         ORDER BY min(rc.next_due_date) ASC NULLS LAST, SUM(agg.suggested_cost) DESC NULLS LAST
         LIMIT 1000`, binds)).rows;
      return { total: rows.length, rows };
    });
  }

  // ── Stock muerto / SIN rotación (mostrar TODO lo no reabastecible) ─────
  /**
   * TODO producto activo SIN política de reorden en el almacén → no rota (0 demanda →
   * import-computed-reorder no le genera política), por eso NO aparece en Existencia
   * Crítica. Muestra TODOS (no solo los que tienen existencia): con stock = capital
   * inmovilizado; sin stock = descontinuado / nunca surtido. `last_activity` = última
   * venta o movimiento en ESE almacén (el "desde cuándo"); NULL = nunca tuvo actividad
   * → el front cae a `created_at` ("alta en catálogo"). Ancla en catalog.products ×
   * almacén gestionado (NO en stock, para no perder los de 0 existencia). Excluye ghosts
   * sin SKU (fantasmas pre-Kepler, ruido). Respeta filtros almacén/proveedor/búsqueda.
   */
  async deadStock(q: CriticalStockQuery) {
    const tenantId = this.tenantCtx.requireTenantId();
    const page = Math.max(1, Number(q.page) || 1);
    const pageSize = Math.min(500, Math.max(1, Number(q.pageSize) || 50));
    // ADR-055 — la existencia sale de la vista derivada del ODS (`qty_stock_units`), no de la copia
    // `commercial.stock`. Importa acá porque este panel vive en la MISMA pantalla que el Pedido
    // (tab "Stock muerto") y el Pedido ya lee la vista: con dos fuentes, la pantalla se contradecía
    // sola. Contra el POS en vivo la vista acierta 100.0% y la copia 91.0%.
    //
    // La vista sirve la existencia en la UNIDAD NATIVA de cada fuente y no la convierte (ver
    // mig 20260902200000: la demanda de Wincaja viene en esa misma unidad, así que convertir sólo
    // la existencia rompía el cálculo). Para MOSTRAR cajas está `display_box_factor`.
    //
    // ⚠️ DEUDA PREEXISTENTE (ADR-051) — **SALDADA, se conserva el enunciado porque explica el
    // arreglo de abajo**: el multiplicador era `cost_with_tax`/`cost_base` del CATÁLOGO, que en
    // buena parte viene por CAJA y no por la unidad de stock, así que el "inmovilizado" mezclaba
    // unidades y estaba inflado para esos SKUs. El costo correcto por unidad de stock es
    // `analytics.v_supplier_cost_ladder.box_cost / display_box_factor`.
    //
    // ⭐ `[RA.VA.4]` 2026-10-15 — **esa deuda se cierra acá**, pero NO con la receta que el
    // comentario de arriba dejó escrita, y la diferencia importa.
    //
    // La primera versión de este arreglo usó `v_supplier_cost_ladder.box_cost` para ser
    // consistente con la grilla del Pedido. **Choca con VERDAD_ABSOLUTA §5**, que separa dos
    // preguntas que se parecen y no son la misma:
    //     · "¿cuánto me COBRA el proveedor por una caja?"  →  `v_supplier_cost_ladder`
    //     · "¿cuánto VALE este inventario?"                →  `analytics.v_erp_unit_cost`
    // y sobre la escalera dice explícito: *"NO sirve de árbitro del costo de la ficha: es un
    // ESPEJO"*. Acá la pregunta es la SEGUNDA (capital inmovilizado), así que va el resolvedor
    // canónico — el mismo que §3.2 usó para medir los $5.59 M de sobrevaluación del inventario.
    //
    // Medido contra prod el 2026-10-15, los 1,695 pares con existencia:
    //     catálogo (lo que publicaba)  $2,328,954
    //     escalera de proveedor        $1,677,210   ← la primera versión, 14 pares sin dato
    //     **v_erp_unit_cost**          **$1,716,337**  ← **cobertura 100 %, 0 pares sin dato**
    // O sea el inmovilizado estaba inflado **−26.3 %** por el COSTO, no por el inventario; y el
    // resolvedor canónico además no necesita respaldo, que es la segunda razón para preferirlo.
    //
    // ⭐ `costo_unitario` viene al MISMO grano que `qty_stock_units` (almacén × producto, unidad
    // nativa — §3.2: *"al mismo grano que la cantidad"*), así que el dinero es una multiplicación
    // directa: **no se divide por `box_factor`**. `vbf` sigue sólo para MOSTRAR cajas.
    // Control de placebo: la vista tiene 249,040 filas para 249,040 llaves → el join no duplica.
    // [PQ.164] Con impuestos: la ficha de Kepler de ese almacén (o CEDIS), unida abajo como dik/di0.
    const costUnitario = `COALESCE(euc.costo_unitario, 0) * ${FACTOR_IMP('di')}`;
    const valueExpr = `(COALESCE(s.qty_stock_units,0) * ${costUnitario})`;
    // GREATEST ignora NULLs → la más reciente entre última venta y último movimiento.
    //
    // ⭐ `[RA.VA.5]` LOS DOS FACTS DE VENTA, NO UNO. Acá sólo se miraba `product_sales_daily`,
    // que trae **31.5 % menos venta** que `sales_daily` (1,438,302 contra 2,099,736 piezas en
    // 30 d) y va un día atrás. Medido sobre 76,331 pares el 2026-10-15: **38,960 tienen venta en
    // `sales_daily` y NINGUNA en `product_sales_daily`** — se publicaban como "sin actividad"
    // teniendo venta, que es justo lo que decide si un producto se declara muerto. En otros
    // 6,543 `sales_daily` es más reciente (2.9 días en promedio).
    // ⚠️ No se CAMBIA de fact: se suman los dos. Hay 5,852 pares al revés (sólo en
    // `product_sales_daily`), así que quedarse con uno pierde información en los dos sentidos.
    // El tope `<= CURRENT_DATE` es por las filas con fecha futura de `sales_daily` (medido:
    // 4 filas / $230 en 2026-12) — sin él, un glitch de captura resucita un producto muerto.
    const lastActivity =
      `GREATEST(
         (SELECT MAX(sd.sale_date) FROM analytics.sales_daily sd
           WHERE sd.tenant_id = pr.tenant_id AND sd.product_id = pr.id AND sd.warehouse_id = w.id
             AND sd.sale_date <= CURRENT_DATE),
         (SELECT MAX(psd.sale_date) FROM analytics.product_sales_daily psd
           WHERE psd.tenant_id = pr.tenant_id AND psd.product_id = pr.id AND psd.warehouse_id = w.id),
         (SELECT MAX(sm.doc_date) FROM analytics.stock_movements sm
           WHERE sm.tenant_id = pr.tenant_id AND sm.product_id = pr.id AND sm.warehouse_id = w.id))`;
    return this.tk.run(async (trx) => {
      const base = trx('catalog.products as pr')
        // cross join producto × almacén (mismo tenant); luego filtra a los gestionados
        .join('commercial.warehouses as w', (j) => j.on('w.tenant_id', 'pr.tenant_id'))
        .leftJoin('analytics.v_erp_stock_on_hand as s', (j) =>
          j.on('s.tenant_id', 'pr.tenant_id').andOn('s.warehouse_id', 'w.id').andOn('s.product_id', 'pr.id'))
        // ADR-055 — divisor a CAJAS de ESTE almacén (unidades nativas por caja).
        .leftJoin('analytics.v_warehouse_box_factor as vbf', (j) =>
          j.on('vbf.tenant_id', 'pr.tenant_id').andOn('vbf.warehouse_id', 'w.id').andOn('vbf.product_id', 'pr.id'))
        .leftJoin('catalog.suppliers as sup', (j) => j.on('sup.tenant_id', 'pr.tenant_id').andOn('sup.id', 'pr.supplier_id'))
        // `[RA.VA.4]` El resolvedor canónico del costo para VALUAR (VERDAD_ABSOLUTA §5).
        // Trae su propia procedencia (`costo_source`, `veredicto`), así que la pantalla no
        // tiene que inventar una bandera a mano — ADR-056 con el primitivo que ya existe.
        .leftJoin('analytics.v_erp_unit_cost as euc', (j) =>
          j.on('euc.tenant_id', 'pr.tenant_id').andOn('euc.warehouse_id', 'w.id').andOn('euc.product_id', 'pr.id'))
        .leftJoin('kepler_ods.kdii as dik', (j) => j.on('dik.sucursal', 'w.code').andOn('dik.c1', 'pr.sku'))
        .leftJoin('kepler_ods.kdii as di0', (j) => j.onVal('di0.sucursal', '00').andOn('di0.c1', 'pr.sku'))
        .where('pr.tenant_id', tenantId)
        .andWhere('pr.activo', true)
        .whereNull('w.deleted_at')
        .andWhereRaw(`pr.sku IS NOT NULL AND btrim(pr.sku) <> ''`) // sin ghosts (fantasmas pre-Kepler)
        // solo almacenes que gestionan reorden (tienen alguna política) → excluye CEDIS '00'
        .andWhereRaw(`EXISTS (SELECT 1 FROM commercial.reorder_policy rpw
                        WHERE rpw.tenant_id = w.tenant_id AND rpw.warehouse_id = w.id)`)
        // sin política para ESTE producto×almacén (los con política están en Crítica)
        .andWhereRaw(`NOT EXISTS (SELECT 1 FROM commercial.reorder_policy rp
                        WHERE rp.tenant_id = pr.tenant_id AND rp.warehouse_id = w.id AND rp.product_id = pr.id)`);
      const whIds = await this.whIds(q);
      if (whIds) base.whereIn('w.id', whIds);
      if (q.supplier_id && UUID_RX.test(q.supplier_id)) base.andWhere('pr.supplier_id', q.supplier_id);
      if (q.search && q.search.trim()) {
        // `[BU.2.7]` Motor único `applySmartSearch`: SKU o nombre, varias palabras. `fuzzy:false` (SKU exacto).
        applySmartSearchConCodigo(base, q.search, { columns: ['pr.sku', 'pr.nombre'], fuzzy: false }, 'pr.sku'); // [BU.4.2] + código de barras
      }
      // `[RA-UX.11]` UNA pasada, no tres. Acá había un `count(*)` y un `SUM()` sobre la MISMA base,
      // cada uno pagando entero el cruce producto×almacén y las tres vistas del ODS (existencia,
      // factor de caja y costo, 0.6 + 1.9 + 1.2 s calculadas completas: ninguna acepta el filtro
      // por par — un solo par cuesta 15/158/764 ms). Medido en prod el 2026-10-22: 4.1 + 4.2 +
      // 6.5 s = 14.9 s, y 13.0 s en el navegador. El total y la suma salen ahora de la consulta de
      // filas con ventanas (`OVER ()`), que ya recorre todo el universo para ordenarlo.
      const rows: Array<Record<string, unknown>> = await base.clone()
        .select(
          'pr.id as product_id', 'w.id as warehouse_id',
          trx.raw('w.code AS warehouse_code'),
          trx.raw('pr.sku AS sku'), trx.raw('pr.nombre AS nombre'),
          trx.raw('COALESCE(s.qty_stock_units,0) AS on_hand'),
          // La cantidad se MUESTRA en cajas (la unidad más grande); la nativa viaja igual para el
          // tooltip y porque es la que multiplica `dead_value`.
          // ⭐ `[RA.VA.4]` el valor YA no arrastra la deuda ADR-051: `caja_cost` es el de Kepler
          // y `unit_cost` se DERIVA de él (÷ box_factor), así que los tres números del renglón
          // —nativa, cajas y dinero— cierran entre sí y con la grilla de arriba.
          trx.raw('GREATEST(COALESCE(vbf.box_factor, 1), 1) AS box_factor'),
          trx.raw('ROUND((COALESCE(s.qty_stock_units,0) / GREATEST(COALESCE(vbf.box_factor,1),1))::numeric, 1) AS on_hand_cajas'),
          trx.raw(`COALESCE(vbf.base_label, 'u') AS base_label`),
          trx.raw(`ROUND((${costUnitario})::numeric, 4) AS unit_cost`),
          trx.raw(`ROUND((${costUnitario} * GREATEST(COALESCE(vbf.box_factor,1),1))::numeric, 2) AS caja_cost`),
          // `[RA.VA.4]` de dónde salió el costo de ESTE renglón — ADR-056. No es una bandera
          // inventada acá: es la que el propio resolvedor publica (`kepler_kdik`,
          // `wincaja_costo_promedio`, `catalogo_neto`, `sin_costo`…), con su veredicto.
          trx.raw(`COALESCE(euc.costo_source, 'sin_costo') AS cost_source`),
          trx.raw(`euc.veredicto AS cost_veredicto`),
          trx.raw(`ROUND(${valueExpr}, 2) AS dead_value`),
          trx.raw(`${lastActivity} AS last_activity`),
          trx.raw('pr.created_at::date AS created_at'),
          trx.raw('sup.name AS supplier_name'),
          trx.raw('count(*) OVER () AS _total'),
          trx.raw(`ROUND(SUM(${valueExpr}) OVER (), 2) AS _total_value`),
        )
        // capital inmovilizado primero; luego los de 0 existencia por antigüedad en catálogo.
        // `[RA-UX.11]` + desempate ESTABLE (pr.id, w.id): `created_at` se repite en las altas por
        // lote, y sin desempate la página 2 podía repetir o saltarse renglones de la 1.
        .orderByRaw(`${valueExpr} DESC, pr.created_at ASC, pr.id ASC, w.id ASC`)
        .limit(pageSize).offset((page - 1) * pageSize);
      let total: number;
      let totalValue: number;
      if (rows.length) {
        total = Number(rows[0]['_total'] || 0);
        totalValue = Number(rows[0]['_total_value'] || 0);
      } else if (page === 1) {
        total = 0; totalValue = 0;   // sin filas en la primera página: el universo está vacío
      } else {
        // Una página más allá del final no trae filas que digan el total: se cuenta aparte (una
        // sola consulta, no dos), que es el único caso en que hace falta.
        const agg: { c?: string | number; total_value?: string | number } | undefined = await base.clone().clearSelect().clearOrder()
          .select(trx.raw('count(*) AS c'), trx.raw(`ROUND(SUM(${valueExpr}), 2) AS total_value`)).first();
        total = Number(agg?.c || 0); totalValue = Number(agg?.total_value || 0);
      }
      for (const r of rows) { delete r['_total']; delete r['_total_value']; }
      return { total, page, pageSize, total_value: totalValue, rows };
    });
  }

  /**
   * Almacenes + proveedores con política (para los filtros del frontend).
   *
   * `[ZN.3.3]` El selector ofrece SÓLO lo que la persona alcanza. No es cosmético: sin esto el
   * dropdown listaba las nueve sucursales, y al elegir una ajena los reportes —ya recortados—
   * devolvían vacío. Una pantalla que ofrece una sucursal y después la muestra en cero se lee
   * como «ahí no falta nada», que es peor que no ofrecerla.
   */
  /**
   * `[AB.36]` Sólo los almacenes que la persona alcanza: la MISMA lista que `filters()`, sin
   * proveedores, marcas ni categorías. La usa el control de alcance de Autoabasto, que antes pedía
   * `filters()` entero (157–193 ms, medido 2026-10-24) para leer 6 ms de almacenes en cada carga.
   */
  async almacenes(area: string = AREA): Promise<ReplenishmentFilters['warehouses']> {
    const tenantId = this.tenantCtx.requireTenantId();
    const permitidos = await this.whIds({}, area);
    return this.tk.run((trx) => this.almacenesDe(trx, tenantId, permitidos));
  }

  /**
   * RA-PRO.48 — el alcance era "almacenes CON reorder_policy", y eso dejaba la lista corta: el
   * pedido se arma sobre `analytics.replenishment_plan`, que tiene 9 almacenes, mientras la
   * política sólo cubría 4. Los otros 5 llegaban al front sin nombre (`nameOf` devolvía '') y
   * el desglose los mostraba con el renglón en blanco. Ahora cubre lo que la pantalla muestra:
   * con política, o presentes en el fact, o CEDIS de consolidación.
   * `purchase_zone` / `is_purchase_hub` (mig 20260910120000) alimentan el agrupado por zona y
   * el selector "Consolidado ▸ ¿en qué CEDIS?". Se leen de la tabla, no se deducen de códigos.
   * `[AB.36]` En un solo lugar para `filters()` y `almacenes()`: si fueran dos, el selector y el
   * control de alcance podrían ofrecer y aceptar listas distintas.
   */
  private async almacenesDe(trx: Knex.Transaction, tenantId: string, permitidos: string[] | null): Promise<ReplenishmentFilters['warehouses']> {
    return (await trx('commercial.warehouses as w')
      .where('w.tenant_id', tenantId)
      .andWhere('w.active', true)
      .whereNull('w.deleted_at')
      .andWhere((q) => q
        .whereExists(trx.select(trx.raw('1')).from('commercial.reorder_policy as rp')
          .whereRaw('rp.tenant_id = w.tenant_id AND rp.warehouse_id = w.id'))
        .orWhereExists(trx.select(trx.raw('1')).from('analytics.replenishment_plan as pl')
          .whereRaw('pl.tenant_id = w.tenant_id AND pl.warehouse_id = w.id'))
        .orWhere('w.is_purchase_hub', true))
      .modify((q) => { if (permitidos) q.whereIn('w.id', permitidos); })
      .select('w.id as id', 'w.code as code', 'w.name as name', 'w.kind as kind',
        'w.purchase_zone as purchase_zone', 'w.is_purchase_hub as is_purchase_hub',
        'w.display_order as display_order'))
      // Orden canónico de tiendas para el multiselect (mismo que las columnas del workbook).
      // ⚠️ Al fusionar con `[RA-PRO.32.2]`: este alcance ampliado traía `.orderBy('w.code')`, que
      // es JUSTO el alfabético que ese contrato retiró ("00,01,…,MD-30 no es como el negocio
      // piensa la red"). Se ordena acá, en JS, igual que el otro consumidor de este servicio.
      .sort((a: { code: string }, b: { code: string }) => compareWarehouseCodes(a.code, b.code));
  }

  async filters(area: string = AREA): Promise<ReplenishmentFilters> {
    const tenantId = this.tenantCtx.requireTenantId();
    const permitidos = await this.whIds({}, area);
    return this.tk.run(async (trx) => {
      const warehouses = await this.almacenesDe(trx, tenantId, permitidos);
      const suppliers = await trx('commercial.reorder_policy as rp')
        .join('catalog.products as pr', (j) => j.on('pr.tenant_id', 'rp.tenant_id').andOn('pr.id', 'rp.product_id'))
        .join('catalog.suppliers as sup', (j) => j.on('sup.tenant_id', 'rp.tenant_id').andOn('sup.id', 'pr.supplier_id'))
        .where('rp.tenant_id', tenantId)
        // `[PQ.145]` Fuera del selector el proveedor que Kepler marcó «no usar»: el selector es
        // una INVITACIÓN a pedirle a alguien, y no se invita a pedirle a un proveedor muerto.
        .andWhereRaw(proveedorPedibleSql('sup'))
        // `[RA-DYN.U3]` El monto minimo viaja al lado del de cajas, que ya estaba aca (RA-PRO.66).
        // Es dato del PROVEEDOR: ponerlo en cada fila del workbook lo repetiria ~33 mil veces.
        // `[RA.CAP]` `code` viaja para poder cruzar al acreedor de Kepler y mostrar lo que YA se le
        // debe. Es la MISMA clave que usa el estado de cuenta (`kdxd.c2`): 274 de los 281
        // proveedores que aparecen en el pedido casan (97.5%, medido 2026-10-09).
        .distinct('sup.id as id', 'sup.name as name', 'sup.code as code', 'sup.min_order_boxes as min_order_boxes',
          'sup.min_order_amount as min_order_amount').orderBy('sup.name');
      // Marcas con productos en política (mismo patrón que proveedores) — para el filtro de /compras/pedido.
      // OJO: la columna de catalog.brands es `nombre`, NO `name` (b.name tiraba 42703 → /filters 500,
      // y con él se caían TODOS los selects de la pantalla). La etiqueta usa display_name cuando
      // existe (nombre legal completo vs. el comercial), igual que catalog-search.
      const brands = await trx('commercial.reorder_policy as rp')
        .join('catalog.products as pr', (j) => j.on('pr.tenant_id', 'rp.tenant_id').andOn('pr.id', 'rp.product_id'))
        .join('catalog.brands as b', (j) => j.on('b.tenant_id', 'pr.tenant_id').andOn('b.id', 'pr.brand_id'))
        .where('rp.tenant_id', tenantId)
        .whereNull('b.deleted_at')
        .distinct('b.id as id', trx.raw('COALESCE(b.display_name, b.nombre) as name'))
        .orderByRaw('COALESCE(b.display_name, b.nombre)');
      // RA-PRO.12 — categorías de compra (sourcing, ej. Guadalajara/Arandas): las que tienen
      // productos activos con política. n_suppliers/n_products alimentan la etiqueta del selector.
      // Depuración del selector (RA-PRO.12): la categoría de Kepler = campo libre de Wincaja
      // (mismo origen, 100% alineado por código+nombre). Está contaminado con ~84% de nombres de
      // PROVEEDOR + etiquetas de ESTATUS + basura. Para el filtro de COMPRA excluimos:
      //  · estatus/ciclo de vida (A ELIMINAR / BAJA ROTACIÓN / OBSOLETO / DESCONTINUADO): no son
      //    categorías de sourcing y un pedido no debe armarse sobre productos marcados a eliminar.
      //  · basura sin al menos 3 alfanuméricos ('***', 'A', 'AB').
      // Se conservan proveedores + plazas + tipos; el selector es buscable por código y nombre.
      const categories = await trx('commercial.reorder_policy as rp')
        .join('catalog.products as pr', (j) => j.on('pr.tenant_id', 'rp.tenant_id').andOn('pr.id', 'rp.product_id'))
        .join('catalog.categories as c', (j) => j.on('c.tenant_id', 'pr.tenant_id').andOn('c.id', 'pr.category_id'))
        .where('rp.tenant_id', tenantId).andWhere('pr.activo', true).whereNull('c.deleted_at')
        .andWhereRaw(`c.name !~* '(ELIMINAR|BAJA ROTAC|OBSOLET|DESCONTINU|NO USAR|NO UTILIZAR)'`)
        .andWhereRaw(`btrim(coalesce(c.name,'')) ~ '[[:alnum:]]{3}'`)
        .groupBy('c.id', 'c.code', 'c.name')
        .select('c.id as id', 'c.code as code', 'c.name as name')
        .countDistinct('pr.supplier_id as n_suppliers')
        .countDistinct('pr.id as n_products')
        .orderBy('c.name');
      return { warehouses, suppliers, brands, categories };
    });
  }

  // ── RA-PRO.12 — Categorías de compra: normalización (admin) ───────────
  /** Todas las categorías activas + # productos / # proveedores + flag de duplicado por nombre. */
  async listCategories(q: { search?: string }) {
    const tenantId = this.tenantCtx.requireTenantId();
    return this.tk.run(async (trx) => {
      const base = trx('catalog.categories as c')
        .leftJoin('catalog.products as p', (j) => j.on('p.tenant_id', 'c.tenant_id').andOn('p.category_id', 'c.id'))
        .where('c.tenant_id', tenantId).whereNull('c.deleted_at');
      // `[BU.2.7]` Motor único `applySmartSearch`: nombre o código de categoría, varias palabras. `fuzzy:false` (código exacto).
      if (q.search && q.search.trim()) applySmartSearch(base, q.search, { columns: ['c.name', 'c.code'], fuzzy: false });
      const rows: any[] = await base
        .groupBy('c.id', 'c.code', 'c.name')
        .select('c.id as id', 'c.code as code', 'c.name as name',
          trx.raw('count(DISTINCT p.id) FILTER (WHERE p.activo)::int as n_products'),
          trx.raw('count(DISTINCT p.supplier_id) FILTER (WHERE p.activo)::int as n_suppliers'))
        .orderByRaw('count(DISTINCT p.id) FILTER (WHERE p.activo) DESC, c.name ASC');
      const nameCount = new Map<string, number>();
      rows.forEach((r) => nameCount.set(r.name, (nameCount.get(r.name) || 0) + 1));
      return rows.map((r) => ({ ...r, is_duplicate: (nameCount.get(r.name) || 0) > 1 }));
    });
  }

  /** Renombra una categoría (normalización manual). */
  async renameCategory(id: string, name: string) {
    const tenantId = this.tenantCtx.requireTenantId();
    if (!UUID_RX.test(id)) throw new BadRequestException('id inválido');
    const clean = (name || '').trim();
    if (!clean) throw new BadRequestException('name requerido');
    return this.tk.run(async (trx) => {
      const n = await trx('catalog.categories').where({ tenant_id: tenantId, id }).whereNull('deleted_at')
        .update({ name: clean, updated_at: trx.fn.now() });
      if (!n) throw new NotFoundException('Categoría no encontrada');
      return { id, name: clean };
    });
  }

  /** Fusiona categorías: repunta los productos de from_ids → into_id y soft-borra las fusionadas. */
  async mergeCategories(intoId: string, fromIds: string[]) {
    const tenantId = this.tenantCtx.requireTenantId();
    if (!UUID_RX.test(intoId)) throw new BadRequestException('into_id inválido');
    const from = (fromIds || []).filter((x) => UUID_RX.test(x) && x !== intoId);
    if (!from.length) throw new BadRequestException('Nada que fusionar');
    return this.tk.run(async (trx) => {
      const into: any = await trx('catalog.categories').where({ tenant_id: tenantId, id: intoId }).whereNull('deleted_at').first();
      if (!into) throw new NotFoundException('Categoría destino no encontrada');
      const products_repointed = await trx('catalog.products')
        .where('tenant_id', tenantId).whereIn('category_id', from).update({ category_id: intoId, updated_at: trx.fn.now() });
      const merged = await trx('catalog.categories')
        .where('tenant_id', tenantId).whereIn('id', from).whereNull('deleted_at')
        .update({ deleted_at: trx.fn.now() });
      this.logger.log(`Categorías fusionadas → ${into.name}: ${merged} cats, ${products_repointed} productos`);
      return { into: into.name, merged, products_repointed };
    });
  }

  /** Auto-dedup: fusiona categorías de NOMBRE IDÉNTICO (canónica = la de más productos). Solo nombres exactos. */
  async autoDedupCategories() {
    const tenantId = this.tenantCtx.requireTenantId();
    return this.tk.run(async (trx) => {
      const dupNames: any[] = await trx('catalog.categories')
        .where('tenant_id', tenantId).whereNull('deleted_at')
        .groupBy('name').havingRaw('count(*) > 1').select('name');
      let groups = 0, merged = 0, products_repointed = 0;
      for (const { name } of dupNames) {
        const cats: any[] = await trx('catalog.categories as c')
          .leftJoin('catalog.products as p', (j) => j.on('p.tenant_id', 'c.tenant_id').andOn('p.category_id', 'c.id'))
          .where('c.tenant_id', tenantId).whereNull('c.deleted_at').andWhere('c.name', name)
          .groupBy('c.id', 'c.code')
          .select('c.id', 'c.code', trx.raw('count(p.id)::int np'))
          .orderByRaw('count(p.id) DESC, c.code ASC');
        if (cats.length < 2) continue;
        const rest = cats.slice(1).map((c) => c.id);
        const rp = await trx('catalog.products').where('tenant_id', tenantId).whereIn('category_id', rest)
          .update({ category_id: cats[0].id, updated_at: trx.fn.now() });
        await trx('catalog.categories').where('tenant_id', tenantId).whereIn('id', rest).update({ deleted_at: trx.fn.now() });
        groups++; merged += rest.length; products_repointed += rp;
      }
      this.logger.log(`Auto-dedup categorías: ${groups} grupos, ${merged} fusionadas, ${products_repointed} productos`);
      return { groups, merged, products_repointed };
    });
  }

  /**
   * `[PQ.35]` **Lo que espera a quien autoriza** (Edgar, 2026-10-29: «un sistema de notificaciones
   * para Arizbeth… que se entere cuando llega una requisición; ella es la única que puede aceptar»).
   *
   * Es la fuente del aviso: la campana lo lee por poll, igual que la Mesa de Servicio (MS.3.6). No
   * hay tabla de notificaciones porque las requisiciones pendientes YA SON la bandeja: un aviso no se
   * puede perder ni quedar desfasado de lo que de verdad falta aprobar. Ligero a propósito: NO pasa
   * por `listRequisitions` (que asocia OC y reintenta Kepler en cada lectura).
   */
  async porAprobarResumen(): Promise<{
    n: number; monto: number;
    recientes: Array<{ id: string; folio: string; created_at: string; total_cost: number; sucursal: string | null;
      que: string; pidio: string | null; de_sucursal: boolean }>;
  }> {
    const tenantId = this.tenantCtx.requireTenantId();
    return this.tk.run(async (trx) => {
      const tot = (await trx.raw(
        `SELECT count(*)::int AS n, COALESCE(sum(total_cost), 0)::numeric AS monto
           FROM commercial.purchase_requisitions WHERE tenant_id = ? AND estado = 'pending_approval'`, [tenantId])).rows[0];
      const rows = (await trx.raw(
        `SELECT r.id, r.folio, r.created_at, r.total_cost, w.name AS sucursal,
                CASE WHEN r.source_type = 'branch' THEN 'Traspaso desde ' || COALESCE(sw.name, 'otra sucursal')
                     ELSE COALESCE(s.name, 'Varios proveedores') END AS que,
                COALESCE(NULLIF(btrim(u.nombre), ''), u.username) AS pidio,
                COALESCE((to_jsonb(r) ->> 'requested_by_branch')::boolean, false) AS de_sucursal
           FROM commercial.purchase_requisitions r
           LEFT JOIN commercial.warehouses w ON w.tenant_id = r.tenant_id AND w.id = r.warehouse_id
           LEFT JOIN commercial.warehouses sw ON sw.tenant_id = r.tenant_id AND sw.id = r.source_warehouse_id
           LEFT JOIN catalog.suppliers s ON s.tenant_id = r.tenant_id AND s.id = r.supplier_id
           LEFT JOIN identity.users u ON u.id = r.created_by
          WHERE r.tenant_id = ? AND r.estado = 'pending_approval'
          ORDER BY r.created_at DESC, r.folio DESC
          LIMIT 10`, [tenantId])).rows as Array<Record<string, unknown>>;
      return {
        n: Number(tot?.n) || 0, monto: Number(tot?.monto) || 0,
        recientes: rows.map((x) => ({
          id: String(x['id']), folio: String(x['folio']), created_at: new Date(x['created_at'] as string).toISOString(),
          total_cost: Number(x['total_cost']) || 0, sucursal: (x['sucursal'] as string) ?? null, que: String(x['que']),
          pidio: (x['pidio'] as string) ?? null, de_sucursal: x['de_sucursal'] === true,
        })),
      };
    });
  }

  // ── Requisiciones (HITL) ──────────────────────────────────────────────
  async createRequisition(dto: CreateRequisitionDto) {
    const tenantId = this.tenantCtx.requireTenantId();
    return this.tk.run((trx) => this.insertRequisition(trx, tenantId, dto));
  }

  /**
   * `[AB.29]` Las requisiciones que manda UNA sucursal desde Autoabasto («Enviar a Compras»): una por
   * origen, todas en una transacción (entran todas o ninguna), marcadas `requested_by_branch`.
   *
   * ⚠️ Dos candados contra pedir lo mismo dos veces:
   *  · `pg_advisory_xact_lock` por almacén: dos clics (o dos personas) de la misma sucursal se forman
   *    en fila en vez de crear las dos;
   *  · dentro de esa fila se vuelve a mirar lo que ya está vivo (por aprobar, o aprobado de 7 días o
   *    menos — la misma ventana que la pantalla, `VENTANA_YA_PEDIDO_DIAS`) y esos productos se quitan
   *    y se devuelven en `ya_pedidos`. Una requisición que se queda sin renglones no se crea.
   *
   * Sin la migración `20261026084306` no hay dónde marcarla: se dice (503), no se crea una requisición
   * de sucursal que nadie podría distinguir de una de Compras.
   */
  async crearRequisicionesDeSucursal(
    warehouseId: string, dtos: CreateRequisitionDto[],
  ): Promise<{ creadas: Array<{ id: string; folio: string; indice: number; renglones: number; total_units: number }>; ya_pedidos: string[] }> {
    const tenantId = this.tenantCtx.requireTenantId();
    return this.tk.run(async (trx) => {
      const lista = (await trx.raw(
        `SELECT 1 FROM information_schema.columns
          WHERE table_schema = 'commercial' AND table_name = 'purchase_requisitions' AND column_name = 'requested_by_branch'`,
      )).rows.length > 0;
      if (!lista) throw new ServiceUnavailableException('Falta aplicar la migración de las requisiciones de sucursal (20261026084306): todavía no se pueden mandar a Compras.');
      await trx.raw('SELECT pg_advisory_xact_lock(hashtext(?))', [`ab29:${tenantId}:${warehouseId}`]);
      const ids = [...new Set(dtos.flatMap((d) => d.lines.map((l) => l.product_id)))];
      const vivos = new Set<string>((await trx.raw(`
        SELECT DISTINCT l.product_id
          FROM commercial.purchase_requisitions r
          JOIN commercial.purchase_requisition_lines l ON l.tenant_id = r.tenant_id AND l.requisition_id = r.id
         WHERE r.tenant_id = ? AND r.warehouse_id = ? AND r.requested_by_branch
           AND (r.estado = 'pending_approval'
                OR (r.estado = 'approved' AND COALESCE(r.approved_at, r.created_at) >= now() - make_interval(days => ?)))
           AND l.product_id = ANY(?::uuid[])`,
        [tenantId, warehouseId, VENTANA_YA_PEDIDO_DIAS, ids])).rows.map((r: { product_id: string }) => r.product_id));
      const creadas: Array<{ id: string; folio: string; indice: number; renglones: number; total_units: number }> = [];
      for (const [indice, dto] of dtos.entries()) {
        const lines = dto.lines.filter((l) => !vivos.has(l.product_id));
        if (!lines.length) continue;
        const r = await this.insertRequisition(trx, tenantId, { ...dto, lines }, { deSucursal: true });
        creadas.push({ id: r.id, folio: r.folio, indice, renglones: r.total_lines, total_units: r.total_units });
      }
      return { creadas, ya_pedidos: [...vivos] };
    });
  }

  /**
   * `[PQ.138]` · ADR-127 — **El pedido que arma la sucursal SALE AL ERP en el acto**, sin pasar por
   * la bandeja de Compras.
   *
   * ── Por qué no espera aprobación, al revés que la compra ────────────────────────────────────
   *
   * ADR-127: *el pedido de sucursal lo decide la sucursal*. La compra a proveedor compromete dinero
   * con un tercero y por eso la mira Compras; el traspaso mueve mercancía propia de una bodega a
   * otra, y hoy lo decide el almacenista **capturándolo él mismo en Kepler** — 4,182 pedidos en 90
   * días. Meter una aprobación en medio no agrega control: agrega una bandeja.
   *
   * ⭐ Y el testigo de que esa bandeja no funciona está medido (2026-11-22): de las requisiciones de
   * traspaso que la Suite lleva creadas, **ninguna llegó nunca a Kepler**; 1,891 terminaron
   * canceladas y las 360 que alguien sí aprobó murieron todas en el interruptor. El pedido no
   * «tenía a dónde llegar»: ese es el bloqueo que esta fase quita.
   *
   * ── El orden, que no es arbitrario ──────────────────────────────────────────────────────────
   *
   * ⛔ **En SERIE.** Dos documentos a la vez en la misma sucursal pelean por el contador de folios
   * de Kepler. Es la misma razón por la que `empujarLoteAKepler` no usa `Promise.all`.
   *
   * ⛔ **Nunca lanza.** Cuando esto corre, la requisición **ya está escrita y commiteada**. Si el
   * empuje fallara hacia arriba, la sucursal vería un error sobre algo que sí se guardó, y un ERP
   * lento o caído dejaría a las nueve sucursales sin poder pedir. El motivo queda en
   * `kepler_error` —lo escribe `pushToKepler` antes de tirar— y lo recoge el reintento automático.
   *
   * ⛔ **El empuje va FUERA de toda transacción nuestra**, porque el ERP no participa de nuestro
   * rollback: un documento escrito allá no se deshace acá. Lo garantiza `pushToKepler`, que lee,
   * cierra y recién entonces habla.
   *
   * ⚠️ Lo que este método **no** decide: si el documento sale o no. Eso lo deciden el interruptor
   * (`kepler_push_switch`, por sucursal y tipo) y los frenos de `pushToKepler`. Acá sólo se abre la
   * puerta y se **cuenta la verdad** de lo que pasó al otro lado.
   */
  async soltarPedidoDeSucursal(ids: string[]): Promise<Map<string, AutoabastoEnvioKepler>> {
    const salida = new Map<string, AutoabastoEnvioKepler>();
    const porque = (e: unknown) => String((e as { message?: string })?.message || 'no se pudo').slice(0, 400);
    for (const id of ids) {
      // 1. Aprobar. `setEstado` exige venir de `pending_approval`, así que un doble clic que
      //    llegara hasta acá con la requisición ya aprobada se frena solo.
      try {
        await this.setEstado(id, 'pending_approval', 'approved');
      } catch (e: unknown) {
        salida.set(id, { estado: 'no_salio', motivo: `Se guardó el pedido pero no se pudo aprobar: ${porque(e)}` });
        continue;
      }
      // 2. Empujar. Sin binding del sink el pedido queda guardado y se dice: no se simula que salió.
      if (!this.keplerSink) {
        salida.set(id, { estado: 'no_salio', motivo: 'La escritura a Kepler no está habilitada en este despliegue.' });
        continue;
      }
      try {
        const r = await this.pushToKepler(id);
        const folio = r.kepler?.folio;
        salida.set(id, folio
          ? { estado: r.ya_estaba ? 'ya_estaba' : 'entregada', sucursal: r.kepler?.sucursal ?? null, folio }
          : { estado: 'no_salio', motivo: 'El ERP aceptó la escritura pero no devolvió folio.' });
      } catch (e: unknown) {
        const motivo = porque(e);
        this.logger.warn(`[PQ.138] Pedido de sucursal ${id} guardado pero NO salió a Kepler: ${motivo}`);
        salida.set(id, { estado: 'no_salio', motivo });
      }
    }
    return salida;
  }

  /**
   * `[RQ.8]` El insert de UNA requisición, con sus validaciones, **recibiendo la transacción**.
   *
   * Se extrajo de `createRequisition` para que la creación suelta y la del lote compartan
   * exactamente el mismo código. ⚠️ No abre su propia transacción a propósito: anidar
   * `tk.run()` dentro de otro `tk.run()` es un error conocido de este repo.
   */
  private async insertRequisition(trx: Knex.Transaction, tenantId: string, dto: CreateRequisitionDto, opts?: { deSucursal?: boolean; comprarA?: ContextoComprarA | null }) {
    const userId = this.tenantCtx.get()?.userId ?? null;
    if (!dto?.warehouse_id || !UUID_RX.test(dto.warehouse_id)) throw new BadRequestException('warehouse_id inválido');
    const basis = this.basis(dto.target_basis);
    const lines = (dto.lines || []).filter((l) => l && UUID_RX.test(l.product_id) && Number(l.final_qty) > 0);
    if (!lines.length) throw new BadRequestException('La requisición no tiene líneas con cantidad > 0');
    // RA.11 — un traspaso (source_type='branch') exige almacén origen.
    for (const l of lines) {
      if (l.source_type === 'branch' && !(l.source_warehouse_id && UUID_RX.test(l.source_warehouse_id)))
        throw new BadRequestException('Una línea de traspaso requiere almacén origen');
    }
    // Regla de negocio: compra (proveedor) y traspaso (sucursal) NO se mezclan en
    // la misma requisición; y la compra es UNA requisición por proveedor (el frontend
    // ya parte el borrador — esto es la red de seguridad server-side).
    const srcTypes = new Set(lines.map((l) => (l.source_type === 'branch' ? 'branch' : 'supplier')));
    if (srcTypes.size > 1) throw new BadRequestException('Una requisición no puede mezclar compra (proveedor) y traspaso (sucursal) — sepáralas.');
    if (srcTypes.has('supplier')) {
      const sups = new Set(lines.map((l) => l.supplier_id || 'none'));
      if (sups.size > 1) throw new BadRequestException('Una requisición de compra debe ser de un solo proveedor.');
    } else {
      const origins = new Set(lines.map((l) => l.source_warehouse_id || 'none'));
      if (origins.size > 1) throw new BadRequestException('Una requisición de traspaso debe ser de una sola sucursal origen.');
    }
    const hdrBranch = dto.source_type === 'branch';
    const hdrSrcWh = hdrBranch && dto.source_warehouse_id && UUID_RX.test(dto.source_warehouse_id) ? dto.source_warehouse_id : null;
    if (hdrBranch && !hdrSrcWh) throw new BadRequestException('El traspaso requiere almacén origen');
    // `[PQ.197]` Un traspaso dice en qué se levantó, o no se crea. Se revisa aquí, por donde pasan los tres
    // caminos (la mesa, Autoabasto y la creación suelta), y no al empujar: para entonces ya está aprobado.
    const levantadas = srcTypes.has('branch')
      ? await this.revisarLevantadas(trx, tenantId, dto.warehouse_id, lines) : lines.map(() => null);
    // `[PQ.203]` A quién se le compra, en las líneas encendidas. Lo que manda una sucursal (Autoabasto) no pasa por
    // aquí: ahí nadie elige proveedor y sale a la línea, como siempre (§23.3 de FASE_PQ).
    const eleccion = srcTypes.has('branch') || opts?.deSucursal ? lines.map(() => null)
      : await revisarEleccion(trx, tenantId,
        opts?.comprarA !== undefined ? opts.comprarA : await this.contextoComprarA(trx, tenantId, [dto]),
        { warehouse_id: dto.warehouse_id, supplier_id: dto.supplier_id, lines }, userId).catch((e: unknown) => { throw aHttp(e); });
    lines.forEach((l, i) => { const e = eleccion[i]; if (e) lines[i] = { ...l, unit_cost: e.unit_cost }; });

    {
      const year = new Date().getFullYear();
      const seqRes = await trx.raw(
        `INSERT INTO commercial.requisition_sequences (tenant_id, year, last_seq) VALUES (?, ?, 1)
         ON CONFLICT (tenant_id, year) DO UPDATE SET last_seq = commercial.requisition_sequences.last_seq + 1
         RETURNING last_seq`, [tenantId, year]);
      const seq = seqRes.rows[0].last_seq;
      const folio = `RQ-${year}-${String(seq).padStart(5, '0')}`;

      let totalUnits = 0, totalCost = 0;
      for (const l of lines) { totalUnits += Number(l.final_qty); totalCost += Number(l.final_qty) * Number(l.unit_cost || 0); }

      const [req] = await trx('commercial.purchase_requisitions')
        .insert({
          tenant_id: tenantId, warehouse_id: dto.warehouse_id,
          supplier_id: dto.supplier_id && UUID_RX.test(dto.supplier_id) ? dto.supplier_id : null,
          source_type: hdrBranch ? 'branch' : 'supplier', source_warehouse_id: hdrSrcWh,
          folio, estado: 'pending_approval', target_basis: basis,
          total_lines: lines.length, total_units: totalUnits, total_cost: Number(totalCost.toFixed(4)),
          notes: dto.notes ?? null, created_by: userId,
          // `[AB.29]` Sólo la escribe `crearRequisicionesDeSucursal`, que antes verificó que la columna existe.
          ...(opts?.deSucursal ? { requested_by_branch: true } : {}),
        })
        .returning(['id', 'folio', 'estado']);

      // `[RA-FIX.1]` El destino sólo se escribe si la columna existe: el código llega a prod por
      // despliegue y la migración se aplica aparte, así que entre una cosa y la otra la API tiene
      // que seguir creando requisiciones. Lo que falta mientras tanto es el dato nuevo, no el
      // servicio — y se dice en el log, no se traga.
      const destListo = await this.destinoColLista(trx);
      const unidadLista = levantadas.some((u) => u) && await this.unidadLevantadaColLista(trx);
      await trx('commercial.purchase_requisition_lines').insert(lines.map((l, i) => ({
        tenant_id: tenantId, requisition_id: req.id, product_id: l.product_id,
        supplier_id: l.supplier_id && UUID_RX.test(l.supplier_id) ? l.supplier_id : null,
        source_type: l.source_type === 'branch' ? 'branch' : 'supplier',
        source_warehouse_id: l.source_type === 'branch' && l.source_warehouse_id && UUID_RX.test(l.source_warehouse_id) ? l.source_warehouse_id : null,
        ...(destListo
          ? { destination_warehouse_id: l.destination_warehouse_id && UUID_RX.test(l.destination_warehouse_id) ? l.destination_warehouse_id : null }
          : {}),
        ...(unidadLista
          ? { order_qty: levantadas[i]?.cantidad ?? null, order_uom: levantadas[i]?.unidad ?? null, order_uom_factor: levantadas[i]?.factor ?? null }
          : {}),
        on_hand: Number(l.on_hand || 0), in_transit: Number(l.in_transit || 0),
        min_stock: Number(l.min_stock || 0), reorder_point: Number(l.reorder_point || 0), max_stock: Number(l.max_stock || 0),
        suggested_qty: Number(l.suggested_qty || 0), final_qty: Number(l.final_qty),
        unit_cost: Number(l.unit_cost || 0), line_cost: Number((Number(l.final_qty) * Number(l.unit_cost || 0)).toFixed(4)),
        ...(eleccion.some((e) => e)
          ? eleccion[i]?.columnas ?? { line_supplier_id: null, supplier_cost_source: null, supplier_choice: null } : {}),
      })));

      this.logger.log(`Requisición ${folio} creada (${lines.length} líneas, ${totalUnits} u) por ${userId ?? 'system'}`);
      return { id: req.id, folio: req.folio, estado: req.estado, total_lines: lines.length, total_units: totalUnits, total_cost: totalCost };
    }
  }

  /**
   * `[RQ.8]` CREA TODAS LAS REQUISICIONES DE UN «ARMAR» EN UNA SOLA TRANSACCIÓN, bajo un folio
   * de lote, y ata cada bajada a la compra que la originó.
   *
   * Reemplaza N llamadas HTTP sueltas desde el navegador. Tres cosas que así no se podían:
   *   1. **El lote existe como dato.** Antes había que inferirlo con una ventana de 90 s sobre
   *      `created_at` — medido así: 82 generaciones, promedio 8.2, peor **117**.
   *   2. **O entran todas o no entra ninguna.** Con N llamadas, un fallo a la mitad dejaba medio
   *      pedido creado y el otro medio no, y el aviso decía "error parcial" sin decir cuál.
   *   3. **La bajada puede apuntar a su compra**, porque acá —y sólo acá— se conocen las dos.
   *
   * ⚠️ El orden importa: las compras se insertan PRIMERO para que las bajadas tengan a quién
   * apuntar. El `link` que manda el front es un índice dentro de este mismo arreglo, no un id:
   * los ids todavía no existen cuando el navegador arma el pedido.
   */
  /**
   * `[PQ.17]` Piezas por caja de los productos que traen fracción, para juzgarlos en piezas.
   * `[PQ.87]` Por ALMACÉN (`mv_warehouse_box_factor`), el mismo factor que usó la mesa y que usa el
   * envío a Kepler; la llave del mapa es `almacén|producto`. Antes era el del producto y podía ser
   * otro (15151 Lico: 40 contra 1 en la ficha de Kepler).
   */
  private async uxcDeProductos(pares: Array<{ warehouse_id: string; product_id: string }>): Promise<Map<string, number>> {
    const ok = pares.filter((x) => UUID_RX.test(x.product_id) && UUID_RX.test(x.warehouse_id));
    if (!ok.length) return new Map<string, number>();
    const tenantId = this.tenantCtx.requireTenantId();
    return this.tk.run((trx) => this.factoresDeCaja(trx, tenantId, ok));
  }

  /** El mismo factor, con la transacción de quien llama (`insertRequisition` ya tiene una abierta). */
  private async factoresDeCaja(
    trx: Knex.Transaction, tenantId: string, pares: Array<{ warehouse_id: string; product_id: string }>,
  ): Promise<Map<string, number>> {
    return factoresDeCaja(trx, tenantId, pares);
  }

  /** `[PQ.203]` Lo que hace falta para revisar la elección de proveedor, de todos los documentos de una vez. */
  private contextoComprarA(trx: Knex.Transaction, tenantId: string, docs: CreateRequisitionDto[]): Promise<ContextoComprarA | null> {
    const pares = docs.filter((d) => d?.source_type !== 'branch').flatMap((d) => (d?.lines || [])
      .filter((l) => l && l.source_type !== 'branch' && Number(l.final_qty) > 0)
      .map((l) => ({ product_id: l.product_id, warehouse_id: l.destination_warehouse_id && UUID_RX.test(l.destination_warehouse_id) ? l.destination_warehouse_id : d.warehouse_id })));
    return leerContexto(trx, tenantId, pares, todayMx());
  }

  /**
   * `[PQ.197]` Qué se guarda como «unidad en que se levantó» en cada renglón de un traspaso. Si uno no la
   * trae o no vale (fracción de una unidad que no se parte, o una cantidad que no es la de sus cajas), se
   * dice con su clave y no se crea nada: escrito en Kepler así, saldría otra cantidad.
   */
  private async revisarLevantadas(
    trx: Knex.Transaction, tenantId: string, warehouseId: string, lines: RequisitionLineDto[],
  ): Promise<UnidadLevantada[]> {
    const almDe = (l: RequisitionLineDto): string =>
      (l.destination_warehouse_id && UUID_RX.test(l.destination_warehouse_id) ? l.destination_warehouse_id : warehouseId);
    const caja = await this.factoresDeCaja(trx, tenantId, lines.map((l) => ({ warehouse_id: almDe(l), product_id: l.product_id })));
    const valen: UnidadLevantada[] = [];
    const no: LevantadoNoValido[] = [];
    for (const l of lines) {
      const r = levantadaParaGuardar(l, caja.get(`${almDe(l)}|${l.product_id}`) || null);
      if (r.ok) valen.push(r.valor); else no.push({ sku: l.product_id, motivo: r.motivo });
    }
    if (!no.length) return valen;
    const claves = await trx('catalog.products').where({ tenant_id: tenantId }).whereIn('id', no.map((x) => x.sku)).select('id', 'sku') as Array<{ id: string; sku: string | null }>;
    const clave = new Map(claves.map((c) => [c.id, c.sku]));
    const sinNada = lines.every((l) => l.order_qty == null && l.order_uom == null && l.order_uom_factor == null);
    throw new BadRequestException(sinNada
      ? 'El traspaso no dice en qué unidad se pidió cada producto. Si tenías la pantalla abierta desde antes, recárgala y vuelve a generarlo.'
      : `El traspaso trae ${no.length} renglón(es) que no se pueden escribir en la unidad en que se pidieron: ${mensajeLevantados(no.map((x) => ({ ...x, sku: clave.get(x.sku) || x.sku })))}.`);
  }

  async createRequisitionBatch(
    dto: { requisitions?: CreateRequisitionDto[]; allow_duplicate?: boolean },
    opts?: { autoAprobar?: boolean },
  ): Promise<LoteRequisicionesCreado> {
    const tenantId = this.tenantCtx.requireTenantId();
    const entrada = dto?.requisitions || [];
    if (!entrada.length) throw new BadRequestException('El lote no trae requisiciones');
    if (entrada.length > 300) throw new BadRequestException('Máximo 300 requisiciones por lote');
    // `[PQ.17]` D23: la fracción de caja se frena al GENERAR, no al empujar. El adaptador ya la
    // rechazaba (RA-FIX.3), pero eso ocurre después de aprobar, y mientras tanto el documento se
    // ve perfecto. Medido 2026-10-27: 21 requisiciones vivas ($2.87 M, 39 renglones) iban a
    // rebotar en Kepler por esto. Nunca se redondea: se dice cuáles y se devuelve el lote entero.
    // Una fracción de caja que SÍ es un número entero de piezas pasa: el adaptador la escribe en
    // la unidad base (misma regla que `piezasEnteras`). El factor sale del resolvedor canónico.
    // `[PQ.91]` El almacén del RENGLÓN: en la compra consolidada, la sucursal destino cuyas cajas se capturaron.
    const almDe = (r: CreateRequisitionDto, l: { destination_warehouse_id?: string | null }): string =>
      (l.destination_warehouse_id && UUID_RX.test(l.destination_warehouse_id) ? l.destination_warehouse_id : String(r.warehouse_id));
    // `[PQ.197]` Sólo la COMPRA: el traspaso se juzga en la unidad en que se levantó (`revisarLevantadas`), donde
    // 1 bulto de 19.75 kilos es entero aunque su base no lo sea.
    const deCompra = (r: CreateRequisitionDto) => (r.source_type === 'branch' ? [] : r.lines || []);
    const conFraccion = entrada.flatMap((r) => deCompra(r).filter((l) => { const n = Number(l.final_qty); return Number.isFinite(n) && n !== Math.round(n); }).map((l) => ({ warehouse_id: almDe(r, l), product_id: String(l.product_id) })));
    const uxcPorProducto = conFraccion.length ? await this.uxcDeProductos(conFraccion) : new Map<string, number>();
    for (let i = 0; i < entrada.length; i++) {
      const frac = renglonesSinUnidadEntera(deCompra(entrada[i]).map((l) => ({ sku: String(l.product_id), final_qty: l.final_qty, piezas_por_caja: uxcPorProducto.get(`${almDe(entrada[i], l)}|${l.product_id}`) ?? null })));
      if (frac.length) {
        throw new BadRequestException(`Documento ${i + 1} de ${entrada.length}: ${frac.length} renglón(es) que no son cajas enteras ni piezas enteras (producto ${frac.slice(0, 3).map((f) => f.sku.slice(0, 8)).join(', ')}${frac.length > 3 ? '…' : ''}). Kepler no los acepta así: déjalos en cajas o piezas completas. No se creó ningún documento del lote.`);
      }
    }
    // Las compras primero: una bajada no puede apuntar a algo que todavía no se insertó.
    const orden = entrada.map((r, i) => ({ r, i }))
      .sort((a, b) => (a.r.source_type === 'branch' ? 1 : 0) - (b.r.source_type === 'branch' ? 1 : 0));
    const vigCols = await this.tk.run((trx) => this.loteColsListas(trx));
    const userId = this.tenantCtx.get()?.userId ?? null;
    const lote = await this.tk.run(async (trx) => {
      // `[RA-UX.1b]` Antes de crear NADA: ¿esta persona ya generó estos mismos renglones de compra
      // en la última hora? Medido: 9 de 106 lotes eran eso. Se contesta 409 con lo encontrado y la
      // pantalla ofrece confirmarlo; `allow_duplicate` es esa confirmación. Sin autor (llamada de
      // sistema) no hay "la misma persona" con qué comparar: no se frena.
      if (userId && dto?.allow_duplicate !== true) {
        const rep = await this.loteRepetido(trx, tenantId, userId, entrada);
        if (rep) {
          this.logger.warn(`Lote repetido frenado (${rep.renglones}/${rep.de} renglones, ${rep.lotes.join(', ')}) — usuario ${userId}`);
          throw new ConflictException({ statusCode: 409, code: 'LOTE_REPETIDO', message: mensajeLoteRepetido(rep), repetido: rep });
        }
      } else if (userId) {
        this.logger.warn(`Lote generado con allow_duplicate por ${userId}: la persona confirmó repetir`);
      }
      const year = new Date().getFullYear();
      const batchId = randomUUID();
      let batchFolio: string | null = null;
      if (vigCols) {
        const s = await trx.raw(
          `INSERT INTO commercial.purchase_doc_sequences (tenant_id, year, doc_kind, last_seq) VALUES (?, ?, 'RQL', 1)
           ON CONFLICT (tenant_id, year, doc_kind) DO UPDATE SET last_seq = commercial.purchase_doc_sequences.last_seq + 1
           RETURNING last_seq`, [tenantId, year]);
        batchFolio = `RQ-LOTE-${year}-${String(s.rows[0].last_seq).padStart(5, '0')}`;
      }
      const porIndice = new Map<number, string>();   // índice en el arreglo → id creado
      const creadas: Array<{ id: string; folio: string; source_type: string }> = [];
      const comprarA = await this.contextoComprarA(trx, tenantId, entrada);
      for (const { r, i } of orden) {
        // `[RA-PEND.2]` DECIR CUÁL FALLÓ. El lote es todo-o-nada, así que una sola línea mala tira
        // los 117 documentos y el comprador leía "No se creó NINGUNA requisición" sin saber dónde
        // mirar. ⛔ Y tampoco lo sabíamos nosotros: medido el 2026-10-07, **9 de 15 «Armar»
        // fallaron** (gerente_compras 6 de 7, auxiliar_compras 3 de 7) en ~12 ms —o sea una
        // validación, no un timeout— y lo único que quedó fue un contador en `analytics.ui_usage`,
        // que cuenta errores y no guarda el motivo. Los logs del pod ya habían rotado.
        // Acá el motivo se queda pegado al documento que lo causó, en el mensaje Y en el log.
        const hecha = await this.insertRequisition(trx, tenantId, r, { comprarA }).catch((e: Error) => {
          const quien = `documento ${i + 1} de ${entrada.length}`
            + ` (${r.source_type === 'branch' ? 'traspaso' : 'compra'}`
            + `${r.supplier_id ? `, proveedor ${r.supplier_id}` : ''}, almacén ${r.warehouse_id}, ${(r.lines || []).length} renglón/es)`;
          this.logger.warn(`Lote rechazado en el ${quien}: ${e.message}`);
          throw new BadRequestException(`${e.message} — falló el ${quien}. El lote entero se revirtió.`);
        });
        porIndice.set(i, hecha.id);
        creadas.push({ id: hecha.id, folio: hecha.folio, source_type: r.source_type === 'branch' ? 'branch' : 'supplier' });
        if (vigCols) {
          const origen = typeof r.link_to === 'number' ? porIndice.get(r.link_to) ?? null : null;
          await trx('commercial.purchase_requisitions').where({ tenant_id: tenantId, id: hecha.id })
            .update({ batch_id: batchId, batch_folio: batchFolio, origin_requisition_id: origen });
        }
      }
      this.logger.log(`Lote ${batchFolio ?? batchId}: ${creadas.length} requisición(es)`);
      return {
        batch_id: batchId, batch_folio: batchFolio, total: creadas.length,
        compras: creadas.filter((x) => x.source_type === 'supplier').length,
        traspasos: creadas.filter((x) => x.source_type === 'branch').length,
        folios: creadas.map((x) => x.folio),
        ids: creadas.map((x) => x.id),
      };
    });
    const { ids, ...res } = lote;
    // `[PQ.27]` **D1 (Edgar, 2026-10-29): quien tiene permiso de autorizar no pasa por una segunda
    // pantalla para aprobar lo que acaba de generar.** Medido en 30 d: 61 % de las aprobaciones las
    // hacía quien creó la requisición y 93 % en lote — la cola era un sello, no un control. Se
    // aprueba DESPUÉS de cerrar la transacción del lote (el lote es todo-o-nada; la aprobación no):
    // cada una pasa por `approve` con sus frenos (costo movido > 5 %, D2) y lo que no pasa queda
    // pendiente, en la cola, con su motivo. El envío a Kepler sale después de contestar
    // (`bulkEstado` → `empujarLoteAKepler`). Sin el permiso, todo queda en la cola como antes.
    if (!opts?.autoAprobar) return { ...res, aprobacion: { automatica: false, aprobadas: 0, fallas: [] } };
    const r = await this.bulkEstado(ids, 'approve');
    const folioDe = new Map(ids.map((id, k) => [id, res.folios[k]] as const));
    this.logger.log(`[PQ.27] Lote ${res.batch_folio ?? res.batch_id}: ${r.hechas} de ${ids.length} aprobadas al generar`);
    const sinEscritura = await this.traspasosSinEscritura(r.ok);
    return {
      ...res,
      aprobacion: {
        automatica: true, aprobadas: r.hechas, traspasos_sin_escritura: sinEscritura,
        fallas: r.fallas.map((x) => ({ folio: folioDe.get(x.id) ?? x.id, motivo: x.motivo })),
      },
    };
  }

  /**
   * `[PQ.31]` Cuántos de estos documentos son traspasos cuya sucursal de ORIGEN (donde se escribe el
   * U-D-40, `[KR.10]`) tiene la escritura de traspasos apagada en `kepler_push_switch`. Mismo
   * interruptor que lee el envío: lo que aquí cuenta como «no sale» es lo que el envío rechazaría.
   * Si no se puede leer, `null` (no medido), nunca 0.
   */
  private async traspasosSinEscritura(ids: string[]): Promise<number | null> {
    if (!ids.length) return 0;
    try {
      return await this.tk.run(async (trx) => {
        const r = await trx.raw(
          `SELECT count(*)::int AS n
             FROM commercial.purchase_requisitions q
             JOIN commercial.warehouses sw ON sw.tenant_id = q.tenant_id AND sw.id = q.source_warehouse_id
             LEFT JOIN commercial.kepler_push_switch s
                    ON s.tenant_id = q.tenant_id AND s.sucursal = sw.kepler_code AND s.tipo = 'traspaso'
            WHERE q.tenant_id = ? AND q.id = ANY(?::uuid[]) AND q.source_type = 'branch'
              AND COALESCE(s.encendida, false) = false`,
          [this.tenantCtx.requireTenantId(), ids]);
        return Number(r.rows[0]?.n ?? 0);
      });
    } catch (e: unknown) {
      this.logger.warn(`[PQ.31] No se pudo medir traspasos sin escritura: ${(e as Error)?.message}`);
      return null;
    }
  }

  /**
   * `[RA-UX.1b]` La consulta del candado, en un SAVEPOINT: si falla (una columna que todavía no
   * llegó, un cast raro), la transacción del lote NO queda abortada y el lote se crea como antes.
   * Se elige fallar abierto a propósito: un candado que tumba «Generar» para todos es peor que
   * el doble que viene a frenar. La falla se deja en el log, no se traga.
   */
  private async loteRepetido(trx: Knex.Transaction, tenantId: string, userId: string, docs: CreateRequisitionDto[]): Promise<LoteRepetido | null> {
    try {
      return await trx.transaction((sp) => buscarLoteRepetido(sp, { tenantId, userId, docs }));
    } catch (e) {
      this.logger.warn(`[RA-UX.1b] el candado de lote repetido no pudo medir, el lote sigue: ${(e as Error).message}`);
      return null;
    }
  }

  /**
   * `[RQ.8]` LA BANDEJA, POR LOTE: una fila por «Armar», no por documento.
   *
   * Es la vista que faltaba. Medido: el promedio es 8.2 documentos por generación y el peor 117,
   * así que la lista plana obliga a leer 117 renglones para entender **un** clic.
   *
   * ⚠️ Pagina por LOTE, no por documento: agrupar la página de 50 documentos partiría lotes por
   * la mitad y el conteo de cada uno mentiría según dónde cayera el corte.
   *
   * ⚠️ Lo anterior a la migración tiene `batch_id` NULL. Se agrupa por su propio id, o sea sale
   * como **lote de uno** — que es lo que de verdad se sabe de ellas. Inventarles un lote hacia
   * atrás con una ventana de tiempo sería publicar una reconstrucción como si fuera un hecho.
   */
  async listRequisitionBatches(q: { estado?: string; source_type?: string; page?: number; pageSize?: number }) {
    const tenantId = this.tenantCtx.requireTenantId();
    const page = Math.max(1, Number(q.page) || 1);
    const pageSize = Math.min(100, Math.max(1, Number(q.pageSize) || 25));
    return this.tk.run(async (trx) => {
      if (!(await this.loteColsListas(trx))) return { total: 0, page, pageSize, rows: [], disponible: false };
      const binds: Record<string, unknown> = { t: tenantId };
      const conds = ['r.tenant_id = :t'];
      if (q.estado) { conds.push('r.estado = :est'); binds.est = q.estado; }
      if (q.source_type === 'supplier' || q.source_type === 'branch') { conds.push('r.source_type = :st'); binds.st = q.source_type; }
      const where = conds.join(' AND ');
      // [PQ.162] Lo que se va a pagar por el lote (compras con impuestos, traspasos al costo).
      const conKdii = await this.kdiiLista(trx);
      const inner = `
        SELECT COALESCE(r.batch_id, r.id)                                   AS lote,
               max(r.batch_folio)                                           AS batch_folio,
               count(*)::int                                                AS documentos,
               count(*) FILTER (WHERE r.source_type = 'supplier')::int      AS compras,
               count(*) FILTER (WHERE r.source_type = 'branch')::int        AS traspasos,
               count(DISTINCT r.warehouse_id)::int                          AS almacenes,
               count(DISTINCT r.supplier_id) FILTER (WHERE r.supplier_id IS NOT NULL)::int AS proveedores,
               COALESCE(sum(r.total_lines), 0)::int                         AS renglones,
               COALESCE(sum(r.total_cost), 0)                               AS monto,
               ${conKdii ? `COALESCE(sum(${CommercialReplenishmentService.SQL_MONTO_CI}), 0)` : 'NULL::numeric'} AS monto_ci,
               min(r.created_at)                                            AS created_at,
               floor(extract(epoch FROM now() - min(r.created_at)) / 86400)::int AS dias,
               -- El estado del LOTE no se inventa: si todos coinciden es ése, y si no, se DICE
               -- que está mezclado. Un "pendiente" sobre un lote medio aprobado sería mentira.
               CASE WHEN count(DISTINCT r.estado) = 1 THEN min(r.estado) ELSE 'mixto' END AS estado,
               count(*) FILTER (WHERE r.estado = 'pending_approval')::int   AS pendientes,
               max(u.username)                                              AS autor,
               (array_agg(DISTINCT sup.name) FILTER (WHERE sup.name IS NOT NULL))[1:3] AS proveedor_muestra,
               (array_agg(DISTINCT w.code ORDER BY w.code))[1:6]            AS almacen_muestra
          FROM commercial.purchase_requisitions r
          LEFT JOIN identity.users u      ON u.id = r.created_by
          LEFT JOIN catalog.suppliers sup ON sup.tenant_id = r.tenant_id AND sup.id = r.supplier_id
          LEFT JOIN commercial.warehouses w ON w.tenant_id = r.tenant_id AND w.id = r.warehouse_id
          LEFT JOIN (${this.sqlRequisicionCI(conKdii, ':t')}) ci ON ci.requisition_id = r.id
         WHERE ${where}
         GROUP BY COALESCE(r.batch_id, r.id)`;
      // [PQ.162] El conteo no necesita los impuestos: se cuenta sin la subconsulta (cuesta ~137 ms).
      const tot = (await trx.raw(`SELECT count(DISTINCT COALESCE(r.batch_id, r.id))::int c
          FROM commercial.purchase_requisitions r WHERE ${where}`, binds)).rows[0];
      const rows = (await trx.raw(
        `${inner} ORDER BY min(r.created_at) DESC LIMIT ${pageSize} OFFSET ${(page - 1) * pageSize}`, binds)).rows;
      // `[RQ.11]` CUÁNTOS LOTES DE VERDAD HAY. Sin esto la pantalla no puede distinguir
      // "agrupado por lote" de "la misma lista con una columna de más": lo anterior a la
      // migración se agrupa por su propio id, o sea **619 lotes de un documento, ninguno con
      // folio** (medido en prod el 2026-10-06). Abrir ahí por default sería peor que la lista
      // plana, y el front necesita el dato para decidir — no se adivina desde las filas de UNA
      // página.
      const real = (await trx.raw(
        `SELECT count(DISTINCT r.batch_id)::int c FROM commercial.purchase_requisitions r
          WHERE r.tenant_id = :t AND r.batch_id IS NOT NULL`, { t: tenantId })).rows[0];
      return { total: Number(tot?.c || 0), page, pageSize, rows, disponible: true, con_lote: Number(real?.c || 0) };
    });
  }

  /**
   * `[PQ.162]` **Lo que se va a pagar por cada requisición de compra**, derivado al leer (nunca
   * guardado): Σ `line_cost` × (1 + IVA% + IEPS%) con la ficha de Kepler (`kdii`) del almacén que la
   * ordena, o la de CEDIS si ese almacén no tiene ficha — la misma regla que la ficha de la
   * requisición y que el sink. Medido el 2026-11-27 contra el `c16` de las 406 requisiciones que la
   * Suite escribió en Kepler: 388 a menos de $1; de las 18 restantes, 10 son documentos de Kepler
   * cuyo SUBTOTAL ya no es el de la requisición (folio cruzado en 03, o vacío) y 8 tienen en Kepler
   * una tasa que la ficha de hoy ya no trae (cambió después; para una compra nueva manda la de hoy).
   *
   * `[PQ.164]` Desde el 2026-11-27 también los traspasos («todo es con impuestos», Edgar): la mercancía vale lo
   * que se pagó por ella. `sin_tasa` cuenta renglones sin ficha (van sin impuesto).
   * Sin la réplica (base de pruebas) devuelve cero filas, los montos `_ci` van null y la pantalla lo DECLARA.
   * Cuesta ~137 ms sobre todas las requisiciones del tenant: se une sólo donde se SUMA (resumen y
   * lotes); la página se pide por sus ids con `extra`.
   */
  private sqlRequisicionCI(conKdii: boolean, tenant: string, extra = ''): string {
    if (!conKdii) return 'SELECT NULL::uuid AS requisition_id, NULL::numeric AS total_ci, NULL::int AS sin_tasa WHERE false';
    return `SELECT l.requisition_id,
               round(sum(l.line_cost * (1 + COALESCE(abs(COALESCE(k.c18, k0.c18)) + abs(COALESCE(k.c19, k0.c19)), 0) / 100.0)), 2) AS total_ci,
               count(*) FILTER (WHERE k.c1 IS NULL AND k0.c1 IS NULL AND l.final_qty > 0)::int AS sin_tasa
          FROM commercial.purchase_requisitions r0
          JOIN commercial.purchase_requisition_lines l ON l.tenant_id = r0.tenant_id AND l.requisition_id = r0.id
          JOIN catalog.products pr0 ON pr0.tenant_id = l.tenant_id AND pr0.id = l.product_id
          LEFT JOIN commercial.warehouses w0 ON w0.tenant_id = r0.tenant_id AND w0.id = r0.warehouse_id
          LEFT JOIN kepler_ods.kdii k  ON k.sucursal = w0.code AND k.c1 = pr0.sku
          LEFT JOIN kepler_ods.kdii k0 ON k0.sucursal = '00' AND k0.c1 = pr0.sku
         WHERE r0.tenant_id = ${tenant}${extra}
         GROUP BY l.requisition_id`;
  }
  /** `[PQ.162]`/`[PQ.164]` El monto de una requisición con impuestos (compra y traspaso). Sin réplica: el sin impuestos. */
  private static readonly SQL_MONTO_CI = `COALESCE(ci.total_ci, r.total_cost)`;
  /** `[PQ.162]` ¿Está la réplica de la ficha de Kepler? Se pregunta una vez por proceso. */
  private rqKdii: boolean | null = null;
  private async kdiiLista(trx: Knex.Transaction): Promise<boolean> {
    if (this.rqKdii != null) return this.rqKdii;
    try { this.rqKdii = !!(await trx.raw(`SELECT to_regclass('kepler_ods.kdii') IS NOT NULL AS t`)).rows?.[0]?.t; }
    catch { this.rqKdii = false; }
    if (!this.rqKdii) this.logger.warn('[PQ.162] sin kepler_ods.kdii: los montos de requisiciones se publican sin impuestos y lo dicen.');
    return this.rqKdii;
  }

  /** `[RQ.8]` ¿Llegó la migración del lote? Se pregunta, no se asume (igual que `[RQ.1]`). */
  private rqLoteCols: boolean | null = null;
  private async loteColsListas(trx: Knex.Transaction): Promise<boolean> {
    if (this.rqLoteCols != null) return this.rqLoteCols;
    try {
      const r = await trx.raw(`SELECT EXISTS(SELECT 1 FROM information_schema.columns
        WHERE table_schema='commercial' AND table_name='purchase_requisitions'
          AND column_name='batch_id') AS t`);
      this.rqLoteCols = !!r.rows?.[0]?.t;
    } catch { this.rqLoteCols = false; }
    if (!this.rqLoteCols)
      this.logger.warn('[RQ.8] falta la migración 20261006190000 — las requisiciones se crean igual, pero sueltas: sin folio de lote y sin liga bajada→compra.');
    return this.rqLoteCols;
  }

  async listRequisitions(
    q: { estado?: string; warehouse_id?: string; source_type?: string; batch_id?: string; search?: string; kepler?: string; de_sucursal?: string; page?: number; pageSize?: number },
  ): Promise<RequisitionListDto> {
    const tenantId = this.tenantCtx.requireTenantId();
    const page = Math.max(1, Number(q.page) || 1);
    const pageSize = Math.min(200, Math.max(1, Number(q.pageSize) || 50));
    await this.asociarOcDeKepler(tenantId);
    return this.tk.run(async (trx) => {
      // Se preguntan ANTES de armar el WHERE: la búsqueda toca `batch_folio`, que no existe
      // hasta que corre la migración, y un SELECT sobre una columna ausente es un 42703 que se
      // lleva la bandeja entera.
      const vigCols = await this.vigenciaColsListas(trx);
      const loteCols = await this.loteColsListas(trx);
      // `[PQ.130]` Las columnas que pueden faltar (RQ.15) se leen una por una, no con `to_jsonb(r)`.
      const opc = await this.rqColumnaOpcional(trx);
      const base = trx('commercial.purchase_requisitions as r')
        .leftJoin('commercial.warehouses as w', (j) => j.on('w.tenant_id', 'r.tenant_id').andOn('w.id', 'r.warehouse_id'))
        .leftJoin('catalog.suppliers as sup', (j) => j.on('sup.tenant_id', 'r.tenant_id').andOn('sup.id', 'r.supplier_id'))
        .leftJoin('commercial.warehouses as sw', (j) => j.on('sw.tenant_id', 'r.tenant_id').andOn('sw.id', 'r.source_warehouse_id'))
        .where('r.tenant_id', tenantId);
      if (q.warehouse_id && UUID_RX.test(q.warehouse_id)) base.andWhere('r.warehouse_id', q.warehouse_id);
      if (q.source_type && (q.source_type === 'supplier' || q.source_type === 'branch')) {
        base.andWhere('r.source_type', q.source_type);
      }
      // `[RQ.8]` Los documentos de UN lote. Es lo que abre la fila de la bandeja agrupada.
      if (q.batch_id && UUID_RX.test(q.batch_id)) base.andWhere('r.batch_id', q.batch_id);
      // `[AB.32]` Sólo lo que pidieron las sucursales (D15: Compras lo atiende aquí, no en otra bandeja).
      // Por `opc` por lo mismo que la OC de abajo: sin la migración la marca no existe y no hay ninguna.
      if (q.de_sucursal === '1' || q.de_sucursal === 'true') {
        base.andWhereRaw(`(${opc('requested_by_branch')}) = 'true'`);
      }
      // `[RQ.9]` Buscar por folio o por proveedor. Hasta acá el ÚNICO filtro de la pantalla era
      // el estado: con 670 requisiciones y 50 por página, encontrar un folio eran 14 páginas.
      if (q.search && q.search.trim()) {
        const t = `%${q.search.trim()}%`;
        base.andWhere((w) => {
          w.whereRaw('r.folio ILIKE ?', [t]).orWhereRaw('sup.name ILIKE ?', [t]);
          if (loteCols) w.orWhereRaw("COALESCE(r.batch_folio, '') ILIKE ?", [t]);
        });
      }
      // `[RQ.16]` ⛔ **EL RESUMEN SE MIDE ANTES DE APLICAR EL ESTADO, y es la corrección.**
      //
      // Hasta acá el resumen salía del universo **ya filtrado por estado**, y la pantalla abre
      // fija en `pending_approval`. El 2026-10-19, con la cola de pendientes en **0** —Arizbeth
      // la vació: 14 el 16-oct, 0 hoy— la bandeja se veía ASÍ: los cuatro indicadores en cero,
      // la tabla diciendo *«Sin lotes con este filtro»* y, al lado, *«75 lote(s) armado(s)»*.
      // Detrás había **1,049 requisiciones** (529 aprobadas, 131 ordenadas, 20 recibidas). Se
      // reportó como *"requisiciones salía vacía"*, y no era un error: era la pantalla diciendo
      // la verdad sobre un filtro y nada sobre el resto.
      //
      // ⭐ Una tira que se llama «Requisiciones por estado» existe para contestar **dónde está
      // lo que hay**; medida dentro de un estado no puede contestarlo nunca — los otros tres
      // valen 0 por construcción, no por medición. Los demás filtros (almacén, tipo, búsqueda,
      // lote) **sí** la acotan: ésos son el universo del que se pregunta.
      const baseResumen = base.clone();
      if (q.estado) base.andWhere('r.estado', q.estado);
      // `[PQ.1]` Las aprobadas que NO tienen documento en Kepler: es el drill de la casilla del
      // tablero (regla Q.4: el número que denuncia lleva a su lugar de arreglo con el filtro
      // puesto). Mismo `opc` que el SELECT: la columna puede faltar si el deploy llega
      // antes que su migración. Sólo tiene sentido sobre `approved`: en los demás estados el
      // documento del ERP es otro (la OC) y no se mide acá.
      if (q.kepler === 'sin_documento') {
        base.andWhere('r.estado', 'approved').andWhereRaw(`${opc('kepler_folio')} IS NULL`);
      }

      const totalRow: any = await base.clone().clearSelect().clearOrder().count('* as c').first();
      const rows = await base.clone()
        // `[PQ.108]` Quién la mandó y de qué sucursal es esa persona. Sólo en la página (no en el
        // conteo ni en el resumen): dos juntas por llave primaria, no multiplican filas.
        .leftJoin('identity.users as cu', 'cu.id', 'r.created_by')
        .leftJoin('commercial.warehouses as cuw', (j) => j.on('cuw.tenant_id', 'r.tenant_id').andOn('cuw.id', 'cu.warehouse_id'))
        .select('r.id', 'r.folio', 'r.estado', 'r.source_type', 'r.source_warehouse_id', 'r.target_basis', 'r.total_lines', 'r.total_units', 'r.total_cost',
          'r.notes', 'r.created_at', 'r.approved_at',
          ...(vigCols ? ['r.recalculated_at'] : []),
          ...(loteCols ? ['r.batch_id', 'r.batch_folio', 'r.origin_requisition_id'] : []),
          trx.raw('w.code AS warehouse_code'), trx.raw('w.name AS warehouse_name'),
          trx.raw('sup.name AS supplier_name'),
          // `[RQ.15]` La orden de compra de Kepler. ⚠️ Columnas que pueden faltar si el código llega a
          // prod antes que su migración (el deploy y las migraciones viajan por caminos distintos):
          // `opc` las lee si existen y da NULL si no, para que la lista NO se caiga con un 42703.
          trx.raw(`${opc('oc_sucursal')} AS oc_sucursal`),
          trx.raw(`${opc('oc_folio')} AS oc_folio`),
          // `[KR.8]` La REQUISICIÓN que esta Suite escribió en Kepler — otro documento que la OC
          // de arriba, que la captura una persona.
          trx.raw(`${opc('kepler_sucursal')} AS kepler_sucursal`),
          trx.raw(`${opc('kepler_folio')} AS kepler_folio`),
          trx.raw(`${opc('kepler_error')} AS kepler_error`),
          // `[AB.29]` / `[AB.32]` Pedida por sucursal y, si se rechazó, por qué.
          trx.raw(`COALESCE((${opc('requested_by_branch')})::boolean, false) AS requested_by_branch`),
          trx.raw(`${opc('rejection_reason')} AS rejection_reason`),
          trx.raw(`${opc('rejected_at')} AS rejected_at`),
          trx.raw('sw.code AS source_warehouse_code'), trx.raw('sw.name AS source_warehouse_name'),
          trx.raw(`COALESCE(NULLIF(btrim(cu.nombre), ''), cu.username) AS created_by_name`),
          trx.raw('cuw.name AS created_by_warehouse_name'),
          // `[RQ.2]` La ANTIGUEDAD viaja en la fila. Sin ella la lista ordena por fecha y el
          // lector tiene que restar de cabeza para darse cuenta de que esa requisicion lleva
          // 77 dias parada. Se calcula en el servidor, con SU reloj, no con el del navegador
          // (VP.0 midio 21 de 24 pildoras de esta app mintiendo por medir el reloj del cliente).
          trx.raw(`floor(extract(epoch FROM now() - r.created_at) / 86400)::int AS dias`))
        .orderBy('r.created_at', 'desc').limit(pageSize).offset((page - 1) * pageSize);

      // `[RQ.2]` LA VIGENCIA, SOLO DE LA PAGINA QUE SE MUESTRA. Cruzar los renglones contra el
      // plan de hoy cuesta; hacerlo sobre las 670 para pintar 50 seria pagar 13 veces de mas.
      const vig = await this.vigenciaDeRequisiciones(trx, tenantId, rows.map((r: any) => r.id));
      for (const r of rows as any[]) r.vigencia = vig.get(r.id) ?? null;

      // `[PQ.112.4]` V0: cuánto de su OC llegó, para TODAS las compras recibidas del universo del resumen, no sólo
      // la página: la tira cuenta las parciales y la página las pinta con la misma lectura (auditoría del 17-dic: la
      // casilla «Recibidas» las sumaba como completas junto a filas que decían «Recibida parcial»). Medido el
      // 2026-12-17: 444 OC en ~130 ms. Si la réplica falla, la lista sigue y cada recibida con OC dice «sin dato».
      const ocDe = (o: { oc_sucursal: string; oc_folio: string }) => ({ sucursal: o.oc_sucursal, folio: o.oc_folio });
      const sinDatoDe = (o: { oc_folio: string }): RecepcionDeLaOc => ({ renglones: 0, sin_llegar: 0, oc: String(o.oc_folio).trim(), sin_dato: true });
      const recibidasU = (await baseResumen.clone().clearSelect().clearOrder()
        .where('r.estado', 'received').where('r.source_type', 'supplier')
        .whereRaw(`(${opc('oc_folio')}) IS NOT NULL AND (${opc('oc_sucursal')}) IS NOT NULL`)
        .select('r.id', trx.raw(`${opc('oc_sucursal')} AS oc_sucursal`), trx.raw(`${opc('oc_folio')} AS oc_folio`))) as Array<{ id: string; oc_sucursal: string; oc_folio: string }>;
      let recU = new Map<string, RecepcionDeLaOc>();
      if (recibidasU.length) {
        try {
          // En un punto de guardado: un error de la réplica no debe dejar abortada la transacción de la lista.
          recU = await trx.transaction((sp) => recepcionDeOcs(sp, recibidasU.map(ocDe)));
        } catch (e: unknown) {
          this.logger.warn(`[PQ.112.4] No se pudo leer cuánto de la OC llegó: ${(e as Error)?.message}`);
        }
      }
      const recDe = (o: { oc_sucursal: string; oc_folio: string }) => recU.get(claveOc(ocDe(o))) ?? sinDatoDe(o);
      type FilaRecepcion = { estado: string; source_type?: string | null; oc_folio?: string | null; oc_sucursal?: string | null; recepcion_oc?: RecepcionDeLaOc | null };
      for (const fila of rows as unknown as FilaRecepcion[]) {
        if (fila.estado === 'received' && fila.source_type === 'supplier' && fila.oc_folio && fila.oc_sucursal) {
          fila.recepcion_oc = recDe({ oc_sucursal: fila.oc_sucursal, oc_folio: fila.oc_folio });
        }
      }
      let nParcial = 0, nSinDato = 0;
      for (const r of recibidasU) {
        const e = estadoDeRecepcion(recDe(r));
        if (e === 'parcial') nParcial++; else if (e === 'sin_dato') nSinDato++;
      }

      // `[PQ.162]` Lo que se va a pagar por cada compra de la página (con impuestos). Sólo sus ids:
      // la subconsulta entera cuesta ~137 ms y aquí se pintan 50. Traspaso o sin réplica = null.
      const conKdii = await this.kdiiLista(trx);
      const filasCI = rows as unknown as Array<{ id: string; source_type?: string | null; total_cost_ci?: number | null; sin_tasa?: number | null }>;
      const idsCompra = filasCI.map((r) => r.id);   // [PQ.164] compras y traspasos
      if (conKdii && idsCompra.length) {
        const ci = new Map<string, { total_ci: string; sin_tasa: number }>(
          ((await trx.raw(this.sqlRequisicionCI(true, '?', ' AND r0.id = ANY(?)'), [tenantId, idsCompra])).rows as Array<{ requisition_id: string; total_ci: string; sin_tasa: number }>)
            .map((x) => [String(x.requisition_id), x]));
        for (const r of filasCI) {
          const x = ci.get(String(r.id));
          r.total_cost_ci = x ? Number(x.total_ci) : null;
          r.sin_tasa = x ? Number(x.sin_tasa) : null;
        }
      }

      // `[RQ.2]` EL RESUMEN POR ESTADO, SOBRE TODO EL UNIVERSO (no sobre la pagina, y desde
      // `[RQ.16]` tampoco sobre el estado filtrado — ver arriba).
      // Es lo que faltaba para que alguien pueda ver que hay 610 esperando: la lista devolvia
      // un `total` y nada mas, y con el filtro por defecto en "todos los estados" las pendientes
      // quedaban mezcladas con las canceladas y las recibidas, 50 por pagina, ordenadas por
      // fecha — o sea que las mas viejas, que son las que importan, caian en la pagina 12.
      // `[PQ.162]` El resumen suma lo que se va a pagar: une la subconsulta de impuestos (sólo aquí).
      const MCI = CommercialReplenishmentService.SQL_MONTO_CI;
      const resumenRows = await baseResumen.clone().clearSelect().clearOrder()
        .leftJoin(trx.raw(`(${this.sqlRequisicionCI(conKdii, '?')}) AS ci`, [tenantId]), 'ci.requisition_id', 'r.id')
        .groupBy('r.estado')
        .select('r.estado',
          trx.raw('count(*)::int AS n'),
          trx.raw('COALESCE(sum(r.total_cost), 0) AS monto'),
          trx.raw(`COALESCE(sum(${MCI}), 0) AS monto_ci`),
          trx.raw(`COALESCE(sum(${MCI}) FILTER (WHERE r.created_at < now() - interval '30 days'), 0) AS monto_mas_30_ci`),
          trx.raw(`COALESCE(sum(${MCI}) FILTER (WHERE ${opc('kepler_folio')} IS NULL), 0) AS monto_sin_kepler_ci`),
          trx.raw(`COALESCE(max(floor(extract(epoch FROM now() - r.created_at) / 86400)), 0)::int AS dias_max`),
          trx.raw(`COALESCE(round(avg(floor(extract(epoch FROM now() - r.created_at) / 86400))), 0)::int AS dias_prom`),
          // `[RQ.2]` El corte de 30 días no es de gusto: es el escalón donde la medición cambia de
          // régimen. En prod, el costo capturado ya se había movido en el 13.6 % de los renglones
          // de 8-30 días y en el 83.5 % de los de 31-60 — ahí es donde la requisición deja de ser
          // verdad y hay que recalcularla antes de aprobar.
          trx.raw(`count(*) FILTER (WHERE r.created_at < now() - interval '30 days')::int AS n_mas_30`),
          trx.raw(`COALESCE(sum(r.total_cost) FILTER (WHERE r.created_at < now() - interval '30 days'), 0) AS monto_mas_30`),
          // `[PQ.1]` ¿Salió a Kepler? Tres ausencias que no son la misma. Se cuentan dentro de
          // CADA estado; la pantalla las lee sólo en `approved`, donde la salida es el `X-A-30`
          // / `U-D-40` que escribe la Suite. Con `opc` por la misma razón que el SELECT.
          trx.raw(`count(*) FILTER (WHERE ${opc('kepler_folio')} IS NOT NULL)::int AS n_kepler`),
          trx.raw(`count(*) FILTER (WHERE ${opc('kepler_folio')} IS NULL AND ${opc('kepler_error')} IS NOT NULL)::int AS n_kepler_error`),
          trx.raw(`count(*) FILTER (WHERE ${opc('kepler_folio')} IS NULL AND ${opc('kepler_error')} IS NULL)::int AS n_sin_empujar`),
          // `[PQ.14]` El apagado (KR) se separa de la falla real: mismo texto que escribe
          // `pushToKepler` cuando no hay KEPLER_PUSH_URL / KEPLER_PUSH_URL_NN.
          trx.raw(`count(*) FILTER (WHERE ${opc('kepler_folio')} IS NULL AND ${opc('kepler_error')} ~* '(apagad|sin configurar)')::int AS n_kepler_apagado`),
          trx.raw(`COALESCE(sum(r.total_cost) FILTER (WHERE ${opc('kepler_folio')} IS NULL), 0) AS monto_sin_kepler`),
          trx.raw(`COALESCE(max(floor(extract(epoch FROM now() - r.created_at) / 86400)) FILTER (WHERE ${opc('kepler_folio')} IS NULL), 0)::int AS dias_max_sin_kepler`));
      const resumen = (resumenRows as any[]).map((x) => ({
        estado: String(x.estado), n: Number(x.n) || 0, monto: Number(x.monto) || 0,
        dias_prom: Number(x.dias_prom) || 0, dias_max: Number(x.dias_max) || 0,
        n_mas_30: Number(x.n_mas_30) || 0, monto_mas_30: Number(x.monto_mas_30) || 0,
        n_kepler: Number(x.n_kepler) || 0, n_kepler_error: Number(x.n_kepler_error) || 0, n_sin_empujar: Number(x.n_sin_empujar) || 0,
        n_kepler_apagado: Number(x.n_kepler_apagado) || 0,
        monto_sin_kepler: Number(x.monto_sin_kepler) || 0, dias_max_sin_kepler: Number(x.dias_max_sin_kepler) || 0,
        // `[PQ.162]` Lo mismo, como se paga. Sin la réplica de Kepler no se miden: van null y se dice.
        monto_ci: conKdii ? Number(x.monto_ci) || 0 : null,
        monto_mas_30_ci: conKdii ? Number(x.monto_mas_30_ci) || 0 : null,
        monto_sin_kepler_ci: conKdii ? Number(x.monto_sin_kepler_ci) || 0 : null,
        // `[PQ.112.4]` V0: sólo en las recibidas, sobre todo el universo (no la página).
        ...(String(x.estado) === 'received' ? { n_parcial: nParcial, n_sin_dato: nSinDato } : {}),
      }));
      return { total: Number(totalRow?.c || 0), page, pageSize, rows, resumen };
    });
  }

  /**
   * `[RQ.1]` ¿LOS COSTOS DE ESTA REQUISICION SIGUEN SIENDO LOS DE HOY?
   *
   * Se MIDE al leer, nunca se guarda: un veredicto guardado envejece solo y vuelve a mentir.
   * Compara el `unit_cost` que capturo el renglon contra el `caja_cost` que tiene hoy
   * `analytics.replenishment_plan` para ese (producto, almacen) — la MISMA fuente de la que
   * salio, verificada con razon 1.0000 exacta en 435 de 435 renglones de 0-3 dias.
   *
   * ⚠️ TRES RESULTADOS, NO DOS (ADR-056). Un renglon sin fila en el plan, o con costo cero de
   * cualquiera de los dos lados, **no se puede medir**: no cuenta como sano ni como movido, se
   * cuenta aparte en `sin_medir`. Fundirlo con "sin cambio" diria que esta bien algo que nadie
   * comprobo, que es justo la forma de mentir que esta fase viene a quitar.
   *
   * El umbral es **1 %**, y no es un numero elegido de gusto: es el mismo con el que se midio la
   * deriva contra prod (6.1 % de los renglones de 0-7 dias contra 98.7 % de los de 60+). Mover
   * el umbral mueve la medicion que justifica toda la regla.
   */
  /**
   * `[RQ.1]` ¿Ya llegó la migración de `recalculated_at` / `recalculated_by`?
   *
   * Se PREGUNTA, no se asume: el código y el DDL viajan por caminos distintos y llegan
   * desordenados — el despliegue sube la imagen y las migraciones se aplican una por una a mano
   * (`apply-one-migration-prod.js`). Sin esto, el primer `SELECT r.recalculated_at` después del
   * redeploy tira 42703 y se cae la bandeja entera, que es justo la pantalla que esta fase viene
   * a arreglar. Mismo patrón que `existencia.service.ts` `[EX-PERF.2]` y que la copia
   * materializada del workbook.
   */
  private rqVigenciaCols: boolean | null = null;
  /**
   * `[PQ.130]` Qué columnas opcionales de la requisición existen ya (ver `rq-columnas-opcionales.ts`).
   * Una sola consulta. Se guarda SÓLO cuando están todas: mientras falte alguna se vuelve a preguntar
   * en cada lectura (unos ms), así que la columna aparece en cuanto su migración se aplica, sin
   * reiniciar. Si la consulta falla, se lee como «ninguna» y no se guarda.
   */
  private rqColsOpcionales: ReadonlySet<string> | null = null;
  private async rqColumnaOpcional(trx: Knex.Transaction): Promise<(col: RqColumnaOpcional) => string> {
    if (this.rqColsOpcionales) return lectorColumnaOpcional(this.rqColsOpcionales);
    let existen: ReadonlySet<string> = new Set();
    try {
      const r = await trx.raw(
        `SELECT column_name FROM information_schema.columns
          WHERE table_schema = 'commercial' AND table_name = 'purchase_requisitions' AND column_name = ANY(?)`,
        [[...RQ_COLUMNAS_OPCIONALES]]);
      existen = new Set((r.rows ?? []).map((x: { column_name: string }) => x.column_name));
      if (existen.size === RQ_COLUMNAS_OPCIONALES.length) this.rqColsOpcionales = existen;
      else this.logger.warn(`[PQ.130] faltan columnas de purchase_requisitions (${RQ_COLUMNAS_OPCIONALES.filter((c) => !existen.has(c)).join(', ')}): se leen como NULL hasta su migración.`);
    } catch (e: unknown) {
      this.logger.warn(`[PQ.130] no se pudo preguntar qué columnas existen: ${(e as Error)?.message}`);
    }
    return lectorColumnaOpcional(existen);
  }
  /**
   * `[RA-FIX.1]` ¿Existe ya `purchase_requisition_lines.destination_warehouse_id`?
   *
   * Mismo patrón (y mismo motivo) que {@link vigenciaColsListas}: el despliegue y la migración
   * no llegan juntos. Se memoiza porque la respuesta no cambia dentro de un proceso salvo por
   * una migración, que reinicia los pods.
   */
  private rqDestinoCol: boolean | null = null;
  private async destinoColLista(trx: Knex.Transaction): Promise<boolean> {
    if (this.rqDestinoCol != null) return this.rqDestinoCol;
    try {
      const r = await trx.raw(`SELECT EXISTS(SELECT 1 FROM information_schema.columns
        WHERE table_schema='commercial' AND table_name='purchase_requisition_lines'
          AND column_name='destination_warehouse_id') AS t`);
      this.rqDestinoCol = !!r.rows?.[0]?.t;
    } catch { this.rqDestinoCol = false; }
    if (!this.rqDestinoCol)
      this.logger.warn('[RA-FIX.1] falta la migración 20261019084231 — el renglón de compra NO guarda la sucursal que lo necesita (la requisición se crea igual; lo que no queda es el desglose).');
    return this.rqDestinoCol;
  }

  /**
   * `[PQ.197]` ¿Existe ya `purchase_requisition_lines.order_qty` (mig `20261217000054`)? Como la anterior, con
   * una diferencia: sólo se recuerda el SÍ. Recordar el «no» dejaría a un pod que arrancó antes de la
   * migración guardando traspasos sin unidad hasta el siguiente despliegue.
   */
  private rqUnidadCol = false;
  private async unidadLevantadaColLista(trx: Knex.Transaction): Promise<boolean> {
    if (this.rqUnidadCol) return true;
    const r = await trx.raw(`SELECT EXISTS(SELECT 1 FROM information_schema.columns
      WHERE table_schema='commercial' AND table_name='purchase_requisition_lines'
        AND column_name='order_qty') AS t`);
    this.rqUnidadCol = r.rows?.[0]?.t === true;
    if (!this.rqUnidadCol) {
      this.logger.warn('[PQ.197] falta la migración 20261217000054 — el traspaso se crea, pero NO guarda en qué unidad se pidió y saldrá a Kepler en la unidad suelta.');
    }
    return this.rqUnidadCol;
  }

  private async vigenciaColsListas(trx: Knex.Transaction): Promise<boolean> {
    if (this.rqVigenciaCols != null) return this.rqVigenciaCols;
    try {
      const r = await trx.raw(`SELECT EXISTS(SELECT 1 FROM information_schema.columns
        WHERE table_schema='commercial' AND table_name='purchase_requisitions'
          AND column_name='recalculated_at') AS t`);
      this.rqVigenciaCols = !!r.rows?.[0]?.t;
    } catch { this.rqVigenciaCols = false; }
    if (!this.rqVigenciaCols)
      this.logger.warn('[RQ.1] falta la migración 20261006180000 — la requisición no deja constancia de su recálculo (el resto de la vigencia SÍ funciona: se mide, no se guarda).');
    return this.rqVigenciaCols;
  }

  private async vigenciaDeRequisiciones(
    trx: Knex.Transaction, tenantId: string, ids: string[],
  ): Promise<Map<string, RequisitionVigenciaDto>> {
    const out = new Map<string, RequisitionVigenciaDto>();
    if (!ids.length) return out;
    // `[PQ.203]` El renglón comprado a un proveedor elegido se compara contra el costo de ÉSE, no el de la línea.
    const elegidos = await costosDeHoyElegidos(trx, tenantId, ids, todayMx());
    const rows = await trx.raw(`
      SELECT l.requisition_id,
             count(*)::int                                                              AS renglones,
             count(*) FILTER (WHERE h.costo > 0 AND l.unit_cost > 0)::int               AS medibles,
             count(*) FILTER (WHERE h.costo > 0 AND l.unit_cost > 0
                                AND abs(l.unit_cost - h.costo) > 0.01 * h.costo)::int   AS movidos,
             COALESCE(sum(l.line_cost), 0)                                              AS monto_capturado,
             COALESCE(sum(CASE WHEN h.costo > 0 AND l.unit_cost > 0
                               THEN l.final_qty * h.costo ELSE l.line_cost END), 0)     AS monto_hoy
        FROM commercial.purchase_requisition_lines l
        JOIN commercial.purchase_requisitions r
          ON r.tenant_id = l.tenant_id AND r.id = l.requisition_id
        LEFT JOIN analytics.replenishment_plan rp
          ON rp.tenant_id = l.tenant_id AND rp.product_id = l.product_id AND rp.warehouse_id = r.warehouse_id
        LEFT JOIN jsonb_to_recordset(:elegidos::jsonb) AS e(line_id uuid, costo numeric) ON e.line_id = l.id
       CROSS JOIN LATERAL (SELECT CASE WHEN e.line_id IS NULL THEN rp.caja_cost ELSE e.costo END AS costo) h
       WHERE l.tenant_id = :t AND l.requisition_id = ANY(:ids)
       GROUP BY l.requisition_id`, { t: tenantId, ids, elegidos: comoRecordset(elegidos) });
    for (const x of rows.rows as any[]) {
      const renglones = Number(x.renglones) || 0;
      const medibles = Number(x.medibles) || 0;
      const movidos = Number(x.movidos) || 0;
      const capturado = Number(x.monto_capturado) || 0;
      const hoy = Number(x.monto_hoy) || 0;
      out.set(String(x.requisition_id), {
        renglones, medibles, movidos, sin_medir: renglones - medibles,
        monto_capturado: Number(capturado.toFixed(2)), monto_hoy: Number(hoy.toFixed(2)),
        delta: Number((hoy - capturado).toFixed(2)),
        // `vigente` es TERNARIO: `false` solo cuando se midio y se movio; `null` cuando NO se
        // pudo medir ni un renglon. Un booleano no sabe decir "no se".
        vigente: medibles === 0 ? null : movidos === 0,
      });
    }
    return out;
  }

  /**
   * `[PQ.25]` **La OC se asocia sola, la haya hecho quien la haya hecho.**
   *
   * La Suite liga la OC cuando la escribe ella misma (`[PQ.22]`). Pero una requisición que ya
   * estaba en Kepler y se convirtió después —a mano en Kepler o por script— se quedaba
   * «aprobada» con el botón «Capturar OC», esperando que alguien tecleara un folio que Kepler
   * ya sabe: la OC (X-A-35) guarda su origen en `c36='A' · c37=30 · c39=folio de la requisición`.
   * Medido el 2026-10-29: las 4 de CEDIS convertidas por script (0003111/2/3/5 → 0007261–64) se
   * encuentran así en 9 ms, y ninguna otra aprobada con folio de Kepler casa (sin falsos).
   *
   * Corre al leer la bandeja y la ficha: sin cron, se asocia cuando alguien va a mirar. Si una
   * requisición tiene varias OC, toma la primera. Nunca tira la lectura: si falla, se registra
   * y la pantalla sigue mostrando «Capturar OC».
   */
  private async asociarOcDeKepler(tenantId: string): Promise<void> {
    try {
      await this.tk.run(async (trx) => {
        const n = await trx.raw(
          `UPDATE commercial.purchase_requisitions r
              SET estado = 'ordered', oc_sucursal = r.kepler_sucursal, oc_folio = o.oc,
                  oc_capturada_at = now(), ordered_at = now(), updated_at = now()
             FROM (SELECT r2.id, (SELECT min(btrim(k.c6)) FROM kepler_ods.kdm1 k
                                   WHERE k.sucursal = r2.kepler_sucursal AND k.c2 = 'X' AND k.c3 = 'A'
                                     AND btrim(k.c4::text) = '35' AND k.c36 = 'A' AND btrim(k.c37::text) = '30'
                                     AND k.c39 IN (r2.kepler_folio, ltrim(r2.kepler_folio, '0'))) AS oc
                     FROM commercial.purchase_requisitions r2
                    WHERE r2.tenant_id = ? AND r2.estado = 'approved' AND r2.source_type = 'supplier'
                      AND r2.kepler_folio IS NOT NULL AND r2.oc_folio IS NULL) o
            WHERE r.tenant_id = ? AND r.id = o.id AND o.oc IS NOT NULL AND r.estado = 'approved'`,
          [tenantId, tenantId]);
        if (n.rowCount) this.logger.log(`[PQ.25] ${n.rowCount} requisición(es) asociadas a su OC de Kepler`);

        // `[PQ.26]` El traspaso que ya está en Kepler (U-D-40 con folio guardado) queda ordenado:
        // su documento ES el folio que la Suite escribió. Antes había que abrir la ficha y teclear
        // ese mismo folio en «Capturar el traspaso de Kepler».
        const t = await trx.raw(
          `UPDATE commercial.purchase_requisitions
              SET estado = 'ordered', oc_sucursal = kepler_sucursal, oc_folio = kepler_folio,
                  oc_capturada_at = now(), ordered_at = now(), updated_at = now()
            WHERE tenant_id = ? AND estado = 'approved' AND source_type = 'branch'
              AND kepler_folio IS NOT NULL AND oc_folio IS NULL`,
          [tenantId]);
        if (t.rowCount) this.logger.log(`[PQ.26] ${t.rowCount} traspaso(s) ordenados por su folio de Kepler`);
        // `[PQ.131]` La recepción (`[PQ.26]`) ya no va aquí: ver `marcarRecibidasSegunKepler`.
      });
    } catch (e: unknown) {
      this.logger.warn(`[PQ.25] No se pudo asociar OC de Kepler: ${(e as Error)?.message}`);
    }
    // `[PQ.198]` El cierre del traspaso que no salió (D29, cambiado por DT39) ya no corre aquí: antes de cerrar hay
    // que preguntarle a Kepler por su folio, y eso lo hace la tarea del worker (`traspaso-reintento.service.ts`),
    // una corrida a la vez, junto con el reintento.
    void this.marcarRecibidasSegunKepler(tenantId);
    void this.reintentarKepler(tenantId);
    void this.limpiarComprasSinDocumento(tenantId);
  }

  /**
   * `[PQ.26]` **Lo que no salió a Kepler se reintenta solo.** Antes cada una pedía abrir la ficha y
   * apretar «Reintentar»; casi todas fallaron por algo que ya se arregló (sucursal apagada,
   * proveedor con clave vieja `[PQ.24]`). Sólo compras aprobadas desde el 2026-10-27 —cuando la
   * escritura existe— y sin documento en Kepler. Una falla repetida (proveedor que de verdad no
   * existe) no cuesta: el adapter rechaza antes de escribir. Cada requisición se intenta a lo más
   * cada 30 min y cada lectura empuja a lo más 20, en serie y fuera de la petición.
   *
   * ⛔ **Freno contra el duplicado.** Mientras no salía, la gente hizo la OC A MANO en Kepler.
   * Medido el 2026-10-29: de las 4 compras en cola, 3 ya tenían OC del mismo proveedor en la misma
   * sucursal desde el día de la aprobación (RQ-2026-01578 → 01/0000975, -01579 → 06/0000198,
   * -01563 → 08/0000232). Reintentar a ciegas las habría escrito dos veces. Si Kepler ya tiene un
   * X-A-30/35 de ese proveedor (por clave o por nombre) en esa sucursal desde la aprobación, NO se
   * empuja: se deja dicho en `kepler_error` cuál es, para que alguien confirme. Los traspasos se
   * reintentan en la tarea del worker (`[PQ.198]`, `traspaso-reintento.service.ts`), con su propio freno.
   *
   * `[PQ.70]` El freno es `yaEnKeplerSql()` y lo usan también el primer envío (`pushKeplerTrasAprobar`).
   */
  private readonly ultimoReintento = new Map<string, number>();

  /**
   * `[PQ.69]` + `[PQ.68]` D32: la compra aprobada que se hizo a mano en Kepler se liga a su OC (por el
   * importe de cada renglón) y la de antes del 27-oct que en 30 días no apareció se cierra con motivo.
   * Ver `compra-sin-documento.ts`. Fuera de la petición y a lo más cada 30 min por tenant: las dos
   * consultas suman ~420 ms (medido 2026-11-04) y la bandeja no las espera.
   */
  /**
   * `[PQ.26]` **La recepción la dice Kepler.** Una OC (X-A-35) se recibe cuando su vale (X-A-37) tiene
   * orden de entrada (X-A-40): es el `cerrada` de `analytics.erp_purchase_orders`, el mismo decode que
   * usa «Órdenes de compra (Kepler)», no uno nuevo. Medido el 2026-10-29: 13 requisiciones con OC,
   * ninguna cerrada todavía (OC del 28-oct); control: 4 de 4 OC viejas de CEDIS salen cerradas. Antes
   * no había NINGUNA pantalla que marcara «recibida» (markReceived existe y nadie lo llama). Los
   * renglones no llevan cantidad recibida: Kepler cierra la OC con la primera entrada y esa es su
   * regla, no la nuestra.
   *
   * `[PQ.131]` **Fuera de la petición y a lo más cada 5 min por tenant.** Corría DENTRO de cada lectura
   * de la bandeja y de la ficha: medido el 2026-11-18 en prod, 5,505 corridas a 455 ms de promedio
   * (los «~30 ms» de arriba eran con 13 candidatas; hoy son 155 y la vista compara `btrim(c6)`, así
   * que el plan recorre ~2,800 OC de Kepler por cada una) para cambiar 119 filas en total. Una OC
   * tarda días en recibirse: 5 minutos de atraso no los nota nadie, medio segundo en cada lectura sí.
   * Sigue corriendo al leer, sin reloj: si nadie mira, no corre.
   */
  private readonly ultimaRecepcion = new Map<string, number>();
  private async marcarRecibidasSegunKepler(tenantId: string): Promise<void> {
    const ahora = Date.now();
    if (ahora - (this.ultimaRecepcion.get(tenantId) ?? 0) < 5 * 60_000) return;
    this.ultimaRecepcion.set(tenantId, ahora);
    try {
      const rec = await this.tk.run((trx) => trx.raw(
        `UPDATE commercial.purchase_requisitions r
            SET estado = 'received', received_at = now(), updated_at = now()
           FROM analytics.erp_purchase_orders o
          WHERE r.tenant_id = ? AND r.estado = 'ordered' AND r.source_type = 'supplier'
            AND r.oc_folio IS NOT NULL
            AND o.tenant_id = r.tenant_id AND o.sucursal = r.oc_sucursal AND o.folio = r.oc_folio
            AND o.cerrada`,
        [tenantId]));
      if (rec.rowCount) this.logger.log(`[PQ.26] ${rec.rowCount} requisición(es) recibidas según Kepler`);
    } catch (e: unknown) {
      this.logger.warn(`[PQ.26] No se pudo marcar la recepción según Kepler: ${(e as Error)?.message}`);
    }
  }

  private readonly ultimaLimpiezaCompras = new Map<string, number>();
  private async limpiarComprasSinDocumento(tenantId: string): Promise<void> {
    const ahora = Date.now();
    if (ahora - (this.ultimaLimpiezaCompras.get(tenantId) ?? 0) < 30 * 60_000) return;
    this.ultimaLimpiezaCompras.set(tenantId, ahora);
    try {
      const r = await this.tk.run((trx) => limpiarComprasSinDocumento(trx, tenantId));
      if (r.ligadas || r.canceladas) this.logger.log(`[PQ.69] ${r.ligadas} compra(s) ligadas a su OC de Kepler · [PQ.68] ${r.canceladas} cerradas sin documento`);
    } catch (e: unknown) {
      this.logger.warn(`[PQ.69] No se pudieron ligar/cerrar las compras sin documento: ${(e as Error)?.message}`);
    }
  }

  /**
   * `[PQ.70]` + `[PQ.174]` El freno contra el duplicado vive en `ya-en-kepler.ts` (módulo puro, probado
   * contra una base real): devuelve los documentos uno por uno para que la ficha ofrezca ligar la
   * requisición a la OC que ya está en Kepler, en vez de dejarla aprobada y en rojo para siempre.
   */
  private async frenoYaEnKepler(id: string): Promise<string | null> {
    const tenantId = this.tenantCtx.requireTenantId();
    return this.tk.run(async (trx) => {
      const docs = await docsYaEnKepler(trx, tenantId, id);
      if (!docs.length) return null;
      // `[PQ.202]` Con el renglón apartado: un rechazo que se esté anotando a la vez no se pierde.
      const antes = await trx('commercial.purchase_requisitions').where({ tenant_id: tenantId, id }).forUpdate().first('kepler_error');
      const motivo = conRechazoPrevio(motivoYaEnKepler(docs), antes?.kepler_error);
      await trx('commercial.purchase_requisitions').where({ tenant_id: tenantId, id }).update({ kepler_error: motivo });
      return motivo;
    });
  }

  /**
   * `[PQ.174]` **«Es la misma compra»: la requisición se liga a la OC que ya está en Kepler.** La salida
   * del freno: sólo a una OC que el freno encontró y que nadie más tiene ligada (la regla y sus
   * mensajes viven en `ligarAOcDeKepler`). 400 si no aplica o la OC no es candidata; 409 si la OC ya es
   * de otra requisición, también cuando otra la gana en el mismo instante (índice único).
   */
  async ligarOcDeKepler(id: string, oc?: { sucursal?: string; folio?: string }): Promise<RequisicionLigadaOcDto> {
    const tenantId = this.tenantCtx.requireTenantId();
    const userId = this.tenantCtx.get()?.userId ?? null;
    if (!UUID_RX.test(id)) throw new BadRequestException('id inválido');
    let res: Awaited<ReturnType<typeof ligarAOcDeKepler>>;
    try {
      res = await this.tk.run((trx) => ligarAOcDeKepler(trx, tenantId, id,
        { sucursal: String(oc?.sucursal ?? ''), folio: String(oc?.folio ?? '') }, userId));
    } catch (e: unknown) {
      if ((e as { code?: string })?.code === '23505') {
        throw new ConflictException(`La OC ${String(oc?.folio ?? '').trim()} se acaba de ligar a otra requisición: vuelve a abrir ésta.`);
      }
      throw e;
    }
    if (!res.ok) {
      if (res.codigo === 'no_existe') throw new NotFoundException(res.mensaje);
      if (res.codigo === 'ligada') throw new ConflictException(res.mensaje);
      throw new BadRequestException(res.mensaje);
    }
    this.logger.log(`[PQ.174] ${res.folio} ligada a la OC ${res.oc_sucursal}/${res.oc_folio} de Kepler por ${userId ?? 'sin usuario'}`);
    return { id: res.id, folio: res.folio, estado: 'ordered', oc_sucursal: res.oc_sucursal, oc_folio: res.oc_folio };
  }

  private async reintentarKepler(tenantId: string): Promise<void> {
    if (!this.keplerSink) return;
    try {
      const ahora = Date.now();
      const filas = (await this.tk.run(async (trx) => (await trx.raw(
        `SELECT r.id, r.kepler_error, ${docsYaEnKeplerSql()} AS ya_en_kepler
           FROM commercial.purchase_requisitions r
           JOIN commercial.warehouses w ON w.tenant_id = r.tenant_id AND w.id = r.warehouse_id
           LEFT JOIN catalog.suppliers s ON s.tenant_id = r.tenant_id AND s.id = r.supplier_id
          WHERE r.tenant_id = ? AND r.estado = 'approved' AND r.source_type = 'supplier'
            AND r.kepler_folio IS NULL AND r.oc_folio IS NULL AND r.approved_at >= '2026-10-27'
          ORDER BY r.approved_at LIMIT 200`, [tenantId])).rows)) as Array<{ id: string; kepler_error: string | null; ya_en_kepler: unknown }>;
      const avisos = filas.filter((f) => f.ya_en_kepler)
        .map((f) => ({ id: f.id, antes: f.kepler_error, motivo: conRechazoPrevio(motivoYaEnKepler(docsDeFila(f.ya_en_kepler)), f.kepler_error) }))
        .filter((a) => a.motivo !== a.antes);
      if (avisos.length) {
        await this.tk.run(async (trx) => {
          // `[PQ.202]` Sólo si nadie lo cambió desde que se leyó: si cambió, lo toma la siguiente vuelta.
          for (const a of avisos) {
            await trx('commercial.purchase_requisitions').where({ tenant_id: tenantId, id: a.id })
              .whereRaw('kepler_error IS NOT DISTINCT FROM ?', [a.antes]).update({ kepler_error: a.motivo });
          }
        });
      }
      const ids = filas.filter((f) => !f.ya_en_kepler).map((f) => f.id)
        .filter((id) => ahora - (this.ultimoReintento.get(id) ?? 0) > 30 * 60_000)
        .slice(0, 20);
      if (!ids.length) return;
      for (const id of ids) this.ultimoReintento.set(id, ahora);
      await this.empujarLoteAKepler(ids);
    } catch (e: unknown) {
      this.logger.warn(`[PQ.26] No se pudo reintentar el envío a Kepler: ${(e as Error)?.message}`);
    }
  }

  async getRequisition(id: string) {
    const tenantId = this.tenantCtx.requireTenantId();
    if (!UUID_RX.test(id)) throw new BadRequestException('id inválido');
    await this.asociarOcDeKepler(tenantId);
    return this.tk.run(async (trx) => {
      const header: any = await trx('commercial.purchase_requisitions as r')
        .leftJoin('commercial.warehouses as w', (j) => j.on('w.tenant_id', 'r.tenant_id').andOn('w.id', 'r.warehouse_id'))
        .leftJoin('catalog.suppliers as sup', (j) => j.on('sup.tenant_id', 'r.tenant_id').andOn('sup.id', 'r.supplier_id'))
        .leftJoin('commercial.warehouses as sw', (j) => j.on('sw.tenant_id', 'r.tenant_id').andOn('sw.id', 'r.source_warehouse_id'))
        .where({ 'r.tenant_id': tenantId, 'r.id': id })
        .select('r.*', trx.raw('w.code AS warehouse_code'), trx.raw('w.name AS warehouse_name'), trx.raw('sup.name AS supplier_name'),
          trx.raw('sw.code AS source_warehouse_code'), trx.raw('sw.name AS source_warehouse_name'))
        .first();
      if (!header) throw new NotFoundException('Requisición no encontrada');
      const lines = await trx('commercial.purchase_requisition_lines as l')
        .join('catalog.products as pr', (j) => j.on('pr.tenant_id', 'l.tenant_id').andOn('pr.id', 'l.product_id'))
        .leftJoin('catalog.suppliers as sup', (j) => j.on('sup.tenant_id', 'l.tenant_id').andOn('sup.id', 'l.supplier_id'))
        .leftJoin('commercial.warehouses as sw', (j) => j.on('sw.tenant_id', 'l.tenant_id').andOn('sw.id', 'l.source_warehouse_id'))
        // `[PQ.23]` En una compra consolidada el mismo SKU sale una vez por sucursal destino: sin
        // su nombre, "BOT DORITOS 10 PACK" tres veces no se distingue. Medido en RQ-2026-01601: los
        // 94 renglones cuadran con el traspaso de su destino (producto y cantidad). NULL antes del 2026-10-19.
        .leftJoin('commercial.warehouses as dw', (j) => j.on('dw.tenant_id', 'l.tenant_id').andOn('dw.id', 'l.destination_warehouse_id'))
        .where('l.tenant_id', tenantId).andWhere('l.requisition_id', id)
        .select('l.*', trx.raw('pr.sku AS sku'), trx.raw('pr.nombre AS nombre'), trx.raw('sup.name AS supplier_name'),
          trx.raw('sw.code AS source_warehouse_code'), trx.raw('sw.name AS source_warehouse_name'),
          trx.raw('dw.code AS destination_warehouse_code'), trx.raw('dw.name AS destination_warehouse_name'))
        .orderBy('pr.nombre').orderBy('dw.name');
      // RA.15 — OC generada desde esta requisición (traza RQ→OC), si existe.
      const po: any = await trx('commercial.purchase_orders')
        .where({ tenant_id: tenantId, requisition_id: id }).whereNot('estado', 'cancelled')
        .select('id', 'folio', 'estado').orderBy('created_at', 'desc').first();
      // `[RQ.1]` El costo de HOY, renglón por renglón, al lado del que se capturó. Va en la ficha
      // porque es donde se decide: aprobar una requisición de 39 días sin ver que su costo se
      // movió es ordenar a un precio que ya no existe.
      const vivos = await trx('analytics.replenishment_plan')
        .where({ tenant_id: tenantId, warehouse_id: header.warehouse_id })
        .whereIn('product_id', (lines as any[]).map((l) => l.product_id))
        .select('product_id', 'caja_cost', 'bf');
      const costoHoy = new Map<string, number>();
      // `[PQ.166]` El factor de caja (piezas por caja) del plan de ESE almacén: `final_qty` va en CAJAS y sin
      // él el Excel no puede decir las piezas. `null` = el plan no tiene el producto (5 % de los renglones).
      const factor = new Map<string, number>();
      for (const v of vivos as Array<{ product_id: string; caja_cost: string | number | null; bf: string | number | null }>) {
        costoHoy.set(String(v.product_id), Number(v.caja_cost) || 0);
        if (Number(v.bf) > 0) factor.set(String(v.product_id), Number(v.bf));
      }
      for (const l of lines as Array<{ product_id: string; uxc?: number | null }>) l.uxc = factor.get(String(l.product_id)) ?? null;
      const elegidos = await costosDeHoyElegidos(trx, tenantId, [id], todayMx());
      for (const l of lines as any[]) {
        const hoy = elegidos.has(String(l.id)) ? elegidos.get(String(l.id)) : costoHoy.get(String(l.product_id));
        const cap = Number(l.unit_cost) || 0;
        // `null` = no medible, NUNCA 0: un cero acá se leería "hoy no cuesta nada".
        l.costo_hoy = hoy != null && hoy > 0 ? Number(hoy.toFixed(4)) : null;
        l.costo_movido = l.costo_hoy != null && cap > 0 ? Math.abs(cap - l.costo_hoy) > 0.01 * l.costo_hoy : null;
      }
      const impuestos = await this.impuestosDeRequisicion(trx, header, lines as unknown as RenglonCI[]);
      const vig = (await this.vigenciaDeRequisiciones(trx, tenantId, [id])).get(id) ?? null;
      const dias = Math.floor((Date.now() - new Date(header.created_at).getTime()) / 86400000);

      // `[RQ.8]` DE DÓNDE VIENE Y A DÓNDE VA — derivado de la FK, no copiado.
      //
      // Hasta acá una compra consolidada se veía igual que una directa: la pantalla mostraba un
      // solo almacén (el punto de ENTREGA) y las sucursales para las que era vivían en `notes`
      // como texto libre. Medido: **48 compras consolidadas por $7,422,219** eran indistinguibles,
      // y **197 traspasos por $7,121,283** decían "Bajada de compra consolidada 00 → 03" sin
      // forma de volver al folio que los originó.
      //
      // Las sucursales destino NO se guardan en ningún lado: SON los destinos de sus bajadas.
      let bajadas: Array<{ id: string; folio: string; estado: string; code: string | null; name: string | null; total_cost: number }> = [];
      let origen: { id: string; folio: string; estado: string; supplier_name: string | null } | null = null;
      let lote: { documentos: number; folio: string | null } | null = null;
      if (await this.loteColsListas(trx)) {
        bajadas = (await trx('commercial.purchase_requisitions as r')
          .leftJoin('commercial.warehouses as w', (j) => j.on('w.tenant_id', 'r.tenant_id').andOn('w.id', 'r.warehouse_id'))
          .where({ 'r.tenant_id': tenantId, 'r.origin_requisition_id': id })
          .select('r.id', 'r.folio', 'r.estado', 'r.total_cost',
            trx.raw('w.code AS code'), trx.raw('w.name AS name'))
          .orderBy('w.code')) as never;
        if (header.origin_requisition_id) {
          origen = (await trx('commercial.purchase_requisitions as r')
            .leftJoin('catalog.suppliers as sup', (j) => j.on('sup.tenant_id', 'r.tenant_id').andOn('sup.id', 'r.supplier_id'))
            .where({ 'r.tenant_id': tenantId, 'r.id': header.origin_requisition_id })
            .select('r.id', 'r.folio', 'r.estado', trx.raw('sup.name AS supplier_name'))
            .first()) as never;
        }
        if (header.batch_id) {
          const n: any = await trx('commercial.purchase_requisitions')
            .where({ tenant_id: tenantId, batch_id: header.batch_id }).count('* as c').first();
          lote = { documentos: Number(n?.c || 0), folio: header.batch_folio ?? null };
        }
      }
      // `[PQ.110]` D41 (Edgar, 2026-11-13): «se cancela sólo la OC». La requisición NO cambia de estado
      // cuando su OC se cancela desde la Suite; lo DICE. Llave = la de oc-abiertas (sucursal + folio de
      // Kepler): 225 de 227 requisiciones con folio casan así con su OC en la réplica (medido ese día).
      let oc_cancelada: { en: string; por: string | null; motivo: string; requisicion_reabierta: boolean } | null = null;
      if (header.oc_folio && header.oc_sucursal
          && (await trx.raw(`SELECT to_regclass('commercial.purchase_order_cancellations') AS t`)).rows[0]?.t) {
        const c = await trx('commercial.purchase_order_cancellations')
          .where({ tenant_id: tenantId, sucursal: header.oc_sucursal, oc_folio: header.oc_folio, estado: 'cancelada' })
          .whereNull('deleted_at')
          .first<{ created_at: string | Date; created_by_username: string | null; motivo: string; requisicion_reabierta: boolean } | undefined>('created_at', 'created_by_username', 'motivo', 'requisicion_reabierta');
        if (c) {
          oc_cancelada = {
            en: new Date(c.created_at).toISOString(), por: c.created_by_username ?? null,
            motivo: c.motivo, requisicion_reabierta: !!c.requisicion_reabierta,
          };
        }
      }
      // `[KR.7]` Lo que pasó EN KEPLER, leído de la réplica, no de lo que la Suite cree. Una persona puede
      // cancelar la OC o la requisición a mano allá y la Suite no se entera: el 2026-11-14 había 21
      // requisiciones de la Suite reabiertas en Kepler que aquí decían «ordered» (anexo K §3e). Sólo
      // compras (`X-A-30`): el traspaso es otro documento. `null` = esta base no tiene la réplica.
      let en_kepler: RequisicionEnReplica | null | undefined;
      if (header.kepler_folio && header.kepler_sucursal && header.source_type !== 'branch') {
        en_kepler = await leerRequisicionEnReplica(trx, String(header.kepler_sucursal).trim(), String(header.kepler_folio).trim());
      }
      // `[KR.7]` Si esta requisición se canceló EN KEPLER desde la Suite: cuándo, quién y por qué. La réplica
      // tarda uno o dos minutos en verla en C; sin esto, la ficha diría «en Kepler sigue viva» de algo que la
      // Suite acaba de cancelar. Sin la migración 20261114120335 no hay columna, ni renglones que leer.
      const kepler_cancelacion = await leerCancelacionKeplerDeRequisicion(trx, tenantId, id);
      // `[PQ.174]` Los documentos de Kepler que frenan su envío, para ofrecer «Es la misma compra». `null` =
      // no aplica (no es una compra aprobada que espera su documento) o esta base no tiene la réplica;
      // `[]` = se buscó y no hay ninguno.
      let ya_en_kepler: RequisicionDocYaEnKeplerDto[] | null = null;
      if (header.estado === 'approved' && header.source_type !== 'branch' && !header.kepler_folio && !header.oc_folio
          && (await trx.raw(`SELECT to_regclass('kepler_ods.kdm1') AS t`)).rows[0]?.t) {
        ya_en_kepler = await docsYaEnKepler(trx, tenantId, id);
      }
      // `[PQ.112.4]` V0: si ya se recibió, cuántos renglones de su OC faltan por llegar en Kepler. null = no tiene OC;
      // con OC y sin poder leerla, `sin_dato` (nunca «llegó todo»).
      let recepcion_oc: RecepcionDeLaOc | null = null;
      if (header.estado === 'received' && header.source_type !== 'branch' && header.oc_folio && header.oc_sucursal) {
        const oc = { sucursal: header.oc_sucursal, folio: header.oc_folio };
        recepcion_oc = { renglones: 0, sin_llegar: 0, oc: String(header.oc_folio).trim(), sin_dato: true };
        try {
          recepcion_oc = (await trx.transaction((sp) => recepcionDeOcs(sp, [oc]))).get(claveOc(oc)) ?? recepcion_oc;
        } catch (e: unknown) {
          this.logger.warn(`[PQ.112.4] No se pudo leer cuánto de la OC llegó: ${(e as Error)?.message}`);
        }
      }
      return {
        ...header, lines, dias, vigencia: vig, bajadas, origen, lote, ...impuestos,
        purchase_order_id: po?.id ?? null, purchase_order_folio: po?.folio ?? null,
        oc_cancelada,
        en_kepler,
        kepler_cancelacion,
        ya_en_kepler,
        recepcion_oc,
      };
    });
  }

  /**
   * `[PQ.162]` **Lo que se va a pagar por una requisición de compra**: cada renglón con el IVA y el
   * IEPS de la ficha de Kepler (`kdii.c18`/`c19`) del almacén que la ordena —la que el sink copia al
   * renglón de la OC `[PQ.21]`—, o la de CEDIS si ese almacén no tiene ficha (la tasa es la misma en
   * las 9 sucursales salvo 1 SKU). Escribe `imp` y `line_cost_ci` en cada renglón y devuelve el total.
   *
   * `[PQ.164]` El traspaso también lleva impuestos (la mercancía vale lo que se pagó). Un renglón sin ficha entra
   * sin impuesto y se cuenta en `sin_tasa`. Si la réplica no está (base de pruebas) o falla, todo va
   * `null`: la pantalla lo declara y muestra el monto sin impuestos, nunca uno inventado.
   */
  private async impuestosDeRequisicion(
    trx: Knex.Transaction, header: { source_type?: string | null; warehouse_code?: string | null }, lines: RenglonCI[],
  ): Promise<{ total_cost_ci: number | null; sin_tasa: number | null }> {
    const nada = { total_cost_ci: null, sin_tasa: null };
    if (!lines.length) return nada;   // [PQ.164] también el traspaso
    try {
      if (!(await trx.raw(`SELECT to_regclass('kepler_ods.kdii') AS t`)).rows[0]?.t) return nada;
      const suc = String(header.warehouse_code ?? '').trim() || '00';
      const skus = [...new Set(lines.map((l) => String(l.sku)))];
      // Savepoint: un error aquí no puede abortar la transacción de la ficha.
      const rows = await trx.transaction(async (sp) => (await sp.raw(
        `SELECT c1 AS sku, sucursal, c18, c19 FROM kepler_ods.kdii WHERE c1 = ANY(?) AND sucursal IN (?, '00')`,
        [skus, suc])).rows as Array<{ sku: string; sucursal: string; c18: string | null; c19: string | null }>);
      const propia = new Map<string, number | null>(), cedis = new Map<string, number | null>();
      for (const r of rows) (r.sucursal === suc ? propia : cedis).set(r.sku, tasaImpuestos(r.c18, r.c19));
      let total = 0, sinTasa = 0;
      for (const l of lines) {
        const imp = propia.get(String(l.sku)) ?? cedis.get(String(l.sku)) ?? null;
        if (imp == null && Number(l.final_qty) > 0) sinTasa++;
        l.imp = imp;
        l.line_cost_ci = conImpuestos(Number(l.line_cost) || 0, imp);
        total += l.line_cost_ci;
      }
      return { total_cost_ci: Math.round(total * 100) / 100, sin_tasa: sinTasa };
    } catch (e) {
      this.logger.warn(`[PQ.162] impuestos de la requisición no medidos: ${(e as Error).message}`);
      return nada;
    }
  }

  /**
   * `[RQ.1]` REFRESCA LOS COSTOS DE UNA REQUISICIÓN CONTRA EL PLAN DE HOY.
   *
   * Es la salida del freno de `approve()`: en vez de dejar la requisición atrapada, un clic la
   * vuelve a hacer verdad. Toca **sólo el costo**, nunca la cantidad — cuánto pedir es decisión
   * del comprador y recalcularla por abajo le cambiaría el pedido sin avisar.
   *
   * ⚠️ Los renglones que NO se pueden medir se dejan como estaban y se declaran en el resultado.
   * Pisarlos con cero sería inventar un costo.
   */
  async recalcularCostos(id: string) {
    const tenantId = this.tenantCtx.requireTenantId();
    const userId = this.tenantCtx.get()?.userId ?? null;
    if (!UUID_RX.test(id)) throw new BadRequestException('id inválido');
    return this.tk.run(async (trx) => {
      const req: any = await trx('commercial.purchase_requisitions')
        .where({ tenant_id: tenantId, id }).forUpdate().first();
      if (!req) throw new NotFoundException('Requisición no encontrada');
      if (req.estado !== 'pending_approval' && req.estado !== 'approved')
        throw new BadRequestException(`Sólo se recalcula una requisición pendiente o aprobada (está '${req.estado}')`);
      // `[PQ.203]` Lo comprado a un proveedor elegido se refresca con el costo de ÉSE: con el del plan se perdería el
      // elegido. Si hoy no se puede leer (o lo capturó el comprador), se queda el que tenía.
      const elegidos = await costosDeHoyElegidos(trx, tenantId, [id], todayMx());
      const upd = await trx.raw(`
        UPDATE commercial.purchase_requisition_lines l
           SET unit_cost = h.costo,
               line_cost = round((l.final_qty * h.costo)::numeric, 4)
          FROM (SELECT x.id, CASE WHEN e.line_id IS NULL THEN rp.caja_cost ELSE e.costo END AS costo
                  FROM commercial.purchase_requisition_lines x
                  LEFT JOIN analytics.replenishment_plan rp
                    ON rp.tenant_id = x.tenant_id AND rp.product_id = x.product_id AND rp.warehouse_id = :wh
                  LEFT JOIN jsonb_to_recordset(:elegidos::jsonb) AS e(line_id uuid, costo numeric) ON e.line_id = x.id
                 WHERE x.tenant_id = :t AND x.requisition_id = :id) h
         WHERE l.tenant_id = :t AND l.requisition_id = :id AND l.id = h.id
           AND h.costo > 0
           AND l.unit_cost IS DISTINCT FROM h.costo
        RETURNING l.id`, { t: tenantId, id, wh: req.warehouse_id, elegidos: comoRecordset(elegidos) });
      const tocados = upd.rows.length;
      const tot: any = await trx('commercial.purchase_requisition_lines')
        .where({ tenant_id: tenantId, requisition_id: id })
        .select(trx.raw('COALESCE(sum(line_cost), 0) AS c'), trx.raw('COALESCE(sum(final_qty), 0) AS u'))
        .first();
      const vigCols = await this.vigenciaColsListas(trx);
      await trx('commercial.purchase_requisitions').where({ tenant_id: tenantId, id }).update({
        total_cost: Number(Number(tot?.c || 0).toFixed(4)), total_units: Number(tot?.u || 0),
        updated_at: trx.fn.now(),
        // Sin la migración se recalcula igual — lo que falta es la CONSTANCIA, no el efecto.
        ...(vigCols ? { recalculated_at: trx.fn.now(), recalculated_by: userId } : {}),
      });
      const vig = (await this.vigenciaDeRequisiciones(trx, tenantId, [id])).get(id) ?? null;
      this.logger.log(`Requisición ${req.folio}: ${tocados} renglón(es) recalculados por ${userId ?? 'system'}`);
      return { id, renglones_actualizados: tocados, total_cost: Number(tot?.c || 0), vigencia: vig };
    });
  }

  private async setEstado(id: string, from: string, to: string, extra?: Record<string, unknown>, cond?: { libreDeEnvio?: boolean }): Promise<RequisicionEstadoCambiado> {
    const tenantId = this.tenantCtx.requireTenantId();
    const userId = this.tenantCtx.get()?.userId ?? null;
    if (!UUID_RX.test(id)) throw new BadRequestException('id inválido');
    return this.tk.run(async (trx) => {
      // `[PQ.198]` Sólo si la migración está: sin la columna no hay apartado que respetar.
      const libre = !!cond?.libreDeEnvio && await this.envioColLista(trx);
      const patch: any = { estado: to, updated_at: trx.fn.now(), ...(extra ?? {}) };
      if (to === 'approved') { patch.approved_by = userId; patch.approved_at = trx.fn.now(); }
      if (to === 'ordered') { patch.ordered_by = userId; patch.ordered_at = trx.fn.now(); }
      if (to === 'received') { patch.received_by = userId; patch.received_at = trx.fn.now(); }
      // `[RQ.15]` Quién capturó el folio de la OC es dato aparte de quién marcó el estado: con el
      // tiempo el segundo se automatiza y el primero sigue siendo una persona mirando un papel.
      if (extra && 'oc_folio' in extra) { patch.oc_capturada_por = userId; patch.oc_capturada_at = trx.fn.now(); }
      const n = await trx('commercial.purchase_requisitions')
        .where({ tenant_id: tenantId, id, estado: from })
        .modify((q) => { if (libre) q.whereRaw(libreSql()); })
        .update(patch);
      if (!n && libre) {
        const r = await trx('commercial.purchase_requisitions').where({ tenant_id: tenantId, id }).first('estado', 'kepler_push_status');
        if (r?.estado === from && r?.kepler_push_status === 'sending') {
          throw new ConflictException('Se está mandando a Kepler en este momento: no se captura a mano. Vuelve a abrirla en un minuto.');
        }
      }
      if (!n) throw new BadRequestException(`La requisición no está en estado '${from}'`);
      return { id, estado: to };
    });
  }
  /**
   * `[RQ.3]` APROBAR EXIGE QUE EL COSTO SEA EL DE HOY.
   *
   * El freno es MEDIDO, no una política: una requisición de 31-60 días tiene el 83.5 % de sus
   * renglones con un costo que ya se movió, y una de 60+ el 98.7 % (prod, 2026-10-06). Aprobar
   * eso es ordenar a un precio que no existe y, peor, valuar la compra con él.
   *
   * ⚠️ NO ES UN CALLEJÓN: el mensaje nombra la salida y es de un clic — `Recalcular` trae los
   * costos de hoy y entonces aprueba. Un freno sin salida habría empeorado justo el problema que
   * esta fase cierra (610 requisiciones que nadie mueve).
   *
   * ⚠️ Y NO FRENA LO QUE NO PUDO MEDIR. Si ningún renglón tiene costo comparable, `vigente` es
   * `null` y la aprobación pasa: castigar la ausencia de medición es dibujar un veredicto que
   * nadie emitió (ADR-056).
   */
  async approve(
    id: string,
    empujar = true,
  ): Promise<{ id: string; estado: string; kepler: { estado: string; folio?: string; motivo?: string } }> {
    const tenantId = this.tenantCtx.requireTenantId();
    if (!UUID_RX.test(id)) throw new BadRequestException('id inválido');
    const vig = await this.tk.run(async (trx) => (await this.vigenciaDeRequisiciones(trx, tenantId, [id])).get(id) ?? null);
    if (vig && vig.vigente === false) {
      // `[PQ.26]` D2 (Edgar, 2026-10-29): un costo que se movió poco se pone al día SOLO y se
      // aprueba; sólo arriba de 5 % del monto se frena para que una persona lo vea. Antes
      // cualquier movimiento frenaba y exigía abrir la ficha, «Recalcular» y volver a aprobar.
      const antes = Number(vig.monto_capturado) || 0;
      const cambio = antes > 0 ? Math.abs((Number(vig.monto_hoy) || 0) - antes) / antes : 1;
      if (cambio > 0.05) {
        throw new BadRequestException(
          `${vig.movidos} de ${vig.medibles} renglones ya no tienen el costo de hoy (${this.pesos(vig.monto_capturado)} capturados contra ${this.pesos(vig.monto_hoy)} actuales, ${(cambio * 100).toFixed(1)} %). Arriba de 5 % no se aprueba sola: usa "Recalcular" y vuelve a aprobar.`);
      }
      await this.recalcularCostos(id);
      this.logger.log(`[PQ.26] Requisición ${id}: costo puesto al día al aprobar (${(cambio * 100).toFixed(1)} %)`);
    }
    const r = await this.setEstado(id, 'pending_approval', 'approved');
    // `[KR.5]` El empuje cuelga de aprobar. `empujar:false` lo apaga para el lote (ver bulkEstado).
    return { ...r, kepler: empujar ? await this.pushKeplerTrasAprobar(id) : { estado: 'en_lote' } };
  }
  /**
   * Rechaza (pending_approval → cancelled).
   *
   * `[AB.32]` Una requisición que generó una SUCURSAL exige motivo, y se guarda quién, cuándo y por
   * qué: la sucursal lo ve en «Lo que te llega» y sabe si volver a pedirlo o no. Sin motivo, la
   * sucursal sólo vería «rechazada» y volvería a mandarla. Las demás aceptan motivo y lo guardan si
   * viene (hacerlo obligatorio para todas es `[PQ.9]`, que reusa estas columnas).
   * Sin la migración `20261026084306` se rechaza como antes, sin constancia: no hay dónde guardarla.
   */
  async reject(id: string, motivo?: string | null): Promise<RequisicionEstadoCambiado> {
    const tenantId = this.tenantCtx.requireTenantId();
    if (!UUID_RX.test(id)) throw new BadRequestException('id inválido');
    const porque = String(motivo ?? '').trim().slice(0, 500);
    const conConstancia = await this.tk.run(async (trx) => {
      const col = (await trx.raw(
        `SELECT 1 FROM information_schema.columns
          WHERE table_schema = 'commercial' AND table_name = 'purchase_requisitions' AND column_name = 'requested_by_branch'`,
      )).rows.length > 0;
      if (!col) return false;
      const r = await trx('commercial.purchase_requisitions').where({ tenant_id: tenantId, id }).first('requested_by_branch');
      if (r?.requested_by_branch && !porque) {
        throw new BadRequestException('Esta requisición la pidió una sucursal: para rechazarla escribe el motivo. La sucursal lo va a ver.');
      }
      return true;
    });
    if (!conConstancia || !porque) return this.setEstado(id, 'pending_approval', 'cancelled');
    const userId = this.tenantCtx.get()?.userId ?? null;
    return this.setEstado(id, 'pending_approval', 'cancelled', { rejection_reason: porque, rejected_by: userId, rejected_at: new Date() });
  }

  /**
   * `[KR.5]` — **El empuje a Kepler cuelga de APROBAR, y no puede voltear la aprobación.**
   *
   * Por qué al aprobar y no al armar: aprobar es cuando el documento se vuelve real. Empujado al
   * armar, Kepler se llenaría de borradores que todavía pueden rechazarse — y **no los podemos
   * borrar**, sólo darlos de baja a mano (el rol de escritura no tiene `DELETE`, a propósito).
   * Es la doble captura lo que esto viene a quitar, no el criterio de quien aprueba.
   *
   * ⛔ **Nunca lanza.** La aprobación ya está commiteada cuando esto corre; si el empuje fallara
   * hacia arriba, quien aprueba vería un error sobre algo que SÍ pasó, y un ERP lento o caído
   * frenaría las compras. El motivo queda en `kepler_error` —que `pushToKepler` escribe antes de
   * tirar— y la pantalla ofrece reintentar con `POST requisitions/:id/push-kepler`.
   *
   * ⚠️ Los traspasos se OMITEN con motivo, no fallan: no existe un `X-A-30` que los reciba (son
   * género `N`, y `N-A-6`/`N-D-6` están **muertos en las nueve sucursales**). Son el **73% del
   * volumen** — 360 requisiciones por $11.8M—, así que esto no es un caso borde: es la mitad
   * grande del flujo, y se declara en vez de simular que salió.
   */
  private async pushKeplerTrasAprobar(id: string): Promise<{ estado: string; folio?: string; motivo?: string }> {
    if (!this.keplerSink) return { estado: 'apagado' };
    try {
      // `[PQ.70]` El primer envío no tenía freno: sólo el reintento. Si Kepler ya tiene esta compra
      // hecha a mano, no se escribe y se deja dicho. ⭐ 2026-12-02: el botón «Reintentar» TAMBIÉN pasa
      // por el freno — ahora vive dentro de `pushToKepler`, que es por donde pasan los tres caminos.
      const ya = await this.frenoYaEnKepler(id);
      if (ya) return { estado: 'no_salio', motivo: ya };
      const r = await this.pushToKepler(id, { duplicadoYaRevisado: true });
      return { estado: r.ya_estaba ? 'ya_estaba' : 'entregada', folio: r.kepler?.folio ?? undefined };
    } catch (e: unknown) {
      const motivo = (e as { message?: string })?.message || 'no se pudo';
      this.logger.warn(`Requisición ${id} aprobada pero NO salió a Kepler: ${motivo}`);
      return { estado: 'no_salio', motivo };
    }
  }

  /** Montos en el mensaje de error, para que diga CUÁNTO se movió y no sólo que se movió. */
  private pesos(n: number): string {
    return new Intl.NumberFormat('es-MX', { style: 'currency', currency: 'MXN', maximumFractionDigits: 0 }).format(n || 0);
  }

  /**
   * `[RQ.4]` APROBAR O RECHAZAR VARIAS DE UNA.
   *
   * Hasta acá mover las 610 pendientes exigía abrir 610 fichas, una por una. El costo de la
   * bandeja ERA el trámite; con eso, la bandeja no se vacía nunca.
   *
   * ⚠️ CADA UNA VA EN SU PROPIA TRANSACCIÓN y el resultado se informa POR FOLIO. Una sola
   * transacción para todas haría que un renglón con el costo movido tirara abajo las otras 49, y
   * quien aprueba se quedaría sin saber cuál falló. Lo que no pasa, se dice con su motivo.
   */
  async bulkEstado(ids: string[], accion: 'approve' | 'reject', motivo?: string | null): Promise<RequisicionesLoteResultado> {
    const unicos = [...new Set((ids || []).filter((x) => typeof x === 'string' && UUID_RX.test(x)))];
    if (!unicos.length) throw new BadRequestException('No se recibió ninguna requisición válida');
    if (unicos.length > 200) throw new BadRequestException('Máximo 200 requisiciones por lote');
    const ok: string[] = []; const fallas: Array<{ id: string; motivo: string }> = [];
    for (const id of unicos) {
      try {
        // ⛔ `[KR.5]` **El lote NO empuja a Kepler DENTRO de la petición** (`[PQ.20]`: lo hace
        // después, ver `empujarLoteAKepler`). Aprueba hasta 200 de una, y cada empuje
        // son varios viajes de ida y vuelta al ERP: 200 escrituras dentro de una sola petición
        // HTTP tardarían minutos y pueden dar timeout — y si el timeout corta a la mitad, queda
        // la duda de cuáles salieron. Las requisiciones quedan aprobadas con `kepler_folio` en
        // NULL, que es exactamente el estado "todavía no salió" que la bandeja sabe mostrar y
        // reintentar. Se declara, no se dibuja como entregado.
        await (accion === 'approve' ? this.approve(id, false) : this.reject(id, motivo));
        ok.push(id);
      } catch (e: unknown) {
        fallas.push({ id, motivo: (e as { message?: string })?.message || 'no se pudo' });
      }
    }
    if (accion === 'approve' && ok.length) void this.empujarLoteAKepler(ok);
    return { pedidas: unicos.length, hechas: ok.length, ok, fallas };
  }

  /**
   * `[PQ.20]` **El lote sí sale a Kepler — después de contestar, una por una.**
   *
   * KR.5 sacó el empuje del lote para no meter 200 escrituras en una petición HTTP, y no puso
   * nada en su lugar: medido el 2026-10-28, **222 requisiciones aprobadas en 7 días sin un solo
   * intento** (`kepler_error` y `kepler_folio` en NULL). Con la escritura encendida, aprobar en
   * lote parecía no hacer nada en el ERP.
   *
   * Corre fuera de la petición y en serie (el pool del adapter es de 2). Cada una deja su
   * resultado en `kepler_folio` o `kepler_error`, que es lo que la bandeja ya sabe mostrar y
   * reintentar. `pushKeplerTrasAprobar` nunca lanza, así que una falla no frena a las demás.
   * ⚠️ La idempotencia es la de `pushToKepler` (relee `kepler_folio` antes de escribir): un
   * «Reintentar» manual sobre la MISMA requisición en el mismo segundo podría duplicar, igual que
   * dos clics hoy. `enLote` evita que dos lotes del mismo proceso la empujen a la vez.
   */
  private readonly enLote = new Set<string>();
  private async empujarLoteAKepler(ids: string[]): Promise<void> {
    if (!this.keplerSink) return;
    let salieron = 0; let no = 0;
    for (const id of ids) {
      if (this.enLote.has(id)) continue;
      this.enLote.add(id);
      try {
        const r = await this.pushKeplerTrasAprobar(id);
        if (r.estado === 'entregada' || r.estado === 'ya_estaba') salieron++; else no++;
      } finally {
        this.enLote.delete(id);
      }
    }
    this.logger.log(`Lote a Kepler: ${salieron} de ${ids.length} salieron, ${no} no (motivo en kepler_error)`);
  }
  /** RA.14 — approved → ordered (OC emitida / exportada al proveedor). */
  /**
   * `[RQ.15]` Marcar ORDENADA exige decir **cuál** orden de compra salió.
   *
   * ⭐ El folio es OBLIGATORIO y no un campo más. La junta requisición↔OC no estaba floja en la
   * auditoría del 2026-10-09: **no existía** — `ordered_at` y `ordered_by` guardan cuándo y quién,
   * nunca cuál. Dejarlo opcional lo habría dejado vacío igual que a las 53 `ordered` por
   * $11,586,824 que hoy no se pueden seguir hasta la entrada de mercancía.
   *
   * ⚠️ Es la coordenada de KEPLER (sucursal + folio), no una llave nuestra: la OC vive allá
   * (ADR-040). Las dos juntas o ninguna — un folio suelto se repite entre sucursales y apunta a
   * varios documentos mientras se lee como si apuntara a uno.
   */
  markOrdered(id: string, oc?: { sucursal?: string; folio?: string }) {
    const sucursal = String(oc?.sucursal ?? '').trim();
    const folio = String(oc?.folio ?? '').trim();
    if (!sucursal || !folio) {
      throw new BadRequestException(
        'Para marcar la requisición como ordenada hay que decir de qué orden de compra de Kepler se trata: sucursal y folio.',
      );
    }
    // `[PQ.198]` Lo apartado no se captura a mano: mientras se escribe en Kepler, capturar el folio a mano dejaría
    // dos documentos para la misma requisición. `setEstado` lo exige en la misma sentencia que cambia el estado.
    return this.setEstado(id, 'approved', 'ordered', { oc_sucursal: sucursal, oc_folio: folio }, { libreDeEnvio: true });
  }

  /**
   * RA.14 — ordered → received (mercancía entró; espejo de la orden de entrada
   * X-A-40 de Kepler). Captura received_qty por línea (default = final_qty, recepción
   * completa) → base del fill rate (received/final).
   */
  async markReceived(id: string, dto?: ReceiveRequisitionDto) {
    const tenantId = this.tenantCtx.requireTenantId();
    const userId = this.tenantCtx.get()?.userId ?? null;
    if (!UUID_RX.test(id)) throw new BadRequestException('id inválido');
    return this.tk.run(async (trx) => {
      const req: any = await trx('commercial.purchase_requisitions')
        .where({ tenant_id: tenantId, id }).first();
      if (!req) throw new NotFoundException('Requisición no encontrada');
      if (req.estado !== 'ordered') throw new BadRequestException(`La requisición no está en estado 'ordered'`);
      // Guard anti-doble-recepción: si esta requisición ya generó una OC (no cancelada), la
      // entrada de mercancía DEBE ir por el flujo OC→OE (createReceipt), que mueve stock y marca
      // la RQ 'received' al cerrar. Este atajo (RA.14, sin movimiento) solo aplica a requisiciones
      // ordenadas manualmente (markOrdered) sin OC. Evita estados divergentes / doble conteo.
      const linkedPO: any = await trx('commercial.purchase_orders')
        .where({ tenant_id: tenantId, requisition_id: id }).whereNot('estado', 'cancelled')
        .first('folio');
      if (linkedPO) throw new BadRequestException(`La requisición tiene una OC (${linkedPO.folio}); recibe la mercancía desde la orden de compra.`);

      const recv = new Map<string, number>();
      for (const l of dto?.lines || []) { if (UUID_RX.test(l.line_id)) recv.set(l.line_id, Math.max(0, Number(l.received_qty) || 0)); }

      const lines = await trx('commercial.purchase_requisition_lines')
        .where({ tenant_id: tenantId, requisition_id: id }).select('id', 'final_qty');
      for (const l of lines) {
        const q = recv.has(l.id) ? recv.get(l.id)! : Number(l.final_qty);
        await trx('commercial.purchase_requisition_lines')
          .where({ tenant_id: tenantId, id: l.id })
          .update({ received_qty: q, received_at: trx.fn.now() });
      }
      await trx('commercial.purchase_requisitions')
        .where({ tenant_id: tenantId, id })
        .update({ estado: 'received', received_by: userId, received_at: trx.fn.now(), updated_at: trx.fn.now() });
      this.logger.log(`Requisición ${req.folio} recibida por ${userId ?? 'system'}`);
      return { id, estado: 'received' };
    });
  }

  /**
   * `[PQ.186]` **LA TERCERA SALIDA DEL FRENO: mandarla igual, con constancia de lo que se repite.**
   *
   * `[PQ.70]` frena el duplicado y `[PQ.174]` le dio UNA salida: ligar la requisición a la OC que ya
   * está en Kepler. Esa salida **sólo existe si la OC no es de otra requisición** (`ocsLigables`
   * descarta las que ya tienen dueña). Cuando el documento que frena lo escribió la propia Suite
   * para otra RQ, no hay nada que ligar, reintentar vuelve a frenar, y lo único que queda es
   * cancelar — que tira TAMBIÉN lo que ese documento no trae.
   *
   * ⛔ **Medido en prod el 2026-12-11** (`system_identifier` 7688376744939610156): RQ-2026-04514 y
   * RQ-2026-04361, las dos de Morelia Abastos, frenadas por documentos que la Suite mandó con la
   * RQ-2026-04524 y la RQ-2026-04363, con **0 ligables** en ambas. De sus $134,141.50, sólo
   * $20,719.90 son SKU que Kepler ya tiene —y los tiene en cantidades MAYORES (378 contra 30, 36
   * contra 5)—: los otros **$113,421.60 no los ha pedido nadie**. Cancelarlas los perdía. Hay 12
   * requisiciones así, por $1,479,928, la más vieja del 27-oct: 45 días sin salida (ley 3).
   *
   * ⚠️ **Esto NO relaja el freno: lo firma.** El freno se sigue evaluando y su texto se guarda
   * palabra por palabra en `notes` ANTES de escribir, con quién y cuándo, porque lo que sale de
   * aquí puede comprar dos veces. Por eso pide `COMPRAS_KEPLER_ESCRITURA` —la llave de qué se
   * escribe en el ERP— y no `GESTIONAR`, que en prod tienen **169 personas en 28 puestos**
   * (cajeros, vendedores de ruta, surtidores). Si no hay nada que forzar es un 400: la que no
   * está frenada usa «Reintentar», que sí pasa por el freno.
   */
  async pushToKeplerForzado(
    id: string,
    opts?: { consolidar?: boolean },
  ): ReturnType<CommercialReplenishmentService['pushToKepler']> {
    const tenantId = this.tenantCtx.requireTenantId();
    const userId = this.tenantCtx.get()?.userId ?? null;
    if (!UUID_RX.test(id)) throw new BadRequestException('id inválido');

    // El freno se evalúa IGUAL, y la constancia se escribe en la misma transacción que lo leyó:
    // así nadie fuerza sobre una lectura vieja. Si el ERP falla después, el rastro queda.
    //
    // `[PQ.198]` DT38 — El traspaso tiene su propio freno (`traspaso-repetido.ts`): el pedido que quien surte
    // ya tiene a este destino con estos productos. Su salida es la misma: mandarlo sabiendo qué se repite.
    const traspaso = await this.tk.run(async (trx) => {
      const fila = await trx('commercial.purchase_requisitions').where({ tenant_id: tenantId, id }).first('source_type', 'kepler_error');
      if (fila?.source_type !== 'branch') return { es: false as const };
      const m = String(fila.kepler_error ?? '');
      if (!m.startsWith(MOTIVO_PEDIDO_REPETIDO)) return { es: true as const, motivo: null };
      const sello = `[${new Date().toISOString()}] Mandado a Kepler de todos modos por ${userId ?? 'desconocido'}, sabiendo que: ${m}`;
      await trx('commercial.purchase_requisitions')
        .where({ tenant_id: tenantId, id })
        .update({ notes: trx.raw("btrim(COALESCE(notes, '') || E'\\n' || ?)", [sello]), updated_at: trx.fn.now() });
      return { es: true as const, motivo: m };
    });
    if (traspaso.es) {
      if (!traspaso.motivo) {
        throw new BadRequestException('Este traspaso no está frenado porque ya se haya pedido en Kepler. Usa «Reintentar» para volver a enviarlo.');
      }
      this.logger.warn(`[PQ.198] ${id}: traspaso FORZADO a Kepler por ${userId ?? 'desconocido'} — ${traspaso.motivo}`);
      return this.pushToKepler(id, { consolidar: opts?.consolidar, duplicadoYaRevisado: true, sinFrenoRepetido: true });
    }

    const motivo = await this.tk.run(async (trx) => {
      const docs = await docsYaEnKepler(trx, tenantId, id);
      if (!docs.length) return null;
      const m = motivoYaEnKepler(docs);
      const sello = `[${new Date().toISOString()}] Mandada a Kepler de todos modos por ${userId ?? 'desconocido'}, sabiendo que: ${m}`;
      await trx('commercial.purchase_requisitions')
        .where({ tenant_id: tenantId, id })
        .update({ notes: trx.raw("btrim(COALESCE(notes, '') || E'\\n' || ?)", [sello]), updated_at: trx.fn.now() });
      return m;
    });
    if (!motivo) {
      throw new BadRequestException(
        'Esta requisición no está frenada porque Kepler ya tenga la compra. Usa «Reintentar» para volver a enviarla.',
      );
    }
    this.logger.warn(`[PQ.186] ${id}: empuje FORZADO a Kepler por ${userId ?? 'desconocido'} — ${motivo}`);

    return this.pushToKepler(id, { consolidar: opts?.consolidar, duplicadoYaRevisado: true });
  }

  /**
   * `[KR.4]` — **Empuja la requisición a Kepler como documento `X-A-30`.**
   *
   * Primera escritura autorizada de la plataforma al ERP (excepción explícita a ADR-016/040,
   * decisión de Edgar del 2026-10-13). El transporte vive detrás de
   * `KEPLER_REQUISITION_SINK_PORT`; sin binding contesta que no está habilitado.
   *
   * ⭐ **La idempotencia la hace ESTE método, no el sink.** Un sink entrega lo que le dan:
   * llamarlo dos veces escribe dos documentos. Pasó el 2026-10-13 con `RQ-2026-00807`, que dejó
   * `0003114` y `0003115` vivos a la vez por $175,608.84 cuando la necesidad era $87,804.42.
   *
   * ⛔ **El sink se llama FUERA de la transacción de la Suite.** Si se llamara adentro y la
   * nuestra se cayera después, en Kepler quedaría un documento huérfano: el ERP no participa de
   * nuestro rollback. Orden: leer, cerrar, empujar, anotar.
   *
   * ⚠️ **`consolidar` viene en `true`.** El motor genera un renglón por almacén evaluado pero la
   * línea **no guarda cuál** (`source_warehouse_id` va NULL en las de compra): medido en
   * `RQ-2026-00807`, seis renglones del mismo SKU que sólo se distinguían por la existencia.
   * Sumarlos no destruye información porque el desglose ya estaba perdido. **Si algún día la
   * línea registra su destino, este default pasa a destruir dato y hay que invertirlo.**
   */
  async pushToKepler(
    id: string,
    opts?: { consolidar?: boolean; duplicadoYaRevisado?: boolean; sinFrenoRepetido?: boolean },
  ): Promise<{
    ya_estaba: boolean;
    kepler?: { sucursal: string | null; folio: string; renglones?: number };
    orden?: { folio: string };
    lineas?: KeplerLineaResuelta[];
    consolidado?: boolean;
  }> {
    const tenantId = this.tenantCtx.requireTenantId();
    const userId = this.tenantCtx.get()?.userId ?? null;
    if (!UUID_RX.test(id)) throw new BadRequestException('id inválido');
    if (!this.keplerSink) throw new BadRequestException('La escritura a Kepler no está habilitada en este despliegue (KEPLER_REQUISITION_SINK_PORT sin ligar).');
    const consolidar = opts?.consolidar !== false;

    // ⛔⛔ `[PQ.70]` + `[PQ.112.7]` **El freno contra el duplicado, acá y no sólo en el primer envío.**
    //
    // Hasta el 2026-12-02 esto vivía sólo en `pushKeplerTrasAprobar` y en `reintentarKepler`, y el
    // comentario de `[PQ.70]` lo decía: «la ficha conserva "Reintentar", que no pasa por aquí». El
    // botón es idempotente **sólo por `kepler_folio`** —lo que la Suite escribió—, no por la OC que
    // una persona tecleó en Kepler mientras tanto.
    //
    // No cobraba mientras `[PQ.112.8]` rechazaba la compra antes de escribir. Con `[PQ.112.7]`
    // escribiendo, reintentar una requisición ya capturada a mano la hace **nacer dos veces**: es
    // exactamente el caso medido el 2026-10-29 (3 de 4 compras en cola ya tenían su OC hecha a mano).
    //
    // Va en `pushToKepler` porque es el único punto por el que pasan los TRES caminos (primer envío,
    // reintento automático y botón). Quien ya lo revisó pasa `duplicadoYaRevisado` para no pagar la
    // consulta dos veces.
    if (!opts?.duplicadoYaRevisado) {
      const ya = await this.frenoYaEnKepler(id);
      if (ya) throw new BadRequestException(ya);
    }

    // 1. Leer. La transacción se cierra ANTES de hablarle al ERP.
    const datos = await this.tk.run(async (trx) => {
      const cab = (await trx('commercial.purchase_requisitions as r')
        .join('commercial.warehouses as w', (j) => j.on('w.tenant_id', 'r.tenant_id').andOn('w.id', 'r.warehouse_id'))
        .leftJoin('catalog.suppliers as sup', (j) => j.on('sup.tenant_id', 'r.tenant_id').andOn('sup.id', 'r.supplier_id'))
        .where({ 'r.tenant_id': tenantId, 'r.id': id })
        .leftJoin('commercial.warehouses as sw', (j) => j.on('sw.tenant_id', 'r.tenant_id').andOn('sw.id', 'r.source_warehouse_id'))
        .select('r.id', 'r.folio', 'r.estado', 'r.source_type', 'r.total_cost',
          'r.kepler_sucursal', 'r.kepler_folio', 'r.oc_sucursal', 'r.oc_folio',
          'w.code as wcode', 'w.kepler_code', 'sup.code as prov_code', 'sup.name as prov_name',
          // `[KR.10]` El ORIGEN del traspaso: ahí se crea el pedido, y el destino va de `TI###`.
          'sw.kepler_code as origen_kepler_code', 'w.name as wname', 'sw.name as origen_name', 'r.approved_at',
          // `[PQ.198]` Si hubo un intento antes, éste lleva el freno de DT38.
          'r.kepler_error')
        .first()) as CabeceraPushKepler | undefined;
      if (!cab) throw new NotFoundException('Requisición no encontrada');
      // `[KR.6]` El factor de caja viaja con la línea: es el TESTIGO contra el que el adapter
      // contrasta el `c58` de Kepler antes de convertir. `null` cuando la Suite tampoco sabe —
      // y entonces el adapter rechaza, porque dos ignorancias no hacen una certeza.
      // `[PQ.87]` El factor es el del ALMACÉN (`mv_warehouse_box_factor`, el mismo que convirtió las
      // piezas a cajas en la mesa), no el del producto: `v_product_box_factor` daba 40 al 15151 de
      // Lico, que Kepler compra por paquete, y la OC de Morelia Abastos salió a $0.76 el paquete.
      const vbfSrc = (await trx.raw("SELECT to_regclass('analytics.mv_warehouse_box_factor') AS a")).rows?.[0]?.a
        ? 'analytics.mv_warehouse_box_factor' : 'analytics.v_warehouse_box_factor';
      // `[PQ.91]` En la compra consolidada el renglón se capturó en cajas de SU sucursal
      // (`destination_warehouse_id`), no en las del CEDIS del encabezado.
      const almRenglon = (await this.destinoColLista(trx)) ? trx.raw('COALESCE(l.destination_warehouse_id, rq.warehouse_id)') : trx.raw('rq.warehouse_id');
      const lineas = (await trx('commercial.purchase_requisition_lines as l')
        .join('catalog.products as p', (j) => j.on('p.tenant_id', 'l.tenant_id').andOn('p.id', 'l.product_id'))
        .join('commercial.purchase_requisitions as rq', (j) => j.on('rq.tenant_id', 'l.tenant_id').andOn('rq.id', 'l.requisition_id'))
        .leftJoin(`${vbfSrc} as bf`, (j) => j.on('bf.tenant_id', 'l.tenant_id').andOn('bf.warehouse_id', almRenglon).andOn('bf.product_id', 'l.product_id'))
        .where({ 'l.tenant_id': tenantId, 'l.requisition_id': id }).andWhere('l.final_qty', '>', 0)
        .select('p.sku', 'p.nombre', 'l.final_qty', 'l.unit_cost', 'l.line_cost', 'bf.box_factor',
          // `[PQ.197]` Sólo el traspaso: en qué se levantó, que es en lo que se escribe.
          ...(cab.source_type === 'branch' && await this.unidadLevantadaColLista(trx) ? ['l.order_qty', 'l.order_uom', 'l.order_uom_factor'] : []))
        .orderBy('p.sku')) as LineaPushKepler[];
      return { cab, lineas };
    });
    const { cab } = datos;

    // 2. Idempotencia: si ya salió, no se vuelve a escribir.
    if (cab.kepler_folio) return { ya_estaba: true, kepler: { sucursal: cab.kepler_sucursal, folio: cab.kepler_folio } };
    // ⛔ `[PQ.174]` Ni la ligada a una OC de Kepler ni la que no está aprobada se escriben. Hasta el
    // 2026-12-08 «Reintentar» salía también en una requisición ya ligada a la OC que alguien capturó a
    // mano (RQ-2026-03755 → 00/0007580, ligada por `[PQ.69]`): sólo el freno la detenía, y escribirla
    // habría hecho nacer la compra dos veces. Tampoco pasa una por aprobar o rechazada: el botón no
    // las ofrece, pero la ruta las aceptaba. No se toca `kepler_error`: no es un envío que falló.
    if (cab.oc_folio) {
      throw new BadRequestException(`La ${cab.folio} ya está ligada a la OC ${cab.oc_folio} de ${warehouseName(cab.oc_sucursal)} en Kepler: no se vuelve a escribir.`);
    }
    if (cab.estado !== 'approved') {
      throw new BadRequestException(`La ${cab.folio} no está aprobada: sólo una requisición aprobada se escribe en Kepler.`);
    }

    // ⛔⛔ `[PQ.198]` **Se aparta antes de hablar con Kepler, y se suelta al terminar.** La transacción de la Suite
    // se cierra antes de escribir en el ERP (arriba), así que sin esto el cierre automático, un segundo clic o la
    // tarea del worker podían tomar la misma requisición mientras se escribía: un pedido vivo en Kepler con la
    // requisición cancelada, o escrito dos veces. Lo apartado no se cierra, no se escribe otra vez y no se captura
    // a mano. Un apartado de más de `APARTADO_VENCIDO_MIN` es un proceso que se cayó: se retoma, y el escritor
    // busca el folio en Kepler antes de escribir (`yaEscrito`).
    const apartado = await this.apartarEnvio(tenantId, cab);
    if ('ya' in apartado) return { ya_estaba: true, kepler: apartado.ya };
    const salida: { como: 'unconfirmed' | null } = { como: null };
    try {
      return await this.escribirEnKepler(tenantId, id, userId, cab, datos.lineas, consolidar, {
        salida,
        // DT38: desde el segundo intento, no sale lo que quien surte ya tiene pedido a este destino.
        sinRepetirDesde: cab.source_type === 'branch' && apartado.previo && !opts?.sinFrenoRepetido && cab.approved_at
          ? new Date(cab.approved_at).toISOString() : undefined,
      });
    } finally {
      await this.soltarEnvio(tenantId, id, apartado.apartado, salida.como);
    }
  }

  /** `[PQ.198]` Lo que sigue de `pushToKepler` con la requisición ya apartada: frenos, escritura y anotación. */
  private async escribirEnKepler(
    tenantId: string, id: string, userId: string | null, cab: CabeceraPushKepler, lineasLeidas: LineaPushKepler[], consolidar: boolean,
    extra: { salida: { como: 'unconfirmed' | null }; sinRepetirDesde?: string },
  ): Promise<Awaited<ReturnType<CommercialReplenishmentService['pushToKepler']>>> {
    const datos = { lineas: lineasLeidas };
    const sink = this.keplerSink;
    if (!sink) throw new BadRequestException('La escritura a Kepler no está habilitada en este despliegue (KEPLER_REQUISITION_SINK_PORT sin ligar).');
    // 3. Frenos. Cada uno existe porque su ausencia escribe basura en el ERP.
    // `[KR.10]` Compra y traspaso son DOS documentos distintos de Kepler, no el mismo con otro
    // código: `X-A-30` Requisición contra `U-D-40` Pedido. Lo decide `source_type`.
    // `[PQ.109]` Cada freno deja su motivo en `kepler_error` ANTES de avisar (`frenarEnvio`): antes
    // sólo lo dejaban el interruptor y el rechazo del ERP, y lo demás se leía «por enviar» para siempre.
    const tipo: 'compra' | 'traspaso' = cab.source_type === 'branch' ? 'traspaso' : 'compra';
    if (!cab.kepler_code) return this.frenarEnvio(tenantId, id, `El almacén ${cab.wcode} no tiene kepler_code: no se sabe a qué sucursal va.`);
    if (tipo === 'compra' && !cab.prov_code) return this.frenarEnvio(tenantId, id, 'El proveedor no tiene código Kepler cargado (kdm1.c10 es obligatorio).');
    // ⚠️ En un traspaso, el almacén del ENCABEZADO es el destino y `source_warehouse_id` el
    // origen — al revés que en la compra, donde el encabezado es dónde se entrega.
    if (tipo === 'traspaso' && !cab.origen_kepler_code) return this.frenarEnvio(tenantId, id, 'El traspaso no tiene sucursal ORIGEN con kepler_code: no se sabe desde dónde sale.');
    if (!datos.lineas.length) return this.frenarEnvio(tenantId, id, 'La requisición no tiene renglones con cantidad > 0');

    // 4. Armar los renglones. `final_qty` ya viene en CAJAS y Kepler las acepta: sin conversión.
    let lineas = datos.lineas;
    if (tipo === 'traspaso') {
      // `[PQ.197]` Renglón por renglón y ANTES de juntar: si la caja cambió desde que se guardó, las dos
      // cantidades ya no dicen lo mismo y no se elige una. Juntos sólo van los de la misma unidad.
      const no = levantadosNoValidos(lineas);
      if (no.length) return this.frenarEnvio(tenantId, id, `${no.length} renglón(es) ya no cuadran con la unidad en que se pidieron: ${mensajeLevantados(no)}. No se escribe en Kepler.`);
      if (consolidar) lineas = juntarPorUnidad(lineas);
    } else if (consolidar) {
      const porSku = new Map<string, LineaPushKepler>();
      for (const l of lineas) {
        const v = porSku.get(l.sku);
        if (v) { v.final_qty = Number(v.final_qty) + Number(l.final_qty); v.line_cost = Number(v.line_cost) + Number(l.line_cost); }
        else porSku.set(l.sku, { ...l });
      }
      lineas = [...porSku.values()];
    }

    // `[RA-FIX.3]` ⛔ **Una fracción de caja no se le escribe al ERP.** El criterio y el mensaje
    // viven en `fraccion-caja.ts` —con la medición que los justifica— para que no se repitan
    // escritos a mano el día que otro camino escriba al ERP. Fail-closed, nombrando los SKUs.
    // `[PQ.17]` …salvo que la fracción sea un número ENTERO de piezas: entonces el adapter la
    // escribe en la unidad base de Kepler (los 42 renglones vivos con fracción lo eran).
    // `[PQ.197]` El renglón que dice en qué se levantó ya se juzgó en esa unidad.
    const fraccion = renglonesSinUnidadEntera(lineas.filter((l) => l.order_qty == null).map((l) => ({ sku: l.sku, final_qty: l.final_qty, piezas_por_caja: l.box_factor })));
    if (fraccion.length) return this.frenarEnvio(tenantId, id, mensajeFraccion(fraccion));

    // `[PQ.20]` El interruptor de la Suite: se lee en CADA envío, así que apagar vale al instante.
    // Apagada se anota en `kepler_error` igual que un rechazo del ERP (la bandeja lo muestra).
    const sucDoc = tipo === 'traspaso' ? cab.origen_kepler_code! : cab.kepler_code;
    const sw = await this.interruptorKepler(tenantId, sucDoc, tipo);
    if (sw && !sw.encendida) {
      const motivo = `La escritura a Kepler de la sucursal ${sucDoc} (${tipo}) está apagada desde la Suite`;
      await this.tk.run((trx) => trx('commercial.purchase_requisitions').where({ tenant_id: tenantId, id }).update({ kepler_error: motivo }));
      throw new BadRequestException(motivo);
    }

    // `[PQ.109]` El adapter abre la conexión FUERA de su try (`pool.connect()`), así que un Kepler
    // que no contesta LANZA en vez de devolver un rechazo. Medido el 2026-11-11: RQ-2026-02505
    // (Padre Hidalgo) y -02507 (CEDIS) fallaron en cada reintento con «connection timeout» y la
    // bandeja decía «por enviar». Se atrapa AQUÍ —cualquier cosa que lance el sink, no sólo
    // ésa— y se anota con el NOMBRE de la sucursal; la compra sigue en la cola del reintento
    // (`kepler_folio` NULL) y al primer envío bueno `kepler_error` vuelve a NULL.
    let res: Awaited<ReturnType<KeplerRequisitionSinkPort['entregar']>>;
    try {
      res = await sink.entregar({
        tope_dia: sw ? sw.tope_dia : undefined,
        // `[PQ.22]` La OC de Kepler junto con la requisición, si la sucursal lo tiene encendido.
        generar_orden: tipo === 'compra' && !!sw?.genera_orden,
        requisition_id: cab.id, folio_suite: cab.folio, tipo,
        // El documento se crea DONDE SALE la mercancía: en la compra, el almacén que recibe del
        // proveedor; en el traspaso, la sucursal origen — y el destino viaja como `TI###`.
        sucursal: tipo === 'traspaso' ? cab.origen_kepler_code! : cab.kepler_code,
        destino_sucursal: tipo === 'traspaso' ? cab.kepler_code : undefined,
        proveedor_code: cab.prov_code ?? undefined, proveedor_nombre: cab.prov_name ?? undefined,
        fecha: todayMx(), total: Number(cab.total_cost) || 0,
        // ⭐ `[KR.6]` La Suite manda CAJAS y el adapter las escribe en `CJA`, sin convertir.
        // El testigo (`piezas_por_caja`) se retiró el 2026-10-14: existía para contrastar antes de
        // convertir, y ya no se convierte — Kepler copia el renglón entre documentos.
        lineas: lineas.map((l) => ({
          sku: String(l.sku), nombre: String(l.nombre),
          cajas: Number(l.final_qty),
          // `[PQ.17]` El factor viaja para que una fracción de caja que es piezas enteras se
          // escriba en la unidad base; con cajas enteras el adapter lo ignora.
          piezas_por_caja: Number(l.box_factor) > 0 ? Number(l.box_factor) : null,
          costo_caja: Number(l.unit_cost) || 0,
          importe: Number(l.line_cost) || 0,
          // `[PQ.197]` DT31: la unidad en que se levantó. NULL en la compra y en lo anterior a la migración.
          ...(tipo === 'traspaso' ? { pedido: unidadLevantadaDe(l) } : {}),
        })),
        ...(tipo === 'traspaso' && extra.sinRepetirDesde ? { sin_repetir_desde: extra.sinRepetirDesde } : {}),
      });
    } catch (e: unknown) {
      return this.frenarEnvio(tenantId, id, motivoSinRespuesta(cab, tipo, sucDoc, e));
    }

    // 5. Anotar. `kepler_error` se guarda igual que el folio: "no salió" y "salió mal" son
    //    ausencias distintas y con una sola columna en NULL se leen igual (ADR-056).
    // `[PQ.198]` Un traspaso que falló al confirmar queda «por confirmar»: antes de reintentarlo o cerrarlo se
    // pregunta por su folio en Kepler. (La compra no tiene esa búsqueda; queda como hasta hoy.)
    if (res.estado !== 'entregada' && res.dudosa && tipo === 'traspaso') extra.salida.como = 'unconfirmed';
    await this.tk.run(async (trx) => {
      await trx('commercial.purchase_requisitions').where({ tenant_id: tenantId, id }).update(
        res.estado === 'entregada'
          ? { kepler_sucursal: res.kepler!.sucursal, kepler_folio: res.kepler!.folio, kepler_pushed_at: trx.fn.now(), kepler_pushed_by: userId, kepler_error: null,
              // `[PQ.22]` La coordenada de la OC de Kepler (`[RQ.15]`: sucursal + folio, las dos juntas).
              ...(res.orden ? { oc_sucursal: res.kepler!.sucursal, oc_folio: res.orden.folio, oc_capturada_por: userId, oc_capturada_at: trx.fn.now() } : {}) }
          : { kepler_error: res.motivo ?? 'rechazada sin motivo' });
      // Con OC escrita la requisición queda ordenada, como con `markOrdered`. Sólo desde 'approved'.
      if (res.estado === 'entregada' && res.orden) {
        await trx('commercial.purchase_requisitions').where({ tenant_id: tenantId, id, estado: 'approved' })
          .update({ estado: 'ordered', ordered_by: userId, ordered_at: trx.fn.now(), updated_at: trx.fn.now() });
      }
    });

    if (res.estado !== 'entregada') {
      // ⭐ El detalle por renglón viaja en la excepción: "no se pudo" sin decir CUÁL SKU ni por
      // qué deja a quien aprueba sin nada que arreglar. La pantalla lo pinta tal cual.
      throw new BadRequestException({
        message: res.dudosa
          ? `No se sabe si la ${cab.folio} quedó en Kepler (${res.motivo}). Antes de reintentarla se pregunta por su folio.`
          : `Kepler rechazó la requisición: ${res.motivo}`,
        lineas: res.lineas?.filter((l) => l.motivo) ?? [],
      });
    }
    this.logger.log(`Requisición ${cab.folio} → Kepler ${res.kepler!.sucursal}/${res.kepler!.folio} por ${userId ?? 'system'}${res.ya_estaba ? ' (ya estaba: no se escribió otra)' : ''}`);
    return { ya_estaba: res.ya_estaba === true, kepler: res.kepler, orden: res.orden, lineas: res.lineas, consolidado: lineas.length < datos.lineas.length };
  }

  // ── [PQ.20] Interruptor de la escritura a Kepler, sin desplegar ─────────────────────────────
  /**
   * El renglón de (sucursal, tipo). `null` = sin renglón → APAGADA (falla cerrada).
   * `undefined` = la tabla todavía no existe en esta base: se conserva el comportamiento de la
   * variable de entorno, para que desplegar antes de migrar no apague nada.
   */
  /**
   * `[PQ.198]` Aparta la requisición para un envío: `sending`, un intento más y su hora, en una sola sentencia que
   * exige que siga aprobada, sin folio, sin traspaso capturado y sin otro envío en curso. Si no la pudo apartar,
   * dice por qué: ya salió (se devuelve el folio), se está mandando ahora, o cambió. `previo`: hubo un intento
   * antes (cuenta el de antes de esta migración, que sólo dejó su motivo).
   * Sin la migración `20261217173320` no aparta (como hasta hoy) y lo dice en el log.
   */
  private async apartarEnvio(tenantId: string, cab: CabeceraPushKepler)
    : Promise<{ apartado: boolean; previo: boolean } | { ya: { sucursal: string | null; folio: string } }> {
    return this.tk.run(async (trx) => {
      if (!(await this.envioColLista(trx))) return { apartado: false, previo: !!cab.kepler_error };
      const r = await trx.raw(
        `UPDATE commercial.purchase_requisitions
            SET kepler_push_status = 'sending', kepler_push_attempts = COALESCE(kepler_push_attempts, 0) + 1,
                kepler_push_attempt_at = now()
          WHERE tenant_id = ? AND id = ? AND estado = 'approved' AND kepler_folio IS NULL AND oc_folio IS NULL
            AND ${libreSql()}
          RETURNING kepler_push_attempts AS intentos`, [tenantId, cab.id]);
      if (r.rows?.length) {
        const intentos = Number(r.rows[0]?.intentos);
        return { apartado: true, previo: (Number.isFinite(intentos) && intentos > 1) || !!cab.kepler_error };
      }
      const ahora = await trx('commercial.purchase_requisitions').where({ tenant_id: tenantId, id: cab.id })
        .first('estado', 'kepler_sucursal', 'kepler_folio', 'oc_folio', 'kepler_push_status', 'kepler_push_attempt_at');
      if (ahora?.kepler_folio) return { ya: { sucursal: ahora.kepler_sucursal ?? null, folio: String(ahora.kepler_folio) } };
      if (ahora?.kepler_push_status === 'sending') {
        throw new ConflictException(`La ${cab.folio} se está mandando a Kepler en este momento: no se manda otra vez. Vuelve a abrirla en un minuto.`);
      }
      throw new BadRequestException(`La ${cab.folio} cambió mientras se preparaba el envío (${ahora?.estado ?? 'no existe'}): vuelve a abrirla.`);
    });
  }

  /** `[PQ.198]` Suelta lo que apartó `apartarEnvio`. Si falla, el apartado vence solo en `APARTADO_VENCIDO_MIN`. */
  private async soltarEnvio(tenantId: string, id: string, apartado: boolean, como: 'unconfirmed' | null): Promise<void> {
    if (!apartado) return;
    await this.tk.run((trx) => trx.raw(
      `UPDATE commercial.purchase_requisitions SET kepler_push_status = ?
        WHERE tenant_id = ? AND id = ? AND kepler_push_status = 'sending'`, [como, tenantId, id]))
      .catch((e: unknown) => this.logger.warn(`[PQ.198] No se pudo soltar el envío de ${id} (vence solo): ${(e as Error)?.message}`));
  }

  /**
   * `[PQ.198]` ¿Existe ya `purchase_requisitions.kepler_push_status` (mig `20261217173320`)? Sólo se recuerda el SÍ,
   * como `unidadLevantadaColLista`.
   */
  private rqEnvioCol = false;
  async envioColLista(trx: Knex.Transaction): Promise<boolean> {
    if (this.rqEnvioCol) return true;
    const r = await trx.raw(`SELECT EXISTS(SELECT 1 FROM information_schema.columns
      WHERE table_schema='commercial' AND table_name='purchase_requisitions'
        AND column_name='kepler_push_status') AS t`);
    this.rqEnvioCol = r.rows?.[0]?.t === true;
    if (!this.rqEnvioCol) this.logger.warn('[PQ.198] falta la migración 20261217173320 — el envío a Kepler NO se aparta y el traspaso no se reintenta solo.');
    return this.rqEnvioCol;
  }

  /**
   * `[PQ.109]` **Un envío que no sale deja su motivo antes de avisar.** Hasta acá sólo el interruptor
   * y el rechazo del ERP lo anotaban; los frenos de la Suite y un Kepler sin respuesta lanzaban sin
   * escribir, y como `pushKeplerTrasAprobar` nunca lanza, la bandeja decía «por enviar» de algo que
   * fallaba en cada intento (ADR-056: «no se intentó» y «falló» son ausencias distintas).
   * `whereNull('kepler_folio')`: nunca pisa una que ya salió. Si anotar falla, el aviso sale igual.
   */
  private async frenarEnvio(tenantId: string, id: string, motivo: string): Promise<never> {
    await this.tk.run((trx) => trx('commercial.purchase_requisitions')
      .where({ tenant_id: tenantId, id }).whereNull('kepler_folio').update({ kepler_error: motivo }))
      .catch((e: unknown) => this.logger.warn(`[PQ.109] No se pudo anotar el motivo de ${id}: ${(e as Error)?.message}`));
    throw new BadRequestException(motivo);
  }

  private async interruptorKepler(tenantId: string, sucursal: string, tipo: 'compra' | 'traspaso')
    : Promise<{ encendida: boolean; tope_dia: number | null; genera_orden: boolean } | undefined> {
    try {
      // `*` y no la lista: `genera_orden` (`[PQ.22]`) puede no existir todavía si se despliega antes
      // de migrar, y entonces vale false.
      const r = await this.tk.run((trx) => trx('commercial.kepler_push_switch')
        .where({ tenant_id: tenantId, sucursal, tipo }).first());
      return r
        ? { encendida: !!r.encendida, tope_dia: r.tope_dia === null ? null : Number(r.tope_dia), genera_orden: r.genera_orden === true }
        : { encendida: false, tope_dia: null, genera_orden: false };
    } catch (e: unknown) {
      if ((e as { code?: string })?.code === '42P01') return undefined;
      throw e;
    }
  }

  /** Los 18 renglones (9 sucursales × compra/traspaso), con si el secreto tiene con qué escribir. */
  async listKeplerSwitch(): Promise<{ migrada: boolean; rows: Array<Record<string, unknown>> }> {
    const tenantId = this.tenantCtx.requireTenantId();
    let filas: Array<Record<string, unknown>> = [];
    let migrada = true;
    try {
      filas = await this.tk.run((trx) => trx('commercial.kepler_push_switch as s')
        .leftJoin('identity.users as u', 'u.id', 's.updated_by')
        .where('s.tenant_id', tenantId)
        // `s.*`: `genera_orden` (`[PQ.22]`) puede faltar si se desplegó antes de migrar.
        .select('s.*', 'u.username as updated_by_username')
        .orderBy(['s.sucursal', 's.tipo']));
    } catch (e: unknown) {
      if ((e as { code?: string })?.code !== '42P01') throw e;
      migrada = false;
    }
    const nombres = await this.tk.run((trx) => trx('commercial.warehouses')
      .where({ tenant_id: tenantId }).whereNotNull('kepler_code').select('kepler_code', 'name'));
    const nombre = new Map<string, string>();
    for (const w of nombres as Array<{ kepler_code: string; name: string }>) if (!nombre.has(w.kepler_code)) nombre.set(w.kepler_code, w.name);
    const env = process.env;
    const out: Array<Record<string, unknown>> = [];
    for (const s of ['00', '01', '02', '03', '04', '05', '06', '07', '08']) {
      // `[COT.7]` `telemarketing` = el Pedido TELEMARK desde la cotización aceptada (ADR-113); su
      // plantilla es otra variable y no tiene default en ningún servidor.
      for (const tipo of ['compra', 'traspaso', 'telemarketing'] as const) {
        const f = filas.find((x) => x['sucursal'] === s && x['tipo'] === tipo);
        const conUrl = urlDeServidor(s, env).ok;
        const conPlantilla = tipo === 'telemarketing' ? plantillaTlmkDe(s, env).ok : plantillaDe(tipo, s, env).ok;
        out.push({
          sucursal: s, sucursal_nombre: nombre.get(s) ?? null, tipo,
          encendida: f ? !!f['encendida'] : false,
          tope_dia: f && f['tope_dia'] !== null && f['tope_dia'] !== undefined ? Number(f['tope_dia']) : null,
          // `[PQ.22]` Sólo la compra genera orden de compra; en el traspaso siempre es false.
          genera_orden: tipo === 'compra' && f?.['genera_orden'] === true,
          nota: (f?.['nota'] as string) ?? null, updated_at: f?.['updated_at'] ?? null, updated_by: (f?.['updated_by_username'] as string) ?? null,
          // Encendida en la Suite no basta: sin URL o sin plantilla en el secreto, rebota igual.
          configurada: conUrl && conPlantilla,
          falta: !conUrl ? 'conexión del servidor' : !conPlantilla ? `plantilla de ${tipo}` : null,
        });
      }
    }
    return { migrada, rows: out };
  }

  async setKeplerSwitch(sucursal: string, tipo: string, dto: { encendida?: boolean; tope_dia?: number | null; nota?: string | null; genera_orden?: boolean }): Promise<{ migrada: boolean; rows: Array<Record<string, unknown>> }> {
    const tenantId = this.tenantCtx.requireTenantId();
    const userId = this.tenantCtx.get()?.userId ?? null;
    if (!/^0[0-8]$/.test(sucursal)) throw new BadRequestException('Sucursal inválida');
    if (tipo !== 'compra' && tipo !== 'traspaso' && tipo !== 'telemarketing') throw new BadRequestException('Tipo inválido: compra, traspaso o telemarketing');
    if (typeof dto?.encendida !== 'boolean') throw new BadRequestException('Falta encendida (true/false)');
    const tope = dto.tope_dia === null || dto.tope_dia === undefined ? null : Number(dto.tope_dia);
    if (tope !== null && (!Number.isInteger(tope) || tope < 1)) throw new BadRequestException('El tope es un entero mayor que 0, o vacío para no tener tope');
    const nota = dto.nota ? String(dto.nota).slice(0, 300) : null;
    // `[PQ.22]` Ausente = no se toca (la pantalla vieja no lo manda). Sólo la compra genera OC.
    if (dto.genera_orden !== undefined && typeof dto.genera_orden !== 'boolean') throw new BadRequestException('genera_orden es true/false');
    if (dto.genera_orden === true && tipo !== 'compra') throw new BadRequestException('Sólo la compra genera orden de compra');
    const orden = dto.genera_orden === undefined ? {} : { genera_orden: dto.genera_orden };
    await this.tk.run((trx) => trx('commercial.kepler_push_switch')
      .insert({ tenant_id: tenantId, sucursal, tipo, encendida: dto.encendida, tope_dia: tope, nota, ...orden, created_by: userId, updated_by: userId })
      .onConflict(['tenant_id', 'sucursal', 'tipo'])
      .merge({ encendida: dto.encendida, tope_dia: tope, nota, ...orden, updated_by: userId, updated_at: trx.fn.now() }));
    this.logger.log(`Escritura a Kepler ${sucursal}/${tipo} → ${dto.encendida ? 'ENCENDIDA' : 'apagada'}${tope ? ` (tope ${tope}/día)` : ''}${dto.genera_orden !== undefined ? ` · OC automática ${dto.genera_orden ? 'sí' : 'no'}` : ''} por ${userId ?? 'system'}`);
    return this.listKeplerSwitch();
  }

  // ── RA.8 — Hallazgos de reabastecimiento (bandeja) ────────────────────
  async listFindings(q: { status?: string; kind?: string; warehouse_id?: string; page?: number; pageSize?: number }) {
    const tenantId = this.tenantCtx.requireTenantId();
    const page = Math.max(1, Number(q.page) || 1);
    const pageSize = Math.min(500, Math.max(1, Number(q.pageSize) || 100));
    const status = q.status && ['open', 'resolved'].includes(q.status) ? q.status : 'open';
    return this.tk.run(async (trx) => {
      const base = trx('commercial.replenishment_findings as f')
        .join('catalog.products as pr', (j) => j.on('pr.tenant_id', 'f.tenant_id').andOn('pr.id', 'f.product_id'))
        .leftJoin('commercial.warehouses as w', (j) => j.on('w.tenant_id', 'f.tenant_id').andOn('w.id', 'f.warehouse_id'))
        .leftJoin('catalog.suppliers as sup', (j) => j.on('sup.tenant_id', 'pr.tenant_id').andOn('sup.id', 'pr.supplier_id'))
        .where('f.tenant_id', tenantId).andWhere('f.status', status);
      if (q.kind && ['agotado_abc', 'bajo_reorden', 'cadencia_lenta'].includes(q.kind)) base.andWhere('f.kind', q.kind);
      if (q.warehouse_id && UUID_RX.test(q.warehouse_id)) base.andWhere('f.warehouse_id', q.warehouse_id);
      const totalRow: any = await base.clone().clearSelect().clearOrder().count('* as c').first();
      const rows = await base.clone()
        .select('f.id', 'f.kind', 'f.severity', 'f.status', 'f.abc_class', 'f.on_hand', 'f.reorder_point',
          'f.in_transit', 'f.suggested_qty', 'f.suggested_cost', 'f.first_seen_at', 'f.last_seen_at',
          trx.raw('pr.sku AS sku'), trx.raw('pr.nombre AS nombre'),
          trx.raw('w.code AS warehouse_code'), trx.raw('sup.name AS supplier_name'))
        .orderByRaw(`CASE f.severity WHEN 'critica' THEN 0 WHEN 'alta' THEN 1 ELSE 2 END`)
        // U.2 — `suggested_cost` ahora puede ser NULL ("no se está midiendo"). En Postgres un
        // DESC pone los NULL PRIMERO, así que sin esto las filas sin valuar encabezarían la
        // bandeja por encima de los quiebres reales.
        .orderByRaw('f.suggested_cost DESC NULLS LAST')
        .limit(pageSize).offset((page - 1) * pageSize);
      return { total: Number(totalRow?.c || 0), page, pageSize, status, rows };
    });
  }

  /** RA.8 — dispara el scan del tenant actual (manual). El cron lo corre nocturno. */
  async scanNow() {
    const tenantId = this.tenantCtx.requireTenantId();
    const findings = await this.scanner.scanTenant(tenantId);
    return { findings };
  }

  /** RA.13a — captura manual del pedido mínimo del proveedor EN CAJAS. */
  async setSupplierMinBoxes(supplierId: string, boxes: number | null) {
    const tenantId = this.tenantCtx.requireTenantId();
    if (!UUID_RX.test(supplierId)) throw new BadRequestException('supplier_id inválido');
    const val = boxes == null || Number.isNaN(Number(boxes)) ? null : Math.max(0, Number(boxes));
    return this.tk.run(async (trx) => {
      const upd: Record<string, unknown> = { min_order_boxes: val, updated_at: trx.fn.now() };
      await this.marcarParamsManual(trx, upd);
      const n = await trx('catalog.suppliers')
        .where({ tenant_id: tenantId, id: supplierId })
        .update(upd);
      if (!n) throw new NotFoundException('Proveedor no encontrado');
      return { id: supplierId, min_order_boxes: val };
    });
  }

  // ── RA-PRO.3 — Parámetros de compra por proveedor (lead time + mínimo) ─
  // Kepler NO codifica lead time real (verificado: 73% de OC→entrada mismo día,
  // promedio negativo → las fechas son artefacto de captura). Se captura manual;
  // alimenta el punto de reorden (avg×lead) y el safety stock (Z×σ×√lead).
  async listSuppliers(q?: { search?: string }) {
    const tenantId = this.tenantCtx.requireTenantId();
    return this.tk.run(async (trx) => {
      const ready = await this.personalizationReady(trx);
      const st: any = ready ? await trx('commercial.replenishment_settings').where({ tenant_id: tenantId }).first() : this.DEFAULT_SETTINGS;
      const fwin = Math.max(30, Number(st?.fill_window_days) || 180);
      const fmin = Math.max(1, Number(st?.fill_min_lines) || 3);
      // Columnas de override: reales si la migración aplicó, si no NULL (degradado a auto+global).
      const ovCols = ready
        ? ['sup.fill_rate_override', 'sup.safety_pct', 'sup.coverage_days_override']
        : ['NULL::numeric AS fill_rate_override', 'NULL::numeric AS safety_pct', 'NULL::int AS coverage_days_override'];
      const groupCols = ['sup.id', 'sup.name', 'sup.lead_time_days', 'sup.min_order_boxes', 'sup.cadence_days_override', 'sup.colchon_days', 'sup.min_order_amount', ...(ready ? ['sup.fill_rate_override', 'sup.safety_pct', 'sup.coverage_days_override'] : [])];
      const base = trx('catalog.suppliers as sup')
        .leftJoin('catalog.products as pr', (j) => j.on('pr.tenant_id', 'sup.tenant_id').andOn('pr.supplier_id', 'sup.id'))
        .where('sup.tenant_id', tenantId);
      if (q?.search && q.search.trim()) base.andWhereILike('sup.name', `%${q.search.trim()}%`);
      const rows: any[] = await base
        .groupBy(groupCols)
        .select('sup.id', 'sup.name',
          trx.raw('sup.lead_time_days AS lead_time_days'),
          trx.raw('sup.min_order_boxes AS min_order_boxes'),
          trx.raw('sup.cadence_days_override AS cadence_days_override'),
          trx.raw('sup.colchon_days AS colchon_days'),
          trx.raw('sup.min_order_amount AS min_order_amount'),
          // RA-PRO.27 — personalización del pedido (override manual; NULL si migración pendiente)
          trx.raw(ovCols[0]), trx.raw(ovCols[1]), trx.raw(ovCols[2]),
          trx.raw('COUNT(pr.id)::int AS product_count'))
        .orderBy('sup.name');

      // RA-PRO.27.2 — ANÁLISIS AUTOMÁTICO por proveedor (mismo que usa el motor): fill rate por
      // historia, cobertura por cadencia+lead, colchón por variabilidad. Se muestra como el valor
      // vigente cuando no hay override manual.
      //
      // WMS-REC.8 — el fill rate suma la evidencia del ANDÉN (vales cerrados + reclamos), no
      // sólo las OCs app-nativas: es la mitad que hacía que este número dijera 100% por falta
      // de datos. `fill_evidence` dice de dónde salió, y `claims_open`/`amount_open` cuelgan
      // los reclamos vivos del scorecard (un reclamo que nadie mira no cambia nada).
      const recvReady = await this.receivingClaimsReady(trx);
      const rOrd = recvReady ? 'COALESCE(rf.ord,0)' : '0';
      const rRecv = recvReady ? 'COALESCE(rf.recv,0)' : '0';
      const rN = recvReady ? 'COALESCE(rf.n,0)' : '0';
      const auto: any[] = (await trx.raw(`
        SELECT s.id AS supplier_id,
               CASE WHEN cad.recs >= 2 AND cad.cadence > 0 THEN ceil(cad.cadence + COALESCE(s.lead_time_days, 7)) END AS auto_coverage_days,
               CASE WHEN cv.cv >= 1.0 THEN 20 WHEN cv.cv >= 0.5 THEN 10 ELSE 0 END AS auto_safety_pct,
               CASE WHEN (COALESCE(fr.n,0) + ${rN}) >= :fmin AND (COALESCE(fr.ord,0) + ${rOrd}) > 0
                    THEN round(LEAST(1.0, (COALESCE(fr.recv,0) + ${rRecv})::numeric / (COALESCE(fr.ord,0) + ${rOrd})), 3) END AS fill_rate_auto,
               (COALESCE(fr.n, 0) + ${rN})::int AS fill_receptions,
               CASE WHEN COALESCE(fr.n,0) > 0 AND ${rN} > 0 THEN 'po+recv'
                    WHEN COALESCE(fr.n,0) > 0 THEN 'po'
                    WHEN ${rN} > 0 THEN 'recv'
                    ELSE 'none' END AS fill_evidence,
               ${recvReady ? `COALESCE(cl.claims_open, 0)::int` : '0'} AS claims_open,
               ${recvReady ? `COALESCE(cl.amount_open, 0)::numeric` : '0::numeric'} AS claims_amount_open
          FROM catalog.suppliers s
          LEFT JOIN (SELECT p.supplier_id, avg(rp.demand_cv) cv FROM catalog.products p
                       JOIN commercial.reorder_policy rp ON rp.tenant_id = p.tenant_id AND rp.product_id = p.id
                      WHERE p.tenant_id = :t AND p.supplier_id IS NOT NULL AND rp.demand_cv IS NOT NULL GROUP BY p.supplier_id) cv ON cv.supplier_id = s.id
          LEFT JOIN (SELECT po.supplier_id,
                            (max(po.closed_at::date) - min(po.closed_at::date))::numeric / NULLIF(count(*) - 1, 0) cadence, count(*) recs
                       FROM commercial.purchase_orders po
                      WHERE po.tenant_id = :t AND po.source_type = 'supplier' AND po.estado IN ('received','partial')
                        AND po.closed_at IS NOT NULL AND po.closed_at >= now() - make_interval(days => :fwin::int) GROUP BY po.supplier_id) cad ON cad.supplier_id = s.id
          LEFT JOIN (SELECT po.supplier_id, SUM(pol.received_qty) recv, SUM(pol.ordered_qty) ord, COUNT(*) n
                       FROM commercial.purchase_orders po JOIN commercial.purchase_order_lines pol ON pol.tenant_id = po.tenant_id AND pol.purchase_order_id = po.id
                      WHERE po.tenant_id = :t AND po.source_type = 'supplier' AND po.estado IN ('received','partial') AND po.supplier_id IS NOT NULL
                        AND COALESCE(po.closed_at, po.created_at) >= now() - make_interval(days => :fwin::int) GROUP BY po.supplier_id) fr ON fr.supplier_id = s.id
          ${recvReady ? `LEFT JOIN (${this.recvFillSubquery('supplier')}) rf ON rf.supplier_id = s.id
          LEFT JOIN (SELECT supplier_id,
                            COUNT(*) AS claims_open,
                            SUM(amount) FILTER (WHERE kind <> 'sobrante' AND amount_source = 'con_impuesto') AS amount_open
                       FROM commercial.receiving_claims
                      -- Los mismos que abre su liga: todo lo abierto de ese proveedor, sin ventana de días. El importe es lo que se
                      -- le reclama, y sólo lo que lleva impuestos.
                      WHERE tenant_id = :t AND responsible_kind = 'supplier' AND supplier_id IS NOT NULL AND status IN ('open','claimed')
                      GROUP BY supplier_id) cl ON cl.supplier_id = s.id` : ''}
         WHERE s.tenant_id = :t`, { t: tenantId, fmin, fwin })).rows;
      const byId = new Map(auto.map((a) => [a.supplier_id, a]));
      // Los numeric llegan como STRING por JSON (GOTCHAS §6).
      return rows.map((r) => {
        const a: any = byId.get(r.id) || {};
        return {
          ...r,
          ...a,
          fill_rate_auto: a.fill_rate_auto == null ? null : Number(a.fill_rate_auto),
          claims_open: Number(a.claims_open) || 0,
          claims_amount_open: Number(a.claims_amount_open) || 0,
        };
      });
    });
  }

  // ── RA-PRO.28 — Override manual de unidad de venta por producto ───────
  /** Fija/borra SUF (pieces_per_unit) y BF (box_factor) de un producto. null en ambos = borra. */
  async setProductUnitOverride(productId: string, patch: { pieces_per_unit?: number | null; box_factor?: number | null; sold_as?: string | null; note?: string | null }) {
    const tenantId = this.tenantCtx.requireTenantId();
    if (!UUID_RX.test(productId)) throw new BadRequestException('product_id inválido');
    return this.tk.run(async (trx) => {
      if (!(await this.unitOverrideReady(trx))) throw new BadRequestException('Override de unidad no disponible: falta aplicar la migración 20260728180000.');
      const num = (v: unknown) => v == null || Number.isNaN(Number(v)) || Number(v) <= 0 ? null : Number(v);
      const suf = num(patch.pieces_per_unit), bf = num(patch.box_factor);
      const userId = this.tenantCtx.get()?.userId ?? null;
      if (suf == null && bf == null) {
        await trx('commercial.product_unit_overrides').where({ tenant_id: tenantId, product_id: productId }).update({ deleted_at: trx.fn.now() });
        return { product_id: productId, cleared: true };
      }
      const existing = await trx('commercial.product_unit_overrides')
        .where({ tenant_id: tenantId, product_id: productId }).whereNull('deleted_at').first('id');
      const vals = { pieces_per_unit: suf, box_factor: bf, sold_as: patch.sold_as ?? null, note: patch.note ?? null, updated_at: trx.fn.now(), deleted_at: null };
      if (existing) await trx('commercial.product_unit_overrides').where({ id: existing.id }).update(vals);
      else await trx('commercial.product_unit_overrides').insert({ tenant_id: tenantId, product_id: productId, created_by: userId, ...vals });
      return { product_id: productId, pieces_per_unit: suf, box_factor: bf };
    });
  }

  // ── RA-PRO.6 — Topología de red de abasto (DRP CEDIS→sucursal) ────────
  /** Almacenes reales con su origen de surtido; is_cedis = referenciado por ≥1 sucursal. */
  async networkTopology() {
    const tenantId = this.tenantCtx.requireTenantId();
    return this.tk.run(async (trx) => {
      const rows = await trx('commercial.warehouses as w')
        .leftJoin('commercial.warehouses as src', (j) => j.on('src.tenant_id', 'w.tenant_id').andOn('src.id', 'w.source_warehouse_id'))
        // RA-PRO.25 — cadencia REAL de surtido del CEDIS de Irapuato (caja 99) por sucursal.
        // ⚠️ Se midió sobre Wincaja, que fue su fuente hasta el corte a Kepler del 2026-09-30:
        // es HISTORIA y deja de crecer. La pantalla lo declara; no se recalcula desde Kepler aún.
        .leftJoin('analytics.cedis_supply_cadence as cc', (j) =>
          j.on('cc.tenant_id', 'w.tenant_id').andOn('cc.warehouse_id', 'w.id').andOnVal('cc.window_year', new Date().getFullYear()))
        .where('w.tenant_id', tenantId).whereNull('w.deleted_at').andWhere('w.kind', '<>', 'truck')
        // Excluye almacenes efímeros de tests/procesos (conteo, equipos, caducidad, ventas).
        .andWhereRaw(`w.code !~ '^(INV|TEAMWH|EXPALERT|SOLDEXP|TRUCK)'`)
        .select('w.id', 'w.code', 'w.name', 'w.source_warehouse_id',
          trx.raw('src.code AS source_code'),
          trx.raw(`EXISTS (SELECT 1 FROM commercial.warehouses c WHERE c.tenant_id=w.tenant_id AND c.source_warehouse_id=w.id AND c.deleted_at IS NULL) AS is_cedis`),
          trx.raw('cc.cadence_days AS supply_cadence_days'),       // cada cuántos días lo surte el CEDIS
          trx.raw('cc.shipments AS supply_shipments'),             // # envíos en el año
          trx.raw('cc.last_shipment AS supply_last'),              // último surtido
          trx.raw('cc.avg_shipment_value AS supply_avg_value'))    // $ costo promedio por envío
        .orderBy('w.code');
      return rows;
    });
  }

  /** RA-PRO.6 — fija de qué almacén (CEDIS) se surte una sucursal (o NULL = es CEDIS). */
  async setWarehouseSource(warehouseId: string, sourceId: string | null) {
    const tenantId = this.tenantCtx.requireTenantId();
    if (!UUID_RX.test(warehouseId)) throw new BadRequestException('warehouse_id inválido');
    if (sourceId != null && !UUID_RX.test(sourceId)) throw new BadRequestException('source_warehouse_id inválido');
    if (sourceId && sourceId === warehouseId) throw new BadRequestException('Un almacén no puede surtirse de sí mismo');
    return this.tk.run(async (trx) => {
      if (sourceId) {
        const src = await trx('commercial.warehouses').where({ tenant_id: tenantId, id: sourceId }).whereNull('deleted_at').first('id');
        if (!src) throw new NotFoundException('Almacén origen no encontrado');
      }
      const n = await trx('commercial.warehouses')
        .where({ tenant_id: tenantId, id: warehouseId })
        .update({ source_warehouse_id: sourceId, updated_at: trx.fn.now() });
      if (!n) throw new NotFoundException('Almacén no encontrado');
      return { id: warehouseId, source_warehouse_id: sourceId };
    });
  }

  /** RA-PRO.3 — captura manual del lead time del proveedor (días). */
  async setSupplierLeadTime(supplierId: string, days: number | null) {
    const tenantId = this.tenantCtx.requireTenantId();
    if (!UUID_RX.test(supplierId)) throw new BadRequestException('supplier_id inválido');
    const val = days == null || Number.isNaN(Number(days)) ? null : Math.min(365, Math.max(0, Math.round(Number(days))));
    return this.tk.run(async (trx) => {
      const n = await trx('catalog.suppliers')
        .where({ tenant_id: tenantId, id: supplierId })
        .update({ lead_time_days: val, updated_at: trx.fn.now() });
      if (!n) throw new NotFoundException('Proveedor no encontrado');
      return { id: supplierId, lead_time_days: val };
    });
  }

  // ── RA-PRO.10 — Parámetros de pedido + pedido consolidado con mínimo ──
  /** Captura por proveedor: cadencia override (días) + colchón (días) + mínimo en $ y/o cajas. */
  async setSupplierOrderParams(supplierId: string, patch: { cadence_days_override?: number | null; colchon_days?: number | null; min_order_amount?: number | null; min_order_boxes?: number | null; fill_rate_override?: number | null; safety_pct?: number | null; coverage_days_override?: number | null }) {
    const tenantId = this.tenantCtx.requireTenantId();
    if (!UUID_RX.test(supplierId)) throw new BadRequestException('supplier_id inválido');
    const clampInt = (v: unknown, max: number) => v == null || Number.isNaN(Number(v)) ? null : Math.min(max, Math.max(0, Math.round(Number(v))));
    const clampNum = (v: unknown) => v == null || Number.isNaN(Number(v)) ? null : Math.max(0, Number(v));
    // fill rate manual en 0..1: acepta también 0..100 (%) y lo normaliza.
    const clampFill = (v: unknown) => { if (v == null || Number.isNaN(Number(v))) return null; let n = Number(v); if (n > 1) n = n / 100; return Math.min(1, Math.max(0.01, n)); };
    return this.tk.run(async (trx) => {
      const ready = await this.personalizationReady(trx);
      const upd: Record<string, unknown> = { updated_at: trx.fn.now() };
      if ('cadence_days_override' in patch) upd.cadence_days_override = clampInt(patch.cadence_days_override, 365);
      if ('colchon_days' in patch) upd.colchon_days = clampInt(patch.colchon_days, 365);
      if ('min_order_amount' in patch) upd.min_order_amount = clampNum(patch.min_order_amount);
      if ('min_order_boxes' in patch) upd.min_order_boxes = clampInt(patch.min_order_boxes, 1000000);
      // RA-PRO.27 — personalización del pedido por proveedor (solo si la migración ya aplicó).
      if (ready && 'fill_rate_override' in patch) upd.fill_rate_override = clampFill(patch.fill_rate_override);
      if (ready && 'safety_pct' in patch) upd.safety_pct = patch.safety_pct == null || Number.isNaN(Number(patch.safety_pct)) ? null : Math.min(100, Math.max(0, Number(patch.safety_pct)));
      if (ready && 'coverage_days_override' in patch) upd.coverage_days_override = clampInt(patch.coverage_days_override, 120);
      await this.marcarParamsManual(trx, upd);
      const n = await trx('catalog.suppliers').where({ tenant_id: tenantId, id: supplierId }).update(upd);
      if (!n) throw new NotFoundException('Proveedor no encontrado');
      return { id: supplierId, ...upd, updated_at: undefined, updated_by: undefined, order_params_source: undefined };
    });
  }

  // ── RA-PRO.27 — Parámetros GLOBALES del pedido (fill rate + cobertura) ──
  async getReplenishmentSettings() {
    const tenantId = this.tenantCtx.requireTenantId();
    return this.tk.run(async (trx) => {
      if (!(await this.personalizationReady(trx))) return this.DEFAULT_SETTINGS; // migración pendiente → defaults
      let row: any = await trx('commercial.replenishment_settings').where({ tenant_id: tenantId }).first();
      if (!row) {
        await trx('commercial.replenishment_settings').insert({ tenant_id: tenantId }).onConflict('tenant_id').ignore();
        row = await trx('commercial.replenishment_settings').where({ tenant_id: tenantId }).first();
      }
      return row;
    });
  }

  async updateReplenishmentSettings(patch: { fill_window_days?: number; fill_min_lines?: number; fill_max_inflate?: number; default_coverage_days?: number }) {
    const tenantId = this.tenantCtx.requireTenantId();
    const userId = this.tenantCtx.get()?.userId ?? null;
    return this.tk.run(async (trx) => {
      if (!(await this.personalizationReady(trx))) throw new BadRequestException('Parámetros globales no disponibles aún: falta aplicar la migración 20260728170000 en este entorno.');
      const upd: Record<string, unknown> = { updated_at: trx.fn.now(), updated_by: userId };
      if ('fill_window_days' in patch) upd.fill_window_days = Math.min(730, Math.max(30, Math.round(Number(patch.fill_window_days) || 180)));
      if ('fill_min_lines' in patch) upd.fill_min_lines = Math.min(50, Math.max(1, Math.round(Number(patch.fill_min_lines) || 3)));
      if ('fill_max_inflate' in patch) upd.fill_max_inflate = Math.min(3, Math.max(1, Number(patch.fill_max_inflate) || 1.30));
      if ('default_coverage_days' in patch) upd.default_coverage_days = Math.min(120, Math.max(1, Math.round(Number(patch.default_coverage_days) || 30)));
      await trx('commercial.replenishment_settings')
        .insert({ tenant_id: tenantId, ...upd })
        .onConflict('tenant_id').merge(upd);
      return trx('commercial.replenishment_settings').where({ tenant_id: tenantId }).first();
    });
  }

  /**
   * Pedido CONSOLIDADO al proveedor (todos sus almacenes de COMPRA), con horizonte
   * cadencia+colchón, evaluado contra el mínimo POR PROVEEDOR (total) y — si queda por
   * debajo — SUBIDO al mínimo repartiendo el faltante en los SKUs que más rotan (avg_daily).
   */
  async supplierOrder(supplierId: string) {
    const tenantId = this.tenantCtx.requireTenantId();
    if (!UUID_RX.test(supplierId)) throw new BadRequestException('supplier_id inválido');
    // RA-PRO.28.2 — "Ver pedido" reutiliza EXACTAMENTE el motor de /compras/pedido
    // (purchaseSuggestion): demanda limpia + verificación de unidad SUF/BF + fill rate +
    // costo real de caja. Antes usaba inventory_health.avg_daily_units (unidad contaminada)
    // y factor_sale sin corregir → inflaba granel y no cuadraba con /pedido. Sobre esas líneas
    // (grano RED por producto) se aplica el mínimo de compra del proveedor.
    const sup = await this.tk.run(async (trx) =>
      trx('catalog.suppliers').where({ tenant_id: tenantId, id: supplierId })
        .first('id', 'name', 'cadence_days_override', 'colchon_days', 'min_order_boxes', 'min_order_amount', 'lead_time_days')) as any;
    if (!sup) throw new NotFoundException('Proveedor no encontrado');
    {
      const res = await this.purchaseSuggestion({ supplier_id: supplierId, scope: 'needed', pageSize: 100000, export: true });
      const lines = res.rows.map((r: any) => ({
        warehouse_code: r.warehouse_code, warehouse_id: r.warehouse_id, product_id: r.product_id, sku: r.sku, nombre: r.nombre,
        on_hand: Math.round(Number(r.on_hand_units) || 0), avg_daily: Number(r.sell_daily_cajas) || 0,
        uxc: Number(r.uxc) || 1, unit_cost: Number(r.unit_cost) || 0,
        suggested: Math.round(Number(r.suggested_units) || 0), final: Math.round(Number(r.suggested_units) || 0),
      })).filter((l: any) => l.suggested > 0);

      const minBoxes = sup.min_order_boxes != null ? Number(sup.min_order_boxes) : null;
      const minAmount = sup.min_order_amount != null ? Number(sup.min_order_amount) : null;
      // final está en CAJAS (canónico: suggested = objetivo_cajas − stock_cajas). uxc = piezas/caja
      // sólo para la vista dual. cajas = final; piezas = final × uxc; $ = final × costo_caja.
      const tot = () => ({
        cajas: lines.reduce((s, l) => s + l.final, 0),
        amount: lines.reduce((s, l) => s + l.final * l.unit_cost, 0),
      });
      const before = tot();
      const sumAvg = lines.reduce((s, l) => s + Math.max(l.avg_daily, 0), 0) || lines.length || 1;
      let padded = false;
      if (lines.length && minAmount != null && before.amount < minAmount) {
        const short = minAmount - before.amount;
        for (const l of lines) { const w = (Math.max(l.avg_daily, 0) || 1) / sumAvg; if (l.unit_cost > 0) l.final += Math.max(0, Math.round((short * w) / l.unit_cost)); }
        padded = true;
      } else if (lines.length && minBoxes != null && before.cajas < minBoxes) {
        const short = minBoxes - before.cajas; // faltante en CAJAS → se reparte en cajas (final ya es cajas)
        for (const l of lines) { const w = (Math.max(l.avg_daily, 0) || 1) / sumAvg; l.final += Math.max(0, Math.round(short * w)); }
        padded = true;
      }
      const after = tot();
      return {
        supplier: { id: sup.id, name: sup.name, cadence_days_override: sup.cadence_days_override, colchon_days: sup.colchon_days, min_order_boxes: minBoxes, min_order_amount: minAmount },
        padded,
        totals: { cajas: Math.round(after.cajas * 10) / 10, amount: Math.round(after.amount * 100) / 100, lines: lines.length,
                  suggested_cajas: Math.round(before.cajas * 10) / 10, suggested_amount: Math.round(before.amount * 100) / 100 },
        lines: lines.map((l) => ({ ...l, cajas: l.final, piezas: l.final * l.uxc, line_cost: Math.round(l.final * l.unit_cost * 100) / 100 })),
      };
    }
  }

  /**
   * RA-PRO — Histórico de COMPRAS al proveedor (Orden de entrada X-A-40 / Wincaja) desde
   * analytics.stock_movements, agrupado por día de entrega → tamaño típico de orden (para
   * juzgar si el sugerido es sano y derivar un mínimo). Opcional: acotar a un almacén de
   * COMPRA (para un renglón de traspaso, pásale el hub origen, que es donde se compra).
   */
  async supplierOrderHistory(supplierId: string, warehouseId?: string) {
    const tenantId = this.tenantCtx.requireTenantId();
    if (!UUID_RX.test(supplierId)) throw new BadRequestException('supplier_id inválido');
    if (warehouseId && !UUID_RX.test(warehouseId)) throw new BadRequestException('warehouse_id inválido');
    return this.tk.run(async (trx) => {
      const raw = await trx.raw(`
        WITH ords AS (
          SELECT m.doc_date::date AS d, sum(COALESCE(m.amount, m.qty*m.unit_cost)) AS val,
                 sum(m.qty)::int AS pz, count(DISTINCT m.sku)::int AS skus
            FROM analytics.stock_movements m
            JOIN catalog.products p ON p.tenant_id=m.tenant_id AND p.id=m.product_id AND p.supplier_id=:sid
           WHERE m.tenant_id=:t AND m.movement_kind='entrada'
             AND ((m.genero='X' AND m.doc_type='40') OR m.doc_code='WIN_C')
             ${warehouseId ? 'AND m.warehouse_id=:wid' : ''}
           GROUP BY m.doc_date::date)
        SELECT d, round(val)::float AS amount, pz, skus FROM ords ORDER BY d DESC`,
        warehouseId ? { t: tenantId, sid: supplierId, wid: warehouseId } : { t: tenantId, sid: supplierId });
      const rows = (raw.rows as any[]).map((r) => ({ date: r.d, amount: Number(r.amount) || 0, pz: Number(r.pz) || 0, skus: Number(r.skus) || 0 }));
      const n = rows.length;
      if (!n) return { supplier_id: supplierId, warehouse_id: warehouseId ?? null, n_orders: 0, last: null, median_amount: 0, typical_amount: 0, max_amount: 0, since: null, until: null, recent: [] };
      const vals = rows.map((r) => r.amount).sort((a, b) => a - b);
      const median = vals[Math.floor(vals.length / 2)];
      const big = vals.filter((v) => v >= median);                 // órdenes "reales" (excluye migajas de fill-in)
      const typical = big.length ? Math.round(big.reduce((s, v) => s + v, 0) / big.length) : Math.round(median);
      return {
        supplier_id: supplierId, warehouse_id: warehouseId ?? null, n_orders: n,
        last: rows[0], median_amount: Math.round(median), typical_amount: typical, max_amount: Math.round(vals[vals.length - 1]),
        since: rows[n - 1].date, until: rows[0].date, recent: rows.slice(0, 6),
      };
    });
  }

  // ── `[RA.PM]` La autopsia de la compra: qué pedimos que no rindió ─────────────────────
  /**
   * Pedido de Edgar (2026-10-09): *"ya tenemos las ordenes de compra o las compras desde contpaq o
   * fiscales. hay que comparar eso con pedidos que se hayan quedado en stock o no hayan rendido
   * como se pensaba, para aprender esos pedidos y no volverlos a repetir"*.
   *
   * ⛔ **Lo fiscal no es la espina, y hay que decirlo cada vez.** `fiscal.cfdis` NO tiene
   * renglones (no existe tabla de conceptos; el detalle vive en el XML y trae el código del
   * PROVEEDOR, no nuestro SKU). Sin SKU no hay autopsia por producto. Además sólo el 47.9% de los
   * recibos trae RFC, y la `referencia` tecleada a mano casa con el folio del CFDI el **1.1%** de
   * las veces. La espina es el renglón de la ORDEN DE ENTRADA de Kepler, que sí trae SKU, cantidad
   * y costo. El detalle medido vive en la migración `20261009133029`.
   *
   * ⭐ Lee la matvista porque la consulta en vivo tarda **~5 minutos**: cruza dos vistas derivadas
   * del ODS y las dos se re-derivan. Acá se paga un `SELECT` sobre una tabla con índice.
   */
  async postmortem(q: PostmortemQuery, area: string = AREA): Promise<PostmortemResponse> {
    const tenantId = this.tenantCtx.requireTenantId();
    const whIds = await this.whIds(q, area);
    const page = Math.max(1, Number(q.page) || 1);
    const pageSize = Math.min(500, Math.max(1, Number(q.pageSize) || 50));

    const ORDEN = ['nunca_salio', 'salio_poco', 'parcial', 'rindio', 'sin_resolver'];
    const ETIQUETA: Record<string, string> = {
      nunca_salio: 'Nunca salió',
      salio_poco: 'Salió menos de la mitad',
      parcial: 'Salió, pero no todo',
      rindio: 'Rindió',
      // ⭐ NO es un veredicto de desempeño: es la declaración de que el documento no dice a qué
      // plaza iba la mercancía, así que no se puede juzgar. Repartirlo a ojo sería inventar.
      sin_resolver: 'Sin resolver el destino',
    };

    const filtros: string[] = ['pm.tenant_id = :t'];
    const binds: Record<string, unknown> = { t: tenantId };
    if (whIds?.length) { filtros.push('pm.warehouse_id = ANY(:wh)'); binds['wh'] = whIds; }
    if (q.supplier_id) { filtros.push('pm.supplier_id = :sup'); binds['sup'] = q.supplier_id; }
    if (q.search?.trim()) {
      // [BU.4.2] + código de barras del producto.
      const cb = sqlSkuPorCodigoDeBarrasNombrado('pm.sku', q.search, 'bu4');
      filtros.push(`(pm.sku ILIKE :q OR pm.nombre ILIKE :q OR pm.proveedor ILIKE :q${cb ? ` OR ${cb.sql}` : ''})`); binds['q'] = `%${q.search.trim()}%`;
      if (cb) Object.assign(binds, cb.binds);
    }
    // ⚠️ El default deja fuera los almacenes que NO venden: su "rindió" se mide contra la salida
    // (el traspaso), no contra la venta, y mezclarlos en una sola tabla haría que el CEDIS —por
    // donde entra la mayor parte de la compra— arrastre el veredicto de toda la red.
    if (q.solo_venden !== false) filtros.push('pm.no_vende IS NOT TRUE');
    const where = filtros.join(' AND ');

    const vFiltro = q.veredicto && ORDEN.includes(q.veredicto) ? q.veredicto : null;
    const whereDet = vFiltro ? `${where} AND pm.veredicto = :v` : where;
    const bindsDet = { ...binds, ...(vFiltro ? { v: vFiltro } : {}), lim: pageSize, off: (page - 1) * pageSize };

    return this.tk.run(async (trx) => {
      // Una sola consulta: el resumen por veredicto viaja en una columna, igual que en `sobrante`.
      // Acá no es por velocidad (la MV es rápida) sino porque el total de la tira y el detalle
      // tienen que salir del MISMO filtro, o la tira dice una cosa y la tabla otra.
      const sql = `
        WITH res AS (
          SELECT jsonb_agg(z) AS j FROM (
            SELECT pm.veredicto, count(*) AS pares,
                   round(sum(pm.comprado)::numeric, 2)  AS comprado,
                   round(sum(pm.salido)::numeric, 2)    AS salido,
                   round(sum(pm.valor_hoy)::numeric, 2) AS en_piso
              FROM analytics.mv_purchase_postmortem pm
             WHERE ${where} GROUP BY 1) z
        ), tot AS (
          SELECT round(sum(pm.comprado)::numeric, 2) AS comprado,
                 round(sum(pm.comprado_sin_resolver)::numeric, 2) AS sin_resolver,
                 max(pm.computed_on)::text AS computed_on
            FROM analytics.mv_purchase_postmortem pm WHERE ${where}
        )
        SELECT pm.product_id, pm.sku, pm.nombre, pm.proveedor, pm.supplier_id,
               pm.warehouse_code, pm.warehouse_name, pm.no_vende,
               pm.comprado, pm.comprado_sin_resolver, pm.n_recibos,
               pm.primera_compra::text AS primera_compra, pm.ultima_compra::text AS ultima_compra,
               pm.dias_desde_compra, pm.salido, pm.vendido, pm.traspasado,
               pm.ultima_salida::text AS ultima_salida, pm.valor_hoy, pm.rotacion, pm.veredicto,
               count(*) OVER () AS _total,
               (SELECT j FROM res) AS _res,
               (SELECT to_jsonb(t) FROM tot t) AS _tot
          FROM analytics.mv_purchase_postmortem pm
         WHERE ${whereDet}
         ORDER BY pm.comprado DESC NULLS LAST
         LIMIT :lim OFFSET :off`;

      const raw = (await trx.raw(sql, bindsDet)).rows as (PostmortemRow & {
        _total?: number; _res?: Record<string, unknown>[]; _tot?: Record<string, unknown>;
      })[];

      // Con cero renglones el resumen no viene en ninguna fila: se pide aparte SÓLO entonces.
      // Una tira vacía haría desaparecer el contexto justo cuando el comprador filtró y quiere
      // saber por qué no hay nada.
      let res: Record<string, unknown>[];
      let tot: Record<string, unknown>;
      if (raw.length) {
        res = raw[0]._res ?? [];
        tot = raw[0]._tot ?? {};
      } else {
        const r = (await trx.raw(`
          SELECT (SELECT jsonb_agg(z) FROM (
                    SELECT pm.veredicto, count(*) AS pares,
                           round(sum(pm.comprado)::numeric,2) AS comprado,
                           round(sum(pm.salido)::numeric,2) AS salido,
                           round(sum(pm.valor_hoy)::numeric,2) AS en_piso
                      FROM analytics.mv_purchase_postmortem pm WHERE ${where} GROUP BY 1) z) AS j,
                 (SELECT round(sum(pm.comprado)::numeric,2) FROM analytics.mv_purchase_postmortem pm WHERE ${where}) AS comprado,
                 (SELECT round(sum(pm.comprado_sin_resolver)::numeric,2) FROM analytics.mv_purchase_postmortem pm WHERE ${where}) AS sin_resolver,
                 (SELECT max(pm.computed_on)::text FROM analytics.mv_purchase_postmortem pm WHERE ${where}) AS computed_on`, binds)).rows[0];
        res = (r?.j as Record<string, unknown>[]) ?? [];
        tot = { comprado: r?.comprado, sin_resolver: r?.sin_resolver, computed_on: r?.computed_on };
      }

      const por = new Map(res.map((r) => [String(r['veredicto']), r]));
      const veredictos: PostmortemVeredicto[] = ORDEN.map((k) => {
        const r = por.get(k);
        return {
          veredicto: k, label: ETIQUETA[k],
          pares: Number(r?.['pares'] ?? 0),
          comprado: Number(r?.['comprado'] ?? 0),
          salido: Number(r?.['salido'] ?? 0),
          en_piso: Number(r?.['en_piso'] ?? 0),
        };
      });

      return {
        veredictos,
        total_comprado: Number(tot['comprado'] ?? 0),
        total_nunca_salio: veredictos.find((v) => v.veredicto === 'nunca_salio')?.comprado ?? 0,
        total_sin_resolver: Number(tot['sin_resolver'] ?? 0),
        computed_on: (tot['computed_on'] as string) ?? null,
        ventana_dias: 180,
        rows: raw.map(({ _total, _res, _tot, ...r }) => r) as PostmortemRow[],
        total: Number(raw[0]?._total ?? 0),
        page, pageSize,
      };
    });
  }

  // ── `[RA.SOB]` Sobrante: dónde está parado el inventario, y qué pedimos que se quedó ──
  /**
   * Punto 2 de los tres que pidió Edgar el 2026-10-08: *"necesito analices que productos pedimos
   * y se quedaron en stock"*.
   *
   * Dos preguntas en una respuesta, porque se leen juntas:
   *
   * 1. **Dónde está parado el inventario**, por tramo de cobertura. Medido en prod el 2026-10-09
   *    sobre $62,981,663: hasta 45 d **$11.84 M (18.8%)** · 45-90 $8.93 M (14.2%) · 90-180
   *    $8.55 M (13.6%) · 180-365 $7.09 M (11.3%) · **+1 año $11.86 M (18.8%)** · **sin venta
   *    $14.71 M (23.3%)**. O sea que **$33.65 M (53.4%) pasa los 90 días o no vende nada**.
   *
   * 2. **Qué de eso lo compramos y nunca salió.** Un par (SKU, almacén) con una COMPRA en la
   *    ventana y **ninguna salida posterior a esa compra**: 1,272 pares, **$4,046,958**.
   *
   * ⭐ La cobertura se calcula con la MISMA expresión que el motor ya usa en `inTransitDetail`
   *    (`cover_days`), no con una inventada: si fueran dos fórmulas, esta pantalla y el pedido
   *    dirían cosas distintas del mismo SKU.
   *
   * ⛔ **Qué cuenta como COMPRA.** Sólo `Orden de entrada` / `Compra` / `Compra (pedido)`. NO el
   * traspaso recibido (es mercancía que ya estaba en la red: contarlo diría que "compramos" lo
   * que sólo movimos) ni la entrada por inventario físico (es un ajuste de conteo).
   *
   * ⚠️ **El error que esto evita, y que cometí midiendo:** `stock_movements.qty` es la cantidad
   * **ABSOLUTA**, así que las SALIDAS también la traen positiva. Filtrar por `qty > 0` creyendo
   * que selecciona entradas mete 40,073 *traspasos a sucursal* del lado de las compras. El
   * clasificador correcto es `movement_kind`, no el signo.
   *
   * Un solo barrido de `stock_movements` con dos `FILTER` en vez de dos CTEs: **328 ms** contra
   * los 603 de la versión con dos barridos (medido en prod, idénticos los dos resultados).
   */
  async sobrante(q: SobranteQuery, area: string = AREA): Promise<SobranteResponse> {
    const tenantId = this.tenantCtx.requireTenantId();
    const whIds = await this.whIds(q, area);
    const page = Math.max(1, Number(q.page) || 1);
    const pageSize = Math.min(500, Math.max(1, Number(q.pageSize) || 50));
    // Ventana de la compra. 90 días por default: menos deja fuera al proveedor de cadencia larga
    // y haría parecer "nunca comprado" lo que se compra cada trimestre.
    const vent = Math.min(365, Math.max(7, Number(q.ventana_dias) || 90));

    const DBF = 'NULLIF(COALESCE(rp.display_bf, rp.bf, 1), 0)';
    const COV = `rp.stock_pz / ${DBF} * COALESCE(rp.suf,1) * COALESCE(rp.bf,1) / NULLIF(rp.daily_pieces, 0)`;
    // [PQ.164] con impuestos (la ficha de Kepler unida abajo como sik/si0)
    const VAL = `rp.stock_pz / ${DBF} * COALESCE(rp.caja_cost, 0) * ${FACTOR_IMP('si')}`;
    // SIN ACENTOS GRAVES EN LOS COMENTARIOS DE ABAJO: van dentro de template literals de JS.
    const ESCOMPRA = `sm.movement_kind = 'entrada' AND sm.movement_label IN ('Orden de entrada','Compra','Compra (pedido)')`;
    // ⛔ `no_vende` ANTES que `sin_venta`, y sale del DATO (`warehouses.sells_to_public`), no de
    // una lista de codigos. Medido el 2026-10-09: el CEDIS tiene 259 pares con existencia y los
    // 259 caen en "sin venta" por $10,565,227 -- el 72% de todo ese tramo. Y no es inventario
    // muerto: el CEDIS no vende, distribuye. Mezclarlos publicaba $14.7 M de "sin venta" cuando
    // en los almacenes que SI venden son $4.1 M. Es el mismo error de siempre con otra cara:
    // medir algo con una vara que no le aplica y presentar el resultado como un hallazgo.
    const TRAMO = (c: string, h: string) => `CASE
            WHEN ${c} IS NULL AND ${h} THEN 'no_vende'
            WHEN ${c} IS NULL THEN 'sin_venta'
            WHEN ${c} <= 45 THEN 'hasta_45' WHEN ${c} <= 90 THEN 'd45_90'
            WHEN ${c} <= 180 THEN 'd90_180' WHEN ${c} <= 365 THEN 'd180_365'
            ELSE 'mas_1_anio' END`;

    const filtros: string[] = ['rp.tenant_id = :t', 'rp.stock_pz > 0'];
    const binds: Record<string, unknown> = { t: tenantId, vent };
    if (whIds?.length) { filtros.push('rp.warehouse_id = ANY(:wh)'); binds['wh'] = whIds; }
    if (q.supplier_id) { filtros.push('pr.supplier_id = :sup'); binds['sup'] = q.supplier_id; }
    if (q.search?.trim()) {
      // [BU.4.2] + código de barras del producto.
      const cb = sqlSkuPorCodigoDeBarrasNombrado('pr.sku', q.search, 'bu4');
      filtros.push(`(pr.sku ILIKE :q OR pr.nombre ILIKE :q${cb ? ` OR ${cb.sql}` : ''})`); binds['q'] = `%${q.search.trim()}%`;
      if (cb) Object.assign(binds, cb.binds);
    }
    const where = filtros.join(' AND ');

    // El CTE compartido por el resumen y el detalle. Que los dos salgan de la MISMA definicion es
    // lo que impide que el total diga una cosa y la lista otra.
    const CTE = `
      WITH plan AS (
        SELECT rp.product_id, rp.warehouse_id,
               rp.stock_pz / ${DBF} AS cajas, ${VAL} AS valor,
               CASE WHEN COALESCE(rp.daily_pieces,0) > 0 THEN ${COV} END AS cover,
               (wh.sells_to_public IS FALSE) AS no_vende
          FROM analytics.replenishment_plan rp
          JOIN catalog.products pr ON pr.tenant_id = rp.tenant_id AND pr.id = rp.product_id
          JOIN commercial.warehouses wh ON wh.tenant_id = rp.tenant_id AND wh.id = rp.warehouse_id${JOIN_IMP('rp.warehouse_id', 'rp.sku', 'si')}
         WHERE ${where}
      ), mov AS (
        SELECT sm.product_id, sm.warehouse_id,
               max(sm.doc_date) FILTER (WHERE ${ESCOMPRA})                 AS ult_compra,
               max(sm.doc_date) FILTER (WHERE sm.movement_kind = 'salida') AS ult_salida
          FROM analytics.stock_movements sm
         WHERE sm.tenant_id = :t AND sm.doc_date >= CURRENT_DATE - (:vent)::int
           AND (sm.movement_kind = 'salida' OR (${ESCOMPRA}))
         GROUP BY 1,2
      ), q AS MATERIALIZED (
        -- MATERIALIZED a proposito: este CTE lo leen TRES consumidores en la misma consulta (el
        -- agregado por tramo, el conteo de la paginacion y los renglones). Sin el, Postgres lo
        -- puede inlinear y volver a barrer 90 dias de movimientos una vez por consumidor.
        SELECT p.*, m.ult_compra, m.ult_salida,
               (m.ult_compra IS NOT NULL AND (m.ult_salida IS NULL OR m.ult_salida < m.ult_compra)) AS quedado
          FROM plan p
          LEFT JOIN mov m ON m.product_id = p.product_id AND m.warehouse_id = p.warehouse_id
      )`;

    const ORDEN = ['hasta_45', 'd45_90', 'd90_180', 'd180_365', 'mas_1_anio', 'sin_venta', 'no_vende'];

    return this.tk.run(async (trx) => {
      const ETIQUETA: Record<string, string> = {
        hasta_45: 'Hasta 45 días', d45_90: '45 a 90 días', d90_180: '90 a 180 días',
        d180_365: '180 días a 1 año', mas_1_anio: 'Más de 1 año', sin_venta: 'Sin venta',
        // ⭐ NO es un tramo de cobertura: es la DECLARACIÓN de que acá no se puede medir con esta
        // vara. El CEDIS no vende, distribuye — su demanda es la de la red (DRP, RA-PRO.6).
        no_vende: 'Almacén que no vende (sin medir)',
      };
      // ⚠️ El WHERE del detalle se arma DOS veces, una por cada alias, en vez de parchar la
      // cadena con un replace: `cover` aparece dentro de `TRAMO(...)` y un `.replace()` lo
      // tocaba ahí también. Un filtro que se construye a fuerza de buscar y reemplazar texto SQL
      // es un bug esperando el primer nombre de columna que se parezca a otro.
      const soloQuedado = q.solo_quedado !== false;
      const tramoFiltro = q.tramo && ORDEN.includes(q.tramo) ? q.tramo : null;
      const condDe = (p: string) => {
        const c: string[] = [];
        if (soloQuedado) c.push(`${p}quedado`);
        if (tramoFiltro) c.push(`${TRAMO(`${p}cover`, `${p}no_vende`)} = :tr`);
        return c.length ? `WHERE ${c.join(' AND ')}` : '';
      };
      const whereDet = condDe('q.');      // el detalle lo joinea como `q`
      const bindsDet = { ...binds, ...(tramoFiltro ? { tr: tramoFiltro } : {}), lim: pageSize, off: (page - 1) * pageSize };

      // ⭐⭐ UNA sola consulta para el resumen, el conteo y el detalle.
      //
      // No es elegancia: es el piso de 500 ms. El CTE `mov` barre 90 días de movimientos, y en
      // tres consultas separadas ese barrido se pagaba TRES veces (~400 ms cada una = 1.2 s
      // medidos contra prod). Con `MATERIALIZED` el CTE se calcula una vez y lo leen los tres
      // consumidores: el agregado por tramo, el `count(*) OVER ()` de la paginación y los
      // renglones. Medido después: ~430 ms.
      //
      // ⭐ Y de paso resuelve lo que importa más que la velocidad: el total de la tira y el
      // detalle salen del MISMO cálculo, así que no pueden decir cosas distintas del mismo SKU.
      const sql = `${CTE}, resumen AS (
          SELECT jsonb_agg(z) AS j FROM (
            SELECT ${TRAMO('cover', 'no_vende')} AS tramo,
                   count(*) AS pares, count(DISTINCT product_id) AS skus,
                   round(sum(valor)::numeric, 2) AS valor,
                   count(*) FILTER (WHERE quedado) AS quedado,
                   round(sum(valor) FILTER (WHERE quedado)::numeric, 2) AS quedado_valor
              FROM q GROUP BY 1) z
        )
        SELECT pr.sku, pr.nombre, pr.id AS product_id, sup.name AS proveedor,
               w.code AS warehouse_code, w.name AS warehouse_name,
               round(q.cajas::numeric, 1) AS cajas, round(q.valor::numeric, 2) AS valor,
               round(q.cover::numeric, 0) AS cover_days,
               ${TRAMO('q.cover', 'q.no_vende')} AS tramo,
               to_char(q.ult_compra, 'YYYY-MM-DD') AS ult_compra,
               to_char(q.ult_salida, 'YYYY-MM-DD') AS ult_salida,
               (CURRENT_DATE - q.ult_compra) AS dias_desde_compra,
               q.quedado,
               count(*) OVER () AS _total,
               (SELECT j FROM resumen) AS _resumen
          FROM q
          JOIN catalog.products pr ON pr.tenant_id = :t AND pr.id = q.product_id
          JOIN commercial.warehouses w ON w.tenant_id = :t AND w.id = q.warehouse_id
          LEFT JOIN catalog.suppliers sup ON sup.tenant_id = :t AND sup.id = pr.supplier_id
         ${whereDet}
         ORDER BY q.valor DESC NULLS LAST
         LIMIT :lim OFFSET :off`;

      const raw = (await trx.raw(sql, bindsDet)).rows as (SobranteRow & { _total?: number; _resumen?: unknown })[];

      // ⛔ Con CERO renglones (filtro que no casa nada) la consulta no devuelve filas, así que el
      // resumen viene en NINGUNA. Se pide aparte SÓLO en ese caso: es el único donde la segunda
      // consulta no cuesta nada, porque no hay detalle que traer. Un `tramos: []` haría que la
      // tira de arriba desapareciera justo cuando el comprador filtró y quiere saber por qué no
      // hay nada — que es el momento en que más la necesita.
      let res: Record<string, unknown>[];
      if (raw.length) {
        res = (raw[0]._resumen as Record<string, unknown>[]) ?? [];
      } else {
        res = ((await trx.raw(`${CTE}
          SELECT ${TRAMO('cover', 'no_vende')} AS tramo,
                 count(*) AS pares, count(DISTINCT product_id) AS skus,
                 round(sum(valor)::numeric, 2) AS valor,
                 count(*) FILTER (WHERE quedado) AS quedado,
                 round(sum(valor) FILTER (WHERE quedado)::numeric, 2) AS quedado_valor
            FROM q GROUP BY 1`, binds)).rows) as Record<string, unknown>[];
      }

      const porTramo = new Map(res.map((r) => [String(r['tramo']), r]));
      const tramos: SobranteTramo[] = ORDEN.map((k) => {
        const r = porTramo.get(k);
        return {
          tramo: k, label: ETIQUETA[k],
          pares: Number(r?.['pares'] ?? 0), skus: Number(r?.['skus'] ?? 0),
          valor: Number(r?.['valor'] ?? 0),
          quedado: Number(r?.['quedado'] ?? 0), quedado_valor: Number(r?.['quedado_valor'] ?? 0),
        };
      });

      const tot = Number(raw[0]?._total ?? 0);
      const rows = raw.map(({ _total, _resumen, ...r }) => r) as SobranteRow[];

      return {
        tramos,
        total_valor: tramos.reduce((s, t) => s + t.valor, 0),
        total_quedado: tramos.reduce((s, t) => s + t.quedado, 0),
        total_quedado_valor: tramos.reduce((s, t) => s + t.quedado_valor, 0),
        ventana_dias: vent,
        rows, total: tot, page, pageSize,
      };
    });
  }
}
