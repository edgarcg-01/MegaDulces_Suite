// Sin `import ... from 'vitest'`: la config usa `globals: true` (con el import el spec no carga: compuerta spec-vivo).
import type { ReunionDeRevision } from '../supplier-reviews/supplier-reviews.domain';
import { AcuerdosError } from './supplier-agreements.domain';
import { aniosDelPlan, avanceDelPlan, ordenarPlanes, situacionDelPlan, validarAnio, type AcuerdoDelPlan } from './supplier-agreements.plan.domain';

/** `[PQ.3.11]` Plan de trabajo · C1: el año, la situación del plan, su avance (DC54) y el orden de la lista. */

const AHORA = '2026-11-30T18:00:00Z'; // 12:00 en México
const HOY = '2026-11-30';
const r = (id: string, status: ReunionDeRevision['status'], inicio: string, finMin = 60): ReunionDeRevision => ({
  id, status, starts_at: inicio, ends_at: new Date(Date.parse(inicio) + finMin * 60_000).toISOString(),
});
const motivo = (fn: () => unknown): string => {
  try { fn(); return 'ok'; } catch (e) { return e instanceof AcuerdosError ? `${e.tipo}: ${e.message}` : `otro: ${(e as Error).message}`; }
};

describe('validarAnio y aniosDelPlan', () => {
  it('sin año, el de hoy; con año, el pedido; fuera de rango o mal formado, error del dominio', () => {
    expect(validarAnio(undefined, HOY)).toBe(2026);
    expect(validarAnio('', HOY)).toBe(2026);
    expect(validarAnio('2027', HOY)).toBe(2027);
    expect(validarAnio(' 2025 ', HOY)).toBe(2025);
    expect(motivo(() => validarAnio('2024', HOY))).toMatch(/^invalido: El año del plan va de 2025 a 2100/);
    expect(motivo(() => validarAnio('2101', HOY))).toMatch(/^invalido/);
    expect(motivo(() => validarAnio('27', HOY))).toMatch(/^invalido/);
    expect(motivo(() => validarAnio('2026.5', HOY))).toMatch(/^invalido/);
  });
  it('se ofrecen el año en curso, el siguiente y los que ya tienen plan, sin repetir y en orden', () => {
    expect(aniosDelPlan(HOY, [])).toEqual([2026, 2027]);
    expect(aniosDelPlan(HOY, [2025, 2027, 2027])).toEqual([2025, 2026, 2027]);
    expect(aniosDelPlan('2027-01-02', [2026])).toEqual([2026, 2027, 2028]);
  });
});

describe('situacionDelPlan — la regla de la revisión, sin importar la FECHA (el plan 2027 se pacta en 2026)', () => {
  it('sin reuniones, o sólo canceladas: sin plan', () => {
    expect(situacionDelPlan([], AHORA).situacion).toBe('sin_plan');
    expect(situacionDelPlan([r('c', 'cancelled', '2026-12-10T16:00:00Z')], AHORA).situacion).toBe('sin_plan');
  });
  it('agendada en el futuro: agendado; una que ya pasó sin minuta: «pasó sin minuta»; realizada: hecho', () => {
    expect(situacionDelPlan([r('a', 'scheduled', '2026-12-10T16:00:00Z')], AHORA)).toMatchObject({ situacion: 'agendado', reunion: { id: 'a' } });
    expect(situacionDelPlan([r('p', 'to_confirm', '2026-12-10T16:00:00Z')], AHORA).situacion).toBe('agendado');
    expect(situacionDelPlan([r('s', 'scheduled', '2026-11-30T14:00:00Z')], AHORA).situacion).toBe('sin_minuta');
    expect(situacionDelPlan([r('h', 'held', '2025-12-15T16:00:00Z')], AHORA).situacion).toBe('hecho');
  });
  it('hecho manda sobre lo demás (un seguimiento agendado no lo regresa a «agendado»)', () => {
    expect(situacionDelPlan([r('s', 'scheduled', '2027-03-10T16:00:00Z'), r('h', 'held', '2026-12-01T16:00:00Z', 30)],
      '2026-12-02T18:00:00Z')).toMatchObject({ situacion: 'hecho', reunion: { id: 'h' } });
  });
});

describe('avanceDelPlan — cumplidos contra el total, por área (DC54)', () => {
  const a = (area: AcuerdoDelPlan['area'], status: AcuerdoDelPlan['status'], due: string): AcuerdoDelPlan => ({ area, status, due_date: due });
  it('cuenta cumplidos, cancelados, abiertos y vencidos (abierto con fecha antes de hoy; HOY no está vencido)', () => {
    const x = avanceDelPlan([
      a('marketing', 'done', '2026-11-01'), a('marketing', 'pending', '2026-11-29'), a('marketing', 'in_progress', HOY),
      a('compras', 'cancelled', '2026-10-01'), a('compras', 'pending', '2026-12-15'), a('supplier', 'pending', '2026-01-01'),
    ], HOY);
    expect(x.avance).toEqual({ total: 6, cumplidos: 1, cancelados: 1, abiertos: 4, vencidos: 2 });
    expect(x.por_area).toEqual([
      { area: 'compras', total: 2, cumplidos: 0, cancelados: 1, abiertos: 1, vencidos: 0 },
      { area: 'marketing', total: 3, cumplidos: 1, cancelados: 0, abiertos: 2, vencidos: 1 },
      { area: 'supplier', total: 1, cumplidos: 0, cancelados: 0, abiertos: 1, vencidos: 1 },
    ]);
  });
  it('sin acuerdos: ceros medidos y ninguna área', () => {
    expect(avanceDelPlan([], HOY)).toEqual({ avance: { total: 0, cumplidos: 0, cancelados: 0, abiertos: 0, vencidos: 0 }, por_area: [] });
  });
  it('un cumplido con fecha vieja NO es vencido (lo cerrado no se vence)', () => {
    expect(avanceDelPlan([a('finanzas', 'done', '2025-01-01'), a('finanzas', 'cancelled', '2025-01-01')], HOY).avance.vencidos).toBe(0);
  });
});

describe('ordenarPlanes — lo que falta primero, luego sin minuta, lo atrasado, agendado y hecho', () => {
  const p = (supplier_code: string, situacion: 'sin_plan' | 'sin_minuta' | 'agendado' | 'hecho', vencidos: number, compra_pct: number | null) =>
    ({ supplier_code, situacion, avance: { vencidos }, compra_pct });
  it('el orden completo, y dentro lo que más pesa', () => {
    const xs = [
      p('HECHO', 'hecho', 0, 30), p('AGEN', 'agendado', 0, 25), p('VENC1', 'hecho', 1, 5), p('VENC3', 'agendado', 3, 1),
      p('SINMIN', 'sin_minuta', 2, 2), p('FALTA_CHICO', 'sin_plan', 0, 3), p('FALTA_GRANDE', 'sin_plan', 0, 20),
    ];
    expect(ordenarPlanes(xs).map((x) => x.supplier_code)).toEqual(['FALTA_GRANDE', 'FALTA_CHICO', 'SINMIN', 'VENC3', 'VENC1', 'AGEN', 'HECHO']);
  });
  it('a igual todo, por clave (estable entre corridas)', () => {
    expect(ordenarPlanes([p('B', 'hecho', 0, null), p('A', 'hecho', 0, null)]).map((x) => x.supplier_code)).toEqual(['A', 'B']);
  });
});
