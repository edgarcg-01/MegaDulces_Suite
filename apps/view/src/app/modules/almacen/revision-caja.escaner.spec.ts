import type { PresaleReviewLine } from '@megadulces/contracts';
import { aplicar, cuantoSumaLectura, cuerpoDeCierre, lecturaEscaner, progresoInicial, resuelto } from './revision-caja';

/**
 * `[MCP.77]` Modo escáner (el dev, 2026-12-20, con el «sí» de Edgar tras la maqueta): la cajera sólo escanea; cada lectura
 * SUMA lo que trae el código, convertido a la unidad del renglón. Lo que se cobra sigue siendo lo contado (MCP.42).
 */
const L = (key: string, extra: Partial<PresaleReviewLine> = {}): PresaleReviewLine => ({
  key, product_id: `p-${key}`, product_name: `Producto ${key}`, unit: 'CJA', factor: 24,
  ordered: 2, picked: 2, restorable: true, stock: null,
  codes: [{ code: `PZ${key}`, factor: 1 }, { code: `PQ${key}`, factor: 6 }, { code: `CJ${key}`, factor: 24 }],
  ...extra,
});

describe('cuántas unidades suma una lectura', () => {
  it('la caja de 24 sobre un renglón en cajas suma 1; una pieza suelta no suma', () => {
    const l = L('a');
    expect(cuantoSumaLectura(l, 24)).toEqual({ n: 1 });
    expect(cuantoSumaLectura(l, 1)).toMatchObject({ motivo: 'unidad_suelta' });
    expect(cuantoSumaLectura(l, 6)).toMatchObject({ motivo: 'unidad_suelta' });
  });

  it('sobre un renglón en piezas, el paquete de 6 suma 6 y la caja 24', () => {
    const l = L('a', { unit: 'PZA', factor: 1, ordered: 30, picked: 30 });
    expect(cuantoSumaLectura(l, 6)).toEqual({ n: 6 });
    expect(cuantoSumaLectura(l, 24)).toEqual({ n: 24 });
  });

  it('sin factor no adivina', () => {
    expect(cuantoSumaLectura(L('a'), null)).toMatchObject({ motivo: 'sin_factor' });
    expect(cuantoSumaLectura(L('a'), 0)).toMatchObject({ motivo: 'sin_factor' });
  });

  it('lo que va pieza por pieza sólo acepta el código de una unidad (MCP.54 no se rompe)', () => {
    const l = L('a', { unit: 'PZA', factor: 1, ordered: 3, picked: 3, count_mode: 'pieza_por_pieza' });
    expect(cuantoSumaLectura(l, 1)).toEqual({ n: 1 });
    expect(cuantoSumaLectura(l, 6)).toMatchObject({ motivo: 'pieza_por_pieza' });
  });
});

describe('qué hace una lectura en el pedido', () => {
  const a = L('a'), b = L('b', { unit: 'PZA', factor: 1, ordered: 10, picked: 10 });

  it('el código exacto suma; el SKU identifica pero no suma; lo ajeno no es', () => {
    expect(lecturaEscaner([a, b], 'CJa')).toMatchObject({ tipo: 'suma', n: 1, line: { key: 'a' } });
    expect(lecturaEscaner([a, b], 'PQb')).toMatchObject({ tipo: 'suma', n: 6, line: { key: 'b' } });
    expect(lecturaEscaner([a, b, { ...b, key: 'c', sku: 'SKUC', codes: [] }], 'SKUC')).toMatchObject({ tipo: 'no_suma', motivo: 'sin_factor' });
    expect(lecturaEscaner([a, b], '7501234567890')).toEqual({ tipo: 'no_es' });
    expect(lecturaEscaner([a, b], '  ')).toEqual({ tipo: 'vacio' });
  });

  it('un código en dos renglones no se adivina', () => {
    const otro = L('x', { codes: [{ code: 'CJa', factor: 24 }] });
    expect(lecturaEscaner([a, otro], 'CJa').tipo).toBe('varios');
  });
});

describe('escanear = contar', () => {
  const a = L('a');

  it('dos cajas: falta con una, completo con dos, sobra con tres', () => {
    let p = progresoInicial([a]);
    p = aplicar(p, a, { tipo: 'leido', n: 1 });
    expect(p.marcas['a']).toMatchObject({ estado: 'falta', contado: 1, por: 'codigo', escaneos: 1 });
    expect(resuelto(p.marcas['a'])).toBe(false);
    p = aplicar(p, a, { tipo: 'leido', n: 1 });
    expect(p.marcas['a']).toMatchObject({ estado: 'bien', contado: 2 });
    expect(resuelto(p.marcas['a'])).toBe(true);
    p = aplicar(p, a, { tipo: 'leido', n: 1 });
    expect(p.marcas['a']).toMatchObject({ estado: 'sobra', contado: 3, escaneos: 3 });
    expect(resuelto(p.marcas['a'])).toBe(false);
  });

  it('cada lectura es un paso de «Anterior»', () => {
    let p = progresoInicial([a]);
    p = aplicar(p, a, { tipo: 'leido', n: 1 });
    p = aplicar(p, a, { tipo: 'leido', n: 1 });
    expect(p.hist).toHaveLength(2);
  });

  it('una lectura inválida no cambia nada', () => {
    const p = progresoInicial([a]);
    expect(aplicar(p, a, { tipo: 'leido', n: 0 })).toBe(p);
    expect(aplicar(p, a, { tipo: 'leido', n: 1.5 })).toBe(p);
  });

  it('lo escaneado se cobra igual que lo tecleado: el cierre sale del conteo, identificado por código', () => {
    let p = progresoInicial([a]);
    p = aplicar(p, a, { tipo: 'leido', n: 1 });
    p = aplicar(p, a, { tipo: 'leido', n: 1 });
    expect(cuerpoDeCierre([a], p).lines[0]).toMatchObject({ key: 'a', final: 2, counted: 2, identified_by: 'codigo' });
  });

  it('con faltante, «el cliente acepta lo que hay» (no hay) cobra lo escaneado', () => {
    let p = progresoInicial([a]);
    p = aplicar(p, a, { tipo: 'leido', n: 1 });
    p = aplicar(p, a, { tipo: 'nohay' });
    expect(cuerpoDeCierre([a], p).lines[0]).toMatchObject({ final: 1, counted: 1 });
  });

  it('pieza por pieza: los escaneos son lo contado, como exige el servidor', () => {
    const l = L('a', { unit: 'PZA', factor: 1, ordered: 3, picked: 3, count_mode: 'pieza_por_pieza' });
    let p = progresoInicial([l]);
    for (let i = 0; i < 3; i++) p = aplicar(p, l, { tipo: 'leido', n: 1 });
    expect(cuerpoDeCierre([l], p).lines[0]).toMatchObject({ final: 3, counted: 3, scans: 3 });
  });
});
