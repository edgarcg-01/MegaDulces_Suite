import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { NEVER, of, throwError } from 'rxjs';
import type { PresaleReviewDetail, PresaleReviewInboxRow } from '@megadulces/contracts';
import { Permission } from '../../../core/constants/permissions';
import { AlmacenRevisionPreventaComponent } from './almacen-revision-preventa.component';
import { PresaleReviewService } from '../presale-review.service';
import { AlmacenPreventaService } from '../almacen-preventa.service';
import { TicketsService } from '../../comercial/tickets.service';
import { UsoService } from '../../../core/services/uso.service';
import { AuthService } from '../../../core/services/auth.service';
import { PermissionsService } from '../../../core/services/permissions.service';
import { EtiquetaPedidoService } from '../etiqueta-pedido.service';

/** `[MCP.57]` La Revisión con puro teclado, los accesos a guías y tickets, y reimprimir con el QR de un pedido de otro día. */
const FILA: PresaleReviewInboxRow = {
  order_id: 'o-1', code: 'PD-2026-00138', customer_name: 'CLIENTE DE PRUEBA', seller_name: 'Vendedor', warehouse_name: 'Sucursal',
  requested_delivery_date: '2026-10-29', lines: 2, total: 380, finished: { user_id: 's1', name: 'Surtidor', at: '2026-10-29T16:00:00.000Z' },
  pick_outcome: 'completo', state: 'por_revisar', reviewed: null, group_code: null, instructions: null,
};
const DETALLE: PresaleReviewDetail = {
  order: FILA,
  lines: [
    { key: 'l1', product_id: 'p1', product_name: 'PALETA', sku: '44340', unit: 'CJA', factor: 24, ordered: 1, picked: 1, restorable: true, stock: { state: 'con_existencia', qty: 14, checked_at: null } },
    { key: 'l2', product_id: 'p2', product_name: 'CHOCOLATE', sku: '55001', unit: 'PAQ', factor: 10, ordered: 2, picked: 2, restorable: true, stock: { state: 'con_existencia', qty: 65, checked_at: null } },
  ],
};

describe('AlmacenRevisionPreventaComponent · teclado, guías y tickets (MCP.57)', () => {
  let fix: ComponentFixture<AlmacenRevisionPreventaComponent>;
  let ticketOf: ReturnType<typeof vi.fn>;
  let detalleTicket: ReturnType<typeof vi.fn>;

  const el = (): HTMLElement => fix.nativeElement as HTMLElement;
  const texto = (): string => (el().textContent ?? '').replace(/\s+/g, ' ');
  const tecla = (key: string, desde: Element | null = null, mas: KeyboardEventInit = {}): void => {
    (desde ?? document.body).dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...mas }));
    fix.detectChanges();
  };
  const escanear = (sel: string, t: string): void => {
    const c = el().querySelector(sel) as HTMLInputElement;
    c.value = t;
    tecla('Enter', c);
  };

  async function montar(conTickets = true, pedido = false): Promise<void> {
    vi.spyOn(PermissionsService.prototype, 'has').mockImplementation((k) => conTickets && k === Permission.COMMERCIAL_TICKETS_VER);
    vi.spyOn(PermissionsService.prototype, 'hasExplicit').mockReturnValue(false);
    ticketOf = vi.fn(() => of({ order_id: 'o-9', code: 'PD-2026-00090', customer_name: 'OTRO CLIENTE', reviewed: true, ticket: '01UD1004-0000090' }));
    detalleTicket = vi.fn(() => throwError(() => ({ status: 404 })));
    await TestBed.configureTestingModule({
      imports: [AlmacenRevisionPreventaComponent],
      providers: [
        provideRouter([]),
        { provide: PresaleReviewService, useValue: {
          inbox: vi.fn(() => of({ today: '2026-10-29', pending: 1, truncated: false, scope: 'propios', data: [FILA] })),
          detail: vi.fn(() => of(DETALLE)), finish: vi.fn(() => NEVER), ticketOf,
          search: vi.fn((q: string) => of({ q, data: [], truncated: false })),
        } },
        { provide: TicketsService, useValue: { detalle: detalleTicket } },
        { provide: UsoService, useValue: { reportarIncidente: vi.fn() } },
        { provide: EtiquetaPedidoService, useValue: { imprimir: vi.fn(() => Promise.resolve('con_liga')) } },
        { provide: AlmacenPreventaService, useValue: { keplerTicketPreview: vi.fn(() => NEVER), keplerTicketCharge: vi.fn(() => NEVER) } },
        { provide: AuthService, useValue: { user: () => ({ sub: 'c1' }) } },
      ],
    }).compileComponents();
    fix = TestBed.createComponent(AlmacenRevisionPreventaComponent);
    document.body.appendChild(fix.nativeElement);
    fix.detectChanges();
    await fix.whenStable();
    if (pedido) {
      await TestBed.inject(Router).navigate([], { queryParams: { pedido: 'o-1' } });
      fix.detectChanges();
      await fix.whenStable();
    }
  }

  beforeEach(() => localStorage.clear());
  afterEach(() => { fix.nativeElement.remove(); TestBed.resetTestingModule(); vi.restoreAllMocks(); });

  it('Alt+G y Alt+T abren guías y tickets; sin la clave no hay botón de tickets', async () => {
    await montar();
    const ir = vi.spyOn(TestBed.inject(Router), 'navigateByUrl').mockResolvedValue(true);
    tecla('g', null, { altKey: true });
    tecla('t', null, { altKey: true });
    // `[MT.5.4]` El helper navega con un UrlTree (conserva el panel): `String()` lo vuelve a la URL.
    expect(ir.mock.calls.map((c) => String(c[0]))).toEqual(['/almacen/pedidos/guias', '/comercial/tickets']);
    fix.nativeElement.remove(); TestBed.resetTestingModule(); vi.restoreAllMocks();
    await montar(false);
    expect(el().querySelector('[data-tecla="Alt+G"]')).toBeTruthy();
    expect(el().querySelector('[data-tecla="Alt+T"]')).toBeNull();
  });

  it('⭐ el QR de un pedido que no está en la lista ofrece reimprimir su ticket', async () => {
    await montar();
    escanear('#rv-etq-in', 'PD-2026-00090');
    expect(ticketOf).toHaveBeenCalledWith('PD-2026-00090');
    expect(texto()).toContain('01UD1004-0000090');
    expect(texto()).not.toContain('no está en los pedidos por revisar');
    tecla('r', null, { altKey: true });
    expect(detalleTicket).toHaveBeenCalledWith('01UD1004-0000090');
    expect(texto()).toContain('espera un minuto');
  });

  it('NEGATIVO: sin la clave de tickets el QR ajeno sólo avisa y no pregunta al servidor', async () => {
    await montar(false);
    escanear('#rv-etq-in', 'PD-2026-00090');
    expect(ticketOf).not.toHaveBeenCalled();
    expect(texto()).toContain('no está en los pedidos por revisar');
  });

  it('⭐ ↓ y Enter eligen un producto sin mouse, y F8 aprieta «No hay» cuando faltó', async () => {
    await montar(true, true);
    const lector = el().querySelector('#rv-scan-in') as HTMLInputElement;
    tecla('ArrowDown', lector);
    const primero = document.activeElement as HTMLElement;
    expect(primero.classList.contains('rv-item-tocar')).toBe(true);
    primero.click();
    fix.detectChanges();
    expect(el().querySelector('#rv-conteo')).toBeTruthy();
    const hacer = vi.spyOn(fix.componentInstance, 'hacer');
    // Todavía no hay botón «No hay»: la tecla no hace nada.
    tecla('F8', el().querySelector('#rv-conteo'));
    expect(hacer).not.toHaveBeenCalled();
    tecla('Escape', el().querySelector('#rv-conteo'));
    escanear('#rv-scan-in', '55001');
    const c = el().querySelector('#rv-conteo') as HTMLInputElement;
    c.value = '1'; c.dispatchEvent(new Event('input')); fix.detectChanges();
    tecla('Enter', c);
    expect(texto()).toContain('contaste 1');
    tecla('F8');
    expect(hacer).toHaveBeenCalledWith(expect.anything(), { tipo: 'nohay' });
  });

  it('NEGATIVO: con un diálogo abierto las teclas no aprietan nada de atrás', async () => {
    await montar();
    const ir = vi.spyOn(TestBed.inject(Router), 'navigateByUrl').mockResolvedValue(true);
    const d = document.createElement('div'); d.className = 'p-dialog'; document.body.appendChild(d);
    tecla('g', null, { altKey: true });
    d.remove();
    expect(ir).not.toHaveBeenCalled();
  });
});
