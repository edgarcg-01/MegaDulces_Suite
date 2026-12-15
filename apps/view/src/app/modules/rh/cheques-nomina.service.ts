import { HttpClient, HttpParams } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable } from 'rxjs';
import type {
  HrAgregaAListaChequeDto, HrCierraListaChequeDto, HrDecideChequeDto, HrRenglonChequeDto,
  HrRevierteChequeDto, HrSemanaChequesDto, HrVigenciaChequeDto,
} from '@megadulces/contracts';
import { environment } from '../../../environments/environment';

/**
 * `[NE.3.3]` / `[PGP.172]` R1 — La lista semanal de cheques de nómina (`hr/nomina/cheques`).
 *
 * Todo detrás de `HR_NOMINA_CHEQUES`. ⭐ La pantalla **nunca manda un importe**: el neto lo pone
 * el servidor desde el recibo timbrado. Decidir es idempotente; cambiar una decisión ya tomada
 * da 409 y primero hay que deshacerla con nota.
 */
@Injectable({ providedIn: 'root' })
export class ChequesNominaService {
  private readonly http = inject(HttpClient);
  private readonly base = `${environment.apiUrl}/hr/nomina/cheques`;

  /** La semana de pago (viernes, `AAAA-MM-DD`). Sin `pago`, el servidor da la última. */
  semana(pago?: string): Observable<HrSemanaChequesDto> {
    const params = pago ? new HttpParams().set('pago', pago) : undefined;
    return this.http.get<HrSemanaChequesDto>(this.base, { params });
  }

  /** Confirmar o descartar UN renglón. Repetirlo no duplica. */
  decidir(b: HrDecideChequeDto): Observable<HrRenglonChequeDto> {
    return this.http.post<HrRenglonChequeDto>(`${this.base}/decidir`, b);
  }

  /** Deshacer una decisión: no se borra, queda revertida con su nota. */
  deshacer(b: HrRevierteChequeDto): Observable<HrRenglonChequeDto | null> {
    return this.http.post<HrRenglonChequeDto | null>(`${this.base}/deshacer`, b);
  }

  /** Quién está o estuvo en la lista de RH. */
  lista(): Observable<HrVigenciaChequeDto[]> {
    return this.http.get<HrVigenciaChequeDto[]>(`${this.base}/lista`);
  }

  agregarALista(b: HrAgregaAListaChequeDto): Observable<HrVigenciaChequeDto[]> {
    return this.http.post<HrVigenciaChequeDto[]>(`${this.base}/lista/agregar`, b);
  }

  /** «Ya tiene cuenta»: cierra su vigencia, no la borra. */
  sacarDeLista(b: HrCierraListaChequeDto): Observable<HrVigenciaChequeDto[]> {
    return this.http.post<HrVigenciaChequeDto[]>(`${this.base}/lista/cerrar`, b);
  }
}
