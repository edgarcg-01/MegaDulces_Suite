import { ComponentFixture, TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { provideRouter, Router } from '@angular/router';
import { NEVER, of } from 'rxjs';
import type { PresaleReviewDetail, PresaleReviewInboxResponse, PresaleReviewInboxRow } from '@megadulces/contracts';
import { Permission } from '../../../core/constants/permissions';
import { AlmacenRevisionPreventaComponent } from './almacen-revision-preventa.component';
import { CobrarKeplerComponent } from '../components/cobrar-kepler.component';
import { PresaleReviewService } from '../presale-review.service';
import { AlmacenPreventaService } from '../almacen-preventa.service';
import { UsoService } from '../../../core/services/uso.service';
import { AuthService } from '../../../core/services/auth.service';
import { PermissionsService } from '../../../core/services/permissions.service';
import { EtiquetaPedidoService } from '../etiqueta-pedido.service';

/**
 * `[MCP.77.4]` Quien cobra en Kepler desde Revisión ya no recibe la etiqueta al terminar (MCP.51): espera al cobro y sale
 * en el mismo envío que el ticket (el dev, 2026-12-21: «quiero que salgan al mismo tiempo»). Si deja el pedido sin cobrar,
 * sale al dejarlo; si la imprime a mano, ya no se repite. Sin la clave de cobrar, MCP.51 de siempre (su propia prueba).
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
    { key: 'l2', product_id: 'p2', product_name: 'CHICLE BOTANERO', sku: '55100', unit: 'PAQ', factor: 10, ordered: 2, picked: 2, restorable: true, stock: { state: 'con_existencia', qty: 65, checked_at: null } },
  ],
});
const REVISADO = (): PresaleReviewDetail => {
  const d = DETALLE();
  return { ...d, order: { ...d.order, state: 'revisado', reviewed: { user_id: 'c1', name: 'Cajera', at: '2026-10-29T16:30:00.000Z' } } };
};
const PAPEL = { html: '<div class="pt">PD-2026-00138</div>', css: '.pt{}' };

describe('AlmacenRevisionPreventaComponent · la etiqueta en espera no se pierde al recargar [MCP.77.4]', () => {
  let fix: ComponentFixture<AlmacenRevisionPreventaComponent>;
  let api: Record<'inbox' | 'detail' | 'finish' | 'search', ReturnType<typeof vi.fn>>;
  let etq: { imprimir: ReturnType<typeof vi.fn>; armar: ReturnType<typeof vi.fn> };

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
  const cobro = (): CobrarKeplerComponent => fix.debugElement.query(By.directive(CobrarKeplerComponent)).componentInstance as CobrarKeplerComponent;
  const listo = async (): Promise<void> => { for (let i = 0; i < 3; i++) { await fix.whenStable(); await Promise.resolve(); fix.detectChanges(); } };

  async function terminarConClave(armar: () => Promise<unknown> = () => Promise.resolve({ papel: PAPEL, liga: 'con_liga' })): Promise<void> {
    try { localStorage.clear(); } catch { /* sin almacenamiento */ }
    vi.spyOn(PermissionsService.prototype, 'hasExplicit').mockImplementation((k) => k === Permission.PREVENTA_COBRAR_EN_KEPLER);
    api = {
      inbox: vi.fn(() => of(bandeja([fila()]))),
      detail: vi.fn(() => of(DETALLE())),
      finish: vi.fn(() => of({ order_id: 'o-carm', review: { lines: [], total_before: 380, total_after: 380 } })),
      search: vi.fn((q: string) => of({ q, data: [], truncated: false })),
    };
    etq = { imprimir: vi.fn(() => Promise.resolve('con_liga')), armar: vi.fn(armar) };
    await TestBed.configureTestingModule({
      imports: [AlmacenRevisionPreventaComponent],
      providers: [
        provideRouter([]), { provide: PresaleReviewService, useValue: api }, { provide: UsoService, useValue: { reportarIncidente: vi.fn() } },
        { provide: EtiquetaPedidoService, useValue: etq },
        { provide: AlmacenPreventaService, useValue: { keplerTicketPreview: vi.fn(() => NEVER), keplerTicketCharge: vi.fn(() => NEVER) } },
        { provide: AuthService, useValue: { user: () => ({ sub: 'c1' }) } },
      ],
    }).compileComponents();
    fix = TestBed.createComponent(AlmacenRevisionPreventaComponent);
    fix.detectChanges();
    await fix.whenStable();
    await TestBed.inject(Router).navigate([], { queryParams: { pedido: 'o-carm' } });
    fix.detectChanges();
    contarTodo();
    api.detail.mockReturnValueOnce(of(REVISADO()));
    clic('Terminar la revisión y cobrar');
    await listo();
  }

  afterEach(() => { TestBed.resetTestingModule(); vi.restoreAllMocks(); });

  const cerrar = (): ReturnType<typeof vi.fn> => {
    const preventDefault = vi.fn();
    fix.componentInstance.alCerrarVentana({ preventDefault } as unknown as BeforeUnloadEvent);
    return preventDefault;
  };

  // Recargar (F5) o cerrar la pestaña no destruye el componente: la etiqueta en espera se perdía sin avisar.
  it('⭐ con la etiqueta esperando al cobro, recargar o cerrar pide confirmación', async () => {
    await terminarConClave();
    expect(cerrar()).toHaveBeenCalled();
  });

  it('ya entregada al cobro, recargar no pregunta nada', async () => {
    await terminarConClave();
    cobro().etiquetaTomada.emit();
    fix.detectChanges();
    expect(cerrar()).not.toHaveBeenCalled();
  });
});
