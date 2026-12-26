// Sin import de 'vitest': la config de libs/commercial usa globals (check-spec-vivo).
import { diaDeMexico, mapearResumen } from './promo-agreements.mapper';

/**
 * `[PAM.1.5]` R1.1 — El día en que se cerró un acuerdo viaja en la lista, como día de México: el calendario dibuja un
 * «hasta agotar» cerrado hasta ese día. Testigo: las 23:30 del 19 de marzo en México son las 05:30 UTC del 20.
 */
const fila = {
  id: 'a-1', folio: 'MKT-0001', proveedor: 'Proveedor', apoyo: 'sell_out', mecanica: 'Oferta', status: 'cerrado',
  vigencia_desde: '2027-03-01', vigencia_hasta: null, vigencia_hasta_texto: 'hasta agotar', monto: '1000.00',
  canales_total: '1', canales_con_evidencia: '1', evidencia_total: '1',
};

describe('[PAM.1.5] el día en que se cerró', () => {
  it('un cierre a las 23:30 de México es de ese día, no del siguiente (UTC)', () => {
    expect(mapearResumen({ ...fila, closed_at: new Date('2027-03-20T05:30:00Z') }, false).closed_on).toBe('2027-03-19');
  });

  it('también si llega como texto ISO', () => {
    expect(diaDeMexico('2027-03-20T05:30:00.000Z')).toBe('2027-03-19');
  });

  it('sin cierre, null: sigue abierto', () => {
    expect(mapearResumen({ ...fila, status: 'vigente', closed_at: null }, false).closed_on).toBeNull();
    expect(mapearResumen({ ...fila, status: 'vigente' }, false).closed_on).toBeNull();
  });

  it('no es una clave de dinero: viaja también sin permiso de gestión', () => {
    const r = mapearResumen({ ...fila, closed_at: new Date('2027-03-10T18:00:00Z') }, false);
    expect(r.closed_on).toBe('2027-03-10');
    expect('monto' in r).toBe(false);
  });
});
