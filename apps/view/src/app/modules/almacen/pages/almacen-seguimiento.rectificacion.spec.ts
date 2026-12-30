import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideRouter } from '@angular/router';
import { signal } from '@angular/core';
import { Permission } from '../../../core/constants/permissions';
import { PermissionsService } from '../../../core/services/permissions.service';
import { AuthService } from '../../../core/services/auth.service';
import { AlmacenSeguimientoComponent } from './almacen-seguimiento.component';
import type { FollowUpInbox, FollowUpList, FollowUpListSummary, FollowUpRow } from '../seguimiento/seguimiento.api';
import { porQueNoSeRectifica, rectificable, textoDeRectificada } from '../seguimiento/seguimiento.logic';

/**
 * `[ICR.SEG.5]` (C3 de C2b) Prevención rectifica producto por producto: el botón sólo donde el servidor lo acepta, un clic
 * manda UN POST (el doble clic no repite), la ficha deshace mientras el lote no sale a Kepler y, después, ya no. Los valores
 * esperados están contados a mano. Lo que no se prueba aquí (390 px, oscuro, con la cuenta de Prevención) se revisa viva.
 */
const ANA = { user_id: 'u-ana', name: 'Ana' };
const LUIS = { user_id: 'u-luis', name: 'Luis' };
const YO = 'u-prev';
const recuento = (por = LUIS, kepler: number | null = 45) => ({
  quantity: 48, typed_quantity: 2, unit: 'CJA', unit_factor: 24, unit_factor_source: 'ficha', found_bin: 'BO12', counted_by: por,
  counted_at: '2026-12-11T16:40:00Z', kepler_at_recount: kepler, kepler_read_at: '2026-12-11T16:40:00Z',
});
const fila = (id: string, o: Partial<FollowUpRow> = {}): FollowUpRow => ({
  task_id: id, item_id: `i${id}`, product_id: 'p', sku: `1000${id}`, name: `Producto ${id}`, abc_class: 'A', kind: 'recontar', close_class: null,
  follow_up_group: 'A', unit_base: 'PZA', units: [{ unit: 'PZA', factor: 1, native: true }, { unit: 'CJA', factor: 24, native: false }],
  expected_qty: 48, counted_qty: 40, counted_source: null, variance_qty: -8, unit_cost: 10, variance_value: -80, final_qty: 40, status: 'hecha', owner: LUIS,
  map_bins: ['TE04'], counted_bins: ['TE05'], recount: recuento(), verdict: 'no_cuadra', rectification: 3, rectification_value: 30,
  finding: 'diferencia', cancel_reason: null, rectified: null, ...o,
});
const RECTIFICADA = (estado: string, folio: string | null = null) => ({
  at: '2026-12-11T17:00:00Z', by: { user_id: YO, name: 'Paty' }, batch_id: 'b1', document: 'N-A-30', batch_status: estado, kepler_folio: folio,
});

describe('[ICR.SEG.5] la regla de rectificar', () => {
  it('sólo con recuento, sin cuadrar, medido contra Kepler, distinto de cero y de otra persona', () => {
    expect(rectificable(fila('1'), YO)).toBe(true);
    expect(rectificable(fila('1', { recount: null, verdict: null }), YO)).toBe(false);
    expect(rectificable(fila('1', { verdict: 'cuadra', rectification: 0 }), YO)).toBe(false);
    expect(rectificable(fila('1', { recount: recuento(LUIS, null), verdict: null, rectification: null }), YO)).toBe(false);
    expect(rectificable(fila('1', { rectification: 0 }), YO)).toBe(false);
    expect(rectificable(fila('1', { unit_base: null }), YO)).toBe(false);
    expect(rectificable(fila('1', { recount: recuento({ user_id: YO, name: 'Paty' }) }), YO)).toBe(false);
    expect(rectificable(fila('1', { rectified: RECTIFICADA('generado') }), YO)).toBe(false);
  });
  it('dice por qué no, en una frase, y nada si sí se puede', () => {
    expect(porQueNoSeRectifica(fila('1'), YO)).toBeNull();
    expect(porQueNoSeRectifica(fila('1', { recount: null, verdict: null }), YO)).toBe('Se rectifica cuando la sucursal lo recuente.');
    expect(porQueNoSeRectifica(fila('1', { verdict: 'cuadra', rectification: 0 }), YO)).toBe('Cuadra con Kepler: no hay qué rectificar.');
    expect(porQueNoSeRectifica(fila('1', { recount: recuento({ user_id: YO, name: 'Paty' }) }), YO))
      .toBe('Lo recontaste tú: lo rectifica otra persona de Prevención.');
  });
  it('la rectificada dice entrada o salida y si ya salió a Kepler; sólo la que no salió se deshace', () => {
    expect(textoDeRectificada(RECTIFICADA('generado'))).toEqual({ texto: 'Rectificada · Entrada', detalle: 'por escribir en Kepler', deshacer: true });
    expect(textoDeRectificada({ ...RECTIFICADA('acusado', '12345'), document: 'N-D-30' }))
      .toEqual({ texto: 'Rectificada · Salida', detalle: 'en Kepler, folio 12345', deshacer: false });
  });
});

const RESUMEN: FollowUpListSummary = {
  followup_id: 'f', count_id: 'c1', folio: 'INV-2026-00027', warehouse_id: 'w', warehouse: 'La Piedad Abastos', status: 'abierta', close_reason: null,
  due_at: '2026-12-16T12:00:00Z', expired: false, assignees: [ANA, LUIS], products: { search: 0, recount: 3 },
  tasks: { pending: 0, taken: 0, done: 3, cancelled: 0 }, done: { matches: 1, mismatches: 2, not_measured: 0 },
};
const BANDEJA: FollowUpInbox = { lists: [RESUMEN], unseeded: [] };

describe('[ICR.SEG.5] Rectificar en la pantalla de Prevención', () => {
  let http: HttpTestingController;
  const montar = async (filas: FollowUpRow[], llaves: string[] = [Permission.COMMERCIAL_PREVENTION_VER, Permission.COMMERCIAL_PREVENTION_GESTIONAR]) => {
    await TestBed.configureTestingModule({
      imports: [AlmacenSeguimientoComponent],
      providers: [
        provideHttpClient(), provideHttpClientTesting(), provideRouter([]),
        { provide: PermissionsService, useValue: { has: (p: string) => llaves.includes(p) } },
        { provide: AuthService, useValue: { user: signal({ sub: YO }) } },
      ],
    }).compileComponents();
    http = TestBed.inject(HttpTestingController);
    const f = TestBed.createComponent(AlmacenSeguimientoComponent);
    f.detectChanges();
    http.expectOne((r) => r.url.endsWith('/commercial/inventory/follow-ups')).flush(BANDEJA);
    http.expectOne((r) => r.url.endsWith('/commercial/inventory/follow-ups/c1')).flush({ list: RESUMEN, rows: filas } satisfies FollowUpList);
    f.detectChanges();
    return f;
  };
  const texto = (el: Element | null): string => (el?.textContent ?? '').replace(/\s+/g, ' ').trim();
  const botones = (root: ParentNode, etiqueta: string): HTMLButtonElement[] =>
    [...root.querySelectorAll('button')].filter((b) => texto(b) === etiqueta) as HTMLButtonElement[];

  afterEach(() => {
    http?.verify({ ignoreCancelled: true });
    TestBed.resetTestingModule();
  });

  it('«Rectificar» sólo en la fila que se puede; un clic manda un POST y el doble clic no repite', async () => {
    const f = await montar([
      fila('1'),
      fila('2', { verdict: 'cuadra', rectification: 0, rectification_value: 0 }),
      fila('3', { recount: recuento({ user_id: YO, name: 'Paty' }) }),
      fila('4', { rectified: RECTIFICADA('generado') }),
    ]);
    const el = f.nativeElement as HTMLElement;
    const enTabla = botones(el.querySelector('p-table')!, 'Rectificar');
    expect(enTabla.length).toBe(1);
    expect(texto(el.querySelector('p-table'))).toContain('Rectificada · Entrada');

    enTabla[0].click();
    enTabla[0].click();
    f.detectChanges();
    const posts = http.match((r) => r.method === 'POST' && r.url.endsWith('/follow-ups/c1/tasks/1/rectification'));
    expect(posts.length).toBe(1);
    // el clic en el botón no abre la ficha
    expect(f.componentInstance.abierta()).toBeNull();
    posts[0].flush({ task_id: '1', status: 'rectificada', repeated: false, batch_id: 'b1', document: 'N-A-30', rectification: 3 });
    http.expectOne((r) => r.method === 'GET' && r.url.endsWith('/commercial/inventory/follow-ups/c1'))
      .flush({ list: RESUMEN, rows: [fila('1', { rectified: RECTIFICADA('generado') })] });
    f.detectChanges();
    expect(botones(el.querySelector('p-table')!, 'Rectificar').length).toBe(0);
    expect(texto(el.querySelector('p-table'))).toContain('Rectificada · Entrada');
  });

  it('la ficha deshace mientras el lote no sale; ya en Kepler dice que va con contraajuste', async () => {
    const f = await montar([fila('1', { rectified: RECTIFICADA('generado') }), fila('2', { rectified: RECTIFICADA('acusado', '777') })]);
    const c = f.componentInstance;
    c.abrir(c.filas()[0]);
    f.detectChanges();
    http.expectOne((r) => r.url.endsWith('/follow-ups/c1/items/i1')).flush({ row: c.filas()[0], counted_by: [], excluded: [], history: [] });
    f.detectChanges();
    const deshacer = botones(document, 'Deshacer');
    expect(deshacer.length).toBe(1);
    deshacer[0].click();
    f.detectChanges();
    http.expectOne((r) => r.method === 'DELETE' && r.url.endsWith('/follow-ups/c1/tasks/1/rectification'))
      .flush({ task_id: '1', status: 'sin_rectificar', repeated: false, batch_id: null, document: null, rectification: null });
    http.expectOne((r) => r.method === 'GET' && r.url.endsWith('/commercial/inventory/follow-ups/c1')).flush({ list: RESUMEN, rows: c.filas() });
    f.detectChanges();

    c.abrir(c.filas()[1]);
    f.detectChanges();
    http.expectOne((r) => r.url.endsWith('/follow-ups/c1/items/i2')).flush({ row: c.filas()[1], counted_by: [], excluded: [], history: [] });
    f.detectChanges();
    expect(botones(document, 'Deshacer').length).toBe(0);
    expect(document.body.textContent).toContain('Ya salió a Kepler: se corrige con un contraajuste.');
    expect(document.body.textContent).toContain('en Kepler, folio 777');
  });

  it('sin la llave de gestionar no hay «Rectificar» ni «Deshacer»', async () => {
    const f = await montar([fila('1'), fila('2', { rectified: RECTIFICADA('generado') })], [Permission.COMMERCIAL_PREVENTION_VER]);
    expect(botones(f.nativeElement, 'Rectificar').length).toBe(0);
    const c = f.componentInstance;
    c.abrir(c.filas()[1]);
    f.detectChanges();
    http.expectOne((r) => r.url.endsWith('/follow-ups/c1/items/i2')).flush({ row: c.filas()[1], counted_by: [], excluded: [], history: [] });
    f.detectChanges();
    expect(botones(document, 'Deshacer').length).toBe(0);
  });

  it('si el servidor dice que no, el aviso trae su motivo y la lista se relee', async () => {
    const f = await montar([fila('1')]);
    botones(f.nativeElement.querySelector('p-table'), 'Rectificar')[0].click();
    http.expectOne((r) => r.method === 'POST').flush({ code: 'CUADRA', message: 'Cuadra con Kepler: no hay qué rectificar.' }, { status: 409, statusText: 'Conflict' });
    http.expectOne((r) => r.method === 'GET' && r.url.endsWith('/commercial/inventory/follow-ups/c1')).flush({ list: RESUMEN, rows: [fila('1', { verdict: 'cuadra', rectification: 0 })] });
    f.detectChanges();
    expect(f.componentInstance.rectificando()).toBeNull();
    expect(botones(f.nativeElement, 'Rectificar').length).toBe(0);
  });
});
