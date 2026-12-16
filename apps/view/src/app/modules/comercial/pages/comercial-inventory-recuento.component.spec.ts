import { signal, type Provider } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting, type TestRequest } from '@angular/common/http/testing';
import { ActivatedRoute, convertToParamMap, provideRouter } from '@angular/router';
import { ComercialInventoryRecuentoComponent } from './comercial-inventory-recuento.component';
import { AuthService } from '../../../core/services/auth.service';
import type { FolioDondeRecuento, Siguiente13, TareaCiega13 } from '../components/trece-mas-trece.api';

/**
 * `[ICR.13+13.O6.C3]` «Recontar» montado con el HTTP falso. Los criterios de aceptación de la especificación que se
 * pueden probar sin un teléfono: el campo abre el teclado numérico, un doble toque en «Listo» envía UNA vez, sin red
 * lo escrito se queda, la siguiente tarea llega en la misma respuesta (cero clics), y ⛔ nada de la pantalla trae el
 * teórico. Lo que no se prueba aquí (390 px, 44 px en el dedo) se revisa con la pantalla viva.
 *
 * ⚠️ Sin `import` de `vitest`: el runner inyecta los globales.
 */
const F1 = '33333333-3333-3333-3333-333333333333';
const F2 = '44444444-4444-4444-4444-444444444444';
const folio = (id: string, n: string): FolioDondeRecuento => ({ id, folio: n, status: 'counting', sucursal: 'La Piedad Abastos', es_prueba: false, papeles: ['recounter'] });
const tarea = (extra: Partial<TareaCiega13> = {}): TareaCiega13 => ({
  tarea_id: 't1', tipo: 'dirigido', pide: 'cantidad',
  producto: { item_id: 'i1', product_id: 'p1', sku: '7501', nombre: 'Chocolate Turín 20 g', unidad: 'PZA' },
  anaquel: null, nivel: null, donde_se_anoto: [{ id: 'b1', codigo: 'BR01' }], niveles: [], tomada_desde: null, ...extra,
});
const sig = (t: TareaCiega13 | null, motivo: string | null = null): Siguiente13 => ({ estado: t ? 'asignada' : 'sin_tareas', tarea: t, motivo, rechazos: {} });

describe('[ICR.13+13.O6.C3] ComercialInventoryRecuentoComponent', () => {
  let http: HttpTestingController;
  const montar = async (o: { query?: Record<string, string>; providers?: Provider[] } = {}) => {
    await TestBed.configureTestingModule({
      imports: [ComercialInventoryRecuentoComponent],
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter([]),
        { provide: ActivatedRoute, useValue: { snapshot: { paramMap: convertToParamMap({}), queryParamMap: convertToParamMap(o.query ?? {}) } } },
        ...(o.providers ?? []),
      ],
    }).compileComponents();
    http = TestBed.inject(HttpTestingController);
    const f = TestBed.createComponent(ComercialInventoryRecuentoComponent);
    f.detectChanges();
    return f;
  };
  const mios = (cuerpo: FolioDondeRecuento[] | null, falla?: { status: number; statusText: string }) => {
    const r = http.expectOne((req) => req.url.endsWith('/trece/mios'));
    if (falla) r.flush({ message: 'x' }, falla);
    else r.flush(cuerpo);
  };
  const siguiente = (id: string, s: Siguiente13): TestRequest => {
    const r = http.expectOne((req) => req.url.endsWith(`/counts/${id}/trece/recuento/siguiente`));
    r.flush(s);
    return r;
  };
  const texto = (f: { nativeElement: HTMLElement }): string => (f.nativeElement.textContent ?? '').replace(/\s+/g, ' ');
  const boton = (f: { nativeElement: HTMLElement }, etiqueta: string): HTMLButtonElement | undefined =>
    [...f.nativeElement.querySelectorAll('button')].find((b) => (b.textContent ?? '').trim() === etiqueta) as HTMLButtonElement | undefined;
  /** ⚠️ `ngModel` escribe su valor inicial en una microtarea: se espera a que corra antes de teclear, como en el piso. */
  const teclear = async (f: { nativeElement: HTMLElement; detectChanges: () => void; whenStable: () => Promise<unknown> }, valor: string) => {
    await f.whenStable();
    const inp = f.nativeElement.querySelector('input.rc-num') as HTMLInputElement;
    inp.value = valor;
    inp.dispatchEvent(new Event('input'));
    f.detectChanges();
    return inp;
  };

  afterEach(() => {
    http?.verify({ ignoreCancelled: true });
    TestBed.resetTestingModule();
  });

  it('con un solo folio entra solo y pide la tarea: qué, dónde y en qué unidad, con el teclado numérico', async () => {
    const f = await montar();
    mios([folio(F1, 'INV-1')]);
    siguiente(F1, sig(tarea()));
    f.detectChanges();
    const t = texto(f);
    // El tipo se lee en la tarjeta (y en su nombre accesible): un recuento del producto no es «un nivel».
    expect((f.nativeElement.querySelector('.rc-tipo') as HTMLElement).textContent?.trim()).toBe('Recuento del producto');
    expect(f.nativeElement.querySelector('section.rc-tarea')?.getAttribute('aria-label')).toBe('Recuento del producto');
    expect(t).toContain('Chocolate Turín 20 g');
    // Un servidor sin `ir_a` (fixture de antes): el dónde cae a donde se anotó.
    expect((f.nativeElement.querySelector('.rc-parada--primera') as HTMLElement).textContent?.trim()).toBe('BR01');
    expect(t).toContain('¿Cuántas piezas hay?');
    const inp = f.nativeElement.querySelector('input.rc-num') as HTMLInputElement;
    expect(inp.getAttribute('inputmode')).toBe('numeric');
  });

  it('⭐ [ICR.13+13.E12] la búsqueda dice A DÓNDE IR, arriba y antes del producto: TE04 nivel 8 y la bodega, en orden (el GLOBO de La Piedad Abastos)', async () => {
    const f = await montar();
    mios([folio(F1, 'INV-1')]);
    siguiente(F1, sig(tarea({
      tipo: 'busqueda', pide: 'encontrado', donde_se_anoto: [],
      producto: { item_id: 'i9', product_id: 'p9', sku: '40080', nombre: 'GLOBO GIRL O BOY #12/10 DAZZLE', unidad: 'PZA' },
      ir_a: [
        { anaquel: 'TE04', nivel: 8, ubicacion: 'TE048', zona: 'T', por: 'mapa' },
        { anaquel: 'BB02', nivel: 3, ubicacion: 'BB023', zona: 'B', por: 'mapa' },
      ],
    })));
    f.detectChanges();
    const el = f.nativeElement as HTMLElement;
    const paradas = [...el.querySelectorAll('ol.rc-paradas li')].map((x) => x.textContent?.trim());
    expect(paradas).toEqual(['TE04 · nivel 8', 'BB02 · nivel 3 (bodega)']);
    expect(el.querySelector('.rc-parada--primera')?.textContent?.trim()).toBe('TE04 · nivel 8');
    // Arriba: el dónde va antes que el nombre del producto, y su cambio se anuncia.
    const ir = el.querySelector('.rc-ir') as HTMLElement;
    const producto = el.querySelector('.rc-producto') as HTMLElement;
    expect(ir.compareDocumentPosition(producto) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(ir.getAttribute('aria-live')).toBe('polite');
    expect(texto(f)).toContain('Búscalo primero ahí y después en toda la sucursal.');
    expect(texto(f)).not.toMatch(/te[oó]rico|esperad/i);
  });

  it('[ICR.13+13.E12] sin ubicación conocida se dice, sin inventar un lugar', async () => {
    const f = await montar();
    mios([folio(F1, 'INV-1')]);
    siguiente(F1, sig(tarea({ tipo: 'busqueda', pide: 'encontrado', donde_se_anoto: [], ir_a: [] })));
    f.detectChanges();
    expect(f.nativeElement.querySelector('ol.rc-paradas')).toBeNull();
    expect(texto(f)).toContain('Sin ubicación registrada');
    expect(texto(f)).toContain('Búscalo en toda la sucursal');
  });

  it('[ICR.13+13.E9] el contador que ya terminó entra con su folio como cualquiera que recuenta', async () => {
    const f = await montar();
    mios([{ ...folio(F1, 'INV-1'), papeles: ['counter'], recuenta_como_contador: true }]);
    siguiente(F1, sig(tarea()));
    f.detectChanges();
    expect(texto(f)).toContain('Chocolate Turín 20 g');
  });

  it('⛔ doble toque en «Listo» envía UNA vez, y la siguiente tarea llega en la misma respuesta', async () => {
    const f = await montar();
    mios([folio(F1, 'INV-1')]);
    siguiente(F1, sig(tarea()));
    f.detectChanges();
    await teclear(f, '12');
    const listo = boton(f, 'Listo')!;
    listo.click();
    listo.click();
    const hechos = http.match((r) => r.url.endsWith(`/counts/${F1}/trece/recuento/t1/hacer`));
    expect(hechos.length).toBe(1);
    expect(hechos[0].request.body).toEqual({ cantidad: 12 });
    hechos[0].flush({ hecho: { tarea_id: 't1', tipo: 'dirigido' }, motor: 'al_dia', siguiente: sig(tarea({ tarea_id: 't2', producto: { item_id: 'i2', product_id: 'p2', sku: '7502', nombre: 'Mazapán', unidad: 'CJA' } })) });
    f.detectChanges();
    expect(texto(f)).toContain('Listo: Recuento del producto.');
    expect(texto(f)).toContain('Mazapán');
    expect(texto(f)).toContain('¿Cuántas cajas hay?');
    // El campo se limpió para la tarea nueva (`ngModel` lo escribe en una microtarea).
    await f.whenStable();
    expect((f.nativeElement.querySelector('input.rc-num') as HTMLInputElement).value).toBe('');
  });

  // `[ICR.R4c]` (D39, cambio autorizado por Edgar el 2026-12-16): sin red, la respuesta ya no se queda en el campo
  // esperando otro toque — queda guardada en el teléfono, se dice y se envía sola al volver la señal.
  it('⛔ sin red, lo escrito se queda y se dice', async () => {
    localStorage.removeItem(`ic-recontar:u1:${F1}`);
    const f = await montar({ providers: [{ provide: AuthService, useValue: { user: signal({ sub: 'u1' }) } }] });
    mios([folio(F1, 'INV-1')]);
    siguiente(F1, sig(tarea()));
    f.detectChanges();
    await teclear(f, '7');
    boton(f, 'Listo')!.click();
    http.expectOne((r) => r.url.endsWith('/t1/hacer')).error(new ProgressEvent('error'), { status: 0, statusText: 'Unknown Error' });
    f.detectChanges();
    expect(texto(f)).toContain('quedó guardada en este teléfono y se envía sola cuando vuelva');
    expect(JSON.parse(localStorage.getItem(`ic-recontar:u1:${F1}`) ?? 'null')?.dto).toEqual({ cantidad: 7 });
    localStorage.removeItem(`ic-recontar:u1:${F1}`);
    f.destroy();
  });

  it('⛔ `[ICR.13+13.O4]` si el motor canceló la tarea que tengo en pantalla, se retira sola, se dice y llega la siguiente sin otro toque', async () => {
    const f = await montar();
    mios([folio(F1, 'INV-1')]);
    siguiente(F1, sig(tarea()));
    f.detectChanges();
    await teclear(f, '7');
    boton(f, 'Listo')!.click();
    http.expectOne((r) => r.url.endsWith('/t1/hacer')).flush({ statusCode: 409, code: 'TAREA_CANCELADA', message: 'Esa tarea ya no hace falta: se canceló. Pide la siguiente.' }, { status: 409, statusText: 'Conflict' });
    // Pidió la siguiente SIN que nadie tocara nada.
    siguiente(F1, sig(tarea({ tarea_id: 't2', producto: { item_id: 'i2', product_id: 'p2', sku: '7502', nombre: 'Mazapán', unidad: 'CJA' } })));
    f.detectChanges();
    expect(texto(f)).toContain('Esa tarea ya no hacía falta. Va la siguiente.');
    expect(texto(f)).toContain('Mazapán');
    // No queda el error crudo ni lo tecleado de la tarea que ya no existe.
    expect(texto(f)).not.toContain('no está tomada');
    await f.whenStable();
    expect((f.nativeElement.querySelector('input.rc-num') as HTMLInputElement).value).toBe('');
    // El aviso se va al terminar la siguiente.
    await teclear(f, '3');
    boton(f, 'Listo')!.click();
    http.expectOne((r) => r.url.endsWith('/t2/hacer')).flush({ hecho: { tarea_id: 't2', tipo: 'dirigido' }, motor: 'al_dia', siguiente: sig(null) });
    f.detectChanges();
    expect(texto(f)).not.toContain('ya no hacía falta');
  });

  it('⛔ `[ICR.13+13.O4]` «Soltar» una tarea que ya no tengo tampoco me deja colgado: se retira y se pide la siguiente', async () => {
    const f = await montar();
    mios([folio(F1, 'INV-1')]);
    siguiente(F1, sig(tarea()));
    f.detectChanges();
    boton(f, 'Soltar')!.click();
    http.expectOne((r) => r.url.endsWith('/t1/soltar')).flush({ statusCode: 409, code: 'TAREA_NO_TOMADA', message: 'Esa tarea no está tomada por nadie.' }, { status: 409, statusText: 'Conflict' });
    siguiente(F1, sig(null));
    f.detectChanges();
    expect(texto(f)).toContain('Esa tarea ya no la tienes tú. Va la siguiente.');
    expect(f.nativeElement.querySelector('section.rc-tarea')).toBeNull();
    // El aviso habla de UNA tarea: cuando la persona vuelve a buscar, ya no se repite.
    boton(f, 'Buscar otra vez')!.click();
    siguiente(F1, sig(null));
    f.detectChanges();
    expect(texto(f)).not.toContain('ya no la tienes tú');
  });

  it('CONTROL: un rechazo que NO retira la tarea (dato mal escrito) la deja en pantalla con lo tecleado', async () => {
    const f = await montar();
    mios([folio(F1, 'INV-1')]);
    siguiente(F1, sig(tarea()));
    f.detectChanges();
    await teclear(f, '7');
    boton(f, 'Listo')!.click();
    http.expectOne((r) => r.url.endsWith('/t1/hacer')).flush({ statusCode: 409, code: 'RECONTADOR_VIO_EL_TEORICO', message: 'Viste el teórico de ese producto.' }, { status: 409, statusText: 'Conflict' });
    f.detectChanges();
    expect(http.match((r) => r.url.endsWith('/siguiente')).length).toBe(0);
    expect(texto(f)).toContain('Viste el teórico de ese producto.');
    expect((f.nativeElement.querySelector('input.rc-num') as HTMLInputElement).value).toBe('7');
  });

  it('un decimal no se envía: se dice por qué al teclear', async () => {
    const f = await montar();
    mios([folio(F1, 'INV-1')]);
    siguiente(F1, sig(tarea()));
    f.detectChanges();
    await teclear(f, '2.5');
    expect(texto(f)).toContain('Escribe un número entero');
    boton(f, 'Listo')!.click();
    expect(http.match((r) => r.url.endsWith('/hacer')).length).toBe(0);
  });

  it('sin unidad legible, el aviso lo dice antes de contar', async () => {
    const f = await montar();
    mios([folio(F1, 'INV-1')]);
    siguiente(F1, sig(tarea({ producto: { item_id: 'i1', product_id: 'p1', sku: null, nombre: 'X', unidad: null } })));
    f.detectChanges();
    expect(texto(f)).toContain('No se pudo leer la unidad de este producto');
  });

  it('con varios folios pregunta en cuál; con ?folio= de uno SUYO entra directo (el botón del supervisor)', async () => {
    const f = await montar();
    mios([folio(F1, 'INV-1'), folio(F2, 'INV-2')]);
    f.detectChanges();
    expect(texto(f)).toContain('¿En qué folio recuentas?');
    expect(http.match((r) => r.url.includes('/recuento/siguiente')).length).toBe(0);
    TestBed.resetTestingModule();
    const g = await montar({ query: { folio: F2 } });
    mios([folio(F1, 'INV-1'), folio(F2, 'INV-2')]);
    siguiente(F2, sig(tarea()));
    g.detectChanges();
    expect(texto(g)).toContain('INV-2');
  });

  it('⛔ un ?folio= ajeno no abre ese folio: se queda en la pregunta', async () => {
    const f = await montar({ query: { folio: '55555555-5555-5555-5555-555555555555' } });
    mios([folio(F1, 'INV-1'), folio(F2, 'INV-2')]);
    f.detectChanges();
    expect(http.match((r) => r.url.includes('/recuento/siguiente')).length).toBe(0);
    expect(texto(f)).toContain('¿En qué folio recuentas?');
  });

  it('un 403 de «mis folios» es «no tienes folios», sin un Reintentar inútil', async () => {
    const f = await montar();
    mios(null, { status: 403, statusText: 'Forbidden' });
    f.detectChanges();
    expect(texto(f)).toContain('No tienes folios 13+13 para recontar.');
    expect(boton(f, 'Reintentar')).toBeUndefined();
  });

  it('⛔ cargando, vacío y error no se pintan igual: mientras se pregunta no se dice «no tienes folios», y un error ofrece reintentar', async () => {
    const f = await montar();
    // Cargando: todavía no hay respuesta. Decir «no tienes folios» aquí mandaría a la persona a buscar a su supervisor.
    expect(texto(f)).not.toContain('No tienes folios');
    expect(f.nativeElement.querySelector('[aria-busy="true"]')).not.toBeNull();
    mios(null, { status: 500, statusText: 'Server Error' });
    f.detectChanges();
    expect(texto(f)).toContain('No se pudieron leer tus folios');
    expect(texto(f)).not.toContain('No tienes folios');
    (f.nativeElement.querySelector('.ls-error button') as HTMLButtonElement).click();
    // Reintentar vuelve a preguntar, y ahora sí hay un folio.
    mios([folio(F1, 'INV-1')]);
    siguiente(F1, sig(tarea()));
    f.detectChanges();
    expect(texto(f)).toContain('Chocolate Turín 20 g');
  });

  it('la edad de lo que se ve está a la vista desde que el servidor contesta qué toca (una tarea tomada la puede soltar el supervisor)', async () => {
    const f = await montar();
    mios([folio(F1, 'INV-1'), folio(F2, 'INV-2')]);
    f.detectChanges();
    // Sin folio elegido todavía no hay nada leído del recuento: no se inventa una hora.
    expect(f.nativeElement.querySelector('app-freshness-pill')).toBeNull();
    boton(f, 'INV-2 · La Piedad Abastos')!.click();
    siguiente(F2, sig(null, 'No hay recuentos para ti en este momento.'));
    f.detectChanges();
    expect(f.nativeElement.querySelector('app-freshness-pill')?.textContent).toContain('Leído');
  });

  it('sin tarea: el motivo del servidor y «Buscar otra vez»', async () => {
    const f = await montar();
    mios([folio(F1, 'INV-1')]);
    siguiente(F1, sig(null, 'No hay recuentos para ti en este momento.'));
    f.detectChanges();
    expect(texto(f)).toContain('No hay recuentos para ti en este momento.');
    boton(f, 'Buscar otra vez')!.click();
    siguiente(F1, sig(null, 'Sigue sin haber.'));
  });

  it('⛔ ninguna petición de la pantalla toca el teórico, y el texto no lo nombra', async () => {
    const f = await montar();
    mios([folio(F1, 'INV-1')]);
    siguiente(F1, sig(tarea()));
    f.detectChanges();
    expect(http.match((r) => r.url.includes('/teorico')).length).toBe(0);
    expect(texto(f).toLowerCase()).not.toMatch(/te[oó]rico|esperad/);
  });

  // ── `[EA.1.5]` Los 🔴 de «Recontar» que encontró el recorrido a 390 px (Fase EA, S2) ────────────────────────────
  const barrido = (): TareaCiega13 =>
    tarea({ tarea_id: 'b1', tipo: 'barrido', pide: 'vistos', producto: null, anaquel: { id: 'a9', codigo: 'BA09' }, niveles: [{ id: 'n1', codigo: 'BA091' }, { id: 'n2', codigo: 'BA092' }] });
  const enElBarrido = async (unidadNativa: string | null = 'CJA') => {
    const f = await montar();
    mios([folio(F1, 'INV-1')]);
    siguiente(F1, sig(barrido()));
    f.detectChanges();
    await f.whenStable();
    const q = f.nativeElement.querySelector('input.rc-texto') as HTMLInputElement;
    q.value = '7501';
    q.dispatchEvent(new Event('input'));
    f.detectChanges();
    boton(f, 'Buscar')!.click();
    http.expectOne((r) => r.url.includes(`/counts/${F1}/products/search`)).flush({
      q: '7501', aisle_id: 'a9', modo: 'busqueda', total: 1, total_es_minimo: false, aproximado: false, sugerencia: null, en_el_anaquel: null,
      productos: [{ product_id: 'p1', nombre: 'Chocolate Turín 20 g', marca: null, sku: '7501', barcode: '7501', en_este_anaquel: true, por: 'codigo',
        presentaciones: unidadNativa ? [{ unidad: unidadNativa, factor: 1, es_nativa: true }, { unidad: 'PZA', factor: null, es_nativa: false }] : [] }],
    });
    f.detectChanges();
    return f;
  };

  it('⛔ [EA.1.5] barrido: el producto elegido con su cantidad tecleada, sin tocar «Anotar», SE ENVÍA con «Terminé el barrido» (no se tira en silencio)', async () => {
    const f = await enElBarrido();
    await teclear(f, '3');
    boton(f, 'Terminé el barrido')!.click();
    const r = http.expectOne((x) => x.url.endsWith(`/counts/${F1}/trece/recuento/b1/hacer`));
    expect(r.request.body).toEqual({ vistos: [{ bin_id: 'n1', product_id: 'p1', cantidad: 3 }] });
  });

  it('⛔ [EA.1.5] barrido: con un producto elegido y SIN cantidad, «Terminé el barrido» no envía y dice qué falta', async () => {
    const f = await enElBarrido();
    boton(f, 'Terminé el barrido')!.click();
    expect(http.match((x) => x.url.endsWith('/b1/hacer')).length).toBe(0);
    f.detectChanges();
    expect(texto(f)).toContain('Te falta cuántas hay de Chocolate Turín 20 g');
  });

  it('⛔ [EA.1.5] barrido: la pregunta y lo anotado dicen la unidad en que se cuenta (la nativa); sin unidad legible, se avisa', async () => {
    const f = await enElBarrido('CJA');
    expect(texto(f)).toContain('¿Cuántas cajas hay en BA091?');
    await teclear(f, '3');
    boton(f, 'Anotar')!.click();
    f.detectChanges();
    expect((f.nativeElement.querySelector('.rc-vistos-q') as HTMLElement).textContent?.replace(/\s+/g, ' ').trim()).toBe('3 cajas');
    TestBed.resetTestingModule();
    const g = await enElBarrido(null);
    expect(texto(g)).toContain('¿Cuántas hay en BA091?');
    expect(texto(g)).toContain('No se pudo leer la unidad de este producto');
  });

  it('⛔ [EA.1.5] «Soltar» con algo tecleado pide confirmar (un toque no borra el trabajo); sin nada tecleado suelta al primer toque', async () => {
    const f = await montar();
    mios([folio(F1, 'INV-1')]);
    siguiente(F1, sig(tarea()));
    f.detectChanges();
    await teclear(f, '12');
    boton(f, 'Soltar')!.click();
    expect(http.match((x) => x.url.endsWith('/t1/soltar')).length).toBe(0);
    f.detectChanges();
    expect(texto(f)).toContain('Si la sueltas se borra lo que escribiste');
    expect((f.nativeElement.querySelector('input.rc-num') as HTMLInputElement).value).toBe('12');
    boton(f, 'Sí, soltarla')!.click();
    http.expectOne((x) => x.url.endsWith('/t1/soltar')).flush({ soltada: true, tarea_id: 't1' });
    f.detectChanges();
    expect(texto(f)).toContain('Soltaste la tarea');
    // CONTROL: sin nada tecleado no se pregunta.
    TestBed.resetTestingModule();
    const g = await montar();
    mios([folio(F1, 'INV-1')]);
    siguiente(F1, sig(tarea()));
    g.detectChanges();
    boton(g, 'Soltar')!.click();
    http.expectOne((x) => x.url.endsWith('/t1/soltar')).flush({ soltada: true, tarea_id: 't1' });
  });

  it('⛔ [EA.1.5] después de soltar no queda un aviso viejo («ya no hacía falta. Va la siguiente.») que hace esperar algo que no viene', async () => {
    const f = await montar();
    mios([folio(F1, 'INV-1')]);
    siguiente(F1, sig(tarea()));
    f.detectChanges();
    await teclear(f, '7');
    boton(f, 'Listo')!.click();
    http.expectOne((r) => r.url.endsWith('/t1/hacer')).flush({ statusCode: 409, code: 'TAREA_CANCELADA', message: 'x' }, { status: 409, statusText: 'Conflict' });
    siguiente(F1, sig(tarea({ tarea_id: 't2' })));
    f.detectChanges();
    expect(texto(f)).toContain('ya no hacía falta');
    boton(f, 'Soltar')!.click();
    http.expectOne((r) => r.url.endsWith('/t2/soltar')).flush({ soltada: true, tarea_id: 't2' });
    f.detectChanges();
    expect(texto(f)).toContain('Soltaste la tarea');
    expect(texto(f)).not.toContain('ya no hacía falta');
    expect(texto(f)).not.toContain('Listo: ');
  });
});
