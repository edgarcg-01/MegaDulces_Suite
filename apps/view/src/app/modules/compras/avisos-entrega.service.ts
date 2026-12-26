import { HttpClient, type HttpErrorResponse } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import type { Observable } from 'rxjs';
import type {
  AvisoEntrega, BandejaValeEntrada, ConfirmarAvisoEntregaDto, EvaluacionAvisoEntrega, FacturasDelProveedor, PropuestaAvisoEntrega,
} from '@megadulces/contracts/http/supplier-delivery-notice';
import { environment } from '../../../environments/environment';

/**
 * `[PQ.149]`/`[PQ.151]` El aviso de entrega: la API `compras/avisos-entrega` (anexo P §4 y §4b). Todo pide
 * `COMPRAS_AVISO_ENTREGA`; además, ver la sucursal (proponer, evaluar, la lista, el XML) o escribir en ella (confirmar,
 * cancelar). Nada escribe en Kepler.
 */
@Injectable({ providedIn: 'root' })
export class AvisosEntregaService {
  private readonly http = inject(HttpClient);
  private readonly base = `${environment.apiUrl}/compras/avisos-entrega`;

  /** `[PQ.112.5]` El apartado «Vale de entrada»: las facturas que esperan su vale y los avisos confirmados, de las sucursales que ves. */
  bandeja(): Observable<BandejaValeEntrada> {
    return this.http.get<BandejaValeEntrada>(`${this.base}/bandeja`);
  }

  /** Las facturas recibidas del proveedor de una OC, de 15 días, la más nueva primero. */
  facturas(sucursal: string, proveedor: string): Observable<FacturasDelProveedor> {
    return this.http.get<FacturasDelProveedor>(`${this.base}/facturas`, { params: { sucursal, proveedor } });
  }

  /** Lo que la Suite propone para una factura contra las OC abiertas del proveedor en la sucursal. No escribe. */
  propuesta(uuid: string, sucursal: string, proveedor?: string | null): Observable<PropuestaAvisoEntrega> {
    const params: Record<string, string> = { uuid, sucursal };
    if (proveedor) params['proveedor'] = proveedor;
    return this.http.get<PropuestaAvisoEntrega>(`${this.base}/propuesta`, { params });
  }

  /** Lo que daría confirmar con estas decisiones, sin guardar. */
  evaluar(dto: ConfirmarAvisoEntregaDto): Observable<EvaluacionAvisoEntrega> {
    return this.http.post<EvaluacionAvisoEntrega>(`${this.base}/evaluar`, dto);
  }

  confirmar(dto: ConfirmarAvisoEntregaDto): Observable<AvisoEntrega> {
    return this.http.post<AvisoEntrega>(this.base, dto);
  }

  ver(id: string): Observable<AvisoEntrega> {
    return this.http.get<AvisoEntrega>(`${this.base}/${encodeURIComponent(id)}`);
  }

  cancelar(id: string, reason: string): Observable<AvisoEntrega> {
    return this.http.post<AvisoEntrega>(`${this.base}/${encodeURIComponent(id)}/cancelar`, { reason });
  }

  /** El XML de una factura DEL PROVEEDOR (la Suite no guarda su PDF). */
  xml(uuid: string, sucursal: string, proveedor: string): Observable<Blob> {
    return this.http.get(`${this.base}/facturas/${encodeURIComponent(uuid)}/xml`, { params: { sucursal, proveedor }, responseType: 'blob' });
  }

  /** La ruta del mismo XML, para verlo en `app-cfdi-visor` con la llave de esta pantalla. */
  xmlUrl(uuid: string, sucursal: string, proveedor: string): string {
    return `${this.base}/facturas/${encodeURIComponent(uuid)}/xml?${new URLSearchParams({ sucursal, proveedor })}`;
  }
}

/**
 * Con `responseType: 'blob'` el cuerpo del error también llega como Blob y su mensaje no se lee (revisión del PR: un 404
 * decía «estado 404» en vez de «la Suite tiene esa factura pero no su XML»). Lo vuelve texto/JSON para `motivoAviso`.
 */
export async function errorLegible(e: unknown): Promise<unknown> {
  const r = e as { status?: number; error?: unknown } | null;
  if (!r || typeof Blob === 'undefined' || !(r.error instanceof Blob)) return e;
  try {
    const b = r.error;
    // Blob.text() donde exista; si no (jsdom no lo implementa), FileReader, que está en todos.
    const texto = typeof b.text === 'function' ? await b.text() : await new Promise<string>((ok, mal) => {
      const fr = new FileReader();
      fr.onload = () => ok(String(fr.result ?? ''));
      fr.onerror = () => mal(fr.error);
      fr.readAsText(b);
    });
    try { return { status: r.status, error: JSON.parse(texto) }; } catch { return { status: r.status, error: texto }; }
  } catch { return e; }
}

/** Por qué falló, en palabras de Compras: el mensaje del servidor manda; si no hay, se dice qué pasó y su estado. */
export function motivoAviso(e: unknown, accion: string): string {
  const r = e as Partial<HttpErrorResponse> | null;
  const status = Number(r?.status ?? 0);
  const cuerpo = r?.error as { message?: unknown } | string | null | undefined;
  const crudo = typeof cuerpo === 'string' ? cuerpo : cuerpo?.message;
  const msg = Array.isArray(crudo) ? crudo.join(' ') : typeof crudo === 'string' ? crudo : '';
  if (!status) return `No hubo respuesta del servidor al ${accion}. Revisa la conexión y vuelve a intentar.`;
  if (status === 401) return 'Tu sesión venció. Vuelve a entrar y repite la operación.';
  if (status === 403) return msg && !/forbidden/i.test(msg)
    ? `No puedes ${accion}: ${msg}`
    : `No puedes ${accion}: hace falta la llave «Avisos de entrega» y ver esa sucursal.`;
  if (status >= 500) return `El servidor falló al ${accion} (error ${status}). Avisa a sistemas con este mensaje.`;
  return msg || `No se pudo ${accion} (estado ${status}).`;
}
