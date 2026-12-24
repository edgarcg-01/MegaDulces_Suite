import type { RenglonDelAviso, RenglonOcDelAviso } from '@megadulces/contracts/http/supplier-delivery-notice';
import {
  PARECIDO_MIN, candidatosDe, cuantas, decisionDe, descripcionLimpia, diasDespues, diferenciaDePrecio, factorSugerido, llegoCompleta, otraOrden, preguntasDe, resumenDe, unidadesPorUna, vieneDeMas, type Respuesta,
} from './vale-preguntas';

/** `[PQ.112.5]` N2.4 — las dudas que salen de una propuesta. Vectores SINTÉTICOS (el repo es público). */
const oc = (folio: string, sku: string, o: Partial<RenglonOcDelAviso> = {}): RenglonOcDelAviso => ({
  subtipo: '1', folio, renglon: 1, sku, name: `PRODUCTO ${sku}`, unit: 'CJA', oc_date: '2026-11-20', ordered_quantity: 10,
  price_before_tax: 100, received_quantity: 0, in_transit_quantity: 0, pending_quantity: 10, ...o,
});
const linea = (concepto: number, o: Partial<RenglonDelAviso> = {}): RenglonDelAviso => ({
  concepto, supplier_item_code: `C-${concepto}`, description: `DESCRIPCION ${concepto}`, invoiced_quantity: 5, invoiced_unit: 'CAJA',
  amount_before_tax: 500, discount_before_tax: 0, state: 'sin_equivalencia', sku: null, kepler_factor: null, oc_line: null, oc_quantity: null,
  invoiced_price_before_tax: null, oc_price_equivalent_before_tax: null, scale: null, comparison: null, pending_before: null, ...o,
});
const ligada = (concepto: number, folio: string, sku: string, cantidad: number, falta: number | null, o: Partial<RenglonDelAviso> = {}): RenglonDelAviso =>
  linea(concepto, { state: 'cuadra', sku, kepler_factor: 1, oc_line: { subtipo: '1', folio, renglon: 1 }, oc_quantity: cantidad, pending_before: falta,
    invoiced_price_before_tax: 100, oc_price_equivalent_before_tax: 100, scale: { side: 'misma', factor: 1 } as RenglonDelAviso['scale'], comparison: 'igual', ...o });
const preguntas = (ls: RenglonDelAviso[], ocs: RenglonOcDelAviso[], rs: [number, Respuesta][] = [], una: string[] = []) =>
  preguntasDe(ls, new Map(ls.map((l) => [l.concepto, l])), new Map(), ocs, new Map(rs), new Set(una));

describe('[PQ.112.5] qué se pregunta', () => {
  it('lo que cuadra y lo que ninguna orden pidió no se preguntan', () => {
    expect(preguntas([ligada(1, '1', 'A', 5, 8), linea(2, { state: 'sin_oc', sku: 'Z' })], [oc('1', 'A')])).toEqual([]);
  });
  it('un producto que la historia no reconoce se pregunta primero; contestado, ya no', () => {
    const ls = [ligada(1, '1', 'A', 9, 8), linea(2)];
    const ocs = [oc('1', 'A', { pending_quantity: 8 })];
    expect(preguntas(ls, ocs).map((p) => p.tipo)).toEqual(['producto', 'cantidad']);
    expect(preguntas(ls, ocs, [[2, { liga: '' }]]).map((p) => p.tipo)).toEqual(['cantidad']);
  });
  it('viene de más y otra orden del MISMO producto espera más: pregunta la orden, no la cantidad', () => {
    const vieja = oc('1', 'A', { pending_quantity: 0, oc_date: '2026-10-01' }), nueva = oc('2', 'A', { pending_quantity: 6 });
    const [p] = preguntas([ligada(1, '1', 'A', 5, 0)], [vieja, nueva, oc('3', 'B', { pending_quantity: 99 })]);
    expect(p.tipo === 'orden' && [p.actual.folio, p.otra.folio]).toEqual(['1', '2']);
  });
  it('otra orden que espera lo mismo o menos no es salida', () => {
    expect(otraOrden(ligada(1, '1', 'A', 5, 3), [oc('1', 'A'), oc('2', 'A', { pending_quantity: 3 })])).toBeNull();
  });
  it('uno sin orden sólo se pregunta si la persona lo pide', () => {
    expect(preguntas([linea(1, { state: 'sin_oc', sku: 'Z' })], [oc('1', 'A')], [[1, { preguntar: true }]]).map((p) => p.tipo)).toEqual(['producto']);
  });
  it('que no falte nada no es que ya llegó: puede venir en otro vale', () => {
    expect([llegoCompleta(oc('1', 'A', { received_quantity: 10, pending_quantity: 0 })), llegoCompleta(oc('1', 'A', { in_transit_quantity: 10, pending_quantity: 0 })), llegoCompleta(oc('1', 'A', { received_quantity: null }))]).toEqual([true, false, false]);
  });
  it('un precio distinto NO esconde que además viene de más', () => {
    const l = ligada(1, '1', 'A', 5, 2, { state: 'precio_distinto', comparison: 'distinto' as RenglonDelAviso['comparison'], oc_price_equivalent_before_tax: 90 });
    expect(preguntas([l], [oc('1', 'A', { pending_quantity: 2 })])[0].tipo).toBe('cantidad');
  });
  it('sin dato de lo que falta no se afirma que venga de más', () => {
    expect(vieneDeMas(ligada(1, '1', 'A', 5, null))).toBeNull();
    expect(preguntas([ligada(1, '1', 'A', 5, null)], [oc('1', 'A')])).toEqual([]);
  });
  it('las cantidades de más van en una sola pregunta, o una por una si se pide', () => {
    const ls = [ligada(1, '1', 'A', 5, 1), ligada(2, '2', 'B', 5, 1)], ocs = [oc('1', 'A', { pending_quantity: 1 }), oc('2', 'B', { pending_quantity: 1 })];
    expect(preguntas(ls, ocs).map((p) => p.conceptos)).toEqual([[1, 2]]);
    expect(preguntas(ls, ocs, [], ['de-mas']).map((p) => p.conceptos)).toEqual([[1], [2]]);
    expect(preguntas(ls, ocs, [[1, { recibeDeMas: true }]]).map((p) => p.conceptos)).toEqual([[2]]);
  });
  it('lo que ya llegó completo se pregunta aparte de lo que sólo trae de más', () => {
    const ls = [ligada(1, '1', 'A', 5, 1), ligada(2, '2', 'B', 5, 0)], ocs = [oc('1', 'A', { pending_quantity: 1 }), oc('2', 'B', { pending_quantity: 0 })];
    expect(preguntas(ls, ocs).map((p) => p.tipo === 'cantidad' && [p.yaLlego, p.conceptos])).toEqual([[false, [1]], [true, [2]]]);
  });
  it('dos órdenes en unidades distintas se comparan en la misma; si el precio no da un entero, no se comparan', () => {
    const paq = oc('1', 'A', { unit: 'PAQ', price_before_tax: 50 }), cja = oc('2', 'A', { unit: 'CJA', price_before_tax: 601, pending_quantity: 5 });
    expect([unidadesPorUna(cja, paq), unidadesPorUna(paq, cja), unidadesPorUna(oc('3', 'A', { unit: 'KG', price_before_tax: 73 }), paq)]).toEqual([12, 1 / 12, null]);
    // 5 cajas son 60 paquetes: esperan más que los 20 que faltan, aunque 5 < 20.
    expect(otraOrden(ligada(1, '1', 'A', 30, 20), [paq, cja])?.folio).toBe('2');
    expect(otraOrden(ligada(1, '1', 'A', 90, 80), [paq, cja])).toBeNull();
  });
  it('lo que el servidor no acepta se vuelve a preguntar con su motivo', () => {
    const l = linea(1);
    const [p] = preguntasDe([l], new Map(), new Map([[1, { concepto: 1, kind: 'renglon_ajeno', message: 'Concepto 1: no cabe' }]]), [], new Map([[1, { liga: 'x', factor: 2 }]]));
    expect(p.tipo === 'producto' && p.aviso).toBe('Concepto 1: no cabe');
  });
});

describe('[PQ.112.5] el empaque que no cuadra', () => {
  const ocs = [oc('1', 'A')], base = linea(1), liga = '1|1|1';
  const raro = ligada(1, '1', 'A', 5, 8, { state: 'otra_escala_ambigua', oc_quantity: null, scale: null, comparison: null });
  const con = (r: Respuesta) => preguntasDe([base, linea(2)], new Map([[1, raro]]), new Map(), ocs, new Map([[1, r]]));
  it('ligado pero sin poder medirse: se vuelve a preguntar, al final, con su renglón ya puesto', () => {
    const ps = con({ liga, factor: 7 });
    expect(ps.map((p) => p.id)).toEqual(['producto:2', 'otra-vez:1']);
    expect(ps[1].tipo === 'producto' && [ps[1].oc?.folio, /precio no cuadra/.test(ps[1].aviso ?? '')]).toEqual(['1', true]);
  });
  it('si la persona insiste, ya no se pregunta y el resumen lo cuenta como sin medir', () => {
    expect(con({ liga, factor: 7, sinMedir: true }).map((p) => p.id)).toEqual(['producto:2']);
    expect(resumenDe([base], new Map([[1, raro]]), new Map([[1, { liga, factor: 7, sinMedir: true }]])).sinMedir).toBe(1);
  });
});
describe('[PQ.112.5] sugerencias: ordenan, nunca ligan', () => {
  const ocs = [oc('1', 'A', { name: 'MARCA PALETA FRESA 24P' }), oc('1', 'B', { name: 'MARCA CHICLE MENTA 12P', renglon: 2 }), oc('1', 'C', { name: 'MARCA GOMITA UVA 1KG', renglon: 3 })];
  it('el que comparte lo que distingue va primero; la marca sola no alcanza', () => {
    expect(candidatosDe({ description: 'PAL FRESA 24 P MARCA', sku: null }, ocs)[0].sku).toBe('A');
    expect(candidatosDe({ description: 'MARCA', sku: null }, ocs).every((c) => c.parecido < PARECIDO_MIN)).toBe(true);
  });
  it('sin respuesta, un producto parecido sigue SIN ligarse', () => {
    expect(decisionDe(linea(1, { description: 'PALETA FRESA 24P' }), undefined)).toEqual({ liga: '', factor: null });
  });
  it('de un producto con dos órdenes ofrece la que todavía espera', () => {
    const [c] = candidatosDe({ description: 'PRODUCTO A', sku: null }, [oc('9', 'A', { pending_quantity: 0, oc_date: '2026-12-10' }), oc('8', 'A', { pending_quantity: 4 })]);
    expect(c.oc.folio).toBe('8');
  });
  it('cuántas trae: sólo si el precio da casi un entero', () => {
    const l = linea(1, { invoiced_quantity: 2, amount_before_tax: 480 });
    expect(factorSugerido(l, oc('1', 'A', { price_before_tax: 10 }))).toBe(24);
    expect(factorSugerido(l, oc('1', 'A', { price_before_tax: 160 }))).toBeNull();
    expect(factorSugerido(l, oc('1', 'A', { price_before_tax: 0 }))).toBeNull();
  });
  it('días que la orden se hizo después de la factura; si ya existía, cero', () => {
    expect([diasDespues('2026-12-10', '2026-12-23'), diasDespues('2026-12-31', '2027-01-01'), diasDespues('2026-12-10', '2026-12-10'), diasDespues('2026-12-10', '2026-11-21')]).toEqual([13, 1, 0, 0]);
  });
  it('la descripción se lee sin comillas escapadas ni pedimento', () => {
    expect(descripcionLimpia('&quot;PALETA&quot; 24P FECHA PEDIMENTO: 2026-01-02')).toBe('PALETA 24P');
  });
});

describe('[PQ.112.5] el resumen', () => {
  it('entra + no entra = subtotal menos descuento, y cada concepto cae en su lugar', () => {
    const caro = ligada(2, '2', 'B', 5, 8, { state: 'precio_distinto', comparison: 'distinto' as RenglonDelAviso['comparison'], oc_price_equivalent_before_tax: 90, discount_before_tax: 50, amount_before_tax: 550 });
    const ls = [ligada(1, '1', 'A', 5, 8), caro, linea(3, { state: 'sin_oc', sku: 'Z', amount_before_tax: 70 }), linea(4, { amount_before_tax: 30 })];
    const r = resumenDe(ls, new Map(ls.map((l) => [l.concepto, l])), new Map([[4, { liga: '' }]]));
    expect([r.entran, r.entra, r.noEntra, r.cuadran, r.sinOrden.length]).toEqual([2, 1000, 100, 1, 1]);
    expect(r.masCaros.n).toBe(1);
    expect(r.masCaros.monto).toBeCloseTo(50, 6);
    expect(diferenciaDePrecio(ls[0])).toBeNull();
  });
  it('las unidades se dicen con su nombre', () => {
    expect([cuantas(1, 'CJA'), cuantas(3, 'PAQ'), cuantas(2, 'KG'), cuantas(300, 'KGMS'), cuantas(2, '500')]).toEqual(['1 caja', '3 paquetes', '2 kg', '300 kg', '2 unidades']);
  });
});
