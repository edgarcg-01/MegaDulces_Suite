import { separaCola } from './cola';

/**
 * `[NE.4.1]` La cola deja de mostrar lo que RH ya ligó a mano.
 *
 * Medido en prod antes de escribirlo (2026-12-16, sólo lectura): el puente recalcula por nombre y
 * devolvía como rechazo **todo** código que no empata, tuviera o no alias manual. La cola que iba a
 * atender `tania_solorio` habría mostrado para siempre lo ya resuelto.
 */
describe('[NE.4.1] separaCola', () => {
  const rechazos = [
    { codigo: '0101', motivo: 'sin-candidato' },
    { codigo: '0202', motivo: 'ambiguo' },
    { codigo: '0303', motivo: 'solo-baja' },
  ];

  it('un código con alias vigente sale de la cola y queda en resueltos, con su alias', () => {
    const r = separaCola(rechazos, [{ codigo: '0202', userId: 'u-2' }]);
    expect(r.pendientes.map((c) => c.codigo)).toEqual(['0101', '0303']);
    expect(r.resueltos).toEqual([{ caso: rechazos[1], alias: { codigo: '0202', userId: 'u-2' } }]);
  });

  it('sin alias, todo sigue pendiente y nada se da por resuelto', () => {
    const r = separaCola(rechazos, []);
    expect(r.pendientes).toEqual(rechazos);
    expect(r.resueltos).toEqual([]);
  });

  it('un alias de un código que el puente no rechazó no inventa un resuelto', () => {
    const r = separaCola(rechazos, [{ codigo: '9999', userId: 'u-9' }]);
    expect(r.pendientes).toHaveLength(3);
    expect(r.resueltos).toHaveLength(0);
  });

  it('la cuenta cierra: pendientes + resueltos = rechazos, sin perder ni duplicar', () => {
    const r = separaCola(rechazos, [
      { codigo: '0101', userId: 'u-1' },
      { codigo: '0101', userId: 'u-otro' },   // dos vigentes para un código: manda el primero
      { codigo: '0303', userId: 'u-3' },
    ]);
    expect(r.pendientes.length + r.resueltos.length).toBe(rechazos.length);
    expect(r.resueltos.map((x) => [x.caso.codigo, x.alias.userId])).toEqual([['0101', 'u-1'], ['0303', 'u-3']]);
    expect(r.pendientes.map((c) => c.codigo)).toEqual(['0202']);
  });

  it('la llave es el código exacto: no confunde «0101» con «101»', () => {
    const r = separaCola(rechazos, [{ codigo: '101', userId: 'u-x' }]);
    expect(r.resueltos).toHaveLength(0);
  });
});
