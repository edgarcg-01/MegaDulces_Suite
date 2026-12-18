import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter, ActivatedRoute, convertToParamMap } from '@angular/router';
import { NEVER, of, throwError, type Observable } from 'rxjs';
import { vi } from 'vitest';
import type { HrDiaAsistencia } from '@megadulces/contracts';
import { PermissionsService } from '../../../core/services/permissions.service';
import { AuthService } from '../../../core/services/auth.service';
import { Permission } from '../../../core/constants/permissions';
import { SITIOS, asistencia, authCon, dia, permisos, persona } from '../../../../testing/rh.fixture';
import { contextoDelDia } from '../incidencia-captura';
import { saldoParaElDia, salidasSinCapturar } from '../reporte-formato';
import { RhService } from '../rh.service';
import { RhAsistenciaComponent } from '../pages/rh-asistencia.component';

/**
 * `[RH.30.8]` Lo que la revisión del PR encontró en la lista «Salidas» y en el globo: el mismo saldo propuesto dos veces,
 * «leyendo» pintado como «no se pudo», y un cero en «Hoy» que no se puede medir.
 */
const HOY = '2026-10-07';
const temprano = (o: Partial<HrDiaAsistencia> = {}) => dia({ fecha: '2026-10-05', salida: '15:00', salidaAntesMin: 180, faltoPorSalirMin: 180, salidaEsperada: '18:00', ...o });
const con = (codigo: string, nombreCompleto: string, ...dias: HrDiaAsistencia[]) => persona({ codigo, nombreCompleto, semanas: [{ ...persona().semanas[0], dias }] });
const usoPendiente = (minutes: number, fecha = '2026-10-06') => ({ person_code: '2', incident_type: 'horas_extra', date_from: fecha, date_to: fecha, note: null, minutes });

describe('[RH.30.8] el saldo que queda para cada salida', () => {
  const datos = asistencia([con('2', 'Prueba Dos', temprano({ fecha: '2026-10-05' }), temprano({ fecha: '2026-10-02', faltoPorSalirMin: 60 }))]);
  it('⭐ dos salidas en la semana: la segunda propone lo que quedó de la primera, no el saldo entero', () => {
    const l = salidasSinCapturar(datos, HOY, [], new Map([['2', 120]]));
    expect(l.map((s) => [s.dia.fecha, s.saldoMin])).toEqual([['2026-10-02', 120], ['2026-10-05', 60]]);
  });
  it('⭐ el «Uso de horas extra» capturado que espera calificación ya está tomado', () => {
    const l = salidasSinCapturar(datos, HOY, [usoPendiente(100)], new Map([['2', 120]]));
    expect(l.map((s) => s.saldoMin)).toEqual([20, 0]);
  });
  it('el globo usa lo que le queda a ESE día; fuera de la lista, el saldo menos lo pendiente', () => {
    const l = salidasSinCapturar(datos, HOY, [], new Map([['2', 120]]));
    expect(saldoParaElDia(l, [], new Map([['2', 120]]), '2', '2026-10-05')).toBe(60);
    expect(saldoParaElDia(l, [usoPendiente(30)], new Map([['2', 120]]), '2', '2026-10-01')).toBe(90);
  });
  it('⛔ NEGATIVA — sin leer el saldo sigue siendo null, nunca cero', () => {
    expect(salidasSinCapturar(datos, HOY, [], null).map((s) => s.saldoMin)).toEqual([null, null]);
    expect(saldoParaElDia([], [], null, '2', '2026-10-05')).toBeNull();
  });
  it('⛔ NEGATIVA — «leyendo» no se dice como «no se pudo leer»', () => {
    expect(contextoDelDia(temprano(), '2026-10-05', HOY, { min: null, al: HOY, leyendo: true })).toContain('Todavía se lee su saldo');
    expect(contextoDelDia(temprano(), '2026-10-05', HOY, { min: null, al: HOY })).toContain('No se pudo leer su saldo');
  });
});

describe('[RH.30.8] la vista «Salidas» mientras carga, al fallar y en «Hoy»', () => {
  let fix: ComponentFixture<RhAsistenciaComponent>;
  let api: Record<string, ReturnType<typeof vi.fn>>;

  async function render(o: { incidencias?: () => Observable<unknown>; banco?: () => Observable<unknown> } = {}): Promise<HTMLElement> {
    const claves = [Permission.HR_ATTENDANCE_VER, Permission.HR_INCIDENTS_CAPTURAR];
    api = {
      sitios: vi.fn(() => of(SITIOS)),
      asistencia: vi.fn(() => of(asistencia([con('2', 'Prueba Con Saldo', temprano())]))),
      bancoHorasExtra: vi.fn(o.banco ?? (() => of({ personas: [{ codigo: '2', saldoMin: 600, ganadasMin: 600, usadasMin: 0 }] }))),
      estadoRelojes: vi.fn(() => of([])), nombresPorConfirmar: vi.fn(() => of({ filas: [], total: 0 })),
      incidencias: vi.fn(o.incidencias ?? (() => of([]))), estadoCierre: vi.fn(() => of([])), directorio: vi.fn(() => of([])),
      tiposIncidencia: vi.fn(() => of([{ tipo: 'horas_extra', etiqueta: 'Uso de horas extra', codigo: 'HE' }])),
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
  const otraVez = async () => { fix.detectChanges(); await fix.whenStable(); fix.detectChanges(); };
  beforeEach(() => { vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date(`${HOY}T18:00:00Z`)); });
  afterEach(() => { vi.useRealTimers(); TestBed.resetTestingModule(); });

  it('⛔ NEGATIVA — mientras llega lo que espera calificación: «leyendo», sin aviso rojo y sin lista (saldría lo ya capturado)', async () => {
    const el = await render({ incidencias: () => NEVER });
    expect(el.textContent).toContain('Leyendo lo que espera calificación');
    expect(el.querySelector('.rt-mal')).toBeNull();
    expect(el.querySelector('.rt-tabla')).toBeNull();
  });
  it('si la lectura falla, sí se dice en rojo', async () => {
    const el = await render({ incidencias: () => throwError(() => new Error('x')) });
    expect(el.querySelector('.rt-mal')?.textContent).toContain('No se pudo leer lo que espera calificación');
  });
  it('⛔ NEGATIVA — en «Hoy» no hay un cero: se dice que el día no termina y el contador no se pinta', async () => {
    const el = await render();
    fix.componentInstance.est.irA('hoy');
    await otraVez();
    expect(el.textContent).toContain('Hoy todavía no termina');
    expect(el.querySelector('.rt-vacio')?.textContent).not.toContain('Sin salidas tempranas');
    expect([...el.querySelectorAll('button')].find((b) => b.textContent?.includes('Salidas'))?.querySelector('.ra-ver-n')).toBeNull();
  });
  it('⭐ al recalcular la misma semana (después de capturar) se conserva el saldo hasta que llega el nuevo', async () => {
    let llamadas = 0;
    await render({ banco: () => (++llamadas === 1 ? of({ personas: [{ codigo: '2', saldoMin: 600, ganadasMin: 600, usadasMin: 0 }] }) : NEVER) });
    fix.componentInstance.est.asegurar(true);
    await otraVez();
    expect(llamadas).toBe(2);
    expect(fix.componentInstance.est.saldosHE()?.get('2')).toBe(600);
    expect(fix.componentInstance.est.saldosLeyendo()).toBe(true);
  });
});
