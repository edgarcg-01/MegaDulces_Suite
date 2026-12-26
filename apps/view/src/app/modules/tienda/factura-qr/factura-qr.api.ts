import { Injectable, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable } from 'rxjs';
import type { FacturaPorQrTicket, FacturaQrCatalogos, PedidoFacturaQrBody, PedidoFacturaQrResp } from '@megadulces/contracts/pos/protocolo-caja';
import { environment } from '../../../../environments/environment';

/**
 * `[PDV.VAL]` R1d — Las tres llamadas de la página pública de la factura por QR. Sin sesión: el interceptor no pega token
 * en `/commercial/factura` ni manda al login (`rutas-publicas.ts`). El código va en la ruta; el servidor sólo lo usa
 * para calcular su huella y el registro de uso guarda el patrón (`:codigo`), nunca el código.
 */
@Injectable({ providedIn: 'root' })
export class FacturaQrApi {
  private readonly http = inject(HttpClient);
  private url(codigo: string): string { return `${environment.apiUrl}/commercial/factura/${encodeURIComponent(codigo)}`; }

  consultar(codigo: string): Observable<FacturaPorQrTicket> { return this.http.get<FacturaPorQrTicket>(this.url(codigo)); }
  catalogos(codigo: string): Observable<FacturaQrCatalogos> { return this.http.get<FacturaQrCatalogos>(`${this.url(codigo)}/catalogos`); }
  pedir(codigo: string, body: PedidoFacturaQrBody): Observable<PedidoFacturaQrResp> { return this.http.post<PedidoFacturaQrResp>(this.url(codigo), body); }
}
