import 'reflect-metadata';
import { ForbiddenException, type ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { CUENTA_LLAVE_MAESTRA, Permission, RolesGuard } from '@megadulces/platform-core';

import { PresaleKeplerTicketController } from './ticket-kepler.controller';

/**
 * `[MCP.40.2.2]` **Cobrar en Kepler sólo lo hace quien tiene la clave** (D15). El guard real (`RolesGuard`, con un `Reflector`
 * real sobre el controlador) deja pasar todo a admin/superadmin salvo donde la clase dice `@SinGodMode()`: sin esa marca,
 * «la clave nace sin repartir» no sería verdad, porque cualquier superadmin cobraría en cuanto se encendiera la 01.
 */

type Usuario = { sub: string; tenant_id: string; role_name: string; username: string };
const CLAVE = Permission.PREVENTA_COBRAR_EN_KEPLER;

const contexto = (clase: unknown, metodo: 'cobrar' | 'preview', user: Usuario): ExecutionContext => ({
  getHandler: () => PresaleKeplerTicketController.prototype[metodo],
  getClass: () => clase,
  getType: () => 'http',
  switchToHttp: () => ({ getRequest: () => ({ user }) }),
}) as unknown as ExecutionContext;

/** El guard con los permisos y roles «frescos» que devolvería la caché de la base. */
const guardia = (permisos: Record<string, boolean>, roles: string[]) =>
  new RolesGuard(new Reflector(), { getPermissionsForUser: async () => permisos, getRolesForUser: async () => roles } as never);

const persona = (role_name: string, username: string): Usuario => ({ sub: 'u1', tenant_id: 't1', role_name, username });

describe('[MCP.40.2.2] «Cobrar en Kepler» no tiene god-mode', () => {
  for (const metodo of ['cobrar', 'preview'] as const) {
    it(`${metodo}: un superadmin SIN la clave rebota`, async () => {
      await expect(guardia({}, ['superadmin']).canActivate(contexto(PresaleKeplerTicketController, metodo, persona('superadmin', 'alguien'))))
        .rejects.toBeInstanceOf(ForbiddenException);
    });
    it(`${metodo}: un admin SIN la clave rebota`, async () => {
      await expect(guardia({}, ['admin']).canActivate(contexto(PresaleKeplerTicketController, metodo, persona('admin', 'alguien'))))
        .rejects.toBeInstanceOf(ForbiddenException);
    });
  }

  it('la cajera CON la clave pasa', async () => {
    await expect(guardia({ [CLAVE]: true }, ['caja']).canActivate(contexto(PresaleKeplerTicketController, 'cobrar', persona('caja', 'cajera'))))
      .resolves.toBe(true);
  });

  it(`${CUENTA_LLAVE_MAESTRA}, la llave de emergencia, conserva el atajo`, async () => {
    await expect(guardia({}, ['superadmin']).canActivate(contexto(PresaleKeplerTicketController, 'cobrar', persona('superadmin', CUENTA_LLAVE_MAESTRA))))
      .resolves.toBe(true);
  });

  it('PRUEBA NEGATIVA: sin la marca en la clase, el mismo superadmin sin la clave SÍ pasaría', async () => {
    class SinMarca {}
    await expect(guardia({}, ['superadmin']).canActivate(contexto(SinMarca, 'cobrar', persona('superadmin', 'alguien'))))
      .resolves.toBe(true);
  });
});
