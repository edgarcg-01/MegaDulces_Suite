import { TestBed } from '@angular/core/testing';
import { HttpHeaders, HttpResponse, provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { of } from 'rxjs';
import type { LoadGuide } from '@megadulces/contracts';
import { AlmacenPreventaService } from '../almacen-preventa.service';
import { AlmacenPreventaGuiasComponent } from './almacen-preventa-guias.component';

/** `[MCP.61]` La guía sale en el rollo de 80 mm; la carta sólo si se pide. */
describe('[MCP.61] en qué papel sale la guía', () => {
  beforeEach(() => TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting()] }));

  it('el servicio pide ticket si no se dice otra cosa, y carta si se pide', () => {
    const s = TestBed.inject(AlmacenPreventaService), http = TestBed.inject(HttpTestingController);
    s.printGuide('g1').subscribe();
    expect(http.expectOne((r) => r.url.endsWith('/g1/print')).request.params.get('paper')).toBe('ticket');
    s.printGuide('g1', 'letter').subscribe();
    expect(http.expectOne((r) => r.url.endsWith('/g1/print')).request.params.get('paper')).toBe('letter');
    http.verify();
  });

  it('[MCP.62] el comprobante sale en ticket al liquidar y al reimprimir; en carta si se pide', () => {
    const s = TestBed.inject(AlmacenPreventaService), http = TestBed.inject(HttpTestingController);
    s.liquidate({ guide_ids: ['g1'] } as never).subscribe();
    expect(http.expectOne((r) => r.url.endsWith('/liquidate')).request.params.get('paper')).toBe('ticket');
    s.reprintLiquidation('l1').subscribe();
    expect(http.expectOne((r) => r.url.endsWith('/l1/print')).request.params.get('paper')).toBe('ticket');
    s.reprintLiquidation('l1', 'letter').subscribe();
    expect(http.expectOne((r) => r.url.endsWith('/l1/print')).request.params.get('paper')).toBe('letter');
    http.verify();
  });

  it('«Imprimir guía» manda ticket y «En carta» manda carta', () => {
    const api = { printGuide: vi.fn(() => of(new HttpResponse({ body: new Blob(), headers: new HttpHeaders() }))), listGuides: vi.fn(() => of(null)), liquidationPreview: vi.fn(() => of(null)), liquidations: vi.fn(() => of(null)) };
    TestBed.overrideProvider(AlmacenPreventaService, { useValue: new Proxy(api, { get: (o, k) => (o as Record<string | symbol, unknown>)[k] ?? (() => of(null)) }) });
    vi.spyOn(window, 'open').mockReturnValue({ location: { href: '' }, close: vi.fn() } as unknown as Window);
    URL.createObjectURL = vi.fn(() => 'blob:x');
    const c = TestBed.runInInjectionContext(() => new AlmacenPreventaGuiasComponent());
    const g = { id: 'g1', folio: 'GDC-1', status: 'abierta' } as LoadGuide;
    c.imprimir(g);
    c.imprimir(g, 'letter');
    expect(api.printGuide.mock.calls).toEqual([['g1', 'ticket'], ['g1', 'letter']]);
  });
});
