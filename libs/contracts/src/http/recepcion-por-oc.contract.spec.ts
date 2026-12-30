import { cantidadEnPalabras, leerKilos, validarCorreccionDeFecha, validarLiga, validarRecibido, type RegistrarRecibidoRequest } from './recepcion-por-oc.contract';

// `[PQ.112.13]` Las reglas del conteo en el andén. Los valores esperados salen de la regla firmada (DR12) y de la
// cuenta a mano, no de correr el código.

const LLAVE = '1b4e28ba-2fa1-41d2-883f-0016d3cca427';
const cajas = (n: number) => Array.from({ length: n }, (_, i) => ({ consecutivo: i + 1, caducidad: '2027-08-31' }));
const pedido = (o: Partial<RegistrarRecibidoRequest> = {}): Partial<RegistrarRecibidoRequest> => ({
  request_key: LLAVE, sucursal: '00', sku: 'C70106', codigo_escaneado: '7501234567890', conteo: 'escaneado', cajas: cajas(3), ...o,
});

describe('leerKilos', () => {
  it('⭐ 12.5 son doce kilos y medio, no 125 (el defecto del Andén de antes)', () => {
    expect(leerKilos('12.5')).toEqual({ ok: true, kilos: 12.5 });
  });
  it('acepta la coma decimal de uno o dos dígitos y los separadores de miles con punto decimal', () => {
    expect(leerKilos('12,5')).toEqual({ ok: true, kilos: 12.5 });
    expect(leerKilos('12,75')).toEqual({ ok: true, kilos: 12.75 });
    expect(leerKilos('1,250.5')).toEqual({ ok: true, kilos: 1250.5 });
    expect(leerKilos(' 25 kg ')).toEqual({ ok: true, kilos: 25 });
    expect(leerKilos(7.25)).toEqual({ ok: true, kilos: 7.25 });
  });
  it('⛔ 1,250 es ambiguo (mil doscientos cincuenta o uno punto veinticinco): no se adivina', () => {
    const r = leerKilos('1,250');
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.motivo).toContain('1250');
  });
  it('⛔ vacío, cero, negativo y letras no son kilos', () => {
    expect(leerKilos('').ok).toBe(false);
    expect(leerKilos('0').ok).toBe(false);
    expect(leerKilos('0.0001').ok).toBe(false);
    expect(leerKilos(-3).ok).toBe(false);
    expect(leerKilos('doce').ok).toBe(false);
  });
  it('redondea a 3 decimales, como la columna', () => {
    expect(leerKilos('2.34567')).toEqual({ ok: true, kilos: 2.346 });
  });
});

describe('validarRecibido — DR12 (cambiada el 2026-12-26): el total se teclea siempre', () => {
  it('CONTROL: 10 cajas escaneadas pasan', () => {
    expect(validarRecibido(pedido({ conteo: 'escaneado', cajas: cajas(10) }))).toBeNull();
  });
  it('⭐ 1, 5, 10 y 11 cajas tecleadas pasan', () => {
    for (const n of [1, 5, 10, 11]) expect(validarRecibido(pedido({ conteo: 'tecleado', cajas: cajas(n) }))).toBeNull();
  });
  it('⛔ tecleado sin ninguna caja no', () => {
    expect(validarRecibido(pedido({ conteo: 'tecleado', cajas: [], sueltas: 4 }))).toBe('Escribe el total de cajas.');
  });
  it('CONTROL: escanear 11 o más también se vale', () => {
    expect(validarRecibido(pedido({ conteo: 'escaneado', cajas: cajas(12) }))).toBeNull();
  });
});

describe('validarRecibido — lo demás', () => {
  it('⛔ sin nada recibido no se registra; con sólo kilos o sólo sueltas sí', () => {
    expect(validarRecibido(pedido({ cajas: [] }))).toMatch(/No hay nada recibido/);
    expect(validarRecibido(pedido({ cajas: [], kilos: 12.5 }))).toBeNull();
    expect(validarRecibido(pedido({ cajas: [], sueltas: 6 }))).toBeNull();
  });
  it('⛔ kilos ambiguos o en cero se rechazan con el motivo de leerKilos', () => {
    expect(validarRecibido(pedido({ kilos: 0 }))).toMatch(/Escribe los kilos|más de cero/);
  });
  it('⛔ sueltas negativas, caja repetida, caducidad que no es fecha, llave que no es uuid', () => {
    expect(validarRecibido(pedido({ sueltas: -1 }))).toMatch(/negativas/);
    expect(validarRecibido(pedido({ cajas: [{ consecutivo: 1, caducidad: null }, { consecutivo: 1, caducidad: null }] }))).toBe('La caja 1 viene dos veces.');
    expect(validarRecibido(pedido({ cajas: [{ consecutivo: 1, caducidad: 'ago-27' }] }))).toMatch(/no es una fecha/);
    expect(validarRecibido(pedido({ request_key: 'abc' }))).toBe('Falta la llave del envío.');
  });
  it('CONTROL: una caja sin caducidad (producto que no caduca) pasa', () => {
    expect(validarRecibido(pedido({ cajas: [{ consecutivo: 1, caducidad: null }] }))).toBeNull();
  });
  it('⛔ sucursal por nombre o sin conteo no pasan', () => {
    expect(validarRecibido(pedido({ sucursal: 'CEDIS' }))).toMatch(/dos dígitos/);
    expect(validarRecibido(pedido({ conteo: undefined }))).toMatch(/cómo se contaron/);
  });
});

describe('validarLiga — DR20', () => {
  it('CONTROL: un código y un producto pasan', () => {
    expect(validarLiga({ sucursal: '00', codigo: '17501234567897', sku: 'C70106' })).toBeNull();
  });
  it('⛔ sin producto o con un código con espacios no', () => {
    expect(validarLiga({ sucursal: '00', codigo: '17501234567897', sku: '' })).toMatch(/Escoge el producto/);
    expect(validarLiga({ sucursal: '00', codigo: '750 123', sku: 'C70106' })).toMatch(/no es válido/);
  });
});

describe('validarCorreccionDeFecha (Padre Hidalgo, 2026-12-24)', () => {
  const ok = { de: '2027-04-30', a: '2027-08-31', request_key: 'k' };
  it('de una fecha a otra, y de o hacia «sin caducidad»', () => {
    expect(validarCorreccionDeFecha(ok)).toBeNull();
    expect(validarCorreccionDeFecha({ ...ok, de: null })).toBeNull();
    expect(validarCorreccionDeFecha({ ...ok, a: null })).toBeNull();
  });
  it('⛔ sin fecha, con la misma, con algo que no es fecha o sin llave', () => {
    expect(validarCorreccionDeFecha({ a: ok.a, request_key: 'k' })).toBe('Falta la fecha.');
    expect(validarCorreccionDeFecha({ ...ok, a: ok.de })).toBe('Es la misma fecha.');
    expect(validarCorreccionDeFecha({ ...ok, a: '2027-13-31' })).toBe('La fecha nueva no es una fecha.');
    expect(validarCorreccionDeFecha({ ...ok, request_key: ' ' })).toBe('Falta la llave del envío.');
  });
});

describe('DR39: la cantidad que se acepta del vale', () => {
  it('⭐ con su vale y lo que faltaba, pasa; también si se corrigió la cantidad', () => {
    expect(validarRecibido(pedido({ conteo: 'vale', vale: { folio: '0004321', falta: 480 } }))).toBeNull();
    expect(validarRecibido(pedido({ conteo: 'tecleado', vale: { folio: '0004321', falta: 480 } }))).toBeNull();
  });
  it('⛔ corregir los kilos o las piezas del vale no pide cajas; sin nada escrito, sí', () => {
    const vale = { folio: '0004321', falta: 20 };
    expect(validarRecibido(pedido({ conteo: 'tecleado', cajas: [], kilos: 18, vale }))).toBeNull();
    expect(validarRecibido(pedido({ conteo: 'tecleado', cajas: [], sueltas: 18, vale }))).toBeNull();
    expect(validarRecibido(pedido({ conteo: 'tecleado', cajas: [], sueltas: 0, vale }))).toBe('Escribe el total de cajas.');
    expect(validarRecibido(pedido({ conteo: 'tecleado', cajas: [], kilos: 18, vale: null }))).toBe('Escribe el total de cajas.');
  });
  it('⛔ aceptada del vale sin decir de cuál, o con lo que faltaba mal, no', () => {
    expect(validarRecibido(pedido({ conteo: 'vale' }))).toBe('Falta de qué vale es la cantidad.');
    for (const vale of [{ folio: '', falta: 1 }, { folio: "1' OR 1=1", falta: 1 }, { folio: '0004321', falta: -1 }, { folio: '0004321', falta: Number.NaN }]) {
      expect(validarRecibido(pedido({ conteo: 'vale', vale }))).toMatch(/El vale no es válido/);
    }
  });
  it('la cantidad en palabras: lo que hay, en su unidad', () => {
    expect(cantidadEnPalabras({ cajas: 12, sueltas: 0, kilos: null }, 'PZA')).toBe('12 cajas');
    expect(cantidadEnPalabras({ cajas: 1, sueltas: 6, kilos: null }, 'PAQ')).toBe('1 caja y 6 paq');
    expect(cantidadEnPalabras({ cajas: 0, sueltas: 0, kilos: 12.5 }, 'KG')).toBe('12.5 kg');
  });
});
