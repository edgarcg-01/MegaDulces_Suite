import { destinoTrasVencer, volverSeguro } from './sesion-vencida';

/**
 * `[VTK.29]` A dónde manda un 401 y a dónde se regresa al entrar otra vez.
 * Negativas: NUNCA se regresa a algo fuera de `/vendor` (el valor llega por la URL y no se le cree).
 */
describe('volverSeguro', () => {
  it.each([
    '/vendor',
    '/vendor/order/0b0c2a43-1111-4abc-8def-123456789abc',
    '/vendor/order/abc?editar=PD-2026-00793',
    '/vendor#arriba',
  ])('acepta la pantalla de la app %s', (url) => {
    expect(volverSeguro(url)).toBe(url);
  });

  it.each([
    'https://otro-sitio.com/vendor',
    '//otro-sitio.com',
    '/vendor//otro-sitio.com',
    '/vendor\\otro',
    'javascript:alert(1)',
    '/login',
    '/portal/catalogo',
    '/vendors-falso',
    '/vendor\n/x',
    '',
    null,
    undefined,
  ])('NEGATIVA: rechaza %s', (url) => {
    expect(volverSeguro(url as string | null | undefined)).toBeNull();
  });
});

describe('destinoTrasVencer', () => {
  it('en la app: al login, diciendo que venció y a dónde volver', () => {
    expect(destinoTrasVencer('/vendor/order/abc')).toEqual({
      ruta: '/login',
      queryParams: { vence: '1', volver: '/vendor/order/abc' },
    });
  });

  it('en el portal B2B (también vive en esta app): a SU login, como antes', () => {
    expect(destinoTrasVencer('/portal/catalogo')).toEqual({ ruta: '/portal/login', queryParams: {} });
  });

  it('fuera de /vendor: al login diciendo que venció, sin `volver`', () => {
    expect(destinoTrasVencer('/rider/entregas')).toEqual({ ruta: '/login', queryParams: { vence: '1' } });
  });
});
