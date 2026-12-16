import { readFileSync } from 'node:fs';
import { posicionDe } from '@megadulces/contracts/testing/recorte-de-fuente';
import { join } from 'node:path';
import { joinCostoConfiable, VISTA_COSTO_DEL_INVENTARIO } from './costo-del-inventario';

/**
 * `[ICR.Z0.5]` (integración) — **El inventario total valúa con UN costo: el confiable de O.**
 * El cierre de D lo ejerce contra Postgres (`inventory-count.cuadre-a-cero.it.spec.ts`, caso usable y
 * contradicho). Aquí, el candado sobre la fuente: la compuerta (C), los indicadores (G) y el ajuste (E)
 * ya no leen `v_erp_unit_cost` (kdik.c16 crudo) y el JOIN sólo trae lo `usable`.
 *
 * ⚠️ Sin `import` de `vitest`: el runner inyecta los globales.
 */
const leer = (rel: string): string =>
  readFileSync(join(__dirname, rel), 'utf8').split('\n').filter((l) => !/^\s*(\*|\/\/|\/\*)/.test(l)).join('\n');

describe('[ICR.Z0.5] el costo confiable del inventario', () => {
  it('el JOIN sólo trae costo usable de la vista de O', () => {
    const j = joinCostoConfiable('uc', 'i.tenant_id', 'i.product_id');
    expect(j).toContain(VISTA_COSTO_DEL_INVENTARIO);
    expect(j).toMatch(/AND uc\.usable\b/);
  });

  it('⛔ C, G y E (y el cierre de D) ya no leen el resolvedor viejo', () => {
    for (const f of ['compuerta/compuerta.sql.ts', 'indicadores/indicadores.lectura.ts', 'ajuste-kepler/ajuste-kepler.service.ts']) {
      expect(leer(f), f).not.toContain('analytics.v_erp_unit_cost');
    }
    const servicio = readFileSync(join(__dirname, 'inventory-count.service.ts'), 'utf8');
    const i = servicio.indexOf('private async calcularAjusteDelFolio(');
    const cuerpo = servicio.slice(i, posicionDe(servicio, '\n  private async ', i + 10));
    expect(cuerpo).toContain('costosDelInventario(');
    expect(cuerpo).not.toContain("trx('analytics.v_erp_unit_cost')");
  });

  it('⛔ NEGATIVA del instrumento: un JOIN sin el filtro `usable` se ve', () => {
    const j = joinCostoConfiable('uc', 'i.tenant_id', 'i.product_id').replace(' AND uc.usable', '');
    expect(j).not.toMatch(/AND uc\.usable\b/);
  });
});
