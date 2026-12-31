import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting, TestRequest } from '@angular/common/http/testing';
import { ActivatedRoute, convertToParamMap, provideRouter } from '@angular/router';
import { of } from 'rxjs';
import { LogisticaShipmentDetailComponent } from './logistica-shipment-detail.component';
import { conTarifaCompleta, hojaGuia0001419 } from '../../../../testing/nuevo-embarque.fixture';

/**
 * [EMB.SIN-TRIPULACION] El aviso de Guías dice dónde se guarda la tripulación AL SALIR, sin horario: en
 * Embarques › Cerrar viajes, con el viaje abierto y su catorcena. Aquí, «Completar» pide salida y llegada y con
 * eso cierra la guía; mandar ahí al salir obligaba a inventar un horario. Nombres inventados.
 */
function contestar(http: HttpTestingController, mapa: Array<[RegExp, unknown]>) {
  for (let vuelta = 0; vuelta < 8; vuelta++) {
    const abiertas = http.match(() => true).filter((r: TestRequest) => !r.cancelled);
    if (!abiertas.length) return;
    for (const r of abiertas) {
      const hit = mapa.find(([re]) => re.test(r.request.urlWithParams));
      if (hit) r.flush(hit[1] as object);
      else r.flush(null, { status: 404, statusText: 'Not Found' });
    }
  }
}

const EMBARQUE = {
  id: 'e1', folio: 'EMB-2026-00031', shipment_date: '2026-11-10', status: 'programado', type: 'entrega',
  freight_revenue: 0, cargo_value: 0, boxes_count: 0, total_weight_kg: 0, route_id: null, kepler_sucursal: '06', kepler_guia: '0001419',
};
const INCOMPLETA = {
  id: 'g1', number: 'GUIA-2026-00031', shipment_id: 'e1', type: 'entrega', status: 'pendiente', driver_id: 'd1',
  driver_commission: 0, helper1_commission: 0, helper2_commission: 0, overnight: false, per_diem_total: 0, departure_time: null, arrival_time: null,
};

function montar(embarque: Record<string, unknown> = EMBARQUE) {
  TestBed.configureTestingModule({
    imports: [LogisticaShipmentDetailComponent],
    providers: [
      provideHttpClient(), provideHttpClientTesting(), provideRouter([]),
      { provide: ActivatedRoute, useValue: { paramMap: of(convertToParamMap({ id: 'e1' })), snapshot: { paramMap: convertToParamMap({ id: 'e1' }) } } },
    ],
  });
  const f = TestBed.createComponent(LogisticaShipmentDetailComponent);
  const http = TestBed.inject(HttpTestingController);
  const mapa: Array<[RegExp, unknown]> = [
    [/\/shipments\/e1$/, embarque],
    [/\/gps-review$/, { estado: 'no_medible', motivo: 'sin GPS en la prueba', tolerancias: { minutos: 60, km: 0.2 }, capturado: null, gps: null, diferencias: [] }],
    [/\/guides\/g1$/, { id: 'g1', recipients: [] }],
    [/\/guides(\?|$)/, [INCOMPLETA]],
    [/\/fleet\/drivers/, []],
    [/\/config\/routes\/list/, []],
    [/\/config(\?|$)/, []],
    [/nuevo-embarque$/, conTarifaCompleta(hojaGuia0001419())],
  ];
  f.detectChanges();
  contestar(http, mapa);
  f.componentInstance.setTab('guides');
  f.detectChanges();
  contestar(http, mapa);
  f.detectChanges();
  return { el: f.nativeElement as HTMLElement };
}

describe('[EMB.SIN-TRIPULACION] el aviso de Guías dice dónde se guarda la tripulación al salir', () => {
  afterEach(() => TestBed.inject(HttpTestingController).verify());

  // La fecha del embarque cae en una catorcena ya pasada: si la liga tomara la de hoy, la prueba lo vería.
  it('liga a Embarques › Cerrar viajes con el viaje abierto y la catorcena del embarque', () => {
    const { el } = montar();
    const a = el.querySelector<HTMLAnchorElement>('a.shd-liga-cierre');
    expect(a).not.toBeNull();
    expect(a!.textContent!.trim()).toBe('Embarques › Cerrar viajes');
    expect(a!.closest('span')!.textContent).toContain('Al salir, aunque todavía no haya horario, guarda al chofer y a los ayudantes en');
    const url = new URL(a!.getAttribute('href')!, 'http://suite.invalid');
    expect(url.pathname).toBe('/logistica/shipments');
    expect(Object.fromEntries(url.searchParams)).toEqual({ vista: 'cerrar', op: '06|0001419', desde: '2026-11-05', hasta: '2026-11-18' });
  });

  it('CONTROL: sin fecha válida del embarque, la liga abre Cerrar viajes con el viaje, sin inventar una catorcena', () => {
    const { el } = montar({ ...EMBARQUE, shipment_date: null });
    const a = el.querySelector<HTMLAnchorElement>('a.shd-liga-cierre')!;
    const url = new URL(a.getAttribute('href')!, 'http://suite.invalid');
    expect(Object.fromEntries(url.searchParams)).toEqual({ vista: 'cerrar', op: '06|0001419' });
  });
});
