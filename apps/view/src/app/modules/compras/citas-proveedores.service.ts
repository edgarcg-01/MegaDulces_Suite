import { HttpClient } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import type { Observable } from 'rxjs';
import type {
  AgendaCitas, AgendarReunionDto, DetalleReunion, OpcionesCitas, ProveedoresCitas, ResultadoInvitacion, ReunionGuardada,
} from '@megadulces/contracts';
import { environment } from '../../../environments/environment';

/**
 * `[PQ.3.8]` Compras › Proveedores › Citas: `/api/compras/proveedores/citas`. Leer pide `COMPRAS_CITAS_VER` o
 * `COMPRAS_CITAS_AGENDAR`; todo lo demás (opciones, buscador y escrituras), sólo `COMPRAS_CITAS_AGENDAR` (DC41).
 */
@Injectable({ providedIn: 'root' })
export class CitasProveedoresService {
  private readonly http = inject(HttpClient);
  private readonly base = `${environment.apiUrl}/compras/proveedores/citas`;

  /** La semana que contiene `semana` (AAAA-MM-DD; sin ella, la de hoy) y las que pasaron sin minuta. */
  agenda(semana?: string | null): Observable<AgendaCitas> {
    return this.http.get<AgendaCitas>(this.base, { params: semana ? { semana } : {} });
  }

  detalle(id: string): Observable<DetalleReunion> {
    return this.http.get<DetalleReunion>(`${this.base}/${encodeURIComponent(id)}`);
  }

  opciones(): Observable<OpcionesCitas> {
    return this.http.get<OpcionesCitas>(`${this.base}/opciones`);
  }

  proveedores(q: string): Observable<ProveedoresCitas> {
    return this.http.get<ProveedoresCitas>(`${this.base}/proveedores`, { params: { q } });
  }

  agendar(dto: AgendarReunionDto): Observable<ReunionGuardada> {
    return this.http.post<ReunionGuardada>(this.base, dto);
  }

  editar(id: string, dto: AgendarReunionDto): Observable<ReunionGuardada> {
    return this.http.post<ReunionGuardada>(`${this.base}/${encodeURIComponent(id)}/editar`, dto);
  }

  confirmar(id: string): Observable<{ id: string; invitacion?: ResultadoInvitacion | null }> {
    return this.http.post<{ id: string; invitacion?: ResultadoInvitacion | null }>(`${this.base}/${encodeURIComponent(id)}/confirmar`, {});
  }

  minuta(id: string, minutes: string): Observable<{ id: string }> {
    return this.http.post<{ id: string }>(`${this.base}/${encodeURIComponent(id)}/minuta`, { minutes });
  }

  cancelar(id: string, reason: string): Observable<{ id: string; invitacion?: ResultadoInvitacion | null }> {
    return this.http.post<{ id: string; invitacion?: ResultadoInvitacion | null }>(`${this.base}/${encodeURIComponent(id)}/cancelar`, { reason });
  }

  /** `[PQ.3.12]` La reunión como `.ics` para «agregar a mi calendario» (con la sesión: no se puede abrir la URL directo). */
  calendario(id: string): Observable<Blob> {
    return this.http.get(`${this.base}/${encodeURIComponent(id)}/calendario`, { responseType: 'blob' });
  }

  /** `[PQ.3.12]` Mandar la invitación por correo otra vez. */
  mandarInvitacion(id: string): Observable<ResultadoInvitacion> {
    return this.http.post<ResultadoInvitacion>(`${this.base}/${encodeURIComponent(id)}/invitacion`, {});
  }

  /**
   * `[PQ.3.12]` Mi correo (DC63): el de mi usuario, el mismo que registra la pantalla de avisos de Mesa de Servicio
   * (`/service-desk/me/preferences`, una sola fuente; las 18 personas de Citas tienen su llave, medido 2026-12-02).
   */
  miCorreo(): Observable<{ email: string | null }> {
    return this.http.get<{ email: string | null }>(`${environment.apiUrl}/service-desk/me/preferences`);
  }

  guardarMiCorreo(email: string): Observable<{ email: string | null }> {
    return this.http.put<{ email: string | null }>(`${environment.apiUrl}/service-desk/me/preferences`, { email });
  }
}
