import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideRouter } from '@angular/router';
import { Permission } from '../../../core/constants/permissions';
import { PermissionsService } from '../../../core/services/permissions.service';
import { AlmacenSeguimientoComponent } from './almacen-seguimiento.component';
import type { FollowUpCandidate, FollowUpInbox, FollowUpItem, FollowUpList, FollowUpListSummary, FollowUpRow } from '../seguimiento/seguimiento.api';

/**
 * `[ICR.SEG.4]` La pantalla de Prevención montada con el HTTP falso: el resumen arriba, quién cuenta y cuánto lleva, la
 * tabla en el orden del servidor con su unidad, la ficha al hacer clic (la ubicación sólo ahí), designar hasta dos con
 * motivo, y sin la llave de gestionar no hay acciones. Lo que no se prueba aquí (390 px, oscuro) se revisa viva.
 */
const ANA = { user_id: 'u-ana', name: 'Ana' };
const LUIS = { user_id: 'u-luis', name: 'Luis' };
const fila = (id: string, o: Partial<FollowUpRow> = {}): FollowUpRow => ({
  task_id: id, item_id: `i${id}`, product_id: 'p', sku: `1000${id}`, name: `Producto ${id}`, abc_class: 'A', kind: 'recontar', close_class: null,
  follow_up_group: 'A', unit_base: 'PZA', units: [{ unit: 'PZA', factor: 1, native: true }, { unit: 'CJA', factor: 24, native: false }],
  expected_qty: 48, counted_qty: 40, counted_source: null, variance_qty: -8, unit_cost: 10, variance_value: -80, final_qty: 40, status: 'pendiente', owner: ANA,
  map_bins: ['TE04'], counted_bins: ['TE05'], recount: null, verdict: null, rectification: null, rectification_value: null, finding: null,
  cancel_reason: null, ...o,
});
const RECUENTO = {
  quantity: 48, typed_quantity: 2, unit: 'CJA', unit_factor: 24, unit_factor_source: 'ficha', found_bin: 'BO12', counted_by: LUIS,
  counted_at: '2026-12-10T16:40:00Z', kepler_at_recount: 48, kepler_read_at: '2026-12-10T16:40:00Z',
};
const RESUMEN: FollowUpListSummary = {
  followup_id: 'f', count_id: 'c1', folio: 'INV-2026-00027', warehouse_id: 'w', warehouse: 'La Piedad Abastos', status: 'abierta', close_reason: null,
  due_at: '2026-12-16T12:00:00Z', expired: false, assignees: [ANA, LUIS], products: { search: 0, recount: 3 },
  tasks: { pending: 2, taken: 0, done: 1, cancelled: 0 }, done: { matches: 1, mismatches: 0, not_measured: 0 },
};
const LISTA: FollowUpList = {
  list: RESUMEN,
  rows: [
    fila('1', { variance_value: -500, recount: RECUENTO, verdict: 'cuadra', finding: 'mal_conteo', status: 'hecha', rectification: 0, rectification_value: 0 }),
    fila('2', { variance_value: -300 }),
    fila('3', { variance_value: -100, owner: LUIS }),
  ],
};
const BANDEJA: FollowUpInbox = { lists: [RESUMEN], unseeded: [{ count_id: 'c9', folio: 'INV-2026-00030', warehouse: 'Yurécuaro', reconciled_at: null, is_test: false }] };

describe('[ICR.SEG.4] AlmacenSeguimientoComponent', () => {
  let http: HttpTestingController;
  const montar = async (llaves: string[] = [Permission.COMMERCIAL_PREVENTION_VER, Permission.COMMERCIAL_PREVENTION_GESTIONAR]) => {
    await TestBed.configureTestingModule({
      imports: [AlmacenSeguimientoComponent],
      providers: [
        provideHttpClient(), provideHttpClientTesting(), provideRouter([]),
        { provide: PermissionsService, useValue: { has: (p: string) => llaves.includes(p) } },
      ],
    }).compileComponents();
    http = TestBed.inject(HttpTestingController);
    const f = TestBed.createComponent(AlmacenSeguimientoComponent);
    f.detectChanges();
    return f;
  };
  const cargar = (f: { detectChanges: () => void }, bandeja: FollowUpInbox = BANDEJA, lista: FollowUpList = LISTA) => {
    http.expectOne((r) => r.url.endsWith('/commercial/inventory/follow-ups')).flush(bandeja);
    if (bandeja.lists.length) http.expectOne((r) => r.url.endsWith('/commercial/inventory/follow-ups/c1')).flush(lista);
    f.detectChanges();
  };
  const texto = (el: Element | null): string => (el?.textContent ?? '').replace(/\s+/g, ' ').trim();
  const boton = (f: { nativeElement: HTMLElement }, etiqueta: string): HTMLButtonElement | undefined =>
    [...f.nativeElement.querySelectorAll('button')].find((b) => texto(b) === etiqueta) as HTMLButtonElement | undefined;
  const botonEnDoc = (etiqueta: string): HTMLButtonElement | undefined =>
    [...document.querySelectorAll('button')].find((b) => texto(b) === etiqueta) as HTMLButtonElement | undefined;

  afterEach(() => {
    http?.verify({ ignoreCancelled: true });
    TestBed.resetTestingModule();
  });

  it('arriba la respuesta, luego quién cuenta; la tabla en el orden del servidor, con unidad y sin la ubicación', async () => {
    const f = await montar();
    cargar(f);
    const el = f.nativeElement as HTMLElement;
    expect(texto(el.querySelector('.sg-resumen'))).toBe('Contados 1 de 3: 1 fue mal conteo. Faltan 2 · vence el 16 dic');
    expect(texto(el.querySelector('.sg-personas'))).toContain('Luis · 1 de 2');
    expect(texto(el.querySelector('.sg-personas'))).toContain('Ana · 0 de 1 · sin contar todavía');
    const filas = [...el.querySelectorAll('tbody tr')];
    expect(filas.map((r) => texto(r.querySelector('.sg-prod')))).toEqual(['Producto 1', 'Producto 2', 'Producto 3']);
    const primera = texto(filas[0]);
    expect(primera).toContain('24 pz');
    expect(primera).toContain('48 pz');
    expect(primera).toContain('−8 pz');
    expect(primera).toContain('Cuadra');
    expect(primera).toContain('Mal conteo');
    expect(primera).not.toContain('BO12');
    expect(primera).not.toContain('TE04');
    expect(texto(el.querySelector('.sg-pie'))).toContain('Montos sin IVA');
  });

  it('el filtro dice cuántos hay y deja sólo los suyos', async () => {
    const f = await montar();
    cargar(f);
    const el = f.nativeElement as HTMLElement;
    expect(texto(el.querySelector('app-segmented'))).toMatch(/Por contar\s*2/);
    f.componentInstance.filtro.set('por_contar');
    f.detectChanges();
    expect([...el.querySelectorAll('tbody tr .sg-prod')].map((x) => texto(x))).toEqual(['Producto 2', 'Producto 3']);
  });

  it('al hacer clic, la ficha dice lo que encontró la sucursal, dónde, y dónde dice el mapa', async () => {
    const f = await montar();
    cargar(f);
    (f.nativeElement.querySelector('tbody tr') as HTMLElement).click();
    f.detectChanges();
    const ficha: FollowUpItem = { row: LISTA.rows[0], counted_by: [ANA], excluded: [ANA], history: ['Sembrada por Edgar'] };
    http.expectOne((r) => r.url.endsWith('/follow-ups/c1/items/i1')).flush(ficha);
    f.detectChanges();
    const peek = texto(f.nativeElement.querySelector('app-side-peek'));
    expect(peek).toContain('Lo que dice la sucursal');
    expect(peek).toContain('48 pz (2 cj)');
    expect(peek).toContain('BO12');
    expect(peek).toContain('TE04');
    expect(peek).toContain('Luis');
    expect(peek).toContain('No pueden contarlo');
    expect(peek).toContain('Kepler al recontar');
  });

  it('pasar los pendientes de una persona a la otra: un toque, con motivo', async () => {
    const f = await montar();
    cargar(f);
    boton(f, 'Pasar sus 1 a Luis')!.click();
    const r = http.expectOne((x) => x.url.endsWith('/follow-ups/c1/assignees'));
    expect(r.request.body).toEqual({ user_ids: ['u-luis'], reason: 'Pasar los pendientes de Ana a Luis' });
    r.flush({ personas: ['u-luis'], carga: { 'u-luis': 2 }, movidas: 1, sin_quien: [] });
    http.expectOne((x) => x.url.endsWith('/follow-ups/c1')).flush(LISTA);
  });

  it('designar: hasta dos personas y con motivo; la tercera no se puede marcar', async () => {
    const f = await montar();
    cargar(f, BANDEJA, { list: { ...RESUMEN, assignees: [] }, rows: LISTA.rows });
    boton(f, 'Designar personas')!.click();
    f.detectChanges();
    const cs: FollowUpCandidate[] = [
      { user_id: 'a', name: 'Rosa', assigned: false, same_branch: true, in_count: false, excluded_tasks: 0 },
      { user_id: 'b', name: 'Pedro', assigned: false, same_branch: true, in_count: true, excluded_tasks: 4 },
      { user_id: 'c', name: 'Marta', assigned: false, same_branch: false, in_count: false, excluded_tasks: 0 },
    ];
    http.expectOne((x) => x.url.endsWith('/follow-ups/c1/candidates')).flush(cs);
    f.detectChanges();
    expect(texto(document.querySelector('.sg-candidatos'))).toContain('No puede contar 4');
    f.componentInstance.alternar('a', true);
    f.componentInstance.alternar('b', true);
    f.componentInstance.alternar('c', true);
    expect(f.componentInstance.elegidas()).toEqual(['a', 'b']);
    f.detectChanges();
    botonEnDoc('Designar')!.click();
    const r = http.expectOne((x) => x.url.endsWith('/follow-ups/c1/assignees'));
    expect(r.request.body).toEqual({ user_ids: ['a', 'b'], reason: 'Arranque del seguimiento' });
    r.flush({ personas: ['a', 'b'], carga: { a: 1, b: 1 }, movidas: 2, sin_quien: [] });
    http.expectOne((x) => x.url.endsWith('/follow-ups/c1')).flush(LISTA);
  });

  it('crear la lista sin las reglas de Dirección lo dice y lleva a las reglas', async () => {
    const f = await montar();
    cargar(f);
    boton(f, 'Crear lista')!.click();
    http.expectOne((x) => x.url.endsWith('/follow-ups/c9/seed'))
      .flush({ estado: 'sin_sembrar', motivo: 'Dirección no ha contestado: inventario.seguimiento.plazo_dias' });
    f.detectChanges();
    const el = f.nativeElement as HTMLElement;
    expect(texto(el)).toContain('Dirección no ha fijado las reglas del seguimiento.');
    expect(texto(el)).not.toContain('inventario.seguimiento');
    expect(el.querySelector('a[href="/admin/definiciones"]')).not.toBeNull();
  });

  it('sin la llave de gestionar se ve todo y no hay acciones', async () => {
    const f = await montar([Permission.COMMERCIAL_PREVENTION_VER]);
    cargar(f);
    expect(boton(f, 'Cambiar personas')).toBeUndefined();
    expect(boton(f, 'Crear lista')).toBeUndefined();
    expect(boton(f, 'Pasar sus 1 a Luis')).toBeUndefined();
    expect(f.nativeElement.querySelectorAll('tbody tr').length).toBe(3);
  });

  it('sin seguimientos lo dice; si no se pudo leer, dice por qué', async () => {
    const f = await montar();
    cargar(f, { lists: [], unseeded: [] });
    expect(texto(f.nativeElement)).toContain('No hay seguimientos abiertos');
    TestBed.resetTestingModule();
    const g = await montar();
    http.expectOne((r) => r.url.endsWith('/commercial/inventory/follow-ups')).flush({ message: 'x' }, { status: 0, statusText: 'Unknown Error' });
    g.detectChanges();
    expect(texto(g.nativeElement)).toContain('No hubo respuesta del servidor al leer el seguimiento');
  });
});
