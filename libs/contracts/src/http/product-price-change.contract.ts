/**
 * `[CPK.1.3]` — El contrato del cambio de costo o precio de un producto: proponer, ver el plan y decidir.
 * Plan: `docs/IMPLEMENTACION/FASES/FASE_CPK_COSTOS_Y_PRECIOS_EN_KEPLER.md` §4.11–§4.13. R1 firmada por Edgar el
 * 2026-12-20. **En R1 la Suite no escribe en Kepler**: guarda la propuesta, la decisión y el plan casilla por casilla,
 * y Compras captura en el Concentrador como hoy.
 *
 * ── El dinero dice qué es (ley 2) ───────────────────────────────────────────────────────────
 *  · Los costos (`cost`, `costs`, `totals`) son los de Kepler: en pesos y **sin impuestos**.
 *  · Los precios (`prices`, `tiers[].price`) son los que guarda la ficha: en pesos y **con los impuestos que la ficha
 *    marca como incluidos** (IVA o IEPS en negativo, `kdii.c18`/`c19`). Por eso cada estado trae `iva` e `ieps`.
 *  · Todo viaja como texto decimal, igual que en Kepler: el armador redondea como la base (2.825 → 2.83), y un `number`
 *    de JavaScript lo rompería al centavo.
 */

/** `price_sheet` (`[CPK.1.8.3]`): markup, precio y volumen en una sola propuesta. */
export type ProductPriceChangeKind = 'supplier_cost' | 'markup' | 'price' | 'branch_cost' | 'volume' | 'price_sheet';
export type ProductPriceChangeStatus = 'proposed' | 'approved' | 'rejected' | 'cancelled' | 'expired' | 'captured';
/** `[CPK.1.6]` Cómo quedó una casilla contra Kepler. */
export type ProductPriceFieldResult = 'pending' | 'equal' | 'different' | 'not_seen';
/** `[CPK.1.6]` Visto en Kepler: igual a lo aprobado, alguna casilla distinta, o alguna sin ver. */
export type ProductPriceChangeMatch = 'match' | 'mismatch' | 'partial';
export type ProductPriceKeplerTable = 'kdii' | 'kdpv_prov_prod' | 'kdpv_prod_util' | 'kdpv_bitacora_precios';
/**
 * `[CPK.1.6]` Casillas que no cuentan para decir si Kepler quedó igual: el tercer descuento de la lista (el espejo de
 * Kepler no lo trae) y el motivo del historial (lo escribe quien captura). La usan el testigo y la pantalla.
 */
export const noCuentaContraKepler = (table: ProductPriceKeplerTable, field: string): boolean =>
  (table === 'kdpv_prov_prod' && field === 'c7') || (table === 'kdpv_bitacora_precios' && field === 'c9');
/** Las tres unidades de la ficha: base, segunda y tercera. `null` = vacía en Kepler; nunca se pinta como cero. */
export type ProductPriceThree<T> = [T, T, T];

export const PRODUCT_PRICE_MONEY = {
  currency: 'MXN',
  cost_taxes: 'excluded',
  price_taxes: 'as_in_ficha',
} as const;

/** Un renglón de la lista del proveedor (`kdpv_prov_prod`). El tercer descuento no está en el ODS: viaja `null`. */
export interface ProductPriceSupplierRowDto {
  supplier_code: string;
  cost: string | null;
  discounts: ProductPriceThree<string | null>;
  totals: ProductPriceThree<string | null>;
}

/** Un tramo de volumen (`kdpv_prod_util`). */
export interface ProductPriceTierDto {
  unit: string;
  level: string;
  from: string | null;
  to: string | null;
  markup: string | null;
  price: string | null;
}

/** La ficha de un producto en una base de Kepler, tal como la leyó el ODS. */
export interface ProductPriceServerStateDto {
  server: string;
  description: string;
  supplier_code: string;
  units: ProductPriceThree<string | null>;
  factors: ProductPriceThree<string | null>;
  costs: ProductPriceThree<string | null>;
  markups: ProductPriceThree<string | null>;
  prices: ProductPriceThree<string | null>;
  iva: string | null;
  ieps: string | null;
  supplier_rows: ProductPriceSupplierRowDto[];
  tiers: ProductPriceTierDto[];
}

export interface ProductPriceActiveChangeDto {
  id: string;
  folio: string;
  status: ProductPriceChangeStatus;
  kind: ProductPriceChangeKind;
  proposed_by: string | null;
}

/** `GET commercial/product-price-changes/product/:code` — lo que hay hoy en las bases, para proponer. */
export interface ProductPriceStateDto {
  product_code: string;
  description: string;
  money: typeof PRODUCT_PRICE_MONEY;
  /** Hora del último empuje del ODS por tabla. `null` = no se sabe: la lectura no se da por fresca. */
  read_at: Record<'kdii' | 'kdpv_prov_prod' | 'kdpv_prod_util', string | null>;
  servers: ProductPriceServerStateDto[];
  /** Las bases que deberían tener la ficha y no la tienen en el ODS. */
  missing_servers: string[];
  /** Las casillas de la ficha que no coinciden entre bases (R1 sólo acepta productos homogéneos). */
  mismatched_fields: string[];
  active_change: ProductPriceActiveChangeDto | null;
  /** `[CPK.1.4]` El nombre de cada proveedor de la lista y de la ficha, del catálogo de proveedores. Sin nombre, la pantalla muestra la clave. */
  supplier_names: Record<string, string>;
}

/** `[CPK.1.7.3]` Un nivel de precio por volumen como se captura: `markup` o `price`, uno de los dos. */
export interface ProductPriceTierInputDto {
  /** Cantidad entera en la unidad del nivel, 2 o más. */
  from: string;
  /** Cantidad entera; `null` = «en adelante» (sólo el último nivel). */
  to?: string | null;
  /** En porcentaje sobre el costo de la lista, sin impuestos. */
  markup?: string | null;
  /** El precio como lo guarda la ficha; el servidor despeja el markup que lo da exacto. */
  price?: string | null;
}
/** `[CPK.1.7.3]` La escala completa que debe quedar en una unidad: el nivel que no viene se quita. */
export interface ProductPriceTierScaleInputDto {
  unit: string;
  levels: ProductPriceTierInputDto[];
}

/** `[CPK.1.8.3]` Un nivel en la ficha única. Sin `markup` ni `price`, lo sugiere la Suite. */
export interface ProductPriceSheetLevelInputDto extends ProductPriceTierInputDto {
  /** El «desde» que ese nivel tiene hoy, si se le cambió la cantidad: de ahí sale su distancia contra el markup normal. */
  from_today?: string | null;
}
/** `[CPK.1.8.3]` Una unidad de la ficha única. El precio normal lleva `markup`, `price` o `round`, uno solo, o ninguno. */
export interface ProductPriceSheetUnitInputDto {
  unit: string;
  /** El markup normal, en porcentaje: la Suite redondea el precio que sale. */
  markup?: string | null;
  /** El precio normal a mano, como lo guarda la ficha: no se redondea. */
  price?: string | null;
  /** Redondear desde el markup de hoy. */
  round?: boolean;
  /** La escala completa. Sin este campo, los niveles de hoy. */
  levels?: ProductPriceSheetLevelInputDto[] | null;
}

/** Lo que captura quien propone. Según `kind`, se llenan unos campos u otros; el servidor rechaza lo que sobra. */
export interface ProposeProductPriceChangeDto {
  product_code: string;
  kind: ProductPriceChangeKind;
  /** `supplier_cost` y `branch_cost`: el proveedor del renglón que cambia. */
  supplier_code?: string;
  /** `supplier_cost` y `branch_cost`: el costo de la unidad mayor, sin impuestos. */
  cost?: string;
  /** `supplier_cost` y `branch_cost`: los tres descuentos en porcentaje (el tercero, '0' si no hay). */
  discounts?: [string, string, string];
  /** `markup`: el markup de cada unidad, en porcentaje; `null` = esa unidad no cambia. */
  markups?: ProductPriceThree<string | null>;
  /** `price`: el precio de cada unidad tal como lo guarda la ficha; `null` = esa unidad no cambia. */
  prices?: ProductPriceThree<string | null>;
  /** `volume`: las unidades cuya escala cambia, con todos sus niveles (de 1 a 4). La que no viene no se toca. */
  tiers?: ProductPriceTierScaleInputDto[];
  /** `price_sheet`: las unidades que se tocaron. */
  sheet?: ProductPriceSheetUnitInputDto[];
  /** `price_sheet`: el `fingerprint` de la vista previa que se vio. Sin él, o si ya es otro, no se propone. */
  fingerprint?: string;
  /** `branch_cost`: el código de dos dígitos de la sucursal. */
  branch?: string;
  /** Va a la bitácora de precios de Kepler (`kdpv_bitacora_precios.c9`). Mínimo 3 letras. */
  reason: string;
  /** La lista o la factura del proveedor, o el acuerdo. Obligatoria en `branch_cost`. */
  evidence_url?: string | null;
}

export interface ProductPriceFieldPlanDto {
  server: string;
  table: ProductPriceKeplerTable;
  /** El proveedor en la lista, `unidad|nivel` en los tramos, la unidad en la bitácora; '' en la ficha. */
  row_key: string;
  field: string;
  /** Lo que decía esa base. `null` = no había (un renglón nuevo de bitácora) o no se pudo leer. */
  old_value: string | null;
  new_value: string;
  /** `[CPK.1.6]` Lo que el testigo vio en Kepler en esa casilla (sólo en el detalle). `null` = no se vio o está vacío. */
  observed_value?: string | null;
  /** `[CPK.1.6]` `pending` = todavía no se compara; `equal` / `different` contra lo planeado; `not_seen` = no se pudo ver. */
  result?: ProductPriceFieldResult;
}

export interface ProductPriceServerPlanDto {
  server: string;
  fields: ProductPriceFieldPlanDto[];
  /** Por qué esta base no se puede escribir. Vacío = el plan de la base es bueno. */
  blockers: string[];
  /** Lo que conviene saber sin frenar. */
  notices: string[];
}

/** `[CPK.1.7.3]` La escala de una unidad como queda y como se teclea en Kepler. */
export interface ProductPriceTierScaleDto {
  unit: string;
  /** De la menor cantidad a la mayor. `to` = '999999' es «en adelante»; el markup lleva sus 4 decimales. */
  levels: { from: string; to: string; markup: string; price: string }[];
  /** Cuántos niveles menos que hoy quedan, en la sucursal que más tiene. */
  removed: number;
}

/** El precio por volumen que publica la Suite: por unidad base, con los impuestos de la ficha. */
export interface ProductPricePublishedTierDto {
  /** Desde cuántas unidades base. */
  min_qty: number;
  price: string;
}
/** `[CPK.1.7.3]` Qué publica la Suite (catálogo y pedidos) de una unidad antes y después del cambio. */
export interface ProductPricePublishedChangeDto {
  unit: string;
  base_unit: string | null;
  before: ProductPricePublishedTierDto | null;
  after: ProductPricePublishedTierDto | null;
  /** Por qué no se publica después, en palabras. `null` = sí se publica. */
  why_not_after: string | null;
}
/**
 * `[CPK.1.8.3]` Un precio de la ficha única. `origin`: `suggested` lo sugirió la Suite, `manual` lo puso la persona,
 * `same` está como hoy.
 */
export interface ProductPriceSheetPriceDto {
  origin: 'suggested' | 'manual' | 'same';
  /** El markup del que salió, antes de redondear, y su precio exacto. */
  base_markup: string;
  exact_price: string;
  /** Lo que se captura en Kepler y el precio que da. */
  markup: string;
  price: string;
  /** Por qué un precio sugerido se quedó exacto: pasa del tope, empata con el nivel anterior o ningún markup da el redondo. */
  not_rounded: 'cap' | 'tie' | 'no_markup' | null;
  /** En un nivel a mano, el precio que la Suite sugería. */
  suggested_price: string | null;
  /** `[CPK.1.9.3]` La Suite lo subió para que comprar suelto no salga más barato que por la unidad mayor. Sólo viene si pasó. */
  raised?: { before: string; minimum: string };
}
/** `[CPK.1.9.3]` Un precio que frena porque suelto sale más barato que por la unidad mayor, y con qué se arregla. */
export interface ProductPriceUnitGapDto {
  unit: string;
  /** El nivel que frena. `null` = el precio normal. */
  from: string | null;
  price: string;
  minimum: string;
  /** El precio que lo arregla. `null` = no cabe: hay que mover otra cosa, y `why_not` dice cuál. */
  suggested_price: string | null;
  larger_unit: string;
  /** Lo que sale la unidad menor comprando por la mayor. */
  price_by_larger: string;
  /** La sucursal que pone el mínimo. `null` = todas igual. */
  server: string | null;
}
export interface ProductPriceSheetLevelDto extends ProductPriceSheetPriceDto {
  from: string;
  /** `null` = «en adelante». */
  to: string | null;
  today: { markup: string | null; price: string | null } | null;
}
export interface ProductPriceSheetUnitDto {
  unit: string;
  today: { markup: string; price: string };
  normal: ProductPriceSheetPriceDto;
  levels: ProductPriceSheetLevelDto[];
}
/** `[CPK.1.8.3]` Lo propio de un cambio `price_sheet`. */
export interface ProductPriceSheetDto {
  /** La regla con que se calculó. `null` = apagada: se calculan los niveles y no se redondea. */
  rule: { mode: string; cap_pct: string } | null;
  units: ProductPriceSheetUnitDto[];
  /** Lo que Kepler mueve de paso en otra unidad al guardar la ficha. `range` vacío = su precio normal. */
  also_changes: { unit: string; range: string | null; before: string | null; after: string }[];
  /** En qué orden se captura: `sheet` es la ficha; `levels`, los precios por volumen de esa unidad. */
  capture_order: { what: 'sheet' | 'levels'; unit: string | null }[];
  /** `[CPK.1.9.3]` El mínimo entre unidades con que se calculó, en por ciento. Sólo viene con la regla encendida. */
  min_unit_gap_pct?: string;
  /** `[CPK.1.9.3]` Lo que frena por ese mínimo. Sólo viene si hay algo. */
  unit_gap_brakes?: ProductPriceUnitGapDto[];
}

/**
 * `[CPK.1.8.4]` Cómo va una parte de la captura en una sucursal: `seen` quedó como se aprobó, `missing` sigue como antes,
 * `incomplete` le falta un nivel, `other` tiene otro valor, `no_data` todavía no se puede saber.
 */
export type ProductPriceCaptureState = 'seen' | 'missing' | 'incomplete' | 'other' | 'no_data';
/** `[CPK.1.8.4]` Qué se ha visto en Kepler de una ficha única: por cada captura, sucursal por sucursal. */
export interface ProductPriceCaptureDto {
  steps: { what: 'sheet' | 'levels'; unit: string | null; servers: { server: string; state: ProductPriceCaptureState }[] }[];
  /** Dónde quedó un nivel más caro que el precio normal porque falta una de las capturas. */
  dearer: { server: string; unit: string; from: string; level_price: string; normal_price: string }[];
}

/** `[CPK.1.7.3]` Lo propio de un cambio `volume`; desde `[CPK.1.8.3]`, también lo publicado de un `price_sheet`. */
export interface ProductPriceVolumeDto {
  scales: ProductPriceTierScaleDto[];
  published: ProductPricePublishedChangeDto[];
}

/** `POST commercial/product-price-changes/preview` — el plan, sin guardar nada. */
export interface ProductPriceChangePlanDto {
  product_code: string;
  kind: ProductPriceChangeKind;
  money: typeof PRODUCT_PRICE_MONEY;
  servers: ProductPriceServerPlanDto[];
  missing_servers: string[];
  mismatched_fields: string[];
  fields_total: number;
  /** Se puede guardar como propuesta. Si no, `why_not` dice por qué, en palabras. */
  can_propose: boolean;
  why_not: string[];
  /** D4: un costo de lista con su evidencia, que conserva el markup, lo aplica Compras sin segunda firma. */
  applies_without_second_signature: boolean;
  /** `[CPK.1.7.3]` Sólo en `volume` y `price_sheet`, y con un plan bueno; si no, `null`. */
  volume?: ProductPriceVolumeDto | null;
  /** `[CPK.1.8.3]` Sólo en `price_sheet`: lo sugerido. Va también cuando algo frena, con lo que sí se pudo calcular. */
  sheet?: ProductPriceSheetDto | null;
  /** `[CPK.1.8.3]` La huella de Kepler, la regla y el cálculo de esta vista previa: se manda al proponer. */
  fingerprint?: string | null;
}

export interface ProductPriceChangeSummaryDto {
  id: string;
  folio: string;
  product_code: string;
  description: string;
  kind: ProductPriceChangeKind;
  branch: string | null;
  status: ProductPriceChangeStatus;
  reason: string;
  proposed_by: string | null;
  proposed_at: string;
  decided_by: string | null;
  decided_at: string | null;
  fields_total: number;
  /** `[CPK.1.4]` Lo propuso quien consulta: la pantalla no le ofrece aprobarlo ni rechazarlo (el servidor lo niega igual). */
  proposed_by_me: boolean;
  /** `[CPK.1.6]` Visto en Kepler, cómo quedó. `null` mientras no se ve. */
  match?: ProductPriceChangeMatch | null;
  /**
   * `[CPK.1.8.4]` Aprobado y ya visto en parte en Kepler, sin cerrar: desde cuándo. `null` = nada visto, o ya no está
   * aprobado. La bandeja marca lo que lleva más de un día.
   */
  half_captured_since?: string | null;
}

export interface ProductPriceChangeListQuery {
  status?: ProductPriceChangeStatus;
  product_code?: string;
  limit?: number | string;
  offset?: number | string;
}

/**
 * `GET commercial/product-price-changes` — la cola. `total` es el conteo real, no el de la página. «Por aprobar» viene del más
 * antiguo al más nuevo (si se topa, quedan fuera los más nuevos); los demás estados, del más reciente al más antiguo.
 */
export interface ProductPriceChangeListDto {
  items: ProductPriceChangeSummaryDto[];
  total: number;
  by_status: Record<ProductPriceChangeStatus, number>;
}

/** `[CPK.1.9.5]` Por qué un producto está en «Precios por revisar»: suelto más barato que por la unidad mayor, o un costo nuevo que quitó el redondeo. */
export type ProductPriceReviewReason = 'unit_gap' | 'new_cost';

/** Precios con impuestos, como en la ficha. Con `unit_gap`, el precio más alejado de su mínimo; `prices_below` dice cuántos hay. */
export interface ProductPriceReviewItemDto {
  product_code: string;
  description: string;
  reasons: ProductPriceReviewReason[];
  /** Venta con impuestos de los últimos 30 días, toda la red. */
  sales_30d: string;
  unit: string | null;
  /** Desde cuántas; `null` = el precio normal. */
  from: string | null;
  price: string | null;
  minimum: string | null;
  larger_unit: string | null;
  price_by_larger: string | null;
  prices_below: number;
  /** Sucursales (código) donde algún precio está debajo. */
  servers: string[];
  cost_seen_at: string | null;
  active_change: { id: string; folio: string; status: ProductPriceChangeStatus } | null;
}

/** `GET commercial/product-price-changes/review` — se deriva cada vez de Kepler (ODS); no guarda nada. */
export interface ProductPriceReviewListDto {
  items: ProductPriceReviewItemDto[];
  /** Todos, aunque `items` se haya topado. */
  total: number;
  by_reason: Record<ProductPriceReviewReason, number>;
  /** `null` = la regla está apagada y no se busca suelto más barato. */
  min_unit_gap_pct: string | null;
  rounding_on: boolean;
  /** Cuántas sucursales hay en la red: para decir «todas». */
  servers_total: number;
  /** La última ingesta de fichas y de precios por volumen: la más vieja de las dos. `null` = no se sabe. */
  read_at: string | null;
}

export interface ProductPriceChangeHistoryEntryDto {
  at: string;
  from: string | null;
  to: string;
  who: string | null;
  reason: string | null;
}

/** `GET commercial/product-price-changes/:id` — el cambio con su plan y su historia. */
export interface ProductPriceChangeDetailDto extends ProductPriceChangeSummaryDto {
  money: typeof PRODUCT_PRICE_MONEY;
  proposed: Record<string, unknown>;
  evidence_url: string | null;
  /** `[CPK.1.4]` Enlace para abrir la evidencia, que caduca en 10 minutos. `null` = no hay evidencia o no se puede abrir. */
  evidence_view_url: string | null;
  /** `[CPK.1.4]` Las tres unidades de la ficha cuando se propuso, para decir cada casilla en palabras. */
  units: ProductPriceThree<string | null>;
  /** `[CPK.1.4]` IVA e IEPS de la ficha cuando se propuso: negativos = incluidos en el precio. */
  iva: string | null;
  ieps: string | null;
  /** `[CPK.1.4]` El nombre de cada proveedor que aparece en el plan. */
  supplier_names: Record<string, string>;
  decision_note: string | null;
  planner_version: string;
  servers: ProductPriceServerPlanDto[];
  history: ProductPriceChangeHistoryEntryDto[];
  /** `false` = el rastro no trae el nacimiento del documento: no se rellena. */
  history_complete: boolean;
  /** `[CPK.1.6]` Desde cuándo la Suite lo ve en Kepler. */
  captured_at: string | null;
  /** `[CPK.1.7.3]` En `volume` y `price_sheet`: la escala por capturar y lo que se vio al proponer. */
  volume?: ProductPriceVolumeDto | null;
  /** `[CPK.1.8.3]` Sólo en `price_sheet`: lo sugerido, lo puesto a mano y el orden de captura, como se vio al proponer. */
  sheet?: ProductPriceSheetDto | null;
  /** `[CPK.1.8.4]` Sólo en `price_sheet`: qué captura se vio y cuál falta, por sucursal. */
  capture?: ProductPriceCaptureDto | null;
}

/** `[CPK.1.4]` La evidencia: PDF o imagen, hasta 10 MB. Se valida por lo que el archivo es, no por su extensión. */
export const PRODUCT_PRICE_EVIDENCE_MAX_BYTES = 10 * 1024 * 1024;

/** `POST commercial/product-price-changes/evidence` — la lista o factura subida; `key` va en `evidence_url` al proponer. */
export interface ProductPriceEvidenceDto {
  key: string;
  file_name: string;
  content_type: string;
}

/** Aprobar, rechazar o cancelar. Rechazar y cancelar exigen nota (mínimo 3 letras). */
export interface DecideProductPriceChangeDto {
  note?: string;
}

/**
 * Lo que pasó al pedir una acción. `already` = ya estaba así y lo hizo la misma persona (el doble clic no repite).
 * `expired` = lo vivo en Kepler cambió desde que se propuso: la propuesta se venció y hay que proponer de nuevo.
 */
export interface ProductPriceChangeActionResultDto {
  id: string;
  folio: string;
  status: ProductPriceChangeStatus;
  outcome: 'done' | 'already' | 'expired';
  message: string;
}
