/**
 * `[ICR.SEG.2]` Las reglas puras del seguimiento: qué entra a la lista, en qué orden y a quién le toca. Los valores
 * esperados salen de las decisiones DS1, DS2 y DS5 (Edgar, 2026-12-09), calculados a mano, no del código.
 */
import { elegirLaLista, LISTA_BUSCAR, LISTA_RECONTAR, negativosApagados, prioridad, repartir, validarReglas, type RenglonDelCierre } from './seguimiento';

const renglon = (item_id: string, follow_up_group: string, abc_class: string | null, variance_value: number | null, counted_by: string[] | null = null): RenglonDelCierre =>
  ({ item_id, product_id: `p-${item_id}`, follow_up_group, abc_class, variance_value, counted_by });

describe('[ICR.SEG.2] validarReglas: una respuesta que no se entiende se declara', () => {
  it('las sugeridas (500, A, 7) sirven', () => {
    expect(validarReglas(500, ['A'], 7)).toBeNull();
    expect(validarReglas(0, ['A', 'B', 'C'], 1)).toBeNull();
  });
  it('la diferencia mínima es un monto de cero para arriba', () => {
    expect(validarReglas(-1, ['A'], 7)).toContain('diferencia');
    expect(validarReglas('500', ['A'], 7)).toContain('diferencia');
    expect(validarReglas(Number.NaN, ['A'], 7)).toContain('diferencia');
  });
  it('las clases son una lista no vacía de A, B o C', () => {
    expect(validarReglas(500, [], 7)).toContain('clases');
    expect(validarReglas(500, ['A', 'D'], 7)).toContain('clases');
    expect(validarReglas(500, 'A', 7)).toContain('clases');
  });
  it('el plazo es un número entero de días, desde uno', () => {
    expect(validarReglas(500, ['A'], 0)).toContain('plazo');
    expect(validarReglas(500, ['A'], 1.5)).toContain('plazo');
    expect(validarReglas(500, ['A'], '7')).toContain('plazo');
  });
});

describe('[ICR.SEG.2] prioridad: lo que no se puede medir primero, luego la diferencia más grande', () => {
  it('ordena', () => {
    const xs = [{ item_id: 'b', valor: 600 }, { item_id: 'a', valor: null }, { item_id: 'c', valor: 900 }, { item_id: 'd', valor: 600 }];
    expect([...xs].sort(prioridad).map((x) => x.item_id)).toEqual(['a', 'c', 'b', 'd']);
  });
});

describe('[ICR.SEG.2] elegirLaLista: DS1 y DS2', () => {
  const reglas = { diferencia_minima: 500, clases: ['A'] };
  const renglones = [
    renglon('cero-a-900', 'escrito_a_cero', 'A', 900),
    renglon('cero-a-400', 'escrito_a_cero', 'A', 400), // bajo el mínimo
    renglon('cero-a-500', 'escrito_a_cero', 'A', 500), // justo el mínimo: entra
    renglon('cero-a-sin', 'escrito_a_cero', 'A', null), // sin valor medible: entra (DS1)
    renglon('cero-b-900', 'escrito_a_cero', 'B', 900), // otra clase
    renglon('cero-nada', 'escrito_a_cero', null, 900), // sin clase
    renglon('una-a-700', 'contado_una_vez', 'A', 700, ['c1', 'c1']),
    renglon('kep-a-600', 'quedo_como_kepler', 'A', 600, ['c1', 'c2']),
    renglon('conf-a-9000', 'confirmado', 'A', 9000),
    renglon('neg-a-9000', 'negativo', 'A', 9000),
  ];
  const lista = elegirLaLista(renglones, reglas);

  it('busca lo escrito a cero; recuenta lo contado una vez y lo quedado como Kepler; lo demás no entra', () => {
    expect(lista.map((t) => [t.item_id, t.lista])).toEqual([
      ['cero-a-sin', LISTA_BUSCAR],
      ['cero-a-900', LISTA_BUSCAR],
      ['una-a-700', LISTA_RECONTAR],
      ['kep-a-600', LISTA_RECONTAR],
      ['cero-a-500', LISTA_BUSCAR],
    ]);
  });
  it('excluye a quien lo contó, una vez cada persona', () => {
    expect(lista.find((t) => t.item_id === 'una-a-700')!.excluidos).toEqual(['c1']);
    expect(lista.find((t) => t.item_id === 'kep-a-600')!.excluidos).toEqual(['c1', 'c2']);
    expect(lista.find((t) => t.item_id === 'cero-a-900')!.excluidos).toEqual([]);
  });
  it('con otras reglas, otra lista: la regla es el dato, no el código', () => {
    expect(elegirLaLista(renglones, { diferencia_minima: 0, clases: ['B'] }).map((t) => t.item_id)).toEqual(['cero-b-900']);
  });
});

describe('[ICR.SEG.2] repartir: un dueño por tarea, nunca quien lo contó, la carga pareja (DS5)', () => {
  const t = (id: string, valor: number | null, excluidos: string[] = [], dueno: string | null = null) => ({ id, item_id: `i-${id}`, valor, excluidos, dueno });

  it('reparte en orden de prioridad a la persona con menos tareas; en empate, la primera de la lista', () => {
    const r = repartir([t('1', 100), t('2', 900), t('3', 500), t('4', null)], ['ana', 'beto']);
    // Orden: 4 (sin valor), 2, 3, 1 → ana, beto, ana, beto.
    expect(Object.fromEntries(r.cambios)).toEqual({ '4': 'ana', '2': 'beto', '3': 'ana', '1': 'beto' });
    expect(Object.fromEntries(r.carga)).toEqual({ ana: 2, beto: 2 });
    expect(r.sin_quien).toEqual([]);
  });
  it('quien contó no recibe la tarea, aunque tenga menos carga', () => {
    const r = repartir([t('1', 900, ['ana']), t('2', 800, ['ana'])], ['ana', 'beto']);
    expect(Object.fromEntries(r.cambios)).toEqual({ '1': 'beto', '2': 'beto' });
  });
  it('quien ya la tiene y sigue en la lista la conserva; la de quien salió pasa a otra', () => {
    const r = repartir([t('1', 900, [], 'ana'), t('2', 800, [], 'carla')], ['ana', 'beto']);
    expect(Object.fromEntries(r.cambios)).toEqual({ '2': 'beto' });
  });
  it('si nadie de la lista puede hacerla, se queda pendiente y se dice', () => {
    const r = repartir([t('1', 900, ['beto'], 'carla'), t('2', 800, ['beto'])], ['beto']);
    expect(Object.fromEntries(r.cambios)).toEqual({ '1': null });
    expect(r.sin_quien).toEqual(['1', '2']);
  });
  it('un dueño excluido (dato inconsistente) no la conserva', () => {
    const r = repartir([t('1', 900, ['ana'], 'ana')], ['ana', 'beto']);
    expect(Object.fromEntries(r.cambios)).toEqual({ '1': 'beto' });
  });
});

describe('[ICR.SEG.30] negativosApagados: el interruptor por sucursal', () => {
  it('sin variable, encendido: es la regla de Edgar', () => {
    expect(negativosApagados('01', undefined)).toBe(false);
    expect(negativosApagados('01', '')).toBe(false);
  });
  it('apaga sólo las nombradas, o todas con *', () => {
    expect([negativosApagados('01', '01, 03'), negativosApagados('03', '01, 03'), negativosApagados('02', '01, 03')]).toEqual([true, true, false]);
    expect([negativosApagados('02', '*'), negativosApagados(null, '*'), negativosApagados(null, '01')]).toEqual([true, true, false]);
  });
});
