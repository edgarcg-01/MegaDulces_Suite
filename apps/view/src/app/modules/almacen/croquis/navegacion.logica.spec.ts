import { describe, it, expect } from 'vitest';
import { numerarFrentes, frentesEnOrden, moverFoco, type RenglonNavegable } from './navegacion.logica';

/** Un frente de mentira: su nombre alcanza para ver en qué orden quedó. */
type F = string;

/** Un renglón del croquis con sus muebles, cada uno con las caras que se le pasen. */
const renglon = (...muebles: Array<Array<F | null>>): RenglonNavegable<F> => ({
  muebles: muebles.map((caras) => ({ caras: caras.map((frente) => ({ frente, nav: 0 })) })),
});

describe('[UB.PL.23] las flechas recorren el croquis en el orden del DIBUJO', () => {
  it('numera renglón por renglón, mueble por mueble, cara por cara', () => {
    const r = [renglon(['A nones', 'A pares'], ['B nones']), renglon(['C nones'])];
    expect(numerarFrentes(r)).toBe(4);
    expect(frentesEnOrden(r)).toEqual(['A nones', 'A pares', 'B nones', 'C nones']);
    expect(r[0].muebles[1].caras[0].nav).toBe(2);
    expect(r[1].muebles[0].caras[0].nav).toBe(3);
  });

  it('⛔ una cara que NO guarda códigos queda en -1 y no consume un número', () => {
    // Una caja o un mostrador se dibuja y no tiene racks: si gastara un número, la flecha
    // tendría un escalón sin nada que enfocar y el foco parecería trabado.
    const r = [renglon(['A nones'], [null], ['B nones'])];
    expect(numerarFrentes(r)).toBe(2);
    expect(r[0].muebles[1].caras[0].nav).toBe(-1);
    expect(r[0].muebles[2].caras[0].nav).toBe(1);
    expect(frentesEnOrden(r)).toEqual(['A nones', 'B nones']);
  });

  it('⛔ el orden NO es el alfabético de los pasillos: es el que quedó acomodado', () => {
    // Es la razón de que esta pieza exista. La rejilla de abajo ordena por letra; el croquis,
    // por fila y columna de la planta. Numerar con el índice de la rejilla manda la flecha de
    // abajo a otra parte de la tienda.
    const r = [renglon(['C nones']), renglon(['A nones'])];
    numerarFrentes(r);
    expect(frentesEnOrden(r)).toEqual(['C nones', 'A nones']);
  });

  it('⛔ un frente que el dibujo saca VACÍO tampoco se recorre', () => {
    // El caso real: el frente de los pares de un pasillo con un solo rack. Tiene frente, se dibuja,
    // y no saca ni un botón — numerarlo dejaría un escalón del que las flechas no pueden salir,
    // porque su cuenta de columnas es cero.
    const r = [renglon(['A nones', 'A pares'], ['B nones'])];
    const tieneRacks = (f: F) => f !== 'A pares';
    expect(numerarFrentes(r, tieneRacks)).toBe(2);
    expect(r[0].muebles[0].caras[1].nav).toBe(-1);
    expect(r[0].muebles[1].caras[0].nav).toBe(1);
    expect(frentesEnOrden(r, tieneRacks)).toEqual(['A nones', 'B nones']);
  });

  it('un croquis vacío numera cero frentes', () => {
    expect(numerarFrentes([])).toBe(0);
    expect(frentesEnOrden([])).toEqual([]);
  });
});

describe('[UB.PL.23] a dónde va el foco con cada tecla', () => {
  const largos = [22, 2, 5]; // un anaquel largo, una cabecera, un anaquel corto

  it('derecha y izquierda recorren el frente y se topan en sus extremos', () => {
    expect(moverFoco('ArrowRight', { fi: 0, ci: 0 }, largos)).toEqual({ fi: 0, ci: 1 });
    expect(moverFoco('ArrowLeft', { fi: 0, ci: 0 }, largos)).toEqual({ fi: 0, ci: 0 });
    expect(moverFoco('ArrowRight', { fi: 0, ci: 21 }, largos)).toEqual({ fi: 0, ci: 21 });
  });

  it('⛔ al pasar a un frente más CORTO, la columna se recorta al último que existe', () => {
    // Sin esto el foco queda en una celda que no está dibujada y no se ve dónde quedó.
    expect(moverFoco('ArrowDown', { fi: 0, ci: 18 }, largos)).toEqual({ fi: 1, ci: 1 });
  });

  it('arriba y abajo se topan en el primer y el último frente', () => {
    expect(moverFoco('ArrowUp', { fi: 0, ci: 3 }, largos)).toEqual({ fi: 0, ci: 3 });
    expect(moverFoco('ArrowDown', { fi: 2, ci: 1 }, largos)).toEqual({ fi: 2, ci: 1 });
  });

  it('Inicio y Fin van a los extremos del frente donde se está', () => {
    expect(moverFoco('Home', { fi: 0, ci: 7 }, largos)).toEqual({ fi: 0, ci: 0 });
    expect(moverFoco('End', { fi: 2, ci: 0 }, largos)).toEqual({ fi: 2, ci: 4 });
  });

  it('⛔ una tecla que no mueve devuelve null: el navegador conserva lo suyo', () => {
    // La prueba negativa de la pieza. Si devolviera un foco, el componente llamaría a
    // preventDefault() y se comería Tab, Enter y escribir en un campo.
    expect(moverFoco('Tab', { fi: 0, ci: 0 }, largos)).toBeNull();
    expect(moverFoco('Enter', { fi: 0, ci: 0 }, largos)).toBeNull();
    expect(moverFoco('a', { fi: 0, ci: 0 }, largos)).toBeNull();
  });

  it('sin frentes, o parado en uno sin racks, no se mueve nada', () => {
    expect(moverFoco('ArrowRight', { fi: 0, ci: 0 }, [])).toBeNull();
    expect(moverFoco('ArrowRight', { fi: 0, ci: 0 }, [0, 3])).toBeNull();
  });
});
