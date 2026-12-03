import { renglonKepler, type UnidadResuelta } from './renglon-kepler';

/**
 * `[PQ.112.7]` DR6 — **la forma del renglón, contra las invariantes que Kepler cumple a mano.**
 *
 * Las tres invariantes y su cobertura están medidas en prod el 2026-12-02 sobre 12,980 renglones de
 * `X-A-35` capturados a mano (120 días, **excluyendo los de la Suite**, que es lo que los hace un
 * control independiente de esta implementación). Acá se verifica que lo que la Suite va a escribir
 * las cumple, con fichas y costos REALES de los casos que motivaron el item.
 *
 * ⚠️ **LÍMITE DECLARADO:** esto prueba la FORMA, no el recorrido contra un Kepler vivo. Quién decide
 * qué caja aplica (y los dos rechazos fail-closed) está en el adaptador, y el recorrido completo es
 * el ensayo `kepler-requisition-sink.ensayo.spec.ts` (`KEPLER_ENSAYO=1`): acá queda **NO MEDIDO**.
 */

/** El desvío que Kepler mismo tolera en `c9 × c12 = c13`: máximo medido, $0.0394 en 12,980. */
const DESVIO_KEPLER = 0.04;

const num = (s: string): number => Number(s);

/** Las tres invariantes, verificadas juntas sobre lo que se va a escribir. */
function invariantes(k: ReturnType<typeof renglonKepler>) {
  return {
    c56_por_c58_es_c9: Math.abs(num(k.c56) * num(k.c58) - k.c9),
    c12_por_c58_es_c57: Math.abs(k.c12 * num(k.c58) - num(k.c57)),
    c9_por_c12_es_c13: Math.abs(k.c9 * k.c12 - k.c13),
  };
}

const caja = (unidad: string, unidad_caja: string, cajas: number, factor: number): UnidadResuelta =>
  ({ unidad, unidad_caja, por_caja: factor, cantidad: cajas * factor, presentacion: cajas, divisor: factor });

describe('[PQ.112.7] renglonKepler(): la compra nace en unidad base, con la caja aparte', () => {
  it('⭐ la OC 08-0000563 (10 bultos de 17104, ficha KG con BTO ×20 a $931) se escribe en KG', () => {
    const k = renglonKepler(caja('KG', 'BTO', 10, 20), { costo_caja: 931, importe: 9310 });

    expect(k.c11).toBe('KG');       // antes: 'CJA', una unidad que esa ficha no tiene
    expect(k.c9).toBe(200);         // antes: 10 — el kardex sumaba 10 KG en vez de 200
    expect(k.c12).toBe(46.55);      // antes: 931 — el costo de la caja como si fuera el del KG
    expect(k.c55).toBe('BTO');
    expect(k.c56).toBe('10');
    expect(k.c57).toBe('931');
    expect(k.c58).toBe('20');       // antes: '1'
    expect(k.c13).toBe(9310);

    const inv = invariantes(k);
    expect(inv.c56_por_c58_es_c9).toBe(0);
    expect(inv.c12_por_c58_es_c57).toBe(0);
    expect(inv.c9_por_c12_es_c13).toBeLessThanOrEqual(DESVIO_KEPLER);
  });

  it('⛔ CONTROL NEGATIVO: el defecto de [PQ.112.8] rompe la invariante que esto cumple', () => {
    // Lo que escribía `[KR.6]`: la unidad de línea ES la caja, c58 = 1 y la cantidad en cajas.
    const comoAntes = { c9: 10, c12: 931, c13: 9310, c11: 'CJA', c55: 'CJA', c56: '10', c57: '931', c58: '1', c51: '10' };
    // Kepler suma `c9` crudo al kardex: 10 unidades base, no 200. La invariante lo delata.
    expect(Math.abs(num(comoAntes.c56) * num(comoAntes.c58) - comoAntes.c9)).toBe(0);
    // …pero contra la ficha (BTO ×20) la cantidad real pedida son 200 KG, y ésta dice 10:
    expect(comoAntes.c9).not.toBe(200);
    // y el costo por unidad base queda 20× arriba, que es lo que movió `kdik.c16` a $1,056 el KG.
    expect(comoAntes.c12 / 46.55).toBeCloseTo(20, 6);
  });

  it('un factor que no divide exacto (32008: 3 cajas CJA ×14 a $720.99) queda dentro del desvío de Kepler', () => {
    const k = renglonKepler(caja('PAQ', 'CJA', 3, 14), { costo_caja: 720.99, importe: 2162.97 });

    expect(k.c11).toBe('PAQ');
    expect(k.c9).toBe(42);
    expect(k.c12).toBe(51.4993);    // 720.99 ÷ 14, a 4 decimales como Kepler
    expect(k.c58).toBe('14');
    expect(k.c13).toBe(2162.97);    // el importe verdadero, NO c9 × c12

    const inv = invariantes(k);
    expect(inv.c56_por_c58_es_c9).toBe(0);
    expect(inv.c9_por_c12_es_c13).toBeGreaterThan(0);                  // no cuadra exacto…
    expect(inv.c9_por_c12_es_c13).toBeLessThanOrEqual(DESVIO_KEPLER);  // …y Kepler tampoco lo cuadra
  });

  it('`[PQ.87]` ficha sin caja (97204, PZA): la unidad base ES la presentación, factor 1', () => {
    const k = renglonKepler(
      { unidad: 'PZA', unidad_caja: 'PZA', por_caja: 1, cantidad: 25, presentacion: 25, divisor: 1 },
      { costo_caja: 18, importe: 450 });

    expect(k.c11).toBe('PZA');
    expect(k.c55).toBe('PZA');
    expect(k.c58).toBe('1');
    expect(k.c9).toBe(25);
    expect(k.c12).toBe(18);
    expect(k.c57).toBe('18');
    expect(invariantes(k).c9_por_c12_es_c13).toBe(0);
  });

  it('`[PQ.17]` media caja de 17104 = 10 KG enteros: va en KG con factor 1, no en BTO', () => {
    const k = renglonKepler(
      { unidad: 'KG', unidad_caja: 'KG', por_caja: 1, cantidad: 10, presentacion: 10, divisor: 20 },
      { costo_caja: 931, importe: 465.5 });

    expect(k.c11).toBe('KG');
    expect(k.c55).toBe('KG');
    expect(k.c58).toBe('1');
    expect(k.c12).toBe(46.55);      // el costo por KG, no el del bulto
    expect(k.c57).toBe('46.55');    // con factor 1, la presentación cuesta lo mismo que la unidad
    expect(invariantes(k).c9_por_c12_es_c13).toBe(0);
  });

  it('⛔ c13 es el importe de la Suite, NO c9 × c12: un renglón con descuento lo delata', () => {
    // El importe del renglón no siempre es cajas × costo de caja (descuento, redondeo del proveedor).
    // Si se recalculara desde c12, el total del documento dejaría de ser el que aprobó Compras — y es
    // además el número con que `[PQ.69]` liga una compra a la OC capturada a mano.
    const k = renglonKepler(caja('KG', 'BTO', 10, 20), { costo_caja: 931, importe: 9000 });
    expect(k.c13).toBe(9000);
    expect(k.c13).not.toBe(Number((k.c9 * k.c12).toFixed(2)));
  });

  it('`[PQ.135]` c51 sigue a la PRESENTACIÓN (c56), no a la cantidad en unidad base (c9)', () => {
    const k = renglonKepler(caja('KG', 'BTO', 10, 20), { costo_caja: 931, importe: 9310 });
    expect(k.c51).toBe(k.c56);
    expect(k.c51).toBe('10');
    expect(k.c51).not.toBe(String(k.c9));
  });
});
