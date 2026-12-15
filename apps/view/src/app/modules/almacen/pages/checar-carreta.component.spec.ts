import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { of } from 'rxjs';
import type { ChecadoPedido } from '@megadulces/contracts';
import { AlmacenChecarComponent } from './almacen-checar.component';
import { PickingService } from '../../reparto/picking.service';
import { AuthService } from '../../../core/services/auth.service';

/**
 * `[GP.13.2]` (2026-12-14) Escanear la carreta abre el pedido que trae: el escáner manda el código y Enter, la
 * pantalla lo pide al servidor por el mismo camino que «Tomar siguiente», y si no se abre dice por qué de ESA carreta.
 */
const PEDIDO: ChecadoPedido = {
  id: 'chk-9', order_code: 'UD4001-0002790', destino: 'ABARROTES LUPITA', sucursal: '01', warehouse_id: 'w-01',
  started_at: new Date().toISOString(), cajas_p: [], ultimo_escaneo: null, renglones: [],
};

describe('Checar · escanear la carreta (GP.13.2)', () => {
  let fix: ComponentFixture<AlmacenChecarComponent>;
  let api: Record<string, ReturnType<typeof vi.fn>>;
  const el = (): HTMLElement => fix.nativeElement as HTMLElement;
  const texto = (): string => el().textContent?.replace(/\s+/g, ' ') ?? '';
  const render = (): void => fix.detectChanges();

  async function montar(siguiente: unknown): Promise<void> {
    localStorage.clear();
    api = {
      checadoAlmacenes: vi.fn(() => of([{ id: 'w-01', code: '01', nombre: 'Padre Hidalgo' }])),
      checadoMio: vi.fn(() => of(null)),
      checadoSiguiente: vi.fn(() => of(siguiente)),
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
    const input = el().querySelector('#ck-carreta') as HTMLInputElement;
    input.value = code;
    input.dispatchEvent(new Event('input'));
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
    render();
  }

  afterEach(() => TestBed.resetTestingModule());

  it('Enter en el campo de la carreta pide ESA carreta (en mayúsculas) y abre su pedido', async () => {
    await montar({ estado: 'asignado', ya_era_tuyo: false, pedido: PEDIDO });
    escanear(' c012 ');
    expect(api['checadoSiguiente']).toHaveBeenCalledWith('w-01', undefined, undefined, 'C012');
    expect(texto()).toContain('UD4001-0002790');
  });

  it('si la carreta no abre pedido, el aviso nombra la carreta y su motivo', async () => {
    await montar({
      estado: 'sin_trabajo', motivo: 'La carreta C012 no trae pedido: se le asigna al empezar a surtir.',
      esperando_facturacion: 0, checados_fuera: 0, carreta: 'C012',
    });
    escanear('C012');
    expect(texto()).toContain('La carreta C012 no abrió un pedido');
    expect(texto()).toContain('no trae pedido');
    expect(texto()).not.toContain('No hay pedidos por checar');
  });

  it('un Enter con el campo vacío no pide nada', async () => {
    await montar({ estado: 'asignado', ya_era_tuyo: false, pedido: PEDIDO });
    escanear('   ');
    expect(api['checadoSiguiente']).not.toHaveBeenCalled();
  });
});
