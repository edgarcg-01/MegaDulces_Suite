import 'reflect-metadata';
import { renglonesDeLaOperacion, TripClosureService } from './trip-closure.service';

/**
 * [EMB.SIN-TRIPULACION] El chofer lo pone Logística, no Kepler. En el reporte de Pagos de viaje, el
 * chofer que escribió Kepler sólo se muestra (`chofer_kepler_id`): no recibe la comisión «por
 * cerrar», ni la mitad de la descarga, ni la maniobra por registrar, ni la tripulación sugerida, y
 * no tapa que al viaje le falta el chofer. Todo eso es del chofer que la guía ya tiene.
 *
 * Base de mentira que contesta por tabla (como trip-closure.spec.ts). Personas, rutas y montos
 * inventados.
 */

function baseFalsa(lista: Record<string, any[]>, primero: Record<string, any>) {
  const trx: any = (tabla: string) => {
    const b: any = {
      where: () => b, whereNull: () => b, whereNot: () => b, whereIn: () => b, whereRaw: () => b, join: () => b, leftJoin: () => b,
      orderBy: () => b, orderByRaw: () => b, select: () => b, forUpdate: () => b, distinct: () => b, whereBetween: () => b,
      first: async () => primero[tabla],
      then: (ok: any, ko: any) => Promise.resolve(lista[tabla] ?? []).then(ok, ko),
    };
    return b;
  };
  trx.fn = { now: () => 'NOW()' };
  // La consulta de la Suite contesta `__raw`; la de los viajes previos (tripulación sugerida), `__previas`.
  trx.raw = (sql: string) => ({
    sql,
    then: (ok: any, ko: any) => {
      const q = String(sql);
      const clave = q.includes('kepler_ods.kdm2') ? '__sin_carga'
        : q.includes('kepler_ods.pv_suc_ip') ? '__ti'
          : q.includes('kepler_ods.kdc3') ? '__centros'
            : q.includes('kepler_ods.kdii') || q.includes('kepler_ods.kdm1') ? '__kepler_otro'
              : q.includes('to_char(s.shipment_date') ? '__previas'
                : '__raw';
      return Promise.resolve({ rows: lista[clave] ?? [] }).then(ok, ko);
    },
  });
  const tk: any = { run: async (fn: (t: any) => any) => fn(trx) };
  const ctx: any = { get: () => ({ username: 'prueba', userId: '33333333-3333-4333-8333-333333333333' }), requireTenantId: () => 'tenant-prueba' };
  return new TripClosureService(tk, ctx, {} as any);
}

describe('[EMB.SIN-TRIPULACION] el reporte no le asigna nada al chofer que escribió Kepler', () => {
  // Tres viajes con el mismo chofer escrito en Kepler (clave 00003, en el padrón activo):
  //  0000020 sin embarque en la Suite;
  //  0000021 con embarque y guía nacida sin tripulación (sin chofer, sin horario);
  //  0000022 CONTROL: guía con el chofer que eligió Logística (d4), sin horario.
  const viaje = (guia: string, fecha: string) => ({
    sucursal: '00', guia_embarque: guia, fecha, paradas: 1, chofer_code: '00003', chofer_nombre: 'CHOFER DE KEPLER INVENTADO', total: '100',
  });
  const parada = (guia: string, folio: string) => ({
    sucursal: '00', guia_embarque: guia, serie: 2, folio, cliente_code: 'TI001', destino_nombre: 'TRASPASO A SUCURSAL PRUEBA',
    ruta_clave: 'R0009', ruta_nombre: 'RUTA INVENTADA',
  });
  const guia = (shipment: string, kepler: string, driver: string | null) => ({
    shipment_id: shipment, folio: `EMB-${kepler}`, kepler_sucursal: '00', kepler_guia: kepler, guide_id: `g-${kepler}`, driver_id: driver,
    helper1_id: null, helper2_id: null, driver_commission: '0', helper1_commission: '0', helper2_commission: '0',
    viatico_driver: null, viatico_helper1: null, viatico_helper2: null, per_diem_breakdown: null,
    departure_time: null, arrival_time: null, overnight: false, crew_saved_at: null, same_trip_as: null,
    reopened_at: null, reopen_reason: null, released_at: null, release_reason: null, actual_km: null,
  });
  const lista: Record<string, any[]> = {
    'analytics.erp_shipment_trips': [viaje('0000020', '2026-10-22'), viaje('0000021', '2026-10-22'), viaje('0000022', '2026-10-23')],
    'analytics.erp_shipment_stops': [parada('0000020', 'F20'), parada('0000021', 'F21'), parada('0000022', 'F22')],
    'analytics.erp_shipment_stop_load': ['F20', 'F21', 'F22'].map((folio) => ({ sucursal: '00', serie: 2, folio, cajas: '50', sueltos: '0', renglones: 1 })),
    __raw: [guia('s-21', '0000021', null), guia('s-22', '0000022', 'd4')],
    // Los viajes previos de cada chofer: de aquí sale la tripulación sugerida.
    __previas: [
      { driver_id: 'd3', helper1_id: 'h7', helper2_id: null, fecha: '2026-10-20', sucursal: '00', guia: '0000090' },
      { driver_id: 'd4', helper1_id: 'h8', helper2_id: null, fecha: '2026-10-21', sucursal: '00', guia: '0000091' },
    ],
    'logistics.routes': [{ id: 'r1', name: 'RUTA INVENTADA', kepler_code: 'R0009', driver_commission: '150', helper_commission: '100', sin_comision: false }],
    'logistics.drivers': [
      { id: 'd3', full_name: 'CHOFER DE KEPLER INVENTADO', roles: ['chofer'], kepler_code: '00003' },
      { id: 'd4', full_name: 'CHOFER ELEGIDO INVENTADO', roles: ['chofer'] },
      { id: 'h7', full_name: 'AYUDANTE SIETE INVENTADO', roles: ['ayudante'] },
      { id: 'h8', full_name: 'AYUDANTE OCHO INVENTADO', roles: ['ayudante'] },
    ],
  };
  // La misma fila contesta la tarifa de carga y la de descarga: $0.20 por caja.
  const primero = { 'logistics.config_finance': { id: 'cfg-1', key: 'tarifa_maniobra_descarga', value: '0.2000', active: true } };
  const reporte = async () => {
    const rep = await baseFalsa(lista, primero).reporte('2026-10-22', '2026-11-04');
    return Object.fromEntries(rep.operaciones.map((o) => [o.guia, o]));
  };

  it('sin embarque en la Suite: falta el chofer, y el de Kepler no cobra nada «por cerrar»', async () => {
    const op = (await reporte())['0000020'];
    expect(op).toEqual(expect.objectContaining({
      shipment_id: null, faltan: ['chofer', 'horario', 'cargadores'], renglones: [], repartido: 0, por_cerrar: 0,
      maniobra_por_registrar: null, tripulacion_sugerida: null,
    }));
    // Se sigue mostrando quién escribió Kepler y lo que paga la ruta, sin asignárselo a nadie.
    expect(op).toEqual(expect.objectContaining({
      chofer_kepler: 'CHOFER DE KEPLER INVENTADO', chofer_kepler_id: 'd3', cajas: 50, carga_total: 10,
      comision_ruta: { chofer: 150, ayudante: 100, ruta: 'RUTA INVENTADA', sin_tarifa: [] },
    }));
  });

  it('guía nacida sin tripulación: falta el chofer aunque Kepler traiga uno del padrón', async () => {
    const op = (await reporte())['0000021'];
    expect(op).toEqual(expect.objectContaining({
      guide_id: 'g-0000021', driver_id: null, faltan: ['chofer', 'horario', 'cargadores'], renglones: [], por_cerrar: 0,
      maniobra_por_registrar: null, tripulacion_sugerida: null, chofer_kepler_id: 'd3',
    }));
  });

  it('CONTROL: con el chofer que eligió Logística, a él van la comisión por cerrar, su mitad de descarga, la maniobra y la sugerencia', async () => {
    const op = (await reporte())['0000022'];
    expect(op.faltan).toEqual(['horario', 'cargadores']);
    expect(op.renglones.map((r) => [r.persona_id, r.concepto, r.importe, r.fuente])).toEqual([
      ['d4', 'comision', 150, 'kepler'],
      ['d4', 'descarga', 5, 'kepler'],
    ]);
    expect(op.renglones[0].calculo).toBe('Tarifa de la ruta RUTA INVENTADA: $150.00 al chofer (se confirma al guardar el horario)');
    expect(op.por_cerrar).toBe(155);
    expect(op.maniobra_por_registrar).toEqual(expect.objectContaining({ persona_id: 'd4', importe: 5 }));
    expect(op.tripulacion_sugerida).toEqual({ helper1_id: 'h8', helper2_id: null, fecha: '2026-10-21', guia: '0000091' });
  });
});

describe('[EMB.SIN-TRIPULACION] renglonesDeLaOperacion: sin chofer en la guía no hay renglón por cerrar', () => {
  const nombre = (id: string) => `N-${id}`;
  // La forma de antes traía al chofer de Kepler: si alguien lo vuelve a mandar, no cuenta.
  const conChoferDeKepler = { chofer_id: 'd3', comision: 61.92, ruta: 'RUTA INVENTADA' };
  const sinChofer = {
    shipment_id: 's', folio: 'F', kepler_sucursal: '00', kepler_guia: 'G', guide_id: 'g', driver_id: null, helper1_id: null, helper2_id: null,
    driver_commission: '0', helper1_commission: '0', helper2_commission: '0', viatico_driver: null, viatico_helper1: null, viatico_helper2: null,
    departure_time: null, arrival_time: null, overnight: false,
  };

  it('sin guía, o con la guía sin chofer: ni comisión ni mitad de descarga para nadie', () => {
    expect(renglonesDeLaOperacion('traspaso', null, [], nombre, conChoferDeKepler)).toEqual([]);
    expect(renglonesDeLaOperacion('traspaso', sinChofer as any, [], nombre, conChoferDeKepler, { cajas: 300, tarifa: 0.2 })).toEqual([]);
  });

  it('CONTROL: con chofer en la guía, la comisión por cerrar es suya y ya no dice «el que trae Kepler»', () => {
    const r = renglonesDeLaOperacion('traspaso', { ...sinChofer, driver_id: 'd4' } as any, [], nombre, conChoferDeKepler);
    expect(r.map((x) => [x.persona_id, x.importe, x.fuente])).toEqual([['d4', 61.92, 'kepler']]);
    expect(r[0].calculo).toBe('Tarifa de la ruta RUTA INVENTADA: $61.92 al chofer (se confirma al guardar el horario)');
  });
});
