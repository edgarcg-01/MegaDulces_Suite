import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { of, Subject, throwError, type Observable } from 'rxjs';
import type { AcuerdoVista, PlanDeTrabajo, PlanesDeTrabajo } from '@megadulces/contracts';
import { PlanDeTrabajoComponent } from './plan-de-trabajo.component';
import { AcuerdosProveedoresService } from '../acuerdos-proveedores.service';
import { PermissionsService } from '../../../core/services/permissions.service';
import { Permission } from '../../../core/constants/permissions';

/**
 * `[PQ.3.11]` Plan de trabajo · C3 — la vista montada: la respuesta primero, lo que falta arriba (el orden de la API),
 * «Agendar plan de trabajo» sólo con la llave de agendar, sólo a quien le falta y sólo para un año que Citas ofrece, y el
 * plan de un proveedor con sus reuniones, su avance por área y sus acuerdos. (Los tipos de la plantilla los compila el
 * build de la vista, no este TestBed.)
 */
const CERO = { total: 0, cumplidos: 0, cancelados: 0, abiertos: 0, vencidos: 0 };
const acuerdo = (o: Partial<AcuerdoVista> = {}): AcuerdoVista => ({
  id: 'a1', meeting_id: 'm1', supplier_code: 'PRV02', supplier_name: 'Botanas de Prueba', meeting_date: '2026-11-27', area: 'compras',
  description: 'Mandar la lista de precios 2027', supplier_contact: null, assigned_to: { user_id: 'U1', nombre: 'Ana Compras' },
  due_date: '2026-11-29', status: 'pending', situacion: 'vencido', acciones: ['cumplir'], closed_by: null, closed_at: null, closing_note: null,
  assigned_by: 'Ana Compras', assigned_at: '2026-11-27T18:00:00Z', mktn001: null, ...o,
});
const plan = (o: Partial<PlanDeTrabajo> = {}): PlanDeTrabajo => ({
  supplier_code: 'PRV01', supplier_name: 'Dulcería de Prueba', compra_pct: 30, debe_plan: true, situacion: 'sin_plan',
  reuniones: [], avance: CERO, por_area: [], acuerdos: [], ...o,
});
const datos = (anio = 2026, o: Partial<PlanesDeTrabajo> = {}): PlanesDeTrabajo => ({
  hoy: '2026-11-30', anio, anios: [2025, 2026, 2027],
  peso: { measured: true, note: null, umbral_pct: 80 },
  conteos: { deben: 2, faltan: 1, con_plan: 2, con_vencidos: 1 },
  planes: [
    plan(),
    plan({ supplier_code: 'PRV02', supplier_name: 'Botanas de Prueba', compra_pct: 20, situacion: 'hecho',
      reuniones: [{ id: 'm1', starts_at: '2026-11-27T17:00:00Z', situacion: 'realizada' }],
      avance: { total: 2, cumplidos: 1, cancelados: 0, abiertos: 1, vencidos: 1 },
      por_area: [{ area: 'compras', total: 1, cumplidos: 0, cancelados: 0, abiertos: 1, vencidos: 1 }, { area: 'marketing', total: 1, cumplidos: 1, cancelados: 0, abiertos: 0, vencidos: 0 }],
      acuerdos: [acuerdo(), acuerdo({ id: 'a2', area: 'marketing', description: 'Exhibición de diciembre', status: 'done', situacion: 'cumplido', acciones: [] })] }),
    plan({ supplier_code: 'PRV03', supplier_name: 'Chicles de Prueba', compra_pct: 0.4, debe_plan: false, situacion: 'agendado',
      reuniones: [{ id: 'm3', starts_at: '2026-12-10T17:00:00Z', situacion: 'agendada' }] }),
  ],
  mercadotecnia: { measured: false, note: 'Los acuerdos de Mercadotecnia todavía no se ligan con su acuerdo MKTN001 (segundo tramo, DC46).' },
  ...o,
});

function montar(o: { llaves?: string[]; planes?: (anio?: number) => Observable<PlanesDeTrabajo>; anio?: number | null } = {}) {
  const api = { planes: vi.fn((anio?: number) => (o.planes ? o.planes(anio) : of(datos(anio ?? 2026)))) };
  const llaves = o.llaves ?? [Permission.COMPRAS_CITAS_AGENDAR];
  const perms = { has$: (p: string) => signal(llaves.includes(p)), has: (p: string) => llaves.includes(p), isAdmin: () => false };
  TestBed.configureTestingModule({
    imports: [PlanDeTrabajoComponent],
    providers: [provideRouter([]), { provide: AcuerdosProveedoresService, useValue: api }, { provide: PermissionsService, useValue: perms }],
  });
  const f = TestBed.createComponent(PlanDeTrabajoComponent);
  if (o.anio !== undefined) f.componentRef.setInput('anioInicial', o.anio);
  f.detectChanges();
  return { f, c: f.componentInstance, el: f.nativeElement as HTMLElement, api };
}

const texto = (el: Element | null) => (el?.textContent ?? '').replace(/\s+/g, ' ');
const filas = (el: HTMLElement) => [...el.querySelectorAll('.pt-table tbody tr')].map((f) => texto(f.querySelector('.pt-link')).trim());
const enlaces = (el: Element, etiqueta: string) => [...el.querySelectorAll('a')].filter((a) => texto(a).trim() === etiqueta);

describe('[PQ.3.11] Plan de trabajo · la vista', () => {
  it('abre con la respuesta y la lista en el orden de la API (lo que falta arriba); sin año pide el en curso', () => {
    const { el, api } = montar();
    expect(api.planes).toHaveBeenCalledWith(undefined);
    expect(texto(el.querySelector('.pt-respuesta')).trim()).toBe('Falta 1 de 2 planes de trabajo 2026 del 80 % de la compra. 1 plan tiene acuerdos vencidos.');
    expect(filas(el)).toEqual(['Dulcería de Prueba', 'Botanas de Prueba', 'Chicles de Prueba']);
    const t = texto(el.querySelector('.pt-table'));
    expect(t).toContain('1 de 2 cumplidos');
    expect(t).toContain('1 vencido');
    expect(t).toContain('Fuera del 80 %');
  });

  it('con error no dibuja la respuesta ni un cero', () => {
    const { el } = montar({ planes: () => throwError(() => ({ status: 500 })) });
    expect(el.querySelector('.pt-respuesta')).toBeNull();
    expect(el.querySelector('app-metric-strip')).toBeNull();
  });

  it('«Agendar plan de trabajo» sólo a quien le falta, sólo con la llave de agendar, y lleva a Citas con tipo y año', () => {
    const con = montar();
    const a = enlaces(con.el, 'Agendar plan de trabajo');
    expect(a).toHaveLength(1);
    const href = a[0].getAttribute('href') ?? '';
    expect(href).toContain('/compras/citas');
    expect(href).toContain('agendar=PRV01');
    expect(href).toContain('tipo=work_plan');
    expect(href).toContain('anio=2026');
    TestBed.resetTestingModule();
    const sin = montar({ llaves: [Permission.COMPRAS_CITAS_VER] });
    expect(enlaces(sin.el, 'Agendar plan de trabajo')).toHaveLength(0);
  });

  it('un año que Citas no deja agendar (2025) no ofrece «Agendar»: se ve, pero no se agenda en el pasado', () => {
    const { el, api } = montar({ anio: 2025 });
    expect(api.planes).toHaveBeenCalledWith(2025);
    expect(enlaces(el, 'Agendar plan de trabajo')).toHaveLength(0);
  });

  it('las cifras filtran; cambiar de año pide ese año y una respuesta vieja no se pinta', () => {
    const pendientes = new Map<number, Subject<PlanesDeTrabajo>>();
    const m = montar({ planes: (anio) => {
      if (!anio) return of(datos(2026));
      const s = new Subject<PlanesDeTrabajo>(); pendientes.set(anio, s); return s;
    } });
    m.c.filtrar('con_vencidos');
    m.f.detectChanges();
    expect(filas(m.el)).toEqual(['Botanas de Prueba']);
    m.c.cambiarAnio('2027');
    m.c.cambiarAnio('2025');
    expect(m.c.filtro()).toBeNull();
    pendientes.get(2027)!.next(datos(2027));
    expect(m.c.datos()).toBeNull();
    pendientes.get(2025)!.next(datos(2025));
    expect(m.c.datos()?.anio).toBe(2025);
  });

  it('el plan de un proveedor: sus reuniones (a Citas), el avance por área, sus acuerdos y lo de MKT declarado', () => {
    const { f, c, el } = montar();
    const seVe = vi.fn();
    c.verAcuerdos.subscribe(seVe);
    c.abrir(c.datos()!.planes[1]);
    f.detectChanges();
    const peek = texto(document.body);
    expect(peek).toContain('Reuniones del plan 2026');
    expect(enlaces(document.body, 'vie 27 nov')[0]?.getAttribute('href') ?? '').toContain('reunion=m1');
    expect(peek).toContain('Avance por área');
    const areas = [...document.body.querySelectorAll('table[aria-label^="Avance de los acuerdos"] tbody tr')].map((r) => [...r.querySelectorAll('td')].map((td) => texto(td).trim()).join(' '));
    expect(areas).toEqual(['Compras 0 1 1 0', 'Mercadotecnia 1 0 0 0']);
    expect(peek).toContain('Mandar la lista de precios 2027');
    expect(peek).toContain('Ana Compras');
    expect(peek).toContain('MKTN001');
    const ver = [...document.body.querySelectorAll('button')].find((b) => texto(b).includes('Ver sus acuerdos en la lista'))!;
    ver.click();
    expect(seVe).toHaveBeenCalledWith('PRV02');
  });
});
