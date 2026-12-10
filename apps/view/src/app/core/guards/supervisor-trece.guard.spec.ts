import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting, TestRequest } from '@angular/common/http/testing';
import { ActivatedRouteSnapshot, RouterStateSnapshot, UrlTree, convertToParamMap, provideRouter } from '@angular/router';
import { firstValueFrom, isObservable, Observable } from 'rxjs';
import { supervisorTreceGuard } from './supervisor-trece.guard';
import { AuthService } from '../services/auth.service';
import { PermissionsService } from '../services/permissions.service';
import { Permission } from '../constants/permissions';

/**
 * ⭐⭐ `[ICR.13+13.SUP]` La puerta del panel del 13+13. Espejo del backend `SupervisorOAsignadoGuard`
 * en la capa de rutas: la clave pesada, la de Dirección, o ser el supervisor ASIGNADO a ESTE folio.
 *
 * ⛔ Como todo gate, la mitad del archivo son negativas: sin clave y sin asignación NO entra, y un
 * error de red o un 403 NIEGAN (fail-closed) — nunca «abro porque no pude preguntar».
 */

const FOLIO = '11111111-2222-3333-4444-555555555555';

function montar(o: {
  auth?: boolean;
  claves?: Permission[];
  id?: string | null;
}) {
  TestBed.configureTestingModule({
    providers: [
      provideHttpClient(),
      provideHttpClientTesting(),
      provideRouter([]),
      { provide: AuthService, useValue: { isAuthenticated: o.auth ?? true } },
      { provide: PermissionsService, useValue: { hasAny: (...ks: Permission[]) => (o.claves ?? []).some((c) => ks.includes(c)) } },
    ],
  });
  const http = TestBed.inject(HttpTestingController);
  const route = { paramMap: convertToParamMap({ id: o.id === undefined ? FOLIO : o.id }) } as unknown as ActivatedRouteSnapshot;
  const state = { url: `/almacen/inventory/sessions/${FOLIO}/trece` } as RouterStateSnapshot;
  const res = TestBed.runInInjectionContext(() => supervisorTreceGuard(route, state));
  return { http, res };
}

async function resolver(res: boolean | UrlTree | Observable<boolean | UrlTree>): Promise<boolean | UrlTree> {
  return isObservable(res) ? firstValueFrom(res) : res;
}

afterEach(() => {
  try { TestBed.inject(HttpTestingController).verify({ ignoreCancelled: true }); } catch { /* módulo ya reseteado */ }
  TestBed.resetTestingModule();
});

describe('ICR.13+13.SUP · supervisorTreceGuard', () => {
  it('sin autenticar: manda al login (UrlTree), sin preguntar nada al servidor', async () => {
    const { http, res } = montar({ auth: false });
    expect(await resolver(res)).toBeInstanceOf(UrlTree);
    http.expectNone(() => true);
  });

  it('con SUPERVISAR entra sin preguntar al servidor', async () => {
    const { http, res } = montar({ claves: [Permission.COMMERCIAL_INVENTORY_SUPERVISAR] });
    expect(await resolver(res)).toBe(true);
    http.expectNone(() => true);
  });

  it('con FIRMAR_ACTA (Dirección) entra sin preguntar al servidor', async () => {
    const { http, res } = montar({ claves: [Permission.COMMERCIAL_INVENTORY_FIRMAR_ACTA] });
    expect(await resolver(res)).toBe(true);
    http.expectNone(() => true);
  });

  it('sin clave, pero asignado como supervisor de ESTE folio: entra', async () => {
    const { http, res } = montar({ claves: [] });
    const p = resolver(res);
    const req = http.expectOne((r) => r.url.includes('/commercial/inventory/counts/trece/mios')) as TestRequest;
    req.flush([{ id: FOLIO, papeles: ['supervisor'] }]);
    expect(await p).toBe(true);
  });

  it('⛔ negativa: sin clave y asignado sólo a OTRO folio → al /sin-acceso', async () => {
    const { http, res } = montar({ claves: [] });
    const p = resolver(res);
    http.expectOne((r) => r.url.includes('/trece/mios')).flush([{ id: 'otro-folio', papeles: ['supervisor'] }]);
    expect(await p).toBeInstanceOf(UrlTree);
  });

  it('⛔ negativa: asignado al folio pero sólo como recontador (no supervisor) → al /sin-acceso', async () => {
    const { http, res } = montar({ claves: [] });
    const p = resolver(res);
    http.expectOne((r) => r.url.includes('/trece/mios')).flush([{ id: FOLIO, papeles: ['recounter'] }]);
    expect(await p).toBeInstanceOf(UrlTree);
  });

  it('⛔ fail-closed: si el servidor contesta 403/500, NIEGA (no abre por no poder preguntar)', async () => {
    const { http, res } = montar({ claves: [] });
    const p = resolver(res);
    http.expectOne((r) => r.url.includes('/trece/mios')).flush({ message: 'x' }, { status: 403, statusText: 'Forbidden' });
    expect(await p).toBeInstanceOf(UrlTree);
  });

  it('⛔ sin folio en la URL: niega sin preguntar', async () => {
    const { http, res } = montar({ claves: [], id: null });
    expect(await resolver(res)).toBeInstanceOf(UrlTree);
    http.expectNone(() => true);
  });
});
