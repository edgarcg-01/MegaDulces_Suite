import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ActivatedRoute, convertToParamMap, provideRouter } from '@angular/router';
import { ComercialInventoryRecuentoComponent } from './comercial-inventory-recuento.component';
import type { FolioDondeRecuento, Siguiente13, TareaCiega13 } from '../components/trece-mas-trece.api';

/**
 * ⭐ `[ICR.R2d]` (D16) **Recontar: «No hay» con el botón.** Antes la pantalla pedía «0 si no hay ninguna» y un 0
 * tecleado no se distinguía de un dedo resbalado (14 recuentos en 0 en prod, 2026-12-11).
 *
 * ⚠️ Sin `import` de `vitest`: el runner inyecta los globales.
 */
const F1 = '33333333-3333-3333-3333-333333333333';
const folio: FolioDondeRecuento = { id: F1, folio: 'INV-1', status: 'counting', sucursal: 'La Piedad Abastos', es_prueba: false, papeles: ['recounter'] };
const tarea = (pide: 'cantidad' | 'encontrado' = 'cantidad'): TareaCiega13 => ({
  tarea_id: 't1', tipo: 'dirigido', pide,
  producto: { item_id: 'i1', product_id: 'p1', sku: '7501', nombre: 'Chocolate Turín 20 g', unidad: 'PZA', unidades: [{ unidad: 'PZA', factor: 1 }, { unidad: 'CJA', factor: 24 }] },
  anaquel: null, nivel: null, donde_se_anoto: [{ id: 'b1', codigo: 'BR01' }], niveles: [], tomada_desde: null,
});
const sig = (t: TareaCiega13): Siguiente13 => ({ estado: 'asignada', tarea: t, motivo: null, rechazos: {} });

describe('[ICR.R2d] Recontar: «No hay»', () => {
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
  const hacer = () => http.match((r) => r.url.endsWith(`/counts/${F1}/trece/recuento/t1/hacer`));

  afterEach(() => {
    http?.verify({ ignoreCancelled: true });
    TestBed.resetTestingModule();
  });

  for (const pide of ['cantidad', 'encontrado'] as const) {
    it(`pide «${pide}»: «No hay» manda sólo la marca, sin número ni unidad`, async () => {
      const f = await montar(tarea(pide));
      boton(f, 'No hay')!.click();
      f.detectChanges();
      // `[ICR.FL.RD1]` El primer toque pregunta; no manda nada.
      expect(hacer().length).toBe(0);
      expect(texto(f)).toContain('Vas a anotar que no hay');
      boton(f, 'Sí, no hay')!.click();
      const r = hacer();
      expect(r.length).toBe(1);
      expect(r[0].request.body).toEqual({ none_found: true });
    });
  }

  it('⛔ idempotencia visual: dos toques seguidos mandan uno', async () => {
    const f = await montar(tarea());
    boton(f, 'No hay')!.click();
    f.detectChanges();
    const si = boton(f, 'Sí, no hay')!;
    si.click();
    si.click();
    expect(hacer().length).toBe(1);
  });

  it('⭐ `[ICR.FL.RD1]` «Deshacer»: un «No hay» tocado por error no sale, y la tarea sigue ahí con su cantidad', async () => {
    const f = await montar(tarea());
    boton(f, 'No hay')!.click();
    f.detectChanges();
    expect(boton(f, 'Listo')).toBeUndefined();
    boton(f, 'Deshacer')!.click();
    f.detectChanges();
    expect(hacer().length).toBe(0);
    expect(texto(f)).not.toContain('Vas a anotar que no hay');
    await teclear(f, '12');
    boton(f, 'Listo')!.click();
    const r = hacer();
    expect(r.length).toBe(1);
    expect(r[0].request.body).toEqual({ cantidad: 12 });
  });

  it('⛔ teclear una cantidad después de «No hay» lo deshace: no quedan dos respuestas a la vez', async () => {
    const f = await montar(tarea());
    boton(f, 'No hay')!.click();
    f.detectChanges();
    await teclear(f, '3');
    expect(boton(f, 'Sí, no hay')).toBeUndefined();
    boton(f, 'Listo')!.click();
    expect(hacer()[0].request.body).toEqual({ cantidad: 3 });
  });

  it('⛔ un 0 tecleado no se manda: la pieza dice cómo se dice «no hay»', async () => {
    const f = await montar(tarea());
    await teclear(f, '0');
    boton(f, 'Listo')!.click();
    f.detectChanges();
    expect(hacer().length).toBe(0);
    expect(texto(f)).toContain('Si no hay, toca «No hay».');
  });

  it('⛔ vacío: ya no pide «0 si no hay ninguna»', async () => {
    const f = await montar(tarea());
    boton(f, 'Listo')!.click();
    f.detectChanges();
    expect(hacer().length).toBe(0);
    expect(texto(f)).not.toContain('0 si no hay');
    expect(texto(f)).toContain('o toca «No hay»');
  });

  it('CONTROL: un número sí se manda, sin la marca', async () => {
    const f = await montar(tarea());
    await teclear(f, '12');
    boton(f, 'Listo')!.click();
    const r = hacer();
    expect(r.length).toBe(1);
    expect(r[0].request.body).toEqual({ cantidad: 12 });
  });
});
