import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { of, throwError } from 'rxjs';
import type { PresaleReviewDetail, PresaleReviewInboxResponse, PresaleReviewInboxRow, PresaleStagingSpot } from '@megadulces/contracts';
import { AlmacenRevisionPreventaComponent } from './almacen-revision-preventa.component';
import { PresaleReviewService } from '../presale-review.service';
import { UsoService } from '../../../core/services/uso.service';
import { AuthService } from '../../../core/services/auth.service';
import { PermissionsService } from '../../../core/services/permissions.service';
import { EtiquetaPedidoService } from '../etiqueta-pedido.service';
import { cuantasValidas, nivelesDeEspera } from '../lugares-espera';

/**
 * `[MCP.54]` Los lugares de espera en Revisión: N1 piso (lleva caja), N2–N3 repisa (va en bolsa). Se ven al pie,
 * cerrados; quien administra las ubicaciones los da de alta (D-54.5), y dar de alta pide confirmar (ley 13). Al cerrar
 * un pedido, la pantalla dice dónde dejarlo y lo manda en la etiqueta.
 */
const fila = (p: Partial<PresaleReviewInboxRow> = {}): PresaleReviewInboxRow => ({
  order_id: 'o-1', code: 'PD-2026-95401', customer_name: 'CLIENTE DE PRUEBA', seller_name: 'Vendedor de ruta',
  warehouse_name: 'Sucursal 01', requested_delivery_date: '2026-12-15', lines: 1, total: 100,
  finished: { user_id: 's1', name: 'Surtidor', at: '2026-12-14T16:00:00.000Z' },
  pick_outcome: 'completo', state: 'por_revisar', reviewed: null, group_code: null, instructions: null, ...p,
});
const BANDEJA = (): PresaleReviewInboxResponse => ({ today: '2026-12-14', pending: 1, truncated: false, scope: 'propios', data: [fila()] });
const DETALLE = (): PresaleReviewDetail => ({
  order: fila(),
  lines: [{ key: 'l1', product_id: 'p1', product_name: 'PALETA DE PRUEBA', sku: '44340', unit: 'CJA', factor: 24, ordered: 1, picked: 1, restorable: true, stock: { state: 'con_existencia', qty: 14, checked_at: null } }],
});
const S = (code: string, nivel: number, pedidos = 0): PresaleStagingSpot => ({ id: `b-${code}`, code, nivel, pedidos });

describe('lugares de espera · lo puro', () => {
  it('agrupa siempre los tres niveles, ordena los códigos y suma los pedidos', () => {
    const n = nivelesDeEspera([S('E03', 2, 1), S('E01', 1, 2), S('E02', 2, 0)]);
    expect(n.map((x) => [x.nivel, x.tier, x.lugares.map((l) => l.code), x.pedidos])).toEqual([
      [1, 'piso', ['E01'], 2], [2, 'repisa', ['E02', 'E03'], 1], [3, 'repisa', [], 0],
    ]);
  });
  it('cuántas: entero de 1 a 20', () => {
    expect(cuantasValidas('3')).toBe(3);
    expect(cuantasValidas('20')).toBe(20);
    for (const malo of ['', '0', '21', '-1', '2.5', 'a', ' ']) expect(cuantasValidas(malo)).toBeNull();
  });
});

describe('AlmacenRevisionPreventaComponent · lugares de espera (MCP.54)', () => {
  let fix: ComponentFixture<AlmacenRevisionPreventaComponent>;
  let api: Record<'inbox' | 'detail' | 'finish' | 'search' | 'places' | 'addPlaces', ReturnType<typeof vi.fn>>;
  let etq: { imprimir: ReturnType<typeof vi.fn> };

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

  async function montar(opts: { gestiona: boolean; places?: () => unknown }): Promise<void> {
    try { localStorage.clear(); } catch { /* sin almacenamiento */ }
    api = {
      inbox: vi.fn(() => of(BANDEJA())),
      detail: vi.fn(() => of(DETALLE())),
      finish: vi.fn(() => of({ order_id: 'o-1', review: { lines: [], total_before: 100, total_after: 100, place: { tier: 'piso', code: 'E01', nivel: 1 } } })),
      search: vi.fn((q: string) => of({ q, data: [], truncated: false })),
      places: vi.fn(opts.places ?? (() => of({ warehouse_id: 'w1', data: [] }))),
      addPlaces: vi.fn((nivel: number, cuantas: number) => of({
        warehouse_id: 'w1', data: Array.from({ length: cuantas }, (_, i) => S(`E0${i + 1}`, nivel)), added: Array.from({ length: cuantas }, (_, i) => `E0${i + 1}`),
      })),
    };
    etq = { imprimir: vi.fn(() => Promise.resolve('con_liga')) };
    await TestBed.configureTestingModule({
      imports: [AlmacenRevisionPreventaComponent],
      providers: [
        provideRouter([]), { provide: PresaleReviewService, useValue: api }, { provide: UsoService, useValue: { reportarIncidente: vi.fn() } },
        { provide: EtiquetaPedidoService, useValue: etq },
        { provide: AuthService, useValue: { user: () => ({ sub: 'c1' }) } },
        { provide: PermissionsService, useValue: { has: (p: string) => opts.gestiona && p === 'ALMACEN_UBICACIONES_GESTIONAR', hasExplicit: () => false, hasAny: () => false } },
      ],
    }).compileComponents();
    fix = TestBed.createComponent(AlmacenRevisionPreventaComponent);
    fix.detectChanges();
    await fix.whenStable();
    fix.detectChanges();
  }

  afterEach(() => TestBed.resetTestingModule());

  it('cerrado al entrar: no pide los lugares hasta que se abre', async () => {
    await montar({ gestiona: false });
    expect(boton('Lugares de espera')).toBeTruthy();
    expect(api.places).not.toHaveBeenCalled();
    clic('Lugares de espera');
    expect(api.places).toHaveBeenCalledTimes(1);
  });

  it('sin lugares y sin permiso: lo dice, manda a Gerencia y no ofrece dar de alta', async () => {
    await montar({ gestiona: false });
    clic('Lugares de espera');
    expect(texto()).toContain('Todavía no hay lugares de espera');
    expect(texto()).toContain('Pide a Gerencia');
    expect(texto()).toContain('N1 · piso');
    expect(texto()).toContain('N3 · repisa');
    expect(boton('Dar de alta')).toBeUndefined();
  });

  it('con lugares: cuántos hay por nivel, cuántos pedidos esperan y sus códigos', async () => {
    await montar({ gestiona: false, places: () => of({ warehouse_id: 'w1', data: [S('E01', 1, 2), S('E02', 2, 1), S('E03', 2, 0)] }) });
    clic('Lugares de espera');
    expect(texto()).toContain('1 lugar · 2 pedidos esperando');
    expect(texto()).toContain('2 lugares · 1 pedido esperando');
    expect(texto()).toContain('Sin lugares');
    expect(texto()).not.toContain('Todavía no hay lugares');
  });

  it('⭐ dar de alta pide confirmar: el primer toque no escribe; el segundo da de alta en el nivel elegido', async () => {
    await montar({ gestiona: true });
    clic('Lugares de espera');
    clic('N2 · repisa');
    const c = el().querySelector('.rv-lug-cuantas input') as HTMLInputElement;
    c.value = '3'; c.dispatchEvent(new Event('input')); fix.detectChanges();
    clic('Dar de alta');
    expect(api.addPlaces).not.toHaveBeenCalled();
    clic('Sí, dar de alta 3 en N2');
    expect(api.addPlaces).toHaveBeenCalledTimes(1);
    expect(api.addPlaces).toHaveBeenCalledWith(2, 3);
    expect(texto()).toContain('3 lugares · 0 pedidos esperando');
  });

  it('una cantidad fuera de 1 a 20 no se puede mandar', async () => {
    await montar({ gestiona: true });
    clic('Lugares de espera');
    const c = el().querySelector('.rv-lug-cuantas input') as HTMLInputElement;
    c.value = '25'; c.dispatchEvent(new Event('input')); fix.detectChanges();
    expect(boton('Dar de alta')?.disabled).toBe(true);
    expect(texto()).toContain('De 1 a 20 a la vez.');
  });

  it('si no cargan, lo dice y deja reintentar (no se pinta como «sin lugares»)', async () => {
    await montar({ gestiona: true, places: () => throwError(() => ({ status: 500 })) });
    clic('Lugares de espera');
    expect(texto()).toContain('No se pudieron cargar los lugares de espera');
    expect(texto()).not.toContain('Todavía no hay lugares');
    expect(boton('Reintentar')).toBeTruthy();
  });

  it('al revisar un pedido dice dónde dejarlo y lo manda a la etiqueta', async () => {
    await montar({ gestiona: false });
    await TestBed.inject(Router).navigate([], { queryParams: { pedido: 'o-1' } });
    fix.detectChanges();
    const buscar = el().querySelector('#rv-scan-in') as HTMLInputElement;
    buscar.value = '44340'; buscar.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' })); fix.detectChanges();
    const conteo = el().querySelector('#rv-conteo') as HTMLInputElement;
    conteo.value = '1'; conteo.dispatchEvent(new Event('input')); fix.detectChanges();
    conteo.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' })); fix.detectChanges();
    clic('Terminar');
    expect(api.finish).toHaveBeenCalledTimes(1);
    expect(texto()).toContain('déjalo en');
    expect(texto()).toContain('N1 · E01 · piso');
    expect(etq.imprimir).toHaveBeenCalledWith(expect.objectContaining({ lugar: 'N1 · E01 · piso' }), expect.any(Function));
  });
});
