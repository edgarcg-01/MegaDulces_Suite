import { Injectable, inject } from '@angular/core';
import { HttpClient, HttpParams } from '@angular/common/http';
import type { Observable } from 'rxjs';
import type {
  AnularCajaRequest,
  BuscarProductoParaCajaResponse,
  CajaConEtiquetaResponse,
  CajasDelDiaResponse,
  CorregirCaducidadRequest,
  RegistrarCajasRequest,
  RegistrarCajasResponse,
} from '@megadulces/contracts';
import { environment } from '../../../environments/environment';

/** `[PQ.112.12]` Las cajas con número (`commercial/receiving/boxes`): etiquetar al recibir. */
@Injectable({ providedIn: 'root' })
export class CajasAlRecibirService {
  private readonly http = inject(HttpClient);
  private readonly base = `${environment.apiUrl}/commercial/receiving/boxes`;

  rollo(): Observable<{ dia: string; mes: string; color: string | null; hex: string | null }> {
    return this.http.get<{ dia: string; mes: string; color: string | null; hex: string | null }>(`${this.base}/roll`);
  }

  productos(sucursal: string, q: string): Observable<BuscarProductoParaCajaResponse> {
    return this.http.get<BuscarProductoParaCajaResponse>(`${this.base}/products`, { params: new HttpParams().set('sucursal', sucursal).set('q', q) });
  }

  delDia(sucursal: string): Observable<CajasDelDiaResponse> {
    return this.http.get<CajasDelDiaResponse>(this.base, { params: new HttpParams().set('sucursal', sucursal) });
  }

  caja(numero: string): Observable<CajaConEtiquetaResponse> {
    return this.http.get<CajaConEtiquetaResponse>(`${this.base}/${encodeURIComponent(numero)}`);
  }

  registrar(pedido: RegistrarCajasRequest): Observable<RegistrarCajasResponse> {
    return this.http.post<RegistrarCajasResponse>(this.base, pedido);
  }

  reimprimir(numero: string): Observable<CajaConEtiquetaResponse> {
    return this.http.post<CajaConEtiquetaResponse>(`${this.base}/${encodeURIComponent(numero)}/reprint`, {});
  }

  corregirCaducidad(numero: string, body: CorregirCaducidadRequest): Observable<CajaConEtiquetaResponse> {
    return this.http.post<CajaConEtiquetaResponse>(`${this.base}/${encodeURIComponent(numero)}/expiry`, body);
  }

  anular(numero: string, body: AnularCajaRequest): Observable<CajaConEtiquetaResponse> {
    return this.http.post<CajaConEtiquetaResponse>(`${this.base}/${encodeURIComponent(numero)}/void`, body);
  }
}
