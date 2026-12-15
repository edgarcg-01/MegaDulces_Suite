import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { of, throwError } from 'rxjs';
import type { PresaleReviewDetail, PresaleReviewInboxResponse, PresaleReviewInboxRow } from '@megadulces/contracts';
import { AlmacenRevisionPreventaComponent } from './almacen-revision-preventa.component';
import { PresaleReviewService } from '../presale-review.service';
import { UsoService } from '../../../core/services/uso.service';
import { AuthService } from '../../../core/services/auth.service';
import { EtiquetaPedidoService } from '../etiqueta-pedido.service';

/**
 * `[MCP.51]` Al darle «revisado», la etiqueta del pedido (QR + barras) sale SOLA, sin tocar «Etiqueta»
 * (el dev, 2026-12-14: «sale el ticket, sale el QR»). El botón «Etiqueta» sigue para reimprimir.
 */
const fila = (p: Partial<PresaleReviewInboxRow> = {}): PresaleReviewInboxRow => ({
  order_id: 'o-carm', code: 'PD-2026-00138', customer_name: 'ABARROTES CARMELITA', seller_name: 'Vendedor PH',
  warehouse_name: 'Padre Hidalgo', requested_delivery_date: '2026-10-29', lines: 2, total: 380,
  finished: { user_id: 's1', name: 'Juan Surtidor', at: '2026-10-29T16:00:00.000Z' },
  pick_outcome: 'completo', state: 'por_revisar', reviewed: null, group_code: null, instructions: null, ...p,
});
const BANDEJA = (): PresaleReviewInboxResponse => ({ today: '2026-10-29', pending: 1, truncated: false, scope: 'propios', data: [fila()] });
const DETALLE = (): PresaleReviewDetail => ({
  order: fila(),
  lines: [
    { key: 'l1', product_id: 'p1', product_name: 'PALETA PAYASO GRANDE', sku: '44340', unit: 'CJA', factor: 24, ordered: 1, picked: 1, restorable: true, stock: { state: 'con_existencia', qty: 14, checked_at: null } },
    { key: 'l2', product_id: 'p2', product_name: 'CHICLE BOTANERO', sku: '55100', unit: 'PAQ', factor: 10, ordered: 2, picked: 2, restorable: true, stock: { state: 'con_existencia', qty: 65, checked_at: null } },
  ],
});
const YA_REVISADO = (quien: string): PresaleReviewDetail => {
  const d = DETALLE();
  return { ...d, order: { ...d.order, state: 'revisado', reviewed: { user_id: quien, name: 'María Cajera', at: '2026-10-29T16:30:00.000Z' } } };
};

describe('AlmacenRevisionPreventaComponent · la etiqueta sale sola al revisar (MCP.51)', () => {
  let fix: ComponentFixture<AlmacenRevisionPreventaComponent>;
  let api: Record<'inbox' | 'detail' | 'finish' | 'search', ReturnType<typeof vi.fn>>;
  let etq: { imprimir: ReturnType<typeof vi.fn> };

  const el = (): HTMLElement => fix.nativeElement as HTMLElement;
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
  const teclear = (t: string): void => {
    const c = el().querySelector('#rv-conteo') as HTMLInputElement;
    c.value = t; c.dispatchEvent(new Event('input')); fix.detectChanges();
    c.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' })); fix.detectChanges();
  };
  const contarTodo = (): void => { buscar('44340'); teclear('1'); buscar('55100'); teclear('2'); };

  async function montar(): Promise<void> {
    try { localStorage.clear(); } catch { /* sin almacenamiento */ }
    api = {
      inbox: vi.fn(() => of(BANDEJA())),
      detail: vi.fn(() => of(DETALLE())),
      finish: vi.fn(() => of({ order_id: 'o-carm', review: { lines: [], total_before: 380, total_after: 380 } })),
      search: vi.fn((q: string) => of({ q, data: [], truncated: false })),
    };
    etq = { imprimir: vi.fn(() => Promise.resolve('con_liga')) };
    await TestBed.configureTestingModule({
      imports: [AlmacenRevisionPreventaComponent],
      providers: [
        provideRouter([]), { provide: PresaleReviewService, useValue: api }, { provide: UsoService, useValue: { reportarIncidente: vi.fn() } },
        { provide: EtiquetaPedidoService, useValue: etq },
        { provide: AuthService, useValue: { user: () => ({ sub: 'c1' }) } },
      ],
    }).compileComponents();
    fix = TestBed.createComponent(AlmacenRevisionPreventaComponent);
    fix.detectChanges();
    await fix.whenStable();
    await TestBed.inject(Router).navigate([], { queryParams: { pedido: 'o-carm' } });
    fix.detectChanges();
  }

  afterEach(() => TestBed.resetTestingModule());

  it('⭐ al terminar la revisión sale la etiqueta del pedido revisado, sin tocar «Etiqueta»', async () => {
    await montar();
    expect(etq.imprimir).not.toHaveBeenCalled();
    contarTodo();
    clic('Terminar y seguir con el siguiente');
    expect(api.finish).toHaveBeenCalledTimes(1);
    expect(etq.imprimir).toHaveBeenCalledTimes(1);
    expect(etq.imprimir).toHaveBeenCalledWith(
      expect.objectContaining({ folio: 'PD-2026-00138', cliente: 'ABARROTES CARMELITA', vendedor: 'Vendedor PH', productos: 2 }), expect.any(Function));
  });

  it('NEGATIVO: si el servidor rechaza el cierre (y no quedó revisado), no sale ninguna etiqueta', async () => {
    await montar();
    api.finish.mockReturnValueOnce(throwError(() => ({ status: 400, error: { message: 'Falta el motivo.' } })));
    contarTodo();
    clic('Terminar y seguir con el siguiente');
    expect(api.finish).toHaveBeenCalledTimes(1);
    expect(etq.imprimir).not.toHaveBeenCalled();
  });

  it('se perdió la respuesta pero el primer toque fue SUYO: la etiqueta sale al releer', async () => {
    await montar();
    api.finish.mockReturnValueOnce(throwError(() => ({ status: 409, error: { message: 'Ya lo revisaste.' } })));
    api.detail.mockReturnValueOnce(of(YA_REVISADO('c1')));
    contarTodo();
    clic('Terminar y seguir con el siguiente');
    expect(etq.imprimir).toHaveBeenCalledTimes(1);
  });

  it('NEGATIVO: si lo revisó OTRA caja, aquí no se imprime (la imprimió esa caja)', async () => {
    await montar();
    api.finish.mockReturnValueOnce(throwError(() => ({ status: 409, error: { message: 'Ya lo revisó María Cajera.' } })));
    api.detail.mockReturnValueOnce(of(YA_REVISADO('otra')));
    contarTodo();
    clic('Terminar y seguir con el siguiente');
    expect(api.finish).toHaveBeenCalledTimes(1);
    expect(etq.imprimir).not.toHaveBeenCalled();
  });
});
