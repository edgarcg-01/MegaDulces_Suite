import { MessageService } from 'primeng/api';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { of, throwError } from 'rxjs';
import type { PresaleSellerOrder } from '@megadulces/contracts';
import { provideRouter } from '@angular/router';
import { VendorMisPedidosComponent } from './vendor-mis-pedidos.component';
import { PresaleStatusService } from '../presale-status.service';
import { VendorService } from '../vendor.service';
import { RecuentoDiaService } from '../recuento-dia.service';
import { RouteDayService } from '../route-day.service';
import { OfflineOrderService } from '../../../core/services/offline-order.service';
import { conPeticion, peticionDe, puedePedirQuitar } from '../pedir-quitar';

/**
 * `[MCP.56]` «Pedir quitar» en Mis pedidos: con el surtido ya empezado, el vendedor pide que se quite un producto, con
 * su motivo; lo quita el surtidor o, si ya terminó, la caja. Qué se permite lo decide el servidor (`pedir-quitar.it.spec.ts`); aquí, lo
 * que la PANTALLA promete: cuándo se ofrece, qué se manda, cómo queda y cómo se retira.
 */
const HOY = '2026-12-15';
const SURTIENDO = { user_id: 's1', name: 'Surtidor Prueba', at: '2026-12-15T16:00:00.000Z' };
const pedido = (p: Partial<PresaleSellerOrder> = {}): PresaleSellerOrder => ({
  order_id: 'o-s', code: 'PD-2026-95601', customer_id: 'c-1', customer_name: 'ABARROTES PRUEBA', requested_delivery_date: HOY,
  total: 300, lines: 2, status: 'confirmed', scheduled_at: '2026-12-15T15:00:00.000Z', warehouse_name: 'Sucursal 01',
  started: SURTIENDO, finished: null, report: null, charge: null, delivered_at: null, report_unseen: false, ...p,
});
const LINEAS = [
  { id: 'l1', product_name: 'PALETA PRUEBA', quantity: 48, qty_unit: 'CJA', qty_factor: 24 },
  { id: 'l2', product_name: 'FLAN PRUEBA', quantity: 14, qty_unit: 'PAQ', qty_factor: 1 },
];

describe('[MCP.56] pedir quitar · lo puro', () => {
  it('se ofrece sólo con el surtido empezado, tuyo, sin revisar, cobrar ni entregar', () => {
    expect(puedePedirQuitar(pedido())).toBe(true);
    expect(puedePedirQuitar(pedido({ started: null }))).toBe(false);
    expect(puedePedirQuitar(pedido({ reviewed: SURTIENDO }))).toBe(false);
    expect(puedePedirQuitar(pedido({ delivered_at: '2026-12-15T20:00:00.000Z' }))).toBe(false);
    expect(puedePedirQuitar(pedido({ status: 'cancelled' }))).toBe(false);
    expect(puedePedirQuitar({ ...pedido(), is_mine: false } as PresaleSellerOrder)).toBe(false);
  });
  it('la petición se lee del renglón y se pone o se retira sin tocar los demás', () => {
    const con = conPeticion(LINEAS, 'l2', { at: '2026-12-15T16:10:00.000Z', reason: 'producto', reason_note: null });
    expect(peticionDe(con, 'l2')).toEqual({ motivo: 'Me equivoqué de producto', nota: null });
    expect(peticionDe(con, 'l1')).toBeNull();
    expect(peticionDe(conPeticion(con, 'l2', null), 'l2')).toBeNull();
  });
});

describe('[MCP.56] Mis pedidos · pedir quitar', () => {
  let fix: ComponentFixture<VendorMisPedidosComponent>;
  let vendor: Record<string, ReturnType<typeof vi.fn>>;
  const toast = { add: vi.fn() };
  const el = (): HTMLElement => fix.nativeElement as HTMLElement;
  const texto = (): string => el().textContent?.replace(/\s+/g, ' ') ?? '';
  const botonEn = (raiz: Element | null, t: string): HTMLButtonElement | undefined =>
    Array.from(raiz?.querySelectorAll<HTMLButtonElement>('button') ?? []).find(
      (b) => (b.getAttribute('aria-label') || b.textContent?.replace(/\s+/g, ' ').trim()) === t,
    );
  const clic = (b: HTMLButtonElement | null | undefined) => {
    expect(b).toBeTruthy();
    b?.click();
    fix.detectChanges();
  };
  const radio = (valor: string) => Array.from(el().querySelectorAll<HTMLInputElement>('input[type=radio]')).find((r) => r.value === valor);

  async function abrir(p: PresaleSellerOrder): Promise<void> {
    toast.add.mockClear();
    vendor = {
      orderById: vi.fn(() => of({ id: p.order_id, lines: LINEAS })),
      pedirQuitar: vi.fn((_o: string, l: string, m: unknown) => of({
        line_id: l,
        removal_request: m ? { at: '2026-12-15T16:10:00.000Z', by_name: 'yo', reason: 'producto', reason_label: 'Me equivoqué de producto', reason_note: null } : null,
      })),
    };
    TestBed.configureTestingModule({ providers: [provideRouter([])] });
    await TestBed.configureTestingModule({
      imports: [VendorMisPedidosComponent],
      providers: [
        { provide: PresaleStatusService, useValue: { status: vi.fn(() => of({ today: HOY, date: HOY, data: [p], unseen_reports: 0 })), markSeen: vi.fn(() => of({ updated: 0 })), unseen: vi.fn(() => of({ unseen_reports: 0 })) } },
        { provide: VendorService, useValue: vendor },
        { provide: RecuentoDiaService, useValue: { dia: vi.fn(() => throwError(() => ({ error: { message: 'sin servidor' } }))) } },
        { provide: OfflineOrderService, useValue: { pendingSummaries: vi.fn(() => Promise.resolve([])) } },
        { provide: MessageService, useValue: toast },
        { provide: RouteDayService, useValue: { today: vi.fn(() => of({ state: 'sin_iniciar' })) } },
      ],
    }).compileComponents();
    fix = TestBed.createComponent(VendorMisPedidosComponent);
    fix.detectChanges();
    await fix.whenStable();
    fix.componentInstance.alternar(p.order_id);
    fix.detectChanges();
  }

  afterEach(() => TestBed.resetTestingModule());

  it('⭐ surtiendo: «Pedir quitar un producto», se elige, con su motivo se manda, queda dicho y se puede retirar', async () => {
    await abrir(pedido());
    expect(texto()).toContain('Ya lo están surtiendo: no se corrige, pero el surtidor quita lo que pidas.');
    // La tabla sigue diciendo sólo lo pedido contra lo surtido: el botón no vive en la celda.
    expect(el().querySelector('.mp-art-t button')).toBeNull();
    expect(botonEn(el(), 'Pedir quitar PALETA PRUEBA')).toBeUndefined();
    clic(botonEn(el(), 'Pedir quitar un producto'));
    expect(texto()).toContain('¿Cuál quiere quitar el cliente?');
    expect(botonEn(el(), 'Pedir quitar PALETA PRUEBA')).toBeTruthy();
    clic(botonEn(el(), 'Pedir quitar FLAN PRUEBA'));
    expect(texto()).toContain('¿Por qué pides quitarlo?');
    // Sólo los motivos de quitar: «agregar» y «fecha» no están.
    expect(radio('quitar')?.checked).toBe(true);
    expect(radio('agregar')).toBeUndefined();
    expect(radio('fecha')).toBeUndefined();
    radio('producto')?.dispatchEvent(new Event('change'));
    fix.detectChanges();
    clic(botonEn(el().querySelector('app-vendor-motivo-sheet'), 'Pedir quitar'));
    expect(vendor['pedirQuitar']).toHaveBeenCalledWith('o-s', 'l2', expect.objectContaining({ reason_code: 'producto' }));
    expect(texto()).not.toContain('¿Por qué pides quitarlo?');
    expect(texto()).toContain('Pediste quitar FLAN PRUEBA · Me equivoqué de producto. El surtidor lo quita.');
    // Ya pedido, no se ofrece otra vez en la lista.
    clic(botonEn(el(), 'Pedir quitar un producto'));
    expect(botonEn(el(), 'Pedir quitar FLAN PRUEBA')).toBeUndefined();
    expect(botonEn(el(), 'Pedir quitar PALETA PRUEBA')).toBeTruthy();
    clic(botonEn(el(), 'Ya no quitar FLAN PRUEBA'));
    expect(vendor['pedirQuitar']).toHaveBeenLastCalledWith('o-s', 'l2', null);
    expect(texto()).not.toContain('Pediste quitar');
    expect(botonEn(el(), 'Pedir quitar FLAN PRUEBA')).toBeTruthy();
  });

  it('⭐ si el surtidor ya terminó, dice que lo quita la CAJA, en la nota, al pedirlo y en el aviso', async () => {
    await abrir(pedido({ finished: { ...SURTIENDO, at: '2026-12-15T16:30:00.000Z' } }));
    expect(texto()).toContain('Ya lo surtieron: no se corrige, pero la caja quita lo que pidas al revisar.');
    expect(texto()).not.toContain('surtidor quita');
    clic(botonEn(el(), 'Pedir quitar un producto'));
    clic(botonEn(el(), 'Pedir quitar FLAN PRUEBA'));
    expect(texto()).toContain('La caja lo quita al revisar y no se cobra');
    clic(botonEn(el().querySelector('app-vendor-motivo-sheet'), 'Pedir quitar'));
    expect(texto()).toContain('La caja lo quita al revisar.');
    expect(toast.add).toHaveBeenCalledWith(expect.objectContaining({ summary: 'Pedido a la caja' }));
  });

  it('la petición que ya estaba en el servidor se ve al abrir', async () => {
    const lineas = conPeticion(LINEAS, 'l1', { at: '2026-12-15T16:10:00.000Z', reason: 'quitar', reason_note: 'ya tiene' });
    await abrir(pedido());
    vendor['orderById'].mockReturnValue(of({ id: 'o-s', lines: lineas }));
    fix.componentInstance.cargarLineas('o-s');
    fix.detectChanges();
    expect(texto()).toContain('Pediste quitar PALETA PRUEBA · El cliente quiere quitar productos: ya tiene.');
  });

  it('negativa: si el servidor dice que no (la caja ya lo revisó), lo dice y no lo marca', async () => {
    await abrir(pedido());
    vendor['pedirQuitar'].mockReturnValue(throwError(() => ({ error: { message: 'Ya lo revisó la caja (Cajera, 10:42): ya no se pide quitar.' } })));
    clic(botonEn(el(), 'Pedir quitar un producto'));
    clic(botonEn(el(), 'Pedir quitar FLAN PRUEBA'));
    clic(botonEn(el().querySelector('app-vendor-motivo-sheet'), 'Pedir quitar'));
    expect(toast.add).toHaveBeenCalledWith(expect.objectContaining({ summary: 'No se pidió', detail: 'Ya lo revisó la caja (Cajera, 10:42): ya no se pide quitar.' }));
    expect(texto()).not.toContain('Pediste quitar');
  });

  it('negativa: sin surtir se modifica (no se pide); revisado ya no se ofrece', async () => {
    await abrir(pedido({ started: null }));
    expect(botonEn(el(), 'Pedir quitar un producto')).toBeUndefined();
    TestBed.resetTestingModule();
    await abrir(pedido({ finished: { ...SURTIENDO, outcome: 'completo' }, reviewed: SURTIENDO }));
    expect(botonEn(el(), 'Pedir quitar un producto')).toBeUndefined();
  });
});
