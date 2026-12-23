/**
 * `[MKT.1]` — El recorte del dinero y la forma de salida, como funciones PURAS.
 *
 * ── Por qué viven fuera del servicio ─────────────────────────────────────────────────────────
 * Esto es la regla que decide si el **monto negociado con el proveedor** sale del servidor o no.
 * Si vive como método privado, la única forma de probarla es a través de una consulta a Postgres
 * — y entonces el test que vigila la fuga de datos depende de que la base esté levantada, o sea
 * que en la práctica no corre. Acá es TypeScript puro: se prueba directo y siempre.
 *
 * ── La distinción que sostiene todo ──────────────────────────────────────────────────────────
 *   · la clave **ausente** (`undefined`)  → «no te toca verlo»
 *   · la clave **en `null`**              → «te toca verlo, y no se pactó monto»
 *
 * No son lo mismo y por eso no se colapsan a 0. Un `monto: 0` se lee como «no cuesta nada», que
 * es la conclusión contraria a la verdadera (ADR-056).
 */

/**
 * `vigente` es el estado viejo de `[MKT.1]` (se movía con un botón); desde `[MKT.35]` la etapa
 * se DERIVA de la vigencia (`etapaDe`, promo-agreements.ciclo.ts) y ya no se escribe.
 * `no_cumplio` = D13, propuesta sólo en local hasta que el PM la vea.
 */
import { toMxDateKey } from '@megadulces/platform-core';

export type AgreementStatus = 'borrador' | 'autorizado' | 'vigente' | 'cerrado' | 'no_cumplio' | 'cancelado';
export type ApoyoTipo = 'sell_out' | 'sell_in' | 'exhibicion' | 'promocional' | 'otro';

/** `[MKT.32]` D2: las mismas 4 palabras del Ranking. Ruta vecinal = preventa, Ruta diaria = ruta. */
export type CanalVenta = 'mostrador' | 'preventa' | 'ruta' | 'mayoreo';
export const CANALES: readonly CanalVenta[] = ['mostrador', 'preventa', 'ruta', 'mayoreo'];

/** Los `numeric` de Postgres llegan como string por el driver: se convierten en un solo lugar. */
export const num = (v: unknown): number => (v === null || v === undefined ? 0 : Number(v));
export const numOrNull = (v: unknown): number | null =>
  v === null || v === undefined ? null : Number(v);

/**
 * Una fecha de Postgres a `YYYY-MM-DD` sin re-interpretarla.
 *
 * ⚠️ `new Date('2026-09-01').toLocaleDateString()` devuelve **el 31 de agosto** en hora de México:
 * pg entrega `date` como medianoche UTC y al renderizarlo en −06:00 se cae un día. Ese error
 * exacto ya se pagó en la Fase LC (facturas del día 1 fechadas el 31 en el TXT y en el respaldo).
 * Se corta el string y no se construye ningún `Date`.
 */
export const soloFecha = (v: unknown): string | null => {
  if (v === null || v === undefined) return null;
  // [MKT.35] El repo NO fija `setTypeParser`: un `date` llega como objeto `Date` (medianoche local),
  // y `String(date).slice(0, 10)` daba «Mon Oct 05». Medido en la base local el 2026-11-23.
  // Se lleva a la fecha de México con el helper del repo, que no se corre de día.
  if (v instanceof Date) return Number.isNaN(v.getTime()) ? null : toMxDateKey(v);
  return String(v).slice(0, 10);
};

/**
 * `[PAM.1.5]` El día de México de un instante (`timestamptz`). pg lo entrega como `Date`; si llegara como texto ISO, también
 * se lleva a México: `slice(0, 10)` daría el día de UTC, uno después pasadas las 18:00 de México.
 */
export const diaDeMexico = (v: unknown): string | null => {
  if (v === null || v === undefined || v === '') return null;
  const d = v instanceof Date ? v : new Date(String(v));
  return Number.isNaN(d.getTime()) ? null : toMxDateKey(d);
};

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
  /** Presente SÓLO con `MKT_AGREEMENTS_GESTIONAR`. Ausente ≠ `null`. */
  monto?: number | null;
  canales_total: number;
  canales_con_evidencia: number;
  evidencia_total: number;
  /** `[MKT.35]` Derivada de la vigencia en el servicio (`etapaDe`); no se guarda. */
  etapa?: string;
  dias_esperando?: number | null;
  /**
   * `[PAM.1.5]` Día de México en que se cerró (cumplió, no cumplió o cancelada); `null` si sigue abierto. Para un
   * «hasta agotar» es su fin: `etapaDe` lo tiene «activa» hasta que alguien lo cierra.
   */
  closed_on: string | null;
  /**
   * `[PAM.1.1]` R1.2 — De dónde nace, activación, mueve y medios. `null` = **sin clasificar** (lo
   * capturado antes de R1.2), nunca un valor inventado. Ausente en la vista de la sucursal (D18).
   */
  clasificacion?: ClasificacionAcuerdo | null;
}

/** `[PAM.1.1]` La clasificación tal como la leen el calendario, la bandeja y el expediente. */
export interface ClasificacionAcuerdo {
  origin: 'plan_proveedor' | 'campana' | 'oportunidad';
  campaign: { id: string; name: string | null; start_date: string | null; end_date: string | null; status: string | null } | null;
  opportunity_reason: { id: string; label: string | null } | null;
  opportunity_note: string | null;
  activity: { id: string; label: string | null };
  moves: 'push' | 'pull' | 'piso' | 'push_y_pull';
  media: { id: string; label: string }[];
  media_none: boolean;
  classified_by_username: string | null;
  classified_at: string | null;
}

/**
 * `[PAM.1.1]` Arma la clasificación desde una fila con las columnas del acuerdo y las de sus listas
 * (`campaign_name`, `activity_label`, `opportunity_reason_label`, `media` en JSON). Sin `origin`, el
 * acuerdo está sin clasificar: `null`.
 */
export function mapearClasificacion(r: Record<string, unknown>): ClasificacionAcuerdo | null {
  const origin = r['origin'];
  if (origin === null || origin === undefined || origin === '') return null;
  const crudo = r['media'];
  const media = (Array.isArray(crudo) ? crudo : typeof crudo === 'string' ? JSON.parse(crudo) : []) as Record<string, unknown>[];
  const campaignId = r['campaign_id'];
  const reasonId = r['opportunity_reason_id'];
  const clasificadoEn = r['classified_at'];
  return {
    origin: origin as ClasificacionAcuerdo['origin'],
    campaign: campaignId
      ? {
          id: String(campaignId),
          name: (r['campaign_name'] as string) ?? null,
          start_date: soloFecha(r['campaign_start_date']),
          end_date: soloFecha(r['campaign_end_date']),
          status: (r['campaign_status'] as string) ?? null,
        }
      : null,
    opportunity_reason: reasonId ? { id: String(reasonId), label: (r['opportunity_reason_label'] as string) ?? null } : null,
    opportunity_note: (r['opportunity_note'] as string) ?? null,
    activity: { id: String(r['activity_id']), label: (r['activity_label'] as string) ?? null },
    moves: r['moves'] as ClasificacionAcuerdo['moves'],
    media: media.map((m) => ({ id: String(m['id']), label: String(m['label'] ?? '') })),
    media_none: r['media_none'] === true,
    classified_by_username: (r['classified_by_username'] as string) ?? null,
    classified_at: clasificadoEn instanceof Date ? clasificadoEn.toISOString() : ((clasificadoEn as string) ?? null),
  };
}

export interface CanalExpediente {
  id: string;
  canal: CanalVenta;
  /** `null` = el canal entero, sin sucursal (p. ej. toda la preventa). Mostrador siempre la trae. */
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

/** Fila del tablero. `verDinero=false` omite la clave `monto`, no la pone en 0. */
export function mapearResumen(r: Record<string, unknown>, verDinero: boolean): AcuerdoResumen {
  const base: AcuerdoResumen = {
    id: String(r['id']),
    folio: (r['folio'] as string) ?? null,
    proveedor: String(r['proveedor']),
    apoyo: r['apoyo'] as ApoyoTipo,
    mecanica: String(r['mecanica'] ?? ''),
    status: r['status'] as AgreementStatus,
    vigencia_desde: soloFecha(r['vigencia_desde']),
    vigencia_hasta: soloFecha(r['vigencia_hasta']),
    vigencia_hasta_texto: (r['vigencia_hasta_texto'] as string) ?? null,
    canales_total: num(r['canales_total']),
    canales_con_evidencia: num(r['canales_con_evidencia']),
    evidencia_total: num(r['evidencia_total']),
    closed_on: diaDeMexico(r['closed_at']),
  };
  if (verDinero) base.monto = numOrNull(r['monto']);
  return base;
}

/** Las cinco claves que sólo puede ver quien gestiona los acuerdos. */
export const CLAVES_DE_DINERO = [
  'monto',
  'presupuesto_tipo',
  'presupuesto_detalle',
  'presupuesto_fecha',
  'conceptos',
] as const;

/**
 * Carátula del formato. Con `verDinero=false` **ninguna** de `CLAVES_DE_DINERO` aparece en el
 * objeto: el recorte es en el servidor, no un `*ngIf` en la pantalla (ese JSON se abre con F12).
 */
export function mapearCabecera(fila: Record<string, unknown>, verDinero: boolean): Record<string, unknown> {
  const salida: Record<string, unknown> = {
    id: fila['id'],
    folio: fila['folio'],
    formato: fila['formato'],
    empresa: fila['empresa'],
    proveedor: fila['proveedor'],
    supplier_id: fila['supplier_id'] ?? null,
    apoyo: fila['apoyo'],
    agente_ventas: fila['agente_ventas'],
    fecha_negociacion: soloFecha(fila['fecha_negociacion']),
    periodo: fila['periodo'],
    vigencia_desde: soloFecha(fila['vigencia_desde']),
    vigencia_hasta: soloFecha(fila['vigencia_hasta']),
    vigencia_hasta_texto: fila['vigencia_hasta_texto'],
    oferta_negociada: fila['oferta_negociada'],
    mecanica: fila['mecanica'],
    recurso: fila['recurso'],
    recurso_otros: fila['recurso_otros'],
    distribucion_producto: fila['distribucion_producto'],
    distribucion_codigo: fila['distribucion_codigo'],
    distribucion_cargo: fila['distribucion_cargo'],
    autoriza_nombre: fila['autoriza_nombre'],
    status: fila['status'],
    authorized_by_username: fila['authorized_by_username'],
    authorized_at: fila['authorized_at'],
    created_by_username: fila['created_by_username'],
    created_at: fila['created_at'],
    // [MKT.37] El desenlace: quién, cuándo y por qué (no_cumplio y cancelado exigen motivo).
    closed_at: fila['closed_at'] ?? null,
    closed_by_username: fila['closed_by_username'] ?? null,
    cierre_motivo: fila['cierre_motivo'] ?? null,
    cierre_nota: fila['cierre_nota'] ?? null,
  };
  if (verDinero) {
    salida['monto'] = numOrNull(fila['monto']);
    salida['presupuesto_tipo'] = fila['presupuesto_tipo'];
    salida['presupuesto_detalle'] = fila['presupuesto_detalle'];
    salida['presupuesto_fecha'] = soloFecha(fila['presupuesto_fecha']);
    salida['conceptos'] = fila['conceptos'];
  }
  return salida;
}

/** Un expediente de plaza. `completo` se DERIVA, no se guarda: un flag guardado se desincroniza. */
export function mapearCanal(c: Record<string, unknown>): CanalExpediente {
  const req = num(c['evidence_required']);
  const hay = num(c['evidence_count']);
  return {
    id: String(c['id']),
    // Las filas de [MKT.1] (antes de la columna) son de mostrador.
    canal: ((c['canal'] as CanalVenta) ?? 'mostrador'),
    warehouse_code: (c['warehouse_code'] as string) ?? null,
    warehouse_name: (c['warehouse_name'] as string) ?? null,
    cajas_texto: (c['cajas_texto'] as string) ?? null,
    cajas_lp: numOrNull(c['cajas_lp']),
    cajas_can: numOrNull(c['cajas_can']),
    cajas_mor: numOrNull(c['cajas_mor']),
    con_cargo: (c['con_cargo'] as boolean) ?? null,
    evidence_required: req,
    evidence_count: hay,
    evidence_last_at: c['evidence_last_at'] ? String(c['evidence_last_at']) : null,
    // `>=` y no `===`: si alguien sube una foto de más, el expediente sigue completo.
    completo: hay >= req,
  };
}
