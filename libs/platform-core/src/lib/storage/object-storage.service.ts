import { Injectable, Logger, BadRequestException } from '@nestjs/common';
import { S3Client, PutObjectCommand, GetObjectCommand, DeleteObjectCommand } from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { randomUUID } from 'crypto';
import { Readable } from 'node:stream';

/**
 * Object storage S3-compatible para comprobantes (Railway Bucket / Tigris).
 * Bucket PRIVADO: se sube el objeto y se sirve con URL PREFIRMADA temporal → abre
 * en el navegador sin el bloqueo de PDF de Cloudinary y sin exponer el documento
 * públicamente. **Solo PDF** (rechaza imágenes). Config por env S3_*; si falta,
 * `isConfigured()` es false y el llamador degrada.
 *
 * Reemplaza a Cloudinary para los comprobantes financieros (entradas, pagos,
 * cobranza, gastos, comprobaciones, caducidades, bancos).
 */
@Injectable()
export class ObjectStorageService {
  private readonly logger = new Logger(ObjectStorageService.name);
  private _client: S3Client | null = null;
  private get bucket(): string { return process.env.S3_BUCKET || process.env.AWS_S3_BUCKET || ''; }
  // Acepta los nombres S3_* (canónicos del proyecto) o los estándar AWS_* — así un typo
  // tipo `Access_Key_ID` se detecta claro (no matchea) en vez de fallar en silencio.
  private get endpoint(): string { return process.env.S3_ENDPOINT || process.env.AWS_ENDPOINT_URL_S3 || ''; }
  private get accessKeyId(): string { return process.env.S3_ACCESS_KEY_ID || process.env.AWS_ACCESS_KEY_ID || ''; }
  private get secretAccessKey(): string { return process.env.S3_SECRET_ACCESS_KEY || process.env.AWS_SECRET_ACCESS_KEY || ''; }

  isConfigured(): boolean {
    return !!(this.endpoint && this.bucket && this.accessKeyId && this.secretAccessKey);
  }

  private client(): S3Client {
    if (this._client) return this._client;
    this._client = new S3Client({
      region: process.env.S3_REGION || process.env.AWS_REGION || 'auto',
      endpoint: this.endpoint,
      credentials: { accessKeyId: this.accessKeyId, secretAccessKey: this.secretAccessKey },
      forcePathStyle: true, // S3-compatible (Tigris/MinIO/R2)
    });
    return this._client;
  }

  /** Valida que el data URI sea PDF y devuelve su base64 puro. Rechaza imágenes. */
  private pdfBase64(dataUri: string): string {
    const raw = dataUri || '';
    const body = raw.replace(/^data:[^,]*,/, '');
    const isPdf = /^data:application\/pdf/i.test(raw) || /^JVBER/i.test(body); // %PDF → base64 "JVBER…"
    if (!isPdf) throw new BadRequestException('Solo se aceptan archivos PDF.');
    return body;
  }

  /** Sube un PDF (data URI) al bucket privado. Rechaza imágenes. Devuelve la KEY. */
  async putPdf(dataUri: string, folder = 'docs'): Promise<{ key: string; kind: 'pdf' }> {
    if (!this.isConfigured()) throw new BadRequestException('Almacenamiento no configurado (faltan env S3_*).');
    const buf = Buffer.from(this.pdfBase64(dataUri), 'base64');
    const key = `${folder.replace(/^\/+|\/+$/g, '')}/${randomUUID()}.pdf`;
    await this.client().send(new PutObjectCommand({
      Bucket: this.bucket, Key: key, Body: buf,
      ContentType: 'application/pdf', ContentDisposition: 'inline',
    }));
    return { key, kind: 'pdf' };
  }

  /**
   * Sube CUALQUIER archivo (imagen o PDF) — para flujos donde la imagen es válida
   * (ej. fotos de ficha por WhatsApp en bank-capture). Guarda el ContentType real.
   */
  async putFile(dataUri: string, folder = 'docs'): Promise<{ key: string; kind: 'pdf' | 'image' }> {
    if (!this.isConfigured()) throw new BadRequestException('Almacenamiento no configurado (faltan env S3_*).');
    const m = /^data:([^;,]+)[;,]/.exec(dataUri || '');
    const ct = (m ? m[1] : 'application/octet-stream').toLowerCase();
    const isPdf = ct === 'application/pdf';
    const ext = isPdf ? 'pdf' : ((ct.split('/')[1] || 'bin').replace(/[^a-z0-9]/g, '') || 'bin');
    const buf = Buffer.from(dataUri.replace(/^data:[^,]*,/, ''), 'base64');
    const key = `${folder.replace(/^\/+|\/+$/g, '')}/${randomUUID()}.${ext}`;
    await this.client().send(new PutObjectCommand({
      Bucket: this.bucket, Key: key, Body: buf,
      ContentType: ct, ContentDisposition: 'inline',
    }));
    return { key, kind: isPdf ? 'pdf' : 'image' };
  }

  /**
   * Sube un binario ya en memoria (multipart), de CUALQUIER tipo: documentos, fotos, video.
   * No pasa por data URI a propósito — un video de 100 MB en base64 son ~133 MB de texto que
   * habría que armar y volver a decodificar. La extensión sale del nombre original (saneada);
   * el `ContentType` es el que declaró el navegador.
   */
  async putBuffer(
    body: Buffer,
    contentType: string,
    folder = 'docs',
    originalName = '',
  ): Promise<{ key: string }> {
    if (!this.isConfigured()) throw new BadRequestException('Almacenamiento no configurado (faltan env S3_*).');
    const ext = (/\.([a-z0-9]{1,8})$/i.exec(originalName || '')?.[1] || 'bin').toLowerCase();
    const key = `${folder.replace(/^\/+|\/+$/g, '')}/${randomUUID()}.${ext}`;
    await this.client().send(new PutObjectCommand({
      Bucket: this.bucket, Key: key, Body: body,
      ContentType: contentType || 'application/octet-stream', ContentDisposition: 'inline',
    }));
    return { key };
  }

  /** URL prefirmada de lectura (temporal) para abrir el archivo inline en el navegador. */
  async signedUrl(key: string, ttlSec = 600): Promise<string> {
    if (!key || !this.isConfigured()) return '';
    return getSignedUrl(
      this.client(),
      // El ContentType/Disposition inline se toman del objeto (seteados al subir); forzamos
      // inline por si el objeto no lo trae. NO forzamos ContentType (sirve img y PDF).
      new GetObjectCommand({ Bucket: this.bucket, Key: key, ResponseContentDisposition: 'inline' }),
      { expiresIn: ttlSec },
    );
  }

  /**
   * Reemplaza `url` de cada archivo por una URL PREFIRMADA fresca a partir de su
   * key. Para llamar en las lecturas (detail/list) antes de devolver los comprobantes al
   * frontend. Archivos legacy (con url http de Cloudinary y sin key) se dejan tal cual.
   *
   * ⛔ La key se busca en `public_id` Y TAMBIEN en `url`. Mirar solo `public_id` dejaba sin
   * firmar a todo modulo que guarda la key en `url` -- que son varios, y lo dicen en sus propios
   * comentarios («url = key (placeholder)»). Medido en prod el 2026-12-10: las 3 fichas de
   * deposito de cliente (origen 'cliente', desde el 24-nov) salian con su key cruda y daban 404
   * al abrirlas, mientras los 6,053 archivos de gastos y recepciones, que si traen `public_id`,
   * abrian bien. Es el mismo sintoma que `[PGP.59]` tapo en Pagos el 2026-11-04 filtrando lo que
   * no se podia abrir: esto arregla la causa, de donde viene.
   */
  async signFiles<T extends { url?: string; public_id?: string }>(files: T[] | null | undefined, ttlSec = 600): Promise<T[]> {
    const list = Array.isArray(files) ? files : [];
    if (!list.length) return list;
    // ⛔ Degradar en SILENCIO deja una LLAVE de bucket donde el frontend espera una URL. Una
    // llave es una ruta RELATIVA: el navegador se la pide al propio sitio y la persona ve un
    // 404 crudo que no nombra la causa. Medido 2026-10-29: un `.env` con `S3_ACCESS_KEY` en
    // vez de `S3_ACCESS_KEY_ID` dejó así TODOS los comprobantes de una API local, y encontrarlo
    // costó una tarde. Se sigue devolviendo la lista —no se inventa una URL (ADR-056)— pero se DICE.
    if (!this.isConfigured()) {
      this.logger.warn(
        `signFiles: almacenamiento NO configurado (faltan env S3_*) — ${list.length} archivo(s) salen con su KEY sin firmar y el navegador no va a poder abrirlos`,
      );
      return list;
    }
    let sinFirmar = 0;
    const firmados = await Promise.all(list.map(async (f) => {
      // La key vive en `public_id` en unos modulos y en `url` en otros: se aceptan las dos.
      const key = f?.public_id || f?.url || '';
      // key del bucket = "<folder>/<uuid>.pdf"; si ya es http (legacy Cloudinary), no se firma.
      if (/^https?:\/\//i.test(key)) return f;
      // Sin key no se puede firmar, y eso NO se degrada en silencio: se cuenta y se dice.
      if (!key) { sinFirmar += 1; return f; }
      const url = await this.signedUrl(key, ttlSec).catch((e: unknown) => {
        this.logger.warn(`signFiles: no se pudo firmar ${key}: ${e instanceof Error ? e.message : String(e)}`);
        return '';
      });
      if (!url) { sinFirmar += 1; return f; }
      return { ...f, url } as T;
    }));
    if (sinFirmar) {
      this.logger.warn(`signFiles: ${sinFirmar} de ${list.length} archivo(s) quedaron con su KEY sin firmar`);
    }
    return firmados;
  }

  /**
   * Descarga un objeto del bucket y lo devuelve como data URI (`data:<ct>;base64,…`),
   * para re-correr OCR/Vision en el servidor sobre un archivo ya subido (validación
   * autoritativa, sin confiar en lo que reporta el cliente). Devuelve null si no está
   * configurado, la key es una URL http legacy (Cloudinary), o la descarga falla.
   */
  async getDataUri(key: string): Promise<string | null> {
    if (!key || !this.isConfigured() || /^https?:\/\//i.test(key)) return null;
    try {
      const res = await this.client().send(new GetObjectCommand({ Bucket: this.bucket, Key: key }));
      const bytes = await (res.Body as any).transformToByteArray();
      const ct = res.ContentType || (key.toLowerCase().endsWith('.pdf') ? 'application/pdf' : 'image/jpeg');
      return `data:${ct};base64,${Buffer.from(bytes).toString('base64')}`;
    } catch (e: any) {
      this.logger.warn(`GET ${key} (getDataUri): ${e?.message || e}`);
      return null;
    }
  }

  /** Lee un objeto privado sin cargarlo entero en la memoria de la API. */
  async readStream(key: string): Promise<{ stream: Readable; length?: number } | null> {
    if (!key || !this.isConfigured()) return null;
    try {
      const res = await this.client().send(new GetObjectCommand({ Bucket: this.bucket, Key: key }));
      return res.Body instanceof Readable ? { stream: res.Body, length: res.ContentLength } : null;
    } catch (error: unknown) {
      if (error instanceof Error && (error.name === 'NoSuchKey' || error.name === 'NotFound')) return null;
      throw error;
    }
  }

  async remove(key: string): Promise<void> {
    if (!key || !this.isConfigured() || /^https?:\/\//i.test(key)) return;
    try { await this.client().send(new DeleteObjectCommand({ Bucket: this.bucket, Key: key })); }
    catch (e: any) { this.logger.warn(`DELETE ${key}: ${e?.message || e}`); }
  }

  /**
   * `[NP.7.F.3]` Como `remove`, pero dice si se borró: el llamador que TIENE que borrar (una foto con un rostro)
   * no puede tomar un error tragado por un éxito. Sin almacén configurado, o con una URL externa, NO es éxito: no
   * se borró nada. S3 contesta bien aunque la llave ya no exista (borrar dos veces es seguro).
   */
  async removeChecked(key: string): Promise<{ ok: true } | { ok: false; error: string }> {
    if (!key) return { ok: false, error: 'sin llave' };
    if (/^https?:\/\//i.test(key)) return { ok: false, error: 'es una URL externa, no una llave del almacén' };
    if (!this.isConfigured()) return { ok: false, error: 'el almacén no está configurado (S3_*)' };
    try {
      await this.client().send(new DeleteObjectCommand({ Bucket: this.bucket, Key: key }));
      return { ok: true };
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : String(e);
      this.logger.warn(`DELETE ${key}: ${msg}`);
      return { ok: false, error: msg };
    }
  }
}
