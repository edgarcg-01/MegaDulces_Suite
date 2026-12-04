import { Injectable, inject } from '@angular/core';
import { HttpClient, HttpParams } from '@angular/common/http';
import type { Observable } from 'rxjs';
import type { GastosPorPagar, PagoDeGastoPedido, PagoDeGastoResultado } from '@megadulces/contracts';
import { environment } from '../../../environments/environment';

/**
 * `[PGP.253]` La cola «gasto aplicado en Kepler, sin pago». Sólo lee: la escritura del pago
 * (`[PGP.254]`) nace apagada y vive en su propio camino.
 */
@Injectable({ providedIn: 'root' })
export class GastosPorPagarService {
  private readonly http = inject(HttpClient);
  private readonly url = `${environment.apiUrl}/finance/gastos-por-pagar`;

  cola(dias?: number): Observable<GastosPorPagar> {
    const params = dias ? new HttpParams().set('dias', String(dias)) : undefined;
    return this.http.get<GastosPorPagar>(this.url, { params });
  }

  /**
   * `[PGP.254]` Pide que la Suite escriba el `X-D-26` en efectivo de ese gasto. ⛔ El importe no viaja:
   * lo lee el servidor de Kepler al escribir. Devuelve 200 también cuando NO se escribió, con el motivo.
   */
  pagar(ref: string, dias?: number): Observable<PagoDeGastoResultado> {
    const cuerpo: PagoDeGastoPedido = dias ? { ref, dias } : { ref };
    return this.http.post<PagoDeGastoResultado>(`${this.url}/pagar`, cuerpo);
  }
}
