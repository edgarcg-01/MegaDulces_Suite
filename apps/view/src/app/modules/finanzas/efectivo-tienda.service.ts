import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import type { Observable } from 'rxjs';
import type { EfectivoTiendaDto } from '@megadulces/contracts';

import { environment } from '../../../environments/environment';

/**
 * `[CB.132.1]` El efectivo de las tiendas, leído por su llave (`finance/bank/efectivo-tienda`). Sólo lee. La forma es el
 * contrato de `@megadulces/contracts`: la misma que arma el servidor.
 */
@Injectable({ providedIn: 'root' })
export class EfectivoTiendaApi {
  private readonly http = inject(HttpClient);
  private readonly base = `${environment.apiUrl}/finance/bank/efectivo-tienda`;

  /** Los depósitos en efectivo del rango (fecha del banco), con su llave, su testigo y los días contra su arqueo. */
  leer(desde: string, hasta: string): Observable<EfectivoTiendaDto> {
    return this.http.get<EfectivoTiendaDto>(this.base, { params: { date_from: desde, date_to: hasta } });
  }
}
