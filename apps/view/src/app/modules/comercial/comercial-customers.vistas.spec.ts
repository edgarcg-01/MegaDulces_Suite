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
 * `[AUD-UI.12]` — **Las claves que no cuadran no se podían pedir.**
 *
 * La pantalla marcaba fila por fila «Se llama distinto según la sucursal» y «Sin ficha», y el
 * único filtro era «Todos / Dados de baja» más búsqueda de texto: para juntar las 243 que no
 * coinciden había que recorrer **128 páginas de 25**. Ahora son cuatro vistas, cada una con su
 * conteo sobre el universo entero (medido en prod el 2026-12-14: 3,205 · 243 · 1,667 · 0).
 *
 * Lo que estas pruebas vigilan, que es donde un filtro miente:
 *  · que el **conteo del botón** salga del servidor y no de la página que se alcanzó a traer;
 *  · que elegir una vista **la pida** y vuelva a la página 1, en vez de dejar una lista vacía
 *    que se lee como «no hay nada»;
 *  · que la pantalla **declare** que el filtro mira nombre y RFC, porque la divergencia completa
 *    es MÁS (324 claves contra 243) y leer 243 como si fueran todas es la ley 12 rota;
 *  · que mientras el servidor no contestó **no se dibuje un cero** en ningún botón.
 */

const ficha = {
  clave: 'C0001',
  nombre: 'ABARROTES DON JUAN',
  rfc: null,
  telefono: null,
  bases: 9,
  sucursales: ['La Piedad Centro'],
  nombres_distintos: 2,
  rfcs_distintos: 1,
  estado: 'activo' as const,
  motivo: null,
  desde: null,
  kepler_estado: null,
  customer_id: null,
  suite: null,
  fichas_en_la_suite: 0,
};

/** Los cuatro distintos entre sí a propósito: con números iguales no se ve el error. */
const CONTEOS = { todas: 3205, no_coinciden: 243, sin_ficha: 1667, bajas: 7 };

function montar(opts: { conteos?: typeof CONTEOS | undefined } = {}) {
  const buscarEnMaestro = vi.fn(() =>
    of({
      items: [ficha],
      total: 1,
      pagina: 1,
      por_pagina: 25,
      hay_mas: false,
      vista: 'todas' as const,
      ...(opts.conteos === undefined && 'conteos' in opts ? {} : { conteos: opts.conteos ?? CONTEOS }),
    }),
  );
  const api = {
    buscarEnMaestro,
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
        activas: 1,
        con_ruta: { valor: 1, de: 1 },
        con_tienda: { valor: 0, de: 1 },
        credito_asignado: 5000,
        credito_moneda: 'MXN',
        medido_en: '2026-12-14T00:00:00.000Z',
      }),
    ),
    newCustomersDaily: vi.fn(() => of([])),
    listStores: vi.fn(() => of([])),
  };
  const logistica = { listRoutes: vi.fn(() => of([])) };
  const todas = signal(true);
  const perms = {
    isAdmin: () => true,
    isSuperadmin: () => false,
    has: () => true,
    hasAny: () => true,
    has$: () => computed(() => todas()),
    hasAny$: () => computed(() => todas()),
  };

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
  const el = f.nativeElement as HTMLElement;
  return { f, el, buscarEnMaestro, comp: f.componentInstance as ComercialCustomersComponent };
}

/** El testigo de las pestañas: su texto, que es lo que la persona lee. */
const pestanas = (el: HTMLElement): string[] =>
  Array.from(el.querySelectorAll('.cu-segment .cu-seg-btn')).map((b) =>
    (b.textContent ?? '').replace(/\s+/g, ' ').trim(),
  );

describe('[AUD-UI.12] las cuatro vistas de /comercial/customers', () => {
  it('ofrece las cuatro vistas, cada una con su conteo del servidor', () => {
    const { el } = montar();
    const p = pestanas(el);
    // ⛔ El control: si el instrumento no viera ninguna pestaña, todo lo demás daría verde vacío.
    expect(p).toHaveLength(4);
    expect(p[0]).toContain('Todas');
    expect(p[0]).toContain('3,205');
    expect(p[1]).toContain('No coinciden');
    expect(p[1]).toContain('243');
    expect(p[2]).toContain('Sin ficha');
    expect(p[2]).toContain('1,667');
    expect(p[3]).toContain('Dadas de baja');
    expect(p[3]).toContain('7');
  });

  it('el conteo NO sale de la página: trae 1 fila y publica 3,205', () => {
    const { el } = montar();
    expect(pestanas(el)[0]).toContain('3,205');
  });

  it('sin respuesta del servidor no dibuja un cero en ningún botón', () => {
    const { el } = montar({ conteos: undefined });
    const p = pestanas(el);
    expect(p).toHaveLength(4);
    expect(p.join(' ')).not.toMatch(/\d/);
  });

  it('elegir una vista la PIDE al servidor', () => {
    const { el, buscarEnMaestro, f } = montar();
    (el.querySelectorAll('.cu-segment .cu-seg-btn')[1] as HTMLButtonElement).click();
    f.detectChanges();
    expect(buscarEnMaestro).toHaveBeenCalledWith(
      expect.objectContaining({ vista: 'no_coinciden' }),
    );
  });

  it('cambiar de vista vuelve a la página 1: una lista vacía se leería como «no hay nada»', () => {
    const { el, comp, f } = montar();
    comp.page.set(7);
    f.detectChanges();
    (el.querySelectorAll('.cu-segment .cu-seg-btn')[2] as HTMLButtonElement).click();
    f.detectChanges();
    expect(comp.page()).toBe(1);
    expect(comp.vista()).toBe('sin_ficha');
  });

  it('elegir la vista que ya está puesta no vuelve a pedir nada', () => {
    const { el, buscarEnMaestro, f } = montar();
    const antes = buscarEnMaestro.mock.calls.length;
    (el.querySelectorAll('.cu-segment .cu-seg-btn')[0] as HTMLButtonElement).click();
    f.detectChanges();
    expect(buscarEnMaestro.mock.calls.length).toBe(antes);
  });

  it('declara que el filtro mira nombre y RFC, y sólo en esa vista', () => {
    const { el, f, comp } = montar();
    expect((el.textContent ?? '')).not.toContain('Esto mira el nombre y el RFC');
    comp.setVista('no_coinciden');
    f.detectChanges();
    const t = (el.textContent ?? '').replace(/\s+/g, ' ');
    expect(t).toContain('Esto mira el nombre y el RFC');
    expect(t).toContain('teléfono, dirección, correo y código postal');
    const liga = el.querySelector('.cu-aclara a') as HTMLAnchorElement | null;
    expect(liga?.getAttribute('href')).toBe('/comercial/fichas-que-no-coinciden');
  });

  it('la vista puesta se marca, y sólo una', () => {
    const { el, f, comp } = montar();
    comp.setVista('bajas');
    f.detectChanges();
    const marcadas = Array.from(el.querySelectorAll('.cu-segment .cu-seg-btn'))
      .filter((b) => b.getAttribute('aria-pressed') === 'true')
      .map((b) => (b.textContent ?? '').trim());
    expect(marcadas).toHaveLength(1);
    expect(marcadas[0]).toContain('Dadas de baja');
  });
});
