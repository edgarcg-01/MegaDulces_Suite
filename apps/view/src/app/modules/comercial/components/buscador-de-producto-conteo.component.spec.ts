import { TestBed } from '@angular/core/testing';
import { signal } from '@angular/core';
import { HttpErrorResponse } from '@angular/common/http';
import { of, throwError } from 'rxjs';

import { ComercialService, type BuscadorDelFolioRespuesta, type BuscadorProducto } from '../comercial.service';
import { InventoryOfflineService } from '../../../core/services/inventory-offline.service';
import { OfflineDatabaseService } from '../../../core/services/offline-database.service';
import {
  BuscadorDeProductoConteoComponent,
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
  const db = {
    inventoryCatalog: { where: () => ({ equals: () => ({ toArray: () => Promise.resolve(CATALOGO_LOCAL) }) }) },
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
    expect(t.html()).toContain('Pieza · Caja de 40 piezas · Mara');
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
    expect(t.elegidos[0].presentacion).toBe('Pieza · Caja de 40 piezas');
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
      api: (_f, q) => of(respuesta([], { q, sugerencia: q === 'escobom' ? 'escobon' : null })),
      inputs: { textoInicial: 'escobom' },
    });
    expect(t.html()).toContain('No encontré «escobom» en este inventario.');
    const sug = Array.from((t.fix.nativeElement as HTMLElement).querySelectorAll('button')).find((b) => b.textContent?.trim() === 'escobon');
    expect(sug).toBeTruthy();
    sug!.click();
    await espera();
    expect(t.llamadas.map((l) => l.q)).toEqual(['escobom', 'escobon']);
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

  it('5 · «¿Quisiste decir escobon?» sin espacio antes del signo', async () => {
    const t = await montar({ api: (_f, q) => of(respuesta([], { q, sugerencia: 'escobon' })), inputs: { textoInicial: 'escobom' } });
    const p = (t.fix.nativeElement as HTMLElement).querySelector('.bp-sugerencia')!;
    expect(p.textContent?.replace(/\s+/g, ' ').trim()).toBe('¿Quisiste decir escobon?');
  });
});

describe('[ICR.Z1.18] presentacionLegible', () => {
  it('la nativa sola y cada empaque con lo que trae; sin equivalencia, sin número', () => {
    expect(presentacionLegible([{ unidad: 'PZA', factor: 1, es_nativa: true }, { unidad: 'CJA', factor: 24, es_nativa: false }])).toBe('Pieza · Caja de 24 piezas');
    expect(presentacionLegible([{ unidad: 'PZA', factor: 1, es_nativa: true }, { unidad: 'PAQ', factor: null, es_nativa: false }])).toBe('Pieza · Paquete');
    expect(presentacionLegible([])).toBeNull();
  });
});
