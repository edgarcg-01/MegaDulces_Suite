import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideRouter } from '@angular/router';
import { AlmacenSeguimientoContarComponent } from './almacen-seguimiento-contar.component';
import type { CountedFollowUpTask, MyFollowUpTask } from '../seguimiento/seguimiento.api';

/**
 * `[ICR.SEG.4]` «Buscar y recontar» montado con el HTTP falso: un producto a la vez, el dónde arriba, la unidad de la
 * ficha con su equivalencia, un solo envío por toque, «No está» con confirmación, y ⛔ nada del teórico en pantalla.
 * Lo que no se prueba aquí (390 px, 44 px en el dedo) se revisa con la pantalla viva.
 */
const tarea = (id: string, o: Partial<MyFollowUpTask> = {}): MyFollowUpTask => ({
  task_id: id, count_id: 'c1', folio: 'INV-2026-00027', warehouse: 'La Piedad Abastos', kind: 'recontar', sku: '10001', name: 'Paleta de fresa',
  map_bins: ['TE04', 'BO12'], unit_base: 'PZA', units: [{ unit: 'PZA', factor: 1, native: true }, { unit: 'CJA', factor: 24, native: false }],
  due_at: '2026-12-16T12:00:00Z', ...o,
});
const contado = (next: MyFollowUpTask | null, status: 'abierta' | 'terminada' = 'abierta'): CountedFollowUpTask => ({
  done: { task_id: 't1', quantity: 48, unit: 'CJA', unit_factor: 24, repeated: false }, list: { status, close_reason: null }, next,
});

describe('[ICR.SEG.4] AlmacenSeguimientoContarComponent', () => {
  let http: HttpTestingController;
  const montar = async () => {
    await TestBed.configureTestingModule({
      imports: [AlmacenSeguimientoContarComponent],
      providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([])],
    }).compileComponents();
    http = TestBed.inject(HttpTestingController);
    const f = TestBed.createComponent(AlmacenSeguimientoContarComponent);
    f.detectChanges();
    return f;
  };
  const mias = (cuerpo: MyFollowUpTask[] | null, falla?: { status: number; statusText: string }) => {
    const r = http.expectOne((req) => req.url.endsWith('/commercial/inventory/follow-up-tasks/mine'));
    if (falla) r.flush({ message: 'x' }, falla);
    else r.flush(cuerpo);
  };
  const texto = (f: { nativeElement: HTMLElement }): string => (f.nativeElement.textContent ?? '').replace(/\s+/g, ' ');
  const boton = (f: { nativeElement: HTMLElement }, etiqueta: string): HTMLButtonElement | undefined =>
    [...f.nativeElement.querySelectorAll('button')].find((b) => (b.textContent ?? '').trim() === etiqueta) as HTMLButtonElement | undefined;
  const teclear = async (f: { nativeElement: HTMLElement; detectChanges: () => void; whenStable: () => Promise<unknown> }, sel: string, valor: string) => {
    await f.whenStable();
    const inp = f.nativeElement.querySelector(sel) as HTMLInputElement;
    inp.value = valor;
    inp.dispatchEvent(new Event('input'));
    f.detectChanges();
    return inp;
  };

  afterEach(() => {
    http?.verify({ ignoreCancelled: true });
    TestBed.resetTestingModule();
  });

  it('muestra un producto: qué pide, dónde buscar primero y el teclado de números; nada del teórico', async () => {
    const f = await montar();
    mias([tarea('t1'), tarea('t2', { name: 'Chicle' })]);
    f.detectChanges();
    const t = texto(f);
    expect(f.nativeElement.querySelector('.bc-tipo')?.textContent?.trim()).toBe('Recuéntalo');
    expect(f.nativeElement.querySelector('.bc-parada--primera')?.textContent?.trim()).toBe('TE04');
    expect(t).toContain('Paleta de fresa');
    expect(t).not.toContain('Chicle');
    expect(t).toContain('te faltan 2');
    expect((f.nativeElement.querySelector('input.bc-num') as HTMLInputElement).getAttribute('inputmode')).toBe('decimal');
    expect(t).not.toMatch(/Sistema|teórico|Kepler tiene/);
  });

  it('en cajas dice cuántas piezas son, guarda UNA vez con la unidad y la ubicación, y pasa al siguiente', async () => {
    const f = await montar();
    mias([tarea('t1'), tarea('t2', { name: 'Chicle', map_bins: ['TE09'] })]);
    f.detectChanges();
    boton(f, 'CJA')!.click(); // [ICR.SEG.13] el botón dice CJA (Edgar, 18-dic); «Cajas de 24 pz» queda en aria-label
    f.detectChanges();
    await teclear(f, 'input.bc-num', '2');
    expect(texto(f)).toContain('Son 48 piezas');
    expect(texto(f)).toContain('¿Cuántas cajas encontraste?');
    boton(f, 'BO12')!.click();
    f.detectChanges();
    boton(f, 'Guardar conteo')!.click();
    boton(f, 'Guardar conteo')!.click();
    const r = http.expectOne((req) => req.url.endsWith('/follow-up-tasks/t1/count'));
    expect(r.request.body).toEqual({ quantity: 2, unit: 'CJA', bin_code: 'BO12' });
    r.flush(contado(tarea('t2', { name: 'Chicle', map_bins: ['TE09'] })));
    f.detectChanges();
    const t = texto(f);
    expect(t).toContain('Listo: Paleta de fresa, 2 cajas');
    expect(t).toContain('Chicle');
    expect(f.nativeElement.querySelector('.bc-parada--primera')?.textContent?.trim()).toBe('TE09');
    await f.whenStable();
    f.detectChanges();
    expect((f.nativeElement.querySelector('input.bc-num') as HTMLInputElement).value).toBe('');
  });

  it('«No está» pide confirmar y guarda cero sin ubicación', async () => {
    const f = await montar();
    mias([tarea('t1', { kind: 'buscar' })]);
    f.detectChanges();
    expect(f.nativeElement.querySelector('.bc-tipo')?.textContent?.trim()).toBe('Búscalo');
    boton(f, 'No está')!.click();
    f.detectChanges();
    http.expectNone((req) => req.url.includes('/count'));
    expect(texto(f)).toContain('¿No está en ningún lado?');
    boton(f, 'Sí, no está')!.click();
    const r = http.expectOne((req) => req.url.endsWith('/follow-up-tasks/t1/count'));
    expect(r.request.body).toEqual({ quantity: 0, unit: 'PZA' });
    r.flush(contado(null));
    f.detectChanges();
    expect(texto(f)).toContain('Terminaste tu lista.');
  });

  it('un número con signo se avisa al teclear y no se puede guardar', async () => {
    const f = await montar();
    mias([tarea('t1')]);
    f.detectChanges();
    await teclear(f, 'input.bc-num', '-3');
    expect(texto(f)).toContain('Escribe sólo el número');
    expect(boton(f, 'Guardar conteo')!.disabled).toBe(true);
  });

  it('sin unidad de Kepler no deja contar y dice a quién avisar', async () => {
    const f = await montar();
    mias([tarea('t1', { unit_base: null, units: [] })]);
    f.detectChanges();
    expect(texto(f)).toContain('Avisa a Prevención');
    expect(f.nativeElement.querySelector('input.bc-num')).toBeNull();
    expect(boton(f, 'Guardar conteo')!.disabled).toBe(true);
    expect(boton(f, 'No está')).toBeUndefined();
  });

  it('si la tarea ya no es suya, dice por qué con el mensaje del servidor y vuelve a pedir la lista', async () => {
    const f = await montar();
    mias([tarea('t1')]);
    f.detectChanges();
    await teclear(f, 'input.bc-num', '5');
    boton(f, 'Guardar conteo')!.click();
    http.expectOne((req) => req.url.endsWith('/t1/count'))
      .flush({ code: 'TAREA_NO_ES_TUYA', message: 'Esa tarea no está a tu nombre. Pide la lista de nuevo.' }, { status: 409, statusText: 'Conflict' });
    mias([]);
    f.detectChanges();
    expect(texto(f)).toContain('Esa tarea no está a tu nombre');
  });

  it('sin tareas lo dice; si la lista no se pudo leer, lo dice con su causa', async () => {
    const f = await montar();
    mias([]);
    f.detectChanges();
    expect(texto(f)).toContain('No tienes productos por buscar.');
    TestBed.resetTestingModule();
    const g = await montar();
    mias(null, { status: 0, statusText: 'Unknown Error' });
    g.detectChanges();
    expect(texto(g)).toContain('No hubo respuesta del servidor al leer tu lista');
  });
});
