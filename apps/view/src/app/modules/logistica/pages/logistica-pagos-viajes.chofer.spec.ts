import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { registerLocaleData } from '@angular/common';
import localeEsMx from '@angular/common/locales/es-MX';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideRouter } from '@angular/router';
import { Select } from 'primeng/select';
import type { DesgloseDeOperacion, OperacionDelReporte, ReporteDePagos } from '@megadulces/contracts';
import { AuthService } from '../../../core/services/auth.service';
import { PermissionsService } from '../../../core/services/permissions.service';
import { Permission } from '../../../core/constants/permissions';
import { LogisticaPagosViajesComponent } from './logistica-pagos-viajes.component';

/**
 * [EMB.SIN-TRIPULACION] En Pagos de viaje (y en Embarques › Cerrar viajes, que es la misma pantalla)
 * el chofer se ELIGE del padrón: el que escribió Kepler no se toma solo ni queda fijo, y el de la guía
 * se puede cambiar mientras falte el horario. Nombres, folios y montos inventados.
 */
const o = (x: Partial<OperacionDelReporte>): OperacionDelReporte => ({
  sucursal: '06', guia: '0000102', fecha: '2026-12-20', paradas: 1, destinos: 'CLIENTE INVENTADO', tipo: 'cliente',
  chofer_kepler: 'CHOFER DE KEPLER INVENTADO', importe: 100, shipment_id: 's-x', shipment_folio: 'EMB-X', guide_id: 'g-x', driver_id: null,
  helper1_id: null, helper2_id: null, departure_time: null, arrival_time: null, overnight: false, cargadores: 0,
  faltan: ['chofer', 'horario', 'cargadores'], cajas: 10, sueltos: 0, tarifa_por_caja: 0.2, carga_total: 2, cargador_ids: [],
  comision_ruta: { chofer: 90, ayudante: 50, ruta: 'RUTA INVENTADA', sin_tarifa: [] }, chofer_kepler_id: 'k1', centro: null, sin_centro: null,
  renglones: [], repartido: 0, ...x,
});
/** La guía nació sin tripulación; Kepler escribió a k1, que sí está en el padrón activo. */
const SIN_CHOFER = o({});
/** La guía ya tiene chofer (d2), sin horario. */
const CON_CHOFER = o({ guia: '0000103', guide_id: 'g-y', shipment_id: 's-y', driver_id: 'd2', faltan: ['horario', 'cargadores'] });
const reporteCon = (...operaciones: OperacionDelReporte[]): ReporteDePagos => ({
  corte: { desde: '2026-12-17', hasta: '2026-12-30', pago: '2027-01-01' },
  operaciones, fuera_de_alcance: 0, solo_tiempo_aire: 0,
  personas: [
    { id: 'k1', full_name: 'CHOFER DE KEPLER INVENTADO', roles: ['chofer'] }, { id: 'd1', full_name: 'CHOFER ELEGIDO INVENTADO', roles: ['chofer'] },
    { id: 'd2', full_name: 'CHOFER DE LA GUIA INVENTADO', roles: ['chofer'] }, { id: 'a1', full_name: 'AYUDANTE INVENTADO', roles: ['ayudante'] },
  ],
  leido_at: '2026-12-30T08:00:00.000Z',
});
const DESGLOSE: DesgloseDeOperacion = { sucursal: '06', guia: '0000102', cajas: 10, sueltos: 0, leido_at: '2026-12-30T08:00:00.000Z', documentos: [] };

function montar() {
  TestBed.configureTestingModule({
    imports: [LogisticaPagosViajesComponent],
    providers: [
      provideHttpClient(), provideHttpClientTesting(), provideRouter([]),
      { provide: AuthService, useValue: { user: signal({ permissions: { [Permission.LOGISTICS_PAGOS_GESTIONAR]: true } }) } },
      { provide: PermissionsService, useValue: { isAdmin: () => false } },
    ],
  });
  const f = TestBed.createComponent(LogisticaPagosViajesComponent);
  return { f, c: f.componentInstance, http: TestBed.inject(HttpTestingController), el: f.nativeElement as HTMLElement };
}
const reporte = (http: HttpTestingController) => http.expectOne((r) => r.method === 'GET' && r.url.endsWith('/logistics/trip-closure/reporte'));
const desglose = (http: HttpTestingController) => http.expectOne((r) => r.method === 'GET' && r.url.includes('/trip-closure/operaciones/'));
const tick = () => new Promise((r) => setTimeout(r, 0));
/** El selector de chofer del formulario de tripulación, si se pintó. */
const selectorDeChofer = (f: ReturnType<typeof montar>['f']) =>
  f.debugElement.queryAll(By.directive(Select)).find((d) => (d.componentInstance as Select).inputId() === 'pv-chofer') ?? null;

describe('[EMB.SIN-TRIPULACION] Pagos de viaje: el chofer se elige del padrón', () => {
  beforeAll(() => registerLocaleData(localeEsMx));
  afterEach(() => TestBed.inject(HttpTestingController).verify());

  it('con el chofer de Kepler en el padrón, el chofer se ELIGE: hay selector, no «(viene de Kepler)», y falta elegirlo', async () => {
    const { c, f, http, el } = montar();
    reporte(http).flush(reporteCon(SIN_CHOFER));
    c.abrir(c.operaciones()[0]);
    desglose(http).flush(DESGLOSE);
    f.detectChanges();
    expect(el.textContent).not.toContain('viene de Kepler');
    expect(selectorDeChofer(f)).not.toBeNull();
    expect(c.chofer()).toBeNull();
    c.salida.set(new Date(2026, 11, 20, 6, 0));
    c.llegada.set(new Date(2026, 11, 20, 15, 0));
    expect(c.erroresTripulacion(c.op()!)).toContain('Elige al chofer.');
    await c.guardarTripulacion(c.op()!);
    http.expectNone((r) => r.method === 'POST');
  });

  it('la guía con chofer lo trae ya elegido en el selector, y se puede cambiar', () => {
    const { c, f, http, el } = montar();
    reporte(http).flush(reporteCon(CON_CHOFER));
    c.abrir(c.operaciones()[0]);
    desglose(http).flush(DESGLOSE);
    f.detectChanges();
    expect(el.textContent).not.toContain('viene de Kepler');
    const sel = selectorDeChofer(f);
    expect(sel).not.toBeNull();
    expect(c.chofer()).toBe('d2');
    sel!.triggerEventHandler('ngModelChange', 'd1');
    expect(c.chofer()).toBe('d1');
  });

  it('cambiar al chofer de la guía al salir manda al nuevo chofer', async () => {
    const { c, http } = montar();
    reporte(http).flush(reporteCon(CON_CHOFER));
    c.abrir(c.operaciones()[0]);
    desglose(http).flush(DESGLOSE);
    c.chofer.set('d1');
    c.ayudante1.set('a1');
    expect(c.erroresTripulacion(c.op()!)).toEqual([]);
    const listo = c.guardarTripulacion(c.op()!);
    await tick();
    const post = http.expectOne((r) => r.method === 'POST' && r.url.endsWith('/guides/g-y/tripulacion'));
    expect(post.request.body).toEqual({ helper1_id: 'a1', helper2_id: null, extra_helper_ids: [], driver_id: 'd1' });
    post.flush({ id: 'g-y', number: 'G', driver_id: 'd1', helper1_id: 'a1', helper2_id: null, crew_saved_at: '2026-12-20T12:00:00.000Z' });
    await tick();
    reporte(http).flush(reporteCon({ ...CON_CHOFER, driver_id: 'd1', helper1_id: 'a1', tripulacion_guardada_en: '2026-12-20T12:00:00.000Z' }));
    await listo;
    expect(c.errorPeek()).toBeNull();
  });

  it('cambiar al chofer de la guía al cerrar el viaje manda al nuevo chofer', async () => {
    const { c, http } = montar();
    reporte(http).flush(reporteCon(CON_CHOFER));
    c.abrir(c.operaciones()[0]);
    desglose(http).flush(DESGLOSE);
    c.chofer.set('d1');
    c.salida.set(new Date(2026, 11, 20, 6, 0));
    c.llegada.set(new Date(2026, 11, 20, 15, 0));
    const listo = c.guardarTripulacion(c.op()!);
    await tick();
    const post = http.expectOne((r) => r.method === 'POST' && r.url.endsWith('/guides/g-y/complete'));
    expect(post.request.body).toEqual({ helper1_id: null, helper2_id: null, extra_helper_ids: [], departure_time: '06:00', arrival_time: '15:00', overnight: false, driver_id: 'd1' });
    post.flush({ id: 'g-y', number: 'G', driver_commission: 90, helper1_commission: 0, helper2_commission: 0, per_diem_total: 80 });
    await tick();
    reporte(http).flush(reporteCon({ ...CON_CHOFER, driver_id: 'd1', departure_time: '06:00', arrival_time: '15:00', faltan: ['cargadores'] }));
    await listo;
    desglose(http).flush(DESGLOSE);
    expect(c.avisoPeek()).toContain('viaje cerrado');
    expect(c.avisoPeek()).not.toContain('Kepler');
    expect(c.errorPeek()).toBeNull();
  });

  it('al elegir otro chofer, los ayudantes sugeridos (los del viaje anterior del chofer de la guía) se quitan', () => {
    const SUGERIDA = o({ ...CON_CHOFER, tripulacion_sugerida: { helper1_id: 'a1', helper2_id: null, fecha: '2026-12-18', guia: '0000099' } });
    const { c, f, http } = montar();
    reporte(http).flush(reporteCon(SUGERIDA));
    c.abrir(c.operaciones()[0]);
    desglose(http).flush(DESGLOSE);
    f.detectChanges();
    expect(c.ayudante1()).toBe('a1');
    selectorDeChofer(f)!.triggerEventHandler('ngModelChange', 'd1');
    expect(c.chofer()).toBe('d1');
    expect(c.ayudante1()).toBeNull();
    expect(c.sugeridaVigente()).toBeNull();
  });

  it('CONTROL: volver a elegir al mismo chofer de la guía conserva los ayudantes sugeridos', () => {
    const SUGERIDA = o({ ...CON_CHOFER, tripulacion_sugerida: { helper1_id: 'a1', helper2_id: null, fecha: '2026-12-18', guia: '0000099' } });
    const { c, f, http } = montar();
    reporte(http).flush(reporteCon(SUGERIDA));
    c.abrir(c.operaciones()[0]);
    desglose(http).flush(DESGLOSE);
    f.detectChanges();
    selectorDeChofer(f)!.triggerEventHandler('ngModelChange', 'd2');
    expect(c.ayudante1()).toBe('a1');
    expect(c.sugeridaVigente()).not.toBeNull();
  });

  it('NEGATIVA: el chofer elegido no puede ir también como ayudante', () => {
    const { c, http } = montar();
    reporte(http).flush(reporteCon(SIN_CHOFER));
    c.abrir(c.operaciones()[0]);
    desglose(http).flush(DESGLOSE);
    c.chofer.set('d1');
    c.ayudante1.set('d1');
    expect(c.erroresTripulacion(c.op()!)).toContain('Una persona no puede ir dos veces en el mismo viaje.');
  });
});
