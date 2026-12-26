import { readFileSync } from 'fs';
import { join } from 'path';
import { cuerpoDelTotal, lineaConDiferencias } from './comercial-inventory-sessions.component';

/**
 * `[ICR.RD3c]` (D30) «Abrir folio» con la casilla «Reconteo de diferencias».
 *
 * ⛔ Regla 13: el cuerpo se fija aquí con un literal, y ese MISMO literal se ejerce contra una base real en
 * `libs/commercial/.../trece-mas-trece/diferencias-cierre.it.spec.ts` (prueba 8). Si cambia uno, cambia el otro.
 */
describe('[ICR.RD3c] abrir un 13+13 con reconteo de diferencias', () => {
  it('con la casilla y el preconteo: el cuerpo exacto que se ejerce contra la base', () => {
    expect(cuerpoDelTotal({ warehouse_id: 'W', metodo: 'trece_mas_trece', capitan: 'U', prueba: false, anaqueles: [], preconteo: true, diferencias: true })).toEqual({
      warehouse_id: 'W', type: 'full', freeze_movements: true, blind_double_count: false, recount_threshold_pct: 5,
      captain_user_id: 'U', method: 'trece_mas_trece', precount: true, recount_flow: 'differences',
    });
  });

  it('sin la casilla no se manda nada: el 13+13 de siempre', () => {
    expect(cuerpoDelTotal({ warehouse_id: 'W', metodo: 'trece_mas_trece', capitan: 'U', prueba: false, anaqueles: [] })).not.toHaveProperty('recount_flow');
    expect(cuerpoDelTotal({ warehouse_id: 'W', metodo: 'trece_mas_trece', capitan: 'U', prueba: false, anaqueles: [], diferencias: false })).not.toHaveProperty('recount_flow');
  });

  it('en dos vueltas la casilla no cuenta (el servidor lo negaría con un 400)', () => {
    expect(cuerpoDelTotal({ warehouse_id: 'W', metodo: 'dos_vueltas', capitan: 'U', prueba: false, anaqueles: [], diferencias: true })).not.toHaveProperty('recount_flow');
  });

  it('en un folio de prueba sí se manda: así se ensaya', () => {
    expect(cuerpoDelTotal({ warehouse_id: 'W', metodo: 'trece_mas_trece', capitan: 'U', prueba: true, anaqueles: ['a1'], diferencias: true })).toMatchObject({
      aisle_ids: ['a1'], recount_flow: 'differences',
    });
  });

  it('la línea fija no promete tercer conteo y dice que lo que no cuadra pasa a Prevención', () => {
    for (const prueba of [false, true]) {
      const l = lineaConDiferencias(prueba);
      expect(l).not.toMatch(/tercer conteo/i);
      expect(l).toContain('pasa a Prevención');
    }
    expect(lineaConDiferencias(true)).toContain('no congela la tienda');
    expect(lineaConDiferencias(false)).toContain('congela los movimientos');
  });

  it('la casilla sólo aparece con el 13+13, nace encendida y se enciende al volver a abrir el diálogo (Edgar, 2026-12-24)', () => {
    const fuente = readFileSync(join(__dirname, 'comercial-inventory-sessions.component.ts'), 'utf8');
    expect(fuente).toContain('formDiferencias = signal(true);');
    expect(fuente).toContain('this.formDiferencias.set(true);');
    expect(fuente).toMatch(/@if \(formMetodo\(\) === metodo13\) \{\s*<div class="in-toggle-row">\s*<p-toggleswitch inputId="in-diferencias"/);
    expect(fuente).toContain('diferencias: this.conDiferencias() }));');
  });
});
