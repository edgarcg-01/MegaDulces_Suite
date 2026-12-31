import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideRouter } from '@angular/router';
import { AlmacenSeguimientoRecorridoComponent } from './almacen-seguimiento-recorrido.component';
import type { MyFollowUpRoute, MyFollowUpTask } from '../seguimiento/seguimiento.api';

/**
 * `[ICR.SEG.14]` Lo que cuidaban las pruebas de la pantalla de uno por uno (retirada el 18-dic por Edgar), ahora en el
 * recorrido: el número con signo, la tecla «Listo» con varias unidades, la lista vencida y el aviso que se queda en el
 * producto. Y DS19: un producto con todos sus lugares contados sigue vivo hasta el final, pero ya no «falta».
 */
const tarea = (id: string, o: Partial<MyFollowUpTask> = {}): MyFollowUpTask => ({
  task_id: id, count_id: 'c1', folio: 'INV-2026-00027', warehouse: 'La Piedad Abastos', kind: 'recontar', sku: '70972', name: 'CHOC OSCURO',
  map_bins: ['TA033'], unit_base: 'PZA',
  units: [{ unit: 'PZA', factor: 1, native: true }, { unit: 'PAQ', factor: 16, native: false }, { unit: 'CJA', factor: 320, native: false }],
  due_at: '2026-12-23T12:00:00Z', ...o,
});
const CHOC = tarea('t1');
const CHICLE = tarea('t2', { name: 'Chicle', sku: '10002', map_bins: ['BA010'] });
const RUTA: MyFollowUpRoute = {
  tasks: [CHOC, CHICLE],
  steps: [
    { key: 'T-A', zone: 'T', aisle: 'A', stops: [{ bin_code: 'TA033', task_ids: ['t1'] }] },
    { key: 'B-A', zone: 'B', aisle: 'A', stops: [{ bin_code: 'BA010', task_ids: ['t2'] }] },
  ],
  counted: [],
};

describe('[ICR.SEG.14] AlmacenSeguimientoRecorridoComponent · lo que no se pierde', () => {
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
    // [ICR.SEG.21] Al abrir aparta el primer producto. Se retira aquí para que «ningún POST» siga midiendo la captura.
    http.match((q) => q.method === 'POST' && q.url.endsWith('/take'));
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
    boton(etiqueta)!.click();
    f.detectChanges();
  };
  const parada = () => http.expectOne((q) => q.method === 'POST' && q.url.endsWith('/follow-up-tasks/t1/stops'));

  afterEach(() => {
    // [ICR.SEG.21] La pantalla aparta lo que muestra: ese POST se retira aquí; lo prueba el spec del componente.
    http?.match((q) => q.method === 'POST' && q.url.endsWith('/take'));
    http?.verify({ ignoreCancelled: true });
    TestBed.resetTestingModule();
  });

  it('DS19: un producto con todos sus lugares contados no cuenta como «te faltan», aunque siga vivo', async () => {
    await montar({ ...RUTA, steps: [RUTA.steps[1]] });
    expect(texto()).toContain('te faltan 1');
    expect(texto()).toContain('Chicle');
  });

  it('un número con signo se avisa al teclear y no se puede guardar', async () => {
    await montar(RUTA);
    await teclear('input.bc-num', '-3');
    expect(el().querySelector('[role="alert"]')).not.toBeNull();
    expect(boton('Guardar conteo')!.disabled).toBe(true);
  });

  it('⛔ con varias unidades, la tecla «Listo» del teclado no guarda a medias: lleva a «Guardar conteo»', async () => {
    await montar(RUTA);
    const inp = await teclear('input.bc-num', '1');
    inp.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
    f.detectChanges();
    http.expectNone((q) => q.method === 'POST');
    expect(document.activeElement?.textContent?.trim()).toBe('Guardar conteo');
  });

  it('⛔ la lista venció: lo dice y no promete que Prevención le asignará más', async () => {
    await montar(RUTA);
    await teclear('input.bc-num', '2');
    tocar('PZA');
    tocar('Guardar conteo');
    parada().flush({ code: 'LISTA_TERMINADA', message: 'La lista venció: ya no se cuenta.' }, { status: 409, statusText: 'Conflict' });
    f.detectChanges();
    http.expectOne((q) => q.url.endsWith('/follow-up-tasks/mine/route')).flush({ tasks: [], steps: [], counted: [] });
    f.detectChanges();
    expect(texto()).toContain('La lista venció');
    // [ICR.SEG.20] Texto nuevo: con DS20 la lista es de la sucursal, no «tuya».
    expect(texto()).toContain('La lista terminó.');
    expect(texto()).not.toContain('Prevención te los asigna');
  });

  it('control: una ubicación que no existe se queda en el producto, con su aviso y lo escrito', async () => {
    await montar(RUTA);
    await teclear('input.bc-num', '2');
    tocar('PZA');
    tocar('Agregar otra ubicación');
    // [ICR.SEG.31] Sin la lista de ubicaciones (no llegó), valida el servidor.
    http.expectOne((q) => q.url.endsWith('/follow-up-tasks/t1/places')).error(new ProgressEvent('error'));
    await teclear('input.bc-texto', 'ZZ999');
    await teclear('.bc-otra input.bc-num', '4');
    tocar('Guardar conteo');
    parada().flush({ code: 'UBICACION_NO_EXISTE', message: 'La ubicación ZZ999 no existe en este almacén.' }, { status: 409, statusText: 'Conflict' });
    f.detectChanges();
    http.expectNone((q) => q.url.endsWith('/follow-up-tasks/mine/route'));
    expect(texto()).toContain('La ubicación ZZ999 no existe en este almacén.');
    expect((el().querySelector('input.bc-num') as HTMLInputElement).value).toBe('2');
    expect((el().querySelector('.bc-suma')!.textContent ?? '').replace(/\s+/g, ' ')).toContain('ZZ999');
  });
});
