import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ActivatedRoute, convertToParamMap, provideRouter } from '@angular/router';
import { UNIDADES_DE_MEDIDA, UNIDADES_QUE_SE_OFRECEN } from '@megadulces/contracts';
import { ComercialInventoryRecuentoComponent } from './comercial-inventory-recuento.component';
import { admiteDecimales } from './conteo-mixta';
import { nombreDeUnidad } from './conteo-niveles';
import { otrasUnidades, todasLasUnidades } from './conteo-otra-unidad';
import { leerCantidad } from './recuento-13.logic';
import type { FolioDondeRecuento, Siguiente13, TareaCiega13 } from '../components/trece-mas-trece.api';

/**
 * ⭐ `[ICR.UM.1]`/`[ICR.UM.2]` (Edgar, 2026-12-27) Los kilos llevan decimales también en Recontar, y todas las unidades están
 * disponibles en las dos pantallas. El caso: en 8 Esquinas unos cincuenta productos se venden por kilo y Recontar rechazaba 12.5.
 *
 * ⚠️ Sin `import` de `vitest`: el runner inyecta los globales.
 */
const F1 = '44444444-4444-4444-4444-444444444444';
const folio: FolioDondeRecuento = { id: F1, folio: 'INV-2', status: 'counting', sucursal: '8 Esquinas', es_prueba: true, papeles: ['recounter'] };
type U = { unidad: string; factor: number | null };
const tarea = (unidad: string, unidades: U[], otras?: U[]): TareaCiega13 => ({
  tarea_id: 't1', tipo: 'diferencia', pide: 'cantidad',
  producto: { item_id: 'i1', product_id: 'p1', sku: '10234', nombre: 'Gomita a granel', unidad, unidades, ...(otras ? { otras_unidades: otras } : {}) },
  anaquel: { id: 'a1', codigo: 'TE04' }, nivel: { id: 'n1', codigo: 'TE043' }, donde_se_anoto: [], niveles: [], tomada_desde: null,
});
const EN_KILOS = tarea('KG', [{ unidad: 'KG', factor: 1 }, { unidad: 'PZA', factor: null }, { unidad: 'PAQ', factor: null }, { unidad: 'CJA', factor: null }], [{ unidad: 'BTO', factor: 20 }, { unidad: 'CUB', factor: null }]);
const EN_PIEZAS = tarea('PZA', [{ unidad: 'PZA', factor: 1 }, { unidad: 'PAQ', factor: null }, { unidad: 'CJA', factor: 24 }], [{ unidad: 'KG', factor: null }, { unidad: 'BTO', factor: null }, { unidad: 'CUB', factor: null }]);

describe('[ICR.UM.1] Recontar en kilos y en cualquier unidad', () => {
  let http: HttpTestingController;
  type F = { nativeElement: HTMLElement; detectChanges: () => void; whenStable: () => Promise<unknown> };
  const montar = async (t: TareaCiega13) => {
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
    http.expectOne((r) => r.url.endsWith(`/counts/${F1}/trece/recuento/siguiente`)).flush({ estado: 'asignada', tarea: t, motivo: null, rechazos: {} } as Siguiente13);
    f.detectChanges();
    return f as F;
  };
  const texto = (f: F) => (f.nativeElement.textContent ?? '').replace(/\s+/g, ' ');
  const campo = (f: F) => f.nativeElement.querySelector('input.rc-num') as HTMLInputElement;
  const boton = (f: F, t: string) => [...f.nativeElement.querySelectorAll('button')].find((b) => (b.textContent ?? '').trim() === t) as HTMLButtonElement | undefined;
  const tocar = (f: F, t: string) => { boton(f, t)!.click(); f.detectChanges(); };
  const teclear = async (f: F, valor: string) => {
    await f.whenStable();
    campo(f).value = valor;
    campo(f).dispatchEvent(new Event('input'));
    f.detectChanges();
  };
  const envios = () => http.match((r) => r.url.endsWith('/t1/hacer')).map((r) => r.request.body);

  afterEach(() => {
    http?.verify({ ignoreCancelled: true });
    TestBed.resetTestingModule();
  });

  it('un producto en kilos: 12.5 se manda, y el teléfono abre el teclado con punto', async () => {
    const f = await montar(EN_KILOS);
    expect(campo(f).getAttribute('inputmode')).toBe('decimal');
    await teclear(f, '12.5');
    expect(texto(f)).not.toContain('Escribe un número entero');
    tocar(f, 'Listo');
    expect(envios()).toEqual([{ cantidad: 12.5 }]);
  });

  it('⛔ con «12.5» escrito, cambiar a caja lo rechaza: la regla es de la unidad, no del producto', async () => {
    const f = await montar(EN_KILOS);
    await teclear(f, '12.5');
    tocar(f, 'Caja');
    expect(texto(f)).toContain('Escribe un número entero');
    tocar(f, 'Listo');
    expect(envios()).toEqual([]);
  });

  it('⛔ en kilos, cuatro decimales o una coma no se mandan, y se dice qué hacer', async () => {
    const f = await montar(EN_KILOS);
    await teclear(f, '1.2345');
    expect(texto(f)).toContain('hasta tres decimales');
    await teclear(f, '2,500');
    expect(texto(f)).toContain('Usa punto para los decimales.');
    tocar(f, 'Listo');
    expect(envios()).toEqual([]);
  });

  it('un producto en piezas: «Otra» ofrece kilo, bulto y cubeta; el kilo acepta decimales, avisa Prevención y viaja', async () => {
    const f = await montar(EN_PIEZAS);
    expect(boton(f, 'Kilo')).toBeUndefined();
    tocar(f, 'Otra');
    for (const u of ['Kilo', 'Bulto', 'Cubeta']) expect(boton(f, u), u).toBeDefined();
    tocar(f, 'Kilo');
    expect(boton(f, 'Bulto')).toBeUndefined(); // la lista se cerró
    expect(boton(f, 'Kilo')!.getAttribute('aria-pressed')).toBe('true');
    expect(texto(f)).toContain('¿Cuántos kilos hay?');
    expect(texto(f)).toContain('Prevención');
    await teclear(f, '2.5');
    tocar(f, 'Listo');
    expect(envios()).toEqual([{ cantidad: 2.5, unidad: 'KG' }]);
  });

  it('una de «Otra» con equivalencia conocida muestra su cuenta y no manda a Prevención', async () => {
    const f = await montar(EN_KILOS);
    tocar(f, 'Otra');
    tocar(f, 'Bulto');
    await teclear(f, '2');
    expect(texto(f)).toContain('2 bultos × 20 =');
    expect(texto(f)).toContain('40 kilos');
    expect(texto(f)).not.toContain('Prevención');
    tocar(f, 'Listo');
    expect(envios()).toEqual([{ cantidad: 2, unidad: 'BTO' }]);
  });

  it('volver a una unidad de siempre deja «Otra» como estaba', async () => {
    const f = await montar(EN_PIEZAS);
    tocar(f, 'Otra');
    tocar(f, 'Cubeta');
    tocar(f, 'Pieza');
    expect(boton(f, 'Cubeta')).toBeUndefined();
    tocar(f, 'Otra');
    expect(boton(f, 'Cubeta')).toBeDefined();
  });

  it('con «Otra» abierta, su lista queda pegada al botón: «No hay» se quita y vuelve al cerrarla', async () => {
    const f = await montar(EN_PIEZAS);
    const noHay = () => [...f.nativeElement.querySelectorAll('button')].some((b) => (b.textContent ?? '').trim() === 'No hay');
    expect(noHay()).toBe(true);
    tocar(f, 'Otra');
    expect(noHay()).toBe(false);
    tocar(f, 'Otra');
    expect(noHay()).toBe(true);
  });

  it('CONTROL: un servidor anterior no manda las demás: no hay «Otra», y todo sigue igual', async () => {
    const f = await montar(tarea('PZA', [{ unidad: 'PZA', factor: 1 }, { unidad: 'CJA', factor: 24 }]));
    expect(boton(f, 'Otra')).toBeUndefined();
    await teclear(f, '3');
    tocar(f, 'Listo');
    expect(envios()).toEqual([{ cantidad: 3 }]);
  });
});

describe('[ICR.UM.1] las pantallas leen la tabla del contrato', () => {
  it.each(UNIDADES_DE_MEDIDA.map((u) => [u.codigo, u] as const))('%s: decimales y nombre salen de la tabla', (codigo, u) => {
    expect(admiteDecimales(codigo)).toBe(u.tipo === 'decimal');
    expect(leerCantidad('2.5', u.decimales > 0).valor).toBe(u.tipo === 'decimal' ? 2.5 : null);
    expect([nombreDeUnidad(codigo, 1), nombreDeUnidad(codigo, 2)]).toEqual([u.singular, u.plural]);
  });
});

describe('[ICR.UM.2] «Otra» en Contar', () => {
  it('primero las de la sucursal, luego las que faltan; ⛔ nunca un servicio', () => {
    expect(todasLasUnidades(['PAQ', 'CJA', 'SER', 'PZA'])).toEqual(['PAQ', 'CJA', 'PZA', 'KG', 'BTO', 'CUB']);
  });
  it('una unidad propia de la sucursal que no está en la tabla se conserva', () => {
    expect(todasLasUnidades(['DSP'])[0]).toBe('DSP');
  });
  it('sin catálogo quedan las de la tabla, menos las del producto: entre sus botones y «Otra» están todas', () => {
    const delProducto = ['PZA', 'CJA'];
    expect([...delProducto, ...otrasUnidades(todasLasUnidades([]), delProducto)].sort()).toEqual([...UNIDADES_QUE_SE_OFRECEN].sort());
  });
});
