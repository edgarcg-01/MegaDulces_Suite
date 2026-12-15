import { readFileSync } from 'fs';
import { posicionDe } from '@megadulces/contracts/testing/recorte-de-fuente';
import { join } from 'path';
import { LINEA_DEL_TOTAL, UMBRAL_TOTAL_PCT, hayCapturaAlAbrir, motivoParaNoAbrir, type FormAbrir } from './comercial-inventory-sessions.component';

/**
 * `[ICR.UI.J]` «Abrir folio» para un inventario TOTAL: tres controles (almacén, tipo, capitán), el
 * capitán obligatorio, congelar + doble ciego + umbral 5 % FIJOS y dichos en una línea; un «Abrir»
 * apagado dice por qué; cerrar con algo capturado pregunta antes de descartarlo.
 *
 * ⚠️ Sin `import` de `vitest`: el runner inyecta los globales.
 */
const total: FormAbrir = { almacen: 'w1', tipo: 'full', metodo: 'trece_mas_trece', capitan: 'u1', umbral: null, umbralAck: false, abcCargando: false, abcTotal: 0, abcClaseValida: false };
const ciclico: FormAbrir = { ...total, tipo: 'cycle', capitan: null, umbral: 3, abcTotal: 40, abcClaseValida: true };

describe('[ICR.UI.J] abrir un total', () => {
  it('⭐ un total se abre con almacén y capitán; el umbral NO se pide (es fijo)', () => {
    expect(motivoParaNoAbrir(total)).toBeNull();
    expect(UMBRAL_TOTAL_PCT).toBe(5);
    expect(LINEA_DEL_TOTAL).toContain('5 %');
    expect(LINEA_DEL_TOTAL).toMatch(/congela/);
    expect(LINEA_DEL_TOTAL).toMatch(/dos veces a ciegas/);
  });

  it('⛔ sin capitán no se abre un total, y se dice por qué', () => {
    expect(motivoParaNoAbrir({ ...total, metodo: 'dos_vueltas', capitan: null })).toBe('Elige al capitán: firma las actas.');
    expect(motivoParaNoAbrir({ ...total, almacen: null })).toBe('Elige el almacén.');
  });

  it('[ICR.13+13.F] (D-FIRMA) en un 13+13 el capitán firma el acta, y el motivo lo dice', () => {
    const m = motivoParaNoAbrir({ ...total, metodo: 'trece_mas_trece', capitan: null });
    expect(m).toBe('Elige al capitán: reparte las zonas y firma el acta.');
    // CONTROL: en dos vueltas el capitán sí firma, y se sigue diciendo.
    expect(motivoParaNoAbrir({ ...total, metodo: 'dos_vueltas', capitan: null })).toBe('Elige al capitán: firma las actas.');
  });

  it('⛔ [EA-C1] sin método no se abre un total: ninguno viene elegido, y el motivo es el método antes que el capitán', () => {
    expect(motivoParaNoAbrir({ ...total, metodo: null })).toBe('Elige el método: 13+13 o dos vueltas.');
    expect(motivoParaNoAbrir({ ...total, metodo: undefined })).toBe('Elige el método: 13+13 o dos vueltas.');
    expect(motivoParaNoAbrir({ ...total, metodo: null, capitan: null })).toBe('Elige el método: 13+13 o dos vueltas.');
    expect(motivoParaNoAbrir({ ...total, metodo: 'dos_vueltas' })).toBeNull();
    // El cíclico no tiene método: no se lo pide.
    expect(motivoParaNoAbrir({ ...ciclico, metodo: null })).toBeNull();
  });

  it('CONTROL: el cíclico sigue pidiendo su umbral y el 0 declarado; no pide capitán', () => {
    expect(motivoParaNoAbrir(ciclico)).toBeNull();
    expect(motivoParaNoAbrir({ ...ciclico, umbral: null })).toBe('Escribe el umbral de recuento.');
    expect(motivoParaNoAbrir({ ...ciclico, umbral: 0 })).toMatch(/a sabiendas/);
    expect(motivoParaNoAbrir({ ...ciclico, umbral: 0, umbralAck: true })).toBeNull();
    expect(motivoParaNoAbrir({ ...ciclico, abcTotal: 0 })).toMatch(/clase ABC/);
  });
});

describe('[ICR.UI.J] cerrar «Abrir folio» con algo capturado', () => {
  const vacio = { almacen: null, capitan: null, capitanPorDefecto: null, contadores: 0, supervisores: 0, umbral: null };
  it('nada capturado → se cierra sin preguntar; el capitán que puso el sistema no cuenta', () => {
    expect(hayCapturaAlAbrir(vacio)).toBe(false);
    expect(hayCapturaAlAbrir({ ...vacio, capitan: 'u1', capitanPorDefecto: 'u1' })).toBe(false);
  });
  it('⛔ almacén, otro capitán, gente o umbral → pregunta antes de descartar', () => {
    expect(hayCapturaAlAbrir({ ...vacio, almacen: 'w1' })).toBe(true);
    expect(hayCapturaAlAbrir({ ...vacio, capitan: 'u2', capitanPorDefecto: 'u1' })).toBe(true);
    expect(hayCapturaAlAbrir({ ...vacio, contadores: 2 })).toBe(true);
    expect(hayCapturaAlAbrir({ ...vacio, umbral: 0 })).toBe(true);
  });
});

describe('[ICR.UI.J] la plantilla de «Abrir folio»', () => {
  const fuente = readFileSync(join(__dirname, 'comercial-inventory-sessions.component.ts'), 'utf8');
  const dialogo = fuente.slice(posicionDe(fuente, '<!-- Dialog: abrir folio'), posicionDe(fuente, '</p-dialog>', posicionDe(fuente, '<!-- Dialog: abrir folio')));

  it('no se cierra al tocar fuera ni con Esc sin preguntar', () => {
    expect(dialogo).toContain('[dismissableMask]="false"');
    expect(dialogo).toContain('[closeOnEscape]="false"');
    expect(dialogo).toContain('(keydown.escape)="pedirCerrarAbrir()"');
    expect(dialogo).toContain('¿Descartar lo capturado?');
  });

  it('⛔ sin jerga del sistema en lo que lee la persona (fuera de comentarios)', () => {
    const visible = dialogo.replace(/<!--[\s\S]*?-->/g, '');
    expect(visible).not.toMatch(/teórico|auto-resolver|SKU|snapshot/i);
    expect(fuente).toContain('Sin productos al abrir');
    expect(fuente).not.toContain('>Sin snapshot<');
  });
});
