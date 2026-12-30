import { LogisticsShipmentsService } from './logistics-shipments.service';
import { LogisticsGuidesService } from '../logistics-guides/logistics-guides.service';
import { ParadaKepler, resumirViaje, tipoDeViaje } from '../logistics-erp-shipments/nuevo-embarque.logic';

/**
 * [EMB.SIN-TRIPULACION] El embarque que nace de «Nuevo embarque» (una guía de Kepler) nace SIN
 * tripulación: ni el chofer que escribió Kepler (c84, casado con el padrón) ni ayudantes. La pone
 * Logística después, con la tripulación de la guía (POST /guides/:id/tripulacion).
 *
 * Lo que decide algo y por eso se prueba:
 *   · NEGATIVA: con un chofer de Kepler que sí está en el padrón, la guía nace con chofer y
 *     ayudantes en null, y nada del chofer de Kepler se copia a ningún renglón;
 *   · NEGATIVA: sobre esa guía, Logística elige a OTRO chofer y dos ayudantes, y se guardan;
 *   · CONTROL: la tripulación de una guía sin chofer se guarda completa (el camino que ya existía).
 */

const PARADAS: ParadaKepler[] = [
  { serie: 1, folio: '0001052', cliente_code: 'C3098', destino_nombre: 'ABARROTES', ruta_clave: 'R0057', ruta_nombre: 'JIQUILPAN', orden_visita: 2, total: 54468.36, cajas: 67, sueltos: 0 },
  { serie: 1, folio: '0001051', cliente_code: 'C3051', destino_nombre: 'DULCERIA', ruta_clave: 'R0041', ruta_nombre: 'SANTAGIO TANGAMNADAPIO', orden_visita: 1, total: 12054.93, cajas: 10, sueltos: 6 },
];

/** El chofer que Kepler escribió en la guía (c84), ya casado con el padrón de la Suite. */
const CHOFER_DE_KEPLER = 'bbbbbbbb-0000-4000-8000-000000000017';
/** A quien Logística pone de chofer después: otra persona. */
const CHOFER_DE_LOGISTICA = 'aaaaaaaa-0000-4000-8000-000000000001';
const AYUDANTE_1 = 'aaaaaaaa-0000-4000-8000-000000000002';
const AYUDANTE_2 = 'aaaaaaaa-0000-4000-8000-000000000003';
const GID = 'a1aaaaaa-0000-4000-8000-000000000009';
const USUARIO = 'cccccccc-0000-4000-8000-000000000001';

/** La hoja que arma `ErpShipmentsService.nuevoEmbarque` cuando Kepler SÍ trae chofer del padrón. */
function hojaConChoferDeKepler() {
  return {
    viaje: { fecha: '2026-10-03', sucursal_nombre: 'Sucursal Canindo', tipo: tipoDeViaje(PARADAS) },
    unidad: { vehicle_id: 'aaaaaaaa-0000-4000-8000-000000000017' },
    chofer: {
      kepler_code: '00017', nombre: 'CHOFER QUE ESCRIBIO KEPLER', metodo: 'exacto', asignado_a_la_unidad: null,
      driver_id: CHOFER_DE_KEPLER, en_suite: true, falta: false, motivo: null,
    },
    comision: {
      driver: 98.04, helper: 57.76, sin_tarifa: [],
      ruta_usada: { clave: 'R0057', nombre: 'JIQUILPAN', route_id: 'cccccccc-0000-4000-8000-000000000041' },
    },
    resumen: resumirViaje(PARADAS),
    paradas: PARADAS,
    tomado: null,
  };
}

/** Doble de knex para `createFromKepler`: anota lo que se inserta en cada tabla. */
function dobleDeEmbarques() {
  const inserts: Record<string, any[]> = {};
  let folio = 0;
  const trx: any = (tabla: string) => ({
    insert: (rows: any) => ({
      returning: async () => {
        (inserts[tabla] ??= []).push(rows);
        return [{ ...(Array.isArray(rows) ? rows[0] : rows), id: `${tabla}-id` }];
      },
      then: (ok: any) => { (inserts[tabla] ??= []).push(rows); return Promise.resolve(ok?.()); },
    }),
  });
  trx.raw = (sql: string) => ({ sql, then: (ok: any) => Promise.resolve(ok({ rows: [{ current_value: ++folio }] })) });
  const tk: any = { run: async (fn: any) => fn(trx) };
  const ctx: any = { requireTenantId: () => '00000000-0000-0000-0000-00000000d01c' };
  const erp: any = { nuevoEmbarque: async () => hojaConChoferDeKepler() };
  return { svc: new LogisticsShipmentsService(tk, ctx, {} as any, erp), inserts };
}

/** Doble de knex para `guardarTripulacion`: la guía guardada es la que se le pasa. */
function dobleDeGuias(guia: Record<string, unknown>) {
  const updates: any[] = [];
  const filas: Record<string, unknown> = {
    'logistics.delivery_guides': guia,
    'logistics.shipments': { id: guia['shipment_id'], status: 'programado' },
    'logistics.drivers': { id: 'x', full_name: 'PRUEBA UNO', active: true, status: 'activo' },
  };
  const trx: any = (tabla: string) => {
    const b: any = {
      where: (x: unknown) => { if (typeof x === 'function') x({ whereNull: () => ({ orWhereNull: () => b }) }); return b; },
      whereNull: () => b,
      first: async () => filas[tabla],
      update: (row: any) => ({
        returning: async () => {
          updates.push(row);
          return [{ id: guia['id'], number: guia['number'], ...row, crew_saved_at: new Date('2026-12-29T14:05:00Z') }];
        },
      }),
    };
    return b;
  };
  trx.fn = { now: () => 'now()' };
  const tk: any = { run: async (fn: any) => fn(trx) };
  const ctx: any = { get: () => ({ tenantId: '00000000-0000-0000-0000-00000000d01c', userId: USUARIO }) };
  const erp: any = { nuevoEmbarque: async () => { throw new Error('guardar la tripulación no lee Kepler'); } };
  return { svc: new LogisticsGuidesService(tk, ctx, erp), updates };
}

/** Todos los valores de un renglón insertado (o de una lista de renglones), para buscar copias. */
const valoresDe = (x: unknown): unknown[] => (Array.isArray(x) ? x.flatMap(valoresDe) : Object.values(x as object));

describe('[EMB.SIN-TRIPULACION] createFromKepler: la guía nace sin chofer ni ayudantes', () => {
  it('NEGATIVA: con chofer de Kepler en el padrón, la guía nace con chofer, ayudante 1 y ayudante 2 en null', async () => {
    const { svc, inserts } = dobleDeEmbarques();
    await svc.createFromKepler('06', '0001419', { delivery_type: 'route' });
    const [g] = inserts['logistics.delivery_guides'];
    // La llave va en el insert y vale null: no se deja al default ni se omite.
    expect(g).toHaveProperty('driver_id', null);
    expect(g).toHaveProperty('helper1_id', null);
    expect(g).toHaveProperty('helper2_id', null);
    // Sigue incompleta como siempre: sin horario ni montos.
    expect(g).toMatchObject({
      status: 'pendiente', departure_time: null, arrival_time: null,
      driver_commission: 0, helper1_commission: 0, helper2_commission: 0, per_diem_total: 0,
    });
  });

  it('NEGATIVA: nada del chofer de Kepler se copia al embarque, a la guía ni a sus destinatarios', async () => {
    const { svc, inserts } = dobleDeEmbarques();
    await svc.createFromKepler('06', '0001419', { delivery_type: 'route' });
    for (const tabla of ['logistics.shipments', 'logistics.delivery_guides', 'logistics.guide_recipients']) {
      expect(inserts[tabla]?.length, tabla).toBeGreaterThan(0);
      const valores = valoresDe(inserts[tabla]);
      expect(valores, tabla).not.toContain(CHOFER_DE_KEPLER);
      expect(valores, tabla).not.toContain('CHOFER QUE ESCRIBIO KEPLER');
    }
  });

  it('NEGATIVA: sobre la guía que nació, Logística pone a OTRO chofer y dos ayudantes, y se guardan', async () => {
    const { svc, inserts } = dobleDeEmbarques();
    await svc.createFromKepler('06', '0001419', { delivery_type: 'route' });
    const [nacida] = inserts['logistics.delivery_guides'];
    const guias = dobleDeGuias({ ...nacida, id: GID, shipment_id: 'e1' });
    const r = await guias.svc.guardarTripulacion(GID, {
      driver_id: CHOFER_DE_LOGISTICA, helper1_id: AYUDANTE_1, helper2_id: AYUDANTE_2,
    });
    expect(guias.updates).toHaveLength(1);
    expect(guias.updates[0]).toMatchObject({ driver_id: CHOFER_DE_LOGISTICA, helper1_id: AYUDANTE_1, helper2_id: AYUDANTE_2 });
    expect(r).toMatchObject({ driver_id: CHOFER_DE_LOGISTICA, helper1_id: AYUDANTE_1, helper2_id: AYUDANTE_2 });
  });
});

describe('[EMB.SIN-TRIPULACION] CONTROL: la tripulación de la guía sigue guardando chofer y ayudantes', () => {
  it('una guía sin chofer recibe chofer, ayudante 1 y ayudante 2, con cuándo y quién', async () => {
    const guias = dobleDeGuias({
      id: GID, number: 'GUIA-2026-00045', status: 'pendiente', shipment_id: 'e1',
      driver_id: null, departure_time: null, arrival_time: null,
    });
    await guias.svc.guardarTripulacion(GID, { driver_id: CHOFER_DE_LOGISTICA, helper1_id: AYUDANTE_1, helper2_id: AYUDANTE_2 });
    expect(guias.updates[0]).toEqual({
      driver_id: CHOFER_DE_LOGISTICA, helper1_id: AYUDANTE_1, helper2_id: AYUDANTE_2,
      crew_saved_at: 'now()', crew_saved_by: USUARIO, updated_at: 'now()',
    });
  });

  it('sin chofer no se guarda: la guía sigue esperando a Logística', async () => {
    const guias = dobleDeGuias({
      id: GID, number: 'GUIA-2026-00045', status: 'pendiente', shipment_id: 'e1',
      driver_id: null, departure_time: null, arrival_time: null,
    });
    await expect(guias.svc.guardarTripulacion(GID, { helper1_id: AYUDANTE_1, helper2_id: null })).rejects.toThrow('Elige al chofer.');
    expect(guias.updates).toHaveLength(0);
  });
});
