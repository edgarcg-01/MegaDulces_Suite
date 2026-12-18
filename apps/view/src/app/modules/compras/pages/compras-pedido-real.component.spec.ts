import { readFileSync } from 'fs';
import { tramoDe } from '@megadulces/contracts/testing/recorte-de-fuente';
import { join } from 'path';
import { TestBed } from '@angular/core/testing';
import { provideZonelessChangeDetection } from '@angular/core';
import { provideRouter } from '@angular/router';
import { EMPTY, of, throwError } from 'rxjs';
import { vi } from 'vitest';
import { ConfirmationService } from 'primeng/api';
import type { Freshness } from '@megadulces/contracts';

import { ComprasPedidoRealComponent } from './compras-pedido-real.component';
import { ComprasService } from '../compras.service';
import { CalendarioComprasService } from '../calendario-compras.service';
import { AuthService } from '../../../core/services/auth.service';
import { UsoService } from '../../../core/services/uso.service';
import { CONTEXT_HELP } from '../../../shared/context-help/context-help.dictionary';

/**
 * `[RA-PERF.6]` / `[RA-PERF.8]` — el primer candado de ESTA pantalla.
 *
 * Medido el 2026-10-07: `/compras/pedido` tenía **cero** pruebas sobre el componente. Las cuatro
 * specs del módulo (`pedido-redondeo`, `pedido-unidades`, `pedido-requisicion-*`) cubren los
 * ayudantes que se habían EXTRAÍDO; las 3,652 líneas que quedaron —la orquestación de carga, el
 * grafo de signals, el guard de recursión y la píldora— no tenían ninguna. Por eso un guard que no
 * podía disparar sobrevivió 69 días en prod y una píldora muda pasó varias revisiones.
 *
 * Montar la pantalla también compila su template, que es la otra mitad de lo que no se verificaba.
 */

/** jsdom no implementa ResizeObserver y PrimeNG lo usa al montar. */
class ResizeObserverStub {
  observe(): void { /* no-op */ }
  unobserve(): void { /* no-op */ }
  disconnect(): void { /* no-op */ }
}
(globalThis as { ResizeObserver?: unknown }).ResizeObserver ??= ResizeObserverStub;

const FILTROS = { suppliers: [], brands: [], categories: [], warehouses: [] };

const VACIO = {
  total: 0, page: 1, pageSize: 20, coverage_days: 30,
  territories: [], totals: { pedido: 0, venta: 0, exis: 0 }, rows: [],
};

/**
 * `[RA.TR]` Lo que devuelve el diálogo de "En camino". Es mutable a propósito: los casos que
 * importan son justo los que cambian la FORMA de la respuesta (un backend sin desplegar que no
 * manda `aviso_transito`), no sus números.
 */
let EN_CAMINO: Record<string, unknown> | null = null;

/**
 * `[RA.CAP]` Lo que devuelve la deuda por acreedor. `'error'` simula el 403 de un comprador sin
 * permiso de Finanzas — el caso que NO puede terminar diciendo «no le debemos nada».
 */
let DEUDA: Record<string, unknown> | 'error' = { al: '2026-10-09', acreedores: [] };
/** `[PQ.3.24]` El aviso del Calendario que contesta el servidor; `'error'` = la llamada falló. */
const AVISO_BASE = {
  hoy: '2026-11-25',
  con_regla: { rezagados: 0, hoy: 1, proveedores: 21 },
  sin_regla: { measured: true, vencidos: 114, hoy: 16, note: 'Sin regla: el ciclo por canal que Kepler propone.' },
  tu_alcance: { todas: true, sucursales: ['00', '01'] },
};
let AVISO: unknown = AVISO_BASE;

/**
 * `[RA.PM]` Lo que devuelve la autopsia. `'error'` simula el 42P01 de un deploy que llego ANTES
 * que su migracion -- el caso que NO puede terminar leyendose como "no hay compras que no rindieran".
 */
let PM: Record<string, unknown> | 'error' = {
  veredictos: [], total_comprado: 0, total_nunca_salio: 0, total_sin_resolver: 0,
  computed_on: null, ventana_dias: 180, rows: [], total: 0, page: 1, pageSize: 50,
};

const FRESCO: Freshness = {
  data_as_of: new Date(Date.now() - 4 * 60_000).toISOString(),
  status: 'fresh', stale: false, age_human: '4 min',
  inputs: [{
    key: 'fact_replenishment_plan_stock', label: 'Fact del pedido (existencia + demanda)',
    at: new Date(Date.now() - 4 * 60_000).toISOString(), age_human: '4 min', status: 'fresh', stale: false,
  }],
};

/** `[RA-CICLO.1]` Un canal de reabasto, con lo mínimo que la pantalla lee de él. */
function canal(p: Partial<Record<string, unknown>> = {}) {
  return {
    warehouse_id: 'w-01', warehouse_code: '01', warehouse_name: 'Padre Hidalgo',
    supplier_id: 's-1', supplier_name: 'DULCES DEMO', via: 'purchase',
    source_warehouse_id: null, source_warehouse_code: null,
    cadence_days: 15, health_band: null,
    last_delivery_date: '2026-09-01', next_due_date: '2026-09-16',
    days_to_due: -22, lead_time_days: 4,
    n_skus: 40, n_below: 12, suggested_qty: 300, suggested_cost: 125000,
    ...p,
  };
}

function montar(workbook: Record<string, unknown>, worklist?: unknown, sub = 'u1', extra: Record<string, unknown> = {}) {
  const api = {
    filters: () => of(FILTROS),
    workbook: () => of(workbook),
    purchaseSuggestion: () => of({ rows: [] }),
    transferSuggestion: () => of({ rows: [] }),
    overstock: () => of({ rows: [] }),
    deadStock: () => of({ rows: [], total_value: 0 }),
    inTransit: () => of(EN_CAMINO),
    postmortem: () => (PM === 'error' ? throwError(() => new Error('42P01')) : of(PM)),
    sobrante: () => of({ tramos: [], total_valor: 0, total_quedado: 0, total_quedado_valor: 0, ventana_dias: 90, rows: [], total: 0, page: 1, pageSize: 50 }),
    // `[RA.CAP]` `null` = la llamada falló (es lo que devuelve el `catchError` del componente).
    deudaPorProveedor: () => (DEUDA === 'error' ? throwError(() => new Error('403')) : of(DEUDA)),
    // `[RA-UX.1]` El lote se crea: es lo que dispara la limpieza de lo armado.
    createRequisitionBatch: () => of({ batch_id: 'b-1', batch_folio: 'RQ-LOTE-TEST', total: 1, compras: 1, traspasos: 0 }),
    // `[RA-UX.2]` Los dos XLSX: el del servidor (sugerido) y el de lo capturado.
    exportWorkbookXlsx: () => EMPTY,   // sin descarga real: jsdom no tiene createObjectURL
    exportPedidoXlsx: () => EMPTY,
    // `[RA-NEG.1]` El panel de negociación: por default no llega nada (se queda «leyendo»).
    negociacion: () => EMPTY,
    worklist: () => (worklist === 'error'
      ? throwError(() => new Error('500'))
      : of(worklist ?? { total: 0, vencidos: 0, hoy: 0, prox7: 0, page: 1, pageSize: 500, rows: [] })),
    // `[PQ.4]` La agenda por proveedor: por default vacía (cada prueba de PQ.4 la reemplaza en `extra`).
    worklistProveedores: () => of({ total: 0, rows: [] }),
    ...extra,
  };
  TestBed.resetTestingModule();
  TestBed.configureTestingModule({
    imports: [ComprasPedidoRealComponent],
    providers: [
      provideZonelessChangeDetection(),
      provideRouter([]),
      { provide: ComprasService, useValue: api },
      { provide: CalendarioComprasService, useValue: { aviso: () => (AVISO === 'error' ? throwError(() => new Error('500')) : of(AVISO)) } },
      { provide: AuthService, useValue: { user: () => ({ sub }), token: () => null, has: () => true } },
      { provide: UsoService, useValue: { reportarIncidente: () => undefined } },
    ],
  });
  const fixture = TestBed.createComponent(ComprasPedidoRealComponent);
  fixture.detectChanges();
  return fixture;
}

describe('[RA-PERF.8] la píldora dice la edad del DATO, y declara cuando no la sabe', () => {
  it('arranca en «sin medir»: nunca nace diciendo que está al día', () => {
    const c = montar(VACIO).componentInstance;
    expect(c.frescura().status).toBe('unknown');
    expect(c.frescura().data_as_of).toBeNull();
  });

  it('toma la frescura que manda el SERVIDOR, no el reloj del navegador', () => {
    const c = montar({ ...VACIO, freshness: FRESCO }).componentInstance;
    expect(c.frescura().status).toBe('fresh');
    expect(c.frescura().data_as_of).toBe(FRESCO.data_as_of);
  });

  it('⛔ un backend que NO manda frescura deja «sin medir», no la frescura de la carga', () => {
    const c = montar(VACIO).componentInstance;
    // Ésta es la regresión que importa: caer a `Date.now()` acá es el bug que VP.0 corrigió en
    // 21 de 24 píldoras de la app — prometer la edad del dato y medir la de la consulta.
    expect(c.frescura().status).toBe('unknown');
    expect(c.frescura().stale).toBe(true);
  });

  it('la pantalla igual se monta y carga sus filas con el campo ausente (backend viejo)', () => {
    const c = montar({ ...VACIO, total: 3, rows: [] }).componentInstance;
    expect(c.wbTotal()).toBe(3);
  });
});

describe('[RA-PERF.6] el guard de recursión existe y no se dispara en uso normal', () => {
  it('money() formatea sin reventar aunque se lo llame miles de veces (volumen != recursión)', () => {
    const c = montar(VACIO).componentInstance;
    let ultimo = '';
    // Muy por encima del contador de 800: el camino caliente real (expandir todo) llama money()
    // cientos de veces con stack CORTO, y eso NO puede tumbar la pantalla.
    for (let i = 0; i < 3000; i++) ultimo = c.money(i);
    expect(ultimo).toContain('2,999');
  });

  it('money() no inventa un número cuando le llega basura', () => {
    const c = montar(VACIO).componentInstance;
    expect(c.money(null)).toContain('0');
    expect(c.money(undefined)).toContain('0');
    expect(c.money('no-es-un-numero')).toContain('0');
  });
});

describe('[RA-CICLO.1] el CUÁNDO: a quién le toca pedir, y qué pasa cuando no se puede medir', () => {
  it('⛔ antes de leer nada, el tablero NO dice «0 vencidos»: dice sin medir', () => {
    const c = montar(VACIO).componentInstance;
    // Arranca en modo 'pedido', así que el ciclo todavía no se consultó. Dibujar un 0 acá sería
    // exactamente el `cfg ? classify : 'ok'` que la Fase VP midió dando verde incondicional:
    // el comprador leería «nadie está vencido» cuando lo que pasa es que nadie preguntó.
    expect(c.cicloKpi().every((k) => k.value === '—')).toBe(true);
    expect(c.cicloKpi()[0].label).toBe('Vencidos');
  });

  it('⛔ si la consulta FALLA, sigue sin medir y lo declara — no cae a cero', () => {
    const c = montar(VACIO, 'error').componentInstance;
    c.setMode('ciclo');
    expect(c.wlError()).toBe(true);
    expect(c.wlRows().length).toBe(0);
    expect(c.cicloKpi()[0].value).toBe('—');
  });

  it('con datos reales cuenta los vencidos y los marca mal, no los deja en neutro', () => {
    const c = montar(VACIO, { total: 737, vencidos: 472, hoy: 31, prox7: 90, page: 1, pageSize: 500, rows: [canal()] }).componentInstance;
    c.setMode('ciclo');
    expect(c.wlError()).toBe(false);
    expect(c.wlRows().length).toBe(1);
    const k = c.cicloKpi();
    expect(k[0].value).toBe(472);
    expect(k[0].tone).toBe('bad');
    expect(k[3].value).toBe(737);
  });

  it('cero vencidos SÍ es un cero legítimo y se pinta bien — la ausencia medida no es la no medida', () => {
    const c = montar(VACIO, { total: 10, vencidos: 0, hoy: 0, prox7: 4, page: 1, pageSize: 500, rows: [] }).componentInstance;
    c.setMode('ciclo');
    expect(c.cicloKpi()[0].value).toBe(0);
    expect(c.cicloKpi()[0].tone).toBe('ok');
  });

  it('el atraso distingue las cuatro situaciones, y «sin fecha» no se disfraza de al día', () => {
    const c = montar(VACIO).componentInstance;
    expect(c.atrasoTxt(canal({ days_to_due: -22 }))).toBe('22 d tarde');
    expect(c.atrasoSev(canal({ days_to_due: -22 }))).toBe('danger');
    expect(c.atrasoTxt(canal({ days_to_due: 0 }))).toBe('hoy');
    expect(c.atrasoSev(canal({ days_to_due: 0 }))).toBe('warn');
    expect(c.atrasoTxt(canal({ days_to_due: 5 }))).toBe('en 5 d');
    expect(c.atrasoTxt(canal({ days_to_due: null }))).toBe('sin fecha');
    expect(c.atrasoSev(canal({ days_to_due: null }))).toBe('secondary');
  });

  it('«Armar» deja el proveedor y la sucursal puestos en el Pedido — ése es el puente', () => {
    const c = montar(VACIO, { total: 1, vencidos: 1, hoy: 0, prox7: 0, page: 1, pageSize: 500, rows: [canal()] }).componentInstance;
    c.setMode('ciclo');
    c.irAPedido(canal());
    expect(c.fSupplier).toBe('s-1');
    expect(c.wbWarehouses).toEqual(['w-01']);
    expect(c.mode()).toBe('pedido');
  });
});

describe('[RA-BORR] el pedido a medio capturar no se pierde', () => {
  const KEY = 'pedido-borrador:u1';
  beforeEach(() => { try { localStorage.clear(); } catch { /* jsdom */ } });

  /** Una fila del workbook con una sucursal en su desglose, lo mínimo para capturar. */
  const fila = () => ({
    product_id: 'p-1', sku: '95434', nombre: 'NIKOLO', supplier_id: 's-1', supplier_name: 'DEMO',
    uxc: 16, caja_cost: 646.29, cells: {}, signals: null,
  });
  /** Una sucursal del desglose. `seed` 0 y `rung` null: lo que se lea sale del capturado, no del motor. */
  const suc = (code: string) => ({ code, name: code, cc: 1, exis: 0, seed: 0, seedUnit: 'caja', rung: null, vta: 0, nat: 0, natu: '', natuRaw: '', hub: false, mx: null, rop: null, added: false });

  it('⛔ cambiar un filtro YA NO borra lo capturado — era el accidente real', () => {
    const c = montar(VACIO).componentInstance;
    c.setDispOf(fila(), suc('01') as never, 12);
    expect(c.qtyOf(fila(), suc('01'))).toBe(12);
    c.loadWorkbook();                       // es lo que dispara cada chip, filtro y buscador
    expect(c.qtyOf(fila(), suc('01'))).toBe(12);
  });

  it('⛔ y el aviso de «cambios sin guardar» sigue ENCENDIDO después de recargar la vista', () => {
    const c = montar(VACIO).componentInstance;
    c.setDispOf(fila(), suc('01') as never, 5);
    expect(c.hasUnsavedChanges()).toBe(true);
    c.loadWorkbook();
    // Apagarlo acá era la mitad silenciosa del defecto: dejaba mudos al guard de ruta y al
    // beforeunload justo cuando hay trabajo que perder.
    expect(c.hasUnsavedChanges()).toBe(true);
  });

  it('lo capturado se escribe en el navegador y vuelve en la siguiente sesión', () => {
    const c = montar(VACIO).componentInstance;
    c.setDispOf(fila(), suc('08') as never, 7);
    c.onBeforeUnload({ preventDefault: () => undefined } as BeforeUnloadEvent);   // fuerza el guardado
    expect(localStorage.getItem(KEY)).toBeTruthy();

    const c2 = montar(VACIO).componentInstance;
    expect(c2.qtyOf(fila(), suc('08'))).toBe(7);
    expect(c2.borradorRecuperado()?.n).toBe(1);
    expect(c2.hasUnsavedChanges()).toBe(true);
  });

  it('⭐ NEGATIVA: un borrador de hace más de 3 días NO se recupera — es de otro ciclo de compra', () => {
    const viejo = Date.now() - 4 * 24 * 60 * 60 * 1000;
    localStorage.setItem(KEY, JSON.stringify({ v: 1, at: viejo, q: { 'p-1|01': 9 }, u: {}, d: {} }));
    const c = montar(VACIO).componentInstance;
    expect(c.borradorRecuperado()).toBeNull();
    expect(localStorage.getItem(KEY)).toBeNull();   // y se limpia solo, no queda basura
  });

  it('⭐ NEGATIVA: el borrador de OTRA persona no se hereda — la llave lleva su usuario', () => {
    // La escribe `u1` (misma computadora, turno anterior) y la abre `u2`. ⚠️ Escrita por el
    // componente, no a mano: si se sembrara la llave con un nombre inventado, quitarle el usuario
    // a `bkey()` seguiría dando verde y la prueba negativa no probaría nada.
    const a = montar(VACIO).componentInstance;
    a.setDispOf(fila(), suc('01') as never, 99);
    a.onBeforeUnload({ preventDefault: () => undefined } as BeforeUnloadEvent);
    expect(localStorage.getItem(KEY)).toBeTruthy();

    const b = montar(VACIO, undefined, 'u2').componentInstance;
    // En una sucursal la misma computadora la usan varias personas.
    expect(b.borradorRecuperado()).toBeNull();
    expect(b.qtyOf(fila(), suc('01'))).toBe(0);
  });

  it('⭐ NEGATIVA: un borrador con la forma vieja o corrupta se descarta, no se arrastra', () => {
    localStorage.setItem(KEY, JSON.stringify({ v: 99, at: Date.now(), q: { 'p-1|01': 9 } }));
    expect(montar(VACIO).componentInstance.borradorRecuperado()).toBeNull();
    localStorage.setItem(KEY, 'no-es-json');
    expect(montar(VACIO).componentInstance.borradorRecuperado()).toBeNull();
  });

  it('descartar lo borra de verdad: de la pantalla y del navegador', () => {
    const c = montar(VACIO).componentInstance;
    c.setDispOf(fila(), suc('01') as never, 4);
    c.onBeforeUnload({ preventDefault: () => undefined } as BeforeUnloadEvent);
    c.descartarBorrador();
    expect(c.qtyOf(fila(), suc('01'))).toBe(0);
    expect(localStorage.getItem(KEY)).toBeNull();
    expect(c.hasUnsavedChanges()).toBe(false);
  });

  it('sin cantidades no deja cascarón: la próxima sesión no anuncia un pedido vacío', () => {
    const c = montar(VACIO).componentInstance;
    c.onBeforeUnload({ preventDefault: () => undefined } as BeforeUnloadEvent);
    expect(localStorage.getItem(KEY)).toBeNull();
    expect(montar(VACIO).componentInstance.borradorRecuperado()).toBeNull();
  });
});

describe('[RA-PEND.2] el lote se frena ANTES del clic, no después de perder el trabajo', () => {
  /** Un documento válido del plan: compra de un proveedor, un almacén, un renglón con cantidad. */
  const doc = (o: Record<string, unknown> = {}) => ({
    warehouse_id: 'w-01', supplier_id: 's-1', source_type: 'supplier',
    lines: [{ product_id: 'p-1', supplier_id: 's-1', source_type: 'supplier', final_qty: 3, unit_cost: 100 }],
    ...o,
  });

  it('un plan sano no tiene bloqueantes — el freno no puede estorbar el camino feliz', () => {
    const c = montar(VACIO).componentInstance;
    c.plan.set([doc(), doc({ warehouse_id: 'w-08' })]);
    expect(c.planBloqueos()).toEqual([]);
  });

  it('[PQ.17] ⛔ una fracción de caja se frena ANTES de generar y dice cuál producto', () => {
    const c = montar(VACIO).componentInstance;
    c.plan.set([doc({ lines: [{ product_id: 'p-1', supplier_id: 's-1', source_type: 'supplier', final_qty: 0.2, unit_cost: 100 }] })]);
    const bl = c.planBloqueos();
    expect(bl.length).toBe(1);
    expect(bl[0]).toContain('no son cajas enteras ni piezas enteras');
    expect(bl[0]).toContain('Kepler no los acepta');
    // NEGATIVA: 3 cajas enteras no frenan.
    c.plan.set([doc()]);
    expect(c.planBloqueos()).toEqual([]);
  });

  it('[PQ.128] ⛔ piezas enteras de un producto MARCADO que no está en la página visible no se frenan', () => {
    // El caso (aide_piceno, 2026-11-17): buscó «15114» para capturarlo y el plan frenó 6 renglones de
    // OTROS productos de la requisición (15125, 15112…) capturados en piezas enteras. El factor de caja
    // salía SÓLO de la página visible: fuera de ella valía 0 y toda fracción parecía «no entera».
    const c = montar(VACIO).componentInstance;
    const fuera = { product_id: 'p-fuera', sku: '15125', nombre: 'FUERA', supplier_id: 's-1', supplier_name: 'DEMO', uxc: 40, caja_cost: 954, cells: {}, signals: null };
    const visible = { ...fuera, product_id: 'p-vis', sku: '15114', nombre: 'VISIBLE' };
    (c as unknown as { rowCache: { set(m: Map<string, unknown>): void } }).rowCache.set(new Map([[fuera.product_id, fuera]]));
    c.wbRows.set([visible] as never);
    const linea = (pid: string, cajas: number) => ({ product_id: pid, supplier_id: 's-1', source_type: 'supplier', final_qty: cajas, unit_cost: 954 });
    c.plan.set([doc({ lines: [linea('p-vis', 15 / 40), linea('p-fuera', 15 / 40)] })]);   // 15 pz cada uno
    expect(c.planBloqueos()).toEqual([]);
    // NEGATIVA: media pieza sigue frenando, esté o no en la página (13.5 pz).
    c.plan.set([doc({ lines: [linea('p-fuera', 13.5 / 40)] })]);
    expect(c.planBloqueos()[0]).toContain('no son cajas enteras ni piezas enteras');
  });

  it('⛔ pasarse del tope del lote se dice acá, no en un 400 después de armar todo', () => {
    const c = montar(VACIO).componentInstance;
    c.plan.set(Array.from({ length: 301 }, () => doc()));
    const bl = c.planBloqueos();
    expect(bl.length).toBeGreaterThan(0);
    expect(bl[0]).toContain('301');
    expect(bl[0]).toContain('300');
  });

  it('un documento sin renglones con cantidad lo señala POR NÚMERO — el lote es todo o nada', () => {
    const c = montar(VACIO).componentInstance;
    c.plan.set([doc(), doc({ lines: [{ product_id: 'p-2', final_qty: 0, unit_cost: 10 }] })]);
    expect(c.planBloqueos().some((b: string) => b.includes('documento 2'))).toBe(true);
  });

  it('una compra que mezcla dos proveedores se frena: el servidor la rechaza y tira el lote entero', () => {
    const c = montar(VACIO).componentInstance;
    c.plan.set([doc({ lines: [
      { product_id: 'p-1', supplier_id: 's-1', source_type: 'supplier', final_qty: 2, unit_cost: 10 },
      { product_id: 'p-2', supplier_id: 's-2', source_type: 'supplier', final_qty: 2, unit_cost: 10 },
    ] })]);
    expect(c.planBloqueos().some((b: string) => b.includes('más de un proveedor'))).toBe(true);
  });

  it('un traspaso sin origen se frena — es una de las reglas duras de insertRequisition', () => {
    const c = montar(VACIO).componentInstance;
    c.plan.set([doc({ source_type: 'branch', supplier_id: null, source_warehouse_id: null })]);
    expect(c.planBloqueos().some((b: string) => b.includes('desde dónde sale'))).toBe(true);
  });

  it('⭐ el tope es EXACTO: 300 pasa y 301 no — un off-by-one acá bloquea un lote legítimo', () => {
    const c = montar(VACIO).componentInstance;
    c.plan.set(Array.from({ length: 300 }, () => doc()));
    expect(c.planBloqueos()).toEqual([]);
  });
});

describe('[RA-PERF.7] los índices memoizados no cambian lo que la pantalla responde', () => {
  it('un producto sin filas devuelve SIEMPRE la misma referencia vacía', () => {
    const c = montar(VACIO).componentInstance;
    expect(c.trasRows('no-existe')).toBe(c.trasRows('otro-que-tampoco'));
    expect(c.trasRows('no-existe').length).toBe(0);
  });

  it('sin desglose cargado, el traspaso del producto es 0 y no revienta', () => {
    const c = montar(VACIO).componentInstance;
    expect(c.prodTr('no-existe')).toBe(0);
    expect(c.detailRows('no-existe')).toEqual([]);
  });
});

describe('[RA.TR] el diálogo de "En camino" no explica una regla que ya no corre', () => {
  const FUENTE = readFileSync(join(__dirname, 'compras-pedido-real.component.ts'), 'utf8');

  it('el motivo lo PINTA el servidor, no la pantalla', () => {
    // Si el texto viviera en el template, al cambiar POLITICA_TRANSITO en el backend la pantalla
    // seguiría explicando el comportamiento viejo — y nadie lo notaría, porque sigue siendo una
    // frase con sentido. Por eso viaja en la respuesta (ADR-056).
    expect(FUENTE).toContain('tranAviso()');
    expect(FUENTE).toContain('res.aviso_transito');
  });

  it('⛔ NEGATIVA: el template ya NO trae la explicación vieja de la curva', () => {
    // Era literalmente "Cada orden pesa según su antigüedad", y desde el 2026-10-09 es falsa:
    // ninguna orden pesa, porque ninguna se descuenta.
    expect(FUENTE).not.toContain('Cada orden pesa según su antigüedad');
    expect(FUENTE).not.toContain('se descuenta casi completa');
  });

  it('⭐ y el aviso arranca VACÍO: sin dato del servidor la pantalla calla, no inventa', () => {
    const c = montar(VACIO).componentInstance;
    expect(c.tranAviso()).toBe('');
  });

  it('cuando el servidor manda la política, el diálogo la publica tal cual', () => {
    EN_CAMINO = {
      product: { sku: '95434', nombre: 'DEMO' }, lead_days: 4, rows: [],
      total_cajas: 180, total_valor: 42000,
      descuenta_cajas: 0, fact_cajas: 180,
      politica_transito: 'ignorar', aviso_transito: 'El sugerido NO descuenta las OC en camino.',
    };
    const c = montar(VACIO).componentInstance;
    c.openTransit({ product_id: 'p-1', sku: '95434', nombre: 'DEMO' } as never);
    expect(c.tranAviso()).toBe('El sugerido NO descuenta las OC en camino.');
    expect(c.tranDescuenta()).toBe(0);
  });

  it('⛔ un backend SIN desplegar (sin el campo) deja el aviso vacío, no un texto inventado', () => {
    // Éste es el caso que de verdad puede pasar: el view se despliega antes que la api. Si la
    // pantalla rellenara con la explicación vieja, diría que el motor pesa por antigüedad — que
    // es justo lo que dejó de hacer. Callar es correcto; inventar, no.
    EN_CAMINO = {
      product: { sku: '95434', nombre: 'DEMO' }, rows: [],
      total_cajas: 180, total_valor: 42000, descuenta_cajas: 97.4,
    };
    const c = montar(VACIO).componentInstance;
    c.tranAviso.set('resto de una apertura anterior');
    c.openTransit({ product_id: 'p-1', sku: '95434', nombre: 'DEMO' } as never);
    expect(c.tranAviso()).toBe('');
    // ⭐ Y el número sí llega: la ausencia del motivo no se contagia a la cifra.
    expect(c.tranDescuenta()).toBe(97.4);
  });

  it('⭐ el aviso NO queda pegado entre dos productos distintos', () => {
    EN_CAMINO = { product: null, rows: [], total_cajas: 1, total_valor: 1, aviso_transito: 'A' };
    const c = montar(VACIO).componentInstance;
    c.openTransit({ product_id: 'p-1', sku: 'X', nombre: 'X' } as never);
    expect(c.tranAviso()).toBe('A');
    EN_CAMINO = { product: null, rows: [], total_cajas: 1, total_valor: 1 };
    c.openTransit({ product_id: 'p-2', sku: 'Y', nombre: 'Y' } as never);
    expect(c.tranAviso()).toBe('');
  });
});

describe('[RA.CAP] la deuda del proveedor al momento de pedirle', () => {
  const FILTROS_SUP = {
    suppliers: [
      { id: 's-1', name: 'DULCES DEMO', code: 'C0001', min_order_boxes: null, min_order_amount: null },
      { id: 's-2', name: 'SIN ACREEDOR', code: 'C9999', min_order_boxes: null, min_order_amount: null },
      { id: 's-3', name: 'SIN CODIGO', code: null, min_order_boxes: null, min_order_amount: null },
    ],
    brands: [], categories: [], warehouses: [],
  };

  function montarConDeuda(sub = 'u1') {
    const c = montar(VACIO, undefined, sub).componentInstance;
    c.filters.set(FILTROS_SUP);
    return c;
  }

  beforeEach(() => {
    DEUDA = {
      al: '2026-10-09',
      acreedores: [{ codigo: 'C0001', nombre: 'DULCES DEMO', pendiente: 480000, vencido: 310000, saldo: 480000 }],
    };
  });

  it('sin proveedor elegido no se muestra nada: el dato es POR proveedor', () => {
    const c = montarConDeuda();
    expect(c.deudaProv()).toBeNull();
    expect(c.deudaSinCruce()).toBe(false);
  });

  it('⭐ con proveedor que casa, publica pendiente y vencido', () => {
    const c = montarConDeuda();
    c.fSupplier = 's-1';
    expect(c.deudaProv()?.pendiente).toBe(480000);
    expect(c.deudaProv()?.vencido).toBe(310000);
    expect(c.deudaAl()).toBe('2026-10-09');
  });

  it('⛔ un proveedor SIN acreedor se DECLARA, no se calla', () => {
    // Callarse se lee como "no le debemos nada", que es una afirmación. Acá no se midió.
    const c = montarConDeuda();
    c.fSupplier = 's-2';
    expect(c.deudaProv()).toBeNull();
    expect(c.deudaSinCruce()).toBe(true);
  });

  it('⛔ y uno sin código tampoco se calla', () => {
    const c = montarConDeuda();
    c.fSupplier = 's-3';
    expect(c.deudaSinCruce()).toBe(true);
  });

  it('⭐⭐ si la llamada FALLA (403 del comprador), no dice ni que debe ni que no debe', () => {
    // Éste es el caso que importa: un comprador sin permiso de Finanzas. Mostrar «sin acreedor»
    // sería mentir con cara de dato; mostrar $0 sería peor. El silencio es lo correcto hasta que
    // haya dato, y `deudaError` lo deja registrado.
    DEUDA = 'error';
    const c = montarConDeuda();
    c.fSupplier = 's-1';
    expect(c.deudaError()).toBe(true);
    expect(c.deudaProv()).toBeNull();
    expect(c.deudaSinCruce()).toBe(false);
  });

  it('⭐ un acreedor sin deuda simplemente no viene, y eso SÍ es «no le debemos»', () => {
    // El backend filtra los que están en cero. La diferencia con el caso de arriba es que acá la
    // llamada SÍ funcionó.
    DEUDA = { al: '2026-10-09', acreedores: [] };
    const c = montarConDeuda();
    c.fSupplier = 's-1';
    expect(c.deudaError()).toBe(false);
    expect(c.deudaProv()).toBeNull();
    // ⚠️ Con el mapa vacío NO se declara «sin cruce»: no se puede distinguir de «nadie debe nada».
    expect(c.deudaSinCruce()).toBe(false);
  });

  it('el código se compara sin espacios: Kepler los trae a la derecha', () => {
    DEUDA = { al: '2026-10-09', acreedores: [{ codigo: 'C0001  ', nombre: 'X', pendiente: 10, vencido: 0, saldo: 10 }] };
    const c = montarConDeuda();
    c.fSupplier = 's-1';
    expect(c.deudaProv()?.pendiente).toBe(10);
  });
});

describe('[RA.PM] la autopsia de la compra, como segunda lente de Sobrante', () => {
  beforeEach(() => {
    PM = {
      veredictos: [
        { veredicto: 'nunca_salio', label: 'Nunca salió', pares: 441, comprado: 4435816, salido: 0, en_piso: 3900000 },
        { veredicto: 'rindio', label: 'Rindió', pares: 9000, comprado: 150000000, salido: 210000000, en_piso: 9000000 },
      ],
      total_comprado: 166855583, total_nunca_salio: 4435816, total_sin_resolver: 66378636,
      computed_on: '2026-10-09', ventana_dias: 180,
      rows: [{ product_id: 'p-1', sku: '1', nombre: 'X', proveedor: 'P', supplier_id: null,
        warehouse_code: '01', warehouse_name: 'PH', no_vende: false, comprado: 1000,
        comprado_sin_resolver: 0, n_recibos: 2, primera_compra: null, ultima_compra: '2026-09-01',
        dias_desde_compra: 38, salido: 0, vendido: 0, traspasado: 0, ultima_salida: null,
        valor_hoy: 900, rotacion: 0, veredicto: 'nunca_salio' }],
      total: 1, page: 1, pageSize: 50,
    };
  });

  it('arranca en la lente de existencia: la pestaña no cambia de significado sola', () => {
    expect(montar(VACIO).componentInstance.sobLente()).toBe('existencia');
  });

  it('⭐ al cambiar de lente carga la autopsia y publica sus veredictos', () => {
    const c = montar(VACIO).componentInstance;
    c.setLente('compra');
    expect(c.sobLente()).toBe('compra');
    expect(c.pmVeredictos().length).toBe(2);
    expect(c.pmComprado()).toBe(166855583);
    expect(c.pmSinResolver()).toBe(66378636);
  });

  it('⛔⛔ si el endpoint falla (deploy sin su migración), lo DECLARA — no muestra cero', () => {
    // Una tabla vacía acá se lee como «no hay compras que no rindieran», que es exactamente la
    // conclusión opuesta a la verdadera.
    PM = 'error';
    const c = montar(VACIO).componentInstance;
    c.setLente('compra');
    expect(c.pmError()).toBe(true);
    expect(c.pmRows().length).toBe(0);
    expect(c.pmVeredictos().length).toBe(0);
  });

  it('⛔ la frescura `null` NO se cae a hoy: se declara sin medir', () => {
    PM = { ...(PM as Record<string, unknown>), computed_on: null };
    const c = montar(VACIO).componentInstance;
    c.setLente('compra');
    expect(c.pmComputedOn()).toBeNull();
  });

  it('⭐ `sin_resolver` se pinta NEUTRO, no como una compra que salió mal', () => {
    const c = montar(VACIO).componentInstance;
    const neutro = c.pmCls({ veredicto: 'sin_resolver', label: '', pares: 1, comprado: 1, salido: 0, en_piso: 0 });
    const malo = c.pmCls({ veredicto: 'nunca_salio', label: '', pares: 1, comprado: 1, salido: 0, en_piso: 0 });
    expect(neutro).toContain('mute');
    expect(malo).toContain('bad');
    expect(neutro).not.toBe(malo);
  });

  it('⭐ y su explicación dice que NO se puede juzgar, no que rindió mal', () => {
    const c = montar(VACIO).componentInstance;
    const t = c.pmTitle({ veredicto: 'sin_resolver', label: '', pares: 441, comprado: 4435816, salido: 0, en_piso: 0 });
    expect(t).toMatch(/no se puede juzgar/i);
    // ⛔ Y NO dice nada que suene a desempeño: el dinero está ahí, pero el veredicto no existe.
    expect(t).not.toMatch(/rindió mal|no rindió/i);
  });

  it('la rotación `null` sale como guion, nunca como 0%', () => {
    const c = montar(VACIO).componentInstance;
    expect(c.pmRot({ rotacion: null } as never)).toBe('—');
    expect(c.pmRot({ rotacion: 0 } as never)).toBe('0%');
  });
});

describe('[RA-UX] auditoría de interacción 2026-10-21: lo que la persona hace, la pantalla lo cumple', () => {
  const KEY = 'pedido-borrador:u1';
  beforeEach(() => { try { localStorage.clear(); } catch { /* jsdom */ } });
  const fila = (pid = 'p-1') => ({
    product_id: pid, sku: pid, nombre: pid, supplier_id: 's-1', supplier_name: 'DEMO',
    uxc: 16, caja_cost: 646.29, cells: {}, signals: null,
  });
  const suc = (code: string) => ({ code, name: code, cc: 1, exis: 0, seed: 0, seedUnit: 'caja', rung: null, vta: 0, nat: 0, natu: '', natuRaw: '', hub: false, mx: null, rop: null, added: false });
  /** Un plan con UN documento de compra de los productos dados (es lo que arma buildReq). */
  const plan = (...pids: string[]) => [{
    warehouse_id: 'w-01', supplier_id: 's-1', source_type: 'supplier',
    lines: pids.map((product_id) => ({ product_id, supplier_id: 's-1', source_type: 'supplier', final_qty: 3, unit_cost: 100 })),
  }];

  // ── [RA-UX.1] el lote no se puede volver a generar con un clic ──
  it('⛔ tras generar, lo armado SALE: cantidad, marca y aviso de cambios sin guardar', () => {
    const c = montar(VACIO).componentInstance;
    c.setDispOf(fila('p-1') as never, suc('01') as never, 5);
    expect(c.selected().has('p-1')).toBe(true);
    c.plan.set(plan('p-1') as never);
    c.confirmarPlan();
    expect(c.qtyOf(fila('p-1') as never, suc('01') as never)).toBe(0);
    expect(c.selected().has('p-1')).toBe(false);
    expect(c.hasUnsavedChanges()).toBe(false);
  });

  // ── [PQ.14] el lazo no se corta al generar ──
  it('[PQ.36] un renglón con 4× o más lo sugerido se NOMBRA con su equivalencia (sin apagar el botón, RA.TR.2)', () => {
    const c = montar(VACIO).componentInstance;
    // El caso real: RQ-2026-01694, 50 cajas con 10 sugeridas.
    c.plan.set([{ warehouse_id: 'w-08', supplier_id: 's-1', source_type: 'supplier',
      lines: [{ product_id: 'p-x', supplier_id: 's-1', source_type: 'supplier', suggested_qty: 10, final_qty: 50, unit_cost: 733 }] }] as never);
    expect(c.planSospechas().length).toBe(1);
    expect(c.planSospechas()[0].texto).toContain('50 cajas');
    expect(c.planSospechas()[0].texto).toContain('sugerido 10');
  });

  it('[PQ.36] NEGATIVA: pedir un poco más del sugerido, o redondear 0.08 a 1 caja, NO es sospechoso', () => {
    const c = montar(VACIO).componentInstance;
    c.plan.set([{ warehouse_id: 'w-01', supplier_id: 's-1', source_type: 'supplier', lines: [
      { product_id: 'p-a', supplier_id: 's-1', source_type: 'supplier', suggested_qty: 10, final_qty: 15, unit_cost: 1 },
      { product_id: 'p-b', supplier_id: 's-1', source_type: 'supplier', suggested_qty: 0.083, final_qty: 1, unit_cost: 1 },
    ] }] as never);
    expect(c.planSospechas()).toEqual([]);
  });

  it('[PQ.36] «Capturar en» aplica a TODAS las sucursales del producto (antes cada una por separado y escondido en Detalle)', () => {
    const c = montar(VACIO).componentInstance;
    const r = fila('p-1') as never;
    const b1 = suc('01'), b2 = suc('02');
    vi.spyOn(c, 'branchBuys').mockReturnValue([b1, b2] as never);
    // Control: de arranque las dos capturan en cajas (factor 16 = la caja de 16 piezas).
    expect(c.unidadProducto(r)).toBe(16);
    c.setUnidadProducto(r, 1);              // «Pieza»
    expect(c.unitOfBranch(r, b1 as never)).toBe(1);
    expect(c.unitOfBranch(r, b2 as never)).toBe(1);
    expect(c.unidadProducto(r)).toBe(1);
    // Y lo tecleado en piezas se guarda como fracción de caja, no como cajas: 50 pz = 3.125 cj.
    c.setDispOf(r, b1 as never, 50);
    expect(c.qtyOf(r, b1 as never)).toBeCloseTo(50 / 16, 6);
  });

  it('[PQ.31][PQ.198] lo aprobado no promete lo que no va a pasar: se está mandando, y los traspasos con escritura apagada se dicen aparte', () => {
    const c = montar(VACIO).componentInstance;
    expect(c.textoAprobadas(5, 2)).toBe('3 aprobada(s): se están mandando a Kepler, y lo que no salga lo ves en «Lo pedido» · 2 traspaso(s) aprobado(s) que no salen: su escritura a Kepler está apagada');
    expect(c.textoAprobadas(4, 0)).toBe('4 aprobada(s): se están mandando a Kepler, y lo que no salga lo ves en «Lo pedido»');
    // NEGATIVA: el lote contesta antes de terminar de mandar; «en camino» no se afirma nunca (DT38, §12.3.7).
    expect(c.textoAprobadas(4, 0)).not.toContain('en camino');
    expect(c.textoAprobadas(5, null)).not.toContain('en camino');
  });

  it('[PQ.14] tras generar, lo creado queda a la vista con su lote y el camino a la bandeja, hasta cerrarlo', () => {
    const f = montar(VACIO);
    const c = f.componentInstance;
    expect(c.ultimoLote()).toBeNull();
    c.setDispOf(fila('p-1') as never, suc('01') as never, 5);
    c.plan.set(plan('p-1') as never);
    c.confirmarPlan();
    f.detectChanges();
    expect(c.ultimoLote()?.batch_folio).toBe('RQ-LOTE-TEST');
    const aviso = f.nativeElement.querySelector('.pr-ultimo-lote') as HTMLElement;
    expect(aviso).not.toBeNull();
    expect(aviso.textContent).toContain('Lote RQ-LOTE-TEST');
    expect(aviso.textContent).toContain('1 compra(s) + 0 traspaso(s)');
    // `[PQ.28]` Ya no manda a otra pantalla: «Ver lo pedido» abre la ventana ahí mismo. Sin
    // aprobación automática (el doble no la trae) dice que espera aprobación.
    expect(aviso.querySelector('a[href]')).toBeNull();
    expect(aviso.textContent).toContain('Esperan aprobación');
    (aviso.querySelector('button[aria-label="Cerrar este aviso"]') as HTMLButtonElement).click();
    f.detectChanges();
    expect(f.nativeElement.querySelector('.pr-ultimo-lote')).toBeNull();
  });

  it('⛔ NEGATIVA: al salir de la pantalla NO reescribe el borrador de un pedido ya armado', () => {
    // Era la segunda puerta al duplicado: borradorCleanup volvía a guardar las cantidades y la
    // siguiente visita decía «Recuperé tu pedido a medio capturar» de algo ya generado.
    const f = montar(VACIO);
    const c = f.componentInstance;
    c.setDispOf(fila('p-1') as never, suc('01') as never, 5);
    c.onBeforeUnload({ preventDefault: () => undefined } as BeforeUnloadEvent);
    expect(localStorage.getItem(KEY)).toBeTruthy();
    c.plan.set(plan('p-1') as never);
    c.confirmarPlan();
    f.destroy();
    expect(localStorage.getItem(KEY)).toBeNull();
    expect(montar(VACIO).componentInstance.borradorRecuperado()).toBeNull();
  });

  it('lo escrito en OTRO producto, no armado, se queda — con su marca y su borrador', () => {
    const c = montar(VACIO).componentInstance;
    c.setDispOf(fila('p-1') as never, suc('01') as never, 5);
    c.setDispOf(fila('p-2') as never, suc('01') as never, 7);
    c.plan.set(plan('p-1') as never);
    c.confirmarPlan();
    expect(c.qtyOf(fila('p-2') as never, suc('01') as never)).toBe(7);
    expect(c.selected().has('p-2')).toBe(true);
    expect(c.hasUnsavedChanges()).toBe(true);
    const guardado = JSON.parse(localStorage.getItem(KEY) || '{}');
    expect(Object.keys(guardado.q || {})).toEqual(['p-2|01']);
  });

  // ── [RA-UX.3] escribir marca ──
  it('escribir una cantidad marca el producto; escribir 0 no', () => {
    const c = montar(VACIO).componentInstance;
    c.setDispOf(fila('p-1') as never, suc('01') as never, 0);
    expect(c.selected().has('p-1')).toBe(false);
    c.setDispOf(fila('p-1') as never, suc('01') as never, 3);
    expect(c.selected().has('p-1')).toBe(true);
  });

  // [RA-UX.9] Cambia a propósito: desmarcar a mano es una decisión y ya no se reclama. El aviso
  // queda para lo que se quedó afuera SIN querer: un borrador recuperado.
  it('⭐ lo escrito que volvió de un borrador sin estar en la requisición se AVISA, y se puede agregar desde el aviso', () => {
    localStorage.setItem(KEY, JSON.stringify({ v: 1, at: Date.now(), q: { 'p-1|01': 3 }, u: {}, d: {} }));
    const c = montar(VACIO).componentInstance;
    c.wbRows.set([fila('p-1')] as never);
    expect(c.sinMarcar()).toEqual({ total: 1, cargados: 1 });
    c.marcarEscritos();
    expect(c.selected().has('p-1')).toBe(true);
    expect(c.sinMarcar()).toBeNull();
  });

  it('un borrador recuperado de productos que NO están cargados se avisa, pero no se puede marcar', () => {
    localStorage.setItem(KEY, JSON.stringify({ v: 1, at: Date.now(), q: { 'p-9|01': 4 }, u: {}, d: {} }));
    const c = montar(VACIO).componentInstance;
    expect(c.sinMarcar()).toEqual({ total: 1, cargados: 0 });
  });

  // ── [RA-UX.2] el XLSX dice qué exporta ──
  it('sin nada marcado, el XLSX dice «sugerido» y baja el del servidor', () => {
    const f = montar(VACIO);
    const c = f.componentInstance;
    const api = TestBed.inject(ComprasService);
    const srv = vi.spyOn(api, 'exportWorkbookXlsx');
    const mio = vi.spyOn(api, 'exportPedidoXlsx');
    c.wbRows.set([fila('p-1')] as never);
    expect(c.xlsxLabel()).toBe('XLSX sugerido');
    c.xlsxGlobal();
    expect(srv).toHaveBeenCalledTimes(1);
    expect(mio).not.toHaveBeenCalled();
  });

  it('⛔ con productos marcados, el XLSX NO baja el sugerido: baja lo marcado', () => {
    const c = montar(VACIO).componentInstance;
    const api = TestBed.inject(ComprasService);
    const srv = vi.spyOn(api, 'exportWorkbookXlsx');
    Object.defineProperty(c, 'selCount', { value: () => 2 });
    expect(c.xlsxLabel()).toBe('XLSX (2)');
    c.xlsxGlobal();
    expect(srv).not.toHaveBeenCalled();
  });

  // ── [RA-UX.5] descartar pregunta ──
  it('⛔ «Descartar» NO borra al primer clic: pregunta, y sólo el «sí» borra', () => {
    const f = montar(VACIO);
    const c = f.componentInstance;
    const conf = f.debugElement.injector.get(ConfirmationService);
    let aceptar: (() => void) | undefined;
    vi.spyOn(conf, 'confirm').mockImplementation((o) => { aceptar = o.accept as () => void; return conf; });
    c.setDispOf(fila('p-1') as never, suc('01') as never, 4);
    c.pedirDescartar();
    expect(c.qtyOf(fila('p-1') as never, suc('01') as never)).toBe(4);
    aceptar?.();
    expect(c.qtyOf(fila('p-1') as never, suc('01') as never)).toBe(0);
  });

  // ── [RA-UX.6] la cobertura se aplica sin esperar el blur, y no recarga por nada ──
  it('la cobertura recarga si cambió, y no recarga con el mismo valor ni fuera de rango', () => {
    const c = montar(VACIO).componentInstance;
    const wb = vi.spyOn(TestBed.inject(ComprasService), 'workbook');
    c.coberturaYa();                       // [PQ.44] «cada sucursal», campo vacío: salir no recarga
    expect(wb).not.toHaveBeenCalled();
    c.coberturaTecleada(0); c.coberturaYa();   // a medio teclear
    expect(wb).not.toHaveBeenCalled();
    c.coberturaTecleada(45); c.coberturaYa();
    expect(wb).toHaveBeenCalledTimes(1);
    c.coberturaYa();                       // mismo valor que la última carga
    expect(wb).toHaveBeenCalledTimes(1);
  });

  // ── [PQ.44] D25: la base es la cobertura de cada sucursal ──
  it('[PQ.44] D25: abre con la cobertura de cada sucursal y la consulta lo pide así', () => {
    const c = montar(VACIO).componentInstance;
    const wb = vi.spyOn(TestBed.inject(ComprasService), 'workbook');
    expect(c.coberturaSucursal).toBe(true);
    c.setCoverage('suc');
    const q = wb.mock.calls.at(-1)![0];
    expect(q.coverage_mode).toBe('sucursal');
    expect(q.coverage_days).toBeUndefined();
  });

  it('[PQ.44] D25: un atajo de días la fija para todas, y «Cada sucursal» la regresa', () => {
    const c = montar(VACIO).componentInstance;
    const wb = vi.spyOn(TestBed.inject(ComprasService), 'workbook');
    c.setCoverage('45');
    expect(wb.mock.calls.at(-1)![0]).toMatchObject({ coverage_days: 45 });
    expect(wb.mock.calls.at(-1)![0].coverage_mode).toBeUndefined();
    expect(c.coberturaCorta()).toBe('45 días');
    c.setCoverage('suc');
    expect(wb.mock.calls.at(-1)![0].coverage_mode).toBe('sucursal');
    expect(c.coberturaCorta()).toMatch(/^la de cada sucursal/);
  });

  it('⛔ [PQ.44] D25: la cobertura fija cuenta como filtro y «Limpiar» vuelve a la de cada sucursal', () => {
    const c = montar(VACIO).componentInstance;
    c.setCoverage('30');
    expect(c.coberturaSucursal).toBe(false);
    c.limpiarFiltros();
    expect(c.coberturaSucursal).toBe(true);
  });

  // ── [RA-UX.8] teclado de la fila ──
  it('Enter y Espacio abren la fila; la tecla que nace en un botón de adentro NO', () => {
    const c = montar(VACIO).componentInstance;
    const tr = document.createElement('tr');
    const btn = document.createElement('button');
    const ev = (key: string, target: EventTarget) =>
      ({ key, target, currentTarget: tr, preventDefault: () => undefined }) as unknown as KeyboardEvent;
    c.onRowKey(ev('Enter', btn), fila('p-1') as never);
    expect(c.isOpen(fila('p-1') as never)).toBe(false);
    c.onRowKey(ev(' ', tr), fila('p-1') as never);
    expect(c.isOpen(fila('p-1') as never)).toBe(true);
    c.onRowKey(ev('Enter', tr), fila('p-1') as never);
    expect(c.isOpen(fila('p-1') as never)).toBe(false);
  });

  it('⛔ NEGATIVA: recargar la tabla ya no cierra lo que estaba abierto', () => {
    const c = montar(VACIO).componentInstance;
    c.toggleRow(fila('p-1') as never);
    c.loadWorkbook();
    expect(c.isOpen(fila('p-1') as never)).toBe(true);
  });

  // ── [RA-UX.7] la ayuda no contradice la pantalla ──
  it('⛔ la ayuda «?» ya no dice que el tránsito se resta, ni describe botones retirados', () => {
    const t = CONTEXT_HELP['pedido-compras'];
    const todo = JSON.stringify(t);
    expect(todo).not.toMatch(/Se restan del pedido/);
    expect(todo).not.toMatch(/Englobar|Desglosar/);
    expect(todo).toMatch(/NO se restan del sugerido/);
  });
});

describe('[RA-UX.1b] el servidor frena el lote repetido y la pantalla deja confirmarlo', () => {
  beforeEach(() => { try { localStorage.clear(); } catch { /* jsdom */ } });
  const fila = { product_id: 'p-1', sku: 'p-1', nombre: 'p-1', supplier_id: 's-1', supplier_name: 'DEMO', uxc: 16, caja_cost: 1, cells: {}, signals: null };
  const suc = { code: '01', name: '01', cc: 1, exis: 0, seed: 0, seedUnit: 'caja', rung: null, vta: 0, nat: 0, natu: '', natuRaw: '', hub: false, mx: null, rop: null, added: false };
  const plan = [{ warehouse_id: 'w-01', supplier_id: 's-1', source_type: 'supplier', lines: [{ product_id: 'p-1', supplier_id: 's-1', source_type: 'supplier', final_qty: 3, unit_cost: 1 }] }];
  const conflicto = { status: 409, error: { code: 'LOTE_REPETIDO', message: 'Los 1 renglones ya los generaste hace 1 minuto (RQ-LOTE-2026-00103).' } };

  it('⛔ el 409 NO limpia nada ni cierra el plan: lo dice junto al botón, que pasa a ser la confirmación', () => {
    const c = montar(VACIO).componentInstance;
    const api = TestBed.inject(ComprasService);
    const spy = vi.spyOn(api, 'createRequisitionBatch').mockReturnValueOnce(throwError(() => conflicto));
    c.setDispOf(fila as never, suc as never, 3);
    c.plan.set(plan as never); c.planVisible = true;
    c.confirmarPlan();
    expect(spy).toHaveBeenLastCalledWith(plan, false);
    expect(c.repetido()).toMatch(/RQ-LOTE-2026-00103/);
    expect(c.planVisible).toBe(true);
    expect(c.qtyOf(fila as never, suc as never)).toBe(3);   // nada se armó: nada se quita
    expect(c.selected().has('p-1')).toBe(true);
  });

  it('el segundo clic manda allow_duplicate y, al entrar, limpia como siempre', () => {
    const c = montar(VACIO).componentInstance;
    const api = TestBed.inject(ComprasService);
    const spy = vi.spyOn(api, 'createRequisitionBatch').mockReturnValueOnce(throwError(() => conflicto));
    c.setDispOf(fila as never, suc as never, 3);
    c.plan.set(plan as never);
    c.confirmarPlan();
    c.confirmarPlan();
    expect(spy).toHaveBeenLastCalledWith(plan, true);
    expect(c.repetido()).toBeNull();
    expect(c.selected().has('p-1')).toBe(false);
  });

  it('cancelar el plan olvida el aviso: el próximo plan no nace confirmado', () => {
    const c = montar(VACIO).componentInstance;
    vi.spyOn(TestBed.inject(ComprasService), 'createRequisitionBatch').mockReturnValueOnce(throwError(() => conflicto));
    c.plan.set(plan as never);
    c.confirmarPlan();
    expect(c.repetido()).not.toBeNull();
    c.cancelarPlan();
    expect(c.repetido()).toBeNull();
  });

  it('otro error sigue siendo un error: toast, sin convertirse en «confirmar»', () => {
    const c = montar(VACIO).componentInstance;
    vi.spyOn(TestBed.inject(ComprasService), 'createRequisitionBatch')
      .mockReturnValueOnce(throwError(() => ({ status: 400, error: { message: 'warehouse_id inválido' } })));
    c.plan.set(plan as never);
    c.confirmarPlan();
    expect(c.repetido()).toBeNull();
  });
});

describe('[PQ.162] la compra se muestra con impuestos, con la tasa de la ficha de Kepler', () => {
  it('«A comprar» publica el total con IVA e IEPS y declara las celdas sin tasa', () => {
    const c = montar(VACIO).componentInstance;
    c.wbTotals.set({ pedido: 1000, pedido_ci: 1086, pedido_sin_tasa: 2, venta: 0, exis: 0 });
    const k = c.pedidoKpi().find((x) => x.label === 'A comprar')!;
    expect(k.value).toBe(1086);
    expect(k.sub).toContain('con IVA e IEPS');
    expect(k.sub).toContain('2 sin tasa en Kepler');
    // backend anterior (sin pedido_ci): el número sin impuestos, DICHO
    c.wbTotals.set({ pedido: 1000, venta: 0, exis: 0 });
    const v = c.pedidoKpi().find((x) => x.label === 'A comprar')!;
    expect([v.value, v.sub]).toEqual([1000, 'sin IVA · venta × cobertura']);
  });

  it('cada sucursal suma su propia tasa; la que no tiene tasa entra sin impuesto y se marca', () => {
    const c = montar(VACIO).componentInstance;
    const r = { product_id: 'p', caja_cost: 100, imp: 8 } as never;
    vi.spyOn(c, 'branchBuys').mockReturnValue([{ code: '01', cc: 100, imp: 8 }, { code: '02', cc: 100, imp: 16 }, { code: '03', cc: 100, imp: null }] as never);
    vi.spyOn(c, 'qtyOf').mockReturnValue(2);
    expect(c.sumValor(r)).toBe(600);          // lo que se guarda: sin impuestos
    expect(c.sumValorCI(r)).toBe(216 + 232 + 200);
    expect(c.cajaCI(r)).toBe(108);
    expect(c.sinTasa(r)).toBe(true);
  });
});

describe('[PQ.164] el traspaso se MUESTRA con impuestos y se GUARDA sin ellos', () => {
  it('unit_cost (lo que va a la requisición) queda sin impuestos; unit_cost_ci es lo que se ve', () => {
    const c = montar(VACIO).componentInstance as unknown as {
      aURows: (b: unknown[], t: unknown[], o: unknown[]) => Array<{ unit_cost: number; unit_cost_ci: number }>;
    };
    const tr = { product_id: 'p', sku: 'p', nombre: 'p', to_code: '01', to_warehouse_id: 'w1', from_code: '00', from_warehouse_id: 'w0',
      uxc: 1, unit_cost: 100, unit_cost_ci: 108, transfer_cajas: 2, deficit_cajas: 2, transfer_value: 216 };
    const [u] = c.aURows([], [tr], []);
    expect(u.unit_cost).toBe(100);
    expect(u.unit_cost_ci).toBe(108);
  });
});

describe('[RA-UX.9] la requisición en armado (el carrito)', () => {
  beforeEach(() => { try { localStorage.clear(); } catch { /* jsdom */ } });
  const fila = (pid: string, prov = 's-1', nombre = 'PROV UNO') => ({ product_id: pid, sku: pid, nombre: pid, supplier_id: prov, supplier_name: nombre, uxc: 16, caja_cost: 1, cells: {}, signals: null });
  const suc = { code: '01', name: '01', cc: 1, exis: 0, seed: 0, seedUnit: 'caja', rung: null, vta: 0, nat: 0, natu: '', natuRaw: '', hub: false, mx: null, rop: null, added: false };

  it('«Agregar a la requisición» NO genera nada: sólo agrega, y «quitar» lo saca', () => {
    const c = montar(VACIO).componentInstance;
    const gen = vi.spyOn(TestBed.inject(ComprasService), 'createRequisitionBatch');
    c.agregarARequisicion(fila('p-1') as never);
    expect(c.selected().has('p-1')).toBe(true);
    expect(c.planVisible).toBe(false);
    expect(gen).not.toHaveBeenCalled();
    c.quitarDeRequisicion('p-1');
    expect(c.selected().has('p-1')).toBe(false);
  });

  it('agrupa por proveedor con su subtotal, y cuenta lo que ENTRA (con cantidad) aparte de lo agregado', () => {
    const c = montar(VACIO).componentInstance;
    // Las cuentas por producto son las del desglose (probadas aparte): acá se fijan para probar el AGRUPADO.
    const cj: Record<string, number> = { 'p-1': 10, 'p-2': 5, 'p-3': 0 };
    vi.spyOn(c, 'sumCajas').mockImplementation((r: { product_id: string }) => cj[r.product_id] ?? 0);
    // [PQ.162] El carrito suma lo que se va a PAGAR (con impuestos).
    vi.spyOn(c, 'sumValorCI').mockImplementation((r: { product_id: string }) => (cj[r.product_id] ?? 0) * 100);
    c.agregarARequisicion(fila('p-1') as never);
    c.agregarARequisicion(fila('p-2', 's-2', 'PROV DOS') as never);
    c.agregarARequisicion(fila('p-3') as never);
    const k = c.carrito();
    expect(k.productos).toBe(3);
    expect(k.entran).toBe(2);                       // p-3 está agregado pero en cero: no genera nada
    expect(k.proveedores).toBe(2);
    expect(k.valor).toBe(1500);
    expect(k.grupos.map((g) => [g.nombre, g.valor])).toEqual([['PROV UNO', 1000], ['PROV DOS', 500]]);
    expect(k.grupos[0].items.find((i) => i.r.product_id === 'p-3')?.entra).toBe(false);
  });

  it('⛔ «Vaciar» pregunta primero, y vaciar NO borra lo escrito', () => {
    const f = montar(VACIO);
    const c = f.componentInstance;
    const conf = f.debugElement.injector.get(ConfirmationService);
    let aceptar: (() => void) | undefined;
    vi.spyOn(conf, 'confirm').mockImplementation((o) => { aceptar = o.accept as () => void; return conf; });
    c.setDispOf(fila('p-1') as never, suc as never, 4);
    c.pedirVaciar();
    expect(c.selected().has('p-1')).toBe(true);
    aceptar?.();
    expect(c.selected().size).toBe(0);
    expect(c.qtyOf(fila('p-1') as never, suc as never)).toBe(4);
  });

  it('⭐ lo que la persona quitó a propósito NO se le reclama en el aviso; volver a escribir lo re-agrega', () => {
    const c = montar(VACIO).componentInstance;
    c.setDispOf(fila('p-1') as never, suc as never, 3);
    c.quitarDeRequisicion('p-1');
    expect(c.sinMarcar()).toBeNull();
    c.setDispOf(fila('p-1') as never, suc as never, 5);
    expect(c.selected().has('p-1')).toBe(true);
  });

  it('«Generar» desde el cajón lo cierra y abre el plan (la revisión de siempre)', () => {
    const c = montar(VACIO).componentInstance;
    const build = vi.spyOn(c, 'buildReq').mockImplementation(() => undefined);
    c.carritoAbierto.set(true);
    c.generarDesdeCarrito();
    expect(c.carritoAbierto()).toBe(false);
    expect(build).toHaveBeenCalledWith();
  });
});

describe('[RA-UX.10] la interacción general: lo que decide, a la vista', () => {
  beforeEach(() => { try { localStorage.clear(); } catch { /* jsdom */ } });

  it('⛔ las columnas van en orden de decisión: Σ Ped., $ Pedido y Exist. red pegadas a Producto', () => {
    const f = montar(VACIO);
    const ths = [...(f.nativeElement as HTMLElement).querySelectorAll('.pr-wb-scroll table thead th')].map((t) => (t.textContent || '').replace(/\s+/g, ' ').trim());
    expect(ths.length).toBe(17);
    expect(ths[1]).toMatch(/Σ Ped/);
    expect(ths[2]).toMatch(/\$ Pedido/);
    // [PQ.129] El traspaso, junto a lo que se pide (pedido del PM, 2026-11-17).
    expect(ths[3]).toBe('Traspaso');
    expect(ths[4]).toMatch(/Exist/);
  });

  it('⛔ en celular se esconden por CLASE y quedan justo las que deciden (la lista por posición escondía Σ Ped. y $ Pedido)', () => {
    const f = montar(VACIO);
    const ths = [...(f.nativeElement as HTMLElement).querySelectorAll('.pr-wb-scroll table thead th')];
    const quedan = ths.filter((t) => !t.classList.contains('pr-c-m')).map((t) => (t.textContent || '').replace(/\s+/g, ' ').trim());
    expect(quedan).toHaveLength(4);
    expect(quedan.join(' | ')).toMatch(/Producto.*Σ Ped.*\$ Pedido.*Exist/);
  });

  it('⛔ «Limpiar (n)» se entera de un filtro que NO es signal (antes se quedaba en el primer valor)', () => {
    const c = montar(VACIO).componentInstance;
    expect(c.filtrosActivos()).toBe(0);
    c.fSupplier = 's-1';
    c.loadWorkbook();
    expect(c.filtrosActivos()).toBe(1);
  });

  it('«Más filtros» nace cerrada, se abre sola si hay algo puesto ahí, y respeta si la cierras', () => {
    const c = montar(VACIO).componentInstance;
    expect(c.mostrarMas()).toBe(false);
    c.fBrand = 'b-1'; c.loadWorkbook();
    expect(c.masActivos()).toBe(1);
    expect(c.mostrarMas()).toBe(true);
    c.masFiltrosAbierto.set(false);
    expect(c.mostrarMas()).toBe(false);
    c.limpiarFiltros();
    expect(c.masActivos()).toBe(0);
    expect(c.masFiltrosAbierto()).toBeNull();
  });

  it('el foco vuelve a quien abrió el diálogo', async () => {
    const c = montar(VACIO).componentInstance;
    const btn = document.createElement('button'); document.body.appendChild(btn); btn.focus();
    c.openTransit({ product_id: 'p-1', sku: 'X', nombre: 'X' } as never);
    (document.activeElement as HTMLElement | null)?.blur();
    c.volverFoco();
    await new Promise((r) => setTimeout(r, 5));
    expect(document.activeElement).toBe(btn);
    btn.remove();
  });

  it('⭐ NEGATIVA: si quien abrió ya no existe, no se intenta enfocar nada (ni revienta)', async () => {
    const c = montar(VACIO).componentInstance;
    const btn = document.createElement('button'); document.body.appendChild(btn); btn.focus();
    c.openTransit({ product_id: 'p-1', sku: 'X', nombre: 'X' } as never);
    btn.remove();
    expect(() => c.volverFoco()).not.toThrow();
  });
});

describe('[SUC.2] la sucursal se nombra, no se numera', () => {
  it('el resolvedor da el NOMBRE: 01 es Padre Hidalgo, 00 es CEDIS, y un código desconocido se deja ver', () => {
    const c = montar(VACIO).componentInstance;
    expect(c.sucNom('01')).toBe('Padre Hidalgo');
    expect(c.sucNom('00')).toBe('CEDIS');
    expect(c.sucNom('ZZ-9')).toBe('ZZ-9');   // NEGATIVA: no inventa un nombre
  });

  it('⛔ el plan de generar dice DÓNDE se entrega por nombre, no «entrega en 01, 08»', () => {
    const ws = FILTROS.warehouses as unknown as Array<Record<string, string>>;
    ws.push({ id: 'w-01', code: '01', name: 'PADRE HIDALGO' }, { id: 'w-08', code: '08', name: 'MORELIA ABASTOS' });
    try {
      const c = montar(VACIO).componentInstance;
      const linea = { product_id: 'p-1', supplier_id: 's-1', source_type: 'supplier', final_qty: 3, unit_cost: 1 };
      c.plan.set([
        { warehouse_id: 'w-08', supplier_id: 's-1', source_type: 'supplier', lines: [linea] },
        { warehouse_id: 'w-01', supplier_id: 's-1', source_type: 'supplier', lines: [linea] },
      ] as never);
      expect(c.planResumen().entregas).toEqual(['Morelia Abastos', 'Padre Hidalgo']);
    } finally { ws.length = 0; }
  });

  it('⛔ la plantilla no pinta códigos de sucursal sueltos (el patrón viejo era la clase pr-mono con el código)', () => {
    const fuente = readFileSync(join(__dirname, 'compras-pedido-real.component.ts'), 'utf8');
    const plantilla = tramoDe(fuente, 'template: `', 'styles: [`');
    expect(plantilla).not.toMatch(/\{\{\s*(b|e|z|u)\.(code|hubCode|warehouse_code|from_code)\s*\}\}/);
    expect(plantilla).not.toMatch(/todo a \{\{\s*z\.hubCode/);
  });
});

describe('[RA-NEG.2] el desglose compacto: qué hacer, en pocas palabras', () => {
  // Datos de 70056 (prod, 22-oct-2026), recortados a cuatro sucursales. `ped` es el sugerido en cajas.
  const FILA = {
    product_id: 'p-70056', sku: '70056', nombre: 'LA ROSA MAZAPAN GIGANTE 50G /20', supplier_id: 's-1', supplier_name: 'LA ROSA',
    uxc: 16, caja_cost: 1322.88, transito_cajas: '285.0', fill_rate: '0.871', signals: null,
    cells: {
      '01': { vta: 109.2, exis: 77.5, ped: 36, cc: 1322.88 },   // Padre Hidalgo: hoy dura 21.6 d
      '04': { vta: 2.5, exis: 1.6, ped: 1, cc: 1322.88 },       // Yurécuaro: 19.5 d
      '03': { vta: 21.1, exis: 19.7, ped: 2, cc: 1322.88 },     // 8 Esquinas: 28.4 d
      '07': { vta: 41.5, exis: 45.4, ped: 0, cc: 1322.88 },     // Morelia Madero: 33.2 d
    },
  };
  const WB = { ...VACIO, total: 1, rows: [FILA] };
  const tras = (to: string, from: string, cajas: number) => ({
    product_id: 'p-70056', sku: '70056', nombre: 'x', to_code: to, from_code: from, uxc: 16, unit_cost: 1322.88, transfer_cajas: cajas, deficit_cajas: cajas,
  });
  const TRAS = { rows: [tras('04', '01', 1), tras('03', '01', 1)] };
  const DTO = {
    product_id: 'p-70056', sku: '70056', unidad_base: 'PAQ', base_por_caja: 16,
    costo: { estandar_base: 78.595625, reposicion_base: 82.68, precio_ficha: 102.94, impuesto_pct: 8, precio_igual_en_todas: true,
      margen_ficha_pct: 21.27, precio_conserva_margen: 108.29, impacto_30d: 17735.76, sucursales_afectadas: ['01', '03', '07', '08'] },
    pagado: { desde: '2025-10-22', hasta: '2026-10-22',
      meses: [{ mes: '2026-01', base: 2400, promedio: 89, min: 84.88, max: 89.3 }, { mes: '2026-10', base: 6320, promedio: 81.7, min: 78.6, max: 82.68 }],
      ultimo: { fecha: '2026-10-21', sucursal: '06', costo_base: 78.595 }, minimo: { fecha: '2026-06-29', sucursal: '06', costo_base: 72.44, base: 1280 },
      total_base: 52368, total_valor: 4455190.69, renglones: 81, renglones_sin_unidad: 0, renglones_atipicos: 0,
      al_estandar_reciente: [{ sucursal: '06', entradas: 3, base: 1520, costo_base: 78.5956 }], entradas: [] },
    proveedor: { supplier_id: 's-1', nombre: 'DISTRIBUIDORA DE LA ROSA SA DE CV', compras_12m: 81143559.22, recepciones_12m: 618,
      descuento_pago_12m: 3131340.22, descuento_notas_12m: 2092748.91, descuento_pct: 6.44,
      pronto_pago: { tasa: 0.0709, fuente: 'observed', pagos: 136, sin_descuento: 43, monto_sin_descuento: 20049786.69, estimado_perdido: 1421529.88, ultimo_sin_descuento: '2026-09-21', ultimos_sin_descuento: null },
      plazo_dias: 20, plazo_base: 'factura', plazo_kepler: [{ dias: 19, recepciones: 388 }, { dias: 21, recepciones: 230 }], tiempo_entrega_dias: null,
      reclamos: { del_proveedor: 0, en_la_base: 0 } },
    generado_at: '2026-10-22T12:00:00Z',
  };
  const fila = () => FILA as never;
  const sucOf = (c: ComprasPedidoRealComponent, code: string) => c.branchBuys(fila()).find((b) => b.code === code)!;
  // [PQ.129] «Traspaso ✎»: el traspaso se cambia en el renglón, junto a «Pedir».
  // [PQ.161] «Valor» dice su base: sin IVA.
  const COLS = ['Sucursal', 'Vende 30 d', 'Exist.', 'Hoy dura', 'Traspaso ✎', 'Pedir ✎', 'Queda', 'Valor con impuestos'];

  it('la lista va en el orden en que se decide: la que menos aguanta HOY, arriba', () => {
    const c = montar(WB, undefined, 'u1', { transferSuggestion: () => of(TRAS) }).componentInstance;
    expect(c.filasDesglose(fila()).map((b) => b.code)).toEqual(['04', '01', '03', '07']);
  });

  it('acciones de la pantalla: revisa lo que viene en camino y no compres donde ya llega traspaso', () => {
    const c = montar(WB, undefined, 'u1', { transferSuggestion: () => of(TRAS) }).componentInstance;
    const a = c.accionesDe(fila());
    expect(a.map((x) => x.clave)).toEqual(['revisa', 'nocompres']);
    expect(a[0].que).toBe('285 cj en camino');
    expect(a[1].que).toBe('para 2 sucursales');
    expect(JSON.stringify(a)).not.toMatch(/\b0[0-9]\b/);   // ninguna sucursal por código
  });

  it('«descontar» resta el traspaso UNA vez y la acción se va (un segundo clic no resta otra vez)', () => {
    const c = montar(WB, undefined, 'u1', { transferSuggestion: () => of(TRAS) }).componentInstance;
    const q = (code: string) => c.qtyOf(fila(), sucOf(c, code));
    const antes = { y: q('04'), e: q('03'), p: q('01') };
    expect(antes.e).toBeGreaterThan(1);                                // control: hay algo que descontar
    c.descontarTraspaso(fila());
    expect(q('04')).toBe(Math.max(0, antes.y - 1));
    expect(q('03')).toBe(antes.e - 1);
    expect(q('01')).toBe(antes.p);                                    // a quien no le llega nada, no se le toca
    expect(c.accionesDe(fila()).map((x) => x.clave)).not.toContain('nocompres');
    c.descontarTraspaso(fila());                                      // ⛔ NEGATIVA: el segundo clic no resta
    expect(q('03')).toBe(antes.e - 1);
  });

  it('«Queda» cuenta el traspaso que llega; «Hoy dura» no cuenta nada que no esté', () => {
    const c = montar(WB, undefined, 'u1', { transferSuggestion: () => of(TRAS) }).componentInstance;
    const y = sucOf(c, '04');
    expect(c.diasHoyDe(y)!).toBeCloseTo(1.6 / (2.5 / 30.4), 1);
    c.setDispOf(fila(), y, 0);
    expect(c.quedaDias(fila(), y)!).toBeCloseTo((1.6 + 1) / (2.5 / 30.4), 1);
  });

  it('al abrir el producto pide su negociación UNA vez, y las acciones del contrato se suman con nombres', () => {
    let llamadas = 0;
    const f = montar(WB, undefined, 'u1', { transferSuggestion: () => of(TRAS), negociacion: () => { llamadas++; return of(DTO); } });
    const c = f.componentInstance;
    c.toggleRow(fila());
    c.toggleRow(fila()); c.toggleRow(fila());                        // cerrar y volver a abrir no vuelve a pedir
    expect(llamadas).toBe(1);
    expect(c.negOf('p-70056')?.estado).toBe('listo');
    const a = c.accionesDe(fila());
    expect(a.map((x) => x.verbo)).toEqual(['Revisa', 'No compres', 'Negocia', 'O sube', 'Pide', 'Confirma']);
    expect(a.find((x) => x.clave === 'confirma')!.que).toBe('el $78.60 de Canindo');
  });

  it('⛔ si la negociación falla se DICE y se puede reintentar (no se pinta un panel vacío)', () => {
    let falla = true;
    const c = montar(WB, undefined, 'u1', { negociacion: () => (falla ? throwError(() => new Error('500')) : of(DTO)) }).componentInstance;
    c.toggleRow(fila());
    expect(c.negOf('p-70056')?.estado).toBe('error');
    expect(c.accionesDe(fila()).some((x) => x.clave === 'negocia')).toBe(false);
    falla = false;
    c.cargarNegociacion('p-70056', true);
    expect(c.negOf('p-70056')?.estado).toBe('listo');
  });

  it('el desglose abierto pinta acciones y el panel, y ya no las pestañas de antes', () => {
    const f = montar(WB, undefined, 'u1', { transferSuggestion: () => of(TRAS), negociacion: () => of(DTO) });
    f.componentInstance.toggleRow(fila());
    f.detectChanges();
    const el = f.nativeElement as HTMLElement;
    expect(el.querySelectorAll('.pr-acc').length).toBe(6);
    expect(el.querySelector('app-pedido-negociacion-panel')).not.toBeNull();
    expect(el.querySelector('.pr-det-tabs')).toBeNull();
    const ths = [...el.querySelectorAll('.pr-dx-tbl thead th')].map((t) => (t.textContent || '').trim());
    expect(ths).toEqual(COLS);
  });

  it('[RA-NEG.3] «ver ›» de una acción abre el detalle en el panel lateral, sin salir del pedido', () => {
    const f = montar(WB, undefined, 'u1', { transferSuggestion: () => of(TRAS), negociacion: () => of(DTO) });
    const c = f.componentInstance;
    c.toggleRow(fila());
    f.detectChanges();
    const verPide = [...(f.nativeElement as HTMLElement).querySelectorAll('.pr-acc')].find((li) => li.textContent?.includes('Pide'))!.querySelector('button') as HTMLButtonElement;
    verPide.click();
    expect(c.negDetalle()).toEqual({ pid: 'p-70056', vista: 'descuentos' });
    expect(c.negDetalleTitulo()).toBe('Descuentos del proveedor');
    expect((f.nativeElement as HTMLElement).querySelector('.pr-acc a[href]')).toBeNull();   // ninguna acción es una ruta
  });

  it('[RA-NEG.3] la requisición en armado sobrevive a salir de la pantalla y volver ([RA-UX.9b])', () => {
    try { localStorage.clear(); } catch { /* jsdom */ }
    const f = montar(WB, undefined, 'u1', { transferSuggestion: () => of(TRAS) });
    const c = f.componentInstance;
    c.setDispOf(fila(), sucOf(c, '01'), 7);
    expect(c.selected().has('p-70056')).toBe(true);
    f.destroy();                                   // salir a otra pantalla
    const c2 = montar(VACIO, undefined, 'u1', { transferSuggestion: () => of(TRAS) }).componentInstance;
    expect(c2.selected().has('p-70056')).toBe(true);
    expect(c2.carrito().productos).toBe(1);        // con su renglón, aunque la página nueva no lo traiga
  });

  it('«por sucursal…» abre el detalle con Unidad y Entrega; la unidad del producto se aplica a todas', () => {
    const f = montar(WB, undefined, 'u1', { transferSuggestion: () => of(TRAS) });
    const c = f.componentInstance;
    expect(c.entregaModo(fila())).toBe('directo');
    c.setEntregaModo(fila(), 'mixto');
    expect(c.verDetalle('p-70056')).toBe(true);
    c.toggleRow(fila());
    f.detectChanges();
    const ths = [...(f.nativeElement as HTMLElement).querySelectorAll('.pr-dx-tbl thead th')].map((t) => (t.textContent || '').trim());
    expect(ths).toContain('Unidad');
    expect(ths).toContain('Entrega');
    c.setUnidadModo(fila(), 1);
    expect(c.branchBuys(fila()).every((b) => c.unitOfBranch(fila(), b) === 1)).toBe(true);
    expect(c.unidadModo(fila())).toBe(1);
  });
});

/**
 * `[PQ.5]` El CUÁNDO, enfrente del Pedido, y `[PQ.3.24]` lo dice el Calendario (anexo C §10.16, DC35). Antes salía
 * del ciclo por canal, que no conoce las reglas de la gerencia. Lo que NO puede hacer: dibujar «hoy no toca nadie»
 * sobre una consulta rota (ADR-056), ni mezclar lo confirmado por la gerencia con lo que sólo propone Kepler.
 */
describe('[PQ.3.24] «hoy te toca pedirle a…» en la pestaña Pedido lee el Calendario', () => {
  afterEach(() => { AVISO = AVISO_BASE; });
  const texto = (fix: { nativeElement: HTMLElement }) => (fix.nativeElement.textContent ?? '').replace(/\s+/g, ' ');

  it('con regla: proveedores por el estado de hoy del Calendario; sin regla: aparte y «sin confirmar»', () => {
    AVISO = { ...AVISO_BASE, con_regla: { rezagados: 2, hoy: 1, proveedores: 21 } };
    const fix = montar(VACIO);
    expect(fix.componentInstance.mode()).toBe('pedido');
    const t = texto(fix);
    expect(t).toContain('Hoy te toca pedirle a 3 proveedores según el Calendario: 2 rezagados · 1 de hoy.');
    expect(t).toContain('Sin regla todavía: 130 proveedores que el ciclo de Kepler da por vencidos (114) o de hoy (16), sin confirmar.');
    expect(t).not.toContain('canales vencidos');
    expect(fix.nativeElement.querySelector('.pr-ciclo-urge')).toBeNull();
  });

  it('NEGATIVA: el ciclo por canal ya NO decide el aviso (antes: «637 canales vencidos»)', () => {
    const fix = montar(VACIO, { total: 1049, vencidos: 637, hoy: 24, prox7: 89, prov_vencidos: 180, prov_hoy: 12, page: 1, pageSize: 1, rows: [] });
    const t = texto(fix);
    expect(t).not.toContain('192 proveedores');
    expect(t).not.toContain('637');
    expect(t).toContain('Hoy te toca pedirle a 1 proveedor según el Calendario: 0 rezagados · 1 de hoy.');
  });

  it('⛔ si la consulta FALLA dice «no se pudo medir», nunca «no toca nadie»', () => {
    AVISO = 'error';
    const fix = montar(VACIO);
    expect(fix.componentInstance.avisoCalError()).toBe(true);
    expect(fix.componentInstance.avisoCal()).toBeNull();
    const t = texto(fix);
    expect(t).toContain('no se pudo medir');
    expect(t).not.toContain('no le toca pedir a nadie');
  });

  it('con regla al día es un cero MEDIDO: lo dice, con cuántos proveedores tienen regla', () => {
    AVISO = { ...AVISO_BASE, con_regla: { rezagados: 0, hoy: 0, proveedores: 21 }, sin_regla: { measured: true, vencidos: 0, hoy: 0, note: null } };
    const t = texto(montar(VACIO));
    expect(t).toContain('Según el Calendario, hoy no le toca pedir a nadie: 21 proveedores con regla, al día.');
    expect(t).toContain('Ningún proveedor sin regla vence hoy.');
  });

  it('sin reglas en sus sucursales lo DICE (no «nadie»), y si el ciclo por canal no se midió, también', () => {
    AVISO = { ...AVISO_BASE, con_regla: { rezagados: 0, hoy: 0, proveedores: 0 }, tu_alcance: { todas: false, sucursales: ['04'] },
      sin_regla: { measured: false, vencidos: null, hoy: null, note: 'No se pudo leer el ciclo por canal.' } };
    const t = texto(montar(VACIO));
    expect(t).toContain('El Calendario todavía no tiene reglas en tus sucursales.');
    expect(t).toContain('Los proveedores sin regla no se pudieron contar.');
    expect(t).not.toContain('no le toca pedir a nadie');
    expect(t).not.toContain('Ningún proveedor sin regla vence hoy');
  });

  it('«Abrir el Calendario» lleva a /compras/calendario y «Ver el ciclo» a la pestaña Ciclo', () => {
    const fix = montar(VACIO);
    // Con una llave del Calendario (en la prueba nadie trae claves: sin esto, el enlace no se pinta).
    vi.spyOn(fix.componentInstance['perms'], 'hasAny').mockReturnValue(true);
    fix.componentInstance.avisoCal.set({ ...(AVISO_BASE as never) });
    fix.detectChanges();
    const a = fix.nativeElement.querySelector('.pr-ciclo a.pr-zlink') as HTMLAnchorElement;
    expect(a?.textContent).toContain('Abrir el Calendario');
    expect(a.getAttribute('href')).toBe('/compras/calendario');
    const btn = Array.from(fix.nativeElement.querySelectorAll('button')).find((b) => (b as HTMLElement).textContent?.includes('Ver el ciclo')) as HTMLButtonElement;
    btn.click();
    expect(fix.componentInstance.mode()).toBe('ciclo');
  });

  it('sin ninguna llave del Calendario no se ofrece el enlace (la ruta le daría 403)', () => {
    const fix = montar(VACIO);
    vi.spyOn(fix.componentInstance['perms'], 'hasAny').mockReturnValue(false);
    fix.componentInstance.avisoCal.set({ ...(AVISO_BASE as never) });
    fix.detectChanges();
    expect(fix.componentInstance.puedeVerCalendario).toBe(false);
    expect(fix.nativeElement.querySelector('.pr-ciclo a.pr-zlink')).toBeNull();
  });
});

/**
 * `[PQ.4]` La agenda: una fila por PROVEEDOR en la pestaña Ciclo. Medido el 2026-10-23: 1,049
 * canales de compra para 301 proveedores, y la lista pedía 500 sin decir que se topaba.
 */
describe('[PQ.4] la agenda por proveedor, y el tope de la lista por canal se declara', () => {
  const PROV = {
    supplier_id: 's-9', supplier_name: 'GONAC', n_canales: 3, n_vencidos: 2, n_hoy: 0, n_prox7: 1,
    next_due_date: '2026-10-01', days_to_due: -22, last_delivery_date: '2026-09-16', cadence_days: 15, lead_time_days: null,
    sucursales_tocan: [{ id: 'w-01', code: '01', days_to_due: -22 }, { id: 'w-03', code: '03', days_to_due: 0 }],
    n_skus: 40, n_below: 12, suggested_cost: 214113,
  };
  const CICLO = { total: 1049, vencidos: 637, hoy: 24, prox7: 89, page: 1, pageSize: 500, rows: [canal()] };

  it('abre por proveedores, pide la agenda con los filtros del ciclo y la pinta por NOMBRE de sucursal', () => {
    let q: any = null;
    const fix = montar(VACIO, CICLO, 'u1', { worklistProveedores: (qq: any) => { q = qq; return of({ total: 1, rows: [PROV] }); } });
    const c = fix.componentInstance;
    c.setMode('ciclo'); fix.detectChanges();
    expect(c.wlVista()).toBe('proveedores');
    expect(q?.via).toBe('purchase');
    expect(c.agRows().length).toBe(1);
    const t = fix.nativeElement.textContent as string;
    expect(t).toContain('GONAC');
    expect(t).toContain('22 d tarde');
    expect(c.sucursalesTocan(PROV as any)).toBe('Padre Hidalgo (22 d tarde) · 8 Esquinas (hoy)');
    expect(c.sucursalesTocan(PROV as any)).not.toMatch(/\b0[13]\b/);
  });

  it('«Armar» deja el proveedor y TODAS sus sucursales que tocan puestas en el Pedido', () => {
    const c = montar(VACIO, CICLO, 'u1', { worklistProveedores: () => of({ total: 1, rows: [PROV] }) }).componentInstance;
    c.setMode('ciclo');
    c.irAPedidoProveedor(PROV as any);
    expect(c.fSupplier).toBe('s-9');
    expect(c.wbWarehouses).toEqual(['w-01', 'w-03']);
    expect(c.mode()).toBe('pedido');
  });

  it('⛔ si la agenda FALLA lo dice y no deja la tabla vacía como si no hubiera proveedores', () => {
    const fix = montar(VACIO, CICLO, 'u1', { worklistProveedores: () => throwError(() => new Error('500')) });
    const c = fix.componentInstance;
    c.setMode('ciclo'); fix.detectChanges();
    expect(c.agError()).toBe(true);
    expect((fix.nativeElement.textContent as string)).toContain('No se pudo cargar la agenda');
  });

  it('pedir la agenda NO invalida los KPI del ciclo (contadores de generación separados)', () => {
    const c = montar(VACIO, CICLO, 'u1', { worklistProveedores: () => of({ total: 1, rows: [PROV] }) }).componentInstance;
    c.setMode('ciclo');
    expect(c.cicloKpi()[0].value).toBe(637);
    expect(c.agRows().length).toBe(1);
  });

  it('Cruce 1: cuando el encabezado cuenta más canales de los que la lista trajo, se declara', () => {
    const fix = montar(VACIO, CICLO, 'u1', { worklistProveedores: () => of({ total: 0, rows: [] }) });
    const c = fix.componentInstance;
    c.setMode('ciclo'); c.setWlVista('canales'); fix.detectChanges();
    expect(c.wlTope()).toEqual({ mostrados: 1, total: 1049 });
    expect((fix.nativeElement.textContent as string)).toContain('Se muestran 1 de 1,049 canales');
  });

  it('NEGATIVA: si la lista trae todo, no hay aviso de tope', () => {
    const c = montar(VACIO, { ...CICLO, total: 1 }, 'u1', { worklistProveedores: () => of({ total: 0, rows: [] }) }).componentInstance;
    c.setMode('ciclo');
    expect(c.wlTope()).toBeNull();
  });
});

describe('[PQ.37] lo agotado no desaparece de la lista', () => {
  beforeEach(() => { try { localStorage.clear(); } catch { /* jsdom */ } });

  /** El caso real: 31101 ATE AZUCAR GRANEL, cero en la red y última venta el 3 de junio. */
  const ATE = {
    product_id: 'p-ate', sku: '31101', nombre: 'ATE AZUCAR GRANEL 1KG', supplier_id: 's-del', supplier_name: 'DELICIATE',
    uxc: 10, caja_cost: 550, cells: { '00': { vta: 0, exis: 0, ped: 0, tran: 0, cc: 550 } }, signals: null,
    fuera_calculo: true, ultima_venta: '2026-06-03',
  };
  const texto = (fix: { nativeElement: HTMLElement }) => fix.nativeElement.textContent ?? '';

  it('⭐ el aviso dice cuántos agotados que vendían no salen, y «Verlos» los pide sin «Solo con pedido»', () => {
    const fix = montar({ ...VACIO, total: 1, rows: [ATE], agotados_con_venta: 2255 });
    const c = fix.componentInstance;
    c.wbScopeNeeded.set(true);
    fix.detectChanges();
    expect(texto(fix)).toContain('2,255');
    expect(texto(fix)).toContain('no salen en esta lista');
    const wb = vi.spyOn(TestBed.inject(ComprasService), 'workbook');
    const verlos = Array.from(fix.nativeElement.querySelectorAll('button') as NodeListOf<HTMLButtonElement>).find((b) => b.textContent?.trim() === 'Verlos')!;
    verlos.click();
    expect(wb).toHaveBeenCalledTimes(1);
    expect(wb.mock.calls[0][0]).toMatchObject({ agotados: true });
    expect(wb.mock.calls[0][0].scope).toBeUndefined();   // un agotado entra con sugerido 0: «Solo con pedido» lo volvería a esconder
    fix.detectChanges();
    expect(texto(fix)).toContain('Volver a la lista');
  });

  it('⭐ el renglón dice por qué está en cero y desde cuándo no se vende', () => {
    const fix = montar({ ...VACIO, total: 1, rows: [ATE], agotados_con_venta: 1 });
    fix.detectChanges();
    expect(texto(fix)).toContain('sin existencia en la red');
    expect(fix.componentInstance.ultimaVentaTexto(ATE as never)).toMatch(/^última venta 3 jun/);
    expect(fix.componentInstance.ultimaVentaTexto({ ...ATE, ultima_venta: null } as never)).toBe('sin venta registrada');
  });

  it('NEGATIVA: sin agotados (o sin medir) no hay aviso', () => {
    for (const n of [0, null, undefined]) {
      const fix = montar({ ...VACIO, agotados_con_venta: n });
      fix.detectChanges();
      expect(texto(fix)).not.toContain('no salen en esta lista');
      expect(texto(fix)).not.toContain('no sale en esta lista');
    }
  });

  it('NEGATIVA: el vacío ya no culpa a «la topología de abasto»: dice qué se buscó', () => {
    const fix = montar(VACIO);
    const c = fix.componentInstance;
    c.search = 'ZZZ-NO-EXISTE';
    c.loadWorkbook();
    fix.detectChanges();
    expect(texto(fix)).toContain('Ningún producto activo coincide con «ZZZ-NO-EXISTE»');
    expect(texto(fix)).not.toContain('topología de abasto');
  });
});

describe('[PQ.38] valor venta y valor existencia, en grande', () => {
  beforeEach(() => { try { localStorage.clear(); } catch { /* jsdom */ } });
  const texto = (fix: { nativeElement: HTMLElement }) => fix.nativeElement.textContent ?? '';

  it('⭐ la tira publica los dos totales del servidor', () => {
    const fix = montar({ ...VACIO, total: 5618, totals: { pedido: 25821320, venta: 18432109.5, exis: 9876543.21, venta_costo: 14000000 } });
    fix.detectChanges();
    const kpi = fix.componentInstance.pedidoKpi();
    expect(kpi.find((k: { label: string }) => k.label === 'Valor venta')).toMatchObject({ value: 18432109.5, format: 'currency' });
    expect(kpi.find((k: { label: string }) => k.label === 'Valor existencia')).toMatchObject({ value: 9876543.21, sub: 'con impuestos, hoy' });   // [PQ.164]
    expect(texto(fix)).toContain('Valor venta');
    expect(texto(fix)).toContain('Valor existencia');
  });

  it('NEGATIVO: con SKUs sin valuar, la existencia declara que es parcial', () => {
    const fix = montar({ ...VACIO, total: 1, totals: { pedido: 0, venta: 1, exis: 1 }, unit_rung: { skus: 7, celdas: 9, arbitrado: 1200 } });
    fix.detectChanges();
    const ex = fix.componentInstance.pedidoKpi().find((k: { label: string }) => k.label === 'Valor existencia');
    expect(ex?.sub).toBe('con impuestos · faltan 7 SKU por valuar');   // [PQ.164]
  });
});

describe('[PQ.169] D49: el surtido del proveedor es un dato, no un multiplicador', () => {
  // Desde D49 el motor pide lo que dice la cobertura. Si el texto siguiera diciendo «va
  // multiplicado ×1.25», afirmaría algo que el motor ya no hace (ley 0 del estándar).
  const fila = (cells: Record<string, { trf?: true }>) => ({ fill_rate: 0.8, cells }) as never;

  it('compra directa: dice el surtido y que el Pedido NO se infla, sin multiplicador', () => {
    const t = montar(VACIO).componentInstance.fillTitle(fila({ a: {}, b: {} }));
    expect(t).toContain('de cada $100 pedidos a este proveedor entrega $80.0');
    expect(t).toContain('El Pedido NO se infla');
    expect(t).not.toMatch(/×\d|multiplicado/);
  });

  it('con traspasos: el mismo texto, tampoco multiplica', () => {
    const t = montar(VACIO).componentInstance.fillTitle(fila({ a: {}, b: { trf: true } }));
    expect(t).not.toMatch(/×\d|multiplicado/);
  });
});

describe('[PQ.44] D33: la sucursal en 0 por estar arriba del reorden lo dice, y sólo ahí', () => {
  // Desde D33 el motor no sugiere nada arriba del punto de reorden (como la mesa). La insignia va
  // junto al nombre, en el mismo lugar que «sin existencia»: texto visible, no un title. Sale SÓLO
  // con la marca del motor (`sr`: frenó algo que sí faltaba). Medido el 2026-11-04: arriba del
  // reorden está la mitad de las celdas (12,579 de 25,241); a 375 les falta para el objetivo.
  const suc = (o: { exis: number; rop: number | null; sr?: boolean }) =>
    ({ code: '03', name: '8 Esquinas', vta: 10, exis: o.exis, mx: 20, rop: o.rop, sr: o.sr, rung: null }) as never;

  it('el motor marcó que el reorden frenó lo que faltaba: lo dice', () => {
    expect(montar(VACIO).componentInstance.branchFlags(suc({ exis: 12, rop: 8, sr: true }))).toContain('arriba del reorden');
  });

  it('⛔ arriba del reorden pero ya no le falta nada: NO lo dice (sería ruido en la mitad de las filas)', () => {
    expect(montar(VACIO).componentInstance.branchFlags(suc({ exis: 12, rop: 8 }))).not.toContain('arriba del reorden');
  });

  it('⛔ en o bajo el reorden: no lo dice (ahí sí se pide)', () => {
    expect(montar(VACIO).componentInstance.branchFlags(suc({ exis: 3, rop: 8 }))).not.toContain('arriba del reorden');
  });
});

describe('[PQ.72] la cantidad dice la unidad de SU fila (auditoría nivel A, 2026-11-05)', () => {
  // Medido en prod: el desglose de 17499 (se pide en kg) cerraba en «19,899 cj», y la columna se
  // llamaba «cajas» mostrando kg y bto. Un rótulo que nombra una unidad y muestra otra se cree.
  const FUENTE = readFileSync(join(__dirname, 'compras-pedido-real.component.ts'), 'utf8');

  it('⛔ ningún total ni «ya requisado» lleva «cj» fijo', () => {
    expect(FUENTE).not.toMatch(/sumCajas\(r\) \| number:'1\.0-1' \}\} cj/);
    expect(FUENTE).not.toMatch(/ya requisado \{\{ pq\.cajas \| number:'1\.0-1' \}\} cj/);
    expect(FUENTE).not.toMatch(/prodTrCajas\(r\.product_id\) \| number:'1\.0-1' \}\} cj/);
    expect(FUENTE).not.toMatch(/Σ Ped\.<br\/>cajas/);
  });

  it('el total por proveedor sólo suma cuando todos comparten unidad (cajas + kilos no es un número)', () => {
    const c = montar(VACIO).componentInstance;
    const et = (mayor: string) => ({ mayor }) as never;
    const spy = vi.spyOn(c, 'etOf');
    spy.mockImplementation((r: { product_id: string }) => et(r.product_id === 'kg-1' ? 'kg' : 'cj'));
    const it = (pid: string) => ({ r: { product_id: pid } as never });
    expect(c.unidadComun([it('a'), it('b')])).toBe('cj');
    expect(c.unidadComun([it('a'), it('kg-1')])).toBeNull();
    expect(c.unidadComun([])).toBeNull();
  });
});

describe('[PQ.73] el color dice algo o no se usa (auditoría nivel A, 2026-11-05)', () => {
  const FUENTE = readFileSync(join(__dirname, 'compras-pedido-real.component.ts'), 'utf8');
  const STRIP = readFileSync(join(__dirname, '../../../shared/components/metric-strip/metric-strip.component.ts'), 'utf8');

  it('⛔ el valor de cada fila no lleva el color de acción', () => {
    expect(FUENTE).toMatch(/\.pr-ped-on \{ color: var\(--text-main\)/);
  });

  it('⛔ la cifra en ámbar usa el tono legible (--warn-fg como texto daba 1.95:1)', () => {
    expect(STRIP).toContain('.ms-item.tone-warn .ms-v { color:var(--warn-soft-fg); }');
    expect(STRIP).not.toContain('.ms-item.tone-warn .ms-v { color:var(--warn-fg); }');
  });
});

describe('[PQ.76] las tres listas: por producto de la página, y los KPIs con el total del servidor', () => {
  // Medido el 2026-11-05 contra prod: el servidor topaba las tres listas en 500 y la pantalla sumaba
  // esos 500 como total («A traspasar» $3.5 M de $5.0 M; «Sobrestock» $9.5 M de $13.2 M).
  type Priv = {
    trTotal: { (): number | null | undefined };
    ovTotal: { (): number | null | undefined };
    urows: { (): Array<{ product_id: string; qty: number; type: string }>; set(v: unknown[]): void };
    wbRows: { set(v: unknown[]): void };
    buyRows: { set(v: unknown[]): void }; trRows: { set(v: unknown[]): void }; ovRows: { set(v: unknown[]): void };
    rebuild(): void;
    agregarEnriquecimiento(b: unknown[], t: unknown[], o: unknown[]): void;
    totTr(): number;
  };
  const tr = (pid: string, qty: number, cost = 10) => ({ product_id: pid, sku: pid, nombre: pid, to_code: '01', transfer_cajas: qty, unit_cost: cost, uxc: 1 });

  it('⛔ al cargar, pide las tres listas SÓLO para los productos de la página', () => {
    const vistos: Array<Record<string, unknown>> = [];
    const espia = (q: Record<string, unknown>) => { vistos.push(q); return of({ rows: [], total_valor: 0 }); };
    montar({ ...VACIO, rows: [] }, undefined, 'u1', { purchaseSuggestion: espia, transferSuggestion: espia, overstock: espia });
    expect(vistos).toHaveLength(3);
    // Página vacía: un id que no existe, para traer los totales sin los 500 primeros de la red.
    for (const q of vistos) expect(q['product_ids']).toEqual(['00000000-0000-0000-0000-000000000000']);
  });

  it('⛔ [PQ.171] los traspasos se piden con la MISMA selección de sucursales que el pedido', () => {
    const tras: Array<Record<string, unknown>> = [];
    const f = montar({ ...VACIO, rows: [] }, undefined, 'u1', { transferSuggestion: (q: Record<string, unknown>) => { tras.push(q); return of({ rows: [], total_valor: 0 }); } });
    const c = f.componentInstance;
    // Control: sin selección, la red entera (y el rótulo lo dice).
    expect(tras[0]['warehouse_ids']).toBeUndefined();
    expect(c.pedidoKpi().find((x) => x.label === 'A traspasar')?.sub).toContain('en toda la red');
    // El caso del reporte: el comprador eligió sus sucursales; antes la lista seguía trayendo la red.
    c.wbWarehouses = ['w-07', 'w-08'];
    c.loadWorkbook();
    expect(tras[tras.length - 1]['warehouse_ids']).toEqual(['w-07', 'w-08']);
    expect(c.pedidoKpi().find((x) => x.label === 'A traspasar')?.sub).toContain('tus sucursales');
  });

  it('⛔ [PQ.172] el sobrestock también se pide con la selección de sucursales del pedido', () => {
    const ov: Array<Record<string, unknown>> = [];
    const f = montar({ ...VACIO, rows: [] }, undefined, 'u1', { overstock: (q: Record<string, unknown>) => { ov.push(q); return of({ rows: [], total_valor: 0 }); } });
    const c = f.componentInstance;
    // Control: sin selección, la red entera (y el rótulo lo dice). Se limpia a mano: la selección se recuerda entre montajes.
    c.wbWarehouses = [];
    c.loadWorkbook();
    expect(ov[ov.length - 1]['warehouse_ids']).toBeUndefined();
    expect(c.pedidoKpi().find((x) => x.label === 'Sobrestock')?.sub).toContain('en toda la red');
    // Antes: el comprador elegía sus sucursales y el sobrestock seguía sumando la red entera.
    c.wbWarehouses = ['w-07', 'w-08'];
    c.loadWorkbook();
    expect(ov[ov.length - 1]['warehouse_ids']).toEqual(['w-07', 'w-08']);
    expect(c.pedidoKpi().find((x) => x.label === 'Sobrestock')?.sub).toContain('en tus sucursales');
  });

  it('⛔ «A traspasar» y «Sobrestock» son el total del servidor, no la suma de lo que viajó', () => {
    const c = montar(VACIO, undefined, 'u1', {
      transferSuggestion: () => of({ rows: [tr('p1', 1)], total_valor: 5049069 }),
      overstock: () => of({ rows: [], total_valor: 13233925 }),
    }).componentInstance;
    const k = c.pedidoKpi();
    expect(k.find((x) => x.label === 'A traspasar')?.value).toBe(5049069);
    expect(k.find((x) => x.label === 'Sobrestock')?.value).toBe(13233925);
  });

  it('⛔ si la lista no responde, la cifra se declara («—»), no se dibuja en 0', () => {
    const c = montar(VACIO, undefined, 'u1', { overstock: () => throwError(() => new Error('500')) }).componentInstance;
    const s = c.pedidoKpi().find((x) => x.label === 'Sobrestock');
    expect(s?.value).toBe('—');
    expect(s?.sub).toBe('no se pudo medir');
  });

  it('⛔ al paginar se AGREGA lo nuevo sin reconstruir: la cantidad de traspaso editada sobrevive', () => {
    const c = montar(VACIO).componentInstance as unknown as Priv;
    c.trRows.set([tr('p1', 4)]); c.buyRows.set([]); c.ovRows.set([]);
    c.rebuild();
    const editada = c.urows().find((u) => u.product_id === 'p1');
    if (!editada) throw new Error('sin p1');
    editada.qty = 99;   // el comprador la cambió en el desglose
    c.agregarEnriquecimiento([], [tr('p2', 3)], []);
    expect(c.urows().find((u) => u.product_id === 'p1')?.qty).toBe(99);
    expect(c.urows().map((u) => u.product_id)).toEqual(['p1', 'p2']);
  });

  it('⛔ la barra «En esta página» suma sólo los productos de la página', () => {
    const c = montar(VACIO).componentInstance as unknown as Priv;
    c.trRows.set([tr('p1', 2, 10), tr('fuera', 50, 10)]); c.buyRows.set([]); c.ovRows.set([]);
    c.rebuild();
    c.wbRows.set([{ product_id: 'p1' }]);
    expect(c.totTr()).toBe(20);
  });
});

describe('[PQ.74] el primer producto se ve al entrar (auditoría nivel A, 2026-11-05)', () => {
  // Medido en prod a 1366×768: el primer producto empezaba en y=850 y la barra fija tapa desde y=701.
  // Simulado en la página viva, estos cambios lo dejan en y=583. Aquí se cuida que no vuelvan.
  const FUENTE = readFileSync(join(__dirname, 'compras-pedido-real.component.ts'), 'utf8');

  it('⛔ las cifras de arriba caben en una fila: sin «SKUs» ni «Cobertura» (los dicen el paginador y el selector)', () => {
    const labels = montar(VACIO).componentInstance.pedidoKpi().map((k) => k.label);
    expect(labels).not.toContain('SKUs');
    expect(labels).not.toContain('Cobertura');
    expect(labels.length).toBeLessThanOrEqual(6);
  });

  it('el objetivo de cobertura queda junto a «Días de existencia» (el par «tengo N, quiero M»)', () => {
    const c = montar({ ...VACIO, totals: { pedido: 0, venta: 3000, exis: 900, venta_costo: 1500 } }).componentInstance;
    const d = c.pedidoKpi().find((k) => k.label === 'Días de existencia');
    expect(d?.sub).toMatch(/objetivo/);
  });

  it('⛔ con «cada sucursal» no hay caja de días: repetía al segmentado', () => {
    const fix = montar(VACIO);
    fix.componentInstance.coberturaSucursal = true;
    fix.detectChanges();
    expect((fix.nativeElement as HTMLElement).querySelector('.pr-cov p-inputnumber')).toBeNull();
  });

  it('⛔ sin la pastilla «unificado» y con la frescura dentro del encabezado', () => {
    const el = montar(VACIO).nativeElement as HTMLElement;
    expect(el.querySelector('.pr-badge')).toBeNull();
    expect(el.querySelector('.surf-page-head .pr-fresh')).not.toBeNull();
  });

  it('⛔ el aire entre bloques es de 8 px (16 + márgenes dejaba el primer producto bajo la barra)', () => {
    expect(FUENTE).toMatch(/\.pr-page \{ gap: \.5rem; \}/);
    expect(FUENTE).toMatch(/\.pr-filters \{[^}]*margin-bottom: 0;/);
  });
});

describe('[PQ.76] una cifra no medida se PINTA como «—», no como 0', () => {
  it('⛔ con la lista caída, el strip muestra el guion y no un cero', () => {
    const fix = montar(VACIO, undefined, 'u1', { overstock: () => throwError(() => new Error('500')) });
    fix.detectChanges();
    const items = [...(fix.nativeElement as HTMLElement).querySelectorAll('.ms-item')].map((e) => (e.textContent || '').replace(/\s+/g, ' ').trim());
    const sob = items.find((t) => t.startsWith('Sobrestock'));
    expect(sob).toBeDefined();
    expect(sob).toContain('—');
    expect(sob).toContain('no se pudo medir');
    expect(sob).not.toMatch(/\$\s?0\b|\b0\b/);
  });
});

describe('[PQ.79] lo que ninguna sucursal pudo calcular se pinta «—», no 0', () => {
  // Caso real (2026-11-05, 59059 NARANJA BOLI CHICO): las 5 sucursales con peldaño en contra y el
  // renglón decía «0 cj · $0 · Exist. red 0», y el Total del desglose «0 / 0», con 939 paquetes.
  const celda = (exis: number, nat: number) => ({ cc: 186.21, mx: 1, nat, rop: 1, vta: 0.5, exis, natu: 'PAQ', rung: 'x1_inflada', tran: 0 });
  const R59 = {
    product_id: 'p-59059', sku: '59059', nombre: 'NARANJA BOLI CHICO /20', supplier_id: 's-1', supplier_name: 'OSWALDO PEREZ ARIAS',
    uxc: '20', caja_cost: '186.21', cells: { '01': celda(1.4, 27), '03': celda(45.3, 905), '08': celda(0.2, 3) },
    almacenes_sin_pedido: 3, almacenes_sin_valuar: 3, suma_pedido_cajas: null, pedido_valor: null, valor_exis: null, signals: null,
  };
  const fila0 = (fix: { nativeElement: HTMLElement }) => fix.nativeElement.querySelector('.pr-wb-tbl > tbody > tr') as HTMLElement;

  it('⛔ con TODAS las sucursales sin calcular, Σ Ped., $ Pedido y Exist. red dicen «—»', () => {
    const fix = montar({ ...VACIO, total: 1, rows: [R59] });
    fix.detectChanges();
    const c = fix.componentInstance;
    expect(c.sinCalcular(R59 as never)).toBe(true);
    const tds = [...fila0(fix).querySelectorAll('td')].map((td) => (td.textContent || '').replace(/\s+/g, ' ').trim());
    // Σ Ped., $ Pedido y Exist. red son las tres celdas después del producto.
    expect(tds.slice(1, 4)).toEqual(['—', '—', '—']);
    expect(c.sinCalcularTitle(R59 as never)).toMatch(/Ninguna de las 3 sucursales/);
  });

  it('con UNA sucursal calculada vuelve el número (la suma parcial lleva su triángulo)', () => {
    const r = { ...R59, cells: { ...R59.cells, '05': { ...celda(2, 40), rung: null } }, almacenes_sin_valuar: 3 };
    // El desglose sale de los renglones CARGADOS en la pantalla, no del objeto que se pasa.
    const c = montar({ ...VACIO, total: 1, rows: [r] }).componentInstance;
    expect(c.branchBuys(r as never)).toHaveLength(4);
    expect(c.sinCalcular(r as never)).toBe(false);
    expect(c.exisRed(r as never)).toBe(2);
    expect(c.sinCalcularTitle(r as never)).toMatch(/3 de 4 sucursales no/);
  });
});

describe('[PQ.80] con el peldaño en contra no hay sugerido, pero SÍ se puede pedir a mano', () => {
  // Edgar, 2026-11-05: «si necesito pedir el boli naranja no me deja». Una entrada mal capturada en
  // 8 Esquinas (800 paq por 40) dejaba el renglón entero en «—» en las 5 sucursales.
  const celda = (exis: number, nat: number) => ({ cc: 186.21, mx: 1, nat, rop: 1, vta: 0.5, exis, natu: 'PAQ', rung: 'x1_inflada', tran: 0 });
  const R = {
    product_id: 'p-80', sku: '59059', nombre: 'NARANJA BOLI CHICO /20', supplier_id: 's-1', supplier_name: 'DEMO',
    uxc: '20', caja_cost: '186.21', cells: { '01': celda(1.4, 27), '08': celda(0.2, 3) },
    almacenes_sin_pedido: 2, almacenes_sin_valuar: 2, signals: null,
  };

  it('⛔ el desglose abierto trae el campo para pedir en una sucursal con ⚠', () => {
    const fix = montar({ ...VACIO, total: 1, rows: [R] });
    fix.detectChanges();
    const c = fix.componentInstance;
    c.toggleRow(R as never);
    fix.detectChanges();
    const inputs = (fix.nativeElement as HTMLElement).querySelectorAll('.pr-dx-c-ped input.pr-qty');
    expect(inputs.length).toBe(2);
  });

  it('lo capturado cuenta (sin sugerido inventado) y el total deja de ser «—»', () => {
    const c = montar({ ...VACIO, total: 1, rows: [R] }).componentInstance;
    const b = c.branchBuys(R as never).find((x) => x.code === '08')!;
    expect(c.qtyOf(R as never, b)).toBe(0);                 // sin sugerido: no se inventa
    expect(c.pedidoSinCalcular(R as never)).toBe(true);
    c.setDispOf(R as never, b, 3 * c.bFactor(R as never, b)); // 3 cajas, en la unidad de captura
    expect(c.qtyOf(R as never, b)).toBeCloseTo(3);
    expect(c.sinCalcular(R as never)).toBe(true);           // la existencia sigue sin medirse
    expect(c.pedidoSinCalcular(R as never)).toBe(false);    // lo pedido es un hecho
    expect(c.sumValor(R as never)).toBeCloseTo(3 * 186.21);
  });

  it('el renglón dice por qué no hay sugerido y que se pide a mano', () => {
    const c = montar({ ...VACIO, total: 1, rows: [R] }).componentInstance;
    const b = c.branchBuys(R as never)[0];
    expect(c.branchFlags(b)).toEqual(['sin sugerido · pide a mano']);
  });
});

describe('[PQ.129] el traspaso junto a lo que se pide: en la lista y en el renglón de «Pedir»', () => {
  // Pedido del PM (2026-11-17): «la accesibilidad a los traspasos es muy complicada, necesito verlo en la
  // interfaz principal junto a lo que pediré». Antes: abrir el producto y pulsar «Traspasos (n)» —otra
  // tabla, en otra unidad— para ver o cambiar un traspaso.
  const FILA = {
    product_id: 'p-tr', sku: '70056', nombre: 'MAZAPAN /16', supplier_id: 's-1', supplier_name: 'LA ROSA',
    uxc: 16, caja_cost: 100, transito_cajas: '0', fill_rate: null, signals: null,
    cells: {
      '01': { vta: 100, exis: 80, ped: 10, cc: 100 },
      '04': { vta: 3, exis: 1, ped: 1, cc: 100 },
      '03': { vta: 20, exis: 19, ped: 2, cc: 100 },
    },
  };
  const WB = { ...VACIO, total: 1, rows: [FILA] };
  const tras = (to: string, from: string, cajas: number) => ({
    product_id: 'p-tr', sku: '70056', nombre: 'x', to_code: to, from_code: from, uxc: 16, unit_cost: 100, transfer_cajas: cajas, deficit_cajas: cajas,
  });
  const TRAS = { rows: [tras('04', '01', 1), tras('03', '01', 1)], total_valor: 200 };
  const fila = () => FILA as never;
  const sucOf = (c: ComprasPedidoRealComponent, code: string) => c.branchBuys(fila()).find((b) => b.code === code)!;
  const limpiar = () => { try { localStorage.clear(); } catch { /* jsdom */ } };

  it('la lista dice cuánto llega por traspaso, en la columna que sigue a «$ Pedido» (sin abrir nada)', () => {
    limpiar();
    const f = montar(WB, undefined, 'u1', { transferSuggestion: () => of(TRAS) });
    f.detectChanges();
    const el = f.nativeElement as HTMLElement;
    const ths = [...el.querySelectorAll('.pr-wb-tbl thead th')].map((t) => (t.textContent || '').replace(/\s+/g, ' ').trim());
    expect(ths[ths.indexOf('$ Pedido con impuestos') + 1]).toBe('Traspaso');
    expect(f.componentInstance.trasFilaEstado(fila())).toBe('hay');
    expect((el.querySelector('.pr-tra-col')?.textContent || '').replace(/\s+/g, ' ').trim()).toBe('+2 cj');
    expect(f.componentInstance.trasFilaTitle(fila())).toContain('Yurécuaro recibe 1 cj de Padre Hidalgo');
  });

  it('sin traspaso sugerido, «—»; ⛔ con la lista de traspasos caída, «no medido» y no «—»', () => {
    limpiar();
    expect(montar(WB, undefined, 'u1', { transferSuggestion: () => of({ rows: [], total_valor: 0 }) }).componentInstance.trasFilaEstado(fila())).toBe('nada');
    const caida = montar(WB, undefined, 'u1', { transferSuggestion: () => throwError(() => new Error('500')) });
    caida.detectChanges();
    expect(caida.componentInstance.trasFilaEstado(fila())).toBe('sin-medir');
    expect((caida.nativeElement as HTMLElement).querySelector('.pr-tra-col')?.textContent?.trim()).toBe('no medido');
  });

  it('se cambia en el renglón, en la unidad de «Pedir»: 8 piezas de una caja de 16 = media caja, y marca el producto', () => {
    limpiar();
    const c = montar(WB, undefined, 'u1', { transferSuggestion: () => of(TRAS) }).componentInstance;
    const b = sucOf(c, '04');
    const u = c.trasDe(fila(), '04')!;
    c.setUnitBranch(fila(), b, 1);                       // «Pedir» de Yurécuaro en piezas
    expect(c.trasDispOf(fila(), b, u)).toBe(16);         // 1 caja = 16 pz, en la misma unidad
    c.clearSel();
    c.setTrasDispOf(fila(), b, u, 8);
    expect(u.qty).toBe(0.5);                             // vive en CAJAS
    expect(c.prodTrCajas('p-tr')).toBe(1.5);             // la lista se mueve con lo editado
    expect(c.isSel(fila())).toBe(true);
    c.setTrasDispOf(fila(), b, u, 0);
    expect(u.qty).toBe(0);                               // 0 = no traspasar
  });

  it('la tabla aparte queda sólo para lo que no cabe en el renglón (sucursal fuera del desglose o dos orígenes)', () => {
    limpiar();
    expect(montar(WB, undefined, 'u1', { transferSuggestion: () => of(TRAS) }).componentInstance.trasFueraDeTabla(fila())).toBe(0);
    const fuera = montar(WB, undefined, 'u1', { transferSuggestion: () => of({ rows: [...TRAS.rows, tras('09', '01', 2)], total_valor: 400 }) }).componentInstance;
    expect(fuera.trasFueraDeTabla(fila())).toBe(1);
    const dos = montar(WB, undefined, 'u1', { transferSuggestion: () => of({ rows: [tras('04', '01', 1), tras('04', '03', 1)], total_valor: 200 }) }).componentInstance;
    expect(dos.trasDe(fila(), '04')).toBeNull();          // dos orígenes: no hay UN número que editar
    expect(dos.trasFueraDeTabla(fila())).toBe(2);
    const f = montar(WB, undefined, 'u1', { transferSuggestion: () => of({ rows: [...TRAS.rows, tras('09', '01', 2)], total_valor: 400 }) });
    f.componentInstance.toggleRow(fila());
    f.detectChanges();
    const ligas = [...(f.nativeElement as HTMLElement).querySelectorAll('.pr-dx-pie .pr-zlink')].map((x) => (x.textContent || '').trim());
    expect(ligas).toContain('Ver 1 traspaso más');
    expect(ligas.some((t) => t.startsWith('Traspasos ('))).toBe(false);
  });

  it('un producto que sólo lleva traspaso se puede marcar desde la lista', () => {
    limpiar();
    const SIN = { ...FILA, cells: { '01': { vta: 100, exis: 80, ped: 0, cc: 100 }, '04': { vta: 3, exis: 1, ped: 0, cc: 100 }, '03': { vta: 20, exis: 19, ped: 0, cc: 100 } } };
    const f = montar({ ...VACIO, total: 1, rows: [SIN] }, undefined, 'u1', { transferSuggestion: () => of(TRAS) });
    f.detectChanges();
    expect(f.componentInstance.sumCajas(SIN as never)).toBe(0);
    const chk = (f.nativeElement as HTMLElement).querySelector('tr.pr-wb-row input.pr-chk') as HTMLInputElement;
    expect(chk.disabled).toBe(false);
  });

  it('⛔ Enter en un traspaso va al traspaso de abajo, y en «Pedir» al «Pedir» de abajo: no se mezclan', () => {
    limpiar();
    const orig = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'offsetParent');
    Object.defineProperty(HTMLElement.prototype, 'offsetParent', { configurable: true, get() { return (this as HTMLElement).parentNode; } });
    try {
      const f = montar(WB, undefined, 'u1', { transferSuggestion: () => of(TRAS) });
      f.componentInstance.toggleRow(fila());
      f.detectChanges();
      document.body.appendChild(f.nativeElement);
      const el = f.nativeElement as HTMLElement;
      const tr = [...el.querySelectorAll<HTMLInputElement>('input.pr-qty-tr')];
      const ped = [...el.querySelectorAll<HTMLInputElement>('.pr-dx-tbl input.pr-qty')];
      expect(tr.length).toBe(2);
      expect(ped.length).toBe(3);
      tr[0].focus(); tr[0].dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
      expect(document.activeElement).toBe(tr[1]);
      ped[0].focus(); ped[0].dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
      expect(document.activeElement).toBe(ped[1]);
      f.nativeElement.remove();
    } finally {
      if (orig) Object.defineProperty(HTMLElement.prototype, 'offsetParent', orig);
    }
  });

  it('[PQ.129.2] Ctrl+→ cruza del traspaso al «Pedir» de SU renglón, Ctrl+← regresa, y → solo sigue sumando', () => {
    limpiar();
    const orig = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'offsetParent');
    Object.defineProperty(HTMLElement.prototype, 'offsetParent', { configurable: true, get() { return (this as HTMLElement).parentNode; } });
    try {
      const f = montar(WB, undefined, 'u1', { transferSuggestion: () => of(TRAS) });
      f.componentInstance.toggleRow(fila());
      f.detectChanges();
      document.body.appendChild(f.nativeElement);
      const el = f.nativeElement as HTMLElement;
      const tra = el.querySelector<HTMLInputElement>('input.pr-qty-tr')!;
      const suPedir = tra.closest('tr')!.querySelector<HTMLInputElement>('input.pr-qty')!;
      expect(suPedir).toBeTruthy();
      tra.focus(); tra.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', ctrlKey: true, bubbles: true }));
      expect(document.activeElement).toBe(suPedir);
      suPedir.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', ctrlKey: true, bubbles: true }));
      expect(document.activeElement).toBe(tra);
      const antes = Number(tra.value);
      tra.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
      expect(document.activeElement).toBe(tra);                    // → solo no se mueve:
      expect(Number(tra.value)).toBe(Math.floor(antes) + 1);       // suma uno (RA-PRO.57)
      // Y la pantalla lo dice: el renglón de teclas sale sólo porque hay cajas de traspaso.
      expect(el.querySelector('.pr-teclas')?.textContent).toContain('entre Traspaso y Pedir');
      f.nativeElement.remove();
    } finally {
      if (orig) Object.defineProperty(HTMLElement.prototype, 'offsetParent', orig);
    }
  });

  it('[PQ.129.2] sin traspaso en el renglón no se ofrece la tecla (ni el aviso)', () => {
    limpiar();
    const f = montar(WB, undefined, 'u1', { transferSuggestion: () => of({ rows: [], total_valor: 0 }) });
    f.componentInstance.toggleRow(fila());
    f.detectChanges();
    const el = f.nativeElement as HTMLElement;
    expect(el.querySelector('.pr-teclas')).toBeNull();
    const ped = el.querySelector<HTMLInputElement>('.pr-dx-tbl input.pr-qty')!;
    expect(ped.getAttribute('aria-keyshortcuts')).not.toContain('Control');
  });
});
