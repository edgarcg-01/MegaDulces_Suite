import { TestBed } from '@angular/core/testing';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { MetricStripComponent } from './metric-strip.component';

/**
 * `[CSU.35b]` `stable`: la tira no cambia de tamaño mientras sus cifras crecen. Es aditiva: más de cien pantallas montan esta pieza
 * y ninguna pidió columnas fijas, así que la primera prueba es que sin pedirlo nada cambia.
 */
describe('MetricStripComponent · tira que no se mueve (CSU.35b)', () => {
  const montar = (stable?: boolean): HTMLElement => {
    TestBed.configureTestingModule({});
    const fix = TestBed.createComponent(MetricStripComponent);
    fix.componentRef.setInput('items', [{ label: 'Por convertir', value: 3, format: 'number', sub: 'tickets' }]);
    if (stable !== undefined) fix.componentRef.setInput('stable', stable);
    fix.detectChanges();
    return (fix.nativeElement as HTMLElement).querySelector('.ms') as HTMLElement;
  };

  it('NEGATIVA: sin pedirlo, la tira es la de siempre', () => {
    expect(montar().classList.contains('ms--stable')).toBe(false);
  });

  it('al pedirlo se marca, sin quitar el modo', () => {
    const ms = montar(true);
    expect(ms.classList.contains('ms--stable')).toBe(true);
    expect(ms.classList.contains('ms--strip')).toBe(true);
  });

  it('NEGATIVA: toda regla de columnas fijas o de lugar guardado exige la marca', () => {
    const fuente = readFileSync(join(__dirname, 'metric-strip.component.ts'), 'utf8');
    const css = (fuente.match(/styles:\s*\[`([\s\S]*?)`\]/)?.[1] ?? '').replace(/\/\*[\s\S]*?\*\//g, '');
    const reglas = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map((m) => ({ selector: m[1].trim(), cuerpo: m[2] }));
    const guardanLugar = reglas.filter((r) => /min-height:|--ms-cols/.test(r.cuerpo)).map((r) => r.selector);
    expect(guardanLugar.length).toBeGreaterThan(0);
    for (const s of guardanLugar) expect(s).toMatch(/^\.ms--stable\b/);
  });
});
