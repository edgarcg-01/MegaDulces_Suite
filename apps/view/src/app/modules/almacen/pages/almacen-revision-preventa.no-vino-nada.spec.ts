import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { NEVER, of } from 'rxjs';
import type { PresaleReviewDetail, PresaleReviewInboxResponse, PresaleReviewInboxRow } from '@megadulces/contracts';
import { AlmacenRevisionPreventaComponent } from './almacen-revision-preventa.component';
import { PresaleReviewService } from '../presale-review.service';
import { AlmacenPreventaService } from '../almacen-preventa.service';
import { UsoService } from '../../../core/services/uso.service';
import { AuthService } from '../../../core/services/auth.service';
import { PermissionsService } from '../../../core/services/permissions.service';
import { EtiquetaPedidoService } from '../etiqueta-pedido.service';

/**
 * `[MCP.63]` Lo que no vino, cuando se cuenta pieza por pieza y es el último por revisar. El producto de adelante no
 * sale en la lista y escanear sólo suma: no había dónde escribir el 0, y la única salida era escanear 1 y cobrarlo.
 */
const fila = (p: Partial<PresaleReviewInboxRow> = {}): PresaleReviewInboxRow => ({
  order_id: 'o-carm', code: 'PD-2026-00138', customer_name: 'ABARROTES PRUEBA', seller_name: 'Vendedor PH',
  warehouse_name: 'Padre Hidalgo', requested_delivery_date: '2026-10-29', lines: 2, total: 380,
  finished: { user_id: 's1', name: 'Surtidor Prueba', at: '2026-10-29T16:00:00.000Z' },
  pick_outcome: 'completo', state: 'por_revisar', reviewed: null, group_code: null, instructions: null, ...p,
});
const bandeja = (data: PresaleReviewInboxRow[]): PresaleReviewInboxResponse => ({ today: '2026-10-29', pending: data.length, truncated: false, scope: 'propios', data });
let PICKED = 0;
const DETALLE = (): PresaleReviewDetail => ({
  order: fila(),
  count_rule: { umbral: 10 },
  lines: [
    { key: 'l1', product_id: 'p1', product_name: 'BIMBO BOCADIN', sku: '63018', unit: 'PAQ', factor: 1, ordered: 4, picked: PICKED, restorable: true, count_mode: 'pieza_por_pieza', codes: [{ code: '7501', factor: 1 }], stock: { state: 'sin_dato', qty: null, checked_at: null } },
    { key: 'l2', product_id: 'p2', product_name: 'MAZAPAN', sku: '70001', unit: 'PAQ', factor: 1, ordered: 12, picked: 12, restorable: true, count_mode: 'una_pasada', codes: [{ code: '7502', factor: 1 }], stock: { state: 'sin_dato', qty: null, checked_at: null } },
  ],
});

describe('AlmacenRevisionPreventaComponent · «No vino nada» (MCP.63)', () => {
  let fix: ComponentFixture<AlmacenRevisionPreventaComponent>;

  const el = (): HTMLElement => fix.nativeElement as HTMLElement;
  const texto = (): string => (el().textContent ?? '').replace(/\s+/g, ' ');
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
  const boton = (t: string): HTMLButtonElement | undefined =>
    Array.from(el().querySelectorAll<HTMLButtonElement>('.rv-izq button')).find((b) => (b.textContent ?? '').trim().startsWith(t));

  async function montar(picked: number): Promise<void> {
    try { localStorage.clear(); } catch { /* sin almacenamiento */ }
    PICKED = picked;
    vi.spyOn(PermissionsService.prototype, 'hasExplicit').mockReturnValue(false);
    const api = {
      inbox: vi.fn(() => of(bandeja([fila()]))),
      detail: vi.fn(() => of(DETALLE())),
      finish: vi.fn(() => NEVER),
      search: vi.fn((q: string) => of({ q, data: [], truncated: false })),
    };
    await TestBed.configureTestingModule({
      imports: [AlmacenRevisionPreventaComponent],
      providers: [
        provideRouter([]), { provide: PresaleReviewService, useValue: api }, { provide: UsoService, useValue: { reportarIncidente: vi.fn() } },
        { provide: EtiquetaPedidoService, useValue: { imprimir: vi.fn(() => Promise.resolve('con_liga')) } },
        { provide: AlmacenPreventaService, useValue: { keplerTicketPreview: vi.fn(() => NEVER), keplerTicketCharge: vi.fn(() => NEVER) } },
        { provide: AuthService, useValue: { user: () => ({ sub: 'c1' }) } },
      ],
    }).compileComponents();
    fix = TestBed.createComponent(AlmacenRevisionPreventaComponent);
    fix.detectChanges();
    await fix.whenStable();
    await TestBed.inject(Router).navigate([], { queryParams: { pedido: 'o-carm' } });
    fix.detectChanges();
  }

  afterEach(() => { TestBed.resetTestingModule(); vi.restoreAllMocks(); });

  for (const [caso, picked] of [['el surtidor lo dejó en 0', 0], ['el surtidor dijo que sí venía', 4]] as const) {
    it(`⭐ ${caso}: es el último, se escribe 0 y el pedido se puede terminar sin cobrarlo`, async () => {
      await montar(picked);
      buscar('7502'); teclear('12');
      expect(texto()).toContain('BIMBO BOCADIN');
      const b = boton('No vino nada');
      expect(b).toBeDefined();
      b?.click(); fix.detectChanges();
      teclear('0');
      boton('No hay')?.click(); fix.detectChanges();
      expect(texto()).toContain('Pedido revisado');
      expect(texto()).toContain('4 paquetes de BIMBO BOCADIN');
    });
  }

  it('la casilla sólo acepta 0: lo que sí vino se escanea', async () => {
    await montar(0);
    buscar('7502'); teclear('12');
    boton('No vino nada')?.click(); fix.detectChanges();
    teclear('3');
    expect(texto()).toContain('escanea cada pieza');
    expect(texto()).not.toContain('Pedido revisado');
  });

  it('con una pieza ya escaneada el botón se va: algo sí vino', async () => {
    await montar(4);
    buscar('7502'); teclear('12');
    buscar('7501');
    expect(boton('No vino nada')).toBeUndefined();
    expect(boton('Sí, cobrar 1 paquete')).toBeDefined(); // [MCP.73] antes «No hay»: con algo en la mano se pregunta
  });
});
