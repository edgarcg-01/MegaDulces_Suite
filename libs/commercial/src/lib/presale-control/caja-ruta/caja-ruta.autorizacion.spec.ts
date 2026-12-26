import 'reflect-metadata';
import { ForbiddenException, type ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { Permission, RolesGuard } from '@megadulces/platform-core';

import { PresaleControlModule } from '../presale-control.module';
import { PresaleRegisterController } from './caja-ruta.controller';
import { CajaRutaService } from './caja-ruta.service';
import { KeplerAperturaCajaSinkAdapter } from './kepler-apertura-caja-sink.adapter';

/** `[MCP.71]` D-71.2: abrir la caja pide su propia clave, y nadie la tiene por ser administrador. Con el guard real. */
const contexto = (clase: unknown, metodo: 'estado' | 'abrir', role_name: string): ExecutionContext => ({
  getHandler: () => PresaleRegisterController.prototype[metodo],
  getClass: () => clase,
  getType: () => 'http',
  switchToHttp: () => ({ getRequest: () => ({ user: { sub: 'u1', tenant_id: 't1', role_name, username: 'alguien' } }) }),
}) as unknown as ExecutionContext;

const guardia = (permisos: Record<string, boolean>, rol: string) =>
  new RolesGuard(new Reflector(), { getPermissionsForUser: async () => permisos, getRolesForUser: async () => [rol] } as never);

describe('[MCP.71] quién abre la caja', () => {
  for (const metodo of ['estado', 'abrir'] as const) {
    it.each(['superadmin', 'admin'])(`${metodo}: un %s SIN la clave rebota`, async (rol) => {
      await expect(guardia({}, rol).canActivate(contexto(PresaleRegisterController, metodo, rol))).rejects.toBeInstanceOf(ForbiddenException);
    });

    it(`${metodo}: poder COBRAR no es poder abrir`, async () => {
      await expect(guardia({ [Permission.PREVENTA_COBRAR_EN_KEPLER]: true }, 'cajero').canActivate(contexto(PresaleRegisterController, metodo, 'cajero')))
        .rejects.toBeInstanceOf(ForbiddenException);
    });

    it(`${metodo}: la encargada CON la clave pasa`, async () => {
      await expect(guardia({ [Permission.PREVENTA_ABRIR_CAJA_KEPLER]: true }, 'encargado_tienda')
        .canActivate(contexto(PresaleRegisterController, metodo, 'encargado_tienda'))).resolves.toBe(true);
    });
  }

  it('PRUEBA NEGATIVA: sin `@SinGodMode`, el superadmin sin la clave SÍ pasaría', async () => {
    class SinMarca {}
    await expect(guardia({}, 'superadmin').canActivate(contexto(SinMarca, 'abrir', 'superadmin'))).resolves.toBe(true);
  });

  it('el módulo provee el servicio, el escritor y la ruta: si falta uno, la API no arranca', () => {
    const meta = (k: string) => Reflect.getMetadata(k, PresaleControlModule) as unknown[];
    expect(meta('providers')).toEqual(expect.arrayContaining([CajaRutaService, KeplerAperturaCajaSinkAdapter]));
    expect(meta('controllers')).toContain(PresaleRegisterController);
    expect([CajaRutaService.length, KeplerAperturaCajaSinkAdapter.length]).toEqual([4, 0]);
  });
});
