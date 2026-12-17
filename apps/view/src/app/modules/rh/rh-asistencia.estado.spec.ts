import { TestBed } from '@angular/core/testing';
import { NEVER, of, throwError } from 'rxjs';
import { vi } from 'vitest';
import { PermissionsService } from '../../core/services/permissions.service';
import { Permission } from '../../core/constants/permissions';
import { RhService } from './rh.service';
import { RhAsistenciaEstado } from './rh-asistencia.estado';
import { SITIOS, asistencia, permisos, persona } from '../../../testing/rh.fixture';

/**
 * `[RH.1.7c]` Lo que comparten las pestañas. Lo que se defiende: el periodo es la semana de nómina recortada a hoy,
 * cambiar de pestaña NO vuelve a pedir el cálculo, y los atajos son los de Mega Talento (Hoy, Esta semana, Semana
 * pasada) sin dejar avanzar a una semana que no ha empezado.
 */
describe('[RH.1.7c] RhAsistenciaEstado', () => {
  let est: RhAsistenciaEstado;
  let api: Record<string, ReturnType<typeof vi.fn>>;

  function crear(...claves: string[]) {
    api = {
      sitios: vi.fn(() => of(SITIOS)),
      asistencia: vi.fn(() => of(asistencia([persona()]))),
      estadoRelojes: vi.fn(() => of([])),
      bancoHorasExtra: vi.fn(() => of({ personas: [] })),
      // [RH.14] Lo que la pantalla lee del padrón: vacío, para que no cambie lo que prueba este archivo.
      nombresPorConfirmar: vi.fn(() => of({ filas: [], total: 0 })),
      posiblesBajas: vi.fn(() => of({ site_code: '', dias: 31, filas: [], explicadas: [] })),
      fichaPersona: vi.fn(() => of(null)),
      catalogosFicha: vi.fn(() => of({ departamentos: [], puestos: [], sucursales: [] })),
      incidencias: vi.fn(() => of([{ id: '1' }, { id: '2' }])),
      estadoCierre: vi.fn(() => of([])),
      directorio: vi.fn(() => of([])),
    };
    TestBed.configureTestingModule({
      providers: [{ provide: RhService, useValue: api }, { provide: PermissionsService, useValue: permisos(...claves) }],
    });
    est = TestBed.inject(RhAsistenciaEstado);
  }

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    // Miércoles 7-oct-2026: la semana de nómina abrió el jueves 1.
    vi.setSystemTime(new Date('2026-10-07T18:00:00Z'));
  });
  afterEach(() => { vi.useRealTimers(); TestBed.resetTestingModule(); });

  it('arranca en el primer sitio ACTIVO con la semana de jueves a hoy', () => {
    crear(Permission.HR_ATTENDANCE_VER);
    est.iniciar();
    expect(est.sitio()).toBe('PH');
    expect(api['asistencia']).toHaveBeenCalledWith({ site_code: 'PH', date_from: '2026-10-01', date_to: '2026-10-07', only_promoters: false });
    expect(est.atajo()).toBe('esta');
  });

  it('⛔ [RH.14.8] otra semana u otro grupo: lo de antes NO queda pintado mientras llega lo nuevo; recalcular lo mismo sí lo conserva', () => {
    crear(Permission.HR_ATTENDANCE_VER);
    est.iniciar();
    expect(est.datos()).not.toBeNull();
    api['asistencia'].mockReturnValue(NEVER);       // la respuesta nueva no llega todavía
    est.asegurar(true);                              // misma clave (p. ej. después de guardar un horario)
    expect(est.datos()).not.toBeNull();
    est.moverSemana(-7);                             // otra semana: la etiqueta cambia ya, los datos viejos se van
    expect(est.datos()).toBeNull();
    api['asistencia'].mockReturnValue(of(asistencia([persona()])));
    est.moverSemana(7);
    expect(est.datos()).not.toBeNull();
    api['asistencia'].mockReturnValue(NEVER);
    est.setPromotoras(true);
    expect(est.datos()).toBeNull();
  });

  it('⭐ cambiar de pestaña no vuelve a pedir el cálculo (misma plaza, mismo periodo)', () => {
    crear(Permission.HR_ATTENDANCE_VER);
    est.iniciar();
    est.iniciar();
    est.asegurar();
    expect(api['asistencia']).toHaveBeenCalledTimes(1);
    est.asegurar(true);
    expect(api['asistencia']).toHaveBeenCalledTimes(2);
  });

  it('atajos: hoy, semana pasada; y ⛔ no avanza a una semana que no ha empezado', () => {
    crear(Permission.HR_ATTENDANCE_VER);
    est.iniciar();
    est.irA('hoy');
    expect(est.rango()).toEqual({ desde: '2026-10-07', hasta: '2026-10-07' });
    est.irA('pasada');
    expect(est.rango()).toEqual({ desde: '2026-09-24', hasta: '2026-09-30' });
    expect(est.atajo()).toBe('pasada');
    est.moverSemana(7);
    est.moverSemana(7);
    expect(est.jueves()).toBe('2026-10-01');
  });

  it('cambiar de plaza limpia los filtros', () => {
    crear(Permission.HR_ATTENDANCE_VER);
    est.iniciar();
    est.departamentos.set(['SISTEMAS']);
    est.elegidas.set(['101']);
    est.buscar.set('ana');
    est.setSitio('CEDIS');
    // [RH.13.5] Las personas sueltas son de ESTA plaza: el #101 de aquí no es el #101 de allá.
    expect([est.departamentos(), est.elegidas(), est.buscar()]).toEqual([[], [], '']);
    expect(api['asistencia']).toHaveBeenLastCalledWith(expect.objectContaining({ site_code: 'CEDIS' }));
  });

  it('el contador de Incidencias sale de las capturadas de la semana', () => {
    crear(Permission.HR_ATTENDANCE_VER);
    est.iniciar();
    expect(api['incidencias']).toHaveBeenCalledWith({ site_code: 'PH', date_from: '2026-10-01', date_to: '2026-10-07', statuses: 'capturada' });
    expect(est.pendientes()).toBe(2);
  });

  it('⛔ sin permiso para ver incidencias no se pide nada ni se pinta un cero', () => {
    crear(Permission.HR_DEVICES_GESTIONAR);
    est.iniciar();
    expect(api['incidencias']).not.toHaveBeenCalled();
    expect(est.pendientes()).toBeNull();
  });

  it('elegir a alguien de otra plaza: va a su plaza y deja su ficha pendiente', () => {
    crear(Permission.HR_ATTENDANCE_VER);
    est.iniciar();
    est.irAPersona({ site_code: 'CEDIS', site_name: 'CEDIS', codigo: '77', nombre: 'Prueba', departamento: null, ligado: true, promotora: false });
    expect([est.sitio(), est.fichaPendiente()]).toEqual(['CEDIS', '77']);
    expect(api['asistencia']).toHaveBeenLastCalledWith(expect.objectContaining({ site_code: 'CEDIS' }));
  });

  it('⛔ en una sucursal sin hora límite, la pestaña Tolerancia no lleva número', () => {
    crear(Permission.HR_ATTENDANCE_VER);
    api['asistencia'].mockReturnValue(of({ ...asistencia([persona({ retardoRealMin: 9 })]), mideRetardo: false }));
    est.iniciar();
    expect(est.nRebasados()).toBeNull();
    est.datos.set(asistencia([persona({ retardoRealMin: 9 })]));
    expect(est.nRebasados()).toBe(1);
  });

  it('el directorio se baja una sola vez', () => {
    crear(Permission.HR_ATTENDANCE_VER);
    est.cargarDirectorio();
    est.cargarDirectorio();
    expect(api['directorio']).toHaveBeenCalledTimes(1);
  });

  describe('[RH.30.1] «Actualizar» trae a quien llegó después al buscador de todas las plazas', () => {
    const ana = { site_code: 'PH', codigo: '1', nombre: 'PRUEBA UNO' };
    const nueva = { site_code: 'PH', codigo: '2', nombre: 'PRUEBA DOS' };

    it('⭐ vuelve a leer el directorio y recalcula la asistencia', () => {
      crear(Permission.HR_ATTENDANCE_VER);
      api['directorio'].mockReturnValueOnce(of([ana])).mockReturnValueOnce(of([ana, nueva]));
      est.iniciar();
      est.cargarDirectorio();
      est.actualizar();
      expect(est.directorio()?.map((p) => p.codigo)).toEqual(['1', '2']);
      expect(api['asistencia']).toHaveBeenCalledTimes(2);
    });

    it('si nadie ha buscado todavía, no lo pide', () => {
      crear(Permission.HR_ATTENDANCE_VER);
      est.iniciar();
      est.actualizar();
      expect(api['directorio']).not.toHaveBeenCalled();
    });

    it('⛔ si la relectura falla, conserva la lista anterior y no declara error', () => {
      crear(Permission.HR_ATTENDANCE_VER);
      api['directorio'].mockReturnValueOnce(of([ana])).mockReturnValueOnce(throwError(() => ({ status: 500 })));
      est.iniciar();
      est.cargarDirectorio();
      est.actualizar();
      expect(est.directorio()?.map((p) => p.codigo)).toEqual(['1']);
      expect(est.directorioError()).toBe(false);
    });

    it('si la primera lectura había fallado, «Actualizar» la reintenta y quita el error', () => {
      crear(Permission.HR_ATTENDANCE_VER);
      api['directorio'].mockReturnValueOnce(throwError(() => ({ status: 500 }))).mockReturnValueOnce(of([ana]));
      est.iniciar();
      est.cargarDirectorio();
      expect(est.directorioError()).toBe(true);
      est.actualizar();
      expect(est.directorioError()).toBe(false);
      expect(est.directorio()).toHaveLength(1);
    });
  });

  // Prod el 2026-11-11: 0 plazas (el corte de asistencia no ha ocurrido) y seis pestañas pintaban «nadie faltó».
  describe('⭐ sinPlazas: sólo cuando se LEYÓ y no hay ninguna activa', () => {
    it('sin plazas activas → sinPlazas, y no se pide ningún cálculo', () => {
      crear(Permission.HR_ATTENDANCE_VER);
      api['sitios'].mockReturnValue(of(SITIOS.map((s) => ({ ...s, is_active: false }))));
      expect(est.sinPlazas()).toBe(false);   // antes de leer: todavía no se sabe
      est.iniciar();
      expect(est.sinPlazas()).toBe(true);
      expect(api['asistencia']).not.toHaveBeenCalled();
    });

    it('⛔ no poder leer las plazas NO es «no hay plazas»', () => {
      crear(Permission.HR_ATTENDANCE_VER);
      api['sitios'].mockReturnValue(throwError(() => ({ status: 403 })));
      est.iniciar();
      expect(est.sinPlazas()).toBe(false);
      expect(est.error()).not.toBeNull();
    });

    it('con plazas activas → no', () => {
      crear(Permission.HR_ATTENDANCE_VER);
      est.iniciar();
      expect(est.sinPlazas()).toBe(false);
    });
  });
});
