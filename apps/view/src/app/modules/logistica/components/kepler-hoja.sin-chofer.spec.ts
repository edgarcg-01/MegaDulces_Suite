import { TestBed } from '@angular/core/testing';
import { KeplerHojaComponent } from './kepler-hoja.component';
import { hojaGuia0001419, hojaSinChofer } from '../../../../testing/nuevo-embarque.fixture';
import { NuevoEmbarqueHoja } from '../logistica.service';

/**
 * [EMB.SIN-TRIPULACION] El embarque que nace de «Nuevo embarque» no tiene chofer hasta que Logística
 * lo pone en la guía. La hoja de Kepler que encabeza el embarque ya creado no presenta al chofer que
 * escribió Kepler: la tripulación del embarque es la de su guía (pestaña Guías), y ahí dice «—»
 * mientras nadie la ponga.
 */

function montar(hoja: NuevoEmbarqueHoja): HTMLElement {
  TestBed.configureTestingModule({ imports: [KeplerHojaComponent] });
  const f = TestBed.createComponent(KeplerHojaComponent);
  f.componentRef.setInput('hoja', hoja);
  f.detectChanges();
  return f.nativeElement as HTMLElement;
}

/** Cada campo de la hoja como lo lee el coordinador: etiqueta y valor. */
const campos = (el: HTMLElement) => [...el.querySelectorAll('.kh-f')].map((x) => ({
  etiqueta: x.querySelector('dt')!.textContent!.trim(),
  valor: x.querySelector('dd')!.textContent!.trim(),
}));

describe('[EMB.SIN-TRIPULACION] hoja de Kepler del embarque ya creado', () => {
  it('NEGATIVA: con chofer en Kepler (y en el padrón), la hoja no lo presenta como chofer del embarque', () => {
    const h = hojaGuia0001419();
    // La guía de prueba sí trae chofer de Kepler casado con el padrón: si no, la prueba no prueba nada.
    expect(h.chofer.falta).toBe(false);
    expect(h.chofer.driver_id).toBeTruthy();
    expect(h.chofer.nombre).toBeTruthy();

    const el = montar(h);
    const xs = campos(el);
    expect(xs.map((x) => x.etiqueta)).not.toContain('Chofer');
    // Ni con otra etiqueta ni en otra parte de la hoja. Se busca por el nombre: la clave del chofer
    // (00017) es también la de la unidad, que sí se muestra.
    expect(el.textContent).not.toContain(h.chofer.nombre!);
    expect(xs.some((x) => x.valor.includes(`${h.chofer.kepler_code} · ${h.chofer.nombre}`))).toBe(false);
  });

  it('CONTROL: lo demás que escribió Kepler sigue en la hoja, venga o no el chofer en Kepler', () => {
    for (const h of [hojaGuia0001419(), hojaSinChofer()]) {
      TestBed.resetTestingModule();
      const xs = Object.fromEntries(campos(montar(h)).map((x) => [x.etiqueta, x.valor]));
      expect(xs).toMatchObject({
        Fecha: '2026-10-03', Unidad: '00017 · FORD 450 GASOLINA SUPER DUTY', Placas: 'NC-1134-D',
        Paradas: '13', Cajas: '190', 'Valor de la mercancía': '$159,596.20',
      });
    }
  });
});
