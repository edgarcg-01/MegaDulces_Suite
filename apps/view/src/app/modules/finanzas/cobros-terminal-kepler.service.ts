import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import type { Observable } from 'rxjs';
import type { CobrosTerminalKeplerDto } from '@megadulces/contracts';

import { environment } from '../../../environments/environment';

/**
 * `[CB.104]` Los cobros de terminal que la Suite escribe en Kepler (`finance/bank/cobros-terminal`, `[CB.103.1]`).
 * La forma es el contrato de `@megadulces/contracts`: la misma que arma el servidor. Sólo lee: la escritura la hace la
 * pasada del worker, bajo un interruptor por sucursal.
 */
@Injectable({ providedIn: 'root' })
export class CobrosTerminalKeplerApi {
  private readonly http = inject(HttpClient);
  private readonly base = `${environment.apiUrl}/finance/bank/cobros-terminal`;

  /** Los depósitos de terminal del rango (por día de venta), lo que hizo la Suite, lo detenido y el vigía. */
  leer(desde: string, hasta: string): Observable<CobrosTerminalKeplerDto> {
    return this.http.get<CobrosTerminalKeplerDto>(this.base, { params: { date_from: desde, date_to: hasta } });
  }
}
