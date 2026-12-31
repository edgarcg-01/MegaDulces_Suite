/**
 * `[MCP.10]` Revisión en caja de un pedido de preventa ya surtido.
 *
 * Antes de cobrar, la cajera revisa el pedido producto por producto contra lo que le entregó el
 * surtidor. Lo normal es «Está bien». Si faltó algo y Kepler dice que hay, se lo pide al surtidor y
 * confirma «Ya se completó»; si no, «No hay». Si vino de más, lo devuelve. Al cerrar, el pedido de la
 * Suite queda con lo que de verdad se va a cobrar (se repone lo completado, se quita lo que no hubo).
 *
 * Por ahora sólo la ruta vecinal (decisión de David, 2026-10-29): son los pedidos de preventa que
 * ya surte la bandeja del surtidor (`/almacen/surtir-preventa`).
 */
import type { StockState } from './stock-state.contract';
import type { PresalePickPerson, PresaleSubstituteCandidate } from './presale-picking.contract';
import type { OrderJustification } from './order-justification.contract';

/**
 * `por_revisar` = surtido y sin revisar (desde cualquier día: no caduca); `revisado` = la caja ya lo
 * cerró. Lo surtido antes de que existiera la revisión (`review_required = false`) no aparece.
 */
export type PresaleReviewState = 'por_revisar' | 'revisado';

export interface PresaleReviewInboxRow {
  order_id: string;
  code: string;
  customer_name: string | null;
  seller_name: string | null;
  warehouse_name: string | null;
  /** `YYYY-MM-DD`. */
  requested_delivery_date: string;
  lines: number;
  total: number;
  /** Quién lo surtió y cuándo terminó. */
  finished: PresalePickPerson;
  /** Cómo lo cerró el surtidor. */
  pick_outcome: 'completo' | 'con_faltantes';
  state: PresaleReviewState;
  reviewed: PresalePickPerson | null;
  /** `[MCP.3.13]` Folio del pedido principal si es parte de un pedido agrupado; `null` = suelto. */
  group_code: string | null;
  /** `[MCP.3.15]` Indicaciones del vendedor; `null` = sin indicaciones. */
  instructions: string | null;
}

export interface PresaleReviewInboxResponse {
  /** `YYYY-MM-DD` en hora de México. */
  today: string;
  /**
   * Cuántos faltan por revisar (lo que la caja tiene que hacer), contados SIN el tope de filas. Lo no
   * revisado no tiene límite de días: se queda hasta que alguien lo revise.
   */
  pending: number;
  /** `true` = hay más por revisar de los que trae `data` (se llegó al tope); la pantalla lo dice. */
  truncated: boolean;
  data: PresaleReviewInboxRow[];
  /** `ninguno` = el usuario no tiene sucursal en su alcance; se dice, no se muestra vacío mudo. */
  scope: 'todos' | 'propios' | 'ninguno';
  /**
   * `[MCP.24]` Con `?date=YYYY-MM-DD`: el día de SURTIDO que se pidió (hora de México), y `data` trae todo lo que
   * se surtió ese día, revisado o no. `pending` sigue contando todo lo que falta por revisar, de cualquier día.
   * Ausente = la bandeja viva (todo lo pendiente y lo revisado del último día).
   */
  date?: string;
}

/** La existencia de Kepler del producto en la sucursal del pedido, en la unidad mostrada. */
export interface PresaleReviewStock {
  state: StockState;
  /** En la unidad mostrada (cajas, paquetes…), redondeado hacia abajo. `null` = sin dato. */
  qty: number | null;
  /** ISO de la última lectura de la sucursal; `null` = nunca se leyó. */
  checked_at: string | null;
}

export interface PresaleReviewLine {
  /** `line_id` del renglón; `borrado:<n>` si el surtido lo quitó del pedido. */
  key: string;
  product_id: string | null;
  product_name: string;
  /** `[VTK.15]` SKU del producto, siempre a la vista. `null` = no se conoce (renglón borrado sin copia). Opcional por compatibilidad. */
  sku?: string | null;
  /** Unidad mostrada (la de captura) y piezas base por unidad. */
  unit: string;
  factor: number;
  /** Lo que pidió el vendedor, en la unidad mostrada. */
  ordered: number;
  /** Lo que dejó el surtidor (lo que hoy dice el pedido). */
  picked: number;
  /**
   * ¿Se puede subir hasta lo pedido desde la caja? `false` = un renglón que el surtido borró antes
   * del 2026-10-29 (su reporte no guardó la copia): sólo se puede confirmar «No hay».
   */
  restorable: boolean;
  /** `null` = no se pudo leer la existencia (se declara, no se dibuja como cero). */
  stock: PresaleReviewStock | null;
  /** `[MCP.13]` El surtidor puso este producto EN LUGAR de otro que no hubo: el nombre del original. */
  substitutes_for?: string | null;
  /**
   * `[MCP.10.3]` Los códigos de barras con que se puede escanear, de la ficha de Kepler de la sucursal
   * (`kepler_ods.kdii`). Ausente = no se pudieron leer (se DECLARA: la caja toca en la lista); `[]` = el
   * producto no tiene código en esa sucursal.
   */
  codes?: PresaleReviewCode[];
  /** `[MCP.54]` Cómo se cuenta este renglón (`modoDeConteo`). Ausente = servidor anterior: una pasada. */
  count_mode?: PresaleReviewCountMode;
  /** `[MCP.56]` El vendedor pidió quitar este producto con el surtido ya empezado. Ausente = no lo pidió. */
  removal_request?: OrderLineRemovalRequest | null;
  /**
   * `[MCP.78]` El producto del renglón es un duplicado sin clave de Kepler (un «fantasma») y tiene una versión activa:
   * el producto vigente del mismo artículo de Kepler. La caja lo cambia por él sin tocar cantidad ni precio
   * (`PresaleReviewFinishRequest.swaps`). Ausente = el producto está bien, o no tiene versión activa.
   */
  active_version?: PresaleReviewActiveVersion | null;
}

/** `[MCP.78]` La versión activa de un producto duplicado: el producto vigente con la clave de Kepler. */
export interface PresaleReviewActiveVersion {
  product_id: string;
  sku: string;
  product_name: string;
}

/** `[MCP.78]` «Cambiar por su versión activa»: el renglón `key` pasa a ser `product_id` (su versión activa). */
export interface PresaleReviewSwap {
  key: string;
  product_id: string;
}

/** `[MCP.56]` La petición del vendedor de quitar un renglón: la cajera la aplica con «Quitar del pedido». */
export interface OrderLineRemovalRequest {
  /** ISO. */
  at: string;
  by_name: string | null;
  /** Clave de `MOTIVOS_PEDIR_QUITAR`. */
  reason: string;
  /** La etiqueta del motivo, en palabras. */
  reason_label: string;
  reason_note: string | null;
}

/** `[MCP.10.3]` Un código del producto y cuántas piezas base trae lo escaneado (`null` = Kepler no tiene ese factor capturado). */
export interface PresaleReviewCode {
  code: string;
  factor: number | null;
}

/** `[MCP.10.3]` Cómo coincidió lo buscado, de la más segura a la menos: código exacto, SKU, código sin ceros a la izquierda, nombre. */
export type PresaleReviewMatch = 'codigo' | 'sku' | 'codigo_sin_ceros' | 'nombre';

/** `[MCP.10.3]` Un producto de un pedido por revisar que coincide con lo buscado. */
export interface PresaleReviewSearchHit {
  order_id: string;
  code: string;
  customer_name: string | null;
  seller_name: string | null;
  product_name: string;
  sku: string | null;
  match: PresaleReviewMatch;
}

/** `GET warehouse/presale-review/search?q=` — ¿en qué pedido por revisar está este producto? */
export interface PresaleReviewSearchResponse {
  q: string;
  data: PresaleReviewSearchHit[];
  /** Hay más de lo que se devuelve (coincidencias o pedidos por revisar fuera del tope): se DECLARA. */
  truncated: boolean;
}

/** Rango de cada forma de coincidir: cuando varias aplican, sólo cuenta la más segura. */
export const RANGO_COINCIDENCIA: Readonly<Record<PresaleReviewMatch, number>> = { codigo: 3, sku: 2, codigo_sin_ceros: 1, nombre: 0 };

const codigoLimpio = (s: string | null | undefined): string => String(s ?? '').trim().toUpperCase();
const sinCeros = (s: string): string => s.replace(/^0+(?=.)/, '');

/**
 * `[MCP.10.3]` ¿Lo buscado es un código o el SKU de este producto? La comparten la pantalla de Revisión y
 * la búsqueda en los otros pedidos, para que «coincide» signifique lo mismo en los dos lados.
 *
 * El código EXACTO manda: en Kepler `006001` (pieza) y `06001` (paquete) son distintos. Sin ceros a la
 * izquierda sólo vale si no hubo exacto y entonces NO dice qué unidad es (`factor: null`): señala el
 * producto, nunca confirma solo. El SKU tampoco dice unidad.
 */
export function coincidenciaDeCodigo(
  q: string, codes: readonly PresaleReviewCode[], sku: string | null | undefined,
): { match: Exclude<PresaleReviewMatch, 'nombre'>; factor: number | null } | null {
  const c = codigoLimpio(q);
  if (!c) return null;
  const exacto = codes.find((x) => codigoLimpio(x.code) === c);
  if (exacto) return { match: 'codigo', factor: exacto.factor };
  if (sku && codigoLimpio(sku) === c) return { match: 'sku', factor: null };
  const c0 = sinCeros(c);
  if (codes.some((x) => sinCeros(codigoLimpio(x.code)) === c0)) return { match: 'codigo_sin_ceros', factor: null };
  if (sku && sinCeros(codigoLimpio(sku)) === c0) return { match: 'sku', factor: null };
  return null;
}

export interface PresaleReviewDetail {
  order: PresaleReviewInboxRow;
  lines: PresaleReviewLine[];
  /** `[MCP.18]` Por qué cambió el pedido antes de llegar a caja (vendedora, surtidor). Ausente = servidor anterior. */
  justifications?: OrderJustification[];
  /**
   * `[MCP.54]` El umbral de «pieza por pieza» vigente. `umbral: null` = Dirección no lo ha definido (`motivo`
   * dice por qué) y todo se cuenta de una pasada. Ausente = servidor anterior.
   */
  count_rule?: { umbral: number | null; motivo?: string };
}

/** `[MCP.57]` El ticket de Kepler ligado a un pedido, buscado por su folio (QR), de cualquier día y aunque ya se entregó. */
export interface PresaleReviewTicketLookup {
  order_id: string;
  code: string;
  customer_name: string | null;
  reviewed: boolean;
  /** `01UD1004-0004013`. `null` = no tiene documento ligado. */
  ticket: string | null;
}

/** `[MCP.94]` Un ticket de Kepler ligado a un pedido de preventa, en la lista para reimprimir. */
export interface PresaleTicketRow {
  /** La identidad completa: `01UD1004-0004013`. */
  ticket: string;
  order_code: string;
  customer_name: string | null;
  /** Clave de la sucursal del ticket. */
  branch: string;
  /** El día en que se cobró (`YYYY-MM-DD`). `null` = todavía no se puede leer de Kepler. */
  date: string | null;
  /** La hora del cobro, sólo si lo escribió la Suite: Kepler no la guarda. */
  charged_at: string | null;
  /** Lo que dice Kepler. `null` = todavía no se puede leer. */
  total_with_taxes: number | null;
  payment_method: 'cash' | 'credit_card' | 'debit_card' | 'transfer' | null;
}

export interface PresaleTicketsResponse {
  today: string;
  /** El día de la lista. `null` = es una búsqueda, de cualquier día. */
  date: string | null;
  q: string | null;
  scope: 'todos' | 'propios' | 'ninguno';
  /** Hay más de los que se devuelven. */
  truncated: boolean;
  /** No se pudo leer Kepler: faltan totales y los tickets que se ligaron a mano. */
  incomplete: boolean;
  data: PresaleTicketRow[];
}

/** El ticket completo para imprimirlo. `D` es el documento de Tickets de venta, el mismo de esa pantalla. */
export interface PresaleTicketReprint<D> {
  row: PresaleTicketRow;
  document: D;
}

/**
 * La identidad del ticket (`01UD1004-0004013`) de lo que se leyó o tecleó, o `null` si no es una. El separador puede faltar o
 * venir cambiado: según el teclado de la computadora, el lector escribe otro signo donde va el guion.
 */
export function folioDeTicketKepler(texto: string | null | undefined): string | null {
  const m = /^(\d{2})(UD\d{4})[^A-Z0-9]?(\d{1,7})$/.exec(String(texto ?? '').trim().toUpperCase());
  return m ? `${m[1]}${m[2]}-${m[3].padStart(7, '0')}` : null;
}

export interface PresaleReviewFinishRequest {
  /**
   * Una entrada por cada renglón de la revisión. `final` = lo que se queda en el pedido y se cobra
   * (0..lo pedido, en la unidad mostrada). `returned` = lo que vino de más y se devolvió al surtidor.
   * `[MCP.18]` `reason` (clave de `MOTIVOS_CAJA`) y `reason_note`: por qué la caja deja MENOS de lo que
   * surtió el surtidor. En cualquier otro renglón se ignora; ausente = sin motivo registrado.
   */
  lines: Array<{
    key: string; final: number; returned?: number; reason?: string | null; reason_note?: string | null;
    /**
     * `[MCP.42]` Lo que la cajera CONTÓ y tecleó, en la unidad mostrada. Obligatorio: sin conteo no se cierra
     * (David, 2026-12-09: «sin botón, no se lo pueden saltar»). `final` sale de aquí: lo contado, con tope en lo
     * pedido (o en lo surtido si el renglón ya no se puede reponer); lo que pase del tope se devuelve.
     */
    counted: number;
    /** `[MCP.42]` Cómo se identificó el producto antes de contarlo. `no_vino` sólo con `counted = 0`. */
    identified_by: PresaleReviewIdentifiedBy;
    /**
     * `[MCP.46]` «Se queda con lo de más»: vino de más y el cliente lo compra. Entonces `final = counted` (aunque
     * pase de lo pedido) y no se devuelve nada. Sin la bandera, lo de más se devuelve como siempre.
     */
    keep_extra?: boolean;
    /**
     * `[MCP.54]` En un renglón `pieza_por_pieza` identificado por código: cuántas veces se escaneó. El servidor
     * exige que sea igual a lo contado (cada escaneo es una pieza).
     */
    scans?: number;
    /**
     * `[MCP.55]` «Quitar del pedido»: el producto SÍ llegó (se contó) pero el cliente o el vendedor ya no lo quiere.
     * Entonces `final = 0`, `returned = counted` (regresa al almacén) y el motivo es obligatorio.
     */
    remove?: boolean;
  }>;
  /**
   * `[MCP.46]` Lo que la caja puso EN LUGAR de un faltante para que la venta no se pierda: otro producto que sí
   * está, identificado y contado como cualquier renglón. Se agrega al pedido con su precio de Kepler.
   */
  substitutes?: PresaleReviewSubstitute[];
  /**
   * `[MCP.77]` D1 (Edgar, 2026-12-21): lo que la caja AGREGA aunque no faltara nada —el cliente lo pidió al recoger o
   * aceptó un cambio por teléfono—. Identificado, contado y con su motivo; entra con su precio de Kepler.
   */
  additions?: PresaleReviewAddition[];
  /**
   * `[MCP.78]` Los renglones con un producto duplicado que la caja cambia por su versión activa. Mismo renglón, misma
   * cantidad, mismo precio: sólo cambia el producto. El servidor vuelve a calcular la versión activa y rechaza otra.
   */
  swaps?: PresaleReviewSwap[];
}

/** `[MCP.77]` Un producto que la caja agrega al pedido sin que esté en lugar de un faltante. */
export interface PresaleReviewAddition {
  product_id: string;
  /** Cuánto se agrega, en `qty_unit`. */
  quantity: number;
  qty_unit: string;
  /** Lo calcula el servidor con la escalera de Kepler de la sucursal: el que venga aquí se ignora. */
  qty_factor: number;
  identified_by: Exclude<PresaleReviewIdentifiedBy, 'no_vino'>;
  /** Clave de `MOTIVOS_AGREGAR_EN_CAJA`. Obligatorio. */
  reason: string;
  /** Obligatoria con «Otro motivo». */
  reason_note?: string | null;
}

/** `[MCP.77]` Por qué la caja agrega un producto que no venía en el pedido. */
export const MOTIVOS_AGREGAR_EN_CAJA: ReadonlyArray<{ key: string; label: string }> = [
  { key: 'cliente_lo_pidio', label: 'El cliente lo pidió al recoger' },
  { key: 'cambio_aceptado', label: 'Cambio que el cliente aceptó' },
  { key: 'otro', label: 'Otro motivo' },
];

/** `[MCP.77]` Lo que se puede agregar desde la caja: el mismo buscador del cambio, sin renglón de origen. */
export interface PresaleReviewAddCandidatesResponse {
  data: PresaleReviewAddCandidate[];
}

/**
 * `[MCP.77]` D2: un producto que se puede agregar, con los códigos de Kepler de la sucursal y lo que trae cada uno (la misma
 * lectura que los renglones, `codes`). Con ellos, en «Sólo escáner» cada lectura suma con su factor. Ausente = no se
 * pudieron leer: la cantidad se teclea.
 */
export interface PresaleReviewAddCandidate extends PresaleSubstituteCandidate {
  codes?: PresaleReviewCode[];
}

/** `[MCP.46]` Un producto que la caja pone en lugar de lo que faltó de un renglón. */
export interface PresaleReviewSubstitute {
  /** El renglón que faltó (`key` de la revisión; tiene que haber quedado corto). */
  for_key: string;
  product_id: string;
  /** Cuánto se pone, en `qty_unit` (lo contado). */
  quantity: number;
  qty_unit: string;
  /** Lo calcula el servidor con la escalera de Kepler de la sucursal (`[MCP.49]`): el que venga aquí se ignora. */
  qty_factor: number;
  /** Cómo se identificó (no `no_vino`: lo que se pone se tiene en la mano). Obligatorio salvo con `same_product`. */
  identified_by?: Exclude<PresaleReviewIdentifiedBy, 'no_vino'>;
  /**
   * `[MCP.50]` Es el MISMO producto del renglón, en una presentación más chica (no llegó la caja completa y vienen
   * paquetes). Sólo hasta lo que faltó. No se identifica otra vez: es el renglón que ya se contó.
   */
  same_product?: true;
}

/**
 * `[MCP.42]` Cómo identificó la cajera el producto: escaneando su código, tecleando su SKU o buscándolo (por
 * nombre o tocándolo en la lista). `no_vino` = contó cero: no hay pieza que escanear.
 */
export type PresaleReviewIdentifiedBy = 'codigo' | 'sku' | 'busqueda' | 'no_vino';
export const IDENTIFICACIONES_REVISION: readonly PresaleReviewIdentifiedBy[] = ['codigo', 'sku', 'busqueda', 'no_vino'];

/**
 * `[MCP.54]` Cómo se cuenta un renglón en la revisión:
 *  · `pieza_por_pieza` — lo corto en paquetes o piezas: cada escaneo suma 1 y la cantidad sale de los escaneos;
 *  · `una_pasada` — lo demás: se escanea una vez y se teclea cuántos vienen (MCP.42, como siempre).
 */
export type PresaleReviewCountMode = 'pieza_por_pieza' | 'una_pasada';

/**
 * `[MCP.54]` Las unidades CERRADAS de Kepler (caja, bulto, cubeta): medido en prod (sucursal 01), Kepler usa
 * exactamente estas claves. Una sola lista para el checado (GP, `kdii-codigo.ts`) y la revisión de preventa (ley 9).
 */
export const UNIDADES_CERRADAS_KEPLER: ReadonlySet<string> = new Set(['CJA', 'BTO', 'CUB']);
const PESABLE_REVISION = /^(KG|GR|LT|LTS|L|ML)$/i;
const claveUnidad = (u: string | null | undefined): string => String(u ?? '').trim().toUpperCase();
export const esUnidadCerrada = (u: string | null | undefined): boolean => UNIDADES_CERRADAS_KEPLER.has(claveUnidad(u));

/**
 * `[MCP.54]` ¿Pieza por pieza o una pasada? Pieza por pieza sólo si hay umbral DEFINIDO (ley 5: lo contesta
 * Dirección en `platform.business_definitions`; sin respuesta, todo es una pasada, como antes) y el renglón va en
 * paquetes o piezas —ni caja, bulto o cubeta, ni algo que se pesa— con lo pedido hasta el umbral (por renglón,
 * D-54.1: «si dice 3 paquetes de mazapán, se escanean los 3»). La comparten el servidor y la pantalla.
 */
export function modoDeConteo(l: { unit: string; ordered: number }, umbral: number | null | undefined): PresaleReviewCountMode {
  if (umbral == null || !Number.isFinite(umbral) || umbral < 1) return 'una_pasada';
  const u = claveUnidad(l.unit);
  if (!u || UNIDADES_CERRADAS_KEPLER.has(u) || PESABLE_REVISION.test(u)) return 'una_pasada';
  return Number(l.ordered) <= umbral ? 'pieza_por_pieza' : 'una_pasada';
}

/** `[MCP.54]` La clave de la pregunta a Dirección: hasta cuántos paquetes o piezas por renglón se cuentan pieza por pieza. */
export const DEFINICION_UMBRAL_PIEZA_POR_PIEZA = 'preventa.revision_pieza_por_pieza_hasta';

/**
 * `[MCP.54]` Dónde se deja el pedido revisado (D-54.3, D-54.4): si lleva al menos una caja, bulto o cubeta, todo el
 * pedido al **piso** (N1); si todo va en bolsa, a la **repisa** (N2 o N3). Un pedido no se parte en dos lugares.
 */
export type PresaleStagingTier = 'piso' | 'repisa';
export const NIVELES_DEL_LUGAR: Readonly<Record<PresaleStagingTier, readonly number[]>> = { piso: [1], repisa: [2, 3] };

export function lugarDelPedido(unidades: readonly string[]): PresaleStagingTier {
  return unidades.some((u) => esUnidadCerrada(u)) ? 'piso' : 'repisa';
}

/** `[MCP.54]` Una posición de espera de la sucursal con su nivel y cuántos pedidos revisados esperan ahí. */
export interface PresaleStagingSpot {
  id: string;
  code: string;
  nivel: number;
  pedidos: number;
}

/**
 * `[MCP.54]` La posición que toca: del nivel que le corresponde al pedido, la que menos pedidos tiene esperando; a
 * empate, el nivel más bajo (la repisa de abajo se alcanza mejor) y luego el código. `null` = la sucursal no tiene
 * posiciones de ese nivel: se DICE, no se inventa una.
 */
export function elegirLugar(tier: PresaleStagingTier, spots: readonly PresaleStagingSpot[]): PresaleStagingSpot | null {
  const niveles = NIVELES_DEL_LUGAR[tier];
  const candidatos = spots.filter((s) => niveles.includes(Number(s.nivel)));
  if (!candidatos.length) return null;
  return [...candidatos].sort((a, b) => a.pedidos - b.pedidos || a.nivel - b.nivel || a.code.localeCompare(b.code))[0];
}

/** `[MCP.54]` `GET|POST warehouse/presale-review/places` — las posiciones de espera con nivel de la sucursal. */
export interface PresaleStagingPlacesResponse {
  warehouse_id: string;
  data: PresaleStagingSpot[];
  /** Sólo al dar de alta: los códigos nuevos. */
  added?: string[];
}

/** `[MCP.54]` Lo que la revisión le asignó al pedido: dónde dejarlo. */
export interface PresaleReviewPlace {
  tier: PresaleStagingTier;
  /** `null` = no hay posición de ese nivel dada de alta: `note` dice qué falta. */
  code: string | null;
  nivel: number | null;
  note?: string;
}

/** `[MCP.42]` La forma de coincidir del escáner, traducida a cómo se identificó el producto. */
export function identificacionDe(match: PresaleReviewMatch): Exclude<PresaleReviewIdentifiedBy, 'no_vino'> {
  if (match === 'codigo' || match === 'codigo_sin_ceros') return 'codigo';
  if (match === 'sku') return 'sku';
  return 'busqueda';
}

/** Cómo se resolvió un renglón en caja. `[MCP.46]` `de_mas` = vino de más y el cliente se lo quedó (se cobra). */
export type PresaleReviewResolution = 'bien' | 'completo' | 'no_hubo' | 'devuelto' | 'de_mas';

export interface PresaleReviewResultLine {
  key: string;
  product_name: string;
  unit: string;
  ordered: number;
  picked: number;
  final: number;
  returned: number;
  resolution: PresaleReviewResolution;
  /** `[MV.1]` SKU del producto; ausente en revisiones anteriores al monitoreo vecinal. */
  sku?: string | null;
  /** `[MCP.18]` Por qué la caja dejó menos de lo surtido: clave de `MOTIVOS_CAJA`. Ausente = sin motivo registrado. */
  reason?: string;
  /** `[MCP.18]` Nota del motivo (obligatoria con «Otro motivo»). */
  reason_note?: string;
  /** `[MCP.42]` Lo que contó la cajera. Ausente en revisiones anteriores a que el conteo fuera obligatorio. */
  counted?: number;
  /** `[MCP.42]` Cómo identificó el producto. Ausente en revisiones anteriores. */
  identified_by?: PresaleReviewIdentifiedBy;
  /** `[MCP.54]` Cómo se contó. Ausente en revisiones anteriores (una pasada). */
  count_mode?: PresaleReviewCountMode;
  /** `[MCP.54]` Cuántos escaneos se hicieron en pieza por pieza. */
  scans?: number;
  /** `[MCP.55]` La caja lo quitó del pedido aunque llegó: no se cobró y lo contado regresó al almacén. */
  removed?: boolean;
}

/** Lo que se guarda en `presale_picks.review`. */
export interface PresaleReviewResult {
  lines: PresaleReviewResultLine[];
  total_before: number;
  total_after: number;
  /** `[MCP.46]` Lo que la caja puso en lugar de un faltante. Ausente = no cambió nada. */
  substitutes?: Array<{ for_key: string; for_product_name: string; product_id: string; product_name: string; quantity: number; unit: string; line_total: number }>;
  /** `[MCP.54]` Dónde se deja el pedido revisado. Ausente = revisión anterior. */
  place?: PresaleReviewPlace;
  /** `[MCP.77]` Lo que la caja agregó sin que faltara nada. Ausente = no agregó. */
  added?: Array<{ product_id: string; product_name: string; quantity: number; unit: string; line_total: number; reason: string; reason_note?: string }>;
  /** `[MCP.78]` Los renglones cuyo producto duplicado se cambió por su versión activa. Ausente = ninguno. */
  swapped?: Array<{ key: string; from_product_id: string; from_product_name: string; product_id: string; product_name: string; sku: string }>;
}

export interface PresaleReviewFinishResponse {
  order_id: string;
  review: PresaleReviewResult;
}
