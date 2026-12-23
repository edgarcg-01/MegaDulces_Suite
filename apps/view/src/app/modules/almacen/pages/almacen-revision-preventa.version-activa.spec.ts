import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { NEVER, of } from 'rxjs';
import type { PresaleReviewDetail, PresaleReviewInboxResponse, PresaleReviewInboxRow } from '@megadulces/contracts';
import { AlmacenRevisionPreventaComponent } from './almacen-revision-preventa.component';
import { PresaleReviewService } from '../presale-review.service';
import { AlmacenPreventaService } from '../almacen-preventa.service';
import { UsoService } from '../../../core/services/uso.service';
import { AuthService } from '../../../core/services/auth.service';
import { PermissionsService } from '../../../core/services/permissions.service';
import { EtiquetaPedidoService } from '../etiqueta-pedido.service';

/**
 * `[MCP.78]` Un producto duplicado sin clave de Kepler (un «fantasma») con versión activa: la pantalla le dice a la cajera
 * que lo cambie por ella, con un botón; lo marcado se puede deshacer y viaja al terminar como `swaps`. Los productos no se borran.
 */
const fila = (p: Partial<PresaleReviewInboxRow> = {}): PresaleReviewInboxRow => ({
  order_id: 'o-carm', code: 'PD-2026-00138', customer_name: 'ABARROTES CARMELITA', seller_name: 'Vendedor PH',
  warehouse_name: 'Padre Hidalgo', requested_delivery_date: '2026-10-29', lines: 2, total: 380,
  finished: { user_id: 's1', name: 'Juan Surtidor', at: '2026-10-29T16:00:00.000Z' },
  pick_outcome: 'completo', state: 'por_revisar', reviewed: null, group_code: null, instructions: null, ...p,
});
const bandeja = (data: PresaleReviewInboxRow[]): PresaleReviewInboxResponse => ({ today: '2026-10-29', pending: data.length, truncated: false, scope: 'propios', data });
const DETALLE = (): PresaleReviewDetail => ({
  order: fila(),
  lines: [
    { key: 'l1', product_id: 'p1', product_name: 'PALETA PAYASO GRANDE', sku: '44340', unit: 'CJA', factor: 24, ordered: 1, picked: 1, restorable: true, stock: { state: 'con_existencia', qty: 14, checked_at: null } },
    { key: 'l2', product_id: 'p2-viejo', product_name: 'CHICLE BOTANERO VIEJO', sku: null, unit: 'PAQ', factor: 10, ordered: 2, picked: 2, restorable: true, stock: null,
      active_version: { product_id: 'p2', sku: '55100', product_name: 'CHICLE BOTANERO' } },
  ],
});
describe('AlmacenRevisionPreventaComponent · cambiar un duplicado por su versión activa [MCP.78]', () => {
  let fix: ComponentFixture<AlmacenRevisionPreventaComponent>;
  let api: Record<'inbox' | 'detail' | 'finish' | 'search' | 'addCandidates', ReturnType<typeof vi.fn>>;

  const el = (): HTMLElement => fix.nativeElement as HTMLElement;
  const texto = (): string => (el().textContent ?? '').replace(/\s+/g, ' ');
  const boton = (t: string): HTMLButtonElement | undefined =>
    Array.from(el().querySelectorAll('button')).find((b) => (b.textContent ?? '').replace(/\s+/g, ' ').includes(t)) as HTMLButtonElement | undefined;
  const clic = (t: string): void => {
    const b = boton(t);
    if (!b) throw new Error(`no hay botón «${t}»`);
    b.click();
    fix.detectChanges();
  };
  const buscar = (t: string): void => {
    const c = el().querySelector('#rv-scan-in') as HTMLInputElement;
    c.value = t;
    c.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
    fix.detectChanges();
  };
  const teclear = (sel: string, t: string, enter = true): void => {
    const c = el().querySelector(sel) as HTMLInputElement;
    c.value = t; c.dispatchEvent(new Event('input')); fix.detectChanges();
    if (enter) { c.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' })); fix.detectChanges(); }
  };

  beforeEach(async () => {
    try { localStorage.clear(); } catch { /* sin almacenamiento */ }
    vi.spyOn(PermissionsService.prototype, 'hasExplicit').mockReturnValue(false);
    api = {
      inbox: vi.fn(() => of(bandeja([fila()]))),
      detail: vi.fn(() => of(DETALLE())),
      finish: vi.fn(() => of({ order_id: 'o-carm', review: { lines: [], total_before: 380, total_after: 393.5 } })),
      search: vi.fn((q: string) => of({ q, data: [], truncated: false })),
      addCandidates: vi.fn((_o: string, q: string) => of({ q, data: [] })),
    };
    await TestBed.configureTestingModule({
      imports: [AlmacenRevisionPreventaComponent],
      providers: [
        provideRouter([]), { provide: PresaleReviewService, useValue: api }, { provide: UsoService, useValue: { reportarIncidente: vi.fn() } },
        { provide: EtiquetaPedidoService, useValue: { imprimir: vi.fn(() => Promise.resolve('con_liga')), armar: vi.fn() } },
        { provide: AlmacenPreventaService, useValue: { keplerTicketPreview: vi.fn(() => NEVER), keplerTicketCharge: vi.fn(() => NEVER) } },
        { provide: AuthService, useValue: { user: () => ({ sub: 'c1' }) } },
      ],
    }).compileComponents();
    fix = TestBed.createComponent(AlmacenRevisionPreventaComponent);
    fix.detectChanges();
    await fix.whenStable();
    await TestBed.inject(Router).navigate([], { queryParams: { pedido: 'o-carm' } });
    fix.detectChanges();
  });

  afterEach(() => { TestBed.resetTestingModule(); vi.restoreAllMocks(); });

  const terminarTodo = (): void => {
    buscar('44340'); teclear('#rv-conteo', '1');
    buscar('CHICLE BOTANERO VIEJO'); teclear('#rv-conteo', '2');
  };
  const aviso = 'es un producto duplicado, sin clave de Kepler: cámbialo por su versión activa, «CHICLE BOTANERO» (SKU 55100)';

  it('⭐ le dice que lo cambie por su versión activa, y lo cambiado viaja al terminar', () => {
    terminarTodo();
    expect(texto()).toContain(aviso);
    clic('Cambiar por su versión activa');
    expect(texto()).not.toContain(aviso);
    expect(texto()).toContain('«CHICLE BOTANERO VIEJO» se cobra como «CHICLE BOTANERO» (SKU 55100)');
    expect(texto()).toContain('Se cobra como CHICLE BOTANERO · SKU 55100');
    clic('Terminar y seguir con el siguiente');
    expect(api.finish.mock.calls[0][1].swaps).toEqual([{ key: 'l2', product_id: 'p2' }]);
  });

  it('«Deshacer» lo regresa: el aviso vuelve y no viaja ningún cambio', () => {
    terminarTodo();
    clic('Cambiar por su versión activa');
    clic('Deshacer');
    expect(texto()).toContain(aviso);
    clic('Terminar y seguir con el siguiente');
    expect(api.finish.mock.calls[0][1].swaps).toBeUndefined();
  });

  it('con versión activa no cuenta como «sin clave» (no se le dice «quítalo o cobra a mano»)', () => {
    terminarTodo();
    const c = fix.componentInstance as unknown as { sinClaveKepler: () => unknown[]; porCambiar: () => Array<{ key: string }> };
    expect(c.sinClaveKepler()).toEqual([]);
    expect(c.porCambiar().map((l) => l.key)).toEqual(['l2']);
  });
});
