import {
  filaDeEscalera, juntarPorUnidad, levantadaDeBase, levantadaDelSugerido, levantadaParaGuardar, levantadosNoValidos, mensajeLevantados,
} from './traspaso-levantado';
import { factorFichaKepler, rechazoDelTraspaso } from './ficha-kepler';

/**
 * `[PQ.197]` Lo que el servidor guarda y junta. Los esperados salen de DT31/DT32 (Francisco, 2026-12-16;
 * firmadas por Edgar) y de las cuentas hechas a mano en cada caso.
 */
describe('[PQ.197] al guardar, el traspaso dice en qué se levantó', () => {
  it('40 cajas de 24', () => {
    expect(levantadaParaGuardar({ final_qty: 40, order_qty: 40, order_uom: 'CJA', order_uom_factor: 24 }, 24))
      .toEqual({ ok: true, valor: { cantidad: 40, unidad: 'CJA', factor: 24 } });
  });
  it('la mesa rotula con la caja más grande de la red: se guarda la de la sucursal que pide', () => {
    expect(levantadaParaGuardar({ final_qty: 40, order_qty: 40, order_uom: 'CJA', order_uom_factor: 24 }, 12))
      .toEqual({ ok: true, valor: { cantidad: 40, unidad: 'CJA', factor: 12 } });
  });
  it.each([
    [{ final_qty: 40 }, 24, 'no dice en qué unidad'],
    [{ final_qty: 1.5, order_qty: 1.5, order_uom: 'CJA', order_uom_factor: 24 }, 24, '1.5 CJA: trae una fracción'],
    [{ final_qty: 1, order_qty: 24, order_uom: 'PAQ', order_uom_factor: 1 }, 12, 'la caja de la sucursal que pide es de 12'],
    [{ final_qty: 5, order_qty: 5, order_uom: 'CJA', order_uom_factor: 40 }, 1, 'lo maneja sin caja'],
    [{ final_qty: 1, order_qty: 1, order_uom: 'CJAAAAAAAAAAAAAAA', order_uom_factor: 24 }, 24, 'no es una unidad de Kepler'],
  ])('⛔ %j con caja de %s', (l, ppc, texto) => {
    const r = levantadaParaGuardar(l, ppc);
    expect(r.ok).toBe(false);
    expect((r as { motivo: string }).motivo).toContain(texto);
  });
  it('sin factor del almacén se guarda: quien surte lo revisa después', () => {
    expect(levantadaParaGuardar({ final_qty: 40, order_qty: 40, order_uom: 'CJA', order_uom_factor: 24 }, null).ok).toBe(true);
  });
});

describe('[PQ.197] antes de escribir en Kepler se vuelve a revisar', () => {
  const l = { sku: '32008', final_qty: '40.000', order_qty: '40.000', order_uom: 'CJA', order_uom_factor: '24.0000' };
  it('CONTROL: si la caja es la misma, pasa', () => expect(levantadosNoValidos([{ ...l, box_factor: '24' }])).toEqual([]));
  it('⛔ la caja cambió entre guardar y escribir: se dice, no se elige', () => {
    const no = levantadosNoValidos([{ ...l, box_factor: '12' }]);
    expect(mensajeLevantados(no)).toContain('32008 — 40 CJA ×24 contra 40 cajas de 12');
  });
  it('lo anterior a [PQ.197] no se revisa aquí', () =>
    expect(levantadosNoValidos([{ sku: 'x', final_qty: 3, order_qty: null, order_uom: null, order_uom_factor: null, box_factor: 12 }])).toEqual([]));
  it('el mensaje nombra cinco y cuenta los demás', () => {
    const m = mensajeLevantados(Array.from({ length: 7 }, (_, i) => ({ sku: `S${i}`, motivo: 'm' })));
    expect(m).toContain('S4'); expect(m).not.toContain('S5'); expect(m).toContain('y 2 más');
  });
});

describe('[PQ.197] juntar renglones sin mezclar unidades', () => {
  const l = (final_qty: number, order_qty: number | null, order_uom: string | null, order_uom_factor: number | null, box_factor = 12) =>
    ({ sku: 'A', final_qty, line_cost: String(final_qty * 10), box_factor, order_qty, order_uom, order_uom_factor });

  it('una caja y 6 paquetes son dos renglones, como se pidieron', () => {
    expect(juntarPorUnidad([l(1, 1, 'CJA', 12), l(0.5, 6, 'PAQ', 1)]).map((x) => [x.order_qty, x.order_uom])).toEqual([[1, 'CJA'], [6, 'PAQ']]);
  });
  it('dos veces en la misma unidad se suman, con su importe', () => {
    const [x, ...mas] = juntarPorUnidad([l(1, 1, 'CJA', 12), l(2, 2, 'CJA', 12)]);
    expect(mas).toEqual([]);
    expect(x).toMatchObject({ order_qty: 3, final_qty: 3, line_cost: 30 });
  });
  it('⭐ el recorte a tres decimales no se suma: dos de una pieza en caja de 3 son 0.667, y siguen cuadrando', () => {
    const [x] = juntarPorUnidad([l(0.333, 1, 'PZA', 1, 3), l(0.333, 1, 'PZA', 1, 3)]);
    expect(x.final_qty).toBe(0.667);
    expect(levantadosNoValidos([x])).toEqual([]);
  });
  it('los que no guardaron la unidad se juntan entre sí, como antes', () => {
    const r = juntarPorUnidad([l(1, null, null, null), l(2, null, null, null), l(1, 1, 'CJA', 12)]);
    expect(r.map((x) => [x.order_uom, x.final_qty])).toEqual([[null, 3], ['CJA', 1]]);
  });
});

describe('[PQ.197] Autoabasto: qué unidad lleva cada renglón', () => {
  const a_pedir = { cantidad: 2, unidad: 'CJA' };
  it('nadie lo tocó: la que le propuso la pantalla', () => {
    expect(levantadaDelSugerido({ ajuste: null, a_pedir }, 48)).toEqual({ cantidad: 2, unidad: 'CJA', factor: 24 });
  });
  it('lo ajustó: la de su ajuste', () => {
    expect(levantadaDelSugerido({ ajuste: { cantidad: 30, unidad: 'PAQ' }, a_pedir }, 30)).toEqual({ cantidad: 30, unidad: 'PAQ', factor: 1 });
  });
  it('el factor sale sin ruido de dividir: 3 bultos, 59.25 kilos', () => {
    expect(levantadaDeBase({ cantidad: 3, unidad: ' bto', cantidad_base: 59.25 })).toEqual({ cantidad: 3, unidad: 'BTO', factor: 19.75 });
  });

  it('la vista de fichas dice lo mismo que la ficha: 32008 de la 08, CJA ×14 sobre PAQ', () => {
    const fila = filaDeEscalera({ u1_label: 'PAQ', u2_label: 'PAQ', u3_label: 'CJA', f2_cap: '1.00', f3_cap: '14.00', costo1: '51.5', costo2: '51.50', costo3: '720.99' });
    expect(factorFichaKepler(fila)).toEqual({ unidad_base: 'PAQ', factor: 14 });
    const r = (cantidad: number, unidad: string | null, cantidad_base: number) =>
      rechazoDelTraspaso({ sku: '32008', piezasPorCaja: 14, ficha: null, fila, levantada: levantadaDeBase({ cantidad, unidad, cantidad_base }) });
    expect(r(2, 'CJA', 28)).toBeNull();
    expect(r(6, 'PAQ', 6)).toBeNull();
    expect(r(3, 'DSP', 21)).toBe('sin_unidad_en_ficha');
    expect(r(2, null, 28)).toBe('sin_unidad_en_ficha');
  });
});
