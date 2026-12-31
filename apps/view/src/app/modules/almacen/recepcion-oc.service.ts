import { Injectable, inject } from '@angular/core';
import { HttpClient, HttpParams } from '@angular/common/http';
import type { Observable } from 'rxjs';
import type {
  AvisarCamionSinOrdenRequest,
  CerrarRecepcionRequest,
  ClaseDeDocumento,
  DocumentoDeLaCompra,
  EstadoDeLaOrden,
  CierreDeLaOcResponse,
  CorregirFechaDeLoRecibidoRequest,
  LecturaEnLaOc,
  LecturasDeLaOcResponse,
  LigarCodigoRequest,
  LoRecibidoEnLaOcResponse,
  MismaMercanciaRequest,
  MismaMercanciaResponse,
  OcParaRecibirDetalle,
  OcsParaRecibirResponse,
  OrdenDeEntradaDetalle,
  OrdenDetenidaDetalle,
  SucursalesParaRecibirResponse,
  EtiquetasDeLoRecibidoResponse,
  RecibidoRegistrado,
  RegistrarRecibidoRequest,
  RegistrarRecibidoResponse,
  VieneDespuesRequest,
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

  /** Las órdenes de la sucursal: sin `que`, las que se pueden recibir; con él, las de un estado o lo que se busca. */
  ocs(sucursal: string, que?: { estado?: EstadoDeLaOrden | null; q?: string; desde?: number; distintas?: boolean }): Observable<OcsParaRecibirResponse> {
    let params = new HttpParams().set('sucursal', sucursal);
    if (que?.estado) params = params.set('state', que.estado);
    if (que?.q) params = params.set('q', que.q);
    if (que?.desde) params = params.set('offset', que.desde);
    if (que?.distintas) params = params.set('different', 1);
    return this.http.get<OcsParaRecibirResponse>(this.base, { params });
  }

  /** Una compra completada o cancelada, para verla. */
  entrada(folio: string, sucursal: string): Observable<OrdenDeEntradaDetalle> {
    return this.http.get<OrdenDeEntradaDetalle>(`${this.base}/${encodeURIComponent(folio)}/entry`, { params: new HttpParams().set('sucursal', sucursal) });
  }

  /** [PQ.112.23] Una orden que no avanza: qué pasó, con qué entró y quién decide. */
  detenida(folio: string, sucursal: string): Observable<OrdenDetenidaDetalle> {
    return this.http.get<OrdenDetenidaDetalle>(`${this.base}/${encodeURIComponent(folio)}/stopped`, { params: new HttpParams().set('sucursal', sucursal) });
  }

  /** ¿Es la misma mercancía que ya entró con otra orden? */
  mismaMercancia(folio: string, pedido: MismaMercanciaRequest): Observable<MismaMercanciaResponse> {
    return this.http.post<MismaMercanciaResponse>(`${this.base}/${encodeURIComponent(folio)}/same-goods`, pedido);
  }

  /** Lo que falta viene después: la orden sigue abierta. */
  vieneDespues(folio: string, pedido: VieneDespuesRequest): Observable<unknown> {
    return this.http.post(`${this.base}/${encodeURIComponent(folio)}/later`, pedido);
  }

  /** Llegó un camión y su orden no está. */
  avisarCamion(pedido: AvisarCamionSinOrdenRequest): Observable<unknown> {
    return this.http.post(`${this.base}/notices`, pedido);
  }

  /** Un documento de Kepler de la compra: la orden, su vale o su entrada. */
  documento(folio: string, sucursal: string, clase: ClaseDeDocumento, documento: string): Observable<DocumentoDeLaCompra> {
    return this.http.get<DocumentoDeLaCompra>(`${this.base}/${encodeURIComponent(folio)}/document`, {
      params: new HttpParams().set('sucursal', sucursal).set('kind', clase).set('document', documento),
    });
  }

  /** Todo lo que se puede leer en esta orden, para seguir escaneando sin señal. */
  lecturas(folio: string, sucursal: string): Observable<LecturasDeLaOcResponse> {
    return this.http.get<LecturasDeLaOcResponse>(`${this.base}/${encodeURIComponent(folio)}/readings`, { params: new HttpParams().set('sucursal', sucursal) });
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
