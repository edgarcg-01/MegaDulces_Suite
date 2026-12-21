import { HttpClient, HttpParams } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable } from 'rxjs';
import type {
  BuscarProductoParaSalidaResponse,
  CajasEnBodegaResponse,
  RegistrarSalidaDeBodegaRequest,
  RegistrarSalidaDeBodegaResponse,
  RegistrarSalidaDeCajaRequest,
  SalidaDeBodega,
  SalidasDelDiaResponse,
  SucursalesDeSalidaResponse,
} from '@megadulces/contracts';
import { environment } from '../../../environments/environment';

/** `[SDB.1]` Salidas de bodega: lo que el almacenista saca de la bodega para surtir el piso (sólo control). */
@Injectable({ providedIn: 'root' })
export class SalidasDeBodegaService {
  private readonly http = inject(HttpClient);
  private readonly base = `${environment.apiUrl}/commercial/bodega-exits`;

  sucursales(): Observable<SucursalesDeSalidaResponse> {
    return this.http.get<SucursalesDeSalidaResponse>(`${this.base}/branches`);
  }

  buscar(sucursal: string, q: string): Observable<BuscarProductoParaSalidaResponse> {
    return this.http.get<BuscarProductoParaSalidaResponse>(`${this.base}/products`, {
      params: new HttpParams().set('sucursal', sucursal).set('q', q),
    });
  }

  registrar(body: RegistrarSalidaDeBodegaRequest): Observable<RegistrarSalidaDeBodegaResponse> {
    return this.http.post<RegistrarSalidaDeBodegaResponse>(this.base, body);
  }

  /** `[SDB.4]` La salida de una caja por el número de su etiqueta. */
  registrarCaja(body: RegistrarSalidaDeCajaRequest): Observable<RegistrarSalidaDeBodegaResponse> {
    return this.http.post<RegistrarSalidaDeBodegaResponse>(`${this.base}/box`, body);
  }

  /** `[SDB.5]` Las cajas con etiqueta del producto que siguen en la bodega, por caducidad. */
  enBodega(sucursal: string, sku: string): Observable<CajasEnBodegaResponse> {
    return this.http.get<CajasEnBodegaResponse>(`${this.base}/boxes`, { params: new HttpParams().set('sucursal', sucursal).set('sku', sku) });
  }

  delDia(sucursal: string, dia?: string): Observable<SalidasDelDiaResponse> {
    let params = new HttpParams().set('sucursal', sucursal);
    if (dia) params = params.set('dia', dia);
    return this.http.get<SalidasDelDiaResponse>(this.base, { params });
  }

  cancelar(id: string, motivo: string): Observable<SalidaDeBodega> {
    return this.http.post<SalidaDeBodega>(`${this.base}/${id}/cancel`, { motivo });
  }
}
