import { describe, it, expect, afterEach } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { signal } from '@angular/core';
import { ActivatedRoute, convertToParamMap, provideRouter } from '@angular/router';
import { ConfirmationService, MessageService } from 'primeng/api';
import { NEVER, of } from 'rxjs';

import { MktAcuerdosComponent } from './mkt-acuerdos.component';
import { MktAcuerdoAltaComponent } from './mkt-acuerdo-alta.component';
import { PromoAgreementsService } from '../promo-agreements.service';
import { AuthService } from '../../../core/services/auth.service';
import { PermissionsService } from '../../../core/services/permissions.service';
import { Permission } from '../../../core/constants/permissions';

/**
 * `[PAM.1.5]` R1.1 — Las dos ligas que salen del calendario y llegan a pantallas que ya existían:
 * la bandeja de Acuerdos abre con la pestaña que pide la dirección (`?pestana=`), y la alta arranca la
 * vigencia en el día que se eligió (`?desde=`). Prueba aparte a propósito: las de esas pantallas no se tocan.
 */

/** Un servicio que contesta vacío a todo: estas pruebas miran la dirección, no los datos. */
const SVC_VACIO = new Proxy({}, { get: (_t, k) => (k === 'listar' || k === 'proveedores' ? () => of([]) : () => NEVER) });

function ruta(query: Record<string, string>) {
  return { provide: ActivatedRoute, useValue: { snapshot: { queryParamMap: convertToParamMap(query) }, queryParamMap: of(convertToParamMap(query)) } };
}

function providers(query: Record<string, string>) {
  return [
    provideRouter([]),
    ruta(query),
    MessageService,
    ConfirmationService,
    { provide: PromoAgreementsService, useValue: SVC_VACIO },
    { provide: AuthService, useValue: { user: signal({ permissions: {}, warehouse_code: null }) } },
    { provide: PermissionsService, useValue: { isAdmin: () => false, has: (p: Permission) => p === Permission.MKT_AGREEMENTS_GESTIONAR || p === Permission.MKT_AGREEMENTS_VER } },
  ];
}

afterEach(() => TestBed.resetTestingModule());

describe('[PAM.1.5] la bandeja abre con la pestaña de la dirección', () => {
  it('?pestana=esperando abre «Esperando al proveedor»', () => {
    TestBed.configureTestingModule({ imports: [MktAcuerdosComponent], providers: providers({ pestana: 'esperando' }) });
    expect(TestBed.createComponent(MktAcuerdosComponent).componentInstance.pestana()).toBe('esperando');
  });

  it('una pestaña que no existe, o ninguna, abre «Activas»', () => {
    TestBed.configureTestingModule({ imports: [MktAcuerdosComponent], providers: providers({ pestana: 'todas' }) });
    expect(TestBed.createComponent(MktAcuerdosComponent).componentInstance.pestana()).toBe('activas');
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({ imports: [MktAcuerdosComponent], providers: providers({}) });
    expect(TestBed.createComponent(MktAcuerdosComponent).componentInstance.pestana()).toBe('activas');
  });
});

describe('[PAM.1.5] la alta arranca la vigencia en el día del calendario', () => {
  function montarAlta(query: Record<string, string>) {
    TestBed.configureTestingModule({ imports: [MktAcuerdoAltaComponent], providers: providers(query) });
    const fix = TestBed.createComponent(MktAcuerdoAltaComponent);
    fix.componentInstance.ngOnInit();
    return fix.componentInstance;
  }

  it('?desde=2027-03-10 deja la vigencia desde ese día, en el texto y en el selector', () => {
    const alta = montarAlta({ desde: '2027-03-10' });
    expect(alta.f.vigencia_desde).toBe('2027-03-10');
    expect(alta.deFecha(alta.fechas.desde)).toBe('2027-03-10');
  });

  it('una fecha que no existe no se pone', () => {
    const alta = montarAlta({ desde: '2027-02-30' });
    expect(alta.f.vigencia_desde).toBe('');
    expect(alta.fechas.desde).toBeNull();
  });
});
