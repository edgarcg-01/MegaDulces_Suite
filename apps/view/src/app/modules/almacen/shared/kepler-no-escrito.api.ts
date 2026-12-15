import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable } from 'rxjs';
import type { KeplerEtapa, KeplerNoEscritoResponse, KeplerReintentoResponse } from '@megadulces/contracts';

import { environment } from '../../../../environments/environment';

/**
 * `[GP.12.3]` Lo que la Suite no pudo escribir en Kepler (surtido, checado, embarque) y «Reintentar».
 *
 * Se provee en la RUTA `/almacen/pedidos-por-capturar` (no en `root`): la pantalla la pide opcional, así que la bandeja
 * de Facturación también se monta sin ella (sus pruebas de GP.3d, que no la conocen) y entonces la sección no se pinta.
 */
@Injectable()
export class KeplerNoEscritoApi {
  private readonly http = inject(HttpClient);
  private readonly base = `${environment.apiUrl}/reparto/surtido/por-capturar/no-escrito`;

  listar(): Observable<KeplerNoEscritoResponse> {
    return this.http.get<KeplerNoEscritoResponse>(this.base);
  }

  /** Vuelve a la fila un rechazado o en duda (idempotente). */
  reintentar(etapa: KeplerEtapa, id: string): Observable<KeplerReintentoResponse> {
    return this.http.post<KeplerReintentoResponse>(`${this.base}/${etapa}/${id}/reintentar`, {});
  }
}
