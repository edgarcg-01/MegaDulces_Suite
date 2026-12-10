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
 * ⭐⭐ `[ICR.13+13.SUP]` **Puerta del panel del 13+13 (`/almacen/inventory/sessions/:id/trece`).**
 *
 * Edgar (2026-12-08): abrir folios y estar asignado son actos distintos. El panel —donde el
 * supervisor del folio hace el tercer conteo a ciegas y, si es el capitán, firma el acta— lo abre
 * **quien está asignado como supervisor de ESE folio**, no sólo quien tiene la clave pesada
 * `SUPERVISAR`. El capitán natural es el encargado de la tienda, cuyo rol no la trae (medido:
 * 4 de 5 líderes de La Piedad quedaban afuera). Espejo del contador (`contarInventarioGuard`).
 *
 * El panel es CIEGO (no trae cantidades ni teórico), así que abrirlo por asignación no enseña
 * nada sensible; `SUPERVISAR` sigue siendo la llave del teórico y la reconciliación.
 *
 * ⛔ **No afloja nada**: quien no trae `SUPERVISAR` ni `FIRMAR_ACTA` pasa SÓLO si el servidor
 * contesta que es supervisor de ESTE folio (`trece/mios`, la misma verdad que autoriza cada
 * escritura). Un error de red o un 403 **niegan** (fail-closed).
 */
export const supervisorTreceGuard: CanActivateFn = (route, state) => {
  const auth = inject(AuthService);
  const perms = inject(PermissionsService);
  const router = inject(Router);
  const http = inject(HttpClient);

  if (!auth.isAuthenticated) return loginUrlTree(router, state.url, 'required');

  // Quien trae la clave pesada o la de Dirección entra sin preguntarle nada al servidor.
  if (perms.hasAny(Permission.COMMERCIAL_INVENTORY_SUPERVISAR, Permission.COMMERCIAL_INVENTORY_FIRMAR_ACTA)) return true;

  const countId = route.paramMap.get('id');
  const denegado = router.createUrlTree(['/sin-acceso'], {
    queryParams: { from: state.url, perm: Permission.COMMERCIAL_INVENTORY_SUPERVISAR },
  });
  if (!countId) return denegado;

  return http
    .get<{ id: string; papeles: string[] }[]>(`${environment.apiUrl}/commercial/inventory/counts/trece/mios`)
    .pipe(
      map((folios) =>
        Array.isArray(folios) && folios.some((f) => f.id === countId && (f.papeles ?? []).includes('supervisor'))
          ? true
          : denegado,
      ),
      catchError(() => of(denegado)),
    );
};
