import { inject } from '@angular/core';
import { CanActivateFn, Router } from '@angular/router';
import { Permission } from '@megadulces/contracts/authz/permissions';
import { PermissionsService } from '@megadulces/ui-web/campo';
import { SesionService } from './sesion.service';

export const conSesion: CanActivateFn = () => (inject(SesionService).token() ? true : inject(Router).parseUrl('/entrar'));

/** Sin la llave de la caja se queda en «Tu cuenta», que dice qué falta. */
export const conCaja: CanActivateFn = () => (inject(PermissionsService).has(Permission.STORE_POS_LIBRO_SUBIR) ? true : inject(Router).parseUrl('/cuenta'));
