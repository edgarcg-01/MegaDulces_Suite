/**
 * `[MCP.82]` La vendedora lleva UNA guía por sucursal y día aunque sus pedidos sean de varias rutas; el repartidor sigue
 * en una por ruta (D12). Contra Postgres REAL como `app_runtime` (RLS), en una transacción que se revierte.
 *
 * ⛔ Sólo con `TP_IT_DB` local que no sea prod (`system_identifier`). Sin la variable se salta y lo dice.
 */
import knexFactory, { type Knex } from 'knex';
import { baseRealDisponible } from '@megadulces/contracts/testing/suite-contra-base-real';
import { PresaleControlService } from './presale-control.service';
import { LoadGuideService, type QuienPide } from './load-guide.service';

const URL = process.env.TP_IT_DB ?? '';
const PROD_SYSTEM_ID = '7688376744939610156';
const M = '00000000-0000-0000-0000-00000000d01c';
const suite = baseRealDisponible('la guía única del día no se ejerce', '[MCP.82]').medir ? describe : describe.skip;
const VENDEDORA: QuienPide = { repartidor: false, god: false };
const REPARTIDOR: QuienPide = { repartidor: true, god: false };

suite('[MCP.82] una guía por sucursal y día para la vendedora (Postgres real, transacción revertida)', () => {
  let knex: Knex;
  let trx: Knex.Transaction;
  const u = { v1: '', v2: '', caja: '' };
  const p: Record<string, string> = {};
  const tk = { run: <T>(fn: (t: Knex.Transaction) => Promise<T>) => trx.transaction((sp) => fn(sp)) };
  const scope = { readParam: async () => null, warehouseIds: async () => null, current: async () => ({}), assertCanWrite: async () => undefined };
  const ctx = (userId: string) => ({ requireTenantId: () => M, get: () => ({ tenantId: M, userId }) });
  const pdf = { renderPdf: async () => Buffer.from('%PDF-sim'), renderRollo: async () => Buffer.from('%PDF-sim') };
  const guias = (userId: string) =>
    new LoadGuideService(tk as never, ctx(userId) as never, scope as never, new PresaleControlService(tk as never, ctx(userId) as never, scope as never), pdf as never);
  const abiertas = (r: { mine: Array<{ status: string; sales_route: string; id: string; orders: unknown[] }> }) => r.mine.filter((g) => g.status === 'abierta');

  beforeAll(async () => {
    knex = knexFactory({ client: 'pg', connection: URL, pool: { min: 1, max: 1 } });
    const { rows } = await knex.raw('SELECT system_identifier::text AS id FROM pg_control_system()');
    if (rows[0].id === PROD_SYSTEM_ID) throw new Error('TP_IT_DB es PRODUCCIÓN. Me niego.');
    trx = await knex.transaction();
    await trx.raw(`SELECT set_config('app.tenant_id', ?, true)`, [M]);
    const hoy = (await trx.raw(`SELECT to_char((now() AT TIME ZONE 'America/Mexico_City')::date, 'YYYY-MM-DD') AS d`)).rows[0].d;
    // Personas nuevas: así no se cruzan con guías que ya tenga la base local.
    for (const k of ['v1', 'v2', 'caja'] as const) {
      const [x] = await trx('identity.users').insert({ tenant_id: M, username: `mcp82_${k}`, nombre: `MCP82 ${k}`, password_hash: 'x', role_name: 'vendedor_ruta', activo: true }).returning('id');
      u[k] = x.id;
    }
    const w = (await trx('commercial.warehouses').where({ tenant_id: M, kepler_code: '01' }).first('id'))
      ?? (await trx('commercial.warehouses').insert({ tenant_id: M, code: 'MCP82', name: 'MCP82 01', kepler_code: '01' }).returning('id'))[0];
    const crear = async (k: string, n: number, ruta: string | null, vendedor: string) => {
      const [c] = await trx('commercial.customers').insert({ tenant_id: M, code: `K01-9820${n}`, name: `MCP82 ${k}`, erp_customer_code: `9820${n}`, erp_source_branch: '01', sales_route: ruta }).returning('id');
      const [o] = await trx('commercial.orders').insert({
        tenant_id: M, code: `PD-2026-9820${n}`, customer_id: c.id, user_id: vendedor, warehouse_id: w.id, status: 'confirmed', delivery_type: 'route', total: 100, requested_delivery_date: hoy,
      }).returning('id');
      p[k] = o.id;
    };
    await crear('A', 1, 'RUTA A', u.v1);
    await crear('B', 2, 'RUTA B', u.v1);
    await crear('C', 3, null, u.v1);
    await crear('D', 4, 'RUTA D', u.v1);
    await crear('E', 5, 'RUTA A', u.v2);
    await crear('F', 6, 'RUTA B', u.v2);
    await trx.raw('SET LOCAL ROLE app_runtime');
  }, 240_000);

  afterAll(async () => {
    if (trx && !trx.isCompleted()) await trx.rollback();
    await knex?.destroy();
  });

  it('dos rutas a la vez y otra después caen en la misma guía, y el rótulo dice las tres', async () => {
    const r1 = abiertas(await guias(u.v1).cargar([p.A, p.B], {}, VENDEDORA));
    expect(r1).toHaveLength(1);
    expect(r1[0].sales_route).toBe('RUTA A, RUTA B');
    const r2 = abiertas(await guias(u.v1).cargar([p.C], {}, VENDEDORA));
    expect(r2.map((g) => g.id)).toEqual([r1[0].id]);
    expect(r2[0].sales_route).toBe('RUTA A, RUTA B, SIN RUTA');
    expect(r2[0].orders).toHaveLength(3);
  });

  it('al quitar un pedido, el rótulo deja de decir su ruta', async () => {
    const [g] = abiertas(await guias(u.v1).descargar(p.B, {}, VENDEDORA));
    expect(g.sales_route).toBe('RUTA A, SIN RUTA');
  });

  it('ya impresa no se toca: lo que lleve después va en otra guía', async () => {
    const [g] = abiertas(await guias(u.v1).campo({}, VENDEDORA));
    await guias(u.caja).imprimir(g.id, {}, { repartidor: false, god: false });
    const otra = abiertas(await guias(u.v1).cargar([p.D], {}, VENDEDORA));
    expect(otra).toHaveLength(1);
    expect(otra[0].id).not.toBe(g.id);
    expect(otra[0].sales_route).toBe('RUTA D');
  });

  it('con dos guías abiertas de antes (una por ruta), usa la de esa ruta', async () => {
    const [d] = abiertas(await guias(u.v1).campo({}, VENDEDORA));
    await trx('commercial.load_guides').insert({
      tenant_id: M, folio: 'GDC-MCP82-B', rider_user_id: u.v1, branch: '01', sales_route: 'RUTA B',
      business_date: trx('commercial.load_guides').where({ id: d.id }).select('business_date'), created_by: u.v1, updated_by: u.v1,
    });
    const r = abiertas(await guias(u.v1).cargar([p.B], {}, VENDEDORA));
    expect(r.find((g) => g.sales_route === 'RUTA B')?.orders).toHaveLength(1);
    expect(r).toHaveLength(2);
  });

  it('el repartidor sigue con una guía por ruta', async () => {
    const r = abiertas(await guias(u.v2).cargar([p.E, p.F], {}, REPARTIDOR));
    expect(r.map((g) => g.sales_route).sort()).toEqual(['RUTA A', 'RUTA B']);
  });
});
