import {
  plazasDeCompra, sucursalesEnPalabras, sucursalesSinEjecutivo, validarSucursales,
  type ContactoProveedor, type SucursalDeCompra,
} from './supplier-contacts.contract';

/**
 * `[PQ.3.33]` Varios ejecutivos, cada uno con sus sucursales (anexo C §10.28; DC70): lo que la API y la pantalla
 * comparten. Las sucursales y plazas son las medidas en prod el 2026-12-14 (nombres de la lista de sucursales).
 */
const S: SucursalDeCompra[] = [
  { code: '00', nombre: 'CEDIS', plaza: 'Corporativo' },
  { code: '01', nombre: 'Padre Hidalgo', plaza: 'La Piedad' },
  { code: '02', nombre: 'La Piedad Abastos', plaza: 'La Piedad' },
  { code: '03', nombre: '8 Esquinas', plaza: 'La Piedad' },
  { code: '04', nombre: 'Yurécuaro', plaza: 'La Piedad' },
  { code: '05', nombre: 'Zamora Centro', plaza: 'Zamora' },
  { code: '06', nombre: 'Canindo', plaza: 'Zamora' },
  { code: '07', nombre: 'Morelia Madero', plaza: 'Morelia' },
  { code: '08', nombre: 'Morelia Abastos', plaza: 'Morelia' },
];
const eje = (sucursales: string[], o: Partial<ContactoProveedor> = {}): ContactoProveedor => ({
  papel: 'ejecutivo', id: 'x', sucursales, guardado: true, nombre: 'X', email: null, whatsapp: null, actualizado_por: null, actualizado: null, ...o,
});

describe('[PQ.3.33] las plazas, de la lista de sucursales', () => {
  it('cada plaza con sus sucursales, en el orden de la lista; sin plaza aparte y al final', () => {
    expect(plazasDeCompra(S)).toEqual([
      { plaza: 'Corporativo', sucursales: ['00'] },
      { plaza: 'La Piedad', sucursales: ['01', '02', '03', '04'] },
      { plaza: 'Zamora', sucursales: ['05', '06'] },
      { plaza: 'Morelia', sucursales: ['07', '08'] },
    ]);
    expect(plazasDeCompra([{ code: '09', nombre: 'Nueva', plaza: null }, ...S.slice(0, 2)]).map((g) => g.plaza)).toEqual(['Corporativo', 'La Piedad', null]);
  });
});

describe('[PQ.3.33] las sucursales de un ejecutivo', () => {
  it('se normalizan: sin repetir y en el orden de la lista', () => {
    expect(validarSucursales(['07', ' 01 ', '07'], S)).toEqual(['01', '07']);
    expect(validarSucursales(undefined, S)).toEqual([]);
    expect(validarSucursales([], S)).toEqual([]);
  });
  it('lo que no es sucursal de compra se rechaza con su porqué (el mismo texto en la pantalla y en la API)', () => {
    expect(() => validarSucursales(['01', '99', 'MD-32'], S)).toThrow('Una de las sucursales no existe o está dada de baja: vuelve a abrir la ficha.');
    expect(() => validarSucursales('01', S)).toThrow('Las sucursales van en una lista.');
  });
  it('en palabras: la plaza entera por su nombre; una parte, cada sucursal por su nombre (nunca su número); nada = «Sin plaza»', () => {
    expect(sucursalesEnPalabras(['01', '02', '03', '04', '05', '06'], S)).toBe('La Piedad y Zamora');
    expect(sucursalesEnPalabras(['07', '08'], S)).toBe('Morelia');
    expect(sucursalesEnPalabras(['01', '07', '08'], S)).toBe('Padre Hidalgo y Morelia');
    expect(sucursalesEnPalabras(['01', '99'], S)).toBe('Padre Hidalgo y otra sucursal');
    expect(sucursalesEnPalabras([], S)).toBe('Sin plaza');
  });
  it('una plaza de una sola sucursal se dice por su sucursal: el CEDIS es «CEDIS», no la zona de compra del almacén', () => {
    expect(sucursalesEnPalabras(['00'], S)).toBe('CEDIS');
    expect(sucursalesEnPalabras(['00', '07', '08'], S)).toBe('CEDIS y Morelia');
  });
});

describe('[PQ.3.33] qué sucursales quedan sin ejecutivo (DC70)', () => {
  const cobertura = { measured: true, admite_varios: true, sucursales: S };
  it('el caso del pedido: dos ejecutivos y el CEDIS, que nadie nombró, queda sin ejecutivo', () => {
    const contactos = [eje(['01', '02', '03', '04', '05', '06']), eje(['07', '08'], { id: 'y' })];
    expect(sucursalesSinEjecutivo({ contactos, cobertura }).map((s) => s.code)).toEqual(['00']);
  });
  it('un ejecutivo quitado no cubre nada; sin la lista medida no se afirma nada', () => {
    expect(sucursalesSinEjecutivo({ contactos: [eje(['01'], { nombre: null })], cobertura }).length).toBe(9);
    expect(sucursalesSinEjecutivo({ contactos: [], cobertura: { ...cobertura, measured: false, sucursales: [] } })).toEqual([]);
  });
});
