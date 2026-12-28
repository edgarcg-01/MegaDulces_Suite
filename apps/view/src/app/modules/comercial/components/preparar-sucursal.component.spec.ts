import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import type { EstadoDePreparacion, PreparacionDeSucursal } from '@megadulces/contracts';
import { PrepararSucursalComponent, veredictoDePreparacion } from './preparar-sucursal.component';

/** `[ICR.8E.24]` «¿Está lista para contarse?»: primero lo que falta, con quién lo resuelve; nada sin medir sale como listo. */
const punto = (clave: PreparacionDeSucursal['puntos'][number]['clave'], estado: EstadoDePreparacion) => ({
  clave, estado, titulo: `Título ${clave}`, detalle: `Detalle ${clave}`, resuelve: estado === 'listo' ? null : `Resuelve ${clave}` });
const dato = (...puntos: PreparacionDeSucursal['puntos']): PreparacionDeSucursal => ({ warehouse_id: 'w1', almacen: 'Yurécuaro', medido_en: '2026-12-28T09:00:00.000Z', puntos });

describe('[ICR.8E.24] el veredicto', () => {
  it('lista sólo si todo está listo', () => {
    expect(veredictoDePreparacion(dato(punto('mapa', 'listo')))).toMatchObject({ estado: 'listo', texto: 'Lista para contar' });
    expect(veredictoDePreparacion(dato(punto('mapa', 'listo'), punto('sin_lugar', 'revisar')))).toMatchObject({ estado: 'revisar', texto: 'Se puede contar' });
    expect(veredictoDePreparacion(dato(punto('real', 'falta'), punto('sin_lugar', 'revisar'))).texto).toBe('Falta 1 cosa para poder contar');
  });
  it('⛔ con algo sin medir no dice «lista» ni «se puede contar»', () => {
    const v = veredictoDePreparacion(dato(punto('mapa', 'listo'), punto('entradas', 'no_medido')));
    expect(v.estado).toBe('no_medido');
    expect(v.texto).toBe('No se pudo revisar completa');
  });
});

describe('[ICR.8E.24] la pantalla', () => {
  let http: HttpTestingController;
  const montar = async () => {
    await TestBed.configureTestingModule({ imports: [PrepararSucursalComponent], providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([])] }).compileComponents();
    http = TestBed.inject(HttpTestingController);
    const f = TestBed.createComponent(PrepararSucursalComponent);
    f.componentRef.setInput('almacenes', [{ id: 'w1', code: '04', nombre: 'Yurécuaro' }, { id: 'w2', code: '01', nombre: 'Padre Hidalgo' }, { id: 'r1', code: 'RUTA-21', nombre: 'Ruta 21' }]);
    f.componentRef.setInput('visible', true);
    f.detectChanges();
    await f.whenStable();
    return f;
  };
  const texto = () => (document.body.textContent ?? '').replace(/\s+/g, ' ');
  const pedir = (id: string) => http.expectOne((r) => r.url.endsWith(`/inventory/preparation/${id}`));
  afterEach(() => { http.verify({ ignoreCancelled: true }); TestBed.resetTestingModule(); document.body.innerHTML = ''; });

  it('ofrece sucursales por su nombre, sin las rutas', async () => {
    const f = await montar();
    expect(f.componentInstance.sucursales().map((x) => x.nombre)).toEqual(['Yurécuaro', 'Padre Hidalgo']);
  });

  it('dice qué falta y quién lo resuelve; lo listo va aparte, y los productos se piden sólo si se tocan', async () => {
    const f = await montar();
    f.componentInstance.elegir('w1');
    pedir('w1').flush(dato(punto('real', 'falta'), punto('sin_lugar', 'revisar'), punto('mapa', 'listo')));
    f.detectChanges();
    expect(texto()).toContain('Falta 1 cosa para poder contar');
    expect(texto()).toContain('Resuelve real');
    expect(document.querySelectorAll('.ps-punto')).toHaveLength(2);
    expect(document.querySelector('.ps-lista--listos')?.textContent).toContain('Detalle mapa');
    ([...document.querySelectorAll('button')].find((b) => b.textContent?.includes('Ver los productos')) as HTMLButtonElement).click();
    http.expectOne((r) => r.url.endsWith('/inventory/preparation/w1/unplaced')).flush(Array.from({ length: 60 }, (_, i) => ({ product_id: `p${i}`, sku: `${10000 + i}`, nombre: `Producto ${i}`, marca: null })));
    f.detectChanges();
    expect(texto()).toContain('Mostrando 50 de 60');
    ([...document.querySelectorAll('button')].find((b) => b.textContent?.includes('Ver más')) as HTMLButtonElement).click();
    f.detectChanges();
    expect(texto()).toContain('Mostrando 60 de 60');
  });

  it('⛔ la respuesta de la sucursal anterior no pinta la nueva, y un error se dice con su reintento', async () => {
    const f = await montar();
    f.componentInstance.elegir('w1');
    const vieja = pedir('w1');
    f.componentInstance.elegir('w2');
    vieja.flush(dato(punto('mapa', 'listo')));
    expect(f.componentInstance.dato()).toBeNull();
    pedir('w2').flush({ message: 'x' }, { status: 500, statusText: 'x' });
    f.detectChanges();
    expect(texto()).toContain('No se pudo revisar la sucursal');
    expect(texto()).not.toContain('Lista para contar');
  });
});
