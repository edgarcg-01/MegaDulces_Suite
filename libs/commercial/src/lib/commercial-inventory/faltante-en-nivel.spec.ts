import { etiquetaDeNivel, formaDelFaltante, porQueNoSeAgrega } from './faltante-en-nivel';

describe('[ICR.8E.9] agregar lo que se saltaron en un nivel cerrado', () => {
  const bien = { conCorte: true, recuentoCerrado: false, anaquelCerrado: true, yaAnotado: false, vioElTeorico: false };
  it.each([
    ['todo en orden', {}, null],
    ['antes del corte se reabre el anaquel', { conCorte: false }, 'NIVEL_SIN_CORTE'],
    ['con el recuento cerrado ya no entra', { recuentoCerrado: true }, 'RECUENTO_CERRADO'],
    ['el anaquel sigue abierto: lo anota quien lo tiene', { anaquelCerrado: false }, 'ANAQUEL_ABIERTO'],
    ['ya está anotado ahí: se corrige recontando', { yaAnotado: true }, 'YA_ESTA_EN_ESE_NIVEL'],
    ['quien vio lo de Kepler no lo anota', { vioElTeorico: true }, 'RECONTADOR_VIO_EL_TEORICO'],
  ])('%s', (_n, cambio, espera) => {
    expect(porQueNoSeAgrega({ ...bien, ...cambio })).toBe(espera);
  });

  it('la etiqueta se lee igual con guion, espacio o minúsculas', () => {
    expect(['ta-035', 'TA 035', ' TA035 '].map(etiquetaDeNivel)).toEqual(['TA035', 'TA035', 'TA035']);
  });

  it('sin motivo, sin cantidad o en cero no pasa', () => {
    const dto = { nivel: 'TA035', product_id: '00000000-0000-4000-8000-000000000001', envio: '00000000-0000-4000-8000-000000000002', cantidad: 3, motivo: 'Se saltó al contar' };
    expect(formaDelFaltante(dto)).toMatchObject({ nivel: 'TA035', cantidad: 3, unidad: null });
    for (const mal of [{ motivo: 'x' }, { cantidad: 0 }, { cantidad: undefined }, { nivel: ' ' }, { envio: 'no' }, { product_id: 'no' }])
      expect(() => formaDelFaltante({ ...dto, ...mal } as never)).toThrow();
  });
});
