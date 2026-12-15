import { avisoFallaCatalogo, fallaCatalogoPorStatus, type FallaCatalogo } from './catalogo-al-abrir';

/**
 * `[VTK.29]` El catálogo que no llegó dice por qué, en vez de parecer un catálogo vacío.
 * Negativa: lo que reintentar NO arregla (permiso, lista de precios) no ofrece «Reintentar»: manda a oficina.
 */
describe('fallaCatalogoPorStatus', () => {
  it.each([
    [0, 'sin_conexion'],
    [504, 'tardo'],
    [502, 'tardo'],
    [503, 'tardo'],
    [403, 'sin_permiso'],
    [429, 'limite'],
    [500, 'error'],
    [401, 'error'],
  ])('%i → %s', (status, falla) => {
    expect(fallaCatalogoPorStatus(status)).toBe(falla);
  });

  it('sin estado HTTP (error de red/rxjs) cuenta como sin conexión', () => {
    expect(fallaCatalogoPorStatus(undefined)).toBe('sin_conexion');
    expect(fallaCatalogoPorStatus(null)).toBe('sin_conexion');
  });
});

describe('avisoFallaCatalogo', () => {
  const todas: FallaCatalogo[] = ['sin_conexion', 'tardo', 'sin_permiso', 'limite', 'sin_lista', 'vacio', 'error'];

  it('toda falla tiene texto y detalle (nunca un aviso vacío)', () => {
    for (const f of todas) {
      const a = avisoFallaCatalogo(f);
      expect(a.texto.length).toBeGreaterThan(5);
      expect(a.detalle.length).toBeGreaterThan(5);
    }
  });

  it.each(['sin_conexion', 'tardo', 'limite', 'error', 'vacio'] as FallaCatalogo[])('%s ofrece reintentar', (f) => {
    expect(avisoFallaCatalogo(f).reintentable).toBe(true);
  });

  it.each(['sin_permiso', 'sin_lista'] as FallaCatalogo[])('NEGATIVA: %s no ofrece reintentar y manda a oficina', (f) => {
    const a = avisoFallaCatalogo(f);
    expect(a.reintentable).toBe(false);
    expect(a.detalle).toMatch(/oficina/i);
  });
});
