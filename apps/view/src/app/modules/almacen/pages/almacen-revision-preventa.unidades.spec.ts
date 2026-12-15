import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { of } from 'rxjs';
import type { PresaleReviewDetail, PresaleReviewInboxResponse, PresaleReviewInboxRow } from '@megadulces/contracts';
import { AlmacenRevisionPreventaComponent } from './almacen-revision-preventa.component';
import { PresaleReviewService } from '../presale-review.service';
import { UsoService } from '../../../core/services/uso.service';
import { EtiquetaPedidoService } from '../etiqueta-pedido.service';

/**
 * `[MCP.49][MCP.50]` En Revisión, la cajera pone lo que llegó en la unidad que tiene en la mano: al cambiar por
 * otro producto elige su unidad, y si no llegó la caja completa cuenta el MISMO producto en paquetes o piezas.
 */
const fila = (p: Partial<PresaleReviewInboxRow> = {}): PresaleReviewInboxRow => ({
  order_id: 'o-carm', code: 'PD-2026-00138', customer_name: 'ABARROTES CARMELITA', seller_name: 'Vendedor PH',
  warehouse_name: 'Padre Hidalgo', requested_delivery_date: '2026-10-29', lines: 2, total: 380,
  finished: { user_id: 's1', name: 'Juan Surtidor', at: '2026-10-29T16:00:00.000Z' },
  pick_outcome: 'completo', state: 'por_revisar', reviewed: null, group_code: null, instructions: null, ...p,
});
const BANDEJA = (): PresaleReviewInboxResponse => ({ today: '2026-10-29', pending: 1, truncated: false, scope: 'propios', data: [fila()] });
// Se pidió 1 caja de paleta (24 piezas) y 2 paquetes de chicle.
const DETALLE = (): PresaleReviewDetail => ({
  order: fila(),
  lines: [
    { key: 'l1', product_id: 'p1', product_name: 'PALETA PAYASO GRANDE', sku: '44340', unit: 'CJA', factor: 24, ordered: 1, picked: 1, restorable: true, stock: { state: 'con_existencia', qty: 14, checked_at: null } },
    { key: 'l2', product_id: 'p2', product_name: 'CHICLE BOTANERO', sku: '55100', unit: 'PAQ', factor: 10, ordered: 2, picked: 2, restorable: true, stock: { state: 'con_existencia', qty: 65, checked_at: null } },
  ],
});

describe('AlmacenRevisionPreventaComponent · la unidad de lo que llegó (MCP.49, MCP.50)', () => {
  let fix: ComponentFixture<AlmacenRevisionPreventaComponent>;
  let api: Record<'inbox' | 'detail' | 'finish' | 'search' | 'substitutes' | 'otherUnits', ReturnType<typeof vi.fn>>;

  const el = (): HTMLElement => fix.nativeElement as HTMLElement;
  const texto = (): string => el().textContent?.replace(/\s+/g, ' ') ?? '';
  const boton = (t: string): HTMLButtonElement | undefined =>
    Array.from(el().querySelectorAll('button')).find((b) => (b.textContent ?? '').replace(/\s+/g, ' ').includes(t)) as HTMLButtonElement | undefined;
  const clic = (t: string): void => {
    const b = boton(t);
    if (!b) throw new Error(`no hay botón «${t}»`);
    b.click();
    fix.detectChanges();
  };
  const radio = (t: string): HTMLButtonElement =>
    Array.from(el().querySelectorAll('.rv-unidad')).find((b) => (b.textContent ?? '').trim().startsWith(t)) as HTMLButtonElement;
  const escribir = (sel: string, t: string, enter = true): void => {
    const c = el().querySelector(sel) as HTMLInputElement | null;
    if (!c) throw new Error(`no está la casilla ${sel}`);
    c.value = t; c.dispatchEvent(new Event('input')); fix.detectChanges();
    if (enter) { c.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' })); fix.detectChanges(); }
  };
  /** Lo que llega al lector (pistola o tecleado) + Enter. */
  const buscar = (t: string): void => {
    const c = el().querySelector('#rv-scan-in') as HTMLInputElement;
    c.value = t;
    c.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
    fix.detectChanges();
  };
  const teclear = (t: string): void => escribir('#rv-conteo', t);

  async function montar(detalle: () => PresaleReviewDetail = DETALLE): Promise<void> {
    try { localStorage.clear(); } catch { /* sin almacenamiento */ }
    api = {
      inbox: vi.fn(() => of(BANDEJA())),
      detail: vi.fn(() => of(detalle())),
      finish: vi.fn(() => of({ order_id: 'o-carm', review: { lines: [], total_before: 380, total_after: 300 } })),
      search: vi.fn((q: string) => of({ q, data: [], truncated: false })),
      substitutes: vi.fn(() => of({ for_line_id: 'l1', for_product_name: 'PALETA PAYASO GRANDE', missing: 1, unit: 'CJA', data: [{
        product_id: 'p-otra', sku: '44341', product_name: 'PALETA PAYASO MINI', stock_qty: 300, stock_state: 'con_existencia', match: 'nombre',
        units: [{ unit: 'PZA', factor: 1, price: 3 }, { unit: 'PAQ', factor: 6, price: 17 }, { unit: 'CJA', factor: 24, price: 66 }],
      }] })),
      otherUnits: vi.fn(() => of({ for_line_id: 'l1', product_id: 'p1', product_name: 'PALETA PAYASO GRANDE', ordered: 1, unit: 'CJA', factor: 24,
        units: [{ unit: 'PZA', factor: 1, price: 3.5 }, { unit: 'PAQ', factor: 6, price: 19 }] })),
    };
    await TestBed.configureTestingModule({
      imports: [AlmacenRevisionPreventaComponent],
      providers: [
        provideRouter([]), { provide: PresaleReviewService, useValue: api }, { provide: UsoService, useValue: { reportarIncidente: vi.fn() } },
        { provide: EtiquetaPedidoService, useValue: { imprimir: vi.fn(() => Promise.resolve('con_liga')) } },
      ],
    }).compileComponents();
    fix = TestBed.createComponent(AlmacenRevisionPreventaComponent);
    fix.detectChanges();
    await fix.whenStable();
    await TestBed.inject(Router).navigate([], { queryParams: { pedido: 'o-carm' } });
    fix.detectChanges();
    // La caja de paleta no llegó (0 de 1); el chicle, completo.
    buscar('44340'); teclear('0');
  }

  afterEach(() => TestBed.resetTestingModule());

  it('⭐ [MCP.49] al cambiar por otro producto arranca en la unidad del renglón y se puede cambiar; viaja la elegida', async () => {
    await montar();
    clic('Cambiar por otro producto');
    clic('PALETA PAYASO MINI');
    // Arranca en CJA (la del renglón que faltó), no en la primera de la lista (PZA).
    expect(radio('CJA').getAttribute('aria-checked')).toBe('true');
    radio('PAQ').click(); fix.detectChanges();
    expect(radio('PAQ').getAttribute('aria-checked')).toBe('true');
    expect(texto()).toContain('¿Cuántos de PALETA PAYASO MINI pones? en paquetes');
    escribir('#rv-sus-conteo', '4');
    buscar('55100'); teclear('2');
    clic('Terminar y seguir con el siguiente');
    expect(api['finish'].mock.calls[0][1].substitutes).toEqual([
      { for_key: 'l1', product_id: 'p-otra', quantity: 4, qty_unit: 'PAQ', qty_factor: 6, identified_by: 'busqueda' },
    ]);
  });

  it('⭐ [MCP.50] no llegó la caja: «Contar en otra unidad», elige PAQ, tope de 4 y viaja como el mismo producto', async () => {
    await montar();
    clic('Contar en otra unidad');
    expect(api['otherUnits']).toHaveBeenCalledWith('o-carm', 'l1');
    radio('PAQ').click(); fix.detectChanges();
    expect(texto()).toContain('caben hasta 4');
    escribir('#rv-ou-conteo', '5', false);
    expect(texto()).toContain('De lo que faltó caben 4 PAQ.');
    escribir('#rv-ou-conteo', '3');
    buscar('55100'); teclear('2');
    clic('Terminar y seguir con el siguiente');
    const sus = api['finish'].mock.calls[0][1].substitutes;
    expect(sus).toEqual([{ for_key: 'l1', product_id: 'p1', quantity: 3, qty_unit: 'PAQ', qty_factor: 6, same_product: true }]);
    expect(sus[0]).not.toHaveProperty('identified_by');
  });

  it('NEGATIVO: con más de lo que cabe no se guarda nada', async () => {
    await montar();
    clic('Contar en otra unidad');
    radio('PAQ').click(); fix.detectChanges();
    escribir('#rv-ou-conteo', '5');
    // Sigue abierto: el Enter no guardó.
    expect(el().querySelector('#rv-ou-conteo')).not.toBeNull();
  });

  it('NEGATIVO: un renglón en su unidad más chica (factor 1) no ofrece contar en otra unidad', async () => {
    await montar(() => { const d = DETALLE(); d.lines[0] = { ...d.lines[0], unit: 'PZA', factor: 1, ordered: 24, picked: 24 }; return d; });
    expect(boton('Cambiar por otro producto')).toBeDefined(); // quedó corto: sí se puede cambiar por otro
    expect(boton('Contar en otra unidad')).toBeUndefined();
  });

  it('sin una presentación más chica con precio, lo dice en vez de mostrar botones vacíos', async () => {
    await montar();
    api['otherUnits'].mockReturnValueOnce(of({ for_line_id: 'l1', product_id: 'p1', product_name: 'PALETA PAYASO GRANDE', ordered: 1, unit: 'CJA', factor: 24, units: [] }));
    clic('Contar en otra unidad');
    expect(texto()).toContain('no tiene una presentación más chica que CJA con precio en esta sucursal');
    expect(el().querySelector('#rv-ou-conteo')).toBeNull();
  });
});
