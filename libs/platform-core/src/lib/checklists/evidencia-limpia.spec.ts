import { EVIDENCIA_DANADA, EVIDENCIA_HEIC, EVIDENCIA_OTRO_FORMATO, limpiarEvidencia } from './evidencia-limpia';

/** Un segmento JPEG: marcador + largo (incluye sus 2 bytes) + datos. Mismo armado que `jpeg-metadata.spec.ts`. */
const seg = (m: number, datos: string): number[] => {
  const d = Array.from(datos).map((c) => c.charCodeAt(0));
  const n = d.length + 2;
  return [0xff, m, n >> 8, n & 0xff, ...d];
};
const SOI = [0xff, 0xd8];
const EOI = [0xff, 0xd9];
const JFIF = seg(0xe0, 'JFIF\0\x01\x01\0\0\x01\0\x01\0\0');
const SOS = [0xff, 0xda, 0x00, 0x08, 1, 1, 0, 0, 63, 0, 0x12, 0x34];
const EXIF_GPS = seg(0xe1, 'Exif\0\0GPSLatitude 20.6597 GPSLongitude -103.3496');

const buf = (...partes: number[][]): Buffer => Buffer.from(partes.flat());
const texto = (b: Buffer): string => b.toString('latin1');

describe('[MDT.5.0] limpiarEvidencia — la evidencia se guarda sin dónde ni con qué teléfono se tomó', () => {
  it('CONTROL: un JPEG sin metadatos sale idéntico, byte por byte', () => {
    const limpio = buf(SOI, JFIF, SOS, EOI);
    const r = limpiarEvidencia({ buffer: limpio, contentType: 'image/jpeg' });
    expect(r.ok && r.buffer.equals(limpio)).toBe(true);
  });

  it('⭐ un JPEG con GPS en el EXIF se guarda sin el EXIF, y el tamaño que se registra es el del limpio', () => {
    const r = limpiarEvidencia({ buffer: buf(SOI, JFIF, EXIF_GPS, SOS, EOI), contentType: 'image/jpeg' });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(texto(r.buffer)).not.toContain('Exif');
    expect(texto(r.buffer)).not.toContain('GPSLatitude');
    expect(r.buffer.equals(buf(SOI, JFIF, SOS, EOI))).toBe(true);
    expect(r.sizeBytes).toBe(r.buffer.length);
    expect(r.contentType).toBe('image/jpeg');
  });

  it('un JPEG que no se puede recorrer (sin escaneo) se rechaza: nunca se guarda tal cual', () => {
    const r = limpiarEvidencia({ buffer: buf(SOI, JFIF, EXIF_GPS, EOI), contentType: 'image/jpeg' });
    expect(r).toEqual({ ok: false, detalle: EVIDENCIA_DANADA });
  });

  it('un PDF (documento, D2b) se guarda tal cual', () => {
    const pdf = Buffer.from('%PDF-1.4\n%prueba\n');
    const r = limpiarEvidencia({ buffer: pdf, contentType: 'application/pdf' });
    expect(r.ok && r.buffer.equals(pdf) && r.contentType === 'application/pdf').toBe(true);
  });

  it('un HEIC se rechaza con el texto que dice qué hacer', () => {
    expect(limpiarEvidencia({ buffer: Buffer.from('heic'), contentType: 'image/heic' })).toEqual({ ok: false, detalle: EVIDENCIA_HEIC });
  });

  it.each(['image/png', 'image/webp', 'image/gif'] as const)('%s se rechaza: la pantalla los re-codifica a JPEG', (tipo) => {
    expect(limpiarEvidencia({ buffer: Buffer.from('x'), contentType: tipo })).toEqual({ ok: false, detalle: EVIDENCIA_OTRO_FORMATO });
  });

  it('un Buffer que es una VISTA de otro más grande (como el de Node al decodificar base64) se limpia sobre sus bytes, no sobre el bloque entero', () => {
    const jpeg = buf(SOI, JFIF, EXIF_GPS, SOS, EOI);
    const bloque = Buffer.concat([Buffer.from('basura antes'), jpeg, Buffer.from('basura después')]);
    const vista = bloque.subarray(12, 12 + jpeg.length);
    const r = limpiarEvidencia({ buffer: vista, contentType: 'image/jpeg' });
    expect(r.ok && r.buffer.equals(buf(SOI, JFIF, SOS, EOI))).toBe(true);
  });
});
