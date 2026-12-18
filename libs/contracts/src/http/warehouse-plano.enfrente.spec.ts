import type { MiraHacia, RacksDeCara } from './warehouse-fixtures.contract';
import { rackDeEnfrenteEnElPlano, type CaraDelPlano } from './warehouse-plano.contract';

/**
 * `[UB.PL.24]` Qué tiene enfrente un rack, leído del plano. El Mapa lo deducía del número («el 01
 * enfrente del 02») y lo afirmaba también de las 26 racks de cabecera de prod, que tienen una sola
 * cara, y de racks que no están en el plano.
 *
 * El primer caso es Padre Hidalgo tal como está en prod el 2026-12-17: C (18 racks) en las filas 1 y 3,
 * B (22) en 3 y 5, A (22) en 5 y 7, todas desde la columna 1.
 */
const cara = (
  id: string, fixture_id: string, modo: RacksDeCara, lugar: [number, number, MiraHacia] | null,
  tramo: [number | null, number | null] = [null, null],
): CaraDelPlano => ({
  id, fixture_id, racks_modo: modo, rack_desde: tramo[0], rack_hasta: tramo[1],
  fila: lugar?.[0] ?? null, columna: lugar?.[1] ?? null, mira: lugar?.[2] ?? null,
});

const PH = [
  cara('Cn', 'C', 'nones', [1, 1, 'abajo']),
  cara('Bn', 'B', 'nones', [3, 1, 'abajo']),
  cara('Cp', 'C', 'pares', [3, 1, 'arriba']),
  cara('Bp', 'B', 'pares', [5, 1, 'arriba']),
  cara('An', 'A', 'nones', [5, 1, 'abajo']),
  cara('Ap', 'A', 'pares', [7, 1, 'arriba']),
];
const RACKS_PH = new Map([['C', 18], ['B', 22], ['A', 22]]);

describe('[UB.PL.24] qué tiene enfrente un rack, en el plano de Padre Hidalgo', () => {
  const enfrente = (pieza: string, rack: number) => rackDeEnfrenteEnElPlano(PH, RACKS_PH, pieza, rack);

  it('el C01 tiene enfrente al C02, cruzando un cuadro de corredor', () => {
    expect(enfrente('C', 1)).toEqual({ donde: 'frente', id: 'Cp', rack: 2, corredor: 1 });
  });

  it('el último de cada lado da con el último del otro: C17 con C18, B21 con B22', () => {
    expect(enfrente('C', 17)).toMatchObject({ id: 'Cp', rack: 18 });
    expect(enfrente('B', 21)).toMatchObject({ id: 'Bp', rack: 22 });
  });

  it('⛔ el B01 tiene enfrente al B02, no al C02, que es su espalda en el mismo cuadro', () => {
    expect(enfrente('B', 1)).toMatchObject({ id: 'Bp', rack: 2 });
  });

  it('funciona hacia arriba: el C02 da con el C01 y el A02 con el A01', () => {
    expect(enfrente('C', 2)).toMatchObject({ id: 'Cn', rack: 1 });
    expect(enfrente('A', 2)).toMatchObject({ id: 'An', rack: 1 });
  });

  it('un rack que ninguna cara lleva está fuera: el C19 (C tiene 18) y una pieza sin cara', () => {
    expect(enfrente('C', 19)).toEqual({ donde: 'fuera' });
    expect(enfrente('D', 1)).toEqual({ donde: 'fuera' });
  });
});

describe('[UB.PL.24] los casos que la cuenta del número decía mal', () => {
  it('⛔ una cabecera de pie, con nada que la mire: no hay frente (antes decía «enfrente del D02»)', () => {
    const caras = [...PH, cara('D', 'D', 'todos', [1, 30, 'izquierda'])];
    const r = new Map([...RACKS_PH, ['D', 2]]);
    expect(rackDeEnfrenteEnElPlano(caras, r, 'D', 1)).toEqual({ donde: 'nada' });
    expect(rackDeEnfrenteEnElPlano(caras, r, 'D', 2)).toEqual({ donde: 'nada' });
  });

  it('⛔ una espalda no es un frente: lo primero que se topa manda, aunque más allá haya uno', () => {
    // Y mira arriba: a X, que lo mira desde abajo, le da la espalda. Z, más arriba, sí mira a X.
    const caras = [cara('Z', 'Z', 'todos', [1, 1, 'abajo']), cara('Y', 'Y', 'todos', [3, 1, 'arriba']), cara('X', 'X', 'todos', [5, 1, 'arriba'])];
    const r = new Map([['Z', 1], ['Y', 1], ['X', 1]]);
    expect(rackDeEnfrenteEnElPlano(caras, r, 'X', 1)).toEqual({ donde: 'nada' });
    expect(rackDeEnfrenteEnElPlano(caras, r, 'Y', 1)).toMatchObject({ donde: 'frente', id: 'Z' });
  });

  it('dos caras pegadas, sin corredor, se tienen enfrente a cero cuadros', () => {
    const caras = [cara('Cn', 'C', 'nones', [1, 1, 'abajo']), cara('Cp', 'C', 'pares', [2, 1, 'arriba'])];
    expect(rackDeEnfrenteEnElPlano(caras, new Map([['C', 2]]), 'C', 1)).toEqual({ donde: 'frente', id: 'Cp', rack: 2, corredor: 0 });
  });

  it('en la orilla del plano no hay nada enfrente', () => {
    const caras = [cara('X', 'X', 'todos', [1, 1, 'arriba'])];
    expect(rackDeEnfrenteEnElPlano(caras, new Map([['X', 1]]), 'X', 1)).toEqual({ donde: 'nada' });
  });

  it('⛔ en un pasillo partido, cada tramo da con el rack que de verdad tiene enfrente', () => {
    // A de 6 racks: nones 1 en (1,1); nones 3 y 5 en (1,3)-(1,4), con un cuadro de paso; pares 2, 4 y 6 en (3,2)-(3,4).
    const caras = [
      cara('An1', 'A', 'nones', [1, 1, 'abajo'], [null, 1]),
      cara('An2', 'A', 'nones', [1, 3, 'abajo'], [3, null]),
      cara('Ap', 'A', 'pares', [3, 2, 'arriba']),
    ];
    const r = new Map([['A', 6]]);
    expect(rackDeEnfrenteEnElPlano(caras, r, 'A', 1)).toEqual({ donde: 'nada' });
    expect(rackDeEnfrenteEnElPlano(caras, r, 'A', 3)).toMatchObject({ id: 'Ap', rack: 4 });
    expect(rackDeEnfrenteEnElPlano(caras, r, 'A', 5)).toMatchObject({ id: 'Ap', rack: 6 });
    // Y desde los pares: el 02 cae enfrente del paso.
    expect(rackDeEnfrenteEnElPlano(caras, r, 'A', 2)).toEqual({ donde: 'nada' });
  });

  it('⛔ una isla en medio del corredor tapa lo que había enfrente, según hacia dónde mire', () => {
    const base = [cara('Cn', 'C', 'nones', [1, 1, 'abajo']), cara('Cp', 'C', 'pares', [5, 1, 'arriba'])];
    const r = new Map([['C', 4], ['I', 2]]);
    // La isla mira hacia el C01: es lo que tiene enfrente, a un cuadro.
    const mirando = [...base, cara('I', 'I', 'todos', [3, 1, 'arriba'])];
    expect(rackDeEnfrenteEnElPlano(mirando, r, 'C', 1)).toEqual({ donde: 'frente', id: 'I', rack: 1, corredor: 1 });
    // Le da la espalda: el C01 ya no tiene frente enfrente.
    const deEspalda = [...base, cara('I', 'I', 'todos', [3, 1, 'abajo'])];
    expect(rackDeEnfrenteEnElPlano(deEspalda, r, 'C', 1)).toEqual({ donde: 'nada' });
    // Control: sin la isla, el C01 da con el C02, a tres cuadros.
    expect(rackDeEnfrenteEnElPlano(base, r, 'C', 1)).toEqual({ donde: 'frente', id: 'Cp', rack: 2, corredor: 3 });
  });

  it('una cara más corta que la de enfrente deja sin frente a los racks que se pasan', () => {
    const caras = [cara('Cn', 'C', 'nones', [1, 1, 'abajo']), cara('Bp', 'B', 'pares', [3, 1, 'arriba'])];
    const r = new Map([['C', 8], ['B', 2]]);
    expect(rackDeEnfrenteEnElPlano(caras, r, 'C', 1)).toMatchObject({ id: 'Bp', rack: 2 });
    expect(rackDeEnfrenteEnElPlano(caras, r, 'C', 3)).toEqual({ donde: 'nada' });
  });

  it('enfrente de una pieza que no guarda nada: la cara, sin rack', () => {
    const caras = [cara('Cn', 'C', 'nones', [1, 1, 'abajo']), cara('Caja', 'K', 'ninguno', [3, 1, 'arriba'])];
    const r = new Map([['C', 2], ['K', 0]]);
    expect(rackDeEnfrenteEnElPlano(caras, r, 'C', 1)).toEqual({ donde: 'frente', id: 'Caja', rack: null, corredor: 1 });
  });

  it('una cara de lado camina hacia su lado', () => {
    const caras = [cara('L', 'L', 'todos', [1, 1, 'derecha']), cara('R', 'R', 'todos', [2, 4, 'izquierda'])];
    const r = new Map([['L', 3], ['R', 2]]);
    // L ocupa (1,1)-(3,1); R ocupa (2,4)-(3,4). El 01 de L (fila 1) no tiene nada a su derecha.
    expect(rackDeEnfrenteEnElPlano(caras, r, 'L', 1)).toEqual({ donde: 'nada' });
    expect(rackDeEnfrenteEnElPlano(caras, r, 'L', 2)).toEqual({ donde: 'frente', id: 'R', rack: 1, corredor: 2 });
    expect(rackDeEnfrenteEnElPlano(caras, r, 'L', 3)).toMatchObject({ id: 'R', rack: 2 });
  });

  it('una cara sin colocar no cuenta: el rack está fuera', () => {
    const caras = [cara('Cn', 'C', 'nones', null), cara('Cp', 'C', 'pares', [3, 1, 'arriba'])];
    expect(rackDeEnfrenteEnElPlano(caras, new Map([['C', 4]]), 'C', 1)).toEqual({ donde: 'fuera' });
  });
});
