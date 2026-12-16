import { sucursalesParaRecibir } from './recepcion-por-oc.contract';

// `[PQ.112.13]` Las sucursales donde se recibe. Los valores esperados salen de las claves de Kepler (una base por
// sucursal, `00`–`08`) y del pedido de Edgar del 2026-12-16: «sólo debe salir la sucursal correspondiente según su
// usuario».

describe('sucursalesParaRecibir', () => {
  it('con todo permitido salen las nueve, cada una con su clave de Kepler', () => {
    const todas = sucursalesParaRecibir(() => true);
    expect(todas.map((s) => s.codigo).sort()).toEqual(['00', '01', '02', '03', '04', '05', '06', '07', '08']);
  });

  it('⛔ Morelia Madero sale con 07, no con el alias 32 de Wincaja que va antes en su grupo', () => {
    const mm = sucursalesParaRecibir(() => true).find((s) => s.nombre === 'Morelia Madero');
    expect(mm?.codigo).toBe('07');
  });

  it('sólo sale lo que el alcance deja pasar: quien recibe en Padre Hidalgo ve sólo Padre Hidalgo', () => {
    expect(sucursalesParaRecibir((c) => c === '01')).toEqual([{ codigo: '01', nombre: 'Padre Hidalgo' }]);
  });

  it('sin alcance no sale ninguna', () => {
    expect(sucursalesParaRecibir(() => false)).toEqual([]);
  });
});
