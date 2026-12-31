import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { registerLocaleData } from '@angular/common';
import localeEsMx from '@angular/common/locales/es-MX';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideRouter } from '@angular/router';
import { Select } from 'primeng/select';
import type { DesgloseDeOperacion, OperacionDelReporte, PersonaDelPadron, ReporteDePagos } from '@megadulces/contracts';
import { AuthService } from '../../../core/services/auth.service';
import { PermissionsService } from '../../../core/services/permissions.service';
import { Permission } from '../../../core/constants/permissions';
import { LogisticaPagosViajesComponent } from './logistica-pagos-viajes.component';

/**
 * [EMB.SIN-TRIPULACION] En Embarques › Cerrar viajes (y Pagos de viaje, que es la misma pantalla) el
 * viaje es del chofer que eligió Logística:
 *  - el selector de chofer sólo lista choferes, como Guías › Completar;
 *  - el filtro «Persona» y la búsqueda ya no le dan al chofer que escribió Kepler un viaje que la guía
 *    le asignó a otro (sin chofer en la guía, siguen saliendo por él, como dice «Quién fue»);
 *  - lo que ya se guardó deja de ser sugerencia: cambiar al chofer después no borra a los ayudantes.
 * Nombres, folios y montos inventados.
 */
const o = (x: Partial<OperacionDelReporte>): OperacionDelReporte => ({
  sucursal: '06', guia: '0000104', fecha: '2026-12-20', paradas: 1, destinos: 'CLIENTE INVENTADO', tipo: 'cliente',
  chofer_kepler: 'CHOFER DE KEPLER INVENTADO', importe: 100, shipment_id: 's-z', shipment_folio: 'EMB-Z', guide_id: 'g-z', driver_id: null,
  helper1_id: null, helper2_id: null, departure_time: null, arrival_time: null, overnight: false, cargadores: 0,
  faltan: ['chofer', 'horario', 'cargadores'], cajas: 10, sueltos: 0, tarifa_por_caja: 0.2, carga_total: 2, cargador_ids: [],
  comision_ruta: { chofer: 90, ayudante: 50, ruta: 'RUTA INVENTADA', sin_tarifa: [] }, chofer_kepler_id: 'k1', centro: null, sin_centro: null,
  renglones: [], repartido: 0, ...x,
});
/** Kepler escribió a k1; la guía todavía no tiene chofer. */
const SIN_CHOFER = o({ guia: '0000105', guide_id: 'g-s', shipment_id: 's-s' });
/** Kepler escribió a k1, pero Logística eligió a d1 (sin horario todavía). */
const ELEGIDO = o({ driver_id: 'd1', faltan: ['horario', 'cargadores'] });
/** Guía que nació antes de este cambio con el chofer de Kepler (k1) y la sugerencia de su viaje anterior. */
const CON_SUGERENCIA = o({
  guia: '0000106', guide_id: 'g-v', shipment_id: 's-v', driver_id: 'k1', faltan: ['horario', 'cargadores'],
  tripulacion_sugerida: { helper1_id: 'a1', helper2_id: null, fecha: '2026-12-18', guia: '0000099' },
});
const PERSONAS: PersonaDelPadron[] = [
  { id: 'k1', full_name: 'CHOFER DE KEPLER INVENTADO', roles: ['chofer'] }, { id: 'd1', full_name: 'CHOFER ELEGIDO INVENTADO', roles: ['chofer'] },
  { id: 'a1', full_name: 'AYUDANTE INVENTADO', roles: ['ayudante'] }, { id: 'c1', full_name: 'CARGADOR INVENTADO', roles: ['cargador'] },
];
const reporteCon = (...operaciones: OperacionDelReporte[]): ReporteDePagos => ({
  corte: { desde: '2026-12-17', hasta: '2026-12-30', pago: '2027-01-01' },
  operaciones, fuera_de_alcance: 0, solo_tiempo_aire: 0, personas: PERSONAS, leido_at: '2026-12-30T08:00:00.000Z',
});
const DESGLOSE: DesgloseDeOperacion = { sucursal: '06', guia: '0000104', cajas: 10, sueltos: 0, leido_at: '2026-12-30T08:00:00.000Z', documentos: [] };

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
const tick = () => new Promise((r) => setTimeout(r, 0));
/** Las personas que ofrece un selector del formulario de tripulación. */
const opcionesDe = (f: ReturnType<typeof montar>['f'], inputId: string): string[] => {
  const d = f.debugElement.queryAll(By.directive(Select)).find((x) => (x.componentInstance as Select).inputId() === inputId);
  if (!d) throw new Error(`No se pintó el selector ${inputId}`);
  return ((d.componentInstance as Select).options() ?? []).map((p) => (p as PersonaDelPadron).id);
};

describe('[EMB.SIN-TRIPULACION] Cerrar viajes: el viaje es del chofer que eligió Logística', () => {
  beforeAll(() => registerLocaleData(localeEsMx));
  afterEach(() => TestBed.inject(HttpTestingController).verify());

  it('NEGATIVA: el selector de chofer sólo lista choferes; ayudantes y cargadores, no', () => {
    const { c, f, http } = montar();
    reporte(http).flush(reporteCon(ELEGIDO));
    c.abrir(c.operaciones()[0]);
    desglose(http).flush(DESGLOSE);
    f.detectChanges();
    const choferes = opcionesDe(f, 'pv-chofer');
    expect(choferes).toEqual(expect.arrayContaining(['k1', 'd1']));
    expect(choferes).not.toContain('a1');
    expect(choferes).not.toContain('c1');
    // CONTROL: los ayudantes se siguen eligiendo de todo el padrón.
    expect(opcionesDe(f, 'pv-ay1')).toEqual(expect.arrayContaining(['a1', 'c1', 'd1', 'k1']));
  });

  it('si la guía ya trae a alguien sin el papel de chofer, sale en el selector: muestra a quien de verdad está en la guía', () => {
    const { c, f, http } = montar();
    reporte(http).flush(reporteCon(o({ driver_id: 'a1', faltan: ['horario', 'cargadores'] })));
    c.abrir(c.operaciones()[0]);
    desglose(http).flush(DESGLOSE);
    f.detectChanges();
    const choferes = opcionesDe(f, 'pv-chofer');
    expect(choferes).toContain('a1');
    expect(choferes).not.toContain('c1');
    expect(c.chofer()).toBe('a1');
  });

  it('NEGATIVA: con el chofer elegido, el filtro «Persona» y la búsqueda ya no le dan el viaje al chofer de Kepler', () => {
    const { c, http } = montar();
    reporte(http).flush(reporteCon(ELEGIDO));
    c.vista.set('todas');
    c.personaFiltro.set('k1');
    expect(c.filtrados().map((x) => x.guia)).toEqual([]);
    c.personaFiltro.set('d1');
    expect(c.filtrados().map((x) => x.guia)).toEqual(['0000104']);
    c.personaFiltro.set(null);
    const personas = c.personasFiltro().map((p) => p.value);
    expect(personas).toContain('d1');
    expect(personas).not.toContain('k1');
    c.busqueda.set('chofer de kepler');
    expect(c.filtrados().map((x) => x.guia)).toEqual([]);
    c.busqueda.set('chofer elegido');
    expect(c.filtrados().map((x) => x.guia)).toEqual(['0000104']);
  });

  it('CONTROL: sin chofer en la guía, el viaje sigue saliendo por el chofer de Kepler, como dice «Quién fue»', () => {
    const { c, http } = montar();
    reporte(http).flush(reporteCon(SIN_CHOFER));
    c.vista.set('todas');
    c.personaFiltro.set('k1');
    expect(c.filtrados().map((x) => x.guia)).toEqual(['0000105']);
    c.personaFiltro.set(null);
    c.busqueda.set('chofer de kepler');
    expect(c.filtrados().map((x) => x.guia)).toEqual(['0000105']);
  });

  it('NEGATIVA: después de guardar la tripulación sugerida, cambiar al chofer no borra a los ayudantes que ya se guardaron', async () => {
    const { c, http } = montar();
    reporte(http).flush(reporteCon(CON_SUGERENCIA));
    c.abrir(c.operaciones()[0]);
    desglose(http).flush(DESGLOSE);
    expect(c.ayudante1()).toBe('a1');
    expect(c.sugeridaVigente()).not.toBeNull();

    const primera = c.guardarTripulacion(c.op()!);
    await tick();
    const p1 = http.expectOne((r) => r.method === 'POST' && r.url.endsWith('/guides/g-v/tripulacion'));
    expect(p1.request.body).toEqual({ helper1_id: 'a1', helper2_id: null, extra_helper_ids: [] });
    p1.flush({ id: 'g-v', number: 'G', driver_id: 'k1', helper1_id: 'a1', helper2_id: null, crew_saved_at: '2026-12-20T12:00:00.000Z' });
    await tick();
    reporte(http).flush(reporteCon({ ...CON_SUGERENCIA, helper1_id: 'a1', tripulacion_sugerida: null, tripulacion_guardada_en: '2026-12-20T12:00:00.000Z' }));
    await primera;
    expect(c.sugeridaVigente()).toBeNull();

    c.elegirChofer('d1');
    expect(c.chofer()).toBe('d1');
    expect(c.ayudante1()).toBe('a1');
    const segunda = c.guardarTripulacion(c.op()!);
    await tick();
    const p2 = http.expectOne((r) => r.method === 'POST' && r.url.endsWith('/guides/g-v/tripulacion'));
    expect(p2.request.body).toEqual({ helper1_id: 'a1', helper2_id: null, extra_helper_ids: [], driver_id: 'd1' });
    p2.flush({ id: 'g-v', number: 'G', driver_id: 'd1', helper1_id: 'a1', helper2_id: null, crew_saved_at: '2026-12-20T12:05:00.000Z' });
    await tick();
    reporte(http).flush(reporteCon({ ...CON_SUGERENCIA, driver_id: 'd1', helper1_id: 'a1', tripulacion_sugerida: null, tripulacion_guardada_en: '2026-12-20T12:05:00.000Z' }));
    await segunda;
    expect(c.errorPeek()).toBeNull();
  });
});
