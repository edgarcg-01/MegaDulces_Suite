import { abreviaturaDeUnidad, PRESALE_RETURN_REASONS } from '@megadulces/contracts';
import type { PresaleCollected, PresaleReturn, PresaleReturnStatus, PresaleReturnTicketLine } from '@megadulces/contracts';

/** `[MCP.72]` Lo que la pantalla de Devoluciones de clientes arma en texto. Las reglas las decide el servidor. */
const pesos = new Intl.NumberFormat('es-MX', { style: 'currency', currency: 'MXN' });
const numero = new Intl.NumberFormat('es-MX', { maximumFractionDigits: 3 });
export const dinero = (n: number | null | undefined): string => (n == null ? '—' : pesos.format(Number(n)));
export const cantidad = (n: number, unidad: string | null): string => `${numero.format(n)} ${unidad ? abreviaturaDeUnidad(unidad) : ''}`.trim();
export const motivo = (r: Pick<PresaleReturn, 'reason_code' | 'reason_note'>): string => {
  const m = PRESALE_RETURN_REASONS.find((x) => x.code === r.reason_code)?.label ?? 'Otro';
  return r.reason_note ? (r.reason_code === 'otro' ? r.reason_note : `${m}: ${r.reason_note}`) : m;
};

const ESTADO: Record<PresaleReturnStatus, string> = {
  solicitada: 'Por autorizar', autorizada: 'Autorizada', rechazada: 'Rechazada', cancelada: 'Cancelada', cerrada: 'Cerrada',
};
export const estado = (s: PresaleReturnStatus): string => ESTADO[s];

const COBRO: Record<PresaleCollected, string> = {
  efectivo: 'Se cobró en efectivo', transferencia: 'Se cobró por transferencia', mixto: 'Se cobró en efectivo y transferencia',
  otro_medio: 'Se pagó con tarjeta o cheque (todo o en parte)',
  sin_cobrar: 'El cliente no ha pagado', sin_dato: 'No hay registro de su cobro',
};
export const cobro = (c: PresaleCollected): string => COBRO[c];

/** Qué falta en una autorizada, en una línea: lo que la cajera tiene que hacer ahora. */
export function siguiente(r: PresaleReturn): string {
  if (r.status === 'solicitada') return 'Falta el código de la encargada';
  if (r.status !== 'autorizada') return estado(r.status);
  if (r.note) return `Nota ${r.note.folio} lista: falta cerrar`;
  if (!r.kepler_read) return 'No se pudo revisar su nota en Kepler';
  return 'Falta hacer la nota en Kepler';
}

export type Captura = Record<number, { venta: number | null; merma: number | null }>;
const q = (v: number | null | undefined): number => (Number.isFinite(Number(v)) && Number(v) > 0 ? Number(v) : 0);

export function renglonesDe(c: Captura): Array<{ ticket_line: number; quantity: number; destination: 'venta' | 'merma' }> {
  return Object.entries(c).flatMap(([linea, x]) => (['venta', 'merma'] as const)
    .filter((d) => q(x[d]) > 0).map((d) => ({ ticket_line: Number(linea), quantity: q(x[d]), destination: d })));
}

export const dePasada = (l: PresaleReturnTicketLine, c: Captura): boolean => q(c[l.ticket_line]?.venta) + q(c[l.ticket_line]?.merma) > l.available + 1e-6;

/** Para orientar mientras se captura; el importe que vale es el que regresa el servidor al registrar. */
export function importeAproximado(lineas: PresaleReturnTicketLine[], c: Captura): number {
  return lineas.reduce((s, l) => s + (l.available > 0 ? (l.available_amount * (q(c[l.ticket_line]?.venta) + q(c[l.ticket_line]?.merma))) / l.available : 0), 0);
}

export const segundosQueQuedan = (vence: string | null, ahora: number): number => (vence ? Math.max(0, Math.ceil((new Date(vence).getTime() - ahora) / 1000)) : 0);
export const reloj = (s: number): string => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
