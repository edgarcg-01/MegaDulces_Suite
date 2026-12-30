import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ActivatedRoute, convertToParamMap, provideRouter, Router } from '@angular/router';
import { LogisticaNuevoEmbarqueFormComponent, SE_CAPTURA_EN_GUIAS } from './logistica-nuevo-embarque-form.component';
import { hojaGuia0001419 } from '../../../../testing/nuevo-embarque.fixture';
import { NuevoEmbarqueHoja } from '../logistica.service';

/**
 * [EMB.SIN-TRIPULACION] La hoja de «Nuevo embarque» no presenta al chofer que escribió Kepler como el
 * del embarque: el embarque nace sin tripulación y la pone Logística en Guías. Aunque Kepler traiga
 * chofer (y esté en el padrón), «Chofer» dice lo mismo que «Ayudantes»: «Se captura en Guías».
 */

function montar(hoja: NuevoEmbarqueHoja) {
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
  http.expectOne((r) => r.url.endsWith('/erp-shipments/trips/06/0001419/nuevo-embarque')).flush(hoja);
  f.detectChanges();
  return { http, el: f.nativeElement as HTMLElement, comp: f.componentInstance };
}

/** El `dd` del campo bloqueado con esa etiqueta. */
const campo = (el: HTMLElement, etiqueta: string) =>
  [...el.querySelectorAll('dl.hj-f')].find((x) => x.querySelector('dt')?.textContent?.trim() === etiqueta)?.querySelector('dd');

describe('[EMB.SIN-TRIPULACION] hoja de Nuevo embarque', () => {
  it('NEGATIVA: con chofer en Kepler, la hoja no muestra su nombre ni su clave como chofer del embarque', () => {
    const h = hojaGuia0001419();
    // La guía de prueba sí trae chofer de Kepler, casado con el padrón: si no, la prueba no prueba nada.
    expect(h.chofer.falta).toBe(false);
    expect(h.chofer.driver_id).toBeTruthy();
    expect(h.chofer.nombre).toBeTruthy();

    const { el } = montar(h);
    const chofer = campo(el, 'Chofer')!;
    expect(chofer.textContent!.trim()).toBe(SE_CAPTURA_EN_GUIAS);
    expect(chofer.classList.contains('hj-guias')).toBe(true);
    expect(chofer.textContent).not.toContain(h.chofer.kepler_code!);
    // Ni ahí ni en ninguna otra parte de la hoja.
    expect(el.textContent).not.toContain(h.chofer.nombre!);
  });

  it('CONTROL: los ayudantes ya decían «Se captura en Guías», y crear el embarque no manda tripulación', () => {
    const { el, comp, http } = montar(hojaGuia0001419());
    expect(campo(el, 'Ayudantes')!.textContent!.trim()).toBe(SE_CAPTURA_EN_GUIAS);
    comp.c.delivery_type = 'route';
    comp.tocar();
    comp.crear();
    const req = http.expectOne((r) => r.method === 'POST' && r.url.endsWith('/logistics/shipments/from-kepler/06/0001419'));
    for (const k of ['driver_id', 'helper1_id', 'helper2_id']) expect(req.request.body).not.toHaveProperty(k);
    req.flush({ shipment: { id: 'nuevo-id' }, guide: {}, destinatarios: 13 });
  });
});
