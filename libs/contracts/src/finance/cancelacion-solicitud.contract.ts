/**
 * `[PGP.122.23]` — **Cancelar una solicitud de gasto desde «Mis gastos».** Pedido de Francisco, 2026-12-08:
 * *«cancelación de solicitud de gasto, dividido en 2 pasos: 1) cuando el gasto no ha sido aprobado/rechazado, esa
 * cancelación queda en automático, y 2) cuando ya fue aprobada, se solicita una autorización para la cancelación»*.
 *
 * Reglas puras: las usan el servidor (que decide) y la pantalla (que sólo ofrece lo que el servidor dejaría).
 *
 * ── Lo medido (prod, sólo lectura, 2026-12-08) ─────────────────────────────────────────────────────────────────
 *  · Desde el 30-nov la solicitud nace en la Suite: 288 de 346 vales esa semana y 28 de 28 la siguiente.
 *  · 23 solicitudes de la Suite esperan firma y **ninguna existe en Kepler** (`kepler_request_status = pending`, sin
 *    folio): la Suite la escribe en Kepler hasta que se firma (DS2). Cancelar una de ésas no toca Kepler.
 *  · 277 firmadas ya están en Kepler; **230 ya tienen su gasto X-A-10**. Kepler no deja cancelar una solicitud con su
 *    gasto vivo (DS40) y la Suite todavía no cancela gastos (anexo de cancelación del gasto, sin construir): para ésas
 *    autorizar dice qué falta, no escribe nada.
 *  · Sólo una persona tiene `FINANCE_EXPENSES_COMPROBAR` (Tesorería), más los usuarios de plataforma.
 *
 * ── Las dos puertas ──────────────────────────────────────────────────────────────────────────────────────────────
 *  · **automática** — nadie la ha firmado y Kepler no la tiene: se cancela en el acto, sólo en la Suite.
 *  · **autorización** — ya la firmaron: queda pedida y la decide alguien con permiso de autorizar gastos, que no sea
 *    quien la pidió. Al autorizar, la Suite la cancela en Kepler con el motor que ya existe (F3, `[PGP.122]`), el mismo
 *    efecto que «Cancela sol gasto» de Kepler.
 *  · **quien autoriza** (DS76, Francisco en la revisión local del 2026-12-08) — a quien autoriza gastos le piden por
 *    fuera «cancélamela», y sólo tenía «Rechazar»: el vale quedaba como rechazo y a quien la pidió le decía «captúralo de
 *    nuevo». Ahora la cancela él desde el vale en Aprobación, con motivo, en el acto (firmada o no), y queda registrada.
 *
 * El registro de cada cancelación vive en `finance.proposed_actions` (`kind = cancelacion_solicitud_gasto`), el molde de
 * «alguien propone, otro decide» que ya usa la reapertura (`[GX.29]`): no se inventa una tabla.
 *
 * ⛔ Alcance: sólo la solicitud que nació en la Suite (`origen = 'solicitud'`). La capturada en Kepler se cancela con
 * «Cancela sol gasto» desde la Suite (`[PGP.122.6]`, apagado en las 9) o en Kepler.
 */

import { normalizarPersona, type IdentidadQueDecide } from './dueno-del-vale.contract';

/** El `kind` con el que la cancelación vive en `finance.proposed_actions`. */
export const KIND_CANCELACION_SOLICITUD = 'cancelacion_solicitud_gasto';

/** Un motivo de menos de esto no le explica nada a quien decide ni a quien lo lea después (el mismo de la F3). */
export const CANCELACION_MOTIVO_MIN = 10;
export const CANCELACION_MOTIVO_MAX = 300;

/** Cuántos días se ven las ya cerradas en la lista de quien autoriza (y la cancelada en «Mis gastos»). */
export const DIAS_CANCELADAS_A_LA_VISTA = 30;

/**
 * **Cómo se reconoce un vale cancelado**: por el inicio fijo de su `motivo_rechazo`. ⛔ NO por
 * `kepler_request_status = 'cancelled'`: medido en prod el 2026-12-08, el rechazo normal de una solicitud sin firmar
 * también la deja así (4 vales: «no subió evidencia», «ERROR DE CONCEPTO»…), y esos piden recaptura, no están cerrados.
 */
/** Sin firmar, la canceló quien la pidió (automática). */
export const CANCELADA_POR_QUIEN_LA_PIDIO = 'Cancelada por quien la pidió';
/** La F3 (`SOLICITUD_CANCELADA_DESDE_LA_SUITE` en `libs/finance`): una prueba ata las dos copias. */
export const CANCELADA_EN_KEPLER_DESDE_LA_SUITE = 'Cancelada en Kepler desde la Suite';
/** Firmada, autorizada, y Kepler nunca la tuvo. */
export const CANCELADA_ANTES_DE_KEPLER = 'Cancelada antes de llegar a Kepler';
/** Firmada, autorizada, y Kepler ya la tenía cancelada. */
export const CANCELADA_YA_EN_KEPLER = 'Ya cancelada en Kepler; cerrada en la Suite';
/** Sin firmar, la canceló quien autoriza gastos desde Aprobación (DS76): no es un rechazo, no se recaptura. */
export const CANCELADA_POR_QUIEN_AUTORIZA = 'Cancelada por quien autoriza gastos';
export const PREFIJOS_DE_CANCELACION: readonly string[] = [
  CANCELADA_POR_QUIEN_LA_PIDIO, CANCELADA_EN_KEPLER_DESDE_LA_SUITE, CANCELADA_ANTES_DE_KEPLER, CANCELADA_YA_EN_KEPLER,
  CANCELADA_POR_QUIEN_AUTORIZA,
];

/**
 * El `payload.camino` del registro cuando la canceló quien autoriza, sin que nadie se lo pidiera en la Suite (DS76).
 * No es un `CaminoDeCancelacion`: ésos son las puertas de quien PIDIÓ el gasto.
 */
export const CAMINO_QUIEN_AUTORIZA = 'quien_autoriza';

/** ¿Este motivo es de una cancelación (y no de un rechazo de quien firma)? */
export function esMotivoDeCancelacion(motivo: string | null | undefined): boolean {
  const t = String(motivo ?? '').trim();
  return PREFIJOS_DE_CANCELACION.some((p) => t.startsWith(`${p}:`));
}

/** El motivo que escribió la persona, sin el inicio fijo. */
export function motivoSinPrefijo(motivo: string | null | undefined): string {
  const t = String(motivo ?? '').trim();
  const p = PREFIJOS_DE_CANCELACION.find((x) => t.startsWith(`${x}:`));
  return p ? t.slice(p.length + 1).trim() : t;
}

/**
 * La condición SQL «es un vale cancelado», para quien filtra en la base (`sqlRechazoSigueVisible`). Sale de la MISMA
 * lista: si se agrega un prefijo, la pantalla y el filtro lo aprenden juntos.
 */
export function sqlEsCancelada(columnaMotivo: string): string {
  const alternativas = PREFIJOS_DE_CANCELACION.map((p) => p.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/'/g, "''")).join('|');
  return `(coalesce(${columnaMotivo}, '') ~ '^(${alternativas}):')`;
}

/** Los estados de un vale ya FIRMADO (los mismos de la escritura en Kepler). */
const FIRMADAS: readonly string[] = ['aprobada', 'revision', 'validada'];

/** Lo que las reglas necesitan del vale. Nada más. */
export interface ValeParaCancelar {
  status: string | null;
  origen: string | null;
  folio_solicitud: string | null;
  /** `finance.expense_proofs.kepler_request_status`: cómo va la escritura de la solicitud en Kepler. */
  kepler_request_status: string | null;
  created_by: string | null;
  /** El gasto X-A-10 que escribió la Suite (`kepler_expense_*`), si lo hay. */
  kepler_expense_status?: string | null;
  kepler_expense_folio?: string | null;
}

export type CaminoDeCancelacion = 'automatica' | 'autorizacion';

export type MotivoSinCancelar = 'no_es_tuyo' | 'no_nacio_en_la_suite' | 'ya_cerrada' | 'ya_pedida' | 'reabierta';

export type VeredictoCancelacion =
  | { puede: true; camino: CaminoDeCancelacion }
  | { puede: false; motivo: MotivoSinCancelar; explicacion: string };

const EXPLICA: Record<MotivoSinCancelar, string> = {
  no_es_tuyo: 'Sólo quien pidió el gasto puede cancelar su solicitud.',
  no_nacio_en_la_suite: 'Esta solicitud se capturó en Kepler: se cancela en Kepler («Cancela sol gasto»).',
  ya_cerrada: 'Esta solicitud ya está cerrada (rechazada o cancelada): no hay nada que cancelar.',
  ya_pedida: 'Ya pediste cancelarla: espera la respuesta de quien autoriza gastos.',
  reabierta: 'La reabrieron para agregar evidencia y espera firma otra vez: pídele a quien aprueba que la rechace.',
};

function no(motivo: MotivoSinCancelar): VeredictoCancelacion {
  return { puede: false, motivo, explicacion: EXPLICA[motivo] };
}

/**
 * ¿Lo pide quien pidió el gasto? Sólo `created_by` (no `evidencia_por`: quien subió la evidencia de un vale ajeno no
 * decide si ese gasto se hace). Compara nombre completo Y usuario, como `esDuenoDelVale`.
 */
export function pidioElGasto(createdBy: string | null | undefined, quien: IdentidadQueDecide): boolean {
  const dueno = normalizarPersona(createdBy);
  if (!dueno) return false;
  return [quien.username, quien.full_name].map(normalizarPersona).filter(Boolean).includes(dueno);
}

/**
 * ¿Todavía no existe en Kepler? Nació en la Suite, nadie la firmó y no tiene folio: la escritura sólo ocurre al firmar.
 * `pending` es la nota con la que nace (medido: 23 de 23); `null`, la de una base sin la columna todavía.
 */
export function sinDocumentoEnKepler(v: Pick<ValeParaCancelar, 'status' | 'folio_solicitud' | 'kepler_request_status'>): boolean {
  const krs = v.kepler_request_status ?? null;
  return v.status === 'recibida' && !String(v.folio_solicitud ?? '').trim() && (krs === null || krs === 'pending');
}

/**
 * **¿Se puede cancelar, y por cuál puerta?** El orden importa: lo que cierra el caso va primero (decirle «no es tuya» a
 * quien tiene una ya cancelada lo manda a buscar a nadie).
 *
 * `pendiente` = ya hay una cancelación pedida y sin decidir para este vale.
 */
export function caminoDeCancelacion(v: ValeParaCancelar | null | undefined, quien: IdentidadQueDecide, pendiente = false): VeredictoCancelacion {
  if (!v) return no('ya_cerrada');
  if (v.status === 'rechazada') return no('ya_cerrada');
  if (v.origen !== 'solicitud') return no('no_nacio_en_la_suite');
  if (!pidioElGasto(v.created_by, quien)) return no('no_es_tuyo');
  if (pendiente) return no('ya_pedida');
  if (sinDocumentoEnKepler(v)) return { puede: true, camino: 'automatica' };
  if (v.status === 'recibida') return no('reabierta');
  if (FIRMADAS.includes(String(v.status))) return { puede: true, camino: 'autorizacion' };
  return no('ya_cerrada');
}

/**
 * **Lo que hace autorizar**, según cómo está el vale en ese momento (se vuelve a leer con candado al decidir).
 *  · `cancelar_en_kepler` — la solicitud está escrita en Kepler: la cancela la F3 (con su candado: sin gasto vivo).
 *  · `solo_en_la_suite`   — firmada, pero Kepler nunca la recibió (pendiente, reintento, atorada o rechazada por Kepler).
 *  · `cerrar_en_la_suite` — Kepler ya la canceló (el lazo la marcó `cancelled`): sólo falta cerrar el vale.
 *  · `ya_cerrada`         — el vale ya está rechazado o cancelado: la petición se da por resuelta.
 *  · `esperar`            — se está escribiendo en Kepler o quedó en duda: no se decide a ciegas.
 *  · `gasto_vivo`         — la Suite escribió su gasto X-A-10 y sigue vivo: Kepler no la deja cancelar (DS40). Con el
 *                           interruptor `cancelacion_gasto` de la sucursal encendido, autorizar cancela el gasto y después la
 *                           solicitud, en una transacción de Kepler (`[PGP.265]`); apagado, se dice qué hacer en Kepler.
 */
export type PlanDeCancelacion =
  | { accion: 'cancelar_en_kepler'; folio: string }
  | { accion: 'solo_en_la_suite' }
  | { accion: 'cerrar_en_la_suite' }
  | { accion: 'ya_cerrada' }
  | { accion: 'esperar'; explicacion: string }
  | { accion: 'gasto_vivo'; folio: string; explicacion: string };

/** Notas de la escritura con las que Kepler NUNCA recibió la solicitud. */
export const SIN_ESCRIBIR_EN_KEPLER: readonly string[] = ['pending', 'retry', 'stuck', 'rejected_by_kepler'];

export function planDeCancelacion(v: ValeParaCancelar): PlanDeCancelacion {
  if (v.status === 'rechazada') return { accion: 'ya_cerrada' };
  const krs = v.kepler_request_status ?? null;
  const folio = String(v.folio_solicitud ?? '').trim();
  if (krs === 'cancelled') return { accion: 'cerrar_en_la_suite' };
  if (krs === 'writing' || krs === 'in_doubt') {
    return { accion: 'esperar', explicacion: 'La solicitud se está escribiendo en Kepler: espera unos minutos y vuelve a intentarlo.' };
  }
  if (sinDocumentoEnKepler(v) || (FIRMADAS.includes(String(v.status)) && !folio && (krs === null || SIN_ESCRIBIR_EN_KEPLER.includes(krs)))) {
    return { accion: 'solo_en_la_suite' };
  }
  if (!folio || (krs !== 'written' && krs !== 'seen_in_ods')) {
    return { accion: 'esperar', explicacion: 'No se sabe en qué quedó su escritura en Kepler: revísala en «Esperan a Kepler» antes de cancelar.' };
  }
  const gasto = String(v.kepler_expense_folio ?? '').trim();
  if (gasto && (v.kepler_expense_status === 'written' || v.kepler_expense_status === 'seen_in_ods')) {
    return { accion: 'gasto_vivo', folio: gasto, explicacion: textoGastoVivo(gasto) };
  }
  return { accion: 'cancelar_en_kepler', folio };
}

/** Lo que se dice cuando la solicitud ya tiene su gasto: qué hacer, no sólo «no se puede». */
export function textoGastoVivo(gasto: string): string {
  return `Ya tiene su gasto X-A-10 ${gasto} en Kepler, y Kepler no cancela la solicitud con el gasto vivo: `
    + 'cancela primero el gasto en Kepler y vuelve a intentarlo aquí.';
}

/**
 * Lo que lee quien PIDE cancelar una solicitud que ya tiene su comprobación en Kepler (en «Mis gastos» el gasto X-A-10
 * se llama «comprobación»). `null` = nada que advertir.
 */
export function avisoAlPedirCancelacion(v: ValeParaCancelar): string | null {
  const plan = planDeCancelacion(v);
  return plan.accion === 'gasto_vivo'
    ? `Ya tiene su comprobación ${plan.folio} en Kepler: quien autorice tendrá que cancelarla primero en Kepler.`
    : null;
}

/**
 * **¿Puede quien autoriza gastos cancelarla desde el vale, en Aprobación?** (DS76) El permiso (`COMPROBAR`) lo exige la
 * ruta; aquí, el vale. Sólo la que nació en la Suite y sigue viva, y nunca la propia: quien pidió el gasto la cancela (o
 * la pide) en «Mis gastos», y una firmada propia la autoriza otra persona. `firmada` dice qué hará el servidor: sin
 * firmar se cierra aquí; firmada, lo que el vale pida hoy (`planDeCancelacion`), como al autorizar.
 */
export type VeredictoDesdeAprobacion =
  | { puede: true; firmada: boolean }
  | { puede: false; motivo: 'es_tuya' | 'no_nacio_en_la_suite' | 'ya_cerrada' | 'reabierta'; explicacion: string };

export function cancelacionDesdeAprobacion(v: ValeParaCancelar | null | undefined, quien: IdentidadQueDecide): VeredictoDesdeAprobacion {
  if (!v || v.status === 'rechazada') return { puede: false, motivo: 'ya_cerrada', explicacion: EXPLICA.ya_cerrada };
  if (v.origen !== 'solicitud') {
    return { puede: false, motivo: 'no_nacio_en_la_suite', explicacion: 'Esta solicitud se capturó en Kepler: se cancela con «Cancelar en Kepler…» o en Kepler.' };
  }
  if (pidioElGasto(v.created_by, quien)) {
    return { puede: false, motivo: 'es_tuya', explicacion: 'Tú pediste este gasto: cancélala desde «Mis gastos» (si ya está firmada, ahí pides que la autorice otra persona).' };
  }
  if (sinDocumentoEnKepler(v)) return { puede: true, firmada: false };
  if (v.status === 'recibida') {
    return { puede: false, motivo: 'reabierta', explicacion: 'La reabrieron para agregar evidencia y ya está en Kepler: fírmala y después cancélala, o recházala.' };
  }
  if (FIRMADAS.includes(String(v.status))) return { puede: true, firmada: true };
  return { puede: false, motivo: 'ya_cerrada', explicacion: EXPLICA.ya_cerrada };
}

/** ¿Puede ESTA persona decidir? Cualquiera con permiso de autorizar gastos, menos quien la pidió. */
export function puedeDecidirCancelacion(createdBy: string | null | undefined, quien: IdentidadQueDecide): { puede: boolean; explicacion?: string } {
  if (pidioElGasto(createdBy, quien)) {
    return { puede: false, explicacion: 'Tú pediste este gasto: la cancelación la autoriza otra persona con permiso de autorizar gastos.' };
  }
  return { puede: true };
}

/** El motivo limpio, o el error para la persona. */
export function motivoDeCancelacion(motivo: unknown): { ok: true; motivo: string } | { ok: false; error: string } {
  const m = String(motivo ?? '').trim().replace(/\s+/g, ' ');
  if (m.length < CANCELACION_MOTIVO_MIN) {
    return { ok: false, error: `Escribe por qué se cancela (al menos ${CANCELACION_MOTIVO_MIN} caracteres): lo lee quien decide y quien revise el gasto después.` };
  }
  return { ok: true, motivo: m.slice(0, CANCELACION_MOTIVO_MAX) };
}

// ── Lo que viaja por la API ─────────────────────────────────────────────────────────────────────────────────────

/** El estado de la cancelación de un vale, para «Mis gastos» (sólo lo de quien pregunta). */
export interface CancelacionDelVale {
  /** ¿Se ofrece cancelar? y por cuál puerta; si no, por qué (sólo lo que la persona puede leer). */
  camino: CaminoDeCancelacion | null;
  /** Sólo lo que le sirve a quien pidió el gasto (se capturó en Kepler, la reabrieron); un vale cerrado no lo lleva. */
  porque_no: string | null;
  /** Con camino `autorizacion`: lo que conviene saber antes de pedirla (ya tiene su comprobación en Kepler). */
  aviso: string | null;
  /** La cancelación pedida y sin decidir. */
  pedida: { id: string; motivo: string; at: string } | null;
  /**
   * Cancelada: cuándo, por qué y quién la autorizó (`null` en la automática). `por_quien_autoriza` (DS76): la canceló
   * quien autoriza gastos sin que se pidiera en la Suite; `autorizo` dice quién.
   */
  cancelada: { motivo: string; at: string | null; automatica: boolean; autorizo: string | null; por_quien_autoriza?: boolean } | null;
  /** La última que NO se autorizó (con su nota), mientras no se pida otra. */
  negada: { nota: string | null; por: string | null; at: string | null } | null;
}

/** POST de quien pidió el gasto. */
export interface CancelacionPedida {
  id: string;
  proof_id: string;
  camino: CaminoDeCancelacion;
  /** `cancelada` = automática, ya quedó; `pedida` = espera autorización. */
  estado: 'cancelada' | 'pedida';
}

/** Un renglón de la lista de quien autoriza. */
export interface CancelacionEnLista {
  id: string;
  proof_id: string;
  folio_solicitud: string | null;
  sucursal: string | null;
  proveedor: string | null;
  importe: number;
  pidio: string | null;
  motivo: string;
  pedida_at: string;
  status_vale: string | null;
  /** Lo que hará autorizar (o por qué no se puede todavía), leído al armar la lista. */
  plan: PlanDeCancelacion;
  decidida_por: string | null;
  decidida_at: string | null;
  /**
   * `executed` = cancelada; `rejected` = no se autorizó; `pending_approval` = por decidir; `approved` (`[PGP.265]`) =
   * autorizada y todavía sin cerrar: se está cancelando, quedó en duda o le falta el cierre en la Suite (`intento`). Va con
   * las de «por autorizar»: no desaparece de la lista mientras no se cierre.
   */
  estado: 'pending_approval' | 'approved' | 'executed' | 'rejected';
  nota: string | null;
  /** `[PGP.265]` Sólo con `approved`: en qué va. Volver a autorizarla la retoma (lee Kepler y no repite). */
  intento?: IntentoEnLista;
  /**
   * `[PGP.265]` Sólo con el plan `gasto_vivo`: ¿la Suite puede cancelar hoy el gasto en esa sucursal? (interruptor
   * `cancelacion_gasto`, la bandera del servidor y su conexión). Si no, se cancela primero en Kepler.
   */
  gasto_desde_la_suite?: boolean;
  /** DS76: la canceló quien autoriza, sin que se pidiera en la Suite. Entonces `pidio` y `decidida_por` son esa persona. */
  por_quien_autoriza?: boolean;
}

/** `[PGP.265]` En qué va una cancelación autorizada que no se ha cerrado. */
export interface IntentoEnLista {
  /** `en_curso` = hablando con Kepler · `en_duda` = el COMMIT no contestó · `cierre_pendiente` = Kepler quedó, falta la Suite. */
  estado: 'en_curso' | 'en_duda' | 'cierre_pendiente';
  desde: string | null;
  autorizo: string | null;
  motivo: string | null;
}

export interface CancelacionesDeSolicitudes {
  /** Ya firmadas: esperan a quien autoriza (y las autorizadas que no se han cerrado, `approved`). */
  por_autorizar: CancelacionEnLista[];
  /** Ya firmadas y decididas (autorizadas o no) en los últimos `DIAS_CANCELADAS_A_LA_VISTA` días; también las firmadas que canceló quien autoriza (DS76). */
  decididas: CancelacionEnLista[];
  /** Canceladas antes de que nadie las firmara, mismos días: por quien la pidió (automáticas) o por quien autoriza (DS76). */
  sin_aprobar: CancelacionEnLista[];
  dias: number;
}

export interface CancelacionDecidida {
  id: string;
  proof_id: string;
  estado: 'executed' | 'rejected';
  /** Lo que pasó, en una frase («Cancelada en Kepler, folio 0010989»). */
  resultado: string;
}
