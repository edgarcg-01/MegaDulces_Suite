import { describe, it, expect, vi, afterEach } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, convertToParamMap, provideRouter } from '@angular/router';
import { ConfirmationService } from 'primeng/api';
import { BehaviorSubject, of, throwError } from 'rxjs';
import type { CatalogosDelPlan, DetalleDelPlan, RenglonDelPlan } from '@megadulces/contracts';

import { MktPlanComponent } from './mkt-plan.component';
import { PlanesProveedorService } from '../planes-proveedor.service';
import { PermissionsService } from '../../../core/services/permissions.service';
import { Permission } from '../../../core/constants/permissions';

/**
 * `[PAM.1.7]` R1.3 · C3 — El plan de un proveedor, montado. Lo que se prueba es lo que sólo existe en la pantalla:
 * una sola acción principal según el estado, lo que falta para comprometer, el aviso de cambios sin guardar, el choque
 * con otra persona (409), el renglón que el servidor rechaza, el ajuste que no se duplica al reintentar, cancelar un
 * renglón sólo sin acuerdos firmados, cerrar sólo desde el 1 de febrero del año siguiente y lo que no ve quien sólo ve.
 *
 * Los testigos son las reglas del servidor (`supplier-plans.reglas.ts`): qué estados de acuerdo impiden cancelar
 * (autorizado, vigente, cerrado, no cumplió), desde cuándo se cierra y qué códigos son choque (409).
 * ⚠️ El `TestBed` compila en JIT: atrapa bindings rotos, no errores de tipo de la plantilla (eso, `ngc`).
 */
const reloj = vi.hoisted(() => ({ hoy: '2027-03-01' }));
vi.mock(import('../../../core/utils/mx-date'), async (original) => ({ ...(await original()), todayMx: () => reloj.hoy }));

const SIN_CONTEOS = { agreements_signed: 0, agreements_signed_without_amount: 0, agreements_fulfilled: 0, agreements_not_fulfilled: 0 };
const CIFRAS_EN_CERO = {
  ...SIN_CONTEOS, signed_pct: null, fulfilled_pct: null, committed_cents: null, signed_cents: '0', fulfilled_cents: '0',
  not_fulfilled_cents: '0', agreements_fulfilled_without_amount: 0, agreements_not_fulfilled_without_amount: 0,
};

const CATALOGOS: CatalogosDelPlan = {
  activities: [{ id: 'act1', code: 'TOP', label: 'TOP 52' }, { id: 'act2', code: 'FOL', label: 'Folleto' }],
  seasons: [{ id: 't1', key: 'nino', name: 'Día del Niño' }],
  campaigns: [{ id: 'c1', name: 'Aniversario', campaign_type: 'campana', start_date: null, end_date: null, status: 'activa' }],
  channels: ['punto_venta', 'rd_vecinal', 'mayoreo', 'todos'],
  support_types: ['dinero', 'producto', 'promocional'],
};

function renglon(id: string, p: Partial<RenglonDelPlan> = {}): RenglonDelPlan {
  return {
    id, month: '2027-03-01', month_label: 'marzo de 2027', season_id: null, season_name: null, campaign_id: null, campaign_name: null,
    activity_id: 'act1', activity_label: 'TOP 52', channel: 'todos', support_type: 'dinero', description: null, status: 'activo',
    adjust_reason: null, cancel_reason: null, cancelled_at: null, cancelled_by_username: null,
    amount_cents: '500000', progress: { ...CIFRAS_EN_CERO }, agreements: [],
    ...p,
  };
}

function detalle(p: Partial<DetalleDelPlan> = {}): DetalleDelPlan {
  return {
    id: 'plan1', supplier: { id: 's1', code: 'P001', name: 'Chicles Dos' }, plan_year: 2027, status: 'borrador', version: 3,
    committed_at: null, committed_by_username: null, closed_at: null, closed_by_username: null,
    cancelled_at: null, cancelled_by_username: null, cancel_reason: null,
    money: { currency: 'MXN', before_vat: true, unit: 'centavos' },
    progress: { ...CIFRAS_EN_CERO, lines_active: 1, pending_commit_cents: '500000' },
    lines: [renglon('l1')],
    agreements_without_line_count: 0,
    agreements_without_line: [],
    files: [{ id: 'f1', line_id: null, kind: 'aceptacion', file_name: 'correo.pdf', mime_type: 'application/pdf', size_bytes: 2048, note: null, uploaded_by_username: 'aux', uploaded_at: '2027-02-20T17:00:00Z' }],
    history: { cambios: [], completo: true },
    ...p,
  };
}

/** Un comprometido con dos renglones: uno con un acuerdo autorizado (no se cancela) y otro libre. */
function comprometido(): DetalleDelPlan {
  return detalle({
    status: 'comprometido', committed_at: '2027-02-25T18:00:00Z', committed_by_username: 'jefa',
    progress: { ...CIFRAS_EN_CERO, committed_cents: '800000', signed_cents: '300000', signed_pct: 37.5, agreements_signed: 1, lines_active: 2, pending_commit_cents: null },
    lines: [
      renglon('l1', { agreements: [{ id: 'a1', folio: 'MKT-0001', status: 'autorizado', vigencia_desde: '2027-03-10', mecanica: null, amount_cents: '300000' }],
        progress: { ...CIFRAS_EN_CERO, committed_cents: '500000', signed_cents: '300000', signed_pct: 60, agreements_signed: 1 } }),
      renglon('l2', { month: '2027-04-01', month_label: 'abril de 2027', amount_cents: '300000' }),
    ],
  });
}

interface Opciones {
  llaves?: string[];
  obtener?: () => ReturnType<PlanesProveedorService['obtener']>;
  svc?: Partial<Record<keyof PlanesProveedorService, unknown>>;
}

async function montar(o: Opciones = {}) {
  const llaves = o.llaves ?? [Permission.MKT_AGREEMENTS_GESTIONAR, Permission.MKT_SUPPLIER_PLANS_AUTORIZAR];
  const svc = {
    obtener: vi.fn(o.obtener ?? (() => of(detalle()))),
    catalogos: vi.fn(() => of(CATALOGOS)),
    guardarRenglones: vi.fn(() => of({ id: 'plan1', version: 4, lines_added: 0, lines_updated: 1, lines_removed: 0 })),
    comprometer: vi.fn(() => of({ id: 'plan1', status: 'comprometido', version: 4, changed: true })),
    agregarEnAjuste: vi.fn(() => of({ id: 'plan1', line_id: 'l9', version: 5, created: true })),
    cancelarRenglon: vi.fn(() => of({ id: 'plan1', line_id: 'l2', status: 'cancelado', version: 5, changed: true })),
    cerrar: vi.fn(() => of({ id: 'plan1', status: 'cerrado', version: 5, changed: true })),
    cancelar: vi.fn(() => of({ id: 'plan1', status: 'cancelado', version: 5, changed: true })),
    subirEvidencia: vi.fn(),
    urlEvidencia: vi.fn(),
    ...o.svc,
  };
  await TestBed.configureTestingModule({
    imports: [MktPlanComponent],
    providers: [
      provideRouter([]),
      { provide: ActivatedRoute, useValue: { paramMap: new BehaviorSubject(convertToParamMap({ id: 'plan1' })).asObservable(), snapshot: {} } },
      { provide: PlanesProveedorService, useValue: svc },
      { provide: PermissionsService, useValue: { has: (p: string) => llaves.includes(p) } },
    ],
  }).compileComponents();
  const fix = TestBed.createComponent(MktPlanComponent);
  fix.detectChanges();
  await fix.whenStable();
  fix.detectChanges();
  const el = fix.nativeElement as HTMLElement;
  return { fix, el, cmp: fix.componentInstance, svc };
}

/** El texto como se lee: cada nodo de texto aparte (un `<dt>` y su `<dd>` no se pegan). */
function texto(n: Element | null | undefined): string {
  if (!n) return '';
  const partes: string[] = [];
  const w = document.createTreeWalker(n, NodeFilter.SHOW_TEXT);
  for (let t = w.nextNode(); t; t = w.nextNode()) partes.push(t.textContent ?? '');
  return partes.join(' ').replace(/\s+/g, ' ').trim();
}
const botones = (el: HTMLElement): string[] => [...el.querySelectorAll('button')].map((b) => texto(b)).filter(Boolean);

afterEach(() => {
  TestBed.resetTestingModule();
  reloj.hoy = '2027-03-01';
});

describe('MktPlanComponent · [PAM.1.7] el borrador', () => {
  it('dice quién es, el año y su estado; la jefatura ve una sola acción: marcarlo comprometido', async () => {
    const { el, cmp } = await montar();
    expect(texto(el.querySelector('h1'))).toBe('Chicles Dos P001');
    expect(texto(el.querySelector('.surf-page-sub'))).toBe('Plan 2027, de febrero de 2027 a enero de 2028');
    expect(texto(el.querySelector('.pd-estado'))).toBe('En borrador');
    expect(cmp.accion()).toBe('comprometer');
    expect(botones(el)).toContain('Marcar comprometido');
    expect(botones(el)).not.toContain('Guardar borrador');
    expect(texto(el.querySelector('.pd-cifras'))).toContain('Capturado, sin IVA $5,000.00');
    expect(texto(el.querySelector('.pd-cifras'))).toContain('Aceptación del proveedor Subida');
  });

  it('teclear deja el borrador con cambios: la acción pasa a «Guardar borrador» y salir pide confirmación', async () => {
    const { fix, el, cmp } = await montar();
    const r = cmp.filas()[0];
    cmp.cambiar(r, { valor: '6000' });
    fix.detectChanges();
    expect(cmp.hasUnsavedChanges()).toBe(true);
    expect(cmp.accion()).toBe('guardar');
    expect(botones(el)).toContain('Guardar borrador');
    expect(botones(el)).not.toContain('Marcar comprometido');
    expect(texto(el.querySelector('.pd-estado'))).toBe('En borrador, con cambios sin guardar');
    const ev = new Event('beforeunload', { cancelable: true }) as BeforeUnloadEvent;
    window.dispatchEvent(ev);
    expect(ev.defaultPrevented).toBe(true);
  });

  it('guardar manda la versión que se leyó y el borrador entero, y vuelve a leer el plan', async () => {
    const { fix, cmp, svc } = await montar();
    cmp.cambiar(cmp.filas()[0], { valor: '$6,000.00', enQue: 'temporada:t1' });
    fix.detectChanges();
    await cmp.guardar();
    expect(svc.guardarRenglones).toHaveBeenCalledWith('plan1', 3, [expect.objectContaining({
      id: 'l1', month: '2027-03-01', season_id: 't1', campaign_id: null, activity_id: 'act1', amount_mxn_before_vat: '$6,000.00',
    })]);
    expect(svc.obtener).toHaveBeenCalledTimes(2);
  });

  it('un renglón incompleto no se manda: se marca en su fila', async () => {
    const { fix, cmp, svc } = await montar();
    cmp.agregar();
    fix.detectChanges();
    await cmp.guardar();
    expect(svc.guardarRenglones).not.toHaveBeenCalled();
    const nuevo = cmp.filas()[1];
    expect(cmp.errores()[nuevo.key]).toBe('Pon el valor en pesos, sin IVA.');
  });

  it('el renglón que el servidor rechaza se marca en su fila, con su frase', async () => {
    const guardarRenglones = vi.fn(() => throwError(() => ({ status: 400, error: { codigo: 'mes_fuera', message: 'Renglón 2: el mes no es del plan 2027.', indice: 1 } })));
    const { fix, cmp } = await montar({ svc: { guardarRenglones } });
    cmp.agregar();
    const nuevo = cmp.filas()[1];
    cmp.cambiar(nuevo, { valor: '100' });
    fix.detectChanges();
    await cmp.guardar();
    expect(cmp.errores()[nuevo.key]).toBe('el mes no es del plan 2027.');
    expect(cmp.errores()[cmp.filas()[0].key]).toBeUndefined();
  });

  it('si otra persona guardó antes (409 versión), lo dice y ofrece recargar; recargar descarta lo tecleado', async () => {
    const frase = 'Otra persona cambió este plan mientras lo capturabas: recarga para ver lo último.';
    const guardarRenglones = vi.fn(() => throwError(() => ({ status: 409, error: { codigo: 'version', message: frase } })));
    const { fix, el, cmp, svc } = await montar({ svc: { guardarRenglones } });
    cmp.cambiar(cmp.filas()[0], { valor: '7000' });
    fix.detectChanges();
    await cmp.guardar();
    fix.detectChanges();
    expect(texto(el.querySelector('.pd-aviso'))).toBe(`${frase} Al recargar se pierde lo que no se guardó. Recargar`);
    cmp.recargarDescartando();
    await fix.whenStable();
    fix.detectChanges();
    expect(svc.obtener).toHaveBeenCalledTimes(2);
    expect(cmp.hasUnsavedChanges()).toBe(false);
    expect(el.querySelector('.pd-aviso')).toBeNull();
  });

  it('sin la aceptación del proveedor no se compromete, y se dice qué falta', async () => {
    const { el, cmp } = await montar({ obtener: () => of(detalle({ files: [] })) });
    expect(cmp.faltaParaComprometer()).toBe('Falta subir la aceptación del proveedor (su correo).');
    const b = [...el.querySelectorAll('button')].find((x) => texto(x) === 'Marcar comprometido') as HTMLButtonElement;
    expect(b.disabled).toBe(true);
    expect(texto(el.querySelector('.pd-falta'))).toBe('Falta subir la aceptación del proveedor (su correo).');
  });

  it('marcar comprometido pide confirmar con el total sin IVA, y entonces llama al servidor', async () => {
    const { fix, cmp, svc } = await montar();
    const confirmar = fix.debugElement.injector.get(ConfirmationService);
    const pide = vi.spyOn(confirmar, 'confirm').mockImplementation((c) => { c.accept?.(); return confirmar; });
    cmp.comprometer();
    await fix.whenStable();
    expect(pide.mock.calls[0][0].message).toContain('queda comprometido por $5,000.00 sin IVA');
    expect(svc.comprometer).toHaveBeenCalledWith('plan1');
  });

  it('quien captura sin ser jefatura no ve «Marcar comprometido»: ve que está listo para la jefatura', async () => {
    const { el, cmp } = await montar({ llaves: [Permission.MKT_AGREEMENTS_GESTIONAR] });
    expect(cmp.accion()).toBeNull();
    expect(botones(el)).not.toContain('Marcar comprometido');
    expect(texto(el.querySelector('.pd-falta'))).toBe('Listo para que la jefatura lo marque comprometido.');
  });

  it('ordenar la captura por valor no la marca con cambios', async () => {
    const { cmp } = await montar({ obtener: () => of(detalle({ lines: [renglon('l1', { amount_cents: '1250000' }), renglon('l2', { amount_cents: '900000' })] })) });
    const filas = cmp.filas();
    cmp.ordenarCaptura({ data: filas, field: 'valor', order: 1 });
    expect(filas.map((f) => f.id)).toEqual(['l2', 'l1']);
    expect(cmp.hasUnsavedChanges()).toBe(false);
    // Teclear y volver a lo de antes, ya ordenado: lo capturado es lo guardado, sin importar el orden.
    const l1 = cmp.filas().find((f) => f.id === 'l1') as (typeof filas)[number];
    cmp.cambiar(l1, { valor: '13000' });
    expect(cmp.hasUnsavedChanges()).toBe(true);
    cmp.cambiar(l1, { valor: '12500.00' });
    expect(cmp.hasUnsavedChanges()).toBe(false);
  });
});

describe('MktPlanComponent · [PAM.1.7] el plan comprometido', () => {
  it('dice cuándo y quién lo comprometió, y su avance contra lo comprometido', async () => {
    const { el } = await montar({ obtener: () => of(comprometido()) });
    expect(texto(el.querySelector('.pd-estado'))).toMatch(/^Comprometido el .+ por jefa$/);
    const cifras = texto(el.querySelector('.pd-cifras'));
    expect(cifras).toContain('Comprometido, sin IVA $8,000.00');
    expect(cifras).toContain('Firmado, sin IVA $3,000.00 37.5 % de lo comprometido');
  });

  it('cancelar renglón sólo se ofrece donde ningún acuerdo firmado va contra él', async () => {
    const { el } = await montar({ obtener: () => of(comprometido()) });
    const filas = [...el.querySelectorAll('tbody tr')];
    expect(texto(filas[0])).toContain('Con acuerdos firmados');
    expect([...filas[0].querySelectorAll('button')].map((b) => texto(b))).not.toContain('Cancelar renglón');
    expect([...filas[1].querySelectorAll('button')].map((b) => texto(b))).toContain('Cancelar renglón');
    // El acuerdo del renglón se abre en su expediente.
    expect(filas[0].querySelector('a.pd-acuerdo')?.getAttribute('href')).toBe('/mkt/acuerdos/a1');
  });

  it('el ajuste manda la misma llave si se reintenta: el servidor no duplica el renglón', async () => {
    let intento = 0;
    const agregarEnAjuste = vi.fn(() => (++intento === 1 ? throwError(() => ({ status: 0 })) : of({ id: 'plan1', line_id: 'l9', version: 5, created: true })));
    const { fix, cmp } = await montar({ obtener: () => of(comprometido()), svc: { agregarEnAjuste } });
    cmp.abrirAjuste();
    cmp.cambiarAjuste({ activity_id: 'act2', valor: '1500' });
    cmp.motivoAjuste = 'El proveedor sumó un folleto';
    await cmp.guardarAjuste();
    expect(cmp.errorAjuste()).toContain('No hubo respuesta del servidor al agregar el renglón');
    await cmp.guardarAjuste();
    await fix.whenStable();
    const llaves = (agregarEnAjuste.mock.calls as unknown as Array<[string, unknown, string, string]>).map((c) => c[3]);
    expect(llaves).toHaveLength(2);
    expect(llaves[0]).toBe(llaves[1]);
    expect(agregarEnAjuste.mock.calls[0]).toEqual(expect.arrayContaining(['plan1', 'El proveedor sumó un folleto']));
  });

  it('el ajuste sin motivo no se manda', async () => {
    const { cmp, svc } = await montar({ obtener: () => of(comprometido()) });
    cmp.abrirAjuste();
    cmp.cambiarAjuste({ activity_id: 'act2', valor: '1500' });
    await cmp.guardarAjuste();
    expect(svc.agregarEnAjuste).not.toHaveBeenCalled();
    expect(cmp.errorAjuste()).toBe('Escribe el motivo del ajuste.');
  });

  it('«Cerrar plan» sólo desde el 1 de febrero del año siguiente', async () => {
    const antes = await montar({ obtener: () => of(comprometido()) });
    expect(antes.cmp.puedeCerrar()).toBe(false);
    expect(botones(antes.el)).not.toContain('Cerrar plan');
    TestBed.resetTestingModule();
    reloj.hoy = '2028-02-01';
    const despues = await montar({ obtener: () => of(comprometido()) });
    expect(despues.cmp.puedeCerrar()).toBe(true);
    expect(botones(despues.el)).toContain('Cerrar plan');
  });

  it('«Cancelar plan» no se ofrece si un acuerdo firmado va contra sus renglones', async () => {
    const { cmp } = await montar({ obtener: () => of(comprometido()) });
    expect(cmp.puedeCancelarPlan()).toBe(false);
  });
});

describe('MktPlanComponent · [PAM.1.7] quien sólo ve', () => {
  it('ve conteos y porcentajes: ni montos, ni la evidencia del proveedor, ni acciones', async () => {
    const soloVer: DetalleDelPlan = {
      ...comprometido(),
      money: null,
      progress: { ...SIN_CONTEOS, agreements_signed: 1, signed_pct: 37.5, fulfilled_pct: null, lines_active: 2 },
      lines: comprometido().lines.map(({ amount_cents: _a, agreements: _b, ...r }) => ({ ...r, progress: { ...SIN_CONTEOS, signed_pct: 10, fulfilled_pct: null } })),
      agreements_without_line: null,
      files: null,
    };
    const { el, svc } = await montar({ llaves: [Permission.MKT_AGREEMENTS_VER], obtener: () => of(soloVer) });
    expect(el.textContent).not.toContain('$');
    expect(el.querySelector('#pd-ev-t')).toBeNull();
    expect(svc.catalogos).not.toHaveBeenCalled();
    expect(botones(el).filter((b) => /Guardar|Marcar|Cerrar|Cancelar|Agregar/.test(b))).toEqual([]);
    expect(texto(el.querySelector('.pd-cifras'))).toContain('Firmado 37.5 % de lo comprometido · 1 acuerdo');
  });
});
