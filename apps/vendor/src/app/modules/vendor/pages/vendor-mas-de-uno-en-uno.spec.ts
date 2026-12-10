// `[MCP.45]` + `[MCP.48]` Tomar pedido: el «+» va de uno en uno (David, 2026-12-09, visto en producción: «me arroja un
// número exagerado y no unidad por unidad… estamos perdiendo ventas»). Dos causas:
//   45 · el primer «+» ponía el PROMEDIO histórico del cliente (un cliente que suele pedir 6 → 6 al primer toque);
//   48 · la cantidad se subía a `min_qty`, que en las listas P2–P4 es `p_X_ca` (desde cuántas piezas aplica ese precio,
//        listas congeladas desde el 2026-08-16), no un mínimo de compra: a un cliente de lista P4 el «+» le ponía 24 y
//        teclear 3 quedaba en 24. El servidor tarifica con mínimo 1 (`resolvePriceForQty`, ancla BASE-MXN).
import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, convertToParamMap, provideRouter } from '@angular/router';
import { MessageService } from 'primeng/api';
import { Observable, of } from 'rxjs';
import { VendorService } from '../vendor.service';
import { ConnectivityService } from '../../../core/services/connectivity.service';
import { OfflineOrderService } from '../../../core/services/offline-order.service';
import { HapticService } from '../../../core/services/haptic.service';
import { VendorTakeOrderComponent } from './vendor-take-order.component';
import type { OrderLine } from '../../portal/portal.service';

const base = { price_list_id: 'pl1', tax_rate: 0.16, min_qty: 1, currency: 'MXN', sales_units_30d: 10 };
const kinder = { ...base, id: 'a', product_id: 'a', product_name: 'Kinder Delice 10P', sku: '1', price: 17, stock_available: 50 };

type Fn = (...args: unknown[]) => Observable<unknown>;

const renglon = (q: number): OrderLine =>
  ({ id: 'l1', product_id: 'a', quantity: q, source_warehouse_id: null, line_subtotal: 17 * q, line_tax: 0, unit_price: 17 }) as unknown as OrderLine;

function montar(prod: Record<string, unknown>, extra: Record<string, unknown> = {}) {
  const llamadas: Record<string, unknown[][]> = {};
  const respuestas: Record<string, unknown> = {
    myStockSources: { sucursal: { id: 'w1', code: '02', name: 'La Piedad Abastos' }, camioneta: null },
    getCustomer: { id: 'c1', code: 'C1', name: 'Super San Juan', credit_limit: 0, active: true, default_price_list_id: 'pl1' },
    catalogInstant: { priceListId: 'pl1', prices: [prod], origen: 'servidor', at: Date.now() },
    catalogForCustomer: { priceListId: 'pl1', prices: [prod] },
    draftForCustomer: null,
    pendingForCustomer: [],
    frequentProducts: [],
    priceCoverage: { unpriced: 0 },
    ensureDraftForCustomer: { id: 'o1' },
    addLine: () => of({}),
    updateLine: () => of({}),
    ...extra,
  };
  const api = new Proxy({}, {
    get: (_t, prop: string | symbol) => {
      if (typeof prop !== 'string' || prop === 'then') return undefined;
      return (...args: unknown[]) => {
        (llamadas[prop] ??= []).push(args);
        const r = respuestas[prop];
        return typeof r === 'function' ? (r as Fn)(...args) : of(prop in respuestas ? r : null);
      };
    },
  }) as unknown as VendorService;
  TestBed.configureTestingModule({
    imports: [VendorTakeOrderComponent],
    providers: [
      provideRouter([]),
      { provide: MessageService, useValue: { add: () => void 0 } },
      { provide: VendorService, useValue: api },
      { provide: ConnectivityService, useValue: { isOnline: () => true } },
      { provide: OfflineOrderService, useValue: { cacheContext: () => Promise.resolve(), cacheCustomer: () => Promise.resolve() } },
      { provide: HapticService, useValue: { selection: () => void 0, notification: () => void 0 } },
      { provide: ActivatedRoute, useValue: { snapshot: { paramMap: convertToParamMap({ id: 'c1' }), queryParamMap: convertToParamMap({}) } } },
    ],
  });
  const fixture = TestBed.createComponent(VendorTakeOrderComponent);
  fixture.detectChanges();
  const cmp = fixture.componentInstance;
  const p = () => cmp.prices().find((x) => x.product_id === 'a')!;
  return { fixture, cmp, llamadas, p, el: fixture.nativeElement as HTMLElement };
}

describe('Tomar pedido · el «+» va de uno en uno [MCP.45] [MCP.48]', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => { vi.useRealTimers(); TestBed.resetTestingModule(); });

  it('⭐ [45] un cliente que suele pedir 6: el primer «+» pone 1, no el promedio', () => {
    const { cmp, p, llamadas } = montar(kinder, {
      frequentProducts: [{ product_id: 'a', avg_qty: 6, order_count: 4 }],
      orderById: () => of({ id: 'o1', lines: [renglon(1)] }),
    });
    cmp.incProduct(p());
    expect(llamadas['addLine'][0][2]).toBe(1);
  });

  it('⭐ [48] cliente de lista P4 (umbral 24): el primer «+» pone 1, no 24', () => {
    const { cmp, p, llamadas } = montar({ ...kinder, min_qty: 24 }, { orderById: () => of({ id: 'o1', lines: [renglon(1)] }) });
    cmp.incProduct(p());
    expect(llamadas['addLine'][0][2]).toBe(1);
  });

  it('⭐ [48] teclear 3 deja 3 (no lo sube al umbral de la lista)', () => {
    const { cmp, p, llamadas } = montar({ ...kinder, min_qty: 24 }, { orderById: () => of({ id: 'o1', lines: [renglon(3)] }) });
    cmp.setQtyTyped(p(), '3');
    expect(llamadas['addLine'][0][2]).toBe(3);
  });

  it('[48] la fila ya no anuncia «min 24»', () => {
    const { el, fixture } = montar({ ...kinder, min_qty: 24 });
    fixture.detectChanges();
    expect(el.textContent).toContain('Kinder Delice 10P');
    expect(el.textContent).not.toContain('min 24');
  });
});
