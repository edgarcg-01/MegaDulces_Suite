import { sinLlaves } from './rutas-publicas';

/**
 * `[PDV.VAL]` R1d — En una pantalla pública la llave va en la dirección (el código del QR, el token de un enlace). Lo que
 * el diagnóstico guarda en el teléfono la lleva sin ella. Auditoría del 2026-12-19: `app_diag` guardaba el código.
 */
describe('sinLlaves', () => {
  it('quita el código del QR de la página y de la llamada a la API, y la consulta', () => {
    expect(sinLlaves('/factura/t/AbCdEfGhIjKlMnOpQrStUv')).toBe('/factura/t/:llave');
    expect(sinLlaves('GET /api/commercial/factura/AbCdEfGhIjKlMnOpQrStUv/catalogos')).toBe('GET /api/commercial/factura/:llave/catalogos');
    expect(sinLlaves('/pedido/PD-2026-00039?k=firma-secreta')).toBe('/pedido/PD-2026-00039');
    expect(sinLlaves('/deposito/0f0e0d0c-0b0a-4908-8706-050403020100')).toBe('/deposito/:llave');
  });
  it('control: lo que no es llave se queda igual (rutas, folios cortos)', () => {
    expect(sinLlaves('/firmar')).toBe('/firmar');
    expect(sinLlaves('/factura/t/')).toBe('/factura/t/');
    expect(sinLlaves('/pedido/PD-2026-00039')).toBe('/pedido/PD-2026-00039');
  });
});
