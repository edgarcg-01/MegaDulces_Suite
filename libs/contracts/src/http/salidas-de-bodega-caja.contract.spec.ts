import { validarSalidaDeCaja, type RegistrarSalidaDeCajaRequest } from './salidas-de-bodega.contract';

const base: RegistrarSalidaDeCajaRequest = {
  request_key: '6f1c1f0e-0b7a-4b8e-9c55-2a8f3b1d9e10', sucursal: '01', numero_caja: '4000000123',
};

describe('[SDB.4] validarSalidaDeCaja', () => {
  it('una lectura de caja completa pasa, con espacios alrededor del número', () => {
    expect(validarSalidaDeCaja(base)).toBeNull();
    expect(validarSalidaDeCaja({ ...base, numero_caja: ' 4000000123 ' })).toBeNull();
  });

  it('sólo acepta el número de una etiqueta de caja, no un código de producto', () => {
    expect(validarSalidaDeCaja({ ...base, numero_caja: '7500000000017' })).toMatch(/etiqueta de caja/);
    expect(validarSalidaDeCaja({ ...base, numero_caja: '3999999999' })).toMatch(/etiqueta de caja/);
    expect(validarSalidaDeCaja({ ...base, numero_caja: '' })).toMatch(/etiqueta de caja/);
  });

  it('pide la llave y la sucursal', () => {
    expect(validarSalidaDeCaja({ ...base, request_key: 'x' })).toMatch(/llave/);
    expect(validarSalidaDeCaja({ ...base, sucursal: '' })).toMatch(/sucursal/);
    expect(validarSalidaDeCaja(null)).toMatch(/caja/);
  });
});
