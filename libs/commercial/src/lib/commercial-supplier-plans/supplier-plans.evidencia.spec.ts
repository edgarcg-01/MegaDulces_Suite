/**
 * `[PAM.1.7]` R1.3 — Qué evidencia recibe un plan. Casos armados a mano desde la ficha (D47, D48, D52).
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { revisarSubidaEvidencia, TIPOS_DE_EVIDENCIA } from './supplier-plans.evidencia';

const R = '10000000-0000-0000-0000-000000000001';
const codigo = (r: { ok: boolean; codigo?: string }): string | undefined => (r.ok ? undefined : r.codigo);

describe('[PAM.1.7] revisarSubidaEvidencia', () => {
  it('la aceptación del proveedor entra en borrador y ya comprometido, sin renglón', () => {
    expect(revisarSubidaEvidencia({ plan_status: 'borrador', kind: 'aceptacion', line_id: null, renglonDelPlan: false, note: '  correo del 20 de enero ' }))
      .toEqual({ ok: true, kind: 'aceptacion', note: 'correo del 20 de enero' });
    expect(revisarSubidaEvidencia({ plan_status: 'comprometido', kind: 'aceptacion', line_id: null, renglonDelPlan: false }).ok).toBe(true);
    expect(codigo(revisarSubidaEvidencia({ plan_status: 'borrador', kind: 'aceptacion', line_id: R, renglonDelPlan: true }))).toBe('aceptacion_con_renglon');
  });

  it('el respaldo de un ajuste sólo con el plan comprometido; el renglón es opcional y tiene que ser del plan', () => {
    expect(revisarSubidaEvidencia({ plan_status: 'comprometido', kind: 'ajuste', line_id: R, renglonDelPlan: true }).ok).toBe(true);
    expect(revisarSubidaEvidencia({ plan_status: 'comprometido', kind: 'ajuste', line_id: null, renglonDelPlan: false }).ok).toBe(true);
    expect(codigo(revisarSubidaEvidencia({ plan_status: 'borrador', kind: 'ajuste', line_id: null, renglonDelPlan: false }))).toBe('ajuste_sin_comprometer');
    expect(codigo(revisarSubidaEvidencia({ plan_status: 'comprometido', kind: 'ajuste', line_id: R, renglonDelPlan: false }))).toBe('renglon_no_es_del_plan');
  });

  it('un plan cerrado o cancelado ya no recibe evidencia; el tipo y la nota se revisan', () => {
    expect(codigo(revisarSubidaEvidencia({ plan_status: 'cerrado', kind: 'aceptacion', line_id: null, renglonDelPlan: false }))).toBe('estado');
    expect(codigo(revisarSubidaEvidencia({ plan_status: 'cancelado', kind: 'ajuste', line_id: null, renglonDelPlan: false }))).toBe('estado');
    expect(codigo(revisarSubidaEvidencia({ plan_status: 'borrador', kind: 'negociacion', line_id: null, renglonDelPlan: false }))).toBe('tipo_invalido');
    expect(codigo(revisarSubidaEvidencia({ plan_status: 'borrador', kind: 'aceptacion', line_id: null, renglonDelPlan: false, note: 'x'.repeat(301) }))).toBe('nota_larga');
  });

  it('los tipos son los de la migración', () => {
    const mig = readFileSync(join(__dirname, '../../../../../database/migrations-newdb/20261223193928_pam_1_7_plan_del_proveedor.js'), 'utf8');
    const m = /const EVIDENCIAS = \[([^\]]*)\]/.exec(mig);
    expect(m && [...m[1].matchAll(/'([^']+)'/g)].map((x) => x[1])).toEqual([...TIPOS_DE_EVIDENCIA]);
  });
});
