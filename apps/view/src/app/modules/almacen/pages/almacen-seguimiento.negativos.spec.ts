import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideRouter } from '@angular/router';
import { signal } from '@angular/core';
import { Permission } from '../../../core/constants/permissions';
import { PermissionsService } from '../../../core/services/permissions.service';
import { AuthService } from '../../../core/services/auth.service';
import { AlmacenSeguimientoComponent } from './almacen-seguimiento.component';
import type { FollowUpInbox, FollowUpListSummary, FollowUpNegatives } from '../seguimiento/seguimiento.api';
import { lineaDeHistoria } from '../seguimiento/seguimiento.logic';

/** `[ICR.SEG.29]` Prevención manda a contar los negativos de Kepler: primero ve cuántos son, y confirma con UN POST. */
const LISTA: FollowUpListSummary = {
  followup_id: 'f', count_id: 'c1', folio: 'INV-1', warehouse_id: 'w', warehouse: 'Padre Hidalgo', status: 'terminada', close_reason: 'se_conto_todo',
  due_at: '2026-12-31T12:00:00Z', expired: false, assignees: [], products: { search: 0, recount: 2 },
  tasks: { pending: 0, taken: 0, done: 2, cancelled: 0 }, done: { matches: 2, mismatches: 0, not_measured: 0 },
};
const NEGATIVOS: FollowUpNegatives = { since: '2026-12-28', total: 61, without_unit: 2, list_closed: true };

describe('[ICR.SEG.29] Mandar negativos a contar', () => {
  let http: HttpTestingController;
  const texto = (el: Element | null): string => (el?.textContent ?? '').replace(/\s+/g, ' ').trim();
  const boton = (rotulo: string) => [...document.querySelectorAll('button')].find((b) => texto(b) === rotulo) as HTMLButtonElement | undefined;
  const esBandeja = (r: { url: string }) => r.url.endsWith('/commercial/inventory/follow-ups');
  const esLista = (r: { method: string; url: string }) => r.method === 'GET' && r.url.endsWith('/follow-ups/c1');
  const lee = () => http.expectOne((r) => r.method === 'GET' && r.url.endsWith('/follow-ups/c1/negatives'));
  const montar = async (llaves: string[] = [Permission.COMMERCIAL_PREVENTION_VER, Permission.COMMERCIAL_PREVENTION_GESTIONAR]) => {
    await TestBed.configureTestingModule({
      imports: [AlmacenSeguimientoComponent],
      providers: [
        provideHttpClient(), provideHttpClientTesting(), provideRouter([]),
        { provide: PermissionsService, useValue: { has: (p: string) => llaves.includes(p) } },
        { provide: AuthService, useValue: { user: signal({ sub: 'u-prev' }) } },
      ],
    }).compileComponents();
    http = TestBed.inject(HttpTestingController);
    const f = TestBed.createComponent(AlmacenSeguimientoComponent);
    f.detectChanges();
    http.expectOne(esBandeja).flush({ lists: [LISTA], unseeded: [] } satisfies FollowUpInbox);
    http.expectOne(esLista).flush({ list: LISTA, rows: [], kepler_items_read: true });
    f.detectChanges();
    return f;
  };
  const abrir = async () => {
    const f = await montar();
    boton('Mandar negativos a contar')?.click();
    f.detectChanges();
    return f;
  };
  afterEach(() => {
    http?.verify({ ignoreCancelled: true });
    TestBed.resetTestingModule();
  });

  it('está aunque la lista haya terminado, y sólo con la llave de gestionar', async () => {
    await montar();
    expect(boton('Mandar negativos a contar')).toBeDefined();
    TestBed.resetTestingModule();
    await montar([Permission.COMMERCIAL_PREVENTION_VER]);
    expect(boton('Mandar negativos a contar')).toBeUndefined();
  });

  it('⭐ dice cuántos son y que la lista se abre; el doble clic manda UN POST, con el mismo día que se vio', async () => {
    const f = await abrir();
    const q = lee();
    expect(q.request.params.has('since')).toBe(false);
    q.flush(NEGATIVOS);
    f.detectChanges();
    const d = texto(document.querySelector('.p-dialog'));
    expect(d).toContain('61 productos por contar.');
    expect(d).toContain('2 más sin ficha de Kepler en la sucursal: no se mandan.');
    expect(d).toContain('La lista ya terminó: se vuelve a abrir.');
    const mandar = boton('Mandar 61 a contar');
    mandar?.click();
    mandar?.click();
    const p = http.expectOne((r) => r.method === 'POST' && r.url.endsWith('/follow-ups/c1/negatives'));
    expect(p.request.body).toEqual({ since: '2026-12-28' });
    p.flush({ sent: 61, without_unit: 2, reopened: true, due_at: '2027-01-06T05:59:59Z' });
    f.detectChanges();
    http.expectOne(esBandeja).flush({ lists: [{ ...LISTA, status: 'abierta' }], unseeded: [] });
    http.expectOne(esLista).flush({ list: { ...LISTA, status: 'abierta' }, rows: [], kepler_items_read: true });
    expect(f.componentInstance.verNegativos()).toBe(false);
  });

  it('otro día se vuelve a leer, y la respuesta vieja no pisa a la nueva', async () => {
    const f = await abrir();
    const vieja = lee();
    f.componentInstance.leerNegativos(new Date(2026, 11, 1));
    expect(vieja.cancelled).toBe(true);
    const q = lee();
    expect(q.request.params.get('since')).toBe('2026-12-01');
    q.flush({ ...NEGATIVOS, since: '2026-12-01', total: 286 });
    f.detectChanges();
    expect(boton('Mandar 286 a contar')?.disabled).toBe(false);
  });

  it('sin negativos no hay qué mandar; si no se pudo leer, se dice y se reintenta', async () => {
    const f = await abrir();
    lee().flush({ message: 'x' }, { status: 500, statusText: 'x' });
    f.detectChanges();
    expect(boton('Mandar a contar')?.disabled).toBe(true);
    expect(texto(document.querySelector('.p-dialog'))).not.toContain('No hay negativos');
    boton('Reintentar')?.click();
    lee().flush({ since: '2026-12-28', total: 0, without_unit: 0, list_closed: true });
    f.detectChanges();
    const d = texto(document.querySelector('.p-dialog'));
    expect(d).toContain('No hay negativos por mandar.');
    expect(d).not.toContain('se vuelve a abrir');
    expect(boton('Mandar a contar')?.disabled).toBe(true);
  });

  it('«Qué pasó» lo dice con días cortos', () => {
    expect(lineaDeHistoria('2026-12-30 Berta Prueba mandó a contarlo: está en negativo en Kepler y tuvo salida desde el 2026-12-28. La lista había terminado (la cerró Luis Prueba) y se volvió a abrir.'))
      .toBe('30 dic: Berta Prueba mandó a contarlo: está en negativo en Kepler y tuvo salida desde el 28 dic. La lista había terminado (la cerró Luis Prueba) y se volvió a abrir.');
  });
});
