import { createRequire } from 'node:module';
import { resolve as resolvePath } from 'node:path';
import { deLaRejillaAlPlano, racksPorPieza, type CaraDelPlano } from './warehouse-plano.contract';

/**
 * `[UB.PL.26]` R3 — La migración que pasa el croquis de la rejilla al plano no puede importar el
 * contrato (es JavaScript que corre en el pod), así que repite su regla. Esta prueba es el testigo de
 * que las dos dicen lo mismo: si alguien cambia una y no la otra, el croquis de prod quedaría distinto
 * del que el editor cree que hay.
 */
const MIG = '../../../../database/migrations-newdb/20261217103214_ub_pl26_r3_el_croquis_pasa_al_plano.js';
const mig = createRequire(__filename)(resolvePath(__dirname, MIG)) as {
  deLaRejillaAlPlano: (caras: unknown[]) => { id: string; fila: number; columna: number }[];
};

type Pieza = { id: string; racks: number };
const cara = (id: string, fixture_id: string, racks_modo: CaraDelPlano['racks_modo'], fila: number | null, columna: number | null, mira: CaraDelPlano['mira'], desde: number | null = null, hasta: number | null = null): CaraDelPlano => ({
  id, fixture_id, racks_modo, rack_desde: desde, rack_hasta: hasta, fila, columna, mira,
});

function lasDos(piezas: Pieza[], caras: CaraDelPlano[]) {
  const racks = racksPorPieza(piezas);
  const delContrato = deLaRejillaAlPlano(caras, racks);
  if (!delContrato.ok) throw new Error(delContrato.motivo);
  const conRacks = caras.map((c) => ({ ...c, racks: piezas.find((p) => p.id === c.fixture_id)?.racks ?? 0 }));
  return {
    contrato: delContrato.cambios.map(({ id, fila, columna }) => ({ id, fila, columna })).sort((a, b) => a.id.localeCompare(b.id)),
    migracion: mig.deLaRejillaAlPlano(conRacks).sort((a, b) => a.id.localeCompare(b.id)),
  };
}

describe('[UB.PL.26] la migración de R3 convierte igual que el dominio', () => {
  it('Padre Hidalgo, como está en prod: los renglones 1 a 4 pasan a 1, 3, 5 y 7', () => {
    const piezas = [{ id: 'A', racks: 22 }, { id: 'B', racks: 22 }, { id: 'C', racks: 18 }];
    const caras = [
      cara('Cn', 'C', 'nones', 1, 1, 'abajo'),
      cara('Bn', 'B', 'nones', 2, 1, 'abajo'),
      cara('Cp', 'C', 'pares', 2, 1, 'arriba'),
      cara('An', 'A', 'nones', 3, 1, 'abajo'),
      cara('Bp', 'B', 'pares', 3, 1, 'arriba'),
      cara('Ap', 'A', 'pares', 4, 1, 'arriba'),
    ];
    const { contrato, migracion } = lasDos(piezas, caras);
    expect(migracion).toEqual(contrato);
    expect(migracion).toEqual([
      { id: 'An', fila: 5, columna: 1 },
      { id: 'Ap', fila: 7, columna: 1 },
      { id: 'Bn', fila: 3, columna: 1 },
      { id: 'Bp', fila: 5, columna: 1 },
      { id: 'Cp', fila: 3, columna: 1 },
    ]);
  });

  it('pasillos de pie, varios lugares, una cabecera, un rango y una cara que no guarda nada', () => {
    const piezas = [{ id: 'A', racks: 10 }, { id: 'B', racks: 7 }, { id: 'K', racks: 3 }, { id: 'R', racks: 0 }];
    const caras = [
      cara('Ai', 'A', 'nones', 1, 1, 'izquierda'),
      cara('Ad', 'A', 'pares', 1, 1, 'derecha'),
      cara('Bi', 'B', 'rango', 1, 2, 'izquierda', 2, 6),
      cara('K', 'K', 'todos', 2, 2, 'abajo'),
      cara('R', 'R', 'ninguno', 2, 3, 'arriba'),
      cara('Bx', 'B', 'pares', null, null, null),
    ];
    const { contrato, migracion } = lasDos(piezas, caras);
    expect(migracion).toEqual(contrato);
  });

  it('tramos de nones con sus extremos', () => {
    const piezas = [{ id: 'B', racks: 22 }];
    const caras = [cara('B1', 'B', 'nones', 1, 1, 'abajo', 1, 11), cara('B2', 'B', 'nones', 1, 2, 'abajo', 13, 21)];
    const { contrato, migracion } = lasDos(piezas, caras);
    expect(migracion).toEqual(contrato);
    expect(migracion).toEqual([{ id: 'B2', fila: 1, columna: 8 }]);
  });

  it('sin caras colocadas, nada cambia', () => {
    const { contrato, migracion } = lasDos([{ id: 'A', racks: 4 }], [cara('A', 'A', 'todos', null, null, null)]);
    expect(migracion).toEqual([]);
    expect(contrato).toEqual([]);
  });
});
