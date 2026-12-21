/**
 * `[PDV.AUT]` AUT.2 — El turno de la caja sale de SU libro, no de Kepler (decisión DI y DT1, 2026-12-15).
 *
 * El turno abierto se reconstruye de los actos guardados en el equipo: el último `turno_abierto` sin un `corte` ni un
 * `turno_cerrado` después. Así una recarga de la pantalla no pierde el fondo ni los retiros (antes vivían sólo en
 * memoria), y lo esperado en la gaveta se calcula siempre con lo mismo que quedó escrito.
 *
 * El dinero va con impuestos, en MXN, como lo cobra la caja.
 */
import type { EventoCaja, TipoEventoCaja } from '@megadulces/contracts/pos/protocolo-caja';
import { r2 } from '../caja-motor';
import { limiteDelActo, type LimiteDelTurno } from './limite-gaveta';

/** Los actos que abren o cierran un turno. Un `corte` también lo cierra: si `turno_cerrado` no alcanzó a guardarse, no se cuenta dos veces. */
export const BORDES_DE_TURNO: readonly TipoEventoCaja[] = ['turno_abierto', 'turno_cerrado', 'corte'];

export interface RetiroDelTurno {
  folio: string;
  monto: number;
  /** Hora del equipo, con su zona (la del acto). */
  at: string;
}

export interface TurnoDelLibro {
  /** Consecutivo del `turno_abierto`: desde ahí el libro no se poda mientras el turno siga abierto. */
  seq: number;
  /** Cuándo se abrió (hora del equipo, con zona). */
  abierto_at: string;
  /** Quién abrió el turno: a ella se le atribuye el corte (DT3: un turno, una cajera). */
  cajera: string;
  fondo: number;
  retiros: RetiroDelTurno[];
  /** Efectivo que se quedó en la gaveta por los tickets cobrados: lo aplicado en efectivo (el cambio ya va descontado). */
  efectivo_cobrado: number;
  /** `[PDV.SEG]` D9 — Lo que salió de la gaveta al devolver tickets pagados en efectivo (`ticket_devuelto.payload.efectivo`). */
  efectivo_devuelto: number;
  /** `[PDV.AUT]` AUT.3 (DL4): el límite de gaveta que regía al abrir el turno; null si no había (o es anterior a AUT.3). */
  limite: LimiteDelTurno | null;
}

function numero(v: unknown): number {
  const n = Number(v);
  return Number.isFinite(n) ? n : NaN;
}

/**
 * Arma el turno abierto con los eventos que van DESDE el último borde de turno (inclusive), en orden de consecutivo.
 * Devuelve null si no hay turno abierto: sin eventos, o si el último borde lo cierra.
 *
 * ⛔ Un monto que no es número frena: se lanza, no se suma como cero. Un esperado inventado es peor que ninguno.
 */
export function turnoDelLibro(eventos: readonly EventoCaja[]): TurnoDelLibro | null {
  const orden = [...eventos].sort((a, b) => a.seq - b.seq);
  let i = -1;
  for (let k = orden.length - 1; k >= 0; k--) if (BORDES_DE_TURNO.includes(orden[k].kind)) { i = k; break; }
  if (i < 0 || orden[i].kind !== 'turno_abierto') return null;
  const ab = orden[i];
  const fondo = numero((ab.payload as { fondo?: unknown }).fondo);
  if (Number.isNaN(fondo)) throw new Error('El turno ' + ab.seq + ' no dice su fondo.');
  const limite = limiteDelActo((ab.payload as { limite_gaveta?: unknown }).limite_gaveta);
  const t: TurnoDelLibro = { seq: ab.seq, abierto_at: ab.occurred_at, cajera: ab.actor, fondo, retiros: [], efectivo_cobrado: 0, efectivo_devuelto: 0, limite };
  for (const e of orden.slice(i + 1)) {
    if (e.kind === 'retiro') {
      const p = e.payload as { folio?: unknown; monto?: unknown };
      const monto = numero(p.monto);
      if (Number.isNaN(monto)) throw new Error('El retiro ' + e.seq + ' no dice su monto.');
      t.retiros.push({ folio: String(p.folio ?? ''), monto, at: e.occurred_at });
    } else if (e.kind === 'ticket_devuelto') {
      const d = numero((e.payload as { efectivo?: unknown }).efectivo ?? 0);
      if (Number.isNaN(d)) throw new Error('La devolución ' + e.seq + ' no dice cuánto efectivo salió.');
      t.efectivo_devuelto = r2(t.efectivo_devuelto + d);
    } else if (e.kind === 'ticket_cerrado') {
      const pagos = ((e.payload as { pagos?: unknown }).pagos ?? []) as { forma?: unknown; aplicado?: unknown }[];
      for (const p of pagos) {
        if (p.forma !== 'efectivo') continue;
        const a = numero(p.aplicado);
        if (Number.isNaN(a)) throw new Error('El ticket ' + e.seq + ' trae un pago en efectivo sin importe.');
        t.efectivo_cobrado = r2(t.efectivo_cobrado + a);
      }
    }
  }
  return t;
}

/** Lo que debe haber en la gaveta: fondo + efectivo cobrado − efectivo devuelto − retiros. */
export function esperadoEnGaveta(t: Pick<TurnoDelLibro, 'fondo' | 'efectivo_cobrado' | 'retiros'> & { efectivo_devuelto?: number }): number {
  return r2(t.fondo + t.efectivo_cobrado - (t.efectivo_devuelto ?? 0) - t.retiros.reduce((a, x) => a + x.monto, 0));
}

/**
 * Hasta qué consecutivo se puede podar la copia local: nunca el turno abierto, porque de ahí sale lo esperado del
 * corte. Sin turno abierto, la marca que dio la central.
 */
export function marcaDePoda(marca: number, abierto: Pick<TurnoDelLibro, 'seq'> | null): number {
  return abierto ? Math.min(marca, abierto.seq - 1) : marca;
}
