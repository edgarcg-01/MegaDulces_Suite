// Sin `import ... from 'vitest'`: la config usa `globals: true` (con el import el spec no carga: compuerta spec-vivo).
import { armarCeldas, calcularEnCurso, corteDeVenta, factorDeImpuestos, finDeLaCola, unidadDeVenta, type AlmacenDeLaRed, type FilaVenta } from './en-curso';

/**
 * `[PQ.97]` C1 — El armado de «En curso». Valores esperados sacados a mano en cada caso; números inventados.
 * El testigo con datos reales (la corrida del 20-dic) vive fuera del repo, porque el repo es público.
 */

const venta = (almacen: string, sku: string, x: Partial<FilaVenta> = {}): FilaVenta => ({
  almacen, sku, fuente: 'kepler_ods', u14: 0, m14: 0, uTemporada: 0, mTemporada: 0,
  m14Anterior: 0, mRestoAnterior: 0, mColaAnterior: 0, mTemporadaAnterior: 0, ...x,
});
const red: AlmacenDeLaRed[] = [
  { codigo: '00', sumaA: '00', esCedis: true },
  { codigo: '01', sumaA: '01', esCedis: false },
  { codigo: '02', sumaA: '02', esCedis: false },
  { codigo: 'RUTA-9', sumaA: '01', esCedis: false },
  { codigo: 'INV-1', sumaA: 'INV-1', esCedis: false },
];

describe('factorDeImpuestos', () => {
  it('por producto, y el de todos juntos para el que no tiene', () => {
    // a: (100 + 16) / 100 = 1.16 · b: (50 + 4) / 50 = 1.08 · general: (150 + 20) / 150.
    const t = factorDeImpuestos([{ sku: 'a', importe: 100, impuestos: 16 }, { sku: 'b', importe: 50, impuestos: 4 }, { sku: 'c', importe: 0, impuestos: 0 }]);
    expect(t.porSku.get('a')).toBeCloseTo(1.16, 12);
    expect(t.porSku.get('b')).toBeCloseTo(1.08, 12);
    expect(t.porSku.has('c')).toBe(false);
    expect(t.general).toBeCloseTo(170 / 150, 12);
  });

  it('sin venta de Wincaja el factor es 1', () => {
    expect(factorDeImpuestos([]).general).toBe(1);
  });
});

describe('corteDeVenta', () => {
  it('el último día completo de la sucursal más atrasada', () => {
    // 01 ya vendió hoy (21) → su 20 está completo; 02 vendió hasta el 20 → sólo su 19 es seguro. Corte 19, lo fija 02.
    expect(corteDeVenta('2026-12-21', [{ almacen: '01', ultimo: '2026-12-21' }, { almacen: '02', ultimo: '2026-12-20' }]))
      .toEqual({ corte: '2026-12-19', quienDetiene: '02' });
  });

  it('lo que no es sucursal no detiene el corte, ni una fecha futura', () => {
    expect(corteDeVenta('2026-12-21', [
      { almacen: '01', ultimo: '2026-12-21' }, { almacen: 'INV-1', ultimo: '2026-11-01' }, { almacen: '02', ultimo: '2026-12-25' },
    ])).toEqual({ corte: '2026-12-20', quienDetiene: '01' });
  });

  it('el CEDIS no detiene el corte', () => {
    expect(corteDeVenta('2026-12-21', [{ almacen: '00', ultimo: '2026-12-15' }, { almacen: '01', ultimo: '2026-12-21' }], new Set(['00'])))
      .toEqual({ corte: '2026-12-20', quienDetiene: '01' });
  });

  it('sin sucursales con venta no hay corte', () => {
    expect(corteDeVenta('2026-12-21', [])).toBeNull();
  });
});

describe('finDeLaCola (D14 sin decidir: el plazo de v_product_season_status)', () => {
  it('59 días después de que empieza el remate, o del día siguiente al cierre', () => {
    // 25-dic + 59 = 22-feb. Sin remate: cierre 24-dic → 25-dic + 59 = 22-feb.
    expect(finDeLaCola({ sale_to: '2026-12-24', clearance_from: '2026-12-25' })).toBe('2027-02-22');
    expect(finDeLaCola({ sale_to: '2026-12-24', clearance_from: null })).toBe('2027-02-22');
    expect(finDeLaCola({ sale_to: '2027-02-14', clearance_from: '2027-02-16' })).toBe('2027-04-16');
  });
});

describe('armarCeldas', () => {
  it('la ruta suma a su madre; lo que no es sucursal no entra', () => {
    const a = armarCeldas(red, new Set(['x']),
      [venta('01', 'x', { u14: 3, m14: 30 }), venta('RUTA-9', 'x', { u14: 2, m14: 20 }), venta('INV-1', 'x', { u14: 99, m14: 990 })],
      [], [{ almacen: 'RUTA-9', sku: 'x', existencia: 4, costo: 5 }], [{ almacen: 'RUTA-9', sku: 'x', unidades: 1, costo: 5 }]);
    const c = a.celdas.get('x') ?? [];
    expect(c.map((z) => z.almacen)).toEqual(['01']);
    expect([c[0].ventaU14, c[0].ventaM14, c[0].existencia, c[0].enCamino]).toEqual([5, 50, 4, 1]);
  });

  it('la existencia negativa de un almacén no se come la de otro', () => {
    // La ruta debe 3, la madre tiene 5: la sucursal tiene 5, no 2.
    const a = armarCeldas(red, new Set(), [], [], [
      { almacen: '01', sku: 'x', existencia: 5, costo: 2 }, { almacen: 'RUTA-9', sku: 'x', existencia: -3, costo: 2 },
    ], []);
    expect(a.celdas.get('x')?.[0].existencia).toBe(5);
  });

  it('sin renglón de existencia la celda dice null, no cero', () => {
    const a = armarCeldas(red, new Set(), [venta('02', 'x', { u14: 1, m14: 10 })], [], [], []);
    expect(a.celdas.get('x')?.[0].existencia).toBeNull();
  });

  it('Wincaja se lleva a la base con impuestos: el factor del producto, o el general', () => {
    // y no vendió en Wincaja con importe: usa el general. z está sólo para que el general difiera del de x.
    // Factores: x (100 + 16) / 100 = 1.16 · z (100 + 0) / 100 = 1 · general (200 + 16) / 200 = 1.08.
    const a = armarCeldas(red, new Set(['x', 'y']), [
      venta('01', 'x', { fuente: 'wincaja', m14: 10, m14Anterior: 100 }),
      venta('01', 'y', { fuente: 'wincaja', m14: 10, m14Anterior: 100 }),
      venta('02', 'x', { m14: 10, m14Anterior: 100 }),
    ], [{ sku: 'x', importe: 100, impuestos: 16 }, { sku: 'z', importe: 100, impuestos: 0 }], [], []);
    expect(a.celdas.get('x')?.find((c) => c.almacen === '01')?.ventaM14).toBeCloseTo(11.6, 9);
    expect(a.celdas.get('y')?.[0].ventaM14).toBeCloseTo(10.8, 9);
    expect(a.celdas.get('x')?.find((c) => c.almacen === '02')?.ventaM14).toBe(10);
    // Año anterior de 01: 100 · 1.16 + 100 · 1.08 = 224.
    expect(a.ventasAnteriores.find((v) => v.almacen === '01')?.u14).toBeCloseTo(224, 9);
  });

  it('el CEDIS lo dice la red, no el código', () => {
    const a = armarCeldas(red, new Set(), [], [], [{ almacen: '00', sku: 'x', existencia: 1, costo: 1 }, { almacen: '01', sku: 'x', existencia: 1, costo: 1 }], []);
    expect(a.celdas.get('x')?.map((c) => [c.almacen, c.tipo])).toEqual([['00', 'cedis'], ['01', 'tienda']]);
  });

  it('los factores y las mismas sucursales salen sólo de los confirmados', () => {
    const a = armarCeldas(red, new Set(['x']), [
      venta('01', 'x', { mTemporada: 10, mTemporadaAnterior: 8, m14Anterior: 4 }),
      venta('02', 'p', { mTemporada: 10, mTemporadaAnterior: 8, m14Anterior: 4 }),
    ], [], [], []);
    expect(a.dosAnios).toEqual([{ almacen: '01', este: 10, anterior: 8 }]);
    expect(a.ventasAnteriores).toEqual([{ almacen: '01', u14: 4, resto: 0, cola: 0 }]);
  });
});

describe('calcularEnCurso', () => {
  const este = { sale_from: '2026-10-20', sale_to: '2026-12-24', colaHasta: '2027-02-02' };
  const anterior = { sale_from: '2025-10-20', sale_to: '2025-12-24', colaHasta: '2026-02-02' };
  // 01 vendió los dos años: 14 días 100, resto 50, cola 25 → F_resto 0.5, F_cola 0.25. 02 es nueva: no entra al factor.
  const ventas = [
    venta('01', 'x', { u14: 10, m14: 100, mTemporada: 300, mTemporadaAnterior: 200, m14Anterior: 100, mRestoAnterior: 50, mColaAnterior: 25 }),
    venta('02', 'x', { u14: 10, m14: 100, mTemporada: 300, m14Anterior: 0, mRestoAnterior: 999, mColaAnterior: 999 }),
    venta('01', 'y', { u14: 4, m14: 40, mTemporada: 40 }),
  ];
  const existencias = [
    { almacen: '01', sku: 'x', existencia: 30, costo: 2 }, { almacen: '02', sku: 'x', existencia: 0, costo: 2 },
    { almacen: '01', sku: 'y', existencia: 10, costo: 3 }, { almacen: '01', sku: 'p', existencia: 7, costo: 4 },
  ];
  const armadas = armarCeldas(red, new Set(['x', 'y']), ventas, [], existencias, []);
  const base = { seasonDateId: 'aqui', este, anterior, corte: '2026-12-20', hoy: '2026-12-21', confirmados: ['x', 'y'], porDecidir: ['p', 'x'], armadas };

  it('factores sólo de las mismas sucursales, y un producto en dos temporadas no suma aquí (D12)', () => {
    const r = calcularEnCurso({ ...base, asignaciones: [
      { sku: 'x', season_date_id: 'aqui', state: 'en_venta', cierra: '2026-12-24' },
      { sku: 'y', season_date_id: 'aqui', state: 'por_iniciar', cierra: '2026-12-24' },
      { sku: 'y', season_date_id: 'otra', state: 'en_venta', cierra: '2027-02-14' },
    ] });
    expect(r?.mismas).toEqual(['01']);
    expect(r?.factores).toEqual({ resto: 0.5, cola: 0.25 });
    // x: demanda 20 · 0.5 = 10; oferta 30 → sobra 20 a $2 = 40. y cuenta en «otra»: no suma.
    expect(r?.productos.find((p) => p.luz.sku === 'y')?.seCuentaEn).toBe('otra');
    expect(r?.totales.sobraDinero).toBe(40);
    expect(r?.totales.confirmados).toBe(1);
  });

  it('un confirmado que también viene como propuesto cuenta una vez, como confirmado', () => {
    const r = calcularEnCurso({ ...base, asignaciones: [] });
    expect(r?.productos.filter((p) => p.luz.sku === 'x').map((p) => p.luz.grupo)).toEqual(['confirmado']);
    expect([r?.totales.porDecidir, r?.totales.porDecidirExistenciaDinero]).toEqual([1, 28]);
  });

  it('sin fechas del año anterior: no medido, nunca cero', () => {
    const r = calcularEnCurso({ ...base, anterior: null, asignaciones: [] });
    expect(r?.conAnterior).toBe(false);
    expect(r?.factores).toEqual({ resto: null, cola: null });
    expect(r?.productos.every((p) => p.luz.motivo === 'sin_factor')).toBe(true);
    expect(r?.totales.noMedidos).toBe(2);
  });

  it('el producto que se vende por pieza y por kilo se declara', () => {
    const a = armarCeldas(red, new Set(['x', 'y']), [
      venta('01', 'x', { u14: 1, m14: 1, unidades: ['pieza'] }), venta('02', 'x', { u14: 1, m14: 1, unidades: ['kilo'] }),
      venta('01', 'y', { u14: 1, m14: 1, unidades: ['pieza'] }),
    ], [], [], []);
    const r = calcularEnCurso({ ...base, armadas: a, asignaciones: [] });
    expect(r?.productos.filter((p) => p.unidadMezclada).map((p) => p.luz.sku)).toEqual(['x']);
  });

  it('[PQ.97] C3: cada producto dice su unidad', () => {
    // Los valores reales de `unit_kind`: 'piece' y 'weight'. x se vendió en las dos (mezclada, sin unidad); y en kilo;
    // z en pieza.
    const a = armarCeldas(red, new Set(['x', 'y', 'z']), [
      venta('01', 'x', { u14: 1, m14: 1, unidades: ['piece'] }), venta('02', 'x', { u14: 1, m14: 1, unidades: ['weight'] }),
      venta('01', 'y', { u14: 1, m14: 1, unidades: ['weight'] }), venta('01', 'z', { u14: 1, m14: 1, unidades: ['piece'] }),
    ], [], [], []);
    const r = calcularEnCurso({ ...base, porDecidir: ['x', 'y', 'z'], armadas: a, asignaciones: [] });
    expect(r?.productos.filter((p) => p.unidadMezclada).map((p) => p.luz.sku)).toEqual(['x']);
    expect(Object.fromEntries((r?.productos ?? []).map((p) => [p.luz.sku, p.unidad]))).toMatchObject({ x: null, y: 'kilo', z: 'pieza' });
  });

  it('unidadDeVenta: pieza o kilo; sin venta con unidad, o con las dos, no se adivina', () => {
    expect([unidadDeVenta(['piece']), unidadDeVenta(['weight']), unidadDeVenta([]), unidadDeVenta(undefined),
      unidadDeVenta(['piece', 'weight']), unidadDeVenta(['caja'])]).toEqual(['pieza', 'kilo', null, null, null, null]);
  });

  it('pasada la cola, no hay «En curso»', () => {
    expect(calcularEnCurso({ ...base, corte: '2027-02-02', hoy: '2027-02-03', asignaciones: [] })).toBeNull();
  });

  it('D15: con el corte atrasado y hoy después del fin de la venta, ya no falta venta (F_resto 0, no 0.5)', () => {
    // Corte 20-dic (una sucursal atrasada), hoy 26-dic: lo que faltaba de la venta (21–24) ya salió de la existencia.
    const r = calcularEnCurso({ ...base, hoy: '2026-12-26', asignaciones: [] });
    expect(r?.ventanas.restoAnterior).toBeNull();
    expect(r?.factores).toEqual({ resto: 0, cola: 0.25 });
    // x: demanda 20 · 0 = 0; oferta 30 → sobra 30 a $2 = 60. Con la regla anterior (desde el 21) serían 20 → $40.
    expect(r?.productos.find((p) => p.luz.sku === 'x')?.luz.sobraDinero).toBe(60);
  });
});
