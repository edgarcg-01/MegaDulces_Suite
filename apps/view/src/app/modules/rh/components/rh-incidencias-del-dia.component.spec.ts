import { ComponentFixture, TestBed } from '@angular/core/testing';
import { of, throwError } from 'rxjs';
import { vi } from 'vitest';
import type { HrIncidenciaDelDia } from '@megadulces/contracts';
import { RhService } from '../rh.service';
import { RhIncidenciasDelDiaComponent } from './rh-incidencias-del-dia.component';

/**
 * `[RH.29.4]` Quitar una incidencia desde la celda de /rh/asistencia. Lo que se defiende: sin justificante no se manda
 * nada; lo que se manda es ANULAR (no borrar) con el justificante; quien sólo captura no ve «Quitar»; y las quitadas
 * del día se ven con quién y por qué.
 */
const VAC: HrIncidenciaDelDia = { id: 'inc-1', tipo: 'vacaciones', codigo: 'VAC', etiqueta: 'Vacaciones', nota: '' };
const TIPOS = [{ tipo: 'vacaciones', etiqueta: 'Vacaciones', codigo: 'VAC', excusaFalta: true }, { tipo: 'otros', etiqueta: 'Otros', codigo: 'OTR', excusaFalta: true }];
const QUITADA = { id: 'inc-0', incident_type: 'otros', status: 'anulada', voided_by_name: 'RH Uno', voided_at: '2026-12-10T17:00:00.000Z', void_reason: 'se capturó en otro día' };

describe('[RH.29.4] RhIncidenciasDelDiaComponent', () => {
  let fix: ComponentFixture<RhIncidenciasDelDiaComponent>;
  let api: Record<string, ReturnType<typeof vi.fn>>;
  const el = () => fix.nativeElement as HTMLElement;
  const boton = (label: string) => Array.from(el().querySelectorAll('button')).find((b) => b.textContent?.trim() === label) as HTMLButtonElement | undefined;

  async function render(o: { puedeQuitar: boolean; incidencias?: HrIncidenciaDelDia[]; quitadas?: unknown[] }) {
    api = {
      incidencias: vi.fn(() => of(o.quitadas ?? [])),
      paso: vi.fn(() => of({ id: 'inc-1', status: 'anulada' })),
    };
    await TestBed.configureTestingModule({ imports: [RhIncidenciasDelDiaComponent], providers: [{ provide: RhService, useValue: api }] }).compileComponents();
    fix = TestBed.createComponent(RhIncidenciasDelDiaComponent);
    fix.componentRef.setInput('incidencias', o.incidencias ?? [VAC]);
    fix.componentRef.setInput('site', 'zamora-catedral');
    fix.componentRef.setInput('codigo', '118');
    fix.componentRef.setInput('fecha', '2026-12-08');
    fix.componentRef.setInput('tipos', TIPOS);
    fix.componentRef.setInput('puedeQuitar', o.puedeQuitar);
    fix.detectChanges();
    await fix.whenStable();
    fix.detectChanges();
  }
  afterEach(() => TestBed.resetTestingModule());

  it('⭐ «Quitar» pide justificante y ANULA con él; avisa a la página', async () => {
    await render({ puedeQuitar: true });
    const c = fix.componentInstance;
    const emitida = vi.fn();
    c.quitada.subscribe(emitida);
    boton('Quitar')!.click();
    fix.detectChanges();
    c.motivo.set('  ya no aplica, regresó a trabajar  ');
    boton('Quitar incidencia')!.click();
    expect(api['paso']).toHaveBeenCalledWith('inc-1', 'anular', 'ya no aplica, regresó a trabajar');
    expect(emitida).toHaveBeenCalledTimes(1);
    expect(c.quitando()).toBeNull();
  });

  it('⛔ NEGATIVA — sin justificante no se manda nada y se dice por qué', async () => {
    await render({ puedeQuitar: true });
    const c = fix.componentInstance;
    c.empezar('inc-1');
    c.motivo.set('   ');
    c.quitar(VAC);
    expect(api['paso']).not.toHaveBeenCalled();
    expect(c.aviso()).toBe('Escribe por qué se quita: queda en el historial.');
  });

  it('si el servidor la rechaza, se dice y el justificante se conserva', async () => {
    await render({ puedeQuitar: true });
    const c = fix.componentInstance;
    api['paso'].mockReturnValueOnce(throwError(() => ({ status: 409, error: { message: 'No se puede anular: la incidencia está cerrada.' } })));
    const emitida = vi.fn();
    c.quitada.subscribe(emitida);
    c.empezar('inc-1');
    c.motivo.set('ya no aplica');
    c.quitar(VAC);
    expect(c.aviso()).toBeTruthy();
    expect(c.motivo()).toBe('ya no aplica');
    expect(emitida).not.toHaveBeenCalled();
    expect(c.ocupado()).toBe(false);
  });

  it('⭐ las quitadas del día se ven con su tipo, quién y por qué (sólo las anuladas)', async () => {
    await render({ puedeQuitar: true, quitadas: [QUITADA, { id: 'x', incident_type: 'otros', status: 'calificada' }] });
    expect(api['incidencias']).toHaveBeenCalledWith({ site_code: 'zamora-catedral', date_from: '2026-12-08', date_to: '2026-12-08', statuses: 'anulada', person_code: '118' });
    expect(fix.componentInstance.quitadas().map((q) => q.id)).toEqual(['inc-0']);
    expect(el().textContent).toContain('Quitadas');
    expect(el().textContent).toContain('Otros · la quitó RH Uno');
    expect(el().textContent).toContain('se capturó en otro día');
  });

  it('⛔ NEGATIVA — quien sólo captura ve lo que tiene el día, pero sin «Quitar» y sin pedir las quitadas', async () => {
    await render({ puedeQuitar: false });
    expect(el().textContent).toContain('Vacaciones');
    expect(boton('Quitar')).toBeUndefined();
    expect(api['incidencias']).not.toHaveBeenCalled();
  });

  it('⛔ NEGATIVA — un día sin incidencias ni quitadas no pinta nada', async () => {
    await render({ puedeQuitar: true, incidencias: [] });
    expect(el().querySelector('.id-caja')).toBeNull();
  });
});
