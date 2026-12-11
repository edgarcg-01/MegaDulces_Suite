import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { signal } from '@angular/core';
import { of, Subject, throwError } from 'rxjs';
import { Permission } from '../../../core/constants/permissions';
import { AuthService } from '../../../core/services/auth.service';
import { PermissionsService } from '../../../core/services/permissions.service';
import { DataScopeService } from '../../../core/services/data-scope.service';
import { DesktopNoticeService } from '../../../core/services/desktop-notice.service';
import { FindingsService } from '../../finanzas/findings.service';
import { ActionsService } from '../../finanzas/actions.service';
import { ServiceDeskService } from '../../servicio/service-desk.service';
import { EtiquetasService } from '../../tienda/etiquetas.service';
import { ComprasService } from '../../compras/compras.service';
import { EntradasService } from '../../compras/entradas.service';
import { AlertsSocketService } from '../command-center/alerts-socket.service';
import { NotificationsBellComponent } from './notifications-bell.component';

/**
 * `[OPS.PERM.1]` La campana deja de pedir las devueltas cuando el servidor contesta 403.
 *
 * Medido el 2026-12-10: `etiquetas.01` recibía un 403 en `goods-receipts/devueltas` cada minuto exacto, toda
 * la jornada. Un 403 no se arregla reintentando; cualquier otro fallo (la red, un 500) sí puede pasar solo, y
 * ahí la campana sigue preguntando. Las dos mitades van juntas: una sin la otra no prueba nada.
 */
describe('NotificationsBellComponent · devueltas negadas', () => {
  let fix: ComponentFixture<NotificationsBellComponent>;
  let devueltas: ReturnType<typeof vi.fn>;
  const tick = async (): Promise<void> => { await fix.whenStable(); await new Promise((r) => setTimeout(r, 0)); fix.detectChanges(); };

  async function montar(status: number): Promise<void> {
    devueltas = vi.fn(() => throwError(() => ({ status })));
    await TestBed.configureTestingModule({
      imports: [NotificationsBellComponent],
      providers: [
        provideRouter([]),
        { provide: AlertsSocketService, useValue: { connect: vi.fn(), alert$: new Subject(), connected: signal(true) } },
        { provide: FindingsService, useValue: { stats: () => of({}) } },
        { provide: ActionsService, useValue: { stats: () => of({}) } },
        { provide: AuthService, useValue: { user: () => ({ permissions: { [Permission.COMPRAS_ENTRADAS_GESTIONAR]: true } }) } },
        { provide: PermissionsService, useValue: { has: () => false, hasAny: () => false, isAdmin: () => false } },
        { provide: DataScopeService, useValue: { dim: () => of(null) } },
        { provide: ServiceDeskService, useValue: { notifications: () => of([]) } },
        { provide: EtiquetasService, useValue: { notices: () => of([]) } },
        { provide: ComprasService, useValue: { porAprobar: () => of({ n: 0, monto: 0, recientes: [] }) } },
        { provide: EntradasService, useValue: { devueltas } },
        { provide: DesktopNoticeService, useValue: { permiso: signal('granted'), mostrar: vi.fn(), solicitar: vi.fn() } },
      ],
    }).compileComponents();
    fix = TestBed.createComponent(NotificationsBellComponent);
    fix.detectChanges();
    await tick();
  }

  beforeEach(() => { vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] }); });
  afterEach(() => { fix?.destroy(); vi.useRealTimers(); });

  it('⭐ con un 403 pregunta UNA vez y ya no vuelve a preguntar, ni con el reloj ni al abrir la campana', async () => {
    await montar(403);
    expect(devueltas).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(180_000);
    await tick();
    fix.componentInstance.toggle();
    await tick();
    expect(devueltas).toHaveBeenCalledTimes(1);
  });

  it('con un fallo que no es 403 (un 500) sigue preguntando cada minuto — la contraparte', async () => {
    await montar(500);
    vi.advanceTimersByTime(180_000);
    await tick();
    expect(devueltas).toHaveBeenCalledTimes(4);
  });
});
