import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { NEVER, of } from 'rxjs';
import type { PresaleReviewDetail, PresaleReviewInboxResponse, PresaleReviewInboxRow } from '@megadulces/contracts';
import { Permission } from '../../../core/constants/permissions';
import { AlmacenRevisionPreventaComponent } from './almacen-revision-preventa.component';
import { PresaleReviewService } from '../presale-review.service';
import { AlmacenPreventaService } from '../almacen-preventa.service';
import { UsoService } from '../../../core/services/uso.service';
import { AuthService } from '../../../core/services/auth.service';
import { PermissionsService } from '../../../core/services/permissions.service';
import { EtiquetaPedidoService } from '../etiqueta-pedido.service';

/**
 * `[MCP.40.3.1]` Quien tiene la clave de cobrar en Kepler, al terminar la revisión SE QUEDA en el pedido revisado:
 * ahí está «Cobrar en Kepler». Antes saltaba al siguiente y el botón no se veía nunca (David, 2026-12-15, probando
 * con la cajera de prueba: «cuando termino de revisar un solo pedido no me sale el botón de cobrar en Kepler»).
 * Sin la clave, el flujo de siempre: termina y sigue con el siguiente.
 */
const fila = (p: Partial<PresaleReviewInboxRow> = {}): PresaleReviewInboxRow => ({
  order_id: 'o-carm', code: 'PD-2026-00138', customer_name: 'ABARROTES CARMELITA', seller_name: 'Vendedor PH',
  warehouse_name: 'Padre Hidalgo', requested_delivery_date: '2026-10-29', lines: 2, total: 380,
  finished: { user_id: 's1', name: 'Juan Surtidor', at: '2026-10-29T16:00:00.000Z' },
  pick_outcome: 'completo', state: 'por_revisar', reviewed: null, group_code: null, instructions: null, ...p,
});
const OTRO = fila({ order_id: 'o-dos', code: 'PD-2026-00139', customer_name: 'TIENDA DOS' });
const bandeja = (data: PresaleReviewInboxRow[]): PresaleReviewInboxResponse => ({ today: '2026-10-29', pending: data.length, truncated: false, scope: 'propios', data });
const DETALLE = (): PresaleReviewDetail => ({
  order: fila(),
  lines: [
    { key: 'l1', product_id: 'p1', product_name: 'PALETA PAYASO GRANDE', sku: '44340', unit: 'CJA', factor: 24, ordered: 1, picked: 1, restorable: true, stock: { state: 'con_existencia', qty: 14, checked_at: null } },
    { key: 'l2', product_id: 'p2', product_name: 'CHICLE BOTANERO', sku: '55100', unit: 'PAQ', factor: 10, ordered: 2, picked: 2, restorable: true, stock: { state: 'con_existencia', qty: 65, checked_at: null } },
  ],
});
const REVISADO = (): PresaleReviewDetail => {
  const d = DETALLE();
  return { ...d, order: { ...d.order, state: 'revisado', reviewed: { user_id: 'c1', name: 'Cajera', at: '2026-10-29T16:30:00.000Z' } } };
};

describe('AlmacenRevisionPreventaComponent · con la clave de Kepler se queda a cobrar al terminar (MCP.40.3.1)', () => {
  let fix: ComponentFixture<AlmacenRevisionPreventaComponent>;
  let api: Record<'inbox' | 'detail' | 'finish' | 'search', ReturnType<typeof vi.fn>>;

  const el = (): HTMLElement => fix.nativeElement as HTMLElement;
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
  const teclear = (t: string): void => {
    const c = el().querySelector('#rv-conteo') as HTMLInputElement;
    c.value = t; c.dispatchEvent(new Event('input')); fix.detectChanges();
    c.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' })); fix.detectChanges();
  };
  const contarTodo = (): void => { buscar('44340'); teclear('1'); buscar('55100'); teclear('2'); };
  const pidioDetalle = (id: string): number => api.detail.mock.calls.filter((c) => c[0] === id).length;

  async function montar(conClave: boolean, pendientes: PresaleReviewInboxRow[] = [fila()]): Promise<void> {
    try { localStorage.clear(); } catch { /* sin almacenamiento */ }
    vi.spyOn(PermissionsService.prototype, 'hasExplicit').mockImplementation((k) => conClave && k === Permission.PREVENTA_COBRAR_EN_KEPLER);
    api = {
      inbox: vi.fn(() => of(bandeja(pendientes))),
      detail: vi.fn(() => of(DETALLE())),
      finish: vi.fn(() => of({ order_id: 'o-carm', review: { lines: [], total_before: 380, total_after: 380 } })),
      search: vi.fn((q: string) => of({ q, data: [], truncated: false })),
    };
    await TestBed.configureTestingModule({
      imports: [AlmacenRevisionPreventaComponent],
      providers: [
        provideRouter([]), { provide: PresaleReviewService, useValue: api }, { provide: UsoService, useValue: { reportarIncidente: vi.fn() } },
        { provide: EtiquetaPedidoService, useValue: { imprimir: vi.fn(() => Promise.resolve('con_liga')) } },
        // La vista previa del ticket no contesta: aquí sólo importa que el botón de cobrar esté a la vista.
        { provide: AlmacenPreventaService, useValue: { keplerTicketPreview: vi.fn(() => NEVER), keplerTicketCharge: vi.fn(() => NEVER) } },
        { provide: AuthService, useValue: { user: () => ({ sub: 'c1' }) } },
      ],
    }).compileComponents();
    fix = TestBed.createComponent(AlmacenRevisionPreventaComponent);
    fix.detectChanges();
    await fix.whenStable();
    await TestBed.inject(Router).navigate([], { queryParams: { pedido: 'o-carm' } });
    fix.detectChanges();
  }

  afterEach(() => { TestBed.resetTestingModule(); vi.restoreAllMocks(); });

  it('⭐ con la clave: al terminar se queda en el pedido revisado y aparece «Cobrar en Kepler»', async () => {
    await montar(true);
    contarTodo();
    api.detail.mockReturnValueOnce(of(REVISADO()));
    api.inbox.mockReturnValue(of(bandeja([])));
    clic('Terminar la revisión y cobrar');
    await fix.whenStable(); fix.detectChanges();
    expect(api.finish).toHaveBeenCalledTimes(1);
    expect(pidioDetalle('o-carm')).toBe(2);
    expect(el().querySelector('app-cobrar-kepler')).not.toBeNull();
    expect(el().textContent).toContain('Este pedido ya se revisó');
    // Era el único: de aquí se vuelve a la lista.
    expect(boton('Volver a la lista')).toBeDefined();
  });

  it('con la clave y otro pendiente: desde el pedido cobrado se sigue con el siguiente', async () => {
    await montar(true, [fila(), OTRO]);
    contarTodo();
    api.detail.mockReturnValueOnce(of(REVISADO()));
    api.inbox.mockReturnValue(of(bandeja([OTRO])));
    clic('Terminar la revisión y cobrar');
    await fix.whenStable(); fix.detectChanges();
    expect(el().querySelector('app-cobrar-kepler')).not.toBeNull();
    expect(pidioDetalle('o-dos')).toBe(0);
    clic('Seguir con el siguiente · PD-2026-00139');
    await fix.whenStable(); fix.detectChanges();
    expect(pidioDetalle('o-dos')).toBe(1);
  });

  it('NEGATIVO: sin la clave, el flujo de siempre: termina, no se queda y no hay «Cobrar en Kepler»', async () => {
    await montar(false, [fila(), OTRO]);
    contarTodo();
    expect(boton('Terminar la revisión y cobrar')).toBeUndefined();
    clic('Terminar y seguir con el siguiente');
    await fix.whenStable(); fix.detectChanges();
    expect(api.finish).toHaveBeenCalledTimes(1);
    expect(pidioDetalle('o-carm')).toBe(1);
    expect(pidioDetalle('o-dos')).toBe(1);
    expect(el().querySelector('app-cobrar-kepler')).toBeNull();
  });
});
