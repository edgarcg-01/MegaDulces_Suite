import { readFileSync } from 'fs';
import { join } from 'path';
import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ActivatedRoute, convertToParamMap, provideRouter } from '@angular/router';
import { CountFocusService } from '../../../core/services/count-focus.service';
import { ComercialInventoryRecuentoComponent } from './comercial-inventory-recuento.component';

/**
 * `[ICR.FL.E3]` **Recontar con el teclado del teléfono abierto.** Medido el 2026-12-26 en una PDA (Android 13, Chrome):
 * de 706 px quedaban 343, el marco de la app se llevaba casi la mitad y «Listo» caía sobre las unidades.
 *
 * ⚠️ Sin `import` de `vitest`: el runner inyecta los globales.
 */
const F1 = '33333333-3333-3333-3333-333333333333';

describe('[ICR.FL.E3] Recontar con el teclado abierto', () => {
  const alto = window.innerHeight;
  const montar = async () => {
    await TestBed.configureTestingModule({
      imports: [ComercialInventoryRecuentoComponent],
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter([]),
        { provide: ActivatedRoute, useValue: { snapshot: { paramMap: convertToParamMap({}), queryParamMap: convertToParamMap({}) } } },
      ],
    }).compileComponents();
    const http = TestBed.inject(HttpTestingController);
    const f = TestBed.createComponent(ComercialInventoryRecuentoComponent);
    document.body.appendChild(f.nativeElement);
    f.detectChanges();
    http.expectOne((r) => r.url.endsWith('/trece/mios')).flush([{ id: F1, folio: 'INV-1', status: 'counting', sucursal: 'Padre Hidalgo', es_prueba: false, papeles: ['recounter'] }]);
    f.detectChanges();
    http.expectOne((r) => r.url.endsWith('/trece/recuento/siguiente')).flush({
      estado: 'asignada', motivo: null, rechazos: {},
      tarea: {
        tarea_id: 't1', tipo: 'dirigido', pide: 'cantidad', anaquel: null, nivel: null, donde_se_anoto: [], niveles: [], tomada_desde: null,
        producto: { item_id: 'i1', product_id: 'p1', sku: '7501', nombre: 'Paleta', unidad: 'PZA', unidades: [{ unidad: 'PZA', factor: 1 }, { unidad: 'CJA', factor: 24 }] },
      },
    });
    f.detectChanges();
    await f.whenStable();
    return f;
  };
  const conAlto = (px: number) => Object.defineProperty(window, 'innerHeight', { value: px, configurable: true, writable: true });
  const espera = () => new Promise((r) => setTimeout(r, 5));

  afterEach(() => {
    conAlto(alto);
    TestBed.resetTestingModule();
  });

  it('⛔ sin marco mientras está abierta, y el marco vuelve al salir', async () => {
    const f = await montar();
    const foco = TestBed.inject(CountFocusService);
    expect(foco.sinMarco()).toBe(true);
    f.destroy();
    expect(foco.sinMarco()).toBe(false);
  });

  it('al subir el teclado, «Listo» queda a la vista con la cantidad; CONTROL: con la pantalla entera no mueve nada', async () => {
    const f = await montar();
    const el = f.nativeElement as HTMLElement;
    const campo = el.querySelector('input.rc-num') as HTMLInputElement;
    const barra = el.querySelector('.rc-barra') as HTMLElement;
    const orden: string[] = [];
    barra.scrollIntoView = () => void orden.push('barra');
    campo.scrollIntoView = () => void orden.push('campo');
    campo.focus();
    await espera();

    conAlto(706);
    orden.length = 0;
    window.dispatchEvent(new Event('resize'));
    await espera();
    expect(orden).toEqual([]);

    conAlto(407);
    window.dispatchEvent(new Event('resize'));
    await espera();
    expect(orden).toEqual(['barra', 'campo']); // el campo al final: si no caben los dos, gana
  });

  it('la barra deja de flotar con poca altura, y la cantidad no abre la franja de llaves de Chrome', () => {
    const pantalla = readFileSync(join(__dirname, 'comercial-inventory-recuento.component.ts'), 'utf8');
    expect(pantalla).toMatch(/@media \(max-height: 30rem\) \{ \.rc-barra \{ position: static;/);
    const pieza = readFileSync(join(__dirname, '../components/cantidad-contada.component.ts'), 'utf8');
    expect(pieza).toContain('<input #campo type="search" role="textbox"');
  });
});
