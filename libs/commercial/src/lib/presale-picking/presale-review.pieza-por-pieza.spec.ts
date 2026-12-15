import { elegirLugar, lugarDelPedido, modoDeConteo, type PresaleStagingSpot } from '@megadulces/contracts';
import { RevisionInvalida, armarRenglonesRevision, planearRevision, type RenglonVivo } from './presale-review.engine';

/**
 * `[MCP.54]` Lo corto se cuenta pieza por pieza y el pedido revisado tiene su lugar. Sin base: las reglas puras que
 * comparten el servidor y la pantalla (`modoDeConteo`, `lugarDelPedido`, `elegirLugar`) y lo que exige `planearRevision`.
 * Pedido de Dirección (2026-12-14): «si dice 3 paquetes de mazapán, tienen que escanear esos 3; más de 10, o cajas o
 * bultos, una pasada y que confirmen la cantidad».
 */

describe('modoDeConteo', () => {
  it('3 paquetes con umbral 10 → pieza por pieza', () => {
    expect(modoDeConteo({ unit: 'PAQ', ordered: 3 }, 10)).toBe('pieza_por_pieza');
  });
  it('justo 10 piezas → pieza por pieza; 11 → una pasada', () => {
    expect(modoDeConteo({ unit: 'PZA', ordered: 10 }, 10)).toBe('pieza_por_pieza');
    expect(modoDeConteo({ unit: 'PZA', ordered: 11 }, 10)).toBe('una_pasada');
  });
  it('caja, bulto o cubeta → una pasada aunque sea 1', () => {
    for (const unit of ['CJA', 'BTO', 'cub ']) expect(modoDeConteo({ unit, ordered: 1 }, 10)).toBe('una_pasada');
  });
  it('lo que se pesa → una pasada', () => {
    expect(modoDeConteo({ unit: 'KG', ordered: 2 }, 10)).toBe('una_pasada');
  });
  it('sin umbral definido (Dirección no contestó) → una pasada, como antes', () => {
    expect(modoDeConteo({ unit: 'PAQ', ordered: 3 }, null)).toBe('una_pasada');
    expect(modoDeConteo({ unit: 'PAQ', ordered: 3 }, 0)).toBe('una_pasada');
    expect(modoDeConteo({ unit: 'PAQ', ordered: 3 }, Number.NaN)).toBe('una_pasada');
  });
});

describe('lugarDelPedido y elegirLugar', () => {
  it('con una sola caja, todo el pedido va al piso (no se parte)', () => {
    expect(lugarDelPedido(['PAQ', 'PZA', 'CJA'])).toBe('piso');
  });
  it('todo en bolsa → repisa', () => {
    expect(lugarDelPedido(['PAQ', 'PZA'])).toBe('repisa');
  });
  const spots: PresaleStagingSpot[] = [
    { id: '1', code: 'E01', nivel: 1, pedidos: 2 },
    { id: '2', code: 'E02', nivel: 1, pedidos: 0 },
    { id: '3', code: 'E05', nivel: 3, pedidos: 0 },
    { id: '4', code: 'E04', nivel: 2, pedidos: 0 },
    { id: '5', code: 'E03', nivel: 2, pedidos: 1 },
  ];
  it('piso: la del N1 con menos pedidos', () => {
    expect(elegirLugar('piso', spots)?.code).toBe('E02');
  });
  it('repisa: a empate de pedidos, el nivel más bajo', () => {
    expect(elegirLugar('repisa', spots)?.code).toBe('E04');
  });
  it('sin posiciones de ese nivel → null (se dice, no se inventa)', () => {
    expect(elegirLugar('repisa', spots.filter((s) => s.nivel === 1))).toBeNull();
    expect(elegirLugar('piso', [])).toBeNull();
  });
});

describe('planearRevision · pieza por pieza', () => {
  // 3 paquetes de mazapán (corto) y 2 cajas de paleta (una pasada).
  const VIVOS: RenglonVivo[] = [
    { line_id: 'm', product_id: 'p-m', product_name: 'MAZAPAN', quantity: 60, qty_unit: 'PAQ', qty_factor: 20 },
    { line_id: 'c', product_id: 'p-c', product_name: 'PALETA', quantity: 48, qty_unit: 'CJA', qty_factor: 24 },
  ];
  const R = armarRenglonesRevision(VIVOS, null);
  const conUmbral = { umbral: 10, escaneables: new Set(['m', 'c']) };
  const caja = { key: 'c', final: 2, counted: 2, identified_by: 'codigo' };

  it('3 paquetes escaneados 3 veces → pasa y guarda modo y escaneos', () => {
    const plan = planearRevision(R, [{ key: 'm', final: 3, counted: 3, identified_by: 'codigo', scans: 3 }, caja], conUmbral);
    expect(plan.lines.find((l) => l.key === 'm')).toMatchObject({ count_mode: 'pieza_por_pieza', scans: 3, counted: 3 });
    expect(plan.lines.find((l) => l.key === 'c')).toMatchObject({ count_mode: 'una_pasada' });
    expect(plan.lines.find((l) => l.key === 'c')?.scans).toBeUndefined();
  });
  it('3 contados con 2 escaneos → no se revisa', () => {
    expect(() => planearRevision(R, [{ key: 'm', final: 3, counted: 3, identified_by: 'codigo', scans: 2 }, caja], conUmbral))
      .toThrow(/se escanearon 2/);
  });
  it('sin decir cuántos escaneos → no se revisa', () => {
    expect(() => planearRevision(R, [{ key: 'm', final: 3, counted: 3, identified_by: 'codigo' }, caja], conUmbral))
      .toThrow(RevisionInvalida);
  });
  it('tecleado por SKU o búsqueda, teniendo código → no se revisa', () => {
    for (const por of ['sku', 'busqueda']) {
      expect(() => planearRevision(R, [{ key: 'm', final: 3, counted: 3, identified_by: por, scans: 3 }, caja], conUmbral))
        .toThrow(/pieza por pieza/);
    }
  });
  it('un producto sin código en Kepler se teclea (no se le pide lo imposible)', () => {
    const plan = planearRevision(R, [{ key: 'm', final: 3, counted: 3, identified_by: 'sku' }, caja], { umbral: 10, escaneables: new Set(['c']) });
    expect(plan.lines.find((l) => l.key === 'm')).toMatchObject({ count_mode: 'pieza_por_pieza', counted: 3 });
  });
  it('sin códigos leídos (escaneables = null) no se exige lo que no se puede comprobar', () => {
    const plan = planearRevision(R, [{ key: 'm', final: 3, counted: 3, identified_by: 'sku' }, caja], { umbral: 10, escaneables: null });
    expect(plan.lines.find((l) => l.key === 'm')?.scans).toBeUndefined();
  });
  it('sin umbral (Dirección no contestó) → una pasada, como antes', () => {
    const plan = planearRevision(R, [{ key: 'm', final: 3, counted: 3, identified_by: 'sku' }, caja]);
    expect(plan.lines.find((l) => l.key === 'm')).toMatchObject({ count_mode: 'una_pasada' });
  });
  it('lo que no vino (0) no pide escaneos', () => {
    const plan = planearRevision(R, [{ key: 'm', final: 0, counted: 0, identified_by: 'no_vino' }, caja], conUmbral);
    expect(plan.lines.find((l) => l.key === 'm')).toMatchObject({ counted: 0, count_mode: 'pieza_por_pieza' });
  });
  it('las cajas siguen de una pasada: 2 cajas tecleadas sin escaneos pasan', () => {
    expect(() => planearRevision(R, [{ key: 'm', final: 3, counted: 3, identified_by: 'codigo', scans: 3 }, caja], conUmbral)).not.toThrow();
  });
});
