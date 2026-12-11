/**
 * `[ICR.R1.1]` La unidad que escribe una persona, llevada al rótulo de Kepler.
 *
 * Los casos son los MEDIDOS en prod el 2026-12-10 (bitácora del conteo, folios 16, 23 y 27) contra el
 * vocabulario de la escalera de Kepler de ese día. El testigo es la escalera, no este archivo.
 */
import { esGramajeDeKepler, rotuloDeKepler, SINONIMOS_DE_UNIDAD } from './quantity-unit.contract';

/** Los 12 rótulos que la escalera de Kepler usaba en prod el 2026-12-10. */
const KEPLER = new Set(['PAQ', 'CJA', 'PZA', 'KG', 'BTO', '500', '250', 'SER', 'CUB', '400', '2KG', 'IND']);

describe('[ICR.R1.1] rotuloDeKepler — lo que tecleó una persona, en el rótulo de Kepler', () => {
  it.each([
    ['CAJA', 'CJA'], // 20 capturas, las 20 sin equivalencia aunque la escalera conocía la caja
    [' caja ', 'CJA'],
    ['KGS', 'KG'], // 12
    ['kilos', 'KG'],
    ['PAQUETE', 'PAQ'], // 3
    ['Pz', 'PZA'],
    ['cja', 'CJA'], // un rótulo de Kepler se queda como está, en mayúsculas
    ['500', '500'], // el gramaje es un rótulo de Kepler: no se toca
  ])('%j → %s', (escrita, kepler) => {
    expect(rotuloDeKepler(escrita)).toBe(kepler);
  });

  it('vacío o nulo → null, nunca «pieza»', () => {
    expect(rotuloDeKepler('')).toBeNull();
    expect(rotuloDeKepler('   ')).toBeNull();
    expect(rotuloDeKepler(null)).toBeNull();
  });

  it('⛔ BOLSA y BLT NO se traducen: nada prueba qué rótulo de Kepler son', () => {
    expect(rotuloDeKepler('BOLSA')).toBe('BOLSA');
    expect(rotuloDeKepler('BLT')).toBe('BLT');
  });

  it('⛔ ningún sinónimo es a su vez un rótulo de Kepler, y todos llevan a uno', () => {
    for (const [escrita, kepler] of Object.entries(SINONIMOS_DE_UNIDAD)) {
      expect(KEPLER.has(escrita), `${escrita} es un rótulo de Kepler: traducirlo cambiaría la unidad`).toBe(false);
      expect(KEPLER.has(kepler), `${escrita} → ${kepler}, que no es un rótulo de Kepler`).toBe(true);
    }
  });
});

describe('[ICR.R1.1] esGramajeDeKepler — un gramaje es rótulo de Kepler pero no una unidad que se elija', () => {
  it.each([['500', true], ['250', true], ['2KG', true], ['KG', false], ['kgs', false], ['CJA', false], ['', false]])('%j → %s', (u, es) => {
    expect(esGramajeDeKepler(u)).toBe(es);
  });
});

describe('[ICR.R1.1] la unidad pedida se encuentra entre las del producto por su rótulo', () => {
  // La misma comparación que `submitCount`: los dos lados pasan por `rotuloDeKepler`.
  const encuentra = (pedida: string, delProducto: string[]) => delProducto.find((o) => rotuloDeKepler(o) === rotuloDeKepler(pedida)) ?? null;

  it('CAJA encuentra la CJA del producto; KGS encuentra su KG', () => {
    expect(encuentra('CAJA', ['PZA', 'CJA'])).toBe('CJA');
    expect(encuentra('kgs', ['KG'])).toBe('KG');
  });

  it('una unidad que el producto no trae no encuentra nada (queda sin equivalencia, no se adivina)', () => {
    expect(encuentra('BOLSA', ['PZA', 'CJA'])).toBeNull();
    expect(encuentra('PAQ', ['PZA', 'CJA'])).toBeNull();
  });

  it('PRUEBA NEGATIVA — sin el sinónimo, CAJA vuelve a no encontrar la caja', () => {
    const comoAntes = (pedida: string, delProducto: string[]) => delProducto.find((o) => o.toUpperCase() === pedida.trim().toUpperCase()) ?? null;
    expect(comoAntes('CAJA', ['PZA', 'CJA']), 'la comparación vieja sí la encontraba: el candado no probaría nada').toBeNull();
    expect(encuentra('CAJA', ['PZA', 'CJA'])).toBe('CJA');
  });
});
