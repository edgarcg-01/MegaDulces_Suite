import { ComponentFixture, TestBed } from '@angular/core/testing';
import { ActivatedRoute, convertToParamMap, provideRouter } from '@angular/router';
import { of } from 'rxjs';
import { vi } from 'vitest';
import type { HrBancoHorasExtraDto, HrPersonaHorasExtraDto } from '@megadulces/contracts';
import { PermissionsService } from '../../../core/services/permissions.service';
import { AuthService } from '../../../core/services/auth.service';
import { Permission } from '../../../core/constants/permissions';
import { RhService } from '../rh.service';
import { SITIOS, asistencia, authCon, permisos, persona } from '../../../../testing/rh.fixture';
import { RhHorasExtraComponent } from './rh-horas-extra.component';

/**
 * `[RH.30.3]` El saldo se modifica SIEMPRE que haya justificación. El campo de horas era `type="time"`: un reloj, que no
 * acepta 24 h o más, y casi todos los saldos acumulados pasan de ahí. Aquí se TECLEA en el campo de verdad (las pruebas
 * de `[RH.29.5]` ponían la señal por dentro y por eso no lo vieron).
 */
const ana = (o: Partial<HrPersonaHorasExtraDto> = {}): HrPersonaHorasExtraDto => ({
  codigo: '15', nombreCompleto: 'Prueba Uno', departamento: 'ALMACEN', segun: 'asignado', salida: '18:00',
  ganadasMin: 2400, usadasMin: 0, ajustesMin: 0, saldoMin: 2400, ganadas: [], usos: [], ajustes: [], ...o,
});
const banco = (personas: HrPersonaHorasExtraDto[]): HrBancoHorasExtraDto =>
  ({ sucursalId: 'PH', desde: '2026-09-24', hasta: '2026-12-16', bloqueMin: 30, sinHorarioFijo: 0, personas });

describe('[RH.30.3] modificar el saldo de horas extra', () => {
  let fix: ComponentFixture<RhHorasExtraComponent>;
  let api: Record<string, ReturnType<typeof vi.fn>>;

  async function render(claves: string[] = [Permission.HR_ATTENDANCE_GESTIONAR], query: Record<string, string> = {}) {
    api = {
      sitios: vi.fn(() => of(SITIOS)),
      bancoHorasExtra: vi.fn(() => of(banco([ana()]))),
      nombresPorConfirmar: vi.fn(() => of({ filas: [], total: 0 })),
      crearAjusteHorasExtra: vi.fn(() => of({ id: 'a1', fecha: '2026-12-16', minutos: 1, motivo: 'x', creadoPor: '', creadoEn: '' })),
      asistencia: vi.fn(() => of(asistencia([persona({ codigo: '15' }), persona({ codigo: '99', nombreCompleto: 'Prueba Sin Horas' })]))),
      estadoRelojes: vi.fn(() => of([])), estadoCierre: vi.fn(() => of([])), directorio: vi.fn(() => of([])), incidencias: vi.fn(() => of([])),
    };
    await TestBed.configureTestingModule({
      imports: [RhHorasExtraComponent],
      providers: [
        provideRouter([]), { provide: ActivatedRoute, useValue: { snapshot: { queryParamMap: convertToParamMap(query) } } }, { provide: RhService, useValue: api },
        { provide: PermissionsService, useValue: permisos(...claves) }, { provide: AuthService, useValue: authCon(...claves) },
      ],
    }).compileComponents();
    fix = TestBed.createComponent(RhHorasExtraComponent);
    await pinta();
  }
  const pinta = async () => { fix.detectChanges(); await fix.whenStable(); fix.detectChanges(); };
  const campo = (nombre: string) => document.querySelector<HTMLInputElement>(`.he-form input[name="${nombre}"]`)!;
  const teclea = async (nombre: string, texto: string) => {
    const i = campo(nombre);
    i.value = texto;
    i.dispatchEvent(new Event('input'));
    await pinta();
  };
  const abrirConBoton = async () => {
    document.querySelector<HTMLButtonElement>('button[aria-label="Modificar el saldo de Prueba Uno"]')!.click();
    await pinta();
  };
  afterEach(() => TestBed.resetTestingModule());

  it('⭐ el campo acepta 24 h o más: de 40 h a 30:15 se guarda −9 h 45 con su justificación', async () => {
    await render();
    fix.componentInstance.abrir(ana());
    fix.componentInstance.signo.set('fijar');
    await pinta();
    await teclea('horas', '30:15');
    await teclea('motivo', 'conteo con la encargada');
    fix.componentInstance.guardarAjuste();
    expect(api['crearAjusteHorasExtra']).toHaveBeenCalledWith({
      site_code: 'PH', person_code: '15', minutes: -585, effective_date: '2026-12-16',
      reason: 'Saldo de +40h 00m a +30h 15m: conteo con la encargada',
    });
  });

  it('⭐ «Modificar» junto al saldo abre la ficha lista para escribir en cuánto queda', async () => {
    await render();
    await abrirConBoton();
    expect(fix.componentInstance.sel()?.codigo).toBe('15');
    expect(fix.componentInstance.signo()).toBe('fijar');
  });

  it('horas cerradas («30»), saldo en contra («-2:30») y cero también valen', async () => {
    await render();
    await abrirConBoton();
    await teclea('horas', '30');
    expect(fix.componentInstance.minutosAjuste()).toBe(-600);
    await teclea('horas', '-2:30');
    expect(fix.componentInstance.minutosAjuste()).toBe(-2550);
    await teclea('horas', '0');
    expect(fix.componentInstance.minutosAjuste()).toBe(-2400);
  });

  it('⛔ NEGATIVA — sin justificación no se guarda, y la pantalla dice qué falta', async () => {
    await render();
    await abrirConBoton();
    await teclea('horas', '30:75');
    expect(document.querySelector('.he-falta')?.textContent).toContain('30:15');
    await teclea('horas', '30:15');
    expect(document.querySelector('.he-falta')?.textContent).toContain('justificación');
    fix.componentInstance.guardarAjuste();
    expect(api['crearAjusteHorasExtra']).not.toHaveBeenCalled();
  });

  it('⛔ NEGATIVA — una suma con fecha futura no se guarda: no contaría en el saldo', async () => {
    await render();
    const c = fix.componentInstance;
    c.abrir(ana());
    c.horasAjuste.set('2'); c.motivoAjuste.set('saldo anterior'); c.fechaAjuste.set('2026-12-17');
    expect(c.ajusteValido()).toBe(false);
    c.fechaAjuste.set('2026-12-16');
    expect(c.ajusteValido()).toBe(true);
  });

  it('⭐ a quien no tiene horas ni movimientos también se le puede poner saldo', async () => {
    await render();
    const c = fix.componentInstance;
    expect(c.fueraDelBanco().map((p) => p.codigo)).toEqual(['99']);
    c.modificarOtra('99');
    await pinta();
    await teclea('horas', '26:00');
    await teclea('motivo', 'traía horas de antes');
    c.guardarAjuste();
    expect(api['crearAjusteHorasExtra']).toHaveBeenCalledWith(expect.objectContaining({ person_code: '99', minutes: 1560 }));
  });

  it('⛔ NEGATIVA — quien no gestiona la asistencia no ve «Modificar», y en la ficha se le dice por qué', async () => {
    await render([Permission.HR_ATTENDANCE_VER]);
    expect(document.querySelector('button[aria-label^="Modificar el saldo"]')).toBeNull();
    fix.componentInstance.abrir(ana());
    await pinta();
    expect(document.querySelector('.he-form')).toBeNull();
    expect(document.body.textContent).toContain('sólo lo modifica quien gestiona la asistencia');
  });

  it('llegar con ?persona= de alguien sin movimientos también abre su ficha para ponerle saldo', async () => {
    await render(undefined, { persona: '99' });
    await pinta();
    expect(fix.componentInstance.sel()?.codigo).toBe('99');
    expect(document.querySelector('.he-form')).not.toBeNull();
  });
});
