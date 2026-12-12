import { costOrigins } from './commercial-analytics.service';

/**
 * `[AUD-DAT.43]` De dónde salió el costo de la venta de ruta, como lo lee el rótulo del margen en
 * «Venta al detalle». El SQL entrega los `costo_status` distintos de los días con costo usable; esto
 * los traduce a los orígenes que la pantalla nombra. Un estado que el mapa no conoce sale como
 * `otro` (se declara, no se esconde), y el orden es fijo para que el rótulo no baile entre cargas.
 */
describe('AUD-DAT.43 · costOrigins', () => {
  it('traduce los tres costos que existen hoy, en orden fijo', () => {
    expect(costOrigins(['erp_reexpresado_cada_corrida', 'estandar_kepler_hoy', 'estandar_del_dia']))
      .toEqual(['del_dia', 'hoy', 'registrado']);
  });

  it('sin días con costo no inventa un origen', () => {
    expect(costOrigins([])).toEqual([]);
    expect(costOrigins(null)).toEqual([]);
    expect(costOrigins(undefined)).toEqual([]);
  });

  it('un estado que no conoce lo declara como «otro», no lo calla', () => {
    expect(costOrigins(['estandar_del_dia', 'costo_de_una_fuente_nueva'])).toEqual(['del_dia', 'otro']);
  });

  it('no repite un origen aunque lleguen varios estados que lo dan', () => {
    expect(costOrigins(['algo_nuevo', 'otra_cosa', 'estandar_del_dia', 'estandar_del_dia'])).toEqual(['del_dia', 'otro']);
  });

  it('el costo incompleto NO se cuenta como del día (el SQL lo excluye; si llegara, sería «otro»)', () => {
    expect(costOrigins(['estandar_del_dia_incompleto'])).toEqual(['otro']);
  });
});
