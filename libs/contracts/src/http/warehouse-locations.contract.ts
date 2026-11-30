/**
 * `[UB.1]` Ubicaciones de mercancía (Fase UB, ADR-090) — el código y la forma del catálogo.
 *
 * **El código** (decisión de Francisco, 2026-10-08) son 5 caracteres:
 *
 * ```
 *   B  A  05  3
 *   │  │  │   └─ nivel dentro del rack: 1–9 (era 1–6 hasta el 2026-11-26)
 *   │  │  └───── rack: 01–99
 *   │  └──────── pasillo: A–Z (sin Ñ: ver abajo)
 *   └─────────── zona general: T = tienda · B = bodega
 * ```
 *
 * Vive en `contracts` y no en el backend ni en la pantalla porque lo usan los DOS: la API valida
 * antes de guardar, la base lo vuelve a exigir con un CHECK, y la pantalla avisa mientras se
 * teclea. Una sola regla, tres compuertas — si cada lado tuviera su copia, la primera vez que una
 * cambiara la otra rechazaría códigos buenos (o aceptaría malos) sin que nadie lo notara.
 *
 * **Sin Ñ (revisión del PR, 2026-10-08):** el escáner del Andén (`normalizeBinCode`) y el código de
 * barras del cartel (CODE128) sólo leen ASCII, así que una ubicación `BÑ053` se podía dar de alta
 * pero nunca escanear. Si un almacén tiene un pasillo Ñ, se le asigna otra letra.
 *
 * Las otras familias del mismo catálogo (carretas `C`, espera `E`, contenedores `K`, estibas) NO
 * siguen esta regla: tienen su propio prefijo y no llevan pasillo/rack/nivel.
 */

/** Zona general de una ubicación: tienda o bodega. */
export type LocationZone = 'T' | 'B';

/** Familias del catálogo. `legado` = lo que existía antes de la Fase UB (código libre). */
export type LocationFamily = 'ubicacion' | 'carreta' | 'espera' | 'contenedor' | 'estiba' | 'legado';

/** Tipo de uso de una ubicación (FASE_UB §3). */
export type LocationKind =
  | 'surtido'
  | 'reserva'
  | 'tienda_piso'
  | 'tienda_cabecera'
  | 'recepcion'
  | 'cuarentena'
  | 'merma';

/** Estado. Nunca se borra: se bloquea o se da de baja (FASE_UB §7). */
export type LocationStatus = 'activa' | 'bloqueada' | 'baja';

export const LOCATION_KINDS: ReadonlyArray<{ key: LocationKind; label: string }> = [
  { key: 'surtido', label: 'Surtido (lugar fijo)' },
  { key: 'reserva', label: 'Reserva (excedente)' },
  { key: 'tienda_piso', label: 'Tienda · piso' },
  { key: 'tienda_cabecera', label: 'Tienda · cabecera' },
  { key: 'recepcion', label: 'Recepción' },
  { key: 'cuarentena', label: 'Cuarentena' },
  { key: 'merma', label: 'Merma' },
];

/**
 * `[UB.NV.1]` El nivel más alto que admite un rack. Subió de **6 a 9** el 2026-11-26, a pedido de
 * Edgar, porque la tienda tiene anaqueles más altos que el tope: **11 racks de Padre Hidalgo ya
 * estaban topados en el 6** y no había forma de dar de alta el séptimo entrepaño.
 *
 * ⛔ **Nueve es el techo, y no es arbitrario.** Tres cosas lo fijan a la vez, y las tres se rompen
 * al pasar a dos dígitos: el código tiene **5 caracteres** y el nivel ocupa el último, así que un
 * `BA0510` sería de 6 — otro formato de etiqueta, otro ancho de CODE128 y un escáner que ya no
 * reconoce lo que lee; y `defaultPickSequence` reserva **un solo dígito** al nivel (`… * 10 +
 * nivel`), de modo que un 10 se le mete al rack vecino y el recorrido de surtido sale mal.
 * Pasar de 9 no es cambiar esta constante: es cambiar el código, y con él cada etiqueta ya pegada.
 */
export const LOCATION_LEVEL_MAX = 9;
export const LOCATION_RACK_MAX = 99;

/**
 * La regla del código. La misma expresión va en el CHECK de la base
 * (`20261008*_ub1_ubicaciones_catalogo`): si se cambia acá, se cambia allá.
 */
export const LOCATION_CODE_RE = /^([TB])([A-Z])(0[1-9]|[1-9][0-9])([1-9])$/;

export interface LocationCodeParts {
  zona: LocationZone;
  pasillo: string;
  rack: number;
  nivel: number;
}

export type LocationCodeParse =
  | { ok: true; code: string; parts: LocationCodeParts }
  | { ok: false; code: string; motivo: string };

/** Normaliza lo que alguien tecleó o escaneó: mayúsculas, sin espacios ni guiones. */
export function normalizeLocationCode(raw: string | null | undefined): string {
  return String(raw ?? '')
    .toUpperCase()
    .replace(/[\s\-_.]/g, '');
}

/**
 * Lee un código y dice por qué no sirve, en palabras que entienda quien lo tecleó.
 * `BA5 3` → normaliza a `BA53` → "le falta un dígito al rack".
 */
export function parseLocationCode(raw: string | null | undefined): LocationCodeParse {
  const code = normalizeLocationCode(raw);
  const m = LOCATION_CODE_RE.exec(code);
  if (m) {
    return {
      ok: true,
      code,
      parts: { zona: m[1] as LocationZone, pasillo: m[2], rack: Number(m[3]), nivel: Number(m[4]) },
    };
  }
  if (!code) return { ok: false, code, motivo: 'Escribe el código de la ubicación, por ejemplo BA053.' };
  if (code.length !== 5) {
    return { ok: false, code, motivo: `El código lleva 5 caracteres (escribiste ${code.length}): zona, pasillo, 2 dígitos de rack y el nivel. Ejemplo: BA053.` };
  }
  if (code[0] !== 'T' && code[0] !== 'B') {
    return { ok: false, code, motivo: 'La primera letra es la zona: T (tienda) o B (bodega).' };
  }
  if (!/[A-Z]/.test(code[1])) return { ok: false, code, motivo: 'La segunda letra es el pasillo (A, B, C…, sin Ñ: el código de barras no la lee).' };
  if (!/^\d\d$/.test(code.slice(2, 4)) || code.slice(2, 4) === '00') {
    return { ok: false, code, motivo: 'El rack va en 2 dígitos, del 01 al 99.' };
  }
  return { ok: false, code, motivo: `El último dígito es el nivel, del 1 al ${LOCATION_LEVEL_MAX}.` };
}

/**
 * `[UB.RF.31]` **Lo que se está tecleando todavía puede volverse un código de ubicación.** Un código
 * tiene exactamente 5 caracteres (`BA053`), así que mientras se escribe pasa por `B`, `BA`, `BA0` y
 * `BA05` — y ninguno de ésos es un código válido.
 *
 * ⛔ Por qué importa: el buscador de Asignación filtra con una pausa de 350 ms, y un lector de mano
 * teclea tan rápido que el filtro se dispara igual con el código a medias. Medido el 2026-11-30: al
 * escanear `TA011` quedaba `ta0` como filtro de la lista, la lista salía vacía y **las cifras del
 * encabezado se calculaban sobre ese filtro fantasma** mientras se leían como de toda la sucursal.
 *
 * ⚠️ Lo que cuesta: una búsqueda de 1 a 4 caracteres que empiece con T o B seguida de letra y
 * dígitos deja de filtrar al teclear. Sigue funcionando con Enter. Un SKU de Kepler tiene 5 dígitos
 * y ningún nombre de producto se busca con dos caracteres, así que el precio es chico y se declara.
 */
export function esPrefijoDeUbicacion(texto: string | null | undefined): boolean {
  const t = normalizeLocationCode(texto);
  return t.length > 0 && t.length < 5 && /^[TB]([A-Z]([0-9][0-9]?)?)?$/.test(t);
}

/**
 * `[UB.RF.15]` Un rack es el código de ubicación sin el nivel: zona + pasillo + 2 dígitos (`TA01`).
 * La captura por rack lo usa para elegir el rack y para pedir lo que ya tiene asignado.
 */
export const LOCATION_RACK_RE = /^([TB])([A-Z])(0[1-9]|[1-9][0-9])$/;

/** `[UB.RF.15]` El rack de un código de ubicación (`TA012` → `TA01`); `null` si no es un código válido. */
export function rackOfLocationCode(raw: string | null | undefined): string | null {
  const p = parseLocationCode(raw);
  return p.ok ? p.code.slice(0, 4) : null;
}

/** Arma el código desde sus partes. Lanza si las partes no forman un código válido. */
export function formatLocationCode(p: LocationCodeParts): string {
  const code = `${p.zona}${p.pasillo}${String(p.rack).padStart(2, '0')}${p.nivel}`;
  if (!LOCATION_CODE_RE.test(code)) throw new Error(`Partes inválidas para un código de ubicación: ${code}`);
  return code;
}

/**
 * `[GP.11.1]` Carreta (madera, para cajas) o carrito (tipo súper, para piezas y paquetes) — FASE_GP D6.
 * Viven en el mismo catálogo con la familia `carreta` (FASE_UB D8) y comparten numeración `C01`–`C99`:
 * Kepler guarda la carreta en una sola columna (`kdm2.c59`), así que la carreta 12 y el carrito 12 serían
 * el mismo valor. La base exige lo mismo con `ck_wh_bins_carreta`.
 */
export type CartKind = 'carreta' | 'carrito';

export const CART_KINDS: ReadonlyArray<{ key: CartKind; label: string; para: string }> = [
  { key: 'carreta', label: 'Carreta', para: 'cajas' },
  { key: 'carrito', label: 'Carrito', para: 'piezas y paquetes' },
];

export const CART_NUM_MAX = 99;

/** La misma expresión va en el CHECK `ck_wh_bins_carreta` (`20261120112959_gp11_1_carretas_en_catalogo`). */
export const CART_CODE_RE = /^C(0[1-9]|[1-9][0-9])$/;

export type CartCodeParse = { ok: true; code: string; numero: number } | { ok: false; code: string; motivo: string };

/**
 * Lee el código de una carreta como lo escanea la pistola (`C07`) o como lo teclea alguien en el teclado
 * numérico del celular (`7`, `07`, `c7`): todo termina en `C07`. Lo que no es un número del 1 al 99 se
 * explica.
 */
export function parseCartCode(raw: string | null | undefined): CartCodeParse {
  const limpio = normalizeLocationCode(raw);
  const m = /^C?(\d{1,2})$/.exec(limpio);
  const numero = m ? Number(m[1]) : NaN;
  if (!limpio) return { ok: false, code: limpio, motivo: 'Escanea la carreta o escribe su número.' };
  if (!(numero >= 1 && numero <= CART_NUM_MAX)) {
    return { ok: false, code: limpio, motivo: `Las carretas van de la C01 a la C${CART_NUM_MAX} (leíste «${limpio}»).` };
  }
  return { ok: true, code: formatCartCode(numero), numero };
}

/** `7` → `C07`. Lanza si el número no cabe en el formato. */
export function formatCartCode(numero: number): string {
  const code = `C${String(numero).padStart(2, '0')}`;
  if (!CART_CODE_RE.test(code)) throw new Error(`Número de carreta fuera de rango: ${numero}`);
  return code;
}

/** Cómo se lee en voz alta: "Carreta 7", "Carrito 12". */
export function describeCart(tipo: CartKind, numero: number): string {
  return `${tipo === 'carrito' ? 'Carrito' : 'Carreta'} ${numero}`;
}

/**
 * `[GP.11.4]` El pedido que va en una carreta. `suite` = `commercial.orders` (el `PD-` de preventa);
 * `kepler` = el `U-D-40` por su llave (el servidor deriva el `order_id` como `wave_orders`).
 */
export type CartOrderRef =
  | { source: 'suite'; order_id: string }
  | { source: 'kepler'; sucursal: string; serie: number; folio: string }
  /**
   * El pedido de una ola de UN pedido, sin que la pantalla descifre folios. Una tanda (varios pedidos
   * sumados por producto) responde 409: por ahora se surte sin carreta (Edgar, 2026-11-20, «tandas después»).
   */
  | { source: 'ola'; wave_id: string };

/** `cargado` lo pone el embarque (E4, D22); `manual` el coordinador; `deshecho` quien la escaneó por error. */
export type CartReleaseReason = 'cargado' | 'manual' | 'deshecho';

export interface CartOccupation {
  id: string;
  source: 'suite' | 'kepler';
  order_id: string;
  /** El pedido como lo lee la persona: `PD-000123` o `U-D-40 12345`. */
  pedido: string;
  occupied_at: string;
  occupied_by: string;
  occupied_by_name: string;
}

export interface CartRow {
  id: string;
  code: string;
  numero: number;
  tipo: CartKind;
  estado: LocationStatus;
  motivo_estado: string | null;
  /** `null` = libre. */
  ocupacion: CartOccupation | null;
}

export interface CartsResponse {
  warehouse: { id: string; code: string; name: string };
  carretas: CartRow[];
  /** Activas sin pedido / activas con pedido. Las bloqueadas y dadas de baja no cuentan en ninguna. */
  libres: number;
  ocupadas: number;
}

export interface OccupyCartBody {
  warehouse_id: string;
  /** Lo que se escaneó o tecleó (`C07` o `7`). */
  carreta: string;
  pedido: CartOrderRef;
}

export interface OccupyCartResult {
  carreta: CartRow;
  /** `true` si esa carreta ya traía este pedido: escanearla otra vez no hace nada (idempotente). */
  ya_estaba: boolean;
}

/** Alta por rango: «carretas del 1 al 40». Las que ya existen no se tocan. */
export interface BulkCartsBody {
  warehouse_id: string;
  tipo: CartKind;
  desde: number;
  hasta: number;
}

export interface BulkCartsResult {
  creadas: string[];
  ya_existian: string[];
}

/** Las carretas de una ola: con cuáles se surte ahora y si es una tanda (que por ahora va sin carreta). */
export interface WaveCartsResponse {
  wave_id: string;
  pedidos: number;
  /** Más de un pedido sumado: la carreta se decide al desconsolidar (pendiente, P-GP.6). */
  tanda: boolean;
  /**
   * Carretas activas dadas de alta en el almacén. 0 = todavía no hay catálogo: se surte sin carreta (si no,
   * el primer día bloquearía todo el surtido de la sucursal) y la pantalla lo dice.
   */
  catalogo: number;
  carretas: CartRow[];
}

/**
 * `[UB.RF.18]` **Un pasillo es un corredor con DOS frentes enfrentados** (Edgar, 2026-11-25). El
 * frente NO se escribe en el código: se **deriva** del número de rack, como las calles — los nones
 * de un lado y los pares del otro.
 *
 * Por qué derivarlo y no guardarlo: un dato que alguien captura se puede capturar mal y nadie lo
 * nota; uno que se deduce del número no. Y así `BA053` sigue siendo de 5 caracteres, con el mismo
 * CHECK en la base, el mismo `normalizeBinCode` del escáner y el mismo ancho de CODE128 en la
 * etiqueta (22.5 mm en 52 útiles) — el cambio no le cuesta nada al resto del sistema.
 *
 * Con los dos frentes parejos (confirmado por Edgar), el rack `n` queda **enfrente** del `n + 1`.
 */
export type RackFace = 'nones' | 'pares';

export function rackFace(rack: number): RackFace {
  return rack % 2 === 1 ? 'nones' : 'pares';
}

/** El rack que queda enfrente, del otro lado del corredor: 05 ↔ 06, 06 ↔ 05. */
export function rackOpuesto(rack: number): number {
  return rack % 2 === 1 ? rack + 1 : rack - 1;
}

/** Cómo se lee en voz alta: "Bodega · pasillo A · frente de nones · rack 05 · nivel 3". */
export function describeLocationCode(p: LocationCodeParts): string {
  return `${p.zona === 'T' ? 'Tienda' : 'Bodega'} · pasillo ${p.pasillo} · frente de ${rackFace(p.rack)} · rack ${String(p.rack).padStart(2, '0')} · nivel ${p.nivel}`;
}

/** Posición del pasillo en el orden de recorrido (A = 1). */
export function aisleOrder(pasillo: string): number {
  return pasillo.toUpperCase().charCodeAt(0) - 64;
}

/** Tope de racks por pasillo. Entra en el orden de recorrido para que la vuelta no pise al pasillo siguiente. */
const RACKS_POR_PASILLO = LOCATION_RACK_MAX + 1; // 100

/**
 * `[UB.RF.18]` Orden de recorrido por defecto (hoja de surtido): zona → pasillo → **el pasillo
 * completo, en serpentina** → nivel.
 *
 * Dentro del pasillo se **baja por el frente de los nones** (01, 03, 05…) y se **vuelve por el de
 * los pares** (…, 06, 04, 02). Antes iba 01, 02, 03…, que con dos frentes enfrentados obliga a
 * cruzar el corredor una vez por rack: en un pasillo de 25 racks son 24 cruces que no hacen falta.
 *
 * Tienda antes que bodega, porque es lo que se ve primero al entrar. Se puede corregir por
 * ubicación con `pick_sequence` cuando el recorrido físico no sigue el alfabeto.
 */
export function defaultPickSequence(p: LocationCodeParts): number {
  const enElPasillo = p.rack % 2 === 1 ? (p.rack + 1) / 2 : RACKS_POR_PASILLO - p.rack / 2;
  return (p.zona === 'T' ? 0 : 1) * 1_000_000 + Math.round(aisleOrder(p.pasillo) * 2) * 10_000 + enElPasillo * 10 + p.nivel;
}

// ── Respuestas HTTP ────────────────────────────────────────────────────────────────────────────

export interface WarehouseLocationRow {
  id: string;
  warehouse_id: string;
  warehouse_code: string;
  code: string;
  label: string | null;
  familia: LocationFamily;
  zona: LocationZone | null;
  pasillo: string | null;
  rack: number | null;
  nivel: number | null;
  tipo: LocationKind | null;
  estado: LocationStatus;
  motivo_estado: string | null;
  pick_sequence: number | null;
  /** Renglones de `stock_lot_locations` con cantidad > 0 en esta ubicación (no suma unidades distintas). */
  renglones_con_cantidad: number;
  /**
   * `[UB.RF.17]` Renglones de `stock_lot_locations` en esta ubicación **sin mirar la cantidad**.
   *
   * Es el testigo de que el acomodo con escaneo alguna vez escribió acá. Sin él, `renglones_con_cantidad = 0`
   * es indistinguible de «el acomodo nunca corrió en este almacén» — y eso es lo que pasaba: medido el
   * 2026-11-25, `commercial.stock_lot_locations` tenía **una sola fila en todo prod** y el mapa publicaba
   * «0 con mercancía» sobre 531 ubicaciones como si fuera un hecho de la operación (ADR-056).
   */
  renglones_totales: number;
  /** `[UB.RF.17]` Productos con asignación viva (`bin_assignments`, sin `deleted_at`) en esta ubicación. */
  productos_asignados: number;
  updated_at: string;
}

export interface WarehouseLocationsSummary {
  total: number;
  activas: number;
  bloqueadas: number;
  bajas: number;
  /** Ubicaciones con el formato nuevo (familia `ubicacion`). */
  con_formato: number;
  /** Lo que existía antes de la Fase UB con código libre. */
  legado: number;
  con_contenido: number;
  /**
   * `[UB.RF.17]` Si el acomodo con escaneo **llegó a escribir** en este almacén. Cuando es `false`,
   * `con_contenido` no es un cero de la operación sino un «todavía no medido», y así se publica
   * (ADR-056: lo que no se midió se declara, nunca se dibuja como cero).
   */
  contenido_medido: boolean;
  /** `[UB.RF.17]` Ubicaciones con al menos un producto asignado (`bin_assignments` viva). */
  con_producto: number;
  /** `[UB.RF.17]` Familias que el mapa no recorre (carreta, espera, contenedor, estiba): se declaran aparte. */
  fuera_del_mapa: number;
}

export interface WarehouseLocationsAlcance {
  todas: boolean;
  /**
   * Almacenes visibles para quien consulta (ScopeService, proyecto Almacén).
   *
   * `[UB.RF.19]` Cada uno trae **cuánto trabajo tiene**, para que la pantalla pueda decir «aquí no hay
   * nada, pero en Padre Hidalgo hay 23». Sin esto, quien no tiene almacén en su ficha abre siempre en
   * el primero por código —CEDIS, con 375 ubicaciones y 0 productos— y lee «no hay nada» sobre un
   * almacén que no es el suyo. Medido el 2026-11-25: pasó, y terminó en cinco intentos de dar de alta
   * una ubicación que ya existía.
   */
  almacenes: Array<{ id: string; code: string; name: string; ubicaciones: number; con_producto: number }>;
}

export interface WarehouseLocationsResponse {
  alcance: WarehouseLocationsAlcance;
  /** Almacén consultado; `null` si quien consulta no tiene ninguno a la vista. */
  warehouse: { id: string; code: string; name: string } | null;
  resumen: WarehouseLocationsSummary;
  ubicaciones: WarehouseLocationRow[];
}

export interface CreateWarehouseLocationBody {
  warehouse_id: string;
  code: string;
  tipo?: LocationKind | null;
  label?: string | null;
}

// ── `[UB.2]` Captura masiva ────────────────────────────────────────────────────────────────────

/** Tope por captura: más que esto es un error de rango, no una bodega (PH: ~4 pasillos × 15 × 3). */
export const LOCATION_BULK_MAX = 2000;

/** Un rango: bodega · pasillos A–D · racks 01–15 · niveles 1–3. Los extremos se incluyen. */
export interface LocationRangeSpec {
  zona: LocationZone;
  pasillo_desde: string;
  pasillo_hasta: string;
  rack_desde: number;
  rack_hasta: number;
  nivel_desde: number;
  nivel_hasta: number;
}

export type LocationRangeExpand =
  | { ok: true; total: number; partes: LocationCodeParts[] }
  | { ok: false; motivo: string };

/**
 * Expande un rango a sus códigos, en orden de recorrido. La usan la vista previa del servidor y la
 * cuenta en vivo de la pantalla ("4 pasillos × 15 racks × 3 niveles = 180"), para que las dos
 * digan lo mismo.
 */
export function expandLocationRange(r: LocationRangeSpec): LocationRangeExpand {
  if (r.zona !== 'T' && r.zona !== 'B') return { ok: false, motivo: 'Elige la zona: T (tienda) o B (bodega).' };
  const pd = String(r.pasillo_desde ?? '').trim().toUpperCase();
  const ph = String(r.pasillo_hasta ?? '').trim().toUpperCase();
  if (!/^[A-Z]$/.test(pd) || !/^[A-Z]$/.test(ph)) return { ok: false, motivo: 'Los pasillos van de la A a la Z (una letra, sin Ñ).' };
  if (pd > ph) return { ok: false, motivo: `El pasillo inicial (${pd}) va antes que el final (${ph}).` };
  const entero = (v: unknown) => (Number.isInteger(Number(v)) ? Number(v) : NaN);
  const rd = entero(r.rack_desde), rh = entero(r.rack_hasta), nd = entero(r.nivel_desde), nh = entero(r.nivel_hasta);
  if (!(rd >= 1 && rh <= LOCATION_RACK_MAX && rd <= rh)) return { ok: false, motivo: 'Los racks van del 01 al 99 y el inicial no puede pasar al final.' };
  if (!(nd >= 1 && nh <= LOCATION_LEVEL_MAX && nd <= nh)) return { ok: false, motivo: `Los niveles van del 1 al ${LOCATION_LEVEL_MAX} y el inicial no puede pasar al final.` };
  const pasillos = ph.charCodeAt(0) - pd.charCodeAt(0) + 1;
  const total = pasillos * (rh - rd + 1) * (nh - nd + 1);
  if (total > LOCATION_BULK_MAX) {
    return { ok: false, motivo: `Son ${total} ubicaciones; el tope por captura es ${LOCATION_BULK_MAX}. Pártelo en varios rangos.` };
  }
  const partes: LocationCodeParts[] = [];
  for (let a = pd.charCodeAt(0); a <= ph.charCodeAt(0); a++) {
    for (let rack = rd; rack <= rh; rack++) {
      for (let nivel = nd; nivel <= nh; nivel++) partes.push({ zona: r.zona, pasillo: String.fromCharCode(a), rack, nivel });
    }
  }
  return { ok: true, total, partes };
}

/** Un renglón de archivo: código + (opcional) tipo y nombre. `fila` = renglón del Excel, para señalarlo. */
export interface BulkLocationInputRow {
  fila?: number | null;
  code: string;
  tipo?: string | null;
  label?: string | null;
}

/** Cuerpo de vista previa y de aplicar: o un rango, o los renglones de un archivo. */
export interface BulkLocationsBody {
  warehouse_id: string;
  /** Tipo para todo el rango (en archivo, el de cada renglón gana). */
  tipo?: LocationKind | null;
  rango?: LocationRangeSpec | null;
  filas?: BulkLocationInputRow[] | null;
  /** Nombre del archivo, para la bitácora del lote. */
  archivo?: string | null;
}

/** Qué pasará con cada renglón. `baja` no se reactiva aquí: se hace en Mantenimiento (`[UB.4]`). */
export type BulkLocationAction = 'nueva' | 'existe' | 'baja' | 'repetida' | 'error';

export interface BulkLocationPreviewRow {
  fila: number | null;
  code: string;
  tipo: LocationKind | null;
  label: string | null;
  accion: BulkLocationAction;
  motivo: string | null;
}

export interface BulkLocationsPreview {
  warehouse: { id: string; code: string; name: string };
  total: number;
  conteo: Record<BulkLocationAction, number>;
  /** Para pintar: hasta 500 renglones, primero los que tienen algo que decir (error, repetida, baja). */
  filas: BulkLocationPreviewRow[];
  truncado: boolean;
}

export interface BulkLocationsResult {
  batch_id: string;
  creadas: number;
  omitidas: number;
  /** Las creadas, para imprimir sus carteles. */
  codigos: string[];
}

export interface LocationCaptureBatch {
  id: string;
  kind: 'rango' | 'archivo';
  descripcion: string;
  created_count: number;
  skipped_count: number;
  created_at: string;
  created_by_name: string | null;
  undone_at: string | null;
  undone_count: number | null;
  /** Ubicaciones del lote ya en uso (con mercancía o con productos asignados, UB.3): si hay alguna, el lote no se puede deshacer. */
  en_uso: number;
}

export interface UndoLocationBatchResult {
  batch_id: string;
  retiradas: number;
}

// ── `[UB.3]` Asignación por producto y presentación ────────────────────────────────────────────

/** Papel de una ubicación para un producto × presentación (FASE_UB §3, decisión D10). */
export type AssignmentRole = 'surtido_fijo' | 'exhibicion_tienda' | 'reserva_preferida';

/** Cada papel vive en una zona: surtido y reserva en BODEGA, exhibición en TIENDA. */
export const ASSIGNMENT_ROLES: ReadonlyArray<{ key: AssignmentRole; label: string; zona: LocationZone; unico: boolean }> = [
  { key: 'surtido_fijo', label: 'Lugar fijo de surtido', zona: 'B', unico: true },
  { key: 'exhibicion_tienda', label: 'Exhibición en tienda', zona: 'T', unico: false },
  { key: 'reserva_preferida', label: 'Reserva preferida', zona: 'B', unico: true },
];

/** De dónde sale el factor de un peldaño (lo publica `v_kepler_unit_ladder`; aquí no se inventa). */
export type PresentationFactorSource = 'base' | 'capturado' | 'derivado_del_costo' | 'sin_factor';

/** Una presentación de la escalera de Kepler de ESA sucursal. */
export interface ProductPresentation {
  peldano: 1 | 2 | 3;
  /** Rótulo de Kepler (`CJA`, `PAQ`, `PZA`…). Si es una cantidad (`500`), se muestra tal cual. */
  rotulo: string | null;
  /** Cuántas unidades base trae. `null` = Kepler no lo tiene: NO medido, nunca 0. */
  factor: number | null;
  fuente: PresentationFactorSource;
  /** Códigos de barras de este peldaño en la ficha de esa sucursal. */
  codigos: string[];
  /** Es la presentación mayor (la caja): la de mayor factor, no la última rotulada. */
  es_caja: boolean;
}

export interface ProductAssignment {
  id: string;
  bin_id: string;
  code: string;
  zona: LocationZone | null;
  estado: LocationStatus;
  presentacion: 1 | 2 | 3;
  presentacion_rotulo: string | null;
  papel: AssignmentRole;
  min_qty: number | null;
  max_qty: number | null;
}

export interface ProductLocationDetail {
  warehouse: { id: string; code: string; name: string };
  product: { id: string; sku: string; nombre: string };
  /** `false` = el almacén no tiene ficha de Kepler para este producto (o no es sucursal Kepler). */
  ficha_kepler: boolean;
  presentaciones: ProductPresentation[];
  asignaciones: ProductAssignment[];
  /** Algo que el usuario debe saber de la escalera (factor que contradice al costo, etc.). */
  aviso: string | null;
}

/** `[UB.RF.11]` Un lugar vivo del producto en el almacén (asignación cuya ubicación no está dada de baja). */
export interface ProductPlace {
  /**
   * `[UB.RF.31]` El identificador de la ASIGNACIÓN que pone al producto ahí. Viaja con el lugar
   * para que QUITARLO se pueda hacer desde donde se ve —el rack en el mapa— y no obligue a abrir la
   * ficha del producto. *Edgar, 2026-11-30: «para borrar un producto o una línea también es
   * complicado».*
   */
  id: string;
  papel: AssignmentRole;
  code: string;
  presentacion: 1 | 2 | 3;
  /** El rótulo de la presentación cuando se asignó (`PAQ`, `CJA`…). */
  rotulo: string | null;
}

/**
 * `[UB.RF.33]` **Lo que Kepler SÍ tiene y la Suite no puede ubicar.** Cuando una clave no aparece en
 * la pantalla, la pregunta siguiente siempre es la misma: ¿la escribí mal, o el sistema no la tiene?
 * Esto la contesta sin que nadie mida la base a mano.
 *
 * ⛔ Medido en prod el 2026-11-30: de las ~9,687 claves que Kepler tiene por sucursal, **617 no se
 * pueden ubicar** — 70 existen en `catalog.products` pero están **borradas**, y 547 **no están**. Los
 * 70 borrados son promociones con la clave **reciclada**: Kepler reusó `00413` para «2 PROD MOLINA =
 * GRATIS 1 SALA DE SOYA» y el catálogo de la Suite guarda la anterior, dada de baja. Lo reportó Edgar
 * con ese caso: *«el producto 00413 no pasa pero sí existe en Kepler, es una promoción»*.
 *
 * ⚠️ Esto NO arregla el hueco —el catálogo propio sigue sin seguir las claves de Kepler, y eso es de
 * la fase del catálogo, no de ésta—: hace que el callejón sin salida **diga por qué lo es**.
 */
export interface ClaveDeKepler {
  sku: string;
  /** `true` = Kepler tiene esa clave en esta sucursal. */
  en_kepler: boolean;
  /** El nombre según Kepler, que es el que la persona tiene enfrente. `null` si no está. */
  nombre: string | null;
  /** Por qué no se puede ubicar. `null` cuando sí se puede (o cuando ni Kepler la tiene). */
  motivo: 'borrado_en_catalogo' | 'no_esta_en_catalogo' | null;
}

export interface ProductLocationRow {
  product_id: string;
  sku: string;
  nombre: string;
  /** Códigos de sus lugares fijos de surtido (uno por presentación). */
  surtido_fijo: string[];
  asignaciones: number;
  /** `[UB.RF.11]` Todos sus lugares vivos, de la presentación mayor a la base: lo que la tarjeta dice en palabras. */
  lugares: ProductPlace[];
}

export type ProductLocationFilter = 'todos' | 'sin_ubicacion' | 'con_ubicacion';

/** `[UB.RF.11]` `venta` = lo que más se vendió en 30 días primero (`analytics.product_demand`); `nombre` = como antes. */
export type ProductLocationOrder = 'nombre' | 'venta';

export interface ProductLocationsList {
  warehouse: { id: string; code: string; name: string } | null;
  /** `false` = el almacén no es sucursal Kepler: no hay fichas de dónde listar productos. */
  ficha_kepler: boolean;
  /** Productos con ficha en Kepler de esta sucursal que coinciden con la búsqueda (sin el filtro de lugar fijo). */
  universo: number;
  /** Los de la página actual, con el filtro de lugar fijo puesto. */
  total: number;
  /**
   * `[UB.RF.32]` Del universo, cuántos **no tienen NINGÚN lugar** — ni de surtido en bodega ni de
   * exhibición en tienda. ⛔ Antes contaba sólo los sin lugar de BODEGA, y como `surtido_fijo` tiene
   * cero asignaciones en las 9 sucursales (medido 2026-11-30), publicaba el universo entero para
   * siempre: Yurécuaro decía «9,072 por ubicar» con 1,067 productos ya ubicados.
   */
  sin_ubicacion: number;
  /** `[UB.RF.11]` Del universo, cuántos tienen lugar en tienda (exhibición). */
  con_tienda: number;
  /**
   * `[UB.RF.32]` Del universo, cuántos tienen lugar fijo de surtido en BODEGA. Viaja aparte desde que
   * «Por ubicar» pasó a significar «sin NINGÚN lugar»: antes la pantalla lo deducía restando, y al
   * cambiar el criterio esa resta habría empezado a mentir sin que nada lo dijera.
   */
  con_bodega: number;
  /**
   * `[UB.RF.11]` Del universo, cuántos se vendieron en los últimos 30 días (sin mayoreo, como
   * `analytics.product_demand`). `null` = la sucursal no tiene venta registrada (CEDIS): la lista
   * no se puede ordenar por venta y va por nombre. Nunca 0 por falta de dato.
   */
  con_venta: number | null;
  /** `[UB.RF.11]` Ubicaciones de bodega activas: con 0, un lugar fijo de surtido sólo se da creando la ubicación. */
  ubicaciones_bodega: number;
  orden: ProductLocationOrder;
  filas: ProductLocationRow[];
  limit: number;
  offset: number;
}

export interface CreateAssignmentBody {
  warehouse_id: string;
  product_id: string;
  presentacion: 1 | 2 | 3;
  papel: AssignmentRole;
  bin_code: string;
  min_qty?: number | null;
  max_qty?: number | null;
}

export interface UpdateAssignmentBody {
  bin_code?: string;
  min_qty?: number | null;
  max_qty?: number | null;
}

// Excel producto → presentación → ubicación → papel

export interface BulkAssignmentInputRow {
  fila?: number | null;
  sku: string;
  /** `1`/`2`/`3`, el rótulo de Kepler (`CJA`) o la palabra (`caja`, `paquete`, `pieza`). */
  presentacion: string;
  ubicacion: string;
  /** `surtido`, `exhibicion`, `reserva` (o el nombre completo del papel). */
  papel: string;
  min?: string | number | null;
  max?: string | number | null;
}

export interface BulkAssignmentsBody {
  warehouse_id: string;
  filas: BulkAssignmentInputRow[];
  archivo?: string | null;
}

/** `cambia` = el producto ya tenía lugar fijo (o reserva) para esa presentación y se mueve al nuevo. */
export type BulkAssignmentAction = 'nueva' | 'cambia' | 'igual' | 'repetida' | 'error';

export interface BulkAssignmentPreviewRow {
  fila: number | null;
  sku: string;
  nombre: string | null;
  presentacion: string;
  peldano: number | null;
  ubicacion: string;
  papel: AssignmentRole | null;
  min_qty: number | null;
  max_qty: number | null;
  accion: BulkAssignmentAction;
  motivo: string | null;
}

export interface BulkAssignmentsPreview {
  warehouse: { id: string; code: string; name: string };
  total: number;
  conteo: Record<BulkAssignmentAction, number>;
  filas: BulkAssignmentPreviewRow[];
  truncado: boolean;
}

export interface BulkAssignmentsResult {
  creadas: number;
  actualizadas: number;
  omitidas: number;
}

const SINONIMOS_PAPEL: Record<string, AssignmentRole> = {
  surtido: 'surtido_fijo',
  surtido_fijo: 'surtido_fijo',
  'lugar fijo': 'surtido_fijo',
  fijo: 'surtido_fijo',
  exhibicion: 'exhibicion_tienda',
  exhibicion_tienda: 'exhibicion_tienda',
  tienda: 'exhibicion_tienda',
  reserva: 'reserva_preferida',
  reserva_preferida: 'reserva_preferida',
};

const sinAcentos = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').trim().toLowerCase();

/** Lee el papel como lo escribe la gente («Surtido», «exhibición», «reserva»). */
export function parseAssignmentRole(raw: string | null | undefined): AssignmentRole | null {
  return SINONIMOS_PAPEL[sinAcentos(String(raw ?? ''))] ?? null;
}

/** Palabras de la gente → rótulos de Kepler que pueden significar eso. */
const SINONIMOS_PRESENTACION: Record<string, string[]> = {
  caja: ['CJA', 'CAJA', 'CJ'],
  cja: ['CJA', 'CAJA', 'CJ'],
  paquete: ['PAQ', 'PAQUETE', 'PQT', 'PQ'],
  paq: ['PAQ', 'PAQUETE', 'PQT', 'PQ'],
  pieza: ['PZA', 'PZ', 'PIEZA'],
  pza: ['PZA', 'PZ', 'PIEZA'],
  bulto: ['BTO', 'BULTO'],
  exhibidor: ['EXH', 'EXHIBIDOR'],
  bolsa: ['BOL', 'BOLSA'],
};

/**
 * Qué peldaño quiso decir quien escribió «caja», «CJA» o «3», contra la escalera REAL de esa
 * sucursal. Si dos peldaños con factor comparten el rótulo, es ambiguo: se pide el número.
 */
export function resolvePresentation(
  raw: string | number | null | undefined,
  escalera: ProductPresentation[],
): { ok: true; peldano: 1 | 2 | 3; rotulo: string | null } | { ok: false; motivo: string } {
  const txt = String(raw ?? '').trim();
  if (!txt) return { ok: false, motivo: 'Falta la presentación (caja, paquete, pieza… o 1, 2, 3).' };
  const validos = escalera;
  if (/^[123]$/.test(txt)) {
    const p = validos.find((x) => x.peldano === Number(txt));
    return p ? { ok: true, peldano: p.peldano, rotulo: p.rotulo } : { ok: false, motivo: `Este producto no tiene presentación ${txt} en Kepler de esta sucursal.` };
  }
  const k = sinAcentos(txt);
  const rotulos = (SINONIMOS_PRESENTACION[k] ?? [txt.toUpperCase()]).map((r) => r.toUpperCase());
  const hits = validos.filter((x) => x.rotulo && rotulos.includes(x.rotulo.toUpperCase()));
  if (hits.length === 1) return { ok: true, peldano: hits[0].peldano, rotulo: hits[0].rotulo };
  const disponibles = validos.map((x) => `${x.peldano} = ${x.rotulo ?? 'sin rótulo'}`).join(', ');
  if (!hits.length) return { ok: false, motivo: `«${txt}» no es una presentación de este producto aquí. Tiene: ${disponibles}.` };
  return { ok: false, motivo: `«${txt}» aparece en más de un peldaño. Usa el número: ${disponibles}.` };
}
