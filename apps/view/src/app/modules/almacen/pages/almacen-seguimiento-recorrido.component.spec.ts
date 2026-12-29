import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting, type TestRequest } from '@angular/common/http/testing';
import { provideRouter } from '@angular/router';
import { AlmacenSeguimientoRecorridoComponent } from './almacen-seguimiento-recorrido.component';
import type { CountedFollowUpStop, MyFollowUpRoute, MyFollowUpTask } from '../seguimiento/seguimiento.api';

/**
 * `[ICR.SEG.14]` «Buscar y recontar» por recorrido, montado con el HTTP falso: el pasillo y la ubicación arriba, un
 * producto a la vez, lo contado va al lugar donde se está, el cambio de pasillo se anuncia, «No hay aquí» con
 * confirmación, «Lo vi en otro lugar» con su ubicación, varias unidades (DS17), y nada de Kepler en pantalla.
 * El producto es el de la foto de Edgar: pieza, paquete de 16 y caja de 320.
 */
const tarea = (id: string, o: Partial<MyFollowUpTask> = {}): MyFollowUpTask => ({
  task_id: id, count_id: 'c1', folio: 'INV-2026-00027', warehouse: 'La Piedad Abastos', kind: 'recontar', sku: '70972', name: 'CHOC OSCURO',
  map_bins: ['TA033'], unit_base: 'PZA',
  units: [{ unit: 'PZA', factor: 1, native: true }, { unit: 'PAQ', factor: 16, native: false }, { unit: 'CJA', factor: 320, native: false }],
  due_at: '2026-12-23T12:00:00Z', ...o,
});
const CHOC = tarea('t1', { map_bins: ['TA033', 'TA040'] });
const CHICLE = tarea('t2', { name: 'Chicle', sku: '10002', map_bins: ['BA010'] });
const SIN = tarea('t3', { name: 'Paleta', sku: '10003', map_bins: [] });

const ruta = (...pasos: [string, string | null, string | null, [string | null, string[]][]][]): MyFollowUpRoute => {
  const ids = new Set(pasos.flatMap(([, , , ps]) => ps.flatMap(([, t]) => t)));
  return {
    tasks: [CHOC, CHICLE, SIN].filter((t) => ids.has(t.task_id)),
    steps: pasos.map(([key, zone, aisle, ps]) => ({ key, zone, aisle, stops: ps.map(([bin_code, task_ids]) => ({ bin_code, task_ids })) })),
    counted: [],
  };
};
const COMPLETA = ruta(['T-A', 'T', 'A', [['TA033', ['t1']], ['TA040', ['t1']]]], ['B-A', 'B', 'A', [['BA010', ['t2']]]], ['SIN-LUGAR', null, null, [[null, ['t3']]]]);
const contado = (route: MyFollowUpRoute, o: Partial<CountedFollowUpStop> = {}): CountedFollowUpStop => ({
  stop: { task_id: 't1', bin_code: 'TA033', quantity: 352, unit: 'PZA', unit_factor: 1, repeated: false },
  task: { status: 'tomada', quantity: null, pending_stops: ['TA040'] },
  list: { status: 'abierta', close_reason: null },
  route, ...o,
});

describe('[ICR.SEG.14] AlmacenSeguimientoRecorridoComponent', () => {
  let http: HttpTestingController;
  let f: ComponentFixture<AlmacenSeguimientoRecorridoComponent>;
  const el = () => f.nativeElement as HTMLElement;
  const texto = () => (el().textContent ?? '').replace(/\s+/g, ' ');
  const boton = (etiqueta: string) =>
    [...el().querySelectorAll('button')].find((b) => (b.textContent ?? '').replace(/\s+/g, ' ').trim() === etiqueta) as HTMLButtonElement | undefined;
  const montar = async (r: MyFollowUpRoute) => {
    await TestBed.configureTestingModule({
      imports: [AlmacenSeguimientoRecorridoComponent],
      providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([])],
    }).compileComponents();
    http = TestBed.inject(HttpTestingController);
    f = TestBed.createComponent(AlmacenSeguimientoRecorridoComponent);
    f.detectChanges();
    http.expectOne((q) => q.url.endsWith('/follow-up-tasks/mine/route')).flush(r);
    f.detectChanges();
  };
  const teclear = async (sel: string, v: string) => {
    await f.whenStable();
    const inp = el().querySelector(sel) as HTMLInputElement;
    inp.value = v;
    inp.dispatchEvent(new Event('input'));
    f.detectChanges();
  };
  const tocar = (etiqueta: string) => {
    const b = boton(etiqueta);
    expect(b, `botón «${etiqueta}»`).toBeTruthy();
    b!.click();
    f.detectChanges();
  };
  const parada = (taskId: string): TestRequest => http.expectOne((q) => q.method === 'POST' && q.url.endsWith(`/follow-up-tasks/${taskId}/stops`));

  /**
   * `[ICR.SEG.21]` Las tomas que la pantalla dispara sola al mostrar un producto (DS21). Se contestan acá para que
   * `verify()` siga midiendo lo que cada prueba afirma; **que la toma ocurra lo prueba su propio caso**, abajo.
   */
  const apartados = (): TestRequest[] => http.match((q) => q.method === 'POST' && q.url.endsWith('/take'));

  afterEach(() => {
    apartados().forEach((q) => q.flush([]));
    http?.verify({ ignoreCancelled: true });
    TestBed.resetTestingModule();
  });

  it('arriba el pasillo y la ubicación; el producto; a dónde se camina después; ⛔ nada de Kepler', async () => {
    await montar(COMPLETA);
    const lugar = el().querySelector('.bc-lugar')!.textContent!.replace(/\s+/g, ' ');
    expect(lugar).toContain('Tienda · pasillo A');
    expect(el().querySelector('.bc-bin')!.textContent!.trim()).toBe('TA033');
    expect(lugar).toContain('Aquí te faltan 2 · después: Bodega · pasillo A');
    expect(texto()).toContain('CHOC OSCURO');
    expect(texto()).toContain('te faltan 3');
    expect(texto()).not.toMatch(/Kepler tiene|teórico|esperad/i);
    expect(boton('Guardar conteo')!.disabled).toBe(true);
  });

  /**
   * ⛔⛔ `[ICR.SEG.21]` Medido en 8 Esquinas el 2026-12-28, con la gente ya en el piso: cuatro personas abrieron la
   * pantalla y las cuatro vieron el MISMO producto, porque el recorrido ordena igual para todas y la pantalla
   * **nunca llamaba** al endpoint que aparta, que existía desde `[ICR.SEG.15]`. El defecto no estaba en el
   * servidor ni en la pantalla: estaba en que no se hablaban.
   */
  it('⛔ [ICR.SEG.21] al mostrar un producto lo APARTA, para que el siguiente que entre vea otro', async () => {
    await montar(COMPLETA);
    const tomas = apartados();
    expect(tomas.length).toBe(1);
    expect(tomas[0].request.url).toContain('/follow-up-tasks/t1/take');
    tomas[0].flush([]);
  });

  it('⛔ [ICR.SEG.21] si otra persona ganó el producto, salta al siguiente en vez de insistir', async () => {
    await montar(COMPLETA);
    const t = apartados();
    expect(t.length).toBe(1);
    t[0].flush({ code: 'LO_TIENE_OTRA_PERSONA' }, { status: 409, statusText: 'Conflict' });
    f.detectChanges();
    // Pidió el recorrido otra vez: así salta al siguiente producto libre.
    http.expectOne((q) => q.url.endsWith('/follow-up-tasks/mine/route')).flush(ruta(['B-A', 'B', 'A', [['BA010', ['t2']]]]));
    f.detectChanges();
    expect(texto()).toContain('Bodega · pasillo A');
  });

  it('⛔ [ICR.SEG.21] un error de RED no recarga: lo que la persona tiene enfrente se queda', async () => {
    await montar(COMPLETA);
    const t = apartados();
    t[0].error(new ProgressEvent('error'), { status: 0, statusText: 'sin red' });
    f.detectChanges();
    // Ni una petición más: recargar acá le cambiaría el producto de la mano a quien está contando.
    http.expectNone((q) => q.url.endsWith('/follow-up-tasks/mine/route'));
    expect(texto()).toContain('CHOC OSCURO');
  });

  it('lo contado va al lugar donde está; el mismo producto en el lugar de al lado empieza con el campo vacío', async () => {
    await montar(COMPLETA);
    await teclear('input.bc-num', '5');
    tocar('PZA');
    tocar('Guardar conteo');
    const q = parada('t1');
    expect(q.request.body).toEqual({ bin_code: 'TA033', quantity: 5, unit: 'PZA' });
    q.flush(contado(ruta(['T-A', 'T', 'A', [['TA040', ['t1']]]], ['B-A', 'B', 'A', [['BA010', ['t2']]]])));
    f.detectChanges();
    await f.whenStable();
    expect(el().querySelector('.bc-bin')!.textContent!.trim()).toBe('TA040');
    expect((el().querySelector('input.bc-num') as HTMLInputElement).value).toBe('');
    expect(texto()).toContain('Listo: CHOC OSCURO, 5 piezas en TA033.');
    // Mismo pasillo: no se anuncia cambio.
    expect(el().querySelector('.bc-cambio')).toBeNull();
  });

  it('⭐ al pasar a la bodega se anuncia «Ahora: Bodega · pasillo A», en la región que oye el lector', async () => {
    await montar(ruta(['T-A', 'T', 'A', [['TA040', ['t1']]]], ['B-A', 'B', 'A', [['BA010', ['t2']]]]));
    await teclear('input.bc-num', '1');
    tocar('CJA');
    tocar('Guardar conteo');
    parada('t1').flush(contado(ruta(['B-A', 'B', 'A', [['BA010', ['t2']]]]), { task: { status: 'hecha', quantity: 325, pending_stops: [] } }));
    f.detectChanges();
    const lugar = el().querySelector('.bc-lugar')!;
    expect(lugar.getAttribute('aria-live')).toBe('polite');
    expect(lugar.querySelector('.bc-cambio')!.textContent).toContain('Ahora: Bodega · pasillo A');
    expect(lugar.querySelector('.bc-bin')!.textContent!.trim()).toBe('BA010');
    expect(texto()).toContain('Chicle');
    expect(lugar.textContent).toContain('Es el último aquí');
  });

  it('«No hay aquí» pide confirmar y manda cero al lugar', async () => {
    await montar(COMPLETA);
    tocar('No hay aquí');
    expect(texto()).toContain('¿No hay aquí? Se guarda como cero.');
    tocar('Sí, no hay');
    const q = parada('t1');
    expect(q.request.body).toEqual({ bin_code: 'TA033', quantity: 0, unit: 'PZA' });
    q.flush(contado(ruta(['T-A', 'T', 'A', [['TA040', ['t1']]]])));
    f.detectChanges();
    expect(texto()).toContain('Listo: CHOC OSCURO, no hay en TA033.');
  });

  it('«Lo vi en otro lugar» pide la ubicación, la manda, y vuelve al lugar de aquí con el campo vacío', async () => {
    await montar(COMPLETA);
    tocar('Lo vi en otro lugar');
    expect(boton('No hay aquí')).toBeUndefined();
    await teclear('input.bc-num', '2');
    tocar('PAQ');
    expect(boton('Guardar conteo')!.disabled).toBe(true); // falta dónde
    await teclear('input.bc-texto', ' tz 001 ');
    tocar('Guardar conteo');
    const q = parada('t1');
    expect(q.request.body).toEqual({ bin_code: 'TZ001', quantity: 2, unit: 'PAQ' });
    q.flush(contado(COMPLETA));
    f.detectChanges();
    await f.whenStable();
    expect(el().querySelector('.bc-bin')!.textContent!.trim()).toBe('TA033');
    expect(el().querySelector('input.bc-texto')).toBeNull();
    expect((el().querySelector('input.bc-num') as HTMLInputElement).value).toBe('');
    expect(texto()).toContain('Listo: CHOC OSCURO, 2 paquetes en TZ001.');
  });

  it('⭐ DS17: 1 caja + 2 paquetes en un lugar se manda como dos partes, una sola vez aunque se toque dos veces', async () => {
    await montar(COMPLETA);
    await teclear('input.bc-num', '1');
    tocar('CJA');
    tocar('Agregar otra unidad');
    expect(texto()).toContain('¿Y cuánto más encontraste?');
    // Nunca atada: las tres unidades siguen a la mano.
    for (const u of ['PZA', 'PAQ', 'CJA']) expect(boton(u)!.disabled).toBe(false);
    tocar('PAQ');
    await teclear('input.bc-num', '2');
    expect(texto()).toContain('1 caja + 2 paquetes = 352 piezas');
    boton('Guardar conteo')!.click();
    boton('Guardar conteo')!.click();
    f.detectChanges();
    const q = parada('t1');
    expect(q.request.body).toEqual({ bin_code: 'TA033', parts: [{ unit: 'CJA', quantity: 1 }, { unit: 'PAQ', quantity: 2 }] });
    q.flush(contado(ruta(['T-A', 'T', 'A', [['TA040', ['t1']]]])));
  });

  it('«Lo que no tiene lugar»: búscalo en tienda y bodega, sin «otro lugar», y se manda sin ubicación', async () => {
    await montar(ruta(['SIN-LUGAR', null, null, [[null, ['t3']]]]));
    expect(texto()).toContain('Lo que no tiene lugar');
    expect(texto()).toContain('Búscalo en tienda y bodega');
    expect(boton('Lo vi en otro lugar')).toBeUndefined();
    await teclear('input.bc-num', '7');
    tocar('PZA');
    tocar('Guardar conteo');
    const q = parada('t3');
    expect(q.request.body).toEqual({ bin_code: null, quantity: 7, unit: 'PZA' });
    q.flush(contado({ tasks: [], steps: [], counted: [] }, { list: { status: 'terminada', close_reason: 'sin_productos' } }));
    f.detectChanges();
    // [ICR.SEG.20] Texto nuevo: con DS20 la lista es de la sucursal, no «tuya».
    expect(texto()).toContain('No queda nada por contar.');
  });

  it('si ese lugar ya lo contó alguien, dice qué pasó y pide el recorrido otra vez', async () => {
    await montar(COMPLETA);
    await teclear('input.bc-num', '3');
    tocar('PZA');
    tocar('Guardar conteo');
    parada('t1').flush(
      { code: 'PARADA_YA_CONTADA', message: 'Ese producto ya está contado en este lugar; lo asentado no se cambia. Avisa a Prevención si te equivocaste.' },
      { status: 409, statusText: 'Conflict' },
    );
    f.detectChanges();
    http.expectOne((q) => q.url.endsWith('/follow-up-tasks/mine/route')).flush(ruta(['B-A', 'B', 'A', [['BA010', ['t2']]]]));
    f.detectChanges();
    expect(texto()).toContain('ya está contado en este lugar');
    expect(el().querySelector('.bc-bin')!.textContent!.trim()).toBe('BA010');
  });

  it('un producto sin unidad en Kepler no atora el recorrido: «Seguir con otro»', async () => {
    const r =ruta(['T-A', 'T', 'A', [['TA033', ['t1', 't2']]]]);
    r.tasks = [{ ...CHOC, units: [] }, CHICLE];
    await montar(r);
    expect(texto()).toContain('no tiene unidad en Kepler');
    expect(boton('Guardar conteo')).toBeUndefined();
    tocar('Seguir con otro');
    expect(texto()).toContain('Chicle');
  });
});
