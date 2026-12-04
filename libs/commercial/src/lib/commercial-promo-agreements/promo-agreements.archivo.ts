/**
 * `[MKT.38]` — Qué archivo entra al expediente de una promoción. Función PURA.
 *
 * ── D3 (dev de MKT, 2026-11-20) ──────────────────────────────────────────────────────────────
 * «Cualquier archivo» de lo que manda un proveedor: PDF, foto o captura del mensaje, Excel,
 * Word, PowerPoint, texto o CSV. **Nunca** ejecutables, HTML, SVG ni scripts: abrirlos puede
 * ejecutar código en la computadora de quien revisa el expediente. 15 MB por archivo.
 *
 * ── Por qué una lista propia y no la de `platform-core` ──────────────────────────────────────
 * `TIPOS_PERMITIDOS` (attachment-signature.ts) es compartida por Mesa de Servicio y RH y sólo
 * admite PDF e imagen. Ampliarla abriría esos módulos a tipos que nadie revisó para ellos. Acá
 * se REUSA su detector de firmas (`detectarTipo`) para PDF e imagen, y se agregan los formatos
 * de oficina sólo para este módulo.
 *
 * ── Se valida lo que el archivo ES, no lo que dice ser ───────────────────────────────────────
 * La extensión y el `mimetype` los pone el navegador (o quien arme la petición a mano). Un
 * `.exe` renombrado a `.pdf` empieza con `MZ`, no con `%PDF`: se rechaza por contenido. Y el
 * tipo que se guarda es el DETECTADO.
 *
 * Es una lista BLANCA: lo que no se reconoce no entra. Una lista negra de «lo peligroso» siempre
 * olvida un formato.
 */

import { detectarTipo, sanitizarNombre } from '@megadulces/platform-core';

export const MAX_ARCHIVO_MKT_BYTES = 15 * 1024 * 1024;

export type TipoArchivoMkt =
  | 'application/pdf'
  | 'image/jpeg'
  | 'image/png'
  | 'image/webp'
  | 'image/gif'
  | 'image/heic'
  | 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
  | 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
  | 'application/vnd.openxmlformats-officedocument.presentationml.presentation'
  | 'application/vnd.ms-excel'
  | 'application/msword'
  | 'application/vnd.ms-powerpoint'
  | 'text/plain'
  | 'text/csv';

const OOXML: Record<string, TipoArchivoMkt> = {
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
};
const OLE: Record<string, TipoArchivoMkt> = {
  xls: 'application/vnd.ms-excel',
  doc: 'application/msword',
  ppt: 'application/vnd.ms-powerpoint',
};
const TEXTO: Record<string, TipoArchivoMkt> = { txt: 'text/plain', csv: 'text/csv' };

const EXT_DE: Partial<Record<TipoArchivoMkt, string>> = {
  'application/pdf': 'pdf', 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp',
  'image/gif': 'gif', 'image/heic': 'heic',
};

export type ErrorArchivoMkt = 'vacio' | 'demasiado_grande' | 'tipo_no_permitido';

export type ResultadoArchivoMkt =
  | { ok: true; contentType: TipoArchivoMkt; nombre: string; sizeBytes: number }
  | { ok: false; error: ErrorArchivoMkt; detalle: string };

const arranca = (b: Uint8Array, firma: readonly number[]): boolean =>
  b.length >= firma.length && firma.every((x, i) => b[i] === x);

const ZIP = [0x50, 0x4b, 0x03, 0x04];
const OLE_FIRMA = [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1];

/**
 * ¿Es texto plano de verdad? Sin bytes de control (salvo tab/salto) y sin marcado que un
 * navegador interpretaría (`<html`, `<script`, `<svg`, `<?xml`). Se revisan los primeros 4 KB.
 */
function esTextoPlano(b: Uint8Array): boolean {
  const muestra = b.subarray(0, 4096);
  for (const x of muestra) {
    if (x === 0) return false;
    if (x < 0x09 || (x > 0x0d && x < 0x20)) return false;
  }
  const s = Buffer.from(muestra).toString('utf8').toLowerCase();
  return !/<\s*(html|script|svg|\?xml|!doctype|iframe|body)/.test(s);
}

export function revisarArchivoMkt(
  nombreOriginal: string | null | undefined,
  bytes: Uint8Array,
): ResultadoArchivoMkt {
  if (!bytes || bytes.length === 0) return { ok: false, error: 'vacio', detalle: 'El archivo está vacío.' };
  if (bytes.length > MAX_ARCHIVO_MKT_BYTES) {
    return {
      ok: false,
      error: 'demasiado_grande',
      detalle: `El archivo pesa ${(bytes.length / 1048576).toFixed(1)} MB y el máximo es 15 MB.`,
    };
  }

  const ext = (/\.([a-z0-9]{1,8})$/i.exec(String(nombreOriginal ?? ''))?.[1] ?? '').toLowerCase();
  let tipo: TipoArchivoMkt | null = detectarTipo(bytes);

  // Los formatos de oficina no tienen firma propia: un .xlsx es un ZIP y un .xls es un
  // contenedor OLE. Se exige la firma Y la extensión que corresponde; un ZIP suelto (que
  // puede traer un ejecutable adentro) no entra.
  if (!tipo && arranca(bytes, ZIP) && OOXML[ext]) tipo = OOXML[ext];
  if (!tipo && arranca(bytes, OLE_FIRMA) && OLE[ext]) tipo = OLE[ext];
  if (!tipo && TEXTO[ext] && esTextoPlano(bytes)) tipo = TEXTO[ext];

  if (!tipo) {
    return {
      ok: false,
      error: 'tipo_no_permitido',
      detalle: 'Sólo se aceptan PDF, imágenes, Excel, Word, PowerPoint, texto o CSV. Ejecutables, HTML, SVG y scripts no.',
    };
  }

  // El nombre que se guarda: sin ruta ni caracteres de control. `sanitizarNombre` sólo conoce
  // PDF e imagen; para oficina y texto se le pasa PDF como «tipo de respaldo» y se le devuelve
  // su extensión real si el nombre quedó vacío.
  const respaldo = EXT_DE[tipo] ? (tipo as Parameters<typeof sanitizarNombre>[1]) : 'application/pdf';
  let nombre = sanitizarNombre(nombreOriginal, respaldo);
  if (!EXT_DE[tipo] && nombre === 'adjunto.pdf') nombre = `adjunto.${ext}`;

  return { ok: true, contentType: tipo, nombre, sizeBytes: bytes.length };
}
