import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { ActivatedRoute, convertToParamMap, provideRouter } from '@angular/router';
import { AuthService } from '../../../core/services/auth.service';
import type { Estado13 } from '../components/trece-mas-trece.api';
import { ComercialInventoryCountComponent } from './comercial-inventory-count.component';
import { InventoryOfflineService } from '../../../core/services/inventory-offline.service';
import { ComercialInventoryTreceComponent } from './comercial-inventory-trece.component';
import { atoradasDelPanel } from './trece-panel.logic';

/** `[ICR.FL]` Cuarta tanda (2026-12-24): lo que se vio al mirar en prod la tercera. */
describe('[ICR.FL.C10] volver al campo no pisa el escaneo que ya está entrando', () => {
  const foco = (ComercialInventoryCountComponent.prototype as unknown as { focusCode(this: unknown): void }).focusCode;
  const montar = (antes: string) => {
    const el = document.body.appendChild(document.createElement('input'));
    foco.call({ code: () => antes, aRecontar: () => false, codeInput: { nativeElement: el } });
    return el;
  };
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); document.body.innerHTML = ''; });

  it('con el siguiente código a medias, no lo selecciona', () => {
    const el = montar('TC063');
    el.focus();
    el.value = '750';
    el.setSelectionRange(3, 3);
    vi.advanceTimersByTime(60);
    expect([el.selectionStart, el.selectionEnd]).toEqual([3, 3]);
  });
  it('sin escaneo en curso, devuelve el foco y selecciona lo que quedó', () => {
    const el = montar('750');
    el.value = '750';
    vi.advanceTimersByTime(60);
    expect(document.activeElement).toBe(el);
    expect([el.selectionStart, el.selectionEnd]).toEqual([0, 3]);
  });
});

describe('[ICR.FL.C12] al consumir un código, el campo queda vacío en ese mismo instante', () => {
  type Interno = { vaciarCodigo(this: unknown): void };
  it('borra el texto del campo aunque el dato ya estuviera vacío', () => {
    const el = document.createElement('input');
    el.value = 'TC063';
    const code = signal('');
    (ComercialInventoryCountComponent.prototype as unknown as Interno).vaciarCodigo.call({ code, codeInput: { nativeElement: el } });
    expect([code(), el.value]).toEqual(['', '']);
  });
  it('la etiqueta de un nivel y «Era el mismo» vacían el campo, no sólo el dato', () => {
    const c = TestBed.configureTestingModule({ imports: [ComercialInventoryCountComponent], providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([]),
      { provide: ActivatedRoute, useValue: { snapshot: { paramMap: convertToParamMap({}), queryParamMap: convertToParamMap({}) } } },
      { provide: InventoryOfflineService, useValue: new Proxy({}, { get: () => () => Promise.resolve([]) }) }, // sin IndexedDB en la prueba
      { provide: AuthService, useValue: { user: signal({ sub: 'u', username: 'u', permissions: {} }) } }] }).createComponent(ComercialInventoryCountComponent).componentInstance;
    const el = document.createElement('input');
    c.codeInput = { nativeElement: el };
    el.value = 'TC063';
    c.eraElMismo();
    expect(el.value).toBe('');
    el.value = 'TC062';
    c.rackActual.set({ aisle_id: 'a', code: 'TC06', name: 'TC06', pass: 1, walk_sequence: 1, taken_at: '', ya_contado: [],
      niveles: [{ bin_id: 'b2', code: 'TC062', nivel: 2, estado: 'pendiente' }] } as never);
    c.code.set('TC062');
    c.onCodeEnter();
    expect(el.value).toBe('');
  });
});

describe('[ICR.FL.S10] recontar es avance, no alarma', () => {
  const panel = (pendiente: number, hecha: number) => {
    TestBed.configureTestingModule({ imports: [ComercialInventoryTreceComponent], providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([]),
      { provide: ActivatedRoute, useValue: { snapshot: { paramMap: convertToParamMap({ id: 'x' }), queryParamMap: convertToParamMap({}) } } },
      { provide: AuthService, useValue: { user: signal({ sub: 'u', username: 'u', permissions: {} }) } }] });
    const c = TestBed.createComponent(ComercialInventoryTreceComponent).componentInstance;
    c.estado.set({
      folio: { status: 'counting' }, firma: null, diferencias: { corte: null, prevencion: { total: 0, por_motivo: {} }, calidad: [] },
      acta: { cumple: false, condiciones: [{ numero: 1, nombre: 'Todos los anaqueles cerrados', medida: true, cumple: true, detalle: '' },
        { numero: 2, nombre: 'Recuento de diferencias terminado o cerrado', medida: true, cumple: false, detalle: 'detalle del servidor' }] },
      tareas: [{ tipo: 'diferencia', pendiente, tomada: 0, hecha, cancelada: 0 }], tomadas: [], contadores: [], recontadores: [], supervisores: [], atoradas: [],
    } as unknown as Estado13);
    return c.veredicto();
  };
  it('con ubicaciones por recontar dice cuántas van, sin rojo', () => {
    expect(panel(14, 41)).toMatchObject({ tono: 'en_curso', titulo: 'Recontando: 41 de 55 ubicaciones' });
  });
  it('sin nada por recontar y sin cumplir, queda lo que falta según el servidor', () => {
    expect(panel(0, 41)).toMatchObject({ tono: 'falta', detalle: 'detalle del servidor' });
  });
});

it('[ICR.FL.S11] un recuento de diferencia sin quién lo haga se nombra en palabras', () => {
  expect(atoradasDelPanel([{ tarea_id: 't', tipo: 'diferencia', que: 'Paleta', candidatos: [], autorizados: [] }] as unknown as Estado13['atoradas'])[0].titulo)
    .toBe('Recuento de diferencia · Paleta');
});
