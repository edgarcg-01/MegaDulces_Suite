import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import type { Observable } from 'rxjs';
import type { EfectivoTiendaDto, ReferenciasDeDepositoDto } from '@megadulces/contracts';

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

  /**
   * `[CB.132.3]` Los días de venta que la tienda puede depositar, con el número que teclea para cada uno. Lo que ve
   * depende de su alcance: el servidor recorta, la pantalla no pide una sucursal que no le toque.
   */
  referencias(sucursal?: string): Observable<ReferenciasDeDepositoDto> {
    return this.http.get<ReferenciasDeDepositoDto>(`${this.base}/referencias`, {
      params: sucursal ? { warehouse_codes: sucursal } : {},
    });
  }
}
