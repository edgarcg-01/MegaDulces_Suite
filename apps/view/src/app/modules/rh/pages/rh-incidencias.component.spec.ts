import { ComponentFixture, TestBed } from '@angular/core/testing';
import { ActivatedRoute, convertToParamMap, provideRouter } from '@angular/router';
import { of, throwError } from 'rxjs';
import { HttpErrorResponse } from '@angular/common/http';
import { vi } from 'vitest';
import type { HrCierreDto, HrIncidenciaDto } from '@megadulces/contracts';
import { PermissionsService } from '../../../core/services/permissions.service';
import { AuthService } from '../../../core/services/auth.service';
import { Permission } from '../../../core/constants/permissions';
import { RhService } from '../rh.service';
import { etiquetaMotivo } from '../incidencia-captura';
import { SITIOS, asistencia, authCon, incidencia, permisos } from '../../../../testing/rh.fixture';
import { RhIncidenciasComponent } from './rh-incidencias.component';

/**
 * `[RH.1.7]` Incidencias y cierre de semana. El servidor decide el flujo; la pantalla sólo ofrece los botones que
 * pueden servir. Lo que se defiende: nadie ve un botón que de seguro rebota (calificar sin permiso, auditar algo
 * que no está cerrado), no se cierra una semana que no ha terminado, y la captura manda exactamente lo que pide el tipo.
 */
const CIERRE: HrCierreDto = {
  id: 'c-1', site_code: 'PH', period_start: '2026-09-24', period_end: '2026-09-30', closed_by: 'u-1', closed_by_name: 'Cierre Prueba',
  closed_at: '2026-10-01T15:00:00.000Z', summary: { personas: 10, usables: 9, faltas: 2, retardoRealMin: 30, horasTrabajadas: 400, incidencias: 3 },
  reopened_by: null, reopened_by_name: null, reopened_at: null, reopen_reason: null, vigente: true,
};

describe('[RH.1.7] RhIncidenciasComponent', () => {
  let fix: ComponentFixture<RhIncidenciasComponent>;
  let api: Record<string, ReturnType<typeof vi.fn>>;
  const el = () => fix.nativeElement as HTMLElement;
  const texto = () => el().textContent ?? '';
  const boton = (label: string) => Array.from(el().querySelectorAll('button')).find((b) => b.textContent?.trim() === label);

  async function render(o: { lista?: HrIncidenciaDto[]; cierres?: HrCierreDto[]; query?: Record<string, string>; claves: string[] }) {
    api = {
      sitios: vi.fn(() => of(SITIOS)),
      tiposIncidencia: vi.fn(() => of([{ tipo: 'vacaciones', etiqueta: 'Vacaciones', codigo: 'VAC', excusaFalta: true }])),
      incidencias: vi.fn(() => of(o.lista ?? [])),
      cierres: vi.fn(() => of(o.cierres ?? [])),
      bitacora: vi.fn(() => of([])),
      capturar: vi.fn(() => of(incidencia())),
      paso: vi.fn(() => of(incidencia({ status: 'calificada' }))),
      cerrarSemana: vi.fn(() => of(CIERRE)),
      reabrirSemana: vi.fn(() => of(CIERRE)),
      // `[RH.1.7c]` Lo que pide el marco de las pestañas (los contadores y la franja).
      asistencia: vi.fn(() => of(asistencia([]))),
      estadoRelojes: vi.fn(() => of([])),
      bancoHorasExtra: vi.fn(() => of({ personas: [] })),
      // [RH.14] Lo que la pantalla lee del padrón: vacío, para que no cambie lo que prueba este archivo.
      nombresPorConfirmar: vi.fn(() => of({ filas: [], total: 0 })),
      posiblesBajas: vi.fn(() => of({ site_code: '', dias: 31, filas: [], explicadas: [] })),
      fichaPersona: vi.fn(() => of(null)),
      catalogosFicha: vi.fn(() => of({ departamentos: [], puestos: [], sucursales: [] })),
      estadoCierre: vi.fn(() => of([])),
      directorio: vi.fn(() => of([])),
    };
    await TestBed.configureTestingModule({
      imports: [RhIncidenciasComponent],
      providers: [
        provideRouter([]),
        { provide: RhService, useValue: api },
        { provide: PermissionsService, useValue: permisos(...o.claves) },
        { provide: AuthService, useValue: authCon(...o.claves) },
        { provide: ActivatedRoute, useValue: { snapshot: { queryParamMap: convertToParamMap(o.query ?? {}) } } },
      ],
    }).compileComponents();
    fix = TestBed.createComponent(RhIncidenciasComponent);
    fix.detectChanges();
    await fix.whenStable();
    fix.detectChanges();
  }

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-10-07T18:00:00Z')); // miércoles 7-oct, MX
  });
  afterEach(() => { vi.useRealTimers(); TestBed.resetTestingModule(); });

  it('⭐ por defecto: la semana en curso, lo que falta calificar', async () => {
    await render({ claves: [Permission.HR_INCIDENTS_CAPTURAR] });
    expect(api['incidencias']).toHaveBeenCalledWith({ site_code: 'PH', date_from: '2026-10-01', date_to: '2026-10-07', statuses: 'capturada' });
  });

  it('⭐ llegando desde Asistencia abre la captura con la persona, el sitio y la semana puestos', async () => {
    await render({ claves: [Permission.HR_INCIDENTS_CAPTURAR], query: { nueva: '1', site: 'CEDIS', persona: '205', desde: '2026-09-25' } });
    const c = fix.componentInstance;
    expect(c.sitio()).toBe('CEDIS');
    expect(c.jueves()).toBe('2026-09-24');
    expect(c.form()?.person_code).toBe('205');
    expect(c.form()?.date_from).toBe('2026-09-25');
  });

  it('⭐ [RH.13.2] la lista dice DE QUIÉN es la incidencia, con su número; sin nombre, sólo el número', async () => {
    await render({ claves: [Permission.HR_INCIDENTS_CAPTURAR], lista: [
      incidencia({ id: 'i-1', person_code: '101', person_name: 'PERSONA DE PRUEBA' }),
      incidencia({ id: 'i-2', person_code: '102', person_name: null }),
    ] });
    const celdas = Array.from(el().querySelectorAll('td[data-label="Persona"]')).map((td) => td.textContent?.replace(/s+/g, ' ').trim());
    expect(celdas).toEqual(['PERSONA DE PRUEBA #101', '#102']);
    fix.componentInstance.abrir(fix.componentInstance.lista()[0]);
    fix.detectChanges();
    expect(el().querySelector('.ri-dhead h2')?.textContent).toContain('PERSONA DE PRUEBA');
  });

  it('⛔ NEGATIVA — un sitio que no existe en la URL no se usa: cae al primero activo', async () => {
    await render({ claves: [Permission.HR_INCIDENTS_CAPTURAR], query: { site: 'NO-EXISTE' } });
    expect(fix.componentInstance.sitio()).toBe('PH');
  });

  it('⛔ NEGATIVA — quien sólo captura no ve Calificar ni Rechazar; sí puede quitar lo suyo', async () => {
    await render({ claves: [Permission.HR_INCIDENTS_CAPTURAR] });
    expect(fix.componentInstance.acciones(incidencia()).map((a) => a.accion)).toEqual(['anular']);
  });

  it('quien califica ve Calificar, Rechazar (con motivo) y Quitar', async () => {
    await render({ claves: [Permission.HR_INCIDENTS_CALIFICAR] });
    const a = fix.componentInstance.acciones(incidencia());
    expect(a.map((x) => x.accion)).toEqual(['calificar', 'rechazar', 'anular']);
    expect(a.find((x) => x.accion === 'rechazar')?.motivo).toBe(true);
  });

  it('⛔ NEGATIVA — auditar sólo se ofrece sobre lo cerrado, y sólo a quien audita', async () => {
    await render({ claves: [Permission.HR_INCIDENTS_AUDITAR] });
    const c = fix.componentInstance;
    expect(c.acciones(incidencia({ status: 'calificada' }))).toEqual([]);
    expect(c.acciones(incidencia({ status: 'cerrada' })).map((x) => x.accion)).toEqual(['auditar']);
    TestBed.resetTestingModule();
    await render({ claves: [Permission.HR_INCIDENTS_CALIFICAR] });
    expect(fix.componentInstance.acciones(incidencia({ status: 'cerrada' }))).toEqual([]);
  });

  it('un paso sin motivo se ejecuta directo; con motivo, espera a que se escriba', async () => {
    await render({ lista: [incidencia()], claves: [Permission.HR_INCIDENTS_CALIFICAR] });
    const c = fix.componentInstance;
    c.elegir(incidencia(), 'rechazar', true);
    expect(api['paso']).not.toHaveBeenCalled();
    expect(c.pendiente()).toEqual({ accion: 'rechazar' });
    c.elegir(incidencia(), 'calificar', false);
    expect(api['paso']).toHaveBeenCalledWith('i-1', 'calificar', '');
  });

  it('⭐ la captura manda lo que pide cada tipo', async () => {
    await render({ claves: [Permission.HR_INCIDENTS_CAPTURAR] });
    const c = fix.componentInstance;
    const base = { person_code: ' 101 ', incident_type: 'vacaciones', date_from: '2026-10-02', date_to: '2026-10-03', note: '', horas: '', entrada: '', reason: '', authorized_by_name: '', deliver: false, minutos: '' };
    expect(c.cuerpoCaptura(base, 'PH')).toEqual({
      site_code: 'PH', person_code: '101', incident_type: 'vacaciones', date_from: '2026-10-02', date_to: '2026-10-03',
      note: undefined, minutes: undefined, reason: undefined, authorized_by_name: undefined, deliver: undefined,
    });
    // `[NE.0.15]` El uso de horas extra ya va con motivo y autorizante: la pantalla los manda.
    const he = c.cuerpoCaptura({ ...base, incident_type: 'horas_extra', horas: '01:30', reason: 'tomó la tarde', authorized_by_name: 'Jefe Prueba' }, 'PH');
    expect(he.minutes).toBe(90);
    expect(he.reason).toBe('tomó la tarde');
    expect(he.authorized_by_name).toBe('Jefe Prueba');
    expect(c.conAutorizacion('horas_extra')).toBe(true);
    // Y la pregunta es la suya, no la de los «distintos». ⚠️ `etiquetaMotivo` ya no cuelga del
    // componente: la captura se movió a `../incidencia-captura` y se prueba donde vive.
    expect(etiquetaMotivo('horas_extra')).toBe('Por qué usó sus horas extra');
    expect(etiquetaMotivo('horario_distinto')).toBe('Por qué ese día fue distinto');
    // NEGATIVA: un tipo que NO pide autorización sigue sin mandar esos campos.
    expect(c.cuerpoCaptura({ ...base, incident_type: 'vacaciones', reason: 'x', authorized_by_name: 'y' }, 'PH').reason).toBeUndefined();
    // Horario distinto: es de UN día (no lleva «hasta») y lleva la hora de entrada, el motivo y quién autorizó.
    const hd = c.cuerpoCaptura({ ...base, incident_type: 'horario_distinto', entrada: '10:15', reason: 'Cita médica', authorized_by_name: 'Jefe Prueba' }, 'PH');
    expect(hd.date_to).toBeUndefined();
    expect(hd.minutes).toBe(615);
    expect(hd.reason).toBe('Cita médica');
    expect(hd.authorized_by_name).toBe('Jefe Prueba');
  });

  it('[RH.17.2] Horario distinto con el horario completo del día: manda la salida y la comida; vacías no van', async () => {
    await render({ claves: [Permission.HR_INCIDENTS_CAPTURAR] });
    const c = fix.componentInstance;
    const base = { person_code: '101', incident_type: 'horario_distinto', date_from: '2026-10-02', date_to: '', note: '', horas: '', entrada: '08:00', reason: 'Junta en corporativo', authorized_by_name: 'Jefe Prueba', deliver: false, minutos: '' };
    const completo = c.cuerpoCaptura({ ...base, salida: '14:00', comidaDia: '0' }, 'PH');
    // ⛔ «0 minutos» de comida es un valor (no comió ese día), no un campo vacío.
    expect([completo.minutes, completo.end_minutes, completo.break_minutes]).toEqual([480, 840, 0]);
    const soloEntrada = c.cuerpoCaptura({ ...base, salida: '', comidaDia: '' }, 'PH');
    expect([soloEntrada.minutes, soloEntrada.end_minutes, soloEntrada.break_minutes]).toEqual([480, undefined, undefined]);
    // En otro tipo no viajan aunque el formulario las conserve de antes.
    const vac = c.cuerpoCaptura({ ...base, incident_type: 'vacaciones', salida: '14:00', comidaDia: '30' }, 'PH');
    expect([vac.end_minutes, vac.break_minutes]).toEqual([undefined, undefined]);
  });

  it('[RH.17.2] el formulario de Horario distinto ofrece la salida y la comida del día', async () => {
    await render({ claves: [Permission.HR_INCIDENTS_CAPTURAR] });
    const c = fix.componentInstance;
    c.abrirCaptura('101', '2026-10-02');
    c.form.update((f) => (f ? { ...f, incident_type: 'horario_distinto' } : f));
    fix.detectChanges();
    await fix.whenStable();
    expect(texto()).toContain('Salida de ese día');
    expect(texto()).toContain('Comida ese día, en minutos (opcional)');
  });

  it('[RH.17.2] la ficha de un Horario distinto dice la salida y la comida que se capturaron; sin ellas, no las inventa', async () => {
    await render({ claves: [Permission.HR_INCIDENTS_CAPTURAR], lista: [
      incidencia({ id: 'i-1', incident_type: 'horario_distinto', minutes: 480, end_minutes: 840, break_minutes: 0 }),
      incidencia({ id: 'i-2', incident_type: 'horario_distinto', minutes: 615, end_minutes: null, break_minutes: null }),
    ] });
    const c = fix.componentInstance;
    c.abrir(c.lista()[0]);
    fix.detectChanges();
    /** Cada renglón de la ficha como «etiqueta: valor». */
    const dl = () => Array.from(el().querySelectorAll('.ri-dl dt'))
      .map((dt) => `${dt.textContent?.trim()}: ${dt.nextElementSibling?.textContent?.trim()}`);
    expect(dl()).toEqual(expect.arrayContaining(['Entró a las: 08:00', 'Salió a las: 14:00', 'Comida: 0 min']));
    c.abrir(c.lista()[1]);
    fix.detectChanges();
    expect(dl()).toContain('Entró a las: 10:15');
    expect(dl().some((r) => r.startsWith('Salió a las') || r.startsWith('Comida'))).toBe(false);
  });

  it('[RH.1.10] comida distinta y cambio de descanso: de UN día, con sus minutos y quién autorizó', async () => {
    await render({ claves: [Permission.HR_INCIDENTS_CAPTURAR] });
    const c = fix.componentInstance;
    const base = { person_code: '101', incident_type: 'comida_distinta', date_from: '2026-10-02', date_to: '2026-10-05', note: '', horas: '', entrada: '', reason: 'Junta con proveedor', authorized_by_name: 'Jefe Prueba', deliver: false, minutos: '90' };
    const cd = c.cuerpoCaptura(base, 'PH');
    expect([cd.date_to, cd.minutes, cd.reason, cd.authorized_by_name]).toEqual([undefined, 90, 'Junta con proveedor', 'Jefe Prueba']);
    // ⛔ «0 minutos» es un valor (sin comida ese día), no un campo vacío.
    expect(c.cuerpoCaptura({ ...base, minutos: '0' }, 'PH').minutes).toBe(0);
    const des = c.cuerpoCaptura({ ...base, incident_type: 'cambio_descanso', minutos: '' }, 'PH');
    expect([des.date_to, des.minutes, des.reason, des.authorized_by_name]).toEqual([undefined, undefined, undefined, undefined]);
    expect([c.deUnDia('cambio_descanso'), c.deUnDia('vacaciones'), c.conAutorizacion('desayuno_distinto')]).toEqual([true, false, true]);
  });

  it('⭐ [RH.6.6] Visita fuera: la recogida va como horario base y el lapso hasta la entrega como minutos, con quién autorizó', async () => {
    await render({ claves: [Permission.HR_INCIDENTS_CAPTURAR] });
    const c = fix.componentInstance;
    const base = { person_code: '101', incident_type: 'visita_fuera', date_from: '2026-10-02', date_to: '2026-10-03', note: 'Visita a cliente', horas: '',
      entrada: '', reason: '', authorized_by_name: 'Jefe Prueba', deliver: false, minutos: '', recogida: '08:00', entrega: '17:30' };
    const vf = c.cuerpoCaptura(base, 'PH');
    expect([vf.base_schedule_minutes, vf.minutes, vf.date_to, vf.authorized_by_name, vf.note]).toEqual([480, 570, '2026-10-03', 'Jefe Prueba', 'Visita a cliente']);
    // ⛔ Sin la hora de entrega no se inventa un lapso: el servidor lo rechaza con su mensaje.
    expect(c.cuerpoCaptura({ ...base, entrega: '' }, 'PH').minutes).toBeUndefined();
    expect([c.notaObligatoria('visita_fuera'), c.etiquetaNota('visita_fuera')]).toEqual([true, 'A dónde fue y por qué']);
  });

  it('⭐ [RH.6.7] Pago de horas extras: el total en minutos, en UN día, con la referencia del pago', async () => {
    await render({ claves: [Permission.HR_INCIDENTS_CAPTURAR] });
    const c = fix.componentInstance;
    const base = { person_code: '101', incident_type: 'pago_horas_extra', date_from: '2026-10-02', date_to: '2026-10-05', note: 'nómina del 15', horas: '',
      entrada: '', reason: '', authorized_by_name: '', deliver: false, minutos: '', horasPagadas: '12.5' };
    const phe = c.cuerpoCaptura(base, 'PH');
    expect([phe.minutes, phe.date_to, phe.authorized_by_name, phe.base_schedule_minutes]).toEqual([750, undefined, undefined, undefined]);
    // Postel: «1,5» con coma también son hora y media.
    expect(c.cuerpoCaptura({ ...base, horasPagadas: '1,5' }, 'PH').minutes).toBe(90);
    expect([c.deUnDia('pago_horas_extra'), c.etiquetaNota('pago_horas_extra')]).toEqual([true, 'Referencia del pago (p. ej. nómina del 15)']);
  });

  it('⛔ NEGATIVA — la semana en curso no se puede cerrar todavía', async () => {
    await render({ claves: [Permission.HR_PERIOD_CLOSE] });
    expect(texto()).toContain('Se puede cerrar a partir del jueves siguiente');
    expect(boton('Cerrar semana para prenómina')).toBeUndefined();
  });

  it('⭐ [RH.13.5] un solo primario: con la semana lista para cerrar, «Capturar» queda secundario; en la semana en curso, es el primario', async () => {
    await render({ claves: [Permission.HR_PERIOD_CLOSE, Permission.HR_INCIDENTS_CAPTURAR] });
    const c = fix.componentInstance;
    const capturaEsPrimaria = () => !boton('Capturar incidencia')?.className.includes('p-button-outlined');
    expect([c.tocaCerrar(), capturaEsPrimaria()]).toEqual([false, true]);
    c.moverSemana(-7);
    fix.detectChanges();
    expect(boton('Cerrar semana para prenómina')).toBeDefined();
    expect([c.tocaCerrar(), capturaEsPrimaria()]).toEqual([true, false]);
  });

  it('la semana pasada se cierra; ya cerrada, se reabre sólo con motivo', async () => {
    await render({ claves: [Permission.HR_PERIOD_CLOSE], cierres: [CIERRE] });
    const c = fix.componentInstance;
    c.moverSemana(-7);
    fix.detectChanges();
    expect(texto()).toContain('Semana cerrada para prenómina');
    expect(texto()).toContain('Cierre Prueba');
    expect(boton('Cerrar semana para prenómina')).toBeUndefined();
    c.modoReabrir.set(true);
    fix.detectChanges();
    expect((boton('Reabrir') as HTMLButtonElement).disabled).toBe(true);
  });

  it('⭐ [RH.1.6b] gente sin identificar: se dice quién y sólo se cierra con motivo escrito', async () => {
    await render({ claves: [Permission.HR_PERIOD_CLOSE] });
    const sinIdentificar = [
      { codigo: '17', nombre: 'Donnacho', checadas: 9, sinFicha: true, sinNombre: true, sinDepartamento: true },
      { codigo: '15', nombre: 'Ana López Ruiz', checadas: 4, sinFicha: false, sinNombre: false, sinDepartamento: true },
    ];
    api['cerrarSemana'].mockReturnValueOnce(throwError(() => new HttpErrorResponse({ status: 409, error: { message: '2 personas…', sinIdentificar } })));
    const c = fix.componentInstance;
    c.moverSemana(-7);
    fix.detectChanges();
    c.cerrarSemana();
    fix.detectChanges();
    expect(texto()).toContain('2 personas checaron esta semana sin estar identificada');
    expect(texto()).toContain('#17');
    expect(texto()).toContain('sin ficha');
    expect(texto()).toContain('sin departamento');
    const forzar = () => boton('Cerrar de todos modos') as HTMLButtonElement;
    expect(forzar().disabled).toBe(true);
    c.motivoSinId.set('ok');
    fix.detectChanges();
    expect(forzar().disabled).toBe(true);
    c.motivoSinId.set('RH confirma el lunes');
    fix.detectChanges();
    expect(forzar().disabled).toBe(false);
    c.cerrarDeTodosModos();
    expect(api['cerrarSemana']).toHaveBeenLastCalledWith('PH', '2026-09-24', { motivo: 'RH confirma el lunes' });
    fix.detectChanges();
    expect(texto()).toContain('con 2 sin identificar anotados en el cierre');
  });

  it('⛔ NEGATIVA — un 409 que NO trae la lista (semana ya cerrada) es un error, no el panel de motivo', async () => {
    await render({ claves: [Permission.HR_PERIOD_CLOSE] });
    api['cerrarSemana'].mockReturnValueOnce(throwError(() => new HttpErrorResponse({ status: 409, error: { message: 'Alguien más acaba de cerrar esta semana.' } })));
    const c = fix.componentInstance;
    c.moverSemana(-7);
    c.cerrarSemana();
    fix.detectChanges();
    expect(c.sinId()).toBeNull();
    expect(texto()).toContain('Alguien más acaba de cerrar esta semana.');
    expect(boton('Cerrar de todos modos')).toBeUndefined();
  });

  it('⛔ NEGATIVA — sin permiso de cierre, ni cerrar ni reabrir', async () => {
    await render({ claves: [Permission.HR_INCIDENTS_CALIFICAR], cierres: [CIERRE] });
    fix.componentInstance.moverSemana(-7);
    fix.detectChanges();
    expect(texto()).toContain('Semana cerrada para prenómina');
    expect(boton('Reabrir semana')).toBeUndefined();
  });
});
