import { ComponentFixture, TestBed } from '@angular/core/testing';
import { of } from 'rxjs';
import { vi } from 'vitest';
import type { HrIncidenciaDelDia } from '@megadulces/contracts';
import { RhService } from '../rh.service';
import { RhIncidenciasDelDiaComponent } from './rh-incidencias-del-dia.component';

/**
 * `[RH.29.6]` Quitar una incidencia de una semana CERRADA para prenómina (opción A, elegida por David): se reabre la
 * semana con el mismo justificante y se anula, en un solo paso del servidor. Lo que se defiende: con la semana cerrada
 * se avisa que hay que volver a cerrarla y firmarla; se llama al endpoint que reabre (no al paso normal, que da 409);
 * quien no puede reabrir semanas no ve el botón; y la página se entera de qué semanas se reabrieron.
 */
const VAC: HrIncidenciaDelDia = { id: 'inc-1', tipo: 'vacaciones', codigo: 'VAC', etiqueta: 'Vacaciones', nota: '' };
const TIPOS = [{ tipo: 'vacaciones', etiqueta: 'Vacaciones', codigo: 'VAC', excusaFalta: true }];

describe('[RH.29.6] RhIncidenciasDelDiaComponent en semana cerrada', () => {
  let fix: ComponentFixture<RhIncidenciasDelDiaComponent>;
  let api: Record<string, ReturnType<typeof vi.fn>>;
  const el = () => fix.nativeElement as HTMLElement;
  const boton = (label: string) => Array.from(el().querySelectorAll('button')).find((b) => b.textContent?.trim() === label) as HTMLButtonElement | undefined;

  async function render(o: { semanaCerrada: boolean; puedeReabrir: boolean; puedeQuitar?: boolean }) {
    api = {
      incidencias: vi.fn(() => of([])),
      paso: vi.fn(() => of({ id: 'inc-1', status: 'anulada' })),
      quitarIncidenciaReabriendo: vi.fn(() => of({ incidencia: { id: 'inc-1', status: 'anulada' }, reabiertas: [{ desde: '2026-12-04', hasta: '2026-12-10' }] })),
    };
    await TestBed.configureTestingModule({ imports: [RhIncidenciasDelDiaComponent], providers: [{ provide: RhService, useValue: api }] }).compileComponents();
    fix = TestBed.createComponent(RhIncidenciasDelDiaComponent);
    fix.componentRef.setInput('incidencias', [VAC]);
    fix.componentRef.setInput('site', 'zamora-catedral');
    fix.componentRef.setInput('codigo', '118');
    fix.componentRef.setInput('fecha', '2026-12-08');
    fix.componentRef.setInput('tipos', TIPOS);
    fix.componentRef.setInput('puedeQuitar', o.puedeQuitar ?? true);
    fix.componentRef.setInput('semanaCerrada', o.semanaCerrada);
    fix.componentRef.setInput('puedeReabrir', o.puedeReabrir);
    fix.detectChanges();
    await fix.whenStable();
    fix.detectChanges();
  }
  afterEach(() => TestBed.resetTestingModule());

  it('⭐ semana cerrada: avisa que se reabre, REABRE y anula con el justificante, y dice qué semanas', async () => {
    await render({ semanaCerrada: true, puedeReabrir: true });
    const c = fix.componentInstance;
    const quitada = vi.fn();
    const reabrio = vi.fn();
    c.quitada.subscribe(quitada);
    c.reabrioSemanas.subscribe(reabrio);
    boton('Quitar')!.click();
    fix.detectChanges();
    expect(el().textContent).toContain('hay que volver a cerrarla y firmarla');
    c.motivo.set('  sí vino a trabajar  ');
    boton('Reabrir y quitar')!.click();
    expect(api['quitarIncidenciaReabriendo']).toHaveBeenCalledWith('inc-1', 'sí vino a trabajar');
    expect(api['paso']).not.toHaveBeenCalled();
    expect(reabrio).toHaveBeenCalledWith([{ desde: '2026-12-04', hasta: '2026-12-10' }]);
    expect(quitada).toHaveBeenCalledTimes(1);
  });

  it('⛔ NEGATIVA — semana cerrada sin permiso de reabrir: no hay botón y se dice quién puede', async () => {
    await render({ semanaCerrada: true, puedeReabrir: false });
    expect(boton('Quitar')).toBeUndefined();
    expect(el().textContent).toContain('la reabre quien cierra semanas');
  });

  it('⛔ NEGATIVA — semana cerrada sin justificante: no se reabre nada', async () => {
    await render({ semanaCerrada: true, puedeReabrir: true });
    const c = fix.componentInstance;
    c.empezar('inc-1');
    c.motivo.set('  ');
    c.quitar(VAC);
    expect(api['quitarIncidenciaReabriendo']).not.toHaveBeenCalled();
    expect(c.aviso()).toBe('Escribe por qué se quita: queda en el historial.');
  });

  it('semana abierta: sigue el paso normal y no reabre nada', async () => {
    await render({ semanaCerrada: false, puedeReabrir: true });
    const c = fix.componentInstance;
    c.empezar('inc-1');
    c.motivo.set('ya no aplica');
    c.quitar(VAC);
    expect(api['paso']).toHaveBeenCalledWith('inc-1', 'anular', 'ya no aplica');
    expect(api['quitarIncidenciaReabriendo']).not.toHaveBeenCalled();
  });
});
