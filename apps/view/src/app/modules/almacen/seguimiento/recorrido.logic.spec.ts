import { dichoDeLaParada, esSinLugar, loQueSigue, nombreDelPaso } from './recorrido.logic';
import type { MyFollowUpRoute, MyFollowUpTask } from './seguimiento.api';

/** `[ICR.SEG.14]` Qué sigue en el recorrido y cómo se nombra cada paso. */
const tarea = (id: string, name = id): MyFollowUpTask => ({
  task_id: id, count_id: 'c1', folio: 'INV-2026-00027', warehouse: 'La Piedad Abastos', kind: 'recontar', sku: id, name,
  map_bins: [], unit_base: 'PZA', units: [{ unit: 'PZA', factor: 1, native: true }], due_at: '2026-12-25T12:00:00Z',
});

describe('[ICR.SEG.14] recorrido.logic', () => {
  it('nombra la zona, nunca la letra; el pasillo si lo hay; y el último paso', () => {
    expect(nombreDelPaso({ key: 'T-A', zone: 'T', aisle: 'A' })).toBe('Tienda · pasillo A');
    expect(nombreDelPaso({ key: 'B-C', zone: 'b', aisle: ' C ' })).toBe('Bodega · pasillo C');
    expect(nombreDelPaso({ key: 'X-?', zone: 'X', aisle: null })).toBe('Zona X');
    expect(nombreDelPaso({ key: 'SIN-LUGAR', zone: null, aisle: null })).toBe('Lo que no tiene lugar');
    expect(nombreDelPaso({ key: 'INV-2026-00027:SIN-LUGAR', zone: null, aisle: null })).toBe('Lo que no tiene lugar');
    expect(esSinLugar({ key: 'T-SIN-LUGARES' })).toBe(false);
  });

  it('lo que sigue es el primer producto del primer lugar, con cuántos faltan aquí y a dónde se camina después', () => {
    const r: MyFollowUpRoute = {
      tasks: [tarea('t1', 'Paleta'), tarea('t2'), tarea('t3')],
      steps: [
        { key: 'T-A', zone: 'T', aisle: 'A', stops: [{ bin_code: 'TA01', task_ids: ['t2', 't1'] }, { bin_code: 'TA02', task_ids: ['t1'] }] },
        { key: 'B-A', zone: 'B', aisle: 'A', stops: [{ bin_code: 'BA01', task_ids: ['t3'] }] },
      ],
      counted: [],
    };
    const s = loQueSigue(r)!;
    expect([s.tarea.task_id, s.bin, s.donde, s.enEstePaso, s.despues]).toEqual(['t2', 'TA01', 'Tienda · pasillo A', 3, 'Bodega · pasillo A']);
  });

  it('salta lo que ya no es de la persona; sin nada, null; el último paso no dice «después»', () => {
    const r: MyFollowUpRoute = {
      tasks: [tarea('t3')],
      steps: [
        { key: 'T-A', zone: 'T', aisle: 'A', stops: [{ bin_code: 'TA01', task_ids: ['t9'] }] },
        { key: 'SIN-LUGAR', zone: null, aisle: null, stops: [{ bin_code: null, task_ids: ['t3'] }] },
      ],
      counted: [],
    };
    const s = loQueSigue(r)!;
    expect([s.tarea.task_id, s.bin, s.donde, s.enEstePaso, s.despues]).toEqual(['t3', null, 'Lo que no tiene lugar', 1, null]);
    expect(loQueSigue({ ...r, tasks: [] })).toBeNull();
    expect(loQueSigue(null)).toBeNull();
  });

  it('«Listo: …» dice lo contado y el lugar', () => {
    expect(dichoDeLaParada('Paleta', '3 cajas', 'TA01')).toBe('Paleta, 3 cajas en TA01');
    expect(dichoDeLaParada('Paleta', null, 'TA01')).toBe('Paleta, no hay en TA01');
    expect(dichoDeLaParada('Paleta', '5 piezas', null)).toBe('Paleta, 5 piezas');
  });
});
