import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ComercialService, type SellOutParams } from './comercial.service';

/**
 * `[MKT.61]` La descarga del sell-out manda la UNIDAD elegida en pantalla. Sin el parámetro, el
 * servidor arma el archivo en cajas aunque la pantalla se lea en la unidad del ERP.
 */
describe('[MKT.61] sellOutDownload manda la unidad', () => {
  let svc: ComercialService;
  let http: HttpTestingController;
  const base: SellOutParams = { from: '2026-11-01', to: '2026-11-30', brand_id: 'b1', measure: 'cajas' };

  beforeEach(() => {
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting()] });
    svc = TestBed.inject(ComercialService);
    http = TestBed.inject(HttpTestingController);
  });
  afterEach(() => http.verify());

  it('con «Unidad del ERP» viaja unidad=base', () => {
    svc.sellOutDownload({ ...base, unidad: 'base' }, 'xlsx').subscribe();
    const req = http.expectOne((r) => r.url.endsWith('/analytics/sell-out.xlsx'));
    expect(req.request.params.get('unidad')).toBe('base');
    expect(req.request.params.get('measure')).toBe('cajas');
    req.flush(new Blob());
  });

  it('[MKT.66] lo marcado en «Agregar al Excel» viaja como extras=csv', () => {
    svc.sellOutDownload({ ...base, extras: ['vendedores', 'clientes'] }, 'xlsx').subscribe();
    const req = http.expectOne((r) => r.url.endsWith('/analytics/sell-out.xlsx'));
    expect(req.request.params.get('extras')).toBe('vendedores,clientes');
    req.flush(new Blob());
  });

  it('[MKT.66] sin nada marcado no viaja extras: el reporte de siempre', () => {
    svc.sellOutDownload({ ...base, extras: [] }, 'xlsx').subscribe();
    const req = http.expectOne((r) => r.url.endsWith('/analytics/sell-out.xlsx'));
    expect(req.request.params.has('extras')).toBe(false);
    req.flush(new Blob());
  });

  it('con «Cajas» no viaja nada: el servidor conserva su default', () => {
    svc.sellOutDownload({ ...base, unidad: 'caja' }, 'pdf').subscribe();
    const req = http.expectOne((r) => r.url.endsWith('/analytics/sell-out.pdf'));
    expect(req.request.params.has('unidad')).toBe(false);
    req.flush(new Blob());
  });
});
