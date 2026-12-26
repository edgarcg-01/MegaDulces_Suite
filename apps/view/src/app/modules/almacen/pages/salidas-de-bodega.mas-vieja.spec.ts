import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideRouter } from '@angular/router';
import type { HayUnaMasViejaError, SalidaDeBodega } from '@megadulces/contracts';
import { environment } from '../../../../environments/environment';
import { SalidasDeBodegaComponent } from './salidas-de-bodega.component';

const BASE = `${environment.apiUrl}/commercial/bodega-exits`;

const salidaDeMarzo: SalidaDeBodega = {
  id: '22222222-2222-4222-8222-222222222222', sucursal: '01', sku: 'ZZSB51', nombre: 'DULCE DE PRUEBA FEBRERO Y MARZO',
  unidad: 'CJA', unidad_base: 'PZA', factor: 12, cantidad: 1, piezas: 12, caducidad: '2027-03-31', sin_caducidad: false,
  numero_caja: '4000000203', numero_caja_mas_vieja: '4000000201', dia: '2026-12-21', estado: 'registrada',
  registrada_por: 'ana', registrada_at: '2026-12-21T16:00:00Z', cancelada_por: null, cancelada_at: null, motivo_cancelacion: null,
};

const aviso: HayUnaMasViejaError = {
  codigo: 'HAY_UNA_MAS_VIEJA',
  mensaje: 'En bodega hay una caja más vieja de DULCE DE PRUEBA FEBRERO Y MARZO: la 4000000201 caduca el 28/02/2027, y ésta el 31/03/2027.',
  mas_vieja: { numero: '4000000201', caducidad: '2027-02-28' },
  mas_viejas: 1,
  caducidad_escaneada: '2027-03-31',
};

/** `[SDB.5]` La más vieja primero: el aviso no registra nada; «Sacar esta caja» la saca con la misma llave. */
describe('[SDB.5] Salidas de bodega — la más vieja primero', () => {
  let fx: ComponentFixture<SalidasDeBodegaComponent>;
  let http: HttpTestingController;
  const el = () => fx.nativeElement as HTMLElement;
  const respira = async () => { await new Promise((r) => setTimeout(r, 0)); fx.detectChanges(); await fx.whenStable(); };
  const boton = (texto: string) =>
    [...el().querySelectorAll('button')].find((b) => b.textContent?.trim() === texto) as HTMLButtonElement | undefined;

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

  it('⭐ el aviso de la más vieja dice las dos fechas, no registra nada, y «Sacar esta caja» manda la MISMA llave con skip_older', async () => {
    await escanear('4000000203');
    const primera = http.expectOne(`${BASE}/box`);
    expect(primera.request.body.skip_older).toBeUndefined();
    const llave = primera.request.body.request_key;
    primera.flush(aviso, { status: 409, statusText: 'Conflict' });
    await respira();

    expect(el().textContent).toContain('Hay una caja más vieja');
    expect(el().textContent).toContain('la 4000000201 caduca el 28/02/2027, y ésta el 31/03/2027');
    expect(el().textContent).not.toContain('Registrada');

    boton('Sacar esta caja')!.click();
    await respira();
    const segunda = http.expectOne(`${BASE}/box`);
    expect(segunda.request.body).toMatchObject({ request_key: llave, numero_caja: '4000000203', sucursal: '01', skip_older: true });
    segunda.flush({ salida: salidaDeMarzo, repetido: false, quedan: [{ caducidad: '2027-02-28', cajas: 1 }, { caducidad: null, cajas: 2 }] });
    await respira();

    expect(el().textContent).toContain('Registrada');
    expect(el().textContent).toContain('Salió habiendo una más vieja: caja 4000000201');
    expect(el().textContent).toContain('Con etiqueta quedan en bodega: 1 caja caduca el 28/02/2027 · 2 cajas sin fecha');
    expect(el().textContent).not.toContain('Hay una caja más vieja');
  });

  it('escanear la más vieja quita el aviso y la saca, con una llave nueva', async () => {
    await escanear('4000000203');
    const primera = http.expectOne(`${BASE}/box`);
    const llave = primera.request.body.request_key;
    primera.flush(aviso, { status: 409, statusText: 'Conflict' });
    await respira();

    await escanear('4000000201');
    expect(el().textContent).not.toContain('Hay una caja más vieja');
    const otra = http.expectOne(`${BASE}/box`);
    expect(otra.request.body).toMatchObject({ numero_caja: '4000000201' });
    expect(otra.request.body.request_key).not.toBe(llave);
    expect(otra.request.body.skip_older).toBeUndefined();
    otra.flush({ salida: { ...salidaDeMarzo, numero_caja: '4000000201', caducidad: '2027-02-28', numero_caja_mas_vieja: null }, repetido: false, quedan: [] });
    await respira();
    expect(el().textContent).toContain('Ya no quedan en bodega cajas con etiqueta de este producto.');
  });

  it('«No sacarla» quita el aviso sin registrar nada', async () => {
    await escanear('4000000203');
    http.expectOne(`${BASE}/box`).flush(aviso, { status: 409, statusText: 'Conflict' });
    await respira();
    boton('No sacarla')!.click();
    await respira();
    expect(el().textContent).not.toContain('Hay una caja más vieja');
    http.expectNone(`${BASE}/box`);
  });

  it('al escoger un producto por su código, dice cuántas cajas con etiqueta tiene en bodega', async () => {
    await escanear('7500000000017');
    http.expectOne((r) => r.url === `${BASE}/products`).flush({
      productos: [{ sku: 'ZZSB51', nombre: 'DULCE DE PRUEBA FEBRERO Y MARZO', unidad_base: 'PZA', unidades: [{ unidad: 'PZA', factor: 1, base: true }] }],
      por: 'codigo', has_more: false,
    });
    await respira();
    const req = http.expectOne((r) => r.url === `${BASE}/boxes`);
    expect(req.request.params.get('sku')).toBe('ZZSB51');
    expect(req.request.params.get('sucursal')).toBe('01');
    req.flush({ sucursal: '01', sku: 'ZZSB51', grupos: [{ caducidad: '2027-02-28', cajas: 3 }], total: 3 });
    await respira();
    expect(el().textContent).toContain('Cajas con etiqueta en bodega: 3 cajas caducan el 28/02/2027');
  });
});
