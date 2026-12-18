import { estadoDeRecepcion, rotuloRecibida, textoDeRecepcion } from './recepcion-de-la-oc.contract';

describe('[PQ.112.4] V0 — cuánto de la OC llegó', () => {
  it('el caso que la originó: 1 de 41 recibido no es «Recibida», y se nombra la OC', () => {
    const r = { renglones: 41, sin_llegar: 40, oc: '0007572' };
    expect(estadoDeRecepcion(r)).toBe('parcial');
    expect(rotuloRecibida(r)).toBe('Recibida parcial');
    expect(textoDeRecepcion(r)).toBe('Faltan 40 de 41 renglones de la OC 0007572 por llegar');
  });

  it('todo llegó: «Recibida», sin texto de faltantes', () => {
    const r = { renglones: 12, sin_llegar: 0, oc: '0007000' };
    expect(estadoDeRecepcion(r)).toBe('completa');
    expect(rotuloRecibida(r)).toBe('Recibida');
    expect(textoDeRecepcion(r)).toBeNull();
  });

  it('un solo renglón faltante se dice en singular', () => {
    expect(textoDeRecepcion({ renglones: 5, sin_llegar: 1, oc: '0001' })).toBe('Falta 1 de 5 renglones de la OC 0001 por llegar');
  });

  it('una OC de un solo renglón no dice «1 de 1 renglones»', () => {
    expect(textoDeRecepcion({ renglones: 1, sin_llegar: 1, oc: '0002' })).toBe('Falta el único renglón de la OC 0002 por llegar');
  });

  it('nada llegó en ningún renglón también es parcial (la OC tiene orden de entrada, pero no de esto)', () => {
    expect(estadoDeRecepcion({ renglones: 5, sin_llegar: 5 })).toBe('parcial');
  });

  it('con OC y sin poder leerla: no se pinta como «llegó todo», se dice que no hay dato', () => {
    for (const r of [{ renglones: 0, sin_llegar: 0, oc: '0009', sin_dato: true }, { renglones: 0, sin_llegar: 0, oc: '0009' }]) {
      expect(estadoDeRecepcion(r)).toBe('sin_dato');
      expect(rotuloRecibida(r)).toBe('Recibida');
      expect(textoDeRecepcion(r)).toBe('Sin dato de lo que llegó de la OC 0009');
    }
  });

  it('sin OC (traspaso): no aplica, ningún texto', () => {
    for (const r of [null, undefined]) {
      expect(estadoDeRecepcion(r)).toBe('no_aplica');
      expect(rotuloRecibida(r)).toBe('Recibida');
      expect(textoDeRecepcion(r)).toBeNull();
    }
  });
});
