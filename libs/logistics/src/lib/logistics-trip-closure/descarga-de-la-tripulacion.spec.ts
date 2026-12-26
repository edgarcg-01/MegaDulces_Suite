import 'reflect-metadata';
import { descargaDeLaTripulacion, lineasDelVale, solicitudesDelReporte, type OperacionDelReporte } from '@megadulces/contracts';
import { renglonesDeLaOperacion } from './trip-closure.service';

/**
 * `[CML.D]` — La descarga en destino la hacen SIEMPRE el chofer y sus ayudantes (Logística,
 * 2026-12-17): cajas × tarifa de descarga, en partes iguales entre la tripulación. Datos inventados.
 */
const nombre = (id: string) => ({ d1: 'CHOFER PRUEBA', a1: 'AYUDANTE UNO', a2: 'AYUDANTE DOS' } as Record<string, string>)[id] ?? id;

const guia = (helpers: [string | null, string | null], completa = true) => ({
  shipment_id: 's1', folio: 's1', kepler_sucursal: '00', kepler_guia: 'G1', guide_id: 'g1',
  driver_id: 'd1', helper1_id: helpers[0], helper2_id: helpers[1],
  driver_commission: '20', helper1_commission: helpers[0] ? '20' : '0', helper2_commission: helpers[1] ? '20' : '0',
  viatico_driver: null, viatico_helper1: null, viatico_helper2: null,
  departure_time: completa ? '06:00:00' : null, arrival_time: completa ? '15:00:00' : null, overnight: false,
  crew_saved_at: null, same_trip_as: null, reopened_at: null, reopen_reason: null, released_at: null, release_reason: null, actual_km: null,
});

const soloDescarga = (rs: ReturnType<typeof renglonesDeLaOperacion>) => rs.filter((r) => r.concepto === 'descarga');

describe('[CML.D] descargaDeLaTripulacion', () => {
  it('cajas × tarifa, repartida al centavo sin perder ninguno', () => {
    expect(descargaDeLaTripulacion(100, 0.2, 2)).toEqual({ total: 20, partes: [10, 10] });
    expect(descargaDeLaTripulacion(101, 0.2, 3)).toEqual({ total: 20.2, partes: [6.74, 6.73, 6.73] });
  });

  it('PRUEBA NEGATIVA: sin cajas, sin tarifa, en cero o sin tripulación no hay descarga (nunca un $0)', () => {
    expect(descargaDeLaTripulacion(null, 0.2, 2)).toBeNull();
    expect(descargaDeLaTripulacion(100, null, 2)).toBeNull();
    expect(descargaDeLaTripulacion(0, 0.2, 2)).toBeNull();
    expect(descargaDeLaTripulacion(100, 0.2, 0)).toBeNull();
  });
});

describe('[CML.D] renglonesDeLaOperacion con descarga', () => {
  const kepler = { chofer_id: 'd1', comision: 20, ruta: 'SANTA ANA PACUECO' };

  it('viaje cerrado con chofer y un ayudante: mitad y mitad, al concepto 054, se pide', () => {
    const rs = soloDescarga(renglonesDeLaOperacion('traspaso', guia(['a1', null]), [], nombre, kepler, { cajas: 300, tarifa: 0.2 }));
    expect(rs).toHaveLength(2);
    expect(rs.map((r) => [r.persona_id, r.rol, r.importe, r.codigo, r.fuente])).toEqual([
      ['d1', 'chofer', 30, '054', 'captura'],
      ['a1', 'ayudante', 30, '054', 'captura'],
    ]);
    expect(rs[0].calculo).toBe('Descarga: 300 cajas × $0.20 = $60.00, entre 2 (chofer y ayudantes)');
  });

  it('con dos ayudantes se reparte entre tres; el chofer solo se queda todo', () => {
    const tres = soloDescarga(renglonesDeLaOperacion('cliente', guia(['a1', 'a2']), [], nombre, kepler, { cajas: 101, tarifa: 0.2 }));
    expect(tres.map((r) => r.importe)).toEqual([6.74, 6.73, 6.73]);
    const solo = soloDescarga(renglonesDeLaOperacion('cliente', guia([null, null]), [], nombre, kepler, { cajas: 50, tarifa: 0.2 }));
    expect(solo.map((r) => [r.persona_id, r.importe])).toEqual([['d1', 10]]);
    expect(solo[0].calculo).toContain('el chofer solo');
  });

  it('viaje sin cerrar: el chofer ve su mitad como «por cerrar» (no se pide)', () => {
    const rs = soloDescarga(renglonesDeLaOperacion('traspaso', guia(['a1', null], false), [], nombre, kepler, { cajas: 300, tarifa: 0.2 }));
    expect(rs.map((r) => [r.persona_id, r.importe, r.fuente])).toEqual([['d1', 30, 'kepler']]);
    expect(rs[0].calculo).toContain('supone un ayudante');
  });

  it('PRUEBA NEGATIVA: sin tarifa de descarga vigente o sin cajas no sale ningún renglón de descarga', () => {
    expect(soloDescarga(renglonesDeLaOperacion('traspaso', guia(['a1', null]), [], nombre, kepler, { cajas: 300, tarifa: null }))).toEqual([]);
    expect(soloDescarga(renglonesDeLaOperacion('traspaso', guia(['a1', null]), [], nombre, kepler, { cajas: null, tarifa: 0.2 }))).toEqual([]);
    // Sin el argumento (la forma de antes), tampoco: nadie que no la pida recibe descarga.
    expect(soloDescarga(renglonesDeLaOperacion('traspaso', guia(['a1', null]), [], nombre, kepler))).toEqual([]);
  });
});

describe('[CML.D] la descarga en la solicitud y en el vale', () => {
  const op = (renglones: OperacionDelReporte['renglones']): OperacionDelReporte => ({
    sucursal: '00', guia: 'G1', fecha: '2026-12-10', destinos: 'SANTA ANA PACUECO', renglones,
    guide_id: 'g1', shipment_id: 's1', centro: null, sin_centro: 'sin_catalogo',
  } as unknown as OperacionDelReporte);

  const rs = renglonesDeLaOperacion('traspaso', guia(['a1', null]), [
    { shipment_id: 's1', driver_id: 'd1', rate: '25', boxes: '250', rate_per_box: '0.2' },
  ], nombre, { chofer_id: 'd1', comision: 20 }, { cajas: 300, tarifa: 0.2 });

  it('entra al total y a su propia cifra, aparte de la carga', () => {
    const [ayudante, chofer] = solicitudesDelReporte([op(rs)]);
    expect(chofer.persona).toBe('CHOFER PRUEBA');
    expect(chofer.por_concepto).toEqual({ comision: 20, viatico: 0, carga: 25, descarga: 30 });
    expect(chofer.total).toBe(75);
    expect(ayudante.por_concepto).toEqual({ comision: 20, viatico: 0, carga: 0, descarga: 30 });
  });

  it('PRUEBA NEGATIVA: quien no tiene descarga conserva la forma de antes (sin la llave)', () => {
    const sinDescarga = renglonesDeLaOperacion('traspaso', guia(['a1', null]), [], nombre, { chofer_id: 'd1', comision: 20 });
    const [, chofer] = solicitudesDelReporte([op(sinDescarga)]);
    expect(chofer.por_concepto).toEqual({ comision: 20, viatico: 0, carga: 0 });
  });

  it('en el vale va como maniobra amarrada a la GUÍA: no choca con la carga del mismo chofer', () => {
    const [, chofer] = solicitudesDelReporte([op(rs)]);
    const { lineas, sin_llave } = lineasDelVale(chofer, [{ sucursal: '00', guia: 'G1', guide_id: 'g1', shipment_id: 's1' }]);
    expect(sin_llave).toEqual([]);
    expect(lineas.map((l) => [l.source, l.source_id, l.concept, l.amount]).sort()).toEqual([
      ['carga', 's1', 'maniobra_carga', 25],
      ['guia', 'g1', 'comision', 20],
      ['guia', 'g1', 'maniobra_carga', 30],
    ]);
  });
});
