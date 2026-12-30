import { Injectable, inject } from '@angular/core';
import { HttpClient, HttpParams } from '@angular/common/http';
import { Observable } from 'rxjs';
import type { SellerSalesPeriod, SellerSalesProductsResponse, SellerSalesResponse } from '@megadulces/contracts';
import { environment } from '../../../environments/environment';

export interface PeriodoPedido { period: SellerSalesPeriod; from?: string; to?: string }

/** `[MCP.92]` «Mi venta»: siempre la de quien está en sesión; el servidor no acepta la de otro. */
@Injectable({ providedIn: 'root' })
export class MiVentaService {
  private readonly http = inject(HttpClient);
  private readonly base = `${environment.apiUrl}/vendor/my-sales`;

  venta(p: PeriodoPedido): Observable<SellerSalesResponse> {
    return this.http.get<SellerSalesResponse>(this.base, { params: this.params(p) });
  }

  productos(p: PeriodoPedido): Observable<SellerSalesProductsResponse> {
    return this.http.get<SellerSalesProductsResponse>(`${this.base}/products`, { params: this.params(p) });
  }

  private params(p: PeriodoPedido): HttpParams {
    let q = new HttpParams().set('period', p.period);
    if (p.from) q = q.set('from', p.from);
    if (p.to) q = q.set('to', p.to);
    return q;
  }
}
