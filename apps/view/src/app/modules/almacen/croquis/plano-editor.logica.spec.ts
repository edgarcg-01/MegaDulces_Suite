import { racksPorPieza, type CaraDelPlano } from '@megadulces/contracts';
import {
  PLANO_MINIMO,
  aplicarCambios,
  cuadroBajo,
  deshacerMover,
  gestoDeTecla,
  laQueNacio,
  lugarEnPalabras,
  rackDondeSeUnio,
  rectDeCara,
  soltarEn,
  tramosQueSeTocan,
  ventanaDelPlano,
} from './plano-editor.logica';

/**
 * `[UB.PL.26]` R3 — El editor del plano traduce lo que hace la persona a gestos de la API. Si una
 * flecha moviera dos cuadros, o deshacer no regresara la cara a su lugar exacto, el croquis queda
 * distinto de la tienda sin que nadie lo note: el servidor acepta cualquier lugar libre.
 *
 * El plano de fondo es el de Padre Hidalgo ya pasado a cuadros (las 6 caras colocadas en prod el
 * 2026-12-17): C arriba, B y A debajo, espalda con espalda.
 */
const piezas = [
  { id: 'A', racks: 22 },
  { id: 'B', racks: 22 },
  { id: 'C', racks: 18 },
  { id: 'D', racks: 3 },
];
const racks = racksPorPieza(piezas);
const cara = (id: string, fixture_id: string, racks_modo: CaraDelPlano['racks_modo'], l: [number, number, CaraDelPlano['mira']] | null, desde: number | null = null, hasta: number | null = null): CaraDelPlano => ({
  id,
  fixture_id,
  racks_modo,
  rack_desde: desde,
  rack_hasta: hasta,
  fila: l ? l[0] : null,
  columna: l ? l[1] : null,
  mira: l ? l[2] : null,
});
const plano: CaraDelPlano[] = [
  cara('Cn', 'C', 'nones', [1, 1, 'abajo']),
  cara('Bn', 'B', 'nones', [3, 1, 'abajo']),
  cara('Cp', 'C', 'pares', [3, 1, 'arriba']),
  cara('Bp', 'B', 'pares', [5, 1, 'arriba']),
  cara('An', 'A', 'nones', [5, 1, 'abajo']),
  cara('Ap', 'A', 'pares', [7, 1, 'arriba']),
  cara('D', 'D', 'todos', null),
];

describe('[UB.PL.26] dónde se dibuja cada cara', () => {
  it('una cara que mira abajo corre a lo ancho, una racks por cuadro', () => {
    expect(rectDeCara(plano[1], racks)).toEqual({ fila: 3, columna: 1, filas: 1, columnas: 11 });
  });

  it('una que mira a un lado corre a lo alto', () => {
    expect(rectDeCara(cara('D', 'D', 'todos', [2, 14, 'derecha']), racks)).toEqual({ fila: 2, columna: 14, filas: 3, columnas: 1 });
  });

  it('la de la bandeja no se dibuja en el plano', () => {
    expect(rectDeCara(plano[6], racks)).toBeNull();
  });

  it('el plano dibujado es lo ocupado más un margen, y nunca menos que el mínimo', () => {
    expect(ventanaDelPlano(plano, racks)).toEqual({ filas: PLANO_MINIMO.filas, columnas: PLANO_MINIMO.columnas });
    const lejos = [...plano, cara('X', 'D', 'todos', [40, 50, 'abajo'])];
    expect(ventanaDelPlano(lejos, racks)).toEqual({ filas: 44, columnas: 56 });
  });

  it('⛔ nunca más grande que el plano entero', () => {
    const borde = [cara('X', 'D', 'todos', [118, 118, 'abajo'])];
    expect(ventanaDelPlano(borde, racks)).toEqual({ filas: 120, columnas: 120 });
  });
});

describe('[UB.PL.26] el cuadro bajo el puntero', () => {
  const v = { filas: 16, columnas: 24 };
  it('cuenta desde 1, con el cuadro entero', () => {
    expect(cuadroBajo(0, 0, 28, v)).toEqual({ fila: 1, columna: 1 });
    expect(cuadroBajo(27.9, 27.9, 28, v)).toEqual({ fila: 1, columna: 1 });
    expect(cuadroBajo(28, 56, 28, v)).toEqual({ fila: 3, columna: 2 });
  });
  it('⛔ fuera del plano dibujado no hay cuadro', () => {
    expect(cuadroBajo(-1, 5, 28, v)).toBeNull();
    expect(cuadroBajo(24 * 28, 5, 28, v)).toBeNull();
    expect(cuadroBajo(5, 16 * 28, 28, v)).toBeNull();
  });
});

describe('[UB.PL.26] soltar', () => {
  it('una cabecera de la bandeja se suelta en medio del corredor, mirando abajo', () => {
    const r = soltarEn(plano, racks, 'D', { fila: 2, columna: 14 });
    expect(r).toEqual({ ok: true, cambios: [{ id: 'D', fila: 2, columna: 14, mira: 'abajo' }] });
  });
  it('⛔ encima de un frente que mira igual, no', () => {
    const r = soltarEn(plano, racks, 'D', { fila: 1, columna: 9 });
    expect(r.ok).toBe(false);
  });
  it('conserva hacia dónde miraba si no se dice otra cosa', () => {
    const r = soltarEn(plano, racks, 'Ap', { fila: 9, columna: 1 });
    expect(r).toEqual({ ok: true, cambios: [{ id: 'Ap', fila: 9, columna: 1, mira: 'arriba' }] });
  });
});

describe('[UB.PL.26] el teclado', () => {
  it('una flecha mueve la cara UN cuadro', () => {
    expect(gestoDeTecla(plano, racks, 'Ap', { key: 'ArrowDown', shift: false })).toEqual({
      ok: true,
      cambios: [{ id: 'Ap', fila: 8, columna: 1, mira: 'arriba' }],
    });
    expect(gestoDeTecla(plano, racks, 'Ap', { key: 'ArrowRight', shift: false })).toEqual({
      ok: true,
      cambios: [{ id: 'Ap', fila: 7, columna: 2, mira: 'arriba' }],
    });
  });

  it('Shift + flecha mueve el mueble entero: las dos caras espalda con espalda', () => {
    // An y Bp pisan los mismos cuadros de la fila 5: son el anaquel entre el pasillo B y el A.
    // Las demás caras están en otros renglones y no se mueven.
    const r = gestoDeTecla(plano, racks, 'An', { key: 'ArrowRight', shift: true });
    expect(r).toEqual({
      ok: true,
      cambios: [
        { id: 'Bp', fila: 5, columna: 2, mira: 'arriba' },
        { id: 'An', fila: 5, columna: 2, mira: 'abajo' },
      ],
    });
  });

  it('R gira la cara un cuarto de vuelta a la derecha, sobre su primer cuadro', () => {
    const r = gestoDeTecla(plano, racks, 'Ap', { key: 'r', shift: false });
    expect(r).toEqual({ ok: true, cambios: [{ id: 'Ap', fila: 7, columna: 1, mira: 'derecha' }] });
  });

  it('⛔ una flecha que choca no se acepta, y dice por qué', () => {
    const r = gestoDeTecla(plano, racks, 'Ap', { key: 'ArrowUp', shift: false });
    // Subir un cuadro lo pone en la fila 6, libre; dos lo pondrían encima de Bp, que mira igual.
    expect(r?.ok).toBe(true);
    const arriba = aplicarCambios(plano, r && r.ok ? r.cambios : []);
    const otra = gestoDeTecla(arriba, racks, 'Ap', { key: 'ArrowUp', shift: false });
    expect(otra).toEqual({ ok: false, motivo: expect.stringMatching(/mirando para ese lado/) });
  });

  it('una flecha pone la cara de la bandeja en el primer cuadro libre; R sin lugar no gira nada', () => {
    // C nones ocupa la fila 1 de la columna 1 a la 9 mirando abajo: lo primero libre es la columna 10.
    expect(gestoDeTecla(plano, racks, 'D', { key: 'ArrowDown', shift: false })).toEqual({ ok: true, cambios: [{ id: 'D', fila: 1, columna: 10, mira: 'abajo' }] });
    expect(gestoDeTecla(plano, racks, 'D', { key: 'r', shift: false })).toEqual({ ok: false, motivo: expect.any(String) });
  });

  it('una tecla que no es del editor no hace nada', () => {
    expect(gestoDeTecla(plano, racks, 'Ap', { key: 'Tab', shift: false })).toBeNull();
    expect(gestoDeTecla(plano, racks, 'Ap', { key: 'a', shift: false })).toBeNull();
  });
});

describe('[UB.PL.26] deshacer', () => {
  it('regresa cada cara movida a su lugar EXACTO, con hacia dónde miraba', () => {
    const r = gestoDeTecla(plano, racks, 'Ap', { key: 'r', shift: false });
    const cambios = r && r.ok ? r.cambios : [];
    expect(deshacerMover(plano, cambios)).toEqual({ tipo: 'mover', gestos: [{ id: 'Ap', fila: 7, columna: 1, mira: 'arriba' }] });
  });

  it('una que venía de la bandeja vuelve a la bandeja', () => {
    const r = soltarEn(plano, racks, 'D', { fila: 2, columna: 14 });
    expect(deshacerMover(plano, r.ok ? r.cambios : [])).toEqual({ tipo: 'mover', gestos: [{ id: 'D', fila: null, columna: null, mira: null }] });
  });

  it('la cara que nace al partir es la que no estaba antes', () => {
    expect(laQueNacio([{ id: 'a' }, { id: 'b' }], [{ id: 'a' }, { id: 'b' }, { id: 'c' }])).toBe('c');
    expect(laQueNacio([{ id: 'a' }], [{ id: 'a' }])).toBeNull();
  });

  it('para volver a partir lo unido, el rack donde empezaba el segundo tramo', () => {
    const a = cara('Bn', 'B', 'nones', [3, 1, 'abajo'], 1, 11);
    const b = cara('Bn2', 'B', 'nones', [3, 7, 'abajo'], 13, 21);
    expect(rackDondeSeUnio(a, b, 22)).toBe(13);
    expect(rackDondeSeUnio(b, a, 22)).toBe(13);
  });
});

describe('[UB.PL.26] unir se ofrece sólo si los tramos se tocan', () => {
  const partido = [
    cara('Bn', 'B', 'nones', [3, 1, 'abajo'], 1, 11),
    cara('Bn2', 'B', 'nones', [3, 7, 'abajo'], 13, 21),
    cara('Bp', 'B', 'pares', [5, 1, 'arriba']),
  ];
  it('dos tramos pegados del mismo mueble, sí', () => {
    expect(tramosQueSeTocan(partido, racks)).toEqual([{ a: 'Bn', b: 'Bn2' }]);
  });
  it('⛔ separados por un cuadro, no', () => {
    const separados = partido.map((c) => (c.id === 'Bn2' ? { ...c, columna: 8 } : c));
    expect(tramosQueSeTocan(separados, racks)).toEqual([]);
  });
  it('⛔ mirando a lados distintos, no', () => {
    const girado = partido.map((c) => (c.id === 'Bn2' ? { ...c, mira: 'arriba' as const } : c));
    expect(tramosQueSeTocan(girado, racks)).toEqual([]);
  });
  it('⛔ de muebles distintos, aunque se toquen, no', () => {
    const ajeno = [cara('An', 'A', 'nones', [3, 1, 'abajo'], 1, 11), cara('Bn2', 'B', 'nones', [3, 7, 'abajo'], 13, 21)];
    expect(tramosQueSeTocan(ajeno, racks)).toEqual([]);
  });
});

describe('[UB.PL.26] el lugar en palabras', () => {
  it('dice fila, columna y hacia dónde mira', () => {
    expect(lugarEnPalabras({ fila: 5, columna: 1, mira: 'abajo' })).toBe('fila 5, columna 1, mira abajo');
    expect(lugarEnPalabras({ fila: 2, columna: 14, mira: 'derecha' })).toBe('fila 2, columna 14, mira a la derecha');
    expect(lugarEnPalabras({ fila: null, columna: null, mira: null })).toBe('fuera del plano');
  });
});
