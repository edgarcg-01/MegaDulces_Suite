/**
 * `[ICR.Z0.3]` + `[ICR.Z1.4]` — las reglas puras de las presentaciones: derivar el factor del total
 * fijado, el factor de la escalera de Kepler con testigo, la clase de peso y la captura mixta.
 * Cada regla con su caso NEGATIVO (lo que no debe pasar).
 */
import {
  cantidadInvalida,
  claseDePesoDeLaFicha,
  derivarFactorDelTotal,
  expresarCapturaMixta,
  factorGuardable,
  FRACCION_EN_UNIDAD_ENTERA,
  resumirVueltas,
  unidadCanonica,
  type CapturaParaFactor,
  type FactorVerificado,
} from './presentaciones';
import { factorDeLaEscalera } from './presentaciones.lectura';

const cap = (slot: string, q: number, unit: string | null, unit_factor: number | null): CapturaParaFactor => ({ slot, quantity_native: q, unit, unit_factor });

describe('[ICR.Z0.3] unidades y factores guardables', () => {
  it('KG y KGS son el mismo kilo; cualquier otro rótulo se compara tal cual', () => {
    expect(unidadCanonica(' kgs ')).toBe('KG');
    expect(unidadCanonica('Cja')).toBe('CJA');
    expect(unidadCanonica('')).toBeNull();
    expect(unidadCanonica('PZAS')).toBe('PZAS'); // ⛔ no se normaliza nada más
  });
  it('⛔ el 1 de relleno, el 0, un negativo y lo absurdo NO se guardan', () => {
    expect(factorGuardable(24)).toBe(true);
    expect(factorGuardable(2.5)).toBe(true);
    for (const malo of [1, 0, -3, 10_001, Number.NaN, Number.POSITIVE_INFINITY]) expect(factorGuardable(malo)).toBe(false);
    expect(factorGuardable('24' as unknown)).toBe(false);
  });
});

describe('[ICR.Z0.3] derivar el factor del total fijado a mano', () => {
  it('10 CJA sin factor y el supervisor fija 240 → 24 por caja', () => {
    const v = resumirVueltas([cap('count_1', 10, 'CJA', null)]);
    expect(derivarFactorDelTotal(240, v)).toEqual({ ok: true, unidad: 'CJA', factor: 24, vueltas: ['count_1'] });
  });
  it('lo ya convertido se descuenta: 10 CJA + 5 PZA, total 245 → 24', () => {
    const v = resumirVueltas([cap('count_1', 10, 'CJA', null), cap('count_1', 5, 'PZA', 1)]);
    expect(derivarFactorDelTotal(245, v)).toMatchObject({ ok: true, factor: 24 });
  });
  it('dos conteos ciegos que coinciden → el factor; ⛔ que discrepan → no se deriva', () => {
    const coinciden = resumirVueltas([cap('count_1', 10, 'CJA', null), cap('count_2', 5, 'CJA', null), cap('count_2', 120, 'PZA', 1)]);
    expect(derivarFactorDelTotal(240, coinciden)).toMatchObject({ ok: true, factor: 24, vueltas: ['count_1', 'count_2'] });
    const discrepan = resumirVueltas([cap('count_1', 10, 'CJA', null), cap('count_2', 12, 'CJA', null)]);
    expect(derivarFactorDelTotal(240, discrepan)).toEqual({ ok: false, motivo: 'vueltas_no_coinciden' });
  });
  it('⛔ dos unidades sin equivalencia: el total no dice cuál es cuál', () => {
    const v = resumirVueltas([cap('count_1', 10, 'CJA', null), cap('count_1', 3, 'PAQ', null)]);
    expect(derivarFactorDelTotal(270, v)).toEqual({ ok: false, motivo: 'varias_unidades_pendientes' });
  });
  it('⛔ un total que no es múltiplo (recuento) no es un factor', () => {
    const v = resumirVueltas([cap('count_1', 10, 'CJA', null)]);
    expect(derivarFactorDelTotal(237, v)).toEqual({ ok: false, motivo: 'factor_no_entero' });
  });
  it('⛔ factor 1 (relleno) o menor (el total es menor que las cajas) no se deriva', () => {
    const v = resumirVueltas([cap('count_1', 10, 'CJA', null)]);
    expect(derivarFactorDelTotal(10, v)).toEqual({ ok: false, motivo: 'factor_no_mayor_a_1' });
    expect(derivarFactorDelTotal(0, v)).toEqual({ ok: false, motivo: 'factor_no_mayor_a_1' });
  });
  it('⛔ sin capturas sin equivalencia no hay nada que derivar', () => {
    expect(derivarFactorDelTotal(240, resumirVueltas([cap('count_1', 240, 'PZA', 1)]))).toEqual({ ok: false, motivo: 'sin_pendientes' });
  });
  it('una captura mixta incompleta aporta sus partes: lo conocido y lo pendiente', () => {
    const mixta: CapturaParaFactor = {
      slot: 'count_1', quantity_native: 31, unit: 'MIXTA', unit_factor: null,
      presentation_breakdown: [
        { unidad: 'CJA', cantidad: 3, factor: null, origen: null, base: null },
        { unidad: 'PAQ', cantidad: 2, factor: 12, origen: 'erp_resuelto', base: 24 },
        { unidad: 'PZA', cantidad: 7, factor: 1, origen: 'nativa', base: 7 },
      ],
    };
    const v = resumirVueltas([mixta]);
    expect(v).toEqual([{ slot: 'count_1', conocidas: 31, pendientes: [{ unidad: 'CJA', cantidad: 3 }] }]);
    expect(derivarFactorDelTotal(31 + 3 * 48, v)).toMatchObject({ ok: true, unidad: 'CJA', factor: 48 });
  });
});

describe('[ICR.Z0.3] el factor de la escalera de Kepler (con testigo de costo, unánime)', () => {
  const fila = (o: Partial<Parameters<typeof factorDeLaEscalera>[0][number]>) => ({
    sucursal: '01', u1_label: 'PZA', u2_label: null, u3_label: 'CJA', f2_cap: null, f3_cap: 24, f2_costo: null, f3_costo: 24.0, ...o,
  });
  it('capturado y confirmado por el costo en todas las sucursales → resuelto', () => {
    expect(factorDeLaEscalera([fila({}), fila({ sucursal: '04', f3_costo: 23.9 })], 'cja')).toEqual({ estado: 'resuelto', factor: 24 });
  });
  it('⛔ sin costo que lo confirme → sin testigo (el capturado solo no basta)', () => {
    expect(factorDeLaEscalera([fila({ f3_costo: null })], 'CJA')).toEqual({ estado: 'sin_testigo' });
  });
  it('⛔ el costo lo contradice, o una sucursal dice otro → en disputa', () => {
    expect(factorDeLaEscalera([fila({ f3_costo: 12 })], 'CJA')).toEqual({ estado: 'en_disputa' });
    expect(factorDeLaEscalera([fila({}), fila({ sucursal: '05', f3_cap: 12, f3_costo: 12 })], 'CJA')).toEqual({ estado: 'en_disputa' });
    expect(factorDeLaEscalera([fila({}), fila({ sucursal: '05', f3_cap: 12, f3_costo: null })], 'CJA')).toEqual({ estado: 'en_disputa' });
  });
  it('⛔ el 1 de relleno nunca resuelve', () => {
    expect(factorDeLaEscalera([fila({ f3_cap: 1, f3_costo: 1 })], 'CJA')).toEqual({ estado: 'sin_testigo' });
  });
  it('la base es la nativa; una unidad que no está en la ficha no es peldaño; sin filas, sin ficha', () => {
    expect(factorDeLaEscalera([fila({ u1_label: 'KG' })], 'KGS')).toEqual({ estado: 'nativa' });
    expect(factorDeLaEscalera([fila({})], 'DSP')).toEqual({ estado: 'no_es_peldano' });
    expect(factorDeLaEscalera([], 'CJA')).toEqual({ estado: 'sin_ficha' });
  });
});

describe('[ICR.Z1.4] granel por peso', () => {
  it('base KG unánime → peso por kilo; 500/250/2KG → gramaje; PZA/PAQ → pieza', () => {
    expect(claseDePesoDeLaFicha(['KG', 'KG'])).toEqual({ medido: true, clase: 'peso_kilo', unidad_base: 'KG' });
    expect(claseDePesoDeLaFicha(['500'])).toEqual({ medido: true, clase: 'peso_gramaje', unidad_base: '500' });
    expect(claseDePesoDeLaFicha(['2KG'])).toMatchObject({ clase: 'peso_gramaje' });
    expect(claseDePesoDeLaFicha(['PAQ'])).toEqual({ medido: true, clase: 'pieza', unidad_base: 'PAQ' });
  });
  it('⛔ sin ficha o con sucursales que no coinciden → NO MEDIDO (nunca «pieza» por omisión)', () => {
    expect(claseDePesoDeLaFicha([])).toEqual({ medido: false, motivo: 'sin_ficha_en_kepler' });
    expect(claseDePesoDeLaFicha([null, ''])).toEqual({ medido: false, motivo: 'sin_ficha_en_kepler' });
    expect(claseDePesoDeLaFicha(['KG', 'PZA'])).toEqual({ medido: false, motivo: 'ficha_en_disputa' });
  });
  it('sólo el kilo lleva decimales', () => {
    expect(cantidadInvalida('KG', 1.25)).toBeNull();
    expect(cantidadInvalida('KGS', 0.5)).toBeNull();
    expect(cantidadInvalida('CJA', 3)).toBeNull();
    expect(cantidadInvalida('CJA', 2.5)).toBe(FRACCION_EN_UNIDAD_ENTERA);
    expect(cantidadInvalida('PZA', -1)).toBe('CANTIDAD_INVALIDA');
  });
});

describe('[ICR.Z1.4] captura mixta: «3 cajas + 2 paquetes + 7 piezas»', () => {
  const f = (factor: number, origen: FactorVerificado['origen']): FactorVerificado => ({ factor, origen, presentacion_id: null });
  it('todas con factor → completa, en piezas, con su desglose', () => {
    const r = expresarCapturaMixta(
      [{ unidad: 'CJA', cantidad: 3 }, { unidad: 'paq', cantidad: 2 }, { unidad: 'PZA', cantidad: 7 }],
      new Map([['CJA', f(48, 'verificado_en_conteo')], ['PAQ', f(12, 'erp_resuelto')], ['PZA', f(1, 'nativa')]]),
    );
    expect(r).toEqual({
      ok: true, completa: true, base_total: 3 * 48 + 2 * 12 + 7, pendientes: [],
      desglose: [
        { unidad: 'CJA', cantidad: 3, factor: 48, origen: 'verificado_en_conteo', base: 144 },
        { unidad: 'PAQ', cantidad: 2, factor: 12, origen: 'erp_resuelto', base: 24 },
        { unidad: 'PZA', cantidad: 7, factor: 1, origen: 'nativa', base: 7 },
      ],
    });
  });
  it('⛔ una parte sin factor NO se inventa: queda pendiente y el total suma sólo lo conocido', () => {
    const r = expresarCapturaMixta([{ unidad: 'CJA', cantidad: 3 }, { unidad: 'PZA', cantidad: 7 }], new Map([['CJA', null], ['PZA', f(1, 'nativa')]]));
    expect(r).toMatchObject({ ok: true, completa: false, base_total: 7, pendientes: ['CJA'] });
    if (r.ok) expect(r.desglose[0]).toEqual({ unidad: 'CJA', cantidad: 3, factor: null, origen: null, base: null });
  });
  it('granel: 2 cubetas de 18 kg + 1.25 kg sueltos', () => {
    const r = expresarCapturaMixta([{ unidad: 'CUB', cantidad: 2 }, { unidad: 'KGS', cantidad: 1.25 }], new Map([['CUB', f(18, 'erp_resuelto')], ['KG', f(1, 'nativa')]]));
    expect(r).toMatchObject({ ok: true, completa: true, base_total: 37.25 });
  });
  it('⛔ rechazos: vacía, unidad repetida, decimales en caja, negativa', () => {
    const m = new Map<string, FactorVerificado | null>();
    expect(expresarCapturaMixta([], m)).toMatchObject({ ok: false, code: 'PARTES_VACIAS' });
    expect(expresarCapturaMixta([{ unidad: 'CJA', cantidad: 0 }], m)).toMatchObject({ ok: false, code: 'PARTES_VACIAS' });
    expect(expresarCapturaMixta([{ unidad: 'CJA', cantidad: 1 }, { unidad: 'cja', cantidad: 2 }], m)).toMatchObject({ ok: false, code: 'UNIDAD_REPETIDA' });
    expect(expresarCapturaMixta([{ unidad: 'KG', cantidad: 1 }, { unidad: 'KGS', cantidad: 2 }], m)).toMatchObject({ ok: false, code: 'UNIDAD_REPETIDA' });
    expect(expresarCapturaMixta([{ unidad: 'CJA', cantidad: 2.5 }], m)).toMatchObject({ ok: false, code: FRACCION_EN_UNIDAD_ENTERA });
    expect(expresarCapturaMixta([{ unidad: 'PZA', cantidad: -2 }], m)).toMatchObject({ ok: false, code: 'CANTIDAD_INVALIDA' });
  });
});
