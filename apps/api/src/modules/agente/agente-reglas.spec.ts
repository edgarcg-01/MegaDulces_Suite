import { quienPregunta, MAX_CARACTERES_PREGUNTA } from './agente-reglas';

describe('[PAS.2.1] quién pregunta sale del JWT', () => {
  it('usa el usuario de la sesión', () => {
    expect(quienPregunta({ username: 'edgar', full_name: 'Edgar' })).toBe('edgar');
  });
  it('⛔ NEGATIVA: sin sesión no inventa a nadie', () => {
    expect(quienPregunta(undefined)).toBe('desconocido');
    expect(quienPregunta({ username: '   ' })).toBe('desconocido');
  });
  it('recorta a 80 caracteres, igual que el pod', () => {
    expect(quienPregunta({ username: 'x'.repeat(200) })).toHaveLength(80);
  });
  it('el tope coincide con el del pod', () => {
    expect(MAX_CARACTERES_PREGUNTA).toBe(4_000);
  });
});
