import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { registerLocaleData } from '@angular/common';
import localeEsMx from '@angular/common/locales/es-MX';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideRouter } from '@angular/router';
import { Select } from 'primeng/select';
import { EXTRAS_DE_MAS, EXTRAS_SIN_AYUDANTES_1_Y_2 } from '@megadulces/contracts';
import type { AltaRapidaResultado, DesgloseDeOperacion, OperacionDelReporte, PersonaDelPadron, ReporteDePagos } from '@megadulces/contracts';
import { AuthService } from '../../../core/services/auth.service';
import { PermissionsService } from '../../../core/services/permissions.service';
import { Permission } from '../../../core/constants/permissions';
import { LogisticaPagosViajesComponent } from './logistica-pagos-viajes.component';

/**
 * `[EMB.MAS-AYUDANTES]` Embarques › Cerrar viajes (y Pagos de viaje, que es la misma pantalla): un viaje lleva
 * hasta 6 ayudantes. Del 3 al 6 se capturan con la pieza «Más ayudantes», sólo con los ayudantes 1 y 2 llenos;
 * la pantalla los manda SIEMPRE en `extra_helper_ids` (aunque vaya vacío, para poder quitarlos), en orden.
 * Nombres, folios y montos inventados.
 */
const o = (x: Partial<OperacionDelReporte>): OperacionDelReporte => ({
  sucursal: '06', guia: '0000201', fecha: '2026-12-20', paradas: 1, destinos: 'CLIENTE PRUEBA', tipo: 'cliente',
  chofer_kepler: null, importe: 100, shipment_id: 's-m', shipment_folio: 'EMB-M', guide_id: 'g-m', driver_id: 'd1',
  helper1_id: null, helper2_id: null, departure_time: null, arrival_time: null, overnight: false, cargadores: 0,
  faltan: ['horario', 'cargadores'], cajas: 10, sueltos: 0, tarifa_por_caja: 0.2, carga_total: 2, cargador_ids: [],
  comision_ruta: { chofer: 90, ayudante: 50, ruta: 'RUTA PRUEBA', sin_tarifa: [] }, chofer_kepler_id: null, centro: null, sin_centro: null,
  renglones: [], repartido: 0, ...x,
});
/** La guía tiene chofer y le falta el horario; todavía sin ayudantes. */
const SIN_AYUDANTES = o({});
/** Ya guardó a los ayudantes 1 y 2 y a dos más (el 3 y el 4). */
const CON_EXTRAS = o({ helper1_id: 'a1', helper2_id: 'a2', extra_helper_ids: ['a3', 'a4'] });
const PERSONAS: PersonaDelPadron[] = [
  { id: 'd1', full_name: 'CHOFER PRUEBA', roles: ['chofer'] }, { id: 'd2', full_name: 'OTRO CHOFER PRUEBA', roles: ['chofer'] },
  { id: 'a1', full_name: 'PERSONA UNO', roles: ['ayudante'] }, { id: 'a2', full_name: 'PERSONA DOS', roles: ['ayudante'] },
  { id: 'a3', full_name: 'PERSONA TRES', roles: ['ayudante'] }, { id: 'a4', full_name: 'PERSONA CUATRO', roles: ['ayudante'] },
  { id: 'a5', full_name: 'PERSONA CINCO', roles: ['ayudante'] }, { id: 'a6', full_name: 'PERSONA SEIS', roles: ['ayudante'] },
];
const reporteCon = (...operaciones: OperacionDelReporte[]): ReporteDePagos => ({
  corte: { desde: '2026-12-17', hasta: '2026-12-30', pago: '2027-01-01' },
  operaciones, fuera_de_alcance: 0, solo_tiempo_aire: 0, personas: PERSONAS, leido_at: '2026-12-30T08:00:00.000Z',
});
const DESGLOSE: DesgloseDeOperacion = { sucursal: '06', guia: '0000201', cajas: 10, sueltos: 0, leido_at: '2026-12-30T08:00:00.000Z', documentos: [] };
const alta = (id: string, accion: AltaRapidaResultado['accion'] = 'creada'): AltaRapidaResultado & { mensaje: string } => ({
  accion, driver: { id, full_name: `PERSONA NUEVA ${id}`, roles: ['ayudante'], active: true, status: 'activo' }, mensaje: `PERSONA NUEVA ${id}: Se dio de alta.`,
});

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

/** Abre la operación (en la ventana de cierre, con permiso de gestionar) y pinta el panel. */
function abrirCon(op: OperacionDelReporte, ...otras: OperacionDelReporte[]) {
  const m = montar();
  reporte(m.http).flush(reporteCon(op, ...otras));
  m.c.abrir(m.c.operaciones()[0]);
  desglose(m.http).flush(DESGLOSE);
  m.f.detectChanges();
  return m;
}
const pieza = (el: HTMLElement) => el.querySelector('[role="group"][aria-label="Más ayudantes"]');
const rotulos = (el: HTMLElement) => Array.from(el.querySelectorAll('label.ma-label')).map((l) => (l.textContent ?? '').trim());
const boton = (el: HTMLElement, texto: string) =>
  Array.from(el.querySelectorAll('button')).find((b) => (b.textContent ?? '').includes(texto)) as HTMLButtonElement | undefined;
/** El selector de un lugar de la pieza (`pv-ay-0` = ayudante 3). */
const selector = (f: ReturnType<typeof montar>['f'], inputId: string) => {
  const d = f.debugElement.queryAll(By.directive(Select)).find((x) => (x.componentInstance as Select).inputId() === inputId);
  if (!d) throw new Error(`No se pintó el selector ${inputId}`);
  return d;
};

describe('[EMB.MAS-AYUDANTES] Cerrar viajes: del ayudante 3 al 6', () => {
  beforeAll(() => registerLocaleData(localeEsMx));
  afterEach(() => TestBed.inject(HttpTestingController).verify());

  it('NEGATIVA: con menos de dos ayudantes no se pinta «Más ayudantes» (el viaje común no ve más)', () => {
    const { c, f, el } = abrirCon(SIN_AYUDANTES);
    expect(pieza(el)).toBeNull();
    c.ayudante1.set('a1');
    f.detectChanges();
    expect(pieza(el)).toBeNull();
    expect(boton(el, 'Agregar otro ayudante')).toBeUndefined();
    // CONTROL: con el 2 también, aparece.
    c.ayudante2.set('a2');
    f.detectChanges();
    expect(pieza(el)).not.toBeNull();
  });

  it('con los ayudantes 1 y 2, agrega al 3 y al 4 desde la pieza y los manda en orden al guardar la tripulación', async () => {
    const { c, f, http, el } = abrirCon(SIN_AYUDANTES);
    c.ayudante1.set('a1');
    c.ayudante2.set('a2');
    f.detectChanges();
    boton(el, 'Agregar otro ayudante')!.click();
    f.detectChanges();
    expect(c.extras()).toEqual([null]);
    expect(rotulos(el)).toEqual(['Ayudante 3']);
    selector(f, 'pv-ay-0').triggerEventHandler('ngModelChange', 'a3');
    f.detectChanges();
    boton(el, 'Agregar otro ayudante')!.click();
    f.detectChanges();
    selector(f, 'pv-ay-1').triggerEventHandler('ngModelChange', 'a4');
    f.detectChanges();
    expect(c.extras()).toEqual(['a3', 'a4']);
    // No ofrece a quien ya va: ni el chofer, ni el 1 y el 2, ni el otro extra.
    const ofrecidos = ((selector(f, 'pv-ay-1').componentInstance as Select).options() ?? []).map((x) => (x as { value: string }).value);
    expect(ofrecidos).toEqual(expect.arrayContaining(['a4', 'a5', 'a6', 'd2']));
    expect(ofrecidos).not.toContain('d1');
    expect(ofrecidos).not.toContain('a1');
    expect(ofrecidos).not.toContain('a2');
    expect(ofrecidos).not.toContain('a3');
    expect(c.erroresTripulacion(c.op()!)).toEqual([]);

    const listo = c.guardarTripulacion(c.op()!);
    await tick();
    const post = http.expectOne((r) => r.method === 'POST' && r.url.endsWith('/guides/g-m/tripulacion'));
    expect(post.request.body).toEqual({ helper1_id: 'a1', helper2_id: 'a2', extra_helper_ids: ['a3', 'a4'] });
    post.flush({ id: 'g-m', number: 'G', driver_id: 'd1', helper1_id: 'a1', helper2_id: 'a2', extra_helper_ids: ['a3', 'a4'], crew_saved_at: '2026-12-20T12:00:00.000Z' });
    await tick();
    reporte(http).flush(reporteCon({ ...CON_EXTRAS, tripulacion_guardada_en: '2026-12-20T12:00:00.000Z' }));
    await listo;
    expect(c.errorPeek()).toBeNull();
  });

  it('quitar a todos los extras manda extra_helper_ids vacío: así se borran los que la guía ya tenía', async () => {
    const { c, f, http, el } = abrirCon(CON_EXTRAS);
    expect(c.extras()).toEqual(['a3', 'a4']);
    expect(rotulos(el)).toEqual(['Ayudante 3', 'Ayudante 4']);
    (el.querySelector('button[aria-label="Quitar al ayudante 3"]') as HTMLButtonElement).click();
    f.detectChanges();
    // El 4 sube a ser el 3.
    expect(c.extras()).toEqual(['a4']);
    (el.querySelector('button[aria-label="Quitar al ayudante 3"]') as HTMLButtonElement).click();
    f.detectChanges();
    expect(c.extras()).toEqual([]);
    const listo = c.guardarTripulacion(c.op()!);
    await tick();
    const post = http.expectOne((r) => r.method === 'POST' && r.url.endsWith('/guides/g-m/tripulacion'));
    expect(post.request.body).toEqual({ helper1_id: 'a1', helper2_id: 'a2', extra_helper_ids: [] });
    post.flush({ id: 'g-m', number: 'G', driver_id: 'd1', helper1_id: 'a1', helper2_id: 'a2', extra_helper_ids: [], crew_saved_at: '2026-12-20T12:00:00.000Z' });
    await tick();
    reporte(http).flush(reporteCon({ ...CON_EXTRAS, extra_helper_ids: [] }));
    await listo;
  });

  it('NEGATIVA: si quitan al ayudante 2 con extras, dice que capture a los ayudantes 1 y 2 y no deja guardar', async () => {
    const { c, f, http, el } = abrirCon(CON_EXTRAS);
    c.ayudante2.set(null);
    f.detectChanges();
    expect(c.erroresTripulacion(c.op()!)).toContain(EXTRAS_SIN_AYUDANTES_1_Y_2);
    expect(el.querySelector('.pv-errs')?.textContent).toContain(EXTRAS_SIN_AYUDANTES_1_Y_2);
    expect(boton(el, 'Guardar tripulación')?.disabled).toBe(true);
    // Los extras siguen a la vista para no perderlos.
    expect(rotulos(el)).toEqual(['Ayudante 3', 'Ayudante 4']);
    await c.guardarTripulacion(c.op()!);
    http.expectNone((r) => r.method === 'POST');
    // CONTROL: con el 2 de vuelta, se puede guardar.
    c.ayudante2.set('a2');
    f.detectChanges();
    expect(c.erroresTripulacion(c.op()!)).toEqual([]);
    expect(boton(el, 'Guardar tripulación')?.disabled).toBe(false);
  });

  it('NEGATIVA: un extra que ya va de chofer o de ayudante 1 no deja guardar', async () => {
    const { c, http } = abrirCon(CON_EXTRAS);
    c.extras.set(['a1']);
    expect(c.erroresTripulacion(c.op()!)).toContain('Una persona no puede ir dos veces en el mismo viaje.');
    await c.guardarTripulacion(c.op()!);
    c.extras.set(['a3', 'd1']);
    expect(c.erroresTripulacion(c.op()!)).toContain('Una persona no puede ir dos veces en el mismo viaje.');
    await c.guardarTripulacion(c.op()!);
    http.expectNone((r) => r.method === 'POST');
  });

  it('la alta rápida, con los ayudantes 1 y 2 llenos, llena el siguiente lugar del 3 al 6; si ya no cabe, lo dice y no cambia nada', () => {
    const { c } = abrirCon(o({ helper1_id: 'a1', helper2_id: 'a2', extra_helper_ids: ['a3'] }));
    // Un renglón abierto sin persona: la alta lo llena.
    c.extras.set(['a3', null]);
    c.ayudanteCreado(alta('n1'));
    expect(c.extras()).toEqual(['a3', 'n1']);
    expect(c.avisoPeek()).toContain('Falta «Guardar chofer y ayudantes».');
    expect(c.opcionesDeAyudante().map((x) => x.value)).toContain('n1');
    // Sin renglón vacío: abre uno al final.
    c.ayudanteCreado(alta('n2'));
    expect(c.extras()).toEqual(['a3', 'n1', 'n2']);
    // Quien ya va en el viaje no se repite.
    c.ayudanteCreado(alta('a1', 'ya_existia'));
    expect(c.extras()).toEqual(['a3', 'n1', 'n2']);
    expect(c.avisoPeek()).toContain('Ya va en este viaje.');
    // Con los 6 ayudantes, ya no cabe.
    c.extras.set(['a3', 'a4', 'a5', 'a6']);
    c.ayudanteCreado(alta('n3'));
    expect(c.extras()).toEqual(['a3', 'a4', 'a5', 'a6']);
    expect(c.avisoPeek()).toContain(EXTRAS_DE_MAS);
  });

  it('CONTROL: sin los ayudantes 1 y 2, la alta rápida sigue llenando el 1 y luego el 2', () => {
    const { c } = abrirCon(SIN_AYUDANTES);
    c.ayudanteCreado(alta('n1'));
    c.ayudanteCreado(alta('n2'));
    expect([c.ayudante1(), c.ayudante2()]).toEqual(['n1', 'n2']);
    expect(c.extras()).toEqual([]);
  });

  it('la sugerencia del viaje anterior trae también a los ayudantes 3 a 6; el aviso se va si cambian, y otro chofer los quita', () => {
    const SUGERIDA = o({ tripulacion_sugerida: { helper1_id: 'a1', helper2_id: 'a2', extra_helper_ids: ['a3', 'a4'], fecha: '2026-12-18', guia: '0000099' } });
    const { c, el } = abrirCon(SUGERIDA);
    expect([c.ayudante1(), c.ayudante2()]).toEqual(['a1', 'a2']);
    expect(c.extras()).toEqual(['a3', 'a4']);
    expect(c.sugeridaVigente()).not.toBeNull();
    expect(el.textContent).toContain('Los mismos ayudantes de su viaje del');
    // El orden cuenta: el 3 y el 4 se pagan en ese orden.
    c.extras.set(['a4', 'a3']);
    expect(c.sugeridaVigente()).toBeNull();
    // Un renglón abierto sin persona no cambia a quién se manda.
    c.extras.set(['a3', 'a4', null]);
    expect(c.sugeridaVigente()).not.toBeNull();
    c.elegirChofer('d2');
    expect(c.extras()).toEqual([]);
    expect([c.ayudante1(), c.ayudante2()]).toEqual([null, null]);
  });

  it('NEGATIVA: lo ya capturado manda; la sugerencia no pisa a los extras de la guía', () => {
    const SUGERENCIA = { helper1_id: 'a5', helper2_id: 'a6', extra_helper_ids: ['a1'], fecha: '2026-12-18', guia: '1' };
    const g = abrirCon(o({ ...CON_EXTRAS, tripulacion_sugerida: SUGERENCIA }));
    expect(g.c.sugerida()).toBeNull();
    expect([g.c.ayudante1(), g.c.ayudante2()]).toEqual(['a1', 'a2']);
    expect(g.c.extras()).toEqual(['a3', 'a4']);
    TestBed.resetTestingModule();
    // Una guía con extras y sin los ayudantes 1 y 2 (no debería existir): se ve como está y pide corregirla.
    const s = abrirCon(o({ extra_helper_ids: ['a3'], tripulacion_sugerida: SUGERENCIA }));
    expect(s.c.sugerida()).toBeNull();
    expect(s.c.extras()).toEqual(['a3']);
    expect(s.c.erroresTripulacion(s.c.op()!)).toContain(EXTRAS_SIN_AYUDANTES_1_Y_2);
  });

  it('al cerrar el viaje manda a los extras y la comisión del aviso suma la de cada uno, la que calculó el servidor', async () => {
    const { c, http } = abrirCon(CON_EXTRAS);
    c.salida.set(new Date(2026, 11, 20, 6, 0));
    c.llegada.set(new Date(2026, 11, 20, 15, 0));
    const listo = c.guardarTripulacion(c.op()!);
    await tick();
    const post = http.expectOne((r) => r.method === 'POST' && r.url.endsWith('/guides/g-m/complete'));
    expect(post.request.body).toEqual({
      helper1_id: 'a1', helper2_id: 'a2', extra_helper_ids: ['a3', 'a4'], departure_time: '06:00', arrival_time: '15:00', overnight: false,
    });
    post.flush({
      id: 'g-m', number: 'G', driver_commission: 90, helper1_commission: 50, helper2_commission: 50,
      extra_helpers: [{ driver_id: 'a3', commission: 50 }, { driver_id: 'a4', commission: 50 }], per_diem_total: 320,
    });
    await tick();
    reporte(http).flush(reporteCon({ ...CON_EXTRAS, departure_time: '06:00', arrival_time: '15:00', faltan: ['cargadores'] }));
    await listo;
    desglose(http).flush(DESGLOSE);
    // 90 + 50 + 50 + 50 + 50 = 290.
    expect(c.avisoPeek()).toContain('Comisión $290.00 y viático $320.00.');
    expect(c.errorPeek()).toBeNull();
  });

  it('CONTROL: si la respuesta no trae extra_helpers, el aviso no suma una comisión que el servidor no confirmó', async () => {
    const { c, http } = abrirCon(CON_EXTRAS);
    c.salida.set(new Date(2026, 11, 20, 6, 0));
    c.llegada.set(new Date(2026, 11, 20, 15, 0));
    const listo = c.guardarTripulacion(c.op()!);
    await tick();
    http.expectOne((r) => r.method === 'POST' && r.url.endsWith('/guides/g-m/complete'))
      .flush({ id: 'g-m', number: 'G', driver_commission: 90, helper1_commission: 50, helper2_commission: 50, per_diem_total: 160 });
    await tick();
    reporte(http).flush(reporteCon({ ...CON_EXTRAS, departure_time: '06:00', arrival_time: '15:00', faltan: ['cargadores'] }));
    await listo;
    desglose(http).flush(DESGLOSE);
    expect(c.avisoPeek()).toContain('Comisión $190.00');
  });

  it('el resumen de la fila y el panel nombran a los ayudantes 3 a 6, y el filtro «Persona» los encuentra', () => {
    const CERRADA = o({ ...CON_EXTRAS, departure_time: '06:00', arrival_time: '15:00', faltan: ['cargadores'] });
    const { c, f, el } = abrirCon(CERRADA, o({ guia: '0000202', driver_id: 'd2' }));
    expect(c.equipo(CERRADA)).toBe('4 ayudantes');
    expect(c.ayudantes(CERRADA)).toBe('PERSONA UNO · PERSONA DOS · PERSONA TRES · PERSONA CUATRO');
    f.detectChanges();
    expect(el.textContent).toContain('PERSONA UNO · PERSONA DOS · PERSONA TRES · PERSONA CUATRO');
    c.vista.set('todas');
    c.personaFiltro.set('a4');
    expect(c.filtrados().map((x) => x.guia)).toEqual(['0000201']);
    expect(c.personasFiltro().map((p) => p.label)).toContain('PERSONA CUATRO');
  });
});
