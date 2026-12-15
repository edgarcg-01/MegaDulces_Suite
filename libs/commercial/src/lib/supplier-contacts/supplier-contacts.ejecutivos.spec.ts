import 'reflect-metadata';
import { ConflictException, RequestMethod } from '@nestjs/common';
import { METHOD_METADATA, PATH_METADATA } from '@nestjs/common/constants';
import { Permission } from '@megadulces/platform-core';
import { SupplierContactsController } from './supplier-contacts.controller';
import {
  choquesDeSucursal, ContactosError, mensajeChoques, ordenarEjecutivos, recordarEjecutivo, type EjecutivoGuardado,
} from './supplier-contacts.domain';
import { traducirContactos } from './supplier-contacts.service';

/**
 * `[PQ.3.33]` Varios ejecutivos por proveedor, cada uno con sus sucursales (anexo C §10.28; DC69–DC72) — el dominio, sin
 * base. El caso del pedido: un proveedor con un ejecutivo para La Piedad y Zamora y otro para Morelia.
 */
const e = (id: string, nombre: string | null, sucursales: string[] = [], o: Partial<EjecutivoGuardado> = {}): EjecutivoGuardado =>
  ({ id, nombre, email: null, whatsapp: null, sucursales, ...o });
const ANA = e('a', 'Ana López', ['01', '02', '03', '04', '05', '06'], { email: 'ana@prov.mx' });
const BETO = e('b', 'Beto Ruiz', ['07', '08'], { whatsapp: '523311112222' });
const QUITADO = e('q', null, []);

describe('[PQ.3.33] recordar a un ejecutivo desde Citas o Visitas', () => {
  it('la misma persona (otro acento y mayúsculas) completa su fila sin borrar lo que tenía', () => {
    const d = recordarEjecutivo([ANA, BETO], { nombre: 'ana lopez', whatsapp: '523399998888' });
    expect(d).toEqual({ accion: 'completar', id: 'a', queda: { nombre: 'ana lopez', email: 'ana@prov.mx', whatsapp: '523399998888' } });
  });

  it('sin ninguno: entra; reusa la fila de uno quitado (no deja filas vacías)', () => {
    expect(recordarEjecutivo([], { nombre: 'Carla Nueva' })).toEqual({ accion: 'agregar', reusar: null, queda: { nombre: 'Carla Nueva', email: null, whatsapp: null } });
    expect(recordarEjecutivo([QUITADO], { nombre: 'Carla Nueva', email: 'carla@prov.mx' }))
      .toEqual({ accion: 'agregar', reusar: 'q', queda: { nombre: 'Carla Nueva', email: 'carla@prov.mx', whatsapp: null } });
  });

  it('otra persona y hay UNO solo: lo reemplaza, como hasta PQ.3.32 (DC58)', () => {
    expect(recordarEjecutivo([ANA, QUITADO], { nombre: 'Carla Nueva' }))
      .toEqual({ accion: 'reemplazar', id: 'a', queda: { nombre: 'Carla Nueva', email: null, whatsapp: null } });
  });

  it('otra persona y hay VARIOS: no se sabe a cuál, no cambia nada (entrar «sin plaza» es DC72, PQ.3.33.1)', () => {
    expect(recordarEjecutivo([ANA, BETO], { nombre: 'Carla Nueva', email: 'carla@prov.mx' })).toEqual({ accion: 'nada' });
  });

  it('sin nombre: con uno solo es el mismo; con varios no se sabe de quién', () => {
    expect(recordarEjecutivo([ANA], { whatsapp: '523300001111' })).toMatchObject({ accion: 'completar', id: 'a' });
    expect(recordarEjecutivo([ANA, BETO], { whatsapp: '523300001111' })).toEqual({ accion: 'nada' });
  });

  it('el único de la ficha no tenía nombre: el que llega es él (lo completa)', () => {
    const sinNombre = e('s', null, ['01'], { email: 'ventas@prov.mx' });
    expect(recordarEjecutivo([sinNombre], { nombre: 'Ana López' }))
      .toEqual({ accion: 'completar', id: 's', queda: { nombre: 'Ana López', email: 'ventas@prov.mx', whatsapp: null } });
  });

  it('nada dicho, o lo mismo que ya está: no cambia nada', () => {
    expect(recordarEjecutivo([ANA], { nombre: '  ', email: '' })).toEqual({ accion: 'nada' });
    expect(recordarEjecutivo([ANA, BETO], { nombre: 'Ana López', email: 'ana@prov.mx' })).toEqual({ accion: 'nada' });
  });
});

describe('[PQ.3.33] una sucursal, un ejecutivo (DC70)', () => {
  it('pedir sucursales que ya atiende OTRO se rechaza nombrando a quién; las propias y las libres no chocan', () => {
    expect(choquesDeSucursal('a', ['01', '07'], [ANA, BETO])).toEqual([{ sucursal: '07', de: 'Beto Ruiz' }]);
    expect(choquesDeSucursal('a', ['01', '02'], [ANA, BETO])).toEqual([]);
    expect(choquesDeSucursal(null, ['00'], [ANA, BETO])).toEqual([]);
  });

  it('un ejecutivo quitado (sin datos) no ocupa sucursales', () => {
    expect(choquesDeSucursal(null, ['01'], [e('q', null, ['01'])])).toEqual([]);
  });

  it('el mensaje dice de quién y nombra las sucursales (nunca su número), en singular y en plural', () => {
    const nombres = new Map([['07', 'Morelia Madero'], ['08', 'Morelia Abastos']]);
    expect(mensajeChoques([{ sucursal: '07', de: 'Beto Ruiz' }], nombres)).toBe('Beto Ruiz ya atiende Morelia Madero: quítasela primero.');
    expect(mensajeChoques([{ sucursal: '07', de: 'Beto Ruiz' }, { sucursal: '08', de: 'Beto Ruiz' }], nombres))
      .toBe('Beto Ruiz ya atiende Morelia Madero y Morelia Abastos: quítaselas primero.');
    expect(mensajeChoques([{ sucursal: '99', de: 'Beto Ruiz' }], nombres)).not.toMatch(/99/);
  });
});

describe('[PQ.3.33] el orden de los ejecutivos en la ficha', () => {
  const orden = ['00', '01', '02', '03', '04', '05', '06', '07', '08'];
  it('por la primera sucursal que atienden; los «sin plaza» al final; los quitados no se listan si hay otros', () => {
    const sin = e('c', 'Carla Nueva', [], { email: 'c@p.mx' });
    expect(ordenarEjecutivos([sin, BETO, QUITADO, ANA], orden).map((x) => x.id)).toEqual(['a', 'b', 'c']);
  });
  it('si todos están quitados, queda uno (el primero que llega: el más reciente)', () => {
    expect(ordenarEjecutivos([QUITADO, e('r', null)], orden).map((x) => x.id)).toEqual(['q']);
  });
});

describe('[PQ.3.33] las rutas nuevas y el 409', () => {
  const P = SupplierContactsController.prototype as unknown as Record<string, object>;
  const claves = (h: object): unknown[] => Reflect.getMetadataKeys(h).flatMap((k) => [Reflect.getMetadata(k, h)].flat());

  it('agregar: POST :codigo/ejecutivos; corregir uno: PUT :codigo/ejecutivos/:id — SÓLO con agendar Citas (DC67)', () => {
    expect(Reflect.getMetadata(METHOD_METADATA, P['agregarEjecutivo'])).toBe(RequestMethod.POST);
    expect(Reflect.getMetadata(PATH_METADATA, P['agregarEjecutivo'])).toBe(':codigo/ejecutivos');
    expect(Reflect.getMetadata(METHOD_METADATA, P['corregirEjecutivo'])).toBe(RequestMethod.PUT);
    expect(Reflect.getMetadata(PATH_METADATA, P['corregirEjecutivo'])).toBe(':codigo/ejecutivos/:id');
    for (const h of [P['agregarEjecutivo'], P['corregirEjecutivo']]) {
      expect(claves(h)).toContain(Permission.COMPRAS_CITAS_AGENDAR);
      expect(claves(h)).not.toContain(Permission.COMPRAS_CITAS_VER);
    }
  });

  it('un choque (conflicto) sale como 409 con su porqué', () => {
    expect(() => traducirContactos(new ContactosError('conflicto', 'La 07 ya la atiende Beto Ruiz: quítasela primero.'))).toThrow(ConflictException);
  });
});
