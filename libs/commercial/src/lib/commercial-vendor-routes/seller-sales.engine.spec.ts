import { type PedidoLevantado, type TicketDeRuta, clientesDe, diasDe, puenteDe, rangoDe } from './seller-sales.engine';

/** `[MCP.92]` Las reglas de «Mi venta»: el periodo, que el puente siempre sume lo cobrado, y que nada quede sin nombre. */
const HOY = '2026-12-30';
const p = (id: string, o: Partial<PedidoLevantado> = {}): PedidoLevantado => ({
  id, code: `PD-${id}`, group_id: null, date: '2026-12-29', customer_name: `Tienda ${id}`, total: 100, total_before: null, total_after: null, folio: null, ...o,
});
const t = (folio: string, amount: number, o: Partial<TicketDeRuta> = {}): TicketDeRuta => ({
  folio, route: '9V900', date: '2026-12-29', customer_key: '01|C1', customer_name: 'Tienda Uno', amount, order_code: null, ...o,
});
const total = (b: ReturnType<typeof puenteDe>) => Math.round(100 * (b.raised.amount - b.short.amount - b.uncharged.amount - b.elsewhere.amount
  + b.adjusted + b.earlier.amount + b.others.amount)) / 100;

describe('[MCP.92] rangoDe', () => {
  it('sin periodo es la catorcena en curso, hasta hoy (no hasta su cierre)', () => {
    expect(rangoDe(undefined, undefined, undefined, HOY)).toEqual({
      period: 'fortnight', from: '2026-12-26', to: HOY, fortnight: { start: '2026-12-26', end: '2027-01-08', day: 5 },
    });
  });
  it('la catorcena pasada va completa y no se encima con la actual', () => {
    expect(rangoDe('previous_fortnight', undefined, undefined, HOY)).toMatchObject({ from: '2026-12-12', to: '2026-12-25' });
  });
  it('hoy y mes no llevan catorcena: ahí no hay meta', () => {
    expect(rangoDe('today', undefined, undefined, HOY)).toEqual({ period: 'today', from: HOY, to: HOY, fortnight: null });
    expect(rangoDe('month', undefined, undefined, HOY)).toEqual({ period: 'month', from: '2026-12-01', to: HOY, fortnight: null });
  });
  it('a mano: 62 días sí, 63 no', () => {
    expect(rangoDe('custom', '2026-10-30', HOY, HOY)).toMatchObject({ from: '2026-10-30', to: HOY });
    expect(rangoDe('custom', '2026-10-29', HOY, HOY)).toMatch(/62 días/);
  });
  it.each([
    ['custom', undefined, HOY], ['custom', '2026-02-30', HOY], ['custom', HOY, '2026-12-29'], ['custom', HOY, '2026-12-31'], ['año', undefined, undefined],
  ])('rechaza %s de %s a %s', (a, b, c) => expect(typeof rangoDe(a, b, c, HOY)).toBe('string'));
});

describe('[MCP.92] puenteDe', () => {
  it('⭐ cada diferencia va en su renglón y el puente suma lo cobrado', () => {
    const pedidos = [
      p('a', { folio: 'F1' }),
      p('b', { folio: 'F2', total: 80, total_before: 100, total_after: 80 }),
      p('c'),
      p('d', { folio: 'F9', total: 50 }),
    ];
    const tickets = [t('F1', 101.5), t('F2', 80), t('F3', 40, { order_code: 'PD-viejo' }), t('F4', 25)];
    const b = puenteDe(pedidos, tickets);
    expect(b).toEqual({
      raised: { orders: 4, amount: 350 }, short: { orders: 1, amount: 20 }, uncharged: { orders: 1, amount: 100 }, elsewhere: { orders: 1, amount: 50 },
      adjusted: 1.5, earlier: { tickets: 1, amount: 40 }, others: { tickets: 1, amount: 25 },
    });
    expect(total(b)).toBe(246.5);
  });
  it('un pedido que SUBIÓ al surtir (cambio de producto) no cuenta como faltante y sigue sumando', () => {
    const b = puenteDe([p('a', { folio: 'F1', total_before: 100, total_after: 130 }), p('b', { total_before: 10, total_after: 12 })], [t('F1', 130)]);
    expect(b.short).toEqual({ orders: 0, amount: 0 });
    expect(total(b)).toBe(130);
  });
  it('las partes de un pedido de varias sucursales son un pedido', () => {
    expect(puenteDe([p('a', { group_id: 'g' }), p('b', { group_id: 'g' })], []).raised).toEqual({ orders: 1, amount: 200 });
  });
  it('sin nada, todo en cero', () => expect(total(puenteDe([], []))).toBe(0));
});

describe('[MCP.92] desgloses', () => {
  const tickets = [t('F1', 10.1), t('F2', 20.2, { date: '2026-12-30', order_code: 'PD-a' }), t('F3', 5, { customer_key: null, customer_name: null })];
  it('días: el más nuevo primero, con lo que falta de cobrar aunque ese día no se haya cobrado nada', () => {
    const d = diasDe([p('x', { date: '2026-12-28' }), p('y', { folio: 'F2' })], tickets);
    expect(d.map((x) => [x.date, x.amount, x.tickets.length, x.pending.length])).toEqual([['2026-12-30', 20.2, 1, 0], ['2026-12-29', 15.1, 2, 0], ['2026-12-28', 0, 0, 1]]);
    expect(d[0].tickets[0]).toMatchObject({ folio: 'PD-a', linked: true });
    expect(d[1].tickets[0]).toMatchObject({ folio: 'F1', linked: false });
  });
  it('clientes: suman lo mismo que los tickets y el que no trae cliente queda a la vista', () => {
    const c = clientesDe(tickets);
    expect(c.map((x) => [x.name, x.tickets, x.amount])).toEqual([['Tienda Uno', 2, 30.3], [null, 1, 5]]);
  });
});
