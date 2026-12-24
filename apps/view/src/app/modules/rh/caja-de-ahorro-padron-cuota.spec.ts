import { cuotaAlCambiarDePersona } from './caja-de-ahorro-padron-formato';

/**
 * `[CAH.1.0e]` — La cuota del alta al cambiar de persona. Lo cazó la auditoría del 2026-12-23:
 * escoger a A (se proponía 200.00) y cambiar a B dejaba 200.00 como cuota de B, sin aviso.
 */
describe('[CAH.1.0e] la cuota al cambiar de persona en el alta', () => {
  it('⛔⛔ lo que el sistema propuso para A se reemplaza por lo propuesto para B', () => {
    expect(cuotaAlCambiarDePersona('200.00', '200.00', '350.00')).toBe('350.00');
  });

  it('⛔ y se vacía si B es nueva y no tiene propuesta: su cuota la dice su inscripción', () => {
    expect(cuotaAlCambiarDePersona('200.00', '200.00', '')).toBe('');
  });

  it('⭐ lo que la persona TECLEÓ no se pisa, aunque la nueva persona traiga propuesta', () => {
    expect(cuotaAlCambiarDePersona('500', '200.00', '350.00')).toBe('500');
  });

  it('con el campo vacío, se pone la propuesta de la nueva persona', () => {
    expect(cuotaAlCambiarDePersona('', '', '350.00')).toBe('350.00');
    expect(cuotaAlCambiarDePersona('  ', '200.00', '350.00')).toBe('350.00');
  });
});
