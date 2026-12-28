import { describe, it, expect, vi, afterEach } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { Location } from '@angular/common';
import { ActivatedRoute, Router, convertToParamMap, provideRouter } from '@angular/router';
import { MessageService } from 'primeng/api';
import { BehaviorSubject, of, throwError } from 'rxjs';
import type { AcuerdoSinRenglonDelAnio, BandejaDePlanes, PlanEnBandeja } from '@megadulces/contracts';

import { MktPlanesComponent } from './mkt-planes.component';
import { PlanesProveedorService } from '../planes-proveedor.service';
import { PromoAgreementsService } from '../promo-agreements.service';
import { PermissionsService } from '../../../core/services/permissions.service';
import { Permission } from '../../../core/constants/permissions';

/**
 * `[PAM.1.7]` R1.3 · C3 — La bandeja de planes, montada. Lo que se calcula sin pantalla lo prueba `mkt-planes.spec.ts`;
 * aquí: que la cifra de la tira se recorra en su tabla (Cruce 1 y 5), que quien sólo ve no reciba montos, la
 * dirección (`?anio`, `?ver`, `?q`), el error en palabras y abrir un plan nuevo.
 *
 * El testigo de la tira: el contrato (`TotalesDePlanes`) dice que suma los planes comprometidos y los cerrados. Los
 * totales de abajo se escriben a mano con esa regla, no con el código de la pantalla.
 *
 * «Hoy» es el 20 de enero de 2027: abre el plan 2027.
 * ⚠️ El `TestBed` compila en JIT: atrapa bindings rotos, no errores de tipo de la plantilla (eso, `ngc`).
 */
vi.mock(import('../../../core/utils/mx-date'), async (original) => ({ ...(await original()), todayMx: () => '2027-01-20' }));

const SIN_CONTEOS = { agreements_signed: 0, agreements_signed_without_amount: 0, agreements_fulfilled: 0, agreements_not_fulfilled: 0 };

function plan(id: string, nombre: string, status: PlanEnBandeja['status'], dinero: {
  committed?: string | null; signed?: string; fulfilled?: string; pending?: string | null; pct?: number | null; firmados?: number; renglones?: number;
} = {}): PlanEnBandeja {
  return {
    id, plan_year: 2027, status, version: 1, committed_at: null, committed_by_username: null,
    updated_at: '2027-01-05T16:00:00Z',
    supplier: { id: `s-${id}`, code: id.toUpperCase(), name: nombre },
    progress: {
      ...SIN_CONTEOS, agreements_signed: dinero.firmados ?? 0, signed_pct: dinero.pct ?? null, fulfilled_pct: null,
      committed_cents: dinero.committed ?? null, signed_cents: dinero.signed ?? '0', fulfilled_cents: dinero.fulfilled ?? '0',
      not_fulfilled_cents: '0', agreements_fulfilled_without_amount: 0, agreements_not_fulfilled_without_amount: 0,
      lines_active: dinero.renglones ?? 1, pending_commit_cents: dinero.pending ?? null,
    },
  };
}

const PLANES: PlanEnBandeja[] = [
  plan('p1', 'Dulces Uno', 'borrador', { pending: '500000', renglones: 3 }),
  plan('p2', 'Chicles Dos', 'comprometido', { committed: '1000000', signed: '400000', fulfilled: '100000', pct: 40, firmados: 2, renglones: 4 }),
  plan('p3', 'Paletas Tres', 'cerrado', { committed: '200000', signed: '200000', fulfilled: '200000', pct: 100, firmados: 1, renglones: 2 }),
  plan('p4', 'Gomitas Cuatro', 'cancelado', { committed: null, renglones: 1 }),
];

const SIN_RENGLON: AcuerdoSinRenglonDelAnio[] = [
  { id: 'a1', folio: 'MKT-0001', status: 'autorizado', vigencia_desde: '2027-03-10', mecanica: 'Exhibición', amount_cents: '123450', supplier_id: 's-p2', supplier_name: 'Chicles Dos', plan_id: 'p2' },
  { id: 'a2', folio: null, status: 'borrador', vigencia_desde: '2027-04-01', mecanica: null, amount_cents: null, supplier_id: null, supplier_name: 'Escrito a mano', plan_id: null },
];

/** Con la llave de gestionar: dinero. Comprometido = p2 + p3 (comprometidos y cerrados), según el contrato. */
const CON_DINERO: BandejaDePlanes = {
  year: 2027,
  money: { currency: 'MXN', before_vat: true, unit: 'centavos' },
  totals: {
    ...SIN_CONTEOS, agreements_signed: 3, signed_pct: 50, fulfilled_pct: 25,
    committed_cents: '1200000', signed_cents: '600000', fulfilled_cents: '300000', not_fulfilled_cents: '0',
    agreements_fulfilled_without_amount: 0, agreements_not_fulfilled_without_amount: 0,
    plans_committed: 1, plans_closed: 1, plans_draft: 1, pending_commit_cents: '500000',
  },
  agreements_without_line: 2,
  agreements_without_line_list: SIN_RENGLON,
  plans: PLANES,
};

/** Sólo con la de ver: conteos y porcentajes, ninguna clave de dinero. */
const SOLO_VER: BandejaDePlanes = {
  year: 2027,
  money: null,
  totals: { ...SIN_CONTEOS, agreements_signed: 3, signed_pct: 50, fulfilled_pct: 25, plans_committed: 1, plans_closed: 1, plans_draft: 1 },
  agreements_without_line: 2,
  agreements_without_line_list: null,
  plans: PLANES.map((p) => ({ ...p, progress: { ...SIN_CONTEOS, signed_pct: p.progress.signed_pct, fulfilled_pct: null, lines_active: p.progress.lines_active } })),
};

interface Opciones {
  query?: Record<string, string>;
  llaves?: string[];
  listar?: (anio: number) => ReturnType<PlanesProveedorService['listar']>;
  abrir?: PlanesProveedorService['abrir'];
}

async function montar(o: Opciones = {}) {
  const params = new BehaviorSubject(convertToParamMap(o.query ?? {}));
  const llaves = o.llaves ?? [Permission.MKT_AGREEMENTS_GESTIONAR, Permission.MKT_SUPPLIER_PLANS_AUTORIZAR];
  const listar = vi.fn(o.listar ?? (() => of(CON_DINERO)));
  const abrir = vi.fn(o.abrir ?? (() => of({ id: 'p9', created: true })));
  await TestBed.configureTestingModule({
    imports: [MktPlanesComponent],
    providers: [
      provideRouter([]),
      { provide: ActivatedRoute, useValue: { queryParamMap: params.asObservable(), snapshot: {} } },
      { provide: PlanesProveedorService, useValue: { listar, abrir } },
      { provide: PromoAgreementsService, useValue: { buscarProveedores: () => of([]) } },
      { provide: PermissionsService, useValue: { has: (p: string) => llaves.includes(p) } },
    ],
  }).compileComponents();
  const location = TestBed.inject(Location);
  const replace = vi.spyOn(location, 'replaceState').mockImplementation(() => undefined);
  const router = TestBed.inject(Router);
  const navigate = vi.spyOn(router, 'navigate').mockResolvedValue(true);
  const fix = TestBed.createComponent(MktPlanesComponent);
  fix.detectChanges();
  await fix.whenStable();
  fix.detectChanges();
  const el = fix.nativeElement as HTMLElement;
  return { fix, el, cmp: fix.componentInstance, replace, navigate, listar, abrir };
}

/** El texto como se lee: cada nodo de texto aparte (un `<dt>` y su `<dd>` no se pegan). */
function texto(n: Element | null | undefined): string {
  if (!n) return '';
  const partes: string[] = [];
  const w = document.createTreeWalker(n, NodeFilter.SHOW_TEXT);
  for (let t = w.nextNode(); t; t = w.nextNode()) partes.push(t.textContent ?? '');
  return partes.join(' ').replace(/\s+/g, ' ').trim();
}
const seccion = (el: HTMLElement, id: string): HTMLElement => el.querySelector(`section[aria-labelledby="${id}"]`) as HTMLElement;
const pie = (s: HTMLElement): string[] => [...s.querySelectorAll('tr.pl-total td')].map((td) => texto(td));

afterEach(() => TestBed.resetTestingModule());

describe('MktPlanesComponent · [PAM.1.7] la bandeja de planes', () => {
  it('abre el plan 2027 y la tira dice comprometido, firmado y cumplido sin IVA, más los acuerdos sin renglón', async () => {
    const { cmp, el, listar } = await montar();
    expect(listar).toHaveBeenCalledWith(2027);
    expect(texto(el.querySelector('.pl-anio-nombre'))).toContain('Plan 2027 de febrero de 2027 a enero de 2028');
    expect(cmp.kpis().map((k) => [k.label, k.value])).toEqual([
      ['Comprometido', '$12,000.00'],
      ['Firmado', '$6,000.00'],
      ['Cumplido por el proveedor', '$3,000.00'],
      ['Acuerdos sin renglón', 2],
    ]);
    expect(cmp.kpis()[0].sub).toBe('sin IVA · 2 planes');
    expect(cmp.kpis()[1].sub).toBe('sin IVA · 50 % de lo comprometido');
  });

  it('el total de la tabla de comprometidos es la cifra de la tira: los cerrados van en ella', async () => {
    const { el } = await montar();
    const s = seccion(el, 'pl-co-t');
    expect(texto(s.querySelector('h3'))).toBe('Comprometidos y cerrados · 2');
    expect(s.querySelectorAll('tbody tr.pl-fila')).toHaveLength(2);
    // Proveedor · Comprometido · Firmado · % · Cumplido · % · Acuerdos firmados · Renglones
    expect(pie(s)).toEqual(['2 planes', '$12,000.00', '$6,000.00', '', '$3,000.00', '', '3', '6']);
    // El cerrado se dice en palabras junto al proveedor.
    expect(texto(s.querySelector('tbody tr:nth-child(2) td'))).toContain('Cerrado');
  });

  it('el borrador espera arriba, en su sección, con lo capturado sin IVA', async () => {
    const { el } = await montar();
    const s = seccion(el, 'pl-pc-t');
    expect(texto(s.querySelector('h3'))).toBe('Por comprometer · 1');
    expect(texto(s.querySelector('.pl-nota'))).toBe('Esperan que los marques comprometidos');
    expect(pie(s)).toEqual(['1 plan', '3', '$5,000.00', '']);
  });

  it('los cancelados no se cuentan hasta pedirlos, y sin monto comprometido no cambian la suma', async () => {
    const { fix, el, cmp } = await montar();
    const s = seccion(el, 'pl-co-t');
    const boton = [...s.querySelectorAll('button')].find((b) => texto(b) === 'Ver cancelados (1)') as HTMLButtonElement;
    expect(boton.getAttribute('aria-expanded')).toBe('false');
    boton.click();
    fix.detectChanges();
    expect(cmp.filasComprometidos().map((f) => f.plan.id)).toEqual(['p2', 'p3', 'p4']);
    expect(pie(s)[0]).toBe('3 planes 1 cancelado, sin monto comprometido');
    expect(pie(s)[1]).toBe('$12,000.00');
  });

  it('la cifra «sin renglón» abre sus acuerdos, con su total, y dice qué hacer con cada uno', async () => {
    const { el, replace } = await montar({ query: { ver: 'sinrenglon' } });
    const s = seccion(el, 'pl-sr-t');
    expect(texto(s.querySelector('h3'))).toBe('Acuerdos del plan sin renglón · 2');
    expect(pie(s)).toEqual(['2 acuerdos', '$1,234.50', '']);
    const enlaces = [...s.querySelectorAll('a')];
    expect(enlaces.find((a) => texto(a) === 'Ver su plan')?.getAttribute('href')).toBe('/mkt/planes/p2');
    expect(enlaces.find((a) => texto(a) === 'Poner el proveedor')?.getAttribute('href')).toBe('/mkt/acuerdos/a2');
    // Sin monto pactado no es un cero.
    expect(texto(s)).toContain('sin monto pactado');
    expect(replace).not.toHaveBeenCalled();
  });

  it('quien sólo ve recibe conteos y porcentajes: ningún monto, ninguna lista de acuerdos, sin «Nuevo plan»', async () => {
    const { el, cmp } = await montar({ llaves: [Permission.MKT_AGREEMENTS_VER], listar: () => of(SOLO_VER) });
    expect(cmp.kpis().map((k) => [k.label, k.value])).toEqual([
      ['Planes comprometidos', 2],
      ['Firmado', '50 %'],
      ['Cumplido por el proveedor', '25 %'],
      ['Acuerdos sin renglón', 2],
    ]);
    expect(cmp.kpis()[3].drill).toBeUndefined();
    expect(el.textContent).not.toContain('$');
    expect([...el.querySelectorAll('th')].some((th) => texto(th).includes('sin IVA'))).toBe(false);
    expect([...el.querySelectorAll('button')].some((b) => texto(b) === 'Nuevo plan')).toBe(false);
  });

  it('buscar deja la búsqueda en la dirección y dice cuántos de cuántos planes', async () => {
    const { fix, el, cmp, replace } = await montar();
    cmp.buscarTexto('chicles');
    fix.detectChanges();
    expect(texto(el.querySelector('.pl-cuenta'))).toBe('1 de 4 planes');
    expect(cmp.comprometidos().map((f) => f.plan.id)).toEqual(['p2']);
    expect(replace).toHaveBeenLastCalledWith(expect.stringContaining('q=chicles'));
  });

  it('otro año se pide al servidor y queda en la dirección; volver al de hoy lo quita', async () => {
    const { fix, cmp, replace, listar } = await montar();
    cmp.irAAnio(2028);
    await fix.whenStable();
    expect(listar).toHaveBeenLastCalledWith(2028);
    expect(replace).toHaveBeenLastCalledWith(expect.stringContaining('anio=2028'));
    cmp.irAAnio(cmp.anioDeHoy);
    expect(replace).toHaveBeenLastCalledWith(expect.not.stringContaining('anio='));
  });

  it('si la lista falla, lo dice con el motivo en palabras de Mercadotecnia', async () => {
    const { el } = await montar({ listar: () => throwError(() => ({ status: 403 })) });
    expect(texto(el)).toContain('No se pudieron cargar los planes');
    expect(texto(el)).toContain('Tu usuario no tiene permiso para cargar los planes. Pídele a un administrador el permiso de Planes de proveedor.');
  });

  it('abrir un plan nuevo lleva a su detalle; si el proveedor ya tenía plan, lo avisa y abre ése', async () => {
    const { fix, cmp, navigate, abrir } = await montar({ abrir: () => of({ id: 'p2', created: false }) });
    const toast = fix.debugElement.injector.get(MessageService);
    const avisos = vi.spyOn(toast, 'add');
    cmp.abrirNuevo();
    cmp.proveedorElegido.set({ id: 's-p2', code: 'P2', name: 'Chicles Dos' });
    await cmp.abrirPlan();
    expect(abrir).toHaveBeenCalledWith('s-p2', 2027);
    expect(navigate).toHaveBeenCalledWith(['/mkt/planes', 'p2']);
    expect(avisos).toHaveBeenCalledWith(expect.objectContaining({ summary: 'Chicles Dos ya tenía su plan 2027' }));
  });
});
