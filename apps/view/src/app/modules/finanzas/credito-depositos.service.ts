import { Injectable, inject } from '@angular/core';
import { HttpClient, HttpParams } from '@angular/common/http';
import type { Observable } from 'rxjs';
import type { DepositosRespuesta } from '@megadulces/contracts';
import { environment } from '../../../environments/environment';

/** `[CAU.8.3]` Crédito › Depósitos: qué cobro de crédito ya está en el banco. Sólo lee. */
@Injectable({ providedIn: 'root' })
export class CreditoDepositosService {
  private readonly http = inject(HttpClient);
  private readonly url = `${environment.apiUrl}/finance/credit/deposits`;

  /** Sin fechas, el servidor da los últimos 60 días. */
  depositos(desde: string | null, hasta: string | null): Observable<DepositosRespuesta> {
    let params = new HttpParams();
    if (desde) params = params.set('date_from', desde);
    if (hasta) params = params.set('date_to', hasta);
    return this.http.get<DepositosRespuesta>(this.url, { params });
  }
}
