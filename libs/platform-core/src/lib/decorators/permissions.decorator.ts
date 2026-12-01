import { SetMetadata } from '@nestjs/common';
import { Permission } from '../constants/permissions';

export const PERMISSIONS_KEY = 'permissions';
/** AND: el rol debe tener TODOS los permisos listados. */
export const RequirePermissions = (...permissions: Permission[]) => SetMetadata(PERMISSIONS_KEY, permissions);

export const ANY_PERMISSIONS_KEY = 'any_permissions';
/**
 * OR: el rol debe tener AL MENOS UNO de los permisos listados. Para endpoints
 * utilitarios que consumen varios módulos (p.ej. lookup de ticket lo usan Tienda
 * y Reparto). Cada módulo aporta su propio permiso sin acoplar al del otro.
 * Combina con @RequirePermissions: si ambos están, deben cumplirse los dos grupos.
 */
export const RequireAnyPermission = (...permissions: Permission[]) => SetMetadata(ANY_PERMISSIONS_KEY, permissions);

export const SIN_GOD_MODE_KEY = 'sin_god_mode';
/**
 * ⭐⭐ `[ICR.M27]` **Acá NO hay god-mode: el permiso se exige por clave, aunque seas superadmin.**
 * Edgar, 2026-12-01: *«en inventarios no existe god mode, sólo para superoot»*.
 *
 * `RolesGuard` deja pasar todo a `admin`/`superadmin` (ver `ability/platform-admin.ts`), y eso es
 * correcto en casi toda la suite: evita el 403 por drift del seed. En el **conteo físico** es un
 * defecto, porque ahí el permiso no sólo abre una pantalla — **define qué puede ver la persona**, y
 * un conteo ciego deja de ser ciego si quien cuenta puede leer el teórico. Con tres de los cuatro
 * participantes del ensayo marcados `superadmin`, el god-mode convertía el doble conteo en teatro.
 *
 * La única excepción que se conserva es la cuenta `superoot`, que es la llave de emergencia del
 * sistema y no la usa nadie para contar.
 *
 * ⛔ Esto NO afloja nada: quita un atajo. Un superadmin que de verdad supervise inventarios tiene
 * que tener `COMMERCIAL_INVENTORY_SUPERVISAR` en su rol, como todos.
 */
export const SinGodMode = () => SetMetadata(SIN_GOD_MODE_KEY, true);

/** La única cuenta que conserva god-mode donde `@SinGodMode()` lo apaga. */
export const CUENTA_LLAVE_MAESTRA = 'superoot';
