// Sin `import ... from 'vitest'`: la config usa `globals: true` y el import hace que el archivo no cargue.
import { TestBed } from '@angular/core/testing';
import { provideZonelessChangeDetection } from '@angular/core';
import { provideRouter } from '@angular/router';
import { EMPTY, of } from 'rxjs';

import { ComprasPedidoRealComponent } from './pages/compras-pedido-real.component';
import { ComprasService } from './compras.service';
import { CalendarioComprasService } from './calendario-compras.service';
import { AuthService } from '../../core/services/auth.service';
import { UsoService } from '../../core/services/uso.service';

/**
 * `[PQ.194]` «Entrega: todo en <CEDIS regional>». Antes sólo se podía mandar todo al CEDIS principal; consolidar
 * en Padre Hidalgo, Canindo o Morelia Abastos era sucursal por sucursal.
 *
 * Las plazas son las de `commercial.warehouses` medidas en prod el 2026-12-14 (FASE_PQ, anexo del
 * Calendario): Corporativo 00 · La Piedad 01–04 · Zamora 05–06 · Morelia 07–08, con base 00, 01, 06 y 08.
 */
class ResizeObserverStub {
  observe(): void { /* no-op */ }
  unobserve(): void { /* no-op */ }
  disconnect(): void { /* no-op */ }
}
(globalThis as { ResizeObserver?: unknown }).ResizeObserver ??= ResizeObserverStub;

const alm = (code: string, purchase_zone: string, is_purchase_hub: boolean, display_order: number) =>
  ({ id: 'w-' + code, code, name: 'Almacén ' + code, purchase_zone, is_purchase_hub, display_order });
const WAREHOUSES = [
  alm('00', 'Corporativo', true, 1),
  alm('01', 'La Piedad', true, 2), alm('02', 'La Piedad', false, 3), alm('03', 'La Piedad', false, 4), alm('04', 'La Piedad', false, 5),
  alm('05', 'Zamora', false, 6), alm('06', 'Zamora', true, 7),
  alm('07', 'Morelia', false, 8), alm('08', 'Morelia', true, 9),
];
const TODAS = WAREHOUSES.map((w) => w.code);

/** Un producto que se vende en las sucursales dadas, con 5 cajas sugeridas en cada una. `celda` cambia lo que haga falta. */
const producto = (id: string, codes: string[], celda: Record<string, unknown> = {}) => ({
  product_id: id, sku: id, nombre: id, supplier_id: 's-1', supplier_name: 'DEMO', uxc: 10, caja_cost: 100, signals: null,
  cells: Object.fromEntries(codes.map((c) => [c, { vta: 30, exis: 2, ped: 5, cc: 100, imp: 8, ...celda }])),
});

/** Monta la pantalla con esas filas; `capturar` = los productos que ya llevan 5 cajas por sucursal (todos, si no se dice). */
function montarPantalla(rows: ReturnType<typeof producto>[], warehouses: unknown[] = WAREHOUSES, capturar = rows) {
  try { localStorage.clear(); } catch { /* jsdom */ }
  const api = {
    filters: () => of({ suppliers: [], brands: [], categories: [], warehouses }),
    workbook: () => of({
      total: rows.length, page: 1, pageSize: 20, coverage_days: 30, territories: [],
      totals: { pedido: 0, venta: 0, exis: 0 }, rows,
    }),
    purchaseSuggestion: () => of({ rows: [] }), transferSuggestion: () => of({ rows: [] }),
    overstock: () => of({ rows: [] }), deadStock: () => of({ rows: [], total_value: 0 }),
    inTransit: () => of(null), postmortem: () => EMPTY, sobrante: () => EMPTY,
    deudaPorProveedor: () => of({ al: '2026-12-14', acreedores: [] }),
    createRequisitionBatch: () => of({ batch_id: 'b-1', batch_folio: 'RQ-LOTE-TEST', total: 9, compras: 1, traspasos: 8 }),
    negociacion: () => EMPTY, worklist: () => EMPTY, worklistProveedores: () => of({ total: 0, rows: [] }),
  };
  TestBed.resetTestingModule();
  TestBed.configureTestingModule({
    imports: [ComprasPedidoRealComponent],
    providers: [
      provideZonelessChangeDetection(), provideRouter([]),
      { provide: ComprasService, useValue: api },
      { provide: CalendarioComprasService, useValue: { aviso: () => EMPTY } },
      { provide: AuthService, useValue: { user: () => ({ sub: 'u1' }), token: () => null, has: () => true } },
      { provide: UsoService, useValue: { reportarIncidente: () => undefined } },
    ],
  });
  const f = TestBed.createComponent(ComprasPedidoRealComponent);
  f.detectChanges();
  const c = f.componentInstance;
  // Capturar una cantidad mete el producto a la requisición en armado.
  for (const r of capturar) for (const b of c.branchBuys(r as never)) c.setDispOf(r as never, b, 5);
  return f;
}
const montar = (...a: Parameters<typeof montarPantalla>) => montarPantalla(...a).componentInstance;
const sucursal = (c: ComprasPedidoRealComponent, r: unknown, code: string) => c.branchBuys(r as never).find((b) => b.code === code)!;
/** A dónde entrega el proveedor lo de cada sucursal (`null` = directo). */
const destinos = (c: ComprasPedidoRealComponent, r: unknown) =>
  Object.fromEntries(c.branchBuys(r as never).map((b) => [b.code, c.deliverOf(r as never, b)]));

describe('[PQ.194] «Entrega» ofrece consolidar todo en cada CEDIS', () => {
  it('las opciones: directo, por zona y un «todo en…» por CEDIS, el principal primero y sin repetirse', () => {
    const c = montar([producto('p', TODAS)]);
    expect(c.entregaGlobalOpts().map((o) => o.value)).toEqual(['directo', 'zona', 'cedis', 'hub:01', 'hub:06', 'hub:08']);
    const rotulos = c.entregaGlobalOpts().map((o) => o.label);
    expect(new Set(rotulos).size).toBe(rotulos.length);
    expect(rotulos).toContain('todo en Morelia Abastos');
  });

  it('«todo en Morelia Abastos» manda las 9 sucursales ahí, y Morelia Abastos se queda directa', () => {
    const p = producto('p', TODAS);
    const c = montar([p]);
    c.aplicarEntregaGlobal('hub:08');
    expect(destinos(c, p)).toEqual({ '00': '08', '01': '08', '02': '08', '03': '08', '04': '08', '05': '08', '06': '08', '07': '08', '08': null });
    expect(c.entregaModo(p as never)).toBe('hub:08');
    expect(c.entregas(p as never).map((e) => [e.code, e.cajas])).toEqual([['08', 45]]);
    expect(c.traspasosGenerados(p as never)).toBe(8);
  });

  it('cambiar de un CEDIS a otro no deja nada en el anterior', () => {
    const p = producto('p', TODAS);
    const c = montar([p]);
    for (const v of ['hub:08', 'hub:01', 'cedis', 'zona', 'directo'] as const) {
      c.aplicarEntregaGlobal(v);
      expect(c.entregaModo(p as never)).toBe(v);
      expect(c.difieren()).toBe(0);
    }
    expect(Object.values(destinos(c, p)).every((d) => d === null)).toBe(true);
  });

  it('NEGATIVA: sin almacenes marcados como CEDIS no se ofrece consolidar', () => {
    const c = montar([producto('p', TODAS)], WAREHOUSES.map((w) => ({ ...w, is_purchase_hub: false })));
    expect(c.entregaGlobalOpts().map((o) => o.value)).toEqual(['directo']);
  });
});

describe('[PQ.194] «N con entrega propia» sólo cuenta lo que de verdad se salió', () => {
  it('un producto de una sola zona cumple igual «cada zona en su CEDIS» y «todo en su CEDIS»', () => {
    const zamora = producto('zamora', ['05', '06']);
    const c = montar([zamora]);
    c.aplicarEntregaGlobal('zona');
    expect(c.difieren()).toBe(0);
    c.setEntregaModo(zamora as never, 'hub:06');       // el producto, por su lado: es la misma entrega
    expect(c.difieren()).toBe(0);
  });

  it('un producto que sólo se vende EN el CEDIS elegido no difiere: ahí mismo se le entrega', () => {
    const c = montar([producto('p', TODAS), producto('solo08', ['08'])]);
    c.aplicarEntregaGlobal('hub:08');
    expect(c.difieren()).toBe(0);
  });

  it('NEGATIVA: si una sucursal se aparta, sí cuenta', () => {
    const p = producto('p', TODAS);
    const c = montar([p, producto('q', TODAS)]);
    c.aplicarEntregaGlobal('hub:08');
    c.setDirect(p as never, sucursal(c, p, '03'));
    expect(c.difieren()).toBe(1);
    expect(c.entregaModo(p as never)).toBe('mixto');
  });

  it('lo escrito en una sucursal de unidad sin verificar SÍ cuenta: se va a pedir', () => {
    const p = producto('p', TODAS), raro = producto('raro', ['03', '07'], { rung: 'sin verificar' });
    const c = montar([p, raro], WAREHOUSES, [p]);
    c.aplicarEntregaGlobal('hub:08');
    expect(c.difieren()).toBe(0);                      // sin cantidad no se pide: no hay excepción
    c.setDispOf(raro as never, sucursal(c, raro, '03'), 10);   // agregado después del global: sale directo
    expect(c.entregaModo(raro as never)).toBe('directo');
    expect(c.difieren()).toBe(1);
    c.aplicarEntregaGlobal('directo'); c.aplicarEntregaGlobal('hub:08');
    expect(c.entregaModo(raro as never)).toBe('hub:08');       // antes decía «directo» y se consolidaba
    expect(c.difieren()).toBe(0);
  });

  it('una sucursal agregada a mano no cuenta mientras está en cero, y cuenta en cuanto se le escribe', () => {
    const p = producto('p', ['01', '03']);
    const c = montar([p]);
    c.aplicarEntregaGlobal('hub:08');
    c.addBranch(p as never, '05');
    expect(c.difieren()).toBe(0);
    c.setDispOf(p as never, sucursal(c, p, '05'), 2);
    expect(c.difieren()).toBe(1);
  });
});

describe('[PQ.194] el selector del producto', () => {
  it('cada modo que puede decir está en su lista: nunca queda en blanco', () => {
    for (const codes of [TODAS, ['05', '06'], ['08'], ['00']]) {
      const p = producto('p', codes);
      const c = montar([p]);
      expect(c.entregaOpts(p as never).map((o) => o.value)).toEqual(['directo', 'zona', 'cedis', 'hub:01', 'hub:06', 'hub:08', 'mixto']);
      for (const o of c.entregaOpts(p as never)) {
        c.setEntregaModo(p as never, o.value);
        expect(c.entregaOpts(p as never).map((x) => x.value)).toContain(c.entregaModo(p as never));
      }
    }
  });

  it('una zona sin CEDIS: «cada zona en su CEDIS» la deja directa, no se ofrece en el producto ni cuenta como apartada', () => {
    const sinHub = WAREHOUSES.map((w) => (w.code === '06' ? { ...w, is_purchase_hub: false } : w));
    const p = producto('p', TODAS), zamora = producto('zamora', ['05', '06']);
    const c = montar([p, zamora], sinHub);
    c.aplicarEntregaGlobal('zona');
    expect(c.difieren()).toBe(0);
    expect(c.entregaOpts(zamora as never).map((o) => o.value)).not.toContain('zona');
    expect(c.entregaModo(zamora as never)).toBe('directo');
  });

  it('se queda en lo que se eligió, aunque otro modo dé la misma entrega', () => {
    const p = producto('p', ['05', '06']);
    const c = montar([p]);
    for (const v of ['zona', 'hub:06', 'zona'] as const) { c.setEntregaModo(p as never, v); expect(c.entregaModo(p as never)).toBe(v); }
    c.setDirect(p as never, sucursal(c, p, '05'));     // NEGATIVA: dejó de ser cierto, deja de decirlo
    expect(c.entregaModo(p as never)).toBe('directo');
  });
});

describe('[PQ.194] lo que sale en la requisición', () => {
  it('«todo en Morelia Abastos»: una compra que entrega ahí y un traspaso a cada una de las otras ocho', () => {
    const c = montar([producto('p', TODAS)]);
    c.aplicarEntregaGlobal('hub:08');
    c.buildReq();
    const compras = c.plan().filter((d) => d.source_type === 'supplier'), bajadas = c.plan().filter((d) => d.source_type === 'branch');
    expect(compras.map((d) => [d.warehouse_id, d.lines.length, d.lines.reduce((s, l) => s + l.final_qty, 0)])).toEqual([['w-08', 9, 45]]);
    expect(bajadas.map((d) => d.source_warehouse_id)).toEqual(Array(8).fill('w-08'));
    expect(bajadas.map((d) => d.warehouse_id).sort()).toEqual(TODAS.filter((x) => x !== '08').map((x) => 'w-' + x));
  });

  it('al generarla, la entrega elegida se va con ella: el siguiente pedido empieza sin elegir', () => {
    const c = montar([producto('p', TODAS)]);
    c.aplicarEntregaGlobal('hub:08'); c.aplicarUnidadGlobal('mayor');
    c.buildReq(); c.confirmarPlan();
    expect([c.entregaGlobal(), c.unidadGlobal()]).toEqual([null, null]);
  });

  it('y al descartar el pedido, también', () => {
    const c = montar([producto('p', TODAS)]);
    c.aplicarEntregaGlobal('hub:08');
    c.descartarBorrador();
    expect(c.entregaGlobal()).toBeNull();
  });
});

describe('[PQ.194] «Se entrega en» dice lo mismo que el total del producto', () => {
  it('la suma de los puntos de entrega es lo que se va a pagar, con impuestos', () => {
    const p = producto('p', TODAS);
    const c = montar([p]);
    for (const v of ['hub:08', 'zona'] as const) {
      c.aplicarEntregaGlobal(v);
      const suma = c.entregas(p as never).reduce((s, e) => s + e.valor, 0);
      expect(suma).toBeCloseTo(4860, 2);               // 45 cajas × $100 + 8 % de IEPS
      expect(suma).toBeCloseTo(c.sumValorCI(p as never), 2);
    }
  });
  it('⛔ si Kepler no tiene la tasa, el importe va sin impuestos y se dice; con tasa, no', () => {
    const pie = (celda: Record<string, unknown>) => {
      const p = producto('p', TODAS, celda);
      const f = montarPantalla([p]);
      f.componentInstance.aplicarEntregaGlobal('hub:08');
      f.componentInstance.toggleRow(p as never);
      f.detectChanges();
      return ((f.nativeElement as HTMLElement).querySelector('.pr-entregas')?.textContent ?? '').replace(/\s+/g, ' ');
    };
    expect(pie({})).toContain('$4,860');
    expect(pie({})).not.toContain('sin impuestos');
    expect(pie({ imp: null })).toContain('$4,500');
    expect(pie({ imp: null })).toContain('una parte va sin impuestos: no tiene tasa en Kepler');
  });
});
