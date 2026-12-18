import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { of, throwError } from 'rxjs';
import { vi } from 'vitest';
import type { HrDiaAsistencia } from '@megadulces/contracts';
import { PermissionsService } from '../../../core/services/permissions.service';
import { AuthService } from '../../../core/services/auth.service';
import { Permission } from '../../../core/constants/permissions';
import { SITIOS, asistencia, authCon, dia, permisos, persona } from '../../../../testing/rh.fixture';
import { contextoDelDia, formDelDia, sugerenciasDelDia } from '../incidencia-captura';
import { RhService } from '../rh.service';
import { RhAsistenciaComponent } from '../pages/rh-asistencia.component';
import { ActivatedRoute, convertToParamMap } from '@angular/router';

/**
 * `[RH.30.6]` `[RH.30.7]` Salir antes con horas extra a favor: se propone usarlas, con las horas puestas y el saldo a la vista,
 * y la lista dice cuáles siguen sin capturar. Lo que se defiende: nada se descuenta solo ni se elige por RH.
 */
const HOY = '2026-10-07';
const temprano = (o: Partial<HrDiaAsistencia> = {}) => dia({ fecha: '2026-10-05', salida: '15:00', salidaAntesMin: 180, faltoPorSalirMin: 180, salidaEsperada: '18:00', ...o });

describe('[RH.30.6] captura del día que salió antes', () => {
  beforeEach(() => { vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date(`${HOY}T18:00:00Z`)); });
  afterEach(() => vi.useRealTimers());

  it('⭐ con saldo: «Uso de horas extra» primero, con lo que le faltó, y el tipo sin elegir', () => {
    expect(sugerenciasDelDia(temprano(), '2026-10-05', HOY, 600)[0]).toBe('horas_extra');
    expect(formDelDia('15', '2026-10-05', temprano(), 600)).toMatchObject({ horas: '03:00', incident_type: '' });
    expect(contextoDelDia(temprano(), '2026-10-05', HOY, { min: 600, al: HOY })).toBe('Checó de 08:00 a 15:00. Le faltaron 03:00 por salir antes. Horas extra a favor al mié 7 oct: 10:00.');
  });
  it('si no le alcanza, propone sólo lo que tiene', () => {
    expect(formDelDia('15', '2026-10-05', temprano(), 60).horas).toBe('01:00');
  });
  it('⛔ NEGATIVA — sin saldo, en contra o sin leerlo no se propone; y lo no leído se dice', () => {
    for (const s of [0, -60, null]) {
      expect(sugerenciasDelDia(temprano(), '2026-10-05', HOY, s)[0]).toBe('horario_distinto');
      expect(formDelDia('15', '2026-10-05', temprano(), s).horas).toBe('');
    }
    expect(contextoDelDia(temprano(), '2026-10-05', HOY, { min: null, al: HOY })).toContain('No se pudo leer su saldo');
    expect(contextoDelDia(temprano(), '2026-10-05', HOY, { min: 0, al: HOY })).toContain('Sin horas extra a favor');
  });
  it('⛔ NEGATIVA — hoy no se propone: todavía puede volver', () => {
    const d = temprano({ fecha: HOY });
    expect(sugerenciasDelDia(d, HOY, HOY, 600)[0]).not.toBe('horas_extra');
    expect(formDelDia('15', HOY, d, 600).horas).toBe('');
  });
});

describe('[RH.30.7] salidas tempranas sin capturar', () => {
  let fix: ComponentFixture<RhAsistenciaComponent>;
  let api: Record<string, ReturnType<typeof vi.fn>>;
  const con = (codigo: string, nombreCompleto: string, d: HrDiaAsistencia) => persona({ codigo, nombreCompleto, semanas: [{ ...persona().semanas[0], dias: [d] }] });

  async function render(o: { claves?: string[]; pendientes?: unknown[]; banco?: unknown } = {}): Promise<HTMLElement> {
    const claves = o.claves ?? [Permission.HR_ATTENDANCE_VER, Permission.HR_INCIDENTS_CAPTURAR];
    api = {
      sitios: vi.fn(() => of(SITIOS)),
      asistencia: vi.fn(() => of(asistencia([
        con('1', 'Prueba Sin Saldo', temprano({ fecha: '2026-10-02' })), con('2', 'Prueba Con Saldo', temprano()),
        con('3', 'Prueba Hoy', temprano({ fecha: HOY })), con('4', 'Prueba Normal', dia({ fecha: '2026-10-05' })),
      ]))),
      bancoHorasExtra: vi.fn(() => o.banco ?? of({ personas: [{ codigo: '2', saldoMin: 600, ganadasMin: 600, usadasMin: 0 }] })),
      estadoRelojes: vi.fn(() => of([])), nombresPorConfirmar: vi.fn(() => of({ filas: [], total: 0 })),
      incidencias: vi.fn(() => of(o.pendientes ?? [])), estadoCierre: vi.fn(() => of([])), directorio: vi.fn(() => of([])),
      tiposIncidencia: vi.fn(() => of([{ tipo: 'horas_extra', etiqueta: 'Uso de horas extra', codigo: 'HE' }, { tipo: 'horario_distinto', etiqueta: 'Horario distinto', codigo: 'HD' }])),
      incidenciasDePersona: vi.fn(() => of({ vigentes: [], anuladas: [] })), capturar: vi.fn(() => of({ status: 'capturada' })),
      posiblesBajas: vi.fn(() => of({ site_code: '', dias: 31, filas: [], explicadas: [] })),
    };
    const mapa = convertToParamMap({ ver: 'salidas' });
    await TestBed.configureTestingModule({
      imports: [RhAsistenciaComponent],
      providers: [
        provideRouter([]), { provide: ActivatedRoute, useValue: { queryParamMap: of(mapa), snapshot: { queryParamMap: mapa } } }, { provide: RhService, useValue: api },
        { provide: PermissionsService, useValue: permisos(...claves) }, { provide: AuthService, useValue: authCon(...claves) },
      ],
    }).compileComponents();
    fix = TestBed.createComponent(RhAsistenciaComponent);
    fix.detectChanges(); await fix.whenStable(); fix.detectChanges();
    return fix.nativeElement as HTMLElement;
  }
  const nombres = (el: HTMLElement) => [...el.querySelectorAll('.rt-nom')].map((x) => x.textContent?.trim());
  beforeEach(() => { vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date(`${HOY}T18:00:00Z`)); });
  afterEach(() => { vi.useRealTimers(); TestBed.resetTestingModule(); });

  it('⭐ primero quien tiene horas para cubrirla; sin hoy y sin quien salió a su hora', async () => {
    const el = await render();
    expect(nombres(el)).toEqual(['Prueba Con Saldo', 'Prueba Sin Saldo']);
    expect(el.querySelector('tbody tr')?.textContent).toContain('+10h 00m');
  });
  it('⛔ NEGATIVA — la que ya está capturada y espera calificación no sale', async () => {
    const el = await render({ pendientes: [{ person_code: '2', incident_type: 'horas_extra', date_from: '2026-10-05', date_to: '2026-10-05', note: null }] });
    expect(nombres(el)).toEqual(['Prueba Sin Saldo']);
  });
  it('⛔ NEGATIVA — si el saldo no se pudo leer se dice «sin leer», no cero', async () => {
    const el = await render({ banco: throwError(() => new Error('x')) });
    expect(el.querySelector('tbody tr')?.textContent).toContain('sin leer');
  });
  it('sin permiso de capturar se ve la lista, sin el botón', async () => {
    const el = await render({ claves: [Permission.HR_ATTENDANCE_VER] });
    expect(nombres(el).length).toBe(2);
    expect(el.querySelector('.rt-acc button')).toBeNull();
  });
  it('⭐ «Capturar» abre el globo del día con las horas puestas y NADA elegido; al elegir, lee el saldo de hoy; guardar manda 180 min', async () => {
    const el = await render();
    el.querySelector<HTMLButtonElement>('.rt-acc button')!.click();
    fix.detectChanges(); await fix.whenStable(); fix.detectChanges();
    expect(fix.componentInstance.capturaForm()).toMatchObject({ person_code: '2', date_from: '2026-10-05', horas: '03:00', incident_type: '' });
    expect(api['capturar']).not.toHaveBeenCalled();
    const boton = [...document.querySelectorAll<HTMLButtonElement>('.ci-boton')][0];
    expect(boton.textContent).toContain('Uso de horas extra');
    boton.click();
    fix.detectChanges(); await fix.whenStable(); fix.detectChanges();
    expect(api['bancoHorasExtra']).toHaveBeenLastCalledWith('PH', '2');
    expect(document.querySelector('.ci-saldo')?.textContent).toContain('Saldo: +10h 00m');
    fix.componentInstance.capturaForm.update((f) => ({ ...f!, reason: 'asunto personal', authorized_by_name: 'Jefe Prueba' }));
    fix.detectChanges();
    document.querySelector<HTMLFormElement>('form.ci-form')!.dispatchEvent(new Event('submit'));
    expect(api['capturar']).toHaveBeenCalledWith(expect.objectContaining({ person_code: '2', incident_type: 'horas_extra', minutes: 180, date_from: '2026-10-05' }));
  });
});
