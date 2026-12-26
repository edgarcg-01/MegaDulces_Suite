import { HttpClient } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import type { Observable } from 'rxjs';
import type {
  CandidatosTemporada, ConfirmarFechasTemporadaDto, ConfirmarFechasTemporadaRespuesta,
  DecisionesTemporadaDto, DecisionesTemporadaRespuesta, EnCursoTemporada, ProponerAnioTemporadasDto, ProponerAnioTemporadasRespuesta, TemporadasVista,
} from '@megadulces/contracts';
import { environment } from '../../../environments/environment';

/**
 * `[PQ.94]` Compras › Temporadas: `/api/compras/temporadas`. Los GET piden `COMPRAS_TEMPORADAS_VER`; los
 * POST, `COMPRAS_TEMPORADAS_GESTIONAR`. Es la única puerta de escritura de la temporada de un producto.
 */
@Injectable({ providedIn: 'root' })
export class TemporadasService {
  private readonly http = inject(HttpClient);
  private readonly base = `${environment.apiUrl}/compras/temporadas`;

  calendario(): Observable<TemporadasVista> {
    return this.http.get<TemporadasVista>(this.base);
  }

  /** Puede tardar ~1 s la primera vez: la API lo guarda por temporada-año. */
  candidatos(seasonDateId: string): Observable<CandidatosTemporada> {
    return this.http.get<CandidatosTemporada>(`${this.base}/fechas/${encodeURIComponent(seasonDateId)}/candidatos`);
  }

  /**
   * [PQ.97] «En curso»: las luces de la temporada que se está vendiendo (o de su remate). Sólo lee. La API calcula al
   * pedirlo y lo guarda unos minutos (D10): `calculado_at` dice cuándo.
   */
  enCurso(seasonDateId: string): Observable<EnCursoTemporada> {
    return this.http.get<EnCursoTemporada>(`${this.base}/fechas/${encodeURIComponent(seasonDateId)}/en-curso`);
  }

  /** Lote parcial: la respuesta dice cuántos entraron y cuáles no, con su motivo. */
  decidir(seasonId: string, dto: DecisionesTemporadaDto): Observable<DecisionesTemporadaRespuesta> {
    return this.http.post<DecisionesTemporadaRespuesta>(`${this.base}/${encodeURIComponent(seasonId)}/decisiones`, dto);
  }

  /** [PQ.99.2] Propone las fechas de un año (el en curso o el siguiente) en las temporadas que no lo tienen. Repetir no duplica. */
  proponer(dto: ProponerAnioTemporadasDto): Observable<ProponerAnioTemporadasRespuesta> {
    return this.http.post<ProponerAnioTemporadasRespuesta>(`${this.base}/proponer`, dto);
  }

  confirmarFechas(seasonDateId: string, dto: ConfirmarFechasTemporadaDto): Observable<ConfirmarFechasTemporadaRespuesta> {
    return this.http.post<ConfirmarFechasTemporadaRespuesta>(`${this.base}/fechas/${encodeURIComponent(seasonDateId)}/confirmar`, dto);
  }
}
