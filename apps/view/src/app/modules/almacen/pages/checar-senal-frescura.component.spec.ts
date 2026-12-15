import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { of } from 'rxjs';
import type { ChecadoPedido } from '@megadulces/contracts';
import { AlmacenChecarComponent } from './almacen-checar.component';
import { PickingService } from '../../reparto/picking.service';
import { AuthService } from '../../../core/services/auth.service';
import { SENALES } from '../../comercial/pages/conteo-senal';

/**
 * `[GP.13.3]` (2026-12-14) UI.8: cada aviso de un escaneo vibra (y suena) distinto, con la tabla de señales del conteo.
 * UI.7: «no hay pedidos» con Kepler atrasado lo dice, para que no se lea como «no hay trabajo».
 */
const PEDIDO: ChecadoPedido = {
  id: 'chk-1', order_code: 'UD4001-0002781', destino: 'ABARROTES LUPITA', sucursal: '01', warehouse_id: 'w-01',
  started_at: new Date().toISOString(), cajas_p: [], ultimo_escaneo: null, renglones: [],
};

describe('Checar · señales del escaneo y frescura de Kepler (GP.13.3)', () => {
  let fix: ComponentFixture<AlmacenChecarComponent>;
  let api: Record<string, ReturnType<typeof vi.fn>>;
  let vibrate: ReturnType<typeof vi.fn>;
  const el = (): HTMLElement => fix.nativeElement as HTMLElement;
  const texto = (): string => el().textContent?.replace(/\s+/g, ' ') ?? '';
  const render = (): void => fix.detectChanges();

  async function montar(mio: ChecadoPedido | null, extra: Record<string, ReturnType<typeof vi.fn>> = {}): Promise<void> {
    localStorage.clear();
    vibrate = vi.fn(() => true);
    Object.defineProperty(navigator, 'vibrate', { value: vibrate, configurable: true, writable: true });
    api = {
      checadoAlmacenes: vi.fn(() => of([{ id: 'w-01', code: '01', nombre: 'Padre Hidalgo' }])),
      checadoMio: vi.fn(() => of(mio)),
      ...extra,
    };
    await TestBed.configureTestingModule({
      imports: [AlmacenChecarComponent],
      providers: [
        provideRouter([]),
        { provide: PickingService, useValue: api },
        { provide: AuthService, useValue: { user: () => ({ warehouse_code: '01' }) } },
      ],
    }).compileComponents();
    fix = TestBed.createComponent(AlmacenChecarComponent);
    render();
    await fix.whenStable();
    render();
  }

  function escanear(code: string): void {
    const input = el().querySelector('#ck-code') as HTMLInputElement;
    input.value = code;
    input.dispatchEvent(new Event('input'));
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
    render();
  }

  afterEach(() => TestBed.resetTestingModule());

  it('un código ajeno vibra con la señal de error; uno bueno, con la de anotado', async () => {
    const r = (resultado: string) => of({ resultado, mensaje: 'x', producto: null, pedido: PEDIDO });
    await montar(PEDIDO, { checadoEscanear: vi.fn().mockReturnValueOnce(r('ajeno')).mockReturnValueOnce(r('ok')) });
    escanear('7501000000001');
    expect(vibrate).toHaveBeenLastCalledWith(SENALES.error.vibrar);
    escanear('7501000000002');
    expect(vibrate).toHaveBeenLastCalledWith(SENALES.anotado.vibrar);
  });

  const sinTrabajo = (kepler_al: string | null) =>
    ({ checadoSiguiente: vi.fn(() => of({ estado: 'sin_trabajo', motivo: 'No hay pedidos surtidos por checar en esta sucursal.', esperando_facturacion: 0, checados_fuera: 0, kepler_al })) });
  const tomar = (): void => {
    (Array.from(el().querySelectorAll('button')).find((b) => b.textContent?.includes('Tomar siguiente')) as HTMLButtonElement).click();
    render();
  };

  it('sin trabajo y Kepler con 40 min sin llegar: lo dice', async () => {
    await montar(null, sinTrabajo(new Date(Date.now() - 40 * 60000).toISOString()));
    tomar();
    expect(texto()).toMatch(/Kepler tiene (40|41) min sin llegar/);
  });

  it('sin trabajo con Kepler al día: no avisa de atraso', async () => {
    await montar(null, sinTrabajo(new Date(Date.now() - 2 * 60000).toISOString()));
    tomar();
    expect(texto()).not.toContain('sin llegar');
    expect(texto()).not.toContain('No se pudo medir');
  });

  it('sin trabajo y la edad de Kepler no se pudo medir: se declara', async () => {
    await montar(null, sinTrabajo(null));
    tomar();
    expect(texto()).toContain('No se pudo medir qué tan al día está Kepler');
  });
});
