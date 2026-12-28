import { quienPuedeRecibir } from './pasar-anaquel.logic';

/** `[ICR.8E.8]` A quién se le ofrece un anaquel: el mismo criterio con el que el servidor acepta o rechaza. */
const racks = [
  { code: 'TA01', holder: { user_id: 'dueño' } },
  { code: 'TA02', holder: null },
];
const gente = [
  { user_id: 'dueño', nombre: 'Ana', termino: null },
  { user_id: 'ayuda', nombre: 'Beto', termino: null },
  { user_id: 'recuenta', nombre: 'Caro', termino: '2026-12-28T10:00:00Z' },
  { user_id: 'fin', nombre: 'Dani', termino: '2026-12-28T10:00:00Z' },
  { user_id: 'libre', nombre: 'Eva', termino: null },
];
const mano = {
  niveles: [{ user_id: 'ayuda', aisle_id: 'a1', code: 'TA01', pass: 1, bin_id: 'b', bin_code: 'TA013', nivel: 3 }],
  recuentos: [{ user_id: 'recuenta', tomados: 1 }, { user_id: 'libre', tomados: 0 }],
  cierres: [],
};

describe('[ICR.8E.8] quienPuedeRecibir', () => {
  it('ofrece a quien no trae nada: primero los libres, después los que ya terminaron', () => {
    expect(quienPuedeRecibir(gente, racks, mano, true)).toEqual([
      { user_id: 'libre', texto: 'Eva · libre' },
      { user_id: 'fin', texto: 'Dani · ya terminó' },
    ]);
  });
  it('sin recuento de diferencias, quien ya terminó no se ofrece: su muestra ya se sorteó', () => {
    expect(quienPuedeRecibir(gente, racks, mano, false).map((x) => x.user_id)).toEqual(['libre']);
  });
  it('sin tablero no se ofrece a nadie: no se sabe qué trae cada quien', () => {
    expect(quienPuedeRecibir(gente, null, mano, true)).toEqual([]);
  });
});
