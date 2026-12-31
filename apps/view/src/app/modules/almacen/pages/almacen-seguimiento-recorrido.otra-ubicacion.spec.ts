import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { signal } from '@angular/core';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideRouter } from '@angular/router';
import { Subject } from 'rxjs';
import { AuthService } from '../../../core/services/auth.service';
import { InventoryMonitorSocketService } from '../../comercial/inventory-monitor-socket.service';
import { AlmacenSeguimientoRecorridoComponent } from './almacen-seguimiento-recorrido.component';
import type { CountedFollowUpStop, FollowUpPlace, MyFollowUpRoute, MyFollowUpTask } from '../seguimiento/seguimiento.api';

/**
 * `[ICR.SEG.31]` «Agregar otra ubicación» (Edgar, 2026-12-31): «me manda a tienda pero yo sé que existe en bodega… u otra
 * ubicación». Se anota ahí mismo y se guarda todo junto, UN POST. Reemplaza a «Lo vi en otro lugar». Los totales, a mano.
 */
const tarea = (id: string, o: Partial<MyFollowUpTask> = {}): MyFollowUpTask => ({
  task_id: id, count_id: 'c1', folio: 'INV-2026-00034', warehouse: 'Padre Hidalgo', kind: 'recontar', sku: '70972', name: 'CHOC OSCURO',
  map_bins: ['TA044'], unit_base: 'PZA', units: [{ unit: 'PZA', factor: 1, native: true }, { unit: 'CJA', factor: 24, native: false }], due_at: '2027-01-07T12:00:00Z', ...o,
});
const CHOC = tarea('t1');
const SIN = tarea('t3', { name: 'Paleta', sku: '10003', map_bins: [] });
const RUTA: MyFollowUpRoute = {
  tasks: [CHOC, SIN], counted: [],
  steps: [
    { key: 'T-A', zone: 'T', aisle: 'A', stops: [{ bin_code: 'TA044', task_ids: ['t1'] }] },
    { key: 'SIN-LUGAR', zone: null, aisle: null, stops: [{ bin_code: null, task_ids: ['t3'] }] },
  ],
};
const SOLO_SIN: MyFollowUpRoute = { tasks: [SIN], counted: [], steps: [RUTA.steps[1]] };
const SOLO_CHOC: MyFollowUpRoute = { tasks: [CHOC], counted: [], steps: [RUTA.steps[0]] };
const LUGARES: FollowUpPlace[] = [
  { code: 'BF031', zone: 'B', aisle: 'F' }, { code: 'BF032', zone: 'B', aisle: 'F' }, { code: 'TA044', zone: 'T', aisle: 'A' }, { code: 'TA050', zone: 'T', aisle: 'A' },
];
const contado = (route: MyFollowUpRoute): CountedFollowUpStop => ({
  stop: { task_id: 't1', bin_code: 'TA044', quantity: 12, unit: 'PZA', unit_factor: 1, repeated: false },
  task: { status: 'hecha', quantity: 52, pending_stops: [] }, list: { status: 'abierta', close_reason: null }, route,
});

describe('[ICR.SEG.31] Agregar otra ubicación en el teléfono', () => {
  let http: HttpTestingController;
  let f: ComponentFixture<AlmacenSeguimientoRecorridoComponent>;
  let avisos: Subject<unknown>;
  const el = () => f.nativeElement as HTMLElement;
  const limpio = (e: Element | null) => (e?.textContent ?? '').replace(/\s+/g, ' ').trim();
  const boton = (etiqueta: string) => [...el().querySelectorAll('button')].find((b) => limpio(b) === etiqueta || b.getAttribute('aria-label') === etiqueta) as HTMLButtonElement | undefined;
  const montar = async (r: MyFollowUpRoute = RUTA, uid = 'u1') => {
    avisos = new Subject();
    await TestBed.configureTestingModule({
      imports: [AlmacenSeguimientoRecorridoComponent],
      providers: [
        provideHttpClient(), provideHttpClientTesting(), provideRouter([]),
        { provide: AuthService, useValue: { user: signal({ sub: uid }) } },
        { provide: InventoryMonitorSocketService, useValue: { watchFollowUp: () => undefined, followUp$: avisos } },
      ],
    }).compileComponents();
    http = TestBed.inject(HttpTestingController);
    f = TestBed.createComponent(AlmacenSeguimientoRecorridoComponent);
    f.detectChanges();
    http.expectOne((q) => q.url.endsWith('/follow-up-tasks/mine/route')).flush(r);
    f.detectChanges();
    await f.whenStable();
    f.detectChanges();
  };
  const desmontar = () => {
    http?.match((q) => q.method === 'POST' && q.url.endsWith('/take'));
    http?.verify({ ignoreCancelled: true });
    TestBed.resetTestingModule();
  };
  const teclear = async (sel: string, v: string) => {
    await f.whenStable();
    const inp = el().querySelector(sel) as HTMLInputElement;
    inp.value = v;
    inp.dispatchEvent(new Event('input'));
    f.detectChanges();
    return inp;
  };
  const tocar = (etiqueta: string) => {
    const b = boton(etiqueta);
    expect(b, `botón «${etiqueta}»`).toBeTruthy();
    b!.click();
    f.detectChanges();
  };
  const abrir = (etiqueta = 'Agregar otra ubicación', lugares: FollowUpPlace[] | null = LUGARES) => {
    tocar(etiqueta);
    const [q] = http.match((x) => x.url.endsWith('/places'));
    if (q && lugares) q.flush(lugares);
    f.detectChanges();
  };
  const agregar = async (codigo: string, cuanto: string) => {
    await teclear('input.bc-texto', codigo);
    await teclear('.bc-otra input.bc-num', cuanto);
    tocar('Agregar');
  };
  const paradas = (id: string) => http.match((q) => q.method === 'POST' && q.url.endsWith(`/follow-up-tasks/${id}/stops`));
  const suma = () => [...el().querySelectorAll('.bc-suma li')].map(limpio);

  beforeEach(() => localStorage.clear());
  afterEach(() => { desmontar(); localStorage.clear(); });

  it('⭐ TA044 12 + BF031 40 = 52 piezas: se ve el total y se guarda en UN POST, aunque se toque dos veces', async () => {
    await montar();
    expect(boton('Lo vi en otro lugar')).toBeUndefined();
    await teclear('input.bc-num', '12');
    abrir();
    await agregar(' bf 031 ', '40');
    expect(el().querySelector('.bc-otra')).toBeNull();
    expect(suma()).toEqual(['TA044 Tienda 12 piezas', 'BF031 Bodega 40 piezas']);
    expect(limpio(el().querySelector('.bc-suma .bc-total'))).toBe('Total: 52 piezas');
    boton('Guardar conteo')!.click();
    boton('Guardar conteo')!.click();
    f.detectChanges();
    const qs = paradas('t1');
    expect(qs).toHaveLength(1);
    expect(qs[0].request.body).toEqual({ bin_code: 'TA044', quantity: 12, unit: 'PZA', also: [{ bin_code: 'BF031', quantity: 40, unit: 'PZA' }] });
    qs[0].flush(contado(SOLO_SIN));
    f.detectChanges();
    expect(limpio(el())).toContain('Listo: CHOC OSCURO, 12 piezas en TA044 y 40 piezas en BF031.');
    // El producto que sigue empieza limpio.
    expect(el().querySelector('.bc-suma')).toBeNull();
  });

  it('varias ubicaciones, en la unidad de cada una, y se puede quitar una: 2 cajas de 24 + 5 piezas + 1 pieza = 54', async () => {
    await montar();
    await teclear('input.bc-num', '5');
    abrir();
    tocar('Cancelar');
    abrir();
    await teclear('input.bc-texto', 'BF031');
    await teclear('.bc-otra input.bc-num', '2');
    [...el().querySelectorAll<HTMLButtonElement>('.bc-otra .bc-chip--unidad')].find((b) => limpio(b) === 'CJA')!.click();
    f.detectChanges();
    tocar('Agregar');
    abrir();
    await agregar('BF032', '9');
    abrir();
    await agregar('TA050', '1');
    tocar('Quitar BF032');
    expect(suma()).toEqual(['TA044 Tienda 5 piezas', 'BF031 Bodega 2 cajas', 'TA050 Tienda 1 pieza']);
    expect(limpio(el().querySelector('.bc-suma .bc-total'))).toBe('Total: 54 piezas');
  });

  it('sugiere los códigos al teclear dos letras; el Enter del lector pasa a la cantidad sin guardar nada', async () => {
    await montar();
    abrir();
    const campo = await teclear('input.bc-texto', 'bf');
    const sugeridas = () => [...el().querySelectorAll('.bc-otra [aria-label="Ubicaciones que coinciden"] button')].map(limpio);
    expect(sugeridas()).toEqual(['BF031 Bodega', 'BF032 Bodega']);
    campo.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
    await new Promise((r) => setTimeout(r));
    expect(document.activeElement).toBe(el().querySelector('.bc-otra input.bc-num'));
    expect(paradas('t1')).toHaveLength(0);
    // Donde ya está parada no se ofrece.
    await teclear('input.bc-texto', 'TA0');
    expect(sugeridas()).toEqual(['TA050 Tienda']);
  });

  it('⛔ no existe, es la de aquí, ya está en la lista, ya se contó o le falta cantidad: lo dice y no la agrega', async () => {
    await montar({ ...RUTA, counted: [{ task_id: 't1', bin_code: 'TA050', quantity: 3, unit: 'PZA', unit_factor_source: 'nativa', counted_by: 'u1' }] });
    abrir();
    const error = () => limpio(el().querySelector('#bc-otra-error'));
    await agregar('ZZ999', '4');
    expect(error()).toBe('La ubicación ZZ999 no existe en esta sucursal.');
    await agregar('TA044', '4');
    expect(error()).toBe('TA044 es donde estás: anótalo arriba.');
    await agregar('TA050', '4');
    expect(error()).toBe('Este producto ya se contó en TA050.');
    await agregar('BF031', '');
    expect(error()).toBe('Escribe cuánto hay en BF031.');
    await agregar('BF031', '0');
    expect(error()).toBe('Escribe cuánto hay en BF031.');
    await agregar('', '4');
    expect(error()).toBe('Escribe o escanea la ubicación.');
    expect(suma()).toEqual([]);
    await agregar('BF031', '4');
    abrir();
    await agregar('BF031', '4');
    expect(error()).toBe('BF031 ya está en la lista. Quítala para corregirla.');
  });

  it('⛔ lo que quedó a medias en el panel no se pierde: completo entra al guardar; incompleto, detiene y lo dice', async () => {
    await montar();
    await teclear('input.bc-num', '12');
    abrir();
    await teclear('input.bc-texto', 'BF031');
    tocar('Guardar conteo');
    expect(paradas('t1')).toHaveLength(0);
    expect(limpio(el().querySelector('#bc-otra-error'))).toBe('Escribe cuánto hay en BF031.');
    await teclear('.bc-otra input.bc-num', '40');
    tocar('Guardar conteo');
    const [q] = paradas('t1');
    expect(q.request.body.also).toEqual([{ bin_code: 'BF031', quantity: 40, unit: 'PZA' }]);
  });

  it('«No hay aquí» guarda cero aquí y lo de la otra', async () => {
    await montar();
    abrir();
    await agregar('BF031', '40');
    // Sin decir cuánto hay aquí, no se puede guardar ni se promete un total.
    expect(boton('Guardar conteo')!.disabled).toBe(true);
    expect(suma()[0]).toBe('TA044 Tienda falta contar');
    expect(el().querySelector('.bc-suma .bc-total')).toBeNull();
    tocar('No hay aquí');
    tocar('Sí, no hay');
    const [q] = paradas('t1');
    expect(q.request.body).toEqual({ bin_code: 'TA044', quantity: 0, unit: 'PZA', also: [{ bin_code: 'BF031', quantity: 40, unit: 'PZA' }] });
    q.flush(contado(SOLO_SIN));
    f.detectChanges();
    expect(limpio(el())).toContain('Listo: CHOC OSCURO, no hay en TA044 y 40 piezas en BF031.');
  });

  it('un producto sin lugar: basta decir dónde apareció', async () => {
    await montar(SOLO_SIN);
    abrir('Agregar ubicación');
    await agregar('BF031', '7');
    expect(suma()).toEqual(['BF031 Bodega 7 piezas']);
    expect(limpio(el().querySelector('.bc-suma .bc-total'))).toBe('Total: 7 piezas');
    tocar('Guardar conteo');
    const [q] = paradas('t3');
    expect(q.request.body).toEqual({ bin_code: null, quantity: 0, unit: 'PZA', also: [{ bin_code: 'BF031', quantity: 7, unit: 'PZA' }] });
    q.flush(contado(SOLO_CHOC));
    f.detectChanges();
    expect(limpio(el())).toContain('Listo: Paleta, 7 piezas en BF031.');
  });

  it('⭐ si se cierra la pantalla a medias, al volver está lo escrito; otra persona en el mismo teléfono no lo ve', async () => {
    await montar();
    await teclear('input.bc-num', '12');
    abrir();
    await agregar('BF031', '40');
    desmontar();
    await montar(RUTA, 'u2');
    expect(suma()).toEqual([]);
    desmontar();
    await montar();
    expect(limpio(el())).toContain('Recuperamos lo que habías escrito.');
    expect((el().querySelector('input.bc-num') as HTMLInputElement).value).toBe('12');
    expect(suma()[1]).toBe('BF031 Bodega 40 piezas');
    // Guardado, el borrador se va.
    tocar('Guardar conteo');
    paradas('t1')[0].flush(contado(SOLO_SIN));
    f.detectChanges();
    expect(Object.keys(localStorage).filter((k) => k.includes('|t1|'))).toEqual([]);
  });

  it('⛔ un aviso de otra persona no recarga encima de lo agregado', async () => {
    await montar();
    abrir();
    await agregar('BF031', '40');
    avisos.next({});
    http.expectNone((q) => q.url.endsWith('/follow-up-tasks/mine/route'));
    expect(suma()).toHaveLength(2);
  });
});
