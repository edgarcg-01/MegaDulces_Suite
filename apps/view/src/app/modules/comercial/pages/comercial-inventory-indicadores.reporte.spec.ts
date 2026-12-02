import { readFileSync } from 'fs';
import { join } from 'path';
import type { CascadaDelLibroAlConteo } from '@megadulces/contracts';
import { barrasDeDiferencias, notasDeLaDiferencia } from './comercial-inventory-indicadores.component';

/**
 * `[ICR.UI.J]` Reporte final del inventario: las barras son sólo de las diferencias por causa y
 * arrancan en 0 (el libro y lo contado van como cifras); la lista por producto, que no cabe en
 * papel, el impreso la NOMBRA con su tamaño; el universo de cada cifra se lee; el neto sin rojo.
 *
 * ⚠️ Sin `import` de `vitest`: el runner inyecta los globales.
 */
const fmt = (n: number): string => `${n < 0 ? '−' : '+'}${Math.abs(n)}`;
const cascada = (pasos: CascadaDelLibroAlConteo['pasos']): CascadaDelLibroAlConteo => ({ libro_sin_iva: 1_000_000, contado_sin_iva: 1_000_000 + pasos.reduce((s, p) => s + p.valor_sin_iva, 0), pasos });

describe('[ICR.UI.J] barras de diferencias por causa', () => {
  it('⭐ cada barra mide su diferencia contra la más grande, desde 0 (sin desplazamiento)', () => {
    const bs = barrasDeDiferencias(cascada([
      { tipo: 'faltante', causa_code: 'robo', causa: 'Robo', renglones: 3, valor_sin_iva: -4000 },
      { tipo: 'sobrante', causa_code: 'encontrado', causa: 'Encontrado', renglones: 2, valor_sin_iva: 1000 },
    ]), fmt);
    expect(bs.map((b) => b.ancho)).toEqual([100, 25]);
    expect(bs.map((b) => b.tono)).toEqual(['neg', 'pos']);
    expect(bs[0].rotulo).toBe('Faltante · Robo (3)');
    expect(bs[1].texto).toBe('+1000');
    // ⛔ El contrato no lleva «desde»: una barra que no arranca en 0 no se puede volver a pintar.
    expect(Object.keys(bs[0])).not.toContain('desde');
  });

  it('⛔ con libro y contado enormes, una diferencia chica NO se ve grande', () => {
    // Con la escala vieja (empezaba cerca del menor de los dos) $50 contra $1,000,000 ocupaba media barra.
    const bs = barrasDeDiferencias(cascada([
      { tipo: 'faltante', causa_code: 'x', causa: null, renglones: 1, valor_sin_iva: -50 },
      { tipo: 'faltante', causa_code: 'y', causa: 'Caducado', renglones: 9, valor_sin_iva: -5000 },
    ]), fmt);
    expect(bs[0].ancho).toBeCloseTo(1, 5);
    expect(bs[0].rotulo).toContain('sin causa asignada');
  });

  it('CONTROL: sin diferencias (o todas en cero) no hay barras, y no se divide entre cero', () => {
    expect(barrasDeDiferencias(cascada([]), fmt)).toEqual([]);
    expect(barrasDeDiferencias(cascada([{ tipo: 'faltante', causa_code: 'x', causa: 'X', renglones: 1, valor_sin_iva: 0 }]), fmt)).toEqual([]);
  });
});

describe('[ICR.UI.J] la plantilla del reporte', () => {
  const fuente = readFileSync(join(__dirname, 'comercial-inventory-indicadores.component.ts'), 'utf8');

  it('el universo de cada cifra se lee: ya no vive en un [title]', () => {
    expect(fuente).not.toMatch(/\[title\]="(f|c)\.universo"/);
    expect(fuente).toContain('class="ri-univ"');
  });

  it('⭐ el impreso nombra la lista por producto y su tamaño (no la calla)', () => {
    expect(fuente).toContain('Lista por producto: ver en pantalla ({{ renglonesTotales() | number }} renglones).');
    expect(fuente).toMatch(/@media print \{[\s\S]*\.ri-solo-impreso \{ display: block/);
  });

  it('el neto va sin tono rojo/verde; el libro y lo contado como cifras', () => {
    expect(fuente).toMatch(/label: 'Diferencia neta, costo sin IVA', value: v\.neta_sin_iva, format: 'currency', tone: 'default'/);
    expect(fuente).toContain('Libro de Kepler al corte</td><td class="comm-num">{{ dinero(v.libro_sin_iva) }}');
    expect(fuente).not.toContain('[style.left.%]');
  });
});

describe('[ICR.UI.J] de dónde sale la diferencia (campos base y aparte de G)', () => {
  const f = (n: number): string => `$${n}`;
  it('⛔ antes de cerrar (o sin base: despliegue anterior) se rotula «Estimado»', () => {
    expect(notasDeLaDiferencia({ base: 'estimado' }, false, f)).toEqual(['Estimado: el folio no está cerrado.']);
    expect(notasDeLaDiferencia({}, false, f)).toEqual(['Estimado: el folio no está cerrado.']);
    // Cerrado pero sin cuadre a cero (cíclico): sigue siendo estimado, y no se dice «no está cerrado».
    expect(notasDeLaDiferencia({ base: 'estimado' }, true, f)[0]).toMatch(/^Estimado: contado contra la foto/);
  });
  it('⭐ con el ajuste del cierre, lo que se resuelve capturando va APARTE con su monto', () => {
    expect(notasDeLaDiferencia({ base: 'ajuste_del_cierre', aparte_sin_iva: -1200 }, true, f))
      .toEqual(['Aparte, se resuelve capturando el documento en Kepler: $-1200 sin IVA.']);
  });
  it('CONTROL: aparte en 0 o ausente no se dibuja; sin dato, nada', () => {
    expect(notasDeLaDiferencia({ base: 'ajuste_del_cierre', aparte_sin_iva: 0 }, true, f)).toEqual([]);
    expect(notasDeLaDiferencia({ base: 'ajuste_del_cierre' }, true, f)).toEqual([]);
    expect(notasDeLaDiferencia(null, true, f)).toEqual([]);
  });
  it('el rastro es el componente compartido, no una copia', () => {
    const fuente = readFileSync(join(__dirname, 'comercial-inventory-indicadores.component.ts'), 'utf8');
    expect(fuente).toContain('<app-inventory-trail');
    expect(fuente).not.toMatch(/get<RastroDelRenglon>/);
  });
});
