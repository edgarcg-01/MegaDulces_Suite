import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ActivatedRoute, Router, convertToParamMap, provideRouter } from '@angular/router';
import { MessageService } from 'primeng/api';
import { AuthService } from '../../../core/services/auth.service';
import { AlmacenAreaShellComponent } from '../../almacen/almacen-area-shell.component';
import { ComercialInventorySessionsComponent, motivoParaNoAbrir } from './comercial-inventory-sessions.component';
import { ComercialInventoryTreceComponent } from './comercial-inventory-trece.component';

/** `[ICR.FL]` Tercera tanda (2026-12-24): un aviso a la vez, una navegación en el teléfono, y la bodega medida antes de abrir. */
const base = [provideHttpClient(), provideHttpClientTesting(), provideRouter([{ path: '**', children: [] }]),
  { provide: ActivatedRoute, useValue: { snapshot: { paramMap: convertToParamMap({ id: 'x' }), queryParamMap: convertToParamMap({}) }, queryParamMap: { subscribe: () => ({ unsubscribe: () => undefined }), pipe: () => ({ subscribe: () => undefined }) } } },
  { provide: AuthService, useValue: { user: signal({ sub: 'u', username: 'u', permissions: { COMMERCIAL_INVENTORY_SUPERVISAR: true } }) } }];

describe('[ICR.FL.S7] el panel enseña un aviso a la vez', () => {
  it('el nuevo reemplaza al anterior', () => {
    TestBed.configureTestingModule({ imports: [ComercialInventoryTreceComponent], providers: base });
    const f = TestBed.createComponent(ComercialInventoryTreceComponent);
    const toast = f.debugElement.injector.get(MessageService);
    const orden: string[] = [];
    vi.spyOn(toast, 'clear').mockImplementation(() => { orden.push('limpia'); });
    vi.spyOn(toast, 'add').mockImplementation((m) => { orden.push(m.summary ?? ''); });
    const c = f.componentInstance as unknown as { avisar(m: object): void };
    c.avisar({ summary: 'uno' });
    c.avisar({ summary: 'dos' });
    expect(orden).toEqual(['limpia', 'uno', 'limpia', 'dos']);
  });
});

describe('[ICR.FL.S5] «Roto» trae su renglón al centro', () => {
  it('la confirmación no queda bajo la barra del teléfono', async () => {
    TestBed.configureTestingModule({ imports: [ComercialInventoryTreceComponent], providers: base });
    const c = TestBed.createComponent(ComercialInventoryTreceComponent).componentInstance;
    const li = document.createElement('li');
    const b = li.appendChild(document.createElement('button'));
    const mira = vi.fn();
    li.scrollIntoView = mira;
    c.pedirConfirmarRoto('a|1', { target: b } as unknown as Event);
    expect(c.confirmarRoto()).toBe('a|1');
    await new Promise((r) => setTimeout(r));
    expect(mira).toHaveBeenCalledWith({ block: 'center' });
  });
});

describe('[ICR.FL.S8] dentro de un folio, el teléfono tiene una sola navegación', () => {
  it.each([
    ['/almacen/inventory/sessions', false], ['/almacen/inventory/sessions?ver=activos', false],
    ['/almacen/inventory/sessions/abc', true], ['/almacen/inventory/sessions/abc/trece?x=1', true],
    ['/almacen/inventory/sessions/abc/ajuste', false], ['/almacen/inventory/programa', false],
  ])('%s → %s', async (url, dentro) => {
    TestBed.configureTestingModule({ imports: [AlmacenAreaShellComponent], providers: base });
    const f = TestBed.createComponent(AlmacenAreaShellComponent);
    await TestBed.inject(Router).navigateByUrl(url);
    expect(f.componentInstance.dentroDeUnFolio()).toBe(dentro);
  });
});

describe('[ICR.FL.M5] la bodega se mide antes de abrir', () => {
  const f = { almacen: 'w', tipo: 'full' as const, metodo: 'trece_mas_trece' as const, capitan: 'c', umbral: null, umbralAck: false, abcCargando: false, abcTotal: 0, abcClaseValida: false };
  it('sin anaqueles de bodega no se abre en preconteo, y dice cómo seguir; en una prueba no aplica', () => {
    expect(motivoParaNoAbrir({ ...f, sinBodega: true })).toContain('no tiene anaqueles de bodega');
    expect(motivoParaNoAbrir({ ...f, sinBodega: false })).toBeNull();
    expect(motivoParaNoAbrir({ ...f, sinBodega: true, prueba: true, anaquelesPrueba: 1 })).toBeNull();
  });
  it('cuenta los del mapa; con un servidor que no lo dice, no afirma nada', () => {
    TestBed.configureTestingModule({ imports: [ComercialInventorySessionsComponent], providers: base });
    const c = TestBed.createComponent(ComercialInventorySessionsComponent).componentInstance;
    const http = TestBed.inject(HttpTestingController);
    const leer = (as: object[]) => {
      c.formWarehouse.set(c.formWarehouse() === 'w1' ? 'w2' : 'w1');
      c.formPreconteo.set(true);
      c.onPreconteoChange();
      expect(c.anaquelesDeBodega(), 'mientras lee').toBeNull();
      http.expectOne((r) => r.url.includes('test-aisles')).flush(as);
      return c.anaquelesDeBodega();
    };
    const a = { id: '1', code: 'BA01', name: '', zona: 'B', walk_sequence: 1, niveles: 2, productos: 0 };
    expect(leer([{ ...a, bodega: true }, { ...a, bodega: false }])).toBe(1);
    expect(leer([{ ...a, bodega: false }])).toBe(0);
    expect(leer([a])).toBeNull();
  });
});
