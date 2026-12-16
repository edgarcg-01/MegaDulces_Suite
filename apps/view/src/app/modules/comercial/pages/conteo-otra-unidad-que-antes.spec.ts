import { readFileSync } from 'node:fs';
import { posicionDe, tramoDe } from '@megadulces/contracts/testing/recorte-de-fuente';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { otraUnidadQueAntes, type CapturaPropia } from './conteo-anaquel';

/**
 * ⛔ `[ICR.R2d]` D18 — el mismo producto, en el mismo nivel, anotado por la misma persona en dos unidades.
 * Medido en prod: Yurécuaro 104 renglones, La Piedad 32. Ninguno preguntó. Ahora la pantalla pregunta con un
 * toque («¿2 cajas?»). Cada caso que pregunta lleva su control que no pregunta.
 */

let reloj = 0;
const cap = (x: Partial<CapturaPropia>): CapturaPropia =>
  ({ scan_uuid: 's' + ++reloj, count_id: 'f', product_id: 'p1', barcode: null, sku: null, nombre: null, aisle_id: 'TC06', capture_pass: 1,
    cantidad: 12, unit: 'PZA', tipo: 'add', deshecha: false, ts: ++reloj, bin_id: 'b1', ...x }) as CapturaPropia;
const nueva = (x: Partial<CapturaPropia> = {}) =>
  ({ count_id: 'f', product_id: 'p1', barcode: null, aisle_id: 'TC06', capture_pass: 1, cantidad: 2, unit: 'CJA', bin_id: 'b1', ...x });

describe('[ICR.R2d] D18 · otraUnidadQueAntes', () => {
  it('⛔ 12 piezas aquí y ahora 2 cajas: pregunta, con la captura de antes', () => {
    const antes = cap({});
    expect(otraUnidadQueAntes([antes], nueva())).toBe(antes);
  });
  it('CONTROL: la misma unidad no pregunta', () => {
    expect(otraUnidadQueAntes([cap({})], nueva({ unit: 'PZA' }))).toBeNull();
  });
  it('CONTROL: «pza» y «PZA» son la misma unidad', () => {
    expect(otraUnidadQueAntes([cap({ unit: 'pza ' })], nueva({ unit: 'PZA' }))).toBeNull();
  });
  it('CONTROL: otro nivel no pregunta (es otro renglón)', () => {
    expect(otraUnidadQueAntes([cap({ bin_id: 'b2' })], nueva())).toBeNull();
  });
  it('CONTROL: otro anaquel, otra vuelta u otro producto no preguntan', () => {
    expect(otraUnidadQueAntes([cap({ aisle_id: 'TC07' })], nueva())).toBeNull();
    expect(otraUnidadQueAntes([cap({ capture_pass: 2 })], nueva())).toBeNull();
    expect(otraUnidadQueAntes([cap({ product_id: 'p2' })], nueva())).toBeNull();
  });
  it('CONTROL: lo deshecho, «No hay» y la mixta no cuentan como «antes»', () => {
    expect(otraUnidadQueAntes([cap({ deshecha: true })], nueva())).toBeNull();
    expect(otraUnidadQueAntes([cap({ noHay: true, cantidad: 0, unit: null })], nueva())).toBeNull();
    expect(otraUnidadQueAntes([cap({ unit: 'MIXTA' })], nueva())).toBeNull();
  });
  it('CONTROL: sin unidad en lo que se va a anotar, no pregunta', () => {
    expect(otraUnidadQueAntes([cap({})], nueva({ unit: null }))).toBeNull();
  });
  it('⛔ manda la ÚLTIMA viva: 12 pza, luego 2 cja (contestado) y ahora 3 pza → pregunta contra las cajas', () => {
    const piezas = cap({});
    const cajas = cap({ cantidad: 2, unit: 'CJA' });
    expect(otraUnidadQueAntes([piezas, cajas], nueva({ cantidad: 3, unit: 'PZA' }))).toBe(cajas);
    expect(otraUnidadQueAntes([piezas, cajas], nueva({ cantidad: 1, unit: 'CJA' }))).toBeNull(); // CONTROL
  });
  it('⛔ «Corregir» deja sólo lo corregido: si se corrigió a cajas, anotar en cajas no pregunta', () => {
    const cs = [cap({}), cap({ cantidad: 5, unit: 'CJA', tipo: 'replace' })];
    expect(otraUnidadQueAntes(cs, nueva())).toBeNull();
    expect(otraUnidadQueAntes(cs, nueva({ unit: 'PZA' }))?.unit).toBe('CJA');
  });
});

describe('[ICR.R2d] D18 · la pantalla de Contar', () => {
  const src = readFileSync(join(__dirname, 'comercial-inventory-count.component.ts'), 'utf8');
  const submit = tramoDe(src, '  async submit() {', 'private focusCode()');

  it('⛔ submit pregunta ANTES de guardar, y «No hay» y lo ya contestado no preguntan', () => {
    const i = submit.indexOf('otraUnidadQueAntes(this.capturasPropias()');
    expect(i).toBeGreaterThan(0);
    expect(i).toBeLessThan(submit.indexOf('await this.offline.queueScan('));
    expect(submit).toContain('const unidadSinPreguntar = this.unidadSinPreguntar || noHay;');
    expect(submit).toContain('bin_id: this.nivelActual(),');
    expect(submit).toContain('this.preguntaUnidad.set({ cantidad: quantity, unidad: unidadNueva, previa });\n        return;');
  });

  it('⛔ la pregunta va en el diálogo modal de siempre, con sus dos respuestas de un toque', () => {
    const d = src.slice(posicionDe(src, '<dialog #dobleDialog'), posicionDe(src, '</dialog>', posicionDe(src, '<dialog #dobleDialog')));
    expect(d).toContain('} @else if (preguntaUnidad(); as u) {');
    expect(d).toContain('(click)="anotarEnLaNueva()"');
    expect(d).toContain('(click)="anotarEnLaDeAntes()"');
    expect(d.split('(keydown.enter)="alEscanearEnDoble()"').length - 1).toBe(2);
    expect(src).toContain('const abierta = !!this.preguntaDobleToque() || !!this.preguntaUnidad();');
  });

  it('⛔ «No, 2 piezas» anota el mismo número en la unidad de antes, sin volver a preguntar', () => {
    const m = tramoDe(src, '  anotarEnLaDeAntes() {', '  /** «Era el mismo»');
    expect(m).toContain('const u = q.previa.unit;');
    expect(m).toContain('this.tocarUnidad(u);');
    expect(m).toContain('this.unidadSinPreguntar = true;');
    expect(m).toContain('void this.submit();');
  });

  it('⛔ «No hay» en la lista con la letra del texto, no la de los números', () => {
    expect(src).toContain('<span class="ic-feed-qty ic-feed-nohay">No hay</span>');
    expect(src).toMatch(/\.ic-feed-qty\.ic-feed-nohay \{ font-family: var\(--font-body/);
  });
});
