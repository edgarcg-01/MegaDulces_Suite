import { guiaConMontos } from './logistics-guides.service';

/**
 * FCO.R.2 — el driver `pg` entrega `numeric` como texto. Medido en prod el 2026-12-04:
 * `delivery_guides.driver_commission` llega como `"0.00"` (typeof string), y la guía
 * GUIA-2026-00011 trae 180.00 · 120.00 · 0.00 de comisiones. La API las manda como número para
 * que sumarlas dé 300 y no «180.00120.000.00».
 */
describe('guiaConMontos — la API manda los montos de la guía como número', () => {
  const FILA = {
    id: 'g-11', number: 'GUIA-2026-00011', status: 'pendiente',
    driver_commission: '180.00', helper1_commission: '120.00', helper2_commission: '0.00', per_diem_total: '0.00',
  };

  it('convierte los cuatro montos y suman lo que deben', () => {
    const g = guiaConMontos(FILA) as unknown as Record<string, number>;
    expect(typeof g['driver_commission']).toBe('number');
    expect(g['driver_commission'] + g['helper1_commission'] + g['helper2_commission']).toBe(300);
    expect(g['per_diem_total']).toBe(0);
  });

  it('no toca lo demás ni inventa columnas que la fila no trae', () => {
    const g = guiaConMontos({ id: 'x', number: 'GUIA-1', driver_commission: '12.50' });
    expect(g).toEqual({ id: 'x', number: 'GUIA-1', driver_commission: 12.5 });
    expect('per_diem_total' in g).toBe(false);
  });

  it('un número que ya viene como número se queda igual', () => {
    expect(guiaConMontos({ per_diem_total: 250 })).toEqual({ per_diem_total: 250 });
  });
});
