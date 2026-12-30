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
import { textoDeEtapa } from '../../comercial/pages/ajuste-inicial.logic';
import { porQueNoSeRectifica, resultado, sinFichaPorContar } from '../seguimiento/seguimiento.logic';

/**
 * `[ICR.SEG.27]` Prevención saca de la lista lo que la sucursal no puede contar: el producto sin ficha de Kepler. El botón sólo
 * aparece ahí y con la llave de gestionar; se confirma con su motivo, dice qué mercancía queda fuera y manda UN POST.
 */
const PERSONA = { user_id: 'u-1', name: 'Persona Uno' };
const fila = (id: string, o: Partial<FollowUpRow> = {}): FollowUpRow => ({
  task_id: id, item_id: `i${id}`, product_id: 'p', sku: `1000${id}`, name: `Producto ${id}`, abc_class: 'A', kind: 'recontar', close_class: 'P',
  follow_up_group: 'A', unit_base: 'PZA', units: [{ unit: 'PZA', factor: 1, native: true }], expected_qty: 0, counted_qty: 12, counted_source: null,
  variance_qty: 12, unit_cost: null, variance_value: null, final_qty: 12, status: 'tomada', owner: PERSONA, map_bins: ['TE04'], counted_bins: ['TE05'], recount: null,
  verdict: null, rectification: null, rectification_value: null, finding: null, cancel_reason: null, rectified: null, ...o,
});
const SIN_FICHA = (id: string, o: Partial<FollowUpRow> = {}) => fila(id, { unit_base: null, units: [], ...o });
const RESUMEN: FollowUpListSummary = {
  followup_id: 'f', count_id: 'c1', folio: 'INV-1', warehouse_id: 'w', warehouse: 'La Piedad Abastos', status: 'abierta', close_reason: null,
  due_at: '2026-12-31T12:00:00Z', expired: false, assignees: [], products: { search: 0, recount: 2 },
  tasks: { pending: 0, taken: 2, done: 0, cancelled: 0 }, done: { matches: 0, mismatches: 0, not_measured: 0 },
};
const BANDEJA: FollowUpInbox = { lists: [RESUMEN], unseeded: [] };
const LLAVES = [Permission.COMMERCIAL_PREVENTION_VER, Permission.COMMERCIAL_PREVENTION_GESTIONAR];

describe('[ICR.SEG.27] la regla', () => {
  it('sólo lo que falta por contar y no tiene ficha', () => {
    expect(sinFichaPorContar(SIN_FICHA('1'), true)).toBe(true);
    expect(sinFichaPorContar(fila('1'), true)).toBe(false);
    expect(sinFichaPorContar(SIN_FICHA('1', { status: 'cancelada' }), true)).toBe(false);
  });
  it('si no se leyó ninguna ficha de la sucursal, no se culpa al producto', () => {
    expect(sinFichaPorContar(SIN_FICHA('1'), false)).toBe(false);
    expect(resultado(SIN_FICHA('1'))).toMatchObject({ texto: 'Por contar', detalle: 'Persona Uno' });
  });
  it('el inventario terminado dice cuántos se sacaron, no «240 de 241»', () => {
    const e = { etapa: 'finalizado' as const, abierta: false, total: 241, contados: 240, sin_rectificar: 0, vence: null };
    expect(textoDeEtapa(e).detalle).toBe('Prevención revisó 240 productos y sacó 1 de la lista.');
    expect(textoDeEtapa({ ...e, contados: 241 }).detalle).toBe('Prevención revisó 241 de 241 productos.');
  });
  it('la tabla dice por qué nadie lo cuenta y, ya fuera, el motivo', () => {
    expect(resultado(SIN_FICHA('1'), true)).toMatchObject({ texto: 'Por contar', detalle: 'Sin ficha en Kepler' });
    expect(resultado(SIN_FICHA('1', { status: 'cancelada', cancel_reason: 'Es una muestra' }))).toMatchObject({ texto: 'Cancelado', detalle: 'Es una muestra' });
  });
  it('no promete que se rectifica «cuando la sucursal lo recuente» si no se puede contar', () => {
    expect(porQueNoSeRectifica(SIN_FICHA('1'), 'u', true)).toBe('No tiene ficha en Kepler: no hay contra qué rectificar.');
    expect(porQueNoSeRectifica(SIN_FICHA('1', { status: 'cancelada' }), 'u')).toBe('No se contó: no hay qué rectificar.');
  });
});

describe('[ICR.SEG.27] Sacar de la lista en la pantalla de Prevención', () => {
  let http: HttpTestingController;
  const texto = (el: Element | null): string => (el?.textContent ?? '').replace(/\s+/g, ' ').trim();
  const botones = (): HTMLButtonElement[] => [...document.querySelectorAll('button')].filter((b) => texto(b) === 'Sacar de la lista') as HTMLButtonElement[];
  const esLista = (r: { method: string; url: string }) => r.method === 'GET' && r.url.endsWith('/commercial/inventory/follow-ups/c1');
  const montar = async (filas: FollowUpRow[], llaves: string[] = LLAVES, leidas = true) => {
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
    http.expectOne((r) => r.url.endsWith('/commercial/inventory/follow-ups')).flush(BANDEJA);
    http.expectOne(esLista).flush({ list: RESUMEN, rows: filas, kepler_items_read: leidas } satisfies FollowUpList);
    f.detectChanges();
    const abrir = (i: number) => {
      const r = f.componentInstance.filas()[i];
      f.componentInstance.abrir(r);
      f.detectChanges();
      http.expectOne((q) => q.url.endsWith(`/follow-ups/c1/items/${r.item_id}`)).flush({ row: r, counted_by: [], excluded: [], history: [] });
      f.detectChanges();
    };
    return { f, abrir };
  };
  afterEach(() => {
    http?.verify({ ignoreCancelled: true });
    TestBed.resetTestingModule();
  });

  it('el botón está en la ficha del que no tiene ficha de Kepler, no en la del que sí', async () => {
    const { abrir } = await montar([fila('1'), SIN_FICHA('2')]);
    abrir(0);
    expect(botones().length).toBe(0);
    abrir(1);
    expect(botones().length).toBe(1);
  });

  it('si no se leyeron las fichas de la sucursal, no hay rótulo ni botón en ninguno', async () => {
    const { f, abrir } = await montar([SIN_FICHA('1'), SIN_FICHA('2')], LLAVES, false);
    expect(texto(f.nativeElement.querySelector('p-table'))).not.toContain('Sin ficha en Kepler');
    abrir(0);
    expect(botones().length).toBe(0);
  });

  it('sin la llave de gestionar se dice por qué no se cuenta, sin botón', async () => {
    const { abrir } = await montar([SIN_FICHA('1')], [Permission.COMMERCIAL_PREVENTION_VER]);
    abrir(0);
    expect(document.body.textContent).toContain('No tiene ficha en Kepler: la sucursal no puede contarlo.');
    expect(botones().length).toBe(0);
  });

  it('confirma diciendo qué queda fuera y que la lista termina; el doble clic manda un solo POST con su motivo', async () => {
    const { f, abrir } = await montar([SIN_FICHA('1')]);
    abrir(0);
    botones()[0].click();
    f.detectChanges();
    await f.whenStable();
    f.detectChanges();
    const dialogo = texto([...document.querySelectorAll('[role=dialog]')].find((d) => /No se puede deshacer/.test(d.textContent ?? '')) ?? null);
    expect(dialogo).toContain('Producto 1');
    expect(dialogo).toContain('Se contó 12 en el inventario: esa mercancía queda sin registrar en Kepler.');
    expect(dialogo).toContain('Es lo último por contar: la lista termina.');
    f.componentInstance.motivoSacar.set('  No está dado de alta  ');
    f.detectChanges();
    const confirmar = botones().at(-1)!;
    confirmar.click();
    confirmar.click();
    const posts = http.match((r) => r.method === 'POST' && r.url.endsWith('/follow-ups/c1/tasks/1/removal'));
    expect(posts.map((p) => p.request.body)).toEqual([{ reason: 'No está dado de alta' }]);
    posts[0].flush({ task_id: '1', status: 'cancelada', repeated: false, list_closed: true });
    http.expectOne(esLista).flush({ list: { ...RESUMEN, status: 'terminada', close_reason: 'se_conto_todo' }, rows: [SIN_FICHA('1', { status: 'cancelada', cancel_reason: 'No está dado de alta' })] });
    f.detectChanges();
    expect(f.componentInstance.porSacar()).toBeNull();
    expect(texto(f.nativeElement.querySelector('p-table'))).toContain('No está dado de alta');
  });

  it('con más por contar no dice que la lista termina, y sin motivo no se puede confirmar', async () => {
    const { f } = await montar([SIN_FICHA('1'), fila('2')]);
    f.componentInstance.abrirSacar(f.componentInstance.filas()[0]);
    f.componentInstance.motivoSacar.set('  ');
    f.detectChanges();
    await f.whenStable();
    f.detectChanges();
    expect(document.body.textContent).not.toContain('la lista termina');
    expect(botones().at(-1)!.disabled).toBe(true);
    f.componentInstance.sacar();
    http.expectNone((r) => r.method === 'POST');
  });

  it('si el servidor dice que no, el motivo se lee en la ventana y lo escrito no se pierde', async () => {
    const { f } = await montar([SIN_FICHA('1')]);
    const c = f.componentInstance;
    c.abrirSacar(c.filas()[0]);
    c.sacar();
    http.expectOne((r) => r.method === 'POST').flush(
      { code: 'TIENE_FICHA_EN_KEPLER', message: 'Este producto sí está en Kepler: la sucursal lo tiene que contar.' }, { status: 409, statusText: 'Conflict' });
    expect(c.errorSacar()).toBe('Este producto sí está en Kepler: la sucursal lo tiene que contar.');
    expect([c.porSacar()?.task_id, c.motivoSacar(), c.sacando()]).toEqual(['1', 'No tiene ficha en Kepler', false]);
  });
});
