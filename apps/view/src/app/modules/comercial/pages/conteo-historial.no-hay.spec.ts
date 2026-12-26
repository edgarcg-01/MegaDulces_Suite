import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { CapturaPropia } from './conteo-anaquel';
import { historialDelAnaquel } from './conteo-historial';

/**
 * ⛔ `[ICR.R2d]` Visto en las capturas de prod tras R2d2 (2026-12-11): después de tocar «No hay», la lista
 * de lo anotado decía «0 cajas» y el botón deshabilitado decía «Anotar 0 cajas = 0 piezas». «No hay» se dice así,
 * y un 0 tecleado no se ofrece como cantidad. Cada caso lleva su control.
 */

let reloj = 0;
const cap = (x: Partial<CapturaPropia>): CapturaPropia =>
  ({ scan_uuid: 's' + ++reloj, count_id: 'f', product_id: 'p1', barcode: null, sku: null, nombre: null, aisle_id: 'TC06', capture_pass: 1,
    cantidad: 0, unit: null, tipo: 'add', deshecha: false, ts: ++reloj, bin_id: 'b1', ...x }) as CapturaPropia;
const rack = { aisle_id: 'TC06', pass: 1, niveles: [{ bin_id: 'b1', nivel: 1, code: 'TC061' }] };
const renglon = (cs: CapturaPropia[]) => historialDelAnaquel(cs, rack, 'b1').niveles[0].renglones[0];

describe('[ICR.R2d] la lista de lo anotado dice «No hay»', () => {
  it('⛔ «No hay» solo: el renglón es «No hay»', () => {
    expect(renglon([cap({ noHay: true })]).noHay).toBe(true);
  });

  it('CONTROL: un 0 sin la marca (teléfono viejo) no se dice «No hay»', () => {
    expect(renglon([cap({ unit: 'CJA' })]).noHay).toBeFalsy();
  });

  it('⛔ «No hay» y después se anotaron 3: ya no es «No hay»', () => {
    const r = renglon([cap({ noHay: true }), cap({ cantidad: 3, unit: 'PZA' })]);
    expect(r.noHay).toBeFalsy();
    expect(r.total).toBe(3);
  });

  it('⛔ «No hay» deshecho: no queda nada vivo, no se dice «No hay»', () => {
    const r = renglon([cap({ noHay: true, deshecha: true })]);
    expect(r.total).toBeNull();
    expect(r.noHay).toBeFalsy();
  });
});

describe('[ICR.R2d] Contar: lo que se guarda y lo que se pinta', () => {
  const src = readFileSync(join(__dirname, 'comercial-inventory-count.component.ts'), 'utf8');

  it('⛔ la fila de la lista pregunta por «No hay» ANTES de pintar la cantidad', () => {
    const i = src.indexOf('@if (e.noHay) {');
    expect(i).toBeGreaterThan(0);
    expect(src.slice(i, i + 120)).toContain('No hay</span>');
    expect(i).toBeLessThan(src.indexOf('} @else if (e.mezcla) {'));
  });

  it('⛔ con un 0 tecleado el botón dice «Anotar» a secas, no «Anotar 0 cajas = 0 piezas»', () => {
    const i = src.indexOf('<span class="p-button-label">@if (qty() === 0 && !corrigiendo() && !partesAnteriores().length) { Anotar }');
    expect(i).toBeGreaterThan(0);
    expect(i).toBeLessThan(src.indexOf('@else if (conversion(); as c) { Anotar', i));
  });

  it('⛔ lo que se guarda en el teléfono lleva la marca y no inventa una unidad', () => {
    expect(src).toContain('unit: noHay ? null :');
    expect(src).toContain('...(noHay ? { noHay: true } : {}),');
  });
});
