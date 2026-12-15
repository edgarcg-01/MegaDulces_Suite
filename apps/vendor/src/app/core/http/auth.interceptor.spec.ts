import { TestBed } from '@angular/core/testing';
import { signal } from '@angular/core';
import { HttpClient, provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { Router } from '@angular/router';
import { authInterceptor } from './auth.interceptor';
import { AuthService } from '../services/auth.service';
import { TelemetriaService } from '../telemetria/telemetria.service';
import { environment } from '../../../environments/environment';

/**
 * `[VTK.29]` El interceptor con un servidor de mentira.
 *
 * Se cuida, con su negativa:
 *  - un 401 saca UNA vez (varias peticiones en vuelo dan 401 juntas) y el login sabe a dónde volver;
 *  - el portal B2B conserva su propio login;
 *  - el 401 del LOGIN es «contraseña equivocada»: no cierra sesión ni redirige;
 *  - un 404 no cierra sesión;
 *  - el reporte de telemetría sale SIN token y una falla al reportar no dispara otro 401.
 */
function montar(urlActual = '/vendor/order/abc') {
  const router = {
    url: urlActual,
    navigate: vi.fn(async (cmd: string[], extras?: { queryParams?: Record<string, string> }) => {
      const qs = new URLSearchParams(extras?.queryParams ?? {}).toString();
      router.url = cmd[0] + (qs ? `?${qs}` : '');
      return true;
    }),
  };
  const usuario = signal<Record<string, unknown> | null>({
    sub: 'u-1',
    tenant_id: 't-1',
    iat: Math.floor(Date.now() / 1000) - 12 * 3600,
    exp: Math.floor(Date.now() / 1000) - 120,
  });
  const auth = { token: signal<string | null>('tok'), user: usuario, logout: vi.fn() };
  TestBed.configureTestingModule({
    providers: [
      provideHttpClient(withInterceptors([authInterceptor])),
      provideHttpClientTesting(),
      { provide: Router, useValue: router },
      { provide: AuthService, useValue: auth },
    ],
  });
  return {
    http: TestBed.inject(HttpClient),
    srv: TestBed.inject(HttpTestingController),
    tele: TestBed.inject(TelemetriaService),
    router,
    auth,
  };
}

const API = environment.apiUrl;
const nada = () => void 0;

describe('authInterceptor', () => {
  afterEach(() => TestBed.resetTestingModule());

  it('pone el token en las peticiones de la app, no en el login', () => {
    const { http, srv } = montar();
    http.get(`${API}/commercial/price-lists`).subscribe({ error: nada });
    expect(srv.expectOne(`${API}/commercial/price-lists`).request.headers.get('Authorization')).toBe('Bearer tok');
    http.post(`${API}/auth-mt/login`, {}).subscribe({ error: nada });
    expect(srv.expectOne(`${API}/auth-mt/login`).request.headers.has('Authorization')).toBe(false);
  });

  it('401 a media captura: cierra sesión UNA vez y el login sabe a dónde volver', () => {
    const { http, srv, router, auth } = montar('/vendor/order/abc');
    http.get(`${API}/commercial/price-lists`).subscribe({ error: nada });
    http.get(`${API}/vendor/presale-status/unseen`).subscribe({ error: nada });
    srv.expectOne(`${API}/commercial/price-lists`).flush({}, { status: 401, statusText: 'Unauthorized' });
    srv.expectOne(`${API}/vendor/presale-status/unseen`).flush({}, { status: 401, statusText: 'Unauthorized' });
    expect(auth.logout).toHaveBeenCalledTimes(1);
    expect(router.navigate).toHaveBeenCalledTimes(1);
    expect(router.navigate).toHaveBeenCalledWith(['/login'], { queryParams: { vence: '1', volver: '/vendor/order/abc' } });
  });

  it('401 en el portal B2B: a /portal/login, como antes', () => {
    const { http, srv, router } = montar('/portal/catalogo');
    http.get(`${API}/commercial/x`).subscribe({ error: nada });
    srv.expectOne(`${API}/commercial/x`).flush({}, { status: 401, statusText: 'Unauthorized' });
    expect(router.navigate).toHaveBeenCalledWith(['/portal/login'], { queryParams: {} });
  });

  it('NEGATIVA: el 401 del login es contraseña equivocada — ni logout ni redirect', () => {
    const { http, srv, router, auth } = montar('/login');
    http.post(`${API}/auth-mt/login`, {}).subscribe({ error: nada });
    srv.expectOne(`${API}/auth-mt/login`).flush({}, { status: 401, statusText: 'Unauthorized' });
    expect(auth.logout).not.toHaveBeenCalled();
    expect(router.navigate).not.toHaveBeenCalled();
  });

  it('NEGATIVA: un 404 no cierra la sesión', () => {
    const { http, srv, auth } = montar();
    http.get(`${API}/commercial/customers/x`).subscribe({ error: nada });
    srv.expectOne(`${API}/commercial/customers/x`).flush({}, { status: 404, statusText: 'Not Found' });
    expect(auth.logout).not.toHaveBeenCalled();
  });

  it('el 401 se reporta en el acto, SIN token, atribuido y con la duración real de la sesión', () => {
    const { http, srv } = montar('/vendor/order/abc');
    http.get(`${API}/commercial/price-lists`).subscribe({ error: nada });
    srv.expectOne(`${API}/commercial/price-lists`).flush({}, { status: 401, statusText: 'Unauthorized' });
    const rep = srv.expectOne(`${API}/telemetry/portal`);
    expect(rep.request.headers.has('Authorization')).toBe(false);
    expect(rep.request.body.user_id).toBe('u-1');
    expect(rep.request.body.tenant_id).toBe('t-1');
    const [e] = rep.request.body.events;
    expect(e).toMatchObject({ kind: 'error', name: 'sesion_vencida', env: 'vendor' });
    expect(String(e.url ?? '')).not.toMatch(/[0-9a-f]{8}-[0-9a-f]{4}-/i);
    expect(e.props).toMatchObject({ ruta: 'commercial/price-lists', status: 401, horas_de_sesion: 12 });
    expect(e.props.vencio_hace_min).toBeGreaterThanOrEqual(2);
    // NEGATIVA: si el reporte mismo falla, no se cierra sesión otra vez ni hay bucle.
    rep.flush({}, { status: 401, statusText: 'Unauthorized' });
    srv.expectNone(`${API}/telemetry/portal`);
  });

  it('el 429 del login SÍ se reporta (es la mitad de «no puedo entrar»)', () => {
    vi.useFakeTimers();
    try {
      const { http, srv, tele } = montar('/login');
      http.post(`${API}/auth-mt/login`, {}).subscribe({ error: nada });
      srv.expectOne(`${API}/auth-mt/login`).flush({}, { status: 429, statusText: 'Too Many Requests' });
      tele.enviarYa();
      const rep = srv.expectOne(`${API}/telemetry/portal`);
      expect(rep.request.body.events[0]).toMatchObject({ name: 'login_limite_de_peticiones' });
    } finally {
      vi.useRealTimers();
    }
  });

  it('[VTK.31] un 504 SIN cuerpo (sin red) se reporta como sin respuesta, no como falla del servidor', () => {
    const { http, srv, tele } = montar();
    http.get(`${API}/stores/version`).subscribe({ error: nada });
    srv.expectOne(`${API}/stores/version`).flush(null, { status: 504, statusText: 'Gateway Timeout' });
    tele.enviarYa();
    expect(srv.expectOne(`${API}/telemetry/portal`).request.body.events[0]).toMatchObject({ name: 'sin_respuesta' });
  });

  it('NEGATIVA: un 504 CON mensaje del servidor sí es falla del servidor', () => {
    const { http, srv, tele } = montar();
    http.get(`${API}/stores/version`).subscribe({ error: nada });
    srv.expectOne(`${API}/stores/version`).flush({ message: 'timeout de la consulta' }, { status: 504, statusText: 'Gateway Timeout' });
    tele.enviarYa();
    expect(srv.expectOne(`${API}/telemetry/portal`).request.body.events[0]).toMatchObject({ name: 'servidor_fallo' });
  });

  it('NEGATIVA: un 404 NO se reporta', () => {
    const { http, srv, tele } = montar();
    http.get(`${API}/commercial/customers/x`).subscribe({ error: nada });
    srv.expectOne(`${API}/commercial/customers/x`).flush({}, { status: 404, statusText: 'Not Found' });
    tele.enviarYa();
    srv.expectNone(`${API}/telemetry/portal`);
  });
});
