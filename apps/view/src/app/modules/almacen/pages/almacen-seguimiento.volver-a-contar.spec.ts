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
import { lineaDeHistoria, sePuedeVolverAContar } from '../seguimiento/seguimiento.logic';

/**
 * `[ICR.SEG.28]` Prevención no le cree a un conteo y lo manda contar otra vez. El botón sólo está en lo ya contado, sin rectificar,
 * con la lista abierta y con la llave de gestionar; se confirma con su motivo y manda UN POST.
 */
const PERSONA = { user_id: 'u-1', name: 'Persona Uno' };
const RECUENTO: NonNullable<FollowUpRow['recount']> = {
  quantity: 480, typed_quantity: 32, unit: 'CJA', unit_factor: 15, unit_factor_source: 'kepler', found_bin: 'TA011', counted_by: PERSONA,
  counted_at: '2026-12-29T18:00:00Z', kepler_at_recount: 500, kepler_read_at: '2026-12-29T18:00:00Z',
};
const fila = (id: string, o: Partial<FollowUpRow> = {}): FollowUpRow => ({
  task_id: id, item_id: `i${id}`, product_id: 'p', sku: `1000${id}`, name: `Producto ${id}`, abc_class: 'A', kind: 'recontar', close_class: 'P',
  follow_up_group: 'A', unit_base: 'PZA', units: [{ unit: 'PZA', factor: 1, native: true }], expected_qty: 500, counted_qty: 12, counted_source: null,
  variance_qty: -488, unit_cost: 1, variance_value: 488, final_qty: 12, status: 'hecha', owner: PERSONA, map_bins: ['TA011'], counted_bins: ['BA012'], recount: RECUENTO,
  verdict: 'no_cuadra', rectification: -20, rectification_value: -20, finding: 'mal_conteo', cancel_reason: null, rectified: null, ...o,
});
const SIN_CONTAR: Partial<FollowUpRow> = { status: 'pendiente', owner: null, recount: null, verdict: null, rectification: null, rectification_value: null, finding: null };
const RESUMEN: FollowUpListSummary = {
  followup_id: 'f', count_id: 'c1', folio: 'INV-1', warehouse_id: 'w', warehouse: 'Padre Hidalgo', status: 'abierta', close_reason: null,
  due_at: '2026-12-31T12:00:00Z', expired: false, assignees: [], products: { search: 0, recount: 2 },
  tasks: { pending: 0, taken: 0, done: 2, cancelled: 0 }, done: { matches: 0, mismatches: 2, not_measured: 0 },
};
const LLAVES = [Permission.COMMERCIAL_PREVENTION_VER, Permission.COMMERCIAL_PREVENTION_GESTIONAR];

describe('[ICR.SEG.28] la regla', () => {
  it('sólo lo ya contado, sin rectificar y con la lista abierta', () => {
    expect(sePuedeVolverAContar(fila('1'), RESUMEN)).toBe(true);
    expect(sePuedeVolverAContar(fila('1', SIN_CONTAR), RESUMEN)).toBe(false);
    expect(sePuedeVolverAContar(fila('1'), { status: 'terminada' })).toBe(false);
    expect(sePuedeVolverAContar(fila('1'), null)).toBe(false);
    const rectified = { at: '2026-12-29T19:00:00Z', by: PERSONA, batch_id: 'l', document: 'N-D-30', batch_status: 'borrador', kepler_folio: null };
    expect(sePuedeVolverAContar(fila('1', { rectified }), RESUMEN)).toBe(false);
  });
});

describe('[ICR.SEG.28] «Qué pasó» dice quién lo pidió, con el mismo día corto que el conteo', () => {
  it('sólo esa frase; una nota ajena con fecha queda igual', () => {
    expect(lineaDeHistoria('2026-12-29 Berta Prueba pidió volver a contarlo: otra unidad. Lo había contado Persona Uno'))
      .toBe('29 dic: Berta Prueba pidió volver a contarlo: otra unidad. Lo había contado Persona Uno');
    expect(lineaDeHistoria('2026-12-29 algo distinto, por alguien')).toBe('2026-12-29 algo distinto, por alguien');
  });
});

describe('[ICR.SEG.28] Volver a contar en la pantalla de Prevención', () => {
  let http: HttpTestingController;
  const texto = (el: Element | null): string => (el?.textContent ?? '').replace(/\s+/g, ' ').trim();
  const botones = (): HTMLButtonElement[] => [...document.querySelectorAll('button')].filter((b) => texto(b) === 'Volver a contar') as HTMLButtonElement[];
  const esLista = (r: { method: string; url: string }) => r.method === 'GET' && r.url.endsWith('/commercial/inventory/follow-ups/c1');
  const montar = async (filas: FollowUpRow[], llaves: string[] = LLAVES, list: FollowUpListSummary = RESUMEN) => {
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
    http.expectOne((r) => r.url.endsWith('/commercial/inventory/follow-ups')).flush({ lists: [list], unseeded: [] } satisfies FollowUpInbox);
    http.expectOne(esLista).flush({ list, rows: filas, kepler_items_read: true });
    f.detectChanges();
    const abrir = (i: number) => {
      const r = f.componentInstance.filas()[i];
      f.componentInstance.abrir(r);
      f.detectChanges();
      http.expectOne((q) => q.url.endsWith(`/follow-ups/c1/items/${r.item_id}`)).flush({ row: r, counted_by: [], excluded: [PERSONA], history: [] });
      f.detectChanges();
    };
    return { f, abrir };
  };
  afterEach(() => {
    http?.verify({ ignoreCancelled: true });
    TestBed.resetTestingModule();
  });

  it('está en la ficha de lo contado, no en la de lo que falta por contar; y quien ya lo contó no sale como «del inventario»', async () => {
    const { abrir } = await montar([fila('1'), fila('2', SIN_CONTAR)]);
    abrir(0);
    expect(botones().length).toBe(1);
    expect(texto(document.body)).toContain('Persona Uno: ya lo contaron.');
    abrir(1);
    expect(botones().length).toBe(0);
  });

  it('sin la llave de gestionar, o con la lista terminada, no hay botón', async () => {
    const a = await montar([fila('1')], [Permission.COMMERCIAL_PREVENTION_VER]);
    a.abrir(0);
    expect(botones().length).toBe(0);
    http.verify();
    TestBed.resetTestingModule();
    const b = await montar([fila('1')], LLAVES, { ...RESUMEN, status: 'terminada', close_reason: 'se_conto_todo' });
    b.abrir(0);
    expect(botones().length).toBe(0);
  });

  it('dice qué conteo deja de valer; el doble clic manda un solo POST con su motivo y el producto vuelve a «Por contar»', async () => {
    const { f, abrir } = await montar([fila('1')]);
    abrir(0);
    botones()[0].click();
    f.detectChanges();
    await f.whenStable();
    f.detectChanges();
    const dialogo = texto([...document.querySelectorAll('[role=dialog]')].find((d) => /deja de valer/.test(d.textContent ?? '')) ?? null);
    expect(dialogo).toContain('Producto 1');
    expect(dialogo).toMatch(/Persona Uno contó 480 (pz|piezas)\. Ese conteo deja de valer y lo cuenta otra persona\./);
    expect(botones().at(-1)!.disabled).toBe(true);
    f.componentInstance.repetir();
    http.expectNone((r) => r.method === 'POST');
    f.componentInstance.motivoRepetir.set('  Se contó otro producto  ');
    f.detectChanges();
    const confirmar = botones().at(-1)!;
    confirmar.click();
    confirmar.click();
    const posts = http.match((r) => r.method === 'POST' && r.url.endsWith('/follow-ups/c1/tasks/1/recount-again'));
    expect(posts.map((p) => p.request.body)).toEqual([{ reason: 'Se contó otro producto' }]);
    posts[0].flush({ task_id: '9', status: 'pendiente', replaced_task_id: '1', repeated: false });
    http.expectOne(esLista).flush({ list: RESUMEN, rows: [fila('9', SIN_CONTAR)], kepler_items_read: true });
    f.detectChanges();
    expect([f.componentInstance.porRepetir(), f.componentInstance.abierta()]).toEqual([null, null]);
    expect(texto(f.nativeElement.querySelector('p-table'))).toContain('Por contar');
  });

  it('si el servidor dice que no, el motivo se lee en la ventana y lo escrito no se pierde', async () => {
    const { f } = await montar([fila('1')]);
    const c = f.componentInstance;
    c.abrirRepetir(c.filas()[0]);
    c.motivoRepetir.set('Se contó otro producto');
    c.repetir();
    http.expectOne((r) => r.method === 'POST').flush(
      { code: 'NADIE_LO_PUEDE_CONTAR', message: 'En la sucursal no queda otra persona que lo pueda contar: todas ya lo contaron.' }, { status: 409, statusText: 'Conflict' });
    expect(c.errorRepetir()).toBe('En la sucursal no queda otra persona que lo pueda contar: todas ya lo contaron.');
    expect([c.porRepetir()?.task_id, c.motivoRepetir(), c.repitiendo()]).toEqual(['1', 'Se contó otro producto', false]);
  });
});
