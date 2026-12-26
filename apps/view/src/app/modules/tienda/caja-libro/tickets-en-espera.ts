/**
 * `[PDV.ESP]` Tickets en espera (Edgar, 2026-12-23): mientras un cliente junta su dinero, la caja cobra a otro.
 *
 * Lo que no se negocia:
 *  · En espera NO se entrega la mercancía; al cobrarlo sale su ticket.
 *  · Un ticket que estuvo en espera se cobra. Cancelarlo, o quitarle un producto, lo autoriza la encargada, y queda marcado
 *    en el libro (`de_espera`) para que Prevención lo vea en las excepciones de la caja.
 *  · No hay corte con tickets en espera.
 *
 * Se guardan en el equipo, por sucursal; la hora y la cajera, en el libro. El que mande es el libro: uno ya cobrado o
 * cancelado no vuelve de la espera.
 */
import { r2, totalesCaja, type LineaCaja } from '../caja-motor';
import type { Acto } from './libro-caja';
import { MONEDA } from './actos-caja';
import { asentadoEnElLibro, leerTicketEnCurso, type TicketEnCurso } from './ticket-en-curso';

/** Cuántos caben: uno (Edgar, 2026-12-24). Un equipo que ya tenía más los conserva y los cobra; no agrega otro. */
export const ESPERA_MAX = 1;
/** A partir de aquí la caja lo señala. */
export const ESPERA_LARGA_MS = 10 * 60_000;

export interface TicketEnEspera<P = unknown, C = unknown, R = unknown> {
  /** Cuándo se puso en espera (ISO). */
  desde: string;
  ticket: TicketEnCurso<P, C, R>;
}

export function claveEnEspera(sucursal: string): string {
  return 'md.caja.en-espera.' + sucursal;
}

/** Lee lo guardado. Lo que no tenga la forma completa de un ticket de esta sucursal se ignora; repetido, cuenta una vez. */
export function leerEnEspera<P = unknown, C = unknown, R = unknown>(raw: string | null, sucursal: string): TicketEnEspera<P, C, R>[] {
  if (!raw) return [];
  let v: unknown;
  try { v = JSON.parse(raw); } catch { return []; }
  if (!Array.isArray(v)) return [];
  const out: TicketEnEspera<P, C, R>[] = [];
  for (const x of v as { desde?: unknown; ticket?: unknown }[]) {
    const ticket = x && typeof x === 'object' ? leerTicketEnCurso<P, C, R>(JSON.stringify(x.ticket ?? null), sucursal) : null;
    if (!ticket || typeof x.desde !== 'string' || Number.isNaN(Date.parse(x.desde))) continue;
    if (out.some((y) => y.ticket.ticket_id === ticket.ticket_id)) continue;
    out.push({ desde: x.desde, ticket: { ...ticket, estado: 'venta', de_espera: true } });
  }
  return out;
}

/** Por qué este ticket no puede quedar en espera, o `null` si puede. */
export function porQueNoEspera(t: { vivos: number; pagos: number; refPendiente: boolean; esperando: number }): string | null {
  if (t.pagos > 0 || t.refPendiente) return 'Este ticket ya tiene un pago: termina de cobrarlo, no puede quedar en espera.';
  if (!t.vivos) return 'El ticket está vacío: no hay qué poner en espera.';
  if (t.esperando >= ESPERA_MAX) return 'Ya hay ' + (t.esperando === 1 ? '1 ticket' : t.esperando + ' tickets') + ' en espera y sólo cabe uno: cobra el que tienes en pantalla.';
  return null;
}

/** Los que siguen esperando según el libro: el que ya se cobró o se canceló (en otra pestaña, o antes de recargar) sale. */
export function losQueEsperan<T extends TicketEnEspera>(lista: readonly T[], eventos: readonly { kind: string; payload: unknown }[] | null): T[] {
  return eventos ? lista.filter((x) => !asentadoEnElLibro(x.ticket.ticket_id, eventos)) : [...lista];
}

/** El número del siguiente ticket: después del más alto que se usó, aunque se retome uno anterior de la espera. */
export function numeroSiguiente(actual: number, tope: number, enEspera: readonly TicketEnEspera[]): number {
  return Math.max(actual, tope, ...enEspera.map((x) => x.ticket.numero)) + 1;
}

export function minutosEnEspera(desde: string, ahora: number): number {
  return Math.max(0, Math.floor((ahora - Date.parse(desde)) / 60_000));
}

/** Para reconocer de quién es: sus primeros productos y cuántos más. */
export function productosDeLaEspera(lineas: readonly LineaCaja[], n = 2): string {
  const vivos = lineas.filter((l) => !l.quitado);
  const mas = vivos.length - n;
  return vivos.slice(0, n).map((l) => l.nombre).join(', ') + (mas > 0 ? ' y ' + mas + ' más' : '');
}

function acto(kind: 'ticket_en_espera' | 'ticket_retomado', actor: string, ticketId: string, folio: string, lineas: LineaCaja[], extra: Record<string, unknown> = {}): Acto {
  return {
    kind, actor,
    payload: {
      practica: true, moneda: MONEDA, ticket_id: ticketId, folio, total_con_impuestos: r2(totalesCaja(lineas).total),
      productos: lineas.filter((l) => !l.quitado).length, ...extra,
    },
  };
}

export function actoTicketEnEspera(actor: string, ticketId: string, folio: string, lineas: LineaCaja[]): Acto {
  return acto('ticket_en_espera', actor, ticketId, folio, lineas);
}

export function actoTicketRetomado(actor: string, ticketId: string, folio: string, lineas: LineaCaja[], minutos: number): Acto {
  return acto('ticket_retomado', actor, ticketId, folio, lineas, { minutos });
}

/** Marca el acto de quitar o cancelar de un ticket que estuvo en espera: es el incidente que ve Prevención. */
export function marcarDeEspera(a: Acto, deEspera: boolean): Acto {
  return deEspera ? { ...a, payload: { ...a.payload, de_espera: true } } : a;
}
