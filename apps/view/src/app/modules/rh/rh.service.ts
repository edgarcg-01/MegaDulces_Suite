import { Injectable, inject } from '@angular/core';
import { HttpClient, HttpErrorResponse, HttpParams } from '@angular/common/http';
import { Observable } from 'rxjs';
import type {
  HrAccionIncidencia, HrAjusteHorasExtraBody, HrAjusteHorasExtraDto, HrAsistenciaResponse, HrBancoHorasExtraDto, HrCapturaIncidenciaBody, HrCierreDto, HrEstadoDia, HrEstadoIncidencia, HrSinIdentificarDto,
  HrFolioImssBody, HrHorarioPersonaBody, HrIncidenciaDto, HrIncidenciasDePersonaDto, HrLotePendienteDto, HrResumenDePersonaDto, HrOrdenesResponse, HrPasoIncidenciaDto, HrPersonaDirectorioDto, HrQuitarReabriendoDto, HrRelojBody,
  HrRelojDto, HrRelojEstadoDto, HrSemaforoReloj, HrSiteDto, HrTipoIncidenciaDto,
  HrAltaPersonaBody, HrBajaPlazaBody, HrBajaPlazaDto, HrCrucesDto, HrFichaPlazaBody, HrFichaPlazaDto, HrLigarBody, HrLigarResultadoDto, HrPersonaBuscadaDto, HrSinPersonaResponse,
  HrArchivarPersonaBody, HrBajaLoteBody, HrBajaLoteResultadoDto, HrBajaResultadoDto, HrCatalogosFichaDto, HrFichaPersonaDto,
  HrNombresPorConfirmarResponse, HrPosiblesBajasResponse, HrDocumentoNuevo, HrExpedientePersonaDto,
} from '@megadulces/contracts';
import { environment } from '../../../environments/environment';

/**
 * Fase RH · `[RH.1.7]` — el cliente HTTP de las pantallas `/rh/*` (asistencia, incidencias, relojes).
 * Los tipos vienen del contrato (`hr-attendance.contract.ts`): el servidor los construye con los mismos.
 */
@Injectable({ providedIn: 'root' })
export class RhService {
  private readonly http = inject(HttpClient);
  private readonly base = `${environment.apiUrl}/hr/attendance`;
  /** `[AU.45]` El expediente de una persona vive en `hr/people` (no es asistencia). */
  private readonly personas = `${environment.apiUrl}/hr/people`;

  expedienteDePersona(userId: string): Observable<HrExpedientePersonaDto> {
    return this.http.get<HrExpedientePersonaDto>(`${this.personas}/${encodeURIComponent(userId)}/expediente`);
  }

  subirAlExpediente(userId: string, b: HrDocumentoNuevo): Observable<HrExpedientePersonaDto> {
    return this.http.post<HrExpedientePersonaDto>(`${this.personas}/${encodeURIComponent(userId)}/expediente/documents`, b);
  }

  retirarDelExpediente(userId: string, llave: string, reason: string): Observable<HrExpedientePersonaDto> {
    return this.http.post<HrExpedientePersonaDto>(`${this.personas}/${encodeURIComponent(userId)}/expediente/documents/retire`, { llave, reason });
  }

  sitios(): Observable<HrSiteDto[]> {
    return this.http.get<HrSiteDto[]>(`${this.base}/sites`);
  }

  asistencia(q: { site_code: string; date_from: string; date_to: string; only_promoters?: boolean }): Observable<HrAsistenciaResponse> {
    return this.http.get<HrAsistenciaResponse>(`${this.base}/report`, { params: this.params({ ...q, only_promoters: q.only_promoters ? '1' : undefined }) });
  }

  /** `[RH.1.7c]` Las personas de todas las plazas, para «Buscar en todas las plazas». */
  directorio(): Observable<HrPersonaDirectorioDto[]> {
    return this.http.get<HrPersonaDirectorioDto[]>(`${this.base}/people`);
  }

  asignarHorario(b: HrHorarioPersonaBody): Observable<{ ok: true; guardados: number }> {
    return this.http.put<{ ok: true; guardados: number }>(`${this.base}/person-schedules`, b);
  }

  quitarHorario(site_code: string, person_codes: string[]): Observable<{ ok: true; quitados: number }> {
    return this.http.post<{ ok: true; quitados: number }>(`${this.base}/person-schedules/remove`, { site_code, person_codes });
  }

  // ── Incidencias y cierres ───────────────────────────────────────────────────────────────

  tiposIncidencia(): Observable<HrTipoIncidenciaDto[]> {
    return this.http.get<HrTipoIncidenciaDto[]>(`${this.base}/incidents/types`);
  }

  incidencias(q: { site_code: string; date_from: string; date_to: string; statuses?: string; person_code?: string }): Observable<HrIncidenciaDto[]> {
    return this.http.get<HrIncidenciaDto[]>(`${this.base}/incidents`, { params: this.params(q) });
  }

  /** `[AU.41]` Las incidencias de una persona de la Suite, en todas sus plazas (ficha de Personas). */
  incidenciasDePersona(q: { user_id: string; date_from: string; date_to: string }): Observable<HrIncidenciasDePersonaDto> {
    return this.http.get<HrIncidenciasDePersonaDto>(`${this.base}/incidents/person`, { params: this.params(q) });
  }

  /** `[AU.44]` Horario, semana, cruces y límites legales de una persona (ficha de Personas). */
  resumenDePersona(user_id: string): Observable<HrResumenDePersonaDto> {
    return this.http.get<HrResumenDePersonaDto>(`${this.base}/person/summary`, { params: this.params({ user_id }) });
  }

  bitacora(id: string): Observable<HrPasoIncidenciaDto[]> {
    return this.http.get<HrPasoIncidenciaDto[]>(`${this.base}/incidents/${encodeURIComponent(id)}/log`);
  }

  capturar(b: HrCapturaIncidenciaBody): Observable<HrIncidenciaDto> {
    return this.http.post<HrIncidenciaDto>(`${this.base}/incidents`, b);
  }

  /** `[RH.29.6]` Quitar de una semana cerrada: se reabre con el mismo justificante y se quita, en un paso. */
  quitarIncidenciaReabriendo(id: string, reason: string): Observable<HrQuitarReabriendoDto> {
    return this.http.post<HrQuitarReabriendoDto>(`${this.base}/closures/incidents/${encodeURIComponent(id)}/void`, { reason });
  }

  /** `[NE.4.3]` Completar o corregir el folio del IMSS de una incapacidad (se puede con la semana cerrada). */
  completarFolio(id: string, b: HrFolioImssBody): Observable<HrIncidenciaDto> {
    return this.http.put<HrIncidenciaDto>(`${this.base}/incidents/${encodeURIComponent(id)}/imss`, b);
  }

  paso(id: string, accion: HrAccionIncidencia, reason?: string): Observable<HrIncidenciaDto> {
    return this.http.post<HrIncidenciaDto>(`${this.base}/incidents/${encodeURIComponent(id)}/${accion}`, { reason: reason ?? '' });
  }

  cierres(site_code: string): Observable<HrCierreDto[]> {
    return this.http.get<HrCierreDto[]>(`${this.base}/closures`, { params: this.params({ site_code }) });
  }

  /** `[RH.1.7c]` Las semanas CERRADAS (vigentes) que toca un periodo. */
  estadoCierre(site_code: string, date_from: string, date_to: string): Observable<HrCierreDto[]> {
    return this.http.get<HrCierreDto[]>(`${this.base}/closures/status`, { params: this.params({ site_code, date_from, date_to }) });
  }

  /** `forzar`: cerrar aunque alguien haya checado sin estar identificado (`[RH.1.6b]`); el motivo queda en el cierre. */
  cerrarSemana(site_code: string, period_start: string, forzar?: { motivo: string }): Observable<HrCierreDto> {
    return this.http.post<HrCierreDto>(`${this.base}/closures`,
      forzar ? { site_code, period_start, force: true, reason: forzar.motivo } : { site_code, period_start });
  }

  /** `[RH.1.10]` El banco de horas extra de la plaza (o de una persona), hasta `date_to` (hoy si no viene). */
  bancoHorasExtra(site_code: string, person_code?: string, date_to?: string): Observable<HrBancoHorasExtraDto> {
    return this.http.get<HrBancoHorasExtraDto>(`${this.base}/overtime`, { params: this.params({ site_code, person_code, date_to }) });
  }

  crearAjusteHorasExtra(b: HrAjusteHorasExtraBody): Observable<HrAjusteHorasExtraDto> {
    return this.http.post<HrAjusteHorasExtraDto>(`${this.base}/overtime/adjustments`, b);
  }

  anularAjusteHorasExtra(id: string, reason: string): Observable<{ ok: true }> {
    return this.http.post<{ ok: true }>(`${this.base}/overtime/adjustments/${encodeURIComponent(id)}/void`, { reason });
  }

  reabrirSemana(id: string, reason: string): Observable<HrCierreDto> {
    return this.http.post<HrCierreDto>(`${this.base}/closures/${encodeURIComponent(id)}/reopen`, { reason });
  }

  // ── Relojes ─────────────────────────────────────────────────────────────────────────────

  relojes(): Observable<HrRelojDto[]> {
    return this.http.get<HrRelojDto[]>(`${this.base}/devices`);
  }

  estadoRelojes(): Observable<HrRelojEstadoDto[]> {
    return this.http.get<HrRelojEstadoDto[]>(`${this.base}/devices/status`);
  }

  /** `[RH.26.4]` Encender la corrección de fecha de un reloj (sus checadas con días corridos cuentan en su día real). */
  corregirFechaReloj(serie: string, reason: string): Observable<{ ok: true }> {
    return this.http.post<{ ok: true }>(`${this.base}/devices/${encodeURIComponent(serie)}/date-fix`, { reason });
  }

  /** `[RH.26.4]` Deshacerla: se anula con motivo y sus checadas vuelven a la fecha del reloj. */
  deshacerCorreccionFecha(serie: string, reason: string): Observable<{ ok: true }> {
    return this.http.post<{ ok: true }>(`${this.base}/devices/${encodeURIComponent(serie)}/date-fix/void`, { reason });
  }

  guardarReloj(serie: string, b: HrRelojBody): Observable<HrRelojDto> {
    return this.http.put<HrRelojDto>(`${this.base}/devices/${encodeURIComponent(serie)}`, b);
  }

  lotesPendientes(): Observable<HrLotePendienteDto[]> {
    return this.http.get<HrLotePendienteDto[]>(`${this.base}/devices/pending-batches`);
  }

  reprocesar(serie: string): Observable<{ lotes: number; aplicados: number; aceptadas: number }> {
    return this.http.post<{ lotes: number; aplicados: number; aceptadas: number }>(`${this.base}/devices/${encodeURIComponent(serie)}/reprocess`, {});
  }

  ordenes(q: { site_code: string; person_code?: string }): Observable<HrOrdenesResponse> {
    return this.http.get<HrOrdenesResponse>(`${this.base}/devices/commands`, { params: this.params(q) });
  }

  renombrar(site_code: string, person_code: string, name: string): Observable<{ ok: true; nombre: string; relojes: number }> {
    return this.http.post<{ ok: true; nombre: string; relojes: number }>(`${this.base}/devices/commands/rename`, { site_code, person_code, name });
  }

  restaurar(site_code: string, person_code: string): Observable<{ ok: true; relojes: number }> {
    return this.http.post<{ ok: true; relojes: number }>(`${this.base}/devices/commands/restore`, { site_code, person_code });
  }

  cancelarOrden(id: string): Observable<{ ok: true }> {
    return this.http.post<{ ok: true }>(`${this.base}/devices/commands/${encodeURIComponent(id)}/cancel`, {});
  }

  // ── `[RH.1.12]` Códigos sin persona ──────────────────────────────────────────────────────

  sinPersona(): Observable<HrSinPersonaResponse> {
    return this.http.get<HrSinPersonaResponse>(`${this.base}/enrollments/unlinked`);
  }

  buscarPersonas(q: string): Observable<HrPersonaBuscadaDto[]> {
    return this.http.get<HrPersonaBuscadaDto[]>(`${this.base}/enrollments/people`, { params: new HttpParams().set('q', q) });
  }

  ligarCodigo(enrollmentId: string, b: HrLigarBody): Observable<HrLigarResultadoDto> {
    return this.http.post<HrLigarResultadoDto>(`${this.base}/enrollments/${encodeURIComponent(enrollmentId)}/link`, b);
  }

  altaDesdeReloj(enrollmentId: string, b: HrAltaPersonaBody): Observable<HrLigarResultadoDto> {
    return this.http.post<HrLigarResultadoDto>(`${this.base}/enrollments/${encodeURIComponent(enrollmentId)}/register`, b);
  }

  /** `[RH.7.1]` Corregir la ficha de una persona en una plaza (sección, promotora y, sin acceso, nombre). */
  editarFicha(b: HrFichaPlazaBody): Observable<HrFichaPlazaDto> {
    return this.http.put<HrFichaPlazaDto>(`${this.base}/enrollments/site-profile`, b);
  }

  /** `[RH.7.4]` Cruces de plaza del periodo (todas las plazas a la vez). */
  cruces(date_from: string, date_to: string): Observable<HrCrucesDto> {
    return this.http.get<HrCrucesDto>(`${this.base}/crossings`, { params: this.params({ date_from, date_to }) });
  }

  /** `[RH.7.2]` La papelera de la plaza: quién está de baja y si sigue checando. */
  bajas(site_code: string): Observable<HrBajaPlazaDto[]> {
    return this.http.get<HrBajaPlazaDto[]>(`${this.base}/enrollments/site-profiles/inactive`, { params: this.params({ site_code }) });
  }

  darDeBaja(b: HrBajaPlazaBody): Observable<HrBajaResultadoDto> {
    return this.http.post<HrBajaResultadoDto>(`${this.base}/enrollments/site-profile/deactivate`, b);
  }

  /** `[RH.14.6]` Quién lleva N días sin checar en la plaza (31 por omisión). */
  posiblesBajas(site_code: string, days?: number): Observable<HrPosiblesBajasResponse> {
    return this.http.get<HrPosiblesBajasResponse>(`${this.base}/enrollments/site-profiles/stale`, { params: this.params({ site_code, days }) });
  }

  /** `[RH.14.6]` Varias bajas con un motivo: las que fallan vuelven por código. */
  darDeBajaLote(b: HrBajaLoteBody): Observable<HrBajaLoteResultadoDto> {
    return this.http.post<HrBajaLoteResultadoDto>(`${this.base}/enrollments/site-profile/deactivate-batch`, b);
  }

  /** `[RH.14.1]` Archivar a la persona (sin acceso y sin plazas activas). */
  archivarPersona(b: HrArchivarPersonaBody): Observable<{ ok: true }> {
    return this.http.post<{ ok: true }>(`${this.base}/enrollments/person/archive`, b);
  }

  /** `[RH.14.3]` La ficha completa: relojes, ficha de la plaza y lo de la persona. */
  fichaPersona(site_code: string, person_code: string): Observable<HrFichaPersonaDto> {
    return this.http.get<HrFichaPersonaDto>(`${this.base}/enrollments/site-profile`, { params: this.params({ site_code, person_code }) });
  }

  /** `[RH.14.5]` Departamentos, puestos y sucursales para la ficha. */
  catalogosFicha(): Observable<HrCatalogosFichaDto> {
    return this.http.get<HrCatalogosFichaDto>(`${this.base}/enrollments/catalogs`);
  }

  /** `[RH.14.4]` Personas cuyo nombre es el apodo del reloj (de una plaza, o de todas). */
  nombresPorConfirmar(site_code?: string | null): Observable<HrNombresPorConfirmarResponse> {
    return this.http.get<HrNombresPorConfirmarResponse>(`${this.base}/enrollments/names-to-confirm`, { params: this.params({ site_code }) });
  }

  reactivar(b: HrBajaPlazaBody): Observable<{ ok: true }> {
    return this.http.post<{ ok: true }>(`${this.base}/enrollments/site-profile/reactivate`, b);
  }

  /** Sólo manda los parámetros con valor. */
  private params(q: object): HttpParams {
    let p = new HttpParams();
    for (const [k, v] of Object.entries(q)) if (v !== undefined && v !== null && v !== '') p = p.set(k, String(v));
    return p;
  }
}

/** El mensaje del servidor en palabras de RH, o uno de respaldo. */
/** `[RH.1.6b]` La lista de gente sin identificar del 409 de `POST /closures`, o `null` si el error es otro. */
export function sinIdentificarDe(e: unknown): HrSinIdentificarDto[] | null {
  if (!(e instanceof HttpErrorResponse) || e.status !== 409) return null;
  const l = (e.error as { sinIdentificar?: HrSinIdentificarDto[] } | null)?.sinIdentificar;
  return Array.isArray(l) && l.length ? l : null;
}

export function rhError(e: unknown, fallback: string): string {
  if (e instanceof HttpErrorResponse) {
    const m = (e.error as { message?: string | string[] } | null)?.message;
    if (Array.isArray(m)) return m.join(' · ');
    if (typeof m === 'string' && m) return m;
    if (e.status === 403) return 'Tu rol no tiene permiso para esta acción.';
    if (e.status === 0) return 'Sin conexión con el servidor.';
  }
  return fallback;
}

// ── Semana de nómina: de jueves a miércoles ─────────────────────────────────────────────────

/** 'yyyy-MM-dd' ± n días, a mediodía UTC (ningún huso corre el día). */
export function sumarDias(fecha: string, n: number): string {
  return new Date(Date.parse(`${fecha}T12:00:00Z`) + n * 86400000).toISOString().slice(0, 10);
}

/** El jueves que abre la semana de nómina de esa fecha (la misma regla que el servidor). */
export function juevesDeLaSemana(fecha: string): string {
  const d = new Date(`${fecha}T12:00:00Z`);
  return sumarDias(fecha, -((d.getUTCDay() - 4 + 7) % 7));
}

/** Hoy en México, 'yyyy-MM-dd'. */
export function hoyEnMexico(ahora: Date = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Mexico_City', year: 'numeric', month: '2-digit', day: '2-digit' }).format(ahora);
}

const DIAS = ['dom', 'lun', 'mar', 'mié', 'jue', 'vie', 'sáb'];
const MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];

/** «jue 1 oct». */
export function fechaCorta(fecha: string): string {
  const d = new Date(`${fecha}T12:00:00Z`);
  return `${DIAS[d.getUTCDay()]} ${d.getUTCDate()} ${MESES[d.getUTCMonth()]}`;
}

/** «jue 1 oct – mié 7 oct». */
export function etiquetaSemana(jueves: string): string {
  return `${fechaCorta(jueves)} – ${fechaCorta(sumarDias(jueves, 6))}`;
}

/**
 * `[RH.6.4]` La SEMANA FISCAL de nómina (Mega Talento `semana-fiscal.ts`): jueves a miércoles, el año trae SIEMPRE 52
 * semanas. Es el calendario propio de nómina, anclado en la semana 1 del ciclo 2026. Si RH mueve el inicio de un
 * ciclo, basta con cambiar el ancla.
 *
 * ⚠️ Corregido el 2026-11-11 (Mega Talento `c445974`, 10-nov): RH reportó que «la 47 es la 46». La regla del 29/09
 * («la del 24 de septiembre es la 41») se dijo de palabra y dejó todo UNA semana adelantado; sus PDF de la semana 33
 * (jue 06/08 – mié 12/08/26) cuadran con el ancla en el jueves 25-dic-2025: la del 5 al 11 de noviembre es la 46.
 * El inicio del ciclo 2027 (jueves 24-dic-2026) está sin confirmar con RH, igual que en Mega Talento.
 */
const ANCLA_SEMANA_1 = '2025-12-25';
const ANIO_DEL_ANCLA = 2026;
export const SEMANAS_POR_ANIO = 52;

export function semanaFiscal(fecha: string): { numero: number; anio: number } {
  const semanas = Math.round((Date.parse(`${juevesDeLaSemana(fecha)}T12:00:00Z`) - Date.parse(`${ANCLA_SEMANA_1}T12:00:00Z`)) / (7 * 86400000));
  const ciclo = Math.floor(semanas / SEMANAS_POR_ANIO);
  return { numero: semanas - ciclo * SEMANAS_POR_ANIO + 1, anio: ANIO_DEL_ANCLA + ciclo };
}

/** Minutos → «1 h 05 min» / «25 min» / «—». */
export function minutosTexto(min: number | null | undefined): string {
  if (min == null || !Number.isFinite(min) || min <= 0) return '—';
  const h = Math.floor(min / 60), m = Math.round(min % 60);
  return h ? `${h} h ${String(m).padStart(2, '0')} min` : `${m} min`;
}

// ── Etiquetas ────────────────────────────────────────────────────────────────────────────

export const ESTADO_DIA_LABEL: Record<HrEstadoDia, string> = {
  a_tiempo: 'A tiempo', absorbido: 'Tolerancia', retardo: 'Retardo', falta: 'Falta',
  descanso: 'Descanso', marca_faltante: 'Una sola marca', justificado: 'Justificado', sin_dato: 'Sin dato',
};

export const ESTADO_INCIDENCIA_LABEL: Record<HrEstadoIncidencia, string> = {
  capturada: 'Por calificar', calificada: 'Calificada', rechazada: 'Rechazada',
  cerrada: 'Cerrada en prenómina', auditada: 'Auditada', anulada: 'Anulada',
};

export const BANDERA_LABEL: Record<string, string> = {
  corrimiento_60: 'Corre la entrada 1 h o más', hd_frecuente: '3+ horarios distintos en 30 días',
  autocalificada: 'La calificó quien la capturó', sin_nota: 'Sin nota que la respalde', retroactiva: 'Capturada más de 7 días después',
};

export const SEMAFORO_LABEL: Record<HrSemaforoReloj, string> = {
  ok: 'Al día', atrasado: 'Atrasado', mudo: 'Sin señal', pendiente: 'En pausa',
};

/** «hace 3 min», «hace 2 h», «hace 4 d», o «nunca». */
export function haceCuanto(segundos: number | null | undefined): string {
  if (segundos == null) return 'nunca';
  if (segundos < 90) return 'hace un momento';
  if (segundos < 3600) return `hace ${Math.round(segundos / 60)} min`;
  if (segundos < 172800) return `hace ${Math.round(segundos / 3600)} h`;
  return `hace ${Math.round(segundos / 86400)} d`;
}
