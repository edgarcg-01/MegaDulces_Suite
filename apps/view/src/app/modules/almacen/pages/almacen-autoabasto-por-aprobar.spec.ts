import { TestBed } from '@angular/core/testing';
import { provideZonelessChangeDetection } from '@angular/core';
import { provideRouter } from '@angular/router';
import { of, throwError } from 'rxjs';
import { vi } from 'vitest';
import type { AutoabastoPedidoGrupo, AutoabastoPedidoLinea, AutoabastoPedidoResponse, AutoabastoVieneDoc } from '@megadulces/contracts';
import { AlmacenAutoabastoComponent } from './almacen-autoabasto.component';
import { AutoabastoService } from '../autoabasto.service';
import { AuthService } from '../../../core/services/auth.service';
import { CONTEXT_HELP } from '../../../shared/context-help/context-help.dictionary';

/**
 * `[PQ.198]` En Autoabasto, lo que Compras planeó y todavía no aprueba va aparte de lo aprobado: no es una
 * decisión, y no tiene por qué esperar «al terminar el día siguiente». Los andamios son los de
 * `almacen-autoabasto.component.spec.ts`, copiados: aquélla es una prueba de `main` y no se toca.
 */
class ResizeObserverStub { observe(): void { /* */ } unobserve(): void { /* */ } disconnect(): void { /* */ } }
(globalThis as { ResizeObserver?: unknown }).ResizeObserver ??= ResizeObserverStub;

const doc = (p: Partial<AutoabastoVieneDoc>): AutoabastoVieneDoc => ({
  tipo: 'embarque', origen: '00', serie: 2, folio: '0001', estado: 'EMBARCADO', fecha: '2026-10-21', dias: 1, renglones: 4, monto: 1000, se_resta: true, ...p,
});
const linea = (p: Partial<AutoabastoPedidoLinea> = {}): AutoabastoPedidoLinea => ({
  product_id: 'p-1', sku: '70056', nombre: 'MAZAPÁN', venta_30d: 10, existencia: 2, objetivo: 12, falta: 10,
  ya_pedido: 2, atorado: 0, negado_30d: 0, en_camino: 3, planeado_compras: 0, pedido_sucursal: 0, falta_neta: 5,
  a_pedir: { cantidad: 5, unidad: 'cj', factor: 16, cantidad_base: 80, regla: 'cajas' } as never,
  ajuste: null, valor: 100, costo_base: 1, posicion: 'bajo_minimo', minimo_menor: 'no_aplica' as never, valor_menor: null,
  estado: 'sin_pedir', surte: { tipo: 'matriz', clave: '00', nombre: '00' },
  diagnostico: { min_stock: 1, reorder_point: 3, max_stock: 12, oc_en_camino: 0, venta_diaria: 0.4, next_due_date: null,
    lead_time_days: null, cadence_days: null, abc_class: null, rung_veredicto: null, sales_rank: 3 },
  ...p,
});
const grupo = (lineas: AutoabastoPedidoLinea[], p: Partial<AutoabastoPedidoGrupo> = {}): AutoabastoPedidoGrupo => ({
  tipo: 'matriz', clave: '00', nombre: '00', lineas, renglones_a_pedir: lineas.length, total_cajas: 5, renglones_sin_caja: 0,
  total_valor: 100, sin_valuar: 0, minimo_cajas: null, minimo_valor: null, ...p,
});
const RESP = (docs: AutoabastoVieneDoc[] = [], extra: Partial<AutoabastoPedidoResponse> = {}): AutoabastoPedidoResponse => ({
  almacen: { id: 'w-01', code: '01', name: 'Padre Hidalgo' }, fecha_mx: '2026-10-22', hora_mx: '13:00', cobertura_dias: 15,
  ventana_ya_pedido_dias: 7, ventana_negado_dias: 30, ventana_en_camino_dias: 7,
  viene: { documentos: docs, renglones_sin_unidad: 0 },
  grupos: [grupo([linea()])],
  pedidos_medidos: true, pedido_id: null, puede_ajustar: false, guardado_disponible: true, posiciones: ['agotado', 'bajo_minimo'] as never,
  ...extra,
});
const UNO = [{ id: 'w-01', code: '01', name: 'Padre Hidalgo', purchase_zone: null, is_purchase_hub: false }];

function montar(resp: AutoabastoPedidoResponse, extra: Record<string, unknown> = {}, warehouses = UNO) {
  const pedidos: string[] = [];
  TestBed.resetTestingModule();
  TestBed.configureTestingModule({
    imports: [AlmacenAutoabastoComponent],
    providers: [
      provideZonelessChangeDetection(), provideRouter([]),
      { provide: AutoabastoService, useValue: {
        filtros: () => of({ warehouses }),
        pedido: (id: string) => { pedidos.push(id); return of(resp); }, abrirPedido: () => of(null),
        // `[AB.PM.4]` El bloque «Pedir algo a mano» lee lo que lleva el borrador a mano; vacío por default.
        mano: () => of({ pedido_id: null, renglones: [], grupos: [], viene_medido: true }), ...extra,
      } },
      { provide: AuthService, useValue: { user: () => ({ sub: 'u1', username: 'u1', permissions: {} }), token: () => null } },
    ],
  });
  const f = TestBed.createComponent(AlmacenAutoabastoComponent);
  f.detectChanges();
  return { f, c: f.componentInstance, pedidos };
}
/** `[AB.42]` «Lo que te va a llegar» arranca cerrado: abre la lista de documentos. */
const abrirViene = <M extends ReturnType<typeof montar>>(m: M): M => { m.c.verTodoViene.set(true); m.f.detectChanges(); return m; };
const texto = (f: ReturnType<typeof montar>['f']) => ((f.nativeElement as HTMLElement).textContent || '').replace(/\s+/g, ' ');

describe('[PQ.198] Autoabasto — lo que Compras tiene por aprobar', () => {
  const plan = (estado: string, folio: string) => doc({ tipo: 'plan', estado, folio, se_resta: false, origen: '00' });

  it('lo aprobado y lo por aprobar se cuentan aparte, y cada documento dice cuál es', () => {
    const { f, c } = abrirViene(montar(RESP([plan('PLANEADO', 'RQ-1'), plan('POR APROBAR', 'RQ-2'), plan('POR APROBAR', 'RQ-3')])));
    expect(c.viene()!.planes).toBe(1);
    expect(c.viene()!.planesPorAprobar).toBe(2);
    const t = texto(f);
    expect(t).toContain('1 requisición de Compras sin llegar a Kepler');
    expect(t).toContain('2 requisiciones de Compras por aprobar');
    expect(t).toContain('Compras todavía no lo aprueba');
    expect(t).toContain('aún no está en Kepler');
  });

  it('NEGATIVA: sin planes por aprobar no aparece su chip', () => {
    const { f, c } = abrirViene(montar(RESP([plan('PLANEADO', 'RQ-1')])));
    expect(c.viene()!.planesPorAprobar).toBe(0);
    expect(texto(f)).not.toContain('por aprobar');
  });

  it('el «Compras N» del renglón dice si ya lo decidió o si todavía no lo aprueba', () => {
    const { c } = montar(RESP());
    expect(c.planCompras(linea({ planeado_compras: 2, planeado_por_aprobar: 2 })))
      .toBe('Compras planeó mandarte 2 cajas y todavía no lo aprueba: no se resta.');
    expect(c.planCompras(linea({ planeado_compras: 3, planeado_por_aprobar: 1 })))
      .toBe('Compras ya decidió mandarte 3 cajas (1 todavía por aprobar), pero todavía no está en Kepler: no se resta hasta que exista el pedido de traspaso.');
    // NEGATIVA: sin el dato (una respuesta anterior), el texto de siempre
    expect(c.planCompras(linea({ planeado_compras: 2 })))
      .toBe('Compras ya decidió mandarte 2 cajas, pero todavía no está en Kepler: no se resta hasta que exista el pedido de traspaso.');
  });
});
