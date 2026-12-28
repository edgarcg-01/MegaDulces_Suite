import { enOrdenDeReparto, estaOcupado, type CriterioDeReparto, type EnElPiso, type LugarDeTarea, type Piso } from './reparto-del-recuento';

/**
 * `[ICR.RP.1]` Nunca dos personas en un nivel, nunca más de dos en un anaquel, y sin amontonarse en un pasillo. Sin base.
 *
 * ⚠️ Sin `import` de `vitest`: el runner inyecta los globales.
 */
const en = (persona: string, anaquel: string | null, nivel: string | null): EnElPiso => ({ persona, anaquel, nivel });
const piso = (recontando: EnElPiso[], contandose: string[] = []): Piso => ({ recontando, contandose: new Set(contandose) });
const lugar = (anaquel: string | null, nivel: string | null): LugarDeTarea => ({ anaquel, nivel });

describe('[ICR.RP.1] estaOcupado', () => {
  it('CONTROL: un anaquel vacío, y otro nivel de un anaquel con UNA persona, están libres', () => {
    expect(estaOcupado(lugar('TA01', 'n1'), 'ana', piso([]))).toBe(false);
    expect(estaOcupado(lugar('TA01', 'n1'), 'ana', piso([en('beto', 'TA01', 'n2')]))).toBe(false);
  });
  it('⛔ dos en el mismo nivel, nunca', () => {
    expect(estaOcupado(lugar('TA01', 'n1'), 'ana', piso([en('beto', 'TA01', 'n1')]))).toBe(true);
  });
  it('⛔ tres en el mismo anaquel, nunca, aunque su nivel esté libre', () => {
    expect(estaOcupado(lugar('TA01', 'n3'), 'ana', piso([en('beto', 'TA01', 'n1'), en('caro', 'TA01', 'n2')]))).toBe(true);
    // CONTROL: el anaquel de al lado no se cierra por eso.
    expect(estaOcupado(lugar('TA02', 'x1'), 'ana', piso([en('beto', 'TA01', 'n1'), en('caro', 'TA01', 'n2')]))).toBe(false);
  });
  it('dos tareas de la MISMA persona son una persona', () => {
    expect(estaOcupado(lugar('TA01', 'n3'), 'ana', piso([en('beto', 'TA01', 'n1'), en('beto', 'TA01', 'n2')]))).toBe(false);
  });
  it('un anaquel que alguien está contando no recibe a nadie', () => {
    expect(estaOcupado(lugar('TA01', 'n1'), 'ana', piso([], ['TA01']))).toBe(true);
  });
  it('un anaquel entero (barrido) choca con cualquiera que esté ahí, en los dos sentidos', () => {
    expect(estaOcupado(lugar('TA01', null), 'ana', piso([en('beto', 'TA01', 'n1')]))).toBe(true);
    expect(estaOcupado(lugar('TA01', 'n1'), 'ana', piso([en('beto', 'TA01', null)]))).toBe(true);
  });
  it('una tarea sin un solo lugar (dirigido, búsqueda) ni espera ni ocupa', () => {
    expect(estaOcupado(lugar(null, null), 'ana', piso([en('beto', null, null)], ['TA01']))).toBe(false);
    expect(estaOcupado(lugar('TA01', 'n1'), 'ana', piso([en('beto', null, null)]))).toBe(false);
  });
});

describe('[ICR.RP.1] enOrdenDeReparto', () => {
  const T = (id: string, anaquel: string | null, orden: number) => ({ id, orden, l: lugar(anaquel, `${id}-n`) });
  const pasilloDe = new Map([['TA01', 'TA'], ['TA02', 'TA'], ['TB01', 'TB'], ['TC01', 'TC']]);
  const orden = (ts: ReturnType<typeof T>[], c: Partial<CriterioDeReparto> = {}) =>
    enOrdenDeReparto(ts, (t) => t.l, { persona: 'ana', piso: piso([]), pasilloDe, equipos: { mios: [], deOtros: [] }, ultimo: null, ...c }).map((t) => t.id);
  const tres = [T('a', 'TA01', 1), T('b', 'TB01', 2), T('c', 'TC01', 3)];

  it('CONTROL: sin gente ni equipos, la más vieja primero, como siempre', () => expect(orden([tres[2], tres[0], tres[1]])).toEqual(['a', 'b', 'c']));
  it('primero mi pasillo, luego los que no tienen equipo, al final los de otro equipo; ninguna se pierde', () =>
    expect(orden(tres, { equipos: { mios: ['TC'], deOtros: ['TA'] } })).toEqual(['c', 'b', 'a']));
  it('gana el pasillo con menos gente, sumando a quien cuenta y a quien recuenta', () => {
    expect(orden(tres, { piso: piso([en('beto', 'TA02', 'x')]) })).toEqual(['b', 'c', 'a']);
    expect(orden(tres, { piso: piso([en('beto', 'TA02', 'x')], ['TA02', 'TB01']) })).toEqual(['c', 'b', 'a']);
  });
  it('mi equipo manda sobre la gente', () => expect(orden(tres, { equipos: { mios: ['TA'], deOtros: [] }, piso: piso([en('beto', 'TA02', 'x')]) })[0]).toBe('a'));
  it('a igual gente, sigue en su pasillo y en su anaquel', () => {
    expect(orden(tres, { ultimo: lugar('TB01', 'n') })).toEqual(['b', 'a', 'c']);
    expect(orden([T('a', 'TA01', 1), T('d', 'TA02', 2)], { ultimo: lugar('TA02', 'n') })).toEqual(['d', 'a']);
  });
  it('en el mismo pasillo, primero el anaquel vacío', () => expect(orden([T('a', 'TA01', 1), T('d', 'TA02', 2)], { piso: piso([en('beto', 'TA01', 'x')]) })).toEqual(['d', 'a']));
  it('un anaquel sin pasillo conocido no revienta ni se pierde', () => expect(orden([T('z', 'ZZ', 1), T('y', null, 2)])).toEqual(['z', 'y']));
});
