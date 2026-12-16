// Sin `import ... from 'vitest'`: la config usa `globals: true` (ver requisicion-oc.spec.ts).
import { tramoDe } from '@megadulces/contracts/testing/recorte-de-fuente';
import { readFileSync } from 'fs';
import { join } from 'path';
import { bajoReorden, frenadoPorReorden, segunReorden } from './faltante';

/**
 * `[PQ.44]` D33: la mesa y `/compras/pedido` piden con la MISMA regla de reorden. Medido el
 * 2026-11-04 con los dos servicios contra prod (sólo lectura): «Pedido lo pide y la mesa no» pasó
 * de 681 renglones a 2 y las otras diferencias no se movieron.
 */
const SVC = readFileSync(join(__dirname, 'commercial-replenishment.service.ts'), 'utf8')
  .replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/^[ \t]*\/\/.*$/gm, ' ');

describe('[PQ.44] la regla de reorden (D33)', () => {
  it('en o bajo el reorden, con la existencia a la izquierda', () => {
    expect(bajoReorden('x', 'r')).toBe('(x <= r)');
  });

  it('«frenado por el reorden» = hay reorden, está arriba y SÍ faltaba algo', () => {
    expect(frenadoPorReorden('x', 'r', 'q')).toBe('(r IS NOT NULL AND NOT (x <= r) AND q > 0)');
  });

  it('⛔ el pedido y la marca salen de la MISMA cantidad (PED_CRUDO): no pueden contradecirse', () => {
    expect(SVC).toContain(`\${segunReorden('COALESCE(sum(b.stock_pz),0)', 'sum(b.rop_reorder)', PED_CRUDO)}`);
    expect(SVC).toContain(`\${frenadoPorReorden('COALESCE(sum(b.stock_pz),0)', 'sum(b.rop_reorder)', PED_CRUDO)} AS sobre_reorden,`);
    expect(SVC).toContain(`'sr', CASE WHEN sobre_reorden THEN true END`);
  });

  it('sin reorden (sin política) no frena; arriba del reorden pide 0', () => {
    expect(segunReorden('x', 'r', 'q')).toBe('(CASE WHEN r IS NULL OR (x <= r) THEN q ELSE 0 END)');
  });

  it('⛔ la mesa (criticalStock) usa el primitivo, no una comparación propia', () => {
    expect(SVC).toContain(`b.andWhereRaw(bajoReorden(oh, 'rp.reorder_point'))`);
    expect(SVC).not.toMatch(/\$\{oh\} <= rp\.reorder_point`\)/);
  });

  it('⛔ [PQ.171] con la selección del Pedido, el traspaso entra si la que recibe O la que manda está en ella', () => {
    const CTL = readFileSync(join(__dirname, 'commercial-replenishment.controller.ts'), 'utf8');
    expect(SVC).toContain('filters.push(q.warehouse_ids?.trim() ? `(bd.wh IN (${lista}) OR bd.src IN (${lista}))` : `bd.wh IN (${lista})`);');
    // El reparto se calcula ANTES del filtro: elegir sucursales no cambia cuánto le toca a cada una.
    const plan = SVC.slice(SVC.indexOf('async transferPlan('), SVC.indexOf('async overstockList('));
    const reparto = plan.indexOf('SUM(deficit_cjs) OVER (PARTITION BY src, product_id)');
    expect(reparto).toBeGreaterThan(0);
    expect(reparto).toBeLessThan(plan.indexOf('WHERE ${where}`;'));   // dentro del CTE `bd`, antes del filtro de afuera
    // El endpoint y la hoja de Excel la reciben.
    expect(CTL).toContain('this.svc.transferPlan({ warehouse_id, warehouse_ids, supplier_id');
    expect(CTL).toMatch(/transferPlan\(\{\s+warehouse_ids, supplier_id, brand_id, category_id, search,\s+coverage_days/);
  });

  it('⛔ [PQ.172] el sobrestock recibe la selección del Pedido y la filtra por el alcance (whIds)', () => {
    const CTL = readFileSync(join(__dirname, 'commercial-replenishment.controller.ts'), 'utf8');
    expect(CTL).toContain('this.svc.overstockList({ warehouse_id, warehouse_ids, supplier_id');
    const ov = tramoDe(SVC, 'async overstockList(');
    expect(ov).toContain('const whIds = await this.whIds(q);');
    expect(ov).toContain('filters.push(`ov.wh IN (${whIds.map((_, i) => `:zw${i}`).join(\',\')})`);');
    // La interfaz lo declara: sin el campo, TS no deja pasarlo y `whIds` nunca lo vería.
    expect(SVC).toMatch(/export interface OverstockQuery \{\s+warehouse_id\?: string;\s+warehouse_ids\?: string;/);
  });

  it('⛔ [PQ.173] las camionetas de ruta no entran al desglose por sucursal (sí al agregado GENERAL)', () => {
    expect(SVC).toContain("if (!general) whFilter += ` AND rp.warehouse_id NOT IN (SELECT id FROM commercial.warehouses WHERE tenant_id = :t AND kind = 'truck')`;");
    // El filtro va DESPUÉS de armar whFilter (si no, la selección lo pisaría) y lo usan las filas y las columnas.
    const wb = tramoDe(SVC, "const general = q.group === 'general';");
    expect(wb.indexOf("kind = 'truck'")).toBeGreaterThan(wb.indexOf('whFilter = ` AND rp.warehouse_id IN'));
    expect(wb).toMatch(/WHERE \$\{where\}\$\{whFilter\}\s+AND \$\{VIVO_O_FUERA\}/);
  });

  it('⛔ [PQ.169] D49: Pedido pide lo que dice la cobertura — el cumplimiento del proveedor no multiplica', () => {
    // La cantidad cruda termina en la resta del tránsito, sin ningún factor detrás.
    expect(SVC).toContain(`- (\${transitoDescontado('sum(b.transit_eff_cajas)', 'sum(b.transit_cajas)')}))::numeric, 1)\`;`);
    expect(SVC).not.toMatch(/FILLF|erpFillFactor|cumplimientoSoloCompra|:maxinf/);
    // «Ver pedido» del proveedor (purchaseSuggestion) tampoco divide por el fill rate.
    expect(SVC).toContain('const fillFactor = `(1 + ${safetyEff}/100.0)`;');
    expect(SVC).not.toMatch(/GREATEST\(\$\{fillRate\}/);
  });

  it('[D26] la celda sigue diciendo si llega por traspaso', () => {
    expect(SVC).toContain(`const TRASPASO = \`bool_and(COALESCE(b.canal_via, '') = 'transfer')\`;`);
    expect(SVC).toContain('LEFT JOIN commercial.replenishment_channel rcw ON rcw.tenant_id = pr.tenant_id AND rcw.warehouse_id = rp.warehouse_id AND rcw.supplier_id = pr.supplier_id');
    expect(SVC).toContain(`'trf', CASE WHEN traspaso THEN true END`);
  });

  it('⛔ [D25] la cobertura de cada almacén es la de la mesa y multiplica ANTES de sumar', () => {
    // Medido el 2026-11-04: en las 8 sucursales, el modo 'sucursal' da EXACTAMENTE lo que fijar a
    // mano la cobertura de la mesa (0 diferencias en 25,296 renglones).
    expect(SVC).toContain(`const COV_ROW = porSucursal ? coberturaAutoabastoSql('w.code') : ':cov::numeric';`);
    expect(SVC).toContain('${COV_ROW} AS cov_dias,');
    expect(SVC).toContain('COALESCE(sum(b.daily_pieces * b.cov_dias),0) * COALESCE(max(b.season_ratio),1) / (');
    expect(SVC).not.toContain('COALESCE(sum(b.daily_pieces),0) * COALESCE(max(b.season_ratio),1) * :cov');
  });

  it('⛔ Pedido (workbook y su detalle) frena arriba del reorden con el MISMO primitivo', () => {
    expect(SVC).toContain(`segunReorden('COALESCE(sum(b.stock_pz),0)', 'sum(b.rop_reorder)',`);
    expect(SVC).toContain(`segunReorden('rp.stock_pz', 'rop.reorder_point',`);
    expect(SVC).toContain('LEFT JOIN commercial.reorder_policy rop ON rop.tenant_id = rp.tenant_id AND rop.product_id = rp.product_id AND rop.warehouse_id = rp.warehouse_id');
  });
});
