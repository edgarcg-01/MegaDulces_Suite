import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideRouter } from '@angular/router';
import type { SalidaDeBodega } from '@megadulces/contracts';
import { environment } from '../../../../environments/environment';
import { SalidasDeBodegaComponent } from './salidas-de-bodega.component';

const BASE = `${environment.apiUrl}/commercial/bodega-exits`;

const salidaDeCaja: SalidaDeBodega = {
  id: '11111111-1111-4111-8111-111111111111', sucursal: '01', sku: 'ZZSB41', nombre: 'DULCE DE PRUEBA CAJAS', unidad: 'CJA',
  unidad_base: 'PZA', factor: 24, cantidad: 1, piezas: 24, caducidad: '2027-03-31', sin_caducidad: false,
  numero_caja: '4000000123', dia: '2026-12-20', estado: 'registrada', registrada_por: 'ana', registrada_at: '2026-12-20T23:00:00Z',
  cancelada_por: null, cancelada_at: null, motivo_cancelacion: null,
};

/** `[SDB.4]` Escanear la etiqueta de una caja registra su salida en ese momento, sin pedir nada más. */
describe('[SDB.4] Salidas de bodega — la etiqueta de una caja', () => {
  let fx: ComponentFixture<SalidasDeBodegaComponent>;
  let http: HttpTestingController;
  const el = () => fx.nativeElement as HTMLElement;
  const respira = async () => { await new Promise((r) => setTimeout(r, 0)); fx.detectChanges(); await fx.whenStable(); };

  const escanear = async (texto: string) => {
    fx.componentInstance.texto.set(texto);
    void fx.componentInstance.buscar();
    await respira();
  };

  beforeEach(async () => {
    TestBed.configureTestingModule({
      imports: [SalidasDeBodegaComponent],
      providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([])],
    });
    http = TestBed.inject(HttpTestingController);
    fx = TestBed.createComponent(SalidasDeBodegaComponent);
    fx.detectChanges();
    http.expectOne(`${BASE}/branches`).flush({ sucursales: [{ codigo: '01', nombre: 'Padre Hidalgo' }], puede_registrar: true });
    await respira();
  });

  afterEach(() => http.verify());

  it('⭐ la etiqueta de la caja registra la salida con la caja, sin buscar el producto ni pedir cantidad o caducidad', async () => {
    await escanear('4000000123');
    const req = http.expectOne(`${BASE}/box`);
    expect(req.request.method).toBe('POST');
    expect(req.request.body).toMatchObject({ sucursal: '01', numero_caja: '4000000123' });
    expect(req.request.body.request_key).toMatch(/^[0-9a-f-]{36}$/);
    http.expectNone((r) => r.url.startsWith(`${BASE}/products`));
    req.flush({ salida: salidaDeCaja, repetido: false });
    await respira();

    expect(el().textContent).toContain('Registrada');
    expect(el().textContent).toContain('Caja 4000000123');
    expect(el().textContent).toContain('DULCE DE PRUEBA CAJAS');
    // Sigue en el escaneo, listo para la siguiente caja: no abrió la captura de cantidad.
    expect(el().querySelector('app-cantidad-contada')).toBeNull();
    expect(fx.componentInstance.texto()).toBe('');
  });

  it('si la caja ya salió, lo dice y sigue en el escaneo', async () => {
    await escanear('4000000123');
    http.expectOne(`${BASE}/box`).flush(
      { message: 'La caja 4000000123 ya salió el 20/12 a las 17:05; la registró ana.' },
      { status: 409, statusText: 'Conflict' },
    );
    await respira();
    expect(el().textContent).toContain('ya salió el 20/12 a las 17:05; la registró ana');
    expect(el().querySelector('app-cantidad-contada')).toBeNull();
  });

  it('un código de producto sigue buscando el producto, como antes', async () => {
    await escanear('7500000000017');
    http.expectNone(`${BASE}/box`);
    const req = http.expectOne((r) => r.url === `${BASE}/products`);
    expect(req.request.params.get('q')).toBe('7500000000017');
    req.flush({ productos: [], por: null, has_more: false });
    await respira();
  });
});
