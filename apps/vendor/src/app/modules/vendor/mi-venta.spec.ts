import type { SellerSalesBridge, SellerSalesResponse } from '@megadulces/contracts';
import { metaDe, rangoEnPalabras, renglonesPuente } from './mi-venta';

/** `[MCP.92]` Las palabras de «Mi venta»: la meta sólo donde existe, y el puente sin renglones de sobra ni huecos. */
const r = (o: Partial<SellerSalesResponse> = {}): SellerSalesResponse => ({
  period: 'fortnight', from: '2026-12-26', to: '2026-12-30', today: '2026-12-30', fortnight: { start: '2026-12-26', end: '2027-01-08', day: 5 },
  target: 1000, progress_pct: 40, collected: { amount: 400, tickets: 4, customers: 3, unmeasured_reason: null }, raised: { orders: 0, amount: 0 },
  bridge: null, days: [], customers: [], freshness: { data_as_of: null, status: 'unknown', stale: true, age_human: null, inputs: [] }, ...o,
} as SellerSalesResponse);
const cero = { orders: 0, amount: 0 };
const b = (o: Partial<SellerSalesBridge> = {}): SellerSalesBridge => ({
  raised: { orders: 2, amount: 300 }, short: cero, uncharged: cero, elsewhere: cero, adjusted: 0, earlier: { tickets: 0, amount: 0 }, others: { tickets: 0, amount: 0 }, ...o,
});

describe('[MCP.92] metaDe', () => {
  it('en curso dice cuánto falta y cuándo cierra', () => {
    expect(metaDe(r())).toMatchObject({ pct: 40, ancho: 40, falta: 'Te faltan $600.00', cierre: 'cierra vie 8 ene' });
  });
  it('ya cerrada, en pasado', () => {
    expect(metaDe(r({ fortnight: { start: '2026-12-12', end: '2026-12-25', day: 14 } }))).toMatchObject({ falta: 'Te faltaron $600.00', cierre: 'cerró vie 25 dic' });
  });
  it('pasada de la meta: cumplida y la barra no se sale', () => {
    expect(metaDe(r({ collected: { amount: 1300, tickets: 1, customers: 1, unmeasured_reason: null }, progress_pct: 130 }))).toMatchObject({ pct: 130, ancho: 100, falta: 'Meta cumplida' });
  });
  it('sin meta, sin catorcena o sin medir: no hay barra', () => {
    expect(metaDe(r({ target: null, progress_pct: null }))).toBeNull();
    expect(metaDe(r({ fortnight: null }))).toBeNull();
    expect(metaDe(r({ collected: { amount: null, tickets: 0, customers: 0, unmeasured_reason: 'x' }, progress_pct: null }))).toBeNull();
  });
});

describe('[MCP.92] renglonesPuente', () => {
  it('sin diferencias raras son tres renglones, y el cero no lleva signo', () => {
    expect(renglonesPuente(b()).map((x) => [x.clave, x.monto])).toEqual([['raised', '$300.00'], ['short', '$0.00'], ['uncharged', '$0.00']]);
  });
  it('cada diferencia sale con su signo', () => {
    const m = renglonesPuente(b({ short: { orders: 1, amount: 20 }, elsewhere: { orders: 1, amount: 5 }, adjusted: -2, earlier: { tickets: 1, amount: 7 }, others: { tickets: 2, amount: 9 } }));
    expect(m.map((x) => x.monto)).toEqual(['$300.00', '−$20.00', '$0.00', '−$5.00', '−$2.00', '+$7.00', '+$9.00']);
    expect(m[6].detalle).toBe('2 tickets');
  });
});

it('[MCP.92] el rango se lee como se dice', () => {
  expect(rangoEnPalabras(r())).toBe('sáb 26 dic a hoy');
  expect(rangoEnPalabras(r({ from: '2026-12-30' }))).toBe('hoy, mié 30 dic');
  expect(rangoEnPalabras(r({ from: '2026-12-12', to: '2026-12-25' }))).toBe('sáb 12 dic a vie 25 dic');
});
