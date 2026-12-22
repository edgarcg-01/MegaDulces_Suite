// [PDV.SEG] Sin `import ... from 'vitest'`: la config usa `globals: true`.
// Reportado el 2026-12-22 en la caja de práctica: «.133*17215» (133 gramos, sin el cero de adelante) daba «No entendí».
// Es como se lee una báscula y no tiene otra lectura posible: 0.133. Los valores esperados son el peso escrito a mano.
import { leerComando } from './caja-motor';

describe('leerComando: peso sin el cero de adelante', () => {
  it('«.133*código» es 0.133 kg', () => {
    expect(leerComando('.133*17215')).toEqual({ tipo: 'codigo', codigo: '17215', cantidad: 0.133, conCantidad: true });
  });

  it('con coma y con espacios también', () => {
    expect(leerComando(',5*17215')).toMatchObject({ tipo: 'codigo', codigo: '17215', cantidad: 0.5 });
    expect(leerComando(' .75 * 17215 ')).toMatchObject({ tipo: 'codigo', codigo: '17215', cantidad: 0.75 });
  });

  it('antes del nombre', () => {
    expect(leerComando('.25*cacahuate')).toEqual({ tipo: 'texto', texto: 'cacahuate', cantidad: 0.25 });
  });

  it('un punto solo o un peso de cero no son un peso', () => {
    expect(leerComando('.*17215').tipo).toBe('invalido');
    expect(leerComando('.0*17215').tipo).toBe('invalido');
    expect(leerComando('.000*cacahuate').tipo).toBe('invalido');
  });

  it('no cambia lo que ya se leía', () => {
    expect(leerComando('1.884*17215')).toMatchObject({ cantidad: 1.884 });
    expect(leerComando('5*17215')).toMatchObject({ cantidad: 5 });
    expect(leerComando('1,000*17215')).toMatchObject({ cantidad: 1, comaDeMiles: '1,000' });
  });
});
