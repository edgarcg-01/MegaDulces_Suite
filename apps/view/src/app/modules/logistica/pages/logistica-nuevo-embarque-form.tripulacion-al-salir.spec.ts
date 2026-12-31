import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ActivatedRoute, convertToParamMap, provideRouter, Router } from '@angular/router';
import { LogisticaNuevoEmbarqueFormComponent } from './logistica-nuevo-embarque-form.component';
import { hojaGuia0001419 } from '../../../../testing/nuevo-embarque.fixture';

/**
 * [EMB.SIN-TRIPULACION] La hoja de «Nuevo embarque» dice dónde se guarda la tripulación AL SALIR: en
 * Embarques › Cerrar viajes, sin horario. En Guías, «Completar» pide salida y llegada y con eso cierra la guía,
 * así que mandar ahí al salir obligaba a inventar un horario. El texto se compara literal (lo lee la persona).
 */
function montar() {
  TestBed.configureTestingModule({
    imports: [LogisticaNuevoEmbarqueFormComponent],
    providers: [
      provideHttpClient(), provideHttpClientTesting(), provideRouter([]),
      { provide: ActivatedRoute, useValue: { snapshot: { paramMap: convertToParamMap({ sucursal: '06', guia: '0001419' }) } } },
    ],
  });
  vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
  const f = TestBed.createComponent(LogisticaNuevoEmbarqueFormComponent);
  const http = TestBed.inject(HttpTestingController);
  f.detectChanges();
  http.expectOne((r) => r.url.endsWith('/erp-shipments/trips/06/0001419/nuevo-embarque')).flush(hojaGuia0001419());
  f.detectChanges();
  return { el: f.nativeElement as HTMLElement };
}
const campo = (el: HTMLElement, etiqueta: string) =>
  [...el.querySelectorAll('dl.hj-f')].find((x) => x.querySelector('dt')?.textContent?.trim() === etiqueta)?.querySelector('dd');

describe('[EMB.SIN-TRIPULACION] Nuevo embarque dice dónde se guarda la tripulación al salir', () => {
  it('la sección «Unidad y tripulación» manda a Embarques › Cerrar viajes, aunque no haya horario', () => {
    const { el } = montar();
    const nota = el.querySelector('section[aria-labelledby="hj-s-uni"] .hj-nota');
    expect(nota).not.toBeNull();
    expect(nota!.getAttribute('role')).toBe('note');
    expect(nota!.textContent!.trim()).toBe('Al salir, guarda al chofer y a los ayudantes en Embarques › Cerrar viajes, aunque todavía no haya horario.');
    // Sin liga: el embarque todavía no existe y salir de la hoja perdería lo capturado.
    expect(nota!.querySelector('a')).toBeNull();
  });

  it('CONTROL: Chofer y Ayudantes siguen diciendo «Se captura en Guías»', () => {
    const { el } = montar();
    expect(campo(el, 'Chofer')!.textContent!.trim()).toBe('Se captura en Guías');
    expect(campo(el, 'Ayudantes')!.textContent!.trim()).toBe('Se captura en Guías');
  });
});
