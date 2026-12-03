import { porQueSugerido } from './inventory-sin-nombre-aviso.component';

/** `[ICR.Z1.31]` El porqué de cada sugerencia, en palabras del piso. */
describe('[ICR.Z1.31] porqué de la sugerencia', () => {
  it('dice cada razón', () => {
    expect(porQueSugerido(['nivel', 'marca'])).toBe('en este nivel · misma marca');
    expect(porQueSugerido(['nivel'])).toBe('en este nivel');
    expect(porQueSugerido(['marca'])).toBe('misma marca');
  });
  it('⛔ NEGATIVA: sin razón no inventa una', () => {
    expect(porQueSugerido([])).toBe('');
  });
});
