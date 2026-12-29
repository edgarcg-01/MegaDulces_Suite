import { HttpClient, provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { beforeEach, describe, expect, it } from 'vitest';
import { Permission } from '@megadulces/contracts/authz/permissions';
import { PermissionsService } from '@megadulces/ui-web/campo';
import { conCaja, conSesion } from './sesion.guard';
import { sesionInterceptor } from './sesion.interceptor';
import { SesionService, leerPase } from './sesion.service';

/** Un pase como los del servidor: base64 de web, con acentos. */
export const pase = (p: object): string => 'x.' + btoa(String.fromCharCode(...new TextEncoder().encode(JSON.stringify(p)))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '') + '.f';
const LLAVE = { [Permission.STORE_POS_LIBRO_SUBIR]: true };
const armar = () => {
  TestBed.resetTestingModule();
  TestBed.configureTestingModule({ providers: [provideRouter([]), provideHttpClient(withInterceptors([sesionInterceptor])), provideHttpClientTesting()] });
  return { s: TestBed.inject(SesionService), red: TestBed.inject(HttpTestingController), http: TestBed.inject(HttpClient) };
};
const correr = (g: typeof conSesion) => TestBed.runInInjectionContext(() => g({} as never, {} as never));
beforeEach(() => localStorage.clear());

describe('[RD.CAJA.9] la sesión de la app', () => {
  it('lee pases con acentos y con los signos de la versión web', () => {
    const p = { username: 'muñoz?>~ÿÿ', permissions: LLAVE };
    expect(leerPase(pase(p))).toEqual(p); expect(leerPase('roto')).toBeNull(); expect(leerPase(pase({ sub: '1' }))).toBeNull();
  });
  it('entra, guarda y sigue ahí al prender el equipo, con sus permisos', async () => {
    const a = armar(), t = pase({ username: 'vende21', rol: 'vendedor', permissions: LLAVE });
    const e = a.s.entrar('vende21', 'secreta'), r = a.red.expectOne((q) => q.url.endsWith('/auth-mt/login'));
    expect(r.request.body).toEqual({ tenant_slug: 'mega_dulces', username: 'vende21', password: 'secreta' });
    r.flush({ access_token: t }); await e;
    const b = armar();
    expect(b.s.user()?.username).toBe('vende21'); expect(TestBed.inject(PermissionsService).has(Permission.STORE_POS_LIBRO_SUBIR)).toBe(true);
    expect(JSON.stringify({ ...localStorage })).not.toContain('secreta');
  });
  it('si entrar otra vez falla, la sesión que había se queda', async () => {
    localStorage.setItem('ruta.sesion', pase({ username: 'vende21' }));
    const a = armar(), e = a.s.entrar('vende21', 'mala');
    a.red.expectOne((q) => q.url.endsWith('/auth-mt/login')).flush(null, { status: 401, statusText: 'no' });
    await expect(e).rejects.toMatchObject({ status: 401 }); expect(a.s.user()?.username).toBe('vende21');
  });
  it('un 401 no saca a quien vende', () => {
    localStorage.setItem('ruta.sesion', pase({ username: 'vende21' }));
    const a = armar(); let estado = 0;
    a.http.get('/api/algo').subscribe({ error: (e) => { estado = e.status; } });
    a.red.expectOne('/api/algo').flush(null, { status: 401, statusText: 'no' });
    expect(estado).toBe(401); expect(a.s.token()).toBeTruthy();
  });
  it('el pase viaja sólo a la Suite, y ningún otro encabezado propio (el servidor no los acepta desde una app instalada)', () => {
    localStorage.setItem('ruta.sesion', pase({ username: 'vende21' }));
    const a = armar(); a.http.get('/api/algo').subscribe(); a.http.get('https://otro.sitio/api/algo').subscribe();
    const mio = a.red.expectOne('/api/algo').request.headers;
    expect(mio.get('Authorization')).toMatch(/^Bearer x\./);
    expect(mio.keys().filter((k) => !['authorization', 'accept', 'content-type'].includes(k.toLowerCase()))).toEqual([]);
    expect(a.red.expectOne('https://otro.sitio/api/algo').request.headers.has('Authorization')).toBe(false);
  });
  it('sin sesión manda a entrar; sin la llave de la caja, a la cuenta', () => {
    armar(); const url = (x: unknown) => TestBed.inject(Router).serializeUrl(x as never);
    expect(url(correr(conSesion))).toBe('/entrar'); expect(url(correr(conCaja))).toBe('/cuenta');
    localStorage.setItem('ruta.sesion', pase({ username: 'vende21', permissions: LLAVE }));
    armar().s.token(); expect(correr(conSesion)).toBe(true); expect(correr(conCaja)).toBe(true);
  });
});
