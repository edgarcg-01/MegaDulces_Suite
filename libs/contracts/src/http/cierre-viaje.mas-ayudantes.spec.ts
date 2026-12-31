import { traslapesDeTripulacion, tripulacionDelViaje, type VentanaDelViaje } from './cierre-viaje.contract';

/**
 * `[EMB.MAS-AYUDANTES]` Quiénes van en un viaje: el chofer, los ayudantes 1 y 2 y los extra (del 3 en
 * adelante). Es la lista con que se revisa que nadie vaya en dos viajes a la vez (`[CML.P5]`).
 * Personas inventadas.
 */
const viaje = (o: Partial<Parameters<typeof tripulacionDelViaje>[0]> = {}) => ({
  driver_id: 'd1', helper1_id: 'h1', helper2_id: 'h2', extra_helper_ids: ['e3', 'e4'], ...o,
});

describe('[EMB.MAS-AYUDANTES] tripulacionDelViaje', () => {
  it('en orden: chofer, ayudante 1, ayudante 2 y los extra', () => {
    expect(tripulacionDelViaje(viaje())).toEqual(['d1', 'h1', 'h2', 'e3', 'e4']);
  });

  it('sin vacíos ni repetidos', () => {
    expect(tripulacionDelViaje(viaje({ helper2_id: null, extra_helper_ids: ['', 'h1', 'e4'] }))).toEqual(['d1', 'h1', 'e4']);
    expect(tripulacionDelViaje(viaje({ driver_id: null, helper1_id: null, helper2_id: null, extra_helper_ids: [] }))).toEqual([]);
  });

  it('REGRESIÓN: un reporte anterior (sin extra_helper_ids) da la tripulación de antes', () => {
    expect(tripulacionDelViaje({ driver_id: 'd1', helper1_id: 'h1', helper2_id: null })).toEqual(['d1', 'h1']);
  });
});

describe('[EMB.MAS-AYUDANTES] [CML.P5] el traslape cuenta a los ayudantes extra', () => {
  const ventana = (guia: string, t: Parameters<typeof tripulacionDelViaje>[0], salida = '08:00', llegada = '14:00'): VentanaDelViaje => ({
    clave: `00|${guia}`, guia, fecha: '2026-12-10', salida, llegada, overnight: false,
    personas: tripulacionDelViaje(t).map((id) => ({ id, nombre: `PERSONA ${id.toUpperCase()}` })), mismo_viaje: [],
  });

  it('un extra en dos viajes que se cruzan retiene los dos, y dice quién', () => {
    const r = traslapesDeTripulacion([
      ventana('101', viaje()),
      ventana('102', viaje({ driver_id: 'd2', helper1_id: 'h5', helper2_id: 'h6', extra_helper_ids: ['e4'] }), '10:00', '12:00'),
    ]);
    expect([...r.keys()].sort()).toEqual(['00|101', '00|102']);
    expect(r.get('00|101')?.detalle).toBe('PERSONA E4 también va en la guía 102 (10:00–12:00). Lígalos como el mismo viaje o libéralo con motivo.');
  });

  it('CONTROL: a la misma hora, con extras distintos, no se retiene ninguno', () => {
    const r = traslapesDeTripulacion([
      ventana('101', viaje()),
      ventana('102', viaje({ driver_id: 'd2', helper1_id: 'h5', helper2_id: 'h6', extra_helper_ids: ['e7'] }), '10:00', '12:00'),
    ]);
    expect(r.size).toBe(0);
  });
});
