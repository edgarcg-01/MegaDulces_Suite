/**
 * [VU.0] LA UNIDAD VIAJA CON LA CANTIDAD — la forma, una sola vez (ADR-056 · ADR-057).
 *
 * ── Por qué existe ──────────────────────────────────────────────────────────────────────────
 *
 * Edgar, 2026-09-12: *"¿ya tenemos una verdad absoluta en todo lugar donde se muevan unidades,
 * existencias y ventas?"*. La respuesta medida fue **no**, y el hueco no estaba donde se venía
 * trabajando: los resolvedores (`v_unit_truth`, `v_warehouse_box_factor`, `v_product_box_factor`,
 * `mv_kepler_unit_ladder`) resuelven la unidad **al LEER**. Al **ESCRIBIR** no hay nada.
 *
 * Censo en prod (2026-09-12): **22 tablas con una columna de cantidad y ninguna de unidad al
 * lado**, contra 9 que la declaran. Y la única que la declara de verdad —`analytics.sales_daily`
 * con `rung_factor`/`unit_kind`— es un hecho DERIVADO, no un lugar donde un humano captura.
 *
 * El resultado es que un vendedor, un almacenista o un comprador escriben un número y ese número
 * se guarda **sin decir en qué unidad está**. Después alguien lo lee y le presta una unidad. Eso
 * es exactamente el error que ADR-055 cobró en `replenishment_plan.stock_pz` —donde el NOMBRE de
 * la columna afirma "piezas" y el contenido no está normalizado— por **$866,805 de sobre-pedido**
 * y **$2.68M de inventario invisible**.
 *
 * ── La regla ────────────────────────────────────────────────────────────────────────────────
 *
 * ⭐ **Una cantidad que no dice su unidad no es un dato, es un número.** Toda tabla donde se
 * ESCRIBE una cantidad lleva estos tres campos al lado, y los tres admiten `null` — porque
 * *"no sé en qué unidad estaba"* es una respuesta legítima y **"pieza" no es su sinónimo**.
 *
 * ⛔ **Nunca rellenar con un default.** Una fila histórica sin unidad se queda sin unidad. El día
 * que alguien escriba `'pieza'` sobre las filas viejas "para completar", habrá convertido una
 * ignorancia medible en una afirmación falsa — que es el pecado de ADR-056.
 *
 * ── El vocabulario NO se inventa ─────────────────────────────────────────────────────────────
 *
 * `qty_unit` reusa los rótulos que el ERP ya usa y que `analytics.v_unit_truth.base_label`
 * publica (`PZA`, `PAQ`, `CJA`, `KG`…), no una enumeración paralela. `qty_factor_source` reusa los
 * veredictos de `analytics.v_product_box_factor.source`. Un vocabulario paralelo es un segundo
 * resolvedor disfrazado, y esa es la falla que esta fase persigue.
 */

/**
 * Rótulo de la unidad EN LA QUE SE CAPTURÓ la cantidad, tal como lo nombra el ERP.
 *
 * ⚠️ Es texto libre a propósito, no un enum cerrado: medido en prod, `v_unit_truth.base_label`
 * trae **12 rótulos distintos** y entre ellos hay GRAMAJES (`500`, `250`, `400`) que Kepler guarda
 * donde debería ir una unidad. Un enum obligaría a mapearlos a algo, y mapear un gramaje a una
 * unidad es inventarla. Se guarda lo que dice la fuente y el consumidor decide si lo entiende.
 */
export type QtyUnitLabel = string;

/** De dónde salió el factor con que se convirtió. Mismos valores que `v_product_box_factor.source`. */
export type QtyFactorSource =
  /** El humano capturó directo en la unidad almacenada: no hubo conversión (factor 1 afirmado). */
  | 'captura_directa'
  /** `commercial.product_unit_overrides` — edición manual. ⚠️ Es la fuente que el ERP contradice
   *  146× más seguido que la etiquetera (2.92% contra 0.02%, ADR-057/KX.4). */
  | 'override'
  /** Un override de `1` que NO tapó al ERP porque el ERP declara más (guard de KX.4). */
  | 'override_no_dato'
  /** `kdii.c84` vía `analytics.product_box_factor`. */
  | 'kepler_c84'
  /**
   * `[COT.1b]` La ESCALERA DE PRECIO que el propio ERP publica, vía `analytics.v_label_prices`.
   *
   * No es `kepler_c84` y la diferencia está medida, no supuesta: `v_label_prices` deriva
   * `pack_size`/`box_size` de **las dos ranuras de unidad de `kdii`** —`c83`/`c84` y, si esa no
   * trae el rótulo, `c80`/`c81`— así que rotular todo como `kepler_c84` afirmaría una procedencia
   * que en la rama `c81` es falsa.
   *
   * Lo usa el motor de cotizaciones, que precia con un resolvedor DISTINTO del de pedidos
   * (`v_label_prices` + `v_erp_discount_rules`, no `product_prices` + `product_volume_tiers`).
   * Dos procedencias distintas se rotulan distinto: colapsarlas es perder justo lo que esta
   * columna existe para conservar.
   */
  | 'kepler_ladder'
  /** `commercial.product_label_prices.box_size` (la etiquetera). */
  | 'etiquetera'
  /** `catalog.products.factor_sale`. */
  | 'factor_sale'
  /** La guarda anti-pallet: `c84` era ≥ 3× el empaque interno y se usó el interno. */
  | 'inner_box_guard'
  /**
   * [VU.3] El factor lo declaró el CLIENTE (la pantalla que capturó), no el resolvedor del
   * servidor. Se acepta como último recurso y se rotula así a propósito: es dato de menor
   * autoridad y un consumidor tiene que poder distinguirlo.
   *
   * Existe porque la medición lo exigió: el vendedor captura por default en `PAQ`, y en **1,940
   * productos ($33.7M / 90 d) la unidad base es `PZA`** — ahí el peldaño `PAQ→PZA` es el que hace
   * falta, y `mv_kepler_unit_ladder` sólo lo tiene en **302 SKUs, 96 de ellos ambiguos (32%)**.
   * Rechazar esos pedidos por no tener el peldaño habría roto la toma de pedidos en la cuarta
   * parte del dinero.
   */
  | 'cliente_declara'
  /** ⛔ NO hay factor: el `1` es un respaldo, no una afirmación. Se distingue de `captura_directa`. */
  | 'default';

/**
 * Los tres campos que acompañan a toda cantidad ESCRITA.
 *
 * Se cumple la identidad `quantity = qty_captured × qty_factor` cuando los tres están presentes;
 * cuando `qty_factor` es `null` la cantidad está en `qty_unit` sin conversión, y cuando `qty_unit`
 * es `null` **no se sabe** y ningún consumidor puede suponerlo.
 */
export interface QuantityUnitStamp {
  /** En qué unidad lo escribió quien lo escribió. `null` = no se registró (histórico o fuente muda). */
  qty_unit: QtyUnitLabel | null;
  /** El factor aplicado para llegar a `quantity`. `null` = no hubo conversión, o no se sabe cuál. */
  qty_factor: number | null;
  /** Con qué autoridad se aplicó ese factor. `null` = no se registró. */
  qty_factor_source: QtyFactorSource | null;
}

/** Las tres columnas, con el nombre exacto que llevan en la base. Un solo lugar donde cambiarlas. */
export const QTY_UNIT_COLUMNS = ['qty_unit', 'qty_factor', 'qty_factor_source'] as const;

/**
 * ⭐ La pregunta que un consumidor debe poder hacer antes de sumar o comparar.
 *
 * Devuelve `false` cuando la unidad no está registrada — y entonces la cifra **se declara**, no se
 * suma con las demás. Es el mismo criterio que el sell-out aplica por celda: el 70% del dinero
 * vive en renglones que mezclan dos unidades, y ahí el total no existe.
 */
export function tieneUnidadDeclarada(q: Partial<QuantityUnitStamp> | null | undefined): boolean {
  return !!q && typeof q.qty_unit === 'string' && q.qty_unit.trim().length > 0;
}

// ─────────────────────────────────────────────────────────────────────────────────────────────
// `[ICR.R1.1]` LA UNIDAD QUE ESCRIBE UNA PERSONA, llevada al rótulo de Kepler — en la ENTRADA
// ─────────────────────────────────────────────────────────────────────────────────────────────

/**
 * ⭐ Los rótulos que una PERSONA escribió en un conteo y que Kepler no usa, con el rótulo de Kepler
 * que significan. Sólo los MEDIDOS, no los imaginables.
 *
 * Testigo (prod, 2026-12-10): la escalera de Kepler (`analytics.v_kepler_unit_ladder`, todas las
 * sucursales) usa 12 rótulos — PAQ, CJA, PZA, KG, BTO, 500, 250, SER, CUB, 400, 2KG, IND. En la
 * bitácora del conteo aparecieron 7 que no son ninguno de ésos, todos tecleados en el campo libre
 * «Otra unidad» (folios 16, 23 y 27): CAJA 20 (las 20 sin equivalencia), KGS 12, PAQUETE 3, PZ 1,
 * KILOS 1, BOLSA 1 y BLT 1. Ninguno de los cinco de abajo choca con un rótulo de Kepler.
 *
 * ⛔ BOLSA y BLT **no** están: nada dice qué rótulo de Kepler son (BTO podría ser bulto o bolsa).
 * Una equivalencia que no se puede probar es inventar la unidad, que es el pecado de ADR-056.
 *
 * ⛔ Se aplica a lo que ENTRA, nunca a lo guardado: una fila vieja con `CAJA` se queda con `CAJA`.
 */
export const SINONIMOS_DE_UNIDAD: Readonly<Record<string, string>> = Object.freeze({
  KGS: 'KG',
  KILOS: 'KG',
  CAJA: 'CJA',
  PAQUETE: 'PAQ',
  PZ: 'PZA',
});

/** `' caja '` → `CJA` · `'kgs'` → `KG` · `'Paq'` → `PAQ` · `'BOLSA'` → `BOLSA` · vacío → `null`. Puro. */
export function rotuloDeKepler(u: unknown): string | null {
  const s = String(u ?? '').trim().toUpperCase();
  if (!s) return null;
  return SINONIMOS_DE_UNIDAD[s] ?? s;
}

/**
 * `500`, `250`, `400`, `2KG` son el GRAMAJE de una bolsa que Kepler guarda donde va la unidad
 * (`docs/UNIDADES_DE_MEDIDA.md` §7 regla 6): son rótulos de Kepler, pero no una unidad que alguien
 * elija para contar. Puro.
 */
export function esGramajeDeKepler(u: unknown): boolean {
  const s = rotuloDeKepler(u);
  return !!s && /^[\d.]+(KG|G|GR)?$/.test(s);
}

// ──────────────────────────────────────────────────────────────────────────────────────────
// `[ICR.UM.1]` QUÉ TIPO DE NÚMERO LLEVA CADA UNIDAD — una sola tabla para el servidor y las pantallas
// ──────────────────────────────────────────────────────────────────────────────────────────

/** Los decimales de una cantidad que se mide: los que guardan las columnas (`numeric(_, 3)`), o sea gramos. */
export const DECIMALES_DE_LO_QUE_SE_MIDE = 3;

/** Una unidad de Kepler: cómo se nombra, qué número lleva y si se ofrece para contar. */
export interface UnidadDeMedida {
  /** El rótulo de Kepler. */
  codigo: string;
  singular: string;
  plural: string;
  /** `entero`: se cuenta (cajas, piezas). `decimal`: se mide (kilos), con hasta `decimales` decimales. */
  tipo: 'entero' | 'decimal';
  decimales: 0 | typeof DECIMALES_DE_LO_QUE_SE_MIDE;
  /** `false`: existe en Kepler pero no se le ofrece a quien cuenta otro producto. */
  se_ofrece: boolean;
}

const entera = (codigo: string, singular: string, plural: string, se_ofrece = true): UnidadDeMedida => ({ codigo, singular, plural, tipo: 'entero', decimales: 0, se_ofrece });

/**
 * ⭐⭐ `[ICR.UM.1]` (Edgar, 2026-12-27: «definir el tipo de datos de cada unidad… para back y front».) Qué número lleva cada
 * unidad. La regla «sólo el kilo lleva decimales» estaba escrita tres veces —el servidor, Contar y la bandeja— y Recontar
 * tenía una cuarta, distinta: rechazaba 12.5 kilos que Contar sí aceptaba. Aquí se dice una vez y los dos lados la leen.
 *
 * Testigo (prod, 2026-12-27, existencia de las nueve sucursales): dos de cada tres productos en `KG` traen fracción; en
 * `PAQ` y `PZA` son menos de uno de cada cien; en `CJA` y `CUB`, ninguno.
 *
 * - `BTO` es entero: un bulto abierto se anota como bultos cerrados más los kilos sueltos (captura mixta), no «2.3 bultos».
 * - `SER` es servicio (comisiones, descuentos a factura): no se cuenta. `IND` lo usa un solo producto y nada prueba qué
 *   nombra: conserva su rótulo y no se ofrece a los demás.
 * - Un gramaje (`500`, `250`, `400`, `2KG`) es una bolsa y se cuenta entera; no está en la tabla porque no se elige.
 */
export const UNIDADES_DE_MEDIDA: readonly UnidadDeMedida[] = Object.freeze([
  entera('PZA', 'pieza', 'piezas'),
  entera('PAQ', 'paquete', 'paquetes'),
  entera('CJA', 'caja', 'cajas'),
  { codigo: 'KG', singular: 'kilo', plural: 'kilos', tipo: 'decimal', decimales: DECIMALES_DE_LO_QUE_SE_MIDE, se_ofrece: true },
  entera('BTO', 'bulto', 'bultos'),
  entera('CUB', 'cubeta', 'cubetas'),
  entera('IND', 'ind', 'ind', false),
  entera('SER', 'servicio', 'servicios', false),
]);

const POR_CODIGO: ReadonlyMap<string, UnidadDeMedida> = new Map(UNIDADES_DE_MEDIDA.map((u) => [u.codigo, u]));

/** La ficha de una unidad, escrita como sea (`kgs`, `Caja`); `null` si no está en la tabla. Puro. */
export function unidadDeMedida(u: unknown): UnidadDeMedida | null {
  const r = rotuloDeKepler(u);
  return (r && POR_CODIGO.get(r)) || null;
}

/** Los decimales que admite una unidad. Una que no está en la tabla se cuenta entera: no se adivina que se pese. Puro. */
export function decimalesDeUnidad(u: unknown): 0 | typeof DECIMALES_DE_LO_QUE_SE_MIDE {
  return unidadDeMedida(u)?.decimales ?? 0;
}

/** Los rótulos que siempre se ofrecen para contar, en el orden de la tabla. */
export const UNIDADES_QUE_SE_OFRECEN: readonly string[] = Object.freeze(UNIDADES_DE_MEDIDA.filter((u) => u.se_ofrece).map((u) => u.codigo));

// ─────────────────────────────────────────────────────────────────────────────
// `[ICR.SEG.32]` CUÁNTO TRAE UNA UNIDAD QUE LA FICHA NO TIENE — la pregunta y su factor, una sola vez para el servidor y las pantallas
// ─────────────────────────────────────────────────────────────────────────────

/** Qué tan grande es cada unidad: sólo decide quién trae a quién en la pregunta. Lo que se pesa cabe en todas, por eso es lo menor. */
const TAMANO: Readonly<Record<string, number>> = Object.freeze({ KG: 0, PZA: 1, PAQ: 2, CJA: 3, CUB: 4, BTO: 5 });
/** Un gramaje (`500`) cabe hasta en el kilo; un rótulo que no se conoce se trata como pieza. */
const tamanoDe = (u: unknown): number => (esGramajeDeKepler(u) ? -1 : TAMANO[rotuloDeKepler(u) ?? ''] ?? 1);

/**
 * ⭐ «¿Cuántas piezas trae el paquete?», se cuente en paquetes o en piezas: siempre se pregunta cuántas chicas trae la grande, que es lo
 * que dice el empaque. Nadie contesta «¿cuántos paquetes es una pieza?». Con dos del mismo tamaño, la que no es la base trae a la base. Puro.
 */
export function quienTraeAQuien(base: unknown, otra: unknown): { mayor: string; menor: string } {
  const b = rotuloDeKepler(base) ?? '';
  const o = rotuloDeKepler(otra) ?? '';
  return tamanoDe(b) > tamanoDe(o) ? { mayor: b, menor: o } : { mayor: o, menor: b };
}

/** El tope de lo que puede traer una unidad: más que esto es un dedazo (un código de barras en el campo). */
export const LO_MAS_QUE_TRAE = 100_000;

/** Cuántas trae: mayor que cero, entero salvo que lo de adentro se pese (kilos). Puro. */
export function esLoQueTrae(base: unknown, otra: unknown, trae: unknown): trae is number {
  if (typeof trae !== 'number' || !Number.isFinite(trae) || trae <= 0 || trae > LO_MAS_QUE_TRAE) return false;
  return Number(trae.toFixed(decimalesDeUnidad(quienTraeAQuien(base, otra).menor))) === trae;
}

/** Cuántas unidades base son una `otra`, a partir de la respuesta a la pregunta; `null` si la respuesta no sirve (no se inventa). Puro. */
export function factorDeLoQueTrae(base: unknown, otra: unknown, trae: unknown): number | null {
  if (!esLoQueTrae(base, otra, trae)) return null;
  return quienTraeAQuien(base, otra).mayor === rotuloDeKepler(otra) ? trae : 1 / trae;
}

/** Las unidades que se ofrecen además de las de la ficha, en el orden de la tabla. Puro. */
export function unidadesFueraDeLaFicha(ficha: readonly unknown[]): string[] {
  const hay = new Set(ficha.map((u) => rotuloDeKepler(u)));
  return UNIDADES_QUE_SE_OFRECEN.filter((u) => !hay.has(u));
}

/** Una cantidad a los decimales que guarda la base: quita el ruido de la coma flotante (0.1 × 3). Puro. */
export function redondearCantidad(n: number): number {
  return +n.toFixed(DECIMALES_DE_LO_QUE_SE_MIDE);
}
