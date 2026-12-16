import { readFileSync } from 'fs';
import { posicionAtras, posicionDe } from '@megadulces/contracts/testing/recorte-de-fuente';
import { join } from 'path';
import { hayCambiosAlAsignar } from './comercial-inventory-sessions.component';

/**
 * `[ICR.UI.S]` «Asignar» (quién cuenta un folio) se cierra igual que «Abrir folio» (J): ni con un
 * toque afuera ni con Esc sin preguntar; con cambios sin guardar pide «¿Descartar los cambios?».
 *
 * ⚠️ Sin `import` de `vitest`: el runner inyecta los globales.
 */
describe('[ICR.UI.S] cerrar «Asignar» con cambios sin guardar', () => {
  const base = { contadores: ['a', 'b'], supervisores: ['s'] };
  it('sin cambios (aunque cambie el orden) → se cierra sin preguntar', () => {
    expect(hayCambiosAlAsignar(base, { contadores: ['b', 'a'], supervisores: ['s'] })).toBe(false);
  });
  it('⛔ agregar, quitar o cambiar a alguien → pregunta antes de descartar', () => {
    expect(hayCambiosAlAsignar(base, { contadores: ['a', 'b', 'c'], supervisores: ['s'] })).toBe(true);
    expect(hayCambiosAlAsignar(base, { contadores: ['a'], supervisores: ['s'] })).toBe(true);
    expect(hayCambiosAlAsignar(base, { contadores: ['a', 'b'], supervisores: [] })).toBe(true);
    expect(hayCambiosAlAsignar(base, { contadores: ['a', 'c'], supervisores: ['s'] })).toBe(true);
  });
});

describe('[ICR.UI.S] la plantilla de «Asignar»', () => {
  const fuente = readFileSync(join(__dirname, 'comercial-inventory-sessions.component.ts'), 'utf8');
  const ini = fuente.indexOf('Quién cuenta ·');
  const dialogo = fuente.slice(posicionAtras(fuente, '<p-dialog', ini), posicionDe(fuente, '</p-dialog>', ini));

  it('⛔ no se cierra al tocar fuera ni con Esc sin preguntar, y la X es la suya', () => {
    expect(dialogo).toContain('[dismissableMask]="false"');
    expect(dialogo).toContain('[closeOnEscape]="false"');
    expect(dialogo).toContain('[closable]="false"');
    expect(dialogo).toContain('(keydown.escape)="pedirCerrarAsignar()"');
    expect(dialogo).toContain('aria-label="Cerrar"');
    expect(dialogo).toContain('¿Descartar los cambios?');
    expect(dialogo).not.toContain('[dismissableMask]="true"');
    // «Cancelar» pasa por la misma pregunta (no cierra directo).
    expect(dialogo).not.toContain('(click)="asignarVisible.set(false)"');
  });
});
