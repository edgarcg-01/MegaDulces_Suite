import { clasificarFallaDeSync } from './falla-de-sync';

/**
 * `[VTK.19]` `[VTK.22]` La regla de qué falla gasta un intento de la cola sin señal.
 * Negativas: un 400, 403, 404, 409 o 422 SÍ gastan intento (el dato no se va a poder subir así).
 */
describe('clasificarFallaDeSync', () => {
  it('401 = sesión vencida: no es culpa del dato', () => {
    expect(clasificarFallaDeSync({ status: 401 })).toBe('sesion');
  });

  it.each([0, 408, 429, 500, 502, 503, 504, 522, 524])('%i es transitoria: no gasta intento', (status) => {
    expect(clasificarFallaDeSync({ status })).toBe('transitoria');
  });

  it('sin respuesta HTTP (timeout de rxjs, red caída, error propio) es transitoria', () => {
    expect(clasificarFallaDeSync(new Error('Timeout has occurred'))).toBe('transitoria');
    expect(clasificarFallaDeSync(null)).toBe('transitoria');
    expect(clasificarFallaDeSync(undefined)).toBe('transitoria');
  });

  it.each([400, 403, 404, 409, 422])('⛔ [negativa] %i es permanente: gasta intento', (status) => {
    expect(clasificarFallaDeSync({ status })).toBe('permanente');
  });
});
