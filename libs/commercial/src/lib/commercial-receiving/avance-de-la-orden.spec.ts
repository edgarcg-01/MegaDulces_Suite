/** `[PQ.112.23]` Cuánto va de una orden (DR46). Los testigos son órdenes reales de Padre Hidalgo, leídas el 2026-12-30 y 31. */
import { avanceDeLaOrden, contraLoPedido, nombreCorto, pedidoEnBase, pistaDeLaOrden, sumarPorProducto } from './avance-de-la-orden';

const caja = (uxc: number, unidad_base = 'PAQ') => ({ unidad_base, caja: { unidad: 'CJA', uxc } });
const sinCaja = { unidad_base: 'PZA', caja: undefined };
const m = (o: Record<string, number>) => new Map(Object.entries(o));

describe('[PQ.112.23] Lo pedido en unidad base', () => {
  it('⛔ sólo lo que la compra pide en cajas se multiplica', () => {
    expect(pedidoEnBase(20, 'CJA', caja(12))).toBe(240);
    expect(pedidoEnBase(20, 'PAQ', caja(12))).toBe(20);
    expect(pedidoEnBase(348, 'PZA', caja(12, 'PZA'))).toBe(348);
    expect(pedidoEnBase(12.5, 'KG', caja(10, 'KG'))).toBe(12.5);
    // Lo que se pesa no se multiplica aunque diga caja.
    expect(pedidoEnBase(30, 'CJA', caja(10, 'KG'))).toBe(30);
  });
  it('sin caja en la ficha no se sabe, y no se inventa', () => {
    expect(pedidoEnBase(20, 'CJA', sinCaja as never)).toBeNull();
    expect(pedidoEnBase(20, 'PZA', undefined)).toBeNull();
    expect(sumarPorProducto([{ sku: 'A', base: 5 }, { sku: 'a ', base: null }, { sku: 'B', base: 2 }, { sku: 'B', base: 3 }])).toEqual(new Map([['A', null], ['B', 5]]));
  });
});

describe('[PQ.112.23] El avance', () => {
  it('⭐ Bolsas de los Altos 0001266: 1 de 138 cajas no es «1 de 1 producto»', () => {
    expect(avanceDeLaOrden(m({ A: 138 * 25 }), m({ A: 25 }), new Map([['A', caja(25)]]))).toEqual({ completos: 0, productos: 1, escaneados: 1, de_mas: 0, cajas: { van: 1, de: 138 } });
  });
  it('Montes 0001272: 12 de 80 cajas, ningún producto completo', () => {
    const fichas = new Map(['A', 'B', 'C', 'D'].map((k) => [k, caja(10)]));
    expect(avanceDeLaOrden(m({ A: 200, B: 200, C: 200, D: 200 }), m({ A: 120 }), fichas)).toEqual({ completos: 0, productos: 4, escaneados: 1, de_mas: 0, cajas: { van: 12, de: 80 } });
  });
  it('FEMSA 0001341: 1 de 3 productos completos', () => {
    const a = avanceDeLaOrden(m({ COCA: 348, SNICKERS: 348, MILKY: 348 }), m({ COCA: 348 }), new Map([['COCA', caja(12)], ['SNICKERS', caja(6)], ['MILKY', caja(6)]]));
    expect([a.completos, a.productos]).toEqual([1, 3]);
  });
  it('lo suelto o sin caja no se dice en cajas; lo escaneado de más se cuenta', () => {
    expect(avanceDeLaOrden(m({ A: 107 }), m({ A: 100 }), new Map([['A', caja(100)]])).cajas).toBeNull();
    expect(avanceDeLaOrden(m({ A: 50 }), m({ A: 100 }), new Map([['A', caja(50)]]))).toMatchObject({ completos: 1, de_mas: 1, cajas: { van: 2, de: 1 } });
    expect(avanceDeLaOrden(new Map([['A', null]]), m({ A: 9 }), new Map())).toEqual({ completos: 0, productos: 1, escaneados: 1, de_mas: 0, cajas: null });
  });
});

describe('[PQ.112.23] Lo que llegó contra lo pedido', () => {
  it('⭐ The Klass Company 0001248: 3 de menos, 1 de más y 8 iguales', () => {
    const pedido = m({ DRAGON: 12, COOL: 2, COLORS: 20, UNICORNIO: 10, a: 7, b: 7, c: 7, d: 7, e: 7, f: 7, g: 7, h: 7 });
    const llego = m({ UNICORNIO: 21, a: 7, b: 7, c: 7, d: 7, e: 7, f: 7, g: 7, h: 7 });
    expect(contraLoPedido(pedido, llego)).toEqual({ llegaron: 9, pedidos: 12, de_menos: 3, de_mas: 1, sin_comparar: 0 });
  });
  it('lo que no se puede comparar no se da por igual, y lo que nadie pidió es de más', () => {
    expect(contraLoPedido(new Map([['A', null], ['B', 5]]), m({ A: 3, B: 5, C: 1 }))).toEqual({ llegaron: 2, pedidos: 2, de_menos: 0, de_mas: 1, sin_comparar: 1 });
  });
});

describe('[PQ.112.23] En qué se distingue una por llegar', () => {
  const o = (folio: string, ...skus: string[]) => ({ folio, productos: new Map(skus.map((s) => [s, s.toUpperCase()])) });
  it('lo que sólo trae ella, o con cuál se repite', () => {
    expect(pistaDeLaOrden(o('1302', 'a', 'b', 'c', 'd', 'x'), [o('1260', 'x', 'y')], null)).toBe('Sólo ésta trae A, B y 2 más');
    expect(pistaDeLaOrden(o('1302', 'a', 'b', 'x'), [o('1260', 'x', 'y')], null)).toBe('Sólo ésta trae A y B');
    expect(pistaDeLaOrden(o('1282', 'x', 'y'), [o('1260', 'x', 'y', 'z')], null)).toBe('Sus 2 productos también vienen en la OC 1260');
    expect(pistaDeLaOrden(o('1282', 'x'), [o('1260', 'x', 'y', 'z')], null)).toBe('Su producto también viene en la OC 1260');
  });
  it('sin hermanas no dice nada; sin nada en común, dice qué trae: hay que saber cuál llegó', () => {
    expect(pistaDeLaOrden(o('1302', 'a', 'b', 'c'), [], null)).toBeNull();
    expect(pistaDeLaOrden(o('1302', 'a', 'b', 'c'), [o('1', 'z')], null)).toBe('Sólo ésta trae A, B y 1 más');
    expect(pistaDeLaOrden(o('900'), [o('1', 'z')], null)).toBeNull();
  });
  it('Ferrero 0001254: 3 de los 4 ya entraron con otra; con menos de la mitad no se dice', () => {
    expect(pistaDeLaOrden(o('1254', 'a', 'b', 'c', 'd'), [], { oc: '0001277', productos: 3 })).toBe('3 de los 4 entraron después con la OC 0001277');
    expect(pistaDeLaOrden(o('1254', 'a', 'b', 'c', 'd'), [], { oc: '0001277', productos: 1 })).toBeNull();
  });
});

it('[PQ.112.23] el nombre corto de quien sigue', () => {
  expect(nombreCorto('JUAN CARLOS PEREZ GOMEZ')).toBe('Juan Carlos P.');
  expect(nombreCorto('Rosa Díaz')).toBe('Rosa D.');
  expect(nombreCorto('Ana María Ruiz')).toBe('Ana M.');
  expect(nombreCorto('Recepción')).toBe('Recepción');
  expect(nombreCorto('  ')).toBeNull();
});
