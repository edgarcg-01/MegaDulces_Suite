/**
 * [PDV.SEG] Ningún ticket se pierde (pedido de Edgar, 2026-12-22).
 *
 * Hasta hoy el ticket que se está armando vivía sólo en la pantalla: una recarga, un navegador cerrado o una sesión
 * vencida a media venta obligaban a escanear todo otra vez. El turno, el folio y los tickets cobrados ya sobrevivían
 * (están en el libro del equipo); el ticket en curso no.
 *
 * Aquí, lo que se guarda en el equipo y cómo se decide qué hacer al volver. La regla que no se negocia: un ticket que
 * el libro ya asentó como cobrado NO se vuelve a cobrar, y uno que ya se canceló no revive.
 */
import type { LineaCaja } from '../caja-motor';

export type EstadoTicket = 'venta' | 'cobro' | 'cobrado';

/** Lo que se guarda. `P` y `C` son el pago y el cliente de la pantalla: aquí sólo viajan. */
export interface TicketEnCurso<P = unknown, C = unknown, R = unknown> {
  v: 1;
  sucursal: string;
  ticket_id: string;
  numero: number;
  folio: string;
  lineas: LineaCaja[];
  pagos: P[];
  cliente: C | null;
  estado: EstadoTicket;
  /** Cobro con tarjeta o transferencia que espera la referencia de su comprobante. */
  ref_pendiente: R | null;
  /** El código del QR de factura del ticket cobrado (sólo en este equipo). */
  token_factura: string | null;
  /** Cuántas veces se imprimió: desde la segunda sale «COPIA n». */
  impresiones: number;
  guardado_at: string;
}

export function claveTicketEnCurso(sucursal: string): string {
  return 'md.caja.ticket-en-curso.' + sucursal;
}

/** Un ticket sin renglones, sin pagos y en venta no es trabajo: no se guarda (y lo guardado se borra). */
export function hayQueGuardar(t: Pick<TicketEnCurso, 'lineas' | 'pagos' | 'estado' | 'ref_pendiente'>): boolean {
  return t.lineas.length > 0 || t.pagos.length > 0 || t.estado !== 'venta' || !!t.ref_pendiente;
}

/** Lee lo guardado. Cualquier cosa que no sea un ticket de esta sucursal con su forma completa se ignora (null). */
export function leerTicketEnCurso<P = unknown, C = unknown, R = unknown>(raw: string | null, sucursal: string): TicketEnCurso<P, C, R> | null {
  if (!raw) return null;
  let t: Partial<TicketEnCurso<P, C, R>>;
  try { t = JSON.parse(raw); } catch { return null; }
  if (!t || typeof t !== 'object' || t.v !== 1 || t.sucursal !== sucursal) return null;
  if (typeof t.ticket_id !== 'string' || !t.ticket_id || typeof t.folio !== 'string' || !t.folio) return null;
  if (!Number.isInteger(t.numero) || (t.numero as number) < 1) return null;
  if (!Array.isArray(t.lineas) || !Array.isArray(t.pagos)) return null;
  if (t.estado !== 'venta' && t.estado !== 'cobro' && t.estado !== 'cobrado') return null;
  const lineasBien = t.lineas.every((l) => l && typeof l.codigo === 'string' && typeof l.cantidad === 'number' && Number.isFinite(l.cantidad) && typeof l.lista === 'number');
  if (!lineasBien) return null;
  return {
    v: 1, sucursal, ticket_id: t.ticket_id, numero: t.numero as number, folio: t.folio, lineas: t.lineas, pagos: t.pagos,
    cliente: t.cliente ?? null, estado: t.estado, ref_pendiente: t.ref_pendiente ?? null, token_factura: t.token_factura ?? null,
    impresiones: Number.isInteger(t.impresiones) && (t.impresiones as number) > 0 ? (t.impresiones as number) : 0,
    guardado_at: typeof t.guardado_at === 'string' ? t.guardado_at : '',
  };
}

/**
 * Un ticket ya cobrado se guarda para que F9 lo siga imprimiendo con su QR tras una recarga. Pasadas 2 horas ya no se
 * muestra al abrir: está en el libro y F2 lo reimprime.
 */
export const COBRADO_SE_MUESTRA_MS = 2 * 60 * 60 * 1000;

export function cobradoViejo(t: Pick<TicketEnCurso, 'estado' | 'guardado_at'>, ahora: number): boolean {
  if (t.estado !== 'cobrado') return false;
  const at = Date.parse(t.guardado_at);
  return !Number.isFinite(at) || ahora - at > COBRADO_SE_MUESTRA_MS;
}

/** Lo que el libro del equipo dice de ese ticket: lo asentado manda sobre lo guardado en la pantalla. */
export function asentadoEnElLibro(ticketId: string, eventos: readonly { kind: string; payload: unknown }[]): 'cerrado' | 'cancelado' | null {
  let r: 'cerrado' | 'cancelado' | null = null;
  for (const e of eventos) {
    const p = e.payload as Record<string, unknown> | null;
    if (!p || p['ticket_id'] !== ticketId) continue;
    if (e.kind === 'ticket_cancelado') return 'cancelado';
    if (e.kind === 'ticket_cerrado') r = 'cerrado';
  }
  return r;
}

export type Recuperacion =
  | { accion: 'retomar'; aviso: string }
  | { accion: 'cobrado'; aviso: string }
  | { accion: 'descartar'; aviso: string };

/**
 * Qué hacer con el ticket guardado. `eventos` = los del turno en el libro; `null` = no se pudo leer o la caja no tiene
 * libro (entonces nada está asentado y se retoma).
 */
export function decidirRecuperacion(
  t: Pick<TicketEnCurso, 'ticket_id' | 'folio' | 'lineas' | 'pagos' | 'estado'>,
  eventos: readonly { kind: string; payload: unknown }[] | null,
): Recuperacion {
  const asentado = eventos ? asentadoEnElLibro(t.ticket_id, eventos) : null;
  if (asentado === 'cancelado') return { accion: 'descartar', aviso: 'El ticket ' + t.folio + ' ya se había cancelado: empieza uno nuevo.' };
  if (asentado === 'cerrado' || t.estado === 'cobrado') {
    return { accion: 'cobrado', aviso: 'El ticket ' + t.folio + ' ya está cobrado: no se cobra otra vez. F9 lo imprime; escanea para el siguiente.' };
  }
  const vivos = t.lineas.filter((l) => !l.quitado).length;
  const productos = vivos === 1 ? '1 producto' : vivos + ' productos';
  const conPagos = t.pagos.length ? ' Ya lleva pagos anotados: no los cobres otra vez.' : '';
  return { accion: 'retomar', aviso: 'Recuperé el ticket ' + t.folio + ' que quedó sin cobrar, con ' + productos + '. Sigue donde ibas.' + conPagos };
}
