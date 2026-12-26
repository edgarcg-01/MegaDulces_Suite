import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ActivatedRoute, convertToParamMap, provideRouter } from '@angular/router';
import { ComercialInventoryRecuentoComponent } from './comercial-inventory-recuento.component';
import { avisoSinEquivalencia } from './recuento-13.logic';
import type { FolioDondeRecuento, Siguiente13, TareaCiega13 } from '../components/trece-mas-trece.api';

/**
 * ⭐ `[ICR.RD13]` En el reconteo de diferencias siempre se ofrecen todas las unidades (Edgar, 2026-12-21: «siempre debemos
 * ofrecer todas las unidades de medida»). El caso que lo pidió: piden contar cajas y en el anaquel hay piezas sueltas.
 * Una unidad sin equivalencia conocida se puede elegir, la pantalla dice ANTES de mandar que el producto pasa a
 * Prevención, y la unidad viaja tal cual para que el servidor la guarde sin convertir.
 *
 * ⚠️ Sin `import` de `vitest`: el runner inyecta los globales.
 */
const F1 = '44444444-4444-4444-4444-444444444444';
const folio: FolioDondeRecuento = { id: F1, folio: 'INV-2', status: 'counting', sucursal: 'Padre Hidalgo', es_prueba: true, papeles: ['recounter'] };
const tarea = (unidad: string, unidades: { unidad: string; factor: number | null }[]): TareaCiega13 => ({
  tarea_id: 't1', tipo: 'diferencia', pide: 'cantidad',
  producto: { item_id: 'i1', product_id: 'p1', sku: '10234', nombre: 'Paleta de caramelo sabor fresa', unidad, unidades },
  anaquel: { id: 'a1', codigo: 'TE04' }, nivel: { id: 'n1', codigo: 'TE043' }, donde_se_anoto: [], niveles: [], tomada_desde: null,
});
const sig = (t: TareaCiega13): Siguiente13 => ({ estado: 'asignada', tarea: t, motivo: null, rechazos: {} });
/** Lo que manda el servidor de [ICR.RD13] para un producto en cajas sin escalera: la nativa y las de siempre, sin factor. */
const CAJA_SIN_ESCALERA = [{ unidad: 'CJA', factor: 1 }, { unidad: 'PZA', factor: null }, { unidad: 'PAQ', factor: null }];

describe('[ICR.RD13] Recontar una diferencia en cualquier unidad', () => {
  let http: HttpTestingController;
  const montar = async (t: TareaCiega13) => {
    await TestBed.configureTestingModule({
      imports: [ComercialInventoryRecuentoComponent],
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter([]),
        { provide: ActivatedRoute, useValue: { snapshot: { paramMap: convertToParamMap({}), queryParamMap: convertToParamMap({}) } } },
      ],
    }).compileComponents();
    http = TestBed.inject(HttpTestingController);
    const f = TestBed.createComponent(ComercialInventoryRecuentoComponent);
    f.detectChanges();
    http.expectOne((r) => r.url.endsWith('/trece/mios')).flush([folio]);
    f.detectChanges();
    http.expectOne((r) => r.url.endsWith(`/counts/${F1}/trece/recuento/siguiente`)).flush(sig(t));
    f.detectChanges();
    return f;
  };
  const texto = (f: { nativeElement: HTMLElement }): string => (f.nativeElement.textContent ?? '').replace(/\s+/g, ' ');
  const unidades = (f: { nativeElement: HTMLElement }) => [...f.nativeElement.querySelectorAll('button.cc-unidad')] as HTMLButtonElement[];
  const unidad = (f: { nativeElement: HTMLElement }, inicio: string) => unidades(f).find((b) => (b.textContent ?? '').trim().startsWith(inicio));
  const boton = (f: { nativeElement: HTMLElement }, etiqueta: string) =>
    [...f.nativeElement.querySelectorAll('button')].find((b) => (b.textContent ?? '').trim() === etiqueta) as HTMLButtonElement | undefined;
  const teclear = async (f: { nativeElement: HTMLElement; detectChanges: () => void; whenStable: () => Promise<unknown> }, valor: string) => {
    await f.whenStable();
    const inp = f.nativeElement.querySelector('input.rc-num') as HTMLInputElement;
    inp.value = valor;
    inp.dispatchEvent(new Event('input'));
    f.detectChanges();
  };
  const enviado = () => http.expectOne((r) => r.url.endsWith(`/counts/${F1}/trece/recuento/t1/hacer`)).request.body;

  afterEach(() => {
    http?.verify({ ignoreCancelled: true });
    TestBed.resetTestingModule();
  });

  it('piden cajas y hay piezas sueltas: se ofrecen caja, pieza y paquete, y pieza dice que pasa a Prevención', async () => {
    const f = await montar(tarea('CJA', CAJA_SIN_ESCALERA));
    expect(unidades(f).length).toBe(3);
    expect(texto(f)).toContain('¿Cuántas cajas hay?');
    expect(texto(f)).not.toContain('Prevención');

    unidad(f, 'Pieza')!.click();
    f.detectChanges();
    expect(texto(f)).toContain('¿Cuántas piezas hay?');
    expect(texto(f)).toContain('No sabemos cuántas piezas trae una caja de este producto. Cuéntalo así: este producto lo revisa Prevención.');
    await teclear(f, '5');
    expect(texto(f)).not.toMatch(/= \d/);
    boton(f, 'Listo')!.click();
    expect(enviado()).toEqual({ cantidad: 5, unidad: 'PZA' });
  });

  it('paquete se dice en masculino, y volver a caja quita el aviso y la unidad del envío', async () => {
    const f = await montar(tarea('CJA', CAJA_SIN_ESCALERA));
    unidad(f, 'Paquete')!.click();
    f.detectChanges();
    expect(texto(f)).toContain('No sabemos cuántos paquetes trae una caja de este producto.');
    unidad(f, 'Caja')!.click();
    f.detectChanges();
    expect(texto(f)).not.toContain('Prevención');
    await teclear(f, '2');
    boton(f, 'Listo')!.click();
    expect(enviado()).toEqual({ cantidad: 2 });
  });
});

describe('[ICR.RD13] el aviso de la unidad sin equivalencia', () => {
  const U = [{ unidad: 'PZA', factor: 1 }, { unidad: 'CJA', factor: 24 }, { unidad: 'PAQ', factor: null }];
  it('con equivalencia conocida, o sin unidad elegida, no dice nada', () => {
    expect(avisoSinEquivalencia(U, 'CJA', 'PZA')).toBeNull();
    expect(avisoSinEquivalencia(U, 'PZA', 'PZA')).toBeNull();
    expect(avisoSinEquivalencia(U, null, 'PZA')).toBeNull();
  });
  it('nombra la chica y la grande, con su género, sin importar cuál es la del producto', () => {
    expect(avisoSinEquivalencia(U, 'PAQ', 'PZA')).toContain('No sabemos cuántas piezas trae un paquete de este producto.');
    expect(avisoSinEquivalencia([{ unidad: 'PAQ', factor: 1 }, { unidad: 'CJA', factor: null }], 'CJA', 'PAQ')).toContain('No sabemos cuántos paquetes trae una caja');
  });
  it('una unidad que no se sabe ordenar no se adivina', () => {
    expect(avisoSinEquivalencia([{ unidad: 'PZA', factor: 1 }, { unidad: 'DIS', factor: null }], 'DIS', 'PZA')).toContain('No sabemos cuánto equivale un exhibidor en piezas de este producto.');
  });
});
