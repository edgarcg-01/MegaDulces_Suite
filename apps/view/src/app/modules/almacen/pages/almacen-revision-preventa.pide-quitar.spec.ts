import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { of } from 'rxjs';
import type { OrderLineRemovalRequest, PresaleReviewDetail, PresaleReviewInboxResponse, PresaleReviewInboxRow } from '@megadulces/contracts';
import { NOTA_MOTIVO_MAX } from '@megadulces/contracts';
import { AlmacenRevisionPreventaComponent } from './almacen-revision-preventa.component';
import { PresaleReviewService } from '../presale-review.service';
import { UsoService } from '../../../core/services/uso.service';
import { AuthService } from '../../../core/services/auth.service';
import { EtiquetaPedidoService } from '../etiqueta-pedido.service';
import { motivoAlQuitar, textoPideQuitar } from '../revision-caja';

/**
 * `[MCP.56]` El vendedor pidió quitar un producto con el surtido ya empezado. La cajera lo ve en el renglón (quién y
 * por qué), lo cuenta y lo quita con «Quitar del pedido»; lo que dijo el vendedor viaja como nota del motivo.
 */
const RQ: OrderLineRemovalRequest = {
  at: '2026-12-15T16:00:00.000Z', by_name: 'Vendedora Prueba', reason: 'quitar',
  reason_label: 'El cliente quiere quitar productos', reason_note: 'ya tiene de la semana pasada',
};

describe('pedir quitar · lo puro', () => {
  it('el texto dice quién, el motivo y la nota; sin nombre ni nota también se lee', () => {
    expect(textoPideQuitar(RQ)).toBe('Pidió quitarlo Vendedora Prueba · El cliente quiere quitar productos: ya tiene de la semana pasada');
    expect(textoPideQuitar({ ...RQ, by_name: null, reason_note: null })).toBe('El vendedor pidió quitarlo · El cliente quiere quitar productos');
    expect(textoPideQuitar(null)).toBe('');
  });
  it('el motivo al quitar: «lo pidió quitar» con lo del vendedor como nota, sin pasar del tope', () => {
    expect(motivoAlQuitar(RQ, NOTA_MOTIVO_MAX)).toEqual({ reason: 'lo_pidio_quitar', note: textoPideQuitar(RQ) });
    expect(motivoAlQuitar(null, NOTA_MOTIVO_MAX)).toEqual({ reason: 'lo_pidio_quitar', note: '' });
    expect(motivoAlQuitar({ ...RQ, reason_note: 'x'.repeat(400) }, NOTA_MOTIVO_MAX).note).toHaveLength(NOTA_MOTIVO_MAX);
  });
});

const fila = (p: Partial<PresaleReviewInboxRow> = {}): PresaleReviewInboxRow => ({
  order_id: 'o-1', code: 'PD-2026-95601', customer_name: 'CLIENTE DE PRUEBA', seller_name: 'Vendedora Prueba',
  warehouse_name: 'Sucursal 01', requested_delivery_date: '2026-12-15', lines: 2, total: 50,
  finished: { user_id: 's1', name: 'Surtidor', at: '2026-12-15T16:20:00.000Z' },
  pick_outcome: 'completo', state: 'por_revisar', reviewed: null, group_code: null, instructions: null, ...p,
});
const BANDEJA = (): PresaleReviewInboxResponse => ({ today: '2026-12-15', pending: 1, truncated: false, scope: 'propios', data: [fila()] });
const DETALLE = (): PresaleReviewDetail => ({
  order: fila(),
  lines: [
    { key: 'l1', product_id: 'p1', product_name: 'CHICLE DE PRUEBA', sku: '55100', unit: 'PAQ', factor: 10, ordered: 2, picked: 2, restorable: true, stock: { state: 'con_existencia', qty: 65, checked_at: null } },
    { key: 'l2', product_id: 'p2', product_name: 'PALETA DE PRUEBA', sku: '44340', unit: 'PAQ', factor: 10, ordered: 3, picked: 3, restorable: true, stock: { state: 'con_existencia', qty: 14, checked_at: null }, removal_request: RQ },
  ],
});

describe('AlmacenRevisionPreventaComponent · el vendedor pidió quitar (MCP.56)', () => {
  let fix: ComponentFixture<AlmacenRevisionPreventaComponent>;
  let api: Record<'inbox' | 'detail' | 'finish' | 'search', ReturnType<typeof vi.fn>>;

  const el = (): HTMLElement => fix.nativeElement as HTMLElement;
  const texto = (): string => (el().textContent ?? '').replace(/\s+/g, ' ');
  const boton = (t: string): HTMLButtonElement | undefined =>
    Array.from(el().querySelectorAll('button')).find((b) => (b.textContent ?? '').replace(/\s+/g, ' ').trim() === t) as HTMLButtonElement | undefined;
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

  async function montar(): Promise<void> {
    try { localStorage.clear(); } catch { /* sin almacenamiento */ }
    api = {
      inbox: vi.fn(() => of(BANDEJA())),
      detail: vi.fn(() => of(DETALLE())),
      finish: vi.fn(() => of({ order_id: 'o-1', review: { lines: [], total_before: 50, total_after: 20 } })),
      search: vi.fn((q: string) => of({ q, data: [], truncated: false })),
    };
    await TestBed.configureTestingModule({
      imports: [AlmacenRevisionPreventaComponent],
      providers: [
        provideRouter([]), { provide: PresaleReviewService, useValue: api }, { provide: UsoService, useValue: { reportarIncidente: vi.fn() } },
        { provide: EtiquetaPedidoService, useValue: { imprimir: vi.fn(() => Promise.resolve('con_liga')) } },
        { provide: AuthService, useValue: { user: () => ({ sub: 'c1' }) } },
      ],
    }).compileComponents();
    fix = TestBed.createComponent(AlmacenRevisionPreventaComponent);
    fix.detectChanges();
    await fix.whenStable();
    await TestBed.inject(Router).navigate([], { queryParams: { pedido: 'o-1' } });
    fix.detectChanges();
  }

  afterEach(() => TestBed.resetTestingModule());

  it('⭐ se ve quién pidió quitarlo y por qué; al quitarlo, lo del vendedor va como nota del motivo', async () => {
    await montar();
    buscar('55100'); teclear('2');
    // El chicle no lo pidió quitar nadie: en «Ya revisados» no dice nada de eso.
    const delChicle = Array.from(el().querySelectorAll('li')).filter((li) => (li.textContent ?? '').includes('CHICLE DE PRUEBA'));
    expect(delChicle.length).toBeGreaterThan(0);
    for (const li of delChicle) expect(li.textContent).not.toContain('Pidió quitarlo');
    buscar('44340');
    expect(texto()).toContain('Pidió quitarlo Vendedora Prueba · El cliente quiere quitar productos: ya tiene de la semana pasada');
    expect(texto()).toContain('Cuéntalo y luego «Quitar del pedido»');
    teclear('3');
    // Ya revisado, sigue a la vista hasta que se quite.
    expect(texto()).toContain('Pidió quitarlo Vendedora Prueba');
    (el().querySelector('button[aria-label="Quitar del pedido PALETA DE PRUEBA"]') as HTMLButtonElement).click();
    fix.detectChanges();
    clic('Terminar y seguir con el siguiente');
    const cuerpo = api.finish.mock.calls[0][1] as { lines: Array<Record<string, unknown>> };
    expect(cuerpo.lines.find((l) => l['key'] === 'l2')).toMatchObject({
      final: 0, returned: 3, counted: 3, remove: true, reason: 'lo_pidio_quitar', reason_note: textoPideQuitar(RQ),
    });
    expect(cuerpo.lines.find((l) => l['key'] === 'l1')?.['remove']).toBeUndefined();
  });
});
