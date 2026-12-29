import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { PermissionsService } from '../../../core/services/permissions.service';
import { AuthService } from '../../../core/services/auth.service';
import { Permission } from '../../../core/constants/permissions';
import { CORTES_ARQUEOS_TABS } from '../../../modules/finanzas/cortes-arqueos-tabs';
import { ESPERA_ADELANTO_MS, PageTabsComponent, type PageTab } from './page-tabs.component';

/**
 * `[CSU.35b]` La barra adelanta el código de una pestaña hermana. Lo que se defiende: no compite con la pantalla que la
 * persona abrió, no baja nada a quien no ve la pestaña, y salir antes de tiempo lo cancela.
 */
@Component({ standalone: true, imports: [PageTabsComponent], template: `<app-page-tabs [tabs]="tabs()" [variant]="variante()" />` })
class HostComponent { readonly tabs = signal<PageTab[]>([]); readonly variante = signal<'liquid' | 'underline'>('liquid'); }

describe('[CSU.35b] PageTabsComponent — adelantar el código de una pestaña', () => {
  const VER = Permission.FINANCE_CORTES_VER;
  function montar(permisos: Record<string, boolean>, preload: () => Promise<unknown>, variante: 'liquid' | 'underline' = 'liquid') {
    TestBed.configureTestingModule({
      imports: [HostComponent],
      providers: [provideRouter([]),
        { provide: PermissionsService, useValue: { has: () => false, hasAny: () => false, isAdmin: () => false } },
        { provide: AuthService, useValue: { user: () => ({ permissions: permisos }) } }],
    });
    const fix = TestBed.createComponent(HostComponent);
    fix.componentInstance.variante.set(variante);
    fix.componentInstance.tabs.set([{ label: 'Cortes', route: '/a' }, { label: 'Otra', route: '/b' }, { label: 'Tickets', route: '/c', permission: VER, preload }]);
    fix.detectChanges();
    return fix;
  }
  beforeEach(() => {
    vi.useFakeTimers();
    vi.stubGlobal('requestIdleCallback', (f: () => void) => setTimeout(f, 50));
    vi.stubGlobal('cancelIdleCallback', (id: number) => clearTimeout(id));
  });
  afterEach(() => { TestBed.resetTestingModule(); vi.unstubAllGlobals(); vi.useRealTimers(); });

  it('espera a que la pantalla abierta cargue y a que el navegador esté desocupado, y lo baja una sola vez', () => {
    const baja = vi.fn(async () => 1);
    montar({ [VER]: true }, baja);
    vi.advanceTimersByTime(ESPERA_ADELANTO_MS + 40);
    expect(baja).not.toHaveBeenCalled();
    vi.advanceTimersByTime(10_000);
    expect(baja).toHaveBeenCalledTimes(1);
  });

  it('también con la barra subrayada, y en un navegador sin requestIdleCallback (Safari)', () => {
    vi.stubGlobal('requestIdleCallback', undefined);
    const baja = vi.fn(async () => 1);
    montar({ [VER]: true }, baja, 'underline');
    vi.advanceTimersByTime(ESPERA_ADELANTO_MS);
    expect(baja).toHaveBeenCalledTimes(1);
  });

  it('❌ quien no ve la pestaña no baja su código', () => {
    const baja = vi.fn(async () => 1);
    montar({}, baja);
    vi.advanceTimersByTime(10_000);
    expect(baja).not.toHaveBeenCalled();
  });

  it('❌ salir de la pantalla antes lo cancela, en la espera y ya en la fila del navegador', () => {
    for (const ms of [ESPERA_ADELANTO_MS - 1, ESPERA_ADELANTO_MS + 10]) {
      const baja = vi.fn(async () => 1);
      const fix = montar({ [VER]: true }, baja);
      vi.advanceTimersByTime(ms);
      fix.destroy();
      vi.advanceTimersByTime(10_000);
      expect(baja).not.toHaveBeenCalled();
      TestBed.resetTestingModule();
    }
  });

  it('❌ si la descarga falla no truena nada: la ruta lo vuelve a pedir al entrar', async () => {
    const suelta = vi.fn();
    process.on('unhandledRejection', suelta);
    montar({ [VER]: true }, async () => { throw new Error('404'); });
    await vi.advanceTimersByTimeAsync(10_000);
    vi.useRealTimers();
    await new Promise((ok) => setTimeout(ok, 20));
    process.off('unhandledRejection', suelta);
    expect(suelta).not.toHaveBeenCalled();
  });

  it('en Cortes y arqueos sólo Tickets sin factura se adelanta, y es la misma pantalla de su ruta', async () => {
    expect(CORTES_ARQUEOS_TABS.filter((t) => t.preload).map((t) => t.route)).toEqual(['/finanzas/cortes-sucursales/tickets-sin-factura']);
    vi.useRealTimers();
    const m = (await CORTES_ARQUEOS_TABS.find((t) => t.preload)?.preload?.()) as Record<string, unknown>;
    expect(m['FinanzasTicketsSinFacturaComponent']).toBeTypeOf('function');
  });
});
