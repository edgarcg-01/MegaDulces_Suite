/**
 * ⭐⭐ `[ICR.Z1.23]` Las unidades del conteo salen de la FICHA de Kepler de la sucursal del folio.
 *
 * Casos reales del folio de prueba INV-2026-00020 (Yurécuaro, sucursal 04), medidos en prod el 2-dic:
 * el contador ofrecía «PZA» (código primario / `public.products.unit_sale`) donde Kepler dice KG con
 * bulto de 20 o PAQ con caja de 20.
 */
import { fichaDeLaSucursal, unidadesDeLaFicha, unidadesDelProducto } from './catalogo-del-telefono';

type Fila = Parameters<typeof unidadesDelProducto>[3][number];
const fila = (sucursal: string, u1: string | null, u2: string | null, f2: number | null, u3: string | null, f3: number | null, c2: number | null = f2, c3: number | null = f3): Fila => ({
  sucursal, u1_label: u1, u2_label: u2, u3_label: u3, f2_cap: f2, f3_cap: f3, f2_costo: c2, f3_costo: c3,
});

// 83769 PASTA B. MINI CUADRO GUSTINOS /20KG — ficha 04: KG · BTO ×20.
const pasta = [fila('04', 'KG', 'BTO', 20, null, 0), fila('01', 'KG', 'BTO', 20, null, 0)];
// 88180 GOMITA FRUTI LUPIX — ficha 04: PAQ · PAQ ×1 · CJA ×20 (la unidad dos REPITE la base).
const gomita = [fila('04', 'PAQ', 'PAQ', 1, 'CJA', 20)];
// El catálogo decía PZA (venta) y CJA (compra): lo que el contador ofrecía antes.
const catalogo = { unit_sale: 'PZA', unit_purchase: 'CJA' };

describe('[ICR.Z1.23] unidades desde la ficha de Kepler de la sucursal', () => {
  it('la base de la ficha es la nativa; los peldaños, en orden y sin repetir la base', () => {
    expect(unidadesDeLaFicha(gomita[0])).toEqual([{ unit: 'PAQ', nativa: true }, { unit: 'CJA', nativa: false }]);
    expect(unidadesDeLaFicha(pasta[0])).toEqual([{ unit: 'KG', nativa: true }, { unit: 'BTO', nativa: false }]);
  });

  it('con ficha en la sucursal, el catálogo NO aporta unidades: pasta = KG (nativa) y BTO ×20; nada de PZA', () => {
    const r = unidadesDelProducto([{ unit: 'PZA', is_primary: true }], catalogo, [], pasta, '04');
    expect(r.unit_default).toBe('KG');
    expect(r.units_available).toEqual([
      { unit: 'KG', factor: 1, factor_origen: 'nativa', es_nativa: true },
      { unit: 'BTO', factor: 20, factor_origen: 'erp_resuelto', es_nativa: false },
    ]);
    expect(r.units_available.map((u) => u.unit)).not.toContain('PZA');
  });

  it('gomita: PAQ nativa y CJA de 20 (antes salía PZA)', () => {
    const r = unidadesDelProducto([], catalogo, [], gomita, '04');
    expect(r.unit_default).toBe('PAQ');
    expect(r.units_available.find((u) => u.unit === 'CJA')?.factor).toBe(20);
  });

  it('un peldaño sin testigo de costo NO se inventa: factor null (sin equivalencia), no 1', () => {
    const sinCosto = [fila('04', 'PAQ', 'CJA', 48, null, 0, null, null)];
    const r = unidadesDelProducto([], null, [], sinCosto, '04');
    expect(r.units_available.find((u) => u.unit === 'CJA')).toEqual({ unit: 'CJA', factor: null, factor_origen: null, es_nativa: false });
  });

  it('la presentación verificada en el conteo manda sobre la escalera', () => {
    const r = unidadesDelProducto([], null, [{ unit: 'CJA', factor: 24, origin: 'verificado_en_conteo', status: 'vigente' }], gomita, '04');
    expect(r.units_available.find((u) => u.unit === 'CJA')).toEqual({ unit: 'CJA', factor: 24, factor_origen: 'verificado_en_conteo', es_nativa: false });
  });

  it('⛔ NEGATIVA: sin ficha en ESA sucursal se cae a lo de antes (códigos y catálogo), declarado', () => {
    expect(fichaDeLaSucursal(pasta, '07')).toBeUndefined();
    const r = unidadesDelProducto([], catalogo, [], pasta, '07');
    expect(r.unit_default).toBe('PZA');
    // Sin sucursal (llamador viejo) también: la regla nueva sólo corre si se sabe de qué sucursal es.
    expect(unidadesDelProducto([], catalogo, [], pasta).unit_default).toBe('PZA');
  });

  it('⛔ NEGATIVA: una fila de la sucursal sin unidad base no cuenta como ficha', () => {
    expect(fichaDeLaSucursal([fila('04', null, 'CJA', 12, null, 0)], '04')).toBeUndefined();
    expect(unidadesDeLaFicha(null)).toBeNull();
  });
});
