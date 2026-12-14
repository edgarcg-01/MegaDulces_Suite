import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { provideHttpClient } from '@angular/common/http';
import { MessageService, ConfirmationService } from 'primeng/api';
import { computed, signal } from '@angular/core';
import { of } from 'rxjs';
import { ComercialCustomersComponent } from './pages/comercial-customers.component';
import { ComercialService } from './comercial.service';
import { LogisticaService } from '../logistica/logistica.service';
import { PermissionsService } from '../../core/services/permissions.service';

/**
 * `[AUD-UI.11]` — Ningún botón de `/comercial/customers` consultaba su permiso.
 *
 * El controlador protege sus actos con CUATRO llaves (`_VER`, `_GESTIONAR`, `_BAJA`,
 * `_CORREGIR`) y la pantalla pintaba los siete botones a todos. Medido en prod el
 * 2026-12-12, por las tres vías y sin `superadmin`: **82** personas entran aquí, **28**
 * no pueden usar ninguno de los cinco botones de fila, **76** no pueden dar de baja ni
 * corregir, y **66** no tienen la llave del 360° al que la fila entera lleva.
 *
 * Lo que estas pruebas fijan es que **cada botón aparece sólo con su llave**. Si alguien
 * quita un `@if`, el botón reaparece para quien no puede ejercerlo y una prueba cae.
 */

/** Una clave del maestro que vive en las nueve bases y tiene ficha en la Suite. */
const fichaDelMaestro = {
  clave: 'C0001',
  nombre: 'ABARROTES DON JUAN',
  rfc: null,
  telefono: null,
  bases: 9,
  sucursales: ['La Piedad Centro'],
  nombres_distintos: 1,
  rfcs_distintos: 1,
  estado: 'activo' as const,
  motivo: null,
  desde: null,
  kepler_estado: null,
  customer_id: 'c-1',
  suite: {
    id: 'c-1',
    code: 'C0001',
    nombre: 'ABARROTES DON JUAN',
    email: null,
    telefono: null,
    ruta: null,
    route_id: null,
    store_id: null,
    credito_mxn: 5000,
    dias_plazo: 15,
    activa: true,
    portal_usuario: null,
  },
  fichas_en_la_suite: 1,
};

function montar(llaves: string[]) {
  const api = {
    buscarEnMaestro: vi.fn(() =>
      of({ items: [fichaDelMaestro], total: 1, pagina: 1, por_pagina: 25, hay_mas: false }),
    ),
    casillasDeFicha: vi.fn(() => of({ casillas: [] })),
    corregirFicha: vi.fn(() => of({ kepler_pendiente: true })),
    createCustomer: vi.fn(() => of({})),
    updateCustomer: vi.fn(() => of({})),
    darDeBajaClave: vi.fn(() => of({})),
    reactivarClave: vi.fn(() => of({})),
    createPortalAccess: vi.fn(() => of({})),
    resetPortalAccess: vi.fn(() => of({})),
    resumenDeCartera: vi.fn(() =>
      of({
        fichas: 1,
        activas: { valor: 1, de: 1 },
        con_ruta: { valor: 1, de: 1 },
        con_tienda: { valor: 0, de: 1 },
        credito_asignado: { valor: 5000, de: 1 },
        credito_moneda: 'MXN',
        medido_en: '2026-12-12T00:00:00.000Z',
      }),
    ),
    newCustomersDaily: vi.fn(() => of([])),
    listStores: vi.fn(() => of([])),
  };
  const logistica = { listRoutes: vi.fn(() => of([])) };
  const mapa = signal<Record<string, boolean>>(
    Object.fromEntries(llaves.map((k) => [k, true])),
  );
  const perms = {
    isAdmin: () => false,
    isSuperadmin: () => false,
    has: (k: string) => mapa()[k] === true,
    hasAny: (...ks: string[]) => ks.some((k) => mapa()[k] === true),
    has$: (k: string) => computed(() => mapa()[k] === true),
    hasAny$: (...ks: string[]) => computed(() => ks.some((k) => mapa()[k] === true)),
  };

  // Varias pruebas montan DOS veces (con y sin la llave) para contrastar: sin esto,
  // TestBed se niega a reconfigurarse y el contraste no se puede hacer.
  TestBed.resetTestingModule();
  TestBed.configureTestingModule({
    imports: [ComercialCustomersComponent],
    providers: [
      provideRouter([]),
      provideHttpClient(),
      MessageService,
      ConfirmationService,
      { provide: ComercialService, useValue: api },
      { provide: LogisticaService, useValue: logistica },
      { provide: PermissionsService, useValue: perms },
    ],
  });
  const f = TestBed.createComponent(ComercialCustomersComponent);
  f.detectChanges();
  return { f, texto: (f.nativeElement as HTMLElement).textContent ?? '', el: f.nativeElement as HTMLElement };
}

/**
 * El `pTooltip` no deja texto en el DOM, así que el testigo de cada botón de fila es su
 * ICONO, que sí está. Un botón que no se pinta no deja icono: ésa es la diferencia que
 * estas pruebas miden. ⛔ Antes de dar por buena una corrida, `botones` tiene que poder
 * dar vacío — lo ejerce la primera prueba.
 */
const botones = (el: HTMLElement): string[] =>
  Array.from(el.querySelectorAll('tbody button span[class*="pi-"]'))
    .flatMap((i) => Array.from(i.classList).filter((c) => c.startsWith('pi-')));

describe('[AUD-UI.11] cada botón de clientes aparece sólo con su llave', () => {
  const VER = 'COMMERCIAL_CUSTOMERS_VER';

  it('quien SÓLO ve no recibe ningún botón de escritura, y la celda lo dice', () => {
    const { texto, el } = montar([VER]);
    expect(botones(el)).toEqual([]);
    expect(texto).toContain('Sólo lectura');
    expect(texto).not.toContain('Nuevo cliente');
  });

  it('«Nuevo cliente» exige GESTIONAR', () => {
    expect(montar([VER]).texto).not.toContain('Nuevo cliente');
    expect(montar([VER, 'COMMERCIAL_CUSTOMERS_GESTIONAR']).texto).toContain('Nuevo cliente');
  });

  it('Corregir ficha exige CORREGIR, y no la abre GESTIONAR', () => {
    expect(botones(montar([VER, 'COMMERCIAL_CUSTOMERS_GESTIONAR']).el)).not.toContain('pi-id-card');
    expect(botones(montar([VER, 'COMMERCIAL_CUSTOMERS_CORREGIR']).el)).toContain('pi-id-card');
  });

  it('Dar de baja exige BAJA, y no la abre GESTIONAR', () => {
    expect(botones(montar([VER, 'COMMERCIAL_CUSTOMERS_GESTIONAR']).el)).not.toContain('pi-ban');
    expect(botones(montar([VER, 'COMMERCIAL_CUSTOMERS_BAJA']).el)).toContain('pi-ban');
  });

  it('el acceso al Portal B2B exige GESTIONAR', () => {
    expect(botones(montar([VER, 'COMMERCIAL_CUSTOMERS_BAJA']).el)).not.toContain('pi-key');
    expect(botones(montar([VER, 'COMMERCIAL_CUSTOMERS_GESTIONAR']).el)).toContain('pi-key');
  });

  it('con una llave de escritura, la celda deja de decir «Sólo lectura»', () => {
    expect(montar([VER, 'COMMERCIAL_CUSTOMERS_CORREGIR']).texto).not.toContain('Sólo lectura');
  });

  it('la FILA sólo es botón para quien tiene la llave del 360°', () => {
    const sin = montar([VER]).el.querySelector('tbody tr');
    expect(sin?.getAttribute('role')).toBeNull();
    expect(sin?.getAttribute('tabindex')).toBeNull();

    const con = montar([VER, 'COMMERCIAL_CUSTOMERS360_VER']).el.querySelector('tbody tr');
    expect(con?.getAttribute('role')).toBe('button');
    expect(con?.getAttribute('tabindex')).toBe('0');
  });
});
