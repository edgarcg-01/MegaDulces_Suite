import { describe, expect, it } from 'vitest';
import { tarjetaDelInventario, type ConteoMio, type RecuentoMio } from './tarjeta-del-inventario';

/** `[ICR.FL.E1]` Los momentos de una contadora en la práctica de Padre Hidalgo (2026-12-24), en orden. */
describe('tarjetaDelInventario', () => {
  const conteo = (x: Partial<ConteoMio> = {}): ConteoMio => ({ id: 'f', folio: 'INV-30', warehouse_name: 'Padre Hidalgo', finished: false, is_practice: true, ...x });
  const rec = (x: Partial<RecuentoMio> = {}): RecuentoMio => ({ id: 'f', folio: 'INV-30', sucursal: 'Padre Hidalgo', es_prueba: true, papeles: ['counter'], recounts_ready: 11, racks_open: 0, ...x });

  it('mientras cuenta: Contar, con la sucursal y que es práctica', () => {
    expect(tarjetaDelInventario([conteo()], [])).toMatchObject({ acto: 'contar', titulo: 'Te toca contar en Padre Hidalgo', boton: 'Contar', practica: true, ruta: ['/almacen/inventory/count'] });
  });

  it('⛔ terminó y hay recuentos: Recontar, y ya no ofrece Contar', () => {
    expect(tarjetaDelInventario([conteo({ finished: true })], [rec()])).toMatchObject({ acto: 'recontar', detalle: 'Hay 11 recuentos que puedes hacer', ruta: ['/almacen/inventory/recuento'], principal: true });
  });

  it('⛔ con un servidor anterior (sin `finished` ni números) tampoco manda a contar, y no inventa cuántos hay', () => {
    expect(tarjetaDelInventario([{ folio: 'INV-30' }], [{ id: 'f', folio: 'INV-30', papeles: ['counter'] }])).toMatchObject({ acto: 'recontar', titulo: 'Te toca recontar', detalle: null });
  });

  it('terminó y otra sigue contando: espera, dice qué falta y no llama con color', () => {
    expect(tarjetaDelInventario([conteo({ finished: true })], [rec({ recounts_ready: 0, racks_open: 1 })])).toMatchObject({
      acto: 'esperar', titulo: 'Terminaste de contar en Padre Hidalgo', detalle: 'Todavía hay anaqueles por cerrar. Después pueden salir recuentos para ti.', principal: false,
    });
  });

  it('⛔ el recontador de fuera no contó: no se le dice que terminó de contar', () => {
    expect(tarjetaDelInventario([], [rec({ papeles: ['recounter'], recounts_ready: 0, racks_open: 2 })])?.titulo).toBe('No tienes recuentos pendientes en Padre Hidalgo');
  });

  it('todo hecho: no dice «Tienes recuentos»', () => {
    expect(tarjetaDelInventario([conteo({ finished: true })], [rec({ recounts_ready: 0 })])).toMatchObject({ acto: 'esperar', titulo: 'No tienes recuentos pendientes en Padre Hidalgo', detalle: null, principal: false });
  });

  it('terminó la precaptura y el folio aún no ofrece recontar: la tarjeta no desaparece', () => {
    expect(tarjetaDelInventario([conteo({ finished: true })], [])).toMatchObject({ acto: 'esperar', titulo: 'Terminaste tu parte en Padre Hidalgo' });
  });

  it('con dos folios gana el que tiene recuentos para la persona', () => {
    expect(tarjetaDelInventario([], [rec({ id: 'a', folio: 'A', recounts_ready: 0 }), rec({ id: 'b', folio: 'B', recounts_ready: 2 })])?.folio).toBe('B');
  });

  it('sólo supervisa: su panel', () => {
    expect(tarjetaDelInventario([], [rec({ papeles: ['supervisor'], racks_open: 3 })])).toMatchObject({ acto: 'supervisar', detalle: null, ruta: ['/almacen/inventory/sessions', 'f', 'trece'] });
  });

  it('CONTROL: sin nada, nada', () => expect(tarjetaDelInventario([], [])).toBeNull());
});
