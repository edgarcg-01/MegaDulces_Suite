import { describe, expect, it } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { Component, input, provideZonelessChangeDetection, signal } from '@angular/core';
import { ActivatedRoute, Router, convertToParamMap } from '@angular/router';
import { MessageService } from 'primeng/api';
import { Subject, of } from 'rxjs';
import { FinanzasBancosComponent } from './finanzas-bancos.component';
import { BankService } from '../bank.service';
import { BancosSocketService } from '../bancos-socket.service';
import { FinanceJobsClient } from '../finance-jobs.client';
import { AuthService } from '../../../core/services/auth.service';
import { PageTabsComponent } from '../../../shared/components/page-tabs/page-tabs.component';
import { VISTAS_MUDADAS, WORK_VIEWS } from './bancos/bancos-shared';

@Component({ selector: 'app-page-tabs', standalone: true, template: '' })
class PestanasDelApartado { readonly tabs = input<unknown>(); }

/**
 * [CAU.8.6] Cobros de clientes se mudó de Bancos a Crédito (/finanzas/credito/cobros-clientes). Un enlace viejo
 * (`/finanzas/bancos?view=cobros`, guardado en favoritos o en un correo) no debe caer en otra vista de Bancos:
 * lleva a la pantalla nueva con el mismo mes. Datos inventados.
 */
function montar(query: Record<string, string>) {
  const navegaciones: Array<{ ruta: unknown[]; extras: Record<string, unknown> }> = [];
  const respuestas: Record<string, unknown> = { periods: ['2026-11'], accounts: [], categories: [], statements: [], diagnostico: { cuadra: true, items: [], sin_clasificar_n: 0, movimientos: 0 } };
  const api = new Proxy({}, { get: (_t, k: string) => () => of(respuestas[k] ?? null) });
  const q = convertToParamMap(query);
  TestBed.configureTestingModule({
    imports: [FinanzasBancosComponent],
    providers: [provideZonelessChangeDetection(), MessageService,
      { provide: BankService, useValue: api },
      { provide: ActivatedRoute, useValue: { snapshot: { queryParamMap: q }, queryParamMap: of(q) } },
      { provide: Router, useValue: { navigate: (ruta: unknown[], extras: Record<string, unknown>) => { navegaciones.push({ ruta, extras }); return Promise.resolve(true); }, events: new Subject() } },
      { provide: BancosSocketService, useValue: { connected: signal(false), connect: () => undefined, disconnect: () => undefined, change$: new Subject(), job$: new Subject() } },
      { provide: FinanceJobsClient, useValue: { watch: () => new Subject() } },
      { provide: AuthService, useValue: { user: () => ({ username: 'prueba' }), hasPermission: () => true, can: () => true } },
    ],
  });
  TestBed.overrideComponent(FinanzasBancosComponent, { remove: { imports: [PageTabsComponent] }, add: { imports: [PestanasDelApartado] } });
  const fx = TestBed.createComponent(FinanzasBancosComponent);
  fx.detectChanges();
  return { navegaciones, el: fx.nativeElement as HTMLElement };
}

describe('[CAU.8.6] Cobros de clientes ya no vive en Bancos', () => {
  it('la vista no está en la barra de Bancos, y la mudanza apunta a Crédito', () => {
    expect(WORK_VIEWS.some((v) => (v.key as string) === 'cobros')).toBe(false);
    expect(VISTAS_MUDADAS['cobros']).toBe('/finanzas/credito/cobros-clientes');
  });

  it('el enlace viejo con su mes lleva a Crédito › Cobros de clientes con el mismo mes, sin dejar rastro en el historial', () => {
    const { navegaciones } = montar({ view: 'cobros', period: '2026-11' });
    expect(navegaciones).toEqual([{ ruta: ['/finanzas/credito/cobros-clientes'], extras: { queryParams: { period: '2026-11' }, replaceUrl: true } }]);
  });

  it('el enlace viejo sin mes lleva a la pantalla nueva sin parámetros', () => {
    const { navegaciones } = montar({ view: 'cobros' });
    expect(navegaciones).toEqual([{ ruta: ['/finanzas/credito/cobros-clientes'], extras: { queryParams: {}, replaceUrl: true } }]);
  });

  it('[negativa] una vista que sigue en Bancos no se manda a ningún lado', () => {
    const { navegaciones, el } = montar({ view: 'cuentas' });
    // Bancos sí escribe su propio estado en la dirección (navegación vacía con merge); lo que no hace es salir.
    expect(navegaciones.filter((n) => n.ruta.length > 0)).toEqual([]);
    expect(navegaciones.some((n) => n.extras['replaceUrl'] === true && n.ruta.length > 0)).toBe(false);
    expect(el.querySelector('bancos-cobros-clientes')).toBeNull();
  });
});
