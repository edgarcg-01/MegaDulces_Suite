import { Injectable, inject } from '@angular/core';
import { HttpClient, HttpParams } from '@angular/common/http';
import { Observable } from 'rxjs';
import { environment } from '../../../environments/environment';
import type {
  AlcanceDePersona,
  Coherencia,
  HistoriaDePuesto,
  PadronPagina,
  PersonaFila,
  PerfilDelCatalogo,
  PropuestaDePuesto,
  PuestoDetalle,
  PuestoFila,
  PuestoQueResponde,
  ResponsabilidadDePuesto,
  ResponsabilidadFila,
  ResponsabilidadesDePersona,
  RenombreDeUsuario,
  UsoDelUsuario,
  DuplicadosDelPadron,
  PorCompletarDelPadron,
  HuellaDeCuentas,
} from '@megadulces/contracts';

export type { RenombreDeUsuario, UsoDelUsuario };

/**
 * `[AU.2]` — El cliente de `/admin/*`.
 *
 * Los tipos vienen de `@megadulces/contracts`: un cambio de forma en el backend
 * es un error de compilación de este lado y no un `undefined` en pantalla.
 */

/** Lo que se puede pedir al listar el padrón. Todo opcional. */
export interface PadronQuery {
  search?: string;
  page?: number;
  pageSize?: number;
  department_code?: string;
  position_code?: string;
  kind?: string;
  activo?: boolean;
  zona?: string;
  /** `[AU.40]` Uno o varios estados separados por coma: «active,invited» = vigentes. */
  status?: string;
}

/** Ruta del catálogo para el selector de Personas. `[VK.8]` + su vendedor de Kepler, si está ligada. */
export interface RutaCatalogo {
  id: string;
  name: string;
  tiendas: number;
  zone_id: string | null;
  zone_name: string | null;
  erp_source_branch: string | null;
  erp_vendor_code: string | null;
  erp_vendor_name: string | null;
}

export interface OpcionCatalogo {
  code: string;
  name: string;
  orden?: number;
  scope_axis?: string | null;
  department_code?: string | null;
  default_role?: string | null;
}

/** Las tres capas de `GET /users/:id/permissions`. */
export interface PermisosDePersona {
  del_puesto: string[];
  overrides: Array<{ permission_key: string; allow: boolean; nota: string | null }>;
  efectivos: string[];
  de_mas: string[];
  de_menos: string[];
  platform_admin: boolean;
}

/**
 * `[AU.33]` Lo que devuelve `GET /users/permissions/usage`.
 *
 * `platform_admins` va APARTE y no repartido en `uso`: superadmin/admin tienen todo por god-mode
 * y su fila de permisos no lo declara, así que sumarlos a cada clave inflaría los 223 números por
 * igual. La pantalla los declara como lo que son.
 */
export interface UsoDePermisosResponse {
  uso: Record<string, { roles: number; personas: number }>;
  platform_admins: number;
  medido_en: string;
}

export interface EventoDePersona {
  id: string;
  event: string;
  detalle: Record<string, unknown> | null;
  actor_username: string | null;
  created_at: string;
}

@Injectable({ providedIn: 'root' })
export class AdminService {
  private http = inject(HttpClient);
  private users = `${environment.apiUrl}/users`;
  private org = `${environment.apiUrl}/org`;

  // ── El padrón ────────────────────────────────────────────────────────────

  /**
   * ⚠️ La búsqueda y el filtrado van al SERVIDOR. La del navegador no tolera
   * acentos ni typos: `applySmartSearch` resuelve las dos cosas y además busca
   * por nombre de puesto, de departamento y **de sucursal** — medido, buscar
   * «padre hidalgo» antes devolvía 3 kioscos y ahora devuelve las 13 personas.
   */
  padron(q: PadronQuery = {}): Observable<PadronPagina<PersonaFila>> {
    let p = new HttpParams();
    if (q.search) p = p.set('search', q.search);
    if (q.page) p = p.set('page', String(q.page));
    if (q.pageSize) p = p.set('page_size', String(q.pageSize));
    if (q.department_code) p = p.set('department_code', q.department_code);
    if (q.position_code) p = p.set('position_code', q.position_code);
    if (q.kind) p = p.set('kind', q.kind);
    if (q.zona) p = p.set('zona', q.zona);
    if (q.activo !== undefined) p = p.set('activo', String(q.activo));
    if (q.status) p = p.set('status', q.status);
    return this.http.get<PadronPagina<PersonaFila>>(this.users, { params: p });
  }

  /** `[AU.42]` La misma persona con 2+ cuentas vigentes, con sus relojes (pide USUARIOS_GESTIONAR). */
  duplicados(): Observable<DuplicadosDelPadron> {
    return this.http.get<DuplicadosDelPadron>(`${this.users}/padron/duplicados`);
  }

  /** `[AU.46]` Lo que las sucursales pre-registraron y sigue sin rol ni usuario (pide USUARIOS_GESTIONAR). */
  porCompletar(): Observable<PorCompletarDelPadron> {
    return this.http.get<PorCompletarDelPadron>(`${this.users}/padron/por-completar`);
  }

  /** `[AU.42]` La huella de 1 a 6 cuentas (bajo demanda: recorre ~67 tablas). */
  huella(ids: string[]): Observable<HuellaDeCuentas> {
    return this.http.get<HuellaDeCuentas>(`${this.users}/padron/huella`, { params: new HttpParams().set('ids', ids.join(',')) });
  }

  /** `[AU.42]` Suspender una cuenta (vuelve; no es baja). Mismo `PUT` que la ficha. */
  suspender(id: string): Observable<PersonaFila> {
    return this.http.put<PersonaFila>(`${this.users}/${id}`, { status: 'suspended' });
  }

  persona(id: string): Observable<PersonaFila> {
    return this.http.get<PersonaFila>(`${this.users}/${id}`);
  }

  crearPersona(body: Record<string, unknown>): Observable<PersonaFila> {
    return this.http.post<PersonaFila>(this.users, body);
  }

  editarPersona(id: string, body: Record<string, unknown>): Observable<PersonaFila> {
    return this.http.put<PersonaFila>(`${this.users}/${id}`, body);
  }

  bajaPersona(id: string): Observable<unknown> {
    return this.http.delete(`${this.users}/${id}`);
  }

  // ── Catálogos que el alta necesita ───────────────────────────────────────

  departamentos(): Observable<OpcionCatalogo[]> {
    return this.http.get<OpcionCatalogo[]>(`${this.users}/departments`);
  }

  puestosSimples(): Observable<OpcionCatalogo[]> {
    return this.http.get<OpcionCatalogo[]>(`${this.users}/positions`);
  }

  sucursales(): Observable<Array<{ code: string; name: string; zone_id: string | null; zone_name: string | null }>> {
    return this.http.get<Array<{ code: string; name: string; zone_id: string | null; zone_name: string | null }>>(
      `${this.users}/branches`,
    );
  }

  rutas(): Observable<Array<RutaCatalogo>> {
    return this.http.get<Array<RutaCatalogo>>(
      `${this.users}/routes`,
    );
  }

  /**
   * `[ZN.6]` `kind` distingue una zona de verdad de las otras 8 filas que viven en la misma tabla
   * sin serlo (4 sucursales, 2 canales, OFICINAS, y una sin clasificar). Sin él, el selector las
   * ofrecía todas por igual.
   */
  zonas(): Observable<Array<{ id: string; value: string; orden: number; kind: string | null; kind_motivo: string | null }>> {
    return this.http.get<Array<{ id: string; value: string; orden: number; kind: string | null; kind_motivo: string | null }>>(
      `${this.users}/zones`,
    );
  }

  /**
   * ⚠️ NO usa `GET /users/supervisors`: ése filtra `role_name LIKE '%supervisor%'`
   * y ofrece 4 personas cuando los jefes del organigrama son 15. Éste sale de
   * quién ocupa un puesto del que cuelga otro.
   */
  jefes(): Observable<
    Array<{ id: string; username: string; nombre: string | null; position_code: string | null; position_name: string | null; puestos_a_cargo: number }>
  > {
    return this.http.get<
      Array<{ id: string; username: string; nombre: string | null; position_code: string | null; position_name: string | null; puestos_a_cargo: number }>
    >(`${this.org}/managers`);
  }

  /**
   * El catálogo de perfiles. `GET /users/roles` no exige permiso: lo consumen varios selects.
   *
   * `[AU.13]` Desde ahora cada fila trae además **qué abre** (`permisos`), **de qué parte de la
   * organización es** (`departamentos`) y **quién lo tiene hoy** (`personas`) — todo derivado.
   * El tipo vive en `@megadulces/contracts`: es la forma que el backend promete, no una copia.
   */
  roles(): Observable<PerfilDelCatalogo[]> {
    return this.http.get<PerfilDelCatalogo[]>(`${this.users}/roles`);
  }

  /**
   * ⭐ **Lo que el puesto propone.** Rol, complementos, jefe (con quién lo ocupa)
   * y de qué responde. La pantalla vieja no lo llamaba nunca.
   */
  propuesta(positionCode: string): Observable<PropuestaDePuesto> {
    return this.http.get<PropuestaDePuesto>(
      `${this.users}/positions/${encodeURIComponent(positionCode)}/propuesta`,
    );
  }

  // ── Acceso de una persona ────────────────────────────────────────────────

  rolesDe(id: string): Observable<{ user_id: string; username: string; perfil_base: string | null; roles: Array<{ role_name: string; is_primary: boolean; permisos: number }> }> {
    return this.http.get<{ user_id: string; username: string; perfil_base: string | null; roles: Array<{ role_name: string; is_primary: boolean; permisos: number }> }>(
      `${this.users}/${id}/roles`,
    );
  }

  setRoles(id: string, roles: string[]): Observable<unknown> {
    return this.http.put(`${this.users}/${id}/roles`, { roles });
  }

  permisosDe(id: string): Observable<PermisosDePersona> {
    return this.http.get<PermisosDePersona>(`${this.users}/${id}/permissions`);
  }

  /**
   * `[AU.33]` Cuánta gente abre hoy cada permiso. Lo pinta el panel de vista previa al lado de la
   * pantalla que se está concediendo. Si falla, el panel declara «no medido» — nunca dibuja 0.
   */
  usoDePermisos(): Observable<UsoDePermisosResponse> {
    return this.http.get<UsoDePermisosResponse>(`${this.users}/permissions/usage`);
  }

  setPermisos(
    id: string,
    overrides: Array<{ permission_key: string; allow: boolean; nota?: string }>,
  ): Observable<unknown> {
    return this.http.put(`${this.users}/${id}/permissions`, { overrides });
  }

  /**
   * `[ID.38]` — Cierra todas las sesiones vivas de la cuenta, sin apagarla.
   *
   * Es lo que faltaba para poder matar un token filtrado de una etiquetera o un
   * kiosco sin desactivar la cuenta, que apagaría la pantalla. Exige
   * `USUARIOS_PASSWORDS`, la misma llave que resetear la contraseña.
   */
  cerrarSesiones(
    id: string,
    motivo?: string | null,
  ): Observable<{ username: string; sessions_revoked_at: string | null; last_login_at: string | null }> {
    return this.http.post<{
      username: string;
      sessions_revoked_at: string | null;
      last_login_at: string | null;
    }>(`${this.users}/${id}/revoke-sessions`, { motivo: motivo ?? null });
  }

  /**
   * `[AU.34]` — Cambia el username. El servidor lo rechaza (409, `code: 'usuario_con_historia'`,
   * con `encontrados`) si algo lo usa como llave; si pasa, cierra sus sesiones y lo asienta.
   * Exige `USUARIOS_PASSWORDS`, como cerrar sesiones.
   */
  renombrarPersona(id: string, username: string, motivo: string): Observable<RenombreDeUsuario> {
    return this.http.post<RenombreDeUsuario>(`${this.users}/${id}/rename`, { username, motivo });
  }

  alcanceDe(id: string): Observable<AlcanceDePersona> {
    return this.http.get<AlcanceDePersona>(`${this.users}/${id}/scope`);
  }

  /** `mode: null` BORRA el override y la persona vuelve al default de su rol — que
   *  no es lo mismo que `mode: 'none'`, que es «explícitamente no ve nada». */
  setAlcance(
    id: string,
    dimension: string,
    /**
     * `[ZN.8]` `area` = el proyecto donde aplica. Omitirlo toca la regla GENERAL (`'*'`), que es
     * lo de siempre. Con `mode: null` + `area`, se retira sólo esa excepción y la persona vuelve
     * a lo que diga su regla general — que no es lo mismo que volver al rol.
     */
    body: { mode: string | null; values?: string[]; mode_write?: string | null; nota?: string; area?: string },
  ): Observable<unknown> {
    return this.http.put(`${this.users}/${id}/scope/${dimension}`, body);
  }

  /** La bitácora. 106 eventos de puesto y 72 de alcance que nunca se vieron. */
  eventosDe(id: string, limit = 50): Observable<EventoDePersona[]> {
    return this.http.get<EventoDePersona[]>(`${this.users}/${id}/events`, {
      params: new HttpParams().set('limit', String(limit)),
    });
  }

  // ── La organización (`/org`) ─────────────────────────────────────────────

  puestos(): Observable<PuestoFila[]> {
    return this.http.get<PuestoFila[]>(`${this.org}/positions`);
  }

  puesto(code: string): Observable<PuestoDetalle> {
    return this.http.get<PuestoDetalle>(`${this.org}/positions/${encodeURIComponent(code)}`);
  }

  crearPuesto(body: Record<string, unknown>): Observable<PuestoFila> {
    return this.http.post<PuestoFila>(`${this.org}/positions`, body);
  }

  editarPuesto(code: string, body: Record<string, unknown>): Observable<PuestoFila> {
    return this.http.put<PuestoFila>(`${this.org}/positions/${encodeURIComponent(code)}`, body);
  }

  bajaPuesto(code: string): Observable<unknown> {
    return this.http.delete(`${this.org}/positions/${encodeURIComponent(code)}`);
  }

  /** La arista de mando. Un ciclo vuelve como 400 nombrando los dos puestos. */
  setJefeDePuesto(code: string, jefe: string | null): Observable<unknown> {
    return this.http.put(`${this.org}/positions/${encodeURIComponent(code)}/reports-to`, {
      reports_to_position_code: jefe,
    });
  }

  responsabilidades(): Observable<ResponsabilidadFila[]> {
    return this.http.get<ResponsabilidadFila[]>(`${this.org}/responsibilities`);
  }

  /** El inverso. Antes la pantalla lo armaba con un GET por puesto: once por drawer. */
  puestosQueResponden(key: string): Observable<PuestoQueResponde[]> {
    return this.http.get<PuestoQueResponde[]>(
      `${this.org}/responsibilities/${encodeURIComponent(key)}/positions`,
    );
  }

  responsabilidadesDePuesto(code: string): Observable<ResponsabilidadDePuesto[]> {
    return this.http.get<ResponsabilidadDePuesto[]>(
      `${this.org}/positions/${encodeURIComponent(code)}/responsibilities`,
    );
  }

  asignarAPuesto(code: string, key: string, esPrincipal: boolean): Observable<ResponsabilidadDePuesto[]> {
    return this.http.post<ResponsabilidadDePuesto[]>(
      `${this.org}/positions/${encodeURIComponent(code)}/responsibilities`,
      { responsibility_key: key, es_principal: esPrincipal },
    );
  }

  quitarDePuesto(code: string, key: string): Observable<ResponsabilidadDePuesto[]> {
    return this.http.delete<ResponsabilidadDePuesto[]>(
      `${this.org}/positions/${encodeURIComponent(code)}/responsibilities/${encodeURIComponent(key)}`,
    );
  }

  responsabilidadesDePersona(id: string): Observable<ResponsabilidadesDePersona> {
    return this.http.get<ResponsabilidadesDePersona>(`${this.org}/users/${id}/responsibilities`);
  }

  /** ⚠️ `nota` es obligatoria: la rechaza el DTO y además el CHECK de la base. */
  asignarAPersona(
    id: string,
    body: { responsibility_key: string; accion?: string; nota: string; valid_from?: string; valid_to?: string | null },
  ): Observable<ResponsabilidadesDePersona> {
    return this.http.post<ResponsabilidadesDePersona>(`${this.org}/users/${id}/responsibilities`, body);
  }

  quitarDePersona(id: string, rowId: string): Observable<ResponsabilidadesDePersona> {
    return this.http.delete<ResponsabilidadesDePersona>(
      `${this.org}/users/${id}/responsibilities/${rowId}`,
    );
  }

  historiaDePuesto(id: string): Observable<HistoriaDePuesto> {
    return this.http.get<HistoriaDePuesto>(`${this.org}/users/${id}/position-history`);
  }

  coherencia(): Observable<Coherencia> {
    return this.http.get<Coherencia>(`${this.org}/coherencia`);
  }
}
