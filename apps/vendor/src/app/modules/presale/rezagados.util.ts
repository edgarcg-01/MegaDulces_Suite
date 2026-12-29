import type { PresaleOrderRow } from '@megadulces/contracts';
import { sumarDias } from '../vendor/mis-pedidos-dia';

/** `[MCP.81]` Con cuántos días de atraso en la entrega un pedido pasa a «Rezagados» (ayer todavía es de hoy). Por confirmar con Edgar. */
export const DIAS_PARA_REZAGO = 2;

const esRezagado = (p: Pick<PresaleOrderRow, 'requested_delivery_date'>, hoy: string): boolean =>
  !!hoy && !!p.requested_delivery_date && p.requested_delivery_date.slice(0, 10) <= sumarDias(hoy, -DIAS_PARA_REZAGO);

export interface Separados {
  /** Cobrados de hoy, de ayer o por venir: lo que se lleva. */
  listos: PresaleOrderRow[];
  /** Sin cobrar todavía, sin contar los vencidos que nadie empezó a surtir. */
  enAlmacen: PresaleOrderRow[];
  /** Vencidos y nadie los empezó a surtir: se pueden cancelar. */
  vencidos: PresaleOrderRow[];
  /** Cobrados que nunca se llevaron: es dinero, no se cancelan. */
  cobradosSinLlevar: PresaleOrderRow[];
}

/** Cada pedido cae en UN solo lugar. */
export function separar(pedidos: readonly PresaleOrderRow[], hoy: string): Separados {
  const s: Separados = { listos: [], enAlmacen: [], vencidos: [], cobradosSinLlevar: [] };
  for (const p of pedidos) {
    const viejo = esRezagado(p, hoy);
    if (p.stage === 'cobrado') (viejo ? s.cobradosSinLlevar : s.listos).push(p);
    else if (viejo && p.stage === 'por_surtir') s.vencidos.push(p);
    else s.enAlmacen.push(p);
  }
  return s;
}
