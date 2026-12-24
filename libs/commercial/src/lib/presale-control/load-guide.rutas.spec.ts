import { etiquetaRutas } from './load-guide.rutas';

describe('[MCP.82] rótulo de rutas de la guía', () => {
  it('sin repetir y en orden', () => {
    expect(etiquetaRutas(['1V002', '1V001', '1V002'])).toBe('1V001, 1V002');
    expect(etiquetaRutas(['SIN RUTA'])).toBe('SIN RUTA');
  });

  it('si no caben en la columna, cuenta las que faltan y nunca pasa de 80', () => {
    const muchas = Array.from({ length: 20 }, (_, i) => `RUTA ${String(i).padStart(2, '0')}`);
    const t = etiquetaRutas(muchas);
    expect(t.length).toBeLessThanOrEqual(80);
    expect(t).toMatch(/^RUTA 00, RUTA 01.* y \d+ más$/);
    expect(etiquetaRutas(['X'.repeat(200)])).toHaveLength(80);
  });
});
