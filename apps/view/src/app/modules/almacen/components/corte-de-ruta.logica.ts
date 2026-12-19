/**
 * `[MCP.71] F2b` — La lógica pura de «Corte del turno» en Cajas abiertas (anexo TK de MCP, §22). Sólo dice con palabras lo
 * que el servidor ya decidió: lo esperado y lo contado vienen hechos; aquí no se recalcula ninguna regla del corte.
 */
import type { PresaleRegisterCut, PresaleRegisterCutForm, PresaleRegisterCutLine } from '@megadulces/contracts';
import { motivoHttp, type ErrorHttpLike } from '../shared/http-motivo';

const pesos = new Intl.NumberFormat('es-MX', { style: 'currency', currency: 'MXN' });
const hora = new Intl.DateTimeFormat('es-MX', { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'America/Mexico_City' });

export const FORMAS: Record<PresaleRegisterCutForm, string> = {
  cash: 'Efectivo', card: 'Tarjeta', transfer: 'Transferencia', check: 'Cheque', credit_note: 'Nota de crédito',
};

/** Un monto; lo que no se sabe es «—», nunca $0.00. */
export const dinero = (n: number | null | undefined): string => (n == null ? '—' : pesos.format(Number(n)));

/** Una diferencia con su signo. Cero va sin signo. */
export function diferencia(n: number | null | undefined): string {
  if (n == null) return '—';
  const v = Math.round(Number(n) * 100) / 100;
  if (v === 0) return pesos.format(0);
  return `${v < 0 ? '−' : '+'}${pesos.format(Math.abs(v))}`;
}

export interface Veredicto { tono: 'ok' | 'mal' | 'nota'; titulo: string; lectura: string | null }

/** Arriba, la respuesta: ¿cuadra el efectivo?, y su lectura en una línea. */
export function veredictoDe(c: PresaleRegisterCut): Veredicto {
  const v = c.verdict;
  const efectivo = c.lines.find((l) => l.form === 'cash');
  if (!v.measured || v.difference == null || !efectivo || efectivo.counted == null) {
    return { tono: 'nota', titulo: 'Sin comparar', lectura: v.reason };
  }
  const lectura = `La cajera contó ${dinero(efectivo.counted)} de ${dinero(efectivo.expected)} esperados en efectivo.`;
  const d = Math.round(v.difference * 100) / 100;
  if (d === 0) return { tono: 'ok', titulo: 'Cuadra el efectivo', lectura };
  return { tono: 'mal', titulo: `${d < 0 ? 'Faltan' : 'Sobran'} ${dinero(Math.abs(d))} en efectivo`, lectura };
}

/** Los renglones que se cuentan. La nota de crédito dentro del ticket no se cuenta: va aparte. */
export const renglonesDe = (c: PresaleRegisterCut): PresaleRegisterCutLine[] => c.lines.filter((l) => l.form !== 'credit_note');

export const pagadoConNota = (c: PresaleRegisterCut): number | null => c.lines.find((l) => l.form === 'credit_note')?.expected ?? null;

/** El total de lo que se ve, en centavos. Si un renglón no tiene contado, el total contado tampoco. */
export function totalDe(filas: readonly PresaleRegisterCutLine[]): { expected: number; counted: number | null; difference: number | null } {
  const c = (n: number) => Math.round(n * 100);
  const expected = filas.reduce((a, l) => a + c(l.expected), 0) / 100;
  if (filas.some((l) => l.counted == null || l.difference == null)) return { expected, counted: null, difference: null };
  const counted = filas.reduce((a, l) => a + c(l.counted as number), 0) / 100;
  const difference = filas.reduce((a, l) => a + c(l.difference as number), 0) / 100;
  return { expected, counted, difference };
}

/** Qué hacer, sin repetir lo que ya dice el veredicto. */
export const pasosDe = (c: PresaleRegisterCut): string[] => c.reasons.filter((m) => m !== c.verdict.reason);

/** «2026-12-17T20:01:00Z» → «14:01», en la hora de la sucursal. */
export function horaDe(iso: string | null | undefined): string | null {
  if (!iso) return null;
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? null : hora.format(d);
}

export const errorDeCorte = (e: unknown): string => {
  const err = e as ErrorHttpLike | null;
  return err?.status === 403 ? 'Tu usuario no tiene permiso para revisar el corte en esta sucursal. Pídelo a un administrador.' : motivoHttp(err, 'calcular el corte');
};
