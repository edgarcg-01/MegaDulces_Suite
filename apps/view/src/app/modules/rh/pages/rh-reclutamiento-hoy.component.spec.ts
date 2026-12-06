import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { of } from 'rxjs';
import { vi } from 'vitest';
import type { HrHoyCandidatoDto, HrHoyDto } from '@megadulces/contracts';
import { PermissionsService } from '../../../core/services/permissions.service';
import { AuthService } from '../../../core/services/auth.service';
import { Permission } from '../../../core/constants/permissions';
import { authCon, permisos } from '../../../../testing/rh.fixture';
import { ReclutamientoService } from '../reclutamiento.service';
import { RhReclutamientoHoyComponent } from './rh-reclutamiento-hoy.component';

/**
 * `[RH.27.1]` (RH, 2026-12-04: «No dejar filtrar sin CV») La tarjeta «uno por uno» de Hoy. Lo que se defiende: lo que le
 * falta se ve ANTES de contestar; una respuesta que lo pasaría de etapa sin lo mínimo PREGUNTA y no guarda nada hasta que
 * RH decide; «Sólo anotar» guarda el contacto sin moverlo; «Pasarlo de todos modos» manda `confirm`; quien cumple no
 * ve la pregunta.
 */
const cand = (id: string, faltan: string[]): HrHoyCandidatoDto => ({
  id, full_name: `Prueba ${id}`, phone: '3511234567', position_interest: 'Cajera', city_branch: 'Zamora', stage: 'filtro_inicial',
  created_at: '2026-12-04T15:00:00Z', last_activity_at: null, origin: 'web', availability: null, commute_time: null, desired_salary: null,
  rehire_note: null, intentos_sin_respuesta: 0, documentos_faltantes: [], faltan_para_avanzar: faltan, ultimos: [],
});
const SIN_CV = ['No tiene CV en el expediente.'];

describe('[RH.27.1] Hoy: avanzar sin lo mínimo', () => {
  let fix: ComponentFixture<RhReclutamientoHoyComponent>;
  let api: Record<string, ReturnType<typeof vi.fn>>;
  const texto = () => (fix.nativeElement as HTMLElement).textContent ?? '';
  const boton = (t: string) => [...(fix.nativeElement as HTMLElement).querySelectorAll('button')]
    .find((b) => b.textContent?.replace(/\s+/g, ' ').trim().startsWith(t)) as HTMLButtonElement | undefined;
  /** Guarda ya lo contestado (sin esperar los 5 s del «Deshacer»). */
  const guardar = () => (fix.componentInstance as unknown as { guardarYa: () => Promise<void> }).guardarYa();

  afterEach(() => TestBed.resetTestingModule());

  beforeEach(async () => {
    const hoy: HrHoyDto = { generado_en: '2026-12-04T15:00:00Z', cuota: 15, apartados: 0, dias_apartado: 30,
      pendientes: [{ id: 'nuevos', total: 3, candidatos: [cand('a', SIN_CV), cand('b', SIN_CV), cand('c', [])] }] };
    api = {
      hoy: vi.fn(() => of(hoy)),
      casilleros: vi.fn(() => of([])),
      evento: vi.fn(() => of({})),
      moverEtapa: vi.fn(() => of({})),
    };
    const claves = [Permission.HR_RECRUITMENT_VER, Permission.HR_RECRUITMENT_GESTIONAR];
    await TestBed.configureTestingModule({
      imports: [RhReclutamientoHoyComponent],
      providers: [
        provideRouter([]),
        { provide: ReclutamientoService, useValue: api },
        { provide: PermissionsService, useValue: permisos(...claves) },
        { provide: AuthService, useValue: authCon(...claves) },
      ],
    }).compileComponents();
    fix = TestBed.createComponent(RhReclutamientoHoyComponent);
    fix.detectChanges();
    await fix.whenStable();
    fix.componentInstance.empezar('nuevos');
    fix.detectChanges();
  });

  it('⭐ lo que falta se ve antes de contestar, y «Le interesa» pregunta sin guardar nada', async () => {
    expect(texto()).toContain('Para pasar de etapa le falta: No tiene CV en el expediente.');
    boton('Le interesa')!.click();
    fix.detectChanges();
    expect(texto()).toContain('Le falta lo mínimo para pasar a Entrevista Orientación Conductual');
    await guardar();
    expect(api['evento']).not.toHaveBeenCalled();     // ⛔ nada se guarda mientras RH no decide
    expect(api['moverEtapa']).not.toHaveBeenCalled();
  });

  it('⭐ «Sólo anotar, sin moverlo» guarda el contacto y NO cambia la etapa', async () => {
    boton('Le interesa')!.click();
    fix.detectChanges();
    boton('Sólo anotar, sin moverlo')!.click();
    fix.detectChanges();
    await guardar();
    expect(api['evento']).toHaveBeenCalledWith('a', { event_type: 'contacto', channel: 'llamada', note: 'Le interesa' });
    expect(api['moverEtapa']).not.toHaveBeenCalled();
    expect(texto()).toContain('Prueba b');           // pasó a la siguiente persona
  });

  it('⭐ «Pasarlo de todos modos» manda confirm; quien cumple pasa sin pregunta y sin confirm', async () => {
    boton('Le interesa')!.click();
    fix.detectChanges();
    boton('Pasarlo de todos modos')!.click();
    fix.detectChanges();
    await guardar();
    expect(api['moverEtapa']).toHaveBeenCalledWith('a', 'entrevista_rh', true);
    // b: también sin CV → saltarla; c cumple. (Tras contestar, la tarjeta bloquea 450 ms contra el doble clic.)
    await new Promise((r) => setTimeout(r, 500));
    fix.componentInstance.saltar();
    fix.detectChanges();
    expect(texto()).toContain('Prueba c');
    expect(texto()).not.toContain('Para pasar de etapa le falta');
    boton('Le interesa')!.click();
    fix.detectChanges();
    expect(texto()).not.toContain('Le falta lo mínimo para pasar');
    await guardar();
    expect(api['moverEtapa']).toHaveBeenLastCalledWith('c', 'entrevista_rh', false);
  });
});

describe('[RH.27.1] Hoy con una API anterior a RH.27.1 (sin `faltan_para_avanzar`)', () => {
  // Visto el 2026-12-04 con el stack local: la tarjeta tronaba («Algo falló en esta pantalla») y no había con qué contestar.
  it('⭐ la tarjeta se pinta y «Le interesa» guarda como antes, sin preguntar', async () => {
    const viejo = cand('v', []) as Partial<HrHoyCandidatoDto>;
    delete viejo.faltan_para_avanzar;
    const hoy: HrHoyDto = { generado_en: '2026-12-04T15:00:00Z', cuota: 15, apartados: 0, dias_apartado: 30,
      pendientes: [{ id: 'nuevos', total: 1, candidatos: [viejo as HrHoyCandidatoDto] }] };
    const api = { hoy: vi.fn(() => of(hoy)), casilleros: vi.fn(() => of([])), evento: vi.fn(() => of({})), moverEtapa: vi.fn(() => of({})) };
    const claves = [Permission.HR_RECRUITMENT_VER, Permission.HR_RECRUITMENT_GESTIONAR];
    await TestBed.configureTestingModule({
      imports: [RhReclutamientoHoyComponent],
      providers: [provideRouter([]), { provide: ReclutamientoService, useValue: api },
        { provide: PermissionsService, useValue: permisos(...claves) }, { provide: AuthService, useValue: authCon(...claves) }],
    }).compileComponents();
    const fix = TestBed.createComponent(RhReclutamientoHoyComponent);
    fix.detectChanges(); await fix.whenStable();
    fix.componentInstance.empezar('nuevos');
    fix.detectChanges();
    const btn = [...(fix.nativeElement as HTMLElement).querySelectorAll('button')]
      .find((b) => b.textContent?.replace(/\s+/g, ' ').trim().startsWith('Le interesa')) as HTMLButtonElement | undefined;
    expect(btn).toBeTruthy();
    btn!.click();
    fix.detectChanges();
    expect((fix.nativeElement as HTMLElement).textContent).not.toContain('Le falta lo mínimo para pasar');
    await (fix.componentInstance as unknown as { guardarYa: () => Promise<void> }).guardarYa();
    expect(api.moverEtapa).toHaveBeenCalledWith('v', 'entrevista_rh', false);
    TestBed.resetTestingModule();
  });
});
