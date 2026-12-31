import { faltasDelViaje } from './cierre-viaje.contract';

/**
 * [EMB.SIN-TRIPULACION] El chofer lo pone Logística, no Kepler: que Kepler traiga un chofer del
 * padrón ya no tapa que al viaje le falta el chofer. `faltasDelViaje` sólo mira la guía.
 */
describe('[EMB.SIN-TRIPULACION] faltasDelViaje: el chofer de Kepler no cuenta como chofer de la guía', () => {
  const sinChofer = { shipment_id: 's', guide_id: 'g', driver_id: null, departure_time: null, arrival_time: null, cargadores: 0 };

  it('sin guía falta el chofer, aunque se avise que Kepler trae uno', () => {
    // @ts-expect-error el segundo argumento (el chofer de Kepler) ya no existe
    expect(faltasDelViaje(null, true)).toEqual(['chofer', 'horario', 'cargadores']);
  });

  it('con la guía sin chofer falta el chofer, aunque se avise que Kepler trae uno', () => {
    // @ts-expect-error el segundo argumento (el chofer de Kepler) ya no existe
    expect(faltasDelViaje(sinChofer, true)).toEqual(['chofer', 'horario', 'cargadores']);
  });

  it('CONTROL: con chofer en la guía ya no falta', () => {
    expect(faltasDelViaje({ ...sinChofer, driver_id: 'd4' })).toEqual(['horario', 'cargadores']);
  });
});
