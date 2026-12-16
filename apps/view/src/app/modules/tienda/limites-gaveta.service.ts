import { Injectable, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import type { Observable } from 'rxjs';
import type {
  FijarLimiteGaveta, LimiteGavetaGuardado, LimitesGavetaRespuesta,
} from '@megadulces/contracts/pos/protocolo-caja';
import { environment } from '../../../environments/environment';

/**
 * `[PDV.AUT]` AUT.3 R2 — Las reglas del límite de gaveta, para quien las fija (`STORE_POS_LIMITE_FIJAR`). La caja baja
 * la suya por otro lado (`caja-libro/limite-gaveta.service.ts`).
 */
@Injectable({ providedIn: 'root' })
export class LimitesGavetaService {
  private readonly http = inject(HttpClient);
  private readonly url = `${environment.apiUrl}/commercial/pos/cash-limits`;

  listar(): Observable<LimitesGavetaRespuesta> {
    // Sin copia del service worker: quien acaba de fijar un límite tiene que verlo, no la lista de hace un rato.
    return this.http.get<LimitesGavetaRespuesta>(this.url, { headers: { 'ngsw-bypass': 'true' } });
  }

  fijar(envio: FijarLimiteGaveta): Observable<LimiteGavetaGuardado> {
    return this.http.post<LimiteGavetaGuardado>(this.url, envio);
  }

  quitar(id: string, motivo: string): Observable<LimiteGavetaGuardado> {
    return this.http.post<LimiteGavetaGuardado>(`${this.url}/${encodeURIComponent(id)}/end`, { motivo });
  }
}
