import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { of } from 'rxjs';
import { vi } from 'vitest';
import type { HrBancoHorasExtraDto, HrPersonaHorasExtraDto } from '@megadulces/contracts';
import { PermissionsService } from '../../../core/services/permissions.service';
import { AuthService } from '../../../core/services/auth.service';
import { Permission } from '../../../core/constants/permissions';
import { RhService } from '../rh.service';
import { SITIOS, asistencia, authCon, permisos } from '../../../../testing/rh.fixture';
import { RhHorasExtraComponent } from './rh-horas-extra.component';

/**
 * `[RH.29.5]` El saldo de horas extra se «moldea» con justificante y deja historial. Lo que se defiende: «Dejar el
 * saldo en» guarda un ajuste por la DIFERENCIA (no sobrescribe nada) y el motivo dice de cuánto a cuánto; sin
 * justificante no se guarda; y lo que se quitó se ve con quién y por qué — sin la API nueva, no se inventa nada.
 */
const ana = (o: Partial<HrPersonaHorasExtraDto> = {}): HrPersonaHorasExtraDto => ({
  codigo: '15', nombreCompleto: 'Prueba Uno', departamento: 'ALMACEN', segun: 'deducido', salida: '18:00',
  ganadasMin: 90, usadasMin: 60, ajustesMin: 0, saldoMin: 30, ganadas: [], usos: [], ajustes: [], ...o,
});
const banco = (personas: HrPersonaHorasExtraDto[]): HrBancoHorasExtraDto =>
  ({ sucursalId: 'PH', desde: '2026-09-24', hasta: '2026-12-10', bloqueMin: 30, sinHorarioFijo: 0, personas });
const QUITADO = {
  id: 'q1', fecha: '2026-11-02', minutos: 300, motivo: 'se capturó de más', creadoPor: 'rh uno', creadoEn: '2026-11-02T16:00:00.000Z',
  quitadoPor: 'rh dos', quitadoEn: '2026-12-10T23:05:00.000Z', motivoQuitado: 'eran 2 horas, no 5',
};

describe('[RH.29.5] RhHorasExtraComponent · el saldo con justificante e historial', () => {
  let fix: ComponentFixture<RhHorasExtraComponent>;
  let api: Record<string, ReturnType<typeof vi.fn>>;
  const cuerpo = () => document.body.textContent ?? '';

  async function render(o: { personas: HrPersonaHorasExtraDto[]; claves: string[] }) {
    api = {
      sitios: vi.fn(() => of(SITIOS)),
      bancoHorasExtra: vi.fn(() => of(banco(o.personas))),
      nombresPorConfirmar: vi.fn(() => of({ filas: [], total: 0 })),
      posiblesBajas: vi.fn(() => of({ site_code: '', dias: 31, filas: [], explicadas: [] })),
      fichaPersona: vi.fn(() => of(null)),
      catalogosFicha: vi.fn(() => of({ departamentos: [], puestos: [], sucursales: [] })),
      crearAjusteHorasExtra: vi.fn(() => of({ id: 'a1', fecha: '2026-12-10', minutos: 570, motivo: 'x', creadoPor: '', creadoEn: '' })),
      anularAjusteHorasExtra: vi.fn(() => of({ ok: true })),
      asistencia: vi.fn(() => of(asistencia([]))),
      estadoRelojes: vi.fn(() => of([])),
      estadoCierre: vi.fn(() => of([])),
      directorio: vi.fn(() => of([])),
      incidencias: vi.fn(() => of([])),
    };
    await TestBed.configureTestingModule({
      imports: [RhHorasExtraComponent],
      providers: [
        provideRouter([]),
        { provide: RhService, useValue: api },
        { provide: PermissionsService, useValue: permisos(...o.claves) },
        { provide: AuthService, useValue: authCon(...o.claves) },
      ],
    }).compileComponents();
    fix = TestBed.createComponent(RhHorasExtraComponent);
    fix.detectChanges();
    await fix.whenStable();
    fix.detectChanges();
  }
  afterEach(() => TestBed.resetTestingModule());

  it('⭐ «Dejar el saldo en 10:00» con saldo +0h 30m guarda +9h 30m, al día del saldo, y el motivo dice de cuánto a cuánto', async () => {
    await render({ personas: [ana()], claves: [Permission.HR_ATTENDANCE_GESTIONAR] });
    const c = fix.componentInstance;
    c.abrir(ana());
    c.signo.set('fijar');
    c.horasAjuste.set('10:00');
    c.motivoAjuste.set('conteo con la encargada de la plaza');
    expect(c.minutosAjuste()).toBe(570);
    expect(c.ajusteValido()).toBe(true);
    c.guardarAjuste();
    expect(api['crearAjusteHorasExtra']).toHaveBeenCalledWith({
      site_code: 'PH', person_code: '15', minutes: 570, effective_date: '2026-12-10',
      reason: 'Saldo de +0h 30m a +10h 00m: conteo con la encargada de la plaza',
    });
  });

  it('bajar el saldo también: de +0h 30m a 0:00 es un ajuste de −0h 30m', async () => {
    await render({ personas: [ana()], claves: [Permission.HR_ATTENDANCE_GESTIONAR] });
    const c = fix.componentInstance;
    c.abrir(ana());
    c.signo.set('fijar');
    c.horasAjuste.set('0:00');
    expect(c.minutosAjuste()).toBe(-30);
  });

  it('⛔ NEGATIVA — sin justificante, o dejando el saldo igual, no se guarda nada', async () => {
    await render({ personas: [ana()], claves: [Permission.HR_ATTENDANCE_GESTIONAR] });
    const c = fix.componentInstance;
    c.abrir(ana());
    c.signo.set('fijar');
    c.horasAjuste.set('10:00');
    c.motivoAjuste.set('ok');
    expect(c.ajusteValido()).toBe(false);
    c.guardarAjuste();
    c.horasAjuste.set('0:30');
    c.motivoAjuste.set('conteo con la encargada');
    expect(c.minutosAjuste()).toBe(0);
    expect(c.ajusteValido()).toBe(false);
    c.guardarAjuste();
    expect(api['crearAjusteHorasExtra']).not.toHaveBeenCalled();
  });

  it('⭐ el historial: lo quitado se ve con quién lo quitó, cuándo y por qué', async () => {
    const p = ana({ ajustesQuitados: [QUITADO] });
    await render({ personas: [p], claves: [Permission.HR_ATTENDANCE_VER] });
    fix.componentInstance.abrir(p);
    fix.detectChanges();
    expect(cuerpo()).toContain('Quitados');
    expect(cuerpo()).toContain('se capturó de más');
    expect(cuerpo()).toContain('lo quitó rh dos el 10 dic 17:05: eran 2 horas, no 5');
  });

  it('⛔ NEGATIVA — sin nada quitado, o con una API que no manda el historial, no aparece «Quitados»', async () => {
    const vacio = ana({ ajustesQuitados: [] });
    await render({ personas: [vacio, ana({ codigo: '16', nombreCompleto: 'Prueba Dos' })], claves: [Permission.HR_ATTENDANCE_VER] });
    fix.componentInstance.abrir(vacio);
    fix.detectChanges();
    expect(cuerpo()).not.toContain('Quitados');
    fix.componentInstance.abrir(ana({ codigo: '16', nombreCompleto: 'Prueba Dos' }));
    fix.detectChanges();
    expect(cuerpo()).not.toContain('Quitados');
  });
});
