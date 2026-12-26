import { Injectable, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable } from 'rxjs';
import type { PedidoFacturaSucursal, PedidosFacturaRespuesta } from '@megadulces/contracts/pos/protocolo-caja';
import { environment } from '../../../../environments/environment';

/** `[PDV.VAL]` R2 — La bandeja de facturas pedidas: ver los pedidos de tu alcance y dar el folio fiscal de uno. */
@Injectable({ providedIn: 'root' })
export class FacturasPedidasApi {
  private readonly http = inject(HttpClient);
  private readonly url = `${environment.apiUrl}/commercial/pos/invoice-requests`;

  listar(): Observable<PedidosFacturaRespuesta> { return this.http.get<PedidosFacturaRespuesta>(this.url); }
  darFolio(id: string, uuid: string): Observable<PedidoFacturaSucursal> {
    return this.http.post<PedidoFacturaSucursal>(`${this.url}/${encodeURIComponent(id)}/cfdi`, { uuid });
  }
}
