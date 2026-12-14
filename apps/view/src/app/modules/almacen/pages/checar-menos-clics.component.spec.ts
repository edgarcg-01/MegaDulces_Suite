import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { of } from 'rxjs';
import type { ChecadoPedido, ChecadoRenglon } from '@megadulces/contracts';
import { AlmacenChecarComponent } from './almacen-checar.component';
import { PickingService } from '../../reparto/picking.service';
import { AuthService } from '../../../core/services/auth.service';
import * as etiquetas from '../checado-etiquetas';

/**
 * `[GP.CK.1]` Menos toques para pasar al siguiente pedido (almacén, 2026-12-14: «en todo momento… tengo que hacer
 * muchos clics para revisar otro pedido»): con todo cuadrado se termina en un toque; «Soltar y tomar otro» no
 * devuelve el mismo pedido; y al terminar, «Tomar siguiente» queda con el foco.
 */
const R = (o: Partial<ChecadoRenglon> = {}): ChecadoRenglon => ({
  id: 'l1', sku: '06001', producto: 'CHOC SNICKERS /6', unidad: 'PZA', esperado: 384, checado: 384,
  unidad_mayor: 'CJA', factor_mayor: 192, esperado_mayor: 2, checado_mayor: 2, checado_sueltas: 0, se_pesa: false, estado: 'completo',
  unidad_pedida: 'CJA', factor_pedida: 192, pedido_texto: '2 CJA', llevas_texto: '2 CJA', diferencia_texto: null, ...o,
});
const P = (o: Partial<ChecadoPedido> = {}): ChecadoPedido => ({
  id: 'chk-1', order_code: 'UD4001-0002781', destino: 'ABARROTES LUPITA', sucursal: '01', warehouse_id: 'w-01',
  started_at: new Date().toISOString(), renglones: [R()], cajas_p: [], ultimo_escaneo: null, ...o,
});
const PENDIENTE = (): ChecadoPedido => P({ renglones: [R({ checado: 0, checado_mayor: 0, estado: 'pendiente', llevas_texto: '0 CJA' })] });

describe('AlmacenChecarComponent · menos toques para el siguiente pedido (GP.CK.1)', () => {
  let fix: ComponentFixture<AlmacenChecarComponent>;
  let c: AlmacenChecarComponent;
  let api: Record<string, ReturnType<typeof vi.fn>>;
  let imprimir: ReturnType<typeof vi.spyOn>;

  const el = (): HTMLElement => fix.nativeElement as HTMLElement;
  const texto = (): string => el().textContent?.replace(/\s+/g, ' ') ?? '';
  const boton = (t: string): HTMLButtonElement | undefined =>
    Array.from(el().querySelectorAll('button')).find((b) => (b.textContent ?? '').replace(/\s+/g, ' ').trim().includes(t)) as HTMLButtonElement | undefined;
  const render = (): void => fix.detectChanges();
  const clic = (t: string): void => {
    const b = boton(t);
    if (!b) throw new Error(`no hay botón «${t}»`);
    b.click();
    render();
  };

  async function montar(mio: ChecadoPedido): Promise<void> {
    try { localStorage.clear(); } catch { /* sin almacenamiento */ }
    api = {
      checadoAlmacenes: vi.fn(() => of([{ id: 'w-01', code: '01', nombre: 'Padre Hidalgo' }])),
      checadoMio: vi.fn(() => of(mio)),
      checadoSiguiente: vi.fn(() => of({ estado: 'asignado', ya_era_tuyo: false, pedido: P({ id: 'chk-2', order_code: 'UD4001-0002790', destino: 'MISCELANEA SOL' }) })),
      checadoTerminar: vi.fn(() => of({ order_code: 'UD4001-0002781', destino: 'ABARROTES LUPITA', diferencias: [], etiquetas_cj: [{ n: 1, total: 2, sku: '06001', producto: 'SNICKERS', unidad: 'CJA' }, { n: 2, total: 2, sku: '06001', producto: 'SNICKERS', unidad: 'CJA' }], etiqueta_p: null, cajas_p: 0 })),
      checadoSoltar: vi.fn(() => of({ id: 'chk-1', soltado: true })),
    };
    imprimir = vi.spyOn(etiquetas, 'imprimirEtiquetas').mockImplementation(() => undefined);
    await TestBed.configureTestingModule({
      imports: [AlmacenChecarComponent],
      providers: [provideRouter([]), { provide: PickingService, useValue: api }, { provide: AuthService, useValue: { user: () => ({ warehouse_code: '01' }) } }],
    }).compileComponents();
    fix = TestBed.createComponent(AlmacenChecarComponent);
    c = fix.componentInstance;
    render();
  }

  afterEach(() => {
    imprimir?.mockRestore();
    fix?.destroy();
  });

  it('⭐ todo cuadra: «Terminar checado» termina en UN toque, con el lugar de espera que se escribió', async () => {
    await montar(P());
    const espera = el().querySelector('#ck-espera-ok') as HTMLInputElement;
    expect(espera).not.toBeNull();
    espera.value = 'A2'; espera.dispatchEvent(new Event('input')); render();
    clic('Terminar checado');
    expect(api['checadoTerminar']).toHaveBeenCalledWith('chk-1', 'A2');
    expect(c.fase()).toBe('terminado');
    expect(boton('Sí, terminar')).toBeUndefined();
  });

  it('NEGATIVO: con algo pendiente, terminar sigue pidiendo confirmar y enseña qué falta', async () => {
    await montar(PENDIENTE());
    clic('Terminar checado');
    expect(api['checadoTerminar']).not.toHaveBeenCalled();
    expect(texto()).toContain('Si terminas así, lo que falta sale incompleto');
    expect(boton('Sí, terminar')).toBeDefined();
  });

  it('⭐ al terminar, «Tomar siguiente» queda con el foco (el Enter de la pistola lo toma)', async () => {
    vi.useFakeTimers();
    try {
      await montar(P());
      clic('Terminar checado');
      vi.runAllTimers();
      expect(document.activeElement?.textContent).toContain('Tomar siguiente');
    } finally {
      vi.useRealTimers();
    }
  });

  it('⭐ «Soltar y tomar otro»: suelta y pide el siguiente saltándose el que soltó', async () => {
    await montar(PENDIENTE());
    clic('Soltar este pedido');
    clic('Soltar y tomar otro');
    expect(api['checadoSoltar']).toHaveBeenCalledWith('chk-1');
    expect(api['checadoSiguiente']).toHaveBeenCalledWith('w-01', undefined, 'chk-1');
    expect(c.fase()).toBe('checando');
    expect(texto()).toContain('UD4001-0002790');
  });

  it('si después de soltar no hay otro, dice las dos cosas: que lo soltó y por qué no hay más', async () => {
    await montar(PENDIENTE());
    api['checadoSiguiente'].mockReturnValueOnce(of({ estado: 'sin_trabajo', motivo: 'No hay pedidos surtidos por checar.', esperando_facturacion: 0, checados_fuera: 0 }));
    clic('Soltar este pedido');
    clic('Soltar y tomar otro');
    expect(c.fase()).toBe('listo');
    expect(texto()).toContain('Soltaste UD4001-0002781: volvió a la fila. No hay pedidos surtidos por checar.');
  });

  it('NEGATIVO: «Sí, soltarlo» sólo suelta, como antes (no toma otro)', async () => {
    await montar(PENDIENTE());
    clic('Soltar este pedido');
    clic('Sí, soltarlo');
    expect(api['checadoSiguiente']).not.toHaveBeenCalled();
    expect(c.fase()).toBe('listo');
  });
});
