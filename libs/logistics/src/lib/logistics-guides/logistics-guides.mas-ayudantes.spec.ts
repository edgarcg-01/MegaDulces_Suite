import { BadRequestException, ConflictException } from '@nestjs/common';
import knexFactory, { type Knex } from 'knex';
import { AYUDANTE_REPETIDO, EXTRAS_DE_MAS, EXTRAS_SIN_AYUDANTES_1_Y_2 } from '@megadulces/contracts';
import { AYUDANTES_CAMBIADOS_POR_OTRO, AYUDANTES_EXTRA_NO_SON_IDS, LogisticsGuidesService } from './logistics-guides.service';
import { CHOFER_CAMBIADO_POR_OTRO, GUIA_NO_SE_EDITA } from './guia-calculada.logic';
import { comoAyudanteExtra } from '../logistics-shipments/logistics-shipments.service';
import { LogisticsFleetService } from '../logistics-fleet/logistics-fleet.service';

/**
 * [EMB.MAS-AYUDANTES] Un viaje puede llevar más de dos ayudantes (hasta 6). Del 3 en adelante van, en
 * orden, en `delivery_guides.extra_helpers` (jsonb `[{ driver_id, commission }]`) y cobran IGUAL que
 * Ayudante 1 y 2: la tarifa de ayudante y el viático por horario (`helper3`… en el desglose).
 *
 * El doble de knex guarda la guía en memoria, evalúa los WHERE al leer y al escribir, y devuelve SÓLO
 * las columnas que se piden: si el servicio olvida leer `extra_helpers`, «se quedan los que ya tiene»
 * sale vacío y la prueba lo nota. Lo que se escribe en jsonb llega como texto (así lo manda el servicio)
 * y se guarda ya leído, como lo devolvería Postgres; y un WHERE sobre una columna jsonb compara el VALOR,
 * como Postgres, no el texto. `alConsultarPadron` intercala la escritura de otra persona entre la lectura
 * de la guía y su UPDATE (READ COMMITTED: el UPDATE vuelve a evaluar su WHERE sobre la fila ya confirmada).
 *
 * Personas, rutas, folios y montos de prueba, inventados. Las cifras esperadas salen a mano de la regla
 * de la beta: sale 05:30 y llega 16:00 sin dormir fuera → café 50 + desayuno 100 + comida 100 = 250 por
 * persona. Tarifa del viaje de Kepler: chofer 90, ayudante 50; de la ruta manual: chofer 120, ayudante 80.
 */

type Fila = Record<string, unknown>;
const GID = 'a1aaaaaa-0000-4000-8000-0000000000a1';
const SHIP = 'e1aaaaaa-0000-4000-8000-0000000000a1';
const RUTA_ID = 'cccccccc-0000-4000-8000-0000000000a1';
const CHOFER = 'aaaaaaaa-0000-4000-8000-0000000000a1';
const A1 = 'aaaaaaaa-0000-4000-8000-0000000000a2';
const A2 = 'aaaaaaaa-0000-4000-8000-0000000000a3';
const A3 = 'aaaaaaaa-0000-4000-8000-0000000000a4';
const A4 = 'aaaaaaaa-0000-4000-8000-0000000000a5';
const A5 = 'aaaaaaaa-0000-4000-8000-0000000000a6';
const A6 = 'aaaaaaaa-0000-4000-8000-0000000000a7';
const A7 = 'aaaaaaaa-0000-4000-8000-0000000000a8';
const INACTIVO = 'aaaaaaaa-0000-4000-8000-0000000000a9';
const USUARIO = 'bbbbbbbb-0000-4000-8000-0000000000a1';
const TENANT = '00000000-0000-0000-0000-00000000d01c';
const AHORA = new Date('2026-12-30T08:00:00Z');
const HOJA = { comision: { driver: 90, helper: 50, sin_tarifa: [], ruta_usada: { clave: 'R9', nombre: 'RUTA INVENTADA', route_id: 'r9' } }, resumen: { paradas_sin_ruta: 0 } };
const TARIFAS = [{ key: 'viatico_cafe', value: '50' }, { key: 'viatico_desayuno', value: '100' }, { key: 'viatico_comida', value: '100' }, { key: 'viatico_cena', value: '100' }];
const HORARIO = { departure_time: '05:30', arrival_time: '16:00', overnight: false };
/** Lo que le toca a cada persona con HORARIO: café, desayuno y comida (250). */
const VIATICO_PERSONA = { va: true, cafe: true, desayuno: true, comida: true, cena: false, subtotal: 250 };
const JSONB = new Set(['extra_helpers', 'per_diem_breakdown']);

/** La base en memoria: la guía, su embarque, la ruta y el padrón. `escrituras`: cada UPDATE tal como se mandó. */
function base(o: { guia?: Fila; embarque?: Fila } = {}) {
  const persona = (id: string, nombre: string, activo = true): Fila =>
    ({ id, full_name: nombre, active: activo, status: activo ? 'activo' : 'baja', deleted_at: null });
  return {
    guias: [{
      id: GID, number: 'GUIA-2026-09801', status: 'pendiente', shipment_id: SHIP, deleted_at: null,
      driver_id: CHOFER, helper1_id: null, helper2_id: null, extra_helpers: [], departure_time: null, arrival_time: null,
      overnight: false, driver_commission: '0.00', helper1_commission: '0.00', helper2_commission: '0.00', per_diem_total: '0.00',
      per_diem_breakdown: null, crew_saved_at: null, ...o.guia,
    }] as Fila[],
    embarque: { id: SHIP, folio: 'EMB-2026-09801', status: 'programado', route_id: null, kepler_sucursal: '06', kepler_guia: '0009801', deleted_at: null, ...o.embarque } as Fila,
    ruta: { id: RUTA_ID, name: 'RUTA PRUEBA', driver_commission: '120.00', helper_commission: '80.00', sin_comision: false } as Fila,
    padron: Object.fromEntries([
      persona(CHOFER, 'CHOFER PRUEBA'), persona(A1, 'PERSONA UNO'), persona(A2, 'PERSONA DOS'), persona(A3, 'PERSONA TRES'),
      persona(A4, 'PERSONA CUATRO'), persona(A5, 'PERSONA CINCO'), persona(A6, 'PERSONA SEIS'), persona(A7, 'PERSONA SIETE'),
      persona(INACTIVO, 'AYUDANTE DADO DE BAJA', false),
    ].map((p) => [p['id'] as string, p])) as Record<string, Fila>,
    escrituras: [] as Fila[],
    altas: [] as Fila[],
    /** Los ids que se buscaron en el padrón (la comprobación de persona activa). */
    consultados: [] as string[],
    /** Corre UNA vez, la primera vez que se consulta el padrón: la escritura de otra persona a media petición. */
    alConsultarPadron: null as null | (() => void),
  };
}
type Base = ReturnType<typeof base>;

/** jsonb = jsonb como lo compara Postgres: el mismo valor, sin importar el orden de las llaves. */
function canonico(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(canonico).join(',')}]`;
  if (v && typeof v === 'object') {
    return `{${Object.keys(v as Fila).sort().map((k) => `${JSON.stringify(k)}:${canonico((v as Fila)[k])}`).join(',')}}`;
  }
  return String(JSON.stringify(v));
}

/** Sólo las columnas pedidas (`first('a', 'b')`, `returning(['a'])`); sin columnas o con '*', toda la fila. */
function proyecta(r: Fila, cols: unknown[]): Fila {
  const lista = cols.flat().filter((c): c is string => typeof c === 'string');
  if (!lista.length || lista.includes('*')) return { ...r };
  return Object.fromEntries(lista.map((c) => [c, r[c]]));
}

/** Aplica lo escrito como lo dejaría Postgres: jsonb leído y `now()` como fecha. */
function aplica(fila: Fila, cambios: Fila): void {
  for (const [k, v] of Object.entries(cambios)) {
    fila[k] = v === 'now()' ? AHORA : JSONB.has(k) && typeof v === 'string' ? JSON.parse(v) : v;
  }
}

function trxDe(b: Base) {
  const trx = ((tabla: string) => {
    if (tabla === 'logistics.drivers' && b.alConsultarPadron) { const otra = b.alConsultarPadron; b.alConsultarPadron = null; otra(); }
    const conds: Array<(r: Fila) => boolean> = [];
    const filas = (): Fila[] => (
      tabla === 'logistics.delivery_guides' ? b.guias
        : tabla === 'logistics.shipments' ? [b.embarque]
          : tabla === 'logistics.routes' ? [b.ruta]
            : tabla === 'logistics.drivers' ? Object.values(b.padron) : []
    ).filter((r) => conds.every((c) => c(r)));
    const qb = {
      where(x: unknown, v?: unknown) {
        if (typeof x === 'function') {
          const grupo: Array<(r: Fila) => boolean> = [];
          const q = {
            whereNull: (c: string) => { grupo.push((r) => r[c] == null); return q; },
            orWhereNull: (c: string) => { grupo.push((r) => r[c] == null); return q; },
          };
          x(q);
          conds.push((r) => grupo.some((f) => f(r)));
        } else if (typeof x === 'string') {
          // Una columna jsonb se compara por valor (el servicio manda lo leído como texto), como en Postgres.
          if (JSONB.has(x) && typeof v === 'string') conds.push((r) => canonico(r[x]) === canonico(JSON.parse(v)));
          else conds.push((r) => r[x] === v);
        } else if (x && typeof x === 'object') {
          if (tabla === 'logistics.drivers' && 'id' in (x as Fila)) b.consultados.push(String((x as Fila)['id']));
          for (const [k, val] of Object.entries(x as Fila)) conds.push((r) => r[k] === val);
        }
        return qb;
      },
      whereNull(c: string) { conds.push((r) => r[c] == null); return qb; },
      whereNotNull(c: string) { conds.push((r) => r[c] != null); return qb; },
      whereIn(c: string, vals: unknown[]) { conds.push((r) => vals.includes(r[c])); return qb; },
      whereNot(c: string, v: unknown) { conds.push((r) => r[c] !== v); return qb; },
      orderBy() { return qb; },
      async first(...cols: unknown[]) { const f = filas()[0]; return f ? proyecta(f, cols) : undefined; },
      async select() {
        if (tabla === 'logistics.config_finance') return TARIFAS;
        return filas().map((r) => ({ ...r }));
      },
      // `await` directo sobre la consulta (list, destinatarios de findById).
      then(ok: (v: Fila[]) => unknown, ko?: (e: unknown) => unknown) {
        return Promise.resolve(filas().map((r) => ({ ...r }))).then(ok, ko);
      },
      update(patch: Fila) {
        return {
          returning: async (...cols: unknown[]) => {
            if (tabla !== 'logistics.delivery_guides') return [];
            const f = filas()[0];
            if (!f) return [];
            b.escrituras.push(patch);
            aplica(f, patch);
            return [proyecta(f, cols)];
          },
        };
      },
      insert(row: Fila) {
        return {
          returning: async (...cols: unknown[]) => {
            b.altas.push(row);
            const nueva: Fila = { id: 'a1aaaaaa-0000-4000-8000-0000000000b9', deleted_at: null };
            aplica(nueva, row);
            b.guias.push(nueva);
            return [proyecta(nueva, cols)];
          },
        };
      },
    };
    return qb;
  }) as unknown as { (tabla: string): unknown; fn: { now: () => string }; raw: (sql: string, b?: unknown[]) => unknown };
  trx.fn = { now: () => 'now()' };
  // El folio de la guía manual (`nextGuideFolio`) y los `raw` de tenant / COALESCE.
  trx.raw = () => ({ then: (ok: (r: unknown) => unknown) => Promise.resolve(ok({ rows: [{ current_value: 7 }] })) });
  return trx;
}

/** `erp`: la lectura de Kepler de `complete()`; ahí se puede intercalar lo que hace otra persona. */
function servicio(b: Base, erp: { nuevoEmbarque: () => Promise<unknown> } = { nuevoEmbarque: async () => HOJA }) {
  const tk = { run: async (fn: (t: unknown) => unknown) => fn(trxDe(b)) };
  const ctx = { get: () => ({ tenantId: TENANT, userId: USUARIO }), requireTenantId: () => TENANT };
  return new LogisticsGuidesService(tk as never, ctx as never, erp as never);
}

const escritoComoJson = (v: unknown): unknown => {
  expect(typeof v).toBe('string');
  return JSON.parse(v as string);
};

/** La guía con los ayudantes 1 y 2 y un extra guardado al salir (sin comisión). */
const conUnExtraGuardado = { helper1_id: A1, helper2_id: A2, extra_helpers: [{ driver_id: A3, commission: 0 }] };

describe('[EMB.MAS-AYUDANTES] complete: los ayudantes extra cobran igual que Ayudante 1 y 2', () => {
  it('con 2 extras escribe extra_helpers con la tarifa de ayudante, su viático en el desglose (helper3, helper4) y el total de los cinco', async () => {
    const b = base();
    const r = await servicio(b).complete(GID, { helper1_id: A1, helper2_id: A2, extra_helper_ids: [A3, A4], ...HORARIO });
    expect(b.escrituras).toHaveLength(1);
    const w = b.escrituras[0];
    expect(escritoComoJson(w['extra_helpers'])).toEqual([{ driver_id: A3, commission: 50 }, { driver_id: A4, commission: 50 }]);
    // Chofer 90; ayudantes 1 y 2 a 50; viático 250 × 5 personas = 1250.
    expect(w).toMatchObject({ driver_id: CHOFER, driver_commission: 90, helper1_commission: 50, helper2_commission: 50, per_diem_total: 1250 });
    const desglose = escritoComoJson(w['per_diem_breakdown']) as Fila;
    expect(desglose['helper3']).toEqual(VIATICO_PERSONA);
    expect(desglose['helper4']).toEqual(VIATICO_PERSONA);
    expect(desglose).not.toHaveProperty('helper5');
    expect(desglose).not.toHaveProperty('helper6');
    expect(desglose['total']).toBe(1250);
    expect(r).toEqual({
      id: GID, number: 'GUIA-2026-09801', driver_commission: 90, helper1_commission: 50, helper2_commission: 50,
      extra_helpers: [{ driver_id: A3, commission: 50 }, { driver_id: A4, commission: 50 }], per_diem_total: 1250,
    });
    // Cada extra pasó por la misma comprobación de persona activa que el chofer y los ayudantes 1 y 2.
    expect(b.consultados).toEqual(expect.arrayContaining([CHOFER, A1, A2, A3, A4]));
  });

  it('NEGATIVA: extras sin el ayudante 2 → 400 con el aviso de capturar primero a los ayudantes 1 y 2, y no escribe', async () => {
    const b = base();
    const r = servicio(b).complete(GID, { helper1_id: A1, helper2_id: null, extra_helper_ids: [A3], ...HORARIO });
    await expect(r).rejects.toThrow(BadRequestException);
    await expect(r).rejects.toThrow(EXTRAS_SIN_AYUDANTES_1_Y_2);
    expect(b.escrituras).toEqual([]);
  });

  it('NEGATIVA: cinco extras (siete ayudantes) → 400 «caben hasta 6», sin buscar a nadie en el padrón ni escribir', async () => {
    const b = base();
    await expect(servicio(b).complete(GID, { helper1_id: A1, helper2_id: A2, extra_helper_ids: [A3, A4, A5, A6, A7], ...HORARIO }))
      .rejects.toThrow(EXTRAS_DE_MAS);
    expect(b.escrituras).toEqual([]);
    expect(b.consultados).toEqual([]);
  });

  it('NEGATIVA: un ayudante repetido (un extra que ya es ayudante 1, o el mismo extra dos veces) → 400; el chofer como extra, también', async () => {
    for (const extras of [[A1], [A3, A3]]) {
      const b = base();
      await expect(servicio(b).complete(GID, { helper1_id: A1, helper2_id: A2, extra_helper_ids: extras, ...HORARIO }))
        .rejects.toThrow(AYUDANTE_REPETIDO);
      expect(b.escrituras).toEqual([]);
    }
    const b = base();
    await expect(servicio(b).complete(GID, { helper1_id: A1, helper2_id: A2, extra_helper_ids: [CHOFER], ...HORARIO }))
      .rejects.toThrow('El chofer no puede ir también como ayudante.');
    expect(b.escrituras).toEqual([]);
  });

  it('sin el campo (una pantalla anterior): se quedan los extras que la guía ya tiene, y se pagan', async () => {
    const b = base({ guia: conUnExtraGuardado });
    const r = await servicio(b).complete(GID, { helper1_id: A1, helper2_id: A2, ...HORARIO });
    const w = b.escrituras[0];
    expect(escritoComoJson(w['extra_helpers'])).toEqual([{ driver_id: A3, commission: 50 }]);
    expect(w['per_diem_total']).toBe(1000);
    expect((escritoComoJson(w['per_diem_breakdown']) as Fila)['helper3']).toEqual(VIATICO_PERSONA);
    expect(r.extra_helpers).toEqual([{ driver_id: A3, commission: 50 }]);
    expect(b.consultados).toContain(A3);
  });

  it('la lista vacía los quita: extra_helpers queda en [] y el viático es de tres personas', async () => {
    const b = base({ guia: conUnExtraGuardado });
    const r = await servicio(b).complete(GID, { helper1_id: A1, helper2_id: A2, extra_helper_ids: [], ...HORARIO });
    const w = b.escrituras[0];
    expect(w['extra_helpers']).toBe('[]');
    expect(w['per_diem_total']).toBe(750);
    expect(escritoComoJson(w['per_diem_breakdown'])).not.toHaveProperty('helper3');
    expect(r.extra_helpers).toEqual([]);
    expect(b.guias[0]['extra_helpers']).toEqual([]);
  });

  it('NEGATIVA: un extra dado de baja, uno que no existe o un id inválido no se guardan', async () => {
    const b1 = base();
    await expect(servicio(b1).complete(GID, { helper1_id: A1, helper2_id: A2, extra_helper_ids: [A3, INACTIVO], ...HORARIO }))
      .rejects.toThrow(/AYUDANTE DADO DE BAJA no está activo \(helper4\)/);
    const b2 = base();
    await expect(servicio(b2).complete(GID, { helper1_id: A1, helper2_id: A2, extra_helper_ids: ['aaaaaaaa-0000-4000-8000-0000000000ff'], ...HORARIO }))
      .rejects.toThrow(/no encontrado \(helper3\)/);
    const b3 = base();
    // Un texto que no es id ya no llega a buscarse en el padrón: lo frena la forma de la lista (400).
    await expect(servicio(b3).complete(GID, { helper1_id: A1, helper2_id: A2, extra_helper_ids: ['no-es-un-id'], ...HORARIO }))
      .rejects.toThrow(AYUDANTES_EXTRA_NO_SON_IDS);
    for (const b of [b1, b2, b3]) expect(b.escrituras).toEqual([]);
  });

  it('NEGATIVA: extra_helper_ids que no es una lista → 400 (no un 500) y no escribe', async () => {
    const b = base();
    await expect(servicio(b).complete(GID, { helper1_id: A1, helper2_id: A2, extra_helper_ids: A3 as unknown as string[], ...HORARIO }))
      .rejects.toThrow(BadRequestException);
    expect(b.escrituras).toEqual([]);
  });

  it('REGRESIÓN: una guía sin extras queda igual que antes (desglose sin helper3…helper6, mismo total) y extra_helpers en []', async () => {
    const b = base();
    const r = await servicio(b).complete(GID, { helper1_id: A1, helper2_id: null, ...HORARIO });
    const w = b.escrituras[0];
    // Chofer + ayudante 1: 250 × 2 = 500.
    expect(w).toMatchObject({ driver_commission: 90, helper1_commission: 50, helper2_commission: 0, per_diem_total: 500, extra_helpers: '[]' });
    expect(Object.keys(escritoComoJson(w['per_diem_breakdown']) as Fila).sort())
      .toEqual(['comidas', 'driver', 'helper1', 'helper2', 'horario', 'regla', 'tarifas', 'total']);
    expect(r).toEqual({
      id: GID, number: 'GUIA-2026-09801', driver_commission: 90, helper1_commission: 50, helper2_commission: 0, extra_helpers: [], per_diem_total: 500,
    });
  });
});

describe('[EMB.MAS-AYUDANTES] guardarTripulacion: al salir, los extras se guardan sin comisión', () => {
  it('guarda los extras en orden con commission 0, sin horario ni montos, y responde extra_helper_ids', async () => {
    const b = base();
    const r = await servicio(b).guardarTripulacion(GID, { helper1_id: A1, helper2_id: A2, extra_helper_ids: [A3, A4] });
    expect(b.escrituras).toHaveLength(1);
    const w = b.escrituras[0];
    expect(escritoComoJson(w['extra_helpers'])).toEqual([{ driver_id: A3, commission: 0 }, { driver_id: A4, commission: 0 }]);
    for (const k of ['departure_time', 'arrival_time', 'driver_commission', 'helper1_commission', 'helper2_commission', 'per_diem_total', 'per_diem_breakdown']) {
      expect(w).not.toHaveProperty(k);
    }
    expect(r).toEqual({
      id: GID, number: 'GUIA-2026-09801', driver_id: CHOFER, helper1_id: A1, helper2_id: A2,
      extra_helper_ids: [A3, A4], crew_saved_at: AHORA.toISOString(),
    });
    expect(b.consultados).toEqual(expect.arrayContaining([A3, A4]));
  });

  it('sin el campo no toca extra_helpers y responde los que ya tenía (y se revisa que sigan activos)', async () => {
    const b = base({ guia: conUnExtraGuardado });
    const r = await servicio(b).guardarTripulacion(GID, { helper1_id: A1, helper2_id: A2 });
    expect(b.escrituras[0]).not.toHaveProperty('extra_helpers');
    expect(b.guias[0]['extra_helpers']).toEqual([{ driver_id: A3, commission: 0 }]);
    expect(r.extra_helper_ids).toEqual([A3]);
    expect(b.consultados).toContain(A3);
  });

  it('NEGATIVA: sin el campo, quitar al ayudante 2 dejaría a un extra en el hueco → 400 y no escribe', async () => {
    const b = base({ guia: conUnExtraGuardado });
    await expect(servicio(b).guardarTripulacion(GID, { helper1_id: A1, helper2_id: null })).rejects.toThrow(EXTRAS_SIN_AYUDANTES_1_Y_2);
    expect(b.escrituras).toEqual([]);
  });

  it('la lista vacía los quita', async () => {
    const b = base({ guia: conUnExtraGuardado });
    const r = await servicio(b).guardarTripulacion(GID, { helper1_id: A1, helper2_id: null, extra_helper_ids: [] });
    expect(b.escrituras[0]['extra_helpers']).toBe('[]');
    expect(b.guias[0]['extra_helpers']).toEqual([]);
    expect(r.extra_helper_ids).toEqual([]);
  });

  it('NEGATIVA: repetido, de más o dado de baja → no escribe', async () => {
    const casos: Array<[string[], string]> = [
      [[A2], AYUDANTE_REPETIDO],
      [[A3, A4, A5, A6, A7], EXTRAS_DE_MAS],
      [[INACTIVO], 'no está activo (helper3)'],
    ];
    for (const [extras, aviso] of casos) {
      const b = base();
      await expect(servicio(b).guardarTripulacion(GID, { helper1_id: A1, helper2_id: A2, extra_helper_ids: extras })).rejects.toThrow(aviso);
      expect(b.escrituras).toEqual([]);
    }
  });

  it('NEGATIVA: con el horario ya capturado, los extras tampoco se cambian', async () => {
    const b = base({ guia: { ...conUnExtraGuardado, departure_time: '05:30:00', arrival_time: '16:00:00' } });
    await expect(servicio(b).guardarTripulacion(GID, { helper1_id: A1, helper2_id: A2, extra_helper_ids: [A4] })).rejects.toThrow(ConflictException);
    expect(b.escrituras).toEqual([]);
  });
});

describe('[EMB.MAS-AYUDANTES] reabrir: los extras se quedan, con la comisión en 0', () => {
  it('conserva a cada extra en su orden y le pone la comisión en 0, como a los ayudantes 1 y 2', async () => {
    const b = base({
      guia: {
        helper1_id: A1, helper2_id: A2, departure_time: '05:30:00', arrival_time: '16:00:00',
        driver_commission: '90.00', helper1_commission: '50.00', helper2_commission: '50.00', per_diem_total: '1250.00',
        extra_helpers: [{ driver_id: A3, commission: 50 }, { driver_id: A4, commission: 50 }],
      },
    });
    await servicio(b).reabrir(GID, { motivo: 'el ayudante cuatro era otro' });
    const w = b.escrituras[0];
    expect(escritoComoJson(w['extra_helpers'])).toEqual([{ driver_id: A3, commission: 0 }, { driver_id: A4, commission: 0 }]);
    expect(w).toMatchObject({ helper1_commission: 0, helper2_commission: 0, per_diem_total: 0, per_diem_breakdown: null, departure_time: null });
    expect(b.guias[0]).toMatchObject({ helper1_id: A1, helper2_id: A2 });
  });

  it('REGRESIÓN: una guía sin extras se reabre igual, con extra_helpers en []', async () => {
    const b = base({ guia: { departure_time: '05:30:00', arrival_time: '16:00:00', driver_commission: '90.00' } });
    await servicio(b).reabrir(GID, { motivo: 'la hora de regreso estaba mal' });
    expect(b.escrituras[0]).toMatchObject({ driver_commission: 0, extra_helpers: '[]' });
  });
});

describe('[EMB.MAS-AYUDANTES] guía manual: crear con extras y el PATCH que no los edita', () => {
  const manual = { embarque: { kepler_sucursal: null, kepler_guia: null, route_id: RUTA_ID } };

  it('create con 2 extras: la tarifa de ayudante de la ruta para cada uno y el viático de los cinco', async () => {
    const b = base(manual);
    await servicio(b).create({ shipment_id: SHIP, driver_id: CHOFER, helper1_id: A1, helper2_id: A2, extra_helper_ids: [A3, A4], ...HORARIO });
    expect(b.altas).toHaveLength(1);
    const g = b.altas[0];
    expect(escritoComoJson(g['extra_helpers'])).toEqual([{ driver_id: A3, commission: 80 }, { driver_id: A4, commission: 80 }]);
    expect(g).toMatchObject({ driver_commission: 120, helper1_commission: 80, helper2_commission: 80, per_diem_total: 1250 });
    expect(escritoComoJson(g['per_diem_breakdown'])).toMatchObject({ helper3: VIATICO_PERSONA, helper4: VIATICO_PERSONA, total: 1250 });
    expect(b.consultados).toEqual(expect.arrayContaining([A3, A4]));
  });

  it('REGRESIÓN: create sin extras guarda extra_helpers en [] y el viático de siempre', async () => {
    const b = base(manual);
    await servicio(b).create({ shipment_id: SHIP, driver_id: CHOFER, helper1_id: A1, ...HORARIO });
    expect(b.altas[0]).toMatchObject({ extra_helpers: '[]', helper1_commission: 80, helper2_commission: 0, per_diem_total: 500 });
  });

  it('NEGATIVA: create con extras sin el ayudante 2, con un dado de baja o con algo que no es lista → no crea la guía', async () => {
    const b1 = base(manual);
    await expect(servicio(b1).create({ shipment_id: SHIP, driver_id: CHOFER, helper1_id: A1, extra_helper_ids: [A3], ...HORARIO }))
      .rejects.toThrow(EXTRAS_SIN_AYUDANTES_1_Y_2);
    const b2 = base(manual);
    await expect(servicio(b2).create({ shipment_id: SHIP, driver_id: CHOFER, helper1_id: A1, helper2_id: A2, extra_helper_ids: [INACTIVO], ...HORARIO }))
      .rejects.toThrow(ConflictException);
    const b3 = base(manual);
    await expect(servicio(b3).create({ shipment_id: SHIP, driver_id: CHOFER, helper1_id: A1, helper2_id: A2, extra_helper_ids: {} as unknown as string[], ...HORARIO }))
      .rejects.toThrow(BadRequestException);
    for (const b of [b1, b2, b3]) expect(b.altas).toEqual([]);
  });

  /** Una guía manual ya creada con un extra (comisión de la ruta). */
  const creada = () => base({ guia: { helper1_id: A1, helper2_id: A2, extra_helpers: [{ driver_id: A3, commission: 80 }] } });

  it('PATCH: cambiar los extras (o mandar extra_helpers) es conflicto; reenviar los mismos o no mandarlos deja cambiar el estado sin tocarlos', async () => {
    const b1 = creada();
    await expect(servicio(b1).update(GID, { extra_helper_ids: [A4] })).rejects.toThrow(GUIA_NO_SE_EDITA);
    await expect(servicio(b1).update(GID, { extra_helpers: [] })).rejects.toThrow(GUIA_NO_SE_EDITA);
    expect(b1.escrituras).toEqual([]);

    const b2 = creada();
    await servicio(b2).update(GID, { status: 'en_ruta', extra_helper_ids: [A3] });
    expect(b2.escrituras[0]).toMatchObject({ status: 'en_ruta' });
    expect(b2.escrituras[0]).not.toHaveProperty('extra_helpers');

    const b3 = creada();
    await servicio(b3).update(GID, { notes: 'sale tarde' });
    expect(b3.escrituras[0]).not.toHaveProperty('extra_helpers');
    expect(b3.guias[0]['extra_helpers']).toEqual([{ driver_id: A3, commission: 80 }]);
  });

  it('la guía que se lee para la pantalla (list y findById) trae extra_helpers', async () => {
    const b = creada();
    expect(await servicio(b).findById(GID)).toMatchObject({ extra_helpers: [{ driver_id: A3, commission: 80 }], recipients: [] });
    expect((await servicio(b).list(SHIP))[0]).toMatchObject({ extra_helpers: [{ driver_id: A3, commission: 80 }] });
  });
});

// ── Lo que encontró la revisión del PR ──────────────────────────────────────────────────────────

describe('[EMB.MAS-AYUDANTES] sin el campo, nadie guarda encima de los extras que otra persona acaba de cambiar', () => {
  /** La guía al salir: ayudantes 1 y 2, sin extras y sin horario. */
  const alSalir = { helper1_id: A1, helper2_id: A2, extra_helpers: [] };

  it('NEGATIVA: complete() de una pantalla anterior al campo, mientras otra persona guarda dos extras durante la lectura de Kepler → 409 y la guía se queda con los de la otra persona, sin cerrar', async () => {
    const b = base({ guia: alSalir });
    let deLaOtra: unknown = null;
    const kepler = { nuevoEmbarque: async () => {
      deLaOtra = await servicio(b).guardarTripulacion(GID, { helper1_id: A1, helper2_id: A2, extra_helper_ids: [A3, A4] });
      return HOJA;
    } };
    const r = servicio(b, kepler).complete(GID, { helper1_id: A1, helper2_id: A2, ...HORARIO });
    await expect(r).rejects.toThrow(ConflictException);
    await expect(r).rejects.toThrow(AYUDANTES_CAMBIADOS_POR_OTRO);
    expect(deLaOtra).toMatchObject({ extra_helper_ids: [A3, A4] });
    // Sólo escribió la otra persona: la guía no se cerró con la lista vieja (sin extras ni su viático).
    expect(b.escrituras).toHaveLength(1);
    expect(b.guias[0]).toMatchObject({
      extra_helpers: [{ driver_id: A3, commission: 0 }, { driver_id: A4, commission: 0 }],
      departure_time: null, arrival_time: null, per_diem_total: '0.00',
    });
  });

  it('NEGATIVA: guardarTripulacion() de una pantalla anterior al campo quita al ayudante 2 mientras otra persona confirma un extra → 409, y no queda un extra sin ayudante 2', async () => {
    const b = base({ guia: alSalir });
    b.alConsultarPadron = () => { b.guias[0]['extra_helpers'] = [{ driver_id: A3, commission: 0 }]; };
    await expect(servicio(b).guardarTripulacion(GID, { helper1_id: A1, helper2_id: null })).rejects.toThrow(AYUDANTES_CAMBIADOS_POR_OTRO);
    expect(b.escrituras).toEqual([]);
    expect(b.guias[0]).toMatchObject({ helper1_id: A1, helper2_id: A2, extra_helpers: [{ driver_id: A3, commission: 0 }] });
  });

  it('NEGATIVA: si la otra persona cambió al chofer Y a los extras, el aviso es el del chofer (lo más grave primero)', async () => {
    const b = base({ guia: alSalir });
    b.alConsultarPadron = () => {
      b.guias[0]['driver_id'] = A5;
      b.guias[0]['extra_helpers'] = [{ driver_id: A3, commission: 0 }];
    };
    await expect(servicio(b).guardarTripulacion(GID, { helper1_id: A1, helper2_id: A2 })).rejects.toThrow(CHOFER_CAMBIADO_POR_OTRO);
    expect(b.escrituras).toEqual([]);
  });

  it('CONTROL: si la otra persona CERRÓ el viaje (horario y extras), el aviso es el de siempre: ya se completó', async () => {
    const b = base({ guia: alSalir });
    const kepler = { nuevoEmbarque: async () => {
      await servicio(b).complete(GID, { helper1_id: A1, helper2_id: A2, extra_helper_ids: [A3], ...HORARIO });
      return HOJA;
    } };
    await expect(servicio(b, kepler).complete(GID, { helper1_id: A1, helper2_id: A2, ...HORARIO }))
      .rejects.toThrow('Otra persona acaba de completar esta guía. Recarga el embarque.');
    expect(b.escrituras).toHaveLength(1);
  });

  it('CONTROL: con el campo (las pantallas de hoy) la guardia no aplica: queda la lista que mandó la pantalla, como con los ayudantes 1 y 2', async () => {
    const b = base({ guia: alSalir });
    const kepler = { nuevoEmbarque: async () => {
      await servicio(b).guardarTripulacion(GID, { helper1_id: A1, helper2_id: A2, extra_helper_ids: [A3, A4] });
      return HOJA;
    } };
    await servicio(b, kepler).complete(GID, { helper1_id: A1, helper2_id: A2, extra_helper_ids: [A5], ...HORARIO });
    expect(b.guias[0]['extra_helpers']).toEqual([{ driver_id: A5, commission: 50 }]);
  });
});

describe('[EMB.MAS-AYUDANTES] extra_helper_ids: cada elemento es el id de una persona o un lugar vacío', () => {
  const NO_SON_IDS: Array<[string, unknown[]]> = [
    ['un objeto (la forma en que la API devuelve extra_helpers)', [{ driver_id: A3 }]],
    ['un número', [123]],
    ['un texto que no es un id', ['no-es-uuid']],
    ['un id bueno junto a algo que no es texto', [A3, true]],
  ];
  for (const [que, extras] of NO_SON_IDS) {
    it(`NEGATIVA: ${que} → 400 «${AYUDANTES_EXTRA_NO_SON_IDS}», sin buscar a nadie ni escribir`, async () => {
      const b = base({ guia: { helper1_id: A1, helper2_id: A2 } });
      const r = servicio(b).complete(GID, { helper1_id: A1, helper2_id: A2, extra_helper_ids: extras as string[], ...HORARIO });
      await expect(r).rejects.toThrow(BadRequestException);
      await expect(r).rejects.toThrow(AYUDANTES_EXTRA_NO_SON_IDS);
      expect(b.escrituras).toEqual([]);
      expect(b.consultados).toEqual([]);
    });
  }

  it('NEGATIVA: también al guardar la tripulación y al crear una guía manual', async () => {
    const b1 = base();
    await expect(servicio(b1).guardarTripulacion(GID, { helper1_id: A1, helper2_id: A2, extra_helper_ids: [{ driver_id: A3 }] as unknown as string[] }))
      .rejects.toThrow(AYUDANTES_EXTRA_NO_SON_IDS);
    expect(b1.escrituras).toEqual([]);
    const b2 = base({ embarque: { kepler_sucursal: null, kepler_guia: null, route_id: RUTA_ID } });
    await expect(servicio(b2).create({ shipment_id: SHIP, driver_id: CHOFER, helper1_id: A1, helper2_id: A2, extra_helper_ids: [123] as unknown as string[], ...HORARIO }))
      .rejects.toThrow(AYUDANTES_EXTRA_NO_SON_IDS);
    expect(b2.altas).toEqual([]);
  });

  it('CONTROL: con el id en texto se guarda y se paga', async () => {
    const b = base({ guia: { helper1_id: A1, helper2_id: A2 } });
    await servicio(b).complete(GID, { helper1_id: A1, helper2_id: A2, extra_helper_ids: [A3], ...HORARIO });
    expect(escritoComoJson(b.escrituras[0]['extra_helpers'])).toEqual([{ driver_id: A3, commission: 50 }]);
    expect(b.escrituras[0]['per_diem_total']).toBe(1000);
  });

  it('CONTROL: \'\' y null siguen siendo un lugar vacío, no un error', async () => {
    const b = base({ guia: { helper1_id: A1, helper2_id: A2 } });
    await servicio(b).complete(GID, { helper1_id: A1, helper2_id: A2, extra_helper_ids: ['', null, A3, '   '] as unknown as string[], ...HORARIO });
    expect(escritoComoJson(b.escrituras[0]['extra_helpers'])).toEqual([{ driver_id: A3, commission: 50 }]);
  });
});

/** knex pg sin conexión para la baja en Flota: anota el SQL y contesta que la persona existe y no tiene guías activas. */
function flotaGrabadora(persona: string) {
  const db = knexFactory({ client: 'pg' });
  const consultas: Array<{ sql: string; bindings: readonly unknown[] }> = [];
  const conexion = {
    query(cfg: { text: string; values?: unknown[] }, listo: (err: Error | null, res?: unknown) => void) {
      consultas.push({ sql: cfg.text, bindings: cfg.values ?? [] });
      const escribe = /^\s*update/i.test(cfg.text);
      const filas = cfg.text.includes('from "logistics"."drivers"') ? [{ id: persona, full_name: 'PERSONA TRES' }] : [];
      listo(null, { command: escribe ? 'UPDATE' : 'SELECT', rows: filas, rowCount: escribe ? 1 : 0 });
    },
  };
  Object.assign(db.client, { acquireConnection: async () => conexion, releaseConnection: async () => undefined });
  const tk = { run: <T>(fn: (trx: Knex) => Promise<T>) => fn(db) };
  return { svc: new LogisticsFleetService(tk as never), consultas };
}

describe('[EMB.MAS-AYUDANTES] el mismo uuid en mayúsculas es la misma persona', () => {
  it('NEGATIVA: el ayudante 1 en minúsculas y el mismo id en mayúsculas como extra → 400 AYUDANTE_REPETIDO y no escribe', async () => {
    const b = base();
    const r = servicio(b).complete(GID, { helper1_id: A1, helper2_id: A2, extra_helper_ids: [A1.toUpperCase()], ...HORARIO });
    await expect(r).rejects.toThrow(BadRequestException);
    await expect(r).rejects.toThrow(AYUDANTE_REPETIDO);
    expect(b.escrituras).toEqual([]);
  });

  it('NEGATIVA: el chofer en mayúsculas como extra → «el chofer no puede ir también como ayudante»', async () => {
    const b = base();
    await expect(servicio(b).guardarTripulacion(GID, { helper1_id: A1, helper2_id: A2, extra_helper_ids: [CHOFER.toUpperCase()] }))
      .rejects.toThrow('El chofer no puede ir también como ayudante.');
    expect(b.escrituras).toEqual([]);
  });

  it('lo que se guarda en extra_helpers queda en minúsculas, y así se busca en el padrón', async () => {
    const b = base();
    const r = await servicio(b).guardarTripulacion(GID, { helper1_id: A1, helper2_id: A2, extra_helper_ids: [A3.toUpperCase(), ` ${A4.toUpperCase()} `] });
    expect(escritoComoJson(b.escrituras[0]['extra_helpers'])).toEqual([{ driver_id: A3, commission: 0 }, { driver_id: A4, commission: 0 }]);
    expect(r.extra_helper_ids).toEqual([A3, A4]);
    expect(b.consultados).toEqual(expect.arrayContaining([A3, A4]));
    const b2 = base();
    await servicio(b2).complete(GID, { helper1_id: A1, helper2_id: A2, extra_helper_ids: [A3.toUpperCase()], ...HORARIO });
    expect(escritoComoJson(b2.escrituras[0]['extra_helpers'])).toEqual([{ driver_id: A3, commission: 50 }]);
  });

  it('Embarques: el filtro por persona busca en extra_helpers el id en minúsculas aunque llegue en mayúsculas', () => {
    expect(comoAyudanteExtra(A3.toUpperCase()).map((x) => JSON.parse(x))).toEqual([[{ driver_id: A3 }]]);
    // CONTROL: en minúsculas, igual.
    expect(comoAyudanteExtra(A3).map((x) => JSON.parse(x))).toEqual([[{ driver_id: A3 }]]);
  });

  it('Flota: la baja busca al ayudante extra con el id en minúsculas aunque la ruta lo traiga en mayúsculas', async () => {
    const { svc, consultas } = flotaGrabadora(A3);
    await svc.softDeleteDriver(A3.toUpperCase());
    const busqueda = consultas.find((c) => c.sql.includes('from "logistics"."delivery_guides"'));
    expect(busqueda?.sql).toContain('extra_helpers @>');
    expect(busqueda?.bindings).toContain(JSON.stringify([{ driver_id: A3 }]));
    expect(busqueda?.bindings).not.toContain(JSON.stringify([{ driver_id: A3.toUpperCase() }]));
  });
});
