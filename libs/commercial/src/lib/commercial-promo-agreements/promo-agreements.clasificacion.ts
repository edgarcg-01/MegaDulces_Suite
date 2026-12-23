/**
 * `[PAM.1.1]` R1.2 — El acuerdo nace en el calendario: las reglas de su clasificación, PURAS.
 *
 * De dónde nace (plan del proveedor, campaña u oportunidad con su motivo), qué activación es, qué
 * mueve (push, pull, piso de venta o push y pull) y con qué medios se anuncia. Ficha R1.2 de
 * `FASE_PAM_PLAN_ANUAL_MERCADOTECNIA.md`, firmada por Edgar el 2026-12-23 (D8, D24, D25, D30, D33–D36).
 *
 * Viven fuera del servicio para probarse sin base: el servicio lee de la base lo que el acuerdo
 * nombra (la campaña, la activación, el motivo, los medios) y estas funciones deciden.
 *
 * ⚠️ `revisarAutorizar` (promo-agreements.ciclo.ts) no se toca: «autorizar exige la clasificación»
 * es una regla aparte, `revisarClasificadoParaAutorizar`, para que las pruebas de antes sigan
 * diciendo lo mismo.
 */
import type { AgreementStatus } from './promo-agreements.mapper';

export type Origen = 'plan_proveedor' | 'campana' | 'oportunidad';
export const ORIGENES: readonly Origen[] = ['plan_proveedor', 'campana', 'oportunidad'];

/** D36: los cuatro valores de «mueve». */
export type Mueve = 'push' | 'pull' | 'piso' | 'push_y_pull';
export const MUEVES: readonly Mueve[] = ['push', 'pull', 'piso', 'push_y_pull'];

/** Cabe en `opportunity_note varchar(300)`. */
export const LARGO_MAXIMO_NOTA_OPORTUNIDAD = 300;

/** Lo que manda la pantalla (en el alta, al editar un borrador y en «Clasificar»). */
export interface ClasificacionDto {
  origin?: Origen | null;
  campaign_id?: string | null;
  opportunity_reason_id?: string | null;
  opportunity_note?: string | null;
  activity_id?: string | null;
  moves?: Mueve | null;
  media_ids?: string[] | null;
  media_none?: boolean | null;
}

/** La clasificación ya revisada, lista para guardarse. */
export interface ClasificacionRevisada {
  origin: Origen;
  campaign_id: string | null;
  opportunity_reason_id: string | null;
  opportunity_note: string | null;
  activity_id: string;
  moves: Mueve;
  media_ids: string[];
  media_none: boolean;
}

/**
 * Lo que la base dice de lo que el acuerdo nombra. `null` = no existe para este tenant (la RLS
 * esconde la campaña de otro tenant: para esta regla, no existe).
 */
export interface ContextoClasificacion {
  /** `alta` = crear o editar un borrador; `clasificar` = un acuerdo de antes de R1.2. */
  modo: 'alta' | 'clasificar';
  campana: { id: string; status: string } | null;
  actividad: { id: string; active: boolean; moves_default: Mueve | null } | null;
  motivo: { id: string; active: boolean } | null;
  medios: { id: string; active: boolean }[];
  /**
   * Lo que el acuerdo ya tenía (al editar un borrador). Una activación, un motivo, un medio o una
   * campaña que dejaron de estar disponibles se conservan si ya estaban: «lo viejo conserva su nombre».
   */
  actual?: {
    campaign_id: string | null;
    activity_id: string | null;
    opportunity_reason_id: string | null;
    media_ids: string[];
  } | null;
}

export type MotivoClasificacion =
  | 'sin_origen'
  | 'sin_campana'
  | 'campana_no_existe'
  | 'campana_cerrada'
  | 'campana_en_oportunidad'
  | 'sin_motivo'
  | 'motivo_no_existe'
  | 'motivo_inactivo'
  | 'motivo_sin_oportunidad'
  | 'nota_larga'
  | 'sin_activacion'
  | 'activacion_no_existe'
  | 'activacion_inactiva'
  | 'sin_mueve'
  | 'mueve_invalido'
  | 'sin_medios'
  | 'medios_y_sin_medios'
  | 'medio_no_existe'
  | 'medio_inactivo'
  | 'estado'
  | 'ya_clasificado'
  | 'sin_clasificar';

export type VeredictoClasificacion =
  | { ok: true }
  | { ok: false; codigo: MotivoClasificacion; motivo: string };

export type ResultadoClasificacion =
  | { ok: true; valor: ClasificacionRevisada }
  | { ok: false; codigo: MotivoClasificacion; motivo: string };

const NO = (codigo: MotivoClasificacion, motivo: string): { ok: false; codigo: MotivoClasificacion; motivo: string } => ({
  ok: false,
  codigo,
  motivo,
});

const texto = (v: unknown): string | null => {
  if (v === null || v === undefined) return null;
  const s = String(v).trim();
  return s ? s : null;
};

/** Los ids de los medios, sin vacíos ni repetidos, en el orden en que llegaron. */
export function normalizarMedios(ids: unknown): string[] {
  if (!Array.isArray(ids)) return [];
  const vistos = new Set<string>();
  for (const v of ids) {
    const s = texto(v);
    if (s) vistos.add(s);
  }
  return [...vistos];
}

/**
 * ¿Está completa y es coherente la clasificación? Devuelve la versión lista para guardar o la
 * frase que ve la persona.
 */
export function revisarClasificacion(dto: ClasificacionDto | null | undefined, ctx: ContextoClasificacion): ResultadoClasificacion {
  const d = dto ?? {};
  const actual = ctx.actual ?? null;

  const origin = texto(d.origin) as Origen | null;
  if (!origin || !ORIGENES.includes(origin)) {
    return NO('sin_origen', 'Di de dónde nace el acuerdo: el plan del proveedor, una campaña o una oportunidad.');
  }

  // ── La campaña ──────────────────────────────────────────────────────────────────────────
  const campaign_id = texto(d.campaign_id);
  if (origin === 'oportunidad' && campaign_id) {
    return NO('campana_en_oportunidad', 'Una oportunidad no va dentro de una campaña: quita la campaña o cambia de dónde nace.');
  }
  if (origin === 'campana' && !campaign_id) {
    return NO('sin_campana', 'Elige la campaña de la que nace el acuerdo.');
  }
  if (campaign_id) {
    if (!ctx.campana || ctx.campana.id !== campaign_id) {
      return NO('campana_no_existe', 'Esa campaña no existe en Presupuesto.');
    }
    const yaEstaba = actual?.campaign_id === campaign_id;
    if (ctx.modo === 'alta' && ctx.campana.status === 'cerrada' && !yaEstaba) {
      return NO('campana_cerrada', 'Esa campaña ya está cerrada: un acuerdo nuevo no entra en ella.');
    }
  }

  // ── El motivo de una oportunidad ────────────────────────────────────────────────────────
  const opportunity_reason_id = texto(d.opportunity_reason_id);
  const opportunity_note = texto(d.opportunity_note);
  if (origin !== 'oportunidad' && (opportunity_reason_id || opportunity_note)) {
    return NO('motivo_sin_oportunidad', 'El motivo y su nota son sólo de una oportunidad.');
  }
  if (origin === 'oportunidad') {
    if (!opportunity_reason_id) return NO('sin_motivo', 'Di el motivo de la oportunidad.');
    if (!ctx.motivo || ctx.motivo.id !== opportunity_reason_id) return NO('motivo_no_existe', 'Ese motivo no está en la lista.');
    if (!ctx.motivo.active && actual?.opportunity_reason_id !== opportunity_reason_id) {
      return NO('motivo_inactivo', 'Ese motivo ya no se usa: elige otro de la lista.');
    }
  }
  if (opportunity_note && opportunity_note.length > LARGO_MAXIMO_NOTA_OPORTUNIDAD) {
    return NO('nota_larga', `La nota de la oportunidad cabe en ${LARGO_MAXIMO_NOTA_OPORTUNIDAD} letras.`);
  }

  // ── La activación y lo que mueve ────────────────────────────────────────────────────────
  const activity_id = texto(d.activity_id);
  if (!activity_id) return NO('sin_activacion', 'Elige la activación del catálogo.');
  if (!ctx.actividad || ctx.actividad.id !== activity_id) return NO('activacion_no_existe', 'Esa activación no está en el catálogo.');
  if (!ctx.actividad.active && actual?.activity_id !== activity_id) {
    return NO('activacion_inactiva', 'Esa activación ya no se usa: elige otra del catálogo.');
  }

  const mueveDado = texto(d.moves);
  if (mueveDado && !MUEVES.includes(mueveDado as Mueve)) {
    return NO('mueve_invalido', '«Mueve» es push, pull, piso de venta o push y pull.');
  }
  // D24: se llena solo con la activación y se puede cambiar.
  const moves = (mueveDado as Mueve | null) ?? ctx.actividad.moves_default;
  if (!moves) return NO('sin_mueve', 'Esta activación puede ir por cualquiera de las dos vías: di qué mueve.');

  // ── Los medios ──────────────────────────────────────────────────────────────────────────
  const media_ids = normalizarMedios(d.media_ids);
  const media_none = d.media_none === true;
  if (media_none && media_ids.length) {
    return NO('medios_y_sin_medios', 'Marca los medios o «sin medios», no los dos.');
  }
  if (!media_none && !media_ids.length) {
    return NO('sin_medios', 'Di con qué medios se anuncia, o marca «sin medios».');
  }
  for (const id of media_ids) {
    const m = ctx.medios.find((x) => x.id === id);
    if (!m) return NO('medio_no_existe', 'Uno de los medios no está en la lista.');
    if (!m.active && !(actual?.media_ids ?? []).includes(id)) {
      return NO('medio_inactivo', 'Uno de los medios ya no se usa: quítalo.');
    }
  }

  return {
    ok: true,
    valor: {
      origin,
      campaign_id,
      opportunity_reason_id: origin === 'oportunidad' ? opportunity_reason_id : null,
      opportunity_note: origin === 'oportunidad' ? opportunity_note : null,
      activity_id,
      moves,
      media_ids,
      media_none,
    },
  };
}

/** Los estados en que un acuerdo de antes de R1.2 se puede clasificar después. */
const CLASIFICABLES: readonly AgreementStatus[] = ['autorizado', 'vigente', 'cerrado', 'no_cumplio'];

/**
 * «Clasificar» es para lo capturado antes de R1.2: una sola vez, y nunca lo cancelado. Un borrador
 * se clasifica al editarlo.
 */
export function revisarClasificar(x: { status: AgreementStatus; clasificado: boolean }): VeredictoClasificacion {
  if (x.clasificado) return NO('ya_clasificado', 'Este acuerdo ya está clasificado.');
  if (x.status === 'borrador') return NO('estado', 'Un borrador se clasifica al corregirlo.');
  if (!CLASIFICABLES.includes(x.status)) return NO('estado', 'Un acuerdo cancelado no se clasifica.');
  return { ok: true };
}

/** Ningún borrador se autoriza sin clasificar, tampoco los de antes de R1.2. */
export function revisarClasificadoParaAutorizar(x: { origin: unknown }): VeredictoClasificacion {
  if (!texto(x.origin)) {
    return NO('sin_clasificar', 'Antes de autorizar, di de dónde nace el acuerdo, su activación, qué mueve y sus medios.');
  }
  return { ok: true };
}

/**
 * ¿Cambió la clasificación? Quién y cuándo clasificó cambia sólo si cambia esto, no si se corrige
 * la mecánica. Los medios se comparan como conjunto.
 */
export function cambioLaClasificacion(
  antes: Partial<ClasificacionRevisada> | null | undefined,
  despues: ClasificacionRevisada,
): boolean {
  if (!antes || !texto(antes.origin)) return true;
  const campos: (keyof ClasificacionRevisada)[] = [
    'origin', 'campaign_id', 'opportunity_reason_id', 'opportunity_note', 'activity_id', 'moves',
  ];
  for (const c of campos) {
    if ((texto(antes[c]) ?? null) !== (texto(despues[c]) ?? null)) return true;
  }
  if ((antes.media_none === true) !== despues.media_none) return true;
  const a = new Set(normalizarMedios(antes.media_ids));
  const b = new Set(despues.media_ids);
  if (a.size !== b.size) return true;
  for (const id of a) if (!b.has(id)) return true;
  return false;
}
