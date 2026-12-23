// `[PDV.MOS]` El turno de una caja sin registrar vuelve entero o no vuelve.
import { claveTurnoDePractica, leerTurnoDePractica } from './turno-de-practica';

const bueno = { v: 1, sucursal: '01', abierto_at: '2026-12-22T15:00:00.000Z', turno: { cajera: 'ANA', fondo: 500, retiros: [], limite: null }, efectivo_vendido: 34.5, numero: 7 };

describe('leerTurnoDePractica', () => {
  it('devuelve lo guardado tal cual', () => { expect(leerTurnoDePractica(JSON.stringify(bueno), '01')).toEqual(bueno); });
  it('CONTROL: el de otra sucursal no se usa', () => {
    expect(leerTurnoDePractica(JSON.stringify(bueno), '04')).toBeNull();
    expect(claveTurnoDePractica('01')).not.toBe(claveTurnoDePractica('04'));
  });
  it('CONTROL: roto o a medias es null', () => {
    const malos = [null, '', '{', 'null', JSON.stringify({ ...bueno, v: 2 }), JSON.stringify({ ...bueno, abierto_at: 'ayer' }), JSON.stringify({ ...bueno, numero: 0 }),
      JSON.stringify({ ...bueno, efectivo_vendido: null }), JSON.stringify({ ...bueno, turno: { cajera: 'ANA', fondo: 0, retiros: [] } }), JSON.stringify({ ...bueno, turno: null })];
    expect(malos.map((m) => leerTurnoDePractica(m, '01'))).toEqual(malos.map(() => null));
  });
});
