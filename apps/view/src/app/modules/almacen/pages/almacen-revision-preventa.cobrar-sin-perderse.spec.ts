import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { Subject, of, throwError } from 'rxjs';
import type { PresaleKeplerTicketPreview, PresaleKeplerTicketResponse, PresaleReviewDetail, PresaleReviewInboxResponse, PresaleReviewInboxRow } from '@megadulces/contracts';
import { Permission } from '../../../core/constants/permissions';
import { AlmacenRevisionPreventaComponent } from './almacen-revision-preventa.component';
import { CobrarKeplerComponent } from '../components/cobrar-kepler.component';
import { PresaleReviewService } from '../presale-review.service';
import { AlmacenPreventaService } from '../almacen-preventa.service';
import { UsoService } from '../../../core/services/uso.service';
import { AuthService } from '../../../core/services/auth.service';
import { PermissionsService } from '../../../core/services/permissions.service';
import { EtiquetaPedidoService } from '../etiqueta-pedido.service';
import type * as papel from '../../comercial/ticket-venta';

/**
 * `[MCP.69]` Cobrar en Kepler desde Revisión sin quedarse a medias: no se sale del pedido mientras se escribe el ticket, un
 * pedido revisado y sin cobrar se puede volver a abrir, y el cierre con respuesta perdida también lleva a cobrar.
 */
const fila = (p: Partial<PresaleReviewInboxRow> = {}): PresaleReviewInboxRow => ({
  order_id: 'o-uno', code: 'PD-2026-00138', customer_name: 'TIENDA UNO', seller_name: 'Vendedor',
  warehouse_name: 'Sucursal', requested_delivery_date: '2026-10-29', lines: 1, total: 21.64,
  finished: { user_id: 's1', name: 'Surtidor', at: '2026-10-29T16:00:00.000Z' },
  pick_outcome: 'completo', state: 'por_revisar', reviewed: null, group_code: null, instructions: null, ...p,
});
const REV = { state: 'revisado' as const, reviewed: { user_id: 'c1', name: 'Cajera', at: '2026-10-29T16:30:00.000Z' } };
const OTRO = fila({ order_id: 'o-dos', code: 'PD-2026-00139', customer_name: 'TIENDA DOS' });
const detalle = (o: PresaleReviewInboxRow): PresaleReviewDetail => ({
  order: o,
  lines: [{ key: 'l1', product_id: 'p1', product_name: 'PALETA', sku: '44340', unit: 'CJA', factor: 24, ordered: 1, picked: 1, restorable: true, stock: { state: 'con_existencia', qty: 14, checked_at: null } }],
});
const PREVIA: PresaleKeplerTicketPreview = {
  order_id: 'o-uno', order_code: 'PD-2026-00138', can_write: true, reasons: [], branch: '01', register: 4,
  opening: { number: 143, opened_on: '2026-10-29' }, linked_document: null,
  lines: [{ sku: '44340', description: 'PALETA', quantity: 1, unit: 'CJA', unit_factor: 24, amount_with_taxes: 21.64 }], total_with_taxes: 21.64,
};
const ESCRITO: PresaleKeplerTicketResponse = {
  status: 'escrito', order_id: 'o-uno', folio_digital: '01UD1004-0004012', invoice: 'UD1201-0003461', total_with_taxes: 21.64, journal_entry: 1, journal_table: 'kdc22610',
};

describe('AlmacenRevisionPreventaComponent · cobrar en Kepler sin perderse [MCP.69]', () => {
  let fix: ComponentFixture<AlmacenRevisionPreventaComponent>;
  let cobro: Subject<PresaleKeplerTicketResponse>;
  let api: Record<'inbox' | 'detail' | 'finish' | 'search' | 'ticketOf', ReturnType<typeof vi.fn>>;
  let impreso: ReturnType<typeof vi.fn>;

  const el = (): HTMLElement => fix.nativeElement as HTMLElement;
  const texto = (): string => (el().textContent ?? '').replace(/\s+/g, ' ');
  const boton = (t: string): HTMLButtonElement | undefined =>
    Array.from(el().querySelectorAll('button')).find((b) => (b.textContent ?? '').replace(/\s+/g, ' ').includes(t)) as HTMLButtonElement | undefined;
  const quieto = async (): Promise<void> => { fix.detectChanges(); await fix.whenStable(); fix.detectChanges(); };
  const enUrl = (): string | null => TestBed.inject(Router).parseUrl(TestBed.inject(Router).url).queryParamMap.get('pedido');
  const panel = (): CobrarKeplerComponent => (fix.componentInstance as unknown as { panelCobro: () => CobrarKeplerComponent }).panelCobro();
  const tecla = (key: string, altKey = false): void => { document.body.dispatchEvent(new KeyboardEvent('keydown', { key, altKey, bubbles: true, cancelable: true })); };

  async function montar(filas: PresaleReviewInboxRow[], o: { abre?: string; claves?: Permission[]; tickets?: boolean } = {}): Promise<void> {
    try { localStorage.clear(); } catch { /* sin almacenamiento */ }
    const claves = o.claves ?? [Permission.PREVENTA_COBRAR_EN_KEPLER];
    vi.spyOn(PermissionsService.prototype, 'hasExplicit').mockImplementation((k) => claves.includes(k as Permission));
    vi.spyOn(PermissionsService.prototype, 'has').mockImplementation(() => !!o.tickets);
    impreso = vi.fn();
    vi.spyOn(CobrarKeplerComponent.prototype, 'imprimirPapel').mockImplementation(impreso);
    cobro = new Subject();
    api = {
      inbox: vi.fn(() => of({ today: '2026-10-29', pending: 1, truncated: false, scope: 'propios', data: filas } as PresaleReviewInboxResponse)),
      detail: vi.fn((id: string) => of(detalle(filas.find((f) => f.order_id === id) ?? fila({ order_id: id, ...REV })))),
      finish: vi.fn(), search: vi.fn(() => of({ q: '', data: [], truncated: false })),
      ticketOf: vi.fn((code: string) => of({ order_id: 'o-viejo', code, customer_name: 'TIENDA VIEJA', reviewed: true, ticket: null })),
    };
    await TestBed.configureTestingModule({
      imports: [AlmacenRevisionPreventaComponent],
      providers: [
        provideRouter([]), { provide: PresaleReviewService, useValue: api }, { provide: UsoService, useValue: { reportarIncidente: vi.fn() } },
        { provide: EtiquetaPedidoService, useValue: { imprimir: vi.fn(() => Promise.resolve('con_liga')) } },
        { provide: AlmacenPreventaService, useValue: { keplerTicketPreview: vi.fn(() => of(PREVIA)), keplerTicketCharge: vi.fn(() => cobro) } },
        { provide: AuthService, useValue: { user: () => ({ sub: 'c1' }) } },
      ],
    }).compileComponents();
    fix = TestBed.createComponent(AlmacenRevisionPreventaComponent);
    await quieto();
    if (o.abre) { await TestBed.inject(Router).navigate([], { queryParams: { pedido: o.abre } }); await quieto(); }
  }
  afterEach(() => { TestBed.resetTestingModule(); vi.restoreAllMocks(); });

  it('⭐ a medio cobro no se sale: ni «Seguir», ni F9, ni Alt+←, ni las pastillas, ni «Atrás»; y dice por qué', async () => {
    await montar([fila(REV), OTRO], { abre: 'o-uno' });
    panel().medio.set('cash'); // [MCP.74] sin medio elegido no se cobra (D-74.3)
    panel().cobrar();
    await quieto();
    expect(texto()).toContain('Escribiendo en Kepler');
    boton('Seguir con el siguiente')?.click(); tecla('F9'); tecla('ArrowLeft', true);
    (el().querySelector('.rv-pill') as HTMLElement).click();
    await quieto();
    expect(enUrl()).toBe('o-uno');
    await TestBed.inject(Router).navigate([], { queryParams: {} });
    await quieto();
    expect(enUrl()).toBe('o-uno');
    expect(api.detail).toHaveBeenCalledTimes(1);
    expect(texto()).toContain('Espera: se está cobrando en Kepler');
    const cierre = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(cierre);
    expect(cierre.defaultPrevented).toBe(true);
  });

  it('terminado el cobro se puede seguir con el siguiente', async () => {
    await montar([fila(REV), OTRO], { abre: 'o-uno' });
    panel().medio.set('cash'); // [MCP.74] sin medio elegido no se cobra (D-74.3)
    panel().cobrar();
    cobro.next(ESCRITO); cobro.complete();
    await quieto();
    expect(texto()).toContain('01UD1004-0004012');
    boton('Seguir con el siguiente')?.click();
    await quieto();
    expect(enUrl()).toBe('o-dos');
    expect(window.dispatchEvent(new Event('beforeunload', { cancelable: true }))).toBe(true);
  });

  it('si el cobro falla tampoco se queda encerrada', async () => {
    await montar([fila(REV), OTRO], { abre: 'o-uno' });
    panel().medio.set('cash'); // [MCP.74] sin medio elegido no se cobra (D-74.3)
    panel().cobrar();
    cobro.error({ status: 504 });
    await quieto();
    boton('Seguir con el siguiente')?.click();
    await quieto();
    expect(enUrl()).toBe('o-dos');
  });

  it('⭐ se fue por el menú a medio cobro: el ticket de lo cobrado sale igual, una vez', async () => {
    await montar([fila(REV)], { abre: 'o-uno' });
    panel().medio.set('cash'); // [MCP.74] sin medio elegido no se cobra (D-74.3)
    panel().cobrar();
    fix.destroy();
    expect(cobro.observed).toBe(true);
    cobro.next(ESCRITO);
    expect(impreso).toHaveBeenCalledTimes(1);
    expect(impreso.mock.calls[0][0].id).toBe('01UD1004-0004012');
  });

  it('⛔ se fue y Kepler rechazó: no sale papel', async () => {
    await montar([fila(REV)], { abre: 'o-uno' });
    panel().medio.set('cash'); // [MCP.74] sin medio elegido no se cobra (D-74.3)
    panel().cobrar();
    fix.destroy();
    cobro.next({ status: 'rechazado', order_id: 'o-uno', reasons: ['x'] });
    expect(impreso).not.toHaveBeenCalled();
  });

  it('⭐ un pedido de «Revisados» se abre y ofrece cobrar', async () => {
    await montar([fila(REV)]);
    boton('TIENDA UNO')?.click();
    await quieto();
    expect(enUrl()).toBe('o-uno');
    expect(boton('Cobrar en Kepler · $21.64')).toBeDefined();
  });

  it('NEGATIVO: sin la clave de cobrar, «Revisados» sigue siendo sólo lectura', async () => {
    await montar([fila(REV)], { claves: [] });
    expect(texto()).toContain('TIENDA UNO');
    expect(boton('TIENDA UNO')).toBeUndefined();
  });

  it('⭐ revisado hace días y sin ticket: se escanea su etiqueta y se abre para cobrarlo, aun sin la clave de Tickets', async () => {
    await montar([]);
    const c = el().querySelector('#rv-etq-in') as HTMLInputElement;
    c.value = 'PD-2026-00001';
    c.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
    await quieto();
    expect(api.ticketOf).toHaveBeenCalledWith('PD-2026-00001');
    boton('Abrir para cobrarlo en Kepler')?.click();
    await quieto();
    expect(enUrl()).toBe('o-viejo');
    expect(el().querySelector('app-cobrar-kepler')).not.toBeNull();
  });

  it('el de otro día ya cobrado, sin la clave de Tickets: lo dice y no ofrece un botón que daría 403', async () => {
    await montar([]);
    api.ticketOf.mockReturnValue(of({ order_id: 'x', code: 'PD-2026-00001', customer_name: null, reviewed: true, ticket: '01UD1004-0004001' }));
    const c = el().querySelector('#rv-etq-in') as HTMLInputElement;
    c.value = 'PD-2026-00001';
    c.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
    await quieto();
    expect(texto()).toContain('Ya está cobrado');
    expect(boton('Reimprimir ticket')).toBeUndefined();
    expect(boton('Abrir para cobrarlo')).toBeUndefined();
  });

  it('⭐ se perdió la respuesta del cierre pero quedó revisado: se queda a cobrar, no salta al siguiente', async () => {
    await montar([fila(), OTRO], { abre: 'o-uno' });
    api.detail.mockReturnValue(of(detalle(fila(REV))));
    const c = fix.componentInstance as unknown as { revisarCierre: (d: PresaleReviewDetail, e: unknown, n: number) => void };
    c.revisarCierre(detalle(fila()), { status: 0 }, 0);
    await quieto();
    expect(enUrl()).toBe('o-uno');
    expect(el().querySelector('app-cobrar-kepler')).not.toBeNull();
  });
});

describe('CobrarKeplerComponent · «Imprimir otra vez» [MCP.69]', () => {
  it('dos toques seguidos son un papel; a los 2 s se puede pedir otro', () => {
    vi.useFakeTimers();
    const sale = vi.spyOn(CobrarKeplerComponent.prototype, 'imprimirPapel').mockImplementation(() => undefined);
    TestBed.configureTestingModule({ imports: [CobrarKeplerComponent], providers: [{ provide: AlmacenPreventaService, useValue: { keplerTicketPreview: () => throwError(() => ({ status: 0 })) } }] });
    const f = TestBed.createComponent(CobrarKeplerComponent);
    f.componentRef.setInput('orderId', 'o-uno');
    f.detectChanges();
    const t = { id: 'T' } as papel.TicketVenta;
    f.componentInstance.reimprimirPapel(t); f.componentInstance.reimprimirPapel(t);
    expect(sale).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(2000);
    f.componentInstance.reimprimirPapel(t);
    expect(sale).toHaveBeenCalledTimes(2);
    vi.useRealTimers(); vi.restoreAllMocks();
  });
});
