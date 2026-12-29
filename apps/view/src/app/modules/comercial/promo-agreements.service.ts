import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable } from 'rxjs';
import { environment } from '../../../environments/environment';
import type { CodigosLibres } from './mkt-codigos-libres';
import type { LigaCambiada, LigaDelAcuerdoAlPlan } from '@megadulces/contracts';

/**
 * `[MKT.1]` — Acuerdos con proveedor (formato MKTN001) · `[MKT.40]`–`[MKT.42]` su ciclo.
 *
 * Servicio **propio** y no un bloque más en `comercial.service.ts` (que ya pasa de 1,600 líneas):
 * es un dominio con su propio permiso, su propio expediente y su propia regla de dinero.
 *
 * ⚠️ **`monto` es opcional a propósito.** El servidor **omite la clave** cuando el usuario no
 * tiene `MKT_AGREEMENTS_GESTIONAR`; la deja en `null` cuando sí puede verla y no se pactó monto.
 * No son lo mismo y la pantalla los dibuja distinto — «—» contra «sin monto pactado». Si el tipo
 * fuera `monto: number | null` a secas, el primer caso se leería como el segundo y la pantalla
 * afirmaría que no se negoció dinero cuando en realidad no le toca verlo (ADR-056).
 *
 * Los tipos espejan los del servidor (`libs/commercial/.../promo-agreements.mapper.ts` y
 * `.service.ts`); las reglas del ciclo NO se repiten aquí: la pantalla manda y el servidor decide
 * (409 con su motivo). Lo único que la pantalla deriva es qué botón ofrecer.
 */

export type AgreementStatus = 'borrador' | 'autorizado' | 'vigente' | 'cerrado' | 'no_cumplio' | 'cancelado';
export type ApoyoTipo = 'sell_out' | 'sell_in' | 'exhibicion' | 'promocional' | 'otro';
export type FileKind = 'negociacion' | 'evidencia' | 'formato_pdf' | 'nota_credito' | 'cumplimiento';
export type CanalVenta = 'mostrador' | 'preventa' | 'ruta' | 'mayoreo';
export type PresupuestoTipo = 'topado' | 'abierto' | 'por_volumen';
export type RecursoTipo =
  | 'cedis_nota_credito'
  | 'proveedor_sin_cargo'
  | 'proveedor_promocionales'
  | 'presupuesto_a_favor'
  | 'otros';
/** `[MKT.35]` La etapa la DERIVA el servidor de la vigencia (`etapaDe`); no se guarda. */
export type Etapa =
  | 'borrador'
  | 'por_iniciar'
  | 'activa'
  | 'esperando_proveedor'
  | 'cerrada'
  | 'no_cumplio'
  | 'cancelada';

/** Fila del tablero. */
export interface AcuerdoResumen {
  id: string;
  folio: string | null;
  proveedor: string;
  apoyo: ApoyoTipo;
  mecanica: string;
  status: AgreementStatus;
  vigencia_desde: string | null;
  vigencia_hasta: string | null;
  vigencia_hasta_texto: string | null;
  /** Ausente = no te toca verlo · `null` = te toca y no se pactó monto. */
  monto?: number | null;
  canales_total: number;
  canales_con_evidencia: number;
  evidencia_total: number;
  etapa?: Etapa;
  dias_esperando?: number | null;
  /**
   * `[PAM.1.5]` Día (de México) en que se cerró; `null` si sigue abierto. Para un «hasta agotar» es su fin: la Suite
   * lo tiene activo hasta que se cierra. Ausente = un servidor anterior.
   */
  closed_on?: string | null;
  /** `[PAM.1.1]` De dónde nace, activación, mueve y medios. `null` = sin clasificar; ausente = un servidor anterior. */
  clasificacion?: ClasificacionAcuerdo | null;
}

/** `[PAM.1.1]` R1.2 — de dónde nace un acuerdo. */
export type Origen = 'plan_proveedor' | 'campana' | 'oportunidad';
/** `[PAM.1.1]` Qué mueve: al canal, al consumidor, en el piso de venta, o las dos vías. */
export type Mueve = 'push' | 'pull' | 'piso' | 'push_y_pull';

/** `[PAM.1.1]` La clasificación tal como la devuelve el servidor (lista y expediente). */
export interface ClasificacionAcuerdo {
  origin: Origen;
  campaign: { id: string; name: string | null; start_date: string | null; end_date: string | null; status: string | null } | null;
  opportunity_reason: { id: string; label: string | null } | null;
  opportunity_note: string | null;
  activity: { id: string; label: string | null };
  moves: Mueve;
  media: { id: string; label: string }[];
  media_none: boolean;
  classified_by_username: string | null;
  classified_at: string | null;
}

/** `[PAM.1.1]` Lo que manda la pantalla: en el alta, al corregir un borrador y en «Clasificar». */
export interface ClasificacionDto {
  origin: Origen | null;
  campaign_id: string | null;
  opportunity_reason_id: string | null;
  opportunity_note: string | null;
  activity_id: string | null;
  moves: Mueve | null;
  media_ids: string[];
  media_none: boolean;
}

/** `[PAM.1.1]` Una campaña de Presupuesto, tal como la publica para Mercadotecnia (sin el presupuesto). */
export interface CampanaOpcion {
  id: string;
  name: string;
  campaign_type: string;
  start_date: string | null;
  end_date: string | null;
  status: string;
}

/** `[PAM.1.1]` Las listas del alta: sólo las activas. */
export interface CatalogosMkt {
  activities: { id: string; code: string; label: string; moves_default: Mueve | null }[];
  media: { id: string; code: string; label: string }[];
  opportunity_reasons: { id: string; code: string; label: string }[];
  campaigns: CampanaOpcion[];
}

/** Un expediente de plaza dentro del acuerdo. */
export interface CanalExpediente {
  id: string;
  canal: CanalVenta;
  /** `null` = el canal entero, sin sucursal (p. ej. toda la ruta vecinal). */
  warehouse_code: string | null;
  warehouse_name: string | null;
  cajas_texto: string | null;
  cajas_lp: number | null;
  cajas_can: number | null;
  cajas_mor: number | null;
  con_cargo: boolean | null;
  evidence_required: number;
  evidence_count: number;
  evidence_last_at: string | null;
  completo: boolean;
}

export interface ArchivoExpediente {
  id: string;
  channel_id: string | null;
  kind: FileKind;
  file_name: string;
  /** Enlace tecleado (`[MKT.1]`). `null` cuando se SUBIÓ: se abre con `urlArchivo`. */
  file_url: string | null;
  /** `[MKT.38]` true = está en el almacén; la URL se pide firmada al abrirlo. */
  subido?: boolean;
  mime_type: string | null;
  size_bytes: number | null;
  nota: string | null;
  uploaded_by_username: string | null;
  uploaded_at: string;
}

export interface CodigoDelAcuerdo {
  id?: string;
  position: number;
  code: string;
  descripcion: string | null;
  vigencia_desde?: string | null;
  vigencia_hasta?: string | null;
}

/** Un código igual, de OTRA promoción, en fechas que se pisan (el 409 `cruce` los trae). */
export interface CruceDeCodigo {
  agreement_id: string;
  folio: string | null;
  code: string;
  vigencia_desde: string;
  vigencia_hasta: string | null;
}

/**
 * El expediente completo. ⚠️ La carátula viene **plana** (así la arma el servidor desde
 * `[MKT.1]`): la pantalla vieja la leía como `d.cabecera[...]`, que no existe, y abrir una fila
 * tronaba. Las claves de dinero pueden no venir (sin `MKT_AGREEMENTS_GESTIONAR`).
 */
export interface AcuerdoDetalle {
  id: string;
  folio: string | null;
  empresa: string | null;
  proveedor: string;
  supplier_id: string | null;
  apoyo: ApoyoTipo;
  agente_ventas: string | null;
  fecha_negociacion: string | null;
  /** El «PERIODO» del formato MKTN001, tal como se escribió. */
  periodo?: number | null;
  distribucion_producto?: string | null;
  distribucion_codigo?: string | null;
  distribucion_cargo?: 'con_cargo' | 'sin_cargo' | null;
  vigencia_desde: string | null;
  vigencia_hasta: string | null;
  vigencia_hasta_texto: string | null;
  oferta_negociada: string | null;
  mecanica: string;
  recurso: RecursoTipo;
  recurso_otros: string | null;
  status: AgreementStatus;
  authorized_by_username: string | null;
  authorized_at: string | null;
  created_by_username: string | null;
  created_at: string | null;
  closed_at: string | null;
  closed_by_username: string | null;
  cierre_motivo: string | null;
  cierre_nota: string | null;
  monto?: number | string | null;
  presupuesto_tipo?: PresupuestoTipo | null;
  presupuesto_detalle?: string | null;
  presupuesto_fecha?: string | null;
  conceptos?: string | null;
  etapa: Etapa;
  dias_esperando: number | null;
  codigos: CodigoDelAcuerdo[];
  canales: CanalExpediente[];
  archivos: ArchivoExpediente[];
  /** `[PAM.1.1]` `null` = sin clasificar (lo de antes del 4 de enero); ausente = un servidor anterior. */
  clasificacion?: ClasificacionAcuerdo | null;
  /**
   * `[PAM.1.7]` «A cuenta de su plan»: el renglón al que va; `null` si no va a ninguno. Sólo viaja a quien gestiona
   * Acuerdos: ausente para quien sólo ve.
   */
  liga_plan?: LigaDelAcuerdoAlPlan | null;
}

export interface ResumenAcuerdos {
  activos: number;
  expedientes_completos: number;
  expedientes_total: number;
  canales_sin_evidencia: number;
  /** Ausente si no puede ver dinero · `null` si ninguno de los activos tiene monto pactado. */
  monto_comprometido?: number | null;
}

/**
 * Un canal tal como lo manda el paso «Canales» de la alta, con su renglón de la «Distribución de
 * cajas» del formato MKTN001: cajas o piezas en texto para una sucursal o la Ruta vecinal, y el
 * desglose LP / CAN / MOR para Mayoreo y Ruta diaria.
 */
export interface CanalDto {
  canal: CanalVenta;
  warehouse_code?: string | null;
  cajas_texto?: string | null;
  cajas_lp?: number | null;
  cajas_can?: number | null;
  cajas_mor?: number | null;
  /** «Con cargo» (true) / «Sin cargo» (false) de ese renglón; null = no se anotó. */
  con_cargo?: boolean | null;
}

/** El cuerpo de la alta y de «corregir borrador» (mismo contrato que `CrearAcuerdoDto`). */
export interface AltaDto {
  empresa: string;
  proveedor: string;
  supplier_id?: string | null;
  apoyo?: ApoyoTipo;
  agente_ventas?: string | null;
  fecha_negociacion: string;
  vigencia_desde: string;
  vigencia_hasta?: string | null;
  vigencia_hasta_texto?: string | null;
  oferta_negociada?: string | null;
  mecanica: string;
  periodo?: number | null;
  presupuesto_tipo?: PresupuestoTipo;
  presupuesto_detalle?: string | null;
  presupuesto_fecha?: string | null;
  recurso: RecursoTipo;
  recurso_otros?: string | null;
  conceptos?: string | null;
  monto?: number | null;
  distribucion_producto?: string | null;
  distribucion_codigo?: string | null;
  distribucion_cargo?: 'con_cargo' | 'sin_cargo' | null;
  canales?: CanalDto[];
  /** `[PAM.1.1]` R1.2: la clasificación es obligatoria al dar de alta y al corregir un borrador. */
  origin?: Origen | null;
  campaign_id?: string | null;
  opportunity_reason_id?: string | null;
  opportunity_note?: string | null;
  activity_id?: string | null;
  moves?: Mueve | null;
  media_ids?: string[];
  media_none?: boolean;
  /**
   * `[PAM.1.7]` R1.3: el renglón del plan del proveedor. Obligatorio si nace del plan y su plan está comprometido (D44);
   * `null` lo quita. En la corrección del borrador, si cambia uno que ya tenía, va con su motivo.
   */
  supplier_plan_line_id?: string | null;
  plan_link_reason?: string | null;
}

export interface ProveedorOpcion {
  id: string;
  code: string | null;
  name: string;
}

/**
 * `[MKT.55]` Qué es un código de Kepler y qué ha sido (Kepler reutiliza los códigos). Espejo de
 * `promo-agreements.codigo-kepler.ts` del servidor: la regla vive allá; aquí sólo se muestra.
 */
export interface CodigoKepler {
  code: string;
  existe: boolean;
  nombre_hoy: string | null;
  es_promocion: boolean;
  historial: Array<{ nombre: string; primera: string; ultima: string; tickets: number; plazas: string[]; actual: boolean }>;
  ultima_venta: string | null;
  dias_sin_venta: number | null;
  avisos: Array<{ tipo: 'no_existe' | 'no_es_promocion' | 'reutilizado' | 'nunca_vendido' | 'sin_venta_reciente'; texto: string }>;
  historia_desde: string;
  consultado_at: string;
}

@Injectable({ providedIn: 'root' })
export class PromoAgreementsService {
  private readonly http = inject(HttpClient);
  private readonly base = `${environment.apiUrl}/commercial/promo-agreements`;

  // ── Tablero ───────────────────────────────────────────────────────────────
  listar(status?: AgreementStatus): Observable<AcuerdoResumen[]> {
    const q = status ? `?status=${encodeURIComponent(status)}` : '';
    return this.http.get<AcuerdoResumen[]>(`${this.base}${q}`);
  }

  resumen(): Observable<ResumenAcuerdos> {
    return this.http.get<ResumenAcuerdos>(`${this.base}/resumen`);
  }

  /** Expediente completo. La plaza recibe sólo su canal (lo recorta el servidor). */
  obtener(id: string): Observable<AcuerdoDetalle> {
    return this.http.get<AcuerdoDetalle>(`${this.base}/${encodeURIComponent(id)}`);
  }

  // ── Plaza ─────────────────────────────────────────────────────────────────
  /**
   * Lo que corre en UNA sucursal. La sucursal viaja explícita porque el alcance la valida:
   * pedir otra da 403 desde el servidor, no desde un filtro de la pantalla.
   */
  porSucursal(code: string): Observable<{ acuerdo: AcuerdoResumen; canal: CanalExpediente }[]> {
    return this.http.get<{ acuerdo: AcuerdoResumen; canal: CanalExpediente }[]>(
      `${this.base}/sucursal/${encodeURIComponent(code)}`,
    );
  }

  subirEvidencia(
    channelId: string,
    dto: { file_name: string; file_url: string; mime_type?: string; size_bytes?: number; nota?: string },
  ) {
    return this.http.post<ArchivoExpediente>(`${this.base}/canales/${channelId}/evidencia`, dto);
  }

  quitarEvidencia(fileId: string) {
    return this.http.delete<{ ok: boolean }>(`${this.base}/evidencia/${fileId}`);
  }

  // ── Alta y ciclo (Mercadotecnia) ──────────────────────────────────────────
  /** `[MKT.41]` Proveedores del catálogo (máx. 20; vacío con menos de 2 letras). */
  buscarProveedores(search: string): Observable<ProveedorOpcion[]> {
    return this.http.get<ProveedorOpcion[]>(`${this.base}/proveedores`, { params: { search } });
  }

  /** `[PAM.1.1]` Las listas del alta (activaciones, medios, motivos) y las campañas de Presupuesto. */
  catalogos(): Observable<CatalogosMkt> {
    return this.http.get<CatalogosMkt>(`${this.base}/catalogos`);
  }

  /** `[PAM.1.1]` Clasificar un acuerdo de antes de R1.2 (una sola vez). */
  clasificar(id: string, dto: ClasificacionDto & { supplier_plan_line_id?: string | null }) {
    return this.http.post<{ id: string; clasificacion: ClasificacionAcuerdo | null }>(`${this.base}/${id}/clasificar`, dto);
  }

  /** `[PAM.1.7]` «Ligar al plan» un acuerdo del plan que quedó sin renglón. Repetir la misma liga no escribe. */
  ligarAlPlan(id: string, lineId: string): Observable<LigaCambiada> {
    return this.http.post<LigaCambiada>(`${this.base}/${id}/plan-line`, { supplier_plan_line_id: lineId });
  }

  /** `[PAM.1.7]` «Corregir la liga»: la jefatura cambia el renglón, con motivo (queda quién, cuándo y por qué). */
  corregirLiga(id: string, lineId: string, reason: string): Observable<LigaCambiada> {
    return this.http.post<LigaCambiada>(`${this.base}/${id}/plan-line/correct`, { supplier_plan_line_id: lineId, reason });
  }

  crear(dto: AltaDto) {
    return this.http.post<{ id: string; folio: string | null }>(this.base, dto);
  }

  editarBorrador(id: string, dto: AltaDto) {
    return this.http.patch<{ id: string }>(`${this.base}/${id}`, dto);
  }

  descartarBorrador(id: string) {
    return this.http.delete<{ ok: true }>(`${this.base}/${id}`);
  }

  fijarCanales(id: string, canales: CanalDto[]) {
    return this.http.patch<{ ok: boolean; canales: number }>(`${this.base}/${id}/canales`, { canales });
  }

  /** 409 `sin_aprobacion` / `sin_canales` con la frase que ve la persona. */
  autorizar(id: string) {
    return this.http.post<{ folio: string }>(`${this.base}/${id}/autorizar`, {});
  }

  /** 409 `sin_cumplimiento` si no hay prueba de que el proveedor cumplió. */
  cerrar(id: string) {
    return this.http.post<{ status: AgreementStatus }>(`${this.base}/${id}/cerrar`, {});
  }

  /** D13 (propuesta, sólo en local): ya empezó y el proveedor no cumplió. Motivo obligatorio. */
  noCumplio(id: string, motivo: string, nota?: string | null) {
    return this.http.post<{ status: AgreementStatus }>(`${this.base}/${id}/no-cumplio`, { motivo, nota: nota || null });
  }

  /** Todavía no empieza y se cae. Motivo obligatorio. */
  cancelar(id: string, motivo: string, nota?: string | null) {
    return this.http.post<{ status: AgreementStatus }>(`${this.base}/${id}/cancelar`, { motivo, nota: nota || null });
  }

  /** `[MKT.55]` Qué es un código en Kepler hoy y con qué nombres se ha vendido (sólo avisa, no bloquea). */
  codigoKepler(code: string) {
    return this.http.get<CodigoKepler>(`${this.base}/codigo-kepler/${encodeURIComponent(code)}`);
  }

  /**
   * `[MKT.68]` Los códigos de promoción de Kepler, libres u ocupados para estas fechas. Vive en el endpoint del
   * Ranking (ahí están el universo de códigos, la venta de la línea y la de las camionetas, en caché).
   */
  codigosLibres(p: { desde: string | null; hasta: string | null; excluir: string }): Observable<CodigosLibres> {
    const q = new URLSearchParams();
    if (p.desde) q.set('desde', p.desde);
    if (p.hasta) q.set('hasta', p.hasta);
    q.set('excluir', p.excluir);
    return this.http.get<CodigosLibres>(`${environment.apiUrl}/commercial/mkt-ranking/codigos-kepler?${q.toString()}`);
  }

  /** 409 `cruce` (con `cruces`) si el código está en otra promoción en fechas que se pisan. */
  agregarCodigo(id: string, dto: { code: string; vigencia_desde?: string | null; vigencia_hasta?: string | null; aceptar_cruce?: boolean }) {
    return this.http.post<CodigoDelAcuerdo & { cruces: CruceDeCodigo[] }>(`${this.base}/${id}/codigos`, dto);
  }

  /** `[MKT.38]` UN archivo por envío (multipart: `file` + `kind`), 15 MB. */
  subirArchivo(id: string, file: File, kind: Exclude<FileKind, 'evidencia'>, nota?: string) {
    const fd = new FormData();
    fd.append('file', file, file.name);
    fd.append('kind', kind);
    if (nota) fd.append('nota', nota);
    return this.http.post<ArchivoExpediente>(`${this.base}/${id}/archivos`, fd);
  }

  /** URL firmada (10 min) para ver un archivo subido. */
  urlArchivo(fileId: string) {
    return this.http.get<{ url: string; expira_en_s: number | null }>(`${this.base}/archivos/${fileId}/url`);
  }

  /** `[MKT.1]` Se conserva por compatibilidad; el ciclo nuevo usa `cerrar`/`cancelar`/`noCumplio`. */
  cambiarEstado(id: string, status: AgreementStatus) {
    return this.http.patch<{ ok: boolean }>(`${this.base}/${id}/estado`, { status });
  }
}
