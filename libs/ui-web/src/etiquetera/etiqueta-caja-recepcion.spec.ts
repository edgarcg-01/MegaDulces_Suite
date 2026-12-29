import { etiquetaDeCaja } from '@megadulces/contracts';
import { MM_POR_MODULO_3P, anchoBarrasMm, modulosCode128 } from './etiquetera';
import {
  CSS_ETIQUETA_CAJA_RECEPCION, etiquetaCajaRecepcionHtml, etiquetasCajaRecepcionHtml, tamanoConsecutivoH, tamanoNombreH, tamanoUxcH,
} from './etiqueta-caja-recepcion';

/** La caja de la maqueta aprobada por Edgar el 2026-12-15, con el número ya en el rango de 4 (DR21). */
const CAJA = {
  numero: '4000004716', sku: '06001', nombre: 'PALETA DE CAJETA 40 PZ CON CHILE Y TAMARINDO SURTIDA', uxc: 40,
  unidad_base: 'PZA', consecutivo: 4, caducidad: '2027-08-31', dia_recepcion: '2026-12-14',
  sucursal_nombre: 'CEDIS', oc_folio: 'X-A-35 0004512',
};

describe('[PQ.112.12] etiqueta horizontal de la recepción', () => {
  it('⭐ el número de 10 dígitos = 90 módulos = 33.75 mm a 3 puntos: cabe en los 44.6 mm útiles', () => {
    expect(modulosCode128('4000004716')).toBe(90);
    expect(anchoBarrasMm('4000004716', MM_POR_MODULO_3P)).toBe(33.75);
    expect(anchoBarrasMm('4000004716')).toBe(22.5); // CONTROL: a 2 puntos, lo de RE.ETQ no cambia
  });

  it('dibuja todo lo de la maqueta: clave, CAD en negativo, consecutivo, número, origen, contenido, REC, fecha, nombre', () => {
    const html = etiquetaCajaRecepcionHtml(etiquetaDeCaja(CAJA));
    for (const t of ['C06001', 'CAD', 'AGO 27', '>4<', '4000004716', 'CEDIS · OC X-A-35 0004512', '40 PZA', 'REC', 'DIC 26',
      'PALETA DE CAJETA 40 PZ CON CHILE Y TAMARINDO SURTIDA']) {
      expect(html).toContain(t);
    }
    expect(html).toContain('class="ecr-bar"');
    expect(html).toContain('width:33.75mm');
  });

  // Medido en Chrome el 2026-12-24: con estos cortes quedan en un renglón; a 3.4 mm se partían en dos.
  it('«UXC 15 PAQ» dice cuánto trae la caja, y su letra baja con el largo (cortes medidos)', () => {
    expect(etiquetaCajaRecepcionHtml(etiquetaDeCaja({ ...CAJA, uxc: 15, unidad_base: 'PAQ' }))).toContain('<span class="ecr-u-m">UXC 15 PAQ</span>');
    expect(['UXC 100 PZA', 'UXC 1000 PZA', 'UXC 12.125 KG'].map(tamanoUxcH)).toEqual(['ecr-u-m', 'ecr-u-s', 'ecr-u-s']);
  });

  it('⛔ [negativa] sin caducidad no aparece «CAD»: no se imprime una fecha que no hay', () => {
    const html = etiquetaCajaRecepcionHtml(etiquetaDeCaja({ ...CAJA, caducidad: null }));
    expect(html).not.toContain('CAD');
    expect(html).toContain('DIC 26'); // CONTROL: el mes de recepción sigue
  });

  it('⛔ [negativa] el texto se escapa: un nombre con < no inyecta HTML en el documento de impresión', () => {
    const html = etiquetaCajaRecepcionHtml(etiquetaDeCaja({ ...CAJA, nombre: 'GOMITAS <b>2X1</b>' }));
    expect(html).toContain('GOMITAS &lt;b&gt;2X1&lt;/b&gt;');
    expect(html).not.toContain('<b>');
  });

  it('en filas de 3, como sale el rollo', () => {
    const e = etiquetaDeCaja(CAJA);
    const html = etiquetasCajaRecepcionHtml([e, e, e, e]);
    expect((html.match(/class="et-fila"/g) ?? []).length).toBe(2);
    expect((html.match(/class="et ecr"/g) ?? []).length).toBe(4);
  });

  // Los cortes se midieron en Chrome con la plantilla real (2026-12-15): 52 etiquetas con cuatro vocabularios y nombres
  // de 38 a 140 caracteres, ninguna recortada. Con los cortes anteriores, uno de 50 a 2.8 mm y uno de 70 a 2.4 mm sí.
  it('el nombre largo achica la letra y nunca se corta (cortes medidos)', () => {
    expect(tamanoNombreH('X'.repeat(40))).toBe('');
    expect(tamanoNombreH('PALETA DE CAJETA 40 PZ CON CHILE Y TAMARINDO SURTIDA')).toBe('ecr-n-m'); // 52
    expect(tamanoNombreH('X'.repeat(53))).toBe('ecr-n-s');
    expect(tamanoNombreH('X'.repeat(90))).toBe('ecr-n-s');
    expect(tamanoNombreH('X'.repeat(91))).toBe('ecr-n-xs');
    expect(etiquetaCajaRecepcionHtml(etiquetaDeCaja({ ...CAJA, nombre: 'X'.repeat(120) }))).toContain('X'.repeat(120));
  });

  it('el consecutivo se achica con sus dígitos para no encimarse con el bloque CAD', () => {
    expect([tamanoConsecutivoH('4'), tamanoConsecutivoH('12'), tamanoConsecutivoH('120')]).toEqual(['', 'ecr-c-m', 'ecr-c-s']);
    expect(etiquetaCajaRecepcionHtml(etiquetaDeCaja({ ...CAJA, consecutivo: 120 }))).toContain('class="ecr-cons ecr-c-s">120<');
  });

  it('la etiqueta va girada dentro de la celda del rollo (32 × 47.6) y es papel térmico: sólo negro sobre blanco', () => {
    expect(CSS_ETIQUETA_CAJA_RECEPCION).toContain('width:47.6mm;height:32mm');
    expect(CSS_ETIQUETA_CAJA_RECEPCION).toContain('rotate(90deg)');
    expect(CSS_ETIQUETA_CAJA_RECEPCION).not.toMatch(/#[0-9a-f]{3,6}\b/i);
  });
});
