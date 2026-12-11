import '@angular/compiler';
import { describe, expect, it } from 'vitest';
import { VentasDetalleComponent } from './ventas-detalle.component';
import type { DetalleReport } from './detalle-home.service';

/**
 * `[AUD-DAT.41]` Los rótulos del costo (ley 12: ningún rótulo dice algo distinto de lo que muestra).
 *  · El del margen dice la clase de costo y su universo (la venta que lo tiene), corto para que la
 *    tira de cifras no se parta. Sin `cost_origins` (un API anterior), el rótulo de antes.
 *  · El de cada canal dice de dónde salió el costo: a la fecha de venta, actual o el de Wincaja.
 */
const cmp = Object.create(VentasDetalleComponent.prototype) as VentasDetalleComponent;

function reporte(coverage: Partial<DetalleReport['coverage']>, margin: number | null = 0.18): DetalleReport {
  return {
    kpis: { margin: { cur: margin } },
    coverage: { cost_coverage_pct: 79.6, includes_standard_cost: true, ...coverage },
  } as unknown as DetalleReport;
}

describe('AUD-DAT.41 · rótulo del margen', () => {
  it('dice la clase de costo y su universo', () => {
    expect(cmp.margenSub(reporte({ cost_origins: ['del_dia', 'hoy', 'registrado'] })))
      .toBe('Sin impuestos · costo estándar o registrado en 79.6% de la venta');
  });

  it('la venta a bordo sola dice «estándar», aunque includes_standard_cost venga en false', () => {
    expect(cmp.margenSub(reporte({ cost_origins: ['del_dia'], includes_standard_cost: false })))
      .toBe('Sin impuestos · costo estándar en 79.6% de la venta');
    expect(cmp.margenSub(reporte({ cost_origins: ['registrado'] })))
      .toBe('Sin impuestos · costo registrado en 79.6% de la venta');
  });

  it('un origen desconocido se declara, no se calla', () => {
    expect(cmp.margenSub(reporte({ cost_origins: ['hoy', 'otro'] })))
      .toBe('Sin impuestos · costo estándar o de otro origen en 79.6% de la venta');
  });

  it('con los tres costos de hoy mide lo mismo que el rótulo de antes (cabía en la tira)', () => {
    const antes = cmp.margenSub(reporte({ cost_coverage_pct: 100 })).length;
    expect(cmp.margenSub(reporte({ cost_origins: ['del_dia', 'hoy', 'registrado'], cost_coverage_pct: 100 })).length)
      .toBeLessThanOrEqual(antes);
  });

  it('sin el campo (API anterior) conserva el rótulo de antes', () => {
    expect(cmp.margenSub(reporte({})))
      .toBe('Sin impuestos · costo estándar o registrado en 79.6% de la venta');
    expect(cmp.margenSub(reporte({ cost_origins: [], includes_standard_cost: false })))
      .toBe('Sin impuestos · costo registrado en 79.6% de la venta');
  });

  it('sin margen no inventa origen', () => {
    expect(cmp.margenSub(reporte({ cost_origins: ['del_dia'] }, null))).toBe('Sin costo disponible');
  });
});

describe('AUD-DAT.41 · de dónde salió el costo de un canal', () => {
  it('distingue el estándar a la fecha de venta del actual', () => {
    expect(cmp.costoOrigen(['del_dia'])).toBe('estándar a la fecha de venta');
    expect(cmp.costoOrigen(['hoy'])).toBe('estándar actual');
  });

  it('junta varios en una frase', () => {
    expect(cmp.costoOrigen(['del_dia', 'registrado'])).toBe('estándar a la fecha de venta y registrado en Wincaja');
    expect(cmp.costoOrigen(['del_dia', 'hoy', 'otro']))
      .toBe('estándar a la fecha de venta, estándar actual y de otro origen');
  });

  it('sin costo pinta «—», no un origen', () => {
    expect(cmp.costoOrigen([])).toBe('—');
    expect(cmp.costoOrigen(undefined)).toBe('—');
  });

  it('el porcentaje de cobertura: un decimal, o «—» si no se calcula', () => {
    expect(cmp.pctDec(60)).toBe('60.0%');
    expect(cmp.pctDec(null)).toBe('—');
  });
});
