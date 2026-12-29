/**
 * `[PAM.1.7]` R1.3 — El plan anual que cada proveedor compromete con Mercadotecnia: lo que contesta
 * `commercial/supplier-plans` (ficha R1.3 de `docs/IMPLEMENTACION/FASES/FASE_PAM_PLAN_ANUAL_MERCADOTECNIA.md`).
 *
 * El dinero viaja en centavos enteros como texto (`*_cents`), antes de IVA, y sólo a quien tiene la llave de gestionar
 * Acuerdos: entonces la respuesta trae `money` con la moneda, la base y la unidad. Quien sólo ve recibe conteos y
 * porcentajes, sin ninguna clave de dinero (D40). Los conteos y porcentajes se llaman igual que en la vista
 * `commercial.v_mkt_supplier_plan_progress`, que es lo que lee Compras.
 *
 * Las listas de estados, canales y apoyos son las de la migración `20261223193928`; las prueba
 * `supplier-plans.reglas.spec.ts` contra ella.
 */

/** Cómo viaja el dinero de esta API: centavos de peso mexicano, antes de IVA (D41, D42). */
export interface DineroDelPlan {
  currency: 'MXN';
  before_vat: true;
  unit: 'centavos';
}
export const DINERO_DEL_PLAN: DineroDelPlan = { currency: 'MXN', before_vat: true, unit: 'centavos' };

export type EstadoPlanProveedor = 'borrador' | 'comprometido' | 'cerrado' | 'cancelado';
export type EstadoRenglonPlan = 'activo' | 'cancelado';
export type CanalRenglonPlan = 'punto_venta' | 'rd_vecinal' | 'mayoreo' | 'todos';
export type ApoyoRenglonPlan = 'dinero' | 'producto' | 'promocional';
export type EvidenciaPlanTipo = 'aceptacion' | 'ajuste';

/** Lo que ve cualquiera que ve Acuerdos: conteos y porcentajes (D40, D49). */
export interface ConteosDelPlan {
  agreements_signed: number;
  agreements_signed_without_amount: number;
  agreements_fulfilled: number;
  agreements_not_fulfilled: number;
  /** Firmado / comprometido × 100, a un decimal; `null` sin comprometido (nunca un cero pintado). */
  signed_pct: number | null;
  fulfilled_pct: number | null;
}

/** Con la llave de gestionar Acuerdos: además, el dinero. */
export interface CifrasDelPlan extends ConteosDelPlan {
  /** `null` si el plan no está comprometido ni cerrado, o el renglón está cancelado. */
  committed_cents: string | null;
  signed_cents: string;
  fulfilled_cents: string;
  not_fulfilled_cents: string;
  agreements_fulfilled_without_amount: number;
  agreements_not_fulfilled_without_amount: number;
}

/** El avance de un plan entero. */
export type AvancePlanProveedor =
  | (CifrasDelPlan & { lines_active: number; /** El valor de un plan en borrador, aparte. */ pending_commit_cents: string | null })
  | (ConteosDelPlan & { lines_active: number });

export interface PlanesPorEstado {
  plans_committed: number;
  plans_closed: number;
  plans_draft: number;
}

/** La tira del año: los planes comprometidos y cerrados; los borradores sólo en «por comprometer». */
export type TotalesDePlanes = (CifrasDelPlan & PlanesPorEstado & { pending_commit_cents: string }) | (ConteosDelPlan & PlanesPorEstado);

export interface ProveedorDelPlan {
  id: string;
  code: string;
  name: string;
}

export interface PlanEnBandeja {
  id: string;
  supplier: ProveedorDelPlan;
  plan_year: number;
  status: EstadoPlanProveedor;
  version: number;
  committed_at: string | null;
  committed_by_username: string | null;
  updated_at: string | null;
  progress: AvancePlanProveedor;
}

export interface BandejaDePlanes {
  year: number;
  money: DineroDelPlan | null;
  totals: TotalesDePlanes;
  /** Los acuerdos que nacen del plan, de ese año, y todavía no tienen renglón. */
  agreements_without_line: number;
  /**
   * `[PAM.1.7]` C3 — Esos mismos acuerdos, para que la cifra se abra a sus renglones (mismo filtro que el conteo). Sólo a
   * quien gestiona Acuerdos; sin la llave, `null` y queda el conteo.
   */
  agreements_without_line_list: AcuerdoSinRenglonDelAnio[] | null;
  plans: PlanEnBandeja[];
}

/** Un acuerdo MKTN001 ligado al plan (sólo a quien gestiona Acuerdos). */
export interface AcuerdoLigadoAlPlan {
  id: string;
  folio: string | null;
  status: string;
  vigencia_desde: string | null;
  mecanica: string | null;
  /** Antes de IVA; `null` si no se pactó monto (nunca un cero). */
  amount_cents: string | null;
}

/** Un acuerdo del plan que todavía no tiene renglón, como lo lista la bandeja del año. */
export interface AcuerdoSinRenglonDelAnio extends AcuerdoLigadoAlPlan {
  /** El proveedor del catálogo; `null` si el acuerdo se capturó sin él. */
  supplier_id: string | null;
  /** El nombre del catálogo o, sin proveedor del catálogo, el que se escribió en el acuerdo. */
  supplier_name: string;
  /** El plan vigente (no cancelado) de ese proveedor para el año; `null` si no tiene. */
  plan_id: string | null;
}

export interface RenglonDelPlan {
  id: string;
  /** `YYYY-MM-01`, uno de los doce del año del plan (de febrero a enero, D45). */
  month: string;
  month_label: string;
  season_id: string | null;
  season_name: string | null;
  campaign_id: string | null;
  campaign_name: string | null;
  activity_id: string;
  activity_label: string | null;
  channel: CanalRenglonPlan;
  support_type: ApoyoRenglonPlan;
  description: string | null;
  status: EstadoRenglonPlan;
  adjust_reason: string | null;
  cancel_reason: string | null;
  cancelled_at: string | null;
  cancelled_by_username: string | null;
  /** Sólo con la llave de gestionar Acuerdos. */
  amount_cents?: string;
  progress?: CifrasDelPlan | ConteosDelPlan;
  /** Sólo con la llave de gestionar Acuerdos. */
  agreements?: AcuerdoLigadoAlPlan[];
}

export interface EvidenciaDelPlan {
  id: string;
  line_id: string | null;
  kind: EvidenciaPlanTipo;
  file_name: string;
  mime_type: string;
  size_bytes: number;
  note: string | null;
  uploaded_by_username: string | null;
  uploaded_at: string | null;
}

/** Los cambios de estado del plan, con quién, cuándo y por qué (la máquina compartida). */
export interface HistorialDelPlan {
  cambios: Array<{ en: string; de: string | null; a: string; quien: string | null; motivo: string | null }>;
  completo: boolean;
}

export interface DetalleDelPlan {
  id: string;
  supplier: ProveedorDelPlan;
  plan_year: number;
  status: EstadoPlanProveedor;
  version: number;
  committed_at: string | null;
  committed_by_username: string | null;
  closed_at: string | null;
  closed_by_username: string | null;
  cancelled_at: string | null;
  cancelled_by_username: string | null;
  cancel_reason: string | null;
  money: DineroDelPlan | null;
  progress: AvancePlanProveedor;
  lines: RenglonDelPlan[];
  agreements_without_line_count: number;
  /** Sólo con la llave de gestionar Acuerdos; sin ella, `null`. */
  agreements_without_line: AcuerdoLigadoAlPlan[] | null;
  /** Sólo con la llave de gestionar Acuerdos; sin ella, `null`. */
  files: EvidenciaDelPlan[] | null;
  history: HistorialDelPlan;
}

export interface CatalogosDelPlan {
  activities: Array<{ id: string; code: string; label: string }>;
  seasons: Array<{ id: string; key: string; name: string }>;
  campaigns: Array<{ id: string; name: string; campaign_type: string; start_date: string | null; end_date: string | null; status: string }>;
  channels: CanalRenglonPlan[];
  support_types: ApoyoRenglonPlan[];
}

// ── Lo que contestan las escrituras ─────────────────────────────────────────────────────────────

export interface PlanAbierto {
  id: string;
  /** `false` si ya había un plan vigente para ese proveedor y año: se devuelve ése. */
  created: boolean;
}

export interface BorradorGuardado {
  id: string;
  version: number;
  lines_added: number;
  lines_updated: number;
  lines_removed: number;
}

export interface CambioDeEstadoDelPlan {
  id: string;
  status: EstadoPlanProveedor;
  version: number;
  /** `false` si ya estaba en ese estado: no cambia quién ni cuándo. */
  changed: boolean;
}

export interface AjusteAgregado {
  id: string;
  line_id: string;
  version: number;
  /** `false` si esa llave ya se había usado en este plan: se devuelve el renglón de entonces. */
  created: boolean;
}

export interface RenglonCancelado {
  id: string;
  line_id: string;
  status: 'cancelado';
  version: number;
  changed: boolean;
}

// ── C2b: la liga del acuerdo MKTN001 a un renglón del plan (`commercial/promo-agreements`) ────────────────────────

/** Lo que la liga avisa sin frenar: el acuerdo quedó «del plan, sin renglón», o el renglón es de otro mes. */
export interface AvisoDeLigaAlPlan {
  code: 'del_plan_sin_renglon' | 'mes_distinto';
  message: string;
}

/**
 * «A cuenta de su plan»: el renglón al que va el acuerdo, como lo muestra el expediente. Sólo viaja a quien gestiona
 * Acuerdos; sin montos (el monto del renglón vive en el detalle del plan).
 */
export interface LigaDelAcuerdoAlPlan {
  line_id: string;
  plan_id: string;
  plan_year: number;
  plan_status: EstadoPlanProveedor;
  /** `YYYY-MM-01`. */
  month: string;
  month_label: string;
  activity_label: string | null;
  description: string | null;
  line_status: EstadoRenglonPlan;
}

/** La respuesta de «ligar al plan» y de «corregir la liga». */
export interface LigaCambiada {
  id: string;
  supplier_plan_line_id: string;
  /** `false` si ya iba a ese renglón: no se escribió nada ni cambió el historial. */
  changed: boolean;
  warnings: AvisoDeLigaAlPlan[];
}
