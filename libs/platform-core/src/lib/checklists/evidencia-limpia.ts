import type { AdjuntoValido } from '../storage/attachment-signature';
import { quitarMetadatosJpeg } from '../storage/jpeg-metadata';

/**
 * `[MDT.5.0]` La evidencia de una tarea del manual se guarda SIN los datos de dónde ni con qué teléfono
 * se tomó. Función pura: decide qué se guarda; el servicio sólo la aplica.
 *
 * ── Por qué ──────────────────────────────────────────────────────────────────────────────────
 * Las fotos salen de teléfonos personales. El EXIF de una foto de cámara trae el GPS (y la persona
 * pudo tomarla en su casa), el modelo del teléfono y la hora; HEIC de iPhone y algunos PNG/WebP
 * también lo cargan. Hasta este cambio el servidor guardaba el archivo tal cual: la pantalla sólo
 * re-codificaba las fotos de más de 1600 px, así que una foto chica viajaba con su EXIF.
 *
 * ── La regla (el patrón de `[NP.7.L.2]` en `levantamiento.service.ts`) ─────────────────────────
 *  · JPEG → se le quitan los metadatos SIN re-codificar (`quitarMetadatosJpeg`). Si no se puede
 *    recorrer, se rechaza: una foto que no se entiende tampoco se puede garantizar limpia.
 *  · PDF → se guarda tal cual: es un documento del sistema (factura, carta porte, D2b), no una
 *    foto del momento. ⚠️ Sus metadatos (autor, programa) NO se limpian: NO MEDIDO, declarado.
 *  · HEIC → se rechaza: no hay con qué limpiarlo sin re-codificar en el servidor.
 *  · PNG, WebP, GIF → se rechazan: la pantalla los re-codifica a JPEG antes de subir, así que sólo
 *    llegan por un camino que no es el de la Suite.
 *
 * Nunca se cae a «guardar tal cual»: lo que no se puede limpiar no se guarda.
 */

export type EvidenciaLimpia =
  | { ok: true; buffer: Buffer; contentType: 'image/jpeg' | 'application/pdf'; sizeBytes: number }
  | { ok: false; detalle: string };

export const EVIDENCIA_HEIC =
  'Esta foto viene en formato HEIC (iPhone) y no podemos quitarle los datos de dónde se tomó. Tómala con la cámara desde la Suite.';
export const EVIDENCIA_OTRO_FORMATO =
  'Sólo se aceptan fotos JPEG o documentos PDF. Tómala con la cámara desde la Suite.';
export const EVIDENCIA_DANADA = 'La foto llegó dañada o incompleta. Tómala otra vez.';

export function limpiarEvidencia(adjunto: Pick<AdjuntoValido, 'buffer' | 'contentType'>): EvidenciaLimpia {
  switch (adjunto.contentType) {
    case 'image/jpeg': {
      const limpia = quitarMetadatosJpeg(new Uint8Array(adjunto.buffer.buffer, adjunto.buffer.byteOffset, adjunto.buffer.byteLength));
      if (!limpia) return { ok: false, detalle: EVIDENCIA_DANADA };
      const buffer = Buffer.from(limpia);
      return { ok: true, buffer, contentType: 'image/jpeg', sizeBytes: buffer.length };
    }
    case 'application/pdf':
      return { ok: true, buffer: adjunto.buffer, contentType: 'application/pdf', sizeBytes: adjunto.buffer.length };
    case 'image/heic':
      return { ok: false, detalle: EVIDENCIA_HEIC };
    default:
      return { ok: false, detalle: EVIDENCIA_OTRO_FORMATO };
  }
}
