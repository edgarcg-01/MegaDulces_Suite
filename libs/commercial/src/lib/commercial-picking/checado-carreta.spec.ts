import { motivoCarreta, normalizarCarreta } from './checado.service';

/** `[GP.13.2]` (2026-12-14) Escanear la carreta abre su pedido; si no, el motivo habla de ESA carreta. */
describe('[GP.13.2] la carreta escaneada', () => {
  it('el código se normaliza como lo imprime la etiqueta, y lo que no parece código no pasa', () => {
    expect(normalizarCarreta(' c012 ')).toBe('C012');
    expect(normalizarCarreta('')).toBeNull();
    expect(normalizarCarreta('C012; DROP')).toBeNull();
    expect(normalizarCarreta('X'.repeat(21))).toBeNull();
    expect(normalizarCarreta(null)).toBeNull();
  });

  it('cada motivo dice qué pasa con esa carreta, sin hablar de toda la sucursal', () => {
    expect(motivoCarreta('C012', null, { tipo: 'no_existe' })).toBe('No hay una carreta C012 en este almacén.');
    expect(motivoCarreta('C012', null, { tipo: 'vacia' })).toContain('no trae pedido');
    expect(motivoCarreta('C012', null, { tipo: 'preventa' })).toContain('preventa');
    expect(motivoCarreta('C012', '01-0002790', { tipo: 'en_checado', por: 'Checadora 2' })).toBe('El pedido 01-0002790 (carreta C012) ya lo está checando Checadora 2.');
    expect(motivoCarreta('C012', '01-0002790', { tipo: 'en_checado', por: null })).toContain('otra persona');
    expect(motivoCarreta('C012', null, { tipo: 'ya_checado' })).toBe('El pedido de la carreta C012 ya se checó.');
    expect(motivoCarreta('C012', null, { tipo: 'no_disponible' })).toContain('lo surtiste tú');
    expect(motivoCarreta('C012', null, { tipo: 'sin_cuadrar' })).toContain('Facturación tiene que corregirlo');
  });

  it('el estatus de Kepler se dice como lo entiende el piso', () => {
    expect(motivoCarreta('C1', null, { tipo: 'estatus', estatus: 'AUTORIZADO' })).toContain('todavía no está en SURTIDO');
    expect(motivoCarreta('C1', null, { tipo: 'estatus', estatus: 'CHECADO' })).toContain('está CHECADO en Kepler: ya no se checa aquí');
    expect(motivoCarreta('C1', null, { tipo: 'estatus', estatus: null })).toContain('sin estatus');
  });
});
