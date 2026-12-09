import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import type { Observable } from 'rxjs';
import type { ComprasTarjetaDto, ConfirmarCompraTarjetaBody, ConfirmarCompraTarjetaDto } from '@megadulces/contracts';

import { environment } from '../../../environments/environment';

/**
 * `[CB.113]` Las compras con la tarjeta empresarial que la Suite escribe en Kepler (`finance/bank/compras-tarjeta`,
 * `[CB.112]`). La forma es el contrato de `@megadulces/contracts`: la misma que arma el servidor.
 */
@Injectable({ providedIn: 'root' })
export class ComprasTarjetaApi {
  private readonly http = inject(HttpClient);
  private readonly base = `${environment.apiUrl}/finance/bank/compras-tarjeta`;

  /** Sólo lee: lo que la Suite propone, lo que escribió y lo que espera a una persona. */
  leer(desde: string, hasta: string): Observable<ComprasTarjetaDto> {
    return this.http.get<ComprasTarjetaDto>(this.base, { params: { date_from: desde, date_to: hasta } });
  }

  /** Confirma (o corrige) una compra; la escribe la Suite en cuanto queda. El servidor vuelve a validar todo. */
  confirmar(body: ConfirmarCompraTarjetaBody): Observable<ConfirmarCompraTarjetaDto> {
    return this.http.post<ConfirmarCompraTarjetaDto>(`${this.base}/confirmar`, body);
  }
}
