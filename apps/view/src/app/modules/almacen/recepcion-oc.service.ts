import { Injectable, inject } from '@angular/core';
import { HttpClient, HttpParams } from '@angular/common/http';
import type { Observable } from 'rxjs';
import type {
  CerrarRecepcionRequest,
  CierreDeLaOcResponse,
  CorregirFechaDeLoRecibidoRequest,
  LecturaEnLaOc,
  LigarCodigoRequest,
  LoRecibidoEnLaOcResponse,
  OcParaRecibirDetalle,
  OcsParaRecibirResponse,
  SucursalesParaRecibirResponse,
  EtiquetasDeLoRecibidoResponse,
  RecibidoRegistrado,
  RegistrarRecibidoRequest,
  RegistrarRecibidoResponse,
} from '@megadulces/contracts';
import { environment } from '../../../environments/environment';

/** `[PQ.112.13]` Recibir el camión contra la OC (`commercial/receiving/oc`), en sombra. */
@Injectable({ providedIn: 'root' })
export class RecepcionOcService {
  private readonly http = inject(HttpClient);
  private readonly base = `${environment.apiUrl}/commercial/receiving/oc`;

  /** Las sucursales donde quien entra puede recibir (su alcance del área almacén). */
  sucursales(): Observable<SucursalesParaRecibirResponse> {
    return this.http.get<SucursalesParaRecibirResponse>(`${this.base}/branches`);
  }

  ocs(sucursal: string): Observable<OcsParaRecibirResponse> {
    return this.http.get<OcsParaRecibirResponse>(this.base, { params: new HttpParams().set('sucursal', sucursal) });
  }

  oc(folio: string, sucursal: string): Observable<OcParaRecibirDetalle> {
    return this.http.get<OcParaRecibirDetalle>(`${this.base}/${encodeURIComponent(folio)}`, { params: new HttpParams().set('sucursal', sucursal) });
  }

  leer(folio: string, sucursal: string, codigo: string): Observable<LecturaEnLaOc> {
    return this.http.get<LecturaEnLaOc>(`${this.base}/${encodeURIComponent(folio)}/read`, {
      params: new HttpParams().set('sucursal', sucursal).set('codigo', codigo),
    });
  }

  /** Un producto de la orden que se tocó en la lista (su caja no trae código de barras). */
  producto(folio: string, sucursal: string, sku: string): Observable<LecturaEnLaOc> {
    return this.http.get<LecturaEnLaOc>(`${this.base}/${encodeURIComponent(folio)}/product`, {
      params: new HttpParams().set('sucursal', sucursal).set('sku', sku),
    });
  }

  recibido(folio: string, sucursal: string): Observable<LoRecibidoEnLaOcResponse> {
    return this.http.get<LoRecibidoEnLaOcResponse>(`${this.base}/${encodeURIComponent(folio)}/received`, {
      params: new HttpParams().set('sucursal', sucursal),
    });
  }

  ligar(folio: string, pedido: LigarCodigoRequest): Observable<LecturaEnLaOc> {
    return this.http.post<LecturaEnLaOc>(`${this.base}/${encodeURIComponent(folio)}/links`, pedido);
  }

  registrar(folio: string, pedido: RegistrarRecibidoRequest): Observable<RegistrarRecibidoResponse> {
    return this.http.post<RegistrarRecibidoResponse>(`${this.base}/${encodeURIComponent(folio)}/received`, pedido);
  }

  /** [PQ.112.13] E2b: las etiquetas de lo recibido de un producto, otra vez (salen en la PC de quien lo pide). */
  etiquetas(id: string, requestKey: string): Observable<EtiquetasDeLoRecibidoResponse> {
    return this.http.post<EtiquetasDeLoRecibidoResponse>(`${this.base}/received/${encodeURIComponent(id)}/labels`, { request_key: requestKey });
  }

  /** La fecha se anotó mal: cambia las cajas que dicen `de` y devuelve sus etiquetas nuevas. */
  corregirFecha(id: string, pedido: CorregirFechaDeLoRecibidoRequest): Observable<EtiquetasDeLoRecibidoResponse> {
    return this.http.post<EtiquetasDeLoRecibidoResponse>(`${this.base}/received/${encodeURIComponent(id)}/expiry`, pedido);
  }

  anular(id: string, motivo: string): Observable<RecibidoRegistrado> {
    return this.http.post<RecibidoRegistrado>(`${this.base}/received/${encodeURIComponent(id)}/void`, { motivo });
  }

  /** `[PQ.112.6]` Lo que se va a cerrar contra el vale de Kepler, o el cierre ya hecho. */
  cierre(folio: string, sucursal: string): Observable<CierreDeLaOcResponse> {
    return this.http.get<CierreDeLaOcResponse>(`${this.base}/${encodeURIComponent(folio)}/closing`, {
      params: new HttpParams().set('sucursal', sucursal),
    });
  }

  /** `[PQ.112.6]` Cerrar la recepción: repetirlo devuelve el mismo cierre. */
  cerrar(folio: string, pedido: CerrarRecepcionRequest): Observable<CierreDeLaOcResponse> {
    return this.http.post<CierreDeLaOcResponse>(`${this.base}/${encodeURIComponent(folio)}/close`, pedido);
  }
}
