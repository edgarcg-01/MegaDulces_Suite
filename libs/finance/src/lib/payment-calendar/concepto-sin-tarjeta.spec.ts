import { conceptoSinTarjeta } from './comision-o-tarjeta';

/**
 * `[PGP.263]` R3: el diálogo «No era esta salida» mostraba el número completo de la tarjeta, que viene en el concepto de
 * BanBajío. Forma medida en prod el 2026-12-17 (dígitos, comercio y recibo cambiados).
 */
describe('conceptoSinTarjeta', () => {
  const COMPRA = 'Compra - Disposicion por POS por (800.00) mxn en SUPER SERV EJEMPLO | 01dic2026 RFC SSE 060315AB1 Tarjeta 4111222233334444 | Recibo # 1234567890123';

  it('deja sólo los últimos cuatro dígitos de la tarjeta', () => {
    const r = conceptoSinTarjeta(COMPRA);
    expect(r).toContain('Tarjeta ···4444');
    expect(r).not.toContain('4111222233334444');
  });

  it('no toca el recibo, el RFC ni el importe', () => {
    const r = conceptoSinTarjeta(COMPRA);
    expect(r).toContain('Recibo # 1234567890123');
    expect(r).toContain('RFC SSE 060315AB1');
    expect(r).toContain('(800.00)');
  });

  it('también con espacios o guiones entre los dígitos', () => {
    expect(conceptoSinTarjeta('TARJETA 4111 2222 3333 4444 X')).toBe('TARJETA ···4444 X');
    expect(conceptoSinTarjeta('tarjeta no. 4111-2222-3333-4444')).toBe('tarjeta no. ···4444');
  });

  it('una comisión sin tarjeta pasa igual, y lo vacío da texto vacío', () => {
    const c = 'APLI TASA DE DES DEBITO/175096833 TERMINALES PUNTO DE VENTA';
    expect(conceptoSinTarjeta(c)).toBe(c);
    expect(conceptoSinTarjeta(null)).toBe('');
  });
});
