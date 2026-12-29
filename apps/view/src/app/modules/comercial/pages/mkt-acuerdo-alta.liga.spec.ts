import { afterEach, describe, expect, it, vi } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, convertToParamMap, provideRouter } from '@angular/router';
import { NEVER, of } from 'rxjs';
import { MessageService } from 'primeng/api';
import { MktAcuerdoAltaComponent } from './mkt-acuerdo-alta.component';
import { PromoAgreementsService, type AcuerdoDetalle } from '../promo-agreements.service';
import { PlanesProveedorService } from '../planes-proveedor.service';
import type { EstadoDelRenglon } from '../mkt-liga-plan';

/**
 * `[PAM.1.7]` R1.3 · C3b — La alta del acuerdo y el plan del proveedor: «Nuevo acuerdo» desde un renglón, el proveedor
 * del catálogo (D50), el renglón cuando el plan está comprometido (D44) y el motivo al cambiar el de un borrador. Lo
 * esperado sale de la ficha y del contrato (\`supplier_plan_line_id\`, \`plan_link_reason\`), escrito a mano.
 */

const PROV = '0b6f3a52-1c1e-4d4e-9a0b-6f5f0c8c1a11';
const ELEGIR: EstadoDelRenglon = {
  tipo: 'elegir', anio: 2027, planId: 'plan-1', status: 'comprometido', obligatorio: true,
  opciones: [{ id: 'r-mar', month: '2027-03-01', label: 'Marzo 2027 · Folleto' }, { id: 'r-abr', month: '2027-04-01', label: 'Abril 2027 · Exhibidor' }],
};

const PLAN = {
  id: 'plan-1', supplier: { id: PROV, code: 'PRV001', name: 'Uno' }, plan_year: 2027, status: 'comprometido',
  lines: [
    { id: 'R-MAR', month: '2027-03-01', month_label: 'Marzo 2027', activity_id: 'act-1', activity_label: 'Folleto', description: null, status: 'activo' },
    { id: 'r-can', month: '2027-05-01', activity_id: 'act-2', status: 'cancelado' },
  ],
};

function montar(query: Record<string, string>, extra: Partial<PromoAgreementsService> = {}) {
  const svc = { catalogos: vi.fn(() => NEVER), crear: vi.fn(() => of({ id: 'nuevo', folio: null })), ...extra };
  const planes = { obtener: vi.fn(() => of(PLAN)), listar: vi.fn(() => NEVER) };
  TestBed.configureTestingModule({
    imports: [MktAcuerdoAltaComponent],
    providers: [
      provideRouter([]),
      { provide: ActivatedRoute, useValue: { snapshot: { queryParamMap: convertToParamMap(query) }, queryParamMap: of(convertToParamMap(query)) } },
      { provide: PromoAgreementsService, useValue: svc },
      { provide: PlanesProveedorService, useValue: planes },
    ],
  });
  const fix = TestBed.createComponent(MktAcuerdoAltaComponent);
  const toast = fix.debugElement.injector.get(MessageService);
  const avisos = vi.spyOn(toast, 'add');
  fix.detectChanges();
  return { fix, cmp: fix.componentInstance, svc, planes, avisos };
}

afterEach(() => TestBed.resetTestingModule());

describe('MktAcuerdoAltaComponent · [PAM.1.7] «Nuevo acuerdo» desde un renglón del plan', () => {
  it('pone el proveedor del catálogo, «nace del plan del proveedor», la activación del renglón y el renglón', () => {
    const { cmp, planes } = montar({ plan: 'plan-1', renglon: 'r-mar' });
    expect(planes.obtener).toHaveBeenCalledWith('plan-1');
    expect(cmp.f.proveedor).toBe('Uno');
    expect(cmp.f.supplier_id).toBe(PROV);
    expect(cmp.proveedorModelo).toEqual({ id: PROV, code: 'PRV001', name: 'Uno' });
    expect(cmp.clasif().origin).toBe('plan_proveedor');
    expect(cmp.clasif().activity_id).toBe('act-1');
    expect(cmp.renglon()).toBe('r-mar');
    // Sin fecha todavía no se sabe el año: la alta dice qué renglón trae y que la fecha lo confirma.
    expect(cmp.renglonTraido()).toBe('Marzo 2027 · Folleto');
  });

  it('un renglón cancelado no se pone: se avisa y queda por elegir', () => {
    const { cmp, avisos } = montar({ plan: 'plan-1', renglon: 'r-can' });
    expect(cmp.renglon()).toBeNull();
    expect(cmp.clasif().origin).toBe('plan_proveedor');
    expect(avisos).toHaveBeenCalledWith(expect.objectContaining({ severity: 'warn', summary: 'Ese renglón ya no está activo' }));
  });

  it('sin «plan» y «renglon» en la dirección no lee ningún plan', () => {
    const { planes } = montar({ desde: '2027-03-10' });
    expect(planes.obtener).not.toHaveBeenCalled();
  });
});

describe('MktAcuerdoAltaComponent · [PAM.1.7] lo que falta de la liga', () => {
  it('con plan comprometido falta el renglón; elegido uno de la lista, ya no', () => {
    const { cmp } = montar({});
    cmp.clasif.set({ ...cmp.clasif(), origin: 'plan_proveedor' });
    cmp.estadoRenglon.set(ELEGIR);
    expect(cmp.faltaLiga()).toEqual(['el renglón del plan']);
    cmp.renglon.set('r-abr');
    expect(cmp.faltaLiga()).toEqual([]);
    expect(cmp.renglonAMandar()).toBe('r-abr');
  });

  it('proveedor escrito a mano: pide el del catálogo (D50); sin proveedor escrito, no lo pide dos veces', () => {
    const { cmp } = montar({});
    cmp.clasif.set({ ...cmp.clasif(), origin: 'plan_proveedor' });
    cmp.estadoRenglon.set({ tipo: 'sin_proveedor' });
    cmp.f.proveedor = 'Marca nueva';
    expect(cmp.faltaLiga()).toEqual(['el proveedor del catálogo (el plan del proveedor sólo admite proveedores de la lista)']);
    cmp.f.proveedor = '';
    expect(cmp.faltaLiga()).toEqual([]);
  });

  it('al cambiar de origen el bloque deja de pedir y no se manda renglón', () => {
    const { cmp } = montar({});
    cmp.clasif.set({ ...cmp.clasif(), origin: 'plan_proveedor' });
    cmp.estadoRenglon.set(ELEGIR);
    cmp.renglon.set('r-mar');
    cmp.clasif.set({ ...cmp.clasif(), origin: 'campana' });
    expect(cmp.faltaLiga()).toEqual([]);
    expect(cmp.renglonAMandar()).toBeNull();
  });
});

describe('MktAcuerdoAltaComponent · [PAM.1.7] el borrador que ya iba a un renglón', () => {
  const BORRADOR = {
    id: 'b-1', status: 'borrador', proveedor: 'Uno', supplier_id: PROV, archivos: [], canales: [], codigos: [],
    vigencia_desde: '2027-03-05', clasificacion: null,
    liga_plan: { line_id: 'R-MAR', plan_id: 'plan-1', plan_year: 2027, plan_status: 'comprometido', month: '2027-03-01', month_label: 'Marzo 2027', activity_label: 'Folleto', description: null, line_status: 'activo' },
  } as unknown as AcuerdoDetalle;

  it('carga su renglón; cambiarlo pide motivo y el motivo viaja con el renglón nuevo', async () => {
    const editarBorrador = vi.fn(() => of({ id: 'b-1' }));
    const { cmp, fix } = montar({ borrador: 'b-1' }, {
      obtener: vi.fn(() => of(BORRADOR)), editarBorrador, fijarCanales: vi.fn(() => of({})), subirArchivo: vi.fn(),
    } as Partial<PromoAgreementsService>);
    expect(cmp.renglon()).toBe('r-mar');
    expect(cmp.renglonGuardado()).toBe('r-mar');
    cmp.clasif.set({ ...cmp.clasif(), origin: 'plan_proveedor' });
    cmp.estadoRenglon.set(ELEGIR);
    expect(cmp.pideMotivoLiga()).toBe(false);
    cmp.renglon.set('r-abr');
    expect(cmp.pideMotivoLiga()).toBe(true);
    expect(cmp.faltaLiga()).toEqual(['por qué cambia el renglón']);
    cmp.motivoLiga = '  Va al exhibidor de abril  ';
    expect(cmp.faltaLiga()).toEqual([]);

    // El cuerpo que se manda: lo demás de la forma lo revisan sus propias pruebas.
    cmp.faltan = () => [];
    await cmp.guardar(false);
    await fix.whenStable();
    expect(editarBorrador).toHaveBeenCalledWith('b-1', expect.objectContaining({
      supplier_plan_line_id: 'r-abr',
      plan_link_reason: 'Va al exhibidor de abril',
    }));
    // Lo guardado es la nueva base: ya no pide motivo.
    expect(cmp.renglonGuardado()).toBe('r-abr');
    expect(cmp.pideMotivoLiga()).toBe(false);
  });

  it('una alta nueva sin plan manda el renglón en null y sin motivo', async () => {
    const { cmp, svc, fix } = montar({});
    cmp.faltan = () => [];
    await cmp.guardar(false);
    await fix.whenStable();
    const dto = svc.crear.mock.calls[0][0] as Record<string, unknown>;
    expect(dto['supplier_plan_line_id']).toBeNull();
    expect('plan_link_reason' in dto).toBe(false);
  });
});
