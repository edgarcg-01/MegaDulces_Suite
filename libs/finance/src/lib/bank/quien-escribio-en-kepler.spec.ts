import { contarAutoria, partirLlave, quienEscribio } from './quien-escribio-en-kepler';

describe('[CB.120.1] quién escribió el documento de Kepler', () => {
  it('la firma SUITE es la Suite, sin importar espacios ni mayúsculas', () => {
    expect(quienEscribio('SUITE')).toBe('suite');
    expect(quienEscribio('  suite ')).toBe('suite');
  });

  it('cualquier otro capturista es una persona', () => {
    expect(quienEscribio('CAJA03')).toBe('persona');
    expect(quienEscribio('SUITE2')).toBe('persona');
  });

  it('sin capturista NO es persona: es no medido', () => {
    expect(quienEscribio(null)).toBeNull();
    expect(quienEscribio(undefined)).toBeNull();
    expect(quienEscribio('   ')).toBeNull();
  });

  it('parte la llave del pool en sus cuatro piezas, y rechaza lo que no lo es', () => {
    expect(partirLlave('00|N-A-26|0001556|1604')).toEqual(['00', 'N-A-26', '0001556', '1604']);
    expect(partirLlave('00|N-A-26|0001556')).toBeNull();
    expect(partirLlave('00||0001556|1604')).toBeNull();
    expect(partirLlave(null)).toBeNull();
  });

  it('cuenta sólo los renglones con documento, y separa lo no medido', () => {
    const c = contarAutoria([
      { kepler: true, kepler_escribio: 'suite' },
      { kepler: true, kepler_escribio: 'suite' },
      { kepler: true, kepler_escribio: 'persona' },
      { kepler: true, kepler_escribio: null },
      { kepler: false, kepler_escribio: null },
    ]);
    expect(c).toEqual({ suite: 2, persona: 1, sin_dato: 1 });
  });
});
