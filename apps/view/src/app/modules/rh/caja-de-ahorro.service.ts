import { HttpClient, HttpParams } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable } from 'rxjs';
import type {
  BandejaDeSemanasHttp, ResultadoDeReversoHttp, ResultadoDeSemanaHttp,
  ReversoDeSemanaHttp, SemanaDeAhorroHttp,
} from '@megadulces/contracts';
import { environment } from '../../../environments/environment';

/**
 * `[CAH.1.2]` — La semana de caja de ahorro.
 *
 * La bandeja, el detalle de una semana y registrarla; y de `[CAH.1.3]`, en qué estado está su
 * reverso, pedirlo y firmarlo. Las dos lecturas no escriben nada.
 *
 * ⭐ **Pedir no deshace.** `pedirReversa` deja una solicitud por asiento y no mueve un peso;
 * `firmarReversa` es la que escribe los asientos contrarios, y la base la rechaza si la firma
 * quien la pidió. Por eso son dos llamadas y dos llaves, no un botón con dos modos.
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

  /** En qué estado está el reverso de la semana. No escribe; pide la misma llave que mirar. */
  reverso(sabado: string): Observable<ReversoDeSemanaHttp> {
    return this.http.get<ReversoDeSemanaHttp>(`${this.base}/semana/${sabado}/reverso`);
  }

  /** PIDE deshacer la semana. ⭐ No revierte nada: deja la solicitud esperando otra firma. */
  pedirReversa(sabado: string, motivo: string): Observable<ResultadoDeReversoHttp> {
    return this.http.post<ResultadoDeReversoHttp>(`${this.base}/semana/${sabado}/reversa`, { motivo });
  }

  /** FIRMA lo pedido: acá sí se escriben los asientos contrarios. La base rechaza al que pidió. */
  firmarReversa(sabado: string): Observable<ResultadoDeReversoHttp> {
    return this.http.post<ResultadoDeReversoHttp>(`${this.base}/semana/${sabado}/reversa/autorizar`, {});
  }
}
