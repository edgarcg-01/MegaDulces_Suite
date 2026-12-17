import { DOMINIO_PUBLICO_SUITE, origenPublicoParaEnlace } from './request-origin';

/**
 * `[CAU.3.7]` El enlace que se manda a alguien de fuera (el del cliente para su depósito y su estado de cuenta, el QR
 * del PDF y el del pedido) va en `https` aunque la petición haya llegado como `http` detrás del proxy. Medido el
 * 2026-12-17 en prod: el WhatsApp del estado de cuenta llevaba `http://megadulcessuite.com/deposito/…`.
 */
describe('[CAU.3.7] el enlace público va cifrado', () => {
  const antes = { ...process.env };
  afterEach(() => { process.env = { ...antes }; });
  beforeEach(() => { delete process.env['PUBLIC_LINK_URL']; delete process.env['APP_PUBLIC_URL']; });

  it('el origen público que llega como http sale en https', () => {
    expect(origenPublicoParaEnlace('http://megadulcessuite.com')).toBe('https://megadulcessuite.com');
    expect(origenPublicoParaEnlace('HTTP://megadulcessuite.com/')).toBe('https://megadulcessuite.com');
  });

  it('la variable de entorno también, si alguien la dejó en http', () => {
    process.env['PUBLIC_LINK_URL'] = 'http://enlaces.test';
    expect(origenPublicoParaEnlace('https://peticion.test')).toBe('https://enlaces.test');
  });

  it('lo que ya es https no cambia, y lo privado sigue cayendo al dominio', () => {
    expect(origenPublicoParaEnlace('https://megadulcessuite.com')).toBe('https://megadulcessuite.com');
    expect(origenPublicoParaEnlace('http://192.168.0.222:8080')).toBe(DOMINIO_PUBLICO_SUITE);
  });
});
