import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ActivatedRoute, convertToParamMap, provideRouter } from '@angular/router';
import { ComercialInventoryRecuentoComponent } from './comercial-inventory-recuento.component';
import { SenalDeConteoService } from '../components/senal-de-conteo.service';
import { recargaAutomaticaBloqueada } from '../../../core/services/recarga-segura';
import type { BuscadorProducto } from '../comercial.service';
import type { FolioDondeRecuento, Siguiente13, TareaCiega13 } from '../components/trece-mas-trece.api';

/** `[ICR.8E.22]` Recontar con lector: lo que Contar ya hacía. Sin `import` de vitest: el runner inyecta los globales. */
const F1 = '33333333-3333-3333-3333-333333333333';
const folio: FolioDondeRecuento = { id: F1, folio: 'INV-1', status: 'counting', sucursal: 'La Piedad Abastos', es_prueba: false, papeles: ['recounter'] };
const tarea = (extra: Partial<TareaCiega13> = {}): TareaCiega13 => ({
  tarea_id: 't1', tipo: 'diferencia', pide: 'cantidad',
  producto: { item_id: 'i1', product_id: 'p1', sku: '10012', nombre: 'Chocolate de prueba', unidad: 'PZA', unidades: [{ unidad: 'PZA', factor: 1 }, { unidad: 'CJA', factor: 12 }] },
  anaquel: { id: 'a1', codigo: 'TE04' }, nivel: { id: 'n3', codigo: 'TE043' }, donde_se_anoto: [], niveles: [],
  ir_a: [{ anaquel: 'TE04', nivel: 3, ubicacion: 'TE043', zona: 'T', por: 'tarea' }], tomada_desde: null, ...extra,
});
const siguiente = (t: TareaCiega13 | null): Siguiente13 => ({ estado: t ? 'asignada' : 'sin_tareas', tarea: t, motivo: null, rechazos: {} });
const producto = (id: string, nombre: string): BuscadorProducto => ({
  product_id: id, nombre, marca: null, sku: '20034', barcode: null, en_este_anaquel: false, por: 'codigo', presentaciones: [{ unidad: 'PZA', factor: 1, es_nativa: true }],
});

describe('[ICR.8E.22] Recontar con lector', () => {
  let http: HttpTestingController;
  let sono: string[];
  let ahora = 10_000;
  const montar = async (t: TareaCiega13 = tarea()) => {
    localStorage.clear();
    sono = [];
    await TestBed.configureTestingModule({
      imports: [ComercialInventoryRecuentoComponent],
      providers: [
        provideHttpClient(), provideHttpClientTesting(), provideRouter([]),
        { provide: SenalDeConteoService, useValue: { dar: (s: string) => sono.push(s) } },
        { provide: ActivatedRoute, useValue: { snapshot: { paramMap: convertToParamMap({}), queryParamMap: convertToParamMap({}) } } },
      ],
    }).compileComponents();
    http = TestBed.inject(HttpTestingController);
    const f = TestBed.createComponent(ComercialInventoryRecuentoComponent);
    document.body.appendChild(f.nativeElement);
    f.detectChanges();
    http.expectOne((r) => r.url.endsWith('/trece/mios')).flush([folio]);
    f.detectChanges();
    http.expectOne((r) => r.url.endsWith('/trece/recuento/siguiente')).flush(siguiente(t));
    f.detectChanges();
    await f.whenStable();
    return f;
  };
  type F = Awaited<ReturnType<typeof montar>>;
  const texto = (f: F): string => (f.nativeElement.textContent ?? '').replace(/\s+/g, ' ');
  const campo = (f: F, sel = 'input.rc-num') => f.nativeElement.querySelector(sel) as HTMLInputElement;
  const boton = (f: F, etiqueta: string) => ([...f.nativeElement.querySelectorAll('button')] as HTMLButtonElement[]).find((x) => (x.textContent ?? '').trim() === etiqueta || x.getAttribute('aria-label') === etiqueta);
  const tocar = async (f: F, etiqueta: string) => {
    const b = boton(f, etiqueta);
    if (!b) throw new Error(`no está el botón «${etiqueta}»`);
    b.click();
    f.detectChanges();
    await f.whenStable();
    f.detectChanges();
  };
  /** Como llega de verdad: tecla, letra en el campo, tecla… a `cada` ms. */
  const teclear = async (f: F, s: string, cada: number, sel = 'input.rc-num') => {
    const reloj = vi.spyOn(performance, 'now');
    ahora += 1000; // entre una cosa y otra hay una pausa de persona
    campo(f, sel).focus();
    for (const c of s) {
      reloj.mockReturnValue((ahora += cada));
      const inp = campo(f, sel);
      inp.dispatchEvent(new KeyboardEvent('keydown', { key: c, bubbles: true }));
      inp.value += c;
      inp.dispatchEvent(new Event('input'));
    }
    reloj.mockRestore();
    f.detectChanges();
    await f.whenStable();
  };
  const enter = async (f: F, sel = 'input.rc-num') => {
    campo(f, sel).dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    f.detectChanges();
    await f.whenStable();
    f.detectChanges();
  };
  const contesta = async (f: F, productos: BuscadorProducto[]) => {
    http.expectOne((r) => r.url.endsWith(`/counts/${F1}/products/search`))
      .flush({ q: '', aisle_id: 'a1', modo: 'busqueda', productos, total: productos.length, total_es_minimo: false, aproximado: false, sugerencia: null, en_el_anaquel: null });
    f.detectChanges();
    await f.whenStable();
    f.detectChanges();
  };
  const hacer = () => http.match((r) => r.url.endsWith('/hacer'));
  afterEach(() => { http?.verify({ ignoreCancelled: true }); TestBed.resetTestingModule(); localStorage.clear(); vi.restoreAllMocks(); });

  it('⛔ escanear el producto en la cantidad no la manda: dice que sí es, suena y deja el campo limpio', async () => {
    const f = await montar();
    await teclear(f, '7501000111', 8);
    await enter(f);
    expect(hacer()).toHaveLength(0);
    await contesta(f, [producto('p1', 'Chocolate de prueba')]);
    expect(f.nativeElement.querySelector('.rc-revision--bien')?.textContent).toContain('Sí es este producto. ¿Cuántas hay?');
    expect(campo(f).value).toBe('');
    expect(sono).toEqual(['reconocido']);
  });

  it('lo que ya había escrito se queda, y después se manda ésa', async () => {
    const f = await montar();
    await teclear(f, '3', 200);
    await teclear(f, '7501000111', 8);
    await enter(f);
    await contesta(f, [producto('p1', 'Chocolate de prueba')]);
    expect(campo(f).value).toBe('3');
    await enter(f);
    expect(hacer()[0].request.body).toEqual({ cantidad: 3 });
  });

  it('el código de otro producto lo dice y ofrece corregir con ese producto ya elegido', async () => {
    const f = await montar();
    await teclear(f, '7501000222', 8);
    await enter(f);
    await contesta(f, [producto('p2', 'Paleta de prueba')]);
    expect(texto(f)).toContain('Ese código es de Paleta de prueba, no de Chocolate de prueba.');
    expect(sono).toEqual(['error']);
    await tocar(f, 'Aquí está ese producto');
    expect(texto(f)).toContain('¿Qué producto es el que sí está aquí?');
    expect(f.nativeElement.querySelector('.rc-elegido b')?.textContent).toBe('Paleta de prueba');
  });

  it('CONTROL: la misma cantidad tecleada por una persona se manda como cantidad', async () => {
    const f = await montar();
    await teclear(f, '144', 120);
    await enter(f);
    expect(hacer()[0].request.body).toEqual({ cantidad: 144 });
  });

  it('la etiqueta del nivel dice si está en el lugar, sin preguntarle al servidor', async () => {
    const f = await montar();
    await teclear(f, 'TE043', 8);
    await enter(f);
    expect(texto(f)).toContain('Estás en el lugar correcto.');
    http.expectNone((r) => r.url.endsWith('/products/search'));
  });

  it('sin señal al revisar: lo dice y no estorba para contar', async () => {
    const f = await montar();
    await teclear(f, '7501000111', 8);
    await enter(f);
    http.expectOne((r) => r.url.endsWith('/products/search')).error(new ProgressEvent('error'));
    f.detectChanges();
    expect(texto(f)).toContain('No se pudo revisar el código. Puedes seguir contando.');
    expect(boton(f, 'Listo')?.disabled).toBe(false);
  });

  it('el lector teclea aunque nada tenga el foco: la primera tecla cae en la cantidad y el código sale completo', async () => {
    const f = await montar();
    (document.activeElement as HTMLElement | null)?.blur();
    const reloj = vi.spyOn(performance, 'now').mockReturnValue(50_000);
    document.body.dispatchEvent(new KeyboardEvent('keydown', { key: '7', bubbles: true }));
    expect(document.activeElement).toBe(campo(f));
    campo(f).value = '7';
    campo(f).dispatchEvent(new Event('input'));
    let t = 50_000;
    for (const c of '501000111') {
      reloj.mockReturnValue((t += 8));
      campo(f).dispatchEvent(new KeyboardEvent('keydown', { key: c, bubbles: true }));
      campo(f).value += c;
      campo(f).dispatchEvent(new Event('input'));
    }
    reloj.mockRestore();
    await enter(f);
    const r = http.expectOne((x) => x.url.endsWith('/products/search'));
    expect(r.request.params.get('q')).toBe('7501000111');
    r.flush({ productos: [] });
  });

  it('«3 cajas + 5 piezas» viaja como 41 piezas; «Quitar» regresa la parte', async () => {
    const f = await montar();
    await tocar(f, 'Caja');
    await teclear(f, '3', 200);
    await tocar(f, 'Agregar otra unidad');
    expect(boton(f, 'Quitar 3 cajas')).toBeTruthy();
    expect(boton(f, 'Pieza')?.getAttribute('aria-pressed')).toBe('true');
    await teclear(f, '5', 200);
    expect(texto(f)).toContain('3 cajas + 5 piezas = 41 piezas');
    await enter(f);
    expect(hacer()[0].request.body).toEqual({ cantidad: 41 });
  });

  it('una suma ya puesta no se pierde al soltar sin preguntar, y con ella no se ofrece «No hay»', async () => {
    const f = await montar();
    await teclear(f, '3', 200);
    await tocar(f, 'Agregar otra unidad');
    expect(boton(f, 'No hay')).toBeUndefined();
    await tocar(f, 'Soltar');
    expect(texto(f)).toContain('Si la sueltas se borra lo que escribiste');
  });

  it('una unidad sin equivalencia no se suma: no hay total que mandar', async () => {
    const f = await montar(tarea({ producto: { ...tarea().producto!, unidades: [{ unidad: 'PZA', factor: 1 }, { unidad: 'CJA', factor: null }] } }));
    await teclear(f, '3', 200);
    expect(boton(f, 'Agregar otra unidad')).toBeUndefined();
  });

  it('en el barrido, la etiqueta del nivel lo elige y un código en la cantidad no se anota', async () => {
    const f = await montar(tarea({ tipo: 'barrido', pide: 'vistos', producto: null, nivel: null, niveles: [{ id: 'n1', codigo: 'TE041' }, { id: 'n2', codigo: 'TE042' }] }));
    await teclear(f, 'TE042', 8, 'input.rc-texto');
    await enter(f, 'input.rc-texto');
    expect(f.nativeElement.querySelector('.rc-nivel--sel')?.textContent.trim()).toBe('TE042');
    await teclear(f, '7501000111', 8, 'input.rc-texto');
    await enter(f, 'input.rc-texto');
    await contesta(f, [producto('p1', 'Chocolate de prueba')]);
    await teclear(f, '7501000222', 8);
    await enter(f);
    expect(texto(f)).toContain('Eso parece un código, no una cantidad. ¿Cuántas hay de Chocolate de prueba?');
    expect(f.nativeElement.querySelector('.rc-vistos')).toBeNull();
  });

  it('lo que llevas se puede ver, sin decir si coincidió', async () => {
    const f = await montar();
    for (const [id, n] of [['t2', '4'], ['t3', '6']] as const) {
      await teclear(f, n, 200);
      await enter(f);
      hacer()[0].flush({ hecho: { tipo: 'diferencia' }, siguiente: siguiente(tarea({ tarea_id: id })), motor: 'OK' });
      f.detectChanges();
      await f.whenStable();
      f.detectChanges();
    }
    expect(sono).toEqual(['anotado', 'anotado']);
    await tocar(f, 'Ver los 2');
    const lista = f.nativeElement.querySelector('.rc-hechos').textContent.replace(/\s+/g, ' ');
    expect(lista).toContain('Chocolate de prueba · 6 piezas en TE04 · nivel 3');
    expect(lista).toContain('Chocolate de prueba · 4 piezas en TE04 · nivel 3');
    expect(lista).not.toMatch(/coincid|cuadr|correct|esperad/i);
  });

  it('la app no se recarga sola con Recontar abierto, y al salir sí puede', async () => {
    const f = await montar();
    expect(recargaAutomaticaBloqueada()).toBe(true);
    f.destroy();
    expect(recargaAutomaticaBloqueada()).toBe(false);
  });

  it('la pregunta se oye y queda a la vista', async () => {
    const f = await montar();
    const vistas: string[] = [];
    Element.prototype.scrollIntoView = function (this: Element) { vistas.push(this.className); };
    await tocar(f, 'No hay');
    await new Promise((r) => setTimeout(r, 5));
    expect(sono).toEqual(['pregunta']);
    expect(vistas).toContain('rc-confirmar');
  });
});
