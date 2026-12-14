/**
 * `[GP.14]` `[GP.15]` `[GP.ST.6]` La carga del camión por escaneo (FASE_GP §6 E4; anexo Telemarketing §3).
 *
 * Quien carga elige la unidad, ve los pedidos que se le asignaron (D19: antes de cargar) con sus bultos, y escanea
 * la etiqueta de cada bulto sobre la estiba elegida (D18). Sólo sube lo checado; el bulto de un pedido de otra
 * unidad, o uno ya escaneado, se avisa y no se cuenta; «Terminar carga» sólo con todo arriba. Al subir el último
 * bulto de un pedido, su carreta se libera sola (D22). Antes de cargar, lo checado espera en una posición de
 * embarque (`E01`…, familia `espera`; D16), escaneando posición y bulto.
 *
 * El bulto se reconoce por la etiqueta del checado (`codigoEtiqueta` en `apps/view/.../checado-etiquetas.ts`):
 * 12 dígitos = los últimos 7 dígitos del folio + `1` (caja P) o `2` (cerrada) + número a 4 dígitos. ⚠️ No dice la
 * serie ni la sucursal: el servidor lo cruza con los pedidos de la unidad que se carga ({@link leerCodigoBulto}).
 */

/** `C` = unidad cerrada (su número es su lugar «n» entre las cerradas); `P` = caja de paquetería (su número P1, P2…). */
export type EmbarqueBultoTipo = 'C' | 'P';

/** Los 7 dígitos del folio que lleva la etiqueta: la MISMA regla que `codigoEtiqueta` (la prueba de la vista lo fija). */
export function folioDeEtiqueta(orderCode: string): string {
  const s = String(orderCode ?? '');
  return (s.split('-').pop() ?? s).replace(/\D/g, '').slice(-7).padStart(7, '0');
}

/** El código de barras del bulto (12 dígitos). Igual a `codigoEtiqueta(orderCode, tipo, numero)` de la vista. */
export function codigoDeBulto(orderCode: string, tipo: EmbarqueBultoTipo, numero: number): string {
  return `${folioDeEtiqueta(orderCode)}${tipo === 'P' ? '1' : '2'}${String(Math.max(0, Math.trunc(numero)) % 10000).padStart(4, '0')}`;
}

export type EmbarqueLectura =
  | { ok: true; folio: string; tipo: EmbarqueBultoTipo; numero: number; codigo: string }
  | { ok: false; motivo: string };

/** Lee lo que mandó la pistola. Tolera espacios y saltos de línea; nada más. */
export function leerCodigoBulto(raw: unknown): EmbarqueLectura {
  const codigo = String(raw ?? '').replace(/\s+/g, '');
  if (!/^\d{12}$/.test(codigo)) return { ok: false, motivo: 'Eso no es una etiqueta de bulto: se esperan 12 dígitos.' };
  const tipoDigito = codigo[7];
  if (tipoDigito !== '1' && tipoDigito !== '2') return { ok: false, motivo: 'Eso no es una etiqueta de bulto del checado.' };
  const numero = Number(codigo.slice(8));
  if (!(numero > 0)) return { ok: false, motivo: 'La etiqueta no trae número de bulto.' };
  return { ok: true, folio: codigo.slice(0, 7), tipo: tipoDigito === '1' ? 'P' : 'C', numero, codigo };
}

/** `E01`–`E99` (FASE_UB D8). */
export const POSICION_EMBARQUE_RE = /^E(0[1-9]|[1-9][0-9])$/;
export const POSICION_EMBARQUE_MAX = 99;
export const ESTIBAS_MAX = 60;

export function codigoDePosicion(n: number): string {
  return `E${String(Math.trunc(n)).padStart(2, '0')}`;
}

/** `e3`, `E3`, `E03` → `E03`; otra cosa → null. */
export function leerCodigoPosicion(raw: unknown): string | null {
  const m = /^E0*([1-9][0-9]?)$/i.exec(String(raw ?? '').replace(/\s+/g, ''));
  if (!m) return null;
  const code = codigoDePosicion(Number(m[1]));
  return POSICION_EMBARQUE_RE.test(code) ? code : null;
}

// ─── Lecturas ──────────────────────────────────────────────────────────────────────────────

export interface EmbarqueBulto {
  tipo: EmbarqueBultoTipo;
  numero: number;
  /** Su lugar entre todos los bultos del pedido: «n de total» (GP.ST.14). */
  n: number;
  total: number;
  codigo: string;
  /** Lo que dice la etiqueta en grande: «3/12», o «11/12 · P1». */
  etiqueta: string;
  cargado: boolean;
  estiba: number | null;
  /** La posición de embarque donde espera, si se acomodó (GP.14.2). */
  posicion: string | null;
}

/** De dónde sale la parada: `medido` = la da la vista de unidad y parada (GP.ST.10); si no, no se inventa. */
export type EmbarqueParadaFuente = 'medido' | 'no_medido';

export interface EmbarqueCargaPedido {
  load_order_id: string;
  check_id: string;
  order_code: string;
  destino: string | null;
  parada: number | null;
  ruta: string | null;
  parada_fuente: EmbarqueParadaFuente;
  bultos: EmbarqueBulto[];
  cargados: number;
  total: number;
  completo: boolean;
  /** ISO: cuando subió su último bulto (y se liberó su carreta). */
  cargado_at: string | null;
}

export interface EmbarqueEscaneoReciente {
  id: string;
  order_code: string;
  etiqueta: string;
  estiba: number;
  scanned_at: string;
  scanned_by_name: string;
}

export type EmbarqueCargaStatus = 'abierta' | 'terminada' | 'cancelada';

export interface EmbarqueCarga {
  id: string;
  status: EmbarqueCargaStatus;
  warehouse_id: string;
  unidad: { id: string; etiqueta: string; estibas: number | null; kepler_code: string | null };
  abierta_por: string;
  abierta_at: string;
  terminada_at: string | null;
  pedidos: EmbarqueCargaPedido[];
  total_bultos: number;
  cargados: number;
  /** Sólo con al menos un pedido y todos sus bultos arriba (GP.ST.6). */
  puede_terminar: boolean;
  /** Lo que falta, dicho por pedido: «UD4001-0002840: 3/12, 4/12». Vacío si no falta nada. */
  faltan: string[];
  recientes: EmbarqueEscaneoReciente[];
}

export interface EmbarqueUnidad {
  id: string;
  etiqueta: string;
  placa: string;
  economico: string | null;
  kepler_code: string | null;
  /** null = no se ha dicho cuántas estibas tiene (se pide antes de cargar; nunca 0). */
  estibas: number | null;
  carga_abierta: { id: string; pedidos: number; total_bultos: number; cargados: number; abierta_por: string; abierta_at: string } | null;
}

export interface EmbarqueAlmacenRef {
  id: string;
  code: string;
  nombre: string;
}

export interface EmbarqueUnidadesResponse {
  warehouse: EmbarqueAlmacenRef;
  unidades: EmbarqueUnidad[];
}

export interface EmbarquePedidoSinUnidad {
  check_id: string;
  order_code: string;
  destino: string | null;
  checado_at: string;
  bultos: number;
  /** La unidad que trae el pedido según la vista de unidad y parada (GP.ST.10); null = no medido. */
  unidad_kepler: string | null;
  parada: number | null;
  /** La unidad de Kepler del pedido coincide con la que se está cargando. */
  sugerido: boolean;
}

export interface EmbarquePedidosSinUnidadResponse {
  pedidos: EmbarquePedidoSinUnidad[];
  /** Ventana que se mira (checados de los últimos N días): un listado con tope lo dice. */
  dias: number;
  parada_fuente: EmbarqueParadaFuente;
}

export interface EmbarquePosicion {
  id: string;
  code: string;
  estado: 'activa' | 'bloqueada' | 'baja';
  bultos: number;
  pedidos: string[];
}

export interface EmbarquePosicionesResponse {
  warehouse: EmbarqueAlmacenRef;
  posiciones: EmbarquePosicion[];
}

// ─── Escrituras ────────────────────────────────────────────────────────────────────────────

export interface EmbarqueAbrirCargaDto {
  warehouse_id: string;
  vehicle_id: string;
}

export interface EmbarqueAsignarDto {
  check_id: string;
}

export interface EmbarqueEstibasDto {
  estibas: number;
}

export interface EmbarqueEscanearDto {
  codigo: string;
  estiba: number;
}

export type EmbarqueEscaneoResultado =
  | 'cargado'
  | 'ya_cargado'
  | 'otra_unidad'
  | 'sin_unidad'
  | 'sin_checar'
  | 'no_es_del_pedido'
  | 'no_encontrado'
  | 'ambiguo'
  | 'invalido'
  | 'estiba_invalida';

export interface EmbarqueEscaneoResponse {
  resultado: EmbarqueEscaneoResultado;
  /** Lo que se le dice a quien carga, en una frase. */
  mensaje: string;
  /** El pedido que acaba de quedar completo con este bulto (y cuya carreta se liberó), si fue el caso. */
  pedido_completo: string | null;
  carretas_liberadas: string[];
  carga: EmbarqueCarga;
}

export interface EmbarqueAltaPosicionesDto {
  warehouse_id: string;
  desde: number;
  hasta: number;
}

export interface EmbarqueAltaPosicionesResult {
  creadas: string[];
  ya_existian: string[];
}

export interface EmbarqueAcomodarDto {
  warehouse_id: string;
  posicion: string;
  codigo: string;
}

export type EmbarqueAcomodoResultado = 'acomodado' | 'movido' | 'ya_estaba' | 'ya_cargado' | 'sin_checar' | 'no_encontrado' | 'ambiguo' | 'invalido';

export interface EmbarqueAcomodoResponse {
  resultado: EmbarqueAcomodoResultado;
  mensaje: string;
  posicion: EmbarquePosicion | null;
}

/**
 * `[GP.12.5]` Lo que necesita quien escribe EMBARCADO en Kepler cuando una unidad quedó cargada completa
 * (`EmbarqueCargaService.cargaCompleta`). Sólo se entrega con la carga TERMINADA (todos los bultos arriba).
 */
export interface EmbarqueCargaCompleta {
  load_id: string;
  warehouse_id: string;
  unidad: { vehicle_id: string; etiqueta: string; kepler_code: string | null };
  terminada_at: string;
  terminada_por: { id: string; nombre: string };
  pedidos: Array<{
    check_id: string;
    order_id: string;
    order_code: string;
    kepler_sucursal: string | null;
    kepler_serie: number | null;
    kepler_folio: string | null;
    bultos: number;
    /** Las estibas donde quedaron sus bultos, sin repetir y en orden (Kepler `c61`). */
    estibas: number[];
    /** Las posiciones de embarque donde esperó (Kepler `c60`), sin repetir. */
    posiciones: string[];
  }>;
}
