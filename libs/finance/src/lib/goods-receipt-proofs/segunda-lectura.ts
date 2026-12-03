/**
 * `[RE.95]` — **La segunda lectura del papel: cuándo se pide, qué se le pregunta al modelo y qué se hace con lo que
 * vuelve.** Reglas puras, sin base ni red, para poder probarlas de verdad. El carril que las corre es
 * `segunda-lectura.service.ts`.
 *
 * ## Por qué existe, medido en prod el 2026-12-02 (sólo lectura)
 *
 * Pedido de Francisco con la entrada 00/0010370 (Mondelez) a la vista: *«la lectura de OCR genera un dato erróneo, y
 * cuando da un dato erróneo activar una segunda lectura OCR con IA para validar el error»*. La factura venía
 * escaneada de LADO y la primera lectura (Claude Haiku 4.5, la de siempre al subir el papel) **inventó todo**: total
 * $6,060,640.40 contra $721,735.83 de Kepler y del CFDI, UUID `3C123456-7890-ABCD-EF01-234567890ABC` (una escalera),
 * RFC `MMX010101AB2` (de relleno) y folio `NON 2026` (el sello «3 NOV 2026»). La pantalla dijo «El documento cobra de
 * MÁS $5,338,904.57».
 *
 * | 60 días de evidencias | |
 * |---|---:|
 * | evidencias | 2,107 |
 * | con total leído | 1,946 |
 * | **total leído fuera de tolerancia contra Kepler** | **398** (todas con hoja de factura) |
 * | …con un CFDI de ese monto que le da la razón a Kepler (el OCR leyó mal) | 109 |
 * | …con un CFDI que le da la razón al papel (la diferencia es real) | 139 |
 * | …sin CFDI que decida | 135 |
 *
 * ## Lo que esto NO es
 *
 * El modelo **no decide** nada: produce una segunda lectura, a CIEGAS (no se le dice cuánto «debería» decir el
 * papel). Lo que la vuelve testigo es que, sin saberlo, coincida con Kepler: dos fuentes independientes de acuerdo.
 * Sólo entonces se corrige la lectura guardada (`corrige`), y la primera queda en `ocr_raw.primera_lectura` como
 * procedencia. Si coincide con la primera (`confirma`), la diferencia es del papel; si con ninguna (`difiere`), se
 * verifica a ojo. Ninguno de los cuatro desenlaces valida ni rechaza la entrada: eso lo sigue haciendo una persona.
 */
import { cuadraDentroDeTolerancia } from '@megadulces/contracts';
import type { EstadoSegundaLectura, ResultadoSegundaLectura, SegundaLecturaResumen } from '@megadulces/contracts';
import { UUIDS_DE_EJEMPLO } from '@megadulces/platform-core';
import { uuidDeRelleno } from './expediente-verdict';
import { parecidoNombre, rfcBienFormado, rfcComparable } from './receipt-match';
import { esLlaveDeBucket } from '../supplier-payment-proofs/relectura.engine';

// ─────────────────────────────── Lo que viaja al modelo ───────────────────────────────

type Esquema = Record<string, unknown>;
const texto: Esquema = { type: 'string' };
const enumerado = (valores: readonly string[]): Esquema => ({ type: 'string', enum: [...valores] });
/** Objeto cerrado: todas sus propiedades requeridas y nada extra (lo exige structured outputs). */
function objeto(propiedades: Record<string, Esquema>): Esquema {
  return { type: 'object', properties: propiedades, required: Object.keys(propiedades), additionalProperties: false };
}

/** De qué hoja salió el total. Sólo `factura` y `remision` son del PROVEEDOR; nuestras hojas repiten lo de Kepler. */
export const ORIGENES_DEL_TOTAL = ['factura', 'remision', 'hoja_interna', 'no_se_ve'] as const;
export type OrigenDelTotal = (typeof ORIGENES_DEL_TOTAL)[number];
export const LEGIBILIDAD = ['si', 'parcial', 'no'] as const;

/**
 * La respuesta del modelo (`output_config.format`). ⛔ **Sin uniones con `null`**: structured outputs admite pocas
 * (lo midió NP.7, `lector-foto.schema.ts`); aquí todo es texto y «no se ve» es `""`. ⛔ **Los importes se COPIAN como
 * están impresos** («$721,735.83») y los convierte el código (`importeImpreso`): el modelo no calcula ni redondea.
 */
export const ESQUEMA_SEGUNDA_LECTURA: Esquema = objeto({
  legible: enumerado(LEGIBILIDAD),
  origen_del_total: enumerado(ORIGENES_DEL_TOTAL),
  total: texto,
  renglon_del_total: texto,
  subtotal: texto,
  iva: texto,
  uuid: texto,
  serie: texto,
  folio: texto,
  rfc_emisor: texto,
  nombre_emisor: texto,
  fecha: texto,
});

/**
 * Estable (sin fechas, ids ni montos): el prefijo se cachea. ⛔ Sin el monto de Kepler: la lectura va a ciegas.
 * ⛔⛔ **Sin ningún valor de ejemplo** (ni importe, ni UUID, ni RFC): `[RE.58]` midió que el modelo copia el ejemplo
 * del prompt cuando no lee el papel (22 entradas con el UUID de ejemplo). Un importe de ejemplo que casara con Kepler
 * se volvería un `corrige` falso.
 */
export const SYSTEM_SEGUNDA_LECTURA = [
  'Lees documentos escaneados de proveedores de una distribuidora de dulces en México y COPIAS lo que está impreso.',
  'Las hojas pueden venir giradas 90 grados, de cabeza o torcidas: gíralas y léelas igual.',
  'El archivo puede ser un paquete con varias hojas. Los datos se toman de la FACTURA del proveedor (la que trae folio',
  'fiscal/UUID y timbre del SAT) o, si no hay factura, de su REMISIÓN. Las hojas internas de quien recibe (orden de',
  'entrada, vale, ticket u orden de recepción de Mega Dulces / De Los Altos) NO son del proveedor: si el único total',
  'que ves está en una de ellas, origen_del_total = "hoja_interna".',
  'El EMISOR es el proveedor que vende; el receptor es Mega Dulces / De Los Altos: no los confundas.',
  'total = el importe TOTAL a pagar del documento, con impuestos, copiado tal cual está impreso (con su signo de pesos,',
  'comas y punto decimal). No es el subtotal, ni un renglón, ni la suma de una columna, ni el total con letra.',
  'No sumes ni calcules nada.',
  'renglon_del_total = el texto del renglón donde está ese total, tal cual (máximo 80 caracteres).',
  'uuid = el folio fiscal de 36 caracteres (8-4-4-4-12). Cópialo sólo si lo lees COMPLETO y carácter por carácter.',
  'Nunca inventes, completes ni corrijas un dato. Lo que no se ve con certeza va como cadena vacía "".',
].join('\n');

export const INSTRUCCION_SEGUNDA_LECTURA = 'Lee el archivo y devuelve sus datos con el esquema. Revisa todas las páginas.';

// ─────────────────────────────── Lo que vuelve del modelo ───────────────────────────────

/** Un importe impreso a número: «$721,735.83», «721735.83», «1.234,50», «MXN 9,812.00». `null` si no es importe. */
export function importeImpreso(t: unknown): number | null {
  let s = String(t ?? '').toUpperCase().replace(/MXN|M\.N\.|PESOS|\$|\s/g, '');
  if (!s || s.startsWith('-') || /^\(.*\)$/.test(s)) return null;
  if (!/^[\d.,]+$/.test(s) || !/\d/.test(s)) return null;
  const p = s.lastIndexOf('.');
  const c = s.lastIndexOf(',');
  if (p >= 0 && c >= 0) {
    // El separador decimal es el que va al final.
    s = p > c ? s.replace(/,/g, '') : s.replace(/\./g, '').replace(',', '.');
  } else if (c >= 0) {
    const partes = s.split(',');
    // Una sola coma con dos dígitos detrás es decimal («735,83»); si no, son miles («721,735»).
    s = partes.length === 2 && partes[1].length === 2 ? partes.join('.') : partes.join('');
  } else if (p >= 0) {
    const partes = s.split('.');
    if (partes.length > 2) s = partes[partes.length - 1].length === 2 ? `${partes.slice(0, -1).join('')}.${partes[partes.length - 1]}` : partes.join('');
  }
  const n = Number(s);
  return Number.isFinite(n) ? Math.round(n * 100) / 100 : null;
}

const MESES: Record<string, number> = { ENE: 1, FEB: 2, MAR: 3, ABR: 4, MAY: 5, JUN: 6, JUL: 7, AGO: 8, SEP: 9, SET: 9, OCT: 10, NOV: 11, DIC: 12 };

/** Una fecha impresa a `YYYY-MM-DD`, en el orden de México (día/mes/año). `null` si no se reconoce o no existe. */
export function fechaImpresa(t: unknown): string | null {
  const s = String(t ?? '').toUpperCase().normalize('NFD').replace(/[̀-ͯ]/g, '').trim();
  let y = 0, m = 0, d = 0;
  let r = /(\d{4})-(\d{2})-(\d{2})/.exec(s);
  if (r) { y = +r[1]; m = +r[2]; d = +r[3]; }
  else if ((r = /\b(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})\b/.exec(s))) { d = +r[1]; m = +r[2]; y = +r[3]; }
  else if ((r = /\b(\d{1,2})[\s/.-]*(?:DE\s+)?([A-Z]{3})[A-Z]*\.?[\s/.-]*(?:DE(?:L)?\s+)?(\d{4})\b/.exec(s)) && MESES[r[2]]) {
    d = +r[1]; m = MESES[r[2]]; y = +r[3];
  } else return null;
  const f = new Date(Date.UTC(y, m - 1, d));
  if (f.getUTCFullYear() !== y || f.getUTCMonth() !== m - 1 || f.getUTCDate() !== d || y < 2000 || y > 2100) return null;
  return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

/** Un UUID que se puede usar como llave: forma 8-4-4-4-12, ni de ejemplo ni de relleno. */
export function uuidUsable(t: unknown): string | null {
  const u = String(t ?? '').toUpperCase().replace(/\s+/g, '');
  if (!/^[0-9A-F]{8}-[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{12}$/.test(u)) return null;
  return UUIDS_DE_EJEMPLO.has(u) || uuidDeRelleno(u) ? null : u;
}

export interface CamposSegundaLectura {
  legible: (typeof LEGIBILIDAD)[number];
  origen: OrigenDelTotal;
  total: number | null;
  subtotal: number | null;
  iva: number | null;
  /** El renglón donde leyó el total, tal cual. */
  evidencia: string | null;
  uuid: string | null;
  /** Serie y folio juntos («AA-4284361»), como los guarda la primera lectura. */
  folio: string | null;
  rfc: string | null;
  proveedor: string | null;
  /** `YYYY-MM-DD`. */
  fecha: string | null;
}

const corto = (v: unknown, max: number): string | null => {
  const t = typeof v === 'string' ? v.trim().replace(/\s+/g, ' ') : '';
  return t ? t.slice(0, max) : null;
};

/** Lo que devolvió el modelo, validado. `null` si no tiene la forma del esquema (no se inventa nada para llenarla). */
export function lecturaDesdeModelo(crudo: unknown): CamposSegundaLectura | null {
  if (!crudo || typeof crudo !== 'object') return null;
  const o = crudo as Record<string, unknown>;
  const legible = (LEGIBILIDAD as readonly string[]).includes(String(o['legible'])) ? o['legible'] as CamposSegundaLectura['legible'] : null;
  const origen = (ORIGENES_DEL_TOTAL as readonly string[]).includes(String(o['origen_del_total'])) ? o['origen_del_total'] as OrigenDelTotal : null;
  if (!legible || !origen) return null;
  const serie = corto(o['serie'], 10);
  const folio = corto(o['folio'], 40);
  const rfc = corto(o['rfc_emisor'], 20)?.toUpperCase().replace(/[\s-]/g, '') ?? null;
  return {
    legible, origen,
    total: importeImpreso(o['total']),
    subtotal: importeImpreso(o['subtotal']),
    iva: importeImpreso(o['iva']),
    evidencia: corto(o['renglon_del_total'], 80),
    uuid: uuidUsable(o['uuid']),
    folio: folio && serie && !folio.toUpperCase().startsWith(serie.toUpperCase()) ? `${serie}-${folio}` : folio,
    rfc: rfc && rfcBienFormado(rfc) ? rfc : null,
    proveedor: corto(o['nombre_emisor'], 120),
    fecha: fechaImpresa(o['fecha']),
  };
}

// ─────────────────────────────── Cuándo se pide y qué hoja ───────────────────────────────

/** Lo que el carril necesita de una fila de `finance.goods_receipt_proofs`. Los `numeric` llegan como texto. */
export interface FilaParaReleer {
  id: string;
  files: unknown;
  receipt_monto: number | string | null;
  ocr_monto: number | string | null;
  ocr_subtotal: number | string | null;
  ocr_raw: unknown;
  proveedor_nombre: string | null;
  proveedor_rfc: string | null;
}

/** La lectura cruda guardada (`ocr_raw`, jsonb). `null` si no es un objeto. */
export function crudoDe(raw: unknown): Record<string, unknown> | null {
  if (raw && typeof raw === 'object' && !Array.isArray(raw)) return raw as Record<string, unknown>;
  if (typeof raw === 'string' && raw.trim().startsWith('{')) {
    try { const o = JSON.parse(raw); return o && typeof o === 'object' ? o as Record<string, unknown> : null; } catch { return null; }
  }
  return null;
}

export interface HojaParaReleer { key: string; name: string | null; role: string }

/**
 * La hoja que se relee: la del PROVEEDOR (rol `factura`, si no `remision`) con su archivo en NUESTRO bucket. Las
 * internas (orden de entrada, vale) no: repiten lo de Kepler y harían que la segunda lectura «cuadrara» sola.
 */
export function hojaParaReleer(files: unknown): HojaParaReleer | null {
  const lista = (Array.isArray(files) ? files : typeof files === 'string' ? (() => { try { return JSON.parse(files); } catch { return []; } })() : []) as Array<Record<string, unknown>>;
  for (const rol of ['factura', 'remision']) {
    const h = (Array.isArray(lista) ? lista : []).find((f) => f?.['role'] === rol && esLlaveDeBucket(String(f?.['public_id'] ?? '')));
    if (h) return { key: String(h['public_id']), name: typeof h['name'] === 'string' ? h['name'] : null, role: rol };
  }
  return null;
}

// ─────────────────────────────── Qué se hace con lo que vuelve ───────────────────────────────

const num = (v: unknown): number | null => (v == null || v === '' ? null : Number.isFinite(Number(v)) ? Number(v) : null);

/**
 * El desenlace. `corrige` sólo con un total de la hoja DEL PROVEEDOR que cuadra con Kepler (la regla de siempre,
 * `cuadraDentroDeTolerancia`, también por subtotal como al subir el papel); `confirma` si repite a la primera.
 */
export function resultadoSegundaLectura(
  base: { primeraTotal: number | null; kepler: number },
  s: Pick<CamposSegundaLectura, 'origen' | 'total' | 'subtotal'>,
): ResultadoSegundaLectura {
  if ((s.origen !== 'factura' && s.origen !== 'remision') || s.total == null) return 'sin_total';
  const cuadra = (v: number | null) => v != null && base.kepler > 0 && cuadraDentroDeTolerancia(v - base.kepler, base.kepler);
  if (cuadra(s.total) || cuadra(s.subtotal)) return 'corrige';
  if (base.primeraTotal != null && base.primeraTotal > 0 && cuadraDentroDeTolerancia(s.total - base.primeraTotal, base.primeraTotal)) return 'confirma';
  return 'difiere';
}

/** Lo que se guarda en `ocr_raw.segunda_lectura`: el resumen de la pantalla más la procedencia de la llamada. */
export interface SegundaLecturaGuardada extends SegundaLecturaResumen {
  v: 1;
  /** Si hubo llamada al modelo (cuenta contra el tope diario). */
  cobrada: boolean;
  effort: string | null;
  origen: OrigenDelTotal | null;
  subtotal: number | null;
  hoja: string | null;
  tokens: { entrada: number; salida: number } | null;
}

export interface ParcheSegundaLectura {
  /** Columnas de `finance.goods_receipt_proofs` que cambian (vacío salvo `corrige`). */
  columnas: Record<string, unknown>;
  /** La lectura cruda completa, ya con `segunda_lectura` (y `primera_lectura` si corrigió). */
  ocr_raw: Record<string, unknown>;
}

/**
 * El cambio a la fila. Con `corrige`, la lectura guardada pasa a ser la segunda —total, subtotal, IVA y las LLAVES
 * (UUID, folio, RFC, emisor, fecha)—, porque la primera ya demostró que no leía ese papel: sus llaves inventadas
 * ligarían la factura equivocada. Las señales derivadas (`monto_match`, el descuadre y el parecido del proveedor) se
 * recalculan con las mismas primitivas que al subir. Los renglones y el sello/firma de la primera se conservan.
 * Con cualquier otro desenlace sólo se agrega `segunda_lectura`: la fila no cambia.
 */
export function parcheSegundaLectura(
  fila: FilaParaReleer, guardada: SegundaLecturaGuardada, campos: CamposSegundaLectura | null,
  opciones: { conSenalesDeProveedor: boolean } = { conSenalesDeProveedor: true },
): ParcheSegundaLectura {
  const crudo = crudoDe(fila.ocr_raw) ?? {};
  if (guardada.resultado !== 'corrige' || !campos) {
    return { columnas: {}, ocr_raw: { ...crudo, segunda_lectura: guardada } };
  }
  const kepler = num(fila.receipt_monto) ?? 0;
  const primera = {
    total: crudo['total'] ?? num(fila.ocr_monto), subtotal: crudo['subtotal'] ?? num(fila.ocr_subtotal), iva: crudo['iva'] ?? null,
    uuid: crudo['uuid'] ?? null, folio: crudo['folio'] ?? null, rfc: crudo['rfc'] ?? null,
    proveedor: crudo['proveedor'] ?? null, fecha: crudo['fecha'] ?? null,
  };
  const difs = [campos.total, campos.subtotal].filter((v): v is number => v != null).map((v) => Math.abs(v - kepler));
  const columnas: Record<string, unknown> = {
    ocr_monto: campos.total, ocr_subtotal: campos.subtotal, ocr_iva: campos.iva,
    ocr_folio: campos.folio, ocr_rfc: campos.rfc, ocr_proveedor: campos.proveedor, ocr_fecha: campos.fecha,
    monto_match: true, discrepancy_kind: 'cuadra', discrepancy_amount: difs.length ? Math.round(Math.min(...difs) * 100) / 100 : 0,
  };
  if (opciones.conSenalesDeProveedor) {
    const rfcPapel = campos.rfc && rfcBienFormado(campos.rfc) ? rfcComparable(campos.rfc) : null;
    const rfcKepler = rfcBienFormado(fila.proveedor_rfc) ? rfcComparable(fila.proveedor_rfc) : null;
    columnas['prov_score'] = parecidoNombre(campos.proveedor, fila.proveedor_nombre);
    columnas['prov_rfc_match'] = rfcPapel && rfcKepler ? rfcPapel === rfcKepler : null;
  }
  return {
    columnas,
    ocr_raw: {
      ...crudo,
      total: campos.total, subtotal: campos.subtotal, iva: campos.iva,
      uuid: campos.uuid, folio: campos.folio, rfc: campos.rfc, proveedor: campos.proveedor, fecha: campos.fecha,
      primera_lectura: primera,
      segunda_lectura: guardada,
    },
  };
}

/** El resumen para la pantalla, leído de `ocr_raw.segunda_lectura`. `null` si no hubo segunda lectura. */
export function resumenSegundaLectura(raw: unknown): SegundaLecturaResumen | null {
  const s = crudoDe(crudoDe(raw)?.['segunda_lectura']);
  if (!s) return null;
  const ESTADOS: readonly EstadoSegundaLectura[] = ['leida', 'ilegible', 'rechazada', 'incompleta', 'fallida', 'sin_archivo'];
  const RESULTADOS: readonly ResultadoSegundaLectura[] = ['corrige', 'confirma', 'difiere', 'sin_total'];
  const estado = ESTADOS.find((e) => e === s['estado']);
  if (!estado) return null;
  const txt = (v: unknown) => (typeof v === 'string' && v ? v : null);
  return {
    estado,
    resultado: RESULTADOS.find((r) => r === s['resultado']) ?? null,
    total: num(s['total']), primera_total: num(s['primera_total']),
    uuid: txt(s['uuid']), evidencia: txt(s['evidencia']),
    modelo: txt(s['modelo']) ?? '', at: txt(s['at']) ?? '', motivo: txt(s['motivo']),
  };
}

// ─────────────────────────────── El interruptor y el tope ───────────────────────────────

export interface ConfigSegundaLectura {
  /** Encendida salvo `RE_SEGUNDA_LECTURA=apagada`. */
  habilitada: boolean;
  modelo: string;
  /** `output_config.effort`. `null` = no se manda (Haiku 4.5 responde 400 si se manda). */
  effort: string | null;
  maxTokens: number;
  /** Lecturas con llamada al modelo por día (hora de México), en todo el tenant. 0 = ninguna. */
  topeDiario: number;
  /** Lecturas por pasada (cada 15 min). */
  lote: number;
  advertencias: string[];
}

/**
 * El más capaz: un total mal leído cuesta más que la llamada (Opus 5.5: $4 / $20 por millón de tokens; estimado
 * ~$0.10 por factura de 3 hojas). Lo mismo que ALC.4 para leer constancias.
 */
export const MODELO_DEFECTO = 'claude-opus-5-5';
export const EFFORT_DEFECTO = 'medium';
export const EFFORTS_VALIDOS = ['low', 'medium', 'high', 'xhigh', 'max'] as const;
/** El JSON cabe en ~400 tokens; el resto es para el razonamiento adaptativo de leer una hoja girada. */
export const MAX_TOKENS_DEFECTO = 8000;
/** ~7 al día son nuevas (200 al mes fuera de tolerancia); el resto del tope drena el rezago (398) en ~8 días. */
export const TOPE_DIARIO_DEFECTO = 60;
export const LOTE_DEFECTO = 5;

/**
 * ⭐ **Encendida por defecto** —a diferencia de NP.7 y ALC.4, que esperan una decisión de datos personales (D6/D9)—:
 * aquí no sale ningún dato nuevo. El MISMO papel ya se le manda al mismo proveedor en la primera lectura, al subirlo.
 * Lo que sí cuesta es dinero, y por eso hay tope. ⛔ Un valor mal escrito no se convierte en uno más caro: un tope o
 * un lote que no es entero se lee como 0 (ninguna lectura) y queda en `advertencias`.
 */
export function leerConfigSegundaLectura(env: Record<string, string | undefined> = process.env): ConfigSegundaLectura {
  const advertencias: string[] = [];
  const entero = (clave: string, defecto: number): number => {
    const t = String(env[clave] ?? '').trim();
    if (!t) return defecto;
    if (/^\d+$/.test(t)) return Number(t);
    advertencias.push(`${clave}="${t}" no es un entero >= 0: se usa 0 (ninguna lectura)`);
    return 0;
  };
  const modelo = String(env['RE_SEGUNDA_LECTURA_MODELO'] ?? '').trim() || MODELO_DEFECTO;
  const e = String(env['RE_SEGUNDA_LECTURA_EFFORT'] ?? '').trim().toLowerCase();
  let effort: string | null = EFFORT_DEFECTO;
  if (e === 'none' || e === 'ninguno') effort = null;
  else if ((EFFORTS_VALIDOS as readonly string[]).includes(e)) effort = e;
  else if (e) advertencias.push(`RE_SEGUNDA_LECTURA_EFFORT="${e}" no es ${EFFORTS_VALIDOS.join('|')}|none: se usa ${EFFORT_DEFECTO}`);
  if (modelo.startsWith('claude-haiku-4-5')) effort = null;
  return {
    habilitada: String(env['RE_SEGUNDA_LECTURA'] ?? '').trim().toLowerCase() !== 'apagada',
    modelo, effort, maxTokens: MAX_TOKENS_DEFECTO,
    topeDiario: entero('RE_SEGUNDA_LECTURA_TOPE_DIARIO', TOPE_DIARIO_DEFECTO),
    lote: Math.min(20, entero('RE_SEGUNDA_LECTURA_LOTE', LOTE_DEFECTO)),
    advertencias,
  };
}

// ─────────────────────────────── La pasada y su latido ───────────────────────────────

/** Por qué una evidencia no se pudo releer en esta pasada. Cada motivo se cuenta aparte, nunca un total mudo. */
export type MotivoSinReleer = 'sin_hoja' | 'sin_archivo' | 'tipo_no_leible' | 'ilegible' | 'rechazada' | 'incompleta' | 'fallida' | 'reintentar';

export interface ResultadoPasada {
  revisadas: number;
  releidas: number;
  /** Desenlaces de las releídas. */
  por_resultado: Record<ResultadoSegundaLectura, number>;
  sin_releer: Record<MotivoSinReleer, number>;
  /** Llamadas al modelo hoy ANTES de esta pasada, las de esta pasada, y el tope del día. */
  hoy: number;
  cobradas: number;
  tope: number;
  tokens: { entrada: number; salida: number };
  errores: string[];
  ms: number;
}

export function pasadaVacia(): ResultadoPasada {
  return {
    revisadas: 0, releidas: 0,
    por_resultado: { corrige: 0, confirma: 0, difiere: 0, sin_total: 0 },
    sin_releer: { sin_hoja: 0, sin_archivo: 0, tipo_no_leible: 0, ilegible: 0, rechazada: 0, incompleta: 0, fallida: 0, reintentar: 0 },
    hoy: 0, cobradas: 0, tope: 0, tokens: { entrada: 0, salida: 0 }, errores: [], ms: 0,
  };
}

/**
 * El latido mide ENTREGA (ADR-053): una pasada que revisó evidencias y no releyó ninguna no está bien, aunque no haya
 * tirado una excepción. ⛔ `revisadas === 0` NO es error: es la cola vacía (o el tope del día ya alcanzado).
 */
export function veredictoPasada(r: ResultadoPasada): 'ok' | 'error' {
  if (r.errores.length) return 'error';
  if (r.revisadas > 0 && r.releidas === 0 && r.sin_releer.reintentar > 0) return 'error';
  return 'ok';
}

export function notaPasada(r: ResultadoPasada): string {
  const motivos = (Object.entries(r.sin_releer) as [MotivoSinReleer, number][]).filter(([, n]) => n > 0).map(([k, n]) => `${k} ${n}`);
  const res = (Object.entries(r.por_resultado) as [ResultadoSegundaLectura, number][]).filter(([, n]) => n > 0).map(([k, n]) => `${k} ${n}`);
  return [
    `${r.releidas}/${r.revisadas} releidas`,
    res.length ? res.join(', ') : null,
    motivos.length ? `sin releer: ${motivos.join(', ')}` : null,
    `hoy ${r.hoy + r.cobradas}/${r.tope}`,
    r.tokens.entrada ? `tokens ${r.tokens.entrada}+${r.tokens.salida}` : null,
  ].filter(Boolean).join(' · ');
}
