/**
 * `[PDV.R1b]` Qué escribe la caja en su libro por cada acto de la pantalla. Funciones puras: reciben lo que la
 * pantalla ya tiene y devuelven el acto; `LibroCajaService.anotar` lo sella y lo guarda.
 *
 * ⛔ Todo acto de la caja de práctica lleva `practica: true`. El traductor a Kepler (R4) no manda a Kepler nada que lo
 * traiga: una venta de práctica nunca es una venta.
 *
 * El dinero va con impuestos (`*_con_impuestos`, MXN), que es como lo cobra la caja; la cantidad, con su unidad.
 */
import { importeRenglon, precioRenglon, r2, type LineaCaja } from '../caja-motor';
import type { Acto } from './libro-caja';

export const MONEDA = 'MXN';

export interface PagoActo { forma: string; recibido: number; aplicado: number; cambio: number }

function renglon(l: LineaCaja) {
  return {
    codigo: l.codigo,
    nombre: l.nombre,
    unidad: l.unidad,
    cantidad: l.cantidad,
    precio_con_impuestos: r2(precioRenglon(l).precio),
    importe_con_impuestos: r2(importeRenglon(l)),
    iva_pct: l.ivaPct,
    ieps_pct: l.iepsPct,
    quitado: l.quitado ? { motivo: l.quitado.motivo, quien: l.quitado.quien } : null,
  };
}

/** Billetes por su valor y cuántos; las monedas, por su importe (así se cuentan en la caja). */
export interface Billetes { valor: number; cantidad: number }

export function actoTurnoAbierto(actor: string, fondo: number, billetes: Billetes[], monedasImporte: number): Acto {
  return { kind: 'turno_abierto', actor, payload: { practica: true, moneda: MONEDA, fondo: r2(fondo), billetes, monedas_importe: r2(monedasImporte) } };
}

export function actoTurnoCerrado(actor: string, motivo: string): Acto {
  return { kind: 'turno_cerrado', actor, payload: { practica: true, motivo } };
}

/** Un renglón que se quitó o se bajó en uno. `inmediata`: en los 15 s del escaneo, sin supervisor. */
export function actoRenglonQuitado(
  actor: string, ticketId: string, folio: string, l: LineaCaja,
  r: { accion: 'quitar' | 'bajar'; motivo: string; inmediata: boolean },
): Acto {
  return {
    kind: 'renglon_quitado', actor, authorized_by: null,
    payload: {
      practica: true, moneda: MONEDA, ticket_id: ticketId, folio, accion: r.accion, motivo: r.motivo,
      // En la práctica el PIN del supervisor no se valida: no hay a quién atribuirle la autorización.
      autorizacion: r.inmediata ? 'correccion_inmediata' : 'pin_sin_validar',
      renglon: renglon(l),
    },
  };
}

export function actoTicketCerrado(actor: string, ticketId: string, folio: string, lineas: LineaCaja[], total: number, pagos: PagoActo[]): Acto {
  return {
    kind: 'ticket_cerrado', actor,
    payload: {
      practica: true, moneda: MONEDA, ticket_id: ticketId, folio,
      total_con_impuestos: r2(total),
      renglones: lineas.map(renglon),
      pagos: pagos.map((p) => ({ forma: p.forma, recibido: r2(p.recibido), aplicado: r2(p.aplicado), cambio: r2(p.cambio) })),
    },
  };
}

export function actoTicketCancelado(actor: string, ticketId: string, folio: string, lineas: LineaCaja[], total: number, motivo: string): Acto {
  return {
    kind: 'ticket_cancelado', actor, authorized_by: null,
    payload: {
      practica: true, moneda: MONEDA, ticket_id: ticketId, folio, motivo, autorizacion: 'pin_sin_validar',
      total_con_impuestos: r2(total), renglones: lineas.map(renglon),
    },
  };
}

export function actoRetiro(actor: string, folio: string, monto: number, billetes: Billetes[]): Acto {
  return {
    kind: 'retiro', actor, authorized_by: null,
    payload: { practica: true, moneda: MONEDA, folio, monto: r2(monto), billetes, autorizacion: 'pin_sin_validar' },
  };
}
