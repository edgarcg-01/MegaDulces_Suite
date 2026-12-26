import { aBase32, codigoFirmado, deBase32, leerCodigo, mensajeDeCodigo, pareceCodigo, vigenciaDeCodigo } from './autorizacion-caja';

/** `[PDV.QR]` El texto del código: lo que el lector teclea se lee igual, y lo que llega cortado o cambiado no se lee. */
const FIRMA = Uint8Array.from({ length: 64 }, (_, i) => (i * 37 + 11) & 255);
const T = Date.UTC(2026, 11, 23, 18, 0, 0);
const MSJ = mensajeDeCodigo('ABCDEFGHIJ', T, new Uint8Array([1, 2, 3, 4]));
const CODIGO = codigoFirmado(MSJ, FIRMA);

describe('[PDV.QR] el código de autorización', () => {
  it('base 32 da los vectores del RFC 4648 (sin relleno)', () => {
    const b = (s: string) => new TextEncoder().encode(s);
    expect([aBase32(b('f')), aBase32(b('fooba')), aBase32(b('foobar'))]).toEqual(['MY', 'MZXW6YTB', 'MZXW6YTBOI']);
    expect(new TextDecoder().decode(deBase32('MZXW6YTBOI')!)).toBe('foobar');
  });

  it('mide 129, sólo letras y números, y se lee de vuelta', () => {
    expect(CODIGO).toMatch(/^[A-Z0-9]{129}$/);
    const c = leerCodigo(CODIGO)!;
    expect([c.mensaje, c.key_code, c.emitido_ms]).toEqual([MSJ, 'ABCDEFGHIJ', T]);
    expect([...c.firma]).toEqual([...FIRMA]);
  });

  it('con Bloq Mayús al revés y espacios del lector se lee igual', () => {
    expect(leerCodigo(` ${CODIGO.toLowerCase()} `)?.mensaje).toBe(MSJ);
  });

  it('NEGATIVA: cortado, alargado o con un signo no se lee, pero sí se reconoce que era un código', () => {
    for (const malo of [CODIGO.slice(0, -1), CODIGO + 'A', CODIGO.slice(0, 50) + '-' + CODIGO.slice(51)]) {
      expect(leerCodigo(malo)).toBeNull();
      expect(pareceCodigo(malo)).toBe(true);
    }
    expect(pareceCodigo('123456')).toBe(false);
  });

  it('NEGATIVA: la misma firma no se puede escribir de dos maneras (bits sobrantes)', () => {
    const B32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
    const otra = CODIGO.slice(0, -1) + B32[B32.indexOf(CODIGO.at(-1)!) + 1];
    expect(leerCodigo(otra)).toBeNull();
  });

  it('vale 60 segundos y tolera 30 de adelanto', () => {
    expect(vigenciaDeCodigo(T, T + 60_000)).toBe('vigente');
    expect(vigenciaDeCodigo(T, T + 60_001)).toBe('vencido');
    expect(vigenciaDeCodigo(T, T - 30_000)).toBe('vigente');
    expect(vigenciaDeCodigo(T, T - 30_001)).toBe('adelantado');
  });
});
