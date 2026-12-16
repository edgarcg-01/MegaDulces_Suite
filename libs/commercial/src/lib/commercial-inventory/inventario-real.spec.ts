/**
 * ⭐ `[ICR.R6c]` (D43) La regla del interruptor del inventario real, pura. Lo que pasa contra la base lo prueba
 * `inventario-real.it.spec.ts`.
 */
import { estadoDelInventarioReal, inventarioRealPermite, mensajeInventarioRealApagado, sucursalDelAlmacen } from './inventario-real';

describe('[ICR.R6c] la sucursal de un almacén', () => {
  it('la clave de Kepler gana sobre el código; una ruta 01-002 es de la 01', () => {
    expect(sucursalDelAlmacen({ kepler_code: '02', code: 'X' })).toBe('02');
    expect(sucursalDelAlmacen({ kepler_code: '07', code: 'MD-32' })).toBe('07');
    expect(sucursalDelAlmacen({ kepler_code: '01-002', code: 'RUTA-22' })).toBe('01');
    expect(sucursalDelAlmacen({ kepler_code: null, code: '01-003' })).toBe('01');
    expect(sucursalDelAlmacen({ kepler_code: ' 04 ', code: '04' })).toBe('04');
  });

  it('lo que no es una sucursal de Kepler de dos dígitos no tiene sucursal', () => {
    expect(sucursalDelAlmacen({ kepler_code: null, code: 'RUTA-321' })).toBeNull();
    expect(sucursalDelAlmacen({ kepler_code: 'Z7AB', code: 'ICRZ7-AB' })).toBeNull();
    expect(sucursalDelAlmacen({ kepler_code: '123', code: '123' })).toBeNull();
    expect(sucursalDelAlmacen({})).toBeNull();
  });
});

describe('[ICR.R6c] el estado del interruptor', () => {
  const con = (o: Partial<Parameters<typeof estadoDelInventarioReal>[0]>) =>
    estadoDelInventarioReal({ sucursal: '02', tabla: true, fila: null, conocida: true, ...o });

  it('el renglón manda: encendido o apagado', () => {
    expect(con({ fila: { encendida: true } })).toBe('encendido');
    expect(con({ fila: { encendida: false } })).toBe('apagado');
  });

  it('⛔ una sucursal que el interruptor conoce y no tiene renglón de inventario real: apagado (falla cerrada)', () => {
    expect(con({ fila: null, conocida: true })).toBe('apagado');
  });

  it('una clave que el interruptor no conoce, o sin sucursal: no aplica', () => {
    expect(con({ fila: null, conocida: false })).toBe('no_aplica');
    expect(con({ sucursal: null })).toBe('no_aplica');
  });

  it('⛔ sin tabla no se sabe, y no se pinta como encendido', () => {
    expect(con({ tabla: false, fila: { encendida: true } })).toBe('sin_tabla');
  });
});

describe('[ICR.R6c] qué folio frena', () => {
  it('⛔ un total real se abre sólo encendido (o donde no aplica)', () => {
    expect(inventarioRealPermite({ type: 'full', esPrueba: false, estado: 'encendido' })).toBe(true);
    expect(inventarioRealPermite({ type: 'full', esPrueba: false, estado: 'no_aplica' })).toBe(true);
    expect(inventarioRealPermite({ type: 'full', esPrueba: false, estado: 'apagado' })).toBe(false);
    expect(inventarioRealPermite({ type: 'full', esPrueba: false, estado: 'sin_tabla' })).toBe(false);
  });

  it('CONTROL: la prueba y el cíclico no se frenan, ni apagado', () => {
    expect(inventarioRealPermite({ type: 'full', esPrueba: true, estado: 'apagado' })).toBe(true);
    expect(inventarioRealPermite({ type: 'cycle', esPrueba: false, estado: 'apagado' })).toBe(true);
    expect(inventarioRealPermite({ type: 'cycle', esPrueba: false, estado: 'sin_tabla' })).toBe(true);
  });

  it('el mensaje nombra la sucursal, dice qué sí se puede y cuándo se enciende', () => {
    const m = mensajeInventarioRealApagado('La Piedad Abastos');
    expect(m).toContain('La Piedad Abastos');
    expect(m).toContain('folio de prueba');
    expect(m).toContain('simulacro');
    expect(mensajeInventarioRealApagado(null)).toContain('esta sucursal');
  });
});
