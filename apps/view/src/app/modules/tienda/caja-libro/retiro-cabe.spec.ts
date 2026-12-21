import { describe, expect, it } from 'vitest';
import { retiroCabe } from './retiro-cabe';
import { esperadoEnGaveta } from './turno-del-libro';

describe('[PDV.SEG] S19 — el retiro no saca más de lo que hay en la gaveta', () => {
  it('fondo $500 sin ventas: $1,000 no cabe, $500 sí (retirar todo), $200 sí', () => {
    expect([1000, 500, 200].map((m) => retiroCabe(m, 500))).toEqual([false, true, true]);
  });

  it('un centavo de más no cabe', () => {
    expect(retiroCabe(500.01, 500)).toBe(false);
  });

  it('centavos en coma flotante: 0.1 + 0.2 cabe en 0.3', () => {
    expect(retiroCabe(0.1 + 0.2, 0.3)).toBe(true);
  });

  it('con lo esperado del libro: fondo 500 + 34.50 cobrado − 200 retirado = 334.50; 334.50 cabe, 335 no', () => {
    const esperado = esperadoEnGaveta({ fondo: 500, efectivo_cobrado: 34.5, retiros: [{ monto: 200 }] } as never);
    expect(esperado).toBe(334.5);
    expect([retiroCabe(334.5, esperado), retiroCabe(335, esperado)]).toEqual([true, false]);
  });

  it('lo devuelto en efectivo ya salió de la gaveta: fondo 500 + 100 − 60 devuelto = 540; 600 no cabe', () => {
    const esperado = esperadoEnGaveta({ fondo: 500, efectivo_cobrado: 100, efectivo_devuelto: 60, retiros: [] } as never);
    expect(retiroCabe(600, esperado)).toBe(false);
  });

  it('sin efectivo esperado (0) no cabe ningún retiro', () => {
    expect(retiroCabe(0.5, 0)).toBe(false);
  });
});
