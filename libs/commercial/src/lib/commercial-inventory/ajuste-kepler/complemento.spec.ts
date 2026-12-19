import type { LecturaDelModelo } from '../trece-mas-trece/cierre-con-ajuste';
import { calcularComplemento, type RenglonParaComplemento } from './complemento';

/**
 * `[ICR.13+13.O15.4]` El complemento «todo a lo contado» de un 13+13 cerrado, sin base. Los casos salen de las clases que
 * dejó el cierre de INV-2026-00027 (CX, DV, E1, U, N, K y lo ya ajustado), con números chicos que se cuentan a mano.
 */
const m = (cajon: string, final: number, por: string | null = null): LecturaDelModelo => ({ cajon, por, contado: final, final, pendientes: [] });
const r = (o: Partial<RenglonParaComplemento> & { sku: string }): RenglonParaComplemento => ({
  item_id: `i-${o.sku}`, product_id: null, nombre: o.sku, unidad: 'PZA', foto: 0, clase: null, accion: 'no_ajusta_recuento',
  modelo: null, costo_folio: null, costo_resuelto: 10, costo_fuente_resuelto: 'resolvedor', costo_veredicto: 'usable', ...o,
});
const F = '2026-12-08';
const doc = (c: ReturnType<typeof calcularComplemento>, d: string) => c.lotes.find((l) => l.documento === d);
const filas = (c: ReturnType<typeof calcularComplemento>, d: string) => (doc(c, d)?.renglones ?? []).map((x) => [x.sku, x.cantidad, x.caso, x.contado]);

describe('[ICR.13+13.O15.4] complemento «todo a lo contado»', () => {
  it('CX a lo contado; DV a cero; E1 sube a cero; todo con la fecha del corte y en la sección complemento', () => {
    const c = calcularComplemento([
      r({ sku: 'CXF', clase: 'CX', foto: 100, modelo: m('recontar', 30) }), // faltan 70
      r({ sku: 'CXS', clase: 'CX', foto: 2, modelo: m('sobrante_por_verificar', 10) }), // sobran 8
      r({ sku: 'DV', clase: 'DV', foto: 12, modelo: m('buscar', 0) }), // nadie lo encontró: a cero aunque se vendió
      r({ sku: 'E1', clase: 'E1', foto: -5, modelo: m('cero_solo', 0) }), // negativo: entrada de 5
    ], F);
    expect(filas(c, 'N-A-30')).toEqual([['CXS', 8, 'sobrante', 10], ['E1', 5, 'negativo_no_contado', null]]);
    expect(filas(c, 'N-D-30')).toEqual([['CXF', 70, 'faltante', 30], ['DV', 12, 'no_contado_pasa_a_cero', null]]);
    expect(c.lotes.every((l) => l.seccion === 'complemento')).toBe(true);
    expect(doc(c, 'N-D-30')!.importe_sin_iva).toBe(820);
    expect(c.por_clase).toEqual({ CX: 2, DV: 1, E1: 1 });
    expect(c.bloqueos).toEqual([]);
  });

  it('lo que el cierre ya ajustó no entra: ya está en Kepler', () => {
    const c = calcularComplemento([r({ sku: 'B', clase: 'B', accion: 'ajusta', foto: 10, modelo: m('aceptado', 3) }),
      r({ sku: 'D', clase: 'D', accion: 'ajusta', foto: 4, modelo: m('buscar', 0) })], F);
    expect(c.lotes).toEqual([]);
    expect(c.fuera).toEqual({});
  });

  it('U, N y K se quedan fuera y se cuentan (U y N los revisa Prevención)', () => {
    const c = calcularComplemento([
      r({ sku: 'U', clase: 'U', foto: 469, modelo: m('recontar', 480) }),
      r({ sku: 'N', clase: 'N', foto: 0, modelo: m('sobrante_por_verificar', 1) }),
      r({ sku: '', clase: 'K', foto: 0, modelo: m('sobrante_por_verificar', 1) }),
      r({ sku: 'E0', clase: null, foto: 0, modelo: m('cero_solo', 0) }),
    ], F);
    expect(c.lotes).toEqual([]);
    expect(c.fuera).toEqual({ U: 1, N: 1, K: 1, '(sin clase)': 1 });
    expect(c.declarado.join(' ')).toContain('1 U (posible error de unidad');
  });

  it('sin costo: se ajusta la cantidad y el importe NO vale $0', () => {
    const c = calcularComplemento([r({ sku: 'X', clase: 'DV', foto: 3, modelo: m('buscar', 0), costo_resuelto: null })], F);
    const rn = doc(c, 'N-D-30')!.renglones[0];
    expect([rn.cantidad, rn.costo_unitario, rn.importe_sin_iva]).toEqual([3, null, null]);
    expect(doc(c, 'N-D-30')!.renglones_sin_costo).toBe(1);
  });

  it('el costo congelado del folio manda sobre el del resolvedor', () => {
    const c = calcularComplemento([r({ sku: 'X', clase: 'DV', foto: 2, modelo: m('buscar', 0), costo_folio: 7 })], F);
    expect(doc(c, 'N-D-30')!.renglones[0].costo_unitario).toBe(7);
  });

  it('idempotente: mismos datos, misma huella; otra fecha, otra huella', () => {
    const rs = [r({ sku: 'A', clase: 'CX', foto: 10, modelo: m('recontar', 1) })];
    expect(calcularComplemento(rs, F).lotes[0].huella).toBe(calcularComplemento(rs, F).lotes[0].huella);
    expect(calcularComplemento(rs, F).lotes[0].huella).not.toBe(calcularComplemento(rs, '2026-12-18').lotes[0].huella);
  });

  describe('el control: la clase del cierre tiene que seguir siendo verdad con el modelo de hoy', () => {
    const casos: [string, RenglonParaComplemento, string][] = [
      ['DV que hoy no está en «buscar»', r({ sku: 'K1', clase: 'DV', foto: 5, modelo: m('recontar', 5) }), 'recontar'],
      ['E1 cuya foto no es negativa', r({ sku: 'K2', clase: 'E1', foto: 0, modelo: m('cero_solo', 0) }), 'no es negativa'],
      ['E1 que hoy tiene conteo', r({ sku: 'K3', clase: 'E1', foto: -2, modelo: m('recontar', 4) }), 'recontar'],
      ['CX con diferencia de 50 % o menos', r({ sku: 'K4', clase: 'CX', foto: 10, modelo: m('recontar', 6) }), 'más de 50 %'],
      ['CX sin lectura del modelo', r({ sku: 'K5', clase: 'CX', foto: 10, modelo: null }), 'no tiene el producto'],
      ['CX que hoy está aceptado', r({ sku: 'K6', clase: 'CX', foto: 10, modelo: m('aceptado', 1) }), 'aceptado'],
      ['CX que hoy está resuelto por mayoría', r({ sku: 'K7', clase: 'CX', foto: 10, modelo: m('resuelto', 1, 'mayoria') }), 'mayoria'],
    ];
    it.each(casos)('%s → bloquea', (_t, fila, dice) => {
      const c = calcularComplemento([fila, r({ sku: 'OK', clase: 'DV', foto: 1, modelo: m('buscar', 0) })], F);
      expect(c.bloqueos).toHaveLength(1);
      expect(c.bloqueos[0].sku).toBe(fila.sku);
      expect(c.bloqueos[0].motivo).toContain(dice);
    });

    it('un tercero sin mayoría (A2 → CX) sí pasa: no estaba confirmado', () => {
      const c = calcularComplemento([r({ sku: 'T', clase: 'CX', foto: 10, modelo: m('resuelto', 2, 'tercero_sin_mayoria') })], F);
      expect(c.bloqueos).toEqual([]);
      expect(filas(c, 'N-D-30')).toEqual([['T', 8, 'faltante', 2]]);
    });
  });
});
