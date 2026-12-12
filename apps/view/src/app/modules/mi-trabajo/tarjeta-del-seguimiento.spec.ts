import { describe, expect, it } from 'vitest';
import { resumenDelSeguimiento } from './tarjeta-del-seguimiento';

const de = (recontar: number, buscar: number) => [
  ...Array.from({ length: recontar }, () => ({ kind: 'recontar' })),
  ...Array.from({ length: buscar }, () => ({ kind: 'buscar' })),
];

describe('[ICR.SEG.10] la tarjeta del seguimiento dice qué hay en la lista', () => {
  it('⛔ una lista mezclada cuenta las dos cosas por separado, no «todo por buscar»', () => {
    expect(resumenDelSeguimiento(de(56, 12))).toEqual({ recontar: 56, buscar: 12, boton: 'Recontar' });
  });

  it('sólo por recontar', () => {
    expect(resumenDelSeguimiento(de(3, 0))).toEqual({ recontar: 3, buscar: 0, boton: 'Recontar' });
  });

  it('sólo por buscar: el botón dice Buscar', () => {
    expect(resumenDelSeguimiento(de(0, 4))).toEqual({ recontar: 0, buscar: 4, boton: 'Buscar' });
  });

  it('con más por buscar que por recontar, el botón dice Buscar', () => {
    expect(resumenDelSeguimiento(de(1, 2)).boton).toBe('Buscar');
  });

  it('CONTROL: una lista vacía no inventa productos', () => {
    expect(resumenDelSeguimiento([])).toEqual({ recontar: 0, buscar: 0, boton: 'Recontar' });
  });
});
