import type { ChecadoEtiquetaP } from '@megadulces/contracts';
import { etiquetasCJ, etiquetasPEnPedido, unidadDeLectura } from './checado.service';

/**
 * `[GP.ST.14]` y `[GP.ST.15]` (2026-12-14, «sí» de Edgar; §12 del anexo de Telemarketing):
 * el checado cuenta TODOS los bultos del pedido y reconoce la caja por la unidad del pedido.
 */
const P = (numero: number): ChecadoEtiquetaP => ({
  id: `p${numero}`, numero, order_code: 'UD4001-0002781', destino: 'ABARROTES LUPITA', articulos: 12, productos: 3,
});

describe('[GP.ST.14] una sola cuenta de bultos: cerrados + cajas P', () => {
  it('⭐ 10 cajas y 2 cajas P: «1/12 … 10/12» y las P al final, «11/12» y «12/12»', () => {
    const cj = etiquetasCJ([{ sku: '06001', producto: 'SNICKERS', unidad: 'CJA', cajas: 10 }], 2);
    expect(cj.map((e) => `${e.n}/${e.total}`)).toEqual(['1/12', '2/12', '3/12', '4/12', '5/12', '6/12', '7/12', '8/12', '9/12', '10/12']);
    const p = etiquetasPEnPedido([P(2), P(1)], cj.length);
    expect(p.map((e) => [e.numero, `${e.n}/${e.total}`])).toEqual([[1, '11/12'], [2, '12/12']]);
  });

  it('prueba negativa: sin cajas P el total es el de siempre («1/10»)', () => {
    const cj = etiquetasCJ([{ sku: '06001', producto: 'SNICKERS', unidad: 'CJA', cajas: 10 }], 0);
    expect(cj[0]).toMatchObject({ n: 1, total: 10 });
    expect(etiquetasPEnPedido([], 10)).toEqual([]);
  });

  it('sólo paquetería: las cajas P son «1/2» y «2/2»', () => {
    expect(etiquetasCJ([], 2)).toEqual([]);
    expect(etiquetasPEnPedido([P(1), P(2)], 0).map((e) => `${e.n}/${e.total}`)).toEqual(['1/2', '2/2']);
  });

  it('no inventa bultos con números raros', () => {
    expect(etiquetasCJ([{ sku: 'x', producto: 'x', unidad: 'CJA', cajas: 1 }], -3)[0].total).toBe(1);
    expect(etiquetasPEnPedido([P(1)], -1)[0]).toMatchObject({ n: 1, total: 1 });
  });
});

describe('[GP.ST.15] la unidad del pedido decide si la lectura es una caja', () => {
  const pieza = { unidad: 'PZA', factor: 1 };
  const enCajas = { unidad_pedida: 'CJA', factor_pedida: 192 };

  it('⭐ pedido en cajas y se lee la pieza: cuenta 1 caja mientras falte una completa', () => {
    expect(unidadDeLectura(pieza, enCajas, 1, 384, false)).toEqual({ unidad: 'CJA', factor: 192, por_pedido: true });
  });

  it('⭐ con cantidad: 2 iguales cuentan 2 cajas si faltan 2', () => {
    expect(unidadDeLectura(pieza, enCajas, 2, 384, false)).toMatchObject({ unidad: 'CJA', factor: 192 });
  });

  it('prueba negativa: si ya no falta una caja completa, va suelta (a la caja P)', () => {
    expect(unidadDeLectura(pieza, enCajas, 1, 191, false)).toEqual({ unidad: 'PZA', factor: 1, por_pedido: false });
    expect(unidadDeLectura(pieza, enCajas, 3, 384, false)).toMatchObject({ unidad: 'PZA' });
  });

  it('prueba negativa: «Esta va suelta» manda aunque el pedido sea en cajas', () => {
    expect(unidadDeLectura(pieza, enCajas, 1, 384, true)).toMatchObject({ unidad: 'PZA', por_pedido: false });
  });

  it('prueba negativa: pedido en paquetes, bolsas o piezas, va suelto (D-T19 a: 384 PZA no se vuelven cajas)', () => {
    expect(unidadDeLectura(pieza, { unidad_pedida: 'PAQ', factor_pedida: 12 }, 1, 120, false)).toMatchObject({ unidad: 'PZA' });
    expect(unidadDeLectura(pieza, { unidad_pedida: 'BOL', factor_pedida: 20 }, 1, 40, false)).toMatchObject({ unidad: 'PZA' });
    expect(unidadDeLectura(pieza, { unidad_pedida: 'PZA', factor_pedida: 1 }, 1, 384, false)).toMatchObject({ unidad: 'PZA' });
  });

  it('lo leído ya cerrado (el código de la caja) cuenta como se leyó', () => {
    expect(unidadDeLectura({ unidad: 'CJA', factor: 192 }, enCajas, 1, 384, false)).toEqual({ unidad: 'CJA', factor: 192, por_pedido: false });
  });

  it('bulto y cubeta también son unidades cerradas del pedido', () => {
    expect(unidadDeLectura(pieza, { unidad_pedida: 'BTO', factor_pedida: 25 }, 1, 50, false)).toMatchObject({ unidad: 'BTO', factor: 25 });
    expect(unidadDeLectura(pieza, { unidad_pedida: 'cub', factor_pedida: 4 }, 1, 4, false)).toMatchObject({ unidad: 'cub', factor: 4 });
  });

  it('el paquete leído en un pedido en cajas también cuenta caja', () => {
    expect(unidadDeLectura({ unidad: 'PAQ', factor: 12 }, enCajas, 1, 192, false)).toMatchObject({ unidad: 'CJA', factor: 192 });
  });

  it('prueba negativa: sin factor de la caja pedida, o con uno que no es mayor que lo leído, no adivina', () => {
    expect(unidadDeLectura(pieza, { unidad_pedida: 'CJA', factor_pedida: null }, 1, 384, false)).toMatchObject({ unidad: 'PZA' });
    expect(unidadDeLectura({ unidad: 'PAQ', factor: 12 }, { unidad_pedida: 'CJA', factor_pedida: 12 }, 1, 384, false)).toMatchObject({ unidad: 'PAQ' });
  });
});
