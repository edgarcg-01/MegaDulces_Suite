import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ActivatedRoute, convertToParamMap, provideRouter } from '@angular/router';
import { ComercialInventoryRecuentoComponent } from './comercial-inventory-recuento.component';
import { tareaRetirada } from './recuento-13.logic';
import type { FolioDondeRecuento, Siguiente13, TareaCiega13 } from '../components/trece-mas-trece.api';

/**
 * `[ICR.R4a]` Recontar, cuando el servidor dice que esa tarea ya estaba guardada (`TAREA_YA_HECHA`: la reenviaste con
 * otro número). La persona no se queda en la tarea con el error en rojo: se retira, se dice que lo guardado se queda
 * y a quién avisar, y llega la siguiente sin otro toque. El mismo defecto lo tuvo el Seguimiento (SEG.12).
 *
 * ⚠️ Sin `import` de `vitest`: el runner inyecta los globales.
 */
const F1 = '33333333-3333-3333-3333-333333333333';
const folio = (id: string, n: string): FolioDondeRecuento => ({ id, folio: n, status: 'counting', sucursal: 'La Piedad Abastos', es_prueba: false, papeles: ['recounter'] });
const tarea = (extra: Partial<TareaCiega13> = {}): TareaCiega13 => ({
  tarea_id: 't1', tipo: 'dirigido', pide: 'cantidad',
  producto: { item_id: 'i1', product_id: 'p1', sku: '7501', nombre: 'Chocolate Turín 20 g', unidad: 'PZA' },
  anaquel: null, nivel: null, donde_se_anoto: [{ id: 'b1', codigo: 'BR01' }], niveles: [], tomada_desde: null, ...extra,
});
const sig = (t: TareaCiega13 | null): Siguiente13 => ({ estado: t ? 'asignada' : 'sin_tareas', tarea: t, motivo: null, rechazos: {} });

describe('[ICR.R4a] Recontar ante «esa tarea ya estaba guardada»', () => {
  it('la pieza lo reconoce y dice a quién avisar; otro error no la retira', () => {
    expect(tareaRetirada({ status: 409, error: { code: 'TAREA_YA_HECHA', message: 'x' } })).toMatch(/ya estaba guardada.*supervisor.*Va la siguiente/);
    expect(tareaRetirada({ status: 400, error: { code: 'UNIDAD_SIN_EQUIVALENCIA', message: 'x' } })).toBeNull();
  });

  describe('montada', () => {
    let http: HttpTestingController;
    afterEach(() => {
      http?.verify({ ignoreCancelled: true });
      TestBed.resetTestingModule();
    });

    it('⭐ se retira sola, lo dice y llega la siguiente sin otro toque; no queda el rojo ni lo tecleado', async () => {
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
      const texto = (): string => (f.nativeElement.textContent ?? '').replace(/\s+/g, ' ');
      http.expectOne((r) => r.url.endsWith('/trece/mios')).flush([folio(F1, 'INV-1')]);
      http.expectOne((r) => r.url.endsWith(`/counts/${F1}/trece/recuento/siguiente`)).flush(sig(tarea()));
      f.detectChanges();
      await f.whenStable();
      const inp = f.nativeElement.querySelector('input.rc-num') as HTMLInputElement;
      inp.value = '7';
      inp.dispatchEvent(new Event('input'));
      f.detectChanges();
      ([...f.nativeElement.querySelectorAll('button')].find((b) => (b.textContent ?? '').trim() === 'Listo') as HTMLButtonElement).click();
      http.expectOne((r) => r.url.endsWith('/t1/hacer')).flush(
        { statusCode: 409, code: 'TAREA_YA_HECHA', message: 'Ese recuento ya lo hiciste; lo asentado no se cambia. Avisa a tu supervisor si te equivocaste.' },
        { status: 409, statusText: 'Conflict' },
      );
      // Pidió la siguiente SIN que nadie tocara nada.
      http.expectOne((r) => r.url.endsWith(`/counts/${F1}/trece/recuento/siguiente`)).flush(
        sig(tarea({ tarea_id: 't2', producto: { item_id: 'i2', product_id: 'p2', sku: '7502', nombre: 'Mazapán', unidad: 'CJA' } })),
      );
      f.detectChanges();
      expect(texto()).toContain('Esa tarea ya estaba guardada. Si te equivocaste, avisa a tu supervisor. Va la siguiente.');
      expect(texto()).toContain('Mazapán');
      expect(texto()).not.toContain('ya lo hiciste');
      await f.whenStable();
      expect((f.nativeElement.querySelector('input.rc-num') as HTMLInputElement).value).toBe('');
    });
  });
});
