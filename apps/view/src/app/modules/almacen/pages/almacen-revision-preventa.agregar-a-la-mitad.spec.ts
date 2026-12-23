import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { NEVER, of } from 'rxjs';
import type { PresaleReviewDetail, PresaleReviewInboxResponse, PresaleReviewInboxRow, PresaleSubstituteCandidate } from '@megadulces/contracts';
import { AlmacenRevisionPreventaComponent } from './almacen-revision-preventa.component';
import { PresaleReviewService } from '../presale-review.service';
import { AlmacenPreventaService } from '../almacen-preventa.service';
import { UsoService } from '../../../core/services/uso.service';
import { AuthService } from '../../../core/services/auth.service';
import { PermissionsService } from '../../../core/services/permissions.service';
import { EtiquetaPedidoService } from '../etiqueta-pedido.service';

/**
 * `[MCP.77]` D1 a la mitad (el dev, 2026-12-21): el cliente pide algo más mientras la cajera revisa. Lo escanea, la pantalla
 * dice que no es del pedido y ofrece agregarlo ahí mismo, sin esperar al final. Lo agregado viaja al terminar.
 */
const fila = (p: Partial<PresaleReviewInboxRow> = {}): PresaleReviewInboxRow => ({
  order_id: 'o-carm', code: 'PD-2026-00138', customer_name: 'ABARROTES CARMELITA', seller_name: 'Vendedor PH',
  warehouse_name: 'Padre Hidalgo', requested_delivery_date: '2026-10-29', lines: 2, total: 380,
  finished: { user_id: 's1', name: 'Juan Surtidor', at: '2026-10-29T16:00:00.000Z' },
  pick_outcome: 'completo', state: 'por_revisar', reviewed: null, group_code: null, instructions: null, ...p,
});
const bandeja = (data: PresaleReviewInboxRow[]): PresaleReviewInboxResponse => ({ today: '2026-10-29', pending: data.length, truncated: false, scope: 'propios', data });
const DETALLE = (): PresaleReviewDetail => ({
  order: fila(),
  lines: [
    { key: 'l1', product_id: 'p1', product_name: 'PALETA PAYASO GRANDE', sku: '44340', unit: 'CJA', factor: 24, ordered: 1, picked: 1, restorable: true, stock: { state: 'con_existencia', qty: 14, checked_at: null } },
    { key: 'l2', product_id: 'p2', product_name: 'CHICLE BOTANERO', sku: '55100', unit: 'PAQ', factor: 10, ordered: 2, picked: 2, restorable: true, stock: { state: 'con_existencia', qty: 65, checked_at: null } },
  ],
});
const CODIGO = '7509999999999';
const MAZAPAN: PresaleSubstituteCandidate = {
  product_id: 'p9', sku: '90001', product_name: 'MAZAPAN GIGANTE', units: [{ unit: 'PZA', factor: 1, price: 4.5 }],
  stock_qty: 40, stock_state: 'con_existencia', match: 'busqueda',
};

describe('AlmacenRevisionPreventaComponent · agregar a la mitad de la revisión [MCP.77]', () => {
  let fix: ComponentFixture<AlmacenRevisionPreventaComponent>;
  let api: Record<'inbox' | 'detail' | 'finish' | 'search' | 'addCandidates', ReturnType<typeof vi.fn>>;

  const el = (): HTMLElement => fix.nativeElement as HTMLElement;
  const texto = (): string => (el().textContent ?? '').replace(/\s+/g, ' ');
  const boton = (t: string): HTMLButtonElement | undefined =>
    Array.from(el().querySelectorAll('button')).find((b) => (b.textContent ?? '').replace(/\s+/g, ' ').includes(t)) as HTMLButtonElement | undefined;
  const clic = (t: string): void => {
    const b = boton(t);
    if (!b) throw new Error(`no hay botón «${t}»`);
    b.click();
    fix.detectChanges();
  };
  const buscar = (t: string): void => {
    const c = el().querySelector('#rv-scan-in') as HTMLInputElement;
    c.value = t;
    c.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
    fix.detectChanges();
  };
  const teclear = (sel: string, t: string, enter = true): void => {
    const c = el().querySelector(sel) as HTMLInputElement;
    c.value = t; c.dispatchEvent(new Event('input')); fix.detectChanges();
    if (enter) { c.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' })); fix.detectChanges(); }
  };

  beforeEach(async () => {
    try { localStorage.clear(); } catch { /* sin almacenamiento */ }
    vi.spyOn(PermissionsService.prototype, 'hasExplicit').mockReturnValue(false);
    api = {
      inbox: vi.fn(() => of(bandeja([fila()]))),
      detail: vi.fn(() => of(DETALLE())),
      finish: vi.fn(() => of({ order_id: 'o-carm', review: { lines: [], total_before: 380, total_after: 393.5 } })),
      search: vi.fn((q: string) => of({ q, data: [], truncated: false })),
      addCandidates: vi.fn((_o: string, q: string) => of({ q, data: [MAZAPAN] })),
    };
    await TestBed.configureTestingModule({
      imports: [AlmacenRevisionPreventaComponent],
      providers: [
        provideRouter([]), { provide: PresaleReviewService, useValue: api }, { provide: UsoService, useValue: { reportarIncidente: vi.fn() } },
        { provide: EtiquetaPedidoService, useValue: { imprimir: vi.fn(() => Promise.resolve('con_liga')), armar: vi.fn() } },
        { provide: AlmacenPreventaService, useValue: { keplerTicketPreview: vi.fn(() => NEVER), keplerTicketCharge: vi.fn(() => NEVER) } },
        { provide: AuthService, useValue: { user: () => ({ sub: 'c1' }) } },
      ],
    }).compileComponents();
    fix = TestBed.createComponent(AlmacenRevisionPreventaComponent);
    fix.detectChanges();
    await fix.whenStable();
    await TestBed.inject(Router).navigate([], { queryParams: { pedido: 'o-carm' } });
    fix.detectChanges();
  });

  afterEach(() => { TestBed.resetTestingModule(); vi.restoreAllMocks(); });

  it('⭐ lo escaneado que no es del pedido se agrega ahí mismo y viaja al terminar', async () => {
    buscar(CODIGO);
    expect(texto()).toContain('agrégalo si el cliente lo quiere');
    expect(texto()).toContain('Producto 1 de 2');
    clic('El cliente lo quiere: agregarlo al pedido');
    // Se busca lo leído, sin volver a escanear; el código de barras único se elige solo y pide la cantidad.
    expect(api.addCandidates).toHaveBeenCalledWith('o-carm', CODIGO);
    expect(el().querySelector('#rv-ag-conteo')).not.toBeNull();
    expect(texto()).toContain('Producto 1 de 2');
    teclear('#rv-ag-conteo', '3');
    expect(texto()).toContain('Se agrega al pedido:');
    expect(texto()).toContain('MAZAPAN GIGANTE');

    // La revisión sigue donde iba.
    buscar('44340'); teclear('#rv-conteo', '1');
    buscar('55100'); teclear('#rv-conteo', '2');
    clic('Terminar y seguir con el siguiente');
    expect(api.finish).toHaveBeenCalledTimes(1);
    expect(api.finish.mock.calls[0][1].additions).toEqual([
      expect.objectContaining({ product_id: 'p9', quantity: 3, qty_unit: 'PZA', identified_by: 'codigo' }),
    ]);
  });

  it('sin «Agregar» abierto ni nada agregado, a la mitad no aparece el bloque', () => {
    expect(el().querySelector('#rv-ag-q')).toBeNull();
    expect(boton('Agregar un producto')).toBeUndefined();
  });
});
