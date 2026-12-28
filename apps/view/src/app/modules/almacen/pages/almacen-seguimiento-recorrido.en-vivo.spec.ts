import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideRouter } from '@angular/router';
import { Subject } from 'rxjs';
import { AlmacenSeguimientoRecorridoComponent } from './almacen-seguimiento-recorrido.component';
import { InventoryMonitorSocketService, type FollowUpLiveEvent } from '../../comercial/inventory-monitor-socket.service';
import type { MyFollowUpRoute, MyFollowUpTask } from '../seguimiento/seguimiento.api';

/**
 * `[ICR.SEG.16]` R2: con DS20 la lista es de TODA la sucursal, así que varias personas la trabajan a la vez y la
 * pantalla tiene que enterarse de lo que toman los demás.
 *
 * ⛔ **Lo que de verdad cuida esta prueba** es lo contrario de lo obvio: que el aviso **no** recargue mientras la
 * persona está tecleando. Recargar vacía la captura, así que un aviso ajeno llegado en mal momento le borraría lo
 * que acaba de contar — el mismo defecto que en el conteo del 13+13 costó capturas perdidas. El aviso espera, y se
 * aplica recién cuando ya no hay nada que perder.
 */
const tarea = (id: string, o: Partial<MyFollowUpTask> = {}): MyFollowUpTask => ({
  task_id: id, count_id: 'c1', folio: 'INV-2026-00031', warehouse: '8 Esquinas', kind: 'recontar', sku: '70972', name: 'CHOC OSCURO',
  map_bins: ['TA033'], unit_base: 'PZA',
  units: [{ unit: 'PZA', factor: 1, native: true }, { unit: 'CJA', factor: 320, native: false }],
  due_at: '2026-12-31T12:00:00Z', ...o,
});
const RUTA: MyFollowUpRoute = {
  tasks: [tarea('t1'), tarea('t2', { name: 'Chicle', sku: '10002', map_bins: ['BA010'] })],
  steps: [
    { key: 'T-A', zone: 'T', aisle: 'A', stops: [{ bin_code: 'TA033', task_ids: ['t1'] }] },
    { key: 'B-A', zone: 'B', aisle: 'A', stops: [{ bin_code: 'BA010', task_ids: ['t2'] }] },
  ],
  counted: [],
};
const AVISO: FollowUpLiveEvent = {
  type: 'followup', count_id: 'c1', task_id: 't2', state: 'tomada', by_name: 'Juan Pérez', at: '2026-12-28T10:00:00Z',
};

describe('[ICR.SEG.16] el recorrido oye lo que toman los demás', () => {
  let http: HttpTestingController;
  let f: ComponentFixture<AlmacenSeguimientoRecorridoComponent>;
  let followUp$: Subject<FollowUpLiveEvent>;
  let vistos: string[];
  const el = () => f.nativeElement as HTMLElement;

  const montar = async () => {
    vistos = [];
    followUp$ = new Subject<FollowUpLiveEvent>();
    await TestBed.configureTestingModule({
      imports: [AlmacenSeguimientoRecorridoComponent],
      providers: [
        provideHttpClient(), provideHttpClientTesting(), provideRouter([]),
        { provide: InventoryMonitorSocketService, useValue: { followUp$, watchFollowUp: (id: string) => vistos.push(id), connected: () => true } },
      ],
    }).compileComponents();
    http = TestBed.inject(HttpTestingController);
    f = TestBed.createComponent(AlmacenSeguimientoRecorridoComponent);
    f.detectChanges();
    http.expectOne((q) => q.url.endsWith('/follow-up-tasks/mine/route')).flush(RUTA);
    f.detectChanges();
    await f.whenStable();
  };
  const teclear = async (v: string) => {
    await f.whenStable();
    const inp = el().querySelector('input') as HTMLInputElement;
    inp.value = v;
    inp.dispatchEvent(new Event('input'));
    f.detectChanges();
  };

  afterEach(() => {
    // [ICR.SEG.21] La pantalla aparta lo que muestra: ese POST se retira aquí; lo prueba el spec del componente.
    http?.match((q) => q.method === 'POST' && q.url.endsWith('/take'));
    http?.verify();
  });

  it('se suscribe al folio de su propia lista, una sola vez', async () => {
    await montar();
    expect(vistos).toEqual(['c1']);
  });

  it('con el campo vacío, un aviso ajeno recarga la lista', async () => {
    await montar();
    followUp$.next(AVISO);
    f.detectChanges();
    http.expectOne((q) => q.url.endsWith('/follow-up-tasks/mine/route')).flush(RUTA);
    f.detectChanges();
  });

  it('⛔ mientras teclea, el aviso NO recarga: lo tecleado se queda', async () => {
    await montar();
    await teclear('12');
    followUp$.next(AVISO);
    f.detectChanges();
    // Ninguna petición: si recargara, `mostrar()` vaciaría la captura.
    http.expectNone((q) => q.url.endsWith('/follow-up-tasks/mine/route'));
    expect((el().querySelector('input') as HTMLInputElement).value).toBe('12');
  });

  it('el aviso que esperó se aplica en cuanto se guarda la captura', async () => {
    await montar();
    await teclear('12');
    followUp$.next(AVISO);
    f.detectChanges();
    http.expectNone((q) => q.url.endsWith('/follow-up-tasks/mine/route'));

    const guardar = [...el().querySelectorAll('button')].find((b) => (b.textContent ?? '').includes('Guardar')) as HTMLButtonElement;
    guardar.click();
    f.detectChanges();
    http.expectOne((q) => q.method === 'POST' && q.url.includes('/stops')).flush({
      stop: { task_id: 't1', bin_code: 'TA033', quantity: 12, unit: 'PZA', unit_factor: 1, repeated: false },
      task: { status: 'hecha', quantity: 12, pending_stops: [] },
      list: { status: 'abierta', close_reason: null },
      route: { ...RUTA, tasks: [RUTA.tasks[1]], counted: [] },
    });
    f.detectChanges();
    await f.whenStable();
    // Al limpiarse la captura, el aviso pendiente se cobra.
    http.expectOne((q) => q.url.endsWith('/follow-up-tasks/mine/route')).flush(RUTA);
    f.detectChanges();
  });
});
