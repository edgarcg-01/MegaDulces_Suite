import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { type CopiaMiRuta, esCopiaDeHoy, esCopiaValida, fechaCorta, filasDeHistorial } from './mi-ruta-copia';
import { VendorService } from './vendor.service';
import { PortalService } from '../portal/portal.service';
import { AuthService } from '../../core/services/auth.service';
import { OfflineDatabaseService } from '../../core/services/offline-database.service';

/** `[VTK.24]` La regla de la copia de «Mi ruta»: sólo la de hoy (CDMX) y con forma de copia. */
describe('mi-ruta-copia', () => {
  const ahora = new Date('2026-11-16T18:00:00.000Z'); // 12:00 en CDMX

  it('la copia de esta mañana sirve', () => {
    expect(esCopiaDeHoy('2026-11-16T14:42:00.000Z', ahora)).toBe(true); // 08:42 CDMX
  });

  it('⛔ [negativa] la de anoche NO sirve aunque en UTC ya sea «hoy»', () => {
    // 23:30 del 15 en CDMX = 05:30 del 16 en UTC: el día que cuenta es el de CDMX.
    expect(esCopiaDeHoy('2026-11-16T05:30:00.000Z', ahora)).toBe(false);
  });

  it('⛔ [negativa] sin fecha o con fecha ilegible no sirve', () => {
    expect(esCopiaDeHoy(null, ahora)).toBe(false);
    expect(esCopiaDeHoy('no-es-fecha', ahora)).toBe(false);
  });

  it('sólo se pinta lo que trae las dos listas', () => {
    expect(esCopiaValida({ home: [], today: [] })).toBe(true);
    expect(esCopiaValida({ home: [] })).toBe(false);
    expect(esCopiaValida(null)).toBe(false);
  });

  it('dice el día de una copia vieja en corto', () => {
    expect(fechaCorta('2026-11-15T20:00:00.000Z')).toBe('dom 15 de nov');
    expect(fechaCorta('no-es-fecha')).toBe('');
  });
});

describe('[VTK.24] filasDeHistorial: la copia de otro día, dicha en pasado', () => {
  const copia = {
    home: [
      { id: 'c1', code: 'C1', name: 'ABARROTES DEMO', ordered_today: true, visited_today: true },
      { id: 'c2', code: 'C2', name: 'MISCELANEA LUPITA', ordered_today: false, visited_today: true },
      { id: 'c3', code: 'C3', name: 'TIENDA DON BETO', ordered_today: false, visited_today: false },
    ],
    today: [{ customer_id: 'c1', status: 'confirmed', total: '1520.5' }],
  } as unknown as CopiaMiRuta;
  const dinero = (n: number) => `$${n.toFixed(2)}`;

  it('cada cliente con lo que pasó ese día', () => {
    expect(filasDeHistorial(copia, dinero)).toEqual([
      { id: 'c1', nombre: 'ABARROTES DEMO', clave: 'C1', texto: 'Pidió $1520.50', icono: 'pi-check' },
      { id: 'c2', nombre: 'MISCELANEA LUPITA', clave: 'C2', texto: 'Visitado, sin cerrar', icono: 'pi-map-marker' },
      { id: 'c3', nombre: 'TIENDA DON BETO', clave: 'C3', texto: 'Sin visita', icono: null },
    ]);
  });

  it('⛔ [negativa] ningún renglón dice «hoy»: no es la ruta de hoy', () => {
    for (const f of filasDeHistorial(copia, dinero)) expect(f.texto.toLowerCase()).not.toContain('hoy');
  });
});

describe('[VTK.24] VendorService.home() salta el service worker', () => {
  afterEach(() => TestBed.resetTestingModule());

  it('pide Mi ruta con ngsw-bypass (como parámetro: un encabezado propio pediría preflight de CORS)', () => {
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: PortalService, useValue: {} },
        { provide: AuthService, useValue: { user: () => ({ sub: 'u1' }) } },
        { provide: OfflineDatabaseService, useValue: {} },
      ],
    });
    TestBed.inject(VendorService).home().subscribe();
    const req = TestBed.inject(HttpTestingController).expectOne((r) => r.url.endsWith('/commercial/vendor-routes/home'));
    expect(req.request.params.get('ngsw-bypass')).toBe('true');
    expect(req.request.headers.has('ngsw-bypass')).toBe(false);
    req.flush([]);
  });
});
