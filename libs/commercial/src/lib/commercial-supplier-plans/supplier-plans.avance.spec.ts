/**
 * `[PAM.1.7]` R1.3 — Cómo se cuenta el avance (D49). El plan de abajo está sumado a mano; el valor esperado
 * no sale del código. Son los mismos números que `supplier-plans.base.it.spec.ts` comprueba contra la vista
 * de la base (16,000 comprometido, 6,500 firmado → 40.6 %; 1,500 cumplido → 9.4 %).
 */
import {
  calcularAvance,
  sumarAvances,
  avanceSinMontos,
  porcentaje,
  type AcuerdoParaAvance,
  type AvancePlan,
  type RenglonParaAvance,
} from './supplier-plans.avance';

const L1 = '10000000-0000-0000-0000-000000000001';
const L2 = '10000000-0000-0000-0000-000000000002';
const L3 = '10000000-0000-0000-0000-000000000003';

/**
 * El plan, a mano:
 *   L1 marzo  activo     10,000.00
 *   L2 mayo   activo      6,000.00
 *   L3 julio  cancelado   4,000.00                    → comprometido 16,000.00
 *
 *   A1 L1 autorizado  5,000.00  (llega dos veces: cruzado con dos canales)
 *   A2 L1 cerrado     1,500.00
 *   A3 L1 borrador    9,000.00  no cuenta
 *   A4 L2 cancelado   2,000.00  no cuenta
 *   A5 L2 no cumplió    700.00  aparte
 *   A6 L2 vigente     sin monto
 *   A7 L2 cerrado     sin monto
 *   A8 de un renglón que no es de este plan
 *
 *   firmado  = A1 + A2 = 6,500.00 (4 acuerdos: A1, A2, A6, A7; 2 sin monto)   → 40.625 % → 40.6
 *   cumplido = A2      = 1,500.00 (2 acuerdos: A2, A7; 1 sin monto)            →  9.375 % →  9.4
 *   no cumplió = A5    =   700.00
 */
const renglones: RenglonParaAvance[] = [
  { id: L1, status: 'activo', amount_mxn_before_vat: '10000.00' },
  { id: L2, status: 'activo', amount_mxn_before_vat: '6000.00' },
  { id: L3, status: 'cancelado', amount_mxn_before_vat: '4000.00' },
];

const acuerdos: AcuerdoParaAvance[] = [
  { id: 'A1', supplier_plan_line_id: L1, status: 'autorizado', monto: '5000.00' },
  { id: 'A1', supplier_plan_line_id: L1, status: 'autorizado', monto: '5000.00' },
  { id: 'A2', supplier_plan_line_id: L1, status: 'cerrado', monto: '1500.00' },
  { id: 'A3', supplier_plan_line_id: L1, status: 'borrador', monto: '9000.00' },
  { id: 'A4', supplier_plan_line_id: L2, status: 'cancelado', monto: '2000.00' },
  { id: 'A5', supplier_plan_line_id: L2, status: 'no_cumplio', monto: '700.00' },
  { id: 'A6', supplier_plan_line_id: L2, status: 'vigente', monto: null },
  { id: 'A7', supplier_plan_line_id: L2, status: 'cerrado', monto: null },
  { id: 'A8', supplier_plan_line_id: 'otro-renglon', status: 'autorizado', monto: '99999.00' },
];

function renglonDe(a: AvancePlan, id: string) {
  const r = a.renglones.find((x) => x.id === id);
  if (!r) throw new Error(`el avance no trae el renglón ${id}`);
  return r;
}

describe('[PAM.1.7] calcularAvance — un plan comprometido', () => {
  const a = calcularAvance({ status: 'comprometido' }, renglones, acuerdos);

  it('comprometido, firmado, cumplido y no cumplió, como la tabla de D49', () => {
    expect(a).toMatchObject({
      estado: 'comprometido',
      comprometido: 1_600_000n,
      por_comprometer: null,
      firmado: 650_000n,
      cumplido: 150_000n,
      no_cumplio: 70_000n,
      acuerdos_firmados: 4,
      firmados_sin_monto: 2,
      acuerdos_cumplidos: 2,
      cumplidos_sin_monto: 1,
      acuerdos_no_cumplidos: 1,
      no_cumplidos_sin_monto: 0,
      porcentaje_firmado: 40.6,
      porcentaje_cumplido: 9.4,
      renglones_activos: 2,
      fuera: 1,
    });
  });

  it('cada renglón con lo suyo; el cancelado no suma a lo comprometido', () => {
    expect(renglonDe(a, L1)).toMatchObject({ cuenta: true, comprometido: 1_000_000n, firmado: 650_000n, cumplido: 150_000n, porcentaje_firmado: 65, porcentaje_cumplido: 15 });
    expect(renglonDe(a, L2)).toMatchObject({
      cuenta: true, comprometido: 600_000n, firmado: 0n, acuerdos_firmados: 2, firmados_sin_monto: 2,
      no_cumplio: 70_000n, porcentaje_firmado: 0,
    });
    expect(renglonDe(a, L3)).toMatchObject({ cuenta: false, comprometido: null, porcentaje_firmado: null });
  });

  it('cuadra (ley 4): el plan es la suma de sus renglones', () => {
    const suma = (k: 'comprometido' | 'firmado' | 'cumplido' | 'no_cumplio') =>
      a.renglones.reduce((t, r) => t + (r[k] ?? 0n), 0n);
    expect(a.comprometido).toBe(suma('comprometido'));
    expect(a.firmado).toBe(suma('firmado'));
    expect(a.cumplido).toBe(suma('cumplido'));
    expect(a.no_cumplio).toBe(suma('no_cumplio'));
    expect(a.acuerdos_firmados).toBe(a.renglones.reduce((t, r) => t + r.acuerdos_firmados, 0));
  });

  it('un acuerdo cuenta una vez aunque llegue cruzado con sus canales', () => {
    const tresVeces = calcularAvance({ status: 'comprometido' }, renglones, [acuerdos[0], acuerdos[0], acuerdos[0]]);
    expect(tresVeces.firmado).toBe(500_000n);
    expect(tresVeces.acuerdos_firmados).toBe(1);
  });

  it('lo que no tiene monto va aparte y nunca suma cero', () => {
    const sinMonto = calcularAvance({ status: 'comprometido' }, renglones, [acuerdos[6]]);
    expect(sinMonto).toMatchObject({ firmado: 0n, acuerdos_firmados: 1, firmados_sin_monto: 1 });
  });

  it('un acuerdo firmado en un renglón cancelado no desaparece del plan, igual que en la vista', () => {
    const conL3 = calcularAvance({ status: 'comprometido' }, renglones, [
      ...acuerdos,
      { id: 'A9', supplier_plan_line_id: L3, status: 'autorizado', monto: '1000.00' },
    ]);
    // 7,500 / 16,000 = 46.875 % → 46.9
    expect(conL3).toMatchObject({ comprometido: 1_600_000n, firmado: 750_000n, porcentaje_firmado: 46.9 });
  });

  it('centavos exactos: 0.10 + 0.20 son 0.30, no 0.30000000000000004', () => {
    const r = calcularAvance({ status: 'comprometido' }, [
      { id: L1, status: 'activo', amount_mxn_before_vat: '0.10' },
      { id: L2, status: 'activo', amount_mxn_before_vat: '0.20' },
    ], []);
    expect(r.comprometido).toBe(30n);
  });
});

describe('[PAM.1.7] calcularAvance — según el estado del plan', () => {
  it('en borrador no hay comprometido: va aparte, «por comprometer»', () => {
    const b = calcularAvance({ status: 'borrador' }, renglones, []);
    expect(b).toMatchObject({ comprometido: null, por_comprometer: 1_600_000n, porcentaje_firmado: null, porcentaje_cumplido: null });
    expect(renglonDe(b, L1).comprometido).toBeNull();
  });

  it('un plan cerrado conserva su comprometido', () => {
    expect(calcularAvance({ status: 'cerrado' }, renglones, acuerdos)).toMatchObject({ comprometido: 1_600_000n, porcentaje_firmado: 40.6 });
  });

  it('un plan cancelado no tiene comprometido ni por comprometer', () => {
    expect(calcularAvance({ status: 'cancelado' }, renglones, [])).toMatchObject({ comprometido: null, por_comprometer: null, porcentaje_firmado: null });
  });

  it('un plan comprometido sin renglones activos no tiene porcentaje', () => {
    expect(calcularAvance({ status: 'comprometido' }, [renglones[2]], [])).toMatchObject({ comprometido: 0n, porcentaje_firmado: null });
  });
});

describe('[PAM.1.7] porcentaje — un decimal, mitad lejos del cero, como round(…, 1) en Postgres', () => {
  it('casos a mano', () => {
    expect(porcentaje(650_000n, 1_600_000n)).toBe(40.6);
    expect(porcentaje(150_000n, 1_600_000n)).toBe(9.4);
    expect(porcentaje(1n, 2000n)).toBe(0.1);
    expect(porcentaje(1n, 3n)).toBe(33.3);
    expect(porcentaje(2n, 3n)).toBe(66.7);
    expect(porcentaje(3n, 2n)).toBe(150);
    expect(porcentaje(99_999_999_999_999n, 99_999_999_999_999n)).toBe(100);
  });

  it('sin total no hay porcentaje', () => {
    expect(porcentaje(1n, 0n)).toBeNull();
    expect(porcentaje(1n, null)).toBeNull();
  });
});

describe('[PAM.1.7] sumarAvances — la tira de la bandeja', () => {
  const A = calcularAvance({ status: 'comprometido' }, renglones, acuerdos);
  const B = calcularAvance({ status: 'cerrado' }, [{ id: 'B1', status: 'activo', amount_mxn_before_vat: '2000.00' }], [
    { id: 'B-1', supplier_plan_line_id: 'B1', status: 'cerrado', monto: '2000.00' },
  ]);
  const C = calcularAvance({ status: 'borrador' }, [{ id: 'C1', status: 'activo', amount_mxn_before_vat: '3000.00' }], []);
  const D = calcularAvance({ status: 'cancelado' }, [{ id: 'D1', status: 'activo', amount_mxn_before_vat: '500.00' }], []);

  it('suma comprometidos y cerrados; los borradores, aparte; los cancelados, nada', () => {
    // comprometido 16,000 + 2,000 = 18,000; firmado 6,500 + 2,000 = 8,500 → 47.2 %; cumplido 1,500 + 2,000 = 3,500 → 19.4 %
    expect(sumarAvances([A, B, C, D])).toMatchObject({
      comprometido: 1_800_000n,
      firmado: 850_000n,
      cumplido: 350_000n,
      no_cumplio: 70_000n,
      por_comprometer: 300_000n,
      acuerdos_firmados: 5,
      planes_comprometidos: 1,
      planes_cerrados: 1,
      planes_en_borrador: 1,
      porcentaje_firmado: 47.2,
      porcentaje_cumplido: 19.4,
    });
  });

  it('sin planes comprometidos no hay comprometido que pintar', () => {
    expect(sumarAvances([])).toMatchObject({ comprometido: null, porcentaje_firmado: null });
    expect(sumarAvances([C])).toMatchObject({ comprometido: null, por_comprometer: 300_000n });
  });
});

describe('[PAM.1.7] avanceSinMontos — lo que lee Compras y quien sólo ve (D40)', () => {
  it('conteos y porcentajes, ningún monto', () => {
    const s = avanceSinMontos(calcularAvance({ status: 'comprometido' }, renglones, acuerdos));
    expect(s).toEqual({
      estado: 'comprometido',
      renglones_activos: 2,
      acuerdos_firmados: 4,
      firmados_sin_monto: 2,
      acuerdos_cumplidos: 2,
      acuerdos_no_cumplidos: 1,
      porcentaje_firmado: 40.6,
      porcentaje_cumplido: 9.4,
    });
    expect(Object.values(s).some((v) => typeof v === 'bigint')).toBe(false);
    expect(() => JSON.stringify(s)).not.toThrow();
  });
});
