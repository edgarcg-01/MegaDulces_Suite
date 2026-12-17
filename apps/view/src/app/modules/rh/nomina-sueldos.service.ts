import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable } from 'rxjs';
import type {
  HrCambiaSueldoDto, HrHistoriaSueldoDto, HrResultadoSueldoDto, HrSueldosDto,
} from '@megadulces/contracts';
import { environment } from '../../../environments/environment';

/**
 * `[NE.4.4]` El sueldo pactado (`hr/nomina/sueldos`): lo que cada persona recibe a la semana, con
 * vigencia. Detrás de `HR_SUELDO_GESTIONAR` (RH lo cambia, Dirección lo ve).
 */
@Injectable({ providedIn: 'root' })
export class NominaSueldosService {
  private readonly http = inject(HttpClient);
  private readonly base = `${environment.apiUrl}/hr/nomina/sueldos`;

  listar(): Observable<HrSueldosDto> {
    return this.http.get<HrSueldosDto>(this.base);
  }

  historia(userId: string): Observable<HrHistoriaSueldoDto> {
    return this.http.get<HrHistoriaSueldoDto>(`${this.base}/${encodeURIComponent(userId)}`);
  }

  /** Cambia (o da por primera vez) el sueldo desde una fecha. La llave del intento evita abrir dos. */
  cambiar(userId: string, b: HrCambiaSueldoDto): Observable<HrResultadoSueldoDto> {
    return this.http.post<HrResultadoSueldoDto>(`${this.base}/${encodeURIComponent(userId)}`, b);
  }

  /** Liga con su persona un sueldo que llegó del Access sin ella. */
  ligar(id: string, userId: string): Observable<HrResultadoSueldoDto> {
    return this.http.post<HrResultadoSueldoDto>(`${this.base}/sin-persona/${encodeURIComponent(id)}/ligar`, { userId });
  }
}
