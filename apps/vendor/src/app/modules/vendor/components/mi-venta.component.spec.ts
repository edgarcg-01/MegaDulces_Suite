import { ComponentFixture, TestBed } from '@angular/core/testing';
import { Subject, of, throwError } from 'rxjs';
import type { SellerSalesProductsResponse, SellerSalesResponse } from '@megadulces/contracts';
import { VendorMiVentaComponent } from './mi-venta.component';
import { MiVentaService, type PeriodoPedido } from '../mi-venta.service';

/** `[MCP.92]` «Mi venta» en pantalla: que cada cifra se abra, que lo no medido no sea $0, y que un fallo deje reintentar. */
const venta = (o: Partial<SellerSalesResponse> = {}): SellerSalesResponse => ({
  period: 'fortnight', from: '2026-12-26', to: '2026-12-30', today: '2026-12-30', fortnight: { start: '2026-12-26', end: '2027-01-08', day: 5 },
  target: 1000, progress_pct: 12.6, collected: { amount: 125.5, tickets: 2, customers: 1, unmeasured_reason: null }, raised: { orders: 2, amount: 190 },
  bridge: {
    raised: { orders: 2, amount: 190 }, short: { orders: 1, amount: 20 }, uncharged: { orders: 1, amount: 70 }, elsewhere: { orders: 0, amount: 0 },
    adjusted: 0, earlier: { tickets: 0, amount: 0 }, others: { tickets: 1, amount: 25.5 },
  },
  days: [{
    date: '2026-12-29', amount: 125.5,
    tickets: [{ folio: 'PD-1', linked: true, customer_name: 'Tienda Uno', amount: 100 }, { folio: '01UD1004-9', linked: false, customer_name: null, amount: 25.5 }],
    pending: [{ folio: 'PD-2', customer_name: 'Tienda Dos', amount: 70 }],
  }],
  customers: [{ key: 'a', name: 'Tienda Uno', tickets: 1, amount: 100 }, { key: 'sin-cliente', name: null, tickets: 1, amount: 25.5 }],
  freshness: { data_as_of: '2026-12-30T14:55:00Z', status: 'fresh', stale: false, age_human: '1 min', inputs: [] }, ...o,
} as SellerSalesResponse);
const prods: SellerSalesProductsResponse = {
  from: '', to: '', products: [{ sku: 'P1', name: 'Paleta', unit: 'PZA', qty: 3, amount: 125 }], unexplained: 0.5, total: 125.5, unmeasured_reason: null,
};

let f: ComponentFixture<VendorMiVentaComponent>;
const api = { venta: vi.fn(), productos: vi.fn() };
const txt = () => (f.nativeElement.textContent as string).replace(/\s+/g, ' ');
const tocar = (t: string) => {
  const b = [...f.nativeElement.querySelectorAll('button')].find((x: HTMLButtonElement) => (x.textContent ?? '').replace(/\s+/g, ' ').includes(t)) as HTMLButtonElement;
  expect(b, t).toBeTruthy();
  b.click();
  f.detectChanges();
};
const abrir = () => {
  TestBed.configureTestingModule({ imports: [VendorMiVentaComponent], providers: [{ provide: MiVentaService, useValue: api }] });
  f = TestBed.createComponent(VendorMiVentaComponent);
  f.detectChanges();
};

beforeEach(() => {
  api.venta.mockReset().mockReturnValue(of(venta()));
  api.productos.mockReset().mockReturnValue(of(prods));
});

describe('[MCP.92] «Mi venta»', () => {
  it('abre en la catorcena: lo cobrado, la meta y el puente', () => {
    abrir();
    expect(api.venta).toHaveBeenCalledWith({ period: 'fortnight' });
    for (const t of ['$125.50', '12.6 % de tu meta de $1,000.00', 'Te faltan $874.50', 'Levantaste', 'Tickets de tu ruta sin pedido ligado', 'actualizado 08:55']) expect(txt()).toContain(t);
    expect(api.productos).not.toHaveBeenCalled();
  });
  it('un día se abre a sus tickets y a lo que falta de cobrar, y se vuelve a cerrar', () => {
    abrir();
    tocar('mar 29 dic');
    for (const t of ['Tienda Uno', 'PD-1', 'Sin cliente en el ticket', 'Ticket 01UD1004-9', 'Tienda Dos', 'PD-2']) expect(txt()).toContain(t);
    tocar('mar 29 dic');
    expect(txt()).not.toContain('PD-1');
  });
  it('los productos se piden sólo al abrirlos, y lo que no se explica sale', () => {
    abrir();
    tocar('Productos');
    expect(api.productos).toHaveBeenCalledTimes(1);
    for (const t of ['Paleta', '3 PZA', '$0.50', '$125.50']) expect(txt()).toContain(t);
    tocar('Clientes');
    tocar('Productos');
    expect(api.productos).toHaveBeenCalledTimes(1);
  });
  it('⭐ al cambiar de periodo no queda la cifra anterior, y una respuesta tardía no pisa a la nueva', () => {
    const lenta = new Subject<SellerSalesResponse>();
    const nueva = new Subject<SellerSalesResponse>();
    abrir();
    api.venta.mockImplementation((p: PeriodoPedido) => (p.period === 'month' ? lenta : nueva));
    tocar('Mes');
    expect(txt()).not.toContain('$125.50');
    tocar('Hoy');
    lenta.next(venta({ collected: { amount: 999, tickets: 1, customers: 1, unmeasured_reason: null } }));
    nueva.next(venta({ fortnight: null, target: null, progress_pct: null, collected: { amount: 50, tickets: 1, customers: 1, unmeasured_reason: null } }));
    f.detectChanges();
    expect(txt()).toContain('$50.00');
    expect(txt()).not.toContain('$999.00');
    expect(txt()).not.toContain('meta');
  });
  it('sin medir: «Sin dato» con su motivo y lo levantado; nunca $0', () => {
    api.venta.mockReturnValue(of(venta({ collected: { amount: null, tickets: 0, customers: 0, unmeasured_reason: 'La venta de tu ruta no se cobra en Kepler.' }, bridge: null, days: [], customers: [], progress_pct: null })));
    abrir();
    for (const t of ['Sin dato', 'no se cobra en Kepler', '$190.00']) expect(txt()).toContain(t);
    expect(txt()).not.toContain('$0.00');
  });
  it('si falla lo dice y deja reintentar; sin señal se dice distinto', () => {
    api.venta.mockReturnValueOnce(throwError(() => ({ status: 500, error: { message: 'relation x does not exist' } })));
    abrir();
    expect(txt()).toContain('No se pudo cargar tu venta');
    expect(txt()).not.toContain('relation');
    api.venta.mockReturnValueOnce(throwError(() => ({ status: 0 })));
    tocar('Reintentar');
    expect(txt()).toContain('Sin señal');
    tocar('Reintentar');
    expect(txt()).toContain('$125.50');
  });
  it('otras fechas: no deja pedir un rango al revés ni de más de 62 días', () => {
    abrir();
    tocar('Otras fechas');
    const c = f.componentInstance;
    c.hoy.set('2026-12-30');
    c.desde.set('2026-12-20'); c.hasta.set('2026-12-10'); f.detectChanges();
    expect(txt()).toContain('va antes que');
    c.desde.set('2026-01-01'); f.detectChanges();
    expect(txt()).toContain('62 días');
    c.desde.set('2026-12-01'); f.detectChanges();
    tocar('Ver fechas');
    expect(api.venta).toHaveBeenLastCalledWith({ period: 'custom', from: '2026-12-01', to: '2026-12-10' });
  });
});
