import { describe, expect, it } from 'vitest';
import type { PresaleReviewAddCandidate } from '@megadulces/contracts';
import { sumaAlAgregar } from './revision-caja';

/**
 * `[MCP.77]` D2 («sí» de Edgar de palabra, vía el dev, 2026-12-21): en «Sólo escáner», al agregar un producto cada lectura
 * suma con lo que trae su código. D2.1: se suma en piezas y queda en la unidad más grande que cuadre exacto. D2.2: un código
 * sin factor no suma. D2.3: un código de otro producto no se agrega.
 */
const PALETA: PresaleReviewAddCandidate = {
  product_id: 'p9', sku: '44340', product_name: 'PALETA PAYASO', stock_qty: 100, stock_state: 'con_existencia', match: 'busqueda',
  units: [{ unit: 'PZA', factor: 1, price: 4.5 }, { unit: 'CJA', factor: 24, price: 100 }],
  codes: [{ code: '7501000044340', factor: 1 }, { code: 'C44340', factor: 24 }, { code: '7501000099999', factor: null }],
};
const suma = (antes: number, q: string, c: PresaleReviewAddCandidate = PALETA) => sumaAlAgregar(c, antes, q);

describe('[MCP.77] D2 · cada lectura suma al agregar', () => {
  it('la pieza ×3 → 3 PZA', () => {
    let p = 0;
    for (let i = 0; i < 3; i++) { const r = suma(p, '7501000044340'); if (r.tipo !== 'suma') throw new Error(r.texto); p = r.piezas; }
    expect(suma(0, '7501000044340')).toMatchObject({ tipo: 'suma', piezas: 1, unit: 'PZA', cantidad: 1 });
    expect(p).toBe(3);
  });

  it('⭐ la caja de 24 ×1 → 1 CJA, no 24 cajas ni 1 pieza', () => {
    expect(suma(0, 'C44340')).toMatchObject({ tipo: 'suma', piezas: 24, unit: 'CJA', factor: 24, cantidad: 1 });
  });

  it('D2.1 mezcla: 2 cajas + 5 piezas → 53 PZA; 2 cajas + 24 piezas → 3 CJA', () => {
    expect(suma(48, '7501000044340')).toMatchObject({ piezas: 49, unit: 'PZA', cantidad: 49 });
    expect(suma(52, '7501000044340')).toMatchObject({ piezas: 53, unit: 'PZA', cantidad: 53 });
    expect(suma(71, '7501000044340')).toMatchObject({ piezas: 72, unit: 'CJA', cantidad: 3 });
  });

  it('D2.1 sin precio por pieza: si no cuadra en ninguna presentación con precio, no suma y lo dice', () => {
    const soloCaja = { ...PALETA, units: [{ unit: 'CJA', factor: 24, price: 100 }] };
    expect(suma(0, 'C44340', soloCaja)).toMatchObject({ tipo: 'suma', unit: 'CJA', cantidad: 1 });
    const r = suma(24, '7501000044340', soloCaja);
    expect(r.tipo).toBe('no_suma');
  });

  it('D2.2 un código sin factor no suma: pide teclear', () => {
    const r = suma(0, '7501000099999');
    expect(r.tipo).toBe('no_suma');
    expect(r.tipo === 'no_suma' && r.texto).toMatch(/teclea/i);
  });

  it('el SKU o el código sin ceros identifican, pero no suman (como en la revisión)', () => {
    expect(suma(0, '44340').tipo).toBe('no_suma');
    expect(suma(0, '0007501000044340').tipo).toBe('no_suma');
  });

  it('D2.3 un código de otro producto no se agrega', () => {
    const r = suma(5, '7509999999999');
    expect(r.tipo).toBe('no_suma');
    expect(r.tipo === 'no_suma' && r.texto).toContain('no es de PALETA PAYASO');
  });

  it('sin los códigos de Kepler (no se pudieron leer), no suma: se teclea', () => {
    const { codes: _, ...sinCodigos } = PALETA;
    const r = suma(0, '7501000044340', sinCodigos);
    expect(r.tipo).toBe('no_suma');
    expect(r.tipo === 'no_suma' && r.texto).toMatch(/teclea/i);
  });
});
