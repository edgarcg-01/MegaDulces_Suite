import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { of } from 'rxjs';
import type { PresaleReviewDetail, PresaleReviewInboxResponse, PresaleReviewInboxRow, PresaleReviewLine } from '@megadulces/contracts';
import { AlmacenRevisionPreventaComponent } from './almacen-revision-preventa.component';
import { PresaleReviewService } from '../presale-review.service';
import { UsoService } from '../../../core/services/uso.service';
import { AuthService } from '../../../core/services/auth.service';
import { EtiquetaPedidoService } from '../etiqueta-pedido.service';
import { aplicar, cuerpoDeCierre, deshacer, progresoInicial, puedeQuitarse, resuelto } from '../revision-caja';
import { pidenMotivoEnCaja } from '../shared/motivos-preventa';

/**
 * `[MCP.55]` «Quitar del pedido» en la revisión: el producto SÍ llegó (se contó) pero el cliente o el vendedor ya no lo
 * quiere. No se cobra, lo contado se devuelve al almacén y lleva su motivo (por omisión «Lo pidió quitar el vendedor o
 * el cliente»). Se deshace con «No quitar». Hasta hoy la única salida era contar 0 y decir «No hay», que es falso.
 */
const L = (key: string, ordered: number, picked: number, extra: Partial<PresaleReviewLine> = {}): PresaleReviewLine => ({
  key, product_id: `p-${key}`, product_name: `Producto ${key}`, unit: 'PAQ', factor: 1,
  ordered, picked, restorable: true, stock: { state: 'con_existencia', qty: 65, checked_at: null }, ...extra,
});

describe('quitar del pedido · lo puro', () => {
  const a = L('a', 3, 3);

  it('sólo se quita lo que llegó y ya se contó', () => {
    const p0 = progresoInicial([a]);
    expect(puedeQuitarse(p0.marcas['a'])).toBe(false);
    expect(aplicar(p0, a, { tipo: 'quitar' })).toBe(p0);
    const cero = aplicar(p0, a, { tipo: 'contar', vienen: 0, por: 'busqueda' });
    expect(puedeQuitarse(cero.marcas['a'])).toBe(false);
    const tres = aplicar(p0, a, { tipo: 'contar', vienen: 3, por: 'codigo' });
    expect(puedeQuitarse(tres.marcas['a'])).toBe(true);
  });

  it('quitado: resuelto, no se cobra, se devuelve todo lo contado, y pide motivo', () => {
    let p = aplicar(progresoInicial([a]), a, { tipo: 'contar', vienen: 3, por: 'codigo' });
    p = aplicar(p, a, { tipo: 'quitar' });
    expect(p.marcas['a'].estado).toBe('quitado');
    expect(resuelto(p.marcas['a'])).toBe(true);
    expect(puedeQuitarse(p.marcas['a'])).toBe(false);
    expect(cuerpoDeCierre([a], p).lines[0]).toEqual({ key: 'a', final: 0, returned: 3, counted: 3, identified_by: 'codigo', remove: true });
    expect(pidenMotivoEnCaja([a], p).map((l) => l.key)).toEqual(['a']);
  });

  it('«Anterior» lo regresa a como estaba', () => {
    const contado = aplicar(progresoInicial([a]), a, { tipo: 'contar', vienen: 3, por: 'codigo' });
    const p = deshacer(aplicar(contado, a, { tipo: 'quitar' }));
    expect(p.marcas['a'].estado).toBe('bien');
    expect(cuerpoDeCierre([a], p).lines[0]).toMatchObject({ final: 3, counted: 3 });
    expect(cuerpoDeCierre([a], p).lines[0].remove).toBeUndefined();
  });
});

const fila = (p: Partial<PresaleReviewInboxRow> = {}): PresaleReviewInboxRow => ({
  order_id: 'o-1', code: 'PD-2026-95501', customer_name: 'CLIENTE DE PRUEBA', seller_name: 'Vendedor de ruta',
  warehouse_name: 'Sucursal 01', requested_delivery_date: '2026-12-15', lines: 2, total: 50,
  finished: { user_id: 's1', name: 'Surtidor', at: '2026-12-14T16:00:00.000Z' },
  pick_outcome: 'completo', state: 'por_revisar', reviewed: null, group_code: null, instructions: null, ...p,
});
const BANDEJA = (): PresaleReviewInboxResponse => ({ today: '2026-12-14', pending: 1, truncated: false, scope: 'propios', data: [fila()] });
const DETALLE = (): PresaleReviewDetail => ({
  order: fila(),
  lines: [
    { key: 'l1', product_id: 'p1', product_name: 'CHICLE DE PRUEBA', sku: '55100', unit: 'PAQ', factor: 10, ordered: 2, picked: 2, restorable: true, stock: { state: 'con_existencia', qty: 65, checked_at: null } },
    { key: 'l2', product_id: 'p2', product_name: 'PALETA DE PRUEBA', sku: '44340', unit: 'PAQ', factor: 10, ordered: 3, picked: 3, restorable: true, stock: { state: 'con_existencia', qty: 14, checked_at: null } },
  ],
});

describe('AlmacenRevisionPreventaComponent · quitar del pedido (MCP.55)', () => {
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

  it('⭐ lo contado se puede quitar: se dice, se deshace, y al terminar va con «Lo pidió quitar…» y sin cobrarse', async () => {
    await montar();
    buscar('55100'); teclear('2');
    expect(boton('Quitar del pedido')).toBeTruthy();
    buscar('44340'); teclear('3');
    // Los dos ya revisados ofrecen quitar; se quita la paleta (el segundo).
    const quitar = Array.from(el().querySelectorAll('button')).filter((b) => (b.textContent ?? '').trim() === 'Quitar del pedido');
    expect(quitar).toHaveLength(2);
    (el().querySelector('button[aria-label="Quitar del pedido PALETA DE PRUEBA"]') as HTMLButtonElement).click();
    fix.detectChanges();
    expect(texto()).toContain('Se quita del pedido y se devuelve al almacén');
    expect(texto()).toContain('quitado · devuelve 3');
    expect(boton('No quitar')).toBeTruthy();
    clic('No quitar');
    expect(texto()).not.toContain('Se quita del pedido y se devuelve al almacén');
    (el().querySelector('button[aria-label="Quitar del pedido PALETA DE PRUEBA"]') as HTMLButtonElement).click();
    fix.detectChanges();
    clic('Terminar y seguir con el siguiente');
    expect(api.finish).toHaveBeenCalledTimes(1);
    const cuerpo = api.finish.mock.calls[0][1] as { lines: Array<Record<string, unknown>> };
    expect(cuerpo.lines.find((l) => l['key'] === 'l2')).toMatchObject({ final: 0, returned: 3, counted: 3, remove: true, reason: 'lo_pidio_quitar' });
    expect(cuerpo.lines.find((l) => l['key'] === 'l1')).toMatchObject({ final: 2, counted: 2 });
    expect(cuerpo.lines.find((l) => l['key'] === 'l1')?.['remove']).toBeUndefined();
  });
});
