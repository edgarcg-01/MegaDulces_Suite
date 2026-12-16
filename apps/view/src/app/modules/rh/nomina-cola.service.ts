import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable } from 'rxjs';
import type { HrColaNominaDto, HrResolucionDto, HrResuelveCasoDto } from '@megadulces/contracts';
import { environment } from '../../../environments/environment';

/**
 * `[NE.4.1]` La cola del puente de nómina (`hr/nomina/cola`): quién cobra en NomiPAQ y no está ligado
 * a su persona de la Suite. Todo detrás de `HR_NOMINA_GESTIONAR` (D6: la atiende RH).
 *
 * Buscar a la persona usa el buscador de Relojes (`RhService.buscarPersonas`): es el mismo acto
 * —ligar un código a una persona— y no se escribe un segundo buscador.
 */
@Injectable({ providedIn: 'root' })
export class NominaColaService {
  private readonly http = inject(HttpClient);
  private readonly base = `${environment.apiUrl}/hr/nomina/cola`;

  /** Lo que espera y lo ya ligado a mano. No escribe nada. */
  cola(): Observable<HrColaNominaDto> {
    return this.http.get<HrColaNominaDto>(this.base);
  }

  /** Liga UN código a una persona, firmado. Para corregir, `reemplazaA` dice a quién apunta hoy. */
  resolver(b: HrResuelveCasoDto): Observable<HrResolucionDto> {
    return this.http.post<HrResolucionDto>(`${this.base}/resolver`, b);
  }
}
