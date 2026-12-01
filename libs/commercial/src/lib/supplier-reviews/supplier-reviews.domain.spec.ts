// Sin `import ... from 'vitest'`: la config usa `globals: true` (con el import el spec no carga: compuerta spec-vivo).
import { MAX_NOTA_PERIODICIDAD, PERIODO_POR_PESO, SITUACIONES_REVISION } from '@megadulces/contracts';
import { losPrimerosQueJuntan } from '../purchase-calendar/purchase-calendar.domain';
import {
  diasQueQuedan, historiaSinHuecos, notaDeTendencia, ordenarRevision, periodicidadQueManda, periodoQueContiene, RevisionError,
  situacionEnElPeriodo, ultimaHecha, validarPeriodicidad, type ReunionDeRevision,
} from './supplier-reviews.domain';

/** `[PQ.3.9]` Revisión · C1: el periodo de calendario, la periodicidad que manda y la situación del proveedor. */

const AHORA = '2026-11-29T18:00:00Z'; // 12:00 en México
const HOY = '2026-11-29';
const T4 = { desde: '2026-10-01', hasta: '2026-12-31' };

/** Una reunión con su hora en UTC (México = UTC−6). */
const r = (id: string, status: ReunionDeRevision['status'], inicio: string, finMin = 60): ReunionDeRevision => ({
  id, status, starts_at: inicio, ends_at: new Date(Date.parse(inicio) + finMin * 60_000).toISOString(),
});
const motivo = (fn: () => unknown): string => {
  try { fn(); return 'ok'; } catch (e) { return e instanceof RevisionError ? e.message : `otro error: ${(e as Error).message}`; }
};

describe('periodoQueContiene — periodos de CALENDARIO (DC47)', () => {
  it('trimestre: los cuatro, con sus orillas', () => {
    expect(periodoQueContiene('quarter', '2026-01-01')).toMatchObject({ desde: '2026-01-01', hasta: '2026-03-31', etiqueta: 'ene–mar 2026' });
    expect(periodoQueContiene('quarter', '2026-06-30')).toMatchObject({ desde: '2026-04-01', hasta: '2026-06-30', etiqueta: 'abr–jun 2026' });
    expect(periodoQueContiene('quarter', '2026-07-01')).toMatchObject({ desde: '2026-07-01', hasta: '2026-09-30' });
    expect(periodoQueContiene('quarter', HOY)).toMatchObject({ desde: '2026-10-01', hasta: '2026-12-31', etiqueta: 'oct–dic 2026' });
  });
  it('febrero bisiesto y no bisiesto no rompen el fin del trimestre', () => {
    expect(periodoQueContiene('quarter', '2028-02-29').hasta).toBe('2028-03-31');
    expect(periodoQueContiene('semester', '2027-02-28')).toMatchObject({ desde: '2027-01-01', hasta: '2027-06-30', etiqueta: 'ene–jun 2027' });
  });
  it('semestre y año', () => {
    expect(periodoQueContiene('semester', HOY)).toMatchObject({ desde: '2026-07-01', hasta: '2026-12-31', etiqueta: 'jul–dic 2026' });
    expect(periodoQueContiene('year', HOY)).toMatchObject({ desde: '2026-01-01', hasta: '2026-12-31', etiqueta: '2026' });
  });
  it('rechaza una fecha mal escrita', () => {
    expect(motivo(() => periodoQueContiene('quarter', '29/11/2026'))).toMatch(/AAAA-MM-DD/);
  });
  it('días que quedan después de hoy', () => {
    expect(diasQueQuedan(HOY, '2026-12-31')).toBe(32);
    expect(diasQueQuedan('2026-12-31', '2026-12-31')).toBe(0);
  });
});

describe('periodicidadQueManda — la fijada gana; si no, el peso (DC10)', () => {
  it('la fijada manda aunque no pese, y aunque pese', () => {
    expect(periodicidadQueManda('year', true)).toEqual({ periodo: 'year', origen: 'fijada' });
    expect(periodicidadQueManda('quarter', false)).toEqual({ periodo: 'quarter', origen: 'fijada' });
    expect(periodicidadQueManda('on_request', true)).toEqual({ periodo: 'on_request', origen: 'fijada' });
  });
  it('sin fijada: el que pesa es trimestral y el resto a pedido', () => {
    expect(PERIODO_POR_PESO).toBe('quarter');
    expect(periodicidadQueManda(null, true)).toEqual({ periodo: 'quarter', origen: 'peso' });
    expect(periodicidadQueManda(null, false)).toEqual({ periodo: 'on_request', origen: 'peso' });
  });
  it('sin fijada y SIN medir la compra: no se sabe (nunca se supone «a pedido»)', () => {
    expect(periodicidadQueManda(null, null)).toEqual({ periodo: null, origen: 'no_medido' });
  });
});

describe('situacionEnElPeriodo — de sus revisiones de negocio (DC47)', () => {
  it('sin reuniones: por programar', () => {
    expect(situacionEnElPeriodo([], T4, AHORA)).toEqual({ situacion: 'por_programar', reunion: null });
  });
  it('hecha dentro del trimestre', () => {
    const h = r('h', 'held', '2026-11-10T16:00:00Z');
    expect(situacionEnElPeriodo([h], T4, AHORA)).toEqual({ situacion: 'hecha', reunion: h });
  });
  it('la hecha del trimestre ANTERIOR no cuenta para éste', () => {
    expect(situacionEnElPeriodo([r('h', 'held', '2026-09-20T16:00:00Z')], T4, AHORA).situacion).toBe('por_programar');
  });
  it('el día es el de México: el 30-sep a las 20:00 de México (02:00Z del 1-oct) es del trimestre anterior', () => {
    expect(situacionEnElPeriodo([r('h', 'held', '2026-10-01T02:00:00Z')], T4, AHORA).situacion).toBe('por_programar');
    expect(situacionEnElPeriodo([r('h', 'held', '2026-12-31T23:30:00Z')], T4, AHORA).situacion).toBe('hecha'); // 17:30 MX del 31
  });
  it('agendada por venir y por confirmar cuentan como agendadas; la cancelada no cuenta', () => {
    expect(situacionEnElPeriodo([r('a', 'scheduled', '2026-12-10T16:00:00Z')], T4, AHORA).situacion).toBe('agendada');
    expect(situacionEnElPeriodo([r('c', 'to_confirm', '2026-12-10T16:00:00Z')], T4, AHORA).situacion).toBe('agendada');
    expect(situacionEnElPeriodo([r('x', 'cancelled', '2026-12-10T16:00:00Z')], T4, AHORA).situacion).toBe('por_programar');
  });
  it('una abierta que ya terminó: pasó sin minuta (no es hecha ni por programar)', () => {
    expect(situacionEnElPeriodo([r('s', 'scheduled', '2026-11-20T16:00:00Z')], T4, AHORA).situacion).toBe('sin_minuta');
  });
  it('en curso cuenta como agendada', () => {
    expect(situacionEnElPeriodo([r('e', 'scheduled', '2026-11-29T17:30:00Z')], T4, AHORA).situacion).toBe('agendada');
  });
  it('manda la hecha sobre la sin minuta y la agendada, sin importar el orden en que lleguen', () => {
    const h = r('h', 'held', '2026-10-15T16:00:00Z');
    const s = r('s', 'scheduled', '2026-11-20T16:00:00Z');
    const a = r('a', 'scheduled', '2026-12-10T16:00:00Z');
    expect(situacionEnElPeriodo([a, s, h], T4, AHORA).reunion?.id).toBe('h');
    expect(situacionEnElPeriodo([h, s, a], T4, AHORA).reunion?.id).toBe('h');
    expect(situacionEnElPeriodo([a, s], T4, AHORA)).toMatchObject({ situacion: 'sin_minuta', reunion: { id: 's' } });
  });
  it('con dos hechas, la más reciente; con dos agendadas, la más próxima', () => {
    const h1 = r('h1', 'held', '2026-10-15T16:00:00Z');
    const h2 = r('h2', 'held', '2026-11-15T16:00:00Z');
    expect(situacionEnElPeriodo([h2, h1], T4, AHORA).reunion?.id).toBe('h2');
    expect(situacionEnElPeriodo([h1, h2], T4, AHORA).reunion?.id).toBe('h2');
    const a1 = r('a1', 'scheduled', '2026-12-05T16:00:00Z');
    const a2 = r('a2', 'scheduled', '2026-12-20T16:00:00Z');
    expect(situacionEnElPeriodo([a2, a1], T4, AHORA).reunion?.id).toBe('a1');
    expect(situacionEnElPeriodo([a1, a2], T4, AHORA).reunion?.id).toBe('a1');
  });
  it('última hecha de cualquier periodo, o ninguna', () => {
    const vieja = r('v', 'held', '2026-05-10T16:00:00Z');
    const nueva = r('n', 'held', '2026-09-10T16:00:00Z');
    expect(ultimaHecha([nueva, vieja, r('a', 'scheduled', '2026-12-10T16:00:00Z')])?.id).toBe('n');
    expect(ultimaHecha([r('a', 'scheduled', '2026-12-10T16:00:00Z')])).toBeNull();
  });
});

describe('validarPeriodicidad', () => {
  it('acepta los cuatro periodos, con nota recortada', () => {
    expect(validarPeriodicidad({ period: 'semester', note: '  compra estable  ' })).toEqual({ period: 'semester', note: 'compra estable' });
    expect(validarPeriodicidad({ period: 'on_request' })).toEqual({ period: 'on_request', note: null });
  });
  it('null = vuelve a mandar el peso (sin nota)', () => {
    expect(validarPeriodicidad({ period: null })).toEqual({ period: null, note: null });
    expect(motivo(() => validarPeriodicidad({ period: null, note: 'porque sí' }))).toMatch(/no hace falta nota/);
  });
  it('rechaza un periodo desconocido, sin periodo, nota que no es texto o demasiado larga', () => {
    expect(motivo(() => validarPeriodicidad({ period: 'monthly' }))).toMatch(/tiene que ser una de/);
    expect(motivo(() => validarPeriodicidad({}))).toMatch(/tiene que ser una de/);
    expect(motivo(() => validarPeriodicidad(null))).toMatch(/Falta la periodicidad/);
    expect(motivo(() => validarPeriodicidad({ period: 'year', note: 5 }))).toMatch(/debe ser texto/);
    expect(motivo(() => validarPeriodicidad({ period: 'year', note: 'x'.repeat(MAX_NOTA_PERIODICIDAD + 1) }))).toMatch(/máximo 300/);
    expect(validarPeriodicidad({ period: 'year', note: 'x'.repeat(MAX_NOTA_PERIODICIDAD) }).note).toHaveLength(MAX_NOTA_PERIODICIDAD);
  });
});

describe('historiaSinHuecos y la nota de tendencia', () => {
  const c = (sucursal: string, mes: string, ocs = 10) => ({ sucursal, mes, ocs });
  it('el mes suelto viejo no cuenta: la historia empieza donde ya no hay huecos', () => {
    const conteos = [c('00', '2025-01'), c('00', '2025-11'), c('00', '2025-12'), c('00', '2026-01'),
      c('03', '2025-01'), c('03', '2026-01'), c('03', '2026-02'),
      c('07', '2026-09'), c('07', '2026-10'), c('07', '2026-11'), c('07', '2026-12')];
    expect(historiaSinHuecos(conteos, '2026-02')).toEqual([{ sucursal: '00', desde: '2025-11' }, { sucursal: '03', desde: '2026-01' }]);
    expect(historiaSinHuecos(conteos, '2026-11')).toEqual([
      { sucursal: '00', desde: '2025-11' }, { sucursal: '03', desde: '2026-01' }, { sucursal: '07', desde: '2026-09' }]);
  });
  it('cruza el año (dic → ene) y no cuenta meses con 0 OC', () => {
    expect(historiaSinHuecos([c('02', '2025-12'), c('02', '2026-01'), c('02', '2025-11', 0)], '2026-01')).toEqual([{ sucursal: '02', desde: '2025-12' }]);
  });
  it('la nota dice desde cuándo hay historia y desde cuándo haría falta', () => {
    const n = notaDeTendencia([{ sucursal: '02', desde: '2025-10' }, { sucursal: '08', desde: '2026-09' }], HOY);
    expect(n).toMatch(/desde 2024-11 en todas/);
    expect(n).toMatch(/desde 2025-10 \(sucursal 02\)/);
    expect(n).toMatch(/desde 2026-09 \(sucursal 08\)/);
    expect(notaDeTendencia([], HOY)).toMatch(/No hay historia/);
    expect(notaDeTendencia([{ sucursal: '00', desde: '2024-01' }], HOY)).toMatch(/todavía no está construida/);
  });
});

describe('ordenarRevision y el 80 %', () => {
  it('lo que falta primero y, dentro, lo que más pesa; sin peso al final', () => {
    const fila = (supplier_code: string, situacion: (typeof SITUACIONES_REVISION)[number], compra_pct: number | null) => ({ supplier_code, situacion, compra_pct });
    const xs = [fila('A', 'hecha', 30), fila('B', 'por_programar', 5), fila('C', 'agendada', 20), fila('D', 'por_programar', 12),
      fila('E', 'sin_minuta', 1), fila('F', 'por_programar', null)];
    expect(ordenarRevision(xs).map((x) => x.supplier_code)).toEqual(['D', 'B', 'F', 'E', 'C', 'A']);
  });
  it('el 80 %: entra el que empieza antes de cruzar el umbral; el de compra 0 nunca; desempate por clave', () => {
    const xs = [['A', 50], ['B', 25], ['C', 15], ['D', 10], ['Z', 0]] as const;
    const de = (u: number) => losPrimerosQueJuntan(xs, (x) => x[0], (x) => x[1], u);
    expect([...de(80)].sort()).toEqual(['A', 'B', 'C']); // 50 → 75 (<80) → entra C, que cruza
    expect([...de(75)].sort()).toEqual(['A', 'B']); // a 75 exacto ya se juntó
    expect([...de(100)].sort()).toEqual(['A', 'B', 'C', 'D']); // Z con 0 no entra
    expect([...losPrimerosQueJuntan([['Y', 1], ['X', 1]] as const, (x) => x[0], (x) => x[1], 50)]).toEqual(['X']);
  });
});
