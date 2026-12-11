import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { of, throwError } from 'rxjs';
import { vi } from 'vitest';
import type { HrRelojCorreccionFecha, HrRelojDto, HrRelojEstadoDto } from '@megadulces/contracts';
import { PermissionsService } from '../../../core/services/permissions.service';
import { AuthService } from '../../../core/services/auth.service';
import { Permission } from '../../../core/constants/permissions';
import { RhService } from '../rh.service';
import { SITIOS, asistencia, authCon, permisos } from '../../../../testing/rh.fixture';
import { RhRelojesComponent } from './rh-relojes.component';

/**
 * `[RH.26.4]` Encender y deshacer la corrección de fecha desde el panel del reloj. Lo que se defiende: se ofrece sólo
 * donde hay algo que corregir (o ya está encendida) y sólo con GESTIONAR; sin motivo no se manda nada; lo que se manda
 * es la serie y el motivo, y al volver se relee el estado.
 */
const estado = (over: Partial<HrRelojEstadoDto>): HrRelojEstadoDto => ({
  serie: 'S1', sucursalId: 'ZC', alias: 'Zamora Catedral', modo: 'agente', ip: '', nota: '', ultimaSenal: null, ultimaChecada: null,
  ultimoBackfill: null, segundosSinSenal: 60, logsEnReloj: 100, logsEnBase: 100, desfaseRelojSeg: 0, ultimoError: '', agenteVersion: '',
  agenteHost: '', semaforo: 'ok', ...over,
});
const CORRIDA = { medido: true, periodos: [{ dias: 2, desde: '2026-11-27', hasta: '2026-12-08', vigente: false }] };
const FIX: HrRelojCorreccionFecha = {
  id: 'f1', activa: true, motivo: 'Decisión de dirección', por: 'RH', creada: '2026-12-10T18:00:00.000Z',
  tramos: [{ dias: 2, checadas: 365, desde: '2026-11-25', hasta: '2026-12-08' }],
};
const RELOJ: HrRelojDto = {
  id: 'r-1', serial_number: 'S1', site_code: 'ZC', site_name: 'Zamora Catedral', label: 'Zamora Catedral', ip_address: null, port: 4370,
  ingest_mode: 'agente', comm_key: 0, is_active: true, is_paused: false, notes: null, model: null, firmware: null,
};

describe('[RH.26.4] RhRelojesComponent · la fecha de las checadas', () => {
  let fix: ComponentFixture<RhRelojesComponent>;
  let api: Record<string, ReturnType<typeof vi.fn>>;
  const el = () => fix.nativeElement as HTMLElement;
  const seccion = () => document.querySelector('.rr-fecha') as HTMLElement | null;

  async function render(o: { estado: HrRelojEstadoDto[]; claves: string[] }) {
    api = {
      sitios: vi.fn(() => of(SITIOS)),
      estadoRelojes: vi.fn(() => of(o.estado)),
      bancoHorasExtra: vi.fn(() => of({ personas: [] })),
      nombresPorConfirmar: vi.fn(() => of({ filas: [], total: 0 })),
      posiblesBajas: vi.fn(() => of({ site_code: '', dias: 31, filas: [], explicadas: [] })),
      fichaPersona: vi.fn(() => of(null)),
      catalogosFicha: vi.fn(() => of({ departamentos: [], puestos: [], sucursales: [] })),
      relojes: vi.fn(() => of([RELOJ])),
      lotesPendientes: vi.fn(() => of([])),
      ordenes: vi.fn(() => of({ relojes: [], ordenes: [] })),
      sinPersona: vi.fn(() => of({ filas: [], total: 0, secciones: [] })),
      asistencia: vi.fn(() => of(asistencia([]))),
      incidencias: vi.fn(() => of([])),
      estadoCierre: vi.fn(() => of([])),
      directorio: vi.fn(() => of([])),
      corregirFechaReloj: vi.fn(() => of({ ok: true })),
      deshacerCorreccionFecha: vi.fn(() => of({ ok: true })),
    };
    await TestBed.configureTestingModule({
      imports: [RhRelojesComponent],
      providers: [
        provideRouter([]),
        { provide: RhService, useValue: api },
        { provide: PermissionsService, useValue: permisos(...o.claves) },
        { provide: AuthService, useValue: authCon(...o.claves) },
      ],
    }).compileComponents();
    fix = TestBed.createComponent(RhRelojesComponent);
    fix.detectChanges();
    await fix.whenStable();
    fix.detectChanges();
  }
  async function abrir() {
    fix.componentInstance.editar('S1');
    fix.detectChanges();
    await fix.whenStable();
    fix.detectChanges();
  }
  afterEach(() => TestBed.resetTestingModule());

  it('⭐ fecha corrida sin corregir: «Corregir fecha» manda la serie y el motivo, y relee el estado', async () => {
    await render({ estado: [estado({ fechaCorrida: CORRIDA, correccionFecha: null })], claves: [Permission.HR_DEVICES_GESTIONAR] });
    await abrir();
    const c = fix.componentInstance;
    expect(c.correccionForm()).toMatchObject({ activa: false, corrida: 'fecha corrida: 2 días atrás del 27 nov al 8 dic' });
    expect(seccion()?.textContent).toContain('Corregir fecha');
    const antes = api['estadoRelojes'].mock.calls.length;
    c.motivoFecha.set('  el reloj perdió la fecha  ');
    c.cambiarCorreccionFecha();
    expect(api['corregirFechaReloj']).toHaveBeenCalledWith('S1', 'el reloj perdió la fecha');
    expect(api['deshacerCorreccionFecha']).not.toHaveBeenCalled();
    expect(api['estadoRelojes'].mock.calls.length).toBe(antes + 1);
    expect(c.motivoFecha()).toBe('');
  });

  it('encendida: dice lo que mueve y «Deshacer corrección» la anula con su motivo', async () => {
    await render({ estado: [estado({ fechaCorrida: CORRIDA, correccionFecha: FIX })], claves: [Permission.HR_DEVICES_GESTIONAR] });
    await abrir();
    expect(seccion()?.textContent).toContain('+2 días · 365 checadas del 25 nov al 8 dic');
    expect(seccion()?.textContent).toContain('Deshacer corrección');
    const c = fix.componentInstance;
    c.motivoFecha.set('ya no hace falta');
    c.cambiarCorreccionFecha();
    expect(api['deshacerCorreccionFecha']).toHaveBeenCalledWith('S1', 'ya no hace falta');
    expect(api['corregirFechaReloj']).not.toHaveBeenCalled();
  });

  it('⛔ NEGATIVA — sin motivo no se manda nada y se dice qué falta', async () => {
    await render({ estado: [estado({ fechaCorrida: CORRIDA, correccionFecha: null })], claves: [Permission.HR_DEVICES_GESTIONAR] });
    await abrir();
    const c = fix.componentInstance;
    c.motivoFecha.set(' ab ');
    c.cambiarCorreccionFecha();
    expect(api['corregirFechaReloj']).not.toHaveBeenCalled();
    expect(c.avisoFecha()).toBe('Escribe el motivo: 5 letras o más.');
  });

  it('si el servidor la rechaza, el aviso lo dice y el motivo se conserva', async () => {
    await render({ estado: [estado({ fechaCorrida: CORRIDA, correccionFecha: null })], claves: [Permission.HR_DEVICES_GESTIONAR] });
    await abrir();
    const c = fix.componentInstance;
    api['corregirFechaReloj'].mockReturnValueOnce(throwError(() => ({ status: 409, error: { message: 'La fecha de este reloj ya se está corrigiendo.' } })));
    c.motivoFecha.set('el reloj perdió la fecha');
    c.cambiarCorreccionFecha();
    expect(c.avisoFecha()).toBeTruthy();
    expect(c.motivoFecha()).toBe('el reloj perdió la fecha');
    expect(c.ocupado()).toBe(false);
  });

  it('⛔ NEGATIVA — no se ofrece: sin nada que corregir, con una API que no manda el campo, o en un reloj nuevo', async () => {
    await render({ estado: [estado({ correccionFecha: null })], claves: [Permission.HR_DEVICES_GESTIONAR] });
    await abrir();
    expect(fix.componentInstance.correccionForm()).toBeNull();
    expect(seccion()).toBeNull();
    TestBed.resetTestingModule();

    await render({ estado: [estado({ fechaCorrida: CORRIDA })], claves: [Permission.HR_DEVICES_GESTIONAR] });
    await abrir();
    expect(fix.componentInstance.correccionForm()).toBeNull();
    fix.componentInstance.editar(null);
    expect(fix.componentInstance.correccionForm()).toBeNull();
  });

  it('⛔ NEGATIVA — con sólo VER no se ofrece (ni forzando el formulario)', async () => {
    await render({ estado: [estado({ fechaCorrida: CORRIDA, correccionFecha: FIX })], claves: [Permission.HR_ATTENDANCE_VER] });
    await abrir();
    expect(fix.componentInstance.correccionForm()).toBeNull();
    // Pero el chip de la franja sí se ve: es información, no una acción.
    expect(el().textContent).toContain('fecha corregida: 365 checadas');
  });
});
