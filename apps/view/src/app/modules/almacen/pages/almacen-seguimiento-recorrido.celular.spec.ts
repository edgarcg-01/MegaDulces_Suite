import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideRouter } from '@angular/router';
import { AlmacenSeguimientoRecorridoComponent } from './almacen-seguimiento-recorrido.component';
import { CountFocusService } from '../../../core/services/count-focus.service';
import type { CountedFollowUpStop, MyFollowUpRoute, MyFollowUpTask } from '../seguimiento/seguimiento.api';

/**
 * `[ICR.SEG.14]` Lo que se vio en el celular el 21-dic (prod, 390 px): el pasillo salía dos veces al cambiar de zona
 * («Ahora: Bodega · pasillo A» y debajo «Bodega · pasillo A»), y la pantalla traía el marco de la app (barra de arriba,
 * migas y «Más»), que se comía unos 150 px: con el teclado abierto la ubicación se salía por arriba.
 */
const tarea = (id: string, bins: string[]): MyFollowUpTask => ({
  task_id: id, count_id: 'c1', folio: 'INV-2026-00027', warehouse: 'La Piedad Abastos', kind: 'recontar', sku: id, name: `Producto ${id}`,
  map_bins: bins, unit_base: 'PZA', units: [{ unit: 'PZA', factor: 1, native: true }, { unit: 'CJA', factor: 12, native: false }], due_at: '2026-12-28T18:00:00Z',
});
const T1 = tarea('t1', ['TA041']);
const T2 = tarea('t2', ['BA012']);
const tienda: MyFollowUpRoute = {
  tasks: [T1, T2], counted: [],
  steps: [
    { key: 'T-A', zone: 'T', aisle: 'A', stops: [{ bin_code: 'TA041', task_ids: ['t1'] }] },
    { key: 'B-A', zone: 'B', aisle: 'A', stops: [{ bin_code: 'BA012', task_ids: ['t2'] }] },
  ],
};
const bodega: MyFollowUpRoute = { tasks: [T2], counted: [], steps: [tienda.steps[1]] };

describe('[ICR.SEG.14] AlmacenSeguimientoRecorridoComponent · en el celular', () => {
  let http: HttpTestingController;
  let f: ComponentFixture<AlmacenSeguimientoRecorridoComponent>;
  const montar = async () => {
    await TestBed.configureTestingModule({
      imports: [AlmacenSeguimientoRecorridoComponent],
      providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([])],
    }).compileComponents();
    http = TestBed.inject(HttpTestingController);
    f = TestBed.createComponent(AlmacenSeguimientoRecorridoComponent);
    f.detectChanges();
    http.expectOne((q) => q.url.endsWith('/follow-up-tasks/mine/route')).flush(tienda);
    f.detectChanges();
  };

  afterEach(() => {
    // [ICR.SEG.21] La pantalla aparta lo que muestra: ese POST se retira aquí; lo prueba el spec del componente.
    http?.match((q) => q.method === 'POST' && q.url.endsWith('/take'));
    http?.verify({ ignoreCancelled: true });
    TestBed.resetTestingModule();
  });

  it('al pasar a la bodega, el pasillo se dice UNA vez: «Ahora: Bodega · pasillo A»', async () => {
    await montar();
    const el = f.nativeElement as HTMLElement;
    await f.whenStable();
    const inp = el.querySelector('input.bc-num') as HTMLInputElement;
    inp.value = '3';
    inp.dispatchEvent(new Event('input'));
    f.detectChanges();
    [...el.querySelectorAll('button')].find((b) => b.textContent?.trim() === 'Guardar conteo')!.click();
    f.detectChanges();
    const respuesta: CountedFollowUpStop = {
      stop: { task_id: 't1', bin_code: 'TA041', quantity: 3, unit: 'PZA', unit_factor: 1, repeated: false },
      task: { status: 'tomada', quantity: null, pending_stops: [] },
      list: { status: 'abierta', close_reason: null },
      route: bodega,
    };
    http.expectOne((q) => q.method === 'POST' && q.url.endsWith('/follow-up-tasks/t1/stops')).flush(respuesta);
    f.detectChanges();
    const lugar = (el.querySelector('.bc-lugar')!.textContent ?? '').replace(/\s+/g, ' ');
    expect(lugar).toContain('Ahora: Bodega · pasillo A');
    expect(lugar.split('Bodega · pasillo A').length - 1).toBe(1);
    expect(el.querySelector('.bc-bin')!.textContent!.trim()).toBe('BA012');
  });

  it('con el teclado abierto, la barra de «Guardar conteo» no tapa el campo: la página sube lo justo', async () => {
    vi.useFakeTimers();
    try {
      await montar();
      const el = f.nativeElement as HTMLElement;
      const caja = (top: number, bottom: number) => ({ top, bottom, height: bottom - top, left: 0, right: 390, width: 390, x: 0, y: top, toJSON: () => ({}) }) as DOMRect;
      const campo = el.querySelector('input.bc-num') as HTMLInputElement;
      // Medido el 21-dic a 390 × 490: el campo quedaba en 385–433 y la barra empezaba en 386.
      vi.spyOn(campo, 'getBoundingClientRect').mockReturnValue(caja(385, 433));
      vi.spyOn(el.querySelector('.bc-barra') as HTMLElement, 'getBoundingClientRect').mockReturnValue(caja(386, 490));
      const sube = vi.spyOn(window, 'scrollBy').mockImplementation(() => undefined);
      campo.dispatchEvent(new FocusEvent('focus'));
      vi.runAllTimers();
      expect(sube).toHaveBeenCalledWith({ top: 433 + 8 - 386 });
      // Control: un campo que ya queda arriba de la barra no mueve nada.
      sube.mockClear();
      vi.spyOn(campo, 'getBoundingClientRect').mockReturnValue(caja(200, 248));
      campo.dispatchEvent(new FocusEvent('focus'));
      vi.runAllTimers();
      expect(sube).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });

  it('⭐ el teclado sube DESPUÉS del foco: al encogerse la pantalla se vuelve a medir y la página sube', async () => {
    vi.useFakeTimers();
    try {
      await montar();
      const el = f.nativeElement as HTMLElement;
      const caja = (top: number, bottom: number) => ({ top, bottom, height: bottom - top, left: 0, right: 390, width: 390, x: 0, y: top, toJSON: () => ({}) }) as DOMRect;
      const campo = el.querySelector('input.bc-num') as HTMLInputElement;
      const barra = el.querySelector('.bc-barra') as HTMLElement;
      vi.spyOn(campo, 'getBoundingClientRect').mockReturnValue(caja(385, 433));
      const rectBarra = vi.spyOn(barra, 'getBoundingClientRect').mockReturnValue(caja(730, 844)); // sin teclado: libre
      const sube = vi.spyOn(window, 'scrollBy').mockImplementation(() => undefined);
      campo.focus();
      vi.runAllTimers();
      expect(sube).not.toHaveBeenCalled();
      // Sube el teclado: la pantalla mide 490 y la barra queda encima del campo.
      rectBarra.mockReturnValue(caja(386, 490));
      window.dispatchEvent(new Event('resize'));
      vi.runAllTimers();
      expect(sube).toHaveBeenCalledWith({ top: 433 + 8 - 386 });
      // Control: sin un campo de la pantalla enfocado, encogerse no mueve nada.
      sube.mockClear();
      campo.blur();
      window.dispatchEvent(new Event('resize'));
      vi.runAllTimers();
      expect(sube).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });

  it('⭐ se desplaza el contenedor que de verdad se desplaza (el `section.pane` del layout), no la ventana', async () => {
    vi.useFakeTimers();
    try {
      await montar();
      const el = f.nativeElement as HTMLElement;
      // Como en prod el 21-dic: la ventana no se mueve; el contenedor de la pantalla mide 587 de 490.
      const pane = el.parentElement!;
      pane.style.overflowY = 'auto';
      Object.defineProperty(pane, 'scrollHeight', { configurable: true, get: () => 587 });
      Object.defineProperty(pane, 'clientHeight', { configurable: true, get: () => 490 });
      const subePane = vi.fn();
      (pane as unknown as { scrollBy: unknown }).scrollBy = subePane;
      const subeVentana = vi.spyOn(window, 'scrollBy').mockImplementation(() => undefined);
      const caja = (top: number, bottom: number) => ({ top, bottom, height: bottom - top, left: 0, right: 390, width: 390, x: 0, y: top, toJSON: () => ({}) }) as DOMRect;
      const campo = el.querySelector('input.bc-num') as HTMLInputElement;
      vi.spyOn(campo, 'getBoundingClientRect').mockReturnValue(caja(355, 403));
      vi.spyOn(el.querySelector('.bc-barra') as HTMLElement, 'getBoundingClientRect').mockReturnValue(caja(374, 490));
      campo.dispatchEvent(new FocusEvent('focus'));
      vi.runAllTimers();
      expect(subePane).toHaveBeenCalledWith({ top: 403 + 8 - 374 });
      expect(subeVentana).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
      // El contenedor de las pruebas se reusa: se deja como estaba, o la prueba siguiente desplazaría éste.
      const pane = (f.nativeElement as HTMLElement).parentElement!;
      pane.style.overflowY = '';
      delete (pane as unknown as Record<string, unknown>)['scrollHeight'];
      delete (pane as unknown as Record<string, unknown>)['clientHeight'];
      delete (pane as unknown as Record<string, unknown>)['scrollBy'];
      vi.restoreAllMocks();
    }
  });

  it('DS17: con el teclado abierto también quedan a la mano los botones de la unidad, no sólo el número', async () => {
    vi.useFakeTimers();
    try {
      await montar();
      const el = f.nativeElement as HTMLElement;
      const caja = (top: number, bottom: number) => ({ top, bottom, height: bottom - top, left: 0, right: 390, width: 390, x: 0, y: top, toJSON: () => ({}) }) as DOMRect;
      const campo = el.querySelector('input.bc-num') as HTMLInputElement;
      vi.spyOn(campo, 'getBoundingClientRect').mockReturnValue(caja(300, 348)); // el número, libre
      vi.spyOn(el.querySelector('[aria-label="En qué unidad contaste"]') as HTMLElement, 'getBoundingClientRect').mockReturnValue(caja(356, 400));
      vi.spyOn(el.querySelector('.bc-barra') as HTMLElement, 'getBoundingClientRect').mockReturnValue(caja(374, 490));
      const sube = vi.spyOn(window, 'scrollBy').mockImplementation(() => undefined);
      campo.dispatchEvent(new FocusEvent('focus'));
      vi.runAllTimers();
      expect(sube).toHaveBeenCalledWith({ top: 400 + 8 - 374 });
    } finally {
      vi.useRealTimers();
    }
  });

  it('⛔ sin marco mientras está abierta, y el marco vuelve al salir (si no, la suite se queda sin navegación)', async () => {
    await montar();
    const foco = TestBed.inject(CountFocusService);
    expect(foco.sinMarco()).toBe(true);
    f.destroy();
    expect(foco.sinMarco()).toBe(false);
  });
});
