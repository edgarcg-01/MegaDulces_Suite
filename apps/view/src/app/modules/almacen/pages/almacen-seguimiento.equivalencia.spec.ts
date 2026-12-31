import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideRouter } from '@angular/router';
import { signal } from '@angular/core';
import { Permission } from '../../../core/constants/permissions';
import { PermissionsService } from '../../../core/services/permissions.service';
import { AuthService } from '../../../core/services/auth.service';
import { AlmacenSeguimientoComponent } from './almacen-seguimiento.component';
import type { FollowUpInbox, FollowUpListSummary, FollowUpRow } from '../seguimiento/seguimiento.api';
import { conteos, cuantoTraeLaUnidad, lineaDeHistoria, resultado, resumen, sePuedeVolverAContar, totalConLaEquivalencia } from '../seguimiento/seguimiento.logic';

/**
 * `[ICR.SEG.32]` La sucursal contó en una unidad que Kepler no tiene: Prevención dice cuánto trae y el conteo empieza a valer (DS27). Hasta
 * entonces no es «contado», ni cero, ni diferencia. Cuentas a mano: 3 paquetes + 6 piezas de 12 = 3.5 paquetes.
 */
const PERSONA = { user_id: 'u-1', name: 'Persona Uno' };
const fila = (id: string, o: Partial<FollowUpRow> = {}): FollowUpRow => ({
  task_id: id, item_id: `i${id}`, product_id: 'p', sku: `1000${id}`, name: `Producto ${id}`, abc_class: 'A', kind: 'recontar', close_class: 'P',
  follow_up_group: 'A', unit_base: 'PAQ', units: [{ unit: 'PAQ', factor: 1, native: true }], expected_qty: 5, counted_qty: 1, counted_source: null,
  variance_qty: -4, unit_cost: 1, variance_value: -4, final_qty: 1, status: 'pendiente', owner: null, map_bins: ['TA011'], counted_bins: [], recount: null,
  verdict: null, rectification: null, rectification_value: null, finding: null, cancel_reason: null, rectified: null, ...o,
});
const ESPERA: Partial<FollowUpRow> = {
  status: 'tomada', owner: PERSONA,
  unit_doubts: [{ unit: 'PZA', holder_unit: 'PAQ', held_unit: 'PZA', said: [12] }],
  place_counts: [{ bin_code: 'TA011', parts: [{ unit: 'PAQ', quantity: 3, factor: 1 }, { unit: 'PZA', quantity: 6, factor: null }], counted_by: PERSONA, counted_at: '2026-12-31T18:00:00Z' }],
};
const LISTA: FollowUpListSummary = {
  followup_id: 'f', count_id: 'c1', folio: 'INV-1', warehouse_id: 'w', warehouse: 'Padre Hidalgo', status: 'abierta', close_reason: null,
  due_at: '2027-01-07T12:00:00Z', expired: false, assignees: [], products: { search: 0, recount: 2 },
  tasks: { pending: 1, taken: 1, done: 0, cancelled: 0 }, done: { matches: 0, mismatches: 0, not_measured: 0 },
};
const LLAVES = [Permission.COMMERCIAL_PREVENTION_VER, Permission.COMMERCIAL_PREVENTION_GESTIONAR];

describe('[ICR.SEG.32] las reglas', () => {
  it('lo que espera no cuenta como contado ni como «por contar», y el resumen lo dice', () => {
    const filas = [fila('1', ESPERA), fila('2')];
    expect(conteos(filas)).toMatchObject({ todos: 2, por_contar: 1, equivalencia: 1 });
    expect(resumen(LISTA, filas)).toBe('Contados 0 de 2. 1 espera que Prevención confirme cuánto trae su unidad. Faltan 1 · vence el 7 ene');
    expect(resultado(filas[0], true)).toMatchObject({ texto: 'Falta la equivalencia', detalle: '¿Cuántas piezas trae el paquete?' });
    // Una API anterior no manda las dudas: es «por contar», como siempre.
    expect(resultado(fila('3', { status: 'tomada', owner: PERSONA }), true).texto).toBe('Por contar');
  });

  it('la pregunta, con el género y el verbo de cada unidad', () => {
    expect(cuantoTraeLaUnidad('PZA', 'CJA')).toBe('cuántas piezas trae la caja');
    expect(cuantoTraeLaUnidad('PAQ', 'BTO')).toBe('cuántos paquetes trae el bulto');
    expect(cuantoTraeLaUnidad('PAQ', 'KG')).toBe('cuántos kg pesa el paquete');
    expect(cuantoTraeLaUnidad('500', 'KG')).toBe('cuántos medios kilos trae el kg');
  });

  it('el total que se enseña antes de confirmar es el que se va a guardar; si falta otra unidad, no se enseña', () => {
    expect(totalConLaEquivalencia(fila('1', ESPERA), 'PZA', 12)).toBe(3.5);
    expect(totalConLaEquivalencia(fila('1', ESPERA), 'PZA', null)).toBeNull();
    const dos = fila('1', { ...ESPERA, place_counts: [...ESPERA.place_counts!, { bin_code: null, parts: [{ unit: 'BTO', quantity: 1, factor: null }], counted_by: PERSONA, counted_at: null }] });
    expect(totalConLaEquivalencia(dos, 'PZA', 12)).toBeNull();
  });

  it('se puede volver a contar mientras espera; con la lista terminada, no', () => {
    expect(sePuedeVolverAContar(fila('1', ESPERA), LISTA)).toBe(true);
    expect(sePuedeVolverAContar(fila('1', ESPERA), { status: 'terminada' })).toBe(false);
  });

  it('«Qué pasó», en palabras', () => {
    const uid = '0b8f1f0e-1111-4222-8333-444455556666';
    expect(lineaDeHistoria(`2026-12-31 contó 3 PAQ + 6 PZA (falta la equivalencia) en TA011, por ${uid}`)).toBe('31 dic: contó 3 paq + 6 pz (falta la equivalencia) en TA011');
    expect(lineaDeHistoria('2026-12-31 Berta Prueba confirmó que 1 paquete trae 12 piezas')).toBe('31 dic: Berta Prueba confirmó que 1 paquete trae 12 piezas');
  });
});

describe('[ICR.SEG.32] Prevención confirma cuánto trae la unidad', () => {
  let http: HttpTestingController;
  const limpio = (e: Element | null | undefined): string => (e?.textContent ?? '').replace(/\s+/g, ' ').trim();
  const boton = (t: string) => [...document.querySelectorAll('button')].find((b) => limpio(b) === t) as HTMLButtonElement | undefined;
  const esLista = (r: { method: string; url: string }) => r.method === 'GET' && r.url.endsWith('/commercial/inventory/follow-ups/c1');
  const esUnidad = (r: { method: string; url: string }) => r.method === 'POST' && r.url.endsWith('/follow-ups/c1/tasks/1/unit');
  const montar = async (filas: FollowUpRow[], llaves: string[] = LLAVES) => {
    await TestBed.configureTestingModule({
      imports: [AlmacenSeguimientoComponent],
      providers: [
        provideHttpClient(), provideHttpClientTesting(), provideRouter([]),
        { provide: PermissionsService, useValue: { has: (p: string) => llaves.includes(p) } },
        { provide: AuthService, useValue: { user: signal({ sub: 'u-prev' }) } },
      ],
    }).compileComponents();
    http = TestBed.inject(HttpTestingController);
    const f = TestBed.createComponent(AlmacenSeguimientoComponent);
    f.detectChanges();
    http.expectOne((r) => r.url.endsWith('/commercial/inventory/follow-ups')).flush({ lists: [LISTA], unseeded: [] } satisfies FollowUpInbox);
    http.expectOne(esLista).flush({ list: LISTA, rows: filas, kepler_items_read: true });
    f.detectChanges();
    f.componentInstance.abrir(f.componentInstance.filas()[0]);
    f.detectChanges();
    http.expectOne((q) => q.url.endsWith('/items/i1')).flush({ row: filas[0], counted_by: [], excluded: [], history: [] });
    f.detectChanges();
    await f.whenStable();
    f.detectChanges();
    return f;
  };
  const campo = () => document.querySelector('#sg-trae-PZA') as HTMLInputElement | null;
  afterEach(() => {
    http?.verify({ ignoreCancelled: true });
    TestBed.resetTestingModule();
  });

  it('⭐ lo contado por lugar, la respuesta de la sucursal ya puesta, el total antes de confirmar y UN POST aunque se toque dos veces', async () => {
    const f = await montar([fila('1', ESPERA), fila('2')]);
    const ficha = limpio(document.querySelector('[aria-labelledby="sg-dice"]'));
    expect(ficha).toContain('TA011 3 paquetes + 6 piezas');
    expect(ficha).toContain('¿Cuántas piezas trae el paquete?');
    expect(ficha).toContain('La sucursal dice 12.');
    expect(campo()!.value).toBe('12');
    expect(ficha).toContain('El conteo queda en 3.5 paquetes.');
    expect(document.querySelector('label[for="sg-trae-PZA"]')).toBeTruthy();
    boton('Confirmar')!.click();
    boton('Confirmar')!.click();
    const qs = http.match(esUnidad);
    expect(qs).toHaveLength(1);
    expect(qs[0].request.body).toEqual({ unit: 'PZA', holds: 12 });
    qs[0].flush({ task_id: '1', status: 'hecha', quantity: 3.5, pending_units: [], repeated: false, list_closed: false });
    f.detectChanges();
    http.expectOne(esLista).flush({ list: LISTA, rows: [fila('2')], kepler_items_read: true });
    http.match((q) => q.url.endsWith('/items/i1'));
    f.detectChanges();
    expect(limpio(document.body)).toContain('El conteo quedó en 3.5 paquetes.');
  });

  it('dos respuestas distintas de la sucursal no se escogen solas; un número que no puede ser no se manda', async () => {
    const f = await montar([fila('1', { ...ESPERA, unit_doubts: [{ unit: 'PZA', holder_unit: 'PAQ', held_unit: 'PZA', said: [12, 10] }] })]);
    expect(limpio(document.body)).toContain('La sucursal dice 10 o 12.');
    expect([campo()!.value, boton('Confirmar')!.disabled]).toEqual(['', true]);
    campo()!.value = '0';
    campo()!.dispatchEvent(new Event('input'));
    f.detectChanges();
    expect(limpio(document.querySelector('.sg-duda [role="alert"]'))).toBe('Ese número no puede ser: revisa cuántas piezas trae el paquete.');
    expect(boton('Confirmar')!.disabled).toBe(true);
    campo()!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
    expect(http.match(esUnidad)).toHaveLength(0);
  });

  it('sin la llave de gestionar se ve qué falta, sin campo ni botón', async () => {
    await montar([fila('1', ESPERA)], [Permission.COMMERCIAL_PREVENTION_VER]);
    expect(limpio(document.body)).toContain('¿Cuántas piezas trae el paquete?');
    expect([campo(), boton('Confirmar'), boton('Volver a contar')]).toEqual([null, undefined, undefined]);
  });

  it('si el servidor lo rechaza, se dice ahí mismo y lo escrito se queda', async () => {
    const f = await montar([fila('1', ESPERA)]);
    boton('Confirmar')!.click();
    http.expectOne(esUnidad).flush({ code: 'UNIDAD_YA_CONFIRMADA', message: 'Esa unidad ya se confirmó con otro número.' }, { status: 409, statusText: 'Conflict' });
    f.detectChanges();
    expect(limpio(document.querySelector('#sg-error-unidad'))).toContain('Esa unidad ya se confirmó con otro número.');
    expect(campo()!.value).toBe('12');
  });

  it('el filtro sale sólo cuando hay algo que confirmar', async () => {
    const f = await montar([fila('1', ESPERA), fila('2')]);
    expect(f.componentInstance.filtros().map((x) => `${x.label} ${x.count}`)).toEqual(['Todos 2', 'Falta equivalencia 1', 'Mal conteo 0', 'Diferencia 0', 'Por contar 1']);
  });
});
