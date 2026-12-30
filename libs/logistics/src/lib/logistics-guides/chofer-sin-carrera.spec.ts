import { ConflictException } from '@nestjs/common';
import { LogisticsGuidesService } from './logistics-guides.service';

/**
 * [EMB.SIN-TRIPULACION] El chofer de la guía se puede cambiar mientras falte el horario, así que dos
 * personas pueden tocarlo casi al mismo tiempo. Lo que se prueba: quien guarda después de leer NO le
 * regresa la guía al chofer que leyó, en silencio, cuando otra persona ya lo cambió (y con él, a quién
 * va la comisión). Recibe un 409 que dice qué pasó, y la guía se queda con el cambio de la otra persona.
 *
 * El doble de knex evalúa los WHERE contra la fila del momento en que se escribe, como Postgres con
 * READ COMMITTED: el UPDATE vuelve a revisar su WHERE sobre la fila ya confirmada.
 *
 * Personas, rutas, folios y montos de prueba, inventados.
 */

type Fila = Record<string, unknown>;
const GID = 'a1aaaaaa-0000-4000-8000-0000000000e1';
const LEIDO = 'aaaaaaaa-0000-4000-8000-0000000000e1';
const OTRO = 'aaaaaaaa-0000-4000-8000-0000000000e2';
const ELEGIDO = 'aaaaaaaa-0000-4000-8000-0000000000e3';
const AYUDANTE = 'aaaaaaaa-0000-4000-8000-0000000000e4';
const PERSONA_A = 'bbbbbbbb-0000-4000-8000-0000000000e1';
const PERSONA_B = 'bbbbbbbb-0000-4000-8000-0000000000e2';
const HOJA = { comision: { driver: 90, helper: 50, sin_tarifa: [], ruta_usada: { clave: 'R9', nombre: 'RUTA INVENTADA', route_id: 'r9' } }, resumen: { paradas_sin_ruta: 0 } };
const TARIFAS = [{ key: 'viatico_cafe', value: '50' }, { key: 'viatico_desayuno', value: '100' }, { key: 'viatico_comida', value: '100' }, { key: 'viatico_cena', value: '100' }];
const HORARIO = { departure_time: '06:00', arrival_time: '15:00', overnight: false };
const CAMBIO_DE_CHOFER = /Otra persona acaba de cambiar al chofer de esta guía/;

/** La base en memoria: una guía, su embarque y el padrón. `escrituras` dice quién escribió qué. */
function base(guia: Fila = {}) {
  const persona = (id: string, nombre: string): Fila => ({ id, full_name: nombre, active: true, status: 'activo' });
  return {
    guia: {
      id: GID, number: 'GUIA-2026-09901', status: 'pendiente', shipment_id: 'e1', deleted_at: null,
      driver_id: LEIDO, helper1_id: null, helper2_id: null, departure_time: null, arrival_time: null, ...guia,
    } as Fila,
    embarque: { id: 'e1', status: 'programado', route_id: null, kepler_sucursal: '06', kepler_guia: '0009901', deleted_at: null } as Fila,
    padron: {
      [LEIDO]: persona(LEIDO, 'CHOFER INVENTADO UNO'), [OTRO]: persona(OTRO, 'CHOFER INVENTADO DOS'),
      [ELEGIDO]: persona(ELEGIDO, 'CHOFER INVENTADO TRES'), [AYUDANTE]: persona(AYUDANTE, 'AYUDANTE INVENTADO'),
    } as Record<string, Fila>,
    escrituras: [] as Array<{ quien: string; driver_id: unknown; driver_commission: unknown }>,
  };
}
type Base = ReturnType<typeof base>;

/**
 * Un trx que guarda las condiciones y las evalúa al leer o escribir. `antesDelPadron` corre una sola
 * vez, justo antes de la primera lectura del padrón (entre la lectura de la guía y su UPDATE).
 */
function trxDe(b: Base, quien: string, antesDelPadron?: () => Promise<void>) {
  let gancho = antesDelPadron;
  const trx = ((tabla: string) => {
    const conds: Array<(r: Fila) => boolean> = [];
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
          conds.push((r) => r[x] === v);
        } else if (x && typeof x === 'object') {
          for (const [k, val] of Object.entries(x as Fila)) conds.push((r) => r[k] === val);
        }
        return qb;
      },
      whereNull(c: string) { conds.push((r) => r[c] == null); return qb; },
      async first() {
        if (tabla === 'logistics.drivers' && gancho) { const g = gancho; gancho = undefined; await g(); }
        const filas = tabla === 'logistics.delivery_guides' ? [b.guia]
          : tabla === 'logistics.shipments' ? [b.embarque]
            : tabla === 'logistics.drivers' ? Object.values(b.padron) : [];
        const f = filas.find((r) => conds.every((c) => c(r)));
        return f ? { ...f } : undefined;
      },
      async select() { return tabla === 'logistics.config_finance' ? TARIFAS : []; },
      update(patch: Fila) {
        return {
          returning: async () => {
            if (tabla !== 'logistics.delivery_guides' || !conds.every((c) => c(b.guia))) return [];
            const cambios = Object.fromEntries(Object.entries(patch).filter(([k]) => k !== 'updated_at' && k !== 'crew_saved_at'));
            Object.assign(b.guia, cambios, 'crew_saved_at' in patch ? { crew_saved_at: '2026-12-30T08:00:00Z' } : {});
            b.escrituras.push({ quien, driver_id: cambios['driver_id'], driver_commission: cambios['driver_commission'] });
            return [{ ...b.guia, crew_saved_at: new Date('2026-12-30T08:00:00Z') }];
          },
        };
      },
    };
    return qb;
  }) as unknown as { (tabla: string): unknown; fn: { now: () => string } };
  trx.fn = { now: () => 'now()' };
  return trx;
}

function servicio(b: Base, quien: string, o: { erp?: unknown; antesDelPadron?: () => Promise<void> } = {}) {
  const tk = { run: async (fn: (t: unknown) => unknown) => fn(trxDe(b, quien, o.antesDelPadron)) };
  const ctx = { get: () => ({ tenantId: '00000000-0000-0000-0000-00000000d01c', userId: quien }), requireTenantId: () => '00000000-0000-0000-0000-00000000d01c' };
  const erp = o.erp ?? { nuevoEmbarque: async () => HOJA };
  return new LogisticsGuidesService(tk as never, ctx as never, erp as never);
}

/** La otra persona (B) cambia al chofer a OTRO con «tripulación al salir». */
const bCambiaAlChofer = (b: Base) => servicio(b, PERSONA_B).guardarTripulacion(GID, { driver_id: OTRO, helper1_id: null, helper2_id: null });

describe('[EMB.SIN-TRIPULACION] cambiar al chofer: quien guarda después no pisa el cambio de otra persona', () => {
  it('NEGATIVA: A completa sin tocar al chofer; mientras se lee Kepler, B lo cambia. A recibe 409 y la guía se queda con el de B', async () => {
    const b = base();
    const erp = { nuevoEmbarque: async () => { await bCambiaAlChofer(b); return HOJA; } };
    const a = servicio(b, PERSONA_A, { erp }).complete(GID, { helper1_id: AYUDANTE, helper2_id: null, ...HORARIO });
    await expect(a).rejects.toThrow(ConflictException);
    await expect(a).rejects.toThrow(CAMBIO_DE_CHOFER);
    expect(b.guia['driver_id']).toBe(OTRO);
    expect(b.guia['driver_commission']).toBeUndefined();
    expect(b.escrituras.map((e) => [e.quien, e.driver_id])).toEqual([[PERSONA_B, OTRO]]);
  });

  it('NEGATIVA: A guarda sólo los ayudantes; después de que A leyó la guía, B cambia al chofer. A recibe 409', async () => {
    const b = base();
    const a = servicio(b, PERSONA_A, { antesDelPadron: async () => { await bCambiaAlChofer(b); } })
      .guardarTripulacion(GID, { helper1_id: AYUDANTE, helper2_id: null });
    await expect(a).rejects.toThrow(CAMBIO_DE_CHOFER);
    expect(b.guia['driver_id']).toBe(OTRO);
    expect(b.guia['helper1_id']).toBeNull();
    expect(b.escrituras.map((e) => [e.quien, e.driver_id])).toEqual([[PERSONA_B, OTRO]]);
  });

  it('NEGATIVA: la guía no tenía chofer; A completa eligiendo a uno y B puso a otro en medio. A recibe 409', async () => {
    const b = base({ driver_id: null });
    const erp = { nuevoEmbarque: async () => { await bCambiaAlChofer(b); return HOJA; } };
    const a = servicio(b, PERSONA_A, { erp }).complete(GID, { driver_id: ELEGIDO, helper1_id: null, helper2_id: null, ...HORARIO });
    await expect(a).rejects.toThrow(CAMBIO_DE_CHOFER);
    expect(b.guia['driver_id']).toBe(OTRO);
    expect(b.escrituras).toHaveLength(1);
  });

  it('CONTROL: si en medio B captura el horario (completa), A recibe el aviso de siempre, no el del chofer', async () => {
    const b = base();
    const erp = {
      nuevoEmbarque: async () => {
        await servicio(b, PERSONA_B).complete(GID, { helper1_id: null, helper2_id: null, ...HORARIO });
        return HOJA;
      },
    };
    const a = servicio(b, PERSONA_A, { erp }).complete(GID, { helper1_id: AYUDANTE, helper2_id: null, ...HORARIO });
    await expect(a).rejects.toThrow(/Otra persona acaba de completar esta guía/);
    expect(b.escrituras.map((e) => e.quien)).toEqual([PERSONA_B]);
  });

  it('CONTROL: si en medio B completa con otro chofer, manda el horario: A recibe el aviso de que ya se completó', async () => {
    const b = base();
    const erp = {
      nuevoEmbarque: async () => {
        await servicio(b, PERSONA_B).complete(GID, { driver_id: OTRO, helper1_id: null, helper2_id: null, ...HORARIO });
        return HOJA;
      },
    };
    const a = servicio(b, PERSONA_A, { erp }).complete(GID, { helper1_id: AYUDANTE, helper2_id: null, ...HORARIO });
    await expect(a).rejects.toThrow(/Otra persona acaba de completar esta guía/);
    expect(b.guia['driver_id']).toBe(OTRO);
    expect(b.escrituras.map((e) => [e.quien, e.driver_id])).toEqual([[PERSONA_B, OTRO]]);
  });

  it('CONTROL: sin nadie en medio, completar y guardar al salir escriben, también cambiando al chofer o poniéndolo en una guía sin chofer', async () => {
    const b1 = base();
    await servicio(b1, PERSONA_A).complete(GID, { helper1_id: AYUDANTE, helper2_id: null, ...HORARIO });
    expect(b1.escrituras).toEqual([{ quien: PERSONA_A, driver_id: LEIDO, driver_commission: 90 }]);

    const b2 = base();
    await servicio(b2, PERSONA_A).guardarTripulacion(GID, { driver_id: ELEGIDO, helper1_id: AYUDANTE, helper2_id: null });
    expect(b2.guia['driver_id']).toBe(ELEGIDO);

    const b3 = base({ driver_id: null });
    await servicio(b3, PERSONA_A).complete(GID, { driver_id: ELEGIDO, helper1_id: null, helper2_id: null, ...HORARIO });
    expect(b3.escrituras).toEqual([{ quien: PERSONA_A, driver_id: ELEGIDO, driver_commission: 90 }]);
  });
});
