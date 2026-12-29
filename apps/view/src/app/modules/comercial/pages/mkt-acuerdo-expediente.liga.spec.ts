import { afterEach, describe, expect, it, vi } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, convertToParamMap, provideRouter } from '@angular/router';
import { NEVER, of } from 'rxjs';
import type { LigaDelAcuerdoAlPlan } from '@megadulces/contracts';
import { MktAcuerdoExpedienteComponent } from './mkt-acuerdo-expediente.component';
import { PromoAgreementsService, type AcuerdoDetalle, type ClasificacionAcuerdo } from '../promo-agreements.service';
import { TemporadasService } from '../../compras/temporadas.service';
import { PlanesProveedorService } from '../planes-proveedor.service';
import { PermissionsService } from '../../../core/services/permissions.service';
import { Permission } from '../../../core/constants/permissions';

/**
 * `[PAM.1.7]` R1.3 · C3b — El expediente y su plan: «A cuenta de su plan», «Ligar al plan», «Corregir la liga» y el
 * renglón al clasificar. Lo esperado sale de la ficha («En otras pantallas») y del contrato de la API, a mano.
 */

const PROV = '0b6f3a52-1c1e-4d4e-9a0b-6f5f0c8c1a11';

const CLASIF: ClasificacionAcuerdo = {
  origin: 'plan_proveedor', campaign: null, opportunity_reason: null, opportunity_note: null,
  activity: { id: 'act-1', label: 'Folleto' }, moves: 'push', media: [], media_none: true,
  classified_by_username: 'aux_mkt', classified_at: '2027-02-20T16:00:00Z',
};

const LIGA: LigaDelAcuerdoAlPlan = {
  line_id: 'R-MAR', plan_id: 'plan-1', plan_year: 2027, plan_status: 'comprometido', month: '2027-03-01',
  month_label: 'Marzo 2027', activity_label: 'Folleto', description: null, line_status: 'activo',
};

function acuerdo(p: Partial<AcuerdoDetalle> = {}): AcuerdoDetalle {
  return {
    id: 'ac-1', folio: 'MKT-0102', empresa: 'Mega Dulces', proveedor: 'Uno', supplier_id: PROV, apoyo: 'sell_out',
    agente_ventas: null, fecha_negociacion: '2027-02-15', vigencia_desde: '2027-03-05', vigencia_hasta: '2027-03-31',
    vigencia_hasta_texto: null, oferta_negociada: null, mecanica: 'Exhibir en cabecera', recurso: 'cedis_nota_credito',
    recurso_otros: null, status: 'autorizado', authorized_by_username: 'jefa_mkt', authorized_at: '2027-02-20T16:00:00Z',
    created_by_username: 'aux_mkt', created_at: '2027-02-15T16:00:00Z', closed_at: null, closed_by_username: null,
    cierre_motivo: null, cierre_nota: null, monto: '1000.00', etapa: 'por_iniciar', dias_esperando: null,
    codigos: [], canales: [], archivos: [], clasificacion: CLASIF, liga_plan: LIGA,
    ...p,
  };
}

function montar(a: AcuerdoDetalle, llaves: Permission[], extra: Partial<PromoAgreementsService> = {}) {
  const svc = {
    obtener: vi.fn(() => of(a)),
    catalogos: vi.fn(() => NEVER),
    ligarAlPlan: vi.fn(() => of({ id: a.id, supplier_plan_line_id: 'r-mar', changed: true, warnings: [] })),
    corregirLiga: vi.fn(() => of({ id: a.id, supplier_plan_line_id: 'r-abr', changed: true, warnings: [] })),
    clasificar: vi.fn(() => of({ id: a.id, clasificacion: CLASIF })),
    ...extra,
  };
  const planes = {
    listar: vi.fn(() => of({ year: 2027, money: null, totals: {}, agreements_without_line: 0, agreements_without_line_list: null,
      plans: [{ id: 'plan-1', supplier: { id: PROV, code: 'PRV001', name: 'Uno' }, plan_year: 2027, status: 'comprometido' }] })),
    obtener: vi.fn(() => of({ id: 'plan-1', lines: [
      { id: 'r-mar', month: '2027-03-01', month_label: 'Marzo 2027', activity_label: 'Folleto', description: null, status: 'activo' },
      { id: 'r-abr', month: '2027-04-01', month_label: 'Abril 2027', activity_label: 'Exhibidor', description: null, status: 'activo' },
    ] })),
  };
  TestBed.configureTestingModule({
    imports: [MktAcuerdoExpedienteComponent],
    providers: [
      provideRouter([]),
      { provide: ActivatedRoute, useValue: { snapshot: { paramMap: convertToParamMap({ id: a.id }), queryParamMap: convertToParamMap({}) } } },
      { provide: PromoAgreementsService, useValue: svc },
      { provide: TemporadasService, useValue: { calendario: () => of({ temporadas: [] }) } },
      { provide: PlanesProveedorService, useValue: planes },
      { provide: PermissionsService, useValue: { isAdmin: () => false, has: (p: Permission) => llaves.includes(p) } },
    ],
  });
  const fix = TestBed.createComponent(MktAcuerdoExpedienteComponent);
  fix.detectChanges();
  return { fix, el: fix.nativeElement as HTMLElement, svc, planes, cmp: fix.componentInstance };
}

const boton = (el: HTMLElement, texto: string) => [...el.querySelectorAll('button')].find((b) => b.textContent?.trim() === texto);

afterEach(() => TestBed.resetTestingModule());

describe('MktAcuerdoExpedienteComponent · [PAM.1.7] «A cuenta de su plan»', () => {
  it('dice el plan, el mes y la activación, y lleva al plan', () => {
    const { el } = montar(acuerdo(), [Permission.MKT_AGREEMENTS_GESTIONAR]);
    const liga = [...el.querySelectorAll('a')].find((x) => x.textContent?.includes('A cuenta de su plan'));
    expect(liga?.textContent?.trim()).toBe('A cuenta de su plan 2027 · Marzo 2027 · Folleto');
    expect(liga?.getAttribute('href')).toBe('/mkt/planes/plan-1');
  });

  it('«Corregir la liga» sólo con la llave de la jefatura; nunca en un cancelado', () => {
    expect(boton(montar(acuerdo(), [Permission.MKT_AGREEMENTS_GESTIONAR]).el, 'Corregir la liga')).toBeUndefined();
    TestBed.resetTestingModule();
    expect(boton(montar(acuerdo(), [Permission.MKT_AGREEMENTS_GESTIONAR, Permission.MKT_SUPPLIER_PLANS_AUTORIZAR]).el, 'Corregir la liga')).toBeDefined();
    TestBed.resetTestingModule();
    expect(boton(montar(acuerdo({ status: 'cancelado', etapa: 'cancelada' }), [Permission.MKT_AGREEMENTS_GESTIONAR, Permission.MKT_SUPPLIER_PLANS_AUTORIZAR]).el, 'Corregir la liga')).toBeUndefined();
  });

  it('el renglón cancelado en un ajuste se dice junto a la liga', () => {
    const { el } = montar(acuerdo({ liga_plan: { ...LIGA, line_status: 'cancelado' } }), [Permission.MKT_AGREEMENTS_GESTIONAR]);
    expect(el.textContent).toContain('Ese renglón se canceló en un ajuste.');
  });

  it('quien sólo ve no recibe la liga: no se pinta ni «sin renglón»', () => {
    const a = acuerdo();
    delete a.liga_plan;
    const { el } = montar(a, [Permission.MKT_AGREEMENTS_VER]);
    expect(el.textContent).not.toContain('Renglón del plan');
  });
});

describe('MktAcuerdoExpedienteComponent · [PAM.1.7] «Ligar al plan»', () => {
  it('del plan y sin renglón: lo dice y quien gestiona lo liga, con el id en minúsculas', async () => {
    const { el, fix, svc, cmp } = montar(acuerdo({ liga_plan: null }), [Permission.MKT_AGREEMENTS_GESTIONAR]);
    expect(el.textContent).toContain('Del plan, sin renglón');
    boton(el, 'Ligar al plan')?.click();
    fix.detectChanges();
    await fix.whenStable();
    expect(cmp.faltaLigaDialogo()).toBe('el renglón del plan');
    cmp.renglonLiga.set('R-MAR');
    expect(cmp.faltaLigaDialogo()).toBeNull();
    cmp.guardarLiga();
    await fix.whenStable();
    expect(svc.ligarAlPlan).toHaveBeenCalledWith('ac-1', 'r-mar');
    expect(svc.corregirLiga).not.toHaveBeenCalled();
  });

  it('un acuerdo de campaña no ofrece ligar', () => {
    const { el } = montar(acuerdo({ liga_plan: null, clasificacion: { ...CLASIF, origin: 'campana' } }), [Permission.MKT_AGREEMENTS_GESTIONAR]);
    expect(boton(el, 'Ligar al plan')).toBeUndefined();
    expect(el.textContent).not.toContain('Del plan, sin renglón');
  });
});

describe('MktAcuerdoExpedienteComponent · [PAM.1.7] «Corregir la liga»', () => {
  it('pide otro renglón y el motivo; manda el motivo sin espacios de más', async () => {
    const llaves = [Permission.MKT_AGREEMENTS_GESTIONAR, Permission.MKT_SUPPLIER_PLANS_AUTORIZAR];
    const { el, fix, svc, cmp } = montar(acuerdo(), llaves);
    boton(el, 'Corregir la liga')?.click();
    fix.detectChanges();
    await fix.whenStable();
    expect(cmp.renglonLiga()).toBe('r-mar');
    expect(cmp.faltaLigaDialogo()).toBe('otro renglón (es el que ya tiene)');
    cmp.renglonLiga.set('r-abr');
    expect(cmp.faltaLigaDialogo()).toBe('por qué cambia el renglón');
    cmp.motivoLiga = '  Era del folleto de abril  ';
    expect(cmp.faltaLigaDialogo()).toBeNull();
    cmp.guardarLiga();
    await fix.whenStable();
    expect(svc.corregirLiga).toHaveBeenCalledWith('ac-1', 'r-abr', 'Era del folleto de abril');
  });
});

describe('MktAcuerdoExpedienteComponent · [PAM.1.7] «Clasificar» como plan del proveedor', () => {
  it('con plan comprometido pide el renglón y lo manda en la misma clasificación', async () => {
    const viejo = acuerdo({ clasificacion: null, liga_plan: null });
    const { fix, svc, cmp } = montar(viejo, [Permission.MKT_AGREEMENTS_GESTIONAR]);
    cmp.formaClasif.set({ origin: 'plan_proveedor', campaign_id: null, opportunity_reason_id: null, opportunity_note: '',
      activity_id: 'act-1', moves: 'push', moves_a_mano: true, media_ids: [], media_none: true });
    cmp.clasificarAbierto = true;
    fix.detectChanges();
    await fix.whenStable();
    fix.detectChanges();
    expect(cmp.faltaClasif()).toEqual(['el renglón del plan']);
    cmp.renglonClasif.set('r-mar');
    expect(cmp.faltaClasif()).toEqual([]);
    cmp.guardarClasificacion();
    await fix.whenStable();
    expect(svc.clasificar).toHaveBeenCalledWith('ac-1', expect.objectContaining({ origin: 'plan_proveedor', supplier_plan_line_id: 'r-mar' }));
  });

  it('sin proveedor del catálogo no puede clasificarse como plan del proveedor (D50)', async () => {
    const { fix, cmp } = montar(acuerdo({ clasificacion: null, liga_plan: null, supplier_id: null }), [Permission.MKT_AGREEMENTS_GESTIONAR]);
    cmp.formaClasif.set({ origin: 'plan_proveedor', campaign_id: null, opportunity_reason_id: null, opportunity_note: '',
      activity_id: 'act-1', moves: 'push', moves_a_mano: true, media_ids: [], media_none: true });
    cmp.clasificarAbierto = true;
    fix.detectChanges();
    await fix.whenStable();
    fix.detectChanges();
    expect(cmp.faltaClasif()).toEqual(['el proveedor del catálogo (el plan del proveedor sólo admite proveedores de la lista)']);
  });

  it('de campaña no manda renglón', async () => {
    const { fix, svc, cmp } = montar(acuerdo({ clasificacion: null, liga_plan: null }), [Permission.MKT_AGREEMENTS_GESTIONAR]);
    cmp.formaClasif.set({ origin: 'oportunidad', campaign_id: null, opportunity_reason_id: 'mot-1', opportunity_note: '',
      activity_id: 'act-1', moves: 'push', moves_a_mano: true, media_ids: [], media_none: true });
    cmp.guardarClasificacion();
    await fix.whenStable();
    expect(svc.clasificar).toHaveBeenCalledWith('ac-1', expect.not.objectContaining({ supplier_plan_line_id: expect.anything() }));
  });
});
