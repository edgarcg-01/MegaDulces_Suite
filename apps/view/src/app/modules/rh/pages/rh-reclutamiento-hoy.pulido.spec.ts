import { ComponentFixture, TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { provideRouter } from '@angular/router';
import { of } from 'rxjs';
import { vi } from 'vitest';
import type { HrHoyCandidatoDto, HrHoyDto } from '@megadulces/contracts';
import { PermissionsService } from '../../../core/services/permissions.service';
import { AuthService } from '../../../core/services/auth.service';
import { Permission } from '../../../core/constants/permissions';
import { authCon, permisos } from '../../../../testing/rh.fixture';
import { FreshnessPillComponent } from '../../../shared/components/freshness-pill/freshness-pill.component';
import { ReclutamientoService } from '../reclutamiento.service';
import { RhReclutamientoHoyComponent } from './rh-reclutamiento-hoy.component';

/** `[RH.17.1]` R1.a · el pulido de «Hoy», un caso por cambio (A1, A2, A7, A8), cada uno con su control. */
const cand = (id: string): HrHoyCandidatoDto => ({
  id, full_name: `Prueba ${id}`, phone: '3511234567', position_interest: 'Cajera', city_branch: 'Zamora', stage: 'filtro_inicial',
  created_at: '2026-12-04T15:00:00Z', last_activity_at: null, origin: 'web', availability: null, commute_time: null, desired_salary: null,
  rehire_note: null, intentos_sin_respuesta: 0, documentos_faltantes: [], faltan_para_avanzar: [], ultimos: [],
});
const GENERADO = '2026-12-04T15:00:00Z';

async function montar(hoy: HrHoyDto, claves: string[]): Promise<ComponentFixture<RhReclutamientoHoyComponent>> {
  TestBed.resetTestingModule();
  const api = { hoy: vi.fn(() => of(hoy)), casilleros: vi.fn(() => of([])), evento: vi.fn(() => of({})), moverEtapa: vi.fn(() => of({})) };
  await TestBed.configureTestingModule({
    imports: [RhReclutamientoHoyComponent],
    providers: [provideRouter([]), { provide: ReclutamientoService, useValue: api },
      { provide: PermissionsService, useValue: permisos(...claves) }, { provide: AuthService, useValue: authCon(...claves) }],
  }).compileComponents();
  const fix = TestBed.createComponent(RhReclutamientoHoyComponent);
  fix.detectChanges();
  await fix.whenStable();
  fix.detectChanges();
  return fix;
}
const texto = (f: ComponentFixture<unknown>) => ((f.nativeElement as HTMLElement).textContent ?? '').replace(/\s+/g, ' ');
const hay = (f: ComponentFixture<unknown>, t: string) => [...(f.nativeElement as HTMLElement).querySelectorAll('button')]
  .some((b) => b.textContent?.replace(/\s+/g, ' ').trim().startsWith(t));
const AMBOS = [Permission.HR_RECRUITMENT_VER, Permission.HR_RECRUITMENT_GESTIONAR];

describe('[RH.17.1] R1.a · pulido de Hoy', () => {
  afterEach(() => TestBed.resetTestingModule());
  const conCuota: HrHoyDto = { generado_en: GENERADO, cuota: 2, apartados: 0, dias_apartado: 30,
    pendientes: [{ id: 'nuevos', total: 9, candidatos: [cand('a'), cand('b')] }] };

  it('A1 · el rótulo de la cuota dice lo que pasa: los siguientes salen al actualizar, no «mañana»', async () => {
    const f = await montar(conCuota, AMBOS);
    expect(texto(f)).toContain('2 para hoy de 9. Al terminar, «Actualizar» trae a los que siguen.');
    expect(texto(f)).not.toContain('Mañana salen');
  });

  it('A2 · con sólo VER, la tarjeta no pinta botones de respuesta; deja el aviso y «Ver ficha completa»', async () => {
    const f = await montar(conCuota, [Permission.HR_RECRUITMENT_VER]);
    f.componentInstance.empezar('nuevos');
    f.detectChanges();
    expect(hay(f, 'Le interesa')).toBe(false);
    expect(hay(f, 'No contestó')).toBe(false);
    expect(texto(f)).toContain('para registrar necesitas el permiso de gestionar reclutamiento');
    expect(hay(f, 'Ver ficha completa')).toBe(true);
    expect((f.nativeElement as HTMLElement).querySelector('.hy-teclas')?.hasAttribute('hidden')).toBe(true);
  });

  it('A2 · control: con GESTIONAR los botones sí están y los atajos se ven', async () => {
    const f = await montar(conCuota, AMBOS);
    f.componentInstance.empezar('nuevos');
    f.detectChanges();
    expect(hay(f, 'Le interesa')).toBe(true);
    expect((f.nativeElement as HTMLElement).querySelector('.hy-teclas')?.hasAttribute('hidden')).toBe(false);
  });

  it('A7 · la lista vacía nombra los cuatro pendientes y tiene un solo enlace a Candidatos', async () => {
    const f = await montar({ generado_en: GENERADO, cuota: 20, apartados: 0, dias_apartado: 30,
      pendientes: [{ id: 'nuevos', total: 0, candidatos: [] }] }, AMBOS);
    expect(texto(f)).toContain('No tienes pendientes hoy');
    expect(texto(f)).toContain('Nadie por llamar, por dar seguimiento, con expediente por revisar ni con evaluación por pedir.');
    // Sólo el cuerpo (el aviso de vacío y el pie); la pestaña «Candidatos» del marco no cuenta.
    const ligas = [...(f.nativeElement as HTMLElement).querySelectorAll('.hy-fin a, .hy-pie a')].filter((a) => a.textContent?.trim() === 'Candidatos');
    expect(ligas.length).toBe(1);
  });

  it('A8 · «Leído» mide el DATO con la hora del servidor (generado_en), no la del navegador', async () => {
    const f = await montar(conCuota, AMBOS);
    const pill = f.debugElement.query(By.directive(FreshnessPillComponent)).componentInstance as FreshnessPillComponent;
    expect(pill.measures()).toBe('data');
    expect(pill.since()).toBe(GENERADO);
  });
});
