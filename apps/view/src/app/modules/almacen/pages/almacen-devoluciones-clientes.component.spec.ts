import { ComponentFixture, TestBed } from '@angular/core/testing';
import { of, Subject, throwError } from 'rxjs';
import type { PresaleReturn, PresaleReturnOk, PresaleReturnTicket } from '@megadulces/contracts';
import { Permission } from '../../../core/constants/permissions';
import { PermissionsService } from '../../../core/services/permissions.service';
import { todayMx } from '../../../core/utils/mx-date';
import { dePasada, importeAproximado, reloj, renglonesDe, siguiente } from '../components/devolucion-cliente.logica';
import { DevolucionesClientesService } from '../devoluciones-clientes.service';
import { AlmacenDevolucionesClientesComponent } from './almacen-devoluciones-clientes.component';

/** `[MCP.72]` Devoluciones de clientes: qué ve cada llave, que el código no se quede en pantalla y que nada se mande dos veces. */
const dev = (mas: Partial<PresaleReturn> = {}): PresaleReturn => ({
  id: 'd1', code: 'DEV-7', order_id: 'o1', order_code: 'PD-100', customer_name: 'Abarrotes de prueba', branch: '01', ticket_folio: '01UD1004-0000100', amount: 18,
  status: 'solicitada', reason_code: 'no_lo_quiso', reason_note: null, collected: 'efectivo', refund_amount: null, requested_at: '2026-12-16T16:00:00Z', requested_by: 'Cajera',
  requested_by_me: false, decided_at: null, decided_by: null, ended_reason: null,
  lines: [{ ticket_line: 1, sku: 'S1', description: 'Paleta de prueba', quantity: 2, unit: 'PZA', destination: 'venta', amount: 18 }],
  invoice_folio: null, note: null, kepler_read: true, note_missing: false, refund_method: null, closed_at: null, closed_by: null, ...mas,
});
const TICKET: PresaleReturnTicket = {
  order_id: 'o1', order_code: 'PD-100', customer_name: 'Abarrotes de prueba', branch: '01', ticket_folio: '01UD1004-0000100', ticket_date: '2026-12-16', ticket_total: 135,
  collected: 'efectivo', reasons: [], lines: [{ ticket_line: 1, sku: 'S1', description: 'Paleta de prueba', unit: 'PZA', sold: 10, returned: 0, available: 10, available_amount: 90 }],
};
const ok = (status: PresaleReturnOk['status']): PresaleReturnOk => ({ ok: true, id: 'd1', code: 'DEV-7', status });

describe('[MCP.72] lo que arma la pantalla', () => {
  it('lo capturado va por destino, sin ceros', () => {
    expect(renglonesDe({ 1: { venta: 2, merma: 1 }, 2: { venta: 0, merma: null } })).toEqual([
      { ticket_line: 1, quantity: 2, destination: 'venta' }, { ticket_line: 1, quantity: 1, destination: 'merma' },
    ]);
  });
  it('venta y merma juntas no pasan de lo disponible', () => {
    expect(dePasada(TICKET.lines[0], { 1: { venta: 6, merma: 4 } })).toBe(false);
    expect(dePasada(TICKET.lines[0], { 1: { venta: 6, merma: 5 } })).toBe(true);
    expect(importeAproximado(TICKET.lines, { 1: { venta: 2, merma: 1 } })).toBe(27);
  });
  it('si Kepler no se pudo leer, no dice que falta la nota', () => {
    expect(siguiente(dev({ status: 'autorizada', kepler_read: false }))).toContain('No se pudo revisar');
    expect(siguiente(dev({ status: 'autorizada' }))).toContain('Falta hacer la nota');
    expect(reloj(65)).toBe('1:05');
  });
});

describe('[MCP.72] Devoluciones de clientes', () => {
  let fx: ComponentFixture<AlmacenDevolucionesClientesComponent>;
  const api = { lista: vi.fn(), ticket: vi.fn(), registrar: vi.fn(), generar: vi.fn(), autorizar: vi.fn(), rechazar: vi.fn(), cancelar: vi.fn(), cerrar: vi.fn() };
  const REG = Permission.PREVENTA_DEVOLUCION_REGISTRAR;
  const AUT = Permission.PREVENTA_DEVOLUCION_AUTORIZAR;
  const texto = () => document.body.textContent?.replace(/\s+/g, ' ') ?? '';
  const boton = (t: string) => [...document.querySelectorAll('button')].find((b) => (b.getAttribute('aria-label') ?? b.textContent ?? '').includes(t)) as HTMLButtonElement;
  const pintar = async () => { fx.detectChanges(); await fx.whenStable(); fx.detectChanges(); };
  const toca = async (t: string) => { boton(t).click(); await pintar(); };
  const escribe = async (sel: string, v: string) => {
    const i = document.querySelector(sel) as HTMLInputElement;
    i.value = v;
    i.dispatchEvent(new Event('input'));
    await pintar();
  };
  const abre = async (llaves: Permission[], open: PresaleReturn[], ended: PresaleReturn[] = []) => {
    vi.spyOn(PermissionsService.prototype, 'hasExplicit').mockImplementation((k) => llaves.includes(k as Permission));
    api.lista.mockReturnValue(of({ open, ended, days: 15, truncated: false }));
    TestBed.configureTestingModule({ imports: [AlmacenDevolucionesClientesComponent], providers: [{ provide: DevolucionesClientesService, useValue: api }] });
    fx = TestBed.createComponent(AlmacenDevolucionesClientesComponent);
    await pintar();
  };
  afterEach(() => { fx?.destroy(); vi.useRealTimers(); vi.restoreAllMocks(); Object.values(api).forEach((f) => f.mockReset()); document.body.innerHTML = ''; });

  it('la encargada genera el código y no ve dónde teclearlo', async () => {
    await abre([AUT], [dev()]);
    expect(boton('Registrar devolución')).toBeUndefined();
    await toca('DEV-7');
    expect(document.querySelector('#dd-cod')).toBeNull();
    api.generar.mockReturnValue(of({ code: '048213', expires_at: '2026-12-16T16:02:00Z', seconds: 120 }));
    await toca('Generar código');
    expect(texto()).toContain('048213');
    expect(api.generar).toHaveBeenCalledWith('d1');
  });

  it('al vencer, el código se borra de la pantalla', async () => {
    await abre([AUT], [dev()]);
    await toca('DEV-7');
    api.generar.mockReturnValue(of({ code: '048213', expires_at: '', seconds: 120 }));
    vi.useFakeTimers();
    boton('Generar código').click();
    fx.detectChanges();
    expect(texto()).toContain('048213');
    vi.advanceTimersByTime(121_000);
    fx.detectChanges();
    expect(texto()).not.toContain('048213');
    expect(texto()).toContain('El código venció');
  });

  it('quien la registró, aunque tenga las dos llaves, no puede generar su código', async () => {
    await abre([REG, AUT], [dev({ requested_by_me: true })]);
    await toca('DEV-7');
    expect(boton('Generar código')).toBeUndefined();
    expect(document.querySelector('#dd-cod')).not.toBeNull();
  });

  it('la cajera teclea el código; si falla lo dice, limpia y no manda dos veces', async () => {
    await abre([REG], [dev()]);
    await toca('DEV-7');
    expect(boton('Autorizar').disabled).toBe(true);
    await escribe('#dd-cod', '111111');
    api.autorizar.mockReturnValue(throwError(() => ({ status: 409, error: { message: 'El código no coincide. Te quedan 4 intentos' } })));
    await toca('Autorizar');
    expect(texto()).toContain('Te quedan 4 intentos');
    await escribe('#dd-cod', '048213');
    const va = new Subject<PresaleReturnOk>();
    api.autorizar.mockReturnValue(va);
    boton('Autorizar').click();
    boton('Autorizar').click();
    expect(api.autorizar).toHaveBeenCalledTimes(2);
    expect(api.autorizar).toHaveBeenLastCalledWith('d1', '048213');
    api.lista.mockReturnValue(of({ open: [dev({ status: 'autorizada', invoice_folio: 'UD1201-0000009' })], ended: [], days: 15, truncated: false }));
    va.next(ok('autorizada'));
    await pintar();
    expect(texto()).toContain('Desde la factura UD1201-0000009');
  });

  it('con la nota lista dice cuánto regresar y cierra sin preguntar lo que ya se sabe', async () => {
    await abre([REG], [dev({ status: 'autorizada', refund_amount: 18, note: { folio: 'UA2501-0000001', date: todayMx(), amount: 18 } })]);
    await toca('DEV-7');
    expect(document.querySelector('app-segmented')).toBeNull();
    api.cerrar.mockReturnValue(of(ok('cerrada')));
    await toca('Entregué el dinero');
    expect(api.cerrar).toHaveBeenCalledWith('d1', { note_folio: 'UA2501-0000001', reason: null, refund_method: 'efectivo' });
  });

  it('si el cliente no pagó esa parte, no habla de entregar dinero', async () => {
    await abre([REG], [dev({ status: 'autorizada', refund_amount: 0, note: { folio: 'UA2501-0000001', date: todayMx(), amount: 18 } })]);
    await toca('DEV-7');
    expect(texto()).toContain('no se regresa dinero');
    expect(boton('Entregué el dinero')).toBeUndefined();
    expect(boton('Cerrar devolución').disabled).toBe(false);
  });

  it('nota a mano: pide folio, si hubo dinero y la razón', async () => {
    await abre([REG], [dev({ status: 'autorizada' })]);
    await toca('DEV-7');
    await toca('no aparece');
    expect(boton('Cerrar devolución').disabled).toBe(true);
    await escribe('#dd-nota', 'UA2501-0000002');
    await escribe('#dd-razon', 'la hicieron sin factura');
    expect(boton('Cerrar devolución').disabled).toBe(true);
    await toca('Sí, en efectivo');
    expect(boton('Entregué el dinero').disabled).toBe(false);
  });

  it('registrar: busca, captura, motivo, y repetir tras un corte lleva la misma petición', async () => {
    await abre([REG], []);
    expect(texto()).toContain('Nada pendiente');
    await toca('Registrar devolución');
    api.ticket.mockReturnValue(of(TICKET));
    await escribe('#dr-folio', 'PD-100');
    await toca('Buscar');
    await escribe('#dr-venta1', '11');
    expect(texto()).toContain('Sólo quedan 10 pz');
    await escribe('#dr-venta1', '2');
    const guardar = () => [...document.querySelectorAll<HTMLButtonElement>('app-devolucion-registrar button')].find((b) => b.textContent?.includes('Registrar')) as HTMLButtonElement;
    expect(guardar().disabled).toBe(true);
    const hijo = fx.debugElement.query((d) => d.name === 'app-devolucion-registrar').componentInstance;
    hijo.motivo.set('no_lo_quiso');
    await pintar();
    api.registrar.mockReturnValueOnce(throwError(() => ({ status: 0 }))).mockReturnValueOnce(of(ok('solicitada')));
    guardar().click();
    await pintar();
    guardar().click();
    await pintar();
    const [a, b] = api.registrar.mock.calls.map((c) => c[0]);
    expect(a).toMatchObject({ order_id: 'o1', ticket_folio: '01UD1004-0000100', lines: [{ ticket_line: 1, quantity: 2, destination: 'venta' }] });
    expect(b.request_id).toBe(a.request_id);
  });

  it('un ticket que no se puede devolver dice por qué y no deja capturar', async () => {
    await abre([REG], []);
    await toca('Registrar devolución');
    api.ticket.mockReturnValue(of({ ...TICKET, reasons: ['Todo lo de este ticket ya está en una devolución'] }));
    await escribe('#dr-folio', 'PD-100');
    await toca('Buscar');
    expect(texto()).toContain('ya está en una devolución');
    expect(document.querySelector('#dr-venta1')).toBeNull();
  });

  it('una cerrada que perdió su nota se ve sin abrir las terminadas', async () => {
    await abre([REG], [], [dev({ status: 'cerrada', note_missing: true }), dev({ id: 'd2', code: 'DEV-8', status: 'rechazada' })]);
    expect(texto()).toContain('ya no tiene su nota en Kepler');
    expect(document.querySelectorAll('.dc-fila')).toHaveLength(1);
  });

  it('si no carga, lo dice; nunca «nada pendiente»', async () => {
    vi.spyOn(PermissionsService.prototype, 'hasExplicit').mockReturnValue(true);
    api.lista.mockReturnValue(throwError(() => ({ status: 500 })));
    TestBed.configureTestingModule({ imports: [AlmacenDevolucionesClientesComponent], providers: [{ provide: DevolucionesClientesService, useValue: api }] });
    fx = TestBed.createComponent(AlmacenDevolucionesClientesComponent);
    await pintar();
    expect(texto()).toContain('No se pudieron cargar las devoluciones');
    expect(texto()).not.toContain('Nada pendiente');
  });
});
