/**
 * `[MCP.84]` La vendedora busca en SUS guías de cualquier día, por palabras. Contra Postgres REAL como `app_runtime`
 * (RLS), en una transacción que se revierte.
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
const suite = baseRealDisponible('el buscador de guías no se ejerce', '[MCP.84]').medir ? describe : describe.skip;
const VENDEDORA: QuienPide = { repartidor: false, god: false };

suite('[MCP.84] buscar mis guías (Postgres real, transacción revertida)', () => {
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
  const folios = async (q: string, quien = u.v1) => (await guias(quien).buscarMias(q)).data.map((g) => g.folio);

  beforeAll(async () => {
    knex = knexFactory({ client: 'pg', connection: URL, pool: { min: 1, max: 1 } });
    const { rows } = await knex.raw('SELECT system_identifier::text AS id FROM pg_control_system()');
    if (rows[0].id === PROD_SYSTEM_ID) throw new Error('TP_IT_DB es PRODUCCIÓN. Me niego.');
    trx = await knex.transaction();
    await trx.raw(`SELECT set_config('app.tenant_id', ?, true)`, [M]);
    const hoy = (await trx.raw(`SELECT to_char((now() AT TIME ZONE 'America/Mexico_City')::date, 'YYYY-MM-DD') AS d`)).rows[0].d;
    // Personas nuevas: así no se cruzan con guías que ya tenga la base local.
    for (const k of ['v1', 'v2', 'caja'] as const) {
      const [x] = await trx('identity.users').insert({ tenant_id: M, username: `mcp84_${k}`, nombre: `MCP84 ${k}`, password_hash: 'x', role_name: 'vendedor_ruta', activo: true }).returning('id');
      u[k] = x.id;
    }
    const w = (await trx('commercial.warehouses').where({ tenant_id: M, kepler_code: '01' }).first('id'))
      ?? (await trx('commercial.warehouses').insert({ tenant_id: M, code: 'MCP84', name: 'MCP84 01', kepler_code: '01' }).returning('id'))[0];
    const crear = async (k: string, n: number, ruta: string | null, vendedor: string) => {
      const [c] = await trx('commercial.customers').insert({ tenant_id: M, code: `K01-9840${n}`, name: `MCP84 ${k}`, erp_customer_code: `9840${n}`, erp_source_branch: '01', sales_route: ruta }).returning('id');
      const [o] = await trx('commercial.orders').insert({
        tenant_id: M, code: `PD-2026-9840${n}`, customer_id: c.id, user_id: vendedor, warehouse_id: w.id, status: 'confirmed', delivery_type: 'route', total: 100, requested_delivery_date: hoy,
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
    // Dos guías de v1 (la vieja, del 5 de marzo) y una de v2 con el mismo tipo de cliente.
    const poner = async (quien: string, ids: string[], folio: string, dia: string) => {
      const g = (await guias(quien).cargar(ids, {}, VENDEDORA)).mine.find((x) => x.status === 'abierta');
      if (!g) throw new Error('no se armó la guía ' + folio);
      await guias(u.caja).imprimir(g.id, {}, VENDEDORA);
      await trx('commercial.load_guides').where({ id: g.id }).update({ folio, business_date: dia });
    };
    await poner(u.v1, [p.A, p.B], 'GDC-MCP84-1', '2025-03-05');
    await poner(u.v1, [p.C], 'GDC-MCP84-2', hoy);
    await poner(u.v2, [p.E], 'GDC-MCP84-3', hoy);
  }, 240_000);

  afterAll(async () => {
    if (trx && !trx.isCompleted()) await trx.rollback();
    await knex?.destroy();
  });

  it('encuentra la de otro día por folio, cliente, pedido, ruta o fecha, con las palabras en cualquier orden', async () => {
    for (const q of ['mcp84-1', 'MCP84-1 gdc', '98401', 'b mcp84', 'PD-2026-98402', 'ruta mcp84-1', '5 mar', '5 de marzo', '5/3', 'márzo 2025', '05/03/2025'])
      expect(await folios(q), q).toEqual(['GDC-MCP84-1']);
  });

  it('la más reciente va primero y trae sus pedidos completos', async () => {
    const r = await guias(u.v1).buscarMias('gdc-mcp84');
    expect(r.data.map((g) => g.folio)).toEqual(['GDC-MCP84-2', 'GDC-MCP84-1']);
    expect(r.data[1].orders).toHaveLength(2);
    expect(r.truncated).toBe(false);
  });

  it('cada palabra tiene que estar: una que no aparece deja la lista vacía', async () => {
    expect(await folios('mcp84-1 zzqx')).toEqual([]);
    expect(await folios('gdc-mcp84 7')).toEqual([]);
  });

  it('nunca trae la guía de otra persona', async () => {
    expect(await folios('mcp84-3')).toEqual([]);
    expect(await folios('mcp84-3', u.v2)).toEqual(['GDC-MCP84-3']);
  });

  it('con menos de 2 letras o números no busca', async () => {
    await expect(guias(u.v1).buscarMias('a')).rejects.toThrow('al menos 2');
    await expect(guias(u.v1).buscarMias(undefined)).rejects.toThrow('al menos 2');
  });
});
