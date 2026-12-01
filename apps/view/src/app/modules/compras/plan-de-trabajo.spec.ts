import { describe, it, expect } from 'vitest';
import type { PlanDeTrabajo, PlanesDeTrabajo } from '@megadulces/contracts';
import {
  agendarPlan, avanceAparte, avanceEnPalabras, filtrarPlanes, pesoPlan, respuestaPlan, situacionPlanAparte,
} from './plan-de-trabajo';

/** `[PQ.3.11]` Plan de trabajo · C3 — lo que la pantalla dice, sin Angular. A quién se le debe lo calcula la API. */

const CERO = { total: 0, cumplidos: 0, cancelados: 0, abiertos: 0, vencidos: 0 };
const plan = (o: Partial<PlanDeTrabajo> = {}): PlanDeTrabajo => ({
  supplier_code: 'PRV01', supplier_name: 'Dulcería de Prueba', compra_pct: 22.5, debe_plan: true, situacion: 'sin_plan',
  reuniones: [], avance: CERO, por_area: [], acuerdos: [], ...o,
});
const planes = (xs: PlanDeTrabajo[], o: Partial<PlanesDeTrabajo> = {}): PlanesDeTrabajo => ({
  hoy: '2026-11-30', anio: 2026, anios: [2026, 2027],
  peso: { measured: true, note: null, umbral_pct: 80 },
  conteos: {
    deben: xs.filter((x) => x.debe_plan).length,
    faltan: xs.filter((x) => x.debe_plan && x.situacion === 'sin_plan').length,
    con_plan: xs.filter((x) => x.situacion !== 'sin_plan').length,
    con_vencidos: xs.filter((x) => x.avance.vencidos > 0).length,
  },
  planes: xs, mercadotecnia: { measured: false, note: 'DC46' }, ...o,
});

describe('[PQ.3.11] Plan de trabajo · la respuesta', () => {
  it('cuántos faltan de cuántos, con el número mandando el verbo', () => {
    expect(respuestaPlan(planes([plan(), plan({ supplier_code: 'B' })]))).toBe('Faltan 2 de 2 planes de trabajo 2026 del 80 % de la compra.');
    expect(respuestaPlan(planes([plan(), plan({ supplier_code: 'B', situacion: 'hecho' })]))).toBe('Falta 1 de 2 planes de trabajo 2026 del 80 % de la compra.');
  });
  it('sin faltantes lo dice; con vencidos lo agrega', () => {
    expect(respuestaPlan(planes([plan({ situacion: 'hecho' })]))).toBe('El proveedor del 80 % de la compra ya tiene su plan de trabajo 2026.');
    expect(respuestaPlan(planes([plan({ situacion: 'hecho', avance: { ...CERO, total: 2, abiertos: 2, vencidos: 1 } }), plan({ supplier_code: 'B', situacion: 'agendado' })])))
      .toBe('Los 2 proveedores del 80 % de la compra ya tienen su plan de trabajo 2026. 1 plan tiene acuerdos vencidos.');
  });
  it('sin la compra medida: no se sabe a quién le falta, y se ven los que existen', () => {
    const sin = { measured: false, note: 'No se pudo leer la compra', umbral_pct: 80 };
    expect(respuestaPlan(planes([plan({ debe_plan: false, situacion: 'agendado' })], { peso: sin })))
      .toBe('No se pudo medir el 80 % de la compra: no se sabe a quién le falta el plan de trabajo 2026. Se ven los planes que ya existen (1).');
    expect(respuestaPlan(planes([], { peso: sin }))).toBe('No se pudo medir el 80 % de la compra: no se sabe a quién le falta el plan de trabajo 2026. Todavía no hay planes de trabajo 2026.');
  });
  it('sin nadie en el 80 %: lo dice, no «faltan 0 de 0»', () => {
    expect(respuestaPlan(planes([]))).toBe('Ningún proveedor está en el 80 % de la compra: no se debe ningún plan de trabajo 2026.');
  });
});

describe('[PQ.3.11] Plan de trabajo · en palabras', () => {
  it('el avance: cumplidos de los vivos (sin cancelados); sin acuerdos; sólo cancelados', () => {
    expect(avanceEnPalabras(CERO)).toBe('Sin acuerdos');
    expect(avanceEnPalabras({ total: 4, cumplidos: 1, cancelados: 1, abiertos: 2, vencidos: 1 })).toBe('1 de 3 cumplidos');
    expect(avanceEnPalabras({ total: 1, cumplidos: 1, cancelados: 0, abiertos: 0, vencidos: 0 })).toBe('1 de 1 cumplido');
    expect(avanceEnPalabras({ total: 2, cumplidos: 0, cancelados: 2, abiertos: 0, vencidos: 0 })).toBe('2 acuerdos cancelados');
  });
  it('debajo del avance: lo vencido manda; si no, lo abierto; si nada, nada', () => {
    expect(avanceAparte({ total: 3, cumplidos: 0, cancelados: 0, abiertos: 3, vencidos: 1 })).toBe('1 vencido');
    expect(avanceAparte({ total: 3, cumplidos: 1, cancelados: 0, abiertos: 2, vencidos: 0 })).toBe('2 abiertos');
    expect(avanceAparte({ total: 1, cumplidos: 1, cancelados: 0, abiertos: 0, vencidos: 0 })).toBeNull();
  });
  it('la situación con su día (de México): hecho, sin minuta, agendado o por confirmar; sin plan del 80 %, por qué se le debe', () => {
    const r = (id: string, situacion: PlanDeTrabajo['reuniones'][number]['situacion'], starts_at: string) => ({ id, situacion, starts_at });
    expect(situacionPlanAparte(plan({ situacion: 'hecho', reuniones: [r('a', 'agendada', '2027-03-10T16:00:00Z'), r('h', 'realizada', '2026-12-01T16:00:00Z')] })))
      .toBe('Hecho el mar 1 dic');
    expect(situacionPlanAparte(plan({ situacion: 'sin_minuta', reuniones: [r('s', 'sin_minuta', '2026-11-30T14:00:00Z')] }))).toBe('Pasó el lun 30 nov; falta su minuta');
    expect(situacionPlanAparte(plan({ situacion: 'agendado', reuniones: [r('b', 'agendada', '2027-01-20T17:00:00Z'), r('a', 'por_confirmar', '2026-12-10T17:00:00Z')] })))
      .toBe('Por confirmar para el jue 10 dic');
    expect(situacionPlanAparte(plan())).toBe('Está en el 80 % de la compra');
  });
  it('el peso: con su % (espacio que no se parte) y «fuera del 80 %» a quien no se le debe', () => {
    expect(pesoPlan(plan())).toEqual({ pct: '22.5\u00a0%', sub: null });
    expect(pesoPlan(plan({ debe_plan: false, compra_pct: 0.1 }))).toEqual({ pct: '0.1\u00a0%', sub: 'Fuera del 80 %' });
    expect(pesoPlan(plan({ compra_pct: null })).pct).toBe('sin dato');
  });
  it('«Agendar plan de trabajo» lleva a Citas con el proveedor, el tipo y el año', () => {
    expect(agendarPlan(plan(), 2027)).toEqual({ agendar: 'PRV01', nombre: 'Dulcería de Prueba', tipo: 'work_plan', anio: '2027' });
  });
  it('las cifras filtran: sin plan (sólo los del 80 %), con vencidos, por situación; y el buscador', () => {
    const P = planes([
      plan({ supplier_code: 'A' }), plan({ supplier_code: 'B', situacion: 'hecho', avance: { ...CERO, total: 1, abiertos: 1, vencidos: 1 } }),
      plan({ supplier_code: 'C', debe_plan: false, situacion: 'agendado' }), plan({ supplier_code: 'D', supplier_name: 'Chicles Norte', situacion: 'sin_minuta' }),
    ]);
    const cod = (f: Parameters<typeof filtrarPlanes>[1]) => filtrarPlanes(P, f).map((x) => x.supplier_code);
    expect(cod({ filtro: 'faltan', q: '' })).toEqual(['A']);
    expect(cod({ filtro: 'con_vencidos', q: '' })).toEqual(['B']);
    expect(cod({ filtro: 'agendado', q: '' })).toEqual(['C']);
    expect(cod({ filtro: null, q: 'chicles' })).toEqual(['D']);
    expect(cod({ filtro: null, q: '' })).toEqual(['A', 'B', 'C', 'D']);
  });
});
