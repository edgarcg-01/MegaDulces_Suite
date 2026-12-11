import { HttpClient, HttpParams } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable } from 'rxjs';
import type { BandejaDeSemanasHttp, ResultadoDeSemanaHttp, SemanaDeAhorroHttp } from '@megadulces/contracts';
import { environment } from '../../../environments/environment';

/**
 * `[CAH.1.2]` — La semana de caja de ahorro.
 *
 * Tres llamadas y ninguna más: la bandeja, el detalle de una semana y registrarla. Las dos
 * primeras no escriben nada; la tercera pide `HR_CAJA_AHORRO_ASENTAR`, que no todos tienen.
 */
@Injectable({ providedIn: 'root' })
export class CajaDeAhorroService {
  private readonly http = inject(HttpClient);
  private readonly base = `${environment.apiUrl}/rh/caja-de-ahorro`;

  /** Las semanas de la ventana. `desde` es un sábado; sin él, el servidor usa su ventana. */
  bandeja(desde?: string): Observable<BandejaDeSemanasHttp> {
    const params = desde ? new HttpParams().set('desde', desde) : undefined;
    return this.http.get<BandejaDeSemanasHttp>(`${this.base}/semanas`, { params });
  }

  /** Lo que se registraría de una semana, persona por persona. No escribe. */
  semana(sabado: string): Observable<SemanaDeAhorroHttp> {
    return this.http.get<SemanaDeAhorroHttp>(`${this.base}/semana/${sabado}`);
  }

  /** Registra la semana en el libro. Repetirlo no duplica: el libro lo impide. */
  registrar(sabado: string): Observable<ResultadoDeSemanaHttp> {
    return this.http.post<ResultadoDeSemanaHttp>(`${this.base}/semana/${sabado}/asentar`, {});
  }
}
