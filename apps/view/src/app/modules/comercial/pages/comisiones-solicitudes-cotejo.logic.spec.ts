import { describe, expect, it } from 'vitest';
import type { ExplicacionRD } from '../comercial.service';
import {
  claveDeRenglon, emparejar, explicacionVigente, montoSuite, MOTIVOS_RD, motivoTxt, pideExplicacion,
  type RenglonSuite,
} from './comisiones-solicitudes.logic';

const r = (route_code: string, monto: number, genera = true): RenglonSuite =>
  ({ route_code, persona: genera ? `P${route_code}` : null, monto, genera, porQueNo: genera ? null : 'x' });

const guardada = (o: Partial<ExplicacionRD>): ExplicacionRD => ({
  group_key: 'Norte|ruta_directa', row_key: 'r:1', route_code: '1', proof_id: null, line_no: 1,
  suite_amount: 1000, typed_amount: 900, reason_code: 'other_deduction', note: null,
  created_at: '2026-12-20T10:00:00', created_by_name: 'Persona', ...o,
});

describe('[RD.C2.5] la explicación de un renglón', () => {
  it('la llave es la ruta cuando hay lado de la Suite, aunque cambie el renglón tecleado', () => {
    const [p] = emparejar([r('7', 1000)], [{ line_no: 3, amount: 900 }]);
    expect(claveDeRenglon(p, 'abc')).toBe('r:7');
  });

  it('sin lado de la Suite, la llave es la solicitud y el renglón tecleado', () => {
    const pares = emparejar([], [{ line_no: 2, amount: 50 }]);
    expect(claveDeRenglon(pares[0], 'abc')).toBe('t:abc:2');
  });

  it('vale mientras los dos montos sean los mismos con que se explicó', () => {
    const [p] = emparejar([r('1', 1000)], [{ line_no: 1, amount: 900 }]);
    expect(explicacionVigente(p, guardada({}))).toBe('vigente');
    // Los montos llegan como texto desde Postgres (numeric): también valen.
    expect(explicacionVigente(p, guardada({ suite_amount: '1000.00', typed_amount: '900.00' }))).toBe('vigente');
  });

  it('si la corrida cambió, se dice que se explicó con otros montos', () => {
    const [p] = emparejar([r('1', 1100)], [{ line_no: 1, amount: 900 }]);
    expect(explicacionVigente(p, guardada({}))).toBe('otros_montos');
  });

  it('una ruta que no cobra cuenta como cero de la Suite, no como su monto', () => {
    const [p] = emparejar([r('1', 1000, false)], [{ line_no: 1, amount: 900 }]);
    expect(montoSuite(p)).toBe(0);
    expect(explicacionVigente(p, guardada({ suite_amount: 0 }))).toBe('vigente');
  });

  it('sin explicación, o con la explicación quitada, no hay estado', () => {
    const [p] = emparejar([r('1', 1000)], [{ line_no: 1, amount: 900 }]);
    expect(explicacionVigente(p, undefined)).toBeNull();
    expect(explicacionVigente(p, guardada({ reason_code: null }))).toBeNull();
  });

  it('piden explicación lo que difiere y lo que sólo está de un lado; lo que cuadra no', () => {
    const pares = emparejar([r('1', 1000), r('2', 500), r('3', 0, false)], [{ line_no: 1, amount: 1000 }, { line_no: 2, amount: 400 }]);
    expect(pares.map(pideExplicacion)).toEqual([false, true, false]);
  });

  it('cada motivo tiene su texto, y son los siete de la base', () => {
    expect(MOTIVOS_RD.map((m) => m.value).sort()).toEqual(
      ['different_person', 'not_in_suite', 'other', 'other_deduction', 'rounding', 'suite_error', 'typing_error']);
    expect(motivoTxt('rounding')).toBe('Redondeo');
    expect(motivoTxt(null)).toBe('—');
  });
});
