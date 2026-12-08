import { TestBed } from '@angular/core/testing';
import { signal } from '@angular/core';
import { HttpErrorResponse } from '@angular/common/http';
import { NEVER, Observable, of, throwError } from 'rxjs';

import { ComercialService, type BuscadorDelFolioRespuesta, type BuscadorProducto } from '../comercial.service';
import { InventoryOfflineService } from '../../../core/services/inventory-offline.service';
import { OfflineDatabaseService } from '../../../core/services/offline-database.service';
import {
  BuscadorDeProductoConteoComponent,
  fusionarVistas,
  presentacionLegible,
  type ProductoElegidoDelBuscador,
} from './buscador-de-producto-conteo.component';

/**
 * `[ICR.Z1.18]` La hoja «Buscar producto» del contador: busca en vivo en el servidor, sin señal en el
 * catálogo guardado (⛔ sin llamar al servidor), agrupa por anaquel, se maneja con ↑↓ y Enter y, si
 * no encuentra, ofrece «¿Quisiste decir…?» y anotarlo sin nombre.
 */

const prod = (id: string, nombre: string, aqui: boolean, extra: Partial<BuscadorProducto> = {}): BuscadorProducto => ({
  product_id: id, nombre, marca: 'Mara', sku: `S${id}`, barcode: `750${id}`,
  presentaciones: [{ unidad: 'PZA', factor: 1, es_nativa: true }, { unidad: 'CJA', factor: 40, es_nativa: false }],
  en_este_anaquel: aqui, por: 'nombre', ...extra,
});
const respuesta = (productos: BuscadorProducto[], extra: Partial<BuscadorDelFolioRespuesta> = {}): BuscadorDelFolioRespuesta => ({
  q: '', aisle_id: null, modo: 'busqueda', productos, total: productos.length, total_es_minimo: false,
  aproximado: false, sugerencia: null, en_el_anaquel: null, ...extra,
});

const CATALOGO_LOCAL = [
  { id: 'f:7501', count_id: 'f', product_id: 'a', sku: '20011', barcode: '7501', product_name: 'PAL ESCOBON BLUE MARA /40', location: 'TC062' },
  { id: 'f:sku:20011', count_id: 'f', product_id: 'a', sku: '20011', barcode: '7501', product_name: 'PAL ESCOBON BLUE MARA /40', location: 'TC062' },
  { id: 'f:7502', count_id: 'f', product_id: 'b', sku: '30022', barcode: '7502', product_name: 'CHOC KINDER DELICE 10P', location: 'TC071' },
];

const espera = (ms = 0) => new Promise((r) => setTimeout(r, ms));

async function montar(opts: {
  online?: boolean;
  /** Lo guardado del folio (por omisión, CATALOGO_LOCAL). */
  catalogo?: typeof CATALOGO_LOCAL;
  /** `[ICR.13+13.E7]` El catálogo completo guardado (ciego). Sin él, la tabla no existe (teléfono viejo). */
  completo?: { product_id: string; sku: string | null; product_name: string | null; brand_name: string | null; barcodes: string[]; presentaciones: { unidad: string; factor: number | null; es_nativa: boolean }[]; al: string }[];
  api?: (folio: string, q: string, aisle?: string | null) => ReturnType<ComercialService['buscarProductosDelFolio']>;
  inputs?: Record<string, unknown>;
} = {}) {
  const llamadas: { folio: string; q: string; aisle: string | null | undefined }[] = [];
  const api = {
    buscarProductosDelFolio: (folio: string, q: string, aisle?: string | null) => {
      llamadas.push({ folio, q, aisle });
      return opts.api ? opts.api(folio, q, aisle) : of(respuesta([]));
    },
  };
  const completo = opts.completo;
  const db = {
    inventoryCatalog: { where: () => ({ equals: () => ({ toArray: () => Promise.resolve(opts.catalogo ?? CATALOGO_LOCAL) }) }) },
    ...(completo ? { catalogoCiego: { limit: () => ({ first: () => Promise.resolve(completo[0]) }), toArray: () => Promise.resolve(completo) } } : {}),
  };
  await TestBed.configureTestingModule({
    imports: [BuscadorDeProductoConteoComponent],
    providers: [
      { provide: ComercialService, useValue: api },
      { provide: InventoryOfflineService, useValue: { online: signal(opts.online ?? true) } },
      { provide: OfflineDatabaseService, useValue: db },
    ],
  }).compileComponents();
  const fix = TestBed.createComponent(BuscadorDeProductoConteoComponent);
  fix.componentRef.setInput('folioId', 'f');
  for (const [k, v] of Object.entries(opts.inputs ?? {})) fix.componentRef.setInput(k, v);
  const elegidos: ProductoElegidoDelBuscador[] = [];
  const sinNombre: string[] = [];
  let cerradas = 0;
  fix.componentInstance.elegido.subscribe((p) => elegidos.push(p));
  fix.componentInstance.sinNombre.subscribe((t) => sinNombre.push(t));
  fix.componentInstance.cerrar.subscribe(() => cerradas++);
  fix.detectChanges();
  await espera();
  fix.detectChanges();
  const html = () => (fix.nativeElement as HTMLElement).textContent ?? '';
  const campo = () => (fix.nativeElement as HTMLElement).querySelector('input') as HTMLInputElement;
  const tecla = (key: string) => {
    campo().dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }));
    fix.detectChanges();
  };
  return { fix, cmp: fix.componentInstance, llamadas, elegidos, sinNombre, cerradas: () => cerradas, html, campo, tecla };
}

describe('[ICR.Z1.18] hoja «Buscar producto» del contador', () => {
  afterEach(() => TestBed.resetTestingModule());

  it('con señal: busca en el servidor, agrupa «En este anaquel (TC06)» / «En otros lugares» y dice la presentación', async () => {
    const t = await montar({
      api: () => of(respuesta([prod('a', 'PAL ESCOBON BLUE MARA /40', true), prod('b', 'PAL ESCOBON ROJO', false)])),
      inputs: { textoInicial: 'escobon', aisleId: 'r6', aisleCode: 'TC06' },
    });
    expect(t.llamadas).toEqual([{ folio: 'f', q: 'escobon', aisle: 'r6' }]);
    expect(t.html()).toContain('En este anaquel (TC06)');
    expect(t.html()).toContain('En otros lugares');
    expect(t.html()).toContain('Pza · Cja de 40 pza · Mara');
    expect(t.html()).toContain('Código 750a');
    // El campo es un buscador de teléfono: teclado de búsqueda, sin autocorrección.
    expect(t.campo().getAttribute('inputmode')).toBe('search');
    expect(t.campo().getAttribute('enterkeyhint')).toBe('search');
    expect(t.campo().getAttribute('role')).toBe('combobox');
  });

  it('⛔ sin señal NO llama al servidor: busca en el catálogo guardado y lo dice en una línea', async () => {
    const t = await montar({ online: false, inputs: { textoInicial: 'mara escobon' } });
    expect(t.llamadas).toEqual([]);
    expect(t.html()).toContain('Sin señal: busco en los productos guardados en el teléfono.');
    expect(t.html()).toContain('PAL ESCOBON BLUE MARA /40');
    expect(t.html()).not.toContain('KINDER');
  });

  it('si la red se cae a media búsqueda (status 0), cae al catálogo guardado', async () => {
    const t = await montar({
      api: () => throwError(() => new HttpErrorResponse({ status: 0 })),
      inputs: { textoInicial: 'kinder' },
    });
    await espera();
    t.fix.detectChanges();
    expect(t.llamadas.length).toBe(1);
    expect(t.html()).toContain('CHOC KINDER DELICE 10P');
    expect(t.html()).toContain('Sin señal');
  });

  it('↓ y Enter eligen sin mouse; la hoja se cierra y avisa', async () => {
    const t = await montar({
      api: () => of(respuesta([prod('a', 'ESCOBON UNO', false), prod('b', 'ESCOBON DOS', false)])),
      inputs: { textoInicial: 'escobon' },
    });
    expect(t.cmp.activo()).toBe(-1); // con dos, no se resalta ninguno «al azar»
    t.tecla('ArrowDown');
    t.tecla('ArrowDown');
    t.tecla('Enter');
    await espera();
    expect(t.elegidos.map((p) => p.product_id)).toEqual(['b']);
    expect(t.elegidos[0].presentacion).toBe('Pza · Cja de 40 pza');
    expect(t.cerradas()).toBe(1);
  });

  it('el lector escribe el código y da Enter antes de la respuesta: elige solo el código exacto', async () => {
    const t = await montar({ api: (_f, q) => of(respuesta(q === '7509999' + '0' ? [prod('z', 'KINDER DELICE', false, { barcode: '75099990', por: 'codigo' }), prod('y', 'OTRO', false)] : [])) });
    t.cmp.alTeclear('75099990');
    t.tecla('Enter');
    await espera();
    expect(t.elegidos.map((p) => p.product_id)).toEqual(['z']);
  });

  it('sin resultados: «No encontré…», «¿Quisiste decir…?» y «No lo encuentro: anótalo sin nombre»', async () => {
    const t = await montar({
      // [ICR.13+13.E7] «turrom»: nada guardado en el teléfono está a un error de dedo (con «escobom» ahora encuentra ESCOBON).
      api: (_f, q) => of(respuesta([], { q, sugerencia: q === 'turrom' ? 'turron' : null })),
      inputs: { textoInicial: 'turrom' },
    });
    expect(t.html()).toContain('No encontré «turrom» en este inventario.');
    const sug = Array.from((t.fix.nativeElement as HTMLElement).querySelectorAll('button')).find((b) => b.textContent?.trim() === 'turron');
    expect(sug).toBeTruthy();
    sug!.click();
    await espera();
    expect(t.llamadas.map((l) => l.q)).toEqual(['turrom', 'turron']);
    t.cmp.alTeclear('cosa rara');
    await espera(300);
    t.fix.detectChanges();
    const boton = Array.from((t.fix.nativeElement as HTMLElement).querySelectorAll('button')).find((b) => b.textContent?.includes('anótalo sin nombre'));
    boton!.click();
    expect(t.sinNombre).toEqual(['cosa rara']);
    expect(t.cerradas()).toBe(1);
  });

  it('⛔ [EA.1.5] sin código escaneado no ofrece «anótalo sin nombre» (no hacía nada): dice qué hacer', async () => {
    const t = await montar({ api: (_f, q) => of(respuesta([], { q })), inputs: { textoInicial: 'turron', puedeSinNombre: false } });
    await espera(300);
    t.fix.detectChanges();
    const botones = Array.from((t.fix.nativeElement as HTMLElement).querySelectorAll('button'));
    expect(botones.some((b) => b.textContent?.includes('anótalo sin nombre')), 'el botón que no anota nada sigue a la vista').toBe(false);
    expect(t.html()).toContain('No encontré «turron». Escanea su código de barras; si no tiene, avisa a tu supervisor.');
    // CONTROL: con código, el botón sigue (el caso de siempre).
    TestBed.resetTestingModule();
    const c = await montar({ api: (_f, q) => of(respuesta([], { q })), inputs: { textoInicial: 'turron', puedeSinNombre: true } });
    await espera(300);
    c.fix.detectChanges();
    expect(Array.from((c.fix.nativeElement as HTMLElement).querySelectorAll('button')).some((b) => b.textContent?.includes('anótalo sin nombre'))).toBe(true);
  });

  it('sin texto y con anaquel: hojea «Productos de TC06 según el mapa»; sin anaquel no pide nada', async () => {
    const t = await montar({
      api: () => of(respuesta([prod('a', 'PAL ESCOBON BLUE MARA /40', true, { por: 'anaquel' })], { modo: 'anaquel' })),
      inputs: { aisleId: 'r6', aisleCode: 'TC06' },
    });
    expect(t.llamadas).toEqual([{ folio: 'f', q: '', aisle: 'r6' }]);
    expect(t.html()).toContain('Productos de TC06 según el mapa');
    TestBed.resetTestingModule();
    const sinAnaquel = await montar();
    expect(sinAnaquel.llamadas).toEqual([]);
    expect(sinAnaquel.html()).toContain('Escribe dos letras del nombre o el código.');
  });

  it('desde «¿No es este producto?»: título «¿Qué producto es?» y qué marcó el código', async () => {
    const t = await montar({ inputs: { barcodeEscaneado: '7501234567890', productoMarcado: 'Kinder Delice' } });
    expect(t.html()).toContain('¿Qué producto es?');
    expect(t.html().replace(/\s+/g, ' ')).toContain('El código 7501234567890 marcó Kinder Delice; elige el correcto.');
  });

  // ── Revisión del PM (2026-12-02, Playwright pm-80…90) ─────────────────────────────────────────
  const botones = (t: Awaited<ReturnType<typeof montar>>) => Array.from((t.fix.nativeElement as HTMLElement).querySelectorAll('button'));

  it('1 · servidor caído (500): muestra lo guardado en el teléfono, lo dice, y ofrece Reintentar y anotar sin nombre', async () => {
    let falla = true;
    const t = await montar({
      api: () => (falla ? throwError(() => new HttpErrorResponse({ status: 500 })) : of(respuesta([prod('a', 'PAL ESCOBON BLUE MARA /40', false)]))),
      inputs: { textoInicial: 'kinder' },
    });
    await espera();
    t.fix.detectChanges();
    expect(t.html()).toContain('No pude buscar en el servidor: te muestro lo guardado en el teléfono');
    expect(t.html()).toContain('CHOC KINDER DELICE 10P'); // del catálogo guardado
    // ⛔ NEGATIVA: ni el callejón sin salida de antes, ni la línea de «sin señal» (sí hay señal).
    expect(t.html()).not.toContain('Intenta otra vez');
    expect(t.html()).not.toContain('Sin señal');
    expect(botones(t).some((b) => b.textContent?.includes('anótalo sin nombre'))).toBe(true);
    falla = false;
    botones(t).find((b) => b.textContent?.includes('Reintentar'))!.click();
    await espera();
    t.fix.detectChanges();
    expect(t.llamadas.length).toBe(2);
    expect(t.html()).not.toContain('No pude buscar en el servidor');
    expect(t.html()).toContain('PAL ESCOBON BLUE MARA /40');
  });

  it('2 · «No lo encuentro: anótalo sin nombre» está SIEMPRE al final, también con resultados', async () => {
    const t = await montar({
      api: () => of(respuesta([prod('a', 'KINDER DELICE', false), prod('b', 'KINDER BUENO', false)])),
      inputs: { textoInicial: 'kinder' },
    });
    const cuerpo = (t.fix.nativeElement as HTMLElement).querySelector('.bp-cuerpo')!;
    const ultimo = cuerpo.lastElementChild as HTMLElement;
    expect(cuerpo.querySelectorAll('[role=option]').length).toBe(2);
    expect(ultimo.classList.contains('bp-sin-nombre')).toBe(true);
    ultimo.click();
    expect(t.sinNombre).toEqual(['kinder']);
  });

  it('3 · «¿Qué producto es?»: lo que marcó el código va al final, rotulado, y nunca resaltado por omisión', async () => {
    const t = await montar({
      api: () => of(respuesta([prod('k', 'Kinder Delice', false, { barcode: '7501234567890' }), prod('b', 'KINDER BUENO', false)])),
      inputs: { textoInicial: 'kinder', barcodeEscaneado: '7501234567890', productoMarcado: 'Kinder Delice' },
    });
    const opciones = Array.from((t.fix.nativeElement as HTMLElement).querySelectorAll('[role=option]'));
    expect(opciones.map((o) => o.textContent)).toEqual([expect.stringContaining('KINDER BUENO'), expect.stringContaining('Kinder Delice')]);
    expect(t.html()).toContain('Esto marcó el código');
    expect(t.cmp.activo()).toBe(0); // el único elegible es KINDER BUENO, no el que marcó el código
    TestBed.resetTestingModule();
    const solo = await montar({
      catalogo: [], // [ICR.13+13.E7] el teléfono no guarda otro «kinder»: el único renglón es el que marcó el código
      api: () => of(respuesta([prod('k', 'Kinder Delice', false, { barcode: '7501234567890' })])),
      inputs: { textoInicial: 'kinder', barcodeEscaneado: '7501234567890', productoMarcado: 'Kinder Delice' },
    });
    expect(solo.cmp.activo()).toBe(-1);
  });

  it('4 · con el dedo dice «Toca el que tienes en la mano»; con teclado, ↑↓ y Enter', async () => {
    const original = window.matchMedia;
    window.matchMedia = ((q: string) => ({ matches: q === '(pointer: coarse)', media: q, addEventListener() {}, removeEventListener() {} })) as never;
    try {
      const t = await montar({ api: () => of(respuesta([prod('a', 'UNO', false), prod('b', 'DOS', false)])), inputs: { textoInicial: 'xx' } });
      expect(t.html()).toContain('Toca el que tienes en la mano');
      expect(t.html()).not.toContain('Enter elige');
    } finally {
      window.matchMedia = original;
    }
  });

  it('5 · «¿Quisiste decir turron?» sin espacio antes del signo', async () => {
    const t = await montar({ api: (_f, q) => of(respuesta([], { q, sugerencia: 'turron' })), inputs: { textoInicial: 'turrom' } });
    const p = (t.fix.nativeElement as HTMLElement).querySelector('.bp-sugerencia')!;
    expect(p.textContent?.replace(/\s+/g, ' ').trim()).toBe('¿Quisiste decir turron?');
  });
});

describe('[ICR.Z1.18] presentacionLegible', () => {
  it('la nativa sola y cada empaque con lo que trae; sin equivalencia, sin número', () => {
    expect(presentacionLegible([{ unidad: 'PZA', factor: 1, es_nativa: true }, { unidad: 'CJA', factor: 24, es_nativa: false }])).toBe('Pza · Cja de 24 pza');
    expect(presentacionLegible([{ unidad: 'PZA', factor: 1, es_nativa: true }, { unidad: 'PAQ', factor: null, es_nativa: false }])).toBe('Pza · Paq');
    expect(presentacionLegible([])).toBeNull();
  });
});

/**
 * ⭐⭐ `[ICR.13+13.E7]` El teléfono PRIMERO: la hoja muestra al instante lo guardado (folio + catálogo completo, ciego),
 * el servidor completa sin mover lo que ya se ve, y sin red encuentra también lo que no está en el folio.
 */
describe('[ICR.13+13.E7] hoja «Buscar producto»: el teléfono primero', () => {
  afterEach(() => TestBed.resetTestingModule());

  const ABUELITA = {
    product_id: 'g', sku: '70077', product_name: 'CHOCOLATE ABUELITA TABLILLA', brand_name: 'Nestle',
    barcodes: ['7507000000077', '17507000000077'], presentaciones: [{ unidad: 'PZA', factor: 1, es_nativa: true }], al: '2026-12-08T10:00:00Z',
  };

  it('con red y el servidor sin contestar: lo del teléfono ya se ve, sin «Buscando…»', async () => {
    const t = await montar({ api: () => NEVER, inputs: { textoInicial: 'kinder' } });
    expect(t.llamadas.length).toBe(1);
    expect(t.html()).toContain('CHOC KINDER DELICE 10P');
    expect(t.html()).not.toContain('Buscando');
    expect(t.html()).not.toContain('No encontré');
  });

  it('CONTROL: con red, sin nada en el teléfono y el servidor sin contestar, dice «Buscando…» (no «No encontré»)', async () => {
    const t = await montar({ catalogo: [], api: () => NEVER, inputs: { textoInicial: 'kinder' } });
    expect(t.html()).toContain('Buscando');
    expect(t.html()).not.toContain('No encontré');
  });

  it('el servidor completa SIN mover lo que ya se veía: lo del teléfono conserva su lugar y lo nuevo va al final', async () => {
    const t = await montar({ api: () => of(respuesta([prod('x', 'CHOC KINDER BUENO', false), prod('b', 'CHOC KINDER DELICE 10P', false)])), inputs: { textoInicial: 'kinder' } });
    const opciones = Array.from((t.fix.nativeElement as HTMLElement).querySelectorAll('[role=option]')).map((o) => o.textContent ?? '');
    expect(opciones).toEqual([expect.stringContaining('KINDER DELICE'), expect.stringContaining('KINDER BUENO')]);
    // El renglón que ya estaba toma los datos del servidor (presentación y marca).
    expect(opciones[0]).toContain('Pza · Cja de 40 pza · Mara');
  });

  it('↓ elegido por la persona: cuando el servidor completa, el resaltado se queda en el mismo producto', async () => {
    let contestar: (() => void) | null = null;
    const t = await montar({
      api: () => new Observable<BuscadorDelFolioRespuesta>((s) => {
        contestar = () => { s.next(respuesta([prod('x', 'ESCOBON NUEVO', false), prod('a', 'PAL ESCOBON BLUE MARA /40', false)])); s.complete(); };
      }),
      inputs: { textoInicial: 'escobon' },
    });
    t.tecla('ArrowDown');
    const antes = t.cmp.ordenados()[t.cmp.activo()]?.product_id;
    contestar!();
    t.fix.detectChanges();
    expect(t.cmp.ordenados()[t.cmp.activo()]?.product_id).toBe(antes);
  });

  it('⛔ sin red encuentra lo de FUERA del folio (lo movido) en el catálogo completo, y al elegirlo viaja su product_id', async () => {
    const t = await montar({ online: false, completo: [ABUELITA], inputs: { textoInicial: 'abuelita' } });
    expect(t.llamadas).toEqual([]);
    expect(t.html()).toContain('CHOCOLATE ABUELITA TABLILLA');
    expect(t.html()).toContain('Pza · Nestle');
    t.tecla('Enter');
    await espera();
    expect(t.elegidos.map((p) => [p.product_id, p.origen])).toEqual([['g', 'telefono']]);
  });

  it('sin red, el código de la CAJA de un producto de fuera del folio lo reconoce y dice ese código', async () => {
    const t = await montar({ online: false, completo: [ABUELITA], inputs: { textoInicial: '17507000000077' } });
    expect(t.html()).toContain('Código 17507000000077');
    expect(t.cmp.activo()).toBe(0);
  });

  it('CONTROL: un teléfono sin el catálogo completo (versión anterior) busca igual en lo del folio', async () => {
    const t = await montar({ online: false, inputs: { textoInicial: 'abuelita' } });
    expect(t.html()).not.toContain('ABUELITA');
    expect(t.html()).toContain('No encontré «abuelita» en este inventario.');
  });

  it('sin red, un error de dedo: «kindr» encuentra KINDER y lo dice', async () => {
    const t = await montar({ online: false, inputs: { textoInicial: 'kindr' } });
    expect(t.html()).toContain('CHOC KINDER DELICE 10P');
    expect(t.html()).toContain('se parece');
  });
});

describe('[ICR.13+13.E7] fusionarVistas', () => {
  const v = (ids: string[], extra: Record<string, unknown> = {}) => ({
    q: 'x', modo: 'busqueda' as const, total: ids.length, aproximado: false, sugerencia: null, origen: 'telefono' as const,
    fallaServidor: false, error: false, pendiente: false, sinRed: false,
    renglones: ids.map((id) => ({ product_id: id, sku: id, barcode: null, nombre: id, presentacion: null, marca: null, en_este_anaquel: false, origen: 'telefono' as const, por: 'nombre' as const })),
    ...extra,
  });
  const ids = (x: { renglones: { product_id: string | null }[] }) => x.renglones.map((r) => r.product_id);

  it('lo del teléfono conserva su orden; lo que sólo trae el servidor va al final; nada se repite', () => {
    expect(ids(fusionarVistas(v(['a', 'b']), v(['c', 'b', 'a'])))).toEqual(['a', 'b', 'c']);
  });
  it('sin nada en el teléfono, manda el servidor; con sólo parecidos en el teléfono y exactos en el servidor, también', () => {
    expect(ids(fusionarVistas(v([]), v(['c'])))).toEqual(['c']);
    expect(ids(fusionarVistas(v(['a'], { aproximado: true }), v(['c'])))).toEqual(['c']);
  });
  it('no pasa del límite de 20', () => {
    const veinte = Array.from({ length: 20 }, (_, i) => `t${i}`);
    expect(fusionarVistas(v(veinte), v(['s1', 's2'])).renglones.length).toBe(20);
  });
});
