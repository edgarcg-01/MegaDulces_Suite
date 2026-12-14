/**
 * `[NE.3.3]` / `[PGP.172]` R1 — **La lista semanal de cheques de nómina**: quién cobra por cheque
 * esta semana, por qué y con qué importe. Primitivo puro: no lee la base ni escribe nada.
 *
 * ── Lo medido antes (2026-12-14, prod en sólo lectura) ─────────────────────────────────────
 *
 * Quién cobra por cheque **no es una lista fija**. De los cheques de nómina que se pudieron
 * atribuir a una persona, las causas son tres: **altas recientes** (todavía sin cuenta: un tercio,
 * con 2 a 27 días de antigüedad), **bajas** (su último pago, días antes de la baja) y **un grupo
 * chico permanente**. El banco no dice de quién es cada cheque, y ningún sistema nuestro sabe quién
 * tiene cuenta. Por eso (D6 (a), firmada por Edgar el 2026-12-14): **la Suite propone y RH
 * confirma**; no sale ningún cheque sin esa confirmación, porque un cheque a quien también va en
 * la dispersión del banco es un pago doble.
 *
 * ── Las reglas ─────────────────────────────────────────────────────────────────────────────
 *
 *  · **En lista**: la persona tiene una vigencia abierta en la lista de RH (alta sin cuenta o
 *    permanente) que cubre el día de pago.
 *  · **Alta reciente**: entró a lo más `DIAS_ALTA_RECIENTE` días antes del pago y no está en la
 *    lista. Es una PROPUESTA: RH la confirma o la descarta.
 *  · **Baja**: su baja cae entre `BAJA_DESDE` y `BAJA_HASTA` días alrededor del pago. Propuesta.
 *  · El importe es el **neto del recibo timbrado** de esa semana (D2): nunca se teclea. Sin recibo
 *    no hay importe, y ese renglón no se puede confirmar.
 *  · Un recibo repetido con el MISMO neto cuenta una vez (`AUD-DAT.41`: la carga duplicada es
 *    idéntica). Con netos DISTINTOS no se elige: se declara y no se confirma.
 *
 * ── Deuda con nombre (ADR-056, ley 5) ──────────────────────────────────────────────────────
 *
 * Las ventanas de días son reglas de negocio escritas en el código. Son sólo para PROPONER —la
 * decisión la toma RH en cada renglón—, así que se quedan como constantes hasta que haya catálogo
 * de reglas de nómina con dueño y vigencia.
 */

import { diasEntreFechas as diasEntre } from '@megadulces/platform-core';

/** Por qué una persona aparece en la lista de cheques de la semana. */
export type MotivoDeCheque = 'en_lista' | 'alta_reciente' | 'baja';

/** El motivo con que RH tiene a alguien en la lista de manera continua. */
export type MotivoEnLista = 'alta_sin_cuenta' | 'permanente';

/** Lo que RH decidió de un renglón de la semana. */
export type DecisionDeCheque = 'confirmada' | 'descartada';

/** El estado de un renglón: lo que espera decisión va primero. */
export type EstadoDeCheque = 'propuesta' | DecisionDeCheque;

/** Por qué un renglón no se puede confirmar todavía. */
export type BloqueoDeCheque = 'sin_recibo' | 'recibos_distintos';

/** Hasta cuántos días después del alta se propone el cheque. Medido: 2 a 27 días. */
export const DIAS_ALTA_RECIENTE = 28;
/** La baja se propone si cae entre 6 días antes y 14 después del pago (medido: 6 días después). */
export const BAJA_DESDE = -6;
export const BAJA_HASTA = 14;

export interface ReciboDeLaSemana {
  employeeCode: string;
  /** Neto pagado del recibo, en centavos de MXN. El neto ya trae descontados ISR e IMSS. */
  netoCentavos: number;
  /** El documento del recibo (`guiddocument`), para recorrer la cifra hasta su origen. */
  documento: string;
}

export interface PersonaDelPadron {
  employeeCode: string;
  nombre: string;
  /** `YYYY-MM-DD` o null si el padrón no lo dice. */
  alta: string | null;
  baja: string | null;
}

export interface VigenciaEnLista {
  employeeCode: string;
  motivo: MotivoEnLista;
  desde: string;
  /** null = sigue vigente. */
  hasta: string | null;
}

export interface DecisionTomada {
  employeeCode: string;
  decision: DecisionDeCheque;
}

export interface EntradaDeLaSemana {
  /** El viernes de pago, `YYYY-MM-DD`. */
  pago: string;
  recibos: readonly ReciboDeLaSemana[];
  padron: readonly PersonaDelPadron[];
  lista: readonly VigenciaEnLista[];
  decisiones: readonly DecisionTomada[];
  /**
   * Altas que RH ya DESCARTÓ en una semana anterior (cobran por banco): no se vuelven a proponer.
   * Sin esto, la misma alta reaparecería hasta cuatro semanas seguidas (ley 13).
   */
  altasYaDescartadas?: readonly string[];
}

export interface RenglonDeCheque {
  employeeCode: string;
  nombre: string;
  motivo: MotivoDeCheque;
  /** Si está en lista, con qué motivo. */
  motivoEnLista: MotivoEnLista | null;
  estado: EstadoDeCheque;
  /** null cuando no hay un único neto: ver `bloqueo`. */
  netoCentavos: number | null;
  documento: string | null;
  bloqueo: BloqueoDeCheque | null;
  /** Días entre el alta y el pago (alta reciente) o entre el pago y la baja (baja). */
  dias: number | null;
}

export interface SemanaDeCheques {
  pago: string;
  renglones: RenglonDeCheque[];
  resumen: {
    propuestas: number;
    confirmadas: number;
    descartadas: number;
    bloqueadas: number;
    /** Suma de los netos CONFIRMADOS, en centavos de MXN. */
    confirmadoCentavos: number;
  };
}

const FECHA = /^\d{4}-\d{2}-\d{2}$/;

function vigenteEl(v: VigenciaEnLista, dia: string): boolean {
  return v.desde <= dia && (v.hasta === null || v.hasta >= dia);
}

/** El neto único de una persona en la semana, o por qué no lo hay. */
function netoDe(recibos: readonly ReciboDeLaSemana[]): Pick<RenglonDeCheque, 'netoCentavos' | 'documento' | 'bloqueo'> {
  if (!recibos.length) return { netoCentavos: null, documento: null, bloqueo: 'sin_recibo' };
  const netos = new Set(recibos.map((r) => r.netoCentavos));
  if (netos.size > 1) return { netoCentavos: null, documento: null, bloqueo: 'recibos_distintos' };
  // El documento se elige de forma estable: el menor, para que repetir dé lo mismo.
  const documento = [...recibos.map((r) => r.documento)].sort()[0];
  return { netoCentavos: recibos[0].netoCentavos, documento, bloqueo: null };
}

const ORDEN_ESTADO: Record<EstadoDeCheque, number> = { propuesta: 0, confirmada: 1, descartada: 2 };

/**
 * Arma la lista de cheques de UNA semana de pago. Determinista: la misma entrada da la misma
 * salida, en el mismo orden (lo que espera decisión primero; luego por nombre).
 */
export function armarSemanaDeCheques(e: EntradaDeLaSemana): SemanaDeCheques {
  if (!FECHA.test(e.pago)) throw new Error(`La fecha de pago no es YYYY-MM-DD: ${e.pago}`);

  const recibosPor = new Map<string, ReciboDeLaSemana[]>();
  for (const r of e.recibos) {
    const ya = recibosPor.get(r.employeeCode);
    if (ya) ya.push(r);
    else recibosPor.set(r.employeeCode, [r]);
  }
  const padron = new Map(e.padron.map((p) => [p.employeeCode, p]));
  const decision = new Map(e.decisiones.map((d) => [d.employeeCode, d.decision]));
  const enLista = new Map<string, VigenciaEnLista>();
  for (const v of e.lista) if (vigenteEl(v, e.pago)) enLista.set(v.employeeCode, v);
  const yaDescartadas = new Set(e.altasYaDescartadas ?? []);

  const renglones = new Map<string, RenglonDeCheque>();
  const agrega = (code: string, motivo: MotivoDeCheque, dias: number | null) => {
    if (renglones.has(code)) return;
    const p = padron.get(code);
    const v = enLista.get(code) ?? null;
    const d = decision.get(code);
    renglones.set(code, {
      employeeCode: code,
      nombre: p?.nombre ?? '',
      motivo,
      motivoEnLista: v?.motivo ?? null,
      estado: d ?? 'propuesta',
      ...netoDe(recibosPor.get(code) ?? []),
      dias,
    });
  };

  // 1. Los que RH ya tiene en lista: aparecen tengan o no recibo (sin recibo se declara).
  for (const code of enLista.keys()) agrega(code, 'en_lista', null);

  // 2. Las propuestas salen de quien cobró esta semana.
  for (const code of recibosPor.keys()) {
    const p = padron.get(code);
    if (!p) continue;
    if (p.baja) {
      const d = diasEntre(e.pago, p.baja);
      if (d >= BAJA_DESDE && d <= BAJA_HASTA) { agrega(code, 'baja', d); continue; }
    }
    if (p.alta) {
      const d = diasEntre(p.alta, e.pago);
      if (d >= 0 && d <= DIAS_ALTA_RECIENTE && !yaDescartadas.has(code)) agrega(code, 'alta_reciente', d);
    }
  }

  // 3. Una decisión sobre alguien que hoy no saldría (p. ej. RH cerró su vigencia después) no se
  //    pierde de vista: se muestra con lo que se decidió.
  for (const d of e.decisiones) agrega(d.employeeCode, 'en_lista', null);

  const lista = [...renglones.values()].sort((a, b) =>
    ORDEN_ESTADO[a.estado] - ORDEN_ESTADO[b.estado]
    || a.nombre.localeCompare(b.nombre, 'es')
    || a.employeeCode.localeCompare(b.employeeCode));

  const resumen = { propuestas: 0, confirmadas: 0, descartadas: 0, bloqueadas: 0, confirmadoCentavos: 0 };
  for (const r of lista) {
    if (r.estado === 'propuesta') resumen.propuestas++;
    if (r.estado === 'confirmada') { resumen.confirmadas++; resumen.confirmadoCentavos += r.netoCentavos ?? 0; }
    if (r.estado === 'descartada') resumen.descartadas++;
    if (r.bloqueo) resumen.bloqueadas++;
  }
  return { pago: e.pago, renglones: lista, resumen };
}

/** Por qué un renglón no admite la confirmación, o null si la admite. Lo usa el servidor. */
export function porQueNoSeConfirma(r: RenglonDeCheque | undefined): string | null {
  if (!r) return 'Esa persona no está en la lista de cheques de esta semana.';
  if (r.bloqueo === 'sin_recibo') return 'No tiene recibo timbrado esta semana: sin recibo no hay importe para el cheque.';
  if (r.bloqueo === 'recibos_distintos') return 'Tiene dos recibos con netos distintos esta semana: hay que aclararlo en NomiPAQ antes del cheque.';
  return null;
}
