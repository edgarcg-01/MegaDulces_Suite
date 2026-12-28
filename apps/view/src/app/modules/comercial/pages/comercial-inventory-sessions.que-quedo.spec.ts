import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ActivatedRoute, convertToParamMap, provideRouter } from '@angular/router';
import { MessageService } from 'primeng/api';
import { AuthService } from '../../../core/services/auth.service';
import { ComercialInventorySessionsComponent } from './comercial-inventory-sessions.component';
import type { InventoryCount } from '../comercial.service';

/** `[ICR.8E.6]` «No se guardó» sólo si no se guardó: tras un error se le pregunta al servidor qué quedó. */
const FOLIO = { id: 'c1', folio: 'INV-1', type: 'full', status: 'counting', method: 'dos_vueltas' } as unknown as InventoryCount;
const asignado = (user_id: string, assignment_role: 'counter' | 'supervisor') => ({ user_id, assignment_role });

describe('[ICR.8E.6] «Quién cuenta» dice lo que de verdad quedó', () => {
  const montar = () => {
    TestBed.configureTestingModule({
      imports: [ComercialInventorySessionsComponent],
      providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([]),
        { provide: ActivatedRoute, useValue: { snapshot: { paramMap: convertToParamMap({}), queryParamMap: convertToParamMap({}) } } },
        { provide: AuthService, useValue: { user: signal({ sub: 'u', username: 'u', permissions: { COMMERCIAL_INVENTORY_SUPERVISAR: true, COMMERCIAL_INVENTORY_ASIGNAR: true } }) } }],
    });
    const f = TestBed.createComponent(ComercialInventorySessionsComponent);
    const c = f.componentInstance;
    const http = TestBed.inject(HttpTestingController);
    const avisos: { summary?: string; detail?: string }[] = [];
    vi.spyOn(f.debugElement.injector.get(MessageService), 'add').mockImplementation((m) => { avisos.push(m); });
    // El diálogo ya abierto, con «a» contando y nadie supervisando; se agregan «b» y el supervisor «s».
    c.asignarFolio.set(FOLIO);
    c.asignarVisible.set(true);
    (c as unknown as { tomarComoBase(a: object[]): void }).tomarComoBase([asignado('a', 'counter')]);
    c.selCounters.set(['a', 'b']);
    c.selSupervisors.set(['s']);
    c.guardarAsignacion();
    const envios = () => http.match((r) => r.method !== 'GET' && r.url.includes('/counts/c1/'));
    const releer = () => http.expectOne((r) => r.method === 'GET' && r.url.endsWith('/counts/c1/assignments'));
    return { c, avisos, envios, releer };
  };
  const seCayo = (e: { error(x: ProgressEvent, o: object): void; cancelled: boolean }[]) => e[0].error(new ProgressEvent('error'), { status: 0, statusText: '' });
  afterEach(() => TestBed.resetTestingModule());

  it('⭐ se perdió la respuesta pero el servidor sí lo guardó: dice que quedó y cierra', () => {
    const { c, avisos, envios, releer } = montar();
    seCayo(envios());
    expect(avisos).toHaveLength(0);
    expect(c.asignarGuardando()).toBe(true);
    releer().flush([asignado('b', 'counter'), asignado('a', 'counter'), asignado('s', 'supervisor')]);
    expect(avisos.map((a) => a.summary)).toEqual(['Folio INV-1']);
    expect(c.asignarVisible()).toBe(false);
    expect(c.asignarGuardando()).toBe(false);
  });

  it('quedó una parte: lo dice, no cierra y deja completar', () => {
    const { c, avisos, envios, releer } = montar();
    seCayo(envios());
    releer().flush([asignado('a', 'counter'), asignado('b', 'counter')]);
    expect(avisos[0].summary).toBe('Se guardó sólo una parte');
    expect(avisos[0].detail).toContain('Toca «Guardar» para completar lo que falta');
    expect(c.asignarVisible()).toBe(true);
    expect(c.selSupervisors()).toEqual(['s']);
  });

  it('no quedó nada: «No se guardó», con el motivo del servidor', () => {
    const { c, avisos, envios, releer } = montar();
    envios()[0].flush({ message: 'El folio ya se cerró.' }, { status: 409, statusText: 'Conflict' });
    releer().flush([asignado('a', 'counter')]);
    expect(avisos).toEqual([expect.objectContaining({ summary: 'No se guardó', detail: 'El folio ya se cerró.' })]);
    expect(c.asignarVisible()).toBe(true);
  });

  it('⛔ si tampoco se puede preguntar, no afirma ni que sí ni que no', () => {
    const { avisos, envios, releer } = montar();
    seCayo(envios());
    releer().error(new ProgressEvent('error'), { status: 0, statusText: '' });
    expect(avisos.map((a) => a.summary)).toEqual(['No sabemos si se guardó']);
  });
});
