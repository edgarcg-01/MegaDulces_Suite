import 'reflect-metadata';
import { ForbiddenException, type ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { Permission, RolesGuard } from '@megadulces/platform-core';

import { PresaleControlModule } from '../presale-control.module';
import { PresaleReturnsController } from './devoluciones.controller';
import { DevolucionesKepler } from './devoluciones.kepler';
import { DevolucionesService } from './devoluciones.service';

/** `[MCP.72]` Quién puede qué en una devolución, con el guard real. */
type Metodo = 'lista' | 'ticket' | 'registrar' | 'generar' | 'codigoParaDesligar' | 'autorizar' | 'rechazar' | 'cancelar' | 'cerrar';
const REG = Permission.PREVENTA_DEVOLUCION_REGISTRAR;
const AUT = Permission.PREVENTA_DEVOLUCION_AUTORIZAR;
const QUIEN: Record<Metodo, string[]> = {
  lista: [REG, AUT], ticket: [REG], registrar: [REG], autorizar: [REG], generar: [AUT], codigoParaDesligar: [AUT], rechazar: [AUT], cancelar: [REG, AUT], cerrar: [REG, AUT],
};
const contexto = (clase: unknown, metodo: Metodo, role_name: string): ExecutionContext => ({
  getHandler: () => PresaleReturnsController.prototype[metodo],
  getClass: () => clase,
  getType: () => 'http',
  switchToHttp: () => ({ getRequest: () => ({ user: { sub: 'u1', tenant_id: 't1', role_name, username: 'alguien' } }) }),
}) as unknown as ExecutionContext;
const entra = (permisos: Record<string, boolean>, metodo: Metodo, rol = 'cajero', clase: unknown = PresaleReturnsController) =>
  new RolesGuard(new Reflector(), { getPermissionsForUser: async () => permisos, getRolesForUser: async () => [rol] } as never).canActivate(contexto(clase, metodo, rol));

describe('[MCP.72] quién hace qué en una devolución', () => {
  for (const metodo of Object.keys(QUIEN) as Metodo[]) {
    it(`${metodo}: ni el superadmin sin la clave, ni quien sólo cobra`, async () => {
      await expect(entra({}, metodo, 'superadmin')).rejects.toBeInstanceOf(ForbiddenException);
      await expect(entra({ [Permission.PREVENTA_COBRAR_EN_KEPLER]: true, [Permission.PREVENTA_GUIAS_GESTIONAR]: true }, metodo)).rejects.toBeInstanceOf(ForbiddenException);
    });

    for (const clave of [REG, AUT]) {
      it(`${metodo}: sólo con ${clave} ${QUIEN[metodo].includes(clave) ? 'pasa' : 'rebota'}`, async () => {
        const r = entra({ [clave]: true }, metodo);
        await (QUIEN[metodo].includes(clave) ? expect(r).resolves.toBe(true) : expect(r).rejects.toBeInstanceOf(ForbiddenException));
      });
    }
  }

  it('PRUEBA NEGATIVA: sin `@SinGodMode`, el superadmin generaría un código', async () => {
    class SinMarca {}
    await expect(entra({}, 'generar', 'superadmin', SinMarca)).resolves.toBe(true);
  });

  it('el módulo provee todo: si falta uno, la API no arranca', () => {
    const meta = (k: string) => Reflect.getMetadata(k, PresaleControlModule) as unknown[];
    expect(meta('providers')).toEqual(expect.arrayContaining([DevolucionesService, DevolucionesKepler]));
    expect(meta('controllers')).toContain(PresaleReturnsController);
    expect([DevolucionesService.length, DevolucionesKepler.length]).toEqual([4, 1]);
  });
});
