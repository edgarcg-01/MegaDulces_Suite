import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ActivatedRoute, convertToParamMap, provideRouter } from '@angular/router';
import { ComercialInventoryRecuentoComponent } from './comercial-inventory-recuento.component';
import { puedeSerOtro, textoDeHecho, textoDeLaGuardada, unidadesDelElegido } from './recuento-13.logic';
import type { BuscadorProducto } from '../comercial.service';
import type { FolioDondeRecuento, Siguiente13, TareaCiega13 } from '../components/trece-mas-trece.api';

/** `[ICR.8E.19]` «Es otro producto»: lo anotado era de otro; se busca el que sí está, se dice cuántas hay y se confirma. */
const F1 = '33333333-3333-3333-3333-333333333333';
const folio: FolioDondeRecuento = { id: F1, folio: 'INV-1', status: 'counting', sucursal: 'La Piedad Abastos', es_prueba: false, papeles: ['recounter'] };
const tarea = (extra: Partial<TareaCiega13> = {}): TareaCiega13 => ({
  tarea_id: 't1', tipo: 'diferencia', pide: 'cantidad',
  producto: { item_id: 'i1', product_id: 'p1', sku: '7501', nombre: 'Chocolate de prueba', unidad: 'PZA', unidades: [{ unidad: 'PZA', factor: 1 }] },
  anaquel: { id: 'a1', codigo: 'TE04' }, nivel: { id: 'n3', codigo: 'TE043' }, donde_se_anoto: [], niveles: [],
  ir_a: [{ anaquel: 'TE04', nivel: 3, ubicacion: 'TE043', zona: 'T', por: 'tarea' }], tomada_desde: null, ...extra,
});
const siguiente = (t: TareaCiega13 | null): Siguiente13 => ({ estado: t ? 'asignada' : 'sin_tareas', tarea: t, motivo: null, rechazos: {} });
const PALETA: BuscadorProducto = {
  product_id: 'p2', nombre: 'Paleta de prueba', marca: null, sku: '7502', barcode: null, en_este_anaquel: false, por: 'nombre',
  presentaciones: [{ unidad: 'CJA', factor: 24, es_nativa: false }, { unidad: 'PZA', factor: 1, es_nativa: true }],
};
const MISMO: BuscadorProducto = { ...PALETA, product_id: 'p1', nombre: 'Chocolate de prueba', sku: '7501' };

describe('[ICR.8E.19] Recontar: es otro producto', () => {
  let http: HttpTestingController;
  const montar = async (t = tarea()) => {
    localStorage.clear();
    await TestBed.configureTestingModule({
      imports: [ComercialInventoryRecuentoComponent],
      providers: [
        provideHttpClient(), provideHttpClientTesting(), provideRouter([]),
        { provide: ActivatedRoute, useValue: { snapshot: { paramMap: convertToParamMap({}), queryParamMap: convertToParamMap({}) } } },
      ],
    }).compileComponents();
    http = TestBed.inject(HttpTestingController);
    const f = TestBed.createComponent(ComercialInventoryRecuentoComponent);
    f.detectChanges();
    http.expectOne((r) => r.url.endsWith('/trece/mios')).flush([folio]);
    f.detectChanges();
    http.expectOne((r) => r.url.endsWith(`/counts/${F1}/trece/recuento/siguiente`)).flush(siguiente(t));
    f.detectChanges();
    return f;
  };
  type F = Awaited<ReturnType<typeof montar>>;
  const texto = (f: F): string => (f.nativeElement.textContent ?? '').replace(/\s+/g, ' ');
  const boton = (f: F, etiqueta: string) => ([...f.nativeElement.querySelectorAll('button')] as HTMLButtonElement[]).find((x) => (x.textContent ?? '').trim() === etiqueta);
  const tocar = (f: F, etiqueta: string) => {
    const b = boton(f, etiqueta);
    if (!b) throw new Error(`no está el botón «${etiqueta}»`);
    b.click();
    f.detectChanges();
  };
  const teclear = async (f: F, sel: string, valor: string) => {
    await f.whenStable();
    const inp = f.nativeElement.querySelector(sel) as HTMLInputElement;
    inp.value = valor;
    inp.dispatchEvent(new Event('input'));
    f.detectChanges();
  };
  const buscar = async (f: F, q: string, productos: BuscadorProducto[]) => {
    await teclear(f, 'input.rc-texto', q);
    tocar(f, 'Buscar');
    http.expectOne((r) => r.url.endsWith(`/counts/${F1}/products/search`)).flush({ q, aisle_id: 'a1', modo: 'busqueda', productos, total: productos.length, total_es_minimo: false, aproximado: false, sugerencia: null, en_el_anaquel: null });
    f.detectChanges();
  };
  const hacer = () => http.match((r) => r.url.endsWith(`/counts/${F1}/trece/recuento/t1/hacer`));
  afterEach(() => { http?.verify({ ignoreCancelled: true }); TestBed.resetTestingModule(); localStorage.clear(); });

  it('se busca el que sí está, se dice cuántas cajas hay y sólo «Sí, corregir» lo manda, en un solo envío', async () => {
    const f = await montar();
    tocar(f, 'Es otro producto');
    await buscar(f, 'paleta', [PALETA, MISMO]);
    (f.nativeElement.querySelector('.rc-candidato') as HTMLButtonElement).click();
    f.detectChanges();
    expect(texto(f)).toContain('¿Cuántas piezas hay de ese producto?');
    tocar(f, 'Caja');
    await teclear(f, 'input.rc-num', '4');
    tocar(f, 'Listo');
    expect(hacer()).toHaveLength(0);
    expect(texto(f)).toContain('En TE04 · nivel 3 no hay Chocolate de prueba: hay 4 cajas de Paleta de prueba.');
    tocar(f, 'Sí, corregir');
    const r = hacer();
    expect(r).toHaveLength(1);
    expect(r[0].request.body).toEqual({ otro_producto: { product_id: 'p2', cantidad: 4, unidad: 'CJA' } });
    r[0].flush({ hecho: { tarea_id: 't1', tipo: 'diferencia' }, motor: 'al_dia', siguiente: siguiente(null) });
    f.detectChanges();
    expect(texto(f)).toContain('Listo: era otro producto, 4 cajas de Paleta de prueba en TE04 · nivel 3.');
  });

  it('elegir el mismo producto no se acepta y lo dice', async () => {
    const f = await montar();
    tocar(f, 'Es otro producto');
    await buscar(f, '7501', [{ ...MISMO, por: 'codigo' }]);
    expect(texto(f)).toContain('Ése es el mismo producto');
    expect(f.nativeElement.querySelector('input.rc-num')).toBeNull();
  });

  it('«Listo» sin producto, sin cantidad o con cero no manda nada y dice qué falta', async () => {
    const f = await montar();
    tocar(f, 'Es otro producto');
    tocar(f, 'Listo');
    expect(texto(f)).toContain('Busca primero el producto que sí está aquí.');
    await buscar(f, '7502', [{ ...PALETA, por: 'codigo' }]);
    tocar(f, 'Listo');
    expect(texto(f)).toContain('Escribe cuántas hay de ese producto.');
    await teclear(f, 'input.rc-num', '0');
    tocar(f, 'Listo');
    expect(boton(f, 'Sí, corregir')).toBeUndefined();
    expect(hacer()).toHaveLength(0);
  });

  it('⛔ «Cancelar» vuelve a la tarea y no arrastra la cantidad del otro producto', async () => {
    const f = await montar();
    tocar(f, 'Es otro producto');
    await buscar(f, '7502', [{ ...PALETA, por: 'codigo' }]);
    await teclear(f, 'input.rc-num', '4');
    tocar(f, 'Cancelar');
    await f.whenStable();
    f.detectChanges();
    expect(boton(f, 'Es otro producto')).toBeDefined();
    expect((f.nativeElement.querySelector('input.rc-num') as HTMLInputElement).value).toBe('');
    tocar(f, 'Listo');
    expect(hacer()).toHaveLength(0);
  });

  it('si el servidor lo rechaza, dice por qué y deja cambiar la respuesta', async () => {
    const f = await montar();
    tocar(f, 'Es otro producto');
    await buscar(f, '7502', [{ ...PALETA, por: 'codigo' }]);
    await teclear(f, 'input.rc-num', '4');
    tocar(f, 'Listo');
    tocar(f, 'Sí, corregir');
    hacer()[0].flush({ code: 'YA_LO_ANOTASTE_AQUI', message: 'Ya lo anotaste aquí. Para éste, contesta «No hay».' }, { status: 409, statusText: 'Conflict' });
    f.detectChanges();
    expect(texto(f)).toContain('Ya lo anotaste aquí. Para éste, contesta «No hay».');
    expect(boton(f, 'Listo')).toBeDefined();
    expect(boton(f, 'Cancelar')).toBeDefined();
  });

  it('sin señal se guarda completa y se reenvía igual', async () => {
    const f = await montar();
    tocar(f, 'Es otro producto');
    await buscar(f, '7502', [{ ...PALETA, por: 'codigo' }]);
    await teclear(f, 'input.rc-num', '4');
    tocar(f, 'Listo');
    tocar(f, 'Sí, corregir');
    hacer()[0].error(new ProgressEvent('error'), { status: 0 });
    f.detectChanges();
    expect(texto(f)).toContain('tu respuesta (es otro producto: 4 piezas de Paleta de prueba)');
    tocar(f, 'Enviar ahora');
    const r = hacer();
    expect(r).toHaveLength(1);
    expect(r[0].request.body).toEqual({ otro_producto: { product_id: 'p2', cantidad: 4 } });
  });

  it('no se ofrece fuera del recuento de un producto en un nivel', async () => {
    const f = await montar(tarea({ tipo: 'dirigido', nivel: null }));
    expect(boton(f, 'Es otro producto')).toBeUndefined();
    expect(puedeSerOtro(tarea({ nivel: null }))).toBe(false);
    expect(puedeSerOtro(tarea({ producto: null }))).toBe(false);
    expect(puedeSerOtro(null)).toBe(false);
  });

  it('las unidades del elegido: la suya primero y ninguna repetida; sin unidad conocida, ninguna', () => {
    expect(unidadesDelElegido(PALETA)).toEqual([{ unidad: 'PZA', factor: 1 }, { unidad: 'CJA', factor: 24 }]);
    expect(unidadesDelElegido({ presentaciones: [{ unidad: 'CJA', factor: 24, es_nativa: false }] })).toEqual([]);
    expect(unidadesDelElegido(null)).toEqual([]);
  });

  it('sin el nombre guardado, el texto sigue siendo cierto', () => {
    const dto = { otro_producto: { product_id: 'p2', cantidad: 4, unidad: 'CJA' } };
    expect(textoDeHecho(tarea(), dto)).toBe('era otro producto, 4 cajas en TE04 · nivel 3');
    expect(textoDeLaGuardada({ folio_id: F1, tarea_id: 't1', dto, sig: siguiente(tarea()), guardada_en: '' })).toBe('es otro producto: 4 cajas');
  });
});
