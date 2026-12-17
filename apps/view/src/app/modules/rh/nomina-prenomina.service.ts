import { HttpClient, HttpParams } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable } from 'rxjs';
import type { HrDecideReglaDto, HrLoteNomipaqDto, HrMapaPrenominaDto, HrPrenominaSombraDto, HrReglaDecididaDto } from '@megadulces/contracts';
import { environment } from '../../../environments/environment';

/**
 * `[NE.4.2]` La prenómina en sombra (`hr/nomina/prenomina/sombra`): qué incidencias mandaría la
 * Suite a NomiPAQ en una semana de pago y en qué coincide con lo que RH tecleó. Sólo lee.
 * Detrás de `HR_NOMINA_GESTIONAR`, la misma llave de la cola del puente (D6: la atiende RH).
 */
@Injectable({ providedIn: 'root' })
export class NominaPrenominaService {
  private readonly http = inject(HttpClient);
  private readonly base = `${environment.apiUrl}/hr/nomina/prenomina`;

  /** La semana de pago por su viernes; sin viernes, la última que NomiPAQ tiene. */
  sombra(viernes?: string): Observable<HrPrenominaSombraDto> {
    const params = viernes ? new HttpParams().set('viernes', viernes) : undefined;
    return this.http.get<HrPrenominaSombraDto>(`${this.base}/sombra`, { params });
  }

  /** `[NE.4.3]` El lote de la semana para NomiPAQ: cada renglón, listo o detenido y por qué. Sólo lee. */
  lote(viernes?: string): Observable<HrLoteNomipaqDto> {
    const params = viernes ? new HttpParams().set('viernes', viernes) : undefined;
    return this.http.get<HrLoteNomipaqDto>(`${this.base}/lote`, { params });
  }

  /** El mapa vigente de claves de NomiPAQ: qué clave le toca a cada tipo de la Suite. */
  mapa(): Observable<HrMapaPrenominaDto> {
    return this.http.get<HrMapaPrenominaDto>(`${this.base}/mapa`);
  }

  /** Confirma o corrige la clave de un tipo. Firma quien decide; corregir pide motivo. */
  decidir(b: HrDecideReglaDto): Observable<HrReglaDecididaDto> {
    return this.http.post<HrReglaDecididaDto>(`${this.base}/mapa/decidir`, b);
  }
}
