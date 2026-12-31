import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting, TestRequest } from '@angular/common/http/testing';
import { ActivatedRoute, convertToParamMap, provideRouter } from '@angular/router';
import { MessageService } from 'primeng/api';
import { of } from 'rxjs';
import { LogisticaShipmentDetailComponent } from './logistica-shipment-detail.component';
import { conTarifaCompleta, hojaGuia0001419 } from '../../../../testing/nuevo-embarque.fixture';

/**
 * [EMB.SIN-TRIPULACION] Guías › Completar manda, como condición, el chofer que el diálogo mostró
 * (`?seen_driver_id=`): si otra persona lo cambió mientras, la API contesta 409 y la pantalla relee las guías,
 * deja el diálogo abierto con el chofer que quedó y dice quién es. Nombres inventados.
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
const PERSONAS = [
  { id: 'd1', full_name: 'CHOFER INVENTADO UNO', roles: ['chofer'], active: true },
  { id: 'd3', full_name: 'CHOFER INVENTADO TRES', roles: ['chofer'], active: true },
  { id: 'd2', full_name: 'AYUDANTE INVENTADO', roles: ['ayudante'], active: true },
];
const EMBARQUE = {
  id: 'e1', folio: 'EMB-2026-00031', shipment_date: '2026-12-20', status: 'programado', type: 'entrega',
  freight_revenue: 0, cargo_value: 0, boxes_count: 0, total_weight_kg: 0, route_id: null, kepler_sucursal: '06', kepler_guia: '0001419',
};
const INCOMPLETA = {
  id: 'g1', number: 'GUIA-2026-00031', shipment_id: 'e1', type: 'entrega', status: 'pendiente', driver_id: 'd1',
  driver_commission: 0, helper1_commission: 0, helper2_commission: 0, overnight: false, per_diem_total: 0, departure_time: null, arrival_time: null,
};
const CAMBIADO = 'Otra persona acaba de cambiar al chofer de esta guía. Recarga y revisa la tripulación.';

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
  const guias: Array<[RegExp, unknown]> = [[/\/guides(\?|$)/, [INCOMPLETA]]];
  const mapa: Array<[RegExp, unknown]> = [
    [/\/shipments\/e1$/, embarque],
    [/\/gps-review$/, { estado: 'no_medible', motivo: 'sin GPS en la prueba', tolerancias: { minutos: 60, km: 0.2 }, capturado: null, gps: null, diferencias: [] }],
    [/\/guides\/g1$/, { id: 'g1', recipients: [] }],
    ...guias,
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
  const responder = () => { contestar(http, mapa); f.detectChanges(); };
  /** Lo que contestan las guías desde ahora (otra persona cambió algo). */
  const guiasQueQuedan = (xs: unknown[]) => { mapa[mapa.findIndex(([re]) => re === guias[0][0])][1] = xs; };
  const toast = vi.spyOn(f.debugElement.injector.get(MessageService), 'add');
  const abrirYGuardar = (cambios: Record<string, unknown> = {}) => {
    comp.openCompleteGuide(INCOMPLETA as never);
    responder();
    comp.guideForm.patchValue({ departure_time: '08:00', arrival_time: '14:00', ...cambios });
    comp.createGuide();
    return http.expectOne((r) => r.method === 'POST' && r.url.endsWith('/logistics/guides/g1/complete'));
  };
  return { f, http, comp, el: f.nativeElement as HTMLElement, responder, guiasQueQuedan, toast, abrirYGuardar };
}
const conflicto = (message: string) => [{ message }, { status: 409, statusText: 'Conflict' }] as const;

describe('[EMB.SIN-TRIPULACION] Guías › Completar compara contra el chofer que se mostró', () => {
  afterEach(() => TestBed.inject(HttpTestingController).verify());

  it('manda como visto al chofer que el diálogo mostró, sin cambiar lo que ya mandaba', () => {
    const { abrirYGuardar, responder } = montar();
    const req = abrirYGuardar();
    expect(req.request.params.get('seen_driver_id')).toBe('d1');
    expect(req.request.body).toEqual({ helper1_id: null, helper2_id: null, extra_helper_ids: [], departure_time: '08:00', arrival_time: '14:00', overnight: false });
    req.flush({ id: 'g1' });
    responder();
  });

  it('NEGATIVA: si otra persona cambió al chofer (409), el diálogo sigue abierto con el que quedó, lo dice, y al volver a guardar lo manda como visto', () => {
    const { comp, http, abrirYGuardar, responder, guiasQueQuedan, toast } = montar();
    const req = abrirYGuardar();
    guiasQueQuedan([{ ...INCOMPLETA, driver_id: 'd3' }]);
    req.flush(...conflicto(CAMBIADO));
    responder();
    expect(comp.guideDialog).toBe(true);
    expect(comp.guideForm.value.driver_id).toBe('d3');
    expect(comp.guiaACompletar()?.driver_id).toBe('d3');
    expect(toast).toHaveBeenLastCalledWith({
      severity: 'warn', summary: 'Cambió el chofer',
      detail: 'Otra persona cambió al chofer a CHOFER INVENTADO TRES. Revísalo y vuelve a guardar.',
    });

    comp.createGuide();
    const otra = http.expectOne((r) => r.method === 'POST' && r.url.endsWith('/logistics/guides/g1/complete'));
    expect(otra.request.params.get('seen_driver_id')).toBe('d3');
    expect(otra.request.body).not.toHaveProperty('driver_id');
    otra.flush({ id: 'g1' });
    responder();
    expect(comp.guideDialog).toBe(false);
  });

  it('NEGATIVA: si otra persona quitó al chofer (409), el diálogo pide elegirlo', () => {
    const { comp, abrirYGuardar, responder, guiasQueQuedan, toast } = montar();
    const req = abrirYGuardar();
    guiasQueQuedan([{ ...INCOMPLETA, driver_id: null }]);
    req.flush(...conflicto(CAMBIADO));
    responder();
    expect(comp.guideDialog).toBe(true);
    expect(comp.guideForm.value.driver_id).toBeNull();
    expect(toast).toHaveBeenLastCalledWith(expect.objectContaining({ severity: 'warn', detail: 'Otra persona quitó al chofer de esta guía. Elígelo y vuelve a guardar.' }));
  });

  it('CONTROL: si la guía ya quedó completa (409), el diálogo se cierra con el aviso de la API', () => {
    const { comp, abrirYGuardar, responder, guiasQueQuedan, toast } = montar();
    const req = abrirYGuardar();
    guiasQueQuedan([{ ...INCOMPLETA, driver_id: 'd3', departure_time: '07:00', arrival_time: '13:00' }]);
    req.flush(...conflicto('Esta guía ya está completa.'));
    responder();
    expect(comp.guideDialog).toBe(false);
    expect(toast).toHaveBeenLastCalledWith({ severity: 'error', summary: 'No se pudo completar la guía', detail: 'Esta guía ya está completa.' });
  });

  it('CONTROL: un 409 con el mismo chofer (el pago ya está en un vale) deja el diálogo y lo elegido, con el aviso de la API', () => {
    const { comp, abrirYGuardar, responder, toast } = montar();
    const vale = 'El pago de este viaje al chofer ya está en el vale VALE-INVENTADO-7: para cambiar al chofer, primero hay que rechazar ese vale.';
    const req = abrirYGuardar({ driver_id: 'd3' });
    expect(req.request.body).toHaveProperty('driver_id', 'd3');
    expect(req.request.params.get('seen_driver_id')).toBe('d1');
    req.flush(...conflicto(vale));
    responder();
    expect(comp.guideDialog).toBe(true);
    expect(comp.guideForm.value.driver_id).toBe('d3');
    expect(toast).toHaveBeenLastCalledWith({ severity: 'error', summary: 'No se pudo completar la guía', detail: vale });
  });
});
