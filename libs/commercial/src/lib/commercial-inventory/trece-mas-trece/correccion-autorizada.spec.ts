import { decidirAlCierre, type LecturaDelModelo } from './cierre-con-ajuste';

/** `[ICR.8E.32]` La corrección autorizada con el acta firmada manda sobre el modelo (Edgar, 2026-12-27). */
const aPrevencion: LecturaDelModelo = { cajon: 'resuelto', por: 'prevencion_corte', contado: 24, final: 24, pendientes: [] };
const p = (extra: object = {}) => ({ kepler: 16, modelo: aPrevencion, sin_equivalencia: false, factores: [8], ...extra });

describe('[ICR.8E.32] corrección autorizada al cierre', () => {
  it('sin corrección, sigue yendo a Prevención (control)', () => {
    expect(decidirAlCierre(p())).toMatchObject({ clase: 'P', ajusta: false, final: null, ajuste: 0 });
    expect(decidirAlCierre(p({ corregido: null }), 'tal_cual')).toMatchObject({ clase: 'P', ajusta: false });
  });

  it.each(['solo_confirmado', 'tal_cual'] as const)('con corrección, ajusta a esa cantidad y no va a Prevención (%s)', (modo) => {
    expect(decidirAlCierre(p({ corregido: 15 }), modo)).toEqual({
      clase: 'A1', ajusta: true, final: 15, ajuste: -1, motivo: 'Corrección autorizada después de firmar el acta',
    });
  });

  it('cero es una corrección, no «sin corrección»', () => {
    expect(decidirAlCierre(p({ corregido: 0 }))).toMatchObject({ ajusta: true, final: 0, ajuste: -16 });
  });

  it('un negativo de Kepler queda en lo corregido', () => {
    expect(decidirAlCierre(p({ kepler: -72, corregido: 687 }))).toMatchObject({ final: 687, ajuste: 759 });
  });

  it('sin clave de Kepler no se ajusta, aunque haya corrección', () => {
    expect(decidirAlCierre(p({ corregido: 15, sin_clave: true }))).toMatchObject({ ajusta: false });
  });
});
