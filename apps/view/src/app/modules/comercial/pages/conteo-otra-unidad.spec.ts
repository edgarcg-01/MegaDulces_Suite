/**
 * `[ICR.R1.1]` «Otra unidad» se elige de las unidades de la sucursal, no se teclea.
 */
import { describe, expect, it } from 'vitest';
import { otrasUnidades, unidadesDeLaSucursal } from './conteo-otra-unidad';

const u = (...unidades: string[]) => unidades.map((unit) => ({ unit }));

describe('[ICR.R1.1] unidadesDeLaSucursal', () => {
  it('junta las unidades del catálogo, la más usada primero', () => {
    const cat = [
      { product_id: 'a', units_available: u('PZA', 'CJA') },
      { product_id: 'b', units_available: u('PAQ', 'CJA') },
      { product_id: 'c', units_available: u('PAQ', 'CJA') },
      { product_id: 'd', units_available: u('KG') },
    ];
    expect(unidadesDeLaSucursal(cat)).toEqual(['CJA', 'PAQ', 'KG', 'PZA']);
  });

  it('⛔ un gramaje (500, 2KG) no es una unidad que se elija', () => {
    expect(unidadesDeLaSucursal([{ product_id: 'a', units_available: u('500', '2KG', 'KG') }])).toEqual(['KG']);
  });

  it('un rótulo viejo del catálogo sale con su rótulo de Kepler (CAJA → CJA), una sola vez', () => {
    expect(unidadesDeLaSucursal([{ product_id: 'a', units_available: u('CAJA', 'CJA') }])).toEqual(['CJA']);
  });

  it('un producto con varios códigos cuenta una vez', () => {
    const cat = [
      { product_id: 'a', units_available: u('CJA') },
      { product_id: 'a', units_available: u('CJA') },
      { product_id: 'b', units_available: u('PAQ') },
      { product_id: 'c', units_available: u('PAQ') },
    ];
    expect(unidadesDeLaSucursal(cat)).toEqual(['PAQ', 'CJA']);
  });

  it('sin catálogo, la lista sale vacía (la pantalla deja escribir)', () => {
    expect(unidadesDeLaSucursal([])).toEqual([]);
    expect(unidadesDeLaSucursal([{ product_id: 'a' }])).toEqual([]);
  });
});

describe('[ICR.R1.1] otrasUnidades', () => {
  it('quita las que el producto ya trae, aunque las escriba distinto', () => {
    expect(otrasUnidades(['CJA', 'PAQ', 'KG', 'PZA'], ['PZA', 'CAJA'])).toEqual(['PAQ', 'KG']);
  });

  it('PRUEBA NEGATIVA — sin quitar las del producto, la caja saldría dos veces', () => {
    const todas = ['CJA', 'PAQ'];
    expect(otrasUnidades(todas, ['CJA'])).not.toContain('CJA');
    expect(otrasUnidades(todas, [])).toContain('CJA');
  });
});
