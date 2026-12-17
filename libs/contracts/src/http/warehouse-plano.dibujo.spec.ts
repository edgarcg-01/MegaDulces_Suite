import { plantaOcupada } from './warehouse-plano.contract';
import { plantaDeCaras, type FixtureFace } from './warehouse-fixtures.contract';

/**
 * `[UB.PL.26]` R3 — El croquis de consulta dibuja por vecindad. Con el plano en cuadros, entre dos
 * muebles queda aire (el corredor), y si ese aire se cuela al dibujo pasan dos cosas medidas: el
 * corredor pierde la letra que lo nombra («pasillo B» donde decía «pasillo A · B») y una sola cara al
 * fondo del plano arma miles de celdas en cada redibujo.
 *
 * El caso es Padre Hidalgo, con sus 6 caras ya pasadas al plano (filas 1, 3, 5 y 7).
 */
const cara = (id: string, fixture_id: string, fila: number | null, columna: number | null, mira: FixtureFace['mira']): FixtureFace =>
  ({ id, fixture_id, slot: 1, racks_modo: 'nones', rack_desde: null, rack_hasta: null, label: null, fila, columna, mira }) as FixtureFace;

const ph: FixtureFace[] = [
  cara('Cn', 'C', 1, 1, 'abajo'),
  cara('Bn', 'B', 3, 1, 'abajo'),
  cara('Cp', 'C', 3, 1, 'arriba'),
  cara('An', 'A', 5, 1, 'abajo'),
  cara('Bp', 'B', 5, 1, 'arriba'),
  cara('Ap', 'A', 7, 1, 'arriba'),
  cara('D', 'D', null, null, null),
];

describe('[UB.PL.26] la planta del croquis de consulta, en el plano en cuadros', () => {
  it('sólo trae los renglones con caras, en orden, sin el aire de los corredores', () => {
    expect(plantaOcupada(ph).map((r) => r[0].fila)).toEqual([1, 3, 5, 7]);
  });

  it('el renglón anterior es el mueble de arriba: espalda con espalda en el mismo lugar', () => {
    const p = plantaOcupada(ph);
    expect(p[1][0].caras).toEqual({ abajo: ph[1], arriba: ph[2] });
    expect(p[1][0].cuantas).toBe(2);
    // ⛔ La de antes, sobre el mismo plano, pone renglones vacíos entre dos muebles: el «de arriba»
    // del renglón 3 sería el 2, que es el corredor.
    expect(plantaDeCaras(ph)[1].every((celda) => celda.cuantas === 0)).toBe(true);
  });

  it('sólo trae los lugares con caras, aunque estén lejos', () => {
    const lejos = [cara('X', 'X', 2, 40, 'derecha'), cara('Y', 'Y', 2, 3, 'abajo')];
    expect(plantaOcupada(lejos)).toEqual([
      [
        { fila: 2, columna: 3, caras: { abajo: lejos[1] }, cuantas: 1 },
        { fila: 2, columna: 40, caras: { derecha: lejos[0] }, cuantas: 1 },
      ],
    ]);
  });

  it('⛔ una cara al fondo del plano no arma celdas vacías', () => {
    const fondo = [cara('X', 'X', 120, 120, 'abajo')];
    expect(plantaOcupada(fondo).flat()).toHaveLength(1);
  });

  it('sin caras colocadas, nada que dibujar', () => {
    expect(plantaOcupada([ph[6]])).toEqual([]);
  });
});
