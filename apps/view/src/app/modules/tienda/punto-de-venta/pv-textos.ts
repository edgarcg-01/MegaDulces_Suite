import { warehouseName } from '@megadulces/contracts';
import type {
  ActoPorRevisar, AutorizoEnPanel, CajaDelPanel, EstadoTicket, PanelResumen, TurnoDeCaja, TurnoDelPanel,
} from '@megadulces/contracts/pos/panel-caja';
import { formaPorCodigo } from '../caja-libro/formas-de-pago';

/** `[PDV.PV]` DM — Los textos de «Punto de venta». Sin pantalla, para poder probarlos. */

const TZ = 'America/Mexico_City';
const MXN = new Intl.NumberFormat('es-MX', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const HORA = new Intl.DateTimeFormat('es-MX', { timeZone: TZ, hour: 'numeric', minute: '2-digit', hourCycle: 'h23' });
const DIA = new Intl.DateTimeFormat('es-MX', { timeZone: TZ, day: 'numeric', month: 'short' });
const FECHA = new Intl.DateTimeFormat('en-CA', { timeZone: TZ });

export const dinero = (n: number): string => (n < 0 ? '−' : '') + '$' + MXN.format(Math.abs(n));
export const fechaMx = (d: Date | string): string => FECHA.format(new Date(d));
export const horaMx = (at: string): string => HORA.format(new Date(at));
export const diaMx = (at: string): string => DIA.format(new Date(at)).replace('.', '').replace(' de ', ' ');
export const cuantos = (n: number, uno: string, varios: string): string => `${n.toLocaleString('es-MX')} ${n === 1 ? uno : varios}`;

/** Con un solo día basta la hora, si el acto es de ese día; si no, el día va delante. */
export const cuandoFue = (at: string, p: { desde: string; hasta: string }): string =>
  (p.desde === p.hasta && fechaMx(at) === p.desde ? '' : diaMx(at) + ', ') + horaMx(at);

const dias = (p: { desde: string; hasta: string }): number => Math.round((Date.parse(p.hasta) - Date.parse(p.desde)) / 86_400_000) + 1;
export const enPeriodo = (p: { desde: string; hasta: string }): string => (p.desde === p.hasta ? 'hoy' : `en ${dias(p)} días`);
export const contraAntes = (r: Pick<PanelResumen, 'desde' | 'hasta' | 'vendido_antes'>): string =>
  (r.desde === r.hasta ? 'ayer a esta hora, ' : `los ${dias(r)} días anteriores, `) + dinero(r.vendido_antes);

export const forma = (c: string): string => formaPorCodigo(c)?.etiqueta ?? c;
export const formas = (l: readonly string[]): string => l.map(forma).join(' y ') || 'No se cobró';
export const ESTADO: Record<EstadoTicket, { t: string; tono: 'secondary' | 'danger' | 'warn' }> = {
  cobrado: { t: 'Cobrado', tono: 'secondary' }, cancelado: { t: 'Cancelado', tono: 'danger' }, devuelto: { t: 'Devuelto', tono: 'warn' },
};

export const nombreCaja = (c: { warehouse_code: string; caja: string }): string => `${warehouseName(c.warehouse_code)} · ${c.caja}`;
export const quien = (c: { cajera: string; cajera_nombre: string | null }): string => c.cajera_nombre || c.cajera;

/** Quién autorizó. Lo que nadie pudo comprobar se dice: un nombre sin comprobar se leería como un hecho. */
export function quienAutorizo(a: Partial<AutorizoEnPanel> | null | undefined): string {
  if (!a?.comprobada) return 'No quedó registrado quién autorizó';
  if (a.comprobada === 'nadie') return a.a_distancia ? 'Dice «a distancia» y nadie la autorizó' : 'PIN sin comprobar';
  return `Autorizó ${a.a_distancia ? 'a distancia ' : ''}${a.autorizo ?? 'alguien sin nombre'}${a.comprobada === 'caja' ? ' (comprobado sin conexión)' : ''}`;
}

/** El estado del último turno de una caja, hoy. */
export function turnoDeCaja(t: TurnoDeCaja | null, hoy: string): { que: string; detalle: string } {
  if (!t) return { que: 'Nunca ha abierto turno', detalle: '' };
  const n = quien(t);
  const aLas = (at: string) => (fechaMx(at) === hoy ? 'las ' + horaMx(at) : 'el ' + diaMx(at) + ', ' + horaMx(at));
  if (!t.cerrado_at) return { que: 'Abierto desde ' + aLas(t.abierto_at), detalle: n };
  if (fechaMx(t.cerrado_at) === hoy) return { que: 'Cerrado a ' + aLas(t.cerrado_at), detalle: n };
  return { que: 'Sin turno hoy', detalle: `Último: ${n}, ${diaMx(t.cerrado_at)}` };
}

export const horasDelTurno = (t: TurnoDeCaja, p: { desde: string; hasta: string }): string =>
  cuandoFue(t.abierto_at, p) + (t.cerrado_at ? ' a ' + (fechaMx(t.cerrado_at) === fechaMx(t.abierto_at) ? horaMx(t.cerrado_at) : diaMx(t.cerrado_at) + ', ' + horaMx(t.cerrado_at)) : ', sigue abierto');

/** Lo que dice la columna «Diferencia», con palabras cuando no hay cifra. */
export function diferencia(t: Pick<TurnoDelPanel, 'cerrado_at' | 'sin_corte' | 'diferencia'>): string {
  if (t.diferencia !== null) return t.diferencia === 0 ? 'Cuadró' : dinero(t.diferencia);
  return t.sin_corte ? 'Se cerró sin contar' : 'Sin contar';
}

export interface PorRevisar {
  clave: string; que: string; monto: string; donde: string; at: string;
  device: string; seq: number;
  /** El ticket que se abre; `null` abre el turno. */
  ticket: string | null;
}

function queHizo(a: ActoPorRevisar): string {
  switch (a.kind) {
    case 'ticket_cancelado': return a.de_espera ? 'Ticket en espera cancelado' : 'Ticket cancelado';
    case 'ticket_devuelto': return 'Ticket devuelto';
    case 'renglon_quitado': return a.accion === 'bajar' ? 'Una pieza quitada del ticket' : 'Producto quitado del ticket';
    case 'ticket_impreso': return 'Copia de un ticket impresa';
    case 'ticket_en_espera': return 'Ticket en espera sin cobrar';
    case 'gaveta_sensor': return 'La gaveta se quedó sin sensor';
    default: return a.motivo === 'retiro' ? 'Gaveta abierta para un retiro que no se hizo' : a.motivo === 'arqueo' ? 'Gaveta abierta para un corte que no se entregó' : 'Gaveta abierta sin venta';
  }
}

/** Los actos y los cortes que no cuadraron en una sola lista, lo más nuevo primero. */
export function porRevisar(r: Pick<PanelResumen, 'actos' | 'cortes_por_revisar' | 'cajas'>): PorRevisar[] {
  const caja = new Map(r.cajas.map((c: CajaDelPanel) => [c.device_id, c.nombre]));
  const actos = r.actos.map((a): PorRevisar => ({
    clave: a.device_id + a.seq, que: queHizo(a), monto: a.importe_con_impuestos == null ? '' : dinero(a.importe_con_impuestos), at: a.occurred_at, device: a.device_id, seq: a.seq,
    donde: [warehouseName(a.warehouse_code), caja.get(a.device_id), a.folio || a.nombre || a.actor, a.autorizacion_comprobada === 'nadie' ? 'autorización sin comprobar' : ''].filter(Boolean).join(' · '),
    // Un ticket en espera que nadie cobró todavía no es un ticket: se abre su turno.
    ticket: a.kind.startsWith('gaveta') || a.kind === 'ticket_en_espera' ? null : a.ticket_id,
  }));
  const cortes = r.cortes_por_revisar.map((t): PorRevisar => ({
    clave: t.device_id + 'corte' + t.seq, que: (t.diferencia ?? 0) < 0 ? 'Faltó efectivo en el corte' : 'Sobró efectivo en el corte', monto: dinero(Math.abs(t.diferencia ?? 0)),
    donde: nombreCaja(t) + ' · ' + quien(t), at: t.cerrado_at ?? t.abierto_at, device: t.device_id, seq: t.seq, ticket: null,
  }));
  return [...actos, ...cortes].sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
}
