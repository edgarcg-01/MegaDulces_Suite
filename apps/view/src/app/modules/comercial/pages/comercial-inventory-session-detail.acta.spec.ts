import { readFileSync } from 'fs';
import { join } from 'path';
import { actaDeVueltaPendiente } from './comercial-inventory-session-detail.component';

/**
 * `[ICR.Z1.6]` (integración) — **Un total no se ofrece «Cerrar conteo y revisar» sin el acta de la
 * vuelta.** El servidor ya lo rechaza (`advancePass` y `computeDiscrepancies`: 409
 * `ACTA_DE_COBERTURA_SIN_FIRMAR`, aunque se fuerce); la pantalla seguía mostrando el botón y la
 * persona se enteraba con un 409. Ahora el botón no aparece y una línea dice por qué, con un enlace
 * a la compuerta. La señal es el bloqueo `sin_acta_de_cobertura` que publica `getProgress`.
 *
 * ⚠️ Sin `import` de `vitest`: el runner inyecta los globales.
 */
const SIN_ACTA = { code: 'sin_acta_de_cobertura', items: 0, mensaje: 'Falta el acta de cobertura firmada.' };
const base = { status: 'counting', current_pass: 2, blind_double_count: true, bloqueos: [SIN_ACTA] };

describe('ICR.Z1.6 · el botón de avanzar a revisión y el acta', () => {
  it('⛔ total, vuelta 2, sin acta → el avance está trabado por el acta', () => {
    expect(actaDeVueltaPendiente(base)).toBe(true);
  });

  it('⛔ total SIN doble conteo, vuelta 1 → también va a revisión: pide el acta', () => {
    expect(actaDeVueltaPendiente({ ...base, current_pass: 1, blind_double_count: false })).toBe(true);
  });

  it('CONTROL: el paso 1→2 del doble conteo ciego NO pide acta (el servidor tampoco)', () => {
    expect(actaDeVueltaPendiente({ ...base, current_pass: 1 })).toBe(false);
  });

  it('CONTROL: con el acta firmada (sin el bloqueo) o en un cíclico (no lo publica) → se ofrece el botón', () => {
    expect(actaDeVueltaPendiente({ ...base, bloqueos: [] })).toBe(false);
    expect(actaDeVueltaPendiente({ ...base, bloqueos: [{ code: 'sin_contar', items: 3, mensaje: 'x' }] })).toBe(false);
    expect(actaDeVueltaPendiente({ ...base, bloqueos: undefined })).toBe(false);
  });

  it('CONTROL: fuera de conteo (revisión, reconciliado) o sin avance cargado → no aplica', () => {
    expect(actaDeVueltaPendiente({ ...base, status: 'review' })).toBe(false);
    expect(actaDeVueltaPendiente({ ...base, status: 'reconciled' })).toBe(false);
    expect(actaDeVueltaPendiente(null)).toBe(false);
  });
});

describe('ICR.Z1.6 · la plantilla consulta el acta ANTES que el botón (candado sobre la fuente)', () => {
  const fuente = readFileSync(join(__dirname, 'comercial-inventory-session-detail.component.ts'), 'utf8')
    .split(String.fromCharCode(13)).join('');
  const acta = fuente.indexOf('@if (actaPendiente())');
  const boton = fuente.indexOf('} @else if (canAdvance())');

  it('el bloque del acta existe y va primero: el botón sólo sale en su rama «si no»', () => {
    expect(acta).toBeGreaterThan(-1);
    expect(boton).toBeGreaterThan(acta);
    // Entre los dos no hay otro @if que reabra el botón.
    expect(fuente.slice(acta, boton)).not.toContain('advancePass()');
  });

  it('la línea lleva a la compuerta, y la compuerta existe con ese id en el panel del supervisor', () => {
    expect(fuente.slice(acta, boton)).toContain('href="#compuerta-del-folio"');
    const panel = readFileSync(join(__dirname, '../components/inventory-supervisor-panel.component.ts'), 'utf8');
    expect(panel).toContain('id="compuerta-del-folio"');
  });

  it('⛔ NEGATIVA del instrumento: si el botón volviera a ir primero, el candado lo vería', () => {
    const mutante = fuente.replace('@if (actaPendiente())', '@if (false && actaPendiente())')
      .replace('} @else if (canAdvance())', '} @else if (canAdvance() || true)');
    expect(mutante, 'la mutación no aplicó').not.toBe(fuente);
    expect(mutante.indexOf('@if (actaPendiente())')).toBe(-1);
  });
});
