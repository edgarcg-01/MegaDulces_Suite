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

/** Un escaneo pendiente por identificar, como lo ve el supervisor. Sin teórico ni existencia. */
export interface PendienteSinNombre {
  id: string;
  scan_uuid: string;
  /** El código tal como lo leyó el escáner. */
  barcode: string;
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

/** El texto del bloqueo de la compuerta (`evaluarCompuerta`). */
export function bloqueoSinNombre(n: number): string {
  return n === 1
    ? 'Falta 1 producto sin nombre: ponle nombre antes de firmar.'
    : `Faltan ${n} productos sin nombre: ponles nombre antes de firmar.`;
}

export const BLOQUEO_SIN_NOMBRE_NO_MEDIDO =
  'No se pudo saber si quedan productos sin nombre: no se puede firmar hasta saberlo.';
