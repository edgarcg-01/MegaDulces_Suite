import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import type { Observable } from 'rxjs';
import type { CobrosClientesDto } from '@megadulces/contracts';

import { environment } from '../../../environments/environment';

/**
 * `[CAU.1.4]` Los cobros de clientes que el banco prueba (`finance/bank/cobros-clientes`). Sólo lee: es la semana en
 * sombra de CAU.1.5. La forma es el contrato de `@megadulces/contracts`: la misma que arma el servidor.
 */
@Injectable({ providedIn: 'root' })
export class CobrosClientesApi {
  private readonly http = inject(HttpClient);
  private readonly base = `${environment.apiUrl}/finance/bank/cobros-clientes`;

  /** Los depósitos del rango (fecha del banco, 62 días a lo más) con su propuesta y lo que tecleó la persona. */
  leer(desde: string, hasta: string): Observable<CobrosClientesDto> {
    return this.http.get<CobrosClientesDto>(this.base, { params: { date_from: desde, date_to: hasta } });
  }
}
