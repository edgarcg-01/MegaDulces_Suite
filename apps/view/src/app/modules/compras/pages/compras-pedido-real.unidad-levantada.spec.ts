import { TestBed } from '@angular/core/testing';
import { provideZonelessChangeDetection } from '@angular/core';
import { provideRouter } from '@angular/router';
import { EMPTY, of } from 'rxjs';
import { vi } from 'vitest';

import { ComprasPedidoRealComponent } from './compras-pedido-real.component';
import { ComprasService } from '../compras.service';
import { CalendarioComprasService } from '../calendario-compras.service';
import { AuthService } from '../../../core/services/auth.service';
import { UsoService } from '../../../core/services/uso.service';

/**
 * `[PQ.197]` **Lo que la mesa manda al armar un traspaso dice en qué se levantó.**
 *
 * El caso (2026-12-16): se pidieron cajas y a Morelia Abastos le llegó un pedido de paquetes. La unidad vivía en el
 * botón y se perdía al armar. DT31 «en la unidad levantada es en la que se escribe»; DT32 «no puede escribir
 * fracciones, sólo en la medida kg». Los esperados salen de esas dos frases.
 */
class ResizeObserverStub { observe(): void { /* no-op */ } unobserve(): void { /* no-op */ } disconnect(): void { /* no-op */ } }
(globalThis as { ResizeObserver?: unknown }).ResizeObserver ??= ResizeObserverStub;

const FILA = {
  product_id: 'p-tr', sku: '70056', nombre: 'MAZAPAN /16', supplier_id: 's-1', supplier_name: 'LA ROSA',
  uxc: 16, unidad_base: 'PAQ', unidad_u2: 'DSP', unidad_u3: 'CJA', unidad_f2: 4, unidad_f3: 16, packs_per_box: 4, pack_size: 4,
  caja_cost: 100, transito_cajas: '0', fill_rate: null, signals: null,
  cells: { '01': { vta: 100, exis: 80, ped: 0, cc: 100 }, '04': { vta: 30, exis: 1, ped: 2, cc: 100 }, '03': { vta: 20, exis: 19, ped: 0, cc: 100 } },
};
const tras = (to: string, from: string, cajas: number, uxc = 16) => ({
  product_id: 'p-tr', sku: '70056', nombre: 'x', to_code: to, from_code: from, to_warehouse_id: `w-${to}`, from_warehouse_id: `w-${from}`,
  uxc, unit_cost: 100, transfer_cajas: cajas, deficit_cajas: cajas,
});
const ALMACENES = ['01', '03', '04'].map((code) => ({ id: `w-${code}`, code, name: code }));

function montar(rows: unknown[]) {
  try { localStorage.clear(); } catch { /* jsdom */ }
  const creado = vi.fn(() => EMPTY);
  const api = {
    filters: () => of({ suppliers: [], brands: [], categories: [], warehouses: ALMACENES }),
    workbook: () => of({ total: 1, page: 1, pageSize: 20, coverage_days: 30, territories: [], totals: { pedido: 0, venta: 0, exis: 0 }, rows: [FILA] }),
    purchaseSuggestion: () => of({ rows: [] }), transferSuggestion: () => of({ rows, total_valor: 0 }), overstock: () => of({ rows: [] }),
    deadStock: () => of({ rows: [], total_value: 0 }), inTransit: () => of(null), postmortem: () => EMPTY, sobrante: () => EMPTY,
    deudaPorProveedor: () => of({ al: '2026-12-17', acreedores: [] }), createRequisitionBatch: creado,
    negociacion: () => EMPTY, worklist: () => of({ total: 0, vencidos: 0, hoy: 0, prox7: 0, page: 1, pageSize: 500, rows: [] }),
    worklistProveedores: () => of({ total: 0, rows: [] }),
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
  const fila = FILA as never;
  return {
    f, c, fila, creado,
    suc: (code: string) => c.branchBuys(fila).find((b) => b.code === code)!,
    /** Arma y devuelve los renglones de traspaso tal como se van a mandar. */
    traspasos: () => { c.buildReq(undefined, 'p-tr'); return c.plan().filter((d) => d.source_type === 'branch'); },
  };
}
const en = (l: { order_qty?: number; order_uom?: string; order_uom_factor?: number; final_qty: number }) => [l.order_qty, l.order_uom, l.order_uom_factor, l.final_qty];

describe('[PQ.197] el traspaso sugerido', () => {
  it('⭐ nadie lo tocó: sale en cajas', () => {
    const m = montar([tras('04', '01', 3)]);
    expect(en(m.traspasos()[0].lines[0])).toEqual([3, 'CJA', 16, 3]);
  });
  it('lo tecleado en cajas sale en cajas; en paquetes, en paquetes aunque complete la caja', () => {
    const m = montar([tras('04', '01', 3)]);
    const u = m.c.trasDe(m.fila, '04')!;
    m.c.setTrasDispOf(m.fila, m.suc('04'), u, 5);
    expect(en(m.traspasos()[0].lines[0])).toEqual([5, 'CJA', 16, 5]);
    m.c.setUnitBranch(m.fila, m.suc('04'), 1);
    m.c.setTrasDispOf(m.fila, m.suc('04'), u, 16);
    expect(en(m.traspasos()[0].lines[0])).toEqual([16, 'PAQ', 1, 1]);
  });
  it('cambiar la unidad después de teclear: sale lo que se ve', () => {
    const m = montar([tras('04', '01', 3)]);
    const u = m.c.trasDe(m.fila, '04')!;
    m.c.setUnitBranch(m.fila, m.suc('04'), 1);
    m.c.setTrasDispOf(m.fila, m.suc('04'), u, 32);
    m.c.setUnitBranch(m.fila, m.suc('04'), 16);
    expect(m.c.trasDispOf(m.fila, m.suc('04'), u)).toBe(2);
    expect(en(m.traspasos()[0].lines[0])).toEqual([2, 'CJA', 16, 2]);
    m.c.setUnidadModo(m.fila, 4);                                    // «Capturar en» para todo el producto
    expect(m.c.trasDispOf(m.fila, m.suc('04'), u)).toBe(8);
    expect(en(m.traspasos()[0].lines[0])).toEqual([8, 'DSP', 4, 2]);
  });
  it('la otra tabla («Traspasar en»): manda el último control que se usó', () => {
    const m = montar([tras('04', '01', 3)]);
    const u = m.c.trasDe(m.fila, '04')!;
    m.c.setUnit('p-tr', 'paquete');
    expect(m.c.dispQty(u)).toBe(12);
    expect(en(m.traspasos()[0].lines[0])).toEqual([12, 'DSP', 4, 3]);
    m.c.setDispQty(u, 10);
    expect(en(m.traspasos()[0].lines[0])).toEqual([10, 'DSP', 4, 2.5]);
    m.c.setTrasDispOf(m.fila, m.suc('04'), u, 4);                    // de vuelta en el renglón, en cajas
    expect(en(m.traspasos()[0].lines[0])).toEqual([4, 'CJA', 16, 4]);
  });
  it('⭐ la caja de la sucursal no es la de la pantalla: 16 paquetes son DOS cajas suyas de 8, no una', () => {
    const m = montar([tras('04', '01', 3, 8)]);
    const u = m.c.trasDe(m.fila, '04')!;
    expect(en(m.traspasos()[0].lines[0])).toEqual([3, 'CJA', 8, 3]);
    m.c.setUnitBranch(m.fila, m.suc('04'), 1);
    expect(m.c.trasDispOf(m.fila, m.suc('04'), u)).toBe(24);         // 3 cajas de 8
    m.c.setTrasDispOf(m.fila, m.suc('04'), u, 16);
    expect(en(m.traspasos()[0].lines[0])).toEqual([16, 'PAQ', 1, 2]);
  });
  it('la nota de la requisición nombra lo que no va en cajas, y calla si todo va en cajas', () => {
    const m = montar([tras('04', '01', 3)]);
    expect(m.traspasos()[0].notes).not.toContain('unidad de pedido');
    m.c.setUnit('p-tr', 'pieza');
    expect(m.traspasos()[0].notes).toContain('unidad de pedido: 70056 = 48 paq');
  });
});

describe('[PQ.197] la bajada de una compra consolidada', () => {
  it('sale en la unidad del renglón de «Pedir»; la compra no dice ninguna', () => {
    const m = montar([]);
    vi.spyOn(m.c, 'deliverOf').mockReturnValue('01');
    m.c.setUnitBranch(m.fila, m.suc('04'), 1);
    m.c.setDispOf(m.fila, m.suc('04'), 24);
    const [bajada] = m.traspasos();
    expect(en(bajada.lines[0])).toEqual([24, 'PAQ', 1, 1.5]);
    const compra = m.c.plan().find((d) => d.source_type === 'supplier')!;
    expect(en(compra.lines[0])).toEqual([undefined, undefined, undefined, 1.5]);
    expect(m.c.planBloqueos()).toEqual([]);
  });
});

describe('[PQ.197] antes de generar', () => {
  it('⛔ media caja se frena y dice cuál y cuánto (DT32); en paquetes, la misma cantidad pasa', () => {
    const m = montar([tras('04', '01', 3)]);
    const u = m.c.trasDe(m.fila, '04')!;
    m.c.setTrasDispOf(m.fila, m.suc('04'), u, 1.5);
    m.traspasos();
    expect(m.c.planBloqueos()).toHaveLength(1);
    expect(m.c.planBloqueos()[0]).toContain('70056: 1.5 cj');
    expect(m.c.planBloqueos()[0]).toContain('unidad más chica');
    m.c.setUnitBranch(m.fila, m.suc('04'), 1);
    const [doc] = m.traspasos();
    expect(m.c.planBloqueos()).toEqual([]);
    expect(en(doc.lines[0])).toEqual([24, 'PAQ', 1, 1.5]);
  });
  it('el diálogo dice en qué van a salir', () => {
    const m = montar([tras('04', '01', 3), tras('03', '01', 2)]);
    m.c.setUnitBranch(m.fila, m.suc('03'), 1);
    m.traspasos();
    expect(m.c.planResumen().unidades).toBe('1 en cj · 1 en paq');
  });
});
