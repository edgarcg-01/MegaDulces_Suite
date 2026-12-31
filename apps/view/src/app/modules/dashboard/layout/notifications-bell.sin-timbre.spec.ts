import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { signal } from '@angular/core';
import { of, Subject, throwError } from 'rxjs';
import type { CobroSinTimbreDto, CobrosSinTimbreDto } from '@megadulces/contracts';
import { Permission } from '../../../core/constants/permissions';
import { AuthService } from '../../../core/services/auth.service';
import { PermissionsService } from '../../../core/services/permissions.service';
import { DataScopeService } from '../../../core/services/data-scope.service';
import { DesktopNoticeService } from '../../../core/services/desktop-notice.service';
import { FindingsService } from '../../finanzas/findings.service';
import { ActionsService } from '../../finanzas/actions.service';
import { CobrosClientesApi } from '../../finanzas/cobros-clientes.service';
import { ServiceDeskService } from '../../servicio/service-desk.service';
import { EtiquetasService } from '../../tienda/etiquetas.service';
import { ComprasService } from '../../compras/compras.service';
import { AlertsSocketService } from '../command-center/alerts-socket.service';
import { NotificationsBellComponent } from './notifications-bell.component';

/**
 * `[CAU.1.6]` A Crédito y Cobranza y a Tesorería les avisa la campana cuando un cobro que registró la Suite lleva 48 h
 * sin timbre (Edgar, 2026-12-15: «sí, constrúyelo así»). Casi siempre es cero: el renglón sólo aparece si hay alguno o
 * si no se pudo leer, y un fallo nunca se pinta como cero.
 */
const cobro = (folio: string): CobroSinTimbreDto => ({
  renglon_banco: folio, fecha_banco: '2026-12-10', sucursal: '06', folio, cliente: 'C1', cliente_nombre: 'ABARROTES LUPITA',
  factura: 'UD0801-0000951', importe: 1500, forma_pago: '03', registrado_en: '2026-12-11T17:00:00.000Z', horas: 76,
});
const resp = (...folios: string[]): CobrosSinTimbreDto => ({ cobros: folios.map(cobro), desde_horas: 48 });

describe('NotificationsBellComponent · cobros de clientes sin timbre', () => {
  let fix: ComponentFixture<NotificationsBellComponent>;
  let sinTimbre: ReturnType<typeof vi.fn>;
  const root = (): HTMLElement => fix.nativeElement as HTMLElement;
  const tick = async (): Promise<void> => { await fix.whenStable(); await new Promise((r) => setTimeout(r, 0)); fix.detectChanges(); };
  const abrir = async (): Promise<void> => { (root().querySelector('button[aria-label="Notificaciones"]') as HTMLButtonElement).click(); await tick(); };
  const renglon = (): HTMLAnchorElement | undefined =>
    Array.from(root().querySelectorAll('a')).find((a) => /sin timbre/i.test(a.textContent ?? '')) as HTMLAnchorElement | undefined;

  async function montar(permisos: string[], r: CobrosSinTimbreDto | { status: number }): Promise<void> {
    sinTimbre = vi.fn(() => ('status' in r ? throwError(() => r) : of(r)));
    const has = (p: string) => permisos.includes(p);
    await TestBed.configureTestingModule({
      imports: [NotificationsBellComponent],
      providers: [
        provideRouter([]),
        { provide: AlertsSocketService, useValue: { connect: vi.fn(), alert$: new Subject(), connected: signal(true) } },
        { provide: FindingsService, useValue: { stats: () => of({}) } },
        { provide: ActionsService, useValue: { stats: () => of({}) } },
        { provide: AuthService, useValue: { user: () => ({ permissions: {} }) } },
        { provide: PermissionsService, useValue: { has, hasAny: (...p: string[]) => p.some(has), isAdmin: () => false } },
        { provide: DataScopeService, useValue: { dim: () => of(null) } },
        { provide: ServiceDeskService, useValue: { notifications: () => of([]) } },
        { provide: EtiquetasService, useValue: { notices: () => of([]) } },
        { provide: ComprasService, useValue: { porAprobar: () => of({ n: 0, monto: 0, recientes: [] }) } },
        { provide: CobrosClientesApi, useValue: { sinTimbre } },
        { provide: DesktopNoticeService, useValue: { permiso: signal('granted'), mostrar: vi.fn(), solicitar: vi.fn() } },
      ],
    }).compileComponents();
    fix = TestBed.createComponent(NotificationsBellComponent);
    fix.detectChanges();
    await tick();
  }
  afterEach(() => fix?.destroy());

  it('⭐ con cobros sin timbre, el contador los suma y el renglón lleva a Crédito › Cobros de clientes', async () => {
    await montar([Permission.FINANCE_BANK_COBRO_CLIENTE_SIN_TIMBRE], resp('0001080', '0001081'));
    expect(sinTimbre).toHaveBeenCalledTimes(1);
    expect(fix.componentInstance.attentionCount()).toBe(2);
    await abrir();
    const a = renglon()!;
    expect(a.textContent).toContain('2 cobro(s) de clientes sin timbre');
    expect(a.getAttribute('href')).toBe('/finanzas/credito/cobros-clientes');
  });

  it('en cero no hay renglón (es lo normal) y no suma', async () => {
    await montar([Permission.FINANCE_BANK_COBRO_CLIENTE_SIN_TIMBRE], resp());
    expect(fix.componentInstance.attentionCount()).toBe(0);
    await abrir();
    expect(renglon()).toBeUndefined();
  });

  it('⛔ si no se pudo leer, dice «sin medir», nunca cero', async () => {
    await montar([Permission.FINANCE_BANK_COBRO_CLIENTE_SIN_TIMBRE], { status: 500 });
    await abrir();
    expect(renglon()?.textContent).toContain('Cobros sin timbre: sin medir');
  });

  it('un 403 deja de preguntar: abrir la campana no vuelve a leer', async () => {
    await montar([Permission.FINANCE_BANK_COBRO_CLIENTE_SIN_TIMBRE], { status: 403 });
    await abrir();
    expect(sinTimbre).toHaveBeenCalledTimes(1);
    expect(renglon()).toBeUndefined();
  });

  it('⛔ sin la llave no se pregunta nada', async () => {
    await montar([Permission.FINANCE_BANK_VER], resp('0001080'));
    await abrir();
    expect(sinTimbre).not.toHaveBeenCalled();
    expect(renglon()).toBeUndefined();
  });
});
