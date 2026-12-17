import {
  admiteFraccion, baseLevantada, conCajaDelAlmacen, rechazoUnidadLevantada, unidadLevantadaDe, type UnidadLevantada,
} from './unidad-levantada.contract';

/**
 * `[PQ.197]` DT31 «en la unidad levantada es en la que se escribe» · DT32 «no puede escribir fracciones, sólo en
 * la medida kg» (Francisco, 2026-12-16; firmadas por Edgar). Los esperados salen de esas dos frases y de los
 * casos medidos en prod ese día, no del código.
 */
const u = (cantidad: number, unidad: string, factor: number): UnidadLevantada => ({ cantidad, unidad, factor });

describe('[PQ.197] DT32: qué cantidades se pueden levantar', () => {
  it.each([
    ['40 cajas', u(40, 'CJA', 24)],
    ['24 paquetes, aunque completen una caja', u(24, 'PAQ', 1)],
    ['1 bulto que trae 19.75 kilos: el bulto es entero', u(1, 'BTO', 19.75)],
    ['2.5 kilos', u(2.5, 'KG', 1)],
    ['0.07 kilos: dos decimales exactos pese a la coma flotante', u(0.07, 'kg', 1)],
    ['1.15 kilos', u(1.15, 'KGS', 1)],
  ])('%s vale', (_t, x) => expect(rechazoUnidadLevantada(x)).toBeNull());

  it.each([
    ['1.5 bultos', u(1.5, 'BTO', 20)],
    ['0.5 cajas', u(0.5, 'CJA', 24)],
    ['2.5 piezas', u(2.5, 'PZA', 1)],
    ['2.345 kilos: Kepler guarda dos decimales', u(2.345, 'KG', 1)],
  ])('⛔ %s no vale', (_t, x) => expect(rechazoUnidadLevantada(x)).toBe('fraccion'));

  it('sólo los kilos admiten decimales', () => {
    expect(['KG', ' kg ', 'KGS'].map(admiteFraccion)).toEqual([true, true, true]);
    expect(['CJA', 'PAQ', 'PZA', 'BTO', '500', '', null].map(admiteFraccion)).toEqual([false, false, false, false, false, false, false]);
  });
});

describe('[PQ.197] un renglón a medias dice qué le falta', () => {
  it.each([
    [null, 'sin_unidad'], [u(40, '', 24), 'sin_unidad'], [u(40, '  ', 24), 'sin_unidad'],
    [u(40, 'CJA', NaN), 'sin_factor'], [u(40, 'CJA', 0), 'sin_factor'],
    [u(NaN, 'CJA', 24), 'sin_cantidad'], [u(0, 'CJA', 24), 'sin_cantidad'], [u(-3, 'CJA', 24), 'sin_cantidad'], [u(Infinity, 'CJA', 24), 'sin_cantidad'],
  ])('⛔ %j → %s', (x, motivo) => expect(rechazoUnidadLevantada(x as UnidadLevantada | null)).toBe(motivo));

  it('leída de la base (texto), y `null` sólo si no trae NINGUNA de las tres', () => {
    expect(unidadLevantadaDe({ order_qty: '40.000', order_uom: ' cja ', order_uom_factor: '24.0000' })).toEqual(u(40, 'CJA', 24));
    expect(unidadLevantadaDe({ order_qty: null, order_uom: null, order_uom_factor: null })).toBeNull();
    expect(unidadLevantadaDe({})).toBeNull();
    expect(rechazoUnidadLevantada(unidadLevantadaDe({ order_qty: 40 }))).toBe('sin_unidad');
    expect(rechazoUnidadLevantada(unidadLevantadaDe({ order_qty: 40, order_uom: 'CJA' }))).toBe('sin_factor');
    expect(rechazoUnidadLevantada(unidadLevantadaDe({ order_uom: 'CJA', order_uom_factor: 24 }))).toBe('sin_cantidad');
  });
});

describe('[PQ.197] las dos cantidades del renglón dicen lo mismo, comparadas en CAJAS', () => {
  it('⭐ 32 piezas de una caja de 96 se guardan 0.333 y son 32, no 31.968', () => {
    const x = u(32, 'PZA', 1);
    expect(rechazoUnidadLevantada(x, { cajas: 0.333, piezasPorCaja: 96 })).toBeNull();
    expect(baseLevantada(x)).toBe(32);
  });
  it('40 cajas de 24 contra 40 cajas guardadas', () => {
    expect(rechazoUnidadLevantada(u(40, 'CJA', 24), { cajas: 40, piezasPorCaja: 24 })).toBeNull();
    expect(baseLevantada(u(40, 'CJA', 24))).toBe(960);
  });
  it('⛔ 40 paquetes contra 40 cajas guardadas no es lo mismo', () => {
    expect(rechazoUnidadLevantada(u(40, 'PAQ', 1), { cajas: 40, piezasPorCaja: 24 })).toBe('no_cuadra');
  });
  it('⛔ lo que guardado en tres decimales da cero no sale: 1 pieza de una caja de 3,000', () => {
    expect(rechazoUnidadLevantada(u(1, 'PZA', 1), { cajas: 1 / 3000, piezasPorCaja: 3000 })).toBe('no_cuadra');
  });
  it('sin factor del almacén no se afirma nada: eso lo dice quien lo lee', () => {
    expect(rechazoUnidadLevantada(u(40, 'CJA', 24), { cajas: 7, piezasPorCaja: null })).toBeNull();
  });
  it('el ruido de coma flotante no llega a la cantidad: 3 bultos de 19.75', () => {
    expect(baseLevantada(u(3, 'BTO', 19.75))).toBe(59.25);
    expect(baseLevantada(u(0.1, 'KG', 3))).toBe(0.3);
  });
});

describe('[PQ.197] levantado en cajas, la caja es la de la sucursal que pide', () => {
  it('la mesa rotula con la caja de 24 y la sucursal la tiene de 12: 40 cajas son de 12', () => {
    expect(conCajaDelAlmacen(u(40, 'CJA', 24), { cajas: 40, piezasPorCaja: 12 })).toEqual(u(40, 'CJA', 12));
  });
  it('⛔ si se levantó en paquetes NO se toca: lo tecleado manda, y el desacuerdo se ve', () => {
    const x = conCajaDelAlmacen(u(48, 'PAQ', 1), { cajas: 2, piezasPorCaja: 12 });
    expect(x).toEqual(u(48, 'PAQ', 1));
    expect(rechazoUnidadLevantada(x, { cajas: 2, piezasPorCaja: 12 })).toBe('no_cuadra');
  });
  it('⛔ si un lado dice que no tiene caja no se iguala: 5 cajas de 40 no son 5 sueltas', () => {
    for (const [x, ppc] of [[u(5, 'CJA', 40), 1], [u(5, 'PAQ', 1), 40]] as const) {
      const y = conCajaDelAlmacen(x, { cajas: 5, piezasPorCaja: ppc });
      expect(y).toEqual(x);
      expect(rechazoUnidadLevantada(y, { cajas: 5, piezasPorCaja: ppc })).toBe('no_cuadra');
    }
  });
  it('sin factor del almacén se queda como vino', () => {
    expect(conCajaDelAlmacen(u(40, 'CJA', 24), { cajas: 40, piezasPorCaja: null })).toEqual(u(40, 'CJA', 24));
  });
});
