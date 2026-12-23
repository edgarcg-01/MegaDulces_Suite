import { HttpClient, HttpParams } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable } from 'rxjs';
import type {
  PresaleReturnCloseRequest, PresaleReturnCode, PresaleReturnCreateRequest, PresaleReturnOk, PresaleReturnsResponse, PresaleReturnTicket,
} from '@megadulces/contracts';
import { environment } from '../../../environments/environment';

/** `[MCP.72]` Cliente de Devoluciones de clientes (`/almacen/pedidos/devoluciones`). Contrato en `presale-returns.contract.ts`. */
@Injectable({ providedIn: 'root' })
export class DevolucionesClientesService {
  private readonly http = inject(HttpClient);
  private readonly base = `${environment.apiUrl}/warehouse/presale-returns`;

  lista(): Observable<PresaleReturnsResponse> { return this.http.get<PresaleReturnsResponse>(this.base); }
  ticket(folio: string): Observable<PresaleReturnTicket> {
    return this.http.get<PresaleReturnTicket>(`${this.base}/ticket`, { params: new HttpParams().set('folio', folio) });
  }
  registrar(body: PresaleReturnCreateRequest): Observable<PresaleReturnOk> { return this.http.post<PresaleReturnOk>(this.base, body); }
  generar(id: string): Observable<PresaleReturnCode> { return this.http.post<PresaleReturnCode>(`${this.base}/${id}/code`, {}); }
  generarParaDesligar(orderId: string): Observable<PresaleReturnCode> { return this.http.post<PresaleReturnCode>(`${this.base}/unlink/${orderId}/code`, {}); }
  autorizar(id: string, code: string): Observable<PresaleReturnOk> { return this.http.post<PresaleReturnOk>(`${this.base}/${id}/authorize`, { code }); }
  rechazar(id: string, reason: string): Observable<PresaleReturnOk> { return this.http.post<PresaleReturnOk>(`${this.base}/${id}/reject`, { reason }); }
  cancelar(id: string, reason: string): Observable<PresaleReturnOk> { return this.http.post<PresaleReturnOk>(`${this.base}/${id}/cancel`, { reason }); }
  cerrar(id: string, body: PresaleReturnCloseRequest): Observable<PresaleReturnOk> { return this.http.post<PresaleReturnOk>(`${this.base}/${id}/close`, body); }
}
