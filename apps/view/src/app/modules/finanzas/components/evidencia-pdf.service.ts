import { DOCUMENT } from '@angular/common';
import { HttpClient } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import type { PDFDocumentLoadingTask, PDFDocumentProxy } from 'pdfjs-dist';
import { firstValueFrom, fromEvent, takeUntil } from 'rxjs';
import { environment } from '../../../../environments/environment';

export interface FuentePdfEvidencia {
  url: string;
  urlApi?: string;
  nombre: string;
}

export function urlPdfDelVale(vale: string, llave?: string): string | undefined {
  if (!llave || !/^finance\/[^/]+\/expense-proofs\//.test(llave)) return;
  return `${environment.apiUrl}/finance/expenses/proofs/${encodeURIComponent(vale)}/evidencia-pdf?archivo=${encodeURIComponent(llave)}`;
}

interface PdfAbierto {
  usuarios: number;
  archivo: Promise<Blob>;
  documento: Promise<PDFDocumentProxy>;
  cerrar: () => void;
}

/** Comparte la descarga y el documento entre la vista previa y el visor del mismo vale. */
@Injectable()
export class EvidenciaPdfService {
  private readonly http = inject(HttpClient);
  private readonly dom = inject(DOCUMENT);
  private readonly abiertos = new Map<string, PdfAbierto>();

  abrir(fuente: FuentePdfEvidencia) {
    const clave = fuente.urlApi ?? fuente.url;
    const abierto = this.abiertos.get(clave) ?? this.cargar(fuente);
    this.abiertos.set(clave, abierto);
    abierto.usuarios++;
    return {
      archivo: abierto.archivo,
      documento: abierto.documento,
      cerrar: () => {
        if (--abierto.usuarios > 0) return;
        this.abiertos.delete(clave);
        abierto.cerrar();
      },
    };
  }

  private cargar(fuente: FuentePdfEvidencia): PdfAbierto {
    const abortar = new AbortController();
    const archivo = this.leer(fuente, abortar.signal);
    let worker: Worker | undefined;
    let tarea: PDFDocumentLoadingTask | undefined;
    let listo = false;
    const documento = this.preparar(archivo).then(async ({ pdfjs, data }) => {
      abortar.signal.throwIfAborted();
      const puerto = new Worker(new URL('./evidencia-pdf.worker', import.meta.url), { type: 'module' });
      worker = puerto;
      const base = new URL('assets/pdfjs/', this.dom.baseURI).href;
      const carga = pdfjs.getDocument({
        data,
        worker: pdfjs.PDFWorker.create({ port: puerto }),
        cMapUrl: base + 'cmaps/',
        standardFontDataUrl: base + 'standard_fonts/',
        wasmUrl: base + 'wasm/',
        useWasm: false,
      });
      tarea = carga;
      const eventos = new AbortController();
      let timeout: ReturnType<typeof setTimeout> | undefined;
      const fallo = new Promise<never>((_, reject) => {
        puerto.addEventListener('error', () => reject(new Error('No se pudo iniciar el lector PDF')), { signal: eventos.signal });
        abortar.signal.addEventListener('abort', () => reject(abortar.signal.reason), { signal: eventos.signal });
        timeout = setTimeout(() => reject(new Error('El lector PDF no respondió')), 30_000);
      });
      try {
        const resultado = await Promise.race([carga.promise, fallo]);
        listo = true;
        return resultado;
      } catch (error) {
        puerto.terminate();
        throw error;
      } finally {
        clearTimeout(timeout);
        eventos.abort();
      }
    });
    return {
      usuarios: 0,
      archivo,
      documento,
      cerrar: () => {
        abortar.abort();
        if (listo && tarea) void tarea.destroy().catch(() => undefined).finally(() => worker?.terminate());
        else worker?.terminate();
      },
    };
  }

  private async preparar(archivo: Promise<Blob>) {
    const [pdfjs, blob] = await Promise.all([import('pdfjs-dist/legacy/build/pdf.mjs'), archivo]);
    return { pdfjs, data: new Uint8Array(await blob.arrayBuffer()) };
  }

  private async leer(fuente: FuentePdfEvidencia, signal: AbortSignal): Promise<Blob> {
    if (fuente.urlApi) {
      return firstValueFrom(this.http.get(fuente.urlApi, { responseType: 'blob' })
        .pipe(takeUntil(fromEvent(signal, 'abort'))));
    }
    // Los adjuntos históricos ya venían con URL. La petición nunca lleva el JWT de la Suite.
    const res = await fetch(fuente.url, { credentials: 'omit', signal });
    if (!res.ok) throw new Error('PDF no disponible');
    return res.blob();
  }
}
