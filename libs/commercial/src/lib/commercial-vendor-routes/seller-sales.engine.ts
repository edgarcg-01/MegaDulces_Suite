import {
  SELLER_SALES_MAX_DAYS,
  type BoardPeriod, type SellerSalesBridge, type SellerSalesCustomer, type SellerSalesDay, type SellerSalesPart, type SellerSalesPeriod,
} from '@megadulces/contracts';
import { catorcenaOf, round2 } from './supervisor-board.engine';
import { parseYmd } from './visit-protocol.engine';

/** `[MCP.92]` Reglas puras de «Mi venta»: el periodo, el puente de lo levantado a lo cobrado, y los desgloses. Sin base. */

const DIA_MS = 86_400_000;
const mas = (ymd: string, n: number): string => new Date(Date.parse(`${ymd}T12:00:00Z`) + n * DIA_MS).toISOString().slice(0, 10);

export interface Rango { period: SellerSalesPeriod; from: string; to: string; fortnight: BoardPeriod | null }

/** Resuelve el periodo pedido. Un texto = por qué no se puede (400). El fin nunca pasa de hoy. */
export function rangoDe(period: string | undefined, from: string | undefined, to: string | undefined, hoy: string): Rango | string {
  switch (period || 'fortnight') {
    case 'today': return { period: 'today', from: hoy, to: hoy, fortnight: null };
    case 'fortnight': {
      const c = catorcenaOf(hoy);
      return { period: 'fortnight', from: c.start, to: hoy, fortnight: c };
    }
    case 'previous_fortnight': {
      const c = catorcenaOf(mas(catorcenaOf(hoy).start, -1));
      return { period: 'previous_fortnight', from: c.start, to: c.end, fortnight: c };
    }
    case 'month': return { period: 'month', from: `${hoy.slice(0, 8)}01`, to: hoy, fortnight: null };
    case 'custom': {
      const a = parseYmd(from);
      const b = parseYmd(to);
      if (!a || !b) return 'Elige desde y hasta qué día.';
      if (a > b) return 'La fecha «desde» va antes que «hasta».';
      if (b > hoy) return 'Ese día todavía no llega.';
      if (b > mas(a, SELLER_SALES_MAX_DAYS - 1)) return `Elige ${SELLER_SALES_MAX_DAYS} días o menos.`;
      return { period: 'custom', from: a, to: b, fortnight: null };
    }
    default: return 'Periodo inválido.';
  }
}

/** Un pedido suyo levantado en el periodo. */
export interface PedidoLevantado {
  id: string;
  code: string;
  /** Las partes de un pedido que surten varias sucursales cuentan como uno. */
  group_id: string | null;
  date: string;
  customer_name: string | null;
  total: number;
  /** Del reporte de surtido y de la revisión de caja; `null` = no hay. */
  total_before: number | null;
  total_after: number | null;
  /** `folio_digital` de su ticket ligado. */
  folio: string | null;
}

/** Un ticket que Kepler cobró en su ruta un día que la tuvo. */
export interface TicketDeRuta {
  folio: string;
  route: string;
  date: string;
  customer_key: string | null;
  customer_name: string | null;
  amount: number;
  /** El pedido SUYO ligado a este ticket, sea de la fecha que sea. */
  order_code: string | null;
}

const levantadoDe = (p: PedidoLevantado): number => p.total_before ?? p.total;
const quedoDe = (p: PedidoLevantado): number => p.total_after ?? p.total;
const suma = <T>(xs: readonly T[], f: (x: T) => number): number => round2(xs.reduce((s, x) => s + f(x), 0));
const parte = (ps: readonly PedidoLevantado[], f: (p: PedidoLevantado) => number): SellerSalesPart =>
  ({ orders: new Set(ps.map((p) => p.group_id ?? p.id)).size, amount: suma(ps, f) });

export const levantado = (ps: readonly PedidoLevantado[]): SellerSalesPart => parte(ps, levantadoDe);

/** De lo levantado a lo cobrado, cada diferencia en su renglón. Suma exacto por construcción. */
export function puenteDe(pedidos: readonly PedidoLevantado[], tickets: readonly TicketDeRuta[]): SellerSalesBridge {
  const porFolio = new Map(tickets.map((t) => [t.folio, t]));
  const enPeriodo = pedidos.filter((p) => p.folio && porFolio.has(p.folio));
  const suyos = new Set(enPeriodo.map((p) => p.folio));
  const resto = tickets.filter((t) => !suyos.has(t.folio));
  const antes = resto.filter((t) => t.order_code);
  const otros = resto.filter((t) => !t.order_code);
  // Un cambio por otro producto puede subir el pedido: eso no es «faltó», entra en el ajuste.
  const bajo = (p: PedidoLevantado) => Math.max(0, levantadoDe(p) - quedoDe(p));
  const subio = (p: PedidoLevantado) => Math.max(0, quedoDe(p) - levantadoDe(p));
  return {
    raised: levantado(pedidos),
    short: parte(pedidos.filter((p) => bajo(p) > 0), bajo),
    uncharged: parte(pedidos.filter((p) => !p.folio), quedoDe),
    elsewhere: parte(pedidos.filter((p) => p.folio && !porFolio.has(p.folio)), quedoDe),
    adjusted: round2(suma(enPeriodo, (p) => (porFolio.get(p.folio as string) as TicketDeRuta).amount - quedoDe(p)) + suma(pedidos, subio)),
    earlier: { tickets: antes.length, amount: suma(antes, (t) => t.amount) },
    others: { tickets: otros.length, amount: suma(otros, (t) => t.amount) },
  };
}

/** Los días con algo, el más nuevo primero: lo que se cobró ese día y lo que levantó ese día y no tiene cobro ligado. */
export function diasDe(pedidos: readonly PedidoLevantado[], tickets: readonly TicketDeRuta[]): SellerSalesDay[] {
  const fechas = new Set([...tickets.map((t) => t.date), ...pedidos.filter((p) => !p.folio).map((p) => p.date)]);
  return [...fechas].sort().reverse().map((date) => {
    const ts = tickets.filter((t) => t.date === date);
    return {
      date,
      amount: suma(ts, (t) => t.amount),
      tickets: ts.map((t) => ({ folio: t.order_code ?? t.folio, linked: !!t.order_code, customer_name: t.customer_name, amount: round2(t.amount) })),
      pending: pedidos.filter((p) => !p.folio && p.date === date)
        .map((p) => ({ folio: p.code, customer_name: p.customer_name, amount: round2(quedoDe(p)) })),
    };
  });
}

/** Lo cobrado por cliente, de mayor a menor; los tickets sin cliente van juntos en un renglón. */
export function clientesDe(tickets: readonly TicketDeRuta[]): SellerSalesCustomer[] {
  const m = new Map<string, SellerSalesCustomer>();
  for (const t of tickets) {
    const key = t.customer_key ?? 'sin-cliente';
    const c = m.get(key) ?? { key, name: t.customer_key ? t.customer_name : null, tickets: 0, amount: 0 };
    c.tickets += 1;
    c.amount += t.amount;
    m.set(key, c);
  }
  return [...m.values()].map((c) => ({ ...c, amount: round2(c.amount) }))
    .sort((a, b) => b.amount - a.amount || a.key.localeCompare(b.key));
}
