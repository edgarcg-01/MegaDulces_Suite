import { describe, expect, it } from 'vitest';
import type { CapturaPropia } from './conteo-anaquel';
import { historialDelAnaquel, rotuloDelGrupo, tituloDelHistorial } from './conteo-historial';

/**
 * ⛔⛔ `[EA.1.7]` «Lo anotado en este anaquel» perdía lo contado y no decía de qué nivel era (Edgar, 2026-12-07).
 * Cada caso lleva su CONTROL: el algoritmo de antes (tope de 15 del folio, filtro, últimos 5, sin nivel)
 * corrido sobre los mismos datos, para que se vea que la prueba distingue.
 */

let reloj = 0;
const cap = (x: Partial<CapturaPropia>): CapturaPropia =>
  ({ scan_uuid: 's' + ++reloj, count_id: 'f', product_id: 'p1', barcode: null, sku: null, nombre: null, aisle_id: 'TC06', capture_pass: 1,
    cantidad: 1, unit: 'PZA', tipo: 'add', deshecha: false, ts: ++reloj, bin_id: null, ...x }) as CapturaPropia;

const rack = {
  aisle_id: 'TC06', pass: 1,
  niveles: [
    { bin_id: 'b1', nivel: 1, code: 'TC061' },
    { bin_id: 'b2', nivel: 2, code: 'TC062' },
    { bin_id: 'b3', nivel: 3, code: 'TC063' },
  ],
};

/** El de antes, tal cual: una fila por identidad del folio, máx. 15, luego el anaquel, luego 5. */
function historialDeAntes(cs: CapturaPropia[]): string[] {
  const vistas: CapturaPropia[] = [];
  const filas: CapturaPropia[] = [];
  for (const c of [...cs].sort((a, b) => b.ts - a.ts)) {
    if (vistas.some((v) => v.aisle_id === c.aisle_id && v.capture_pass === c.capture_pass && v.product_id === c.product_id)) continue;
    vistas.push(c);
    filas.push(c);
    if (filas.length >= 15) break;
  }
  return filas.filter((c) => c.aisle_id === rack.aisle_id && c.capture_pass === rack.pass).slice(0, 5).map((c) => c.product_id ?? '');
}

const productosDe = (h: ReturnType<typeof historialDelAnaquel>) => h.niveles.flatMap((g) => g.renglones.map((r) => r.base.product_id));

describe('[EA.1.7] el historial no pierde lo contado', () => {
  it('⛔ 3 productos en el anaquel y 15 más nuevos en otros anaqueles: se ven los 3', () => {
    const aqui = ['a', 'b', 'c'].map((p) => cap({ product_id: p, bin_id: 'b1' }));
    const otros = Array.from({ length: 15 }, (_, i) => cap({ product_id: 'o' + i, aisle_id: 'TD0' + (i % 3) }));
    const cs = [...aqui, ...otros];
    // CONTROL: el de antes no mostraba ninguno.
    expect(historialDeAntes(cs)).toEqual([]);
    const h = historialDelAnaquel(cs, rack, 'b1');
    expect(productosDe(h).sort()).toEqual(['a', 'b', 'c']);
    expect(h.productos).toBe(3);
  });

  it('⛔ 8 productos en el anaquel: se ven los 8, no los últimos 5', () => {
    const cs = Array.from({ length: 8 }, (_, i) => cap({ product_id: 'p' + i, bin_id: 'b2' }));
    expect(historialDeAntes(cs)).toHaveLength(5); // CONTROL
    const h = historialDelAnaquel(cs, rack, 'b2');
    expect(h.renglones).toBe(8);
    expect(h.niveles[0].renglones[0].base.product_id).toBe('p7'); // el más reciente arriba
  });

  it('lo de otra vuelta del mismo anaquel no se mezcla', () => {
    const h = historialDelAnaquel([cap({ product_id: 'x', capture_pass: 2 }), cap({ product_id: 'y' })], rack, null);
    expect(productosDe(h)).toEqual(['y']);
  });
});

describe('[EA.1.7] cada renglón dice de qué nivel es', () => {
  it('⛔ el mismo producto en dos niveles: dos renglones con SU cantidad, y cuenta una vez', () => {
    const cs = [cap({ product_id: 'g', bin_id: 'b1', cantidad: 12 }), cap({ product_id: 'g', bin_id: 'b2', cantidad: 6 })];
    const h = historialDelAnaquel(cs, rack, 'b2');
    expect(h.niveles.map((g) => [g.rotulo, g.renglones[0].total])).toEqual([['Nivel 2', 6], ['Nivel 1', 12]]);
    expect(h.niveles.every((g) => g.renglones[0].enOtrosNiveles)).toBe(true);
    expect(h.productos).toBe(1);
  });

  it('el nivel donde está la persona va primero y lo dice; los demás, en el orden del mapa', () => {
    const cs = [cap({ product_id: 'a', bin_id: 'b1' }), cap({ product_id: 'b', bin_id: 'b3' }), cap({ product_id: 'c', bin_id: 'b2' }), cap({ product_id: 'd', bin_id: null })];
    const h = historialDelAnaquel(cs, rack, 'b3');
    expect(h.niveles.map((g) => g.rotulo)).toEqual(['Nivel 3', 'Nivel 1', 'Nivel 2', 'Sin nivel']);
    expect(h.niveles.map((g) => g.actual)).toEqual([true, false, false, false]);
    expect(rotuloDelGrupo(h.niveles[0])).toBe('Nivel 3 · aquí estás · 1 producto');
    expect(rotuloDelGrupo(h.niveles[1])).toBe('Nivel 1 · 1 producto');
  });

  it('«Deshacer» de un nivel deshace la última de ESE nivel, no la del otro', () => {
    const n1 = cap({ product_id: 'g', bin_id: 'b1', cantidad: 12 });
    const n2 = cap({ product_id: 'g', bin_id: 'b2', cantidad: 6 });
    const h = historialDelAnaquel([n1, n2], rack, 'b2');
    expect(h.niveles.find((g) => g.bin_id === 'b1')?.renglones[0].ultima?.scan_uuid).toBe(n1.scan_uuid);
    expect(h.niveles.find((g) => g.bin_id === 'b2')?.renglones[0].ultima?.scan_uuid).toBe(n2.scan_uuid);
  });

  it('una corrección deja la identidad sólo con ésa (el pliegue del servidor), en su nivel', () => {
    const cs = [cap({ product_id: 'g', bin_id: 'b1', cantidad: 12 }), cap({ product_id: 'g', bin_id: 'b2', cantidad: 9, tipo: 'replace' })];
    const h = historialDelAnaquel(cs, rack, null);
    expect(h.niveles).toHaveLength(1);
    expect(h.niveles[0]).toMatchObject({ bin_id: 'b2', productos: 1 });
    expect(h.niveles[0].renglones[0]).toMatchObject({ total: 9, corregida: true, enOtrosNiveles: false });
  });

  it('lo deshecho se tacha (total null) y no cuenta como producto', () => {
    const h = historialDelAnaquel([cap({ product_id: 'g', bin_id: 'b1', deshecha: true })], rack, 'b1');
    expect(h.renglones).toBe(1);
    expect(h.productos).toBe(0);
    expect(h.niveles[0].renglones[0].total).toBeNull();
  });

  it('suma las partes del nivel: 12 + 6 en el nivel 1 = 18', () => {
    const h = historialDelAnaquel([cap({ product_id: 'g', bin_id: 'b1', cantidad: 12 }), cap({ product_id: 'g', bin_id: 'b1', cantidad: 6 })], rack, 'b1');
    expect(h.niveles[0].renglones[0]).toMatchObject({ total: 18, partes: [12, 6], enOtrosNiveles: false });
  });
});

describe('[EA.1.7] el título dice el alcance y el tamaño', () => {
  it('anaquel y cuántos productos; sin anaquel, «en este folio»', () => {
    expect(tituloDelHistorial('TC06', 7)).toBe('Lo anotado en TC06 · 7 productos');
    expect(tituloDelHistorial('TC06', 1)).toBe('Lo anotado en TC06 · 1 producto');
    expect(tituloDelHistorial(null, 0)).toBe('Lo anotado en este folio · 0 productos');
  });
});
