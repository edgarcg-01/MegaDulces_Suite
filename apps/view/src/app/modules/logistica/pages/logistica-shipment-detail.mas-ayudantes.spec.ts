import { TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting, TestRequest } from '@angular/common/http/testing';
import { ActivatedRoute, convertToParamMap, provideRouter } from '@angular/router';
import { of } from 'rxjs';
import { AYUDANTE_REPETIDO, EXTRAS_SIN_AYUDANTES_1_Y_2 } from '@megadulces/contracts';
import { LogisticaShipmentDetailComponent } from './logistica-shipment-detail.component';
import { MasAyudantesComponent } from '../components/mas-ayudantes.component';

/**
 * `[EMB.MAS-AYUDANTES]` Embarques › Guías: un viaje lleva hasta 6 ayudantes.
 *   · la pieza «Más ayudantes» va después del Ayudante 2 y sólo se pinta con los ayudantes 1 y 2;
 *   · crear y completar mandan SIEMPRE `extra_helper_ids`, en orden y sin lugares vacíos; con un lugar vacío no se abre otro;
 *   · al completar, los ayudantes 1 y 2 y los extras que la guía ya tiene vienen puestos (si no, el guardado los
 *     borraría), y quien ocupa un lugar se ve con su nombre aunque Guías no lo ofrezca;
 *   · la alta rápida desde un lugar extra deja a la persona en ese lugar;
 *   · cada extra cobra igual que el 1 y el 2: la tarifa de ayudante y el viático por horario, y entra a la suma.
 *
 * Personas, tarifas y montos inventados. Esperados, de la regla (David, 2026-12-30) calculada aparte:
 * tarifa de chofer $120 y de ayudante $80; sale 05:30 y llega 16:00 = café $50 + desayuno $100 + comida $100
 * = $250 por persona.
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

const RUTA = { id: 'r1', name: 'RUTA PRUEBA', driver_commission: 120, helper_commission: 80, active: true };
const VIATICO = [
  { id: 'v1', category: 'viatico', key: 'viatico_cafe', value: 50, active: true },
  { id: 'v2', category: 'viatico', key: 'viatico_desayuno', value: 100, active: true },
  { id: 'v3', category: 'viatico', key: 'viatico_comida', value: 100, active: true },
  { id: 'v4', category: 'viatico', key: 'viatico_cena', value: 100, active: true },
];
const PERSONAS = [
  { id: 'd1', full_name: 'CHOFER PRUEBA', roles: ['chofer'], active: true },
  { id: 'd2', full_name: 'Persona Dos', roles: ['ayudante'], active: true },
  { id: 'd3', full_name: 'Persona Tres', roles: ['ayudante'], active: true },
  { id: 'd4', full_name: 'Persona Cuatro', roles: ['ayudante'], active: true },
  { id: 'd5', full_name: 'Persona Cinco', roles: ['cargador'], active: true },
  { id: 'd6', full_name: 'Persona Seis', roles: ['ayudante'], active: true },
];
const MANUAL = {
  id: 'e1', folio: 'EMB-2026-00077', shipment_date: '2026-12-20', status: 'programado', type: 'entrega',
  freight_revenue: 0, cargo_value: 0, boxes_count: 0, total_weight_kg: 0, route_id: 'r1', kepler_sucursal: null, kepler_guia: null,
};
/** Guardada AL SALIR con dos ayudantes extra y sin horario: sigue incompleta. */
const INCOMPLETA = {
  id: 'g1', number: 'GUIA-2026-00077', shipment_id: 'e1', type: 'entrega', status: 'pendiente', driver_id: 'd1',
  driver_commission: 0, helper1_id: 'd2', helper1_commission: 0, helper2_id: 'd3', helper2_commission: 0,
  extra_helpers: [{ driver_id: 'd4', commission: 0 }, { driver_id: 'd5', commission: 0 }],
  overnight: false, per_diem_total: 0, departure_time: null, arrival_time: null,
};
/** Cerrada por la API: cada extra con la tarifa de ayudante. */
const COMPLETA = {
  ...INCOMPLETA, id: 'g2', number: 'GUIA-2026-00078', driver_commission: 120, helper1_commission: 80, helper2_commission: 80,
  extra_helpers: [{ driver_id: 'd4', commission: 80 }, { driver_id: 'd5', commission: 80 }],
  per_diem_total: 1250, departure_time: '05:30:00', arrival_time: '16:00:00',
};
/** Guardada AL SALIR con A, B y un solo extra (C), sin horario. */
const CON_UN_EXTRA = { ...INCOMPLETA, id: 'g3', number: 'GUIA-2026-00079', extra_helpers: [{ driver_id: 'd4', commission: 0 }] };
/**
 * Guardada al salir desde Pagos de viaje, que ofrece todo el padrón: el Ayudante 1 y el 3 sólo tienen papel de
 * chofer (Guías no los ofrece), y el 4 ya no está en el padrón activo.
 */
const CON_OTROS_PAPELES = [
  ...PERSONAS,
  { id: 'd7', full_name: 'Persona Siete', roles: ['chofer'], active: true },
  { id: 'd8', full_name: 'Persona Ocho', roles: ['chofer'], active: true },
];
const FUERA_DE_LA_LISTA = {
  ...INCOMPLETA, id: 'g4', number: 'GUIA-2026-00080', helper1_id: 'd7', helper2_id: 'd3',
  extra_helpers: [{ driver_id: 'd8', commission: 0 }, { driver_id: 'd9', commission: 0 }],
};

function montar(guias: unknown[] = [], personas: unknown[] = PERSONAS) {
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
    [/\/shipments\/e1$/, MANUAL],
    [/\/gps-review$/, { estado: 'no_medible', motivo: 'sin GPS en la prueba', tolerancias: { minutos: 60, km: 0.2 }, capturado: null, gps: null, diferencias: [] }],
    [/\/guides(\?|$)/, guias],
    [/\/fleet\/drivers/, personas],
    [/\/config\/routes\/list/, [RUTA]],
    [/\/config(\?|$)/, VIATICO],
  ];
  f.detectChanges();
  contestar(http, mapa);
  const comp = f.componentInstance;
  comp.setTab('guides');
  f.detectChanges();
  contestar(http, mapa);
  f.detectChanges();
  const responder = () => { contestar(http, mapa); f.detectChanges(); };
  const el = f.nativeElement as HTMLElement;
  /** La pieza «Más ayudantes» del diálogo de la guía. */
  const pieza = () => f.debugElement.query(By.directive(MasAyudantesComponent));
  const boton = (raiz: Element, texto: string) =>
    [...raiz.querySelectorAll('button')].find((b) => (b.textContent ?? '').includes(texto)) as HTMLButtonElement | undefined;
  const nuevaGuia = () => { comp.openCreateGuide(); responder(); };
  const completar = (g: unknown) => { comp.openCompleteGuide(g as never); responder(); };
  return { f, http, comp, el, responder, pieza, boton, nuevaGuia, completar };
}

describe('[EMB.MAS-AYUDANTES] Embarques › Guías: más de dos ayudantes', () => {
  it('sin los ayudantes 1 y 2 la pieza no se pinta ni ocupa renglón; con los dos, ofrece «Agregar otro ayudante»', () => {
    const { f, comp, nuevaGuia, pieza, boton } = montar();
    nuevaGuia();
    comp.guideForm.patchValue({ driver_id: 'd1', helper1_id: 'd2' });
    f.detectChanges();
    const host = pieza().nativeElement as HTMLElement;
    expect(host.querySelector('.ma')).toBeNull();
    // Vacía, la regla `:empty` la saca de la rejilla del formulario (no deja un hueco entre renglones).
    expect(host.matches('.shd-mas-ayudantes:empty')).toBe(true);
    expect(comp.conAyudantes1y2()).toBe(false);

    comp.guideForm.patchValue({ helper2_id: 'd3' });
    f.detectChanges();
    expect(host.querySelector('[role="group"]')?.getAttribute('aria-label')).toBe('Más ayudantes');
    expect(boton(host, 'Agregar otro ayudante')?.disabled).toBe(false);
    expect(pieza().componentInstance.ocupados()).toEqual(['d1', 'd2', 'd3']);
  });

  it('crear manda los extras EN ORDEN, sin el lugar que se abrió y quedó vacío; con un lugar vacío no se abre otro', () => {
    const { f, http, comp, nuevaGuia, pieza, boton } = montar();
    nuevaGuia();
    comp.guideForm.patchValue({ driver_id: 'd1', helper1_id: 'd2', helper2_id: 'd3', departure_time: '05:30', arrival_time: '16:00' });
    f.detectChanges();
    const host = pieza().nativeElement as HTMLElement;
    const p = pieza().componentInstance as MasAyudantesComponent;
    boton(host, 'Agregar otro ayudante')!.click();
    f.detectChanges();
    // Con el lugar del ayudante 3 vacío no se abre el 4: el rótulo de cada lugar es el que se guarda.
    expect(boton(host, 'Agregar otro ayudante')!.disabled).toBe(true);
    p.elegir(0, 'd5');
    f.detectChanges();
    boton(host, 'Agregar otro ayudante')!.click();
    f.detectChanges();
    p.elegir(1, 'd4');
    f.detectChanges();
    boton(host, 'Agregar otro ayudante')!.click();
    f.detectChanges();
    expect(comp.ayudantesExtra()).toEqual(['d5', 'd4', null]);
    const rotulos = [...host.querySelectorAll('label.ma-label')].map((l) => l.textContent!.trim());
    expect(rotulos).toEqual(['Ayudante 3', 'Ayudante 4', 'Ayudante 5']);
    // La tabla de la guía numera igual que la pieza: el 4 es Persona Cuatro, como se guarda.
    expect(comp.guiaPersonas().slice(3).map((x) => `${x.rol} ${x.nombre}`)).toEqual(['Ayudante 3 Persona Cinco', 'Ayudante 4 Persona Cuatro']);
    expect(comp.guiaErrores()).toEqual([]);
    comp.createGuide();
    const req = http.expectOne((r) => r.method === 'POST' && r.url.endsWith('/logistics/guides'));
    expect(req.request.body.extra_helper_ids).toEqual(['d5', 'd4']);
    expect(req.request.body).not.toHaveProperty('extra_helpers');
  });

  it('cada extra cobra igual que el 1 y el 2: su comisión y su viático entran a la tabla y a los totales', () => {
    const { f, el, comp, nuevaGuia } = montar();
    nuevaGuia();
    comp.guideForm.patchValue({ driver_id: 'd1', helper1_id: 'd2', helper2_id: 'd3', departure_time: '05:30', arrival_time: '16:00' });
    comp.ayudantesExtra.set(['d4', 'd5']);
    f.detectChanges();
    expect(comp.guiaComisiones()).toEqual({ driver_commission: 120, helper1_commission: 80, helper2_commission: 80 });
    expect(comp.guiaComisionesExtra()).toEqual([80, 80]);
    expect(comp.guiaViaticos()!.total).toBe(1250);
    expect(comp.guiaViaticos()!.helper4?.subtotal).toBe(250);
    expect(comp.guiaPersonas().map((p) => `${p.key} ${p.rol} ${p.nombre}`)).toEqual([
      'driver Chofer CHOFER PRUEBA', 'helper1 Ayudante 1 Persona Dos', 'helper2 Ayudante 2 Persona Tres',
      'helper3 Ayudante 3 Persona Cuatro', 'helper4 Ayudante 4 Persona Cinco',
    ]);
    const tabla = el.querySelector('app-guia-calculada')!;
    const filas = [...tabla.querySelectorAll('tbody tr')]
      .map((tr) => [...tr.querySelectorAll('th, td')].map((c) => c.textContent!.replace(/\s+/g, ' ').trim()));
    expect(filas.slice(3)).toEqual([
      ['Ayudante 3 Persona Cuatro', '$80.00', 'Sí', 'Sí', 'Sí', '—No', '$250.00'],
      ['Ayudante 4 Persona Cinco', '$80.00', 'Sí', 'Sí', 'Sí', '—No', '$250.00'],
    ]);
    const pie = tabla.querySelector('tfoot')!.textContent!;
    expect(pie).toContain('$440.00');
    expect(pie).toContain('$1,250.00');
  });

  it('completar: los extras que la guía ya tiene vienen puestos y se mandan aunque nadie los toque', () => {
    const { f, http, comp, el, completar } = montar([INCOMPLETA]);
    completar(INCOMPLETA);
    expect(comp.ayudantesExtra()).toEqual(['d4', 'd5']);
    const rotulos = [...el.querySelectorAll('app-mas-ayudantes label.ma-label')].map((l) => l.textContent!.trim());
    expect(rotulos).toEqual(['Ayudante 3', 'Ayudante 4']);
    comp.guideForm.patchValue({ helper1_id: 'd2', helper2_id: 'd3', departure_time: '05:30', arrival_time: '16:00' });
    f.detectChanges();
    expect(comp.guiaErrores()).toEqual([]);
    comp.createGuide();
    const req = http.expectOne((r) => r.method === 'POST' && r.url.endsWith('/logistics/guides/g1/complete'));
    expect(req.request.body.extra_helper_ids).toEqual(['d4', 'd5']);
  });

  it('completar: los ayudantes 1 y 2 que la guía ya tiene vienen puestos; guardar sólo el horario manda A, B y C', async () => {
    const { f, http, comp, el, completar } = montar([CON_UN_EXTRA]);
    completar(CON_UN_EXTRA);
    expect(comp.guideForm.value.helper1_id).toBe('d2');
    expect(comp.guideForm.value.helper2_id).toBe('d3');
    await f.whenStable();
    f.detectChanges();
    // Lo que ve quien completa: los nombres en sus listas, no «Sin ayudante».
    const visto = (sel: string) => (el.querySelector(sel)?.textContent ?? '').replace(/\s+/g, ' ').trim();
    expect(visto('p-select[formcontrolname="helper1_id"] [role="combobox"]')).toBe('Persona Dos');
    expect(visto('p-select[formcontrolname="helper2_id"] [role="combobox"]')).toBe('Persona Tres');
    expect(visto('#shd-ayudante-extra-0')).toBe('Persona Cuatro');
    // Sólo el horario.
    comp.guideForm.patchValue({ departure_time: '05:30', arrival_time: '16:00' });
    f.detectChanges();
    expect(comp.guiaErrores()).toEqual([]);
    comp.createGuide();
    const req = http.expectOne((r) => r.method === 'POST' && r.url.endsWith('/logistics/guides/g3/complete'));
    expect(req.request.body).toEqual({
      helper1_id: 'd2', helper2_id: 'd3', extra_helper_ids: ['d4'], departure_time: '05:30', arrival_time: '16:00', overnight: false,
    });
  });

  it('quien ya ocupa un lugar sale con su nombre aunque Guías no lo ofrezca (otro papel o fuera del padrón), y se manda tal cual', async () => {
    const { f, http, comp, el, completar } = montar([FUERA_DE_LA_LISTA], CON_OTROS_PAPELES);
    completar(FUERA_DE_LA_LISTA);
    await f.whenStable();
    f.detectChanges();
    const visto = (sel: string) => (el.querySelector(sel)?.textContent ?? '').replace(/\s+/g, ' ').trim();
    expect(visto('p-select[formcontrolname="helper1_id"] [role="combobox"]')).toBe('Persona Siete (fuera de la lista)');
    expect(visto('p-select[formcontrolname="helper2_id"] [role="combobox"]')).toBe('Persona Tres');
    expect(visto('#shd-ayudante-extra-0')).toBe('Persona Ocho (fuera de la lista)');
    expect(visto('#shd-ayudante-extra-1')).toBe('Persona fuera del padrón activo');
    // La excepción es sólo para quien ya ocupa el lugar: Guías sigue ofreciendo ayudantes y cargadores.
    expect(comp.ayudanteOptions().map((o) => o.value)).not.toContain('d7');
    expect(comp.opcionesAyudante2().map((o) => o.value)).not.toContain('d7');
    comp.guideForm.patchValue({ departure_time: '05:30', arrival_time: '16:00' });
    f.detectChanges();
    expect(comp.guiaErrores()).toEqual([]);
    comp.createGuide();
    const req = http.expectOne((r) => r.method === 'POST' && r.url.endsWith('/logistics/guides/g4/complete'));
    expect(req.request.body).toMatchObject({ helper1_id: 'd7', helper2_id: 'd3', extra_helper_ids: ['d8', 'd9'] });
  });

  it('el Ayudante 2 también: si Guías no lo ofrece (sólo es chofer), sale con su nombre y la marca, no vacío', async () => {
    const AY2_FUERA = { ...FUERA_DE_LA_LISTA, id: 'g5', number: 'GUIA-2026-00081', helper1_id: 'd3', helper2_id: 'd7', extra_helpers: [] };
    const { f, comp, el, completar } = montar([AY2_FUERA], CON_OTROS_PAPELES);
    completar(AY2_FUERA);
    await f.whenStable();
    f.detectChanges();
    const visto = (sel: string) => (el.querySelector(sel)?.textContent ?? '').replace(/\s+/g, ' ').trim();
    expect(visto('p-select[formcontrolname="helper1_id"] [role="combobox"]')).toBe('Persona Tres');
    expect(visto('p-select[formcontrolname="helper2_id"] [role="combobox"]')).toBe('Persona Siete (fuera de la lista)');
    expect(comp.opcionesAyudante1().map((o) => o.value)).not.toContain('d7');
  });

  it('quitar a un extra manda la lista sin él, y quitarlos a todos manda [] (así se borran)', () => {
    const { f, http, comp, completar, pieza } = montar([INCOMPLETA]);
    completar(INCOMPLETA);
    comp.guideForm.patchValue({ helper1_id: 'd2', helper2_id: 'd3', departure_time: '05:30', arrival_time: '16:00' });
    f.detectChanges();
    const p = pieza().componentInstance as MasAyudantesComponent;
    p.quitar(0);
    f.detectChanges();
    expect(comp.ayudantesExtra()).toEqual(['d5']);
    comp.createGuide();
    const uno = http.expectOne((r) => r.method === 'POST' && r.url.endsWith('/logistics/guides/g1/complete'));
    expect(uno.request.body.extra_helper_ids).toEqual(['d5']);
    uno.flush(null, { status: 500, statusText: 'x' });

    p.quitar(0);
    f.detectChanges();
    comp.createGuide();
    const ninguno = http.expectOne((r) => r.method === 'POST' && r.url.endsWith('/logistics/guides/g1/complete'));
    expect(ninguno.request.body.extra_helper_ids).toEqual([]);
  });

  it('la alta rápida desde un lugar extra deja a la persona nueva en ESE lugar (y el 1 y el 2 siguen igual)', () => {
    const { f, comp, nuevaGuia, pieza } = montar();
    nuevaGuia();
    comp.guideForm.patchValue({ driver_id: 'd1', helper1_id: 'd2', helper2_id: 'd3' });
    comp.ayudantesExtra.set(['d4', null]);
    comp.filtroAyudante.set('lo que se tecleó en Ayudante 1');
    f.detectChanges();
    (pieza().componentInstance as MasAyudantesComponent).alta.emit(1);
    expect(comp.altaAyudanteVisible()).toBe(true);
    expect(comp.altaAyudantePara()).toEqual({ extra: 1 });
    expect(comp.filtroAyudante()).toBe('');
    comp.ayudanteCreado({ accion: 'creada', mensaje: 'Listo', driver: { id: 'a9', full_name: 'Persona Nueva', roles: ['ayudante'], active: true, status: 'activo' } });
    expect(comp.ayudantesExtra()).toEqual(['d4', 'a9']);
    expect(comp.guideForm.value.helper1_id).toBe('d2');
    expect(comp.guideForm.value.helper2_id).toBe('d3');
    expect(comp.ayudanteOptions().map((o) => o.value)).toContain('a9');
  });

  it('NEGATIVA: un extra sin los ayudantes 1 y 2, o repetido, no se guarda y dice por qué', () => {
    const { f, http, comp, nuevaGuia } = montar();
    nuevaGuia();
    comp.guideForm.patchValue({ driver_id: 'd1', helper1_id: 'd2', departure_time: '05:30', arrival_time: '16:00' });
    comp.ayudantesExtra.set(['d4']);
    f.detectChanges();
    expect(comp.guiaErrores()).toContain(EXTRAS_SIN_AYUDANTES_1_Y_2);
    expect(comp.guiaComisionesExtra()).toBeNull();
    comp.createGuide();
    expect(http.match((r) => r.method === 'POST')).toHaveLength(0);

    comp.guideForm.patchValue({ helper2_id: 'd3' });
    comp.ayudantesExtra.set(['d3']);
    f.detectChanges();
    expect(comp.guiaErrores()).toEqual([AYUDANTE_REPETIDO]);
    comp.createGuide();
    expect(http.match((r) => r.method === 'POST')).toHaveLength(0);
  });

  it('la columna Comisiones de la guía cerrada suma a los extras (FCO.R.2)', () => {
    const { el, comp } = montar([COMPLETA]);
    expect(comp.comisionDe(COMPLETA as never)).toBe(440);
    const fila = el.querySelector('p-table tbody tr')!.textContent!.replace(/\s+/g, ' ');
    expect(fila).toContain('$440.00');
    expect(fila).toContain('$1,250.00');
  });

  it('CONTROL: una guía sin extras se arma y se cobra igual que antes', () => {
    const { f, http, comp, nuevaGuia } = montar();
    nuevaGuia();
    comp.guideForm.patchValue({ driver_id: 'd1', helper1_id: 'd2', helper2_id: 'd3', departure_time: '05:30', arrival_time: '16:00' });
    f.detectChanges();
    expect(comp.guiaComisionesExtra()).toEqual([]);
    expect(comp.guiaViaticos()!.total).toBe(750);
    expect(comp.guiaViaticos()).not.toHaveProperty('helper3');
    expect(comp.guiaPersonas()).toHaveLength(3);
    comp.createGuide();
    const req = http.expectOne((r) => r.method === 'POST' && r.url.endsWith('/logistics/guides'));
    expect(req.request.body.extra_helper_ids).toEqual([]);
  });
});
