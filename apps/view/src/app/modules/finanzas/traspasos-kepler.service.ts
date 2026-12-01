import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import type { Observable } from 'rxjs';
import type { ConfirmarTraspasoBody, ConfirmarTraspasoDto, TraspasosKeplerDto } from '@megadulces/contracts';

import { environment } from '../../../environments/environment';

/**
 * `[CB.97]` Los traspasos entre cuentas propias que la Suite escribe en Kepler (`finance/bank/traspasos`, `[CB.96c]`).
 * La forma es el contrato de `@megadulces/contracts`: la misma que arma el servidor.
 */
@Injectable({ providedIn: 'root' })
export class TraspasosKeplerApi {
  private readonly http = inject(HttpClient);
  private readonly base = `${environment.apiUrl}/finance/bank/traspasos`;

  /** Sólo lee: el detector cruzado con la bitácora y si la escritura está encendida. */
  leer(desde: string, hasta: string): Observable<TraspasosKeplerDto> {
    return this.http.get<TraspasosKeplerDto>(this.base, { params: { date_from: desde, date_to: hasta } });
  }

  /** Confirma un «por confirmar»: lo escribe la siguiente pasada. El servidor vuelve a mirar el banco. */
  confirmar(body: ConfirmarTraspasoBody): Observable<ConfirmarTraspasoDto> {
    return this.http.post<ConfirmarTraspasoDto>(`${this.base}/confirmar`, body);
  }

  /** El PDF de soporte, con el token de la sesión (una liga cruda no lo llevaría). */
  soporte(id: string): Observable<Blob> {
    return this.http.get(`${this.base}/${encodeURIComponent(id)}/soporte.pdf`, { responseType: 'blob' });
  }
}
