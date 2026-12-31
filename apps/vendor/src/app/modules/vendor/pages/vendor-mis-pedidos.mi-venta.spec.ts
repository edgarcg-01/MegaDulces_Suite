import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { MessageService } from 'primeng/api';
import { NEVER, of, throwError } from 'rxjs';
import { PermissionsService } from '../../../core/services/permissions.service';
import { OfflineOrderService } from '../../../core/services/offline-order.service';
import { MiVentaService } from '../mi-venta.service';
import { PresaleStatusService } from '../presale-status.service';
import { RecuentoDiaService } from '../recuento-dia.service';
import { RouteDayService } from '../route-day.service';
import { VendorService } from '../vendor.service';
import { VendorMisPedidosComponent } from './vendor-mis-pedidos.component';

/** `[MCP.92]` La pestaña «Mi venta» vive en «Pedidos», se abre por la URL y no se pide hasta abrirla. */
describe('[MCP.92] «Mi venta» dentro de «Pedidos»', () => {
  afterEach(() => { TestBed.resetTestingModule(); localStorage.clear(); });

  it('al tocarla cambia la dirección, muestra la venta y esconde la lista; al volver, regresa', async () => {
    const venta = { venta: vi.fn(() => NEVER), productos: vi.fn(() => NEVER) };
    await TestBed.configureTestingModule({
      imports: [VendorMisPedidosComponent],
      providers: [
        provideRouter([{ path: 'vendor/mis-pedidos', component: VendorMisPedidosComponent }]),
        { provide: MiVentaService, useValue: venta },
        { provide: PresaleStatusService, useValue: { status: () => of({ today: '2026-12-30', data: [], unseen_reports: 0 }), markSeen: vi.fn(), unseen: vi.fn() } },
        { provide: VendorService, useValue: {} },
        { provide: RecuentoDiaService, useValue: { dia: () => throwError(() => ({})) } },
        { provide: OfflineOrderService, useValue: { pendingSummaries: () => Promise.resolve([]) } },
        { provide: MessageService, useValue: { add: vi.fn() } },
        { provide: RouteDayService, useValue: { today: () => of({ state: 'sin_iniciar' }) } },
        { provide: PermissionsService, useValue: { has: () => false, hasAny: () => false } },
      ],
    }).compileComponents();
    const router = TestBed.inject(Router);
    const { RouterTestingHarness } = await import('@angular/router/testing');
    const h = await RouterTestingHarness.create('/vendor/mis-pedidos');
    const el = h.routeNativeElement as HTMLElement;
    const tocar = async (t: string) => {
      ([...el.querySelectorAll('.mp-seg button')].find((b) => b.textContent?.trim() === t) as HTMLButtonElement).click();
      await h.fixture.whenStable();
      h.detectChanges();
    };
    expect(venta.venta).not.toHaveBeenCalled();
    await tocar('Mi venta');
    expect(router.url).toBe('/vendor/mis-pedidos?ver=venta');
    expect(el.querySelector('app-vendor-mi-venta')).toBeTruthy();
    expect(el.textContent).not.toContain('Mis pedidos');
    expect(venta.venta).toHaveBeenCalledTimes(1);
    await tocar('Pedidos');
    expect(router.url).toBe('/vendor/mis-pedidos');
    expect(el.querySelector('app-vendor-mi-venta')).toBeNull();
  });
});
