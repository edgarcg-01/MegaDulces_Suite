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
});

describe('[ICR.Z1.18] presentacionLegible', () => {
  it('la nativa sola y cada empaque con lo que trae; sin equivalencia, sin número', () => {
    expect(presentacionLegible([{ unidad: 'PZA', factor: 1, es_nativa: true }, { unidad: 'CJA', factor: 24, es_nativa: false }])).toBe('Pieza · Caja de 24 piezas');
    expect(presentacionLegible([{ unidad: 'PZA', factor: 1, es_nativa: true }, { unidad: 'PAQ', factor: null, es_nativa: false }])).toBe('Pieza · Paquete');
    expect(presentacionLegible([])).toBeNull();
  });
});
