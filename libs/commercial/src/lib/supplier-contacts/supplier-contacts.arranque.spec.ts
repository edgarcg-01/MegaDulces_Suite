import 'reflect-metadata';
import { BadRequestException, NotFoundException, RequestMethod } from '@nestjs/common';
import { METHOD_METADATA, PATH_METADATA } from '@nestjs/common/constants';
import { Permission } from '@megadulces/platform-core';
import { ContactosError } from './supplier-contacts.domain';
import { SupplierContactsController } from './supplier-contacts.controller';
import { SupplierContactsModule } from './supplier-contacts.module';
import { SupplierContactsService, traducirContactos } from './supplier-contacts.service';

/**
 * `[PQ.3.32]` C2 — que compile no es que arranque (`#414`): vitest no emite `design:paramtypes`, así que el grafo se lee
 * de los decoradores. El `design:paramtypes` real y el contenedor de Nest los ejerce
 * `database/tests/test-newdb-pq3-32-contactos-api.js` (ts-node con `emitDecoratorMetadata`).
 */
const meta = <T>(clave: string, objetivo: unknown): T[] => (Reflect.getMetadata(clave, objetivo as object) as T[] | undefined) ?? [];
const clavesDe = (h: object): unknown[] => Reflect.getMetadataKeys(h).flatMap((k) => [Reflect.getMetadata(k, h)].flat());

describe('[PQ.3.32] el módulo de contactos arranca', () => {
  it('servicio con 2 dependencias (TenantKnex y TenantContext, ninguna opcional) y controlador con 1', () => {
    expect(SupplierContactsService.length).toBe(2);
    expect(meta('optional:paramtypes', SupplierContactsService)).toEqual([]);
    expect(SupplierContactsController.length).toBe(1);
  });

  it('controlador y servicio en su módulo; todo cuelga de compras/proveedores/contactos', () => {
    expect(meta('controllers', SupplierContactsModule)).toContain(SupplierContactsController);
    expect(meta('providers', SupplierContactsModule)).toContain(SupplierContactsService);
    expect(Reflect.getMetadata(PATH_METADATA, SupplierContactsController)).toBe('compras/proveedores/contactos');
  });
});

describe('[PQ.3.32] cada ruta con su método, su camino y su llave (las de Citas, sin llaves nuevas: DC67)', () => {
  const P = SupplierContactsController.prototype as unknown as Record<string, object>;

  it('leer: GET :codigo, con ver o agendar Citas', () => {
    expect(Reflect.getMetadata(METHOD_METADATA, P['leer'])).toBe(RequestMethod.GET);
    expect(Reflect.getMetadata(PATH_METADATA, P['leer'])).toBe(':codigo');
    const v = clavesDe(P['leer']);
    expect(v).toContain(Permission.COMPRAS_CITAS_VER);
    expect(v).toContain(Permission.COMPRAS_CITAS_AGENDAR);
  });

  it('corregir: PUT :codigo/:papel, SÓLO con agendar Citas', () => {
    expect(Reflect.getMetadata(METHOD_METADATA, P['guardar'])).toBe(RequestMethod.PUT);
    expect(Reflect.getMetadata(PATH_METADATA, P['guardar'])).toBe(':codigo/:papel');
    const v = clavesDe(P['guardar']);
    expect(v).toContain(Permission.COMPRAS_CITAS_AGENDAR);
    expect(v).not.toContain(Permission.COMPRAS_CITAS_VER);
  });
});

describe('[PQ.3.32] los errores del dominio en HTTP', () => {
  it('no_encontrada → 404, inválida → 400, cualquier otro pasa igual', () => {
    expect(() => traducirContactos(new ContactosError('no_encontrada', 'x'))).toThrow(NotFoundException);
    expect(() => traducirContactos(new ContactosError('invalida', 'x'))).toThrow(BadRequestException);
    const otro = new Error('base');
    expect(() => traducirContactos(otro)).toThrow(otro);
  });
});
