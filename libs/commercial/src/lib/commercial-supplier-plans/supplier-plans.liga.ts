/**
 * `[PAM.1.7]` R1.3 — A qué plan y renglón va un acuerdo: la liga, PURA.
 *
 * Un acuerdo que nace del plan del proveedor (R1.2) va completo a un solo renglón del plan, que elige la
 * persona (D51); varios acuerdos pueden ir contra el mismo. Ficha R1.3 de
 * `FASE_PAM_PLAN_ANUAL_MERCADOTECNIA.md`, «A qué plan y renglón va un acuerdo» y «Por dónde pasa cada camino
 * que escribe».
 *
 *  · El año del plan sale de la FECHA DE INICIO del acuerdo, siempre: también en «hasta agotar» y si cruza
 *    de enero a febrero (D45, `anioDelPlan`).
 *  · Nace del plan → trae el proveedor del catálogo (D50), en el alta, la edición, al autorizar y al clasificar.
 *  · Si el proveedor tiene su plan COMPROMETIDO para ese año, la liga es obligatoria; si no tiene plan o
 *    sigue en borrador, queda «del plan, sin renglón» hasta ligarse (D44).
 *  · El renglón tiene que ser del mismo proveedor y del mismo año, estar activo y su plan comprometido o
 *    cerrado. Al editar, una liga que ya estaba se conserva aunque su renglón se haya cancelado; al
 *    autorizar, no: no se firma contra un renglón cancelado.
 *  · Si el mes del renglón no es el del inicio, se avisa sin frenar.
 *
 * La base repite lo esencial en `trg_promo_agreements_plan_link_guard` (migración `20261223193928`).
 */
import type { AgreementStatus } from '../commercial-promo-agreements/promo-agreements.mapper';
import {
  anioDelPlan,
  LARGO_MAXIMO_TEXTO,
  nombreDelMes,
  type EstadoPlan,
  type EstadoRenglon,
  type No,
} from './supplier-plans.reglas';

/** Dónde se revisa la liga. */
export type ModoLiga = 'alta' | 'editar' | 'autorizar' | 'clasificar';

/** Lo que el acuerdo dice de sí mismo, ya con lo que pide la pantalla. */
export interface AcuerdoParaLiga {
  /** El «nace de» de R1.2: `plan_proveedor`, `campana` u `oportunidad`. */
  origin: string | null;
  supplier_id: string | null;
  /** `YYYY-MM-DD`. */
  vigencia_desde: string | null;
  /** El renglón que pide la pantalla (o el que ya tiene, al autorizar). */
  supplier_plan_line_id: string | null;
}

/** Lo que la base dice del renglón pedido, con su plan. */
export interface RenglonParaLiga {
  id: string;
  status: EstadoRenglon;
  /** `YYYY-MM-01`. */
  month: string;
  plan_id: string;
  plan_year: number;
  plan_status: EstadoPlan;
  /** El proveedor del plan del renglón. */
  supplier_id: string;
}

export interface ContextoLiga {
  modo: ModoLiga;
  /** El plan vigente (no cancelado) del proveedor para el año de la fecha de inicio; `null` si no tiene. */
  planDelAnio: { id: string; status: EstadoPlan } | null;
  /** El renglón pedido; `null` si no existe para este tenant. */
  renglon: RenglonParaLiga | null;
  /** El renglón que el acuerdo ya tenía guardado (al editar). */
  ligaActual?: string | null;
}

export type MotivoLiga =
  | 'liga_sin_plan'
  | 'sin_proveedor'
  | 'sin_fecha'
  | 'sin_renglon'
  | 'renglon_no_existe'
  | 'renglon_otro_proveedor'
  | 'renglon_otro_anio'
  | 'renglon_cancelado'
  | 'plan_sin_comprometer'
  | 'estado'
  | 'ya_ligado'
  | 'sin_liga'
  | 'sin_motivo'
  | 'motivo_largo';

export type AvisoLiga =
  | { codigo: 'del_plan_sin_renglon'; mensaje: string }
  | { codigo: 'mes_distinto'; mensaje: string };

export type ResultadoLiga =
  | { ok: true; supplier_plan_line_id: string | null; avisos: AvisoLiga[] }
  | No<MotivoLiga>;

const NO = (codigo: MotivoLiga, motivo: string): No<MotivoLiga> => ({ ok: false, codigo, motivo });

const texto = (v: unknown): string | null => {
  if (v === null || v === undefined) return null;
  const s = String(v).trim();
  return s ? s : null;
};

/**
 * El renglón pedido, ¿sirve para este acuerdo? `esNueva` = la liga no estaba guardada, o se va a firmar:
 * entonces el renglón tiene que estar activo y su plan comprometido o cerrado.
 */
function revisarRenglon(
  supplier_id: string,
  anio: number,
  fecha: string,
  lineId: string,
  renglon: RenglonParaLiga | null,
  esNueva: boolean,
): { ok: true; avisos: AvisoLiga[] } | No<MotivoLiga> {
  if (!renglon || renglon.id !== lineId) return NO('renglon_no_existe', 'Ese renglón no está en ningún plan.');
  if (renglon.supplier_id !== supplier_id) {
    return NO('renglon_otro_proveedor', 'Ese renglón es del plan de otro proveedor.');
  }
  if (renglon.plan_year !== anio) {
    return NO(
      'renglon_otro_anio',
      `Ese renglón es del plan ${renglon.plan_year} y el acuerdo empieza en el plan ${anio} (febrero a enero): elige un renglón de ese año o corrige la fecha de inicio.`,
    );
  }
  if (esNueva) {
    if (renglon.plan_status === 'cancelado') return NO('plan_sin_comprometer', 'Ese plan está cancelado: elige otro renglón.');
    if (renglon.plan_status === 'borrador') {
      return NO(
        'plan_sin_comprometer',
        `El plan ${anio} de este proveedor sigue en borrador: el acuerdo queda «del plan, sin renglón» hasta que la jefatura lo marque comprometido.`,
      );
    }
    if (renglon.status !== 'activo') return NO('renglon_cancelado', 'Ese renglón está cancelado: elige otro.');
  }
  const avisos: AvisoLiga[] = [];
  if (renglon.month.slice(0, 7) !== fecha.slice(0, 7)) {
    avisos.push({
      codigo: 'mes_distinto',
      mensaje: `El renglón es de ${nombreDelMes(renglon.month)} y el acuerdo empieza en ${nombreDelMes(`${fecha.slice(0, 7)}-01`)}: cuenta completo en ese renglón.`,
    });
  }
  return { ok: true, avisos };
}

/**
 * La liga de un acuerdo en el alta, la edición de un borrador, al autorizar y al clasificar. Devuelve el
 * renglón que se guarda (o `null`) y los avisos que no frenan, o la frase que ve la persona.
 */
export function revisarLiga(acuerdo: AcuerdoParaLiga, ctx: ContextoLiga): ResultadoLiga {
  const origin = texto(acuerdo.origin);
  const lineId = texto(acuerdo.supplier_plan_line_id);

  if (origin !== 'plan_proveedor') {
    if (lineId) return NO('liga_sin_plan', 'Sólo un acuerdo que nace del plan del proveedor va a un renglón del plan: quita el renglón o cambia de dónde nace.');
    return { ok: true, supplier_plan_line_id: null, avisos: [] };
  }

  const supplier_id = texto(acuerdo.supplier_id);
  if (!supplier_id) return NO('sin_proveedor', 'Un acuerdo que nace del plan del proveedor lleva el proveedor del catálogo.');

  const fecha = texto(acuerdo.vigencia_desde);
  const anio = anioDelPlan(fecha);
  if (!fecha || anio === null) return NO('sin_fecha', 'Pon la fecha de inicio: de ella sale a qué plan va el acuerdo.');

  if (!lineId) {
    if (ctx.planDelAnio?.status === 'comprometido') {
      return NO('sin_renglon', `Este proveedor tiene su plan ${anio} comprometido: elige a qué renglón va el acuerdo.`);
    }
    return {
      ok: true,
      supplier_plan_line_id: null,
      avisos: [
        {
          codigo: 'del_plan_sin_renglon',
          mensaje: ctx.planDelAnio
            ? `El plan ${anio} de este proveedor sigue en borrador: el acuerdo queda «del plan, sin renglón» hasta ligarse.`
            : `Este proveedor no tiene plan ${anio} en la Suite: el acuerdo queda «del plan, sin renglón» hasta ligarse.`,
        },
      ],
    };
  }

  const esNueva = ctx.modo === 'autorizar' || texto(ctx.ligaActual) !== lineId;
  const r = revisarRenglon(supplier_id, anio, fecha, lineId, ctx.renglon, esNueva);
  if (!r.ok) return r;
  return { ok: true, supplier_plan_line_id: lineId, avisos: r.avisos };
}

/** Lo que el servicio lee del acuerdo para ligarlo o corregir su liga. */
export interface AcuerdoLigado {
  status: AgreementStatus;
  origin: string | null;
  supplier_id: string | null;
  vigencia_desde: string | null;
  /** El renglón que tiene guardado hoy. */
  supplier_plan_line_id: string | null;
}

export type ResultadoLigar = { ok: true; sinCambio: boolean; avisos: AvisoLiga[] } | No<MotivoLiga>;

function base(acuerdo: AcuerdoLigado): { ok: true; supplier_id: string; fecha: string; anio: number } | No<MotivoLiga> {
  if (acuerdo.status === 'cancelado') return NO('estado', 'Un acuerdo cancelado no se liga al plan.');
  if (texto(acuerdo.origin) !== 'plan_proveedor') {
    return NO('liga_sin_plan', 'Sólo un acuerdo que nace del plan del proveedor va a un renglón del plan.');
  }
  const supplier_id = texto(acuerdo.supplier_id);
  if (!supplier_id) return NO('sin_proveedor', 'Un acuerdo que nace del plan del proveedor lleva el proveedor del catálogo.');
  const fecha = texto(acuerdo.vigencia_desde);
  const anio = anioDelPlan(fecha);
  if (!fecha || anio === null) return NO('sin_fecha', 'El acuerdo no tiene fecha de inicio: de ella sale a qué plan va.');
  return { ok: true, supplier_id, fecha, anio };
}

/**
 * «Ligar al plan» un acuerdo del plan que quedó sin renglón. Repetir la misma liga no hace nada; cambiar
 * una liga que ya existe no se hace aquí (409): la corrige la jefatura con motivo.
 */
export function revisarLigarAlPlan(acuerdo: AcuerdoLigado, lineId: unknown, renglon: RenglonParaLiga | null): ResultadoLigar {
  const pedido = texto(lineId);
  if (!pedido) return NO('sin_renglon', 'Elige a qué renglón del plan va el acuerdo.');
  const actual = texto(acuerdo.supplier_plan_line_id);
  if (actual === pedido) return { ok: true, sinCambio: true, avisos: [] };
  if (actual) return NO('ya_ligado', 'Este acuerdo ya va a otro renglón: la jefatura puede corregirlo con un motivo.');
  const b = base(acuerdo);
  if (!b.ok) return b;
  const r = revisarRenglon(b.supplier_id, b.anio, b.fecha, pedido, renglon, true);
  if (!r.ok) return r;
  return { ok: true, sinCambio: false, avisos: r.avisos };
}

/** «Corregir la liga» (jefatura): cambia el renglón de un acuerdo ya ligado, con motivo. Repetirla no hace nada. */
export function revisarCorregirLiga(
  acuerdo: AcuerdoLigado,
  lineId: unknown,
  motivo: unknown,
  renglon: RenglonParaLiga | null,
): ResultadoLigar {
  const pedido = texto(lineId);
  if (!pedido) return NO('sin_renglon', 'Elige el renglón correcto del plan.');
  const actual = texto(acuerdo.supplier_plan_line_id);
  if (!actual) return NO('sin_liga', 'Este acuerdo todavía no va a ningún renglón: lígalo al plan.');
  if (actual === pedido) return { ok: true, sinCambio: true, avisos: [] };
  const m = texto(motivo);
  if (!m) return NO('sin_motivo', 'Escribe por qué cambia el renglón: queda en el historial.');
  if (m.length > LARGO_MAXIMO_TEXTO) return NO('motivo_largo', `El motivo cabe en ${LARGO_MAXIMO_TEXTO} letras.`);
  const b = base(acuerdo);
  if (!b.ok) return b;
  const r = revisarRenglon(b.supplier_id, b.anio, b.fecha, pedido, renglon, true);
  if (!r.ok) return r;
  return { ok: true, sinCambio: false, avisos: r.avisos };
}
