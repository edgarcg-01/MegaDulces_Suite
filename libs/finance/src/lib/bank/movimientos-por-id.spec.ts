import { idsDeMovimiento, TOPE_MOVIMIENTOS_POR_ID } from './finance-bank.service';

/**
 * `[CB.62.18]` **El acceso directo a los movimientos del libro.**
 *
 * Pedido por Edgar el 2026-12-01: «necesito un acceso directo que me mande a ver cada movimiento de cada comisión
 * para validar que ahí está». La liga ya existe y es exacta —la Suite anota de qué cargo salió cada pago— y lo que
 * faltaba era poder **abrirla**: el libro no sabía filtrar «estos renglones».
 *
 * ⛔ Lo que se prueba acá es el portero: lo que no es un id no llega a la consulta. Un filtro que acepta texto
 * libre y lo mete en un `whereIn` es una puerta abierta, y uno que acepta 5,000 ids es una consulta que no vuelve.
 */

const UNO = '941e66c9-b5f1-4ac4-8852-43fde26d5fe0';
const DOS = '039e604f-e969-4064-818f-fc8e3c5f0b01';

describe('[CB.62.18] idsDeMovimiento — sólo pasan ids de verdad', () => {
  it('⭐ una lista separada por coma, con espacios, devuelve los ids en orden', () => {
    expect(idsDeMovimiento(` ${UNO} , ${DOS} `)).toEqual([UNO, DOS]);
  });

  it('acepta mayúsculas (un UUID es el mismo escrito como sea)', () => {
    expect(idsDeMovimiento(UNO.toUpperCase())).toEqual([UNO.toUpperCase()]);
  });

  it('⛔ la prueba negativa: lo que no es un UUID se tira, no se pasa a la consulta', () => {
    expect(idsDeMovimiento("'; DROP TABLE finance.bank_movements; --")).toEqual([]);
    expect(idsDeMovimiento('123')).toEqual([]);
    expect(idsDeMovimiento('941e66c9-b5f1-4ac4-8852')).toEqual([]);
    expect(idsDeMovimiento(`${UNO}-de-mas`)).toEqual([]);
  });

  it('⛔ y de una lista mezclada sólo sobreviven los válidos', () => {
    expect(idsDeMovimiento(`basura,${UNO},,otra cosa,${DOS}`)).toEqual([UNO, DOS]);
  });

  it('un id repetido se pide una sola vez', () => {
    expect(idsDeMovimiento(`${UNO},${UNO},${DOS}`)).toEqual([UNO, DOS]);
  });

  it('⛔ y hay tope: una lista enorme no se convierte en una consulta que no vuelve', () => {
    const muchos = Array.from({ length: TOPE_MOVIMIENTOS_POR_ID + 50 }, (_, i) =>
      `941e66c9-b5f1-4ac4-8852-${String(i).padStart(12, '0')}`).join(',');
    expect(idsDeMovimiento(muchos)).toHaveLength(TOPE_MOVIMIENTOS_POR_ID);
    expect(idsDeMovimiento(muchos, 3)).toHaveLength(3);
  });

  it('vacío, nulo o sólo comas: ningún id (y el servicio lo trata como «sin filtro»)', () => {
    expect(idsDeMovimiento(undefined)).toEqual([]);
    expect(idsDeMovimiento(null)).toEqual([]);
    expect(idsDeMovimiento('')).toEqual([]);
    expect(idsDeMovimiento(' , , ')).toEqual([]);
  });
});
