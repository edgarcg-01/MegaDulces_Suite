import { clasificaLigas, porQueDeLaLiga } from './ligas-por-nombre';

/**
 * `[NE.5.1]` D31 — si cada liga por nombre ya está guardada.
 *
 * El testigo de cada caso es la definición firmada de los tres estados, escrita a mano aquí: el
 * resultado esperado no sale de correr la función.
 */
describe('[NE.5.1] clasificaLigas', () => {
  const empates = [
    { codigo: '0101', userId: 'u-1' },
    { codigo: '0202', userId: 'u-2' },
    { codigo: '0303', userId: 'u-3' },
  ];

  it('sin nada guardado, todas están sin guardar y no hay conflicto', () => {
    const r = clasificaLigas(empates, new Map());
    expect(r.empates.map((e) => e.estado)).toEqual(['sin-guardar', 'sin-guardar', 'sin-guardar']);
    expect(r.porNombre).toEqual({ guardadas: 0, sinGuardar: 3, otraPersona: 0 });
    expect(r.conflictos).toEqual([]);
  });

  it('guardada a la misma persona es «guardada»; a otra, es «otra-persona» y conflicto', () => {
    const r = clasificaLigas(empates, new Map([['0101', 'u-1'], ['0202', 'u-9']]));
    expect(r.empates).toEqual([
      { codigo: '0101', userId: 'u-1', estado: 'guardada' },
      { codigo: '0202', userId: 'u-2', estado: 'otra-persona' },
      { codigo: '0303', userId: 'u-3', estado: 'sin-guardar' },
    ]);
    expect(r.porNombre).toEqual({ guardadas: 1, sinGuardar: 1, otraPersona: 1 });
    expect(r.conflictos).toEqual([{ codigo: '0202', userIdRegistrado: 'u-9', userIdCalculado: 'u-2' }]);
  });

  it('cada liga cae en un solo estado: los tres suman las ligas', () => {
    const r = clasificaLigas(empates, new Map([['0303', 'u-3']]));
    const { guardadas, sinGuardar, otraPersona } = r.porNombre;
    expect(guardadas + sinGuardar + otraPersona).toBe(empates.length);
  });

  it('una liga guardada de un código que no liga por nombre no cuenta como guardada', () => {
    const r = clasificaLigas(empates, new Map([['9999', 'u-1']]));
    expect(r.porNombre).toEqual({ guardadas: 0, sinGuardar: 3, otraPersona: 0 });
  });
});

describe('[NE.5.1] porQueDeLaLiga', () => {
  it('una liga guardada por nombre se lee en palabras; la de a mano, con la firma de quien ligó', () => {
    expect(porQueDeLaLiga('nombre', '[NE.2.3] 2026-12-30: empate por nombre exacto contra identity.users (nivel 1).')).toBe('Mismo nombre en la nómina y en la Suite');
    expect(porQueDeLaLiga('manual', 'misma CURP en su expediente')).toBe('misma CURP en su expediente');
    expect(porQueDeLaLiga(null, null)).toBeNull();
  });
});
