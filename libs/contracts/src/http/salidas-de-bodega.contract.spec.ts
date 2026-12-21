import { esFechaValida, piezasDeSalida, validarSalidaDeBodega, type RegistrarSalidaDeBodegaRequest } from './salidas-de-bodega.contract';

const base: RegistrarSalidaDeBodegaRequest = {
  request_key: '6f1c1f0e-0b7a-4b8e-9c55-2a8f3b1d9e10', sucursal: '03', sku: 'ZZSB01', unidad: 'CJA', cantidad: 2,
  caducidad: '2031-03-31', sin_caducidad: false,
};

describe('[SDB.1] validarSalidaDeBodega', () => {
  it('una salida completa pasa', () => {
    expect(validarSalidaDeBodega(base)).toBeNull();
    expect(validarSalidaDeBodega({ ...base, caducidad: null, sin_caducidad: true })).toBeNull();
    expect(validarSalidaDeBodega({ ...base, cantidad: 1.5 })).toBeNull();
  });

  it('pide la caducidad o «Sin fecha», nunca las dos ni ninguna', () => {
    expect(validarSalidaDeBodega({ ...base, caducidad: null })).toMatch(/Sin fecha/);
    expect(validarSalidaDeBodega({ ...base, sin_caducidad: true })).toMatch(/sin fecha/);
    expect(validarSalidaDeBodega({ ...base, caducidad: '2031-02-30' })).toMatch(/caducidad/);
  });

  it('rechaza cantidad en cero, negativa, con más de 3 decimales o absurda', () => {
    expect(validarSalidaDeBodega({ ...base, cantidad: 0 })).toMatch(/más de cero/);
    expect(validarSalidaDeBodega({ ...base, cantidad: -1 })).toMatch(/más de cero/);
    expect(validarSalidaDeBodega({ ...base, cantidad: 1.2345 })).toMatch(/3 decimales/);
    expect(validarSalidaDeBodega({ ...base, cantidad: 2_000_000 })).toMatch(/demasiado/);
  });

  it('exige llave, sucursal de dos dígitos, producto y unidad', () => {
    expect(validarSalidaDeBodega({ ...base, request_key: 'x' })).toMatch(/llave/);
    expect(validarSalidaDeBodega({ ...base, sucursal: '3' })).toMatch(/sucursal/);
    expect(validarSalidaDeBodega({ ...base, sku: ' ' })).toMatch(/producto/);
    expect(validarSalidaDeBodega({ ...base, unidad: '' })).toMatch(/unidad/);
    expect(validarSalidaDeBodega(null)).toMatch(/Falta/);
  });
});

describe('[SDB.1] piezas y fechas', () => {
  it('piezas = cantidad × factor; sin factor, no se inventan', () => {
    expect(piezasDeSalida(2, 24)).toBe(48);
    expect(piezasDeSalida(1.5, 12)).toBe(18);
    expect(piezasDeSalida(3, null)).toBeNull();
    expect(piezasDeSalida(3, 0)).toBeNull();
  });

  it('una fecha existe en el calendario', () => {
    expect(esFechaValida('2028-02-29')).toBe(true);
    expect(esFechaValida('2027-02-29')).toBe(false);
    expect(esFechaValida('2031-13-01')).toBe(false);
    expect(esFechaValida('31/03/2031')).toBe(false);
  });
});
