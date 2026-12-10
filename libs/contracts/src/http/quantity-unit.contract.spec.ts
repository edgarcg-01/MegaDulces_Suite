/**
 * `[ICR.R1.1]` La unidad que escribe una persona, llevada al rótulo de Kepler, y la lista cerrada.
 *
 * Los casos son los MEDIDOS en prod el 2026-12-10 (bitácora del conteo, folios 16, 23 y 27) contra el
 * vocabulario de la escalera de Kepler de ese día. El testigo es la escalera, no este archivo.
 */
import { describe, expect, it } from 'vitest';
import { esGramajeDeKepler, rotuloDeKepler, SINONIMOS_DE_UNIDAD, unidadDeLaLista } from './quantity-unit.contract';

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

describe('[ICR.R1.1] unidadDeLaLista — la lista cerrada', () => {
  it('un rótulo de Kepler entra, revisado', () => {
    expect(unidadDeLaLista('CJA', KEPLER)).toEqual({ ok: true, unidad: 'CJA', revisada: true });
  });

  it('un sinónimo medido entra con el rótulo de Kepler', () => {
    expect(unidadDeLaLista('CAJA', KEPLER)).toEqual({ ok: true, unidad: 'CJA', revisada: true });
  });

  it('⛔ un rótulo que no es de Kepler ni del producto NO entra, y dice cuál fue', () => {
    expect(unidadDeLaLista('BOLSA', KEPLER)).toEqual({ ok: false, motivo: 'fuera_de_lista', escrita: 'BOLSA' });
    expect(unidadDeLaLista(' blt ', KEPLER)).toEqual({ ok: false, motivo: 'fuera_de_lista', escrita: 'blt' });
  });

  it('una unidad que declara el propio producto entra aunque no esté en el vocabulario', () => {
    expect(unidadDeLaLista('DSP', KEPLER, ['PZA', 'DSP'])).toEqual({ ok: true, unidad: 'DSP', revisada: true });
  });

  it('sin vocabulario (no medido) la unidad pasa SIN revisar, no se rechaza todo', () => {
    expect(unidadDeLaLista('BOLSA', null)).toEqual({ ok: true, unidad: 'BOLSA', revisada: false });
    expect(unidadDeLaLista('BOLSA', new Set())).toEqual({ ok: true, unidad: 'BOLSA', revisada: false });
  });

  it('vacía → motivo «vacia», no un rechazo de unidad', () => {
    expect(unidadDeLaLista('  ', KEPLER)).toEqual({ ok: false, motivo: 'vacia' });
  });

  it('PRUEBA NEGATIVA — sin el sinónimo, CAJA vuelve a quedar fuera de la lista', () => {
    const sinCaja = (u: string) => (u.trim().toUpperCase() === 'CAJA' ? 'CAJA' : rotuloDeKepler(u));
    expect(KEPLER.has(sinCaja('CAJA') as string), 'la mutación no aplicó: el candado no probaría nada').toBe(false);
    expect(KEPLER.has(rotuloDeKepler('CAJA') as string)).toBe(true);
  });
});
