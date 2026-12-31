import { TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting, TestRequest } from '@angular/common/http/testing';
import { ActivatedRoute, convertToParamMap, provideRouter } from '@angular/router';
import { of } from 'rxjs';
import { LogisticaShipmentDetailComponent } from './logistica-shipment-detail.component';
import { conTarifaCompleta, hojaGuia0001419 } from '../../../../testing/nuevo-embarque.fixture';

/**
 * [EMB.SIN-TRIPULACION] Guías › Completar: el chofer se ELIGE y se puede cambiar. La guía que ya trae
 * chofer lo muestra elegido en el selector (ya no bloqueado «· de Kepler»), y al guardar se manda el
 * chofer sólo si cambió. Nombres y montos de prueba, inventados.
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

const VIATICO = [
  { id: 'v1', category: 'viatico', key: 'viatico_cafe', value: 50, active: true },
  { id: 'v2', category: 'viatico', key: 'viatico_desayuno', value: 100, active: true },
  { id: 'v3', category: 'viatico', key: 'viatico_comida', value: 100, active: true },
  { id: 'v4', category: 'viatico', key: 'viatico_cena', value: 100, active: true },
];
// d4 sí está activo pero sin el papel de chofer: si la guía ya lo trae, se tiene que ver elegido.
const PERSONAS = [
  { id: 'd1', full_name: 'CHOFER INVENTADO UNO', roles: ['chofer'], active: true },
  { id: 'd3', full_name: 'CHOFER INVENTADO TRES', roles: ['chofer'], active: true },
  { id: 'd2', full_name: 'AYUDANTE INVENTADO', roles: ['ayudante'], active: true },
  { id: 'd4', full_name: 'PERSONA INVENTADA SIN PAPEL DE CHOFER', roles: ['ayudante'], active: true },
];
const EMBARQUE = {
  id: 'e1', folio: 'EMB-2026-00031', shipment_date: '2026-12-20', status: 'programado', type: 'entrega',
  freight_revenue: 0, cargo_value: 0, boxes_count: 0, total_weight_kg: 0, route_id: null, kepler_sucursal: '06', kepler_guia: '0001419',
};
const INCOMPLETA = {
  id: 'g1', number: 'GUIA-2026-00031', shipment_id: 'e1', type: 'entrega', status: 'pendiente', driver_id: 'd1',
  driver_commission: 0, helper1_commission: 0, helper2_commission: 0, overnight: false, per_diem_total: 0, departure_time: null, arrival_time: null,
};

function montar(guia: Record<string, unknown> = INCOMPLETA) {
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
    [/\/shipments\/e1$/, EMBARQUE],
    [/\/gps-review$/, { estado: 'no_medible', motivo: 'sin GPS en la prueba', tolerancias: { minutos: 60, km: 0.2 }, capturado: null, gps: null, diferencias: [] }],
    [/\/guides\/g1$/, { id: 'g1', recipients: [] }],
    [/\/guides(\?|$)/, [guia]],
    [/\/fleet\/drivers/, PERSONAS],
    [/\/config\/routes\/list/, []],
    [/\/config(\?|$)/, VIATICO],
    [/nuevo-embarque$/, conTarifaCompleta(hojaGuia0001419())],
  ];
  f.detectChanges();
  contestar(http, mapa);
  const comp = f.componentInstance;
  comp.setTab('guides');
  f.detectChanges();
  contestar(http, mapa);
  f.detectChanges();
  const responder = () => contestar(http, mapa);
  const abrir = () => {
    comp.openCompleteGuide(guia as never);
    responder();
    f.detectChanges();
  };
  return { f, http, comp, el: f.nativeElement as HTMLElement, responder, abrir };
}

describe('[EMB.SIN-TRIPULACION] Guías › Completar: el chofer se elige y se puede cambiar', () => {
  it('la guía que ya trae chofer lo muestra elegido en el selector, sin «· de Kepler» bloqueado', () => {
    const { f, comp, el, abrir } = montar();
    abrir();
    expect(el.textContent).not.toContain('\u00b7 de Kepler');
    expect(el.querySelector('.shd-locked')).toBeNull();
    expect(f.debugElement.query(By.css('p-select[formcontrolname="driver_id"]'))).not.toBeNull();
    expect(comp.guideForm.value.driver_id).toBe('d1');
  });

  it('cambiar al chofer manda al nuevo chofer al guardar', () => {
    const { http, comp, abrir } = montar();
    abrir();
    comp.guideForm.patchValue({ driver_id: 'd3', departure_time: '08:00', arrival_time: '14:00' });
    expect(comp.guiaErrores()).toEqual([]);
    expect(comp.guiaPersonas()[0].nombre).toBe('CHOFER INVENTADO TRES');
    comp.createGuide();
    const req = http.expectOne((r) => r.method === 'POST' && r.url.endsWith('/logistics/guides/g1/complete'));
    expect(req.request.body).toEqual({ helper1_id: null, helper2_id: null, extra_helper_ids: [], departure_time: '08:00', arrival_time: '14:00', overnight: false, driver_id: 'd3' });
  });

  it('NEGATIVA: si se quita al chofer, falta elegirlo y no se guarda', () => {
    const { http, comp, abrir } = montar();
    abrir();
    comp.guideForm.patchValue({ driver_id: null, departure_time: '08:00', arrival_time: '14:00' });
    expect(comp.guiaErrores()).toContain('Elige al chofer.');
    comp.createGuide();
    expect(http.match((r) => r.method === 'POST')).toHaveLength(0);
  });

  it('el aviso de Guías dice que el chofer también se elige aquí', () => {
    const { el } = montar();
    expect(el.textContent).toContain('el chofer también se elige aquí');
  });

  it('el chofer que ya trae la guía sale entre las opciones aunque no tenga el papel de chofer', () => {
    const { comp, abrir } = montar({ ...INCOMPLETA, driver_id: 'd4' });
    abrir();
    expect(comp.choferOptions().map((o) => o.value)).toEqual(['d1', 'd3', 'd4']);
    expect(comp.guideForm.value.driver_id).toBe('d4');
  });
});
