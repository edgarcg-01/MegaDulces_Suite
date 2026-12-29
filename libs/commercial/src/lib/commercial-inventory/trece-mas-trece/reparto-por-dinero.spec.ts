import { enOrdenDeReparto, type CriterioDeReparto, type LugarDeTarea } from './reparto-del-recuento';

/** `[ICR.8E.20]` Lo que más dinero mueve se recuenta primero; lo demás conserva el orden de siempre. */
interface Tarea extends LugarDeTarea {
  id: string;
  item_id: string | null;
  orden: number;
}
const t = (id: string, orden: number, anaquel: string, item: string | null = `p-${id}`): Tarea => ({ id, item_id: item, orden, anaquel, nivel: `${anaquel}-1` });
const TAREAS = [t('a', 1, 'TA01'), t('b', 2, 'TB01'), t('c', 3, 'TC01')];
const criterio = (x: Partial<CriterioDeReparto> = {}): CriterioDeReparto => ({
  persona: 'yo',
  piso: { recontando: [], contandose: new Set() },
  pasilloDe: new Map([['TA01', 'TA'], ['TB01', 'TB'], ['TC01', 'TC']]),
  equipos: { mios: ['TA'], deOtros: ['TC'] },
  ultimo: { anaquel: 'TA01', nivel: 'TA01-1' },
  ...x,
});
const orden = (c: CriterioDeReparto, tareas = TAREAS) => enOrdenDeReparto(tareas, (x) => ({ anaquel: x.anaquel, nivel: x.nivel }), c).map((x) => x.id);

describe('[ICR.8E.20] el recuento más caro primero', () => {
  it('sin dinero medido, el orden es el de siempre: mi pasillo, el de nadie, el de otro equipo', () => {
    expect(orden(criterio())).toEqual(['a', 'b', 'c']);
    expect(orden(criterio({ loMasCaro: new Set() }))).toEqual(['a', 'b', 'c']);
  });

  it('⭐ lo más caro va antes aunque sea la tarea más nueva y esté en el pasillo de otro equipo', () => {
    expect(orden(criterio({ loMasCaro: new Set(['p-c']) }))).toEqual(['c', 'a', 'b']);
  });

  it('entre dos caras manda el orden de siempre, y ninguna tarea se pierde', () => {
    expect(orden(criterio({ loMasCaro: new Set(['p-c', 'p-a']) }))).toEqual(['a', 'c', 'b']);
  });

  it('una tarea sin producto (barrido de anaquel) nunca cuenta como cara', () => {
    expect(orden(criterio({ loMasCaro: new Set(['p-b']) }), [t('barrido', 1, 'TA01', null), ...TAREAS])).toEqual(['b', 'barrido', 'a', 'c']);
  });
});
