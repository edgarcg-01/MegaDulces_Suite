import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ActivatedRoute, convertToParamMap, provideRouter } from '@angular/router';
import { ComercialInventoryRecuentoComponent } from './comercial-inventory-recuento.component';
import type { FolioDondeRecuento, Siguiente13, TareaCiega13 } from '../components/trece-mas-trece.api';

/**
 * ⭐ `[ICR.R2a]` «Recontar» en otra unidad (D17): la tarea trae las unidades con su factor, la persona elige «Caja de 24»,
 * ve «= 48 pza» y la unidad viaja al servidor. En la nativa el cuerpo no cambia (`{ cantidad }`), y con un servidor
 * anterior (sin la lista) no aparecen botones.
 *
 * ⚠️ Sin `import` de `vitest`: el runner inyecta los globales.
 */
const F1 = '33333333-3333-3333-3333-333333333333';
const folio: FolioDondeRecuento = { id: F1, folio: 'INV-1', status: 'counting', sucursal: 'La Piedad Abastos', es_prueba: false, papeles: ['recounter'] };
const tarea = (unidades?: { unidad: string; factor: number }[]): TareaCiega13 => ({
  tarea_id: 't1', tipo: 'dirigido', pide: 'cantidad',
  producto: { item_id: 'i1', product_id: 'p1', sku: '7501', nombre: 'Chocolate Turín 20 g', unidad: 'PZA', ...(unidades ? { unidades } : {}) },
  anaquel: null, nivel: null, donde_se_anoto: [{ id: 'b1', codigo: 'BR01' }], niveles: [], tomada_desde: null,
});
const sig = (t: TareaCiega13): Siguiente13 => ({ estado: 'asignada', tarea: t, motivo: null, rechazos: {} });
const CON_CAJA = [{ unidad: 'PZA', factor: 1 }, { unidad: 'CJA', factor: 24 }];

describe('[ICR.R2a] Recontar en otra unidad', () => {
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

  it('con caja: elige «Caja de 24», ve «2 cajas × 24 = 48 piezas», la pregunta cambia y la unidad viaja', async () => {
    const f = await montar(tarea(CON_CAJA));
    const caja = f.nativeElement.querySelector('button.cc-unidad[aria-label="Caja de 24 piezas"]') as HTMLButtonElement;
    expect(caja).not.toBeNull();
    caja.click();
    f.detectChanges();
    expect(caja.getAttribute('aria-pressed')).toBe('true');
    expect(texto(f)).toContain('¿Cuántas cajas hay?');
    await teclear(f, '2');
    // [ICR.R2b] D22: la cuenta en la forma del contrato, la misma que Contar.
    expect(texto(f)).toContain('2 cajas × 24 = 48 piezas');
    boton(f, 'Listo')!.click();
    expect(enviado()).toEqual({ cantidad: 2, unidad: 'CJA' });
  });

  it('⛔ [auditoría R2a] un número que no se guardaría (2.5 cajas) no muestra equivalente', async () => {
    const f = await montar(tarea(CON_CAJA));
    (f.nativeElement.querySelector('button.cc-unidad[aria-label="Caja de 24 piezas"]') as HTMLButtonElement).click();
    f.detectChanges();
    expect(texto(f)).toContain('1 caja = 24 piezas');
    await teclear(f, '2.5');
    expect(texto(f)).not.toContain('= 60');
    expect(texto(f)).toContain('Escribe un número entero');
  });

  it('en la nativa el cuerpo no cambia: sin «unidad»', async () => {
    const f = await montar(tarea(CON_CAJA));
    await teclear(f, '12');
    expect(texto(f)).not.toContain('= ');
    boton(f, 'Listo')!.click();
    expect(enviado()).toEqual({ cantidad: 12 });
  });

  it('volver a «Pza» quita la unidad del envío', async () => {
    const f = await montar(tarea(CON_CAJA));
    (f.nativeElement.querySelector('button.cc-unidad[aria-label="Caja de 24 piezas"]') as HTMLButtonElement).click();
    (f.nativeElement.querySelector('button.cc-unidad[aria-label="Pieza"]') as HTMLButtonElement).click();
    f.detectChanges();
    await teclear(f, '5');
    boton(f, 'Listo')!.click();
    expect(enviado()).toEqual({ cantidad: 5 });
  });

  it('un servidor anterior (sin la lista) o un producto con una sola unidad: sin botones', async () => {
    const f = await montar(tarea());
    expect(f.nativeElement.querySelector('button.cc-unidad')).toBeNull();
    await teclear(f, '3');
    boton(f, 'Listo')!.click();
    expect(enviado()).toEqual({ cantidad: 3 });
  });
});
