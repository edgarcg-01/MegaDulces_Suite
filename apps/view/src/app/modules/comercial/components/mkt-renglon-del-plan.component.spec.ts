import { afterEach, describe, expect, it, vi } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { Subject, of, throwError } from 'rxjs';
import type { BandejaDePlanes, DetalleDelPlan } from '@megadulces/contracts';
import { MktRenglonDelPlanComponent } from './mkt-renglon-del-plan.component';
import { PlanesProveedorService } from '../planes-proveedor.service';
import type { EstadoDelRenglon } from '../mkt-liga-plan';

/**
 * `[PAM.1.7]` R1.3 · C3b — El bloque «Renglón del plan». Lo esperado sale de la ficha (D44, D50) y de lo que contesta
 * la API del plan; el servicio es un doble con los dos métodos que el bloque usa (`listar`, `obtener`).
 */

const PROV = '0b6f3a52-1c1e-4d4e-9a0b-6f5f0c8c1a11';

function bandeja(status: 'borrador' | 'comprometido' | 'cerrado' | null): BandejaDePlanes {
  return {
    year: 2027,
    money: null,
    totals: {} as never,
    agreements_without_line: 0,
    agreements_without_line_list: null,
    plans: status
      ? [{ id: 'plan-1', supplier: { id: PROV, code: 'PRV001', name: 'Uno' }, plan_year: 2027, status, version: 3, committed_at: null, committed_by_username: null, updated_at: null, progress: {} as never }]
      : [],
  };
}

const DETALLE = {
  id: 'plan-1',
  lines: [
    { id: 'R-MAR', month: '2027-03-01', month_label: 'Marzo 2027', activity_label: 'Folleto', description: null, status: 'activo' },
    { id: 'r-abr', month: '2027-04-01', month_label: 'Abril 2027', activity_label: 'Exhibidor', description: null, status: 'cancelado' },
  ],
} as unknown as DetalleDelPlan;

function montar(svc: Partial<PlanesProveedorService>, inputs: Record<string, unknown>) {
  TestBed.configureTestingModule({
    imports: [MktRenglonDelPlanComponent],
    providers: [provideRouter([]), { provide: PlanesProveedorService, useValue: svc }],
  });
  const fix = TestBed.createComponent(MktRenglonDelPlanComponent);
  const estados: EstadoDelRenglon[] = [];
  const elegidos: Array<string | null> = [];
  fix.componentInstance.estadoChange.subscribe((e) => estados.push(e));
  fix.componentInstance.lineIdChange.subscribe((e) => elegidos.push(e));
  for (const [k, v] of Object.entries(inputs)) fix.componentRef.setInput(k, v);
  fix.detectChanges();
  return { fix, el: fix.nativeElement as HTMLElement, estados, elegidos, cmp: fix.componentInstance };
}

afterEach(() => TestBed.resetTestingModule());

describe('MktRenglonDelPlanComponent · [PAM.1.7]', () => {
  it('no nace del plan: no pinta nada y no pide nada', () => {
    const listar = vi.fn();
    const { el, estados } = montar({ listar }, { origin: 'campana', supplierId: PROV, fecha: '2027-03-10' });
    expect(el.textContent?.trim()).toBe('');
    expect(listar).not.toHaveBeenCalled();
    expect(estados.at(-1)).toEqual({ tipo: 'no_aplica' });
  });

  it('sin proveedor del catálogo (D50): lo dice y no lee el plan', () => {
    const listar = vi.fn();
    const { el, estados } = montar({ listar }, { origin: 'plan_proveedor', supplierId: null, fecha: '2027-03-10' });
    expect(el.textContent).toContain('El plan del proveedor sólo admite proveedores del catálogo');
    expect(listar).not.toHaveBeenCalled();
    expect(estados.at(-1)).toEqual({ tipo: 'sin_proveedor' });
  });

  it('plan comprometido: pide la bandeja del año del plan (enero cuenta en el anterior) y el detalle; ofrece sólo los activos', () => {
    const listar = vi.fn(() => of(bandeja('comprometido')));
    const obtener = vi.fn(() => of(DETALLE));
    const { el, estados, cmp } = montar({ listar, obtener }, { origin: 'plan_proveedor', supplierId: PROV, fecha: '2028-01-12' });
    expect(listar).toHaveBeenCalledWith(2027);
    expect(obtener).toHaveBeenCalledWith('plan-1');
    expect(estados.at(-1)).toMatchObject({ tipo: 'elegir', obligatorio: true, opciones: [{ id: 'r-mar', label: 'Marzo 2027 · Folleto' }] });
    expect(el.querySelector('label')?.textContent).toContain('Renglón del plan 2027');
    expect(el.querySelector('a')?.getAttribute('href')).toBe('/mkt/planes/plan-1');
    // La liga al plan se abre aparte: no pierde lo capturado en la alta.
    expect(el.querySelector('a')?.getAttribute('target')).toBe('_blank');
    expect(cmp.planId()).toBe('plan-1');
  });

  it('plan en borrador: queda «del plan, sin renglón», sin pedir el detalle', () => {
    const obtener = vi.fn();
    const { el, estados } = montar({ listar: () => of(bandeja('borrador')), obtener }, { origin: 'plan_proveedor', supplierId: PROV, fecha: '2027-03-10' });
    expect(obtener).not.toHaveBeenCalled();
    expect(estados.at(-1)).toEqual({ tipo: 'sin_comprometer', anio: 2027, planId: 'plan-1' });
    expect(el.textContent).toContain('Su plan 2027 sigue en borrador');
  });

  it('sin plan ese año: lo dice; no hay liga al plan', () => {
    const { el } = montar({ listar: () => of(bandeja(null)) }, { origin: 'plan_proveedor', supplierId: PROV, fecha: '2027-03-10' });
    expect(el.textContent).toContain('Este proveedor no tiene plan 2027 en la Suite');
    expect(el.querySelector('a')).toBeNull();
  });

  it('el renglón que tenía y ya no está en la lista se dice; el del mes distinto avisa sin frenar', () => {
    const svc = { listar: () => of(bandeja('comprometido')), obtener: () => of(DETALLE) };
    const a = montar(svc, { origin: 'plan_proveedor', supplierId: PROV, fecha: '2027-04-10', lineId: 'r-abr' });
    expect(a.el.textContent).toContain('El renglón que tenía ya no está en ese plan: elige otro.');
    TestBed.resetTestingModule();
    const b = montar(svc, { origin: 'plan_proveedor', supplierId: PROV, fecha: '2027-04-10', lineId: 'r-mar' });
    expect(b.el.textContent).toContain('El renglón es de marzo y el acuerdo empieza en abril: cuenta completo en ese renglón.');
    expect(b.el.textContent).not.toContain('ya no está en ese plan');
  });

  it('si la lectura falla, lo dice con el motivo y «Reintentar» vuelve a pedir (sin la caché)', () => {
    const listar = vi.fn()
      .mockReturnValueOnce(throwError(() => ({ status: 403 })))
      .mockReturnValueOnce(of(bandeja('borrador')));
    const { el, fix, estados } = montar({ listar }, { origin: 'plan_proveedor', supplierId: PROV, fecha: '2027-03-10' });
    expect(estados.at(-1)?.tipo).toBe('error');
    expect(el.textContent).toContain('Tu usuario no tiene permiso para leer el plan 2027 del proveedor');
    const boton = [...el.querySelectorAll('button')].find((b) => b.textContent?.includes('Reintentar'));
    boton?.click();
    fix.detectChanges();
    expect(listar).toHaveBeenCalledTimes(2);
    expect(estados.at(-1)?.tipo).toBe('sin_comprometer');
  });

  it('una respuesta vieja que llega tarde no pisa a la nueva', () => {
    const lenta = new Subject<BandejaDePlanes>();
    const listar = vi.fn().mockReturnValueOnce(lenta).mockReturnValueOnce(of(bandeja(null)));
    const { fix, estados } = montar({ listar }, { origin: 'plan_proveedor', supplierId: PROV, fecha: '2027-03-10' });
    fix.componentRef.setInput('fecha', '2026-03-10');
    fix.detectChanges();
    expect(estados.at(-1)).toEqual({ tipo: 'sin_plan', anio: 2026 });
    lenta.next(bandeja('borrador'));
    expect(estados.at(-1)).toEqual({ tipo: 'sin_plan', anio: 2026 });
  });

  it('otro día del mismo año no vuelve a pedir la bandeja', () => {
    const listar = vi.fn(() => of(bandeja('borrador')));
    const { fix } = montar({ listar }, { origin: 'plan_proveedor', supplierId: PROV, fecha: '2027-03-10' });
    fix.componentRef.setInput('fecha', '2027-05-02');
    fix.detectChanges();
    expect(listar).toHaveBeenCalledTimes(1);
  });
});
