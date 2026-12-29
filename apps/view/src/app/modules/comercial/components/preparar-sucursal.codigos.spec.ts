import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import type { CodigoSinProducto, PreparacionDeSucursal } from '@megadulces/contracts';
import { PrepararSucursalComponent } from './preparar-sucursal.component';

/** `[ICR.8E.26]` La lista de códigos sin producto se abre desde la revisión de la sucursal. */
const dato: PreparacionDeSucursal = {
  warehouse_id: 'w1', almacen: 'Yurécuaro', medido_en: '2026-12-28T09:00:00.000Z',
  puntos: [{ clave: 'codigos', estado: 'revisar', titulo: 'Códigos de barras conocidos', detalle: '51 códigos', resuelve: 'Compras' }],
};
const codigo = (i: number, extra: Partial<CodigoSinProducto> = {}): CodigoSinProducto => ({
  codigo: `75010000${i}`, sucursal: 'Yurécuaro', lugar: 'TA035', visto_en: '2026-12-02T18:00:00.000Z', sucursales: 1, producto: null, sku: null, ...extra });

describe('[ICR.8E.26] la lista de códigos sin producto', () => {
  const montar = async () => {
    await TestBed.configureTestingModule({ imports: [PrepararSucursalComponent], providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([])] }).compileComponents();
    const http = TestBed.inject(HttpTestingController);
    const f = TestBed.createComponent(PrepararSucursalComponent);
    f.componentRef.setInput('almacenes', [{ id: 'w1', code: '04', nombre: 'Yurécuaro' }]);
    f.componentRef.setInput('visible', true);
    f.detectChanges();
    await f.whenStable();
    f.componentInstance.elegir('w1');
    http.expectOne((r) => r.url.endsWith('/inventory/preparation/w1')).flush(dato);
    f.detectChanges();
    const tocar = (t: string) => { ([...document.querySelectorAll('button')].find((b) => b.textContent?.includes(t)) as HTMLButtonElement).click(); f.detectChanges(); };
    return { f, http, tocar, texto: () => (document.body.textContent ?? '').replace(/\s+/g, ' '), pedida: () => http.expectOne((r) => r.url.endsWith('/w1/unknown-codes')) };
  };
  afterEach(() => { TestBed.resetTestingModule(); document.body.innerHTML = ''; });

  it('dice el código, dónde se leyó, si salió en varias sucursales y qué producto es si ya se sabe', async () => {
    const { f, http, tocar, texto, pedida } = await montar();
    http.expectNone((r) => r.url.endsWith('/unknown-codes'));
    tocar('Ver los códigos');
    pedida().flush([codigo(1, { sucursales: 2 }), codigo(2, { producto: 'Paleta de fresa', sku: '10245' }), ...Array.from({ length: 49 }, (_, i) => codigo(100 + i))]);
    f.detectChanges();
    expect(texto()).toContain('Mostrando 50 de 51');
    expect(texto()).toContain('Yurécuaro, TA035 · 02/12/2026 · salió en 2 sucursales');
    expect(texto()).toContain('750100002 · Paleta de fresa (10245)');
    tocar('Ver más');
    expect(texto()).toContain('Mostrando 51 de 51');
  });

  it('si no se pudo leer, lo dice y se puede volver a pedir', async () => {
    const { f, tocar, texto, pedida } = await montar();
    tocar('Ver los códigos');
    pedida().flush({ message: 'x' }, { status: 500, statusText: 'x' });
    f.detectChanges();
    expect(document.querySelector('[role=alert]')?.textContent?.trim()).toBeTruthy();
    expect(texto()).not.toContain('Mostrando');
    tocar('Ver los códigos');
    pedida();
  });
});
