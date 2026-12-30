import { TestBed } from '@angular/core/testing';
import { provideZonelessChangeDetection } from '@angular/core';
import { provideRouter } from '@angular/router';
import { EMPTY, of, throwError } from 'rxjs';
import { vi } from 'vitest';
import { ConfirmationService } from 'primeng/api';
import type { BuyFromOption, BuyFromProduct } from '@megadulces/contracts';
import { ComprasPedidoRealComponent } from './compras-pedido-real.component';
import { ComprasService } from '../compras.service';
import { CalendarioComprasService } from '../calendario-compras.service';
import { AuthService } from '../../../core/services/auth.service';
import { UsoService } from '../../../core/services/uso.service';

/**
 * `[PQ.203]` «Se le compra a» en la mesa: a nombre de quién y con qué costo sale lo que se manda. Dos sucursales, tres
 * productos de la línea encendida y uno de otra. Los esperados salen de la entrada: 1,200 la caja de UNO, contra 1,000 de la mesa.
 */
class ResizeObserverStub { observe(): void { /* no-op */ } unobserve(): void { /* no-op */ } disconnect(): void { /* no-op */ } }
(globalThis as { ResizeObserver?: unknown }).ResizeObserver ??= ResizeObserverStub;

const ALMACENES = [{ id: 'w1', code: '01', name: 'Padre Hidalgo' }, { id: 'w4', code: '04', name: 'Yurécuaro' }];
const SUPPLIERS = [{ id: 'linea', name: 'LINEA', code: 'L', min_order_boxes: 500, min_order_amount: null }, { id: 'normal', name: 'NORMAL', code: 'N', min_order_boxes: null, min_order_amount: null }];
const fila = (id: string, linea = 'linea') => ({
  product_id: id, sku: id.toUpperCase(), nombre: `PRODUCTO ${id}`, supplier_id: linea, supplier_name: linea.toUpperCase(),
  uxc: 12, caja_cost: 1000, transito_cajas: '0', fill_rate: null, signals: null,
  cells: { '01': { vta: 30, exis: 0, ped: 2, cc: 1000 }, '04': { vta: 15, exis: 0, ped: 1, cc: 1000 } },
});
const [P1, P2, P3, NORMAL] = [fila('p1'), fila('p2'), fila('p3'), fila('n1', 'normal')];
const RECIBO = { branch: '01', folio: '0000010', date: '2026-12-19' };
const da = (id: string, name: string, cost: BuyFromOption['cost']): BuyFromOption => ({ supplier_id: id, code: name, name, last_receipt: RECIBO, cost });
const ok = (box_cost: number): BuyFromOption['cost'] => ({ status: 'ok', box_cost, base_cost: box_cost / 12, verified: true, receipt: RECIBO });
/** p1: UNO y DOS; p2: DOS, por revisar; p3: nadie. */
const OPCIONES: Record<string, BuyFromOption[]> = {
  p1: [da('uno', 'UNO', ok(1200)), da('dos', 'DOS', ok(1080))],
  p2: [da('dos', 'DOS', { status: 'review', issue: 'looks_taxed', receipt: RECIBO })], p3: [],
};
const oferta = (i: { product_id: string; warehouse_id: string }): BuyFromProduct => ({
  ...i, line: { supplier_id: 'linea', code: 'LINEA', name: 'LINEA' }, options: OPCIONES[i.product_id] ?? [],
  proposed: { code: OPCIONES[i.product_id]?.[0]?.code ?? null, reason: 'last_supplier', receipt: RECIBO },
});

function montar(o: { encendida?: boolean; rows?: unknown[]; extra?: Record<string, unknown> } = {}) {
  const buyFromOptions = vi.fn((items: { product_id: string; warehouse_id: string }[]) => of({
    enabled: true, products: items.map(oferta),
    suppliers: [{ line_supplier_id: 'linea', supplier_id: 'uno', name: 'UNO' }, { line_supplier_id: 'linea', supplier_id: 'dos', name: 'DOS' }],
  }));
  const crear = vi.fn(() => of({ batch_id: 'b', batch_folio: 'L-1', total: 1, compras: 1, traspasos: 0 }));
  const api = {
    filters: () => of({ suppliers: SUPPLIERS, brands: [], categories: [], warehouses: ALMACENES }),
    workbook: () => of({ total: 4, page: 1, pageSize: 20, coverage_days: 30, territories: [], totals: { pedido: 0, venta: 0, exis: 0 }, rows: o.rows ?? [P1, P2, P3, NORMAL] }),
    purchaseSuggestion: () => of({ rows: [] }), transferSuggestion: () => of({ rows: [] }), overstock: () => of({ rows: [] }),
    deadStock: () => of({ rows: [], total_value: 0 }), inTransit: () => of(null), postmortem: () => EMPTY, sobrante: () => EMPTY,
    deudaPorProveedor: () => of({ al: '2026-12-24', acreedores: [] }), createRequisitionBatch: crear,
    negociacion: () => EMPTY, worklist: () => EMPTY, worklistProveedores: () => of({ total: 0, rows: [] }),
    openSupplierLines: () => of({ available: true, lines: o.encendida === false ? [] : [{ supplier_id: 'linea', code: 'LINEA', name: 'LINEA', enabled_at: '2027-01-06', enabled_by: null }] }),
    buyFromOptions, ...o.extra,
  };
  TestBed.resetTestingModule();
  TestBed.configureTestingModule({
    imports: [ComprasPedidoRealComponent],
    providers: [
      provideZonelessChangeDetection(), provideRouter([]), { provide: ComprasService, useValue: api },
      { provide: CalendarioComprasService, useValue: { aviso: () => EMPTY } },
      { provide: AuthService, useValue: { user: () => ({ sub: 'u1' }), token: () => null, has: () => true } },
      { provide: UsoService, useValue: { reportarIncidente: () => undefined } },
    ],
  });
  const f = TestBed.createComponent(ComprasPedidoRealComponent);
  f.detectChanges();
  const c = f.componentInstance;
  const mete = (...rs: unknown[]) => { c.selected.set(new Set(rs.map((r) => (r as { product_id: string }).product_id))); f.detectChanges(); };
  const cajas = (r: unknown, code: string, n: number) => { const b = c.branchBuys(r as never).find((x) => x.code === code)!; c.setDispOf(r as never, b, n * c.bFactor(r as never, b)); };
  const compras = () => c.plan().filter((d) => d.source_type === 'supplier');
  return { f, c, mete, cajas, compras, buyFromOptions, crear };
}

describe('[PQ.203] «Se le compra a» en la mesa', () => {
  beforeEach(() => { localStorage.clear(); });
  afterEach(() => { vi.restoreAllMocks(); });

  it('escenario 1: con la línea apagada no pide nada y sale igual que siempre', () => {
    const { c, mete, cajas, compras, buyFromOptions, f } = montar({ encendida: false });
    mete(P1); cajas(P1, '01', 2); cajas(P1, '04', 1);
    c.buildReq();
    expect(buyFromOptions).not.toHaveBeenCalled();
    expect(compras().map((d) => [d.supplier_id, d.lines[0].unit_cost])).toEqual([['linea', 1000], ['linea', 1000]]);
    expect(compras().every((d) => d.lines.every((l) => !('supplier_cost_source' in l)))).toBe(true);
    c.toggleRow(P1 as never); f.detectChanges();
    expect((f.nativeElement as HTMLElement).querySelector('app-pedido-comprar-a')).toBeNull();
  });

  it('escenario 3: propone a quien entrega, con SU costo, y sólo pregunta por los productos de la línea', () => {
    const { c, mete, cajas, compras, buyFromOptions } = montar();
    mete(P1, NORMAL); for (const r of [P1, NORMAL]) { cajas(r, '01', 2); cajas(r, '04', 0); }
    expect(new Set(buyFromOptions.mock.calls.flatMap(([i]) => i.map((x) => x.product_id)))).toEqual(new Set(['p1']));
    c.buildReq();
    expect(compras().map((d) => [d.supplier_id, d.lines[0].supplier_id, d.lines[0].unit_cost, d.lines[0].supplier_cost_source])).toEqual([
      ['uno', 'uno', 1200, 'last_receipt'], ['normal', 'normal', 1000, undefined]]);
    expect(c.sumValor(P1 as never)).toBe(2400);
  });

  it('⛔ escenarios 5 y 8: sin costo o sin proveedor no se genera; abre la requisición con lo que falta primero', () => {
    const { c, mete, cajas, compras, f } = montar();
    mete(P1, P2, P3); for (const r of [P1, P2, P3]) { cajas(r, '01', 1); cajas(r, '04', 0); }
    c.buildReq(); f.detectChanges();
    expect(compras()).toEqual([]);
    expect(c.carritoAbierto()).toBe(true);
    const k = c.carrito();
    expect(k.pendientes).toBe(2);
    expect(k.valor).toBe(1200);                                    // lo que falta no se suma con un costo que no es
    expect(k.grupos.at(-1)!.nombre).toBe('UNO');
    expect(c.pedidoTipico(P3 as never)).toBeNull();                // sin elegir, no cuenta para la línea
    expect(k.proveedores).toBe(2);                                 // «falta elegir» no es un proveedor
    const totales = [...document.querySelectorAll('.pr-cart-gh .pr-cart-m')].map((e) => e.textContent?.trim());
    expect(totales).not.toContain('$0');                           // sin costo es «—», no cero
    expect(totales.filter((t) => t === '—')).toHaveLength(2);
    c.capturarCosto(P2 as never, 1050);
    c.elegirProveedor(P3 as never, 'normal'); c.capturarCosto(P3 as never, 900);
    c.buildReq();
    expect(compras().map((d) => [d.supplier_id, d.lines[0].unit_cost, d.lines[0].supplier_cost_source]).sort()).toEqual([
      ['dos', 1050, 'captured'], ['normal', 900, 'captured'], ['uno', 1200, 'last_receipt']]);
  });

  it('⛔ el costo capturado es de ese proveedor: al cambiar a otro se vuelve a pedir, y al regresar sigue ahí', () => {
    const { c, mete, cajas } = montar();
    mete(P2); cajas(P2, '01', 1); cajas(P2, '04', 0);
    c.capturarCosto(P2 as never, 1050);
    expect(c.resumenComprarA(P2 as never)).toMatchObject({ estado: 'ok', min: 1050 });
    c.elegirProveedor(P2 as never, 'normal');
    expect(c.resumenComprarA(P2 as never).estado).toBe('falta');
    expect(c.comprarA.capturado('p2')).toBeNull();
    c.elegirProveedor(P2 as never, 'dos');
    expect(c.resumenComprarA(P2 as never)).toMatchObject({ estado: 'ok', min: 1050 });
  });

  it('escenarios 15 a 17: orden completa a uno; cambiarla después de elegir por producto pregunta', () => {
    const { c, f, mete, cajas } = montar();
    mete(P1, P2); for (const r of [P1, P2]) cajas(r, '01', 1);
    const pregunta = vi.spyOn(f.debugElement.injector.get(ConfirmationService), 'confirm').mockImplementation(function (this: ConfirmationService) { return this; });
    c.elegirOrdenCompleta('linea', 'uno');
    expect(pregunta).not.toHaveBeenCalled();                       // sólo había propuestas
    expect(c.ordenesCompletas()[0].valor).toBe('uno');
    expect(c.resumenComprarA(P2 as never)).toMatchObject({ estado: 'falta', motivo: 'no ha entregado este producto en 12 meses' });
    c.elegirProveedor(P1 as never, 'dos');
    expect(c.ordenesCompletas()[0].valor).toBeNull();              // «Varios proveedores»
    c.elegirOrdenCompleta('linea', 'normal');
    expect(pregunta).toHaveBeenCalledTimes(1);
    expect(c.comprarA.proveedor('p1')?.id).toBe('dos');            // nada cambia hasta contestar
    pregunta.mock.calls[0][0].reject!();
    expect(c.ordenesCompletas()[0].valor).toBeNull();
    c.elegirOrdenCompleta('linea', 'normal'); pregunta.mock.calls[1][0].accept!();
    expect(['p1', 'p2'].map((p) => c.comprarA.proveedor(p)?.id)).toEqual(['normal', 'normal']);
  });

  it('el PDF va a nombre del elegido y sin el pedido típico, que es de la línea', () => {
    const { c, mete, cajas } = montar();
    mete(P1); cajas(P1, '01', 2); cajas(P1, '04', 0);
    const pdf = (c as unknown as { reqGlobalPdfData(): { hojas: { supplierName: string; tipico?: unknown; productos: { precio: number | null }[] }[] } }).reqGlobalPdfData();
    expect(pdf.hojas.map((h) => [h.supplierName, h.tipico, h.productos[0].precio])).toEqual([['UNO', undefined, 1200]]);
    expect(c.pedidoTipico(P1 as never)).toBeNull();
    c.elegirProveedor(P1 as never, 'linea');
    expect(c.pedidoTipico(P1 as never)).not.toBeNull();            // control: a la línea sí se compara
  });

  it('los dos PDF dicen de dónde salió el precio: entrada, capturado o la ficha', () => {
    const { c, mete, cajas } = montar();
    mete(P1, P2, NORMAL); for (const r of [P1, P2, NORMAL]) { cajas(r, '01', 1); cajas(r, '04', 0); }
    c.capturarCosto(P2 as never, 1050);
    type Prod = { productId: string; origenes?: string[] };
    const x = c as unknown as { reqGlobalPdfData(): { hojas: { productos: Prod[] }[] }; reqPdfData(r: unknown): { producto: { origenes?: string[] } } };
    expect(Object.fromEntries(x.reqGlobalPdfData().hojas.flatMap((h) => h.productos).map((q) => [q.productId, q.origenes]))).toEqual({
      p1: ['last_receipt'], p2: ['captured'], n1: ['ficha'] });
    expect([P1, P2, NORMAL].map((r) => x.reqPdfData(r).producto.origenes)).toEqual([['last_receipt'], ['captured'], ['ficha']]);
  });

  it('lo elegido vuelve con el borrador, y sale con lo generado', () => {
    const a = montar();
    a.mete(P1); a.cajas(P1, '01', 2); a.cajas(P1, '04', 0); a.c.elegirProveedor(P1 as never, 'dos');
    a.f.destroy();
    const b = montar();
    expect(b.c.comprarA.proveedor('p1')?.id).toBe('dos');
    b.c.buildReq(); b.c.confirmarPlan();
    expect(b.crear).toHaveBeenCalledTimes(1);
    expect(b.c.comprarA.loEligio('p1')).toBeNull();
  });

  it('⛔ si no se pudo leer lo dice y no genera; «Reintentar» lo vuelve a pedir', () => {
    let falla = true;
    const lee = vi.fn((items: { product_id: string; warehouse_id: string }[]) => (falla ? throwError(() => new Error('500')) : of({ enabled: true, products: items.map(oferta), suppliers: [] })));
    const { c, f, mete, cajas, compras } = montar({ extra: { buyFromOptions: lee } });
    mete(P1); cajas(P1, '01', 1); f.detectChanges();
    c.buildReq(); f.detectChanges();
    expect(compras()).toEqual([]);
    expect(document.body.textContent).toContain('No se pudo cargar a quién se le compra');
    expect(lee).toHaveBeenCalledTimes(1);                          // no se queda pidiendo solo
    falla = false; c.comprarA.reintentar(); f.detectChanges();
    expect(c.resumenComprarA(P1 as never).estado).toBe('ok');
  });

  it('un 400 al generar vuelve a leer los costos', () => {
    const { c, f, mete, cajas, buyFromOptions } = montar({ extra: { createRequisitionBatch: () => throwError(() => ({ status: 400, error: { message: 'P1: el costo cambió desde que abriste la pantalla' } })) } });
    mete(P1); cajas(P1, '01', 1);
    const antes = buyFromOptions.mock.calls.length;
    c.buildReq(); c.confirmarPlan(); f.detectChanges();
    expect(buyFromOptions.mock.calls.length).toBe(antes + 1);
  });

  it('en pantalla: el selector, el costo con su base y de qué entrada sale', () => {
    const { c, f } = montar();
    c.toggleRow(P1 as never); f.detectChanges();
    const t = (f.nativeElement as HTMLElement).querySelector('app-pedido-comprar-a')?.textContent?.replace(/\s+/g, ' ') ?? '';
    expect(t).toContain('Se le compra a');
    expect(t).toContain('$1,200.00 por caja sin impuestos · entrada del 19/12/26 en Padre Hidalgo');
    expect((f.nativeElement as HTMLElement).textContent).toContain('se le compra a UNO');
  });

  it('capturar un costo no mueve el producto, y lo completo queda en su renglón con «cambiar»', () => {
    const q = [fila('q1'), fila('q2'), fila('q3')];                  // sin opciones propias: hay que elegirles
    const { c, f, mete, cajas } = montar({ rows: [P1, ...q] });
    mete(P1, ...q); for (const r of [P1, ...q]) { cajas(r, '01', 1); cajas(r, '04', 0); }
    for (const r of q) c.elegirProveedor(r as never, 'normal');
    const orden = () => c.carrito().grupos.flatMap((g) => g.items.map((i) => i.r.product_id));
    expect(orden()).toEqual(['q1', 'q2', 'q3', 'p1']);
    c.capturarCosto(q[0] as never, 9000);
    expect(orden()).toEqual(['q1', 'q2', 'q3', 'p1']);
    expect(c.carrito().porCompletar).toBe(2);
    c.abrirCarrito(); f.detectChanges();
    const li = () => [...document.querySelectorAll('.pr-cart-i')];
    expect(li().map((x) => !!x.querySelector('app-pedido-comprar-a'))).toEqual([true, true, true, false]);
    expect(li()[3].textContent).toMatch(/\$1,200\.00 por \S+ sin impuestos/);
    c.cambiarProveedor(P1 as never); f.detectChanges();
    expect(li()[3].querySelector('app-pedido-comprar-a')).not.toBeNull();
    c.elegirProveedor(P1 as never, 'dos', true); f.detectChanges();
    expect(document.querySelector('.pr-cart-i [id="cax-p1"]')?.textContent).toContain('cambiar');
  });

  it('el botón dice cuántos faltan y sólo ofrece generar cuando no falta ninguno', () => {
    const { c, f, mete, cajas } = montar();
    mete(P1, P2); for (const r of [P1, P2]) { cajas(r, '01', 1); cajas(r, '04', 0); }
    c.abrirCarrito(); f.detectChanges();
    const pie = () => document.querySelector('.pr-cart-foot')?.textContent ?? '';
    expect(pie()).toContain('Completar productos (1)');
    expect(pie()).not.toContain('Generar');
    c.capturarCosto(P2 as never, 1050); f.detectChanges();
    expect(pie()).toContain('Generar requisición (2)');
  });

  it('mientras se leen los proveedores no dice que falte completarlos', () => {
    const { c, mete, cajas } = montar({ extra: { buyFromOptions: () => EMPTY } });
    mete(P1); cajas(P1, '01', 1);
    expect(c.carrito()).toMatchObject({ pendientes: 1, porCompletar: 0 });
  });

  it('el costo recordado sale escrito, no cuenta hasta confirmarlo, y tras generar se vuelve a leer', async () => {
    const REC = { supplier_id: 'dos', box_cost: 1050, date: '2026-12-20', by: 'ANA' };
    const lee = vi.fn((items: { product_id: string; warehouse_id: string }[]) => of({ enabled: true, suppliers: [],
      products: items.map((x) => ({ ...oferta(x), captured: x.product_id === 'p2' ? [REC] : [] })) }));
    const { c, f, mete, cajas, compras, crear } = montar({ extra: { buyFromOptions: lee } });
    mete(P2); cajas(P2, '01', 1); cajas(P2, '04', 0);
    c.abrirCarrito(); f.detectChanges();
    const li = () => document.querySelector('.pr-cart-i')!;
    expect(li().textContent).toMatch(/Confirma si sigue igual: \$1,050\.00, capturado el 20\/12\/26 por ANA/);
    expect(c.carrito().porCompletar).toBe(1);
    c.buildReq();
    expect(compras()).toEqual([]);                                 // no pasa solo
    await f.whenStable();                                          // el campo ya trae el costo propuesto
    [...li().querySelectorAll('button')].find((b) => b.textContent?.includes('Confirmar costo'))!.click(); f.detectChanges();
    expect(c.carrito().porCompletar).toBe(0);
    c.buildReq();
    expect(compras().map((d) => [d.lines[0].unit_cost, d.lines[0].supplier_cost_source])).toEqual([[1050, 'captured']]);
    const antes = lee.mock.calls.length;
    c.confirmarPlan(); f.detectChanges();
    expect(crear).toHaveBeenCalledTimes(1);
    mete(P2);
    expect(lee.mock.calls.length).toBeGreaterThan(antes);
  });
});
