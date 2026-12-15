/**
 * `[PDV.TPV]` El catálogo de formas de pago y la referencia del comprobante. Los códigos del SAT salen del catálogo
 * c_FormaPago (01 efectivo, 03 transferencia, 04 crédito, 28 débito), no de este código.
 */
import { errorReferencia, formaPorCodigo, formaPorEtiqueta, formaPorTecla, FORMAS_DE_PAGO, normalizarReferencia } from './formas-de-pago';

describe('formas de pago de la caja', () => {
  it('cada tecla da su forma y su código del SAT', () => {
    expect(['Enter', 'F2', 'F3', 'F4'].map((k) => [formaPorTecla(k)?.codigo, formaPorTecla(k)?.sat])).toEqual([
      ['efectivo', '01'], ['tarjeta_credito', '04'], ['tarjeta_debito', '28'], ['transferencia', '03'],
    ]);
    expect(formaPorTecla('F5')).toBeNull();
    expect(formaPorCodigo('cheque')).toBeNull();
  });

  it('teclas, códigos y etiquetas no se repiten', () => {
    for (const campo of ['tecla', 'codigo', 'etiqueta', 'sat'] as const) {
      expect(new Set(FORMAS_DE_PAGO.map((f) => f[campo])).size).toBe(FORMAS_DE_PAGO.length);
    }
  });

  it('sólo el efectivo se aplica sin referencia', () => {
    expect(FORMAS_DE_PAGO.filter((f) => !f.pideReferencia).map((f) => f.codigo)).toEqual(['efectivo']);
  });

  it('una etiqueta desconocida frena: no se guarda con otro nombre', () => {
    expect(formaPorEtiqueta('Tarjeta de débito').codigo).toBe('tarjeta_debito');
    expect(() => formaPorEtiqueta('Tarjeta')).toThrow(/desconocida/);
  });

  it('la referencia se acepta con espacios y minúsculas, y se guarda limpia', () => {
    expect(normalizarReferencia(' ab 12 34 ')).toBe('AB1234');
    expect(errorReferencia(formaPorTecla('F2')!, ' 01 23 45 ')).toBeNull();
    expect(errorReferencia(formaPorTecla('F4')!, 'BNET0123456789ABCDEF-01')).toBeNull();
  });

  it('NEGATIVA: sin referencia, corta, larga o con signos, no se aplica', () => {
    const credito = formaPorTecla('F2')!;
    expect(errorReferencia(credito, '   ')).toMatch(/autorización/);
    expect(errorReferencia(formaPorTecla('F4')!, '')).toMatch(/clave de rastreo/);
    expect(errorReferencia(credito, '123')).not.toBeNull();
    expect(errorReferencia(credito, 'A'.repeat(31))).not.toBeNull();
    expect(errorReferencia(credito, '12/34')).not.toBeNull();
    expect(errorReferencia(formaPorTecla('Enter')!, '')).toBeNull();
  });
});
