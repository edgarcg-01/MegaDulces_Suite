import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { registerLocaleData } from '@angular/common';
import localeEsMx from '@angular/common/locales/es-MX';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideRouter } from '@angular/router';
import type { DesgloseDeOperacion, OperacionDelReporte, ReporteDePagos } from '@megadulces/contracts';
import { AuthService } from '../../../core/services/auth.service';
import { PermissionsService } from '../../../core/services/permissions.service';
import { Permission } from '../../../core/constants/permissions';
import { LogisticaPagosViajesComponent } from './logistica-pagos-viajes.component';

/**
 * [EMB.SIN-TRIPULACION] En Embarques › Cerrar viajes (y Pagos de viaje) guardar la tripulación manda, como
 * condición, el chofer que la pantalla mostró (`?seen_driver_id=`). Antes, después de releer el reporte (por
 * guardar cargadores, ligar el mismo viaje, liberar o reabrir) el formulario seguía con el chofer de antes y
 * la pantalla lo mandaba como CAMBIO: la API lo aceptaba y la guía regresaba al chofer viejo, con su comisión.
 * Tras un 409, la pantalla relee, toma al chofer que quedó y dice quién es. Nombres y folios inventados.
 */
const o = (x: Partial<OperacionDelReporte>): OperacionDelReporte => ({
  sucursal: '06', guia: '0000107', fecha: '2026-12-20', paradas: 1, destinos: 'CLIENTE INVENTADO', tipo: 'cliente',
  chofer_kepler: 'CHOFER DE KEPLER INVENTADO', importe: 100, shipment_id: 's-y', shipment_folio: 'EMB-Y', guide_id: 'g-y', driver_id: 'd2',
  helper1_id: null, helper2_id: null, departure_time: null, arrival_time: null, overnight: false, cargadores: 0,
  faltan: ['horario', 'cargadores'], cajas: 10, sueltos: 0, tarifa_por_caja: 0.2, carga_total: 2, cargador_ids: [],
  comision_ruta: { chofer: 90, ayudante: 50, ruta: 'RUTA INVENTADA', sin_tarifa: [] }, chofer_kepler_id: 'k1', centro: null, sin_centro: null,
  renglones: [], repartido: 0, ...x,
});
/** La guía tiene chofer (d2) y le falta el horario. */
const CON_CHOFER = o({});
const reporteCon = (...operaciones: OperacionDelReporte[]): ReporteDePagos => ({
  corte: { desde: '2026-12-17', hasta: '2026-12-30', pago: '2027-01-01' },
  operaciones, fuera_de_alcance: 0, solo_tiempo_aire: 0,
  personas: [
    { id: 'd1', full_name: 'CHOFER ELEGIDO INVENTADO', roles: ['chofer'] }, { id: 'd2', full_name: 'CHOFER DE LA GUIA INVENTADO', roles: ['chofer'] },
    { id: 'd3', full_name: 'CHOFER DE OTRA PERSONA INVENTADO', roles: ['chofer'] }, { id: 'c1', full_name: 'CARGADOR INVENTADO', roles: ['cargador'] },
  ],
  leido_at: '2026-12-30T08:00:00.000Z',
});
const DESGLOSE: DesgloseDeOperacion = { sucursal: '06', guia: '0000107', cajas: 10, sueltos: 0, leido_at: '2026-12-30T08:00:00.000Z', documentos: [] };
const CAMBIADO = 'Otra persona acaba de cambiar al chofer de esta guía. Recarga y revisa la tripulación.';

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
  return { f, c: f.componentInstance, http: TestBed.inject(HttpTestingController) };
}
const reporte = (http: HttpTestingController) => http.expectOne((r) => r.method === 'GET' && r.url.endsWith('/logistics/trip-closure/reporte'));
const desglose = (http: HttpTestingController) => http.expectOne((r) => r.method === 'GET' && r.url.includes('/trip-closure/operaciones/'));
const post = (http: HttpTestingController, que: 'tripulacion' | 'complete') =>
  http.expectOne((r) => r.method === 'POST' && r.url.endsWith(`/guides/g-y/${que}`));
const conflicto = (message: string) => [{ message }, { status: 409, statusText: 'Conflict' }] as const;
const tick = () => new Promise((r) => setTimeout(r, 0));

function abrirCon(op: OperacionDelReporte) {
  const m = montar();
  reporte(m.http).flush(reporteCon(op));
  m.c.abrir(m.c.operaciones()[0]);
  desglose(m.http).flush(DESGLOSE);
  return m;
}

describe('[EMB.SIN-TRIPULACION] Cerrar viajes: guardar compara contra el chofer que se mostró', () => {
  beforeAll(() => registerLocaleData(localeEsMx));
  afterEach(() => TestBed.inject(HttpTestingController).verify());

  it('NEGATIVA: después de releer (guardar cargadores) con el chofer ya cambiado por otra persona, NO manda al chofer viejo como cambio; con el 409, toma al que quedó y lo dice', async () => {
    const { c, http } = abrirCon(CON_CHOFER);
    // Guardar cargadores relee el reporte: mientras, otra persona cambió al chofer a d3.
    c.cargadoresSel.set(['c1']);
    const carga = c.guardarCargadores(c.op()!);
    await tick();
    http.expectOne((r) => r.method === 'PUT' && r.url.endsWith('/trip-closure/shipments/s-y/cargadores')).flush({});
    await tick();
    reporte(http).flush(reporteCon({ ...CON_CHOFER, driver_id: 'd3', cargadores: 1, cargador_ids: ['c1'] }));
    await carga;
    expect(c.op()!.driver_id).toBe('d3');
    expect(c.chofer()).toBe('d2');

    // Guarda la tripulación sin tocar al chofer.
    const listo = c.guardarTripulacion(c.op()!);
    await tick();
    const p1 = post(http, 'tripulacion');
    expect(p1.request.body).toEqual({ helper1_id: null, helper2_id: null, extra_helper_ids: [] });
    expect(p1.request.params.get('seen_driver_id')).toBe('d2');
    p1.flush(...conflicto(CAMBIADO));
    await tick();
    reporte(http).flush(reporteCon({ ...CON_CHOFER, driver_id: 'd3', cargadores: 1, cargador_ids: ['c1'] }));
    await listo;
    expect(c.chofer()).toBe('d3');
    expect(c.choferVisto()).toBe('d3');
    expect(c.errorPeek()).toBe('Otra persona cambió al chofer a CHOFER DE OTRA PERSONA INVENTADO. Revísalo y vuelve a guardar.');

    // Al volver a guardar, va como visto el chofer que quedó, y sin cambio de chofer.
    const otra = c.guardarTripulacion(c.op()!);
    await tick();
    const p2 = post(http, 'tripulacion');
    expect(p2.request.body).toEqual({ helper1_id: null, helper2_id: null, extra_helper_ids: [] });
    expect(p2.request.params.get('seen_driver_id')).toBe('d3');
    p2.flush({ id: 'g-y', number: 'G', driver_id: 'd3', helper1_id: null, helper2_id: null, crew_saved_at: '2026-12-20T12:00:00.000Z' });
    await tick();
    reporte(http).flush(reporteCon({ ...CON_CHOFER, driver_id: 'd3', tripulacion_guardada_en: '2026-12-20T12:00:00.000Z' }));
    await otra;
    expect(c.errorPeek()).toBeNull();
  });

  it('NEGATIVA: al cerrar el viaje eligiendo a otro chofer, manda el visto; si otra persona ya puso a un tercero, el formulario lo toma y lo dice', async () => {
    const { c, http } = abrirCon(CON_CHOFER);
    c.elegirChofer('d1');
    c.salida.set(new Date(2026, 11, 20, 6, 0));
    c.llegada.set(new Date(2026, 11, 20, 15, 0));
    const listo = c.guardarTripulacion(c.op()!);
    await tick();
    const p = post(http, 'complete');
    expect(p.request.body).toEqual({ helper1_id: null, helper2_id: null, extra_helper_ids: [], departure_time: '06:00', arrival_time: '15:00', overnight: false, driver_id: 'd1' });
    expect(p.request.params.get('seen_driver_id')).toBe('d2');
    p.flush(...conflicto(CAMBIADO));
    await tick();
    reporte(http).flush(reporteCon({ ...CON_CHOFER, driver_id: 'd3' }));
    await listo;
    expect(c.chofer()).toBe('d3');
    expect(c.errorPeek()).toBe('Otra persona cambió al chofer a CHOFER DE OTRA PERSONA INVENTADO. Revísalo y vuelve a guardar.');
  });

  it('NEGATIVA: si otra persona quitó al chofer (409), el formulario queda sin chofer y pide elegirlo', async () => {
    const { c, http } = abrirCon(CON_CHOFER);
    const listo = c.guardarTripulacion(c.op()!);
    await tick();
    post(http, 'tripulacion').flush(...conflicto(CAMBIADO));
    await tick();
    reporte(http).flush(reporteCon(o({ driver_id: null, faltan: ['chofer', 'horario', 'cargadores'] })));
    await listo;
    expect(c.chofer()).toBeNull();
    expect(c.choferVisto()).toBeNull();
    expect(c.errorPeek()).toBe('Otra persona quitó al chofer de esta guía. Elígelo y vuelve a guardar.');
  });

  it('CONTROL: si otra persona ya cerró el viaje con otro chofer (409), el aviso es el de la API, no «vuelve a guardar»', async () => {
    const { c, http } = abrirCon(CON_CHOFER);
    const listo = c.guardarTripulacion(c.op()!);
    await tick();
    const cerrada = 'Esta guía ya tiene horario: la tripulación ya no se cambia aquí.';
    post(http, 'tripulacion').flush(...conflicto(cerrada));
    await tick();
    reporte(http).flush(reporteCon(o({ driver_id: 'd3', departure_time: '06:00', arrival_time: '15:00', faltan: ['cargadores'] })));
    await listo;
    expect(c.errorPeek()).toBe(cerrada);
  });

  it('CONTROL: cerrar el viaje sin conflicto deja como visto al chofer elegido', async () => {
    const { c, http } = abrirCon(CON_CHOFER);
    c.elegirChofer('d1');
    c.salida.set(new Date(2026, 11, 20, 6, 0));
    c.llegada.set(new Date(2026, 11, 20, 15, 0));
    const listo = c.guardarTripulacion(c.op()!);
    await tick();
    const p = post(http, 'complete');
    expect(p.request.params.get('seen_driver_id')).toBe('d2');
    p.flush({ id: 'g-y', number: 'G', driver_commission: 90, helper1_commission: 0, helper2_commission: 0, per_diem_total: 0 });
    await tick();
    reporte(http).flush(reporteCon(o({ driver_id: 'd1', departure_time: '06:00', arrival_time: '15:00', faltan: ['cargadores'] })));
    await listo;
    desglose(http).flush(DESGLOSE);
    expect(c.choferVisto()).toBe('d1');
    expect(c.errorPeek()).toBeNull();
  });

  it('CONTROL: un 409 por otro motivo (el pago ya está en un vale) deja el aviso de la API y lo que la persona eligió', async () => {
    const { c, http } = abrirCon(CON_CHOFER);
    c.elegirChofer('d1');
    const listo = c.guardarTripulacion(c.op()!);
    await tick();
    const vale = 'El pago de este viaje al chofer ya está en el vale VALE-INVENTADO-7: para cambiar al chofer, primero hay que rechazar ese vale.';
    post(http, 'tripulacion').flush(...conflicto(vale));
    await tick();
    reporte(http).flush(reporteCon(CON_CHOFER));
    await listo;
    expect(c.errorPeek()).toBe(vale);
    expect(c.chofer()).toBe('d1');
    expect(c.choferVisto()).toBe('d2');
  });

  it('CONTROL: guardar sin conflicto deja como visto al chofer que quedó; la guía sin chofer manda el visto vacío', async () => {
    const { c, http } = abrirCon(o({ driver_id: null, faltan: ['chofer', 'horario', 'cargadores'] }));
    c.elegirChofer('d1');
    const listo = c.guardarTripulacion(c.op()!);
    await tick();
    const p = post(http, 'tripulacion');
    expect(p.request.params.has('seen_driver_id')).toBe(true);
    expect(p.request.params.get('seen_driver_id')).toBe('');
    expect(p.request.body).toEqual({ helper1_id: null, helper2_id: null, extra_helper_ids: [], driver_id: 'd1' });
    p.flush({ id: 'g-y', number: 'G', driver_id: 'd1', helper1_id: null, helper2_id: null, crew_saved_at: '2026-12-20T12:00:00.000Z' });
    await tick();
    reporte(http).flush(reporteCon(o({ driver_id: 'd1' })));
    await listo;
    expect(c.choferVisto()).toBe('d1');
    expect(c.errorPeek()).toBeNull();
  });

  it('CONTROL: un error que no es 409 no relee el reporte y dice el aviso de la API', async () => {
    const { c, http } = abrirCon(CON_CHOFER);
    const listo = c.guardarTripulacion(c.op()!);
    await tick();
    post(http, 'tripulacion').flush({ message: 'La persona elegida no está activa.' }, { status: 400, statusText: 'Bad Request' });
    await listo;
    http.expectNone((r) => r.url.endsWith('/logistics/trip-closure/reporte'));
    expect(c.errorPeek()).toBe('La persona elegida no está activa.');
    expect(c.choferVisto()).toBe('d2');
  });
});
