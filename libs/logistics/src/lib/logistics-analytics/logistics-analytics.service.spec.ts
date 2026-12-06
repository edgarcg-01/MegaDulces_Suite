import { deltaVsPrevio } from './logistics-analytics.service';

/**
 * `[FCO.R.1]` El cambio contra el periodo previo de las tarjetas de Logística.
 *
 * Antes, sin base, devolvía `0`, y la tarjeta dibujaba «0 %»: «igual que antes» sobre un periodo
 * que nunca se midió. Medido el 2026-12-04: la Suite no ha cerrado ningún embarque, así que TODO
 * periodo previo es vacío y las cuatro tarjetas decían «0 %».
 *
 * ⚠️ Sin `import` de `vitest`: el runner inyecta los globales.
 */
describe('[FCO.R.1] deltaVsPrevio', () => {
  it('sin base (periodo previo en cero) no hay cambio: null, nunca 0', () => {
    expect(deltaVsPrevio(0, 0)).toBeNull();
    expect(deltaVsPrevio(1500, 0)).toBeNull();
  });

  it('con base negativa (margen previo en pérdida) tampoco: el % invertiría el signo', () => {
    expect(deltaVsPrevio(100, -50)).toBeNull();
  });

  it('con base, el % con un decimal', () => {
    expect(deltaVsPrevio(150, 100)).toBe(50);
    expect(deltaVsPrevio(90, 120)).toBe(-25);
    expect(deltaVsPrevio(1, 3)).toBe(-66.7);
  });
});
