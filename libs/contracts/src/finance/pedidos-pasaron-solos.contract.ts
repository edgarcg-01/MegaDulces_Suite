/**
 * `[GP.A.3.f]` — **Los pedidos que pasaron solos, con lo que les pasó después** (`GET
 * finance/autorizacion-pedidos/automaticos/historial`).
 *
 * La banda de «pasaron solos» sólo trae lo que nadie ha marcado como visto, y «Decididos» sólo lo que Kepler todavía
 * muestra sin autorizar: un pedido autorizado por la regla y ya visto **no se veía en ninguna pantalla** (medido el
 * 2026-12-14 con los dos del 12-dic de la 01: uno cancelado en Kepler y el otro facturado y sin pagar, y la Suite no
 * decía ninguna de las dos cosas). Esta lectura los trae todos, del periodo, con su estado de HOY en Kepler y el
 * saldo de su factura. Sólo lee.
 */

import type { PedidoAutorizadoSolo } from './aviso-autorizacion-automatica.contract';

/** Un pedido que pasó solo, con su destino: cómo está hoy en Kepler y su factura, si la tiene. */
export interface PedidoPasoSolo extends PedidoAutorizadoSolo {
  /** El estatus del pedido hoy en Kepler (`CREADO`, `AUTORIZADO`, `SURTIDO`, `CHECADO`, `EMBARCADO`), o `null` si no se encontró. */
  kepler_estado: string | null;
  /** Si el pedido está cancelado en Kepler. */
  cancelado: boolean;
  /** El nombre de quien lo marcó como visto (de su cuenta), si lo hay. */
  visto_nombre: string | null;
  /** La factura que salió de su embarque, si ya se facturó. Con impuestos. */
  factura: { folio: string; importe: number; cancelada: boolean; saldo: number | null } | null;
}

export interface PedidosPasaronSolos {
  dias: number;
  pedidos: PedidoPasoSolo[];
  /** Si se llegó al tope de renglones y puede haber más en el periodo. */
  topado: boolean;
}

/** Cómo quedó un pedido que pasó solo, en palabras, y si pide que alguien lo mire. */
export interface ComoQuedo {
  texto: string;
  /** Lo que todavía es dinero en la calle: una factura viva con saldo. */
  debe: number | null;
}

const ESTATUS: Record<string, string> = {
  CREADO: 'Regresado sin autorizar',
  AUTORIZADO: 'Autorizado, sin surtir',
  SURTIDO: 'Surtido',
  CHECADO: 'Checado',
  EMBARCADO: 'Embarcado, sin factura',
};

/**
 * Lo que la fila dice. El orden importa: un pedido cancelado no tiene otro estado que valga; una factura viva manda
 * sobre el estatus del pedido (es lo que el cliente debe); una cancelada se dice como tal, no como «facturado».
 */
export function comoQuedo(p: Pick<PedidoPasoSolo, 'kepler_estado' | 'cancelado' | 'factura'>): ComoQuedo {
  if (p.cancelado) return { texto: 'Cancelado en Kepler', debe: null };
  const f = p.factura;
  if (f && !f.cancelada) {
    if (f.saldo == null) return { texto: `Facturado (${f.folio}), saldo sin dato`, debe: null };
    return f.saldo > 0.005 ? { texto: `Facturado (${f.folio}), con saldo`, debe: f.saldo } : { texto: `Facturado (${f.folio}), pagado`, debe: 0 };
  }
  if (f && f.cancelada) return { texto: `Factura ${f.folio} cancelada`, debe: null };
  if (!p.kepler_estado) return { texto: 'Sin dato de Kepler', debe: null };
  return { texto: ESTATUS[p.kepler_estado.toUpperCase()] ?? p.kepler_estado, debe: null };
}
