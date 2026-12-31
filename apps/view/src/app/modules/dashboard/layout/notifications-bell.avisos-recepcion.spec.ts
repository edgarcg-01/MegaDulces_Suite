import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { signal } from '@angular/core';
import { of, Subject } from 'rxjs';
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
import { ReceivingClaimsService } from '../../compras/receiving-claims.service';
import { AlertsSocketService } from '../command-center/alerts-socket.service';
import { NotificationsBellComponent } from './notifications-bell.component';

/** `[PQ.112.23]` Órdenes que no avanzan y avisos de la recepción: su propio renglón, aparte de los reclamos (DR46). */
describe('NotificationsBellComponent · avisos de recepción', () => {
  let fix: ComponentFixture<NotificationsBellComponent>;
  let undecided: ReturnType<typeof vi.fn>;
  let avisos: Subject<unknown>;
  const root = (): HTMLElement => fix.nativeElement as HTMLElement;
  const tick = async (): Promise<void> => { await fix.whenStable(); await new Promise((r) => setTimeout(r, 0)); fix.detectChanges(); };
  const renglon = (): HTMLAnchorElement | undefined => Array.from(root().querySelectorAll('a')).find((a) => /avisos? de recepción/i.test(a.textContent ?? ''));

  async function montar(r: { undecided: number; waiting?: number }): Promise<void> {
    undecided = vi.fn(() => of(r));
    avisos = new Subject();
    const has = (p: string) => p === Permission.COMPRAS_COSTO_DECIDIR;
    await TestBed.configureTestingModule({
      imports: [NotificationsBellComponent],
      providers: [
        provideRouter([]),
        { provide: AlertsSocketService, useValue: { connect: vi.fn(), alert$: avisos, connected: signal(true) } },
        { provide: FindingsService, useValue: { stats: () => of({}) } },
        { provide: ActionsService, useValue: { stats: () => of({}), list: () => of([]) } },
        { provide: AuthService, useValue: { user: () => ({ permissions: {} }) } },
        { provide: PermissionsService, useValue: { has, hasAny: (...p: string[]) => p.some(has), isAdmin: () => false } },
        { provide: DataScopeService, useValue: { dim: () => of(null) } },
        { provide: ServiceDeskService, useValue: { notifications: () => of([]) } },
        { provide: EtiquetasService, useValue: { notices: () => of([]) } },
        { provide: ComprasService, useValue: { porAprobar: () => of({ n: 0, monto: 0, recientes: [] }) } },
        { provide: ReceivingClaimsService, useValue: { undecided } },
        { provide: DesktopNoticeService, useValue: { permiso: signal('granted'), mostrar: vi.fn(), solicitar: vi.fn() } },
      ],
    }).compileComponents();
    fix = TestBed.createComponent(NotificationsBellComponent);
    fix.detectChanges();
    await tick();
    (root().querySelector('button[aria-label="Notificaciones"]') as HTMLButtonElement).click();
    await tick();
  }
  afterEach(() => fix?.destroy());

  it('⭐ sin reclamos por decidir también se ve, suma al contador y lleva a la bandeja', async () => {
    await montar({ undecided: 0, waiting: 2 });
    expect(fix.componentInstance.attentionCount()).toBe(2);
    expect(renglon()!.textContent).toContain('2 avisos de recepción por atender');
    expect(renglon()!.getAttribute('href')).toBe('/compras/reclamos?status=open');
  });

  it('con un servidor anterior, que no los manda, no hay renglón', async () => {
    await montar({ undecided: 3 });
    expect(fix.componentInstance.attentionCount()).toBe(3);
    expect(renglon()).toBeUndefined();
  });

  it('⭐ al llegar el aviso de una orden detenida, el conteo se pone al día', async () => {
    await montar({ undecided: 0, waiting: 0 });
    undecided.mockReturnValue(of({ undecided: 0, waiting: 1 }));
    avisos.next({ type: 'recepcion_detenida', severity: 'warn', title: 'x', message: 'y', emitted_at: new Date().toISOString() });
    await tick();
    expect(fix.componentInstance.rwN()).toBe(1);
  });
});
