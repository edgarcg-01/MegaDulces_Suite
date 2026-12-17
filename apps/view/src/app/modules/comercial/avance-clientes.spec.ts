import { HttpErrorResponse } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, convertToParamMap, provideRouter } from '@angular/router';
import { of, throwError } from 'rxjs';
import type { IdentityPendingReason, IdentityProgress, IdentityProgressKey } from '@megadulces/contracts';
import { PermissionsService } from '../../core/services/permissions.service';
import { AltaClientesService } from './alta-clientes.service';
import { clavesDe, diasEntre, filasDe, porQueDe, tiraDe, type Columna, type Grupo } from './avance-clientes-formato';
import { ComercialAvanceClientesComponent } from './pages/comercial-avance-clientes.component';

/**
 * `[ALC.10.4.1]` «Avance de clientes». Lo esperado sale del conteo que se corrió en prod el 2026-12-15
 * (la ficha de la fase): con C 353 / 275, numéricas 1,869 / 1,614, 13 internas y 32 de otra forma.
 */
let n = 0;
const clave = (p: Partial<IdentityProgressKey> = {}): IdentityProgressKey => ({
  code: `${10000 + ++n}`, name: `Cliente ${n}`, group: 'numeric', resolution: 'kepler', reason: null, divergent_labels: null, shares_with: [], ...p,
});
const varias = (k: number, p: Partial<IdentityProgressKey>) => Array.from({ length: k }, () => clave(p));
const pend = (group: 'C' | 'numeric', reason: IdentityPendingReason, k: number, p: Partial<IdentityProgressKey> = {}) =>
  varias(k, { group, resolution: 'pending', reason, ...p });

const CLAVES: IdentityProgressKey[] = [
  ...varias(275, { group: 'C' }), ...pend('C', 'divergent', 62, { divergent_labels: 'Nombre' }), ...pend('C', 'undecided', 14, { shares_with: ['10045'] }), ...pend('C', 'two_rfc', 2),
  ...varias(1614, {}), ...pend('numeric', 'divergent', 92), ...pend('numeric', 'undecided', 144, { shares_with: ['C1003', '10226'] }), ...pend('numeric', 'two_rfc', 19),
  ...varias(13, { resolution: 'excluded' }), ...varias(32, { group: 'other' }),
];
const MOTIVOS = { undecided: 0, reopened: 0, retired_still_selling: 0, divergent: 0, two_rfc: 0 };
const PROGRESO: IdentityProgress = {
  keys: CLAVES, outside_goal: { internal: 13, other: 32 }, window_days: 90, kepler_as_of: new Date().toISOString(),
  groups: [
    { group: 'C', active: 353, by_kepler: 275, by_person: 0, pending: 78, pending_by_reason: { ...MOTIVOS, undecided: 14, divergent: 62, two_rfc: 2 }, missing: 78, goal: { target_pct: 100, target_codes: 353, due_date: '2026-12-24', owner_area: 'Crédito y Cobranza' } },
    { group: 'numeric', active: 1869, by_kepler: 1614, by_person: 0, pending: 255, pending_by_reason: { ...MOTIVOS, undecided: 144, divergent: 92, two_rfc: 19 }, missing: 181, goal: { target_pct: 96, target_codes: 1795, due_date: '2026-12-24', owner_area: 'Crédito y Cobranza' } },
  ],
};

describe('[ALC.10.4.1] las cifras del avance', () => {
  it('la tabla da lo medido: 78 con C, 255 numéricas, 333 en total', () => {
    const filas = Object.fromEntries(filasDe(CLAVES).map((f) => [f.id, [f.C, f.numeric, f.total]]));
    expect(filas['pending']).toEqual([78, 255, 333]);
    expect(filas['undecided']).toEqual([14, 144, 158]);
    expect(filas['divergent']).toEqual([62, 92, 154]);
    expect(filas['two_rfc']).toEqual([2, 19, 21]);
    expect(filas['resolved']).toEqual([275, 1614, 1889]);
  });

  it('cuadra: los motivos suman lo pendiente, y lo pendiente más lo resuelto suma todo', () => {
    const c = (g: Grupo, col: Columna) => clavesDe(CLAVES, g, col).length;
    for (const col of ['C', 'numeric', 'total'] as Columna[]) {
      expect(c('undecided', col) + c('reopened', col) + c('retired_still_selling', col) + c('divergent', col) + c('two_rfc', col)).toBe(c('pending', col));
      expect(c('pending', col) + c('resolved', col)).toBe(c('all', col));
    }
    expect(c('all', 'total') + c('internal', 'total') + c('other', 'total')).toBe(CLAVES.length);
  });

  it('un motivo que hoy no tiene a nadie no ocupa renglón; en cuanto lo tiene, sale', () => {
    expect(filasDe(CLAVES).some((f) => f.id === 'reopened')).toBe(false);
    expect(filasDe([...CLAVES, ...pend('C', 'reopened', 1)]).find((f) => f.id === 'reopened')?.C).toBe(1);
  });

  it('la tira dice cuántas faltan, contra qué y cuántos días quedan', () => {
    const t = tiraDe(PROGRESO, '2026-12-16');
    expect(t.map((x) => [x.label, x.value])).toEqual([['Faltan con C', 78], ['Faltan numéricas', 181], ['Días para la meta', 8], ['Decididas por una persona', 0]]);
    expect(t[1].sub).toBe('1,614 de 1,869 resueltas · la meta es 1,795 (96 %)');
    expect(t[2].sub).toBe('vence el jueves 24 de diciembre');
  });

  it('pasada la fecha lo dice como atraso, no como días negativos', () => {
    expect(tiraDe(PROGRESO, '2026-12-28')[2]).toMatchObject({ label: 'Días de atraso', value: 4, tone: 'bad' });
    expect(diasEntre('2026-12-31', '2027-01-01')).toBe(1);
  });

  it('⛔ NEGATIVA: sin meta no inventa un cero', () => {
    const t = tiraDe({ ...PROGRESO, groups: PROGRESO.groups.map((g) => ({ ...g, goal: null, missing: null })) }, '2026-12-16');
    expect(t[0]).toMatchObject({ value: '—', tone: 'muted' });
    expect(t.some((x) => x.label.startsWith('Días'))).toBe(false);
  });

  it('cada clave dice por qué está ahí', () => {
    expect(porQueDe(clave({ resolution: 'pending', reason: 'undecided', shares_with: ['C1003', '10226', '10667'] }))).toBe('Comparte RFC con C1003, 10226 y 10667');
    expect(porQueDe(clave({ resolution: 'pending', reason: 'divergent', divergent_labels: 'Nombre, RFC' }))).toBe('No coincide: Nombre, RFC');
  });
});

describe('[ALC.10.4.1] ComercialAvanceClientesComponent', () => {
  async function montar(o: { params?: Record<string, string>; llaves?: string[]; falla?: boolean } = {}) {
    TestBed.resetTestingModule();
    await TestBed.configureTestingModule({
      imports: [ComercialAvanceClientesComponent],
      providers: [
        provideRouter([]),
        { provide: ActivatedRoute, useValue: { snapshot: { queryParamMap: convertToParamMap(o.params ?? {}) } } },
        { provide: PermissionsService, useValue: { hasAny: (...p: string[]) => p.some((x) => (o.llaves ?? ['COMMERCIAL_ALTA_CLIENTES']).includes(x)) } },
        { provide: AltaClientesService, useValue: { avance: () => (o.falla ? throwError(() => new HttpErrorResponse({ status: 500, error: {} })) : of(PROGRESO)) } },
      ],
    }).compileComponents();
    const fix = TestBed.createComponent(ComercialAvanceClientesComponent);
    fix.detectChanges(); await fix.whenStable(); fix.detectChanges();
    return { fix, el: fix.nativeElement as HTMLElement, cmp: fix.componentInstance };
  }

  it('abrir una cifra enseña exactamente sus claves', async () => {
    const { fix, el, cmp } = await montar();
    el.querySelector<HTMLButtonElement>('button[aria-label^="Ver Comparten RFC y falta decidir · con C"]')?.click();
    fix.detectChanges();
    expect(cmp.visibles()).toHaveLength(14);
    expect(cmp.cuantas()).toBe('14 claves');
    cmp.busqueda.set(cmp.visibles()[0].code);
    expect(cmp.cuantas()).toBe('1 de 14 claves');
  });

  it('cada clave lleva al lugar donde se arregla, con la clave puesta', async () => {
    const { fix, el, cmp } = await montar();
    cmp.abrir('undecided', 'C'); fix.detectChanges(); await fix.whenStable(); fix.detectChanges();
    const k = cmp.visibles()[0].code;
    expect([...el.querySelectorAll('app-side-peek a')].map((a) => a.getAttribute('href'))).toContain(`/comercial/alta-clientes?panel=repeated&q=${k}`);
    cmp.abrir('divergent', 'C'); fix.detectChanges(); await fix.whenStable(); fix.detectChanges();
    expect([...el.querySelectorAll('app-side-peek a')].map((a) => a.getAttribute('href'))).toContain(`/comercial/fichas-que-no-coinciden?q=${cmp.visibles()[0].code}`);
  });

  it('⛔ NEGATIVA: sin la llave de Alta de clientes no ofrece un enlace que rebota', async () => {
    const { el } = await montar({ llaves: [] });
    const hrefs = [...el.querySelectorAll('a')].map((a) => a.getAttribute('href'));
    expect(hrefs.some((h) => h?.includes('alta-clientes'))).toBe(false);
    expect(hrefs.some((h) => h?.includes('fichas-que-no-coinciden'))).toBe(true);
  });

  it('un enlace compartido abre la misma lista', async () => {
    const { cmp } = await montar({ params: { state: 'two_rfc', group: 'numeric' } });
    expect(cmp.visibles()).toHaveLength(19);
  });

  it('⛔ NEGATIVA: una dirección inventada no abre nada', async () => {
    const { cmp } = await montar({ params: { state: 'constructor', group: 'x' } });
    expect(cmp.lista()).toBeNull();
  });

  it('si falla lo dice y ofrece reintentar, sin pintar ceros', async () => {
    const { el } = await montar({ falla: true });
    expect(el.textContent).toContain('Reintentar');
    expect(el.querySelector('p-table')).toBeNull();
  });
});
