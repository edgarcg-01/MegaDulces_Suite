import { inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { CanActivateFn, Router } from '@angular/router';
import { catchError, map, of } from 'rxjs';
import { AuthService } from '../services/auth.service';
import { PermissionsService } from '../services/permissions.service';
import { Permission } from '../constants/permissions';
import { loginUrlTree } from '../auth/login-redirect';
import { environment } from '../../../environments/environment';

/**
 * `[IC.27]` **Puerta de la pantalla del contador (`/almacen/inventory/count`).**
 *
 * El equipo de un inventario físico se arma con gente de otras sucursales y de oficinas
 * —promotoras incluidas— que **no tiene `COMMERCIAL_INVENTORY_CONTAR`**: medido en prod el
 * 2026-11-24, 90 de las 263 personas activas son promotoras y ninguna la tiene. Desde que la
 * lista de «quién cuenta» es universal, su llave es **estar asignado al folio**
 * (`ContarOAsignadoGuard` en el API), así que un `permissionGuard(CONTAR)` pelado acá les
 * cerraría la pantalla a la que el propio sistema los acaba de convocar.
 *
 * ⛔ **No afloja nada**: quien no trae la clave pasa SÓLO si el servidor contesta que tiene al
 * menos un folio vivo asignado — la misma verdad que autoriza cada escritura, no una señal
 * local. Un error de red o un 403 **niegan** (fail-closed): más vale mandar a `/sin-acceso` que
 * abrir una pantalla de captura que después rebota en cada escaneo.
 *
 * El costo es una llamada en el `canActivate`, y es la correcta: la pantalla no sirve de nada
 * sin la lista de folios que esa misma llamada devuelve.
 */
export const contarInventarioGuard: CanActivateFn = (_route, state) => {
  const auth = inject(AuthService);
  const perms = inject(PermissionsService);
  const router = inject(Router);
  const http = inject(HttpClient);

  if (!auth.isAuthenticated) return loginUrlTree(router, state.url, 'required');

  // Quien trae la clave entra sin preguntarle nada al servidor (es el camino de siempre).
  if (perms.has(Permission.COMMERCIAL_INVENTORY_CONTAR)) return true;

  const denegado = router.createUrlTree(['/sin-acceso'], {
    queryParams: { from: state.url, perm: Permission.COMMERCIAL_INVENTORY_CONTAR },
  });

  return http
    .get<unknown[]>(`${environment.apiUrl}/commercial/inventory/counts/mine`)
    .pipe(
      map((folios) => (Array.isArray(folios) && folios.length > 0 ? true : denegado)),
      catchError(() => of(denegado)),
    );
};
