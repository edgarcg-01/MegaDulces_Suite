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
 * `[MCP.40.2.2]` Un producto sin clave de Kepler no se puede cobrar en Kepler. En prod (2026-12-15) la cajera se enteró
 * DESPUÉS de terminar la revisión, con «1 renglón(es) sin clave de producto» y sin decir cuál. Ahora se dice antes de
 * terminar, con el nombre, cuando todavía se puede quitar. Sin la clave de cobrar, no se dice nada (no le toca).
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
    { key: 'l2', product_id: 'p2', product_name: 'CHOC MALVABON FRESA', sku: null, unit: 'PAQ', factor: 10, ordered: 2, picked: 2, restorable: true, stock: { state: 'con_existencia', qty: 65, checked_at: null } },
  ],
});

describe('AlmacenRevisionPreventaComponent · producto sin clave de Kepler (MCP.40.2.2)', () => {
  let fix: ComponentFixture<AlmacenRevisionPreventaComponent>;

  const el = (): HTMLElement => fix.nativeElement as HTMLElement;
  const texto = (): string => (el().textContent ?? '').replace(/\s+/g, ' ');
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
  const contarTodo = (): void => { buscar('44340'); teclear('1'); buscar('CHOC MALVABON FRESA'); teclear('2'); };

  async function montar(conClave: boolean): Promise<void> {
    try { localStorage.clear(); } catch { /* sin almacenamiento */ }
    vi.spyOn(PermissionsService.prototype, 'hasExplicit').mockImplementation((k) => conClave && k === Permission.PREVENTA_COBRAR_EN_KEPLER);
    const api = {
      inbox: vi.fn(() => of(bandeja([fila()]))),
      detail: vi.fn(() => of(DETALLE())),
      finish: vi.fn(() => NEVER),
      search: vi.fn((q: string) => of({ q, data: [], truncated: false })),
    };
    await TestBed.configureTestingModule({
      imports: [AlmacenRevisionPreventaComponent],
      providers: [
        provideRouter([]), { provide: PresaleReviewService, useValue: api }, { provide: UsoService, useValue: { reportarIncidente: vi.fn() } },
        { provide: EtiquetaPedidoService, useValue: { imprimir: vi.fn(() => Promise.resolve('con_liga')) } },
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

  it('⭐ con la clave de cobrar: antes de terminar dice cuál producto no tiene clave de Kepler y qué hacer', async () => {
    await montar(true);
    // Mientras cuenta, el renglón ya lo marca.
    expect(el().querySelectorAll('.rv-sin-clave').length).toBe(1);
    contarTodo();
    const aviso = el().querySelector('.rv-aviso-clave');
    expect(aviso).not.toBeNull();
    expect(aviso?.textContent).toContain('CHOC MALVABON FRESA');
    expect(aviso?.textContent).toContain('quítalo del pedido o cobra este pedido a mano en Kepler');
    expect(aviso?.textContent).not.toContain('PALETA PAYASO GRANDE');
    // El renglón también lo marca, y el que sí tiene clave no.
    expect(texto()).toContain('Sin clave de Kepler');
    expect(el().querySelectorAll('.rv-sin-clave').length).toBe(1);
  });

  it('NEGATIVO: sin la clave de cobrar no hay aviso (no le toca a quien no cobra)', async () => {
    await montar(false);
    contarTodo();
    expect(texto()).toContain('Pedido revisado');
    expect(el().querySelector('.rv-aviso-clave')).toBeNull();
    expect(el().querySelector('.rv-sin-clave')).toBeNull();
  });
});
