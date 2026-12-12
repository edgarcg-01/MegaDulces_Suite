/**
 * ⭐⭐ `[ICR.UI.8][ICR.Z1.13][ICR.Z1.14]` — las reglas de la pantalla del contador que dependen del
 * ANAQUEL y de lo que la persona ya capturó en él. Viven aquí, sin Angular, porque la pantalla
 * arrastra `@zxing/browser` y Capacitor y no se monta en una prueba: así se prueban de verdad.
 *
 * Edgar, 2026-12-01: *«hacer notorio el rack que se está escribiendo; hacer aún más notorio el
 * cambio de rack»* y *«en vez de reemplazar es mejor sumarlos»*. Medido en prod (folios 00016 y
 * 00017): de 48 recapturas del mismo producto/rack/persona, **21 traían la MISMA cantidad**, casi
 * todas a < 30 s: doble toque. Por eso sumar va con candado.
 */

/** Qué es una captura dentro de su identidad (mismo producto, rack, persona y vuelta). */
export type TipoDeCaptura = 'add' | 'replace';

/** Una captura de ESTA persona en este teléfono: lo que la pantalla sabe sin preguntarle a nadie. */
export interface CapturaPropia {
  scan_uuid: string;
  count_id: string;
  product_id: string | null;
  barcode: string | null;
  sku: string | null;
  nombre: string | null;
  aisle_id: string | null;
  capture_pass: number | null;
  /**
   * ⭐ `[ICR.Z1.3]` El nivel del rack donde se capturó (`warehouse_bins.id`). Atributo, no identidad:
   * `mismaIdentidad` no lo mira (el servidor tampoco). `null`/ausente = sin nivel.
   */
  bin_id?: string | null;
  /** Lo que se tecleó, en `unit`. */
  cantidad: number;
  unit: string | null;
  tipo: TipoDeCaptura;
  /** La persona tocó «Deshacer» sobre ésta. */
  deshecha: boolean;
  /** Epoch ms de la captura (reloj del teléfono). */
  ts: number;
  /** `[ICR.R2d]` Se anotó con «No hay» (D16): la lista lo dice con esas palabras, no «0 cja». */
  noHay?: boolean;
}

/** El producto de una captura: por `product_id` si las dos lo tienen; si no, por código. */
export function mismoProducto(
  a: Pick<CapturaPropia, 'product_id' | 'barcode'>,
  b: Pick<CapturaPropia, 'product_id' | 'barcode'>,
): boolean {
  if (a.product_id && b.product_id) return a.product_id === b.product_id;
  if (a.product_id || b.product_id) return false;
  return !!a.barcode && a.barcode === b.barcode;
}

/** La misma identidad: folio, producto, anaquel y vuelta (la persona es siempre la del teléfono). */
export function mismaIdentidad(
  a: Pick<CapturaPropia, 'count_id' | 'product_id' | 'barcode' | 'aisle_id' | 'capture_pass'>,
  b: Pick<CapturaPropia, 'count_id' | 'product_id' | 'barcode' | 'aisle_id' | 'capture_pass'>,
): boolean {
  return a.count_id === b.count_id
    && (a.aisle_id ?? null) === (b.aisle_id ?? null)
    && (a.capture_pass ?? null) === (b.capture_pass ?? null)
    && mismoProducto(a, b);
}

/** «llevas 18 (12 + 6)»: lo vivo de la identidad, en orden. `null` = nada vivo. */
export interface Acumulado {
  total: number;
  partes: number[];
  /** Las capturas vivas, en orden: la última es la que deshace «Deshacer». */
  vivas: CapturaPropia[];
}

/**
 * ⭐ `[ICR.Z1.14]` El MISMO pliegue que el servidor (`capturasVivas`): `add` suma, `replace` deja
 * la identidad sólo con ésa, una deshecha no cuenta. Si las dos reglas divergen, el «llevas» que
 * ve la persona dejaría de ser lo que quedó en el folio.
 */
export function acumuladoPropio(capturas: readonly CapturaPropia[], de: CapturaPropia): Acumulado | null {
  const orden = capturas.filter((c) => mismaIdentidad(c, de)).sort((a, b) => a.ts - b.ts);
  let vivas: CapturaPropia[] = [];
  for (const c of orden) {
    if (c.deshecha) continue;
    vivas = c.tipo === 'replace' ? [c] : [...vivas, c];
  }
  if (!vivas.length) return null;
  const partes = vivas.map((c) => c.cantidad);
  return { total: +partes.reduce((a, b) => a + b, 0).toFixed(3), partes, vivas };
}

/** Lo que se va a capturar, para preguntarle al candado de doble toque. */
export type CapturaPorHacer = Pick<CapturaPropia, 'count_id' | 'product_id' | 'barcode' | 'aisle_id' | 'capture_pass' | 'cantidad' | 'unit'>;

/** Los 60 s del plan (§18.3b). Se calibra con las recapturas del conteo del 2-dic. */
export const VENTANA_DOBLE_TOQUE_MS = 60_000;

/**
 * ⛔ `[ICR.Z1.14]` **El candado de doble toque.** Misma cantidad, mismo producto, mismo anaquel y
 * vuelta, en menos de 60 s, y la anterior sigue viva → devuelve ESA captura, y la pantalla
 * pregunta «¿Otra vez 9?» (Sumar / Era el mismo). `null` = no hay nada que preguntar.
 * Una cantidad distinta, otra unidad u otro anaquel nunca preguntan: eso es contar.
 */
export function dobleToque(
  capturas: readonly CapturaPropia[],
  nueva: CapturaPorHacer,
  ahora: number,
  ventanaMs = VENTANA_DOBLE_TOQUE_MS,
): CapturaPropia | null {
  const candidatas = capturas
    .filter((c) => !c.deshecha
      && mismaIdentidad(c, nueva)
      && c.cantidad === nueva.cantidad
      && (c.unit ?? null) === (nueva.unit ?? null)
      && ahora - c.ts >= 0
      && ahora - c.ts < ventanaMs)
    .sort((a, b) => b.ts - a.ts);
  return candidatas[0] ?? null;
}

/**
 * ⛔ `[ICR.R2d]` D18 — **¿Ahora en otra unidad?** La última captura viva de esta persona, del mismo
 * producto, en el mismo anaquel, vuelta y NIVEL, si su unidad es distinta de la que se va a anotar.
 * La pantalla pregunta con un toque («¿2 cajas?» · «Sí, 2 cajas» / «No, 2 piezas»). `null` = nada que preguntar.
 * Medido: el mismo renglón y la misma persona en dos unidades, Yurécuaro 104 y La Piedad 32.
 * No pregunta: sin unidad, la mixta, «No hay», ni lo deshecho o reemplazado.
 */
export function otraUnidadQueAntes(
  capturas: readonly CapturaPropia[],
  nueva: CapturaPorHacer & { bin_id?: string | null },
): CapturaPropia | null {
  const unidad = unidadComparable(nueva.unit);
  if (!unidad) return null;
  const orden = capturas
    .filter((c) => mismaIdentidad(c, nueva) && (c.bin_id ?? null) === (nueva.bin_id ?? null))
    .sort((a, b) => a.ts - b.ts);
  let vivas: CapturaPropia[] = [];
  for (const c of orden) {
    if (c.deshecha) continue;
    vivas = c.tipo === 'replace' ? [c] : [...vivas, c];
  }
  const previa = [...vivas].reverse().find((c) => !c.noHay && !!unidadComparable(c.unit) && c.cantidad > 0);
  if (!previa) return null;
  return unidadComparable(previa.unit) === unidad ? null : previa;
}

/** La unidad para comparar: mayúsculas, sin espacios; la mixta no es una unidad. */
function unidadComparable(u: string | null | undefined): string | null {
  const t = (u ?? '').trim().toUpperCase();
  return t && t !== 'MIXTA' ? t : null;
}

/** Mayúsculas y sin espacios, guiones ni puntos: lo que la etiqueta dice, no cómo se tecleó. */
function normal(codigo: string): string {
  return codigo.toUpperCase().replace(/[\s\-_.·]/g, '');
}

/**
 * ⭐ `[ICR.UI.8]` **¿Lo escaneado es la etiqueta de ESTE anaquel?** El anaquel es `TC06` (zona,
 * pasillo, rack) y sus etiquetas son las de sus niveles: `TC061`, `TC062`… (`warehouse_bins.code` =
 * código del rack + nivel). Escanearla en la ventana de cambio confirma «Ya estoy ahí» solo.
 * ⛔ `TC07` o `TB061` no son `TC06`: sólo el código exacto o él más uno o dos dígitos de nivel
 * (el código del rack es de ancho fijo: zona, pasillo y dos dígitos).
 */
export function esEtiquetaDelAnaquel(codigo: string, anaquel: string | null | undefined): boolean {
  if (!anaquel) return false;
  const c = normal(codigo);
  const a = normal(anaquel);
  if (!c || !a) return false;
  if (c === a) return true;
  return c.startsWith(a) && /^\d{1,2}$/.test(c.slice(a.length));
}

/**
 * `[ICR.UI.8]` «Tienda · pasillo C» a partir del nombre que publica la cola
 * (`Tienda - Pasillo C - Rack 6`). Sin nombre, nada: no se inventa la zona.
 */
export function dondeEstaElAnaquel(nombre: string | null | undefined): string | null {
  const n = (nombre ?? '').trim();
  if (!n) return null;
  const partes = n.split(/\s+-\s+/).filter((p) => !/^rack\b/i.test(p));
  if (!partes.length) return null;
  return partes.map((p, i) => (i === 0 ? p : p.charAt(0).toLowerCase() + p.slice(1))).join(' · ');
}

/**
 * ⭐ `[ICR.Z1.13]` **El mapa pone este producto en OTRO lado** → las ubicaciones donde sí está
 * (dónde, nunca cuánto). `location` es lo que publica el catálogo de ubicaciones:
 * `"TC061 · BA053"`. Devuelve `null` —y la pantalla no afirma nada— si no hay anaquel, si el mapa
 * no lo ubica en ningún lado (76 % de Yurécuaro sí, 24 % no: no se sabe), o si alguna de sus
 * ubicaciones es de ESTE anaquel (el 22 % que vive en dos lados es normal, no se avisa).
 * Es aviso, no negación: se cuenta igual donde la persona está parada.
 */
export function ubicadoEnOtroAnaquel(location: string | null | undefined, anaquel: string | null | undefined): string[] | null {
  if (!anaquel) return null;
  const ubic = (location ?? '').split(/\s*[·,;]\s*/).map((x) => x.trim()).filter(Boolean);
  if (!ubic.length) return null;
  const a = normal(anaquel);
  if (ubic.some((u) => normal(u) === a || esEtiquetaDelAnaquel(u, anaquel))) return null;
  return ubic;
}
