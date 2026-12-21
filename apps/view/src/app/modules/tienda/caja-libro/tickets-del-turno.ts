// `[PDV.SEG]` Devoluciones y reimpresión con registro (Edgar, 2026-12-20: «arranca con devoluciones y la reimpresión
// con registro»). Lo que la caja necesita para las dos, leído de SU libro: los tickets cobrados en el turno abierto, cuántas
// veces se imprimió cada uno y si ya se devolvió.
//
// · D9 del plan (decidido): la primera versión devuelve el ticket ENTERO, del turno abierto y antes del corte, con
//   supervisor. La devolución de otro día sigue en Kepler. Por eso la lista sale de los actos desde que se abrió el turno.
// · Ley R7 del plan: el dinero regresa en la misma forma en que entró. Lo que se pagó en efectivo sale de la gaveta (y
//   baja lo esperado en el corte); lo que se pagó con tarjeta o transferencia se regresa por el banco, con su referencia.
// · PDV.25: toda impresión queda en el libro (`ticket_impreso`, con su número de copia) y el papel dice «COPIA n» desde
//   la segunda. La primera impresión es la original (copia 0).

import type { EventoCaja } from '@megadulces/contracts/pos/protocolo-caja';
import { r2, type LineaCaja } from '../caja-motor';
import type { ClienteTicket } from './clientes-caja';
import { formaPorCodigo } from './formas-de-pago';
import type { Acto } from './libro-caja';

/** Por qué se devuelve: se elige con su número, como al quitar un renglón. */
export const MOTIVOS_DEVOLUCION = ['El cliente lo regresa', 'Producto dañado o caducado', 'Se cobró mal', 'Otro motivo'] as const;

export interface PagoDelTicket {
  /** El código de la forma (`efectivo`, `tarjeta_debito`…), como lo guarda el libro. */
  forma: string;
  aplicado: number;
  referencia: string | null;
}

export interface RenglonDelTicket {
  codigo: string;
  nombre: string;
  unidad: string;
  cantidad: number;
  precio_con_impuestos: number;
  iva_pct: number;
  ieps_pct: number;
  quitado: { motivo: string; quien: string } | null;
}

export interface TicketDelTurno {
  ticket_id: string;
  folio: string;
  /** Hora de la caja, ISO. */
  at: string;
  total: number;
  cliente: ClienteTicket | null;
  renglones: RenglonDelTicket[];
  pagos: PagoDelTicket[];
  /** Cuántas veces se imprimió (`ticket_impreso`). La siguiente impresión es la copia número `impresiones`. */
  impresiones: number;
  devuelto: { motivo: string; at: string } | null;
}

const num = (v: unknown): number => {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
};
const texto = (v: unknown): string => (typeof v === 'string' ? v : '');

/**
 * Los tickets cobrados del turno abierto, del más nuevo al más viejo. Sin turno abierto (el último borde no es
 * `turno_abierto`), ninguno: después del corte no se devuelve en la caja.
 */
export function ticketsDelTurno(eventos: readonly EventoCaja[]): TicketDelTurno[] {
  const orden = [...eventos].sort((a, b) => a.seq - b.seq);
  let i = -1;
  for (let k = orden.length - 1; k >= 0; k--) {
    if (orden[k].kind === 'turno_abierto' || orden[k].kind === 'turno_cerrado' || orden[k].kind === 'corte') { i = k; break; }
  }
  if (i < 0 || orden[i].kind !== 'turno_abierto') return [];
  const porId = new Map<string, TicketDelTurno>();
  for (const e of orden.slice(i + 1)) {
    const p = e.payload as Record<string, unknown>;
    const id = texto(p['ticket_id']);
    if (!id) continue;
    if (e.kind === 'ticket_cerrado') {
      const c = p['cliente'] as { id?: unknown; clave?: unknown; nombre?: unknown; rfc?: unknown } | null | undefined;
      porId.set(id, {
        ticket_id: id, folio: texto(p['folio']), at: e.occurred_at, total: r2(num(p['total_con_impuestos'])),
        cliente: c && texto(c.nombre)
          ? { id: (c.id as string | null) ?? null, clave: (c.clave as string | null) ?? null, nombre: texto(c.nombre), rfc: texto(c.rfc) }
          : null,
        renglones: ((p['renglones'] ?? []) as Record<string, unknown>[]).map((r) => ({
          codigo: texto(r['codigo']), nombre: texto(r['nombre']), unidad: texto(r['unidad']), cantidad: num(r['cantidad']),
          precio_con_impuestos: num(r['precio_con_impuestos']), iva_pct: num(r['iva_pct']), ieps_pct: num(r['ieps_pct']),
          quitado: (r['quitado'] as RenglonDelTicket['quitado']) ?? null,
        })),
        pagos: ((p['pagos'] ?? []) as Record<string, unknown>[]).map((x) => ({
          forma: texto(x['forma']), aplicado: r2(num(x['aplicado'])), referencia: (x['referencia'] as string | null) ?? null,
        })),
        impresiones: 0, devuelto: null,
      });
    } else if (e.kind === 'ticket_impreso') {
      const t = porId.get(id);
      if (t) t.impresiones++;
    } else if (e.kind === 'ticket_devuelto') {
      const t = porId.get(id);
      if (t) t.devuelto = { motivo: texto(p['motivo']), at: e.occurred_at };
    }
  }
  return [...porId.values()].reverse();
}

/** Lo que sale de la gaveta al devolver: lo que se pagó en efectivo (lo aplicado, sin el cambio que ya se entregó). */
export function efectivoDelTicket(t: Pick<TicketDelTurno, 'pagos'>): number {
  return r2(t.pagos.filter((p) => p.forma === 'efectivo').reduce((a, p) => a + p.aplicado, 0));
}

/** Cómo regresa el dinero, forma por forma, en palabras para la cajera. */
export function reembolsosEnPalabras(t: Pick<TicketDelTurno, 'pagos'>): string[] {
  return t.pagos.map((p) => {
    const f = formaPorCodigo(p.forma);
    const imp = '$' + p.aplicado.toLocaleString('es-MX', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    if (!f || p.forma === 'efectivo') return 'Entrega ' + imp + ' en efectivo de la gaveta';
    return (f.tarjeta ? 'Cancela en la terminal el cobro de ' : 'Regresa por transferencia ') + imp + (p.referencia ? ' (ref. ' + p.referencia + ')' : '');
  });
}

/** Por qué este ticket no se puede devolver en la caja; `null` si se puede. */
export function porQueNoSeDevuelve(t: Pick<TicketDelTurno, 'devuelto'>): string | null {
  return t.devuelto ? 'Este ticket ya se devolvió.' : null;
}

/**
 * Los renglones del ticket en la forma que imprime la caja. El precio es el que se cobró (con su mayoreo ya aplicado):
 * la copia dice el mismo total que el original, pero no repite el renglón de ahorro por mayoreo.
 */
export function lineasDelTicket(t: Pick<TicketDelTurno, 'renglones'>): LineaCaja[] {
  return t.renglones.map((r) => ({
    codigo: r.codigo, nombre: r.nombre, unidad: r.unidad, lista: r.precio_con_impuestos, escalera: [],
    ivaPct: r.iva_pct, iepsPct: r.ieps_pct, granel: !Number.isInteger(r.cantidad), cantidad: r.cantidad,
    quitado: r.quitado, presentaciones: [],
  }));
}

/** Lo que dice arriba del papel: la marca, y desde la segunda impresión «COPIA n». */
export function marcaConCopia(marca: string, copia: number): string {
  // Con guion y no con «·»: la impresora usa la tabla PC850, donde «·» no existe y saldría «?».
  return copia > 0 ? marca + ' - COPIA ' + copia : marca;
}

/** `[PDV.SEG]` PDV.25 — Cada impresión del ticket, ANTES de mandarla: la original es la copia 0. */
export function actoTicketImpreso(actor: string, t: { ticket_id: string; folio: string }, copia: number): Acto {
  return { kind: 'ticket_impreso', actor, payload: { practica: true, ticket_id: t.ticket_id, folio: t.folio, copia } };
}

/**
 * `[PDV.SEG]` D9 — La devolución del ticket entero, con supervisor. `reembolsos` dice cómo regresa el dinero, en la misma
 * forma en que entró; `efectivo` es lo que sale de la gaveta (lo descuenta lo esperado del corte).
 */
export function actoTicketDevuelto(actor: string, t: TicketDelTurno, motivo: string): Acto {
  return {
    kind: 'ticket_devuelto', actor, authorized_by: null,
    payload: {
      practica: true, moneda: 'MXN', ticket_id: t.ticket_id, folio: t.folio, motivo, autorizacion: 'pin_sin_validar',
      total_con_impuestos: t.total, efectivo: efectivoDelTicket(t),
      reembolsos: t.pagos.map((p) => ({ forma: p.forma, importe: p.aplicado, referencia: p.referencia })),
    },
  };
}
