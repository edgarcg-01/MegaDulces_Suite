import { terminoElRecorrido } from './recorrido';

/** `[ICR.SEG.14]` DS19 (Edgar, 18-dic): un producto cierra cuando la persona termina el recorrido, no en su última ubicación. */
describe('[ICR.SEG.14] DS19: cuándo termina el recorrido', () => {
  const paso = (...stops: string[][]) => ({ stops: stops.map((task_ids) => ({ task_ids })) });

  it('mientras quede una parada de un producto que se puede contar, no terminó', () => {
    expect(terminoElRecorrido([paso(['t1']), paso(['t2', 't3'])], new Set(['t1', 't2', 't3']))).toBe(false);
    expect(terminoElRecorrido([paso(['t9']), paso(['t3'])], new Set(['t3']))).toBe(false);
  });

  it('sin paradas, terminó', () => {
    expect(terminoElRecorrido([], new Set(['t1']))).toBe(true);
    expect(terminoElRecorrido([paso()], new Set(['t1']))).toBe(true);
  });

  it('⛔ un producto sin unidad en Kepler no detiene el final', () => {
    expect(terminoElRecorrido([paso(['sin-unidad'])], new Set(['t1']))).toBe(true);
  });
});
