// `[VTK.26]` El aviso de lo que otra persona dejó sin subir en este teléfono, en el marco de la app.
//
// Lo que importa: (1) si hay algo de otra persona, la vendedora en sesión lo ve arriba, con palabras
// (no sólo color) y como región de estado; (2) si no hay, no aparece nada; (3) si la consulta falla, la
// app sigue (el aviso no aparece, no se rompe el marco).
import { CUSTOM_ELEMENTS_SCHEMA, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { of } from 'rxjs';
import { VendorShellComponent } from './vendor-shell.component';
import { VendorChecadorPreciosComponent } from './pages/vendor-checador-precios.component';
import { VendorCotizarEncabezadoComponent } from './components/cotizar-encabezado.component';
import { AuthService } from '../../core/services/auth.service';
import { PermissionsService } from '../../core/services/permissions.service';
import { ThemeService } from '../../core/services/theme.service';
import { RoutePingService } from '../../core/services/route-ping.service';
import { PushService } from '../../core/services/push.service';
import { OfflineOrderService } from '../../core/services/offline-order.service';
import { OfflineSyncService } from '../../core/services/offline-sync.service';
import { PresaleStatusService } from './presale-status.service';
import { VendorService } from './vendor.service';
import { ChecadorPreciosService } from './checador-precios.service';

const AVISO =
  'En este teléfono hay 3 pedidos y 1 ticket de ruta sin subir de otra persona. Se suben cuando esa persona entre aquí con su usuario.';

async function montar(aviso: () => Promise<string | null>) {
  TestBed.overrideComponent(VendorShellComponent, {
    remove: { imports: [VendorChecadorPreciosComponent, VendorCotizarEncabezadoComponent] },
    add: { schemas: [CUSTOM_ELEMENTS_SCHEMA] },
  });
  await TestBed.configureTestingModule({
    imports: [VendorShellComponent],
    providers: [
      provideRouter([]),
      { provide: AuthService, useValue: { user: () => ({ sub: 'u1', username: 'Rosa' }), logout: vi.fn() } },
      { provide: PermissionsService, useValue: { has: () => false } },
      { provide: ThemeService, useValue: { isMonochrome: () => false, toggleMonochrome: vi.fn() } },
      {
        provide: RoutePingService,
        useValue: { startShift: vi.fn(), endShift: vi.fn(), trackingHealth: signal('ok'), bgActive: signal(false), bgError: signal(null), openSettings: vi.fn() },
      },
      { provide: PushService, useValue: { supported: () => false, permission: () => 'default', enable: vi.fn() } },
      { provide: OfflineOrderService, useValue: { count: vi.fn(async () => 0) } },
      {
        provide: OfflineSyncService,
        useValue: { getDeadCount: vi.fn(async () => 0), avisoDePendientesAjenos: vi.fn(aviso), retryAllDead: vi.fn() },
      },
      { provide: PresaleStatusService, useValue: { unseen: () => of({ unseen_reports: 0 }) } },
      { provide: VendorService, useValue: { myStockSources: () => of(null) } },
      { provide: ChecadorPreciosService, useValue: { asegurarCopia: vi.fn(async () => undefined) } },
    ],
  }).compileComponents();
  const fix = TestBed.createComponent(VendorShellComponent);
  fix.detectChanges();
  for (let i = 0; i < 4; i++) {
    await new Promise<void>((r) => setTimeout(r, 0));
    fix.detectChanges();
  }
  return { el: fix.nativeElement as HTMLElement };
}

describe('Marco de la app · [VTK.26] lo que otra persona dejó sin subir', () => {
  afterEach(() => TestBed.resetTestingModule());

  it('⭐ si hay algo de otra persona, se dice arriba, con palabras y como región de estado', async () => {
    const { el } = await montar(async () => AVISO);
    const banner = el.querySelector('.ajenos-banner') as HTMLElement;
    expect(banner).not.toBeNull();
    expect(banner.getAttribute('role')).toBe('status');
    expect(banner.textContent?.replace(/\s+/g, ' ').trim()).toBe(AVISO);
  });

  it('⛔ [negativa] si no hay nada de nadie más, no hay aviso', async () => {
    const { el } = await montar(async () => null);
    expect(el.querySelector('.ajenos-banner')).toBeNull();
  });

  it('⛔ [negativa] si la consulta falla, el marco sigue y no inventa un aviso', async () => {
    const { el } = await montar(async () => {
      throw new Error('Dexie no abrió');
    });
    expect(el.querySelector('.ajenos-banner')).toBeNull();
    expect(el.querySelector('.vendor-shell')).not.toBeNull();
  });
});
