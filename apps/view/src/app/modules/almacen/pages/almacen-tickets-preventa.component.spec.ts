import { ComponentFixture, TestBed } from '@angular/core/testing';
import { Subject, of, throwError } from 'rxjs';
import type { PresaleTicketRow, PresaleTicketsResponse } from '@megadulces/contracts';
import { AlmacenTicketsPreventaComponent, codigoCompleto } from './almacen-tickets-preventa.component';
import { PresaleTicketsService } from '../presale-tickets.service';
import { imprimirReimpresion } from '../components/ticket-reimpreso';
import { ALMACEN_AREAS } from '../almacen-tabs';
import { Permission } from '../../../core/constants/permissions';

vi.mock('../components/ticket-reimpreso', () => ({ imprimirReimpresion: vi.fn(() => true) }));

const fila = (n: number, cliente: string, mas: Partial<PresaleTicketRow> = {}): PresaleTicketRow => ({
  ticket: `01UD1004-000000${n}`, order_code: `PD-2026-0013${n}`, customer_name: cliente, branch: '01', date: '2026-12-30',
  charged_at: `2026-12-30T1${n}:00:00.000Z`, total_with_taxes: 100 + n, payment_method: 'cash', ...mas,
});
const HOY = [fila(8, 'Tienda Ñandú'), fila(7, 'Abarrotes Uno'), fila(6, 'Abarrotes Dos', { charged_at: null, total_with_taxes: null })];
const resp = (data: PresaleTicketRow[], mas: Partial<PresaleTicketsResponse> = {}): PresaleTicketsResponse =>
  ({ today: '2026-12-30', date: '2026-12-30', q: null, scope: 'propios', truncated: false, incomplete: false, data, ...mas });

describe('[MCP.94] Reimprimir ticket', () => {
  let fix: ComponentFixture<AlmacenTicketsPreventaComponent>;
  const api = { delDia: vi.fn(), buscar: vi.fn(), ticket: vi.fn() };
  const el = (): HTMLElement => fix.nativeElement as HTMLElement;
  const txt = (): string => (el().textContent ?? '').replace(/\s+/g, ' ');
  const cuantos = (): string => ['.ms-l', '.ms-v'].map((c) => el().querySelector(`.tk-cuantos ${c}`)?.textContent?.trim()).join(' ');
  const campo = (): HTMLInputElement => el().querySelector('#tk-q') as HTMLInputElement;
  const botones = (): HTMLButtonElement[] => Array.from(el().querySelectorAll<HTMLButtonElement>('.tk-imprimir'));
  const escribir = (t: string): void => { campo().value = t; campo().dispatchEvent(new Event('input')); fix.detectChanges(); };
  const enter = (repeat = false): void => { campo().dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true, repeat })); fix.detectChanges(); };
  const escanear = (t: string): void => { escribir(t); enter(); };
  const montar = (): void => {
    TestBed.configureTestingModule({ imports: [AlmacenTicketsPreventaComponent], providers: [{ provide: PresaleTicketsService, useValue: api }] });
    fix = TestBed.createComponent(AlmacenTicketsPreventaComponent);
    document.body.appendChild(fix.nativeElement);
    fix.detectChanges();
  };

  beforeEach(() => {
    vi.useFakeTimers();
    vi.mocked(imprimirReimpresion).mockReset().mockReturnValue(true);
    api.delDia.mockReset().mockReturnValue(of(resp(HOY)));
    api.buscar.mockReset().mockReturnValue(of(resp([], { date: null })));
    api.ticket.mockReset().mockImplementation((t: string) => of({ row: { ticket: t }, document: {} }));
  });
  afterEach(() => { fix?.nativeElement.remove(); TestBed.resetTestingModule(); vi.useRealTimers(); });

  it('⭐ al entrar pide los de hoy: hora, cliente, pedido, folio, total y un solo botón por renglón', () => {
    montar();
    expect(api.delDia).toHaveBeenCalledWith(null);
    expect(cuantos()).toBe('Tickets de hoy 3');
    const f = (el().querySelectorAll('.tk-fila')[0].textContent ?? '').replace(/\s+/g, ' ');
    expect(f).toMatch(/Tienda Ñandú/);
    expect(f).toMatch(/PD-2026-00138 ?Ticket 01UD1004-0000008/);
    expect(f).toMatch(/\$108\.00 con impuestos/);
    expect(el().querySelectorAll('.tk-fila button')).toHaveLength(3);
  });
  it('lo que no se sabe se dice: ni $0.00 ni una hora inventada', () => {
    montar();
    const f = el().querySelectorAll('.tk-fila')[2].textContent ?? '';
    expect(f).toContain('Sin hora');
    expect(f).toContain('Sin dato');
    expect(f).not.toContain('$0');
  });
  it('busca por cliente sin acentos, por pedazo de folio y por pedido; varios no se imprimen con Enter', () => {
    montar();
    escribir('nandu'); expect(botones()).toHaveLength(1);
    escribir('0000007'); expect(botones()).toHaveLength(1);
    escribir('PD-2026-00136'); expect(botones()).toHaveLength(1);
    escribir('abarrotes'); expect(botones()).toHaveLength(2);
    enter();
    expect(api.ticket).not.toHaveBeenCalled();
    expect(txt()).toContain('Salen 2 tickets');
  });
  it('⭐ el escáner: el código entra, Enter imprime el único, aunque el lector cambie el guion', () => {
    montar();
    escanear("01UD1004'0000007");
    expect(api.ticket).toHaveBeenCalledExactlyOnceWith('01UD1004-0000007');
    expect(imprimirReimpresion).toHaveBeenCalledTimes(1);
    expect(txt()).toContain('Ticket de Abarrotes Uno enviado a la impresora.');
    expect(api.buscar).not.toHaveBeenCalled();
  });
  it('⭐ doble toque, Enter doble o tecla dejada apretada = un papel; luego se puede otra vez', () => {
    montar();
    botones()[0].click(); botones()[0].click();
    fix.detectChanges();
    expect(botones().every((b) => b.disabled)).toBe(true);
    escanear('0000007'); enter(true);
    expect(api.ticket).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(1500);
    fix.detectChanges();
    enter(true);
    expect(api.ticket).toHaveBeenCalledTimes(1);
    enter();
    expect(api.ticket).toHaveBeenCalledTimes(2);
  });
  it('⭐ un código de otro día se busca y se imprime solo; un nombre se enseña antes', () => {
    api.buscar.mockReturnValue(of(resp([fila(1, 'De ayer', { date: '2026-12-29' })], { date: null })));
    montar();
    escanear('01UD1004-0000001');
    expect(api.buscar).toHaveBeenCalledWith('01UD1004-0000001');
    expect(api.ticket).toHaveBeenCalledExactlyOnceWith('01UD1004-0000001');
    vi.advanceTimersByTime(1500);
    escanear('de ayer');
    expect(api.ticket).toHaveBeenCalledTimes(1);
    expect(cuantos()).toBe('Ticket de cualquier día con «de ayer» 1');
    expect(el().querySelector('.tk-fecha')?.textContent).toBe('Ayer');
    enter();
    expect(api.ticket).toHaveBeenCalledTimes(2);
  });
  it('cargando, vacío, sin coincidencia, error y sin sucursal se distinguen', () => {
    const s = new Subject<PresaleTicketsResponse>();
    api.delDia.mockReturnValue(s);
    montar();
    expect(el().querySelector('[aria-busy="true"]')).toBeTruthy();
    expect(txt()).not.toContain('No hay tickets');
    s.next(resp([])); fix.detectChanges();
    expect(txt()).toContain('No hay tickets de hoy');
    escribir('zzz');
    expect(txt()).toContain('Ningún ticket de hoy con «zzz»');
    enter();
    expect(txt()).toContain('No hay ningún ticket con «zzz»');
    api.buscar.mockReturnValue(throwError(() => ({ status: 0 })));
    escanear('yyy');
    expect(el().querySelector('.ls-error')?.textContent).toContain('No hubo respuesta del servidor');
  });
  it('si no carga lo dice con Reintentar; con la lista a la vista, no la borra', () => {
    api.delDia.mockReturnValueOnce(throwError(() => ({ status: 500 })));
    montar();
    expect(txt()).toContain('No se pudieron cargar los tickets');
    (el().querySelector('.ls-error button') as HTMLButtonElement).click(); fix.detectChanges();
    expect(botones()).toHaveLength(3);
    api.delDia.mockReturnValueOnce(throwError(() => ({ status: 500 })));
    (el().querySelector('.tk-top button') as HTMLButtonElement).click(); fix.detectChanges();
    expect(botones()).toHaveLength(3);
    expect(el().querySelector('.tk-aviso')?.textContent).toContain('El servidor falló');
  });
  it('sin sucursal y sin Kepler, lo avisa', () => {
    api.delDia.mockReturnValue(of(resp([], { scope: 'ninguno' })));
    montar();
    expect(txt()).toContain('no tiene una sucursal asignada');
    fix.nativeElement.remove(); TestBed.resetTestingModule();
    api.delDia.mockReturnValue(of(resp(HOY, { incomplete: true, truncated: true })));
    montar();
    expect(txt()).toContain('No se pudo leer Kepler');
    expect(txt()).toContain('Hay más tickets de los que se ven');
  });
  it('si el ticket no llega o no se puede imprimir, dice por qué y suelta el botón', () => {
    montar();
    api.ticket.mockReturnValueOnce(throwError(() => ({ status: 409, error: { message: 'El ticket todavía no llega de Kepler.' } })));
    botones()[0].click(); fix.detectChanges();
    expect(txt()).toContain('todavía no llega de Kepler');
    expect(imprimirReimpresion).not.toHaveBeenCalled();
    expect(botones()[0].disabled).toBe(false);
    vi.mocked(imprimirReimpresion).mockReturnValueOnce(false);
    botones()[0].click(); fix.detectChanges();
    expect(txt()).toContain('El navegador no dejó imprimir');
  });
  it('Ayer y otro día piden ese día; los de antes no se quedan a la vista mientras carga', () => {
    montar();
    const s = new Subject<PresaleTicketsResponse>();
    api.delDia.mockReturnValue(s);
    fix.componentInstance.verDia('2026-12-29'); fix.detectChanges();
    expect(api.delDia).toHaveBeenLastCalledWith('2026-12-29');
    expect(botones()).toHaveLength(0);
    s.next(resp([fila(5, 'Otro')], { date: '2026-12-29' })); fix.detectChanges();
    expect(cuantos()).toBe('Ticket de ayer 1');
    fix.componentInstance.elegirFecha(new Date(2026, 11, 3));
    expect(api.delDia).toHaveBeenLastCalledWith('2026-12-03');
  });
  it('con el teclado: ↓ baja a los botones, ↑ regresa al campo, y lo que escribe el lector con el foco en un botón entra al campo', () => {
    montar();
    const tecla = (key: string): void => { (document.activeElement ?? document.body).dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true })); };
    campo().focus();
    tecla('ArrowDown'); expect(document.activeElement).toBe(botones()[0]);
    tecla('ArrowUp'); expect(document.activeElement).toBe(campo());
    botones()[1].focus();
    tecla('0'); expect(document.activeElement).toBe(campo());
  });
  it('un código a medio teclear todavía es una búsqueda', () => {
    expect(codigoCompleto('PD-2026-001')).toBeNull();
    expect(codigoCompleto('01UD1004-13')).toBeNull();
    expect(codigoCompleto('PD-2026-00138')).toBe('PD-2026-00138');
    expect(codigoCompleto('992026000138')).toBe('PD-2026-00138');
    expect(codigoCompleto('01ud10040004013')).toBe('01UD1004-0004013');
    expect(codigoCompleto('CLIENTE 1234567890')).toBeNull();
  });
  it('la pestaña va junto a Guías y Revisión, con la misma clave', () => {
    const tabs = ALMACEN_AREAS.find((s) => s.tabs.some((t) => t.route === '/almacen/pedidos/revision'))?.tabs ?? [];
    const i = tabs.findIndex((t) => t.route === '/almacen/pedidos/revision');
    expect(tabs[i + 1]).toMatchObject({ label: 'Reimprimir ticket', route: '/almacen/pedidos/tickets', permission: Permission.PREVENTA_GUIAS_GESTIONAR });
  });
});
