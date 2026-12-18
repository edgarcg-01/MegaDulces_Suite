import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideRouter } from '@angular/router';
import { AlmacenSeguimientoContarComponent } from './almacen-seguimiento-contar.component';
import type { CountedFollowUpTask, MyFollowUpTask } from '../seguimiento/seguimiento.api';
import { agregarParte, cuentaDeLasPartes, lineaDeHistoria, rotuloCorto, siguienteUnidad, textoDePartes } from '../seguimiento/seguimiento.logic';

/**
 * `[ICR.SEG.13]` «Buscar y recontar» con varias unidades en una captura (pedido de Edgar, 2026-12-18: «puede haber una
 * caja y 2 paquetes»). El producto es el de su foto: CHOC OSCURO PREMIUM /16 LA ROSA, pieza, paquete de 16 y caja de
 * 320. A mano: 1 caja + 2 paquetes = 320 + 32 = 352 piezas.
 */
const CHOC: MyFollowUpTask = {
  task_id: 't1', count_id: 'c1', folio: 'INV-2026-00027', warehouse: 'La Piedad Abastos', kind: 'recontar', sku: '70972', name: 'CHOC OSCURO PREMIUM /16 LA ROSA',
  map_bins: ['TA033', 'TF123'], unit_base: 'PZA',
  units: [{ unit: 'PZA', factor: 1, native: true }, { unit: 'PAQ', factor: 16, native: false }, { unit: 'CJA', factor: 320, native: false }],
  due_at: '2026-12-23T12:00:00Z',
};

describe('[ICR.SEG.13] las partes, en palabras', () => {
  it('suma con los factores de la ficha y dice el total en la unidad base', () => {
    const p = agregarParte(agregarParte([], 'CJA', 1), 'PAQ', 2);
    expect(textoDePartes(p)).toBe('1 caja + 2 paquetes');
    expect(cuentaDeLasPartes(p, CHOC)).toBe('1 caja + 2 paquetes = 352 piezas');
  });

  it('la misma unidad dos veces se suma a la que ya estaba; sin número no agrega nada', () => {
    expect(agregarParte([{ unit: 'PAQ', quantity: 2 }], 'PAQ', 1)).toEqual([{ unit: 'PAQ', quantity: 3 }]);
    expect(agregarParte([{ unit: 'PAQ', quantity: 2 }], 'CJA', null)).toEqual([{ unit: 'PAQ', quantity: 2 }]);
    expect(agregarParte([], 'CJA', 0)).toEqual([]);
  });

  it('⛔ una unidad que la ficha no tiene no se suma con un factor inventado', () => {
    expect(cuentaDeLasPartes([{ unit: 'CJA', quantity: 1 }, { unit: 'BOLSA', quantity: 2 }], CHOC)).toBe('1 caja + 2 bolsa');
  });

  it('la unidad que sigue es la primera de la ficha sin usar', () => {
    const ops = [{ unit: 'PZA' }, { unit: 'PAQ' }, { unit: 'CJA' }];
    expect(siguienteUnidad(ops, [{ unit: 'CJA', quantity: 1 }])).toBe('PZA');
    expect(siguienteUnidad(ops, [{ unit: 'PZA', quantity: 1 }, { unit: 'PAQ', quantity: 1 }, { unit: 'CJA', quantity: 1 }])).toBeNull();
  });

  it('el botón dice sólo el código: PZA, PAQ, CJA; el medio kilo, ½ KG (su código se leía como unidades)', () => {
    expect(['PZA', 'paq ', 'CJA'].map(rotuloCorto)).toEqual(['PZA', 'PAQ', 'CJA']);
    expect(rotuloCorto('500')).toBe('½ KG');
    expect(rotuloCorto(null)).toBe('');
  });

  it('Prevención lee la nota con varias unidades sin el identificador de quién', () => {
    expect(lineaDeHistoria('2026-12-18 contó 1 CJA + 2 PAQ (352 PZA) en TA033, por 6feb133b-617f-42d5-b41a-81b4733c52d1')).toBe('18 dic: contó 1 cj + 2 paq (352 pz) en TA033');
    // La de una sola unidad, como antes.
    expect(lineaDeHistoria('2026-12-14 contó 2 CJA (640 PZA) en TA033, por 6feb133b-617f-42d5-b41a-81b4733c52d1')).toBe('14 dic: contó 2 cj (640 pz) en TA033');
  });
});

describe('[ICR.SEG.13] montada: 1 caja + 2 paquetes en una captura', () => {
  let http: HttpTestingController;
  afterEach(() => {
    http?.verify({ ignoreCancelled: true });
    TestBed.resetTestingModule();
  });

  it('⭐ agrega la caja, cuenta los paquetes, dice el total y manda las dos partes UNA vez', async () => {
    await TestBed.configureTestingModule({
      imports: [AlmacenSeguimientoContarComponent],
      providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([])],
    }).compileComponents();
    http = TestBed.inject(HttpTestingController);
    const f = TestBed.createComponent(AlmacenSeguimientoContarComponent);
    f.detectChanges();
    http.expectOne((r) => r.url.endsWith('/follow-up-tasks/mine')).flush([CHOC, { ...CHOC, task_id: 't2', name: 'Chicle' }]);
    f.detectChanges();
    const el: HTMLElement = f.nativeElement;
    const texto = () => (el.textContent ?? '').replace(/\s+/g, ' ');
    const boton = (etiqueta: string) => [...el.querySelectorAll('button')].find((b) => (b.textContent ?? '').replace(/\s+/g, ' ').trim() === etiqueta) as HTMLButtonElement | undefined;
    const teclear = async (v: string) => {
      await f.whenStable();
      const inp = el.querySelector('input.bc-num') as HTMLInputElement;
      inp.value = v;
      inp.dispatchEvent(new Event('input'));
      f.detectChanges();
    };

    // Sin número no hay «Agregar otra unidad».
    expect(boton('Agregar otra unidad')).toBeUndefined();
    boton('CJA')!.click();
    f.detectChanges();
    await teclear('1');
    boton('Agregar otra unidad')!.click();
    f.detectChanges();
    await f.whenStable();
    expect((el.querySelector('input.bc-num') as HTMLInputElement).value).toBe('');
    expect(texto()).toContain('Quitar 1 caja');
    // «No está» no se ofrece: borraría lo ya puesto.
    expect(boton('No está')).toBeUndefined();
    // ⛔ Nunca queda atado a una unidad (Edgar, 18-dic): las tres siguen a la mano, con su nombre para el lector,
    // y la pregunta no supone cuál sigue.
    for (const [u, nombre] of [['PZA', 'Piezas'], ['PAQ', 'Paquetes de 16 pz'], ['CJA', 'Cajas de 320 pz']]) {
      expect(boton(u)?.disabled).toBe(false);
      expect(boton(u)?.getAttribute('aria-label')).toBe(nombre);
    }
    expect(el.querySelector('.bc-campo-et')?.textContent?.trim()).toBe('¿Y cuánto más encontraste?');

    boton('PAQ')!.click();
    f.detectChanges();
    await teclear('2');
    expect(texto()).toContain('1 caja + 2 paquetes = 352 piezas');

    boton('Guardar conteo')!.click();
    boton('Guardar conteo')!.click();
    f.detectChanges();
    const req = http.expectOne((r) => r.url.endsWith('/follow-up-tasks/t1/count'));
    expect(req.request.body).toEqual({ parts: [{ unit: 'CJA', quantity: 1 }, { unit: 'PAQ', quantity: 2 }] });
    const respuesta: CountedFollowUpTask = {
      done: { task_id: 't1', quantity: 352, unit: 'PZA', unit_factor: 1, repeated: false }, list: { status: 'abierta', close_reason: null }, next: { ...CHOC, task_id: 't2', name: 'Chicle' },
    };
    req.flush(respuesta);
    f.detectChanges();
    expect(texto()).toContain('Listo: CHOC OSCURO PREMIUM /16 LA ROSA, 1 caja + 2 paquetes.');
    expect(texto()).toContain('Chicle');
    // El siguiente arranca limpio: sin partes del anterior.
    expect(texto()).not.toContain('Quitar');
  });

  const montar = async (tareas: MyFollowUpTask[]) => {
    await TestBed.configureTestingModule({
      imports: [AlmacenSeguimientoContarComponent],
      providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([])],
    }).compileComponents();
    http = TestBed.inject(HttpTestingController);
    const f = TestBed.createComponent(AlmacenSeguimientoContarComponent);
    f.detectChanges();
    http.expectOne((r) => r.url.endsWith('/follow-up-tasks/mine')).flush(tareas);
    f.detectChanges();
    await f.whenStable();
    const el: HTMLElement = f.nativeElement;
    const inp = el.querySelector('input.bc-num') as HTMLInputElement;
    const teclear = (v: string) => { inp.value = v; inp.dispatchEvent(new Event('input')); f.detectChanges(); };
    const boton = (etiqueta: string) => [...el.querySelectorAll('button')].find((b) => (b.textContent ?? '').replace(/\s+/g, ' ').trim() === etiqueta) as HTMLButtonElement | undefined;
    return { f, el, inp, teclear, boton };
  };

  it('⛔ la tecla «Listo» del teclado no guarda a medias cuando hay varias unidades: lleva a «Guardar conteo»', async () => {
    const { f, el, inp, teclear } = await montar([CHOC]);
    teclear('1');
    inp.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
    f.detectChanges();
    http.expectNone((r) => r.url.endsWith('/count'));
    expect(document.activeElement).toBe(el.querySelector('button.bc-listo'));
  });

  it('con una parte puesta, la pregunta no supone la unidad que sigue; la región viva dice lo que se agregó y la unidad que sigue', async () => {
    const { f, el, teclear, boton } = await montar([CHOC]);
    boton('CJA')!.click();
    f.detectChanges();
    teclear('1');
    boton('Agregar otra unidad')!.click();
    f.detectChanges();
    expect(el.querySelector('.bc-campo-et')?.textContent?.trim()).toBe('¿Y cuánto más encontraste?');
    expect(el.querySelector('.sr-only[aria-live]')?.textContent?.trim()).toBe('Agregaste 1 caja. Ahora piezas.');
    // «No está» no se ofrece con partes puestas: borraría lo ya contado.
    expect(boton('No está')).toBeUndefined();
  });

  it('⛔ si la tarea dejó de ser suya, el producto que llega NO hereda las partes del anterior', async () => {
    const { f, el, teclear, boton } = await montar([CHOC]);
    boton('CJA')!.click();
    f.detectChanges();
    teclear('1');
    boton('Agregar otra unidad')!.click();
    f.detectChanges();
    teclear('2');
    boton('Guardar conteo')!.click();
    http.expectOne((r) => r.url.endsWith('/follow-up-tasks/t1/count')).flush(
      { statusCode: 409, code: 'TAREA_NO_ES_TUYA', message: 'Esa tarea no está a tu nombre. Pide la lista de nuevo.' },
      { status: 409, statusText: 'Conflict' },
    );
    http.expectOne((r) => r.url.endsWith('/follow-up-tasks/mine')).flush([{ ...CHOC, task_id: 't9', name: 'Chicle' }]);
    f.detectChanges();
    const texto = (el.textContent ?? '').replace(/\s+/g, ' ');
    expect(texto).toContain('Chicle');
    expect(texto).not.toContain('Quitar');
    expect(texto).not.toContain('352');
    expect((el.querySelector('input.bc-num') as HTMLInputElement).value).toBe('');
    expect(el.querySelector('.bc-error')?.textContent).toContain('no está a tu nombre');
  });

  it('una sola parte agregada se manda como la captura de siempre; «Quitar» la regresa', async () => {
    await TestBed.configureTestingModule({
      imports: [AlmacenSeguimientoContarComponent],
      providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([])],
    }).compileComponents();
    http = TestBed.inject(HttpTestingController);
    const f = TestBed.createComponent(AlmacenSeguimientoContarComponent);
    f.detectChanges();
    http.expectOne((r) => r.url.endsWith('/follow-up-tasks/mine')).flush([CHOC]);
    f.detectChanges();
    const el: HTMLElement = f.nativeElement;
    const boton = (etiqueta: string) => [...el.querySelectorAll('button')].find((b) => (b.textContent ?? '').replace(/\s+/g, ' ').trim() === etiqueta) as HTMLButtonElement | undefined;
    await f.whenStable();
    const inp = el.querySelector('input.bc-num') as HTMLInputElement;
    inp.value = '5';
    inp.dispatchEvent(new Event('input'));
    f.detectChanges();
    boton('Agregar otra unidad')!.click();
    f.detectChanges();
    boton('Quitar 5 piezas')!.click();
    f.detectChanges();
    expect(boton('Quitar 5 piezas')).toBeUndefined();
    expect(boton('No está')!.disabled).toBe(false);
    // Al agregar, la unidad pasó a la siguiente (paquetes) y así se queda marcada en pantalla.
    expect(el.querySelector('.bc-chip--sel')?.textContent?.trim()).toBe('PAQ');
    inp.value = '3';
    inp.dispatchEvent(new Event('input'));
    f.detectChanges();
    boton('Agregar otra unidad')!.click();
    f.detectChanges();
    boton('Guardar conteo')!.click();
    const req = http.expectOne((r) => r.url.endsWith('/follow-up-tasks/t1/count'));
    expect(req.request.body).toEqual({ quantity: 3, unit: 'PAQ' });
    req.flush({ done: { task_id: 't1', quantity: 48, unit: 'PAQ', unit_factor: 16, repeated: false }, list: { status: 'abierta', close_reason: null }, next: null });
  });
});
