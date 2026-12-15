/**
 * `[GP.14.2]` Prueba de INTEGRACIÓN: «En posición» y «Cargado» en la consola salen de lo que el piso REGISTRÓ con la
 * pieza real de embarque (`EmbarqueCargaService`: acomodar, asignar, escanear, deshacer) y se leen con la consulta
 * real del Tablero (`WarehouseOrdersService`: hechos de piso + la etapa de UNA función), contra Postgres real, como
 * el rol de la app (`app_runtime`, con RLS) y no como superusuario (ley 8).
 *
 * ⛔ Sólo corre con `TP_IT_DB` apuntando a una base LOCAL que NO sea prod (se compara el `system_identifier`). Sin la
 * variable se salta y lo DICE. TODO dentro de una transacción que se revierte.
 *
 * Lo que NO cubre: la cabecera de Kepler (`kepler_ods.kdm1`) no se lee aquí; la fila se arma con su estatus a mano
 * (CHECADO), igual que la arma la consulta de la lista. La consulta de la lista contra el ODS no cambió en GP.14.2.
 */
import { createRequire } from 'node:module';
import { resolve as resolvePath } from 'node:path';
import knexFactory, { type Knex } from 'knex';
import { codigoDeBulto, type ParadaDePedido, type WarehouseOrderRow } from '@megadulces/contracts';
import { EmbarqueCargaService } from '../commercial-picking/embarque-carga.service';
import { WarehouseOrdersService } from './warehouse-orders.service';

const URL = process.env.TP_IT_DB ?? '';
const PROD_SYSTEM_ID = '7688376744939610156';
const M = '00000000-0000-0000-0000-00000000d01c';
const OTRO_TENANT = '00000000-0000-0000-0000-0000000e0e0e';
const MIG = (f: string) => `../../../../../database/migrations-newdb/${f}`;
const MIGS = {
  ub1: MIG('20261008012049_ub1_ubicaciones_catalogo.js'),
  ub2: MIG('20261008040747_ub2_ubicaciones_captura_masiva.js'),
  ub3: MIG('20261010030108_ub3_ubicaciones_asignaciones.js'),
  gp111: MIG('20261120112959_gp11_1_carretas_en_catalogo.js'),
  gp112: MIG('20261120113241_gp11_2_ocupacion_de_carretas.js'),
  waves: MIG('20260917140000_picking_waves.js'),
  gp4: MIG('20261008143820_gp4_checado.js'),
  gp14: MIG('20261214155907_gp14_posiciones_de_embarque.js'),
  gp151: MIG('20261214155908_gp15_1_estibas_de_la_unidad.js'),
  gp15: MIG('20261214155909_gp15_carga_de_la_unidad.js'),
};
async function migUp(rel: string, trx: Knex.Transaction): Promise<void> {
  const m = createRequire(__filename)(resolvePath(__dirname, rel)) as { up: (k: Knex) => Promise<void> };
  await m.up(trx);
}

const local = /@(localhost|127\.0\.0\.1):\d+\//.test(URL);
const suite = URL && local ? describe : describe.skip;
if (!URL) console.log('[GP.14.2] NO MEDIDO: sin TP_IT_DB la prueba de integración de «En posición» en la consola no corre.');

const SUC = '97';
const P1 = 'UD4001-0099201';
const P2 = 'UD4001-0099202';
const P3 = 'UD4001-0099203';
const FOLIO = (code: string) => code.slice(-7);

type Piso = unknown;
interface Privado {
  pisoKepler: (trx: Knex.Transaction, desde: string) => Promise<Piso & { embarqueMedido: boolean }>;
  aFila: (r: unknown, reloj: { fecha: string; minutos: number }, piso: Piso) => WarehouseOrderRow;
}

/** La fila de la consola de un pedido de Kepler CHECADO, con los hechos de piso que lee el servicio. */
async function filaDe(wo: WarehouseOrdersService, trx: Knex.Transaction, code: string, estatus = 'CHECADO'): Promise<WarehouseOrderRow> {
  const p = wo as unknown as Privado;
  const piso = await p.pisoKepler(trx, '2026-01-01');
  const crudo = {
    sucursal: SUC, serie: 1, folio: FOLIO(code), fecha: '2026-12-14', hora: '09:00', origen: 'TELEMARK', estatus,
    estatus_kepler: estatus, cliente_code: null, destino_nombre: null, destino_ciudad: null, vendedor_code: null,
    vendedor_nombre: null, renglones: 1, volumen: [], importe: 1, guia: null, transporte: null, chofer: null,
    resp_surtido: null, resp_checado: null, resp_embarque: null,
  };
  return p.aFila(crudo, { fecha: '2026-12-14', minutos: 600 }, piso);
}

suite('[GP.14.2] «En posición» y «Cargado» en la consola, contra Postgres real como app_runtime (transacción revertida)', () => {
  let knex: Knex;
  let trx: Knex.Transaction;
  let emb: EmbarqueCargaService;
  let wo: WarehouseOrdersService;
  const ids: Record<string, string> = {};
  /** La fila de P1 ANTES de aplicar las migraciones de GP.14/GP.15 (si la base local no las traía). */
  let sinTablas: WarehouseOrderRow | null = null;
  let sinTablasMedido: boolean | null = null;

  beforeAll(async () => {
    knex = knexFactory({ client: 'pg', connection: URL, pool: { min: 1, max: 1 } });
    const { rows } = await knex.raw('SELECT system_identifier::text AS id FROM pg_control_system()');
    if (rows[0].id === PROD_SYSTEM_ID) throw new Error('TP_IT_DB es PRODUCCIÓN. Me niego.');
    trx = await knex.transaction();
    await trx.raw(`SELECT set_config('app.tenant_id', ?, true)`, [M]);
    const existe = async (obj: string) => !!(await trx.raw('SELECT to_regclass(?) AS r', [obj])).rows[0].r;
    if (!(await trx.schema.withSchema('commercial').hasColumn('warehouse_bins', 'familia'))) await migUp(MIGS.ub1, trx);
    if (!(await existe('commercial.location_capture_batches'))) await migUp(MIGS.ub2, trx);
    if (!(await existe('commercial.bin_assignments'))) await migUp(MIGS.ub3, trx);
    await migUp(MIGS.gp111, trx);
    await migUp(MIGS.gp112, trx);
    if (!(await existe('commercial.picking_waves'))) await migUp(MIGS.waves, trx);
    if (!(await existe('commercial.order_checks'))) await migUp(MIGS.gp4, trx);
    if (!(await trx.schema.withSchema('commercial').hasColumn('wave_orders', 'kepler_folio'))) {
      throw new Error('NO MEDIDO: la base local no trae wave_orders.kepler_* (migración 20261007260100).');
    }
    await trx.raw(`ALTER TABLE logistics.vehicles ADD COLUMN IF NOT EXISTS economic_number varchar(30)`);
    await trx.raw(`ALTER TABLE logistics.vehicles ADD COLUMN IF NOT EXISTS kepler_code varchar(20)`);

    const users = (await trx.raw(`SELECT id FROM identity.users WHERE tenant_id = ? AND deleted_at IS NULL ORDER BY created_at LIMIT 1`, [M])).rows as Array<{ id: string }>;
    if (!users.length) throw new Error('NO MEDIDO: la base local necesita un usuario del tenant.');
    ids['yo'] = users[0].id;

    const [w] = await trx('commercial.warehouses').insert({ tenant_id: M, code: SUC, name: 'GPIT sucursal', kepler_code: SUC }).returning('id');
    ids['w'] = w.id;
    const [wave] = await trx('commercial.picking_waves').insert({ tenant_id: M, code: 'GPIT-W142', warehouse_id: ids['w'], status: 'surtida' }).returning('id');
    const checado = async (code: string, st: 'checado' | 'en_checado') => {
      // El id del pedido de Kepler se deriva de su llave (CHECK `wave_orders_kepler_id_derivado`).
      const orderId = (await trx.raw(`SELECT md5('kepler/UD40/' || ? || '/' || ? || '/' || ?)::uuid AS u`, [SUC, 1, FOLIO(code)])).rows[0].u as string;
      // La ola de Kepler: es lo que hace que la consola conozca el pedido en el piso (PISO_KEPLER_SQL).
      await trx('commercial.wave_orders').insert({
        tenant_id: M, wave_id: wave.id, order_id: orderId, stage: 'surtido', source: 'kepler',
        kepler_sucursal: SUC, kepler_serie: 1, kepler_folio: FOLIO(code),
      });
      const [c] = await trx('commercial.order_checks')
        .insert({
          tenant_id: M, warehouse_id: ids['w'], wave_id: wave.id, order_id: orderId, order_code: code, kepler_sucursal: SUC, kepler_serie: 1,
          kepler_folio: FOLIO(code), destino_nombre: 'GPIT destino', status: st, assigned_to: ids['yo'],
          finished_at: st === 'checado' ? trx.fn.now() : null,
        })
        .returning('id');
      const [l] = await trx('commercial.order_check_lines')
        .insert({ tenant_id: M, check_id: c.id, product_id: orderId, sku: 'GPIT1', product_name: 'GPIT producto', qty_expected: 24 })
        .returning('id');
      // Un bulto: una caja cerrada.
      await trx('commercial.check_scans').insert({ tenant_id: M, check_id: c.id, line_id: l.id, code: 'X', unidad: 'CJA', factor: 24, qty_units: 1, qty_base: 24, kind: 'mayor' });
      return c.id as string;
    };
    ids['c1'] = await checado(P1, 'checado');
    ids['c2'] = await checado(P2, 'checado');
    ids['c3'] = await checado(P3, 'en_checado');

    const tk = { run: <T>(fn: (t: Knex.Transaction) => Promise<T>) => trx.transaction((sp) => fn(sp)) };
    const tenantCtx = { requireTenantId: () => M, get: () => ({ tenantId: M, userId: ids['yo'] }) };
    const scope = { current: async () => ({}), intersect: () => null, assertCanWrite: async () => undefined };
    const consola = { almacenes: async () => [] };
    const paradas = {
      paradasDePedidos: async (codes: string[]): Promise<ParadaDePedido[]> =>
        codes.map((c) => ({ order_code: c, sucursal: SUC, unidad: '921', parada: 1, ruta: 'R1', fuente: 'kepler_pedido' as const })),
    };
    emb = new EmbarqueCargaService(tk as never, tenantCtx as never, scope as never, consola as never, paradas);
    wo = new WarehouseOrdersService(tk as never, tenantCtx as never, scope as never);

    // Sin las tablas de GP.14/GP.15 (como prod hasta que se apliquen): como la app, en un savepoint que se revierte.
    if (!(await existe('commercial.staging_placements'))) {
      await trx
        .transaction(async (sp) => {
          await sp.raw('SET LOCAL ROLE app_runtime');
          sinTablasMedido = (await (wo as unknown as Privado).pisoKepler(sp, '2026-01-01')).embarqueMedido;
          sinTablas = await filaDe(wo, sp, P1);
          throw new Error('revertir');
        })
        .catch((e: Error) => { if (e.message !== 'revertir') throw e; });
    } else {
      console.log('[GP.14.2] NO MEDIDO aquí: la base local ya traía staging_placements; el camino «sin tablas» no se ejerce.');
    }

    await migUp(MIGS.gp14, trx);
    await migUp(MIGS.gp151, trx);
    await migUp(MIGS.gp15, trx);
    await emb.altaPosiciones({ warehouse_id: ids['w'], desde: 1, hasta: 3 });
    const [v1] = await trx('logistics.vehicles')
      .insert({ tenant_id: M, plate: 'GPIT201', economic_number: '921', kepler_code: '00921', estibas: 4, status: 'disponible' })
      .returning('id');
    ids['v1'] = v1.id;

    // De aquí en adelante, como la app: RLS vigente (FORCE) y sin privilegios de superusuario.
    await trx.raw('SET LOCAL ROLE app_runtime');
  }, 180_000);

  afterAll(async () => {
    if (trx && !trx.isCompleted()) await trx.rollback();
    if (knex) await knex.destroy();
  });

  const codigo = (orderCode: string) => codigoDeBulto(orderCode, 'C', 1);

  it('sin las tablas de posiciones: la etapa sigue «checado» y `posiciones` va AUSENTE (NO MEDIDO), no vacía', () => {
    if (sinTablasMedido === null) return; // ya lo dijo el beforeAll
    expect(sinTablasMedido).toBe(false);
    expect(sinTablas?.etapa).toBe('checado');
    expect(sinTablas && 'posiciones' in sinTablas).toBe(false);
  });

  it('checado sin acomodar: «checado» y ninguna posición (vacío medido)', async () => {
    const f = await filaDe(wo, trx, P1);
    expect(f).toMatchObject({ etapa: 'checado', etapa_fuente: 'kepler', desfase: null, posiciones: [] });
  });

  it('⭐ acomodado con la pieza real de embarque: «en_posicion», del piso, con su código', async () => {
    expect((await emb.acomodar({ warehouse_id: ids['w'], posicion: 'E02', codigo: codigo(P1) })).resultado).toBe('acomodado');
    expect(await filaDe(wo, trx, P1)).toMatchObject({ etapa: 'en_posicion', etapa_fuente: 'piso', desfase: null, posiciones: ['E02'] });
    // Se mueve: la consola dice dónde está AHORA, no dónde estuvo.
    expect((await emb.acomodar({ warehouse_id: ids['w'], posicion: 'E03', codigo: codigo(P1) })).resultado).toBe('movido');
    expect((await filaDe(wo, trx, P1)).posiciones).toEqual(['E03']);
  });

  it('NEGATIVA: un checado abierto no se acomoda y la consola no lo pone «en posición»', async () => {
    expect((await emb.acomodar({ warehouse_id: ids['w'], posicion: 'E01', codigo: codigo(P3) })).resultado).toBe('sin_checar');
    expect(await filaDe(wo, trx, P3, 'SURTIDO')).toMatchObject({ etapa: 'checando', posiciones: [] });
  });

  it('⭐ subió completo a la unidad: «cargado» y ya no espera en posición; bajarlo lo saca de «cargado»', async () => {
    await emb.acomodar({ warehouse_id: ids['w'], posicion: 'E01', codigo: codigo(P2) });
    const carga = await emb.abrirCarga({ warehouse_id: ids['w'], vehicle_id: ids['v1'] });
    await emb.asignar(carga.id, { check_id: ids['c2'] });
    // Asignado pero sin subir: sigue en posición.
    expect((await filaDe(wo, trx, P2)).etapa).toBe('en_posicion');
    const r = await emb.escanear(carga.id, { codigo: codigo(P2), estiba: 1 });
    expect(r.resultado).toBe('cargado');
    expect(r.pedido_completo).toBe(P2);
    expect(await filaDe(wo, trx, P2)).toMatchObject({ etapa: 'cargado', etapa_fuente: 'piso', desfase: null, posiciones: [] });
    // Kepler ya EMBARCADO sobre lo cargado: embarcado y sin desfase.
    expect(await filaDe(wo, trx, P2, 'EMBARCADO')).toMatchObject({ etapa: 'embarcado', etapa_fuente: 'kepler', desfase: null });
    // Bajar el bulto: deja de estar completo arriba (no vuelve a su posición: ya salió de ella).
    const scan = (await trx.raw(`SELECT id FROM commercial.vehicle_load_scans WHERE check_id = ? AND undone_at IS NULL`, [ids['c2']])).rows[0].id as string;
    await emb.deshacer(carga.id, scan);
    expect(await filaDe(wo, trx, P2)).toMatchObject({ etapa: 'checado', posiciones: [] });
  });

  it('RLS: con otro tenant la consola no ve ni la ola ni las posiciones de éste', async () => {
    await trx
      .transaction(async (sp) => {
        await sp.raw(`SELECT set_config('app.tenant_id', ?, true)`, [OTRO_TENANT]);
        const f = await filaDe(wo, sp, P1);
        expect(f).toMatchObject({ etapa: 'checado', etapa_fuente: 'kepler', posiciones: [] });
        throw new Error('revertir');
      })
      .catch((e: Error) => { if (e.message !== 'revertir') throw e; });
    expect((await filaDe(wo, trx, P1)).posiciones).toEqual(['E03']);
  });
});
