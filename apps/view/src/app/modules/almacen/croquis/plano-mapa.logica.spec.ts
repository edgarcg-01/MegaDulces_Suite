import { describe, it, expect } from 'vitest';
import { revisarPlano, racksPorPieza, type FixtureFace, type WarehouseFixture } from '@megadulces/contracts';
import { carasDelDibujo, planoDelMapa, teclaEnLaCara, type CaraEnElMapa, type LugarEnElDibujo } from './plano-mapa.logica';

/**
 * `[UB.PL.26]` R4 — El croquis del Mapa, a escala. Cada caso es algo que el dibujo de R3 (por
 * vecindad) dice distinto de como es, y que el editor del plano ya permite hacer. Tres pistas por
 * cuadro y por eje: orilla de inicio, centro, orilla de fin.
 */
const cara = (id: string, fila: number, columna: number, mira: CaraEnElMapa['mira'], largo: number, pasillo: string | null = id[0]): CaraEnElMapa =>
  ({ id, fila, columna, mira, largo, pasillo });

/** Padre Hidalgo en prod después de R3: filas 1, 3, 5 y 7, todo en la columna 1. */
const PH = [
  cara('Cn', 1, 1, 'abajo', 11),
  cara('Bn', 3, 1, 'abajo', 11),
  cara('Cp', 3, 1, 'arriba', 11),
  cara('An', 5, 1, 'abajo', 11),
  cara('Bp', 5, 1, 'arriba', 11),
  cara('Ap', 7, 1, 'arriba', 11),
];

const de = (p: ReturnType<typeof planoDelMapa>, id: string) => p.caras.find((c) => c.id === id) as LugarEnElDibujo;
const cruza = (i0: number, n0: number, i1: number, n1: number) => i0 < i1 + n1 && i1 < i0 + n0;
const seEnciman = (a: Pick<LugarEnElDibujo, 'fila' | 'filas' | 'columna' | 'columnas'>, b: Pick<LugarEnElDibujo, 'fila' | 'filas' | 'columna' | 'columnas'>) =>
  cruza(a.fila, a.filas, b.fila, b.filas) && cruza(a.columna, a.columnas, b.columna, b.columnas);

describe('[UB.PL.26] R4 · Padre Hidalgo, como está hoy', () => {
  const p = planoDelMapa(PH);

  it('el plano mide lo que ocupa: 7 filas y 11 columnas, tres pistas por cuadro', () => {
    expect([p.filas, p.columnas]).toEqual([21, 33]);
  });

  it('cada cara va en la orilla de su fila que da a su corredor, de centro a centro de sus 11 racks', () => {
    expect(de(p, 'Cn')).toMatchObject({ fila: 3, filas: 1, columna: 2, columnas: 31, deLado: false });
    expect(de(p, 'Cp').fila).toBe(7);
    expect(de(p, 'Bn').fila).toBe(9);
    expect(de(p, 'Ap').fila).toBe(19);
  });

  it('⭐ espalda con espalda: una junto a la otra, cada una con su tira entera, sin encimarse', () => {
    expect(de(p, 'Cp').espalda && de(p, 'Bn').espalda).toBe(true);
    expect(de(p, 'Cn').espalda).toBe(false);
    expect(p.encimadas).toEqual([]);
  });

  it('los tres corredores llevan su letra, en el espacio entre las dos caras que se miran', () => {
    expect(p.corredores.map((c) => c.texto)).toEqual(['pasillo C', 'pasillo B', 'pasillo A']);
    expect(p.corredores[0]).toEqual({ fila: 4, filas: 3, columna: 2, columnas: 31, texto: 'pasillo C', deLado: false });
  });

  it('el orden del teclado es el de lectura, y no hay huecos que cortar', () => {
    expect(p.caras.map((c) => c.id)).toEqual(['Cn', 'Cp', 'Bn', 'Bp', 'An', 'Ap']);
    expect(p.cortes).toEqual([]);
  });
});

describe('[UB.PL.26] R4 · lo que el dibujo por vecindad decía mal', () => {
  it('⛔ un mueble de la columna 30 NO se dibuja debajo del de la columna 1, y el hueco lleva su corte', () => {
    const p = planoDelMapa([cara('A', 1, 1, 'abajo', 4), cara('X', 3, 30, 'abajo', 2)]);
    expect(de(p, 'X').columna).toBeGreaterThan(de(p, 'A').columna + de(p, 'A').columnas);
    // 25 columnas vacías se dibujan de 3, con una marca a la mitad: cien cuadros vacíos no son 4,400 px de nada.
    expect(p.columnas).toBe(27);
    expect(p.cortes).toEqual([{ eje: 'columna', linea: 17 }]);
  });

  it('un hueco de 3 cuadros o menos se dibuja entero y sin corte', () => {
    const p = planoDelMapa([cara('A', 1, 1, 'abajo', 2), cara('B', 1, 6, 'abajo', 2)]);
    expect(p.columnas).toBe(21);
    expect(p.cortes).toEqual([]);
  });

  it('⛔ una cara de lado se dibuja de pie: sus racks corren de arriba abajo', () => {
    const p = planoDelMapa([cara('A', 1, 1, 'abajo', 4), cara('D', 3, 6, 'izquierda', 3)]);
    expect(de(p, 'D')).toMatchObject({ deLado: true, fila: 8, filas: 7, columna: 16, columnas: 1 });
  });

  it('mirando a la derecha va en la orilla derecha de su columna; a la izquierda, en la izquierda', () => {
    const p = planoDelMapa([cara('I', 1, 1, 'izquierda', 2), cara('D', 1, 1, 'derecha', 2)]);
    expect([de(p, 'I').columna, de(p, 'D').columna]).toEqual([1, 3]);
    expect(de(p, 'I').espalda && de(p, 'D').espalda).toBe(true);
    expect(p.encimadas).toEqual([]);
  });

  it('⛔ una isla con sus cuatro caras en un cuadro: cada una en su orilla, ninguna tapada', () => {
    const p = planoDelMapa([
      cara('arr', 1, 1, 'arriba', 1, null),
      cara('aba', 1, 1, 'abajo', 1, null),
      cara('izq', 1, 1, 'izquierda', 1, null),
      cara('der', 1, 1, 'derecha', 1, null),
    ]);
    expect(p.encimadas).toEqual([]);
    expect(de(p, 'arr')).toMatchObject({ fila: 1, columna: 2 });
    expect(de(p, 'aba')).toMatchObject({ fila: 3, columna: 2 });
    expect(de(p, 'izq')).toMatchObject({ fila: 2, columna: 1 });
    expect(de(p, 'der')).toMatchObject({ fila: 2, columna: 3 });
  });

  it('⛔ dos caras que se tocan en una esquina no se enciman', () => {
    const p = planoDelMapa([cara('H', 2, 1, 'arriba', 3), cara('V', 2, 1, 'izquierda', 3)]);
    expect(p.encimadas).toEqual([]);
  });

  it('⛔ dos caras que se CRUZAN a media tira se dicen, no se tapa una con otra en silencio', () => {
    const p = planoDelMapa([cara('H', 3, 1, 'abajo', 5), cara('V', 1, 3, 'izquierda', 5)]);
    expect(p.encimadas).toEqual([['V', 'H']]);
  });

  it('⛔ un pasillo partido con su cabecera en medio: tres piezas con su paso entre ellas', () => {
    const p = planoDelMapa([
      cara('A1', 1, 1, 'abajo', 5, 'A'),
      cara('K', 1, 7, 'abajo', 2, 'K'),
      cara('A2', 1, 10, 'abajo', 6, 'A'),
    ]);
    const [a1, k, a2] = ['A1', 'K', 'A2'].map((id) => de(p, id));
    expect(k.columna).toBeGreaterThan(a1.columna + a1.columnas);
    expect(a2.columna).toBeGreaterThan(k.columna + k.columnas);
    expect(p.encimadas).toEqual([]);
  });

  it('⛔ lo que se puso en medio del corredor corta el rótulo: sólo se rotula donde se enfrentan', () => {
    const p = planoDelMapa([
      cara('An', 1, 1, 'abajo', 6, 'A'),
      cara('Ap', 4, 1, 'arriba', 6, 'A'),
      cara('isla', 2, 2, 'abajo', 2, null),
    ]);
    const a = p.corredores.filter((c) => c.texto === 'pasillo A');
    // Las columnas 2 y 3 las tapa la isla; la corrida más larga que se enfrenta es la 4–6. Y la isla
    // también mira a los pares de A, por la fila 3: ese tramo de corredor es suyo.
    expect(a).toEqual([
      { fila: 4, filas: 6, columna: 11, columnas: 7, texto: 'pasillo A', deLado: false },
      { fila: 7, filas: 3, columna: 5, columnas: 4, texto: 'pasillo A', deLado: false },
    ]);
    expect(a.some((r) => seEnciman(r, de(p, 'isla')))).toBe(false);
  });

  it('un corredor entre dos caras de lado se rotula de pie', () => {
    const p = planoDelMapa([cara('X', 1, 1, 'derecha', 3, 'X'), cara('Y', 1, 4, 'izquierda', 3, 'X')]);
    expect(p.corredores).toEqual([{ fila: 2, filas: 7, columna: 4, columnas: 6, texto: 'pasillo X', deLado: true }]);
  });

  it('dos caras pegadas, sin corredor entre ellas, no llevan rótulo', () => {
    expect(planoDelMapa([cara('A', 1, 1, 'abajo', 3), cara('B', 2, 1, 'arriba', 3)]).corredores).toEqual([]);
  });

  it('un corredor entre dos pasillos distintos lleva las dos letras', () => {
    const p = planoDelMapa([cara('A', 1, 1, 'abajo', 3, 'A'), cara('B', 3, 1, 'arriba', 3, 'B')]);
    expect(p.corredores[0].texto).toBe('pasillo A · B');
  });

  it('el plano se recorta: una tienda que empieza en la fila 50 se dibuja desde arriba', () => {
    const p = planoDelMapa([cara('A', 50, 40, 'abajo', 2)]);
    expect(de(p, 'A')).toMatchObject({ fila: 3, columna: 2 });
    expect([p.filas, p.columnas]).toEqual([3, 6]);
  });

  it('sin caras, nada que dibujar', () => {
    expect(planoDelMapa([])).toEqual({ filas: 0, columnas: 0, caras: [], corredores: [], cortes: [], encimadas: [] });
  });
});

describe('[UB.PL.26] R4 · la propuesta de un almacén que nadie acomodó', () => {
  const pieza = (id: string, tipo: string, pasillo: string, racks: number) =>
    ({ id, warehouse_id: 'w', zona: 'T', tipo, pasillo, racks, niveles: 4, fila: null, columna: null, orden: 0, label: null }) as unknown as WarehouseFixture;
  const sinLugar = (id: string, fixture_id: string, modo: string, slot: number) =>
    ({ id, fixture_id, slot, racks_modo: modo, rack_desde: null, rack_hasta: null, label: null, fila: null, columna: null, mira: null }) as unknown as FixtureFace;
  const piezas = [pieza('A', 'anaquel', 'A', 22), pieza('B', 'anaquel', 'B', 22), pieza('D', 'cabecera', 'D', 4)];
  const caras = [sinLugar('An', 'A', 'nones', 1), sinLugar('Ap', 'A', 'pares', 2), sinLugar('Bn', 'B', 'nones', 1), sinLugar('Bp', 'B', 'pares', 2), sinLugar('D', 'D', 'todos', 1)];

  it('⛔ se arma en el plano: corredores de un cuadro y la cabecera en su propia columna', () => {
    const d = carasDelDibujo(piezas, caras);
    expect(d.propuesto).toBe(true);
    expect(revisarPlano(d.caras, racksPorPieza(piezas)).ok).toBe(true);
    const lugar = Object.fromEntries(d.caras.map((c) => [c.id, [c.fila, c.columna, c.mira]]));
    expect(lugar).toEqual({
      An: [1, 1, 'abajo'], Ap: [3, 1, 'arriba'], Bn: [3, 1, 'abajo'], Bp: [5, 1, 'arriba'],
      // A un cuadro del anaquel más largo (11), de pie: no ensancha el corredor de A.
      D: [1, 13, 'derecha'],
    });
  });

  it('⛔ a escala no se encima ni ensancha un corredor por la cabecera de al lado', () => {
    const d = carasDelDibujo(piezas, caras);
    const largos: Record<string, number> = { An: 11, Ap: 11, Bn: 11, Bp: 11, D: 4 };
    const p = planoDelMapa(d.caras.map((c) => cara(c.id, c.fila as number, c.columna as number, c.mira as CaraEnElMapa['mira'], largos[c.id])));
    expect(p.encimadas).toEqual([]);
    const corredorA = p.corredores.find((c) => c.texto === 'pasillo A');
    expect(corredorA?.filas).toBe(3); // un cuadro: sus tres pistas
  });

  it('el largo que de verdad se dibuja separa la cabecera (un anaquel con ubicaciones de más)', () => {
    const d = carasDelDibujo(piezas, caras, (c) => (c.id === 'An' ? 13 : 0));
    expect(d.caras.find((c) => c.id === 'D')).toMatchObject({ columna: 15 });
  });

  it('⛔ si la propuesta no cabe en el plano, NO se dibuja encimada: las caras quedan sin lugar', () => {
    const muchas = Array.from({ length: 45 }, (_, i) => pieza('K' + i, 'cabecera', 'K', 2));
    const susCaras = muchas.map((p) => sinLugar('c' + p.id, p.id, 'todos', 1));
    const d = carasDelDibujo(muchas, susCaras);
    expect(d.propuesto).toBe(false);
    expect(d.caras.every((c) => c.fila == null)).toBe(true);
  });

  it('donde alguien ya acomodó, manda lo acomodado', () => {
    const puesta = [{ ...caras[0], fila: 9, columna: 9, mira: 'abajo' } as FixtureFace, ...caras.slice(1)];
    const d = carasDelDibujo(piezas, puesta);
    expect(d.propuesto).toBe(false);
    expect(d.caras[0]).toMatchObject({ fila: 9, columna: 9 });
  });
});

describe('[UB.PL.26] R4 · el teclado en una cara de lado', () => {
  it('arriba y abajo recorren sus racks; los lados cambian de cara', () => {
    expect(teclaEnLaCara('ArrowDown', true)).toBe('ArrowRight');
    expect(teclaEnLaCara('ArrowUp', true)).toBe('ArrowLeft');
    expect(teclaEnLaCara('ArrowRight', true)).toBe('ArrowDown');
    expect(teclaEnLaCara('ArrowLeft', true)).toBe('ArrowUp');
    expect(teclaEnLaCara('Home', true)).toBe('Home');
  });

  it('en una cara acostada las teclas son las de siempre', () => {
    expect(teclaEnLaCara('ArrowDown', false)).toBe('ArrowDown');
  });
});
