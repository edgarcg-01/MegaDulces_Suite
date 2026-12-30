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
import { ReceivingClaimsService } from '../../compras/receiving-claims.service';
import { AlertsSocketService } from '../command-center/alerts-socket.service';
import { NotificationsBellComponent } from './notifications-bell.component';

/**
 * `[PQ.112.19]` Lo que no cuadró al recibir y Compras no ha decidido. El aviso del momento sólo le llega a quien tiene la Suite
 * abierta: la campana lo cuenta en el servidor para que quien entra después también lo vea.
 */
describe('NotificationsBellComponent · reclamos de recepción por decidir', () => {
  let fix: ComponentFixture<NotificationsBellComponent>;
  let undecided: ReturnType<typeof vi.fn>;
  let avisos: Subject<unknown>;
  const root = (): HTMLElement => fix.nativeElement as HTMLElement;
  const tick = async (): Promise<void> => { await fix.whenStable(); await new Promise((r) => setTimeout(r, 0)); fix.detectChanges(); };
  const abrir = async (): Promise<void> => { (root().querySelector('button[aria-label="Notificaciones"]') as HTMLButtonElement).click(); await tick(); };
  const renglon = (): HTMLAnchorElement | undefined =>
    Array.from(root().querySelectorAll('a')).find((a) => /reclamos? de recepción/i.test(a.textContent ?? '')) as HTMLAnchorElement | undefined;

  async function montar(permisos: string[], r: number | { status: number }, admin = false): Promise<void> {
    undecided = vi.fn(() => (typeof r === 'number' ? of({ undecided: r }) : throwError(() => r)));
    avisos = new Subject();
    const has = (p: string) => admin || permisos.includes(p);
    await TestBed.configureTestingModule({
      imports: [NotificationsBellComponent],
      providers: [
        provideRouter([]),
        { provide: AlertsSocketService, useValue: { connect: vi.fn(), alert$: avisos, connected: signal(true) } },
        { provide: FindingsService, useValue: { stats: () => of({}) } },
        { provide: ActionsService, useValue: { stats: () => of({}), list: () => of([]) } },
        { provide: AuthService, useValue: { user: () => ({ permissions: {} }) } },
        { provide: PermissionsService, useValue: { has: (p: string) => permisos.includes(p) || (admin && has(p) && p === Permission.COMPRAS_COSTO_DECIDIR), hasAny: (...p: string[]) => p.some((x) => permisos.includes(x)), isAdmin: () => admin } },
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
  }
  afterEach(() => fix?.destroy());

  it('⭐ los suma al contador y el renglón lleva a los que falta decidir', async () => {
    await montar([Permission.COMPRAS_COSTO_DECIDIR], 3);
    expect(fix.componentInstance.attentionCount()).toBe(3);
    await abrir();
    expect(renglon()!.textContent).toContain('3 reclamos de recepción por decidir');
    expect(renglon()!.getAttribute('href')).toBe('/compras/reclamos?status=open');
  });

  it('⭐ al llegar un aviso nuevo, el conteo se pone al día sin abrir la campana', async () => {
    await montar([Permission.COMPRAS_COSTO_DECIDIR], 1);
    undecided.mockReturnValue(of({ undecided: 2 }));
    avisos.next({ type: 'recepcion_no_cuadra', severity: 'warn', title: 'x', message: 'y', emitted_at: new Date().toISOString() });
    await tick();
    expect(fix.componentInstance.attentionCount()).toBe(2);
    expect(fix.componentInstance.feed()).toHaveLength(1);
  });

  it('en cero no hay renglón', async () => {
    await montar([Permission.COMPRAS_COSTO_DECIDIR], 0);
    await abrir();
    expect(renglon()).toBeUndefined();
  });

  it('⛔ si no se pudo leer, dice «sin medir», nunca cero', async () => {
    await montar([Permission.COMPRAS_COSTO_DECIDIR], { status: 500 });
    await abrir();
    expect(renglon()?.textContent).toContain('Reclamos de recepción: sin medir');
  });

  it('un 403 deja de preguntar', async () => {
    await montar([Permission.COMPRAS_COSTO_DECIDIR], { status: 403 });
    await abrir();
    expect(undecided).toHaveBeenCalledTimes(1);
    expect(renglon()).toBeUndefined();
  });

  it('⛔ quien sólo ve la bandeja, y el administrador, no lo cargan', async () => {
    await montar([Permission.COMPRAS_HALLAZGOS_VER, Permission.COMPRAS_HALLAZGOS_GESTIONAR], 3);
    await abrir();
    expect([undecided.mock.calls.length, renglon()]).toEqual([0, undefined]);
    fix.destroy(); TestBed.resetTestingModule();
    await montar([], 3, true);
    expect(undecided).not.toHaveBeenCalled();
  });
});
