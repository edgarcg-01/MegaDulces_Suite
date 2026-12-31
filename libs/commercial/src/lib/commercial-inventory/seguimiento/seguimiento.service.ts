/**
 * `[ICR.SEG.3]` **La API del seguimiento después del inventario** (C2).
 *
 * Dos puertas sobre la misma lista (`commercial.inventory_count_followups` y sus recuentos):
 *  · **Prevención** (`COMMERCIAL_PREVENTION_VER` para ver, `..._GESTIONAR` para actuar): la bandeja de listas, la tabla
 *    de una lista ordenada por el valor de la diferencia, la ficha de un producto, sembrar la lista de un folio que
 *    cerró antes de que existiera (La Piedad Abastos) y designar a las 1 o 2 personas de la sucursal.
 *  · **La sucursal** (la persona designada; la llave es la designación, como en el 13+13): sus tareas, a ciegas, y la
 *    captura del recuento.
 *
 * ⛔⛔ **Toda unidad, caja y existencia sale del ODS** (Edgar, 2026-12-10: «toda unidad o caja, toda información debe
 * salir del ODS; nuestra fuente debe ser una tabla o columna ya usada y verificada»):
 *  · las unidades y su factor, de la ficha de Kepler de la sucursal del folio (`analytics.v_kepler_unit_ladder`, sobre
 *    `kepler_ods.kdii`) con el testigo de costo (`factorDeLaEscalera`, la misma regla del teléfono y del conteo), sin
 *    presentaciones ni códigos de barras, que no son del ODS. Una unidad sin factor verificado no se captura;
 *  · lo que Kepler tenía al recontar, del libro (`analytics.v_inventory_count_book`, sobre `kepler_ods.kdil`), la
 *    misma vista con la que el ajuste lee el libro.
 *
 * La regla de lectura (rectificación, veredicto, hallazgo) es pura y vive en `seguimiento.ts`.
 *
 * `[ICR.SEG.5]` **Rectificar** (C2b, Edgar 2026-12-10: «producto por producto»): Prevención manda a Kepler, uno por uno,
 * lo que no cuadra. La rectificación se suma al lote abierto del seguimiento (`AjusteKeplerService`, el mismo que lleva
 * los lotes del cierre) y el recuento guarda quién, cuándo y en qué lote. Deshacer vale mientras el lote no sale.
 */
import { BadRequestException, ConflictException, ForbiddenException, Injectable, Logger, NotFoundException, Optional } from '@nestjs/common';
import type { Knex } from 'knex';
import { esLoQueTrae, quienTraeAQuien, rotuloDeKepler, unidadDeMedida, UNIDADES_QUE_SE_OFRECEN } from '@megadulces/contracts';
import { TenantContextService, TenantKnexService, todayMx } from '@megadulces/platform-core';
import { unidadesDelProducto, type UnidadDelTelefono } from '../catalogo-del-telefono';
import {
  CADUCA_LA_TOMA_EN_MINUTOS,
  CADUCA_LO_EMPEZADO_EN_MINUTOS,
  LISTA_BUSCAR,
  LISTA_PARADA,
  LISTA_SUSTITUIDA,
  LISTAS_SEGUIMIENTO,
  NEGATIVOS_CADA_MIN,
  diasVencida,
  leerRecuento,
  negativosApagados,
  prioridad,
  pulsoDeLaLista,
  sePuedeTomar,
  type Hallazgo,
  type PulsoDeLaLista,
  type Veredicto,
} from './seguimiento';
import { candado13 } from '../trece-mas-trece/reconciliador';
import { InventoryMonitorGateway } from '../inventory-monitor.gateway';
import { AjusteKeplerService } from '../ajuste-kepler/ajuste-kepler.service';
import { anteLaRectificacion } from '../ajuste-kepler/prevencion-del-ajuste';
import {
  agregarNegativos, desdeCuandoHayNegativosNuevos, designarPersonas, elAjusteYaEstaEnKepler, ErrorDelSeguimiento, leerNegativosPorContar, sembrarSeguimiento, terminarSiToca as terminarLaListaSiToca,
  type Designacion, type NegativoPorContar, type Siembra,
} from './seguimiento.db';
import {
  capturaEnBase, conLaEquivalencia, leerCaptura, leerOtrasUbicaciones, mensajeSinEquivalencia, mismaCaptura, SIN_EQUIVALENCIA_TODAVIA, sumaDeLasPartes,
  type CapturaEnBase, type ParteContada, type ParteGuardada,
} from './captura';
import { armarRecorrido, indexarMapa, ordenDeAtencion, paradasDeLaTarea, paradasQueFaltan, rutaConElApartado, type UbicacionDelMapa } from './recorrido';

const SEG = 'commercial.inventory_count_followups';
const RECUENTOS = 'commercial.inventory_count_recounts';
const VISTA = 'commercial.v_inventory_count_followup';
/** `[ICR.SEG.22]` La fila `r` es de quien la pide: libre, suya, o apartada por otra persona y ya caducada. Un parámetro: su uid. */
const LIBRE_O_MIA = `(r.taken_by IS NULL OR r.taken_by = ?::uuid OR r.taken_at IS NULL OR r.taken_at < clock_timestamp() - make_interval(mins => CASE WHEN EXISTS (SELECT 1 FROM ${RECUENTOS} h WHERE h.parent_id = r.id AND h.list = '${LISTA_PARADA}') THEN ${CADUCA_LO_EMPEZADO_EN_MINUTOS} ELSE ${CADUCA_LA_TOMA_EN_MINUTOS} END))`;
const LIBRO = 'analytics.v_inventory_count_book';
/**
 * `[ICR.SEG.23]` **Lo que el teléfono usa de cada producto, sin pasar por la vista de Prevención.**
 *
 * La vista recalcula la clasificación ABC de todas las sucursales en cada lectura. Medido en prod el 2026-12-28 con los
 * 241 productos de 8 Esquinas: 780 ms contra 4 ms, y las dos dan lo mismo en los 241. Guardar un conteo la leía cuatro
 * veces y la gente esperaba 9.6 s por el siguiente. ⛔ Repite tres columnas de la vista (los lugares y el valor de la
 * diferencia, que ordena): `lectura-del-telefono.it.spec` compara las dos y se pone roja si una cambia sola.
 *
 * `filtro` es una condición sobre `r` (la tarea) y `c` (el folio).
 */
const datosDelTelefono = (filtro: string) => `
  WITH tarea AS (
    SELECT r.id, r.tenant_id, r.count_id, r.list, c.folio, c.warehouse_id, i.id AS item_id, i.product_id, i.close_class, i.close_counted_qty,
           i.adjustment_action, i.final_qty, i.count_1, i.expected_qty, i.unit_cost
      FROM ${RECUENTOS} r
      JOIN commercial.inventory_counts c ON c.id = r.count_id
      JOIN commercial.inventory_count_items i ON i.id = r.item_id AND i.count_id = r.count_id AND i.close_class IS NOT NULL
     WHERE r.list IN ('${LISTAS_SEGUIMIENTO.join("', '")}') AND ${filtro}
  ), capturas AS (
    SELECT s.count_id, s.item_id, array_agg(DISTINCT b.code::text ORDER BY b.code::text) AS counted_bins
      FROM commercial.inventory_count_scan_log s
      JOIN tarea t ON t.count_id = s.count_id AND t.item_id = s.item_id
      LEFT JOIN commercial.warehouse_bins b ON b.id = s.bin_id AND b.tenant_id = s.tenant_id
     WHERE s.capture_kind = 'add' AND s.quantity > 0
       AND NOT EXISTS (SELECT 1 FROM commercial.inventory_count_scan_log x
                        WHERE x.tenant_id = s.tenant_id AND x.count_id = s.count_id AND x.capture_kind = 'undo' AND x.undoes_scan_uuid = s.scan_uuid)
     GROUP BY s.count_id, s.item_id
  ), mapa AS (
    SELECT l.warehouse_id, l.product_id, array_agg(DISTINCT l.bin_code::text ORDER BY l.bin_code::text) AS map_bins
      FROM commercial.v_product_bin_location l
     WHERE (l.warehouse_id, l.product_id) IN (SELECT warehouse_id, product_id FROM tarea)
     GROUP BY l.warehouse_id, l.product_id
  )
  SELECT t.id::text AS task_id, t.count_id::text AS count_id, t.folio, t.warehouse_id::text AS warehouse_id, t.list, t.item_id::text AS item_id,
         p.sku::text AS sku, coalesce(p.description, p.nombre::text) AS product_name, m.map_bins, k.counted_bins,
         (CASE WHEN t.close_class::text IN ('U', 'N') THEN NULL
               ELSE round(abs(CASE WHEN t.close_counted_qty IS NOT NULL THEN t.close_counted_qty
                                   WHEN t.close_class::text IN ('D', 'DV') THEN 0::numeric
                                   WHEN t.adjustment_action = 'ajusta' THEN t.final_qty
                                   ELSE t.count_1 END - coalesce(t.expected_qty, 0::numeric)) * t.unit_cost, 2) END)::float8 AS variance_value
    FROM tarea t
    LEFT JOIN catalog.products p ON p.id = t.product_id AND p.tenant_id = t.tenant_id
    LEFT JOIN capturas k ON k.count_id = t.count_id AND k.item_id = t.item_id
    LEFT JOIN mapa m ON m.warehouse_id = t.warehouse_id AND m.product_id = t.product_id`;
const ESCALERA = 'analytics.v_kepler_unit_ladder';
const LOTES = 'commercial.inventory_adjustment_batches';
const VIVAS = ['pendiente', 'tomada'];
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const num = (v: unknown): number | null => (v === null || v === undefined || v === '' ? null : Number.isFinite(Number(v)) ? Number(v) : null);
const iso = (v: unknown): string | null => (v === null || v === undefined ? null : new Date(v as string).toISOString());
const redondear = (n: number): number => Math.round(n * 1000) / 1000;
const conflicto = (code: string, message: string) => new ConflictException({ statusCode: 409, error: 'Conflict', code, message });

export interface Persona { user_id: string; name: string | null }

/** Una unidad en que se puede capturar: su factor a la unidad base de Kepler, verificado en el ODS. */
export interface FollowUpUnit { unit: string; factor: number; native: boolean }

export interface FollowUpListSummary {
  followup_id: string;
  count_id: string;
  folio: string;
  warehouse_id: string;
  warehouse: string | null;
  status: 'abierta' | 'terminada';
  close_reason: string | null;
  due_at: string;
  expired: boolean;
  assignees: Persona[];
  products: { search: number; recount: number };
  tasks: { pending: number; taken: number; done: number; cancelled: number };
  /** De lo hecho: cuántos cuadran con Kepler al recontar, cuántos no y en cuántos no se pudo leer Kepler. */
  done: { matches: number; mismatches: number; not_measured: number };
  /**
   * **Quién responde por esta lista** (DS22, Edgar 2026-12-27): el encargado activo de esa sucursal.
   * Se deriva de `identity.users`, no se guarda: si cambia el encargado, cambia el responsable.
   * Vacío cuando la sucursal no tiene encargado anotado — se declara, no se inventa.
   */
  owners: Persona[];
  /** Tareas con captura real. Es la señal de que alguien entró a trabajar; designar no cuenta. */
  captured: number;
  /** `vencida_sin_empezar` es el caso de La Piedad: se venció y nadie contó un solo producto. */
  pulse: PulsoDeLaLista;
  /** Días cumplidos desde que venció. `null` si todavía no vence: nunca se pinta como cero. */
  days_overdue: number | null;
}

export interface FollowUpInbox {
  lists: FollowUpListSummary[];
  /** Folios del 13+13 cerrados con su clase de cierre y sin lista: Prevención puede sembrarlos. */
  unseeded: { count_id: string; folio: string; warehouse: string | null; reconciled_at: string | null; is_test: boolean }[];
}

export interface FollowUpRecount {
  /** En la unidad base de Kepler. */
  quantity: number;
  /** Lo que tecleó la persona, en su unidad. */
  typed_quantity: number | null;
  unit: string | null;
  unit_factor: number | null;
  unit_factor_source: string | null;
  found_bin: string | null;
  counted_by: Persona;
  counted_at: string | null;
  /** Lo que Kepler tenía al capturar, en la unidad base. `null` = no se pudo leer. */
  kepler_at_recount: number | null;
  kepler_read_at: string | null;
}

/**
 * `[ICR.SEG.32]` Una unidad que la sucursal encontró y la ficha de Kepler no tiene (DS27). La pregunta siempre es cuántas chicas trae la
 * grande: «¿Cuántas `held_unit` trae una `holder_unit`?».
 */
export interface FollowUpUnitDoubt {
  unit: string;
  holder_unit: string;
  held_unit: string;
  /** Lo que dijo la sucursal, sin repetir; vacío = nadie supo. */
  said: number[];
}

/** Lo contado en un lugar de un producto que espera una equivalencia. `factor` nulo = esa unidad es la que falta. */
export interface FollowUpPlaceCount {
  bin_code: string | null;
  parts: { unit: string; quantity: number; factor: number | null }[];
  counted_by: Persona;
  counted_at: string | null;
}

export interface FollowUpRow {
  task_id: string;
  item_id: string;
  product_id: string | null;
  sku: string | null;
  name: string | null;
  abc_class: string | null;
  kind: 'buscar' | 'recontar';
  close_class: string | null;
  follow_up_group: string;
  /** La unidad base de la ficha de Kepler de la sucursal (la del teórico); `null` si la sucursal no tiene ficha. */
  unit_base: string | null;
  /** Las unidades de la ficha con factor verificado (ODS): de ahí sale la «UxC». */
  units: FollowUpUnit[];
  /** Kepler al corte (el teórico), en la unidad base. */
  expected_qty: number | null;
  /** Lo que contó el inventario, en la unidad base. */
  counted_qty: number | null;
  counted_source: string | null;
  variance_qty: number | null;
  /** Costo unitario sin IVA congelado al cierre. */
  unit_cost: number | null;
  /** Valor de la diferencia del inventario, sin IVA. `null` = no se pudo medir (entra primero). */
  variance_value: number | null;
  /**
   * La existencia que el inventario dio por buena al cerrar, en la unidad base de la ficha.
   * Sale de la MISMA expresión que `variance_value`, para que las dos columnas no se separen.
   * `null` = el producto se cerró sin contarse (`U`/`N`): no es cero, es que no se midió.
   */
  final_qty: number | null;
  status: string;
  owner: Persona | null;
  map_bins: string[];
  counted_bins: string[];
  recount: FollowUpRecount | null;
  /** `[ICR.SEG.32]` Lo que Prevención tiene que confirmar antes de que el conteo valga. Vacío = nada. */
  unit_doubts: FollowUpUnitDoubt[];
  /** Con una duda de unidad, lo contado en cada lugar tal como lo encontraron; si no, vacío. */
  place_counts: FollowUpPlaceCount[];
  verdict: Veredicto | null;
  /** Recuento menos Kepler al recontar, en la unidad base: lo que se escribiría en Kepler. */
  rectification: number | null;
  /** La rectificación a costo, sin IVA. `null` si no hay costo o no hay rectificación. */
  rectification_value: number | null;
  finding: Hallazgo | null;
  cancel_reason: string | null;
  /** `[ICR.SEG.5]` Si Prevención ya la mandó a Kepler: quién, cuándo, en qué documento y en qué estado está el lote. */
  rectified: FollowUpRectified | null;
}

export interface FollowUpRectified {
  at: string;
  by: Persona;
  batch_id: string;
  /** `N-A-30` entrada (sobraba) o `N-D-30` salida (faltaba). */
  document: string;
  /** `generado` = espera a que Sistemas lo escriba (se puede deshacer); después, ya salió a Kepler. */
  batch_status: string;
  kepler_folio: string | null;
}

export interface FollowUpRectification {
  task_id: string;
  status: 'rectificada' | 'sin_rectificar';
  /** Doble clic: ya estaba así, no se repitió nada. */
  repeated: boolean;
  batch_id: string | null;
  document: string | null;
  rectification: number | null;
  /** Al deshacer: el lote se quedó sin renglones y se borró (nunca salió). */
  batch_deleted?: boolean;
}

export interface RemoveFollowUpTaskDto { reason?: string }

export interface FollowUpRemoval {
  task_id: string;
  status: 'cancelada';
  /** Doble clic: ya estaba fuera, no se repitió nada (ni se cambió el motivo). */
  repeated: boolean;
  /** Era lo último que faltaba: la lista terminó. */
  list_closed: boolean;
}

export interface RecountAgainDto { reason?: string }

/** `holds` contesta «¿Cuántas piezas trae el paquete?» para esa unidad (`FollowUpUnitDoubt`). */
export interface ConfirmUnitDto { unit?: string; holds?: number }

export interface FollowUpUnitConfirmation {
  task_id: string;
  /** `hecha` = ya no falta nada y el conteo vale; si no, falta otra unidad u otro lugar. */
  status: string;
  /** La suma en la unidad base, cuando quedó `hecha`. */
  quantity: number | null;
  /** Las unidades que todavía esperan. */
  pending_units: string[];
  /** Doble clic: ya estaba confirmada con esa misma respuesta. */
  repeated: boolean;
  list_closed: boolean;
}

export interface FollowUpRecountAgain {
  /** La tarea nueva, la que hay que contar. */
  task_id: string;
  status: string;
  /** La tarea que se dejó de tomar en cuenta: conserva lo que se había contado. */
  replaced_task_id: string;
  /** Doble clic: ya se había pedido, no se repitió nada (ni se cambió el motivo). */
  repeated: boolean;
}

/** `since`: con salida en Kepler desde ese día (`YYYY-MM-DD`). Sin él, desde el día del corte del inventario. */
export interface SendNegativesDto { since?: string }

/** Los productos en negativo en Kepler que se mandarían a contar: lo que se confirma antes de mandarlos. */
export interface FollowUpNegatives {
  since: string;
  /** Los que se mandan. */
  total: number;
  /** Sin ficha de Kepler en la sucursal: no se pueden contar en ninguna unidad, y no se mandan. */
  without_unit: number;
  /** La lista ya había terminado: al mandarlos se vuelve a abrir. */
  list_closed: boolean;
}

export interface FollowUpNegativesSent {
  /** Cero si ya estaban todos en la lista: repetirlo no duplica ni reabre nada. */
  sent: number;
  without_unit: number;
  reopened: boolean;
  due_at: string;
}

export interface FollowUpList {
  list: FollowUpListSummary;
  rows: FollowUpRow[];
  /** `[ICR.SEG.27]` ¿Se leyeron fichas de Kepler de la sucursal? Si no, un `unit_base` nulo no dice que falte la ficha. */
  kepler_items_read: boolean;
}

export interface FollowUpItem {
  row: FollowUpRow;
  counted_by: Persona[];
  excluded: Persona[];
  /** La bitácora de la tarea: quién la sembró, movió o contó, renglón por renglón. */
  history: string[];
}

/** Una tarea de la sucursal: a ciegas, sin el teórico ni lo que contó el inventario. */
export interface MyFollowUpTask {
  task_id: string;
  count_id: string;
  folio: string;
  warehouse: string | null;
  kind: 'buscar' | 'recontar';
  sku: string | null;
  name: string | null;
  /** Dónde dice el mapa que está (no es una cantidad). */
  map_bins: string[];
  /** `[ICR.SEG.19]` Dónde el inventario SÍ lo encontró. Respaldo cuando el mapa no tiene lugar para el producto. */
  counted_bins?: string[];
  unit_base: string | null;
  units: FollowUpUnit[];
  due_at: string;
}

export interface CountFollowUpTaskDto {
  /** Cuántas encontraste, en `unit` (0 si no apareció). */
  quantity?: number;
  /** La unidad en que contaste; sin ella, la unidad base de Kepler. Sólo las de la ficha con factor verificado. */
  unit?: string;
  /** El código de la ubicación donde lo encontraste (opcional). */
  bin_code?: string;
  /**
   * `[ICR.SEG.13]` Varias unidades en una captura («1 caja + 2 paquetes»): cada parte con su unidad y su cantidad (mayor
   * que cero). Con `parts`, `quantity` y `unit` no se leen; se guarda la suma en la unidad base.
   */
  parts?: { unit: string; quantity: number }[];
}

export interface CountedFollowUpTask {
  done: { task_id: string; quantity: number; unit: string; unit_factor: number; repeated: boolean };
  list: { status: 'abierta' | 'terminada'; close_reason: string | null };
  next: MyFollowUpTask | null;
}

/** `[ICR.SEG.14]` Una parada del recorrido: una ubicación (o «Lo que no tiene lugar», `null`) y los productos a contar ahí. */
export interface FollowUpRouteStop { bin_code: string | null; task_ids: string[] }

/** Un paso del recorrido: un pasillo de una zona (`T` tienda, `B` bodega), o `SIN-LUGAR` al final. */
export interface FollowUpRouteStep { key: string; zone: string | null; aisle: string | null; stops: FollowUpRouteStop[] }

/** Lo ya contado en un lugar, en la unidad base de Kepler. */
export interface FollowUpCountedStop {
  task_id: string;
  bin_code: string | null;
  /** `null` = se contó en una unidad que Kepler no conoce y Prevención todavía no confirma cuánto trae. */
  quantity: number | null;
  unit: string;
  unit_factor_source: string | null;
  counted_by: string;
}

/** Mi recorrido: mis tareas, los pasos en orden (DS14) y lo ya contado por lugar. */
export interface MyFollowUpRoute { tasks: MyFollowUpTask[]; steps: FollowUpRouteStep[]; counted: FollowUpCountedStop[] }

export interface CountFollowUpStopDto {
  /** La ubicación de la parada; `null` = «Lo que no tiene lugar» (sólo para un producto sin ubicación en el mapa). */
  bin_code?: string | null;
  quantity?: number;
  /** Cualquiera de las que se ofrecen (`UNIDADES_QUE_SE_OFRECEN`), esté o no en la ficha de Kepler. */
  unit?: string;
  /** `[ICR.SEG.32]` Si la unidad no está en la ficha, cuántas trae según la persona; sin él, no supo. */
  holds?: number | null;
  parts?: { unit: string; quantity: number; holds?: number | null }[];
  /**
   * `[ICR.SEG.31]` Las otras ubicaciones donde la persona encontró el mismo producto («me manda a tienda y también hay en
   * bodega»), cada una con lo que hay ahí. Se guardan con ésta o no se guarda ninguna.
   */
  also?: { bin_code?: string; quantity?: number; unit?: string; holds?: number | null; parts?: { unit: string; quantity: number; holds?: number | null }[] }[];
}

/** `[ICR.SEG.31]` Una ubicación de la sucursal: `zone` = `T` tienda, `B` bodega. */
export interface FollowUpPlace { code: string; zone: string | null; aisle: string | null }

export interface CountedFollowUpStop {
  /** `quantity` y `unit_factor` nulos = guardado como se encontró; falta que Prevención confirme cuánto trae la unidad. */
  stop: { task_id: string; bin_code: string | null; quantity: number | null; unit: string; unit_factor: number | null; repeated: boolean };
  /** La tarea: `hecha` con la suma cuando ya se contaron todas sus ubicaciones; si no, las que faltan. */
  task: { status: string; quantity: number | null; pending_stops: (string | null)[] };
  list: { status: 'abierta' | 'terminada'; close_reason: string | null };
  route: MyFollowUpRoute;
}

export interface AssignFollowUpDto { user_ids?: string[]; reason?: string }

/**
 * `[ICR.SEG.4]` Una persona que Prevención puede designar. Todas las internas activas, en este orden: las ya designadas,
 * las de la sucursal del folio y las del equipo del inventario; las demás, por nombre (se busca).
 */
export interface FollowUpCandidate {
  user_id: string;
  name: string | null;
  assigned: boolean;
  /** Su almacén es el del folio. */
  same_branch: boolean;
  /** Estuvo asignada al folio del inventario. */
  in_count: boolean;
  /** De las tareas vivas de la lista, cuántas no puede recontar porque las contó en el inventario. */
  excluded_tasks: number;
}

interface TareaParaContar {
  id: string; count_id: string; product_id: string | null; status: string; taken_by: string | null; recounted_by: string | null;
  quantity: string | null; qty_unit: string | null; qty_factor: string | null; warehouse_id: string; sku: string | null;
}

/**
 * La línea que deja cada captura en la nota de la tarea: «2026-12-18 contó 1 CJA + 2 PAQ (352 PZA) en TA033, por <uid>».
 * ⛔ Prevención la lee con `lineaDeHistoria` (el teléfono y la bandeja): cambiar su forma la deja sin leer.
 */
function notaDelRecuento(ahora: Date, tecleado: string, cantidad: number | null, base: string, codigo: string | null, uid: string): string {
  return `${ahora.toISOString().slice(0, 10)} contó ${tecleado} (${cantidad === null ? 'falta la equivalencia' : `${cantidad} ${base}`})${codigo ? ` en ${codigo}` : ''}, por ${uid}`;
}

/** «1 paquete», «12 piezas», «0.5 kilos»; un gramaje (`500`) conserva su rótulo. */
const enPalabras = (n: number, u: string): string => {
  const f = unidadDeMedida(u);
  return `${n} ${f ? (n === 1 ? f.singular : f.plural) : `de ${u}`}`;
};

/** La columna de `[ICR.SEG.32]`, leída sin exigir que ya exista: una base sin esa migración la lee vacía. */
const QTY_PARTS = `to_jsonb(r) -> 'qty_parts' AS qty_parts`;

/** Lo que Prevención ve de un producto que espera una equivalencia: qué unidades faltan y lo que dijo cada persona. */
function dudaDeLaFila(lugares: FollowUpPlaceCount[] | undefined, base: string | null): Pick<FollowUpRow, 'unit_doubts' | 'place_counts'> {
  if (!lugares || !base) return { unit_doubts: [], place_counts: [] };
  const faltan = new Map<string, Set<number>>();
  for (const p of lugares.flatMap((l) => l.parts as (FollowUpPlaceCount['parts'][number] & { said?: number | null })[])) {
    if (p.factor !== null) continue;
    const dicho = faltan.get(p.unit) ?? new Set<number>();
    if (p.said) dicho.add(p.said);
    faltan.set(p.unit, dicho);
  }
  return {
    unit_doubts: [...faltan].map(([unit, said]) => {
      const q = quienTraeAQuien(base, unit);
      return { unit, holder_unit: q.mayor, held_unit: q.menor, said: [...said] };
    }),
    place_counts: lugares.map((l) => ({ ...l, parts: l.parts.map((p) => ({ unit: p.unit, quantity: p.quantity, factor: p.factor })) })),
  };
}

/** Las filas de la escalera de Kepler que pide `unidadesDelProducto`. */
type FilaDeEscalera = Parameters<typeof unidadesDelProducto>[3][number];

@Injectable()
export class SeguimientoService {
  private readonly logger = new Logger(SeguimientoService.name);

  constructor(
    private readonly tk: TenantKnexService,
    private readonly tenantCtx: TenantContextService,
    @Optional() private readonly ajuste?: AjusteKeplerService,
    @Optional() private readonly monitor?: InventoryMonitorGateway,
  ) {}

  /**
   * `[ICR.SEG.16]` **Avisar que un producto cambió de mano** (R2, 2026-12-28), para que nadie camine hasta uno que
   * otra persona ya está contando.
   *
   * ⛔ **Nunca tira la escritura.** Va fuera de la transacción y con su propio `try`: el aviso es una comodidad, y
   * un socket caído no puede hacer que se pierda un recuento que la persona ya capturó. Si no sale, la pantalla se
   * entera igual la próxima vez que pida la lista.
   */
  private avisar(countId: string, taskId: string, state: 'tomada' | 'hecha' | 'libre', byName: string | null): void {
    try {
      const tenantId = this.tenantCtx.get()?.tenantId;
      if (!tenantId || !this.monitor) return;
      this.monitor.emitFollowUpEvent(tenantId, countId, {
        type: 'followup', count_id: countId, task_id: taskId, state, by_name: byName, at: new Date().toISOString(),
      });
    } catch (e) {
      this.logger.warn(`[ICR.SEG.16] no se pudo avisar del producto ${taskId}: ${(e as Error).message}`);
    }
  }

  private userId(): string {
    const uid = this.tenantCtx.get()?.userId;
    if (!uid) throw new ForbiddenException('Sesión sin usuario.');
    return uid;
  }

  private folioId(countId: string): string {
    if (!UUID.test(countId ?? '')) throw new BadRequestException('count_id inválido');
    return countId;
  }

  // ── Lo que viene del ODS ─────────────────────────────────────────────────────────────────────────────────

  /**
   * Las unidades de cada SKU según la ficha de Kepler de `sucursal`, con su factor verificado por el costo. Una sola
   * lectura de la escalera para todos los SKU. Un SKU sin ficha en esa sucursal no tiene unidades: no se inventan.
   */
  private async unidadesDelODS(trx: Knex.Transaction, skus: readonly (string | null)[], sucursal: string | null): Promise<Map<string, { base: string | null; unidades: FollowUpUnit[] }>> {
    const res = new Map<string, { base: string | null; unidades: FollowUpUnit[] }>();
    const claves = [...new Set(skus.map((s) => String(s ?? '').trim()).filter(Boolean))];
    if (!claves.length || !sucursal) return res;
    const { rows: hay } = await trx.raw(`SELECT to_regclass(?) IS NOT NULL AS hay`, [ESCALERA]);
    if (hay?.[0]?.hay !== true) return res;
    const { rows } = (await trx.raw(
      `SELECT sku, sucursal, u1_label, u2_label, u3_label, f2_cap, f3_cap, f2_costo, f3_costo FROM ${ESCALERA} WHERE sku = ANY(?::text[])`,
      [claves],
    )) as { rows: (FilaDeEscalera & { sku: string })[] };
    const porSku = new Map<string, FilaDeEscalera[]>();
    for (const r of rows) porSku.set(r.sku, [...(porSku.get(r.sku) ?? []), r]);
    for (const sku of claves) {
      const escalera = porSku.get(sku) ?? [];
      // Sólo la ficha (ODS): sin códigos, sin el catálogo y sin presentaciones.
      const { units_available } = unidadesDelProducto([], null, [], escalera, sucursal);
      const conFactor = units_available.filter((u: UnidadDelTelefono) => u.factor !== null && u.factor > 0);
      const base = conFactor.find((u) => u.es_nativa)?.unit ?? null;
      res.set(sku, { base, unidades: base ? conFactor.map((u) => ({ unit: u.unit, factor: Number(u.factor), native: u.es_nativa })) : [] });
    }
    return res;
  }

  /** La sucursal de Kepler del almacén (`warehouses.kepler_code`). */
  private async sucursalDe(trx: Knex.Transaction, warehouseId: string): Promise<string | null> {
    const w = (await trx('commercial.warehouses').where({ id: warehouseId }).first(trx.raw('btrim(kepler_code) AS suc'))) as { suc: string | null } | undefined;
    return w?.suc || null;
  }

  /**
   * Lo que Kepler tiene hoy del producto en el almacén, en la unidad base (el libro, sin piso: los negativos entran).
   * La vista sólo trae existencias distintas de cero: sin renglón, Kepler tiene cero. `null` = no se pudo leer.
   */
  private async keplerAhora(trx: Knex.Transaction, warehouseId: string, productId: string | null): Promise<number | null> {
    if (!productId) return null;
    try {
      return await trx.transaction(async (sp) => {
        const { rows: hay } = await sp.raw(`SELECT to_regclass(?) IS NOT NULL AS hay`, [LIBRO]);
        if (hay?.[0]?.hay !== true) return null;
        const { rows } = await sp.raw(`SELECT coalesce(sum(qty_stock_units), 0)::float8 AS q FROM ${LIBRO} WHERE warehouse_id = ? AND product_id = ?`, [warehouseId, productId]);
        return num(rows?.[0]?.q);
      });
    } catch (e) {
      this.logger.error(`[ICR.SEG.3] NO MEDIDO: no se pudo leer el libro de Kepler (${warehouseId}, ${productId}): ${(e as Error).message}`);
      return null;
    }
  }

  private async nombres(trx: Knex.Transaction, ids: readonly (string | null | undefined)[]): Promise<Map<string, string | null>> {
    const unicos = [...new Set(ids.filter((x): x is string => !!x))];
    if (!unicos.length) return new Map();
    const filas = (await trx('identity.users').whereIn('id', unicos).select('id', 'nombre', 'username')) as { id: string; nombre: string | null; username: string | null }[];
    return new Map(filas.map((u) => [u.id, u.nombre ?? u.username]));
  }

  // ── Prevención ───────────────────────────────────────────────────────────────────────────────────────────

  /** La bandeja: las listas (abiertas primero, la que vence antes arriba) y los folios que se pueden sembrar. */
  async bandeja(): Promise<FollowUpInbox> {
    const uid = this.userId();
    return this.tk.run(async (trx) => {
      // Sin cron: al mirar la bandeja se cierran las listas que ya se contaron enteras.
      // ⛔ Vencer NO las cierra (DS23): una lista vencida queda abierta, en rojo y con su trabajo intacto.
      const vencidas = (await trx(SEG).where({ status: 'abierta' }).where('due_at', '<=', trx.raw('clock_timestamp()')).select('count_id')) as { count_id: string }[];
      for (const v of vencidas) await this.terminarSiToca(trx, v.count_id, uid);
      const lists = await this.resumenes(trx, null);
      const { rows: unseeded } = await trx.raw(
        `SELECT c.id::text AS count_id, c.folio, w.name AS warehouse, c.reconciled_at,
                COALESCE((to_jsonb(c)->>'es_prueba')::boolean, false) AS is_test
           FROM commercial.inventory_counts c
           LEFT JOIN commercial.warehouses w ON w.id = c.warehouse_id
          WHERE c.status = 'reconciled' AND to_jsonb(c)->>'method' = 'trece_mas_trece'
            AND NOT EXISTS (SELECT 1 FROM ${SEG} h WHERE h.count_id = c.id)
            AND EXISTS (SELECT 1 FROM commercial.inventory_count_items i WHERE i.count_id = c.id AND i.close_class IS NOT NULL)
          ORDER BY c.reconciled_at DESC NULLS LAST`,
      );
      return {
        lists,
        unseeded: (unseeded as { count_id: string; folio: string; warehouse: string | null; reconciled_at: unknown; is_test: boolean }[])
          .map((u) => ({ ...u, reconciled_at: iso(u.reconciled_at) })),
      };
    });
  }

  private async resumenes(trx: Knex.Transaction, countId: string | null): Promise<FollowUpListSummary[]> {
    const { rows } = await trx.raw(
      `SELECT h.id::text AS followup_id, h.count_id::text AS count_id, c.folio, h.warehouse_id::text AS warehouse_id, w.name AS warehouse,
              h.status, h.close_reason, h.due_at, (clock_timestamp() >= h.due_at) AS expired,
              h.assignees::text[] AS assignees, h.products_search, h.products_recount,
              count(r.id) FILTER (WHERE r.status = 'pendiente') AS pending,
              count(r.id) FILTER (WHERE r.status = 'tomada') AS taken,
              count(r.id) FILTER (WHERE r.status = 'hecha') AS done,
              count(r.id) FILTER (WHERE r.status = 'cancelada') AS cancelled,
              count(r.id) FILTER (WHERE r.status = 'hecha' AND r.book_qty IS NOT NULL AND round(r.quantity - r.book_qty, 3) = 0) AS matches,
              count(r.id) FILTER (WHERE r.status = 'hecha' AND r.book_qty IS NOT NULL AND round(r.quantity - r.book_qty, 3) <> 0) AS mismatches,
              count(r.id) FILTER (WHERE r.status = 'hecha' AND (r.book_qty IS NULL OR r.quantity IS NULL)) AS not_measured,
              -- ⛔ El trabajo se mide por la CAPTURA, no por la designación: en La Piedad 134 de 135
              -- tenían taken_at (designadas) y cero capturas. Ver pulsoDeLaLista en seguimiento.ts.
              count(r.id) FILTER (WHERE r.recounted_at IS NOT NULL) AS captured,
              -- Quién responde (DS22): el encargado activo de esa sucursal, derivado. Nunca se guarda.
              (SELECT coalesce(array_agg(o.id::text ORDER BY o.nombre), '{}')
                 FROM identity.users o
                WHERE o.warehouse_id = h.warehouse_id AND o.activo AND o.deleted_at IS NULL
                  AND o.role_name IN ('encargado_tienda', 'encargado_bodega')) AS owners
         FROM ${SEG} h
         JOIN commercial.inventory_counts c ON c.id = h.count_id
         LEFT JOIN commercial.warehouses w ON w.id = h.warehouse_id
         LEFT JOIN ${RECUENTOS} r ON r.count_id = h.count_id AND r.list IN ('${LISTAS_SEGUIMIENTO.join("', '")}')
        WHERE (?::uuid IS NULL OR h.count_id = ?::uuid)
        GROUP BY h.id, c.folio, w.name
        ORDER BY (h.status = 'abierta') DESC, h.due_at ASC`,
      [countId, countId],
    );
    const filas = rows as Record<string, unknown>[];
    const nombre = await this.nombres(trx, filas.flatMap((f) => [
      ...((f['assignees'] as string[] | null) ?? []),
      ...((f['owners'] as string[] | null) ?? []),
    ]));
    const ahora = new Date();
    return filas.map((f) => ({
      followup_id: String(f['followup_id']),
      count_id: String(f['count_id']),
      folio: String(f['folio']),
      warehouse_id: String(f['warehouse_id']),
      warehouse: (f['warehouse'] as string | null) ?? null,
      status: f['status'] as 'abierta' | 'terminada',
      close_reason: (f['close_reason'] as string | null) ?? null,
      due_at: iso(f['due_at']) as string,
      expired: f['expired'] === true,
      assignees: ((f['assignees'] as string[] | null) ?? []).map((id) => ({ user_id: id, name: nombre.get(id) ?? null })),
      products: { search: Number(f['products_search'] ?? 0), recount: Number(f['products_recount'] ?? 0) },
      tasks: { pending: Number(f['pending']), taken: Number(f['taken']), done: Number(f['done']), cancelled: Number(f['cancelled']) },
      done: { matches: Number(f['matches']), mismatches: Number(f['mismatches']), not_measured: Number(f['not_measured']) },
      owners: ((f['owners'] as string[] | null) ?? []).map((id) => ({ user_id: id, name: nombre.get(id) ?? null })),
      captured: Number(f['captured'] ?? 0),
      pulse: pulsoDeLaLista({
        terminada: f['status'] === 'terminada',
        vencio: f['expired'] === true,
        capturas: Number(f['captured'] ?? 0),
      }),
      days_overdue: diasVencida(f['due_at'] as string | null, ahora),
    }));
  }

  /** Los renglones de la lista de un folio, con su recuento y su lectura, en orden de prioridad. */
  private async renglones(trx: Knex.Transaction, countId: string, itemId: string | null): Promise<{ rows: FollowUpRow[]; fichas: boolean; notas: Map<string, string | null>; excluidos: Map<string, string[]>; contaron: Map<string, string[]> }> {
    const { rows } = await trx.raw(
      `SELECT v.item_id::text AS item_id, v.product_id::text AS product_id, v.sku, v.product_name, v.abc_class, v.close_class,
              v.follow_up, v.follow_up_group, v.expected_qty::float8 AS expected_qty, v.counted_qty::float8 AS counted_qty,
              v.counted_source, v.variance_qty::float8 AS variance_qty, v.unit_cost::float8 AS unit_cost,
              v.variance_value::float8 AS variance_value,
              -- La existencia con la que el inventario cerró, en la unidad base. Se deriva acá, del renglón
              -- del folio, y NO de la vista: la vista no trae close_counted_qty ni count_1, y agregárselos
              -- costaría recrearla (un DROP se lleva sus GRANT). Es la MISMA expresión que variance_value
              -- de arriba, para que las dos columnas no se puedan separar.
              (CASE WHEN i.close_class::text IN ('U', 'N') THEN NULL
                    WHEN i.close_counted_qty IS NOT NULL THEN i.close_counted_qty
                    WHEN i.close_class::text IN ('D', 'DV') THEN 0::numeric
                    WHEN i.adjustment_action = 'ajusta' THEN i.final_qty
                    ELSE i.count_1 END)::float8 AS final_qty,
              v.counted_by::text[] AS counted_by, v.counted_bins, v.map_bins,
              r.id::text AS task_id, r.status, r.taken_by::text AS taken_by, r.quantity::float8 AS quantity,
              r.qty_unit, r.qty_factor::float8 AS qty_factor, r.qty_factor_source, r.recounted_by::text AS recounted_by,
              r.recounted_at, r.book_qty::float8 AS book_qty, r.book_read_at, r.cancel_reason, r.note,
              r.excluded_user_ids::text[] AS excluded, b.code AS found_bin,
              r.rectified_at, r.rectified_by::text AS rectified_by, lb.id::text AS rectified_batch_id,
              lb.documento AS rectified_document, lb.estado AS rectified_batch_status, lb.kepler_folio AS rectified_kepler_folio
         FROM ${VISTA} v
         JOIN ${RECUENTOS} r ON r.id = v.followup_task_id
         JOIN commercial.inventory_count_items i ON i.id = v.item_id AND i.count_id = v.count_id
         LEFT JOIN commercial.warehouse_bins b ON b.id = r.bin_id
         LEFT JOIN ${LOTES} lb ON lb.id = r.rectified_batch_id
        WHERE v.count_id = ? AND v.follow_up IN ('buscar', 'recontar') AND (?::uuid IS NULL OR v.item_id = ?::uuid)`,
      [countId, itemId, itemId],
    );
    const filas = rows as Record<string, unknown>[];
    const folio = (await trx('commercial.inventory_counts').where({ id: countId }).first('warehouse_id')) as { warehouse_id: string } | undefined;
    const sucursal = folio ? await this.sucursalDe(trx, folio.warehouse_id) : null;
    const unidades = await this.unidadesDelODS(trx, filas.map((f) => f['sku'] as string | null), sucursal);
    const nombre = await this.nombres(trx, filas.flatMap((f) => [f['taken_by'] as string | null, f['recounted_by'] as string | null, f['rectified_by'] as string | null]));
    const dudas = await this.dudasDeUnidad(trx, filas.filter((f) => VIVAS.includes(String(f['status']))).map((f) => String(f['task_id'])));
    const salida: FollowUpRow[] = filas.map((f) => {
      const u = unidades.get(String(f['sku'] ?? '').trim()) ?? { base: null, unidades: [] };
      const hecha = f['status'] === 'hecha' && num(f['quantity']) !== null;
      const cantidad = num(f['quantity']);
      const factor = num(f['qty_factor']);
      const lectura = leerRecuento(hecha ? cantidad : null, num(f['book_qty']), num(f['counted_qty']));
      const costo = num(f['unit_cost']);
      const dueno = (f['taken_by'] as string | null) ?? null;
      return {
        task_id: String(f['task_id']),
        item_id: String(f['item_id']),
        product_id: (f['product_id'] as string | null) ?? null,
        sku: (f['sku'] as string | null) ?? null,
        name: (f['product_name'] as string | null) ?? null,
        abc_class: (f['abc_class'] as string | null) ?? null,
        kind: f['follow_up'] as 'buscar' | 'recontar',
        close_class: (f['close_class'] as string | null) ?? null,
        follow_up_group: String(f['follow_up_group']),
        unit_base: u.base,
        units: u.unidades,
        expected_qty: num(f['expected_qty']),
        counted_qty: num(f['counted_qty']),
        counted_source: (f['counted_source'] as string | null) ?? null,
        variance_qty: num(f['variance_qty']),
        unit_cost: costo,
        variance_value: num(f['variance_value']),
        final_qty: num(f['final_qty']),
        status: String(f['status']),
        owner: dueno ? { user_id: dueno, name: nombre.get(dueno) ?? null } : null,
        map_bins: (f['map_bins'] as string[] | null) ?? [],
        counted_bins: (f['counted_bins'] as string[] | null) ?? [],
        recount: hecha
          ? {
              quantity: cantidad as number,
              typed_quantity: factor ? redondear((cantidad as number) / factor) : null,
              unit: (f['qty_unit'] as string | null) ?? null,
              unit_factor: factor,
              unit_factor_source: (f['qty_factor_source'] as string | null) ?? null,
              found_bin: (f['found_bin'] as string | null) ?? null,
              counted_by: { user_id: String(f['recounted_by']), name: nombre.get(String(f['recounted_by'])) ?? null },
              counted_at: iso(f['recounted_at']),
              kepler_at_recount: num(f['book_qty']),
              kepler_read_at: iso(f['book_read_at']),
            }
          : null,
        ...dudaDeLaFila(dudas.get(String(f['task_id'])), u.base),
        verdict: lectura.veredicto,
        rectification: lectura.rectificacion,
        rectification_value: lectura.rectificacion !== null && costo !== null && costo > 0 ? Math.round(lectura.rectificacion * costo * 100) / 100 : null,
        finding: lectura.hallazgo,
        cancel_reason: (f['cancel_reason'] as string | null) ?? null,
        rectified: f['rectified_at']
          ? {
              at: iso(f['rectified_at']) as string,
              by: { user_id: String(f['rectified_by']), name: nombre.get(String(f['rectified_by'])) ?? null },
              batch_id: String(f['rectified_batch_id']),
              document: String(f['rectified_document']),
              batch_status: String(f['rectified_batch_status']),
              kepler_folio: (f['rectified_kepler_folio'] as string | null) ?? null,
            }
          : null,
      };
    });
    salida.sort((a, b) => prioridad({ valor: a.variance_value, item_id: a.item_id }, { valor: b.variance_value, item_id: b.item_id }));
    return {
      rows: salida,
      fichas: await this.hayFichas(trx, sucursal),
      notas: new Map(filas.map((f) => [String(f['item_id']), (f['note'] as string | null) ?? null])),
      excluidos: new Map(filas.map((f) => [String(f['item_id']), (f['excluded'] as string[] | null) ?? []])),
      contaron: new Map(filas.map((f) => [String(f['item_id']), (f['counted_by'] as string[] | null) ?? []])),
    };
  }

  /** `[ICR.SEG.32]` De esas tareas, las que esperan una equivalencia, con lo contado en cada uno de sus lugares. */
  private async dudasDeUnidad(trx: Knex.Transaction, taskIds: readonly string[]): Promise<Map<string, FollowUpPlaceCount[]>> {
    const salida = new Map<string, FollowUpPlaceCount[]>();
    if (!taskIds.length) return salida;
    const filas = (await trx(`${RECUENTOS} as r`)
      .leftJoin('commercial.warehouse_bins as b', 'b.id', 'r.bin_id')
      .where('r.list', LISTA_PARADA)
      .whereIn('r.parent_id', trx(RECUENTOS).select('parent_id').where({ list: LISTA_PARADA, qty_factor_source: SIN_EQUIVALENCIA_TODAVIA }).whereRaw('parent_id = ANY(?::uuid[])', [[...taskIds]]))
      .orderBy('r.recounted_at')
      .select('r.parent_id', 'b.code', 'r.quantity', 'r.qty_unit', 'r.qty_factor', 'r.recounted_by', 'r.recounted_at', trx.raw(QTY_PARTS))) as
      { parent_id: string; code: string | null; quantity: string | null; qty_unit: string; qty_factor: string | null; recounted_by: string; recounted_at: Date; qty_parts: ParteGuardada[] | null }[];
    const nombre = await this.nombres(trx, filas.map((f) => f.recounted_by));
    for (const f of filas) {
      const factor = num(f.qty_factor);
      const parts = f.qty_parts?.map((p) => ({ unit: p.unit, quantity: p.quantity, factor: p.factor, said: p.holds }))
        ?? [{ unit: f.qty_unit, quantity: factor ? redondear((num(f.quantity) ?? 0) / factor) : num(f.quantity) ?? 0, factor, said: null }];
      const lugar: FollowUpPlaceCount = {
        bin_code: f.code === null ? null : String(f.code).trim(), parts, counted_by: { user_id: String(f.recounted_by), name: nombre.get(String(f.recounted_by)) ?? null }, counted_at: iso(f.recounted_at),
      };
      salida.set(String(f.parent_id), [...(salida.get(String(f.parent_id)) ?? []), lugar]);
    }
    return salida;
  }

  /** La tabla de una lista: cada producto con lo que dijo Kepler, el inventario y la sucursal. */
  async lista(countId: string): Promise<FollowUpList> {
    const id = this.folioId(countId);
    const uid = this.userId();
    return this.tk.run(async (trx) => {
      await this.terminarSiToca(trx, id, uid);
      const [list] = await this.resumenes(trx, id);
      if (!list) throw new NotFoundException('Ese folio no tiene lista de seguimiento.');
      const { rows, fichas } = await this.renglones(trx, id, null);
      return { list, rows, kepler_items_read: fichas };
    });
  }

  /** La ficha de un producto de la lista: además de su renglón, quién lo contó, a quién se excluye y la bitácora. */
  async ficha(countId: string, itemId: string): Promise<FollowUpItem> {
    const id = this.folioId(countId);
    if (!UUID.test(itemId ?? '')) throw new BadRequestException('item_id inválido');
    return this.tk.run(async (trx) => {
      const r = await this.renglones(trx, id, itemId);
      const row = r.rows[0];
      if (!row) throw new NotFoundException('Ese producto no está en la lista de seguimiento del folio.');
      const contaron = r.contaron.get(itemId) ?? [];
      const excluidos = r.excluidos.get(itemId) ?? [];
      const nombre = await this.nombres(trx, [...contaron, ...excluidos]);
      return {
        row,
        counted_by: contaron.map((u) => ({ user_id: u, name: nombre.get(u) ?? null })),
        excluded: excluidos.map((u) => ({ user_id: u, name: nombre.get(u) ?? null })),
        history: String(r.notas.get(itemId) ?? '').split('\n').map((l) => l.trim()).filter(Boolean),
      };
    });
  }

  /** Sembrar la lista de un folio cerrado que no la tiene (cerró antes de que existiera). Repetirlo no duplica. */
  async sembrar(countId: string): Promise<Siembra> {
    const id = this.folioId(countId);
    const uid = this.userId();
    return this.tk.run(async (trx) => {
      const s = await sembrarSeguimiento(trx, id, uid);
      if (s.estado === 'sin_sembrar') this.logger.warn(`[ICR.SEG.3] folio ${id}: no se sembró: ${s.motivo}`);
      else this.logger.log(`[ICR.SEG.3] folio ${id}: lista ${s.estado} por ${uid}, ${s.buscar} a buscar y ${s.recontar} a recontar`);
      return s;
    });
  }

  /** Designar a las 1 o 2 personas de la sucursal que buscan y recuentan. */
  async designar(countId: string, dto: AssignFollowUpDto): Promise<Designacion> {
    const id = this.folioId(countId);
    const uid = this.userId();
    const personas = Array.isArray(dto?.user_ids) ? dto.user_ids : [];
    if (personas.some((p) => !UUID.test(String(p)))) throw new BadRequestException('user_ids inválido');
    return this.tk.run(async (trx) => {
      try {
        return await designarPersonas(trx, id, personas, uid, String(dto?.reason ?? ''));
      } catch (e) {
        if (e instanceof ErrorDelSeguimiento) throw conflicto('SEGUIMIENTO_RECHAZADO', e.message);
        throw e;
      }
    });
  }

  /**
   * `[ICR.SEG.4]` A quién se puede designar. Sin la llave de asignar del inventario (Prevención no la tiene): la lista
   * sale de la designación misma, que acepta a cualquier persona interna activa.
   */
  async candidatos(countId: string): Promise<FollowUpCandidate[]> {
    const id = this.folioId(countId);
    return this.tk.run(async (trx) => {
      const { rows } = await trx.raw(
        `WITH f AS (
           SELECT c.id, btrim(w.kepler_code) AS suc
             FROM commercial.inventory_counts c
             LEFT JOIN commercial.warehouses w ON w.id = c.warehouse_id
            WHERE c.id = ?
         ),
         equipo AS (SELECT DISTINCT a.user_id FROM commercial.inventory_count_assignments a WHERE a.count_id = ?),
         excluye AS (
           SELECT x.uid, count(*)::int AS n
             FROM ${RECUENTOS} r, unnest(r.excluded_user_ids) AS x(uid)
            WHERE r.count_id = ? AND r.list = ANY(?::text[]) AND r.status = ANY(?::text[])
            GROUP BY x.uid
         ),
         designadas AS (SELECT DISTINCT unnest(s.assignees) AS uid FROM ${SEG} s WHERE s.count_id = ?)
         -- Sin sucursal (o almacén sin código de Kepler) la comparación da NULL, y en DESC lo NULL sale primero: coalesce.
         SELECT u.id::text AS user_id, coalesce(u.nombre, u.username) AS name,
                (d.uid IS NOT NULL) AS assigned,
                coalesce(btrim(u.warehouse_code) = f.suc, false) AS same_branch,
                (e.user_id IS NOT NULL) AS in_count,
                coalesce(x.n, 0) AS excluded_tasks
           FROM identity.users u
           CROSS JOIN f
           LEFT JOIN equipo e ON e.user_id = u.id
           LEFT JOIN excluye x ON x.uid = u.id
           LEFT JOIN designadas d ON d.uid = u.id
          WHERE u.activo = true AND coalesce(u.kind, 'interno') = 'interno' AND u.deleted_at IS NULL
          ORDER BY (d.uid IS NOT NULL) DESC, coalesce(btrim(u.warehouse_code) = f.suc, false) DESC,
                   (e.user_id IS NOT NULL) DESC, coalesce(u.nombre, u.username) NULLS LAST`,
        [id, id, id, [...LISTAS_SEGUIMIENTO], VIVAS, id],
      );
      return ((rows ?? []) as Record<string, unknown>[]).map((r) => ({
        user_id: String(r['user_id']),
        name: (r['name'] as string | null) ?? null,
        assigned: r['assigned'] === true,
        same_branch: r['same_branch'] === true,
        in_count: r['in_count'] === true,
        excluded_tasks: Number(r['excluded_tasks'] ?? 0),
      }));
    });
  }

  // ── La sucursal ──────────────────────────────────────────────────────────────────────────────────────────

  /** Mis tareas del seguimiento, en orden de prioridad, sin cantidades. */
  // ── `[ICR.SEG.5]` Rectificar ──────────────────────────────────────────────────────────────────────────────

  /**
   * **Rectificar un producto**: lo que la sucursal encontró menos lo que Kepler tenía al recontar va al lote abierto
   * del seguimiento (entrada si sobra, salida si falta), y el recuento guarda quién, cuándo y en qué lote. El doble
   * clic no repite. No se rectifica lo que cuadra, lo que no se recontó ni lo que no se pudo medir contra Kepler, y
   * quien recontó no rectifica su propio recuento.
   */
  async rectificar(countId: string, taskId: string): Promise<FollowUpRectification> {
    const id = this.folioId(countId);
    const uid = this.userId();
    if (!UUID.test(taskId ?? '')) throw new BadRequestException('task_id inválido');
    const ajuste = this.ajuste;
    if (!ajuste) throw conflicto('SIN_LOTE_DEL_AJUSTE', 'El lote del ajuste a Kepler no está conectado: no se puede rectificar.');
    return this.tk.run(async (trx) => {
      await candado13(trx, id);
      const t = await this.recuentoDelSeguimiento(trx, id, taskId);
      if (t.rectified_at)
        return { task_id: t.id, status: 'rectificada', repeated: true, batch_id: t.rectified_batch_id, document: null, rectification: null };
      if (t.status !== 'hecha' || num(t.quantity) === null) throw conflicto('SIN_RECUENTO', 'La sucursal todavía no recuenta este producto.');
      if (num(t.book_qty) === null)
        throw conflicto('KEPLER_NO_MEDIDO', 'No se leyó lo que Kepler tenía al recontar: esta rectificación no se puede medir.');
      if (t.recounted_by === uid) throw conflicto('RECONTO_EL_MISMO', 'Quien recontó no rectifica su propio recuento.');
      const lectura = leerRecuento(num(t.quantity), num(t.book_qty), null);
      if (lectura.veredicto !== 'no_cuadra' || lectura.rectificacion === null) throw conflicto('CUADRA', 'Cuadra con Kepler: no hay qué rectificar.');
      const sucursal = await this.sucursalDe(trx, t.warehouse_id);
      const u = (await this.unidadesDelODS(trx, [t.sku], sucursal)).get(String(t.sku ?? '').trim());
      if (!t.sku || !u?.base) throw conflicto('SIN_FICHA_EN_KEPLER', 'Este producto no tiene ficha de Kepler en la sucursal: no se sabe en qué unidad se escribe.');
      const lote = await ajuste.sumarAlSeguimiento(trx, id, {
        recount_id: t.id, product_id: t.product_id, sku: t.sku, nombre: t.name, unidad: u.base,
        kepler_al_recontar: num(t.book_qty) as number, recuento: num(t.quantity) as number, rectificacion: lectura.rectificacion,
      }, uid);
      await trx(RECUENTOS).where({ id: t.id }).update({
        rectified_at: trx.raw('clock_timestamp()'), rectified_by: uid, rectified_batch_id: lote.lote_id,
        updated_at: trx.raw('clock_timestamp()'), updated_by: uid,
      });
      this.logger.log(`[ICR.SEG.5] ${t.sku}: rectificado ${lectura.rectificacion} ${u.base} en ${lote.documento} (lote ${lote.lote_id}) por ${uid}.`);
      return { task_id: t.id, status: 'rectificada', repeated: false, batch_id: lote.lote_id, document: lote.documento, rectification: lectura.rectificacion };
    });
  }

  /**
   * **Deshacer una rectificación** mientras su lote no haya salido a Kepler: el renglón sale del lote y el recuento
   * vuelve a quedar sin rectificar. ⛔ Si ya salió, se rechaza: se corrige con contraajuste (ley 3).
   */
  async deshacerRectificacion(countId: string, taskId: string): Promise<FollowUpRectification> {
    const id = this.folioId(countId);
    const uid = this.userId();
    if (!UUID.test(taskId ?? '')) throw new BadRequestException('task_id inválido');
    const ajuste = this.ajuste;
    if (!ajuste) throw conflicto('SIN_LOTE_DEL_AJUSTE', 'El lote del ajuste a Kepler no está conectado: no se puede deshacer.');
    return this.tk.run(async (trx) => {
      await candado13(trx, id);
      const t = await this.recuentoDelSeguimiento(trx, id, taskId);
      if (!t.rectified_at) return { task_id: t.id, status: 'sin_rectificar', repeated: true, batch_id: null, document: null, rectification: null };
      // Primero se suelta el recuento (su liga al lote), después sale el renglón: si el lote ya salió, todo se revierte.
      await trx(RECUENTOS).where({ id: t.id }).update({
        rectified_at: null, rectified_by: null, rectified_batch_id: null, updated_at: trx.raw('clock_timestamp()'), updated_by: uid,
        note: trx.raw(`concat_ws(chr(10), NULLIF(note, ''), to_char(clock_timestamp() AT TIME ZONE 'America/Mexico_City', 'YYYY-MM-DD') || ' se deshizo la rectificación, por ' || ?::text)`, [uid]),
      });
      const q = await ajuste.quitarDelSeguimiento(trx, id, t.id, uid);
      this.logger.log(`[ICR.SEG.5] ${t.sku}: se deshizo la rectificación (lote ${q.lote_id}${q.lote_borrado ? ', borrado' : ''}) por ${uid}.`);
      return { task_id: t.id, status: 'sin_rectificar', repeated: false, batch_id: q.lote_id, document: null, rectification: null, batch_deleted: q.lote_borrado };
    });
  }

  /**
   * `[ICR.SEG.27]` **Sacar de la lista un producto que nadie puede contar: el que no tiene ficha de Kepler en la sucursal.**
   *
   * Contarlo se rechaza (`SIN_FICHA_EN_KEPLER`), así que sin esta salida la lista no termina nunca y la entrada de
   * Prevención no se puede generar. Medido el 2026-12-29: un producto detenía la lista de 8 Esquinas con 240 de 241 hechos.
   *
   * ⛔ Sólo se saca lo que contar rechaza. Con ficha, su mercancía dejaría de contarse por un clic; y si Kepler tenía
   * existencia al corte, la salida total ya se la quitó y sin conteo no regresa.
   */
  async sacarDeLaLista(countId: string, taskId: string, dto: RemoveFollowUpTaskDto): Promise<FollowUpRemoval> {
    const id = this.folioId(countId);
    const uid = this.userId();
    if (!UUID.test(taskId ?? '')) throw new BadRequestException('task_id inválido');
    const motivo = String(dto?.reason ?? '').replace(/\s+/g, ' ').trim();
    if (motivo.length < 3 || motivo.length > 200) throw new BadRequestException('Escribe por qué se saca de la lista, en 3 a 200 letras.');
    return this.tk.run(async (trx) => {
      await candado13(trx, id);
      const t = await this.recuentoDelSeguimiento(trx, id, taskId);
      const lista = (await trx(SEG).where({ count_id: id }).forUpdate().first('status')) as { status: string } | undefined;
      if (t.status === 'cancelada') return { task_id: t.id, status: 'cancelada', repeated: true, list_closed: lista?.status === 'terminada' };
      if (!VIVAS.includes(t.status) || (await this.tieneParadas(trx, t.id)))
        throw conflicto('YA_SE_CONTO', 'La sucursal ya contó este producto: su conteo se respeta y no se saca de la lista.');
      if (lista?.status !== 'abierta') throw conflicto('LISTA_TERMINADA', 'La lista ya terminó.');
      const sucursal = await this.sucursalDe(trx, t.warehouse_id);
      if (!(await this.hayFichas(trx, sucursal)))
        throw conflicto('FICHAS_SIN_LEER', 'No se pudieron leer los productos de Kepler de la sucursal: no se sabe si éste tiene ficha. Intenta más tarde.');
      if ((await this.unidadesDelODS(trx, [t.sku], sucursal)).get(String(t.sku ?? '').trim())?.base)
        throw conflicto('TIENE_FICHA_EN_KEPLER', 'Este producto sí está en Kepler: la sucursal lo tiene que contar.');
      const foto = num(t.expected_qty);
      if (foto === null)
        throw conflicto('FOTO_SIN_DATO', 'No se sabe cuánto tenía Kepler de este producto al corte: no se puede sacar. Avisa a Sistemas.');
      if (foto > 0)
        throw conflicto('KEPLER_LO_TENIA', 'Kepler tenía existencia de este producto al corte: si se saca, se pierde. Pide que lo den de alta en Kepler para poder contarlo.');
      const quien = (await this.nombres(trx, [uid])).get(uid) ?? 'Sin nombre';
      await trx(RECUENTOS).where({ id: t.id }).update({
        status: 'cancelada', cancel_reason: motivo, updated_at: trx.raw('clock_timestamp()'), updated_by: uid,
        note: trx.raw(`concat_ws(chr(10), NULLIF(note, ''), to_char(clock_timestamp() AT TIME ZONE 'America/Mexico_City', 'YYYY-MM-DD') || ' ' || ?::text)`,
          [`${quien} lo sacó de la lista: ${motivo}`]),
      });
      const fin = await this.terminarSiToca(trx, id, uid);
      this.logger.log(`[ICR.SEG.27] ${t.sku}: fuera de la lista (${motivo}) por ${uid}; la lista quedó ${fin.estado}.`);
      return { task_id: t.id, status: 'cancelada', repeated: false, list_closed: fin.estado === 'terminada' };
    });
  }

  /**
   * `[ICR.SEG.28]` **Volver a contar un producto**: Prevención no le cree al conteo y pide otro, con su motivo.
   *
   * Lo contado no se edita ni se borra (ley 3): la tarea queda `cancelada` en `seguimiento_sustituida`, con su cantidad, sus
   * paradas, quién contó y por qué se repite; y nace otra tarea del mismo producto. ⭐ La cuenta **otra persona**: a los
   * excluidos de antes se suman quienes la recontaron, en cualquiera de sus lugares.
   *
   * ⛔ Sólo con la lista abierta: terminada, sus conteos ya pueden estar en los documentos para Kepler. Y no si ya se
   * rectificó: primero se deshace. Repetir la petición devuelve la tarea que ya nació.
   */
  async volverAContar(countId: string, taskId: string, dto: RecountAgainDto): Promise<FollowUpRecountAgain> {
    const id = this.folioId(countId);
    const uid = this.userId();
    if (!UUID.test(taskId ?? '')) throw new BadRequestException('task_id inválido');
    const motivo = String(dto?.reason ?? '').replace(/\s+/g, ' ').trim();
    if (motivo.length < 3 || motivo.length > 200) throw new BadRequestException('Escribe por qué se vuelve a contar, en 3 a 200 letras.');
    const r = await this.tk.run(async (trx): Promise<FollowUpRecountAgain> => {
      await candado13(trx, id);
      const ya = (await trx(`${RECUENTOS} as v`)
        .join(`${RECUENTOS} as n`, (j) => j.on('n.count_id', 'v.count_id').andOn('n.item_id', 'v.item_id'))
        .where({ 'v.id': taskId, 'v.count_id': id, 'v.list': LISTA_SUSTITUIDA }).whereIn('n.list', [...LISTAS_SEGUIMIENTO])
        .first('n.id', 'n.status')) as { id: string; status: string } | undefined;
      if (ya) return { task_id: ya.id, status: ya.status, replaced_task_id: taskId, repeated: true };
      const t = await this.recuentoDelSeguimiento(trx, id, taskId);
      const lista = (await trx(SEG).where({ count_id: id }).forUpdate().first('status')) as { status: string } | undefined;
      if (lista?.status !== 'abierta') throw conflicto('LISTA_TERMINADA', 'La lista ya terminó: sus conteos ya no se piden otra vez.');
      // `[ICR.SEG.32]` Con una unidad por confirmar también se pide: si la unidad está mal puesta, no hay equivalencia que la arregle.
      const espera = t.status === 'tomada' && (await this.dudasDeUnidad(trx, [t.id])).has(t.id);
      if (!espera && (t.status !== 'hecha' || num(t.quantity) === null)) throw conflicto('SIN_RECUENTO', 'La sucursal todavía no termina de contar este producto.');
      const ultima = espera ? await this.ultimaParada(trx, t.id) : null;
      if (ultima) t.recounted_by = ultima.recounted_by;
      if (t.rectified_at) throw conflicto('YA_RECTIFICADA', 'Este conteo ya se rectificó. Deshaz la rectificación y vuelve a pedirlo.');
      // `[ICR.SEG.29]` Su cantidad ya está en Kepler con la rectificación del inventario: quitarla de aquí la dejaría sin origen.
      if ((await anteLaRectificacion(trx, id, t.id)) === 'salio_con_ella') throw conflicto('YA_EN_KEPLER', 'Este conteo ya salió a Kepler en la rectificación del inventario: ya no se pide otra vez.');
      const contaron = ((await trx(RECUENTOS).where({ parent_id: t.id, list: LISTA_PARADA }).distinct('recounted_by')) as { recounted_by: string }[]).map((p) => p.recounted_by);
      const excluidos = [...new Set([...(t.excluded_user_ids ?? []), ...contaron, ...(t.recounted_by ? [t.recounted_by] : [])])];
      const otra = await trx('identity.users').where({ warehouse_id: t.warehouse_id, activo: true }).whereNull('deleted_at')
        .whereRaw(`coalesce(kind, 'interno') = 'interno'`).whereNotIn('id', excluidos).first('id');
      if (!otra) throw conflicto('NADIE_LO_PUEDE_CONTAR', 'En la sucursal no queda otra persona que lo pueda contar: todas ya lo contaron.');
      const nombre = await this.nombres(trx, [uid, t.recounted_by]);
      const quien = nombre.get(uid) ?? 'Sin nombre';
      const nota = (texto: string) => trx.raw(
        `concat_ws(chr(10), NULLIF(?::text, ''), to_char(clock_timestamp() AT TIME ZONE 'America/Mexico_City', 'YYYY-MM-DD') || ' ' || ?::text)`, [t.note ?? '', texto]);
      // Primero deja su lugar (una tarea por producto) y luego nace la otra, en la misma transacción.
      await trx(RECUENTOS).where({ id: t.id }).update({
        list: LISTA_SUSTITUIDA, status: 'cancelada', cancel_reason: motivo, updated_at: trx.raw('clock_timestamp()'), updated_by: uid,
        ...(ultima ? { recounted_by: ultima.recounted_by, recounted_at: ultima.recounted_at, qty_factor_source: SIN_EQUIVALENCIA_TODAVIA } : {}),
        note: nota(`${quien} pidió volver a contarlo: ${motivo}`),
      });
      const [nueva] = (await trx(RECUENTOS).insert({
        tenant_id: trx.raw('public.current_tenant_id()'), count_id: id, item_id: t.item_id, product_id: t.product_id, list: t.list, status: 'pendiente',
        excluded_user_ids: excluidos, created_by: uid, updated_by: uid,
        note: nota(`${quien} pidió volver a contarlo: ${motivo}. Lo había contado ${nombre.get(t.recounted_by ?? '') ?? 'alguien sin nombre'}`),
      }).returning('id')) as { id: string }[];
      this.logger.log(`[ICR.SEG.28] ${t.sku}: se vuelve a contar (${motivo}) por ${uid}; ${t.id} → ${nueva.id}.`);
      return { task_id: nueva.id, status: 'pendiente', replaced_task_id: t.id, repeated: false };
    });
    if (!r.repeated) this.avisar(id, r.task_id, 'libre', null);
    return r;
  }

  /**
   * `[ICR.SEG.32]` **Prevención dice cuánto trae una unidad que Kepler no conoce** (DS27) y el conteo empieza a valer: se convierte en cada
   * lugar donde se contó así, y si ya no falta nada el producto cierra con su suma. Lo tecleado no cambia; queda quién lo confirmó y cuándo.
   *
   * ⛔ Vale sólo para este conteo: no toca la ficha de Kepler ni el catálogo (la unidad y lo que trae son de Recepción). Lo confirmado no
   * se corrige encima: si estuvo mal, se vuelve a contar.
   */
  async confirmarUnidad(countId: string, taskId: string, dto: ConfirmUnitDto): Promise<FollowUpUnitConfirmation> {
    const id = this.folioId(countId);
    const uid = this.userId();
    if (!UUID.test(taskId ?? '')) throw new BadRequestException('task_id inválido');
    const unidad = rotuloDeKepler(dto?.unit) ?? '';
    if (!UNIDADES_QUE_SE_OFRECEN.includes(unidad)) throw new BadRequestException('unit: una de las unidades en que se puede contar');
    const trae = Number(dto?.holds);
    const r = await this.tk.run(async (trx): Promise<FollowUpUnitConfirmation> => {
      await candado13(trx, id);
      const t = await this.recuentoDelSeguimiento(trx, id, taskId);
      const base = (await this.unidadesDelODS(trx, [t.sku], await this.sucursalDe(trx, t.warehouse_id))).get(String(t.sku ?? '').trim())?.base;
      if (!base) throw conflicto('SIN_FICHA_EN_KEPLER', 'Este producto no tiene ficha de Kepler en la sucursal: no se sabe a qué unidad convertir.');
      if (!esLoQueTrae(base, unidad, trae)) throw new BadRequestException('holds: un número mayor que cero, entero salvo que se pese');
      const paradas = (await trx(`${RECUENTOS} as r`).where({ 'r.parent_id': t.id, 'r.list': LISTA_PARADA }).forUpdate()
        .select('r.id', trx.raw(QTY_PARTS))) as { id: string; qty_parts: ParteGuardada[] | null }[];
      const enEsa = paradas.flatMap((p) => p.qty_parts ?? []).filter((p) => p.unit === unidad);
      const faltan = (ps: typeof paradas) => [...new Set(ps.flatMap((p) => p.qty_parts ?? []).filter((p) => p.factor === null).map((p) => p.unit))];
      if (!enEsa.length) throw conflicto('SIN_DUDA_DE_UNIDAD', 'Nadie contó este producto en esa unidad.');
      if (enEsa.every((p) => p.factor !== null)) {
        if (enEsa.some((p) => p.holds !== trae)) throw conflicto('UNIDAD_YA_CONFIRMADA', 'Esa unidad ya se confirmó con otro número. Si estuvo mal, pide volver a contar el producto.');
        return { task_id: t.id, status: t.status, quantity: num(t.quantity), pending_units: faltan(paradas), repeated: true, list_closed: false };
      }
      const ahora = (await trx.raw('SELECT clock_timestamp() AS t')).rows[0].t as Date;
      for (const p of paradas) {
        const partes = p.qty_parts && conLaEquivalencia(p.qty_parts, base, unidad, trae, uid, ahora.toISOString());
        if (!partes || !p.qty_parts?.some((x) => x.unit === unidad && x.factor === null)) continue;
        const suma = sumaDeLasPartes(partes);
        p.qty_parts = partes;
        await trx(RECUENTOS).where({ id: p.id }).update({
          qty_parts: JSON.stringify(partes), quantity: suma, qty_factor: suma === null ? null : 1,
          qty_factor_source: suma === null ? SIN_EQUIVALENCIA_TODAVIA : 'prevencion', updated_at: ahora, updated_by: uid,
        });
      }
      const q = quienTraeAQuien(base, unidad);
      const quien = (await this.nombres(trx, [uid])).get(uid) ?? 'Sin nombre';
      await trx(RECUENTOS).where({ id: t.id }).update({
        note: trx.raw(`concat_ws(chr(10), NULLIF(note, ''), to_char(clock_timestamp() AT TIME ZONE 'America/Mexico_City', 'YYYY-MM-DD') || ' ' || ?::text)`,
          [`${quien} confirmó que ${enPalabras(1, q.mayor)} trae ${enPalabras(trae, q.menor)}`]),
        updated_at: ahora, updated_by: uid,
      });
      await this.cerrarLasCompletas(trx, id, uid);
      const fin = await this.terminarSiToca(trx, id, uid);
      const despues = (await trx(RECUENTOS).where({ id: t.id }).first('status', 'quantity')) as { status: string; quantity: string | null };
      this.logger.log(`[ICR.SEG.32] ${t.sku}: 1 ${q.mayor} trae ${trae} ${q.menor}, confirmado por ${uid}; quedó ${despues.status}.`);
      return { task_id: t.id, status: despues.status, quantity: num(despues.quantity), pending_units: faltan(paradas), repeated: false, list_closed: fin.estado === 'terminada' };
    });
    if (!r.repeated && r.status === 'hecha') this.avisar(id, r.task_id, 'hecha', null);
    return r;
  }

  /** La última captura de un producto contado por lugares: quién, cuándo y lo que Kepler tenía entonces. */
  private async ultimaParada(trx: Knex.Transaction, taskId: string): Promise<{ recounted_by: string; recounted_at: Date; book_qty: string | null; book_read_at: Date | null }> {
    return (await trx(RECUENTOS).where({ parent_id: taskId, list: LISTA_PARADA }).orderBy('recounted_at', 'desc')
      .first('recounted_by', 'recounted_at', 'book_qty', 'book_read_at')) as { recounted_by: string; recounted_at: Date; book_qty: string | null; book_read_at: Date | null };
  }

  // ── Negativos de Kepler ───────────────────────────────────────────────────────────────────

  /** `[ICR.SEG.29]` Cuántos negativos se mandarían a contar. Sólo lee, y con la misma función que los manda. */
  async negativosPorContar(countId: string, since?: string): Promise<FollowUpNegatives> {
    const id = this.folioId(countId);
    const desde = this.diaDeSalida(since);
    return this.tk.run(async (trx) => {
      const n = await this.negativosDelFolio(trx, id, desde);
      return { since: n.desde, total: n.productos.length, without_unit: n.sin_ficha, list_closed: n.lista.status !== 'abierta' };
    });
  }

  /**
   * `[ICR.SEG.29]` **Mandar a contar los negativos** (Edgar, 2026-12-30: «todo lo que esté en negativos, que se le mande a la
   * sucursal a recontar… después del inventario»). El cierre dejaba como estaba un negativo que nadie encontró, y ahí se
   * quedaba. Entran a la lista del folio; si ya había terminado, se vuelve a abrir con su plazo completo.
   *
   * ⛔ No escribe en Kepler ni cambia lo que el cierre decidió: sólo pide el conteo.
   */
  async mandarNegativos(countId: string, dto: SendNegativesDto): Promise<FollowUpNegativesSent> {
    const id = this.folioId(countId);
    const uid = this.userId();
    const desde = this.diaDeSalida(dto?.since);
    const r = await this.tk.run(async (trx) => {
      await candado13(trx, id);
      const n = await this.negativosDelFolio(trx, id, desde);
      const nombre = await this.nombres(trx, [uid, n.lista.closed_by]);
      const cierre = n.lista.status === 'abierta' ? '' : ` La lista había terminado${n.lista.closed_by ? ` (la cerró ${nombre.get(n.lista.closed_by) ?? 'alguien sin nombre'})` : ''} y se volvió a abrir.`;
      const a = await agregarNegativos(trx, id, n.productos, uid,
        `${nombre.get(uid) ?? 'Sin nombre'} mandó a contarlo: está en negativo en Kepler y tuvo salida desde el ${n.desde}.${cierre}`);
      return { ...a, enviados: n.productos.length, sin_ficha: n.sin_ficha };
    });
    this.logger.log(`[ICR.SEG.29] ${id}: ${r.enviados} negativo(s) a contar por ${uid}${r.reabierta ? '; se reabrió la lista' : ''}${r.sin_ficha ? `; ${r.sin_ficha} sin ficha` : ''}.`);
    if (r.una_tarea) this.avisar(id, r.una_tarea, 'libre', null);
    return { sent: r.enviados, without_unit: r.sin_ficha, reopened: r.reabierta, due_at: r.vence };
  }

  private diaDeSalida(since: string | undefined): string | null {
    if (since === undefined || since === null || since === '') return null;
    const d = /^\d{4}-\d{2}-\d{2}$/.test(String(since)) ? new Date(`${since}T00:00:00Z`) : null;
    if (!d || Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== since) throw new BadRequestException('La fecha va como AAAA-MM-DD.');
    if (since > todayMx()) throw new BadRequestException('La fecha no puede ser futura.');
    return since;
  }

  private async negativosDelFolio(trx: Knex.Transaction, id: string, desde: string | null) {
    const lista = (await trx(`${SEG} as s`).join('commercial.inventory_counts as c', 'c.id', 's.count_id').where({ 's.count_id': id })
      .first('s.status', 's.closed_by', 'c.warehouse_id')) as { status: string; closed_by: string | null; warehouse_id: string } | undefined;
    if (!lista) throw conflicto('SIN_LISTA', 'Este inventario no tiene lista de seguimiento: primero créala.');
    const n = await leerNegativosPorContar(trx, id, desde);
    const sucursal = await this.sucursalDe(trx, lista.warehouse_id);
    // Sin leer ninguna ficha de la sucursal no se sabe a cuál le falta la suya: entonces no se aparta ninguno.
    if (!n.productos.length || !(await this.hayFichas(trx, sucursal))) return { ...n, lista, sin_ficha: 0 };
    const unidades = await this.unidadesDelODS(trx, n.productos.map((p) => p.sku), sucursal);
    const conFicha: NegativoPorContar[] = n.productos.filter((p) => unidades.get(String(p.sku ?? '').trim())?.base);
    return { desde: n.desde, productos: conFicha, lista, sin_ficha: n.productos.length - conFicha.length };
  }

  /** ¿Se leen fichas de Kepler de esta sucursal? Una vista vacía no prueba que un producto no tenga la suya. */
  private async hayFichas(trx: Knex.Transaction, sucursal: string | null): Promise<boolean> {
    if (!sucursal) return false;
    const { rows: hay } = await trx.raw(`SELECT to_regclass(?) IS NOT NULL AS hay`, [ESCALERA]);
    if (hay?.[0]?.hay !== true) return false;
    const { rows } = await trx.raw(`SELECT EXISTS (SELECT 1 FROM ${ESCALERA} WHERE sucursal = ?) AS hay`, [sucursal]);
    return rows?.[0]?.hay === true;
  }

  /** El recuento del seguimiento de ese folio, bloqueado, con lo que hace falta para rectificarlo, sacarlo de la lista o volver a contarlo. */
  private async recuentoDelSeguimiento(trx: Knex.Transaction, countId: string, taskId: string) {
    const fila = (await trx(RECUENTOS).where({ id: taskId, count_id: countId }).whereIn('list', [...LISTAS_SEGUIMIENTO]).forUpdate()
      .first('id', 'list', 'status', 'quantity', 'book_qty', 'recounted_by', 'excluded_user_ids', 'note', 'product_id', 'item_id', 'rectified_at', 'rectified_batch_id')) as
      | { id: string; list: string; excluded_user_ids: string[] | null; note: string | null; status: string; quantity: string | null; book_qty: string | null; recounted_by: string | null; product_id: string | null; item_id: string | null; rectified_at: Date | null; rectified_batch_id: string | null }
      | undefined;
    if (!fila) throw new NotFoundException('Ese producto no está en la lista de seguimiento del folio.');
    const extra = (await trx('commercial.inventory_counts as c')
      .leftJoin('catalog.products as p', 'p.id', trx.raw('?::uuid', [fila.product_id]))
      .leftJoin('commercial.inventory_count_items as i', 'i.id', trx.raw('?::uuid', [fila.item_id]))
      .where('c.id', countId)
      .first('c.warehouse_id', trx.raw('btrim(p.sku) AS sku'), 'p.nombre as name', 'i.expected_qty')) as { warehouse_id: string; sku: string | null; name: string | null; expected_qty: string | null };
    return { ...fila, ...extra };
  }

  async misTareas(): Promise<MyFollowUpTask[]> {
    const uid = this.userId();
    return this.tk.run((trx) => this.tareasDe(trx, uid));
  }

  /**
   * **Lo que esta persona puede contar** (`[ICR.SEG.15]` R1; DS20 y DS21, Edgar 2026-12-27).
   *
   * ⛔ **Dejó de ser «lo mío».** Hasta el 2026-12-27 esto filtraba `taken_by = uid AND status = 'tomada'`: la llave
   * era la designación, así que sólo veían trabajo las una o dos personas que Prevención había designado. Ahora la
   * llave es **la sucursal** (`identity.users.warehouse_id` contra el almacén del folio) y la lista es lo que queda:
   * lo que nadie tiene, lo mío, y lo que otra persona apartó y dejó caducar (`CADUCA_LA_TOMA_EN_MINUTOS`).
   *
   * ⭐ **La ceguera viaja en el mismo WHERE**: quien contó el producto en el inventario no lo ve. Antes esto lo
   * garantizaba `repartir()`, que es lo que DS20 elimina; acá y en `tomarLaTarea` es donde vive ahora.
   */
  private async tareasDe(trx: Knex.Transaction, uid: string): Promise<MyFollowUpTask[]> {
    const folios = (await trx.raw(
      `SELECT r.count_id::text AS count_id,
              bool_or(clock_timestamp() >= h.due_at) OR NOT bool_or(r.status IN ('pendiente', 'tomada')) AS puede_terminar
         FROM ${RECUENTOS} r
         JOIN ${SEG} h ON h.count_id = r.count_id AND h.status = 'abierta'
         JOIN commercial.inventory_counts c ON c.id = r.count_id
         LEFT JOIN identity.users u ON u.id = ?::uuid
        WHERE r.list IN ('${LISTAS_SEGUIMIENTO.join("', '")}')
          AND (u.warehouse_id = c.warehouse_id OR r.taken_by = ?::uuid)
        GROUP BY r.count_id`,
      [uid, uid],
    )) as { rows: { count_id: string; puede_terminar: boolean }[] };
    // `[ICR.SEG.23]` Terminar la lista toma el candado del folio. Sólo cuando puede tocar: si cada lectura lo tomara, los
    // teléfonos de la tienda harían fila para leer (medido el 2026-12-28: 5.5 s por lista con siete personas).
    for (const f of folios.rows) if (f.puede_terminar) await this.terminarSiToca(trx, f.count_id, uid);
    const { rows } = await trx.raw(
      `SELECT d.*, w.name AS warehouse, h.due_at
         FROM (${datosDelTelefono(`r.status IN ('pendiente', 'tomada')
           AND EXISTS (SELECT 1 FROM ${SEG} a WHERE a.count_id = r.count_id AND a.status = 'abierta')
           AND (c.warehouse_id = (SELECT u.warehouse_id FROM identity.users u WHERE u.id = ?::uuid) OR r.taken_by = ?::uuid)
           AND NOT (?::uuid = ANY(coalesce(r.excluded_user_ids, '{}'::uuid[])))
           AND ${LIBRE_O_MIA}`)}) d
         JOIN ${SEG} h ON h.count_id = d.count_id::uuid AND h.status = 'abierta'
         LEFT JOIN commercial.warehouses w ON w.id = d.warehouse_id::uuid`,
      [uid, uid, uid, uid],
    );
    const filas = rows as Record<string, unknown>[];
    const porAlmacen = new Map<string, Map<string, { base: string | null; unidades: FollowUpUnit[] }>>();
    for (const w of [...new Set(filas.map((f) => String(f['warehouse_id'])))]) {
      porAlmacen.set(w, await this.unidadesDelODS(trx, filas.filter((f) => String(f['warehouse_id']) === w).map((f) => f['sku'] as string | null), await this.sucursalDe(trx, w)));
    }
    return filas
      .sort((a, b) => prioridad({ valor: num(a['variance_value']), item_id: String(a['item_id']) }, { valor: num(b['variance_value']), item_id: String(b['item_id']) }))
      .map((f) => {
        const u = porAlmacen.get(String(f['warehouse_id']))?.get(String(f['sku'] ?? '').trim()) ?? { base: null, unidades: [] };
        return {
          task_id: String(f['task_id']),
          count_id: String(f['count_id']),
          folio: String(f['folio']),
          warehouse: (f['warehouse'] as string | null) ?? null,
          kind: f['list'] === LISTA_BUSCAR ? 'buscar' : 'recontar',
          sku: (f['sku'] as string | null) ?? null,
          name: (f['product_name'] as string | null) ?? null,
          map_bins: (f['map_bins'] as string[] | null) ?? [],
          counted_bins: (f['counted_bins'] as string[] | null) ?? [],
          unit_base: u.base,
          units: u.unidades,
          due_at: iso(f['due_at']) as string,
        };
      });
  }

  /**
   * **Capturar el recuento de una tarea.** La cantidad se lleva a la unidad base de Kepler con el factor verificado de
   * la ficha (ODS) y se congela lo que Kepler tiene en ese momento: con eso Prevención rectifica. Lo asentado no se
   * cambia: repetir la misma captura (doble clic) devuelve lo mismo; otra cantidad se rechaza.
   */
  async contar(taskId: string, dto: CountFollowUpTaskDto): Promise<CountedFollowUpTask> {
    const uid = this.userId();
    if (!UUID.test(taskId ?? '')) throw new BadRequestException('task_id inválido');
    // `[ICR.SEG.13]` Una unidad o varias («1 caja + 2 paquetes»): la forma se revisa antes de abrir la transacción.
    const leida = leerCaptura(dto);
    if ('error' in leida) throw new BadRequestException(leida.error);
    // Si la lista venció, termina en su propia transacción: el rechazo de esta captura no puede deshacer el vencimiento.
    const delFolio = await this.tk.run(async (trx) => {
      const r = (await trx(RECUENTOS).where({ id: taskId }).whereIn('list', [...LISTAS_SEGUIMIENTO]).first('count_id')) as { count_id: string } | undefined;
      if (r) await this.terminarSiToca(trx, r.count_id, uid);
      return r?.count_id ?? null;
    });
    if (!delFolio) throw new NotFoundException('Esa tarea no existe.');
    return this.tk.run(async (trx) => {
      const t = await this.tareaParaContar(trx, taskId);
      // `[ICR.SEG.14]` Lo que se empezó a contar por lugar se termina por lugar: la suma la hace el recorrido.
      if (await this.tieneParadas(trx, t.id)) throw conflicto('USA_EL_RECORRIDO', 'Este producto ya lo empezaste a contar por lugar: termínalo en el recorrido.');
      const { u, captura } = await this.capturaDeLaTarea(trx, t, leida.partes);
      const { cantidad, factor } = captura;
      // `[ICR.SEG.32]` Este camino cierra el producto de una vez y un producto cerrado lleva cantidad: lo que espera una equivalencia va por lugar.
      if (cantidad === null || factor === null)
        throw conflicto('UNIDAD_SIN_EQUIVALENCIA', mensajeSinEquivalencia(u.base, captura.partes?.find((p) => p.factor === null)?.unit ?? '', u.unidades));

      // Doble clic: la misma captura devuelve lo mismo; lo asentado no se cambia. Se compara la suma en la unidad base:
      // «1 caja + 2 paquetes» repetido como «352 piezas» es la misma captura.
      if (t.status === 'hecha' && t.recounted_by === uid) {
        if (num(t.quantity) !== cantidad) throw conflicto('TAREA_YA_HECHA', 'Ese producto ya lo contaste; lo asentado no se cambia. Avisa a Prevención si te equivocaste.');
        const fin = await this.terminarSiToca(trx, t.count_id, uid);
        return this.respuesta(trx, uid, t.id, cantidad, t.qty_unit ?? captura.unidad, num(t.qty_factor) ?? factor, true, fin);
      }

      await this.listaYTareaVivas(trx, t, uid);
      const codigo = String(dto.bin_code ?? '').trim();
      const binId = codigo ? (await this.ubicacionDelAlmacen(trx, t.warehouse_id, codigo)).id : null;

      const kepler = await this.keplerAhora(trx, t.warehouse_id, t.product_id);
      const ahora = (await trx.raw('SELECT clock_timestamp() AS t')).rows[0].t as Date;
      const nota = notaDelRecuento(ahora, captura.tecleado, cantidad, u.base, codigo || null, uid);
      await trx(RECUENTOS).where({ id: t.id }).update({
        status: 'hecha',
        quantity: cantidad,
        qty_unit: captura.unidad,
        qty_factor: captura.factor,
        qty_factor_source: captura.fuente,
        bin_id: binId,
        recounted_by: uid,
        recounted_at: ahora,
        book_qty: kepler,
        book_read_at: kepler === null ? null : ahora,
        note: trx.raw(`concat_ws(chr(10), NULLIF(note, ''), ?::text)`, [nota]),
        updated_at: ahora,
        updated_by: uid,
      });
      if (kepler === null) this.logger.warn(`[ICR.SEG.3] tarea ${t.id}: contada sin leer Kepler; su rectificación queda NO MEDIDA.`);
      const despues = await this.terminarSiToca(trx, t.count_id, uid);
      const r = await this.respuesta(trx, uid, t.id, cantidad, captura.unidad, factor, false, despues);
      this.avisar(t.count_id, t.id, 'hecha', (await this.nombres(trx, [uid])).get(uid) ?? null);
      return r;
    });
  }

  // ── `[ICR.SEG.14]` El recorrido por pasillos ─────────────────────────────────────────────────────────────

  /**
   * **Mi recorrido**: mis tareas vivas y los pasos en orden (toda la tienda, luego la bodega, pasillo por pasillo; al
   * final «Lo que no tiene lugar»), con lo que ya conté en cada lugar. Las paradas salen del mapa al leer (`recorrido.ts`).
   */
  async miRecorrido(): Promise<MyFollowUpRoute> {
    const uid = this.userId();
    await this.buscarNegativosAlAbrir(uid);
    return this.tk.run(async (trx) => {
      await this.deUnaEnUna(trx, uid);
      return this.conElSiguienteApartado(trx, uid, await this.recorridoDe(trx, uid), true);
    });
  }

  /**
   * ⛔⛔ `[ICR.SEG.26]` **Lo que pide UNA persona se atiende de una en una.**
   *
   * Medido el 2026-12-29 en Padre Hidalgo: la pantalla mostró un producto y lo cambió por otro sola; la persona guardó en
   * el segundo las 16 piezas del primero. El teléfono aparta lo que muestra y a la vez vuelve a pedir el recorrido (oye el
   * aviso de su propio conteo). Apartar tenía la fila bloqueada, el `SKIP LOCKED` de abajo se la saltaba creyéndola de
   * otra persona, y le daba el siguiente. Entre personas distintas nadie espera: el candado es por persona.
   * ⛔ Va ANTES que cualquier otro candado de la transacción, o dos peticiones se esperarían una a la otra.
   */
  private async deUnaEnUna(trx: Knex.Transaction, uid: string): Promise<void> {
    await trx.raw(`SELECT pg_advisory_xact_lock(hashtextextended(?, 0))`, [`icr-seguimiento-persona:${uid}`]);
  }

  /**
   * ⛔⛔ `[ICR.SEG.22]` **El producto se aparta ANTES de mostrarlo** (DS21), en la misma transacción que arma la ruta.
   *
   * Hasta el 2026-12-28 lo pedía el teléfono después de pintarlo. Medido ese día en prod: la ruta tarda 3.3 s en
   * promedio y hasta 10 s, y en ese hueco el mismo producto se le mostraba a dos personas; si la petición de apartar
   * fallaba (la API se reinició dos veces), nadie la repetía. Aquí el hueco no existe, tampoco para un teléfono viejo.
   *
   * Primero lo que la persona ya trae en la mano (lo último que apartó y no ha contado); si no, el primero libre de su
   * recorrido. `SKIP LOCKED` hace que dos personas a la vez reciban dos productos, sin esperarse.
   *
   * `esRecarga` = la persona no acaba de contar: se queda en lo último que se le mostró, aunque ya tenga un lugar contado
   * (`[ICR.SEG.26]`). Al guardar sí se avanza: lo que tiene un lugar contado espera su turno en el orden del pasillo (DS14).
   */
  private async conElSiguienteApartado(trx: Knex.Transaction, uid: string, ruta: MyFollowUpRoute, esRecarga = false): Promise<MyFollowUpRoute> {
    const orden = ordenDeAtencion(ruta.steps);
    if (!orden.length) return ruta;
    const enMano = (await trx(`${RECUENTOS} as r`)
      .whereRaw('r.id = ANY(?::uuid[])', [orden])
      .where({ 'r.taken_by': uid, 'r.status': 'tomada' })
      .modify((q) => {
        if (!esRecarga) void q.whereNotExists(trx(`${RECUENTOS} as h`).select(trx.raw('1')).whereRaw('h.parent_id = r.id').where('h.list', LISTA_PARADA));
      })
      .orderBy('r.taken_at', 'desc')
      .first('r.id')) as { id: string } | undefined;
    const candidatas = enMano ? [String(enMano.id), ...orden.filter((id) => id !== String(enMano.id))] : orden;
    const { rows } = (await trx.raw(
      `UPDATE ${RECUENTOS} t
          SET status = 'tomada', taken_by = ?::uuid, taken_at = clock_timestamp(), updated_at = clock_timestamp(), updated_by = ?::uuid
        WHERE t.id = (SELECT r.id
                        FROM ${RECUENTOS} r
                        JOIN unnest(?::uuid[]) WITH ORDINALITY AS o(id, n) ON o.id = r.id
                       WHERE r.status IN ('pendiente', 'tomada')
                         AND NOT (?::uuid = ANY(coalesce(r.excluded_user_ids, '{}'::uuid[])))
                         AND ${LIBRE_O_MIA}
                       ORDER BY o.n
                       LIMIT 1
                         FOR UPDATE OF r SKIP LOCKED)
        RETURNING t.id::text AS id`,
      [uid, uid, candidatas, uid, uid],
    )) as { rows: { id: string }[] };
    const apartado = rows[0]?.id ?? null;
    // Las que iban antes y no se pudieron apartar las ganó otra persona mientras se armaba esta ruta.
    const ajenas = new Set(apartado ? candidatas.slice(0, candidatas.indexOf(apartado)) : candidatas);
    return { ...ruta, tasks: ruta.tasks.filter((t) => !ajenas.has(t.task_id)), steps: rutaConElApartado(ruta.steps, apartado, ajenas) };
  }

  private async recorridoDe(trx: Knex.Transaction, uid: string): Promise<MyFollowUpRoute> {
    const tasks = await this.tareasDe(trx, uid);
    if (!tasks.length) return { tasks, steps: [], counted: [] };
    const counted = await this.paradasContadas(trx, tasks.map((t) => t.task_id));
    const almacenes = (await trx('commercial.inventory_counts').whereIn('id', [...new Set(tasks.map((t) => t.count_id))]).select('id', 'warehouse_id')) as { id: string; warehouse_id: string }[];
    const almacenDe = new Map(almacenes.map((a) => [String(a.id), String(a.warehouse_id)]));
    const steps: FollowUpRouteStep[] = [];
    const folios = [...new Set(tasks.map((t) => t.count_id))];
    for (const c of folios) {
      const delFolio = tasks.filter((t) => t.count_id === c);
      const mapa = await this.mapaDelAlmacen(trx, almacenDe.get(c) ?? '', delFolio.flatMap((t) => [...t.map_bins, ...(t.counted_bins ?? [])]));
      for (const p of armarRecorrido(delFolio, mapa, counted)) {
        steps.push({
          key: folios.length > 1 ? `${delFolio[0].folio}:${p.clave}` : p.clave,
          zone: p.zona,
          aisle: p.pasillo,
          stops: p.paradas.map((s) => ({ bin_code: s.bin_code, task_ids: s.task_ids })),
        });
      }
    }
    return { tasks, steps, counted };
  }

  /** Las ubicaciones del mapa del almacén que nombran las tareas, con su zona, pasillo y orden de recorrido. */
  private async mapaDelAlmacen(trx: Knex.Transaction, warehouseId: string, codigos: readonly string[]): Promise<Map<string, UbicacionDelMapa>> {
    const llaves = [...new Set(codigos.map((c) => String(c ?? '').trim().toUpperCase()).filter(Boolean))];
    if (!warehouseId || !llaves.length) return new Map();
    const filas = (await trx('commercial.warehouse_bins')
      .where({ warehouse_id: warehouseId })
      .whereRaw('upper(btrim(code)) = ANY(?)', [llaves])
      .select('code', 'zona', 'pasillo', 'pick_sequence')) as { code: string; zona: string | null; pasillo: string | null; pick_sequence: number | null }[];
    return indexarMapa(filas.map((f) => ({ code: String(f.code).trim(), zona: f.zona, pasillo: f.pasillo, pick_sequence: f.pick_sequence === null ? null : Number(f.pick_sequence) })));
  }

  private async paradasContadas(trx: Knex.Transaction, taskIds: readonly string[]): Promise<FollowUpCountedStop[]> {
    if (!taskIds.length) return [];
    const filas = (await trx(`${RECUENTOS} as r`)
      .leftJoin('commercial.warehouse_bins as b', 'b.id', 'r.bin_id')
      .where('r.list', LISTA_PARADA)
      .whereIn('r.parent_id', [...taskIds])
      .orderBy('r.recounted_at')
      .select('r.parent_id', 'b.code', 'r.quantity', 'r.qty_unit', 'r.qty_factor_source', 'r.recounted_by')) as
      { parent_id: string; code: string | null; quantity: string | null; qty_unit: string; qty_factor_source: string | null; recounted_by: string }[];
    return filas.map((f) => ({
      task_id: String(f.parent_id),
      bin_code: f.code === null ? null : String(f.code).trim(),
      quantity: num(f.quantity),
      unit: f.qty_unit,
      unit_factor_source: f.qty_factor_source,
      counted_by: String(f.recounted_by),
    }));
  }

  private async tieneParadas(trx: Knex.Transaction, taskId: string): Promise<boolean> {
    const f = (await trx(RECUENTOS).where({ parent_id: taskId, list: LISTA_PARADA }).first('id')) as { id: string } | undefined;
    return !!f;
  }

  /**
   * **Contar un producto en una parada del recorrido** (DS13). Lo contado se guarda como parada (fila hija de la tarea,
   * sin `item_id`), con lo que Kepler tiene en ese momento. La tarea cierra en cuanto se cuentan todos sus lugares, con su
   * suma en la unidad base y Kepler de su última parada (DS18, DS24; `cerrarLasCompletas`). Cada parada guarda su propia lectura para que Prevención vea si Kepler se movió.
   *
   * `bin_code` en nulo = «Lo que no tiene lugar»: sólo para un producto sin ubicación en el mapa (DS15). Una ubicación
   * que no está en el mapa del producto es «lo vi en otro lugar»: se suma, pero no reemplaza a las del mapa.
   * Doble clic: la misma parada con la misma suma devuelve lo mismo; otra suma se rechaza.
   *
   * `[ICR.SEG.31]` Con `also`, el producto se guarda en todas sus ubicaciones a la vez, en esta transacción (Edgar, 2026-12-31: «me
   * manda a tienda pero yo sé que existe en bodega»). ⛔ Una por una no servía: al guardar el último lugar del mapa el producto
   * cierra (DS24) y la bodega ya no se podía agregar.
   *
   * `[ICR.SEG.32]` En una unidad que la ficha no tiene, el lugar queda contado como se encontró y con la cantidad vacía; el producto no
   * cierra hasta que Prevención confirma cuánto trae (`confirmarUnidad`).
   */
  async contarParada(taskId: string, dto: CountFollowUpStopDto): Promise<CountedFollowUpStop> {
    const uid = this.userId();
    if (!UUID.test(taskId ?? '')) throw new BadRequestException('task_id inválido');
    const leida = leerCaptura(dto);
    if ('error' in leida) throw new BadRequestException(leida.error);
    const codigo = dto.bin_code === null || dto.bin_code === undefined ? null : String(dto.bin_code).trim() || null;
    const otras = leerOtrasUbicaciones(dto.also);
    if ('error' in otras) throw new BadRequestException(otras.error);
    const delFolio = await this.tk.run(async (trx) => {
      const r = (await trx(RECUENTOS).where({ id: taskId }).whereIn('list', [...LISTAS_SEGUIMIENTO]).first('count_id')) as { count_id: string } | undefined;
      if (r) await this.terminarSiToca(trx, r.count_id, uid);
      return r?.count_id ?? null;
    });
    if (!delFolio) throw new NotFoundException('Esa tarea no existe.');

    return this.tk.run(async (trx) => {
      await this.deUnaEnUna(trx, uid);
      const t = await this.tareaParaContar(trx, taskId);
      const { u, captura, convertir } = await this.capturaDeLaTarea(trx, t, leida.partes);
      const bin = codigo ? await this.ubicacionDelAlmacen(trx, t.warehouse_id, codigo) : null;
      const lugares: { bin: { id: string; code: string } | null; captura: CapturaEnBase }[] = [{ bin, captura }];
      for (const o of otras.lugares) {
        const b = await this.ubicacionDelAlmacen(trx, t.warehouse_id, o.codigo);
        if (lugares.some((x) => x.bin?.id === b.id)) throw conflicto('UBICACION_REPETIDA', `La ubicación ${b.code} viene dos veces: anota ahí todo lo que hay.`);
        lugares.push({ bin: b, captura: convertir(o.partes) });
      }

      // Doble clic: la parada ya está. Misma suma en la unidad base = la misma captura.
      const yaEstan = (await trx(`${RECUENTOS} as r`).where({ 'r.parent_id': t.id, 'r.list': LISTA_PARADA })
        .select('r.bin_id', 'r.quantity', 'r.qty_unit', 'r.qty_factor', 'r.recounted_by', trx.raw(QTY_PARTS))) as
        { bin_id: string | null; quantity: string | null; qty_unit: string; qty_factor: string | null; recounted_by: string; qty_parts: ParteGuardada[] | null }[];
      const yaDe = (b: { id: string } | null) => yaEstan.find((x) => (x.bin_id ?? null) === (b?.id ?? null));
      for (const l of lugares) {
        const ya = yaDe(l.bin);
        if (ya && (ya.recounted_by !== uid || !mismaCaptura({ quantity: num(ya.quantity), qty_parts: ya.qty_parts }, l.captura)))
          throw conflicto('PARADA_YA_CONTADA', `Ese producto ya está contado en ${l.bin && l.bin !== bin ? l.bin.code : 'este lugar'}; lo asentado no se cambia. Avisa a Prevención si te equivocaste.`);
      }
      const nuevos = lugares.filter((l) => !yaDe(l.bin));
      if (!nuevos.length) {
        const ya = yaDe(bin) as (typeof yaEstan)[number];
        return this.respuestaDeParada(trx, uid, t, codigo, num(ya.quantity), ya.qty_unit, num(ya.qty_factor), true);
      }

      await this.listaYTareaVivas(trx, t, uid, true);
      const tarea = { task_id: t.id, ...(await this.ubicacionesDelProducto(trx, t)) };
      const mapa = await this.mapaDelAlmacen(trx, t.warehouse_id, [...tarea.map_bins, ...tarea.counted_bins]);
      if (codigo === null && paradasDeLaTarea(tarea, mapa)[0] !== null)
        throw conflicto('PARADA_CON_LUGAR', 'Este producto tiene lugar en el mapa: cuéntalo en su ubicación.');

      const kepler = await this.keplerAhora(trx, t.warehouse_id, t.product_id);
      const ahora = (await trx.raw('SELECT clock_timestamp() AS t')).rows[0].t as Date;
      const notaDe = (l: (typeof lugares)[number]) => notaDelRecuento(ahora, l.captura.tecleado, l.captura.cantidad, u.base, l.bin?.code ?? null, uid);
      const nota = nuevos.map(notaDe).join('\n');
      await trx(RECUENTOS).insert(nuevos.map((l) => ({
        tenant_id: trx.raw('public.current_tenant_id()'),
        count_id: t.count_id,
        list: LISTA_PARADA,
        parent_id: t.id,
        bin_id: l.bin?.id ?? null,
        status: 'hecha',
        quantity: l.captura.cantidad,
        qty_unit: l.captura.unidad,
        qty_factor: l.captura.factor,
        qty_factor_source: l.captura.fuente,
        ...(l.captura.partes ? { qty_parts: JSON.stringify(l.captura.partes) } : {}),
        recounted_by: uid,
        recounted_at: ahora,
        book_qty: kepler,
        book_read_at: kepler === null ? null : ahora,
        note: notaDe(l),
        created_by: uid,
        created_at: ahora,
        updated_by: uid,
        updated_at: ahora,
      })));
      // La nota de la tarea lleva cada parada en el formato de siempre: Prevención la lee en «Qué pasó» sin cambiar nada.
      await trx(RECUENTOS).where({ id: t.id }).update({ note: trx.raw(`concat_ws(chr(10), NULLIF(note, ''), ?::text)`, [nota]), updated_at: ahora, updated_by: uid });

      // DS24 (Edgar, 28-dic; reemplaza a DS19): el producto cierra en cuanto se cuentan todos sus lugares. Se cierran los
      // completos del folio y no sólo éste, para que cierre también lo que alguien dejó completo con la regla anterior.
      await this.cerrarLasCompletas(trx, t.count_id, uid);
      const r = await this.respuestaDeParada(trx, uid, t, bin?.code ?? null, captura.cantidad, captura.unidad, captura.factor, false);
      this.avisar(t.count_id, t.id, r.task.status === 'hecha' ? 'hecha' : 'tomada', (await this.nombres(trx, [uid])).get(uid) ?? null);
      return r;
    });
  }

  private async respuestaDeParada(
    trx: Knex.Transaction, uid: string, t: TareaParaContar, binCode: string | null, cantidad: number | null, unidad: string, factor: number | null, repetida: boolean,
  ): Promise<CountedFollowUpStop> {
    const tarea = (await trx(RECUENTOS).where({ id: t.id }).first('status', 'quantity')) as { status: string; quantity: string | null };
    const tarea_ = { task_id: t.id, ...(await this.ubicacionesDelProducto(trx, t)) };
    const pendientes = paradasQueFaltan(tarea_, await this.mapaDelAlmacen(trx, t.warehouse_id, [...tarea_.map_bins, ...tarea_.counted_bins]), await this.paradasContadas(trx, [t.id]));
    const fin = await this.terminarSiToca(trx, t.count_id, uid);
    return {
      stop: { task_id: t.id, bin_code: binCode, quantity: cantidad, unit: unidad, unit_factor: factor, repeated: repetida },
      task: { status: tarea.status, quantity: tarea.status === 'hecha' ? num(tarea.quantity) : null, pending_stops: tarea.status === 'hecha' ? [] : pendientes },
      list: fin.estado === 'terminada' ? { status: 'terminada', close_reason: fin.motivo } : { status: 'abierta', close_reason: null },
      route: await this.conElSiguienteApartado(trx, uid, await this.recorridoDe(trx, uid)),
    };
  }

  /**
   * **Cerrar los productos completos** (DS24, Edgar, 28-dic): los que ya tienen contados todos sus lugares, con la suma en
   * la unidad base y lo que Kepler tenía en su última parada. Los incompletos siguen vivos: una suma a medias se leería
   * como faltante.
   *
   * Hasta el 2026-12-28 cerraban cuando la persona terminaba su recorrido (DS19). Con DS20 ese recorrido pasó a ser la
   * lista de toda la sucursal: en 8 Esquinas había 25 productos completos y Prevención leía «0 de 241».
   *
   * `[ICR.SEG.32]` ⛔ Un lugar contado en una unidad sin equivalencia tiene la cantidad vacía: sumarla como cero sería un faltante falso.
   */
  private async cerrarLasCompletas(trx: Knex.Transaction, countId: string, actor: string | null): Promise<number> {
    const tareas = (await trx(`${RECUENTOS} as r`)
      .join('commercial.inventory_counts as c', 'c.id', 'r.count_id')
      .leftJoin('catalog.products as p', 'p.id', 'r.product_id')
      .whereIn('r.list', [...LISTAS_SEGUIMIENTO])
      .where({ 'r.status': 'tomada', 'r.count_id': countId })
      .whereRaw(`EXISTS (SELECT 1 FROM ${RECUENTOS} s WHERE s.parent_id = r.id AND s.list = ?)`, [LISTA_PARADA])
      .select(
        'r.id', 'r.count_id', 'r.product_id', 'r.status', 'r.taken_by', 'r.recounted_by', 'r.quantity', 'r.qty_unit', 'r.qty_factor', 'c.warehouse_id', trx.raw('btrim(p.sku) AS sku'),
      )) as TareaParaContar[];
    if (!tareas.length) return 0;
    // Se lee todo junto: esto corre en cada conteo, y una lectura por producto volvería a hacer esperar a la persona.
    const ids = tareas.map((t) => t.id);
    const lugares = new Map(((await trx.raw(datosDelTelefono('r.id = ANY(?::uuid[])'), [ids])).rows as { task_id: string; map_bins: string[] | null; counted_bins: string[] | null }[])
      .map((f) => [f.task_id, { map_bins: f.map_bins ?? [], counted_bins: f.counted_bins ?? [] }]));
    const mapa = await this.mapaDelAlmacen(trx, tareas[0].warehouse_id, [...lugares.values()].flatMap((l) => [...l.map_bins, ...l.counted_bins]));
    const todas = await this.paradasContadas(trx, ids);
    let cerradas = 0;
    for (const t of tareas) {
      const contadas = todas.filter((p) => p.task_id === t.id);
      if (contadas.some((p) => p.quantity === null)) continue;
      if (paradasQueFaltan({ task_id: t.id, ...(lugares.get(t.id) ?? { map_bins: [], counted_bins: [] }) }, mapa, contadas).length) continue;
      const u = (await this.unidadesDelODS(trx, [t.sku], await this.sucursalDe(trx, t.warehouse_id))).get(String(t.sku ?? '').trim());
      if (!u?.base) {
        this.logger.warn(`[ICR.SEG.14] tarea ${t.id}: completa pero sin ficha de Kepler en la sucursal; sigue viva para Prevención.`);
        continue;
      }
      const ultima = await this.ultimaParada(trx, t.id);
      const fuentes = new Set(contadas.map((p) => p.unit_factor_source));
      const n = await trx(RECUENTOS).where({ id: t.id, status: 'tomada' }).update({
        status: 'hecha',
        quantity: redondear(contadas.reduce((s, p) => s + (p.quantity as number), 0)),
        qty_unit: u.base,
        qty_factor: 1,
        qty_factor_source: fuentes.has('prevencion') ? 'prevencion' : fuentes.size === 1 && fuentes.has('nativa') ? 'nativa' : 'erp_resuelto',
        recounted_by: ultima.recounted_by,
        recounted_at: ultima.recounted_at,
        book_qty: ultima.book_qty,
        book_read_at: ultima.book_read_at,
        updated_at: trx.raw('clock_timestamp()'),
        updated_by: actor ?? ultima.recounted_by,
      });
      if (n && ultima.book_qty === null) this.logger.warn(`[ICR.SEG.14] tarea ${t.id}: cerró sin leer Kepler; su rectificación queda NO MEDIDA.`);
      cerradas += n;
    }
    return cerradas;
  }

  /**
   * La lista termina si toca (`seguimiento.db`). Si ya venció, antes cierra lo que quedó completo (DS24).
   */
  private async terminarSiToca(trx: Knex.Transaction, countId: string, actor: string | null): Promise<Awaited<ReturnType<typeof terminarLaListaSiToca>>> {
    await candado13(trx, countId);
    const h = (await trx(SEG).where({ count_id: countId }).first('status', trx.raw('(clock_timestamp() >= due_at) AS vencio'))) as
      | { status: string; vencio: boolean }
      | undefined;
    if (h?.status === 'abierta' && h.vencio) await this.cerrarLasCompletas(trx, countId, actor);
    // `[ICR.SEG.30]` Antes de terminar, los negativos que salieron mientras se contaba.
    if (h?.status === 'abierta' && !h.vencio) {
      const viva = await trx(RECUENTOS).where({ count_id: countId }).whereIn('list', [...LISTAS_SEGUIMIENTO]).whereIn('status', VIVAS).first('id');
      if (!viva) await this.entranSolos(trx, countId);
    }
    return terminarLaListaSiToca(trx, countId, actor);
  }

  // ── `[ICR.SEG.30]` Los negativos entran solos ─────────────────────────────────────────────────────────────

  /** Cuándo se buscaron por última vez, por folio. En memoria a propósito: si se pierde, sólo se busca una vez de más. */
  private readonly negativosBuscados = new Map<string, number>();

  /**
   * **Al abrir la lista en la sucursal** (Edgar, 2026-12-31: «siempre hay que mandar a re-contar a sus negativos»). Sin cron: lo dispara
   * quien va a contar, y como mucho cada `NEGATIVOS_CADA_MIN` por folio, porque cada aviso hace que todos los teléfonos la vuelvan a pedir.
   *
   * ⛔ Nunca impide contar: si falla, queda en la bitácora y la lista se abre como estaba.
   */
  private async buscarNegativosAlAbrir(uid: string): Promise<void> {
    try {
      const folios = await this.tk.run(async (trx) => (await trx(`${SEG} as h`)
        .join('commercial.inventory_counts as c', 'c.id', 'h.count_id').join('identity.users as u', 'u.warehouse_id', 'c.warehouse_id')
        .where({ 'u.id': uid, 'h.status': 'abierta' }).whereRaw('clock_timestamp() < h.due_at').select('h.count_id')) as { count_id: string }[]);
      for (const { count_id: id } of folios) {
        const antes = this.negativosBuscados.get(id) ?? 0;
        if (Date.now() - antes < NEGATIVOS_CADA_MIN * 60_000) continue;
        this.negativosBuscados.set(id, Date.now());
        // Se pregunta sin candado; sólo si falta alguno se toma, para no detener a quien está guardando un conteo.
        if (!(await this.tk.run((trx) => desdeCuandoHayNegativosNuevos(trx, id)))) continue;
        const una = await this.tk.run(async (trx) => {
          await candado13(trx, id);
          return this.entranSolos(trx, id);
        });
        if (una) this.avisar(id, una, 'libre', null);
      }
    } catch (e) {
      this.logger.warn(`[ICR.SEG.30] no se pudieron buscar los negativos nuevos: ${(e as Error).message}`);
    }
  }

  /**
   * **Entran a la lista los negativos que le faltan**, con el candado del folio puesto. Devuelve una de sus tareas, o `null` si no entró
   * ninguno. Cada producto entra una sola vez por lista. ⛔ El que el inventario sí encontró espera a que su ajuste llegue a Kepler.
   *
   * En un punto de guardado: si la búsqueda falla, el conteo que la disparó se guarda igual.
   */
  private async entranSolos(trx: Knex.Transaction, id: string): Promise<string | null> {
    try {
      return await trx.transaction(async (sp) => {
        const desde = await desdeCuandoHayNegativosNuevos(sp, id);
        if (!desde) return null;
        const n = await this.negativosDelFolio(sp, id, desde);
        if (negativosApagados(await this.sucursalDe(sp, n.lista.warehouse_id))) return null;
        const enKepler = n.productos.some((p) => p.lista !== LISTA_BUSCAR) && (await elAjusteYaEstaEnKepler(sp, id));
        const entran = n.productos.filter((p) => p.lista === LISTA_BUSCAR || enKepler);
        if (!entran.length) return null;
        const a = await agregarNegativos(sp, id, entran, null, `Entró solo: está en negativo en Kepler y tuvo salida desde el ${desde}, después del inventario.`);
        this.logger.log(`[ICR.SEG.30] ${id}: ${entran.length} negativo(s) entraron solos a la lista.`);
        return a.una_tarea;
      });
    } catch (e) {
      this.logger.warn(`[ICR.SEG.30] ${id}: no se pudieron agregar los negativos nuevos: ${(e as Error).message}`);
      return null;
    }
  }

  /** Dónde dice el mapa que está el producto de la tarea (la misma columna que ve la persona en su lista). */
  /**
   * `[ICR.SEG.19]` Los lugares de un producto, en UNA sola función para las tres lecturas que escriben (la lista,
   * capturar una parada y el cierre de la tarea). Si cada una los sacara por su lado, un producto podría cerrar
   * con reglas distintas a las que vio la persona.
   */
  private async ubicacionesDelProducto(trx: Knex.Transaction, t: TareaParaContar): Promise<{ map_bins: string[]; counted_bins: string[] }> {
    const f = (await trx.raw(datosDelTelefono('r.id = ?::uuid'), [t.id])).rows[0] as
      | { map_bins: string[] | null; counted_bins: string[] | null } | undefined;
    return { map_bins: f?.map_bins ?? [], counted_bins: f?.counted_bins ?? [] };
  }

  // ── Piezas que comparten contar() y contarParada() ───────────────────────────────────────────────────────

  /** La tarea a contar, con el candado del folio puesto (antes que la fila, en el mismo orden que designar). */
  private async tareaParaContar(trx: Knex.Transaction, taskId: string): Promise<TareaParaContar> {
    const t = (await trx(`${RECUENTOS} as r`)
      .join('commercial.inventory_counts as c', 'c.id', 'r.count_id')
      .leftJoin('catalog.products as p', 'p.id', 'r.product_id')
      .where('r.id', taskId)
      .whereIn('r.list', [...LISTAS_SEGUIMIENTO])
      .first('r.id', 'r.count_id', 'r.product_id', 'r.status', 'r.taken_by', 'r.recounted_by', 'r.quantity', 'r.qty_unit', 'r.qty_factor', 'c.warehouse_id', trx.raw('btrim(p.sku) AS sku'))) as
      | TareaParaContar
      | undefined;
    if (!t) throw new NotFoundException('Esa tarea no existe.');
    await candado13(trx, t.count_id);
    return t;
  }

  /**
   * La unidad y su factor, de la ficha de Kepler de la sucursal (ODS) y de lo que Prevención ya confirmó de este producto; cada parte con
   * su factor, la suma en la base. `convertir` sirve para los demás lugares de la misma captura.
   */
  private async capturaDeLaTarea(trx: Knex.Transaction, t: TareaParaContar, partes: readonly ParteContada[]) {
    const sucursal = await this.sucursalDe(trx, t.warehouse_id);
    const u = (await this.unidadesDelODS(trx, [t.sku], sucursal)).get(String(t.sku ?? '').trim());
    if (!u?.base) throw conflicto('SIN_FICHA_EN_KEPLER', 'Este producto no tiene ficha de Kepler en la sucursal: no se puede saber en qué unidad se cuenta. Avisa a Prevención.');
    const base = u.base;
    const contadas = (await trx(`${RECUENTOS} as r`).where({ 'r.parent_id': t.id, 'r.list': LISTA_PARADA }).select(trx.raw(QTY_PARTS))) as { qty_parts: ParteGuardada[] | null }[];
    const confirmadas = new Map(contadas.flatMap((x) => x.qty_parts ?? []).filter((p) => p.factor !== null && !!p.confirmed_by).map((p) => [p.unit, p]));
    const convertir = (ps: readonly ParteContada[]): CapturaEnBase => {
      const c = capturaEnBase(ps, base, u.unidades, confirmadas);
      if ('sinEquivalencia' in c) throw conflicto('UNIDAD_SIN_EQUIVALENCIA', c.sinEquivalencia);
      return c;
    };
    return { u: { ...u, base }, captura: convertir(partes), convertir };
  }

  /**
   * **La lista sigue abierta y el producto queda apartado a mi nombre**; las dos filas quedan bloqueadas hasta el final.
   *
   * ⛔ **Cambió el 2026-12-27 (`[ICR.SEG.15]` R1, DS20 y DS21).** Antes exigía que la tarea YA estuviera a tu nombre
   * y, si no, rechazaba con `TAREA_NO_ES_TUYA`: con la designación eliminada eso rechazaría a todo el mundo. Ahora, si
   * el producto está libre, **se toma aquí mismo**, dentro de la transacción y con la fila bloqueada
   * (`tomarLaTarea`), así que contar sin haber pasado por `POST :taskId/take` sigue funcionando. Lo que no cambia es
   * la regla: **para escribir, el producto tiene que estar a tu nombre**.
   */
  private async listaYTareaVivas(trx: Knex.Transaction, t: TareaParaContar, uid: string, porLugar = false): Promise<void> {
    const h = (await trx(SEG).where({ count_id: t.count_id }).forUpdate().first('status', 'close_reason')) as { status: string; close_reason: string | null } | undefined;
    if (!h || h.status !== 'abierta') throw conflicto('LISTA_TERMINADA', h?.close_reason === 'vencio_el_plazo' ? 'La lista venció: ya no se cuenta.' : 'La lista ya terminó.');
    const viva = (await trx(RECUENTOS).where({ id: t.id }).forUpdate().first('status', 'taken_by')) as { status: string; taken_by: string | null };
    if (viva.status === 'cancelada') throw conflicto('TAREA_CANCELADA', 'Esa tarea se canceló. Pide la lista de nuevo.');
    if (porLugar && viva.status === 'hecha') throw conflicto('TAREA_YA_HECHA', 'Ese producto ya lo contaste; lo asentado no se cambia. Avisa a Prevención si te equivocaste.');
    if (viva.status === 'tomada' && viva.taken_by === uid) return;
    await this.tomarLaTarea(trx, t.id, uid, t.warehouse_id);
  }

  /**
   * **El alcance de DS20: esta persona trabaja en esta sucursal.** Sale del servidor, nunca de lo que mande el
   * teléfono. Quien ya tiene la tarea a su nombre pasa igual: así una persona designada antes del 2026-12-27 —o
   * alguien sin sucursal anotada en el padrón, que son 3 almacenistas activos— no se queda sin poder terminar.
   */
  private async esDeLaSucursal(trx: Knex.Transaction, uid: string, warehouseId: string, taskId: string): Promise<boolean> {
    const { rows } = await trx.raw(
      `SELECT EXISTS (SELECT 1 FROM identity.users WHERE id = ?::uuid AND warehouse_id = ?::uuid)
           OR EXISTS (SELECT 1 FROM ${RECUENTOS} WHERE id = ?::uuid AND taken_by = ?::uuid) AS ok`,
      [uid, warehouseId, taskId, uid],
    );
    return rows?.[0]?.ok === true;
  }

  /**
   * **Apartar un producto** (DS21, Edgar 2026-12-27): el primero que lo abre lo toma, y los demás dejan de verlo.
   * Si no lo cuenta, caduca solo a los `CADUCA_LA_TOMA_EN_MINUTOS` y vuelve a la bolsa.
   *
   * La fila se bloquea antes de decidir (`forUpdate`), así que dos personas que aprietan a la vez se ordenan: la
   * segunda lee el `taken_by` de la primera y recibe su 409 **con el nombre de quien lo tiene**, no un rechazo mudo.
   * El `UPDATE` repite la condición de todas formas: si alguien llama a esto sin el bloqueo, sigue sin poder pisar.
   *
   * ⭐ La ceguera va en la misma decisión: quien contó el producto en el inventario no lo puede tomar.
   */
  private async tomarLaTarea(trx: Knex.Transaction, taskId: string, uid: string, warehouseId: string): Promise<void> {
    const f = (await trx(RECUENTOS).where({ id: taskId }).forUpdate()
      .first('status', 'taken_by', 'taken_at', 'excluded_user_ids')) as
      { status: string; taken_by: string | null; taken_at: Date | null; excluded_user_ids: string[] | null } | undefined;
    if (!f) throw new NotFoundException('Esa tarea no existe.');
    if (!(await this.esDeLaSucursal(trx, uid, warehouseId, taskId)))
      throw new ForbiddenException('Ese producto es de otra sucursal.');
    const ahora = (await trx.raw('SELECT clock_timestamp() AS t')).rows[0].t as Date;
    const r = sePuedeTomar(f, uid, ahora, (await this.tieneParadas(trx, taskId)) ? CADUCA_LO_EMPEZADO_EN_MINUTOS : CADUCA_LA_TOMA_EN_MINUTOS);
    if (!r.puede) {
      if (r.porque === 'no_esta_viva')
        throw conflicto('TAREA_YA_HECHA', 'Ese producto ya está contado; lo asentado no se cambia. Avisa a Prevención si te equivocaste.');
      if (r.porque === 'la_contaste_en_el_inventario')
        throw conflicto('LO_CONTASTE_TU', 'Este producto lo contaste tú en el inventario: lo tiene que recontar otra persona.');
      const quien = (await this.nombres(trx, [f.taken_by])).get(String(f.taken_by)) ?? null;
      throw conflicto('LO_TIENE_OTRA_PERSONA', `Ese producto lo está contando ${quien ?? 'otra persona'}. Sigue con el siguiente.`);
    }
    const n = await trx(`${RECUENTOS} as r`).where('r.id', taskId).whereIn('r.status', ['pendiente', 'tomada'])
      .whereRaw(`NOT (?::uuid = ANY(coalesce(r.excluded_user_ids, '{}'::uuid[])))`, [uid])
      .whereRaw(LIBRE_O_MIA, [uid])
      .update({ status: 'tomada', taken_by: uid, taken_at: ahora, updated_at: ahora, updated_by: uid });
    if (n !== 1) throw conflicto('LO_TIENE_OTRA_PERSONA', 'Ese producto lo acaba de tomar otra persona. Sigue con el siguiente.');
  }

  /** `POST follow-up-tasks/:taskId/take` — apartar el producto antes de caminar hasta él (DS21). */
  async tomar(taskId: string): Promise<MyFollowUpTask[]> {
    const uid = this.userId();
    if (!UUID.test(taskId ?? '')) throw new BadRequestException('task_id inválido');
    return this.tk.run(async (trx) => {
      await this.deUnaEnUna(trx, uid);
      const t = await this.tareaParaContar(trx, taskId);
      const h = (await trx(SEG).where({ count_id: t.count_id }).forUpdate().first('status', 'close_reason')) as { status: string; close_reason: string | null } | undefined;
      if (!h || h.status !== 'abierta') throw conflicto('LISTA_TERMINADA', h?.close_reason === 'vencio_el_plazo' ? 'La lista venció: ya no se cuenta.' : 'La lista ya terminó.');
      await this.tomarLaTarea(trx, taskId, uid, t.warehouse_id);
      const mias = await this.tareasDe(trx, uid);
      // `[ICR.SEG.23]` Si ya era suyo no hay novedad. Cada aviso hace que TODOS los teléfonos vuelvan a pedir su lista.
      if (!(t.status === 'tomada' && t.taken_by === uid)) this.avisar(t.count_id, taskId, 'tomada', (await this.nombres(trx, [uid])).get(uid) ?? null);
      return mias;
    });
  }

  /**
   * `GET follow-up-tasks/:taskId/places` — `[ICR.SEG.31]` Las ubicaciones de la sucursal del producto, para agregar otra sin escribir un
   * código que no existe. Son las mismas que acepta `ubicacionDelAlmacen`: si aquí faltara una, el teléfono rechazaría un lugar bueno.
   */
  async lugares(taskId: string): Promise<FollowUpPlace[]> {
    const uid = this.userId();
    if (!UUID.test(taskId ?? '')) throw new BadRequestException('task_id inválido');
    return this.tk.run(async (trx) => {
      const t = (await trx(`${RECUENTOS} as r`).join('commercial.inventory_counts as c', 'c.id', 'r.count_id')
        .where('r.id', taskId).whereIn('r.list', [...LISTAS_SEGUIMIENTO]).first('c.warehouse_id')) as { warehouse_id: string } | undefined;
      if (!t) throw new NotFoundException('Esa tarea no existe.');
      if (!(await this.esDeLaSucursal(trx, uid, t.warehouse_id, taskId))) throw new ForbiddenException('Ese producto es de otra sucursal.');
      const filas = (await trx('commercial.warehouse_bins').where({ warehouse_id: t.warehouse_id }).orderBy('code').select('code', 'zona', 'pasillo')) as { code: string; zona: string | null; pasillo: string | null }[];
      return filas.map((f) => ({ code: String(f.code).trim(), zone: f.zona, aisle: f.pasillo }));
    });
  }

  private async ubicacionDelAlmacen(trx: Knex.Transaction, warehouseId: string, codigo: string): Promise<{ id: string; code: string }> {
    const b = (await trx('commercial.warehouse_bins').where({ warehouse_id: warehouseId }).whereRaw('upper(btrim(code)) = upper(?)', [codigo]).first('id', 'code')) as { id: string; code: string } | undefined;
    if (!b) throw conflicto('UBICACION_NO_EXISTE', `La ubicación ${codigo} no existe en este almacén.`);
    return { id: b.id, code: String(b.code).trim() };
  }

  private async respuesta(
    trx: Knex.Transaction, uid: string, taskId: string, cantidad: number, unidad: string, factor: number, repetida: boolean,
    fin: Awaited<ReturnType<typeof terminarLaListaSiToca>>,
  ): Promise<CountedFollowUpTask> {
    const siguientes = await this.tareasDe(trx, uid);
    return {
      done: { task_id: taskId, quantity: cantidad, unit: unidad, unit_factor: factor, repeated: repetida },
      list: fin.estado === 'terminada' ? { status: 'terminada', close_reason: fin.motivo } : { status: 'abierta', close_reason: null },
      next: siguientes[0] ?? null,
    };
  }
}
