import { TestBed } from '@angular/core/testing';
import { costoEstimado, KeplerCostoComponent } from './kepler-costo.component';
import { DeliveryGuide, Driver } from '../logistica.service';

/**
 * `[EMB.MAS-AYUDANTES]` La hoja final del embarque con más de dos ayudantes: cada ayudante del 3 en adelante
 * sale en su renglón de «Tripulación y pago», igual que el 1 y el 2, y su comisión entra al costo del viaje.
 *
 * Montos inventados; los esperados se calcularon aparte con la regla (cada ayudante cobra la tarifa de ayudante):
 * chofer $103.20 + cuatro ayudantes × $63.84 = $358.56; con el gasto de Kepler de $2,661.22, $3,019.78.
 */

const guia = (over: Partial<DeliveryGuide> = {}): DeliveryGuide => ({
  id: 'g1', number: 'GUIA-2026-00001', shipment_id: 's1', type: 'entrega', status: 'pendiente',
  driver_id: 'd1', driver_commission: 103.2, helper1_id: 'd2', helper1_commission: 63.84,
  helper2_id: 'd3', helper2_commission: 63.84,
  extra_helpers: [{ driver_id: 'd4', commission: 63.84 }, { driver_id: 'd5', commission: 63.84 }],
  overnight: false, per_diem_total: 0, departure_time: '08:00:00', arrival_time: '17:00:00',
  ...over,
} as DeliveryGuide);

const PERSONAS = [
  { id: 'd1', full_name: 'CHOFER PRUEBA' }, { id: 'd2', full_name: 'Persona Dos' }, { id: 'd3', full_name: 'Persona Tres' },
  { id: 'd4', full_name: 'Persona Cuatro' }, { id: 'd5', full_name: 'Persona Cinco' },
] as Driver[];

function pintar(g: DeliveryGuide | null, gastos: number | null = 2661.22) {
  TestBed.configureTestingModule({ imports: [KeplerCostoComponent] });
  const f = TestBed.createComponent(KeplerCostoComponent);
  f.componentRef.setInput('guia', g);
  f.componentRef.setInput('personas', PERSONAS);
  f.componentRef.setInput('valor', 159596.2);
  f.componentRef.setInput('gastosKepler', gastos);
  f.detectChanges();
  const el = f.nativeElement as HTMLElement;
  const renglones = [...el.querySelectorAll('.kc-table tbody tr')]
    .map((tr) => [...tr.querySelectorAll('th, td')].map((c) => c.textContent!.replace(/\s+/g, ' ').trim()));
  return { el, renglones, texto: el.textContent!.replace(/\s+/g, ' ') };
}

describe('[EMB.MAS-AYUDANTES] costoEstimado con ayudantes extra', () => {
  it('suma la comisión de cada ayudante extra al costo del viaje', () => {
    const c = costoEstimado(guia(), 2661.22, 159596.2);
    expect(c.comisiones).toBe(358.56);
    expect(c.total).toBe(3019.78);
    expect(c.incompleto).toBe(false);
  });

  it('lee `extra_helpers` aunque llegue como texto y con montos en texto (así puede venir un jsonb)', () => {
    const c = costoEstimado(guia({ extra_helpers: '[{"driver_id":"d4","commission":"63.84"},{"driver_id":"d5","commission":63.84}]' as never }), 0, 1000);
    expect(c.comisiones).toBe(358.56);
  });

  it('NEGATIVA: la guía incompleta no suma a los extras como $0: comisiones sin calcular', () => {
    const c = costoEstimado(guia({ departure_time: null, arrival_time: null }), 2661.22, 159596.2);
    expect(c.comisiones).toBeNull();
    expect(c.total).toBe(2661.22);
  });

  it('CONTROL: sin extras, el costo es el de siempre (chofer + ayudantes 1 y 2)', () => {
    const c = costoEstimado(guia({ extra_helpers: undefined, helper2_id: null, helper2_commission: 0 }), 2661.22, 159596.2);
    expect(c.comisiones).toBe(167.04);
    expect(c.total).toBe(2828.26);
  });
});

describe('[EMB.MAS-AYUDANTES] KeplerCostoComponent — Tripulación y pago', () => {
  it('cada ayudante extra va en su renglón, «Ayudante 3», «Ayudante 4», con su nombre y su comisión', () => {
    const { renglones, texto } = pintar(guia());
    expect(renglones).toEqual([
      ['Chofer · CHOFER PRUEBA', '$103.20'],
      ['Ayudante 1 · Persona Dos', '$63.84'],
      ['Ayudante 2 · Persona Tres', '$63.84'],
      ['Ayudante 3 · Persona Cuatro', '$63.84'],
      ['Ayudante 4 · Persona Cinco', '$63.84'],
      ['Viáticos', '$0.00'],
    ]);
    expect(texto).toContain('$3,019.78');
  });

  it('un ayudante extra que ya no está en el padrón se dice, no se deja en blanco', () => {
    const { renglones } = pintar(guia({ extra_helpers: [{ driver_id: 'd9', commission: 63.84 }] }));
    expect(renglones).toContainEqual(['Ayudante 3 · Persona sin nombre en el padrón', '$63.84']);
  });

  it('CONTROL: sin extras no aparece ningún «Ayudante 3»', () => {
    const { renglones, texto } = pintar(guia({ extra_helpers: [] }));
    expect(renglones.map((r) => r[0])).toEqual(['Chofer · CHOFER PRUEBA', 'Ayudante 1 · Persona Dos', 'Ayudante 2 · Persona Tres', 'Viáticos']);
    expect(texto).not.toContain('Ayudante 3');
  });
});
