import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { MessageService } from 'primeng/api';
import { Subject, of } from 'rxjs';
import { vi } from 'vitest';
import { AuthService } from '../../../core/services/auth.service';
import { PermissionsService } from '../../../core/services/permissions.service';
import { Permission } from '../../../core/constants/permissions';
import { ThemeService } from '../../../core/services/theme.service';
import { DataUpdateService } from '../../../core/services/data-update.service';
import { WebSocketService } from '../../../core/services/websocket.service';
import { HapticService } from '../../../core/services/haptic.service';
import { CountFocusService } from '../../../core/services/count-focus.service';
import { DataScopeService } from '../../../core/services/data-scope.service';
import { FindingsService } from '../../finanzas/findings.service';
import { ActionsService } from '../../finanzas/actions.service';
import { ServiceDeskService } from '../../servicio/service-desk.service';
import { EtiquetasService } from '../../tienda/etiquetas.service';
import { AlertsSocketService } from '../command-center/alerts-socket.service';
import { LayoutComponent } from './layout.component';

/**
 * `[CSU.51]` «Depósitos por identificar» en Finanzas › Ingresos, para toda persona con una de las tres llaves. Crédito y
 * Cobranza tiene la llave de Bancos (mig `cau16`) y busca sus depósitos en Ingresos: la entrada va aunque la pantalla
 * también sea pestaña de «Bancos y conciliación» (Francisco, 2026-12-29). A quien no ve Bancos, esa área lo mandaba aquí
 * con un rótulo que no dice lo que abre, y deja de salirle. Se prueba con el layout de verdad y el menú de verdad, ya
 * filtrado y sin repetidos (`mapGroups`).
 */
type ItemNav = { label: string; route: string };
type Grupo = { title: string; items: ItemNav[] };
type Interno = { finanzasNavGroups: Grupo[]; mapGroups(g: Grupo[], filtrar: boolean): Grupo[] };

const RUTA = '/finanzas/depositos-por-identificar';

function menu(claves: string[], admin = false): Grupo[] {
  vi.stubGlobal('matchMedia', (q: string) => ({ media: q, matches: false, onchange: null, addEventListener: () => undefined,
    removeEventListener: () => undefined, addListener: () => undefined, removeListener: () => undefined, dispatchEvent: () => false }));
  const set = new Set(claves);
  TestBed.configureTestingModule({
    imports: [LayoutComponent],
    providers: [
      provideRouter([]),
      MessageService,
      { provide: AuthService, useValue: { user: () => ({ username: 'prueba', role_name: 'prueba', permissions: Object.fromEntries(claves.map((c) => [c, true])) }) } },
      { provide: PermissionsService, useValue: { has: (p: string) => admin || set.has(p), hasAny: (...ps: string[]) => admin || ps.some((p) => set.has(p)), isAdmin: () => admin } },
      { provide: ThemeService, useValue: { isMonochrome: () => true, toggle: vi.fn() } },
      { provide: DataUpdateService, useValue: { hasPendingUpdate: signal(false), init: vi.fn(), destroy: vi.fn() } },
      { provide: WebSocketService, useValue: { connected: signal(false) } },
      { provide: HapticService, useValue: { tap: vi.fn(), impact: vi.fn() } },
      { provide: CountFocusService, useValue: { active: signal(false) } },
      { provide: DataScopeService, useValue: { dim: () => of(null) } },
      { provide: AlertsSocketService, useValue: { connect: vi.fn(), disconnect: vi.fn(), alert$: new Subject(), connected: signal(false) } },
      { provide: FindingsService, useValue: { stats: () => of({}) } },
      { provide: ActionsService, useValue: { stats: () => of({}) } },
      { provide: ServiceDeskService, useValue: { notifications: () => of([]) } },
      { provide: EtiquetasService, useValue: { notices: () => of([]) } },
    ],
  });
  const cmp = TestBed.createComponent(LayoutComponent).componentInstance as unknown as Interno;
  return cmp.mapGroups(cmp.finanzasNavGroups, true);
}

const entradasA = (grupos: Grupo[], ruta: string): string[] =>
  grupos.flatMap((g) => g.items.filter((i) => i.route === ruta).map((i) => `${g.title} › ${i.label}`));

describe('[CSU.51] menú de Finanzas: «Depósitos por identificar» en Ingresos', () => {
  afterEach(() => { TestBed.resetTestingModule(); vi.unstubAllGlobals(); });

  it('⭐ Crédito y Cobranza como es en prod (lista de clientes Y Bancos) la ve en Ingresos, y Bancos sigue abriendo Bancos', () => {
    const grupos = menu([Permission.FINANCE_BANK_VER, Permission.FINANCE_BANK_IDENTIFICAR_CLIENTES]);
    expect(entradasA(grupos, RUTA)).toEqual(['Ingresos › Depósitos por identificar']);
    expect(entradasA(grupos, '/finanzas/bancos')).toEqual(['Caja y bancos › Bancos y conciliación']);
  });

  it('quien sólo tiene la lista de clientes (sin Bancos) la ve UNA vez, en Ingresos', () => {
    expect(entradasA(menu([Permission.FINANCE_BANK_IDENTIFICAR_CLIENTES]), RUTA)).toEqual(['Ingresos › Depósitos por identificar']);
  });

  it('⛔ NEGATIVA — sin Bancos ya no le sale «Bancos y conciliación», que la mandaba al mismo lugar con otro nombre', () => {
    const labels = menu([Permission.FINANCE_BANK_IDENTIFICAR_CLIENTES]).flatMap((g) => g.items.map((i) => i.label));
    expect(labels).not.toContain('Bancos y conciliación');
  });

  it('quien identifica la lista de las sucursales también la ve en Ingresos', () => {
    expect(entradasA(menu([Permission.FINANCE_BANK_IDENTIFICAR_TIENDAS]), RUTA)).toEqual(['Ingresos › Depósitos por identificar']);
  });

  it('Tesorería (Bancos y la lista de lo demás) la ve en Ingresos y conserva «Bancos y conciliación»', () => {
    const grupos = menu([Permission.FINANCE_BANK_VER, Permission.FINANCE_BANK_IDENTIFICAR_RESTO]);
    expect(entradasA(grupos, RUTA)).toEqual(['Ingresos › Depósitos por identificar']);
    expect(entradasA(grupos, '/finanzas/bancos')).toEqual(['Caja y bancos › Bancos y conciliación']);
  });

  it('⛔ NEGATIVA — sin ninguna de las tres llaves no aparece, aunque vea los Depósitos de Crédito', () => {
    expect(entradasA(menu([Permission.FINANCE_CREDITO_DEPOSITOS_VER]), RUTA)).toEqual([]);
  });

  it('⛔ NEGATIVA — ver Bancos no basta: sin una de las tres llaves no aparece', () => {
    expect(entradasA(menu([Permission.FINANCE_BANK_VER]), RUTA)).toEqual([]);
  });

  it('el administrador la ve en Ingresos y entra a Bancos por «Bancos y conciliación»', () => {
    const grupos = menu([], true);
    expect(entradasA(grupos, RUTA)).toEqual(['Ingresos › Depósitos por identificar']);
    expect(entradasA(grupos, '/finanzas/bancos')).toEqual(['Caja y bancos › Bancos y conciliación']);
  });
});
