/**
 * `[PDV.TPV]` El enchufe de la terminal bancaria (pedido de Edgar, 2026-12-14: «dejemos todo listo para poder mantener
 * esa conexión con las terminales»). La caja cobra con tarjeta por esta interfaz; hoy no hay terminal conectada
 * (`SIN_TERMINAL`) y la caja pide la referencia a mano.
 *
 * Cuando BBVA (Total POS) o Banorte (Interredes / Payworks) den su documentación, la terminal se conecta con un
 * **agente local** en la computadora de la caja (el mismo de la gaveta y la impresora, D-I3): el navegador no habla con
 * un pinpad ni con un socket local. Esa implementación es una capa que **traduce y no decide** (ley 7): manda el importe,
 * devuelve lo que contestó la terminal, y nada más.
 *
 * ⛔ Lo que la caja NO confía a la terminal: el importe. Si la terminal aprueba otro importe que el pedido, el cobro no
 * se aplica (`pagoDesdeTerminal`): un peso cobrado de más o de menos no se esconde en el ticket (ley 4).
 */
import { InjectionToken } from '@angular/core';
import { formaPorCodigo, type FormaDePago } from './formas-de-pago';

export interface CobroEnTerminal {
  importe: number;
  ticketId: string;
  folio: string;
}

/** Lo que la terminal dice de un cobro aprobado. Crédito o débito lo dice ella, no la cajera. */
export interface DatosTerminal {
  forma: 'tarjeta_credito' | 'tarjeta_debito';
  autorizacion: string;
  /** Referencia de la operación, si la terminal la da aparte de la autorización. */
  referencia: string | null;
  ultimos4: string | null;
  /** Identificador de la terminal y su afiliación: es lo que liga el cobro con el abono del banco. */
  terminal: string;
  afiliacion: string | null;
  importe: number;
}

export type RespuestaTerminal = ({ aprobado: true } & DatosTerminal) | { aprobado: false; motivo: string };

export interface TerminalDePago {
  /** Para el aviso y el libro: «manual», «bbva-total-pos», «banorte-interredes»… */
  readonly nombre: string;
  /** Si hay una terminal conectada y contesta ahora. Sin ella, la caja pide la referencia a mano. */
  disponible(): Promise<boolean>;
  cobrar(c: CobroEnTerminal): Promise<RespuestaTerminal>;
}

/** Hoy: ninguna terminal conectada. La caja cobra en la terminal suelta y teclea la referencia. */
export const SIN_TERMINAL: TerminalDePago = {
  nombre: 'manual',
  disponible: async () => false,
  cobrar: async () => ({ aprobado: false, motivo: 'No hay terminal conectada a esta caja.' }),
};

export const TERMINAL_DE_PAGO = new InjectionToken<TerminalDePago>('TERMINAL_DE_PAGO', { providedIn: 'root', factory: () => SIN_TERMINAL });

/**
 * El pago que sale de una respuesta aprobada, o el motivo por el que no se aplica. La forma (crédito o débito) es la que
 * dice la terminal; la referencia guardada es la autorización.
 */
export function pagoDesdeTerminal(r: RespuestaTerminal, pedido: number):
  | { ok: true; forma: FormaDePago; referencia: string; datos: DatosTerminal }
  | { ok: false; motivo: string } {
  if (!r.aprobado) return { ok: false, motivo: r.motivo || 'La terminal no aprobó el cobro.' };
  if (Math.round(r.importe * 100) !== Math.round(pedido * 100)) {
    return { ok: false, motivo: 'La terminal aprobó $' + r.importe.toFixed(2) + ' y se pidió $' + pedido.toFixed(2) + ': no se aplica. Avisa a Sistemas.' };
  }
  const forma = formaPorCodigo(r.forma);
  if (!forma || !forma.tarjeta) return { ok: false, motivo: 'La terminal contestó una forma de pago desconocida: ' + r.forma + '.' };
  if (!r.autorizacion?.trim()) return { ok: false, motivo: 'La terminal aprobó sin número de autorización: no se aplica.' };
  const { aprobado: _a, ...datos } = r;
  return { ok: true, forma, referencia: r.autorizacion.trim().toUpperCase(), datos };
}
