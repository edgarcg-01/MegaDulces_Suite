import type { RenglonQueFalta } from '@megadulces/contracts';
import { cuantoFalta, loQueFalta, recibidoConElVale } from './lo-que-falta';

const ficha = (unidad_base: string, uxc: number | null) => ({ unidad_base, caja: uxc ? { uxc } : null }) as never;
const FICHAS = new Map<string, never>([['CHICLE', ficha('PZA', 24)], ['PAPAS', ficha('PAQ', 12)], ['GRENETINA', ficha('KG', 25)]]);
const NOMBRES = new Map([['CHICLE', { sku: 'chicle', nombre: 'CHICLE MENTA' }]]);
const van = (...x: Array<[string, number]>) => new Map(x);

describe('[PQ.112.23] Lo que falta para terminar una recepción', () => {
  it('⭐ un producto falta hasta que está completo, y se dice en cajas con lo que ya va', () => {
    const r = loQueFalta(new Map([['CHICLE', 240], ['PAPAS', 36]]), van(['CHICLE', 48], ['PAPAS', 36]), FICHAS, NOMBRES);
    expect(r).toEqual([{
      sku: 'chicle', nombre: 'CHICLE MENTA', unidad_base: 'PZA', van: 48, de: 240, por_caja: 24,
      van_en: { cajas: 2, sueltas: 0, kilos: null, base: 48 }, de_en: { cajas: 10, sueltas: 0, kilos: null, base: 240 },
    }]);
    expect(cuantoFalta(r)).toBe('8 cajas');
  });

  it('lo que llegó de más no falta', () => {
    expect(loQueFalta(new Map([['CHICLE', 24]]), van(['CHICLE', 48]), FICHAS, NOMBRES)).toEqual([]);
  });

  it('⛔ si no se sabe cuánto se pidió, falta sólo mientras no se escanee nada, y no se inventa una cantidad', () => {
    const esperado = new Map([['CHICLE', null]]);
    expect(loQueFalta(esperado, van(), FICHAS, NOMBRES)).toMatchObject([{ van: 0, de_en: null }]);
    expect(loQueFalta(esperado, van(['CHICLE', 1]), FICHAS, NOMBRES)).toEqual([]);
  });

  it('sin ficha se dice su clave y no se parte en cajas; en kilos, tampoco', () => {
    const r = loQueFalta(new Map([['NUEVO', 7], ['GRENETINA', 50]]), van(), FICHAS, NOMBRES);
    expect(r[0]).toMatchObject({ sku: 'NUEVO', nombre: null, unidad_base: null, van_en: null, de_en: null, por_caja: null });
    expect(r[1].por_caja).toBeNull();
  });

  it('⭐ «8 cajas» sólo si todo se cuenta en cajas completas; con una suelta, en productos', () => {
    const f = (de: [number, number], va: [number, number]) => ({ de_en: { cajas: de[0], sueltas: de[1] }, van_en: { cajas: va[0], sueltas: va[1] } }) as RenglonQueFalta;
    expect(cuantoFalta([f([10, 0], [9, 0])])).toBe('1 caja');
    expect(cuantoFalta([f([10, 0], [2, 0]), f([5, 3], [0, 0])])).toBe('2 productos');
    expect(cuantoFalta([{ de_en: null, van_en: null } as RenglonQueFalta])).toBe('1 producto');
  });

  it('⭐ «están aquí, sin etiqueta»: cada producto queda en lo escaneado o en lo del vale, lo que sea más', () => {
    const vale = (sku: string, cantidad: number) => ({ renglon: 1, sku, cantidad, unidad: 'PZA', almacen: '01' });
    const r = recibidoConElVale([{ sku: 'A', cantidad: 20 }, { sku: 'A', cantidad: 5 }, { sku: 'B', cantidad: 90 }], [vale('a', 40), vale('B', 60), vale('C', 10), vale('C', 2), vale('D', 0)]);
    expect(r).toEqual([{ sku: 'A', cantidad: 40 }, { sku: 'B', cantidad: 90 }, { sku: 'C', cantidad: 12 }]);
  });
});
