import { HttpClient, HttpParams } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable } from 'rxjs';
import type {
  AbrirCargaRequest,
  CargaAbierta,
  CargaRequest,
  CargasPorRecibirResponse,
  CerrarCargaRequest,
  CierreDeCarga,
  ConteoDeCarga,
  DeshacerEnCargaRequest,
  EmbarquesPorRecibirResponse,
  LecturaEnCarga,
  LeerEnCargaRequest,
  RecontarEnCargaRequest,
  ResultadoDeCarga,
} from '@megadulces/contracts';
import { environment } from '../../../environments/environment';

/** `[PQ.190]` La carga de traspaso: `/commercial/receiving/loads` (anexo T §10.9). */
@Injectable({ providedIn: 'root' })
export class ReceivingLoadService {
  private readonly http = inject(HttpClient);
  private readonly base = `${environment.apiUrl}/commercial/receiving/loads`;

  /** Las cargas que esperan recibirse en una sucursal. */
  pendientes(sucursal: string): Observable<CargasPorRecibirResponse> {
    return this.http.get<CargasPorRecibirResponse>(this.base, { params: new HttpParams().set('sucursal', sucursal) });
  }

  /** Los embarques de un origen, para decir cuáles vienen en el camión (DT29). */
  embarques(sucursal: string, origin: string): Observable<EmbarquesPorRecibirResponse> {
    return this.http.get<EmbarquesPorRecibirResponse>(`${this.base}/shipments`, {
      params: new HttpParams().set('sucursal', sucursal).set('origin', origin),
    });
  }

  abrir(dto: AbrirCargaRequest): Observable<CargaAbierta> {
    return this.http.post<CargaAbierta>(`${this.base}/open`, dto);
  }

  contado(dto: CargaRequest): Observable<ConteoDeCarga> {
    return this.http.post<ConteoDeCarga>(`${this.base}/counted`, dto);
  }

  leer(dto: LeerEnCargaRequest): Observable<LecturaEnCarga> {
    return this.http.post<LecturaEnCarga>(`${this.base}/scan`, dto);
  }

  deshacer(dto: DeshacerEnCargaRequest): Observable<LecturaEnCarga> {
    return this.http.post<LecturaEnCarga>(`${this.base}/undo`, dto);
  }

  recontar(dto: RecontarEnCargaRequest): Observable<ConteoDeCarga> {
    return this.http.post<ConteoDeCarga>(`${this.base}/recount`, dto);
  }

  /** «Terminé de contar»: las diferencias. Repetirlo sin contar más contesta lo mismo. */
  terminar(dto: CargaRequest): Observable<ResultadoDeCarga> {
    return this.http.post<ResultadoDeCarga>(`${this.base}/finish`, dto);
  }

  /** Cierra los embarques que llegaron. Repetirlo con la misma `revision` termina lo que faltó. */
  cerrar(dto: CerrarCargaRequest): Observable<CierreDeCarga> {
    return this.http.post<CierreDeCarga>(`${this.base}/close`, dto);
  }
}
