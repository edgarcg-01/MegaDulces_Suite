import { Injectable, inject } from '@angular/core';
import { HttpClient, HttpParams } from '@angular/common/http';
import { Observable } from 'rxjs';
import type {
  HrCandidatoEdicion, HrCandidatoEventoDto, HrCandidatoEventoNuevo, HrCandidatoFichaDto, HrCandidatosListaDto, HrResumenReclutamientoDto,
  HrCasilleroDto, HrDocumentoNuevo, HrDuplicadoGrupoDto, HrPedirDocumentosResultadoDto, HrLigaCreadaDto, HrFusionResultadoDto, HrReingresoAlertaDto, HrTalentApartado,
  HrTalentEtapa, HrTiempoPorEtapaDto, HrVacanteDto, HrVacanteEdicion, HrHoyDto, HrConversacionBotDto, HrNoAptoBody, HrPsicometricasBody,
  HrMoverEtapaBody, HrAvanceSinMinimosError,
} from '@megadulces/contracts';
import { HR_AVANCE_SIN_MINIMOS } from '@megadulces/contracts';

/**
 * `[RH.27.1]` Si el error es el 409 de «le falta lo mínimo para avanzar», sus motivos; si es otro error, null.
 * Así la pantalla pide confirmar en vez de pintarlo como una falla.
 */
export function motivosSinMinimos(e: unknown): string[] | null {
  const x = e as { status?: number; error?: Partial<HrAvanceSinMinimosError> | null } | null;
  if (x?.status !== 409 || x.error?.code !== HR_AVANCE_SIN_MINIMOS) return null;
  return Array.isArray(x.error.motivos) && x.error.motivos.length ? x.error.motivos : ['Le falta lo mínimo para avanzar.'];
}

/** `[RH.28.2]` y `[RH.28.4]` Los filtros de aviso de la lista (el servidor los valida con la misma lista). */
export type HrFiltroAviso = 'sin_cv' | 'reingreso' | 'familiar';
import { environment } from '../../../environments/environment';

/**
 * Fase RH · `[RH.2.3]` — el cliente HTTP de Reclutamiento (`/api/hr/talent/*`). Los tipos vienen del contrato
 * (`hr-talent.contract.ts`): el servidor los construye con los mismos.
 */
@Injectable({ providedIn: 'root' })
export class ReclutamientoService {
  private readonly http = inject(HttpClient);
  private readonly base = `${environment.apiUrl}/hr/talent`;

  candidatos(q: { view?: HrTalentApartado; stage?: HrTalentEtapa | null; branch?: string | null; city?: string | null; q?: string; aviso?: HrFiltroAviso | null; limit?: number; offset?: number }): Observable<HrCandidatosListaDto> {
    let p = new HttpParams();
    for (const [k, v] of Object.entries(q)) if (v !== undefined && v !== null && v !== '') p = p.set(k, String(v));
    return this.http.get<HrCandidatosListaDto>(`${this.base}/candidates`, { params: p });
  }

  /** `[RH.28.1]` La conversación con el bot (sólo con HR_RECRUITMENT_GESTIONAR). */
  conversacion(id: string): Observable<HrConversacionBotDto> {
    return this.http.get<HrConversacionBotDto>(`${this.base}/candidates/${encodeURIComponent(id)}/conversation`);
  }

  /** `[RH.28.6]` «No apto para el puesto»: Rechazado y no vuelve a entrar (motivo obligatorio). */
  noApto(id: string, reason: string): Observable<HrCandidatoFichaDto> {
    return this.http.post<HrCandidatoFichaDto>(`${this.base}/candidates/${encodeURIComponent(id)}/not-fit`, { reason } satisfies HrNoAptoBody);
  }

  /** `[RH.28.5]` Captura de IntegriTEST, StabiliTEST y HR Avatar. */
  psicometricas(id: string, b: HrPsicometricasBody): Observable<HrCandidatoFichaDto> {
    return this.http.put<HrCandidatoFichaDto>(`${this.base}/candidates/${encodeURIComponent(id)}/psychometrics`, b);
  }

  /** `[RH.8.1]` El Resumen: en proceso por ciudad y etapa, y quién va fuera de su meta. */
  /** `[RH.17.1]` Los pendientes del día (sólo lectura): cada uno con su total y la cuota que se trabaja hoy. */
  hoy(): Observable<HrHoyDto> {
    return this.http.get<HrHoyDto>(`${this.base}/today`);
  }

  resumen(): Observable<HrResumenReclutamientoDto> {
    return this.http.get<HrResumenReclutamientoDto>(`${this.base}/summary`);
  }

  ficha(id: string): Observable<HrCandidatoFichaDto> {
    return this.http.get<HrCandidatoFichaDto>(`${this.base}/candidates/${encodeURIComponent(id)}`);
  }

  editar(id: string, b: HrCandidatoEdicion): Observable<HrCandidatoFichaDto> {
    return this.http.patch<HrCandidatoFichaDto>(`${this.base}/candidates/${encodeURIComponent(id)}`, b);
  }

  /** `[RH.27.1]` Sin `confirm`, avanzar sin lo mínimo da 409 `HR_AVANCE_SIN_MINIMOS` con sus motivos. */
  moverEtapa(id: string, stage: HrTalentEtapa, confirm = false): Observable<HrCandidatoFichaDto> {
    const body: HrMoverEtapaBody = confirm ? { stage, confirm: true } : { stage };
    return this.http.post<HrCandidatoFichaDto>(`${this.base}/candidates/${encodeURIComponent(id)}/stage`, body);
  }

  evento(id: string, b: HrCandidatoEventoNuevo): Observable<HrCandidatoEventoDto> {
    return this.http.post<HrCandidatoEventoDto>(`${this.base}/candidates/${encodeURIComponent(id)}/events`, b);
  }

  noRecontratable(id: string, mark: boolean, reason: string): Observable<HrCandidatoFichaDto> {
    return this.http.post<HrCandidatoFichaDto>(`${this.base}/candidates/${encodeURIComponent(id)}/no-rehire`, { mark, reason });
  }

  spam(id: string, mark: boolean, reason: string): Observable<HrCandidatoFichaDto> {
    return this.http.post<HrCandidatoFichaDto>(`${this.base}/candidates/${encodeURIComponent(id)}/spam`, { mark, reason });
  }

  aPapelera(id: string, reason: 'manual' | 'cierre_seguimiento'): Observable<HrCandidatoFichaDto> {
    return this.http.post<HrCandidatoFichaDto>(`${this.base}/candidates/${encodeURIComponent(id)}/trash`, { reason });
  }

  restaurar(id: string): Observable<HrCandidatoFichaDto> {
    return this.http.post<HrCandidatoFichaDto>(`${this.base}/candidates/${encodeURIComponent(id)}/restore`, {});
  }

  fusionar(conservarId: string, absorbId: string): Observable<HrFusionResultadoDto> {
    return this.http.post<HrFusionResultadoDto>(`${this.base}/candidates/${encodeURIComponent(conservarId)}/merge`, { absorb_id: absorbId });
  }

  casilleros(): Observable<HrCasilleroDto[]> {
    return this.http.get<HrCasilleroDto[]>(`${this.base}/candidates/document-slots`);
  }

  subirDocumento(id: string, b: HrDocumentoNuevo): Observable<HrCandidatoFichaDto> {
    return this.http.post<HrCandidatoFichaDto>(`${this.base}/candidates/${encodeURIComponent(id)}/documents`, b);
  }

  retirarDocumento(id: string, llave: string, reason: string): Observable<HrCandidatoFichaDto> {
    return this.http.post<HrCandidatoFichaDto>(`${this.base}/candidates/${encodeURIComponent(id)}/documents/retire`, { llave, reason });
  }

  /** `[RH.3.3.4b]` Pedirle sus documentos por WhatsApp (la lista queda registrada; el mensaje sale sólo dentro de la ventana de 24 h). */
  pedirDocumentos(id: string, slots: string[]): Observable<HrPedirDocumentosResultadoDto> {
    return this.http.post<HrPedirDocumentosResultadoDto>(`${this.base}/candidates/${encodeURIComponent(id)}/documents/request`, { slots });
  }

  /** `[RH.2.4]` Una liga personal para el candidato (subir su CV o el cuestionario de liderazgo), que vence en 7 días. */
  crearLiga(id: string, form: 'cv' | 'liderazgo' | 'aptitudes' = 'cv'): Observable<HrLigaCreadaDto> {
    return this.http.post<HrLigaCreadaDto>(`${this.base}/candidates/${encodeURIComponent(id)}/links`, { form });
  }

  duplicados(): Observable<HrDuplicadoGrupoDto[]> {
    return this.http.get<HrDuplicadoGrupoDto[]>(`${this.base}/candidates/duplicates`);
  }

  reingresos(): Observable<HrReingresoAlertaDto[]> {
    return this.http.get<HrReingresoAlertaDto[]>(`${this.base}/candidates/rehire-alerts`);
  }

  tiempoPorEtapa(): Observable<{ fases: HrTiempoPorEtapaDto[]; total: number }> {
    return this.http.get<{ fases: HrTiempoPorEtapaDto[]; total: number }>(`${this.base}/candidates/stage-times`);
  }

  vacantes(active?: boolean): Observable<HrVacanteDto[]> {
    const params = active === undefined ? undefined : new HttpParams().set('active', String(active));
    return this.http.get<HrVacanteDto[]>(`${this.base}/jobs`, { params });
  }

  crearVacante(b: HrVacanteEdicion): Observable<HrVacanteDto> {
    return this.http.post<HrVacanteDto>(`${this.base}/jobs`, b);
  }

  editarVacante(id: string, b: HrVacanteEdicion): Observable<HrVacanteDto> {
    return this.http.patch<HrVacanteDto>(`${this.base}/jobs/${encodeURIComponent(id)}`, b);
  }
}
