import 'reflect-metadata';
import {
  comisionesDeLaGuia, descargaDeLaTripulacion, lineasDelVale, solicitudesDelReporte, viaticosDeLaGuia,
  type RenglonDelReparto, type TarifasViatico,
} from '@megadulces/contracts';
import { ayudantesExtraConComision } from '../logistics-guides/guia-calculada.logic';
import {
  ayudantesExtraDeLaGuia, calculoDeViatico, consolidarMismoViaje, renglonesDeLaOperacion, TripClosureService, tripulacionSugerida,
  type TripulacionPrevia,
} from './trip-closure.service';

/**
 * `[EMB.MAS-AYUDANTES]` — Un viaje puede llevar hasta 6 ayudantes. Del 3 en adelante cobran IGUAL que el
 * 1 y el 2 (regla del 2026-12-30): la tarifa de ayudante de la ruta, el viático por horario y su parte de la
 * descarga. Aquí se prueba que el reporte de Pagos de viaje (y con él «Por persona» y el vale) los
 * reparte, los revisa por traslape y los sugiere. Personas, rutas y montos inventados.
 *
 * La guía de prueba se arma con las MISMAS funciones con que la API la completa (`comisionesDeLaGuia`,
 * `ayudantesExtraConComision`, `viaticosDeLaGuia`): así el reporte se prueba contra lo que de verdad se guarda.
 */

type FilaDeGuia = NonNullable<Parameters<typeof renglonesDeLaOperacion>[1]>;

const RUTA = { driver: 180, helper: 120 };
const TARIFAS: TarifasViatico = { cafe: 25, desayuno: 100, comida: 100, cena: 100 };
// Sale 05:30 y llega 16:10: café + desayuno + comida = $225 por persona.
const HORARIO = { salida: '05:30', llegada: '16:10', duerme_fuera: false };
const VAN = { driver: true, helper1: true, helper2: true };
const COMISIONES = comisionesDeLaGuia(RUTA, VAN);
const EXTRAS = ayudantesExtraConComision(['e3', 'e4'], RUTA);
const DESGLOSE = viaticosDeLaGuia(HORARIO, TARIFAS, VAN, EXTRAS.length);
const DESGLOSE_SIN_EXTRAS = viaticosDeLaGuia(HORARIO, TARIFAS, VAN);
const DESCARGA = { cajas: 101, tarifa: 0.21 }; // $21.21: entre 5, el centavo que sobra es del chofer.
const KEPLER = { comision: RUTA.driver, ruta: 'RUTA PRUEBA' };

/** Lo que la consulta saca del desglose: `NULLIF(per_diem_breakdown -> 'helperN' ->> 'subtotal', '')::numeric` (texto en pg). */
const subtotal = (d: object, k: string): string | null => {
  const p = (d as Record<string, { subtotal?: number } | undefined>)[k];
  return p?.subtotal == null ? null : String(p.subtotal);
};

/** La fila de la Suite de una guía cerrada con chofer, ayudantes 1 y 2 y dos extra. */
const guiaCerrada = (over: Partial<FilaDeGuia> = {}): FilaDeGuia => ({
  shipment_id: 's-101', folio: 'EMB-101', kepler_sucursal: '00', kepler_guia: '0000101', guide_id: 'g-101',
  driver_id: 'd1', helper1_id: 'h1', helper2_id: 'h2',
  driver_commission: String(COMISIONES.driver_commission),
  helper1_commission: String(COMISIONES.helper1_commission),
  helper2_commission: String(COMISIONES.helper2_commission),
  viatico_driver: subtotal(DESGLOSE, 'driver'), viatico_helper1: subtotal(DESGLOSE, 'helper1'), viatico_helper2: subtotal(DESGLOSE, 'helper2'),
  // jsonb: pg lo entrega ya como arreglo.
  extra_helpers: EXTRAS,
  viatico_helper3: subtotal(DESGLOSE, 'helper3'), viatico_helper4: subtotal(DESGLOSE, 'helper4'),
  viatico_helper5: subtotal(DESGLOSE, 'helper5'), viatico_helper6: subtotal(DESGLOSE, 'helper6'),
  per_diem_breakdown: DESGLOSE,
  departure_time: '05:30:00', arrival_time: '16:10:00', overnight: false,
  crew_saved_at: null, same_trip_as: null, reopened_at: null, reopen_reason: null, released_at: null, release_reason: null, actual_km: null,
  ...over,
});

/** La misma guía como era antes de los extra: sin la columna ni sus viáticos. */
const guiaDeAntes = (): FilaDeGuia => {
  const g = guiaCerrada({ per_diem_breakdown: DESGLOSE_SIN_EXTRAS });
  delete g.extra_helpers;
  delete g.viatico_helper3;
  delete g.viatico_helper4;
  delete g.viatico_helper5;
  delete g.viatico_helper6;
  return g;
};

const nombre = (id: string) => `N-${id}`;
const enCentavos = (n: number) => Math.round(n * 100);
/** Un renglón sin quién: para comparar la FORMA de dos renglones de personas distintas. */
const sinQuien = (r: RenglonDelReparto | undefined) => (r ? { ...r, persona_id: '-', persona: '-' } : null);

describe('[EMB.MAS-AYUDANTES] renglonesDeLaOperacion: los ayudantes 3 y 4 cobran igual que el 1 y el 2', () => {
  const rs = renglonesDeLaOperacion('traspaso', guiaCerrada(), [], nombre, KEPLER, DESCARGA);
  const de = (id: string, concepto: RenglonDelReparto['concepto']) => rs.filter((r) => r.persona_id === id && r.concepto === concepto);

  it('cada extra: una comisión con la tarifa de ayudante y su viático del desglose (helper3, helper4), en orden', () => {
    expect(de('e3', 'comision').map((r) => r.importe)).toEqual([120]);
    expect(de('e4', 'comision').map((r) => r.importe)).toEqual([120]);
    expect(de('e3', 'viatico').map((r) => r.importe)).toEqual([225]);
    expect(de('e4', 'viatico').map((r) => r.importe)).toEqual([225]);
    expect(rs.filter((r) => r.concepto !== 'descarga').map((r) => [r.persona_id, r.rol, r.concepto])).toEqual([
      ['d1', 'chofer', 'comision'], ['d1', 'chofer', 'viatico'],
      ['h1', 'ayudante', 'comision'], ['h1', 'ayudante', 'viatico'],
      ['h2', 'ayudante', 'comision'], ['h2', 'ayudante', 'viatico'],
      ['e3', 'ayudante', 'comision'], ['e3', 'ayudante', 'viatico'],
      ['e4', 'ayudante', 'comision'], ['e4', 'ayudante', 'viatico'],
    ]);
  });

  it('el renglón de un extra tiene la MISMA forma que el del ayudante 1 y 2: concepto de Kepler, fuente y cálculo', () => {
    for (const c of ['comision', 'viatico', 'descarga'] as const) {
      expect(sinQuien(de('e3', c)[0])).toEqual(sinQuien(de('h1', c)[0]));
      expect(sinQuien(de('e4', c)[0])).toEqual(sinQuien(de('h2', c)[0]));
    }
    expect(de('e3', 'comision')[0]).toEqual(expect.objectContaining({
      persona: 'N-e3', codigo: '054', fuente: 'captura', calculo: 'Comisión de la guía: tarifa de la ruta RUTA PRUEBA para el ayudante',
    }));
    expect(de('e4', 'viatico')[0]).toEqual(expect.objectContaining({
      codigo: '027', fuente: 'captura', calculo: 'Salida 05:30, llegada 16:10: café $25.00 + desayuno $100.00 + comida $100.00',
    }));
  });

  it('la descarga se reparte entre los cinco (chofer, 1, 2 y los dos extra), al centavo', () => {
    const ds = rs.filter((r) => r.concepto === 'descarga');
    expect(ds.map((r) => [r.persona_id, r.rol, r.importe])).toEqual([
      ['d1', 'chofer', 4.25], ['h1', 'ayudante', 4.24], ['h2', 'ayudante', 4.24], ['e3', 'ayudante', 4.24], ['e4', 'ayudante', 4.24],
    ]);
    expect(ds.map((r) => r.importe)).toEqual(descargaDeLaTripulacion(101, 0.21, 5)?.partes);
    expect(ds[0].calculo).toBe('Descarga: 101 cajas × $0.21 = $21.21, entre 5 (chofer y ayudantes)');
  });

  it('CUADRA: Σ renglones = comisiones (chofer + 1 + 2 + extras) + viático total de la guía + descarga', () => {
    const suma = rs.reduce((t, r) => t + enCentavos(r.importe), 0);
    const control = enCentavos(COMISIONES.driver_commission) + enCentavos(COMISIONES.helper1_commission)
      + enCentavos(COMISIONES.helper2_commission) + EXTRAS.reduce((t, e) => t + enCentavos(e.commission), 0)
      + enCentavos(DESGLOSE.total) + enCentavos(descargaDeLaTripulacion(101, 0.21, 5)?.total ?? 0);
    expect(suma).toBe(control);
    // Testigo a mano: 180 + 4 × 120 = 660 de comisión, 5 × 225 = 1,125 de viático y 101 × 0.21 = 21.21.
    expect(DESGLOSE.total).toBe(1125);
    expect(suma).toBe(180_621);
  });

  it('PRUEBA NEGATIVA: un extra con comisión en 0 y sin viático no genera renglón de $0', () => {
    const r = renglonesDeLaOperacion('traspaso', guiaCerrada({
      extra_helpers: [{ driver_id: 'e3', commission: 0 }, { driver_id: 'e4', commission: 120 }], viatico_helper3: null,
    }), [], nombre, KEPLER);
    expect(r.filter((x) => x.persona_id === 'e3')).toEqual([]);
    expect(r.filter((x) => x.persona_id === 'e4').map((x) => [x.concepto, x.importe])).toEqual([['comision', 120], ['viatico', 225]]);
  });

  it('PRUEBA NEGATIVA: una entrada de extra_helpers sin persona no inventa a nadie', () => {
    const r = renglonesDeLaOperacion('traspaso', guiaCerrada({
      extra_helpers: [{ commission: 120 }, { driver_id: '', commission: 120 }, null, 'e9'],
    }), [], nombre, KEPLER, DESCARGA);
    expect([...new Set(r.map((x) => x.persona_id))]).toEqual(['d1', 'h1', 'h2']);
    expect(r.filter((x) => x.concepto === 'descarga').map((x) => x.importe)).toEqual([7.07, 7.07, 7.07]);
  });

  it('PRUEBA NEGATIVA: viaje sin cerrar (sin horario): los extra todavía no cobran; el chofer ve lo suyo «por cerrar»', () => {
    const r = renglonesDeLaOperacion('traspaso', guiaCerrada({ departure_time: null, arrival_time: null }), [], nombre, KEPLER, DESCARGA);
    expect(r.map((x) => [x.persona_id, x.concepto, x.importe, x.fuente])).toEqual([
      ['d1', 'comision', 180, 'kepler'],
      ['d1', 'descarga', 10.61, 'kepler'],
    ]);
  });

  it('REGRESIÓN: sin extras (columna ausente, vacía, nula o en texto) sale exactamente lo de antes', () => {
    const antes = renglonesDeLaOperacion('traspaso', guiaDeAntes(), [], nombre, KEPLER, DESCARGA);
    expect(antes.map((r) => [r.persona_id, r.rol, r.concepto, r.importe])).toEqual([
      ['d1', 'chofer', 'comision', 180], ['d1', 'chofer', 'viatico', 225],
      ['h1', 'ayudante', 'comision', 120], ['h1', 'ayudante', 'viatico', 225],
      ['h2', 'ayudante', 'comision', 120], ['h2', 'ayudante', 'viatico', 225],
      ['d1', 'chofer', 'descarga', 7.07], ['h1', 'ayudante', 'descarga', 7.07], ['h2', 'ayudante', 'descarga', 7.07],
    ]);
    expect(antes.find((r) => r.concepto === 'descarga')?.calculo).toBe('Descarga: 101 cajas × $0.21 = $21.21, entre 3 (chofer y ayudantes)');
    for (const vacio of [[], null, '[]']) {
      expect(renglonesDeLaOperacion('traspaso', { ...guiaDeAntes(), extra_helpers: vacio }, [], nombre, KEPLER, DESCARGA)).toEqual(antes);
    }
  });
});

describe('[EMB.MAS-AYUDANTES] ayudantesExtraDeLaGuia y calculoDeViatico', () => {
  it('los extra en orden, con su comisión y su llave del desglose (helper3, helper4…)', () => {
    expect(ayudantesExtraDeLaGuia(guiaCerrada())).toEqual([
      { posicion: 3, clave: 'helper3', driver_id: 'e3', commission: 120 },
      { posicion: 4, clave: 'helper4', driver_id: 'e4', commission: 120 },
    ]);
    // Lo que pg devolviera como texto se lee igual.
    expect(ayudantesExtraDeLaGuia({ extra_helpers: JSON.stringify(EXTRAS) }).map((a) => a.driver_id)).toEqual(['e3', 'e4']);
  });

  it('PRUEBA NEGATIVA: sin guía, sin columna o con basura, ninguno', () => {
    expect(ayudantesExtraDeLaGuia(null)).toEqual([]);
    expect(ayudantesExtraDeLaGuia({})).toEqual([]);
    expect(ayudantesExtraDeLaGuia({ extra_helpers: 'no es json' })).toEqual([]);
    expect(ayudantesExtraDeLaGuia({ extra_helpers: { driver_id: 'e3' } })).toEqual([]);
  });

  it('calculoDeViatico lee helper3…helper6 como helper1; sin esa llave en el desglose, lo dice', () => {
    expect(calculoDeViatico(DESGLOSE, 'helper3')).toBe(calculoDeViatico(DESGLOSE, 'helper1'));
    expect(calculoDeViatico(DESGLOSE, 'helper4')).toBe('Salida 05:30, llegada 16:10: café $25.00 + desayuno $100.00 + comida $100.00');
    // Con dos extra, el desglose no trae helper5.
    expect(calculoDeViatico(DESGLOSE, 'helper5')).toBe('Viático de la guía (sin desglose guardado)');
  });
});

describe('[EMB.MAS-AYUDANTES] [CML.J] el mismo viaje también se le paga una vez al ayudante extra', () => {
  it('el extra cobra la comisión mayor y un solo viático; los demás conceptos no cambian', () => {
    const g1 = renglonesDeLaOperacion('traspaso', guiaCerrada(), [], nombre, KEPLER);
    const g2 = renglonesDeLaOperacion('traspaso', guiaCerrada({
      shipment_id: 's-102', kepler_guia: '0000102', guide_id: 'g-102', driver_commission: '250', helper1_commission: '150',
      helper2_commission: '150', extra_helpers: ayudantesExtraConComision(['e3', 'e4'], { helper: 150 }),
    }), [], nombre, { comision: 250, ruta: 'RUTA MAYOR' });
    const out = consolidarMismoViaje([
      { clave: '00|0000101', liga: null, renglones: g1 },
      { clave: '00|0000102', liga: '00|0000101', renglones: g2 },
    ]);
    const de = (k: string, id: string) => (out.get(k)?.renglones ?? []).filter((r) => r.persona_id === id).map((r) => [r.concepto, r.importe]);
    expect(de('00|0000101', 'e3')).toEqual([['viatico', 225]]);
    expect(de('00|0000102', 'e3')).toEqual([['comision', 150]]);
    expect(de('00|0000101', 'e4')).toEqual([['viatico', 225]]);
    expect(de('00|0000102', 'e4')).toEqual([['comision', 150]]);
  });
});

describe('[EMB.MAS-AYUDANTES] [CML.T1] la sugerencia trae también a los extra del viaje anterior', () => {
  const activos = new Set(['d1', 'h1', 'h2', 'e3', 'e4']);
  const viaje = { fecha: '2026-12-10', sucursal: '00', guia: '0000103' };
  const previa = (p: Partial<TripulacionPrevia> = {}): TripulacionPrevia => ({
    driver_id: 'd1', helper1_id: 'h1', helper2_id: 'h2', extra_helpers: EXTRAS, fecha: '2026-12-08', sucursal: '00', guia: '0000099', ...p,
  });

  it('copia a los seis lugares en orden: 1, 2 y los extra', () => {
    expect(tripulacionSugerida('d1', viaje, [previa()], activos)).toEqual({
      helper1_id: 'h1', helper2_id: 'h2', extra_helper_ids: ['e3', 'e4'], fecha: '2026-12-08', guia: '0000099',
    });
  });

  it('quien ya no está activo se quita y los demás se recorren: nunca un extra sin los ayudantes 1 y 2', () => {
    const sinH1 = new Set(['d1', 'h2', 'e3', 'e4']);
    expect(tripulacionSugerida('d1', viaje, [previa()], sinH1)).toEqual({
      helper1_id: 'h2', helper2_id: 'e3', extra_helper_ids: ['e4'], fecha: '2026-12-08', guia: '0000099',
    });
    const soloE3 = new Set(['d1', 'e3']);
    const s = tripulacionSugerida('d1', viaje, [previa()], soloE3);
    expect(s).toEqual({ helper1_id: 'e3', helper2_id: null, fecha: '2026-12-08', guia: '0000099' });
    expect(s && 'extra_helper_ids' in s).toBe(false);
  });

  it('PRUEBA NEGATIVA: si nadie de los que iban (extras incluidos) sigue activo, no se sugiere «fue solo»', () => {
    expect(tripulacionSugerida('d1', viaje, [previa()], new Set(['d1']))).toBeNull();
  });

  it('el propio chofer o alguien repetido no se sugiere dos veces', () => {
    const rara = previa({ extra_helpers: [{ driver_id: 'd1', commission: 0 }, { driver_id: 'h2', commission: 0 }, { driver_id: 'e4', commission: 0 }] });
    expect(tripulacionSugerida('d1', viaje, [rara], activos)).toEqual({
      helper1_id: 'h1', helper2_id: 'h2', extra_helper_ids: ['e4'], fecha: '2026-12-08', guia: '0000099',
    });
  });

  it('REGRESIÓN: un viaje anterior sin extras da la forma de antes (sin la llave nueva)', () => {
    const s = tripulacionSugerida('d1', viaje, [previa({ extra_helpers: [] })], activos);
    expect(s).toStrictEqual({ helper1_id: 'h1', helper2_id: 'h2', fecha: '2026-12-08', guia: '0000099' });
    const sinColumna = previa();
    delete sinColumna.extra_helpers;
    expect(tripulacionSugerida('d1', viaje, [sinColumna], activos)).toStrictEqual(s);
  });
});

/** Base de mentira que contesta por tabla, y filtra por `where({...})` y `whereIn(col, ids)` como lo haría la base. */
function baseFalsa(lista: Record<string, unknown[]>, primero: Record<string, unknown>) {
  const sqls: string[] = [];
  type Fila = Record<string, unknown>;
  const trx: any = (tabla: string) => {
    const filtros: Array<(r: Fila) => boolean> = [];
    const b: any = {
      where: (a: unknown) => {
        if (a && typeof a === 'object') filtros.push((r) => Object.entries(a as Fila).every(([k, v]) => r[k] === v));
        return b;
      },
      whereIn: (col: unknown, vals: unknown[]) => {
        if (typeof col === 'string') filtros.push((r) => vals.includes(r[col]));
        return b;
      },
      whereNull: () => b, whereNot: () => b, whereRaw: () => b, join: () => b, leftJoin: () => b,
      orderBy: () => b, orderByRaw: () => b, select: () => b, forUpdate: () => b, distinct: () => b, whereBetween: () => b,
      first: async () => primero[tabla],
      then: (ok: any, ko: any) => Promise.resolve(((lista[tabla] ?? []) as Fila[]).filter((r) => filtros.every((f) => f(r)))).then(ok, ko),
    };
    return b;
  };
  trx.fn = { now: () => 'NOW()' };
  // La consulta de la Suite contesta `__raw`; la de los viajes previos (tripulación sugerida), `__previas`.
  trx.raw = (sql: string) => {
    sqls.push(String(sql));
    return {
      sql,
      then: (ok: any, ko: any) => {
        const q = String(sql);
        const clave = q.includes('kepler_ods.kdm2') ? '__sin_carga'
          : q.includes('kepler_ods.pv_suc_ip') ? '__ti'
            : q.includes('kepler_ods.kdc3') ? '__centros'
              : q.includes('to_char(s.shipment_date') ? '__previas'
                : '__raw';
        return Promise.resolve({ rows: lista[clave] ?? [] }).then(ok, ko);
      },
    };
  };
  const tk: any = { run: async (fn: (t: unknown) => unknown) => fn(trx) };
  const ctx: any = { get: () => ({ username: 'prueba', userId: '33333333-3333-4333-8333-333333333333' }), requireTenantId: () => 'tenant-prueba' };
  return { svc: new TripClosureService(tk, ctx, {} as any), sqls };
}

describe('[EMB.MAS-AYUDANTES] TripClosureService.reporte con ayudantes extra', () => {
  // Tres guías inventadas del mismo día, todas traspaso con la RUTA PRUEBA ($180 chofer, $120 ayudante):
  //  0000101 cerrada: chofer d1, ayudantes h1 y h2, extra e3 y e4 (e4 ya no está activo en el padrón);
  //  0000102 cerrada: chofer d2 y ayudante h5, de 17:00 a 20:00 (no se cruza con la 101);
  //  0000103 abierta: chofer d1, sin horario ni tripulación guardada (de aquí sale la sugerencia).
  const viaje = (guia: string) => ({ sucursal: '00', guia_embarque: guia, fecha: '2026-12-10', paradas: 1, chofer_code: null, chofer_nombre: null, total: '100' });
  const parada = (guia: string, folio: string) => ({
    sucursal: '00', guia_embarque: guia, serie: 2, folio, cliente_code: 'TI001', destino_nombre: 'SUCURSAL PRUEBA', ruta_clave: 'R1', ruta_nombre: 'RUTA PRUEBA',
  });
  const cajas = (folio: string, n: string) => ({ sucursal: '00', serie: 2, folio, cajas: n, sueltos: '0', renglones: 1 });
  const persona = (id: string, full_name: string, roles: string[], activa = true) => ({
    id, full_name, roles, active: activa, status: activa ? 'activo' : 'baja',
  });
  const g102 = (over: Partial<FilaDeGuia> = {}): FilaDeGuia => ({
    ...guiaDeAntes(), shipment_id: 's-102', folio: 'EMB-102', kepler_guia: '0000102', guide_id: 'g-102',
    driver_id: 'd2', helper1_id: 'h5', helper2_id: null, helper2_commission: '0',
    viatico_driver: null, viatico_helper1: null, viatico_helper2: null, per_diem_breakdown: null,
    departure_time: '17:00:00', arrival_time: '20:00:00', ...over,
  });
  const g103: FilaDeGuia = {
    ...guiaDeAntes(), shipment_id: 's-103', folio: 'EMB-103', kepler_guia: '0000103', guide_id: 'g-103',
    helper1_id: null, helper2_id: null, driver_commission: '0', helper1_commission: '0', helper2_commission: '0',
    viatico_driver: null, viatico_helper1: null, viatico_helper2: null, per_diem_breakdown: null,
    departure_time: null, arrival_time: null,
  };
  const datos = (suite: FilaDeGuia[]): Record<string, unknown[]> => ({
    'analytics.erp_shipment_trips': [viaje('0000101'), viaje('0000102'), viaje('0000103')],
    'analytics.erp_shipment_stops': [parada('0000101', 'F101'), parada('0000102', 'F102'), parada('0000103', 'F103')],
    'analytics.erp_shipment_stop_load': [cajas('F101', '101'), cajas('F102', '50'), cajas('F103', '40')],
    __raw: suite,
    // Los viajes ya capturados de d1, del más nuevo al más viejo: gana la 101 (la del mismo día).
    __previas: [
      { driver_id: 'd1', helper1_id: 'h1', helper2_id: 'h2', extra_helpers: EXTRAS, fecha: '2026-12-10', sucursal: '00', guia: '0000101' },
      { driver_id: 'd1', helper1_id: 'h5', helper2_id: null, extra_helpers: [], fecha: '2026-12-01', sucursal: '00', guia: '0000090' },
    ],
    'logistics.routes': [{ id: 'r1', name: 'RUTA PRUEBA', kepler_code: 'R1', driver_commission: '180', helper_commission: '120', sin_comision: false }],
    'logistics.drivers': [
      persona('d1', 'CHOFER PRUEBA', ['chofer']), persona('d2', 'CHOFER DOS PRUEBA', ['chofer']),
      persona('h1', 'AYUDANTE UNO PRUEBA', ['ayudante']), persona('h2', 'AYUDANTE DOS PRUEBA', ['ayudante']),
      persona('h5', 'AYUDANTE CINCO PRUEBA', ['ayudante']), persona('h6', 'AYUDANTE SEIS PRUEBA', ['ayudante']),
      persona('e3', 'AYUDANTE TRES PRUEBA', ['ayudante']), persona('e4', 'AYUDANTE CUATRO PRUEBA', ['ayudante'], false),
    ],
  });
  // La misma fila contesta la tarifa de carga y la de descarga: $0.21 por caja.
  const primero = { 'logistics.config_finance': { id: 'cfg-1', key: 'tarifa_maniobra_descarga', value: '0.21', active: true } };
  const reporte = async (suite: FilaDeGuia[] = [guiaCerrada(), g102(), g103]) => {
    const { svc, sqls } = baseFalsa(datos(suite), primero);
    const rep = await svc.reporte('2026-12-03', '2026-12-16');
    return { rep, sqls, por: Object.fromEntries(rep.operaciones.map((o) => [o.guia, o])) };
  };

  it('las consultas traen extra_helpers y el viático helper3…helper6, igual que el del ayudante 1', async () => {
    const { sqls } = await reporte();
    const suite = sqls.find((q) => q.includes('FROM logistics.shipments s')) ?? '';
    expect(suite).toContain('g.extra_helpers');
    for (const k of ['helper3', 'helper4', 'helper5', 'helper6']) {
      expect(suite).toContain(`NULLIF(g.per_diem_breakdown -> '${k}' ->> 'subtotal', '')::numeric AS viatico_${k}`);
    }
    expect(sqls.find((q) => q.includes('to_char(s.shipment_date')) ?? '').toContain('g.extra_helpers');
  });

  it('la operación dice quiénes son los extra, en orden; sin extras, vacío', async () => {
    const { por } = await reporte();
    expect(por['0000101'].extra_helper_ids).toEqual(['e3', 'e4']);
    expect(por['0000102'].extra_helper_ids).toEqual([]);
    expect(por['0000103'].extra_helper_ids).toEqual([]);
  });

  it('cada extra cobra con su nombre (también el que ya no está activo) y lo repartido cuadra con el testigo', async () => {
    const { rep, por } = await reporte();
    const op = por['0000101'];
    const de = (id: string) => op.renglones.filter((r) => r.persona_id === id).map((r) => [r.persona, r.concepto, r.importe]);
    expect(de('e3')).toEqual([
      ['AYUDANTE TRES PRUEBA', 'comision', 120], ['AYUDANTE TRES PRUEBA', 'viatico', 225], ['AYUDANTE TRES PRUEBA', 'descarga', 4.24],
    ]);
    expect(de('e4')).toEqual([
      ['AYUDANTE CUATRO PRUEBA', 'comision', 120], ['AYUDANTE CUATRO PRUEBA', 'viatico', 225], ['AYUDANTE CUATRO PRUEBA', 'descarga', 4.24],
    ]);
    // e4 no está en el padrón activo (no se puede elegir), pero lo que hizo se le paga con su nombre.
    expect(rep.personas.map((p) => p.id)).not.toContain('e4');
    expect(op.retencion).toBeNull();
    // Testigo: 660 de comisión + 1,125 de viático + 21.21 de descarga.
    expect(op.repartido).toBe(1806.21);
  });

  it('«Por persona» y el vale: el extra sale con su nombre y sus renglones amarrados a la guía', async () => {
    const { rep } = await reporte();
    const e4 = solicitudesDelReporte(rep.operaciones).find((s) => s.persona_id === 'e4');
    if (!e4) throw new Error('El ayudante extra no salió en «Por persona».');
    expect(e4).toEqual(expect.objectContaining({
      persona: 'AYUDANTE CUATRO PRUEBA', roles: ['ayudante'], operaciones: 1, total: 349.24,
      por_concepto: { comision: 120, viatico: 225, carga: 0, descarga: 4.24 },
    }));
    const { lineas, sin_llave } = lineasDelVale(e4, rep.operaciones);
    expect(sin_llave).toEqual([]);
    expect(lineas.map((l) => [l.source, l.source_id, l.concept, l.amount, l.rol]).sort()).toEqual([
      ['guia', 'g-101', 'comision', 120, 'ayudante'],
      ['guia', 'g-101', 'maniobra_carga', 4.24, 'ayudante'],
      ['guia', 'g-101', 'viatico', 225, 'ayudante'],
    ]);
  });

  it('[CML.P5] un extra en dos viajes que se cruzan retiene los dos, y se dice quién', async () => {
    const cruzada = g102({
      helper2_id: 'h6', helper2_commission: '120', extra_helpers: [{ driver_id: 'e3', commission: 120 }],
      departure_time: '08:00:00', arrival_time: '12:00:00',
    });
    const { por } = await reporte([guiaCerrada(), cruzada, g103]);
    for (const g of ['0000101', '0000102']) {
      expect(por[g].retencion?.motivo).toBe('traslape');
      expect(por[g].repartido).toBe(0);
      expect(por[g].renglones.every((r) => r.fuente === 'retenido')).toBe(true);
    }
    expect(por['0000101'].retencion?.detalle).toBe(
      'AYUDANTE TRES PRUEBA también va en la guía 0000102 (08:00–12:00). Lígalos como el mismo viaje o libéralo con motivo.');
  });

  it('CONTROL: a la misma hora pero sin el extra repetido, no se retiene ninguno', async () => {
    const sinRepetir = g102({ helper2_id: 'h6', helper2_commission: '120', departure_time: '08:00:00', arrival_time: '12:00:00' });
    const { por } = await reporte([guiaCerrada(), sinRepetir, g103]);
    expect(por['0000101'].retencion).toBeNull();
    expect(por['0000102'].retencion).toBeNull();
  });

  it('[CML.T1] la sugerencia del viaje abierto trae a los extra del anterior (sin el que ya no está activo)', async () => {
    const { por } = await reporte();
    expect(por['0000103'].tripulacion_sugerida).toEqual({
      helper1_id: 'h1', helper2_id: 'h2', extra_helper_ids: ['e3'], fecha: '2026-12-10', guia: '0000101',
    });
  });

  it('REGRESIÓN: la guía sin extras reparte como antes (chofer y un ayudante, la descarga entre dos)', async () => {
    const { por } = await reporte();
    expect(por['0000102'].renglones.map((r) => [r.persona_id, r.concepto, r.importe, r.fuente])).toEqual([
      ['d2', 'comision', 180, 'captura'], ['h5', 'comision', 120, 'captura'],
      ['d2', 'descarga', 5.25, 'captura'], ['h5', 'descarga', 5.25, 'captura'],
    ]);
    // Testigo: 180 + 120 + 50 cajas × 0.21 = 310.50.
    expect(por['0000102'].repartido).toBe(310.5);
  });
});
