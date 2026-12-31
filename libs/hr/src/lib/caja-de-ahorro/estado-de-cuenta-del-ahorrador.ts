/**
 * `[CAH.1.6]` **El estado de cuenta del ahorrador** — funciones PURAS.
 *
 * Dos preguntas que el servidor contesta igual en todos los caminos:
 *
 * 1. **Qué fue cada asiento de la cuenta de una persona.** El libro guarda la referencia del evento
 *    (`event_ref`) y de ella sale qué fue: una semana del recibo, la liquidación de su baja, el reparto
 *    del rendimiento del cierre o la entrega del cierre. ⛔ Antes del cierre (`[CAH.1.5]`) sólo había
 *    semanas y bajas, y el reparto `cah:cierre:<folio>` se leía como «la semana <folio>».
 * 2. **Si una liga del estado de cuenta sirve todavía**: viva, vencida o revocada.
 */
import { CONCEPTO_AHORRO, CONCEPTO_PRESTAMO } from './semana-de-ahorro';

/** Cuántos días sirve una liga del estado de cuenta (Edgar, 2026-12-29). */
export const DIAS_DE_LA_LIGA_DEL_ESTADO_DE_CUENTA = 30;

export type TipoDeAsientoDelAhorrador = 'semana' | 'baja' | 'reparto' | 'cierre' | 'otro';

export interface AsientoDelAhorrador {
  readonly tipo: TipoDeAsientoDelAhorrador;
  /** El sábado de la semana del recibo (sólo `semana`). */
  readonly semana: string | null;
  readonly concepto: '056' | '057' | null;
  /** El folio de la baja (`BCA-…`) o del cierre (`CCA-…`). */
  readonly folio: string | null;
}

const SABADO = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Qué fue un asiento, por su referencia. Las formas (`libs/finance/src/lib/cashbook/identidad.ts`):
 *
 *   cah:<empleado>:<sábado>:<concepto>   una semana del recibo
 *   cah:retiro:<folio>                    la liquidación de una baja
 *   cah:cierre:<folio>                    el reparto del rendimiento (un asiento para todos los socios)
 *   cah:cierre:<folio>:<empleado>         la entrega del cierre a un socio
 *
 * Una reversa se lee por la referencia del asiento que deshace. Lo que no tiene forma conocida es `otro`:
 * se muestra como tal, nunca como una semana.
 */
export function leerAsientoDelAhorrador(ref: string | null | undefined): AsientoDelAhorrador {
  const p = String(ref ?? '').split(':');
  const nada: AsientoDelAhorrador = { tipo: 'otro', semana: null, concepto: null, folio: null };
  if (p[0] !== 'cah') return nada;
  if (p[1] === 'retiro' && p.length === 3 && p[2]) return { ...nada, tipo: 'baja', folio: p[2] };
  if (p[1] === 'cierre' && p.length === 3 && p[2]) return { ...nada, tipo: 'reparto', folio: p[2] };
  if (p[1] === 'cierre' && p.length === 4 && p[2]) return { ...nada, tipo: 'cierre', folio: p[2] };
  if (p.length === 4 && SABADO.test(p[2]) && (p[3] === CONCEPTO_AHORRO || p[3] === CONCEPTO_PRESTAMO)) {
    return { ...nada, tipo: 'semana', semana: p[2], concepto: p[3] };
  }
  return nada;
}

export interface LigaDelEstadoDeCuenta {
  readonly venceEl: Date;
  readonly revocadaEl: Date | null;
}

/** Por qué una liga ya no sirve, o `null` si sirve. La revocada gana a la vencida: lo hizo una persona. */
export function porQueNoSirveLaLiga(l: LigaDelEstadoDeCuenta, ahora: Date): 'revocada' | 'vencida' | null {
  if (l.revocadaEl) return 'revocada';
  if (ahora.getTime() >= l.venceEl.getTime()) return 'vencida';
  return null;
}

/** Cuándo vence una liga generada ahora. */
export function venceLaLiga(ahora: Date, dias = DIAS_DE_LA_LIGA_DEL_ESTADO_DE_CUENTA): Date {
  return new Date(ahora.getTime() + dias * 86_400_000);
}
