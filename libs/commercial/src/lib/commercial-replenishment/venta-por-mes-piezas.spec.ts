// Sin `import ... from 'vitest'`: la config usa `globals: true` (ver faltante.spec.ts).
import { readFileSync } from 'fs';
import { join } from 'path';

/**
 * `[PQ.176.1]` El globo «Venta por mes» de `/compras/pedido` cuenta las piezas UNA vez.
 *
 * `analytics.sales_daily.units` llega YA convertido de los dos importers y `rung_factor` es el
 * factor que YA aplicaron (mig 20260905180000). El globo hacía `units × rung_factor` y convertía
 * dos veces: medido en prod el 2026-12-09, el 95001 en Canindo pintaba 12,650 cj donde se
 * vendieron 5.06. Este candado lee el método REAL (sin comentarios) y falla si la cuenta vuelve.
 */
const SVC = readFileSync(join(__dirname, 'commercial-replenishment.service.ts'), 'utf8')
  .replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/^[ \t]*\/\/.*$/gm, ' ');

const inicio = SVC.indexOf('async monthlySales(');
const fin = SVC.indexOf('async inTransitDetail(', inicio);
const METODO = inicio >= 0 && fin > inicio ? SVC.slice(inicio, fin) : '';

describe('[PQ.176.1] el globo «Venta por mes» no convierte dos veces', () => {
  it('encuentra el método (si se renombra, este candado tiene que seguirlo)', () => {
    expect(METODO.length).toBeGreaterThan(500);
    expect(METODO).toContain('prorrateo_60_40');
  });

  it('⛔ nunca multiplica `units` por `rung_factor`, en ningún orden', () => {
    expect(METODO).not.toMatch(/units\s*\*\s*(\w+\.)?rung_factor/);
    expect(METODO).not.toMatch(/rung_factor\s*\*\s*(\w+\.)?units/);
  });

  it('las tres ventanas (mes, últimos 30 d, próximos 30 d del año anterior) suman `units` de las filas medidas', () => {
    const veces = METODO.split('sum(f.units) FILTER (WHERE ${MED}').length - 1;
    expect(veces).toBe(3);
  });

  it('`rung_factor` sigue decidiendo QUÉ filas cuentan (lo no medido se declara, no se suma)', () => {
    expect(METODO).toContain('f.rung_factor IS NOT NULL AND NOT COALESCE(f.rung_mixed, false)');
  });
});
