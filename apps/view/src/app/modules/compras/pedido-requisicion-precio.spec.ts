import { vi } from 'vitest';

/**
 * `[PQ.195]` El precio por caja de los PDF de requisición va SIN impuestos, como dice su rótulo.
 *
 * Desde [PQ.164] la columna «Precio cj sin IVA» dividía el importe CON impuestos entre las cajas: el
 * comprador le leía al proveedor un precio más alto que el de Kepler. Estas pruebas capturan en la
 * pantalla de Pedido, dibujan el PDF REAL y leen lo que quedó escrito. Costos inventados.
 */
const tablas: { head?: unknown[][]; body: unknown[][] }[] = [];
const textos: string[] = [];

vi.mock('./compras-pdf-comun', async (original) => {
  const real = await original<typeof import('./compras-pdf-comun')>();
  return {
    ...real,
    loadLogo: async () => null,
    loadLibs: async () => {
      const { jsPDF, autoTable } = await real.loadLibs();
      // jsPDF arma `text` y `save` en cada INSTANCIA (no en el prototipo): se envuelven al construir.
      class Espia extends (jsPDF as unknown as new (...a: unknown[]) => Record<string, (...a: unknown[]) => unknown>) {
        constructor(...a: unknown[]) {
          super(...a);
          const text = this['text'].bind(this);
          this['text'] = (t: unknown, ...rest: unknown[]) => {
            textos.push(Array.isArray(t) ? t.join(' ') : String(t));
            return text(t, ...rest);
          };
          this['save'] = () => undefined;
        }
      }
      return {
        jsPDF: Espia as unknown as typeof jsPDF,
        autoTable: (doc: unknown, o: Record<string, unknown>) => { tablas.push(o as never); autoTable(doc as never, o); },
      };
    },
  };
});

import { TestBed } from '@angular/core/testing';
import { provideZonelessChangeDetection } from '@angular/core';
import { provideRouter } from '@angular/router';
import { EMPTY, of } from 'rxjs';

import { ComprasPedidoRealComponent } from './pages/compras-pedido-real.component';
import { ComprasService } from './compras.service';
import { CalendarioComprasService } from './calendario-compras.service';
import { AuthService } from '../../core/services/auth.service';
import { UsoService } from '../../core/services/uso.service';
import { agruparPorProveedor, LineaCompra, precioPorCaja } from './pedido-requisicion-global';
import { generarRequisicionGlobalPdf } from './pedido-requisicion-pdf';

class ResizeObserverStub {
  observe(): void { /* no-op */ }
  unobserve(): void { /* no-op */ }
  disconnect(): void { /* no-op */ }
}
(globalThis as { ResizeObserver?: unknown }).ResizeObserver ??= ResizeObserverStub;

type Celda = { cajas: number; cc: number; imp: number | null };

/** Monta Pedido con un producto, captura esas cajas por sucursal y lo marca para la requisición. */
function pedir(celdas: Record<string, Celda>) {
  try { localStorage.clear(); } catch { /* jsdom */ }
  const row = {
    product_id: 'P1', sku: '70001', nombre: 'PALETA DE PRUEBA', supplier_id: 's-1', supplier_name: 'PROVEEDOR DEMO',
    uxc: 50, caja_cost: 999, imp: null, signals: null,
    cells: Object.fromEntries(Object.entries(celdas).map(([c, v]) => [c, { vta: 30, exis: 2, ped: 0, cc: v.cc, imp: v.imp }])),
  };
  const warehouses = Object.keys(celdas).map((code, i) => ({ id: 'w-' + code, code, name: 'Almacén ' + code, is_purchase_hub: i === 0, display_order: i }));
  const api = {
    filters: () => of({ suppliers: [], brands: [], categories: [], warehouses }),
    workbook: () => of({ total: 1, page: 1, pageSize: 20, coverage_days: 30, territories: [], totals: { pedido: 0, venta: 0, exis: 0 }, rows: [row] }),
    purchaseSuggestion: () => of({ rows: [] }), transferSuggestion: () => of({ rows: [] }),
    overstock: () => of({ rows: [] }), deadStock: () => of({ rows: [], total_value: 0 }),
    inTransit: () => of(null), postmortem: () => EMPTY, sobrante: () => EMPTY,
    deudaPorProveedor: () => of({ al: '2026-12-15', acreedores: [] }),
    negociacion: () => EMPTY, worklist: () => EMPTY, worklistProveedores: () => of({ total: 0, rows: [] }),
  };
  TestBed.resetTestingModule();
  TestBed.configureTestingModule({
    imports: [ComprasPedidoRealComponent],
    providers: [
      provideZonelessChangeDetection(), provideRouter([]),
      { provide: ComprasService, useValue: api },
      { provide: CalendarioComprasService, useValue: { aviso: () => EMPTY } },
      { provide: AuthService, useValue: { user: () => ({ sub: 'u1', username: 'compras' }), token: () => null, has: () => true } },
      { provide: UsoService, useValue: { reportarIncidente: () => undefined } },
    ],
  });
  const f = TestBed.createComponent(ComprasPedidoRealComponent);
  f.detectChanges();
  const c = f.componentInstance;
  const r = c.wbRows()[0];
  (c as unknown as { buyQty: { set(m: Record<string, number>): void } }).buyQty
    .set(Object.fromEntries(Object.entries(celdas).map(([k, v]) => [`P1|${k}`, v.cajas])));
  c.selected.set(new Set(['P1']));
  return { c, r };
}

/** La fila del producto en «Pedido al proveedor», por título de columna. */
function filaDelPedido(): Record<string, string> {
  const t = tablas.find((x) => x.head?.[0]?.[0] === 'Código');
  if (!t) throw new Error('el PDF no dibujó la tabla del pedido');
  return Object.fromEntries((t.head?.[0] as string[]).map((h, i) => [h, String(t.body[0][i])]));
}
/** El valor que va en el recuadro con ese título (jsPDF escribe el título y enseguida el valor). */
const recuadro = (titulo: string): string | undefined => {
  const i = textos.indexOf(titulo.toUpperCase());
  return i < 0 ? undefined : textos[i + 1];
};
/** Las notas al pie, en un renglón: jsPDF las corta al ancho de la hoja. */
const notas = (): string => textos.join(' ').replace(/\s+/g, ' ');

beforeEach(() => { tablas.length = 0; textos.length = 0; });

describe('[PQ.195] PDF global: el precio por caja va sin impuestos', () => {
  it('37 cajas de $100 con 8 % de impuestos: precio $100.00, importe $3,996.00', async () => {
    const { c } = pedir({ '00': { cajas: 13, cc: 100, imp: 8 }, '01': { cajas: 24, cc: 100, imp: 8 } });
    await c.printReqGlobalPdf();
    const f = filaDelPedido();
    expect(f['Precio cj sin impuestos']).toBe('$100.00');   // $108.00 es el precio con impuestos
    expect(f['Importe c/imp']).toBe('$3,996.00');
  });

  it('con costo distinto por sucursal es el promedio según las cajas, y la nota lo dice', async () => {
    const { c } = pedir({ '00': { cajas: 30, cc: 100, imp: 16 }, '01': { cajas: 10, cc: 120, imp: 16 } });
    await c.printReqGlobalPdf();
    expect(filaDelPedido()['Precio cj sin impuestos']).toBe('$105.00');   // no $110.00, el promedio simple
    expect(notas()).toContain('promedio según las cajas de cada sucursal');
  });

  it('sin tasa en Kepler el precio es el mismo costo de caja', async () => {
    const { c } = pedir({ '00': { cajas: 4, cc: 100, imp: null } });
    await c.printReqGlobalPdf();
    const f = filaDelPedido();
    expect(f['Precio cj sin impuestos']).toBe('$100.00');
    expect(f['Importe c/imp']).toBe('$400.00');
  });

  it('ninguna nota dice que el precio sale del importe: el importe lleva impuestos', async () => {
    const { c } = pedir({ '00': { cajas: 4, cc: 100, imp: 8 } });
    await c.printReqGlobalPdf();
    expect(notas()).toContain('sin impuestos, en Kepler');
    expect(notas()).not.toContain('importe / cajas');
  });

  it('si a una línea le falta el costo, lo dice: no se inventa con el importe', async () => {
    const linea: LineaCompra = {
      supplierId: 's-1', supplierName: 'PROVEEDOR DEMO', productId: 'P1', sku: '70001', nombre: 'PALETA', uxc: 50, unidad: 'pz',
      branchCode: '01', branchName: 'A', entregaCode: '01', entregaName: 'A', cajas: 2, valor: 216,
    };
    await generarRequisicionGlobalPdf({
      emitido: new Date(2026, 11, 15), datosAl: null, elaboro: 'compras', coberturaDias: 30, alcance: '1 producto',
      hojas: agruparPorProveedor([linea]), avisos: [],
    });
    expect(filaDelPedido()['Precio cj sin impuestos']).toBe('falta costo');
  });

  it('una sucursal sin costo en Kepler (llega en 0) no baja el promedio ni sale en $0.00', async () => {
    const { c, r } = pedir({ '00': { cajas: 30, cc: 100, imp: 16 }, '01': { cajas: 10, cc: 0, imp: 16 } });
    await c.printReqGlobalPdf();
    expect(filaDelPedido()['Precio cj sin impuestos']).toBe('falta costo');
    await c.printReqPdf(r);
    expect(recuadro('Precio por caja sin impuestos')).toBe('Falta costo en Kepler');
  });
});

describe('[PQ.195] PDF por producto: el recuadro del precio dice su base', () => {
  it('«Precio por caja sin impuestos» trae el costo de caja, no el importe entre cajas', async () => {
    const { c, r } = pedir({ '00': { cajas: 13, cc: 100, imp: 8 }, '01': { cajas: 24, cc: 100, imp: 8 } });
    await c.printReqPdf(r);
    expect(recuadro('Precio por caja sin impuestos')).toBe('$100.00');
    expect(recuadro('Importe con impuestos')).toBe('$3,996.00');
  });

  it('con costos distintos es promedio y también lo dice', async () => {
    const { c, r } = pedir({ '00': { cajas: 30, cc: 100, imp: 16 }, '01': { cajas: 10, cc: 120, imp: 16 } });
    await c.printReqPdf(r);
    expect(recuadro('Precio por caja sin impuestos')).toBe('$105.00 promedio');
  });
});

describe('[PQ.195] precioPorCaja', () => {
  it('pesa cada costo por sus cajas e ignora los renglones sin cajas', () => {
    expect(precioPorCaja([{ cajas: 30, costoCaja: 100 }, { cajas: 10, costoCaja: 120 }, { cajas: 0, costoCaja: 900 }])).toBe(105);
  });
  it('sin cajas, o con un costo que falta, no hay precio', () => {
    expect(precioPorCaja([])).toBeNull();
    expect(precioPorCaja([{ cajas: 0, costoCaja: 100 }])).toBeNull();
    expect(precioPorCaja([{ cajas: 3, costoCaja: 100 }, { cajas: 1 }])).toBeNull();
    expect(precioPorCaja([{ cajas: 3, costoCaja: 100 }, { cajas: 1, costoCaja: 0 }])).toBeNull();
  });
});
