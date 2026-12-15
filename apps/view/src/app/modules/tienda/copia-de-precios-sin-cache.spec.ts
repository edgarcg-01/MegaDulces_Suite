import { TestBed } from '@angular/core/testing';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideHttpClient } from '@angular/common/http';
import { VERIFICADOR_SNAPSHOT_FORMATO } from '@megadulces/contracts';
import { OfflineDatabaseService } from '../../core/services/offline-database.service';
import { REFRESCO_COPIA_CAJA_MS, VerificadorService } from './verificador.service';

/**
 * `[PDV.AUT.1]` La copia de precios se baja SALTANDO el service worker. El grupo `verificador-catalogo` de
 * `ngsw-config.json` la guarda hasta 12 h con la estrategia `performance`: sin `ngsw-bypass`, el refresco de cada
 * 30 min de la caja recibía la misma copia vieja y la guardaba como recién bajada. Medido en prod el 2026-12-15.
 */
const COPIA = {
  v: VERIFICADOR_SNAPSHOT_FORMATO, total: 1, sucursal: '04', generado: '2026-12-15T16:00:00.000Z',
  productos: [{ c: '17083', b: ['7501030459736'], n: 'PALETA PAYASO', u: [{ u: 'PZA', p: 18.5, s: 15.95 }], t: [16, 8] as [number, number] }],
};

describe('[PDV.AUT.1] la copia de precios no sale del caché del service worker', () => {
  let svc: VerificadorService;
  let http: HttpTestingController;
  const guardado = new Map<string, any>();
  const offline = {
    guardarSnapshotPrecios: async (s: string, datos: unknown) => { guardado.set(s, { datos, ultima_sincronizacion: new Date().toISOString() }); },
    getSnapshotPrecios: async (s: string) => guardado.get(s),
  };

  beforeEach(() => {
    guardado.clear();
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting(), VerificadorService, { provide: OfflineDatabaseService, useValue: offline }],
    });
    svc = TestBed.inject(VerificadorService);
    http = TestBed.inject(HttpTestingController);
  });
  afterEach(() => http.verify());

  it('la descarga manda ngsw-bypass', async () => {
    const p = new Promise((ok) => svc.descargarSnapshot('04').subscribe(ok));
    const req = http.expectOne((q) => q.url.endsWith('/kp/precios-todos'));
    expect(req.request.headers.has('ngsw-bypass')).toBe(true);
    req.flush(COPIA);
    await p;
  });

  it('el refresco de cada 30 min de la caja también lo manda', async () => {
    guardado.set('04', { datos: COPIA, ultima_sincronizacion: new Date(Date.now() - 31 * 60_000).toISOString() });
    const p = new Promise((ok) => svc.asegurarSnapshot('04', REFRESCO_COPIA_CAJA_MS).subscribe(ok));
    await new Promise((r) => setTimeout(r, 0));
    const req = http.expectOne((q) => q.url.endsWith('/kp/precios-todos'));
    expect(req.request.headers.has('ngsw-bypass')).toBe(true);
    req.flush({ ...COPIA, generado: new Date().toISOString() });
    await p;
  });
});
