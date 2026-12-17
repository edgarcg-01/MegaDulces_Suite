import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { of } from 'rxjs';
import type { PresaleReviewDetail, PresaleReviewInboxResponse, PresaleReviewInboxRow } from '@megadulces/contracts';
import { AlmacenRevisionPreventaComponent } from './almacen-revision-preventa.component';
import { PresaleReviewService } from '../presale-review.service';
import { UsoService } from '../../../core/services/uso.service';
import { AuthService } from '../../../core/services/auth.service';
import { EtiquetaPedidoService } from '../etiqueta-pedido.service';

/**
 * `[MCP.73]` David, 2026-12-16: «no se completa todo el producto, pero le vendemos lo que hay… cuando ingresen una cantidad
 * distinta, pregunta si el cliente quiere esa cantidad». La salida existía («No hay» cobra lo contado), pero se leía como «no
 * hay nada». Lo que se manda al servidor es lo mismo de `[MCP.42]` (lo contado) y `[MCP.55]` (quitar): su regla no cambia.
 */
const fila = (): PresaleReviewInboxRow => ({
  order_id: 'o-1', code: 'PD-2026-95601', customer_name: 'CLIENTE DE PRUEBA', seller_name: 'Vendedora Prueba',
  warehouse_name: 'Sucursal 01', requested_delivery_date: '2026-12-15', lines: 2, total: 50,
  finished: { user_id: 's1', name: 'Surtidor', at: '2026-12-15T16:20:00.000Z' },
  pick_outcome: 'completo', state: 'por_revisar', reviewed: null, group_code: null, instructions: null,
});
const BANDEJA = (): PresaleReviewInboxResponse => ({ today: '2026-12-15', pending: 1, truncated: false, scope: 'propios', data: [fila()] });
let deLaPaleta: Record<string, unknown> = {};
const DETALLE = (): PresaleReviewDetail => ({
  order: fila(),
  lines: [
    { key: 'l1', product_id: 'p1', product_name: 'CHICLE DE PRUEBA', sku: '55100', unit: 'PAQ', factor: 10, ordered: 2, picked: 2, restorable: true, stock: { state: 'con_existencia', qty: 65, checked_at: null } },
    { key: 'l2', product_id: 'p2', product_name: 'PALETA DE PRUEBA', sku: '44340', unit: 'PAQ', factor: 10, ordered: 3, picked: 3, restorable: true, stock: { state: 'con_existencia', qty: 14, checked_at: null }, ...deLaPaleta },
  ],
});

describe('AlmacenRevisionPreventaComponent · ¿el cliente quiere esa cantidad? (MCP.73)', () => {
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
  const contar = (sku: string, n: string): void => {
    buscar(sku);
    const c = el().querySelector('#rv-conteo') as HTMLInputElement;
    c.value = n; c.dispatchEvent(new Event('input')); fix.detectChanges();
    c.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' })); fix.detectChanges();
  };

  async function montar(): Promise<void> {
    localStorage.clear();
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
    contar('55100', '2');
  }

  afterEach(() => { deLaPaleta = {}; TestBed.resetTestingModule(); });

  const cerrar = (): Record<string, unknown> => {
    clic('Terminar y seguir con el siguiente');
    const cuerpo = api.finish.mock.calls[0][1] as { lines: Array<Record<string, unknown>> };
    return cuerpo.lines.find((l) => l['key'] === 'l2') ?? {};
  };

  it('⭐ llegaron 2 de 3: pregunta, y con «Sí» avanza y se cobran 2', async () => {
    await montar(); contar('44340', '2');
    expect(texto()).toContain('¿El cliente se lleva sólo 2 paquetes?');
    expect(boton('No hay')).toBeUndefined(); // Sí hay: 2.
    clic('Sí, cobrar 2 paquetes');
    expect(texto()).toContain('Pedido revisado');
    // La lista no puede decir «no hubo» ni ponerlo en rojo: se cobran 2.
    expect(texto()).toContain('2 de 3 · se cobra lo que hay');
    expect(texto()).not.toContain('no hubo ');
    expect(el().querySelector('.rv-item-no')).toBeNull();
    const l = cerrar();
    expect(l).toMatchObject({ final: 2, counted: 2 });
    expect(l['remove']).toBeUndefined();
  });

  it('⭐ el cliente no quiere esa cantidad: se quita, no se cobra y lo contado se devuelve', async () => {
    await montar(); contar('44340', '2'); clic('No, quitarlo del pedido');
    expect(texto()).toContain('Pedido revisado');
    expect(cerrar()).toMatchObject({ final: 0, returned: 2, counted: 2, remove: true, reason: 'lo_pidio_quitar' });
  });

  it('«Anterior» después de quitarlo regresa a la pregunta', async () => {
    await montar(); contar('44340', '2'); clic('No, quitarlo del pedido'); clic('Anterior');
    expect(texto()).toContain('¿El cliente se lleva sólo 2 paquetes?');
  });

  it('❌ no contesta por la cajera: sin respuesta el pedido no se puede terminar', async () => {
    await montar(); contar('44340', '2');
    expect(texto()).not.toContain('Pedido revisado');
    expect(boton('Terminar y seguir con el siguiente')).toBeUndefined();
  });

  it('❌ con 0 no pregunta: no hay nada que vender, va «No hay»', async () => {
    await montar(); contar('44340', '0');
    expect(texto()).not.toContain('¿El cliente se lleva');
    expect(boton('No, quitarlo del pedido')).toBeUndefined();
    clic('No hay');
    expect(texto()).toContain('0 de 3 · no hubo');
    expect(el().querySelector('.rv-item-no')).not.toBeNull();
    expect(cerrar()).toMatchObject({ final: 0, counted: 0 });
  });

  it('❌ completo no pregunta nada', async () => {
    await montar(); contar('44340', '3');
    expect(texto()).not.toContain('¿El cliente');
    expect(texto()).toContain('Pedido revisado');
  });

  it('llegó de más: pregunta si los quiere todos, con las dos salidas de siempre', async () => {
    await montar(); contar('44340', '5');
    expect(texto()).toContain('¿El cliente quiere los 5 paquetes?');
    expect(boton('Ya los devolví')).toBeDefined();
    clic('Se queda con lo de más');
    expect(cerrar()).toMatchObject({ final: 5, counted: 5, keep_extra: true });
  });

  it('pieza por pieza: con 2 de 3 escaneadas pregunta; con «No» viajan los escaneos que el servidor exige', async () => {
    deLaPaleta = { count_mode: 'pieza_por_pieza', codes: [{ code: '7501', factor: 1 }] };
    await montar(); buscar('7501'); buscar('7501');
    expect(texto()).toContain('¿El cliente se lleva sólo 2 paquetes?');
    clic('No, quitarlo del pedido');
    expect(cerrar()).toMatchObject({ final: 0, returned: 2, scans: 2, remove: true });
  });
});
