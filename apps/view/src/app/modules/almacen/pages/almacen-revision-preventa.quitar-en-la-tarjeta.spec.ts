import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { of } from 'rxjs';
import type { OrderLineRemovalRequest, PresaleReviewDetail, PresaleReviewInboxResponse, PresaleReviewInboxRow } from '@megadulces/contracts';
import { AlmacenRevisionPreventaComponent } from './almacen-revision-preventa.component';
import { PresaleReviewService } from '../presale-review.service';
import { UsoService } from '../../../core/services/uso.service';
import { AuthService } from '../../../core/services/auth.service';
import { EtiquetaPedidoService } from '../etiqueta-pedido.service';

/**
 * `[MCP.65]` David, 2026-12-16: «cuando quieran cancelar un producto, dales la oportunidad». El botón está en la tarjeta del
 * producto que el vendedor pidió quitar: se escribe cuántos se devuelven y con ese Enter queda quitado. Lo que se manda al
 * servidor es lo mismo de `[MCP.55]` (final 0, todo lo contado se devuelve), así que su regla no cambia.
 */
const RQ: OrderLineRemovalRequest = {
  at: '2026-12-15T16:00:00.000Z', by_name: 'Vendedora Prueba', reason: 'quitar',
  reason_label: 'El cliente quiere quitar productos', reason_note: 'ya tiene de la semana pasada',
};

const fila = (p: Partial<PresaleReviewInboxRow> = {}): PresaleReviewInboxRow => ({
  order_id: 'o-1', code: 'PD-2026-95601', customer_name: 'CLIENTE DE PRUEBA', seller_name: 'Vendedora Prueba',
  warehouse_name: 'Sucursal 01', requested_delivery_date: '2026-12-15', lines: 2, total: 50,
  finished: { user_id: 's1', name: 'Surtidor', at: '2026-12-15T16:20:00.000Z' },
  pick_outcome: 'completo', state: 'por_revisar', reviewed: null, group_code: null, instructions: null, ...p,
});
const BANDEJA = (): PresaleReviewInboxResponse => ({ today: '2026-12-15', pending: 1, truncated: false, scope: 'propios', data: [fila()] });
let deLaPaleta: Record<string, unknown> = {};
const DETALLE = (): PresaleReviewDetail => ({
  order: fila(),
  lines: [
    { key: 'l1', product_id: 'p1', product_name: 'CHICLE DE PRUEBA', sku: '55100', unit: 'PAQ', factor: 10, ordered: 2, picked: 2, restorable: true, stock: { state: 'con_existencia', qty: 65, checked_at: null } },
    { key: 'l2', product_id: 'p2', product_name: 'PALETA DE PRUEBA', sku: '44340', unit: 'PAQ', factor: 10, ordered: 3, picked: 3, restorable: true, stock: { state: 'con_existencia', qty: 14, checked_at: null }, removal_request: RQ, ...deLaPaleta },
  ],
});

describe('AlmacenRevisionPreventaComponent · quitar desde la tarjeta (MCP.65)', () => {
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

  async function montar(recargada = false): Promise<void> {
    if (!recargada) { try { localStorage.clear(); } catch { /* sin almacenamiento */ } }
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

  afterEach(() => { deLaPaleta = {}; TestBed.resetTestingModule(); });

  const cerrar = (): Record<string, unknown> => {
    clic('Terminar y seguir con el siguiente');
    const cuerpo = api.finish.mock.calls[0][1] as { lines: Array<Record<string, unknown>> };
    return cuerpo.lines.find((l) => l['key'] === 'l2') ?? {};
  };
  /** Deja la paleta (la que pidieron quitar) al frente, sin abrir su conteo. */
  const hastaLaPaleta = (): void => { buscar('55100'); teclear('2'); };

  it('⭐ botón en la tarjeta → cuántos devuelves → Enter: quitado, con lo del vendedor como motivo', async () => {
    await montar();
    expect(boton('Quitar del pedido')).toBeUndefined(); // El chicle está al frente y nadie pidió quitarlo.
    hastaLaPaleta();
    clic('Quitar del pedido');
    expect(texto()).toContain('¿Cuántos devuelves?');
    teclear('3');
    expect(texto()).toContain('Pedido revisado');
    expect(cerrar()).toMatchObject({ final: 0, returned: 3, counted: 3, remove: true, reason: 'lo_pidio_quitar' });
  });

  it('si hay menos de lo pedido, se quita igual: no manda a pedirle lo que falta al surtidor', async () => {
    await montar(); hastaLaPaleta(); clic('Quitar del pedido'); teclear('1');
    expect(texto()).not.toContain('FALTÓ');
    expect(cerrar()).toMatchObject({ final: 0, returned: 1, counted: 1, remove: true });
  });

  it('si hay de más, se devuelve todo', async () => {
    await montar(); hastaLaPaleta(); clic('Quitar del pedido'); teclear('5');
    expect(cerrar()).toMatchObject({ final: 0, returned: 5, counted: 5, remove: true });
  });

  it('el surtidor dejó menos: el botón también está en la tarjeta de «Faltó»', async () => {
    deLaPaleta = { picked: 2 };
    await montar(); hastaLaPaleta();
    expect(texto()).toContain('FALTÓ');
    clic('Quitar del pedido'); teclear('2');
    expect(cerrar()).toMatchObject({ final: 0, returned: 2, remove: true });
  });

  it('❌ escribir 0 no lo quita: no vino, y sigue como faltante', async () => {
    await montar(); hastaLaPaleta(); clic('Quitar del pedido'); teclear('0');
    expect(texto()).toContain('FALTÓ');
    clic('No hay');
    expect(cerrar()['remove']).toBeUndefined();
  });

  it('❌ arrepentirse: «Cancelar» y contarlo normal lo deja en el pedido', async () => {
    await montar(); hastaLaPaleta(); clic('Quitar del pedido'); clic('Cancelar');
    buscar('44340');
    expect(texto()).toContain('¿Cuántos vienen?');
    teclear('3');
    const l = cerrar();
    expect(l).toMatchObject({ final: 3, counted: 3 });
    expect(l['remove']).toBeUndefined();
  });

  it('pieza por pieza: se quita al escanear la última, o antes con el botón si hay menos', async () => {
    deLaPaleta = { count_mode: 'pieza_por_pieza', codes: [{ code: '7501', factor: 1 }] };
    await montar(); hastaLaPaleta(); clic('Quitar del pedido');
    expect(texto()).toContain('escanea cada pieza que devuelves');
    buscar('7501'); buscar('7501'); buscar('7501');
    expect(cerrar()).toMatchObject({ final: 0, returned: 3, counted: 3, scans: 3, remove: true });
    TestBed.resetTestingModule();
    await montar(); hastaLaPaleta(); clic('Quitar del pedido');
    buscar('7501'); clic('Quitar del pedido');
    expect(cerrar()).toMatchObject({ final: 0, returned: 1, counted: 1, scans: 1, remove: true });
  });

  // ── Arrepentirse o recargar no puede cambiar en silencio lo que se cobra ──
  const PIEZAS = { count_mode: 'pieza_por_pieza', codes: [{ code: '7501', factor: 1 }] };
  const recargar = async (): Promise<void> => { TestBed.resetTestingModule(); await montar(true); };

  it('⭐ un solo «Anterior» deshace el conteo y el quitar: el producto vuelve al frente, no se queda cobrado', async () => {
    await montar(); hastaLaPaleta(); clic('Quitar del pedido'); teclear('3');
    expect(texto()).toContain('Pedido revisado');
    clic('Anterior');
    expect(texto()).not.toContain('Pedido revisado');
    expect(boton('Quitar del pedido')).toBeDefined();
  });

  it('⭐ recargar a medio conteo: lo que se iba a quitar se sigue quitando', async () => {
    await montar(); hastaLaPaleta(); clic('Quitar del pedido');
    const c = el().querySelector('#rv-conteo') as HTMLInputElement;
    c.value = '3'; c.dispatchEvent(new Event('input')); fix.detectChanges();
    await recargar();
    expect(texto()).toContain('¿Cuántos devuelves?');
    teclear('3');
    expect(cerrar()).toMatchObject({ final: 0, remove: true });
  });

  it('recargar a media cuenta pieza por pieza: también se sigue quitando', async () => {
    deLaPaleta = PIEZAS;
    await montar(); hastaLaPaleta(); clic('Quitar del pedido'); buscar('7501');
    await recargar();
    buscar('7501'); buscar('7501');
    expect(cerrar()).toMatchObject({ final: 0, scans: 3, remove: true });
  });

  it('pieza por pieza: la tarjeta sigue diciendo que se va a quitar, y «No quitar» lo deja en el pedido', async () => {
    deLaPaleta = PIEZAS;
    await montar(); hastaLaPaleta(); clic('Quitar del pedido'); buscar('7501');
    expect(texto()).toContain('Se va a quitar');
    clic('No quitar');
    expect(texto()).not.toContain('Se va a quitar');
    buscar('7501'); buscar('7501');
    const l = cerrar();
    expect(l).toMatchObject({ final: 3, scans: 3 });
    expect(l['remove']).toBeUndefined();
  });

  it('«No quitar» después de quitado conserva los escaneos que el servidor exige, y se puede seguir escaneando', async () => {
    deLaPaleta = PIEZAS;
    await montar(); hastaLaPaleta(); clic('Quitar del pedido'); buscar('7501'); clic('Quitar del pedido');
    expect(texto()).not.toContain('Escanea la siguiente pieza');
    clic('No quitar');
    buscar('7501'); buscar('7501');
    expect(cerrar()).toMatchObject({ final: 3, counted: 3, scans: 3 });
  });

  it('contar otro producto a medio camino no borra el aviso: al volver, la tarjeta lo dice y deja arrepentirse', async () => {
    deLaPaleta = { picked: 2 };
    await montar(); clicEnPaleta();
    buscar('55100'); teclear('2');
    expect(texto()).toContain('Se va a quitar: escanéalo y escribe cuántos devuelves');
    clic('No quitar');
    expect(boton('Quitar del pedido')).toBeDefined();
  });
  /** La paleta al frente antes que el chicle, con «Quitar del pedido» ya tocado. */
  const clicEnPaleta = (): void => { buscar('44340'); clic('Cancelar'); clic('Quitar del pedido'); };
});
