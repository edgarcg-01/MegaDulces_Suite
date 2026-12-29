import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { By } from '@angular/platform-browser';
import { of } from 'rxjs';
import { vi } from 'vitest';
import type { HrCierreDto } from '@megadulces/contracts';
import { PermissionsService } from '../../core/services/permissions.service';
import { AuthService } from '../../core/services/auth.service';
import { Permission } from '../../core/constants/permissions';
import { RhService } from './rh.service';
import { RhAsistenciaEstado, TOPE_DIAS_RANGO, diasDelRango } from './rh-asistencia.estado';
import { SITIOS, asistencia, authCon, permisos, persona } from '../../../testing/rh.fixture';
import { RhAsistenciaComponent } from './pages/rh-asistencia.component';
import { RhMarcoComponent } from './components/rh-marco.component';
import { RhToleranciaComponent } from './pages/rh-tolerancia.component';

/**
 * `[RH.35.1]` (David, 2026-12-29: «que el usuario pueda escoger rango de fechas») Asistencia con un rango libre, en todas
 * sus vistas. Lo que se defiende:
 * - se pide al servidor EXACTAMENTE el rango tocado (ordenado, recortado a hoy y al tope que el servidor acepta);
 * - una semana de nómina exacta sigue siendo «la semana» (con su número y su cierre);
 * - lo que se mide por semana (cierre, lo que espera calificación, la bolsa de tolerancia) cubre TODAS las semanas del rango;
 * - las flechas recorren el rango entero y no pasan de hoy; volver a una semana sale del rango.
 *
 * Hoy es el miércoles 7-oct-2026: la semana en curso abrió el jueves 1-oct.
 */
const HOY = new Date('2026-10-07T18:00:00Z');

function apiFalsa(cierres: () => HrCierreDto[] = () => []) {
  return {
    sitios: vi.fn(() => of(SITIOS)),
    asistencia: vi.fn(() => of(asistencia([persona()]))),
    estadoRelojes: vi.fn(() => of([])),
    bancoHorasExtra: vi.fn(() => of({ personas: [] })),
    nombresPorConfirmar: vi.fn(() => of({ filas: [], total: 0 })),
    posiblesBajas: vi.fn(() => of({ site_code: '', dias: 31, filas: [], explicadas: [] })),
    fichaPersona: vi.fn(() => of(null)),
    catalogosFicha: vi.fn(() => of({ departamentos: [], puestos: [], sucursales: [] })),
    tiposIncidencia: vi.fn(() => of([])),
    incidencias: vi.fn(() => of([{ id: '1' }, { id: '2' }])),
    estadoCierre: vi.fn(() => of(cierres())),
    directorio: vi.fn(() => of([])),
  };
}
const cierre = (period_start: string): HrCierreDto => ({ vigente: true, period_start, closed_by_name: null } as unknown as HrCierreDto);

describe('[RH.35.1] RhAsistenciaEstado · rango de fechas', () => {
  let est: RhAsistenciaEstado;
  let api: ReturnType<typeof apiFalsa>;
  let cierres: HrCierreDto[] = [];

  function crear(...claves: string[]) {
    api = apiFalsa(() => cierres);
    TestBed.configureTestingModule({
      providers: [{ provide: RhService, useValue: api }, { provide: PermissionsService, useValue: permisos(...claves) }],
    });
    est = TestBed.inject(RhAsistenciaEstado);
    est.iniciar();
  }
  const ultimaAsistencia = () => api.asistencia.mock.calls.at(-1)?.[0];

  beforeEach(() => { vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(HOY); cierres = []; });
  afterEach(() => { vi.useRealTimers(); TestBed.resetTestingModule(); });

  it('pide exactamente el rango tocado, en orden aunque se toque al revés, y lo dice', () => {
    crear(Permission.HR_ATTENDANCE_VER);
    est.elegirRango('2026-09-20', '2026-09-12');
    expect(ultimaAsistencia()).toEqual({ site_code: 'PH', date_from: '2026-09-12', date_to: '2026-09-20', only_promoters: false });
    expect(est.rangoLibre()).toEqual({ desde: '2026-09-12', hasta: '2026-09-20' });
    expect(est.atajo()).toBeNull();
    expect(est.etiquetaPeriodo()).toBe('sáb 12 sep – dom 20 sep');
    // la lista de semanas y la pestaña Incidencias abren en la semana del último día
    expect(est.jueves()).toBe('2026-09-17');
  });

  it('lo que se mide por semana cubre TODAS las semanas que toca el rango', () => {
    crear(Permission.HR_ATTENDANCE_VER);
    est.elegirRango('2026-09-12', '2026-09-20');
    expect(est.semanasDelPeriodo()).toEqual(['2026-09-10', '2026-09-17']);
    // incidencias por calificar y cierres: de la primera semana completa a la última (no sólo la del primer día)
    expect(api.incidencias).toHaveBeenLastCalledWith({ site_code: 'PH', date_from: '2026-09-10', date_to: '2026-09-23', statuses: 'capturada' });
    expect(api.estadoCierre).toHaveBeenLastCalledWith('PH', '2026-09-10', '2026-09-23');
  });

  it('una semana de nómina exacta (jueves a miércoles) vuelve a ser «la semana», con su número', () => {
    crear(Permission.HR_ATTENDANCE_VER);
    est.elegirRango('2026-09-17', '2026-09-23');
    expect(est.rangoLibre()).toBeNull();
    expect(est.jueves()).toBe('2026-09-17');
    expect(ultimaAsistencia()).toMatchObject({ date_from: '2026-09-17', date_to: '2026-09-23' });
  });

  it('⛔ lo que no ha pasado no se pide: el rango se recorta a hoy y la flecha «siguiente» se apaga', () => {
    crear(Permission.HR_ATTENDANCE_VER);
    est.elegirRango('2026-10-03', '2026-10-20');
    expect(ultimaAsistencia()).toMatchObject({ date_from: '2026-10-03', date_to: '2026-10-07' });
    expect(est.alFinal()).toBe(true);
    est.moverSemana(7);                                    // no hay periodo más adelante
    expect(est.rangoLibre()).toEqual({ desde: '2026-10-03', hasta: '2026-10-07' });
  });

  it(`⛔ más de ${TOPE_DIAS_RANGO} días: se piden los últimos ${TOPE_DIAS_RANGO} (el servidor rechaza más) y se avisa`, () => {
    crear(Permission.HR_ATTENDANCE_VER);
    est.elegirRango('2026-01-01', '2026-10-07');
    const q = ultimaAsistencia()!;
    expect(diasDelRango(q.date_from, q.date_to)).toBe(TOPE_DIAS_RANGO);
    expect(q.date_to).toBe('2026-10-07');
    expect(est.rangoRecortado()).toBe(true);
    // uno dentro del tope no se recorta ni avisa
    est.elegirRango('2026-09-01', '2026-09-30');
    expect([est.rangoRecortado(), ultimaAsistencia()?.date_from]).toEqual([false, '2026-09-01']);
  });

  it('las flechas recorren el rango entero: 9 días atrás y 9 adelante', () => {
    crear(Permission.HR_ATTENDANCE_VER);
    est.elegirRango('2026-09-12', '2026-09-20');
    est.moverSemana(-7);
    expect(est.rangoLibre()).toEqual({ desde: '2026-09-03', hasta: '2026-09-11' });
    est.moverSemana(7);
    expect(est.rangoLibre()).toEqual({ desde: '2026-09-12', hasta: '2026-09-20' });
    // adelante hasta hoy: el largo se conserva y el final queda en hoy
    est.elegirRango('2026-09-25', '2026-10-03');
    est.moverSemana(7);
    expect(est.rangoLibre()).toEqual({ desde: '2026-09-29', hasta: '2026-10-07' });
  });

  it('elegir una semana, «Hoy» o «esta semana» sale del rango', () => {
    crear(Permission.HR_ATTENDANCE_VER);
    est.elegirRango('2026-01-01', '2026-10-07');
    est.irASemana('2026-09-17');
    expect([est.rangoLibre(), est.rangoRecortado(), est.jueves()]).toEqual([null, false, '2026-09-17']);
    est.elegirRango('2026-09-12', '2026-09-20');
    est.irA('hoy');
    expect([est.rangoLibre(), est.modoHoy()]).toEqual([null, true]);
    est.elegirRango('2026-09-12', '2026-09-20');
    est.irA('esta');
    expect([est.rangoLibre(), est.jueves()]).toEqual([null, '2026-10-01']);
  });

  it('el cierre de un rango nombra la PRIMERA semana terminada que sigue abierta, y cuántas faltan', () => {
    cierres = [];
    crear(Permission.HR_ATTENDANCE_VER, Permission.HR_INCIDENTS_CALIFICAR);
    est.elegirRango('2026-09-12', '2026-09-20');
    expect(est.cierreSemana()).toMatchObject({
      tono: 'warn', desde: '2026-09-10', link: 'Calificarlas',
      texto: '2 semanas de este rango terminaron y no están cerradas; la primera es la del jue 10 sep. En el rango falta calificar 2 incidencias.',
    });
    cierres = [cierre('2026-09-10')];
    est.refrescarIncidencias();
    expect(est.cierreSemana()).toMatchObject({ tono: 'warn', desde: '2026-09-17' });
    expect(est.cierreSemana()?.texto).toContain('La semana del jue 17 sep ya terminó y no está cerrada.');
    cierres = [cierre('2026-09-10'), cierre('2026-09-17')];
    est.refrescarIncidencias();
    expect(est.cierreSemana()).toMatchObject({ tono: 'mute', texto: 'Las 2 semanas terminadas de este rango están cerradas para prenómina.' });
  });

  it('un rango dentro de la semana en curso dice cuándo se podrá cerrar, como la semana de siempre', () => {
    crear(Permission.HR_ATTENDANCE_VER);
    est.elegirRango('2026-10-02', '2026-10-05');
    expect(est.semanasDelPeriodo()).toEqual(['2026-10-01']);
    expect(est.cierreSemana()).toMatchObject({ tono: 'curso', desde: '2026-10-01', texto: 'se puede cerrar desde el jue 8 oct' });
  });
});

describe('[RH.35.1] Asistencia · el rango en la pantalla', () => {
  let api: ReturnType<typeof apiFalsa>;
  const est = () => TestBed.inject(RhAsistenciaEstado);

  async function render(claves: string[], cierres: HrCierreDto[] = []) {
    api = apiFalsa(() => cierres);
    await TestBed.configureTestingModule({
      imports: [RhAsistenciaComponent],
      providers: [
        provideRouter([]),
        { provide: RhService, useValue: api },
        { provide: PermissionsService, useValue: permisos(...claves) },
        { provide: AuthService, useValue: authCon(...claves) },
      ],
    }).compileComponents();
    vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
    const fix = TestBed.createComponent(RhAsistenciaComponent);
    fix.detectChanges(); await fix.whenStable(); fix.detectChanges();
    return fix;
  }

  beforeEach(() => { vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(HOY); });
  afterEach(() => { vi.useRealTimers(); TestBed.resetTestingModule(); document.querySelectorAll('.p-popover').forEach((x) => x.remove()); });

  it('en el calendario se toca el primer día y el último: se ve ese rango, una columna por día', async () => {
    const fix = await render([Permission.HR_ATTENDANCE_VER]);
    const marco = fix.debugElement.query(By.directive(RhMarcoComponent)).componentInstance as RhMarcoComponent;
    const cal = { hide: vi.fn() } as never;
    marco.tocarCal([new Date(2026, 8, 12, 12), null], cal);         // el primero: todavía no pide nada
    expect(marco.primerDia()?.getDate()).toBe(12);
    expect(est().rangoLibre()).toBeNull();
    marco.tocarCal([new Date(2026, 8, 12, 12), new Date(2026, 8, 20, 12)], cal);
    expect(est().rangoLibre()).toEqual({ desde: '2026-09-12', hasta: '2026-09-20' });
    expect(marco.primerDia()).toBeNull();
    fix.detectChanges();
    const cmp = fix.componentInstance;
    expect(cmp.columnas().map((c) => c.fecha)).toEqual(
      ['2026-09-12', '2026-09-13', '2026-09-14', '2026-09-15', '2026-09-16', '2026-09-17', '2026-09-18', '2026-09-19', '2026-09-20']);
    expect(cmp.periodoTexto()).toBe('Del sáb 12 sep al dom 20 sep (9 días)');
    // el calendario pinta el rango elegido, no la semana
    const [ini, fin] = marco.rangoCal();
    expect([ini.getDate(), fin.getDate()]).toEqual([12, 20]);
  });

  it('con el primer día tocado: «Solo el …» pide ese día; «Su semana de nómina» abre la semana (lo de antes)', async () => {
    const fix = await render([Permission.HR_ATTENDANCE_VER]);
    const marco = fix.debugElement.query(By.directive(RhMarcoComponent)).componentInstance as RhMarcoComponent;
    const cal = { hide: vi.fn() } as never;
    marco.tocarCal([new Date(2026, 8, 15, 12), null], cal);
    marco.soloElDia(cal);
    expect(est().rangoLibre()).toEqual({ desde: '2026-09-15', hasta: '2026-09-15' });
    marco.tocarCal([new Date(2026, 8, 15, 12), null], cal);
    marco.suSemana(cal);
    expect([est().rangoLibre(), est().jueves()]).toEqual([null, '2026-09-10']);
  });

  it('«Cerrar semana» lleva a la primera semana terminada y abierta del rango', async () => {
    const fix = await render([Permission.HR_ATTENDANCE_VER, Permission.HR_PERIOD_CLOSE], [cierre('2026-09-10')]);
    const marco = fix.debugElement.query(By.directive(RhMarcoComponent)).componentInstance as RhMarcoComponent;
    est().elegirRango('2026-09-12', '2026-09-30');
    expect(marco.primario()).toMatchObject({ label: 'Cerrar semana', abrir: { desde: '2026-09-17' } });
  });
});

describe('[RH.35.1] Tolerancia · la bolsa en un rango de varias semanas', () => {
  beforeEach(() => { vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(HOY); });
  afterEach(() => { vi.useRealTimers(); TestBed.resetTestingModule(); });

  it('su tolerancia es 15 por cada semana que trae; con una semana, 15 como siempre; y se explica', async () => {
    const api = apiFalsa();
    await TestBed.configureTestingModule({
      imports: [RhToleranciaComponent],
      providers: [provideRouter([]), { provide: RhService, useValue: api },
        { provide: PermissionsService, useValue: permisos(Permission.HR_ATTENDANCE_VER) }],
    }).compileComponents();
    const fix = TestBed.createComponent(RhToleranciaComponent);
    const t = fix.componentInstance;
    const sem = persona().semanas[0];
    expect(t.tolerancia(persona())).toBe(15);
    expect(t.tolerancia(persona({ semanas: [sem, { ...sem, inicio: '2026-09-24' }, { ...sem, inicio: '2026-09-17' }] }))).toBe(45);
    const est = TestBed.inject(RhAsistenciaEstado);
    est.iniciar();
    est.elegirRango('2026-09-12', '2026-09-30');
    fix.detectChanges();
    expect(t.nSemanas()).toBe(3);
  });
});
