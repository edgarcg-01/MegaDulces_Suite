import { ANY_PERMISSIONS_KEY, PERMISSIONS_KEY } from '@megadulces/platform-core';
import { Permission } from '@megadulces/contracts/authz/permissions';
import { UsersController } from './users.controller';

/**
 * `[AU.42]` `[AU.46]` Las tres lecturas del padrón que alimentan «Por revisar» y «Completar usuarios» existen para
 * ACTUAR sobre ellas: piden USUARIOS_GESTIONAR, no USUARIOS_VER (que tienen, p. ej., las encargadas de sucursal).
 * Se prueba la metadata que lee `RolesGuard`.
 */
const meta = (key: string, handler: string): string[] | undefined =>
  Reflect.getMetadata(key, (UsersController.prototype as unknown as Record<string, object>)[handler]);

describe('[AU.42][AU.46] lecturas del padrón para administrar', () => {
  for (const h of ['duplicadosDelPadron', 'huellaDeCuentas', 'porCompletarDelPadron']) {
    it(`${h} exige USUARIOS_GESTIONAR (y no basta USUARIOS_VER)`, () => {
      expect(meta(PERMISSIONS_KEY, h)).toEqual([Permission.USUARIOS_GESTIONAR]);
      expect(meta(ANY_PERMISSIONS_KEY, h)).toBeUndefined();
    });
  }
});
