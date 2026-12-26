// `[MCP.41]` Tomar pedido: «se reescriben las cantidades que ingresan» (reporte del 2026-12-08).
//
// Cuatro causas encontradas leyendo el código, cada una con su prueba (ROJAS antes del arreglo):
//   41.1 Con poca señal la respuesta de «agregar» se perdía aunque el servidor SÍ guardó: la app decía
//        «No se agregó», el vendedor lo volvía a capturar y el servidor lo SUMABA (quedaba al doble).
//   41.2 Un producto con dos renglones (dos sucursales de surtido): la fila muestra la suma, pero el
//        volcado ponía ese total en el PRIMER renglón y dejaba el otro: tecleaba 10 y quedaba 13.
//   41.3 El borrador que ya tenía el cliente no cargaba y el error se ignoraba: la pantalla se veía
//        vacía y lo tecleado se mandaba como renglón nuevo (el servidor lo sumaba).
//   41.4 El chip «Sugerido · Cargar» seguía visible mientras el primer renglón se guardaba, y tocarlo
//        reemplazaba lo capturado.
import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, convertToParamMap, provideRouter } from '@angular/router';
import { MessageService } from 'primeng/api';
import { Observable, Subject, of, throwError } from 'rxjs';
import { VendorService } from '../vendor.service';
import { ConnectivityService } from '../../../core/services/connectivity.service';
import { OfflineOrderService } from '../../../core/services/offline-order.service';
import { HapticService } from '../../../core/services/haptic.service';
import { VendorTakeOrderComponent } from './vendor-take-order.component';
import { repartirTotal } from '../repartir-cantidad';
import type { OrderLine } from '../../portal/portal.service';

const base = { price_list_id: 'pl1', tax_rate: 0.16, min_qty: 1, currency: 'MXN', sales_units_30d: 10 };
const kinder = { ...base, id: 'a', product_id: 'a', product_name: 'Kinder Delice 10P', sku: '1', price: 17, stock_available: 50 };
const serenata = { ...base, id: 'b', product_id: 'b', product_name: 'Serenata de Amor 825g', sku: '2', price: 123.75, stock_available: 9 };

type Fn = (...args: unknown[]) => Observable<unknown>;

function renglon(id: string, q: number, origen: string | null = null, product = 'a'): OrderLine {
  return { id, product_id: product, quantity: q, source_warehouse_id: origen, line_subtotal: 17 * q, line_tax: 0, unit_price: 17 } as unknown as OrderLine;
}

function montar(extra: Record<string, unknown> = {}) {
  const llamadas: Record<string, unknown[][]> = {};
  const respuestas: Record<string, unknown> = {
    myStockSources: { sucursal: { id: 'w1', code: '02', name: 'La Piedad Abastos' }, camioneta: null },
    getCustomer: { id: 'c1', code: 'C1', name: 'Super San Juan', credit_limit: 0, active: true, default_price_list_id: 'pl1' },
    catalogInstant: { priceListId: 'pl1', prices: [kinder, serenata], origen: 'servidor', at: Date.now() },
    catalogForCustomer: { priceListId: 'pl1', prices: [kinder, serenata] },
    draftForCustomer: null,
    pendingForCustomer: [],
    frequentProducts: [],
    priceCoverage: { unpriced: 0 },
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
  const avisos: { severity?: string; summary?: string; detail?: string }[] = [];
  TestBed.configureTestingModule({
    imports: [VendorTakeOrderComponent],
    providers: [
      provideRouter([]),
      { provide: MessageService, useValue: { add: (m: { severity?: string }) => avisos.push(m) } },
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
  const p = (id: string) => cmp.prices().find((x) => x.product_id === id)!;
  return { fixture, cmp, llamadas, avisos, p, el: fixture.nativeElement as HTMLElement };
}

describe('repartirTotal [MCP.41.2]', () => {
  const dos = [{ id: 'l1', quantity: 5 }, { id: 'l2', quantity: 3 }];
  it('subir: la diferencia va al primero (el que la fila trata como suyo)', () => {
    expect(repartirTotal(dos, 10)).toEqual([{ id: 'l1', quantity: 7 }]);
  });
  it('bajar dentro del primero: sólo cambia el primero', () => {
    expect(repartirTotal(dos, 6)).toEqual([{ id: 'l1', quantity: 3 }]);
  });
  it('bajar más de lo que tiene el primero: el resto sale del otro', () => {
    expect(repartirTotal(dos, 2)).toEqual([{ id: 'l1', quantity: 0 }, { id: 'l2', quantity: 2 }]);
  });
  it('a cero: los dos en 0 (quien llama los quita)', () => {
    expect(repartirTotal(dos, 0)).toEqual([{ id: 'l1', quantity: 0 }, { id: 'l2', quantity: 0 }]);
  });
  it('igual al total: nada cambia', () => {
    expect(repartirTotal(dos, 8)).toEqual([]);
  });
  it('cantidades que llegan como texto (numeric de Postgres) se suman como número', () => {
    expect(repartirTotal([{ id: 'l1', quantity: '5.000' }, { id: 'l2', quantity: '3.000' }], 10)).toEqual([{ id: 'l1', quantity: 7 }]);
  });
  it('tres renglones, bajar: primero el objetivo, luego del último al primero', () => {
    const tres = [{ id: 'a', quantity: 2 }, { id: 'b', quantity: 4 }, { id: 'c', quantity: 3 }];
    expect(repartirTotal(tres, 5)).toEqual([{ id: 'a', quantity: 0 }, { id: 'c', quantity: 1 }]);
  });
});

describe('Tomar pedido · las cantidades no se reescriben solas [MCP.41]', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => { vi.useRealTimers(); TestBed.resetTestingModule(); });

  it('[41.1] el renglón nuevo se manda con «fijar» (set_quantity), no como «sumar»', () => {
    const { cmp, p, llamadas } = montar({
      ensureDraftForCustomer: { id: 'o1' },
      addLine: () => of({}),
      orderById: () => of({ id: 'o1', lines: [renglon('l1', 4)] }),
    });
    cmp.setQtyTyped(p('a'), '4');
    expect(llamadas['addLine']).toHaveLength(1);
    expect(llamadas['addLine'][0][2]).toBe(4);
    expect(llamadas['addLine'][0][5]).toBe(true); // fijar
  });

  it('[41.1] ⭐ si la respuesta se pierde pero el servidor SÍ lo guardó, no dice «No se agregó» y la fila queda en lo tecleado', () => {
    const { cmp, p, avisos } = montar({
      ensureDraftForCustomer: { id: 'o1' },
      addLine: () => throwError(() => ({ status: 504 })),
      orderById: () => of({ id: 'o1', lines: [renglon('l1', 4)] }), // el servidor sí lo tiene
    });
    cmp.setQtyTyped(p('a'), '4');
    expect(avisos.some((a) => a.summary === 'No se agregó el producto')).toBe(false);
    expect(cmp.cartQty('a')).toBe(4);
    vi.advanceTimersByTime(400);
    expect(cmp.cartQty('a')).toBe(4);
  });

  it('[41.1] NEGATIVA: si de verdad no quedó, sí se avisa y la fila vuelve a 0', () => {
    const { cmp, p, avisos } = montar({
      ensureDraftForCustomer: { id: 'o1' },
      addLine: () => throwError(() => ({ status: 400, error: { message: 'Cantidad mínima 6 para este producto' } })),
      orderById: () => of({ id: 'o1', lines: [] }),
    });
    cmp.setQtyTyped(p('a'), '4');
    expect(avisos.some((a) => a.summary === 'No se agregó el producto')).toBe(true);
    expect(cmp.cartQty('a')).toBe(0);
  });

  it('[41.2] ⭐ con dos renglones (dos sucursales), teclear 10 deja el TOTAL en 10, no en 13', () => {
    const { cmp, p, llamadas } = montar({
      updateLine: () => of({}),
      removeLine: () => of({}),
      orderById: () => of({ id: 'o1', lines: [renglon('l1', 7), renglon('l2', 3, 'w2')] }),
    });
    cmp.cartOrderId.set('o1');
    cmp.cartLines.set([renglon('l1', 5), renglon('l2', 3, 'w2')]);
    expect(cmp.cartQty('a')).toBe(8);
    cmp.setQtyTyped(p('a'), '10');
    vi.advanceTimersByTime(400);
    const puts = llamadas['updateLine'] ?? [];
    expect(puts).toHaveLength(1);
    expect(puts[0][1]).toBe('l1');
    expect(puts[0][2]).toBe(7); // 7 + 3 = 10
    expect(llamadas['removeLine'] ?? []).toHaveLength(0);
    expect(cmp.cartQty('a')).toBe(10);
  });

  it('[41.2] bajar por debajo del primer renglón quita el primero y recorta el otro', () => {
    const { cmp, p, llamadas } = montar({
      updateLine: () => of({}),
      removeLine: () => of({}),
      orderById: () => of({ id: 'o1', lines: [renglon('l2', 2, 'w2')] }),
    });
    cmp.cartOrderId.set('o1');
    cmp.cartLines.set([renglon('l1', 5), renglon('l2', 3, 'w2')]);
    cmp.setQtyTyped(p('a'), '2');
    vi.advanceTimersByTime(400);
    expect((llamadas['removeLine'] ?? []).map((a) => a[1])).toEqual(['l1']);
    expect((llamadas['updateLine'] ?? []).map((a) => [a[1], a[2]])).toEqual([['l2', 2]]);
  });

  it('[41.2] NEGATIVA: con UN renglón todo sigue igual (un PUT con la cantidad tecleada)', () => {
    const { cmp, p, llamadas } = montar({
      updateLine: () => of({}),
      orderById: () => of({ id: 'o1', lines: [renglon('l1', 9)] }),
    });
    cmp.cartOrderId.set('o1');
    cmp.cartLines.set([renglon('l1', 5)]);
    cmp.setQtyTyped(p('a'), '9');
    vi.advanceTimersByTime(400);
    expect((llamadas['updateLine'] ?? []).map((a) => [a[1], a[2]])).toEqual([['l1', 9]]);
  });

  it('[41.3] ⭐ si el borrador no se pudo traer, se dice, no se captura y no se ofrece el sugerido', () => {
    let falla = true;
    const { cmp, p, llamadas, fixture, el } = montar({
      draftForCustomer: { id: 'o1', status: 'draft' }, // del listado: sin renglones
      orderById: () => (falla ? throwError(() => ({ status: 504 })) : of({ id: 'o1', lines: [renglon('l1', 6)] })),
      frequentProducts: [{ product_id: 'a', avg_qty: 3, order_count: 3 }, { product_id: 'b', avg_qty: 1, order_count: 2 }],
      addLine: () => of({}),
    });
    expect(cmp.borradorSinCargar()).toBe('error');
    fixture.detectChanges();
    expect(el.querySelector('.draft-wait')?.textContent).toContain('No se trajo lo que ya lleva este pedido');
    cmp.setQtyTyped(p('a'), '4');
    expect(llamadas['addLine'] ?? []).toHaveLength(0);
    expect(cmp.showPrefillOffer()).toBe(false);
    // Reintentar con señal: llegan sus renglones y la fila dice lo que el pedido ya llevaba.
    falla = false;
    cmp.reintentarBorrador();
    expect(cmp.borradorSinCargar()).toBeNull();
    expect(cmp.cartQty('a')).toBe(6);
  });

  it('[41.4] ⭐ el sugerido no se ofrece mientras el primer renglón se está guardando', () => {
    const crear = new Subject<unknown>();
    const { cmp, p, llamadas } = montar({
      frequentProducts: [{ product_id: 'a', avg_qty: 3, order_count: 3 }, { product_id: 'b', avg_qty: 1, order_count: 2 }],
      ensureDraftForCustomer: { id: 'o1' },
      addLine: () => crear,
      replaceLines: () => of({ added: 2, skipped: [] }),
    });
    const ofrecidoAntes = cmp.showPrefillOffer();
    cmp.setQtyTyped(p('b'), '2'); // el renglón viaja; cartLines sigue vacío
    expect(cmp.cartLines()).toHaveLength(0);
    expect(cmp.showPrefillOffer()).toBe(false);
    cmp.usePrefill(); // aunque llegara a tocarlo
    expect(llamadas['replaceLines'] ?? []).toHaveLength(0);
    // Control: antes de capturar el chip SÍ se ofrecía (sin esto la prueba pasaría por no tener sugerido).
    expect(cmp.predictedLines().length).toBeGreaterThan(0);
    expect(ofrecidoAntes).toBe(true);
  });
});

describe('Tomar pedido · el «+» va de uno en uno [MCP.45]', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => { vi.useRealTimers(); TestBed.resetTestingModule(); });

  it('⭐ un cliente que suele pedir 6: el primer «+» pone 1 (no el promedio) y el segundo, 2', () => {
    const { cmp, p, llamadas } = montar({
      frequentProducts: [{ product_id: 'a', avg_qty: 6, order_count: 4 }],
      ensureDraftForCustomer: { id: 'o1' },
      addLine: () => of({}),
      updateLine: () => of({}),
      orderById: () => of({ id: 'o1', lines: [renglon('l1', 1)] }),
    });
    cmp.incProduct(p('a'));
    expect(llamadas['addLine'][0][2]).toBe(1);
    expect(cmp.cartQty('a')).toBe(1);
    cmp.incProduct(p('a'));
    expect(cmp.cartQty('a')).toBe(2);
  });
});

// `[MCP.48]` (David, 2026-12-09, visto en producción: «estamos perdiendo ventas»). `min_qty` de la fila es el umbral de la
// lista P2–P4 del cliente (`p_X_ca`, congeladas): desde cuántas piezas aplica ese precio, NO un mínimo de compra. El
// servidor tarifica con mínimo 1. Con el piso, a un cliente de lista P4 el primer «+» le ponía 24 y teclear 3 quedaba en 24.
describe('Tomar pedido · el umbral de la lista no es un mínimo de compra [MCP.48]', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => { vi.useRealTimers(); TestBed.resetTestingModule(); });
  const listaP4 = { catalogInstant: { priceListId: 'pl1', prices: [{ ...kinder, min_qty: 24 }, serenata], origen: 'servidor', at: Date.now() } };

  it('⭐ cliente de lista P4 (umbral 24): el primer «+» pone 1, no 24', () => {
    const { cmp, p, llamadas } = montar({ ...listaP4, ensureDraftForCustomer: { id: 'o1' }, addLine: () => of({}), orderById: () => of({ id: 'o1', lines: [renglon('l1', 1)] }) });
    cmp.incProduct(p('a'));
    expect(llamadas['addLine'][0][2]).toBe(1);
    expect(cmp.cartQty('a')).toBe(1);
  });

  it('⭐ teclear 3 deja 3 (no lo sube al umbral)', () => {
    const { cmp, p, llamadas } = montar({ ...listaP4, ensureDraftForCustomer: { id: 'o1' }, addLine: () => of({}), orderById: () => of({ id: 'o1', lines: [renglon('l1', 3)] }) });
    cmp.setQtyTyped(p('a'), '3');
    expect(llamadas['addLine'][0][2]).toBe(3);
    expect(cmp.cartQty('a')).toBe(3);
  });

  it('la fila ya no anuncia «min 24»', () => {
    const { el, fixture } = montar(listaP4);
    fixture.detectChanges();
    expect(el.textContent).not.toContain('min 24');
  });
});

// Lo que encontró la revisión independiente antes del commit (cada caso, rojo sin su arreglo).
describe('Tomar pedido · los huecos que encontró la revisión [MCP.41]', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => { vi.useRealTimers(); TestBed.resetTestingModule(); });

  it('[41.2] con dos renglones, teclear lo que ya tiene el PRIMERO sí cambia el total (se compara contra la suma)', () => {
    const { cmp, p, llamadas } = montar({ updateLine: () => of({}), removeLine: () => of({}), orderById: () => of({ id: 'o1', lines: [renglon('l1', 2), renglon('l2', 3, 'w2')] }) });
    cmp.cartOrderId.set('o1');
    cmp.cartLines.set([renglon('l1', 5), renglon('l2', 3, 'w2')]);
    cmp.setQtyTyped(p('a'), '5'); // total 8 → 5
    vi.advanceTimersByTime(400);
    expect((llamadas['updateLine'] ?? []).map((a) => [a[1], a[2]])).toEqual([['l1', 2]]);
  });

  it('[41.2] ⭐ un segundo cambio con el primero en vuelo se reparte sobre el pedido RELEÍDO (tecleó 8, queda 8)', () => {
    const server = { l1: 5, l2: 3 };
    const puts: Subject<unknown>[] = [];
    // Relecturas que tardan (como en ruta): cada una se contesta a mano con lo que el servidor tiene.
    const lecturas: Subject<unknown>[] = [];
    const contestar = () => {
      for (const s of lecturas.splice(0)) { s.next({ id: 'o1', lines: [renglon('l1', server.l1), renglon('l2', server.l2, 'w2')] }); s.complete(); }
    };
    const { cmp, p, llamadas } = montar({
      updateLine: (_o: unknown, id: unknown, q: unknown) => {
        const s = new Subject<unknown>();
        puts.push(s);
        return new Observable((sub) => s.subscribe({ next: (v) => { server[id as 'l1' | 'l2'] = Number(q); sub.next(v); }, complete: () => sub.complete() }));
      },
      removeLine: () => of({}),
      orderById: () => { const s = new Subject<unknown>(); lecturas.push(s); return s; },
    });
    cmp.cartOrderId.set('o1');
    cmp.cartLines.set([renglon('l1', 5), renglon('l2', 3, 'w2')]);
    cmp.setQtyTyped(p('a'), '10');
    vi.advanceTimersByTime(400); // PUT l1=7 en vuelo
    cmp.setQtyTyped(p('a'), '8'); // el vendedor corrige antes de que vuelva
    vi.advanceTimersByTime(400); // espera al primero
    puts[0].next({}); puts[0].complete(); // vuelve: servidor l1=7, l2=3 (total 10); el carrito sigue en [5,3]
    expect(llamadas['updateLine']).toHaveLength(1); // NO reparte sobre lo viejo (daba [] y se perdía el 8)
    contestar(); // llega la relectura: [7,3]
    vi.advanceTimersByTime(400);
    const ultimo = (llamadas['updateLine'] ?? []).at(-1)!;
    expect([ultimo[1], ultimo[2]]).toEqual(['l1', 5]); // 5 + 3 = 8, repartido sobre lo releído
    puts.at(-1)!.next({}); puts.at(-1)!.complete();
    contestar();
    vi.advanceTimersByTime(400);
    expect(server.l1 + server.l2).toBe(8);
  });

  it('[41.3] ⭐ si FALLA la búsqueda del borrador no se trata como «no hay»: se dice, no se captura ni se ofrece el sugerido', () => {
    let falla = true;
    const { cmp, p, llamadas } = montar({
      draftForCustomer: () => (falla ? throwError(() => ({ status: 504 })) : of({ id: 'o1', status: 'draft' })),
      orderById: () => of({ id: 'o1', lines: [renglon('l1', 6)] }),
      frequentProducts: [{ product_id: 'a', avg_qty: 3, order_count: 3 }, { product_id: 'b', avg_qty: 1, order_count: 2 }],
      ensureDraftForCustomer: { id: 'o1' },
      addLine: () => of({}),
    });
    expect(cmp.borradorSinCargar()).toBe('error');
    cmp.setQtyTyped(p('a'), '4');
    expect(llamadas['addLine'] ?? []).toHaveLength(0);
    expect(cmp.showPrefillOffer()).toBe(false);
    falla = false;
    cmp.reintentarBorrador();
    expect(cmp.borradorSinCargar()).toBeNull();
    expect(cmp.cartOrderId()).toBe('o1');
    expect(cmp.cartQty('a')).toBe(6);
  });

  it('[41.3] reintentar cuando de verdad no hay borrador deja capturar (pedido nuevo)', () => {
    let falla = true;
    const { cmp } = montar({ draftForCustomer: () => (falla ? throwError(() => ({ status: 0 })) : of(null)) });
    expect(cmp.borradorSinCargar()).toBe('error');
    falla = false;
    cmp.reintentarBorrador();
    expect(cmp.borradorSinCargar()).toBeNull();
  });

  it('[41.3] si los renglones nunca llegan, a los 15 s se ofrece Reintentar (no «Trayendo…» para siempre)', () => {
    const { cmp } = montar({ draftForCustomer: { id: 'o1', status: 'draft' }, orderById: () => new Subject<unknown>() });
    expect(cmp.borradorSinCargar()).toBe('cargando');
    vi.advanceTimersByTime(15_000);
    expect(cmp.borradorSinCargar()).toBe('error');
  });

  it('[41.3] una relectura buena del pedido quita el aviso de error', () => {
    const { cmp } = montar({ orderById: () => of({ id: 'o1', lines: [renglon('l1', 2)] }) });
    cmp.cartOrderId.set('o1');
    cmp.borradorSinCargar.set('error');
    (cmp as unknown as { reloadCart(): void }).reloadCart();
    expect(cmp.borradorSinCargar()).toBeNull();
  });

  it('[41.1] NEGATIVA: un renglón viejo con OTRA cantidad no cuenta como «sí quedó»: el rechazo se avisa', () => {
    const { cmp, p, avisos } = montar({
      ensureDraftForCustomer: { id: 'o1' },
      addLine: () => throwError(() => ({ status: 400, error: { message: 'Cantidad mínima 6 para este producto' } })),
      orderById: () => of({ id: 'o1', lines: [renglon('l1', 3)] }), // estaba en el servidor, no en la pantalla
    });
    cmp.setQtyTyped(p('a'), '4');
    expect(avisos.some((a) => a.summary === 'No se agregó el producto' && a.detail === 'Cantidad mínima 6 para este producto')).toBe(true);
  });
});
