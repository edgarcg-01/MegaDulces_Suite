import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { signal } from '@angular/core';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideRouter } from '@angular/router';
import { Subject } from 'rxjs';
import { AuthService } from '../../../core/services/auth.service';
import { InventoryMonitorSocketService } from '../../comercial/inventory-monitor-socket.service';
import { AlmacenSeguimientoRecorridoComponent } from './almacen-seguimiento-recorrido.component';
import type { MyFollowUpRoute, MyFollowUpTask } from '../seguimiento/seguimiento.api';

/**
 * `[ICR.SEG.32]` «Siempre debemos agregar que seleccionen las unidades de medida que encuentren» (Edgar, 2026-12-31, tercera vez). El
 * producto de la prueba va por paquete y su ficha no trae la pieza: el caso de 106 de los 181 que se midieron ese día.
 */
const tarea = (id: string, o: Partial<MyFollowUpTask> = {}): MyFollowUpTask => ({
  task_id: id, count_id: 'c1', folio: 'INV-1', warehouse: 'Padre Hidalgo', kind: 'recontar', sku: '70972', name: 'CHOC OSCURO',
  map_bins: ['TA044'], unit_base: 'PAQ', units: [{ unit: 'PAQ', factor: 1, native: true }], due_at: '2027-01-07T12:00:00Z', ...o,
});
const ruta = (...ts: MyFollowUpTask[]): MyFollowUpRoute => ({ tasks: ts, counted: [], steps: [{ key: 'T-A', zone: 'T', aisle: 'A', stops: [{ bin_code: 'TA044', task_ids: ts.map((t) => t.task_id) }] }] });
const CON_CAJA = tarea('t1', { units: [{ unit: 'PAQ', factor: 1, native: true }, { unit: 'CJA', factor: 24, native: false }] });

describe('[ICR.SEG.32] escoger la unidad que se encontró, en el teléfono', () => {
  let http: HttpTestingController;
  let f: ComponentFixture<AlmacenSeguimientoRecorridoComponent>;
  const el = () => f.nativeElement as HTMLElement;
  const limpio = (e: Element | null | undefined) => (e?.textContent ?? '').replace(/\s+/g, ' ').trim();
  const montar = async (r: MyFollowUpRoute) => {
    await TestBed.configureTestingModule({
      imports: [AlmacenSeguimientoRecorridoComponent],
      providers: [
        provideHttpClient(), provideHttpClientTesting(), provideRouter([]),
        { provide: AuthService, useValue: { user: signal({ sub: 'u1' }) } },
        { provide: InventoryMonitorSocketService, useValue: { watchFollowUp: () => undefined, followUp$: new Subject() } },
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
  const campo = (rotulo: string, dentro = '.bc-page') => [...el().querySelectorAll(`${dentro} label`)].find((l) => limpio(l) === rotulo)?.querySelector('input') as HTMLInputElement | undefined;
  const teclear = async (rotulo: string, v: string, dentro?: string) => {
    await f.whenStable();
    const inp = campo(rotulo, dentro);
    expect(inp, `campo «${rotulo}»`).toBeTruthy();
    inp!.value = v;
    inp!.dispatchEvent(new Event('input'));
    f.detectChanges();
  };
  const tocar = (rotulo: string, dentro = '.bc-page') => {
    const b = [...el().querySelectorAll<HTMLButtonElement>(`${dentro} button`)].find((x) => limpio(x) === rotulo);
    expect(b, `botón «${rotulo}»`).toBeTruthy();
    b!.click();
    f.detectChanges();
  };
  const unidades = (grupo = 'En qué unidad contaste') => [...el().querySelectorAll(`[aria-label="${grupo}"] button`)].map(limpio);
  const guardado = () => {
    tocar('Guardar conteo');
    const qs = http.match((q) => q.method === 'POST' && q.url.endsWith('/stops'));
    expect(qs).toHaveLength(1);
    return qs[0].request.body;
  };

  beforeEach(() => localStorage.clear());
  afterEach(() => { desmontar(); localStorage.clear(); });

  it('⭐ los botones salen siempre, aunque la ficha traiga una sola; «Más unidades» da las demás y al escoger se pliegan', async () => {
    await montar(ruta(tarea('t1')));
    expect(unidades()).toEqual(['PAQ', 'Más unidades']);
    tocar('Más unidades');
    expect(unidades()).toEqual(['PAQ', 'PZA', 'CJA', 'KG', 'BTO', 'CUB']);
    tocar('PZA');
    expect(unidades()).toEqual(['PAQ', 'PZA', 'Más unidades']);
    expect(el().querySelector('[aria-pressed="true"]')?.getAttribute('aria-label')).toBe('Piezas');
    expect(campo('¿Cuántas piezas encontraste?')).toBeTruthy();
    expect(campo('¿Cuántas piezas trae el paquete?')).toBeTruthy();
  });

  it('⭐ 3 paquetes + 5 piezas sueltas: propone la pieza cuando la ficha se acaba, no promete total y manda lo que dijo', async () => {
    await montar(ruta(tarea('t1')));
    await teclear('¿Cuántos paquetes encontraste?', '3');
    expect(campo('¿Cuántas piezas trae el paquete?')).toBeUndefined();
    tocar('Agregar otra unidad');
    await teclear('¿Y cuánto más encontraste?', '5');
    expect(limpio(el().querySelector('.bc-total'))).toBe('3 paquetes + 5 piezas');
    await teclear('¿Cuántas piezas trae el paquete?', '12');
    expect(guardado()).toEqual({ bin_code: 'TA044', parts: [{ unit: 'PAQ', quantity: 3 }, { unit: 'PZA', quantity: 5, holds: 12 }] });
  });

  it('quien no sabe cuánto trae lo deja vacío y se guarda igual', async () => {
    await montar(ruta(CON_CAJA));
    tocar('Más unidades');
    tocar('BTO');
    await teclear('¿Cuántos bultos encontraste?', '2');
    expect(campo('¿Cuántos paquetes trae el bulto?')).toBeTruthy();
    expect(limpio(el())).toContain('Si no sabes, déjalo vacío: Prevención lo confirma antes de sumarlo.');
    expect(guardado()).toEqual({ bin_code: 'TA044', quantity: 2, unit: 'BTO' });
  });

  it('⛔ un número que no puede ser se dice ahí mismo y no deja guardar', async () => {
    await montar(ruta(tarea('t1')));
    tocar('Más unidades');
    tocar('PZA');
    await teclear('¿Cuántas piezas encontraste?', '5');
    for (const malo of ['0', '1.5', '7501000000000']) {
      await teclear('¿Cuántas piezas trae el paquete?', malo);
      expect(limpio(el().querySelector('[role="alert"]')), malo).toBe('Ese número no puede ser: revisa cuántas piezas trae el paquete.');
      expect([...el().querySelectorAll('button')].find((b) => limpio(b) === 'Guardar conteo')?.disabled).toBe(true);
    }
    await teclear('¿Cuántas piezas trae el paquete?', '');
    expect(el().querySelector('[role="alert"]')).toBeNull();
    // Volver a la unidad de la ficha quita la pregunta, aunque lo escrito siguiera mal.
    await teclear('¿Cuántas piezas trae el paquete?', '0');
    tocar('PAQ');
    expect(el().querySelector('[role="alert"]')).toBeNull();
    expect(guardado()).toEqual({ bin_code: 'TA044', quantity: 5, unit: 'PAQ' });
  });

  it('⭐ en la otra ubicación también, y cuánto trae no se pregunta dos veces: es el mismo producto', async () => {
    await montar(ruta(tarea('t1')));
    await teclear('¿Cuántos paquetes encontraste?', '3');
    tocar('Agregar otra ubicación');
    http.match((x) => x.url.endsWith('/places')).forEach((q) => q.flush([{ code: 'BF031', zone: 'B', aisle: 'F' }]));
    f.detectChanges();
    const ahi = '.bc-otra';
    await teclear('¿En qué ubicación?', 'BF031', ahi);
    tocar('Más unidades', ahi);
    tocar('PZA', ahi);
    await teclear('¿Cuánto hay ahí?', '7', ahi);
    await teclear('¿Cuántas piezas trae el paquete?', '12', ahi);
    tocar('Agregar', ahi);
    expect(limpio(el().querySelector('.bc-suma'))).toContain('Sin total: Prevención confirma cuánto trae la unidad.');
    expect(limpio(el().querySelector('.bc-suma'))).not.toContain('Total:');
    // Aquí también había piezas: la respuesta ya está puesta.
    tocar('Más unidades');
    tocar('PZA');
    await f.whenStable();
    expect(campo('¿Cuántas piezas trae el paquete?')!.value).toBe('12');
    expect(guardado()).toEqual({ bin_code: 'TA044', quantity: 3, unit: 'PZA', holds: 12, also: [{ bin_code: 'BF031', quantity: 7, unit: 'PZA', holds: 12 }] });
  });

  it('si se cierra la pantalla, al volver están la unidad y cuánto trae', async () => {
    await montar(ruta(tarea('t1')));
    tocar('Más unidades');
    tocar('PZA');
    await teclear('¿Cuántas piezas encontraste?', '5');
    await teclear('¿Cuántas piezas trae el paquete?', '12');
    TestBed.tick();
    f.destroy();
    desmontar();
    await montar(ruta(tarea('t1')));
    await f.whenStable();
    expect([campo('¿Cuántas piezas encontraste?')?.value, campo('¿Cuántas piezas trae el paquete?')?.value]).toEqual(['5', '12']);
  });

  it('el producto que sigue empieza limpio: ni la unidad ni lo que traía el anterior', async () => {
    const dos = tarea('t2', { name: 'Paleta' });
    await montar(ruta(tarea('t1'), dos));
    tocar('Más unidades');
    tocar('PZA');
    await teclear('¿Cuántas piezas encontraste?', '5');
    await teclear('¿Cuántas piezas trae el paquete?', '12');
    tocar('Guardar conteo');
    http.expectOne((q) => q.method === 'POST' && q.url.endsWith('/t1/stops')).flush({
      stop: { task_id: 't1', bin_code: 'TA044', quantity: null, unit: 'PAQ', unit_factor: null, repeated: false },
      task: { status: 'tomada', quantity: null, pending_stops: [] }, list: { status: 'abierta', close_reason: null }, route: ruta(dos),
    });
    f.detectChanges();
    expect(limpio(el())).toContain('Listo: CHOC OSCURO, 5 piezas en TA044.');
    expect(unidades()).toEqual(['PAQ', 'Más unidades']);
    tocar('Más unidades');
    tocar('PZA');
    await f.whenStable();
    expect(campo('¿Cuántas piezas trae el paquete?')!.value).toBe('');
  });

  it('«Listo» del teclado pasa a cuánto trae y de ahí a «Guardar conteo»; no guarda antes de preguntar', async () => {
    await montar(ruta(tarea('t1')));
    tocar('Más unidades');
    tocar('PZA');
    await teclear('¿Cuántas piezas encontraste?', '5');
    campo('¿Cuántas piezas encontraste?')!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
    await new Promise((r) => setTimeout(r, 5));
    expect(http.match((q) => q.url.endsWith('/stops'))).toHaveLength(0);
    expect(document.activeElement).toBe(campo('¿Cuántas piezas trae el paquete?'));
  });
});
