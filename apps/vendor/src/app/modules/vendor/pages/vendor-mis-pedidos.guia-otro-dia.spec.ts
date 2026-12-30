import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { MessageService } from 'primeng/api';
import { of, throwError } from 'rxjs';
import { PermissionsService } from '../../../core/services/permissions.service';
import { OfflineOrderService } from '../../../core/services/offline-order.service';
import { PresaleLoadService } from '../../presale/presale-load.service';
import { PresaleStatusService } from '../presale-status.service';
import { RecuentoDiaService } from '../recuento-dia.service';
import { RouteDayService } from '../route-day.service';
import { VendorService } from '../vendor.service';
import { VendorMisPedidosComponent } from './vendor-mis-pedidos.component';

/** `[MCP.91]` En «Pedidos», al ver «Ayer» se puede formar la guía de lo cobrado (antes sólo en «Hoy»). */
describe('[MCP.91] «Pedidos»: la guía desde otro día', () => {
  afterEach(() => { TestBed.resetTestingModule(); localStorage.clear(); });

  it('al tocar «Ayer» vuelve a pedir lo cobrado, lo muestra y genera la guía', async () => {
    const r = { mine: [], source: 'propios', today: '2026-12-30', available: [{
      id: 'a', code: 'PD-A', customer_name: 'TIENDA A', total: 100, link: null, stage: 'cobrado', due: 'vencido', sales_route: '1V001',
      created_at: '2026-12-29T16:00:00.000Z', requested_delivery_date: '2026-12-29', group_id: null, group_code: null }] };
    const carga = {
      misSucursales: () => of([]), miSucursalDeFicha: () => of(null), campo: vi.fn(() => of(r)), cargar: vi.fn(() => of({ ...r, available: [] })),
    };
    await TestBed.configureTestingModule({
      imports: [VendorMisPedidosComponent],
      providers: [
        provideRouter([]),
        { provide: PresaleLoadService, useValue: carga },
        { provide: PresaleStatusService, useValue: { status: () => of({ today: '2026-12-30', data: [], unseen_reports: 0 }), markSeen: vi.fn(), unseen: vi.fn() } },
        { provide: VendorService, useValue: {} },
        { provide: RecuentoDiaService, useValue: { dia: () => throwError(() => ({})) } },
        { provide: OfflineOrderService, useValue: { pendingSummaries: () => Promise.resolve([]) } },
        { provide: MessageService, useValue: { add: vi.fn() } },
        { provide: RouteDayService, useValue: { today: () => of({ state: 'sin_iniciar' }) } },
        { provide: PermissionsService, useValue: { has: () => false, hasAny: () => true } },
      ],
    }).compileComponents();
    const fix = TestBed.createComponent(VendorMisPedidosComponent);
    fix.detectChanges();
    await fix.whenStable();
    fix.detectChanges();
    const el = fix.nativeElement as HTMLElement;
    const boton = (t: string) => [...el.querySelectorAll('button')].find((b) => b.textContent?.includes(t)) as HTMLButtonElement;
    const pedidas = carga.campo.mock.calls.length;
    boton('Ayer').click();
    fix.detectChanges();
    expect(carga.campo.mock.calls.length).toBe(pedidas + 1);
    expect((el.querySelector('app-presale-load') as HTMLElement).hidden).toBe(false);
    expect(el.querySelector('app-presale-load')?.textContent).toContain('Cobrados sin guía · 1');
    boton('Generar guía · 1 pedido').click();
    expect(carga.cargar).toHaveBeenCalledWith(['a'], null);
  });
});
