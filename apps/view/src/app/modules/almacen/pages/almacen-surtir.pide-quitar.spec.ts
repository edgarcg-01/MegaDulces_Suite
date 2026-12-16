import { ComponentFixture, TestBed } from '@angular/core/testing';
import { Component, input, output, type OnInit } from '@angular/core';
import { ActivatedRoute, convertToParamMap, provideRouter } from '@angular/router';
import { of, Subject } from 'rxjs';
import type { OrderLineRemovalRequest, PresalePickDetail, PresalePickInboxRow } from '@megadulces/contracts';
import { AlertsSocketService } from '../../dashboard/command-center/alerts-socket.service';
import { PickingService } from '../../reparto/picking.service';
import { PresalePickingService } from '../presale-picking.service';
import { AuthService } from '../../../core/services/auth.service';
import { UsoService } from '../../../core/services/uso.service';
import { EtiquetaPedidoService } from '../etiqueta-pedido.service';
import { ClientesNuevosService } from '../clientes-nuevos.service';
import { SurtirCarretaComponent } from '../components/surtir-carreta.component';
import { AlmacenSurtirComponent } from './almacen-surtir.component';

/** `[MCP.56]` Lo que el vendedor pidió quitar lo saca el SURTIDOR, que trae el carrito; no espera a la caja. */
@Component({ selector: 'app-surtir-carreta', standalone: true, template: '' })
class CarretaSustituta implements OnInit {
  readonly warehouseId = input<string>('');
  readonly waveId = input<string>('');
  readonly pedido = input<string>('');
  readonly listo = output<boolean>();
  ngOnInit(): void { this.listo.emit(true); }
}

const PEDIDO: PresalePickInboxRow = {
  order_id: 'o-1', code: 'PD-2026-90001', customer_name: 'CLIENTE PRUEBA', seller_name: 'Vendedor Prueba',
  warehouse_id: 'w-ph', warehouse_name: 'Padre Hidalgo', requested_delivery_date: '2026-12-15', bucket: 'hoy', days_late: 0,
  arrived_at: '2026-12-15T15:00:00.000Z', lines: 2, total: 100, state: 'surtiendo',
  started: { user_id: 'yo', name: 'Surtidor Prueba', at: '2026-12-15T15:10:00.000Z' }, finished: null, unseen: false,
} as PresalePickInboxRow;
const RQ: OrderLineRemovalRequest = {
  at: '2026-12-15T15:20:00.000Z', by_name: 'Vendedor Prueba', reason: 'quitar', reason_label: 'El cliente quiere quitar productos', reason_note: 'ya tiene',
};
const DETALLE = (rq: OrderLineRemovalRequest | null = null): PresalePickDetail => ({
  order: PEDIDO,
  lines: [
    { line_id: 'l1', product_id: 'p1', sku: '70001', barcode: null, product_name: 'MAZAPAN PRUEBA', qty: 3, unit: 'PAQ', factor: 1, picked: null,
      stock: { state: 'con_existencia', qty: 40, checked_at: null }, ...(rq ? { removal_request: rq } : {}) },
    { line_id: 'l2', product_id: 'p2', sku: '70002', barcode: null, product_name: 'PALETA PRUEBA', qty: 2, unit: 'PZA', factor: 1, picked: null },
  ],
} as PresalePickDetail);

describe('[MCP.56] el surtidor ve y quita lo que el vendedor pidió quitar', () => {
  let fix: ComponentFixture<AlmacenSurtirComponent>;
  let c: AlmacenSurtirComponent;
  let pv: { detail: ReturnType<typeof vi.fn>; finish: ReturnType<typeof vi.fn> } & Record<string, unknown>;
  const el = (): HTMLElement => fix.nativeElement as HTMLElement;
  const texto = (): string => el().textContent?.replace(/\s+/g, ' ') ?? '';
  const clic = (t: string): void => {
    const b = Array.from(el().querySelectorAll('button')).find((x) => (x.textContent ?? '').trim().startsWith(t));
    if (!b) throw new Error(`No hay botón «${t}»`);
    b.click();
    fix.detectChanges();
  };

  async function abrir(d: PresalePickDetail): Promise<void> {
    localStorage.clear();
    pv = {
      inbox: vi.fn(() => of({ today: '2026-12-15', counts: { hoy: 1, manana: 0, proximos: 0 }, scope: 'propios', data: [PEDIDO] })),
      routes: vi.fn(() => of({ today: '2026-12-15', data: [], scope: 'propios' })),
      start: vi.fn(() => of(PEDIDO)),
      detail: vi.fn(() => of(d)),
      finish: vi.fn(() => of({ order_id: 'o-1', outcome: 'con_faltantes', report: null })),
    };
    await TestBed.configureTestingModule({
      imports: [AlmacenSurtirComponent],
      providers: [
        provideRouter([]),
        { provide: ActivatedRoute, useValue: { snapshot: { queryParamMap: convertToParamMap({}) }, queryParamMap: of(convertToParamMap({})) } },
        { provide: PickingService, useValue: { misOlas: () => of([]), almacenesSurtido: () => of([{ id: 'w-ph', code: '01', nombre: 'Padre Hidalgo' }]),
          listaSurtidor: () => of({ sucursal: '01', desde: '2026-12-15', atorados: { count: 0, desde: null }, data: [] }) } },
        { provide: PresalePickingService, useValue: pv },
        { provide: AuthService, useValue: { user: () => ({ warehouse_code: '01', sub: 'yo' }) } },
        { provide: ClientesNuevosService, useValue: { resumen: () => of({ scope: 'propios', customers: 0, order_ids: [] }) } },
        { provide: UsoService, useValue: { reportarIncidente: vi.fn() } },
        { provide: EtiquetaPedidoService, useValue: { imprimir: vi.fn() } },
        { provide: AlertsSocketService, useValue: { connect: () => undefined, alert$: new Subject<{ type: string }>() } },
      ],
    })
      .overrideComponent(AlmacenSurtirComponent, { remove: { imports: [SurtirCarretaComponent] }, add: { imports: [CarretaSustituta] } })
      .compileComponents();
    fix = TestBed.createComponent(AlmacenSurtirComponent);
    c = fix.componentInstance;
    fix.detectChanges();
    c.surtirPedido('o-1');
    fix.detectChanges();
    expect(c.fase()).toBe('surtiendo');
  }
  afterEach(() => { vi.useRealTimers(); TestBed.resetTestingModule(); });

  it('⭐ un toque lo quita, y al terminar viaja en 0 con el motivo del vendedor', async () => {
    await abrir(DETALLE(RQ));
    expect(texto()).toContain('Pidió quitarlo Vendedor Prueba · El cliente quiere quitar productos: ya tiene');
    clic('Quitar del pedido');
    expect(texto()).toContain('Quitado');
    // Hay existencia, pero no se le pide que lo busque ni que ponga otro en su lugar: lo pidieron quitar.
    expect(el().querySelector('.sr-bodega')).toBeNull();
    expect(texto()).not.toContain('Cambiar por otro producto');
    clic('Completo');
    clic('Terminé de surtir');
    expect(pv.finish.mock.calls[0][1].lines).toEqual([
      { line_id: 'l1', picked: 0, reason: 'lo_pidio_quitar', reason_note: 'Pidió quitarlo Vendedor Prueba · El cliente quiere quitar productos: ya tiene' },
      { line_id: 'l2', picked: 2 },
    ]);
  });

  it('⭐ lo piden con el pedido ya abierto y el producto ya surtido: el aviso llega solo y no borra lo marcado', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    await abrir(DETALLE());
    clic('Completo');
    expect(texto()).not.toContain('Pidió quitarlo');
    pv.detail.mockReturnValue(of(DETALLE(RQ)));
    vi.advanceTimersByTime(30_000);
    fix.detectChanges();
    expect(texto()).toContain('Pidió quitarlo Vendedor Prueba');
    expect(c.ola()?.lines.find((l) => l.id === 'l1')?.qty_picked).toBe(3);
    clic('Quitar del pedido');
    expect(c.ola()?.lines.find((l) => l.id === 'l1')?.qty_picked).toBe(0);
    const avisar = vi.spyOn(c as unknown as { avisar: (s: string, t: string) => void }, 'avisar');
    // El vendedor se arrepiente: vuelve a ser un faltante normal, con «Corregir».
    pv.detail.mockReturnValue(of(DETALLE()));
    vi.advanceTimersByTime(30_000);
    fix.detectChanges();
    expect(texto()).not.toContain('Quitado');
    expect(texto()).toContain('Corregir');
    expect(avisar).toHaveBeenLastCalledWith('warn', 'El vendedor ya NO quiere quitar MAZAPAN PRUEBA: toca «Corregir» y súrtelo.');
  });

  it('NEGATIVO: si nadie lo pidió, no hay aviso ni botón, y «no hubo» sigue con su motivo de siempre', async () => {
    await abrir(DETALLE());
    expect(texto()).not.toContain('Quitar del pedido');
    c.noHabia(c.pendientes()[0]);
    fix.detectChanges();
    expect(texto()).toContain('No había');
    clic('Completo');
    clic('Terminé de surtir');
    expect(pv.finish.mock.calls[0][1].lines[0]).toEqual({ line_id: 'l1', picked: 0, reason: 'sin_existencia' });
  });
});
