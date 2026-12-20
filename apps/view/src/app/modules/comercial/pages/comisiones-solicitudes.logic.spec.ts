import { describe, expect, it } from 'vitest';
import type { CommissionLine } from '../comercial.service';
import { emparejar, porExplicar, solicitudesQueGeneraria, sumaTecleada, type RenglonSuite } from './comisiones-solicitudes.logic';

const linea = (p: Partial<CommissionLine>): CommissionLine => ({
  route_code: '1', beneficiario: 'chofer', beneficiario_nombre: 'Persona', zona: 'Norte',
  subtotal: 0, venta: 0, costo: 0, cogs_ruta: null, cogs_erp: null,
  markup_sobre_costo_pct: null, margen_sobre_venta_pct: null,
  fuentes: null, costo_veredicto: null, dias_multifuente: 0,
  dias_con_venta: null, dias_esperados: null, pct_aplicado: null, comision: 0, bonos: 0,
  bonos_detalle: [], bono_veredicto: null, nomina_banco: 0, deduccion_status: null,
  a_pagar: 0, motivo_no_pago: null, ...p,
});

const r = (route_code: string, monto: number, genera = true): RenglonSuite =>
  ({ route_code, persona: genera ? `P${route_code}` : null, monto, genera, porQueNo: genera ? null : 'x' });

describe('[RD.C1.5] solicitudesQueGeneraria', () => {
  it('una solicitud por zona y tipo, rutas en orden numérico y no de texto', () => {
    const v = solicitudesQueGeneraria([
      linea({ route_code: '10', a_pagar: 100 }),
      linea({ route_code: '2', a_pagar: 50 }),
      linea({ route_code: '2V001', a_pagar: 30 }),
      linea({ route_code: '5', zona: 'Sur', a_pagar: 20 }),
    ]);
    expect(v.solicitudes.map((s) => `${s.zona}·${s.familia}`)).toEqual(['Norte·ruta_directa', 'Norte·vecinal', 'Sur·ruta_directa']);
    expect(v.solicitudes[0].renglones.map((x) => x.route_code)).toEqual(['2', '10']);
    expect(v.solicitudes[0].total).toBe(150);
  });

  it('lista la ruta sin chofer y la que no cobra, pero no las suma ni las cuenta como renglón', () => {
    const [s] = solicitudesQueGeneraria([
      linea({ route_code: '1', a_pagar: 100 }),
      linea({ route_code: '2', a_pagar: 70, beneficiario_nombre: '  ' }),
      linea({ route_code: '3', a_pagar: 0, motivo_no_pago: 'bajo_umbral' }),
    ]).solicitudes;
    expect(s.renglones).toHaveLength(3);
    expect(s.generados).toBe(1);
    expect(s.total).toBe(100);
    expect(s.renglones[1].porQueNo).toBe('sin chofer en el padrón');
    expect(s.renglones[2].porQueNo).toBe('no cobra esta catorcena');
  });

  it('los supervisores van aparte, sumados por persona, y nunca a una solicitud', () => {
    const v = solicitudesQueGeneraria([
      linea({ route_code: '1', beneficiario: 'supervisor', beneficiario_nombre: 'Sup', a_pagar: 10.1 }),
      linea({ route_code: '2', beneficiario: 'supervisor', beneficiario_nombre: 'Sup', a_pagar: 20.2 }),
    ]);
    expect(v.solicitudes).toEqual([]);
    expect(v.supervisores).toEqual([{ persona: 'Sup', monto: 30.3, rutas: ['1', '2'] }]);
    expect(v.totalSupervisores).toBe(30.3);
  });

  it('las rutas fuera del cálculo no entran: sólo se cuentan', () => {
    const v = solicitudesQueGeneraria([
      linea({ route_code: '9', motivo_no_pago: 'fuera_no_es_camion' }),
      linea({ route_code: '8', motivo_no_pago: 'tipo_sin_declarar' }),
    ]);
    expect(v.solicitudes).toEqual([]);
    expect(v.fuera).toBe(2);
  });

  it('suma en centavos: 0.1 + 0.2 da 0.3, no 0.30000000000000004', () => {
    const [s] = solicitudesQueGeneraria([
      linea({ route_code: '1', a_pagar: 0.1 }), linea({ route_code: '2', a_pagar: 0.2 }),
    ]).solicitudes;
    expect(s.total).toBe(0.3);
  });
});

describe('[RD.C1.5] emparejar', () => {
  it('amarra primero lo que coincide al centavo; la ruta capturada primero no recorre a las demás', () => {
    const pares = emparejar(
      [r('1', 100.01), r('2', 200), r('3', 50, false)],
      [{ line_no: 1, amount: 300 }, { line_no: 2, amount: 100 }, { line_no: 3, amount: 200 }],
    );
    expect(pares.map((p) => [p.suite?.route_code, p.tecleado?.amount, p.veredicto, p.como])).toEqual([
      ['1', 100, 'redondeo', 'centavo'],
      ['2', 200, 'cuadra', 'centavo'],
      ['3', 300, 'difiere', 'orden'],
    ]);
    // La ruta 3 no genera renglón: la Suite pagaría 0, aunque el cálculo diga 50.
    expect(pares[2].diferencia).toBe(-300);
  });

  it('lo que sobra de cada lado queda solo, no se inventa pareja', () => {
    const pares = emparejar([r('1', 10)], [{ line_no: 1, amount: 99 }, { line_no: 2, amount: 5 }]);
    expect(pares.map((p) => p.veredicto)).toEqual(['difiere', 'solo_tecleado']);
    const solos = emparejar([r('1', 10), r('2', 20)], []);
    expect(solos.map((p) => p.veredicto)).toEqual(['solo_suite', 'solo_suite']);
  });

  it('cuenta por explicar lo que difiere o quedó solo, no el redondeo ni la ruta que no genera', () => {
    const pares = emparejar(
      [r('1', 10), r('2', 20.01), r('3', 30), r('4', 0, false)],
      [{ line_no: 1, amount: 10 }, { line_no: 2, amount: 20 }, { line_no: 3, amount: 31 }],
    );
    expect(porExplicar(pares)).toBe(1);
    expect(sumaTecleada(pares)).toBe(61);
  });
});
