import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { NEVER, of } from 'rxjs';
import type { PresaleReviewDetail, PresaleReviewInboxResponse, PresaleReviewInboxRow } from '@megadulces/contracts';
import { Permission } from '../../../core/constants/permissions';
import { AlmacenRevisionPreventaComponent } from './almacen-revision-preventa.component';
import { PresaleReviewService } from '../presale-review.service';
import { AlmacenPreventaService } from '../almacen-preventa.service';
import { limpiarRastroDeSesion } from '@megadulces/ui-web';
import { UsoService } from '../../../core/services/uso.service';
import { AuthService } from '../../../core/services/auth.service';
import { PermissionsService } from '../../../core/services/permissions.service';
import { EtiquetaPedidoService } from '../etiqueta-pedido.service';

/**
 * `[MCP.10.2]` Recargar la página o volver a entrar tras vencerse la sesión NO pierde lo que la cajera llevaba: lo contado
 * y la cantidad a medio escribir (David, 2026-12-15: «cuando actualizo se me borra todo el trabajo»).
 * Pero lo contado por una persona no se le presenta a otra en la misma PC.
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

describe('AlmacenRevisionPreventaComponent · el avance sobrevive a recargar y a la sesión vencida (MCP.10.2)', () => {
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
  const recargar = async (quien = 'c1'): Promise<void> => { TestBed.resetTestingModule(); vi.restoreAllMocks(); await montar(quien); };
  const conteo = (): HTMLInputElement | null => el().querySelector('#rv-conteo');

  beforeEach(() => localStorage.clear());

  async function montar(quien = 'c1'): Promise<void> {
    vi.spyOn(PermissionsService.prototype, 'hasExplicit').mockImplementation((k) => k === Permission.PREVENTA_COBRAR_EN_KEPLER);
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
        { provide: AuthService, useValue: { user: () => ({ sub: quien }) } },
      ],
    }).compileComponents();
    fix = TestBed.createComponent(AlmacenRevisionPreventaComponent);
    fix.detectChanges();
    await fix.whenStable();
    await TestBed.inject(Router).navigate([], { queryParams: { pedido: 'o-carm' } });
    fix.detectChanges();
  }

  afterEach(() => { TestBed.resetTestingModule(); vi.restoreAllMocks(); });

  it('⭐ al recargar sigue donde iba: lo contado y la cantidad a medio escribir', async () => {
    await montar();
    buscar('44340'); teclear('1');
    buscar('CHOC MALVABON FRESA');
    const c = conteo() as HTMLInputElement;
    c.value = '2'; c.dispatchEvent(new Event('input')); fix.detectChanges();
    await recargar();
    expect(texto()).toContain('Producto 2 de 2');
    expect(conteo()?.value).toBe('2');
    // Vuelve a la casilla; no se guarda sola.
    expect(texto()).not.toContain('Pedido revisado');
  });

  it('⭐ la sesión vencida no borra lo contado', async () => {
    await montar();
    buscar('44340'); teclear('1');
    await limpiarRastroDeSesion({ conservarTrabajoSinEnviar: true });
    await recargar();
    expect(texto()).toContain('Producto 2 de 2');
  });

  it('NEGATIVO: cerrar sesión a propósito sí lo borra', async () => {
    await montar();
    buscar('44340'); teclear('1');
    await limpiarRastroDeSesion({});
    await recargar();
    expect(texto()).toContain('Producto 1 de 2');
  });

  it('NEGATIVO: lo contado por una cajera no se le presenta a otra', async () => {
    await montar('c1');
    buscar('44340'); teclear('1');
    await recargar('c2');
    expect(texto()).toContain('Producto 1 de 2');
  });
});
