import { readFileSync } from 'fs';
import { join } from 'path';
import type { RastroDelRenglon } from '@megadulces/contracts';
import { cantidadConUnidad, pasosDelRastro } from './inventory-trail.logic';

/**
 * `[ICR.Z.A3]` (integración) — **El rastro de un renglón tiene UN texto en las tres pantallas**
 * (reporte final, detalle del folio, panel del supervisor). Se sacó del reporte de G a
 * `inventory-trail.logic.ts`; esto fija que lo no medido se DECLARA (atenuado, con su motivo) y no
 * se dibuja como dato, y que el reporte ya no tiene su propia copia.
 *
 * ⚠️ Sin `import` de `vitest`: el runner inyecta los globales.
 */
const U = 'Fija la pantalla del rastro';
const rastro = (extra: Partial<RastroDelRenglon> = {}): RastroDelRenglon => ({
  lectura: { ok: true, leido_en: '2026-12-02T06:00:00Z' },
  item: { id: 'i1', sku: 'A1', nombre: 'Paleta', unidad: 'PZA', libro_al_corte: -3, contado: 5, diferencia: 8, causa_code: null, causa: null, estado: 'resolved' },
  corte_en: '2026-12-02T05:00:00Z',
  corte_origen: 'corte',
  vueltas: { medido: true, universo: U, valor: [
    { vuelta: 1, cantidad: 5, unidad: null, factor: null, persona: 'Ana', ubicacion: 'BA01', nivel: 'BA011', en: '2026-12-02T05:10:00Z', clase: 'replace', viva: true },
    { vuelta: 1, cantidad: 2, unidad: null, factor: null, persona: 'Ana', ubicacion: 'BA011', en: '2026-12-02T05:09:00Z', clase: 'replace', viva: false },
  ] },
  recuentos: { medido: false, motivo: 'falta la migración', universo: U, parcial: null },
  fijado_a_mano: { medido: true, universo: U, valor: null },
  documentos_kepler: { medido: true, universo: U, valor: [
    { doc_label: '04UD41-1', doc_class: 'traspaso', direccion: 'entrada', fecha: '2026-12-01', capturado_en: null, cantidad: 2, unidad: 'CJA', lado: 'transito' },
  ] },
  venta_desde_ultimo_conteo: { medido: true, universo: U, valor: { vendio: null, ultima_venta: null, ultimo_acta: null } },
  que_se_hace: null,
  ...extra,
});

describe('ICR.Z.A3 · los pasos del rastro', () => {
  it('la cantidad dice su unidad y el negativo lleva su signo', () => {
    expect(cantidadConUnidad(-3, 'PZA')).toBe('−3 piezas');
    expect(cantidadConUnidad(1.5, null)).toBe('1.5');
  });

  it('orden: libro al corte → vueltas → recuentos → Kepler → venta', () => {
    const t = pasosDelRastro(rastro()).map((p) => p.texto);
    expect(t[0]).toBe('Libro de Kepler al corte: −3 piezas (negativo)');
    // [ICR.Z1.3] La captura dice su nivel; la que no lo trae (pantalla vieja) no inventa uno.
    expect(t[1]).toMatch(/^Vuelta 1: 5 piezas · Ana en BA01 \(nivel BA011\)/);
    expect(t[2]).not.toContain('(nivel');
    expect(t[2]).toMatch(/^Vuelta 1 \(ya no cuenta\): 2 piezas/);
    expect(t.findIndex((x) => x.startsWith('Recuento'))).toBeLessThan(t.findIndex((x) => x.startsWith('Kepler')));
  });

  it('⛔ lo NO medido se declara atenuado con su motivo, nunca como dato', () => {
    const p = pasosDelRastro(rastro());
    const rec = p.find((x) => x.texto.startsWith('Recuento'));
    expect(rec).toEqual({ texto: 'Recuento: no medido (falta la migración)', clave: false, nm: true });
    // «no se sabe» si vendió también es no medido, aunque el bloque sí se leyó.
    expect(p.find((x) => x.texto.startsWith('Venta'))?.nm).toBe(true);
    // Una captura que ya no cuenta, atenuada.
    expect(p.find((x) => x.texto.includes('ya no cuenta'))?.nm).toBe(true);
  });

  it('el tránsito es la pista clave (lo que suele explicar la diferencia)', () => {
    const k = pasosDelRastro(rastro()).find((x) => x.texto.startsWith('Kepler en tránsito'));
    expect(k?.clave).toBe(true);
    expect(k?.texto).toContain('2 cajas');
  });
});

describe('ICR.Z.A3 · una sola definición (candado sobre la fuente)', () => {
  const leer = (rel: string) => readFileSync(join(__dirname, rel), 'utf8');

  it('el reporte final, el detalle y el panel usan el rastro compartido; el reporte no tiene copia propia', () => {
    const reporte = leer('../pages/comercial-inventory-indicadores.component.ts');
    expect(reporte).toContain("from '../components/inventory-trail.logic'");
    expect(reporte).not.toContain('Libro de Kepler al corte:');
    expect(leer('../pages/comercial-inventory-session-detail.component.ts')).toContain('<app-inventory-trail');
    expect(leer('./inventory-supervisor-panel.component.ts')).toContain('<app-inventory-trail');
  });

  it('⛔ en el panel del supervisor el rastro sólo se ofrece con el acta de la vuelta firmada (sin cantidades con la vuelta abierta)', () => {
    expect(leer('./inventory-supervisor-panel.component.ts')).toContain('@if (it.item_id && c.acta.firmada)');
  });
});
