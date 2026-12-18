/**
 * `[PDV.SEG]` Los arreglos de la prueba de romper y de la auditoría de fraude (2026-12-17) que viven en funciones puras.
 * Lo que vive en la pantalla (F4 en los 15 s, el turno leído del libro al cobrar) se mira en la caja de práctica.
 */
import { esCorreccionInmediata, leerComando, VENTANA_CORRECCION_MS } from './caja-motor';
import { errorReferencia, formaPorTecla } from './caja-libro/formas-de-pago';

describe('[PDV.SEG] la corrección sin supervisor alcanza sólo para lo recién escaneado', () => {
  it('con lo escaneado pendiente, dentro de los 15 s, se corrige sin supervisor', () => {
    expect(esCorreccionInmediata({ indice: 0, en: 1000, pendiente: 2 }, 0, 1000 + VENTANA_CORRECCION_MS - 1)).toBe(true);
  });
  it('NEGATIVA: agotado lo escaneado (pendiente 0) ya pide supervisor, aunque sigan los 15 s', () => {
    expect(esCorreccionInmediata({ indice: 0, en: 1000, pendiente: 0 }, 0, 1001)).toBe(false);
  });
  it('NEGATIVA: otro renglón, o pasados los 15 s, pide supervisor', () => {
    expect(esCorreccionInmediata({ indice: 0, en: 1000, pendiente: 3 }, 1, 1001)).toBe(false);
    expect(esCorreccionInmediata({ indice: 0, en: 1000, pendiente: 3 }, 0, 1000 + VENTANA_CORRECCION_MS)).toBe(false);
  });
});

describe('[PDV.SEG] «1,000» antes del código', () => {
  it('se marca para preguntar; «1,884» a granel sigue siendo un peso', () => {
    expect(leerComando('1,000*33061')).toMatchObject({ cantidad: 1, comaDeMiles: '1,000' });
    expect(leerComando('1,884*17083')).toMatchObject({ cantidad: 1.884, comaDeMiles: '1,884' });
    expect(leerComando('2*33061')).not.toHaveProperty('comaDeMiles');
  });
});

describe('[PDV.SEG] la referencia del comprobante', () => {
  const debito = formaPorTecla('F3')!;
  it('NEGATIVA: un signo repetido o sin números no se acepta', () => {
    for (const r of ['0000', '----', 'AAAA', '1111-1111', 'ABCD']) expect(errorReferencia(debito, r), r).not.toBeNull();
  });
  it('una autorización o clave de rastreo real sí', () => {
    for (const r of ['012345', '4A7B21', 'BNET0123456789ABCDEF-01']) expect(errorReferencia(debito, r), r).toBeNull();
  });
});
