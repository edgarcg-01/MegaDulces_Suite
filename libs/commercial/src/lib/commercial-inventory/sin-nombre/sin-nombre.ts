/**
 * ⭐⭐ `[ICR.Z1.17]` **Lo que se anota sin nombre no se pierde: lo ve el supervisor y no se firma.**
 *
 * En cuadre a cero, lo que no se anota con su producto pasa a cero: es una merma falsa. Un código
 * que no casa con ningún producto da 404 `CODIGO_DESCONOCIDO` y, hasta hoy, la captura sólo vivía
 * en el teléfono de quien la anotó. Ahora el servidor la guarda (`inventory_count_unidentified_scans`),
 * el supervisor la ve en «Atiende ahora» y le pone nombre, y la compuerta no deja firmar el acta
 * mientras quede alguna.
 *
 * Aquí lo PURO: tipos del contrato y los textos (una sola redacción para servidor y pantalla).
 */

/** Código estable de la fila de la tabla: el escaneo pendiente sigue pendiente mientras su `scan_uuid` no esté en la bitácora. */
export const CODIGO_DESCONOCIDO = 'CODIGO_DESCONOCIDO';
export const YA_TIENE_NOMBRE = 'YA_TIENE_NOMBRE';
export const SIN_NOMBRE_SIN_MIGRACION = 'SIN_NOMBRE_SIN_MIGRACION';
/** `[ICR.8E.1]` El supervisor la descartó: no entra aunque el teléfono la reenvíe. */
export const CAPTURA_DESCARTADA = 'CAPTURA_DESCARTADA';

/** `[ICR.8E.1]` (y `8E.2`) Lo que contesta «¿qué pasó con mi captura?», sin volver a mandarla. */
export interface EstadoDeMiCaptura {
  scan_uuid: string;
  /** Ya está en el folio (la misma palabra que contesta una captura repetida). */
  duplicate: boolean;
  estado: 'entro' | 'pendiente' | 'descartada' | 'no_esta';
  product_id?: string | null;
  product_name?: string | null;
  /** Por qué se descartó o por qué espera. */
  motivo?: string | null;
}

/**
 * `[ICR.8E.1]` ¿Se guarda completa esta captura rechazada? Sí a toda captura con identificador, cantidad y con qué
 * reconocerla. No: un deshacer (no es mercancía) ni un error de la red o del servidor (el teléfono la reintenta). Puro.
 */
export function seGuardaRechazada(
  dto: { scan_uuid?: unknown; undo_of?: unknown; quantity?: unknown; barcode?: unknown; product_id?: unknown } | null | undefined,
  status: number,
): boolean {
  if (!dto || status < 400 || status > 499 || status === 401 || status === 408 || status === 429) return false;
  if (dto.undo_of != null || typeof dto.scan_uuid !== 'string' || !UUID_SN.test(dto.scan_uuid)) return false;
  if (typeof dto.quantity !== 'number' || !(dto.quantity >= 0) || dto.quantity > 1_000_000) return false;
  const codigo = typeof dto.barcode === 'string' && !!dto.barcode.trim();
  return codigo || (typeof dto.product_id === 'string' && UUID_SN.test(dto.product_id));
}
const UUID_SN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** `[ICR.8E.1]` «Descartada: 12 piezas de … en TC06 · nivel 2.» */
export function mensajeDescartada(p: { cantidad: number; unit: string | null; anaquel: string; nivel: number | null }): string {
  return `Descartada: ${numero(p.cantidad)} ${unidadEnPalabras(p.unit, p.cantidad)} en ${dondeEnPalabras(p.anaquel, p.nivel)}. No entra al folio.`;
}

/** Un escaneo pendiente por identificar, como lo ve el supervisor. Sin teórico ni existencia. */
export interface PendienteSinNombre {
  id: string;
  scan_uuid: string;
  /** El código tal como lo leyó el escáner. `null` = la persona eligió el producto de la lista (`[ICR.8E.1]`). */
  barcode: string | null;
  /** `[ICR.8E.1]` Por qué no entró, en palabras. `null` = su código no se reconoce (lo de siempre). */
  motivo?: string | null;
  motivo_codigo?: string | null;
  /** `[ICR.8E.1]` El producto que la persona ya había elegido: se acepta con un toque. */
  producto?: { product_id: string; sku: string | null; product_name: string | null } | null;
  /** La cantidad TECLEADA, en la unidad que la persona dijo (`unit`). */
  cantidad: number;
  unit: string | null;
  vuelta: number | null;
  aisle_id: string | null;
  /** «TC06» · «Sin rack». */
  anaquel: string;
  zona: string | null;
  bin_id: string | null;
  /** Etiqueta del nivel («TC062») o `null` si la captura no lo trajo. */
  nivel_codigo: string | null;
  nivel: number | null;
  contado_por: string;
  contado_por_nombre: string;
  /** Hora del teléfono si vino; si no, la de llegada al servidor (ISO). */
  cuando: string;
  /**
   * ⭐ `[ICR.Z1.31]` **Ya se sabe qué es**: en ESTE folio alguien escaneó este mismo código y eligió el
   * producto (código cruzado o un «Ponerle nombre» anterior). Evidencia, no adivinanza: se ofrece con UN
   * botón «Confirmar». `null` = no hay evidencia (o hay dos productos distintos para el mismo código).
   */
  ya_se_sabe?: EvidenciaDeCodigo | null;
}

/** `[ICR.Z1.31]` Lo que el folio ya sabe de un código: un solo producto, y quiénes lo identificaron. */
export interface EvidenciaDeCodigo {
  product_id: string;
  sku: string | null;
  product_name: string | null;
  /** Nombres de las personas DISTINTAS que lo identificaron (contadores o supervisores). */
  identificado_por: string[];
}

/** `[ICR.Z1.31]` Un producto sugerido en el diálogo «Ponerle nombre», con por qué se sugiere. */
export interface SugerenciaDeNombre {
  product_id: string;
  sku: string | null;
  product_name: string | null;
  /** `nivel` = el mapa lo asigna a ese nivel y no tiene captura · `marca` = mismo prefijo de fabricante (GS1). */
  por: ('nivel' | 'marca')[];
}

/** `[ICR.Z1.31]` Prefijo de fabricante GS1 (los primeros 7 dígitos) de un código EAN/UPC; `null` si no aplica. */
export function prefijoDeFabricante(barcode: string | null | undefined): string | null {
  const c = String(barcode ?? '').trim();
  return /^[0-9]{12,14}$/.test(c) ? c.slice(0, 7) : null;
}

/** `[ICR.Z1.31]` Orden de las sugerencias: las dos razones primero, luego nivel, luego marca; máximo 5. Puro. */
export function ordenarSugerencias(cs: readonly SugerenciaDeNombre[], max = 5): SugerenciaDeNombre[] {
  const peso = (c: SugerenciaDeNombre) => (c.por.includes('nivel') ? 2 : 0) + (c.por.includes('marca') ? 1 : 0);
  return [...cs].sort((a, b) => peso(b) - peso(a) || String(a.product_name ?? '').localeCompare(String(b.product_name ?? ''))).slice(0, max);
}

/**
 * `[ICR.Z1.31]` La evidencia de UN código a partir de las capturas del folio que lo escanearon y eligieron
 * producto: un solo producto ⇒ evidencia; dos o más productos distintos ⇒ `null` (el código no dice cuál). Puro.
 */
export function evidenciaDeCapturas(
  filas: readonly { product_id: string; sku: string | null; product_name: string | null; quien: string }[],
): EvidenciaDeCodigo | null {
  if (!filas.length) return null;
  const productos = new Set(filas.map((f) => f.product_id));
  if (productos.size !== 1) return null;
  const f = filas[0];
  return { product_id: f.product_id, sku: f.sku, product_name: f.product_name, identificado_por: [...new Set(filas.map((x) => x.quien))] };
}

export type SinNombreDelFolio =
  | {
      medido: true;
      /** Pendientes de TODO el folio (es lo que bloquea la firma). */
      total_folio: number;
      /** Los que ve quien pregunta (su zona; los «sin rack» los ven todos). */
      pendientes: PendienteSinNombre[];
      alcance: { rol: 'capitan' | 'supervisor'; zonas: string[] | null };
    }
  | { medido: false; motivo: string };

export interface NombrePuesto {
  ok: true;
  pendiente_id: string;
  scan_uuid: string;
  product_id: string;
  product_name: string | null;
  cantidad: number;
  unit: string | null;
  anaquel: string;
  nivel: number | null;
  /** «Le pusiste nombre: 12 piezas de Kinder Delice en TC06 · nivel 2.» */
  mensaje: string;
  /** `[ICR.Z1.31]` Cuántos OTROS pendientes del folio con el MISMO código entraron con el mismo producto. */
  tambien?: number;
}

/** Un producto propuesto en la búsqueda por nombre (ICR.M49), ciego. */
export interface CandidatoDeNombre {
  product_id: string;
  sku: string | null;
  product_name: string | null;
  barcode: string | null;
}

/** `[ICR.Z1.17]` Un código escaneado que el catálogo reconoce como OTRO producto del que se anotó. */
export interface CodigoCruzado {
  barcode: string;
  /** `cruzado` = el catálogo lo reconoce como otro · `sin_ficha` = el catálogo no lo reconoce. */
  tipo: 'cruzado' | 'sin_ficha';
  /** Cómo lo reconoce el catálogo (vacío en `sin_ficha`). */
  el_catalogo_dice: { product_id: string; sku: string | null; nombre: string | null }[];
  /** Lo que era en realidad (con qué se anotó). */
  era: { product_id: string; sku: string | null; nombre: string | null };
  quienes: { user_id: string; nombre: string; veces: number }[];
  veces: number;
}

export type CodigosCruzados =
  | { medido: true; codigos: CodigoCruzado[]; sin_codigo_escaneado: boolean }
  | { medido: false; motivo: string };

/** Unidad en palabras («piezas», «cajas»…) para los textos. Lo desconocido se dice tal cual. */
export function unidadEnPalabras(unit: string | null | undefined, cantidad: number): string {
  const u = String(unit ?? '').trim().toUpperCase();
  const uno = cantidad === 1;
  const mapa: Record<string, [string, string]> = {
    PZA: ['pieza', 'piezas'],
    PZ: ['pieza', 'piezas'],
    CJA: ['caja', 'cajas'],
    CJ: ['caja', 'cajas'],
    PAQ: ['paquete', 'paquetes'],
    KG: ['kilo', 'kilos'],
    BLS: ['bolsa', 'bolsas'],
    EXH: ['exhibidor', 'exhibidores'],
  };
  if (!u) return uno ? 'unidad' : 'unidades';
  const m = mapa[u];
  return m ? (uno ? m[0] : m[1]) : u;
}

function numero(n: number): string {
  return Number.isInteger(n) ? String(n) : n.toLocaleString('es-MX', { maximumFractionDigits: 3 });
}

/** «TC06 · nivel 2» · «TC06» · «sin rack». */
export function dondeEnPalabras(anaquel: string, nivel: number | null): string {
  const a = anaquel && anaquel !== 'Sin rack' ? anaquel : 'sin rack';
  return nivel != null ? `${a} · nivel ${nivel}` : a;
}

export function mensajeNombrePuesto(p: { cantidad: number; unit: string | null; product_name: string | null; anaquel: string; nivel: number | null }): string {
  const que = p.product_name?.trim() || 'el producto elegido';
  return `Le pusiste nombre: ${numero(p.cantidad)} ${unidadEnPalabras(p.unit, p.cantidad)} de ${que} en ${dondeEnPalabras(p.anaquel, p.nivel)}.`;
}

/** `[ICR.Z1.31]` «… y 2 más con el mismo código.» (vacío si no hubo otros). Puro. */
export function textoTambien(n: number | null | undefined): string {
  const k = Number(n) || 0;
  return k <= 0 ? '' : k === 1 ? ' Y 1 más con el mismo código.' : ` Y ${k} más con el mismo código.`;
}

/** El texto del bloqueo de la compuerta (`evaluarCompuerta`). */
export function bloqueoSinNombre(n: number): string {
  return n === 1
    ? 'Falta 1 producto sin nombre: ponle nombre antes de firmar.'
    : `Faltan ${n} productos sin nombre: ponles nombre antes de firmar.`;
}

export const BLOQUEO_SIN_NOMBRE_NO_MEDIDO =
  'No se pudo saber si quedan productos sin nombre: no se puede firmar hasta saberlo.';
