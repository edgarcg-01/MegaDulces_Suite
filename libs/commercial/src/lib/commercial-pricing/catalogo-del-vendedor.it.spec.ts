/**
 * `[MCP.75.2]` Contra Postgres REAL local (transacción que se revierte): qué deja fuera `soloLoQueElVendedorOfrece`, con un
 * producto por caso. Sólo con `TP_IT_DB` LOCAL que no sea prod (`system_identifier`). Sin base, se salta y lo dice (NO MEDIDO).
 */
import knexFactory, { type Knex } from 'knex';
import { baseRealDisponible } from '@megadulces/contracts/testing/suite-contra-base-real';

import { soloLoQueElVendedorOfrece } from './catalogo-del-vendedor';

const URL = process.env.TP_IT_DB ?? '';
const PROD_SYSTEM_ID = '7688376744939610156';
const M = '00000000-0000-0000-0000-00000000d01c';
const suite = baseRealDisponible('lo que el catálogo del vendedor deja fuera no se mide', '[MCP.75.2]').medir ? describe : describe.skip;

suite('[MCP.75.2] el catálogo del vendedor deja fuera lo desactivado, lo descontinuado y el fantasma con gemelo en la lista (Postgres real)', () => {
  let knex: Knex;
  let trx: Knex.Transaction;
  let lista = '';

  beforeAll(async () => {
    knex = knexFactory({ client: 'pg', connection: URL, pool: { min: 1, max: 1 } });
    const { rows } = await knex.raw('SELECT system_identifier::text AS id FROM pg_control_system()');
    if (rows[0].id === PROD_SYSTEM_ID) throw new Error('TP_IT_DB es PRODUCCIÓN. Me niego.');
    trx = await knex.transaction();
    await trx.raw(`SELECT set_config('app.tenant_id', ?, true)`, [M]);
    const marca = (await trx.raw('SELECT id FROM catalog.brands LIMIT 1')).rows[0]?.id;
    const [l] = await trx('commercial.price_lists').insert({ tenant_id: M, code: 'MCP75IT', name: 'MCP75IT' }).returning('id');
    const [otra] = await trx('commercial.price_lists').insert({ tenant_id: M, code: 'MCP75IT-OTRA', name: 'MCP75IT otra' }).returning('id');
    lista = l.id as string;

    const alta = async (nombre: string, extra: Record<string, unknown>, precioEn: string[] = [lista]) => {
      const [p] = await trx('catalog.products').insert({ tenant_id: M, brand_id: marca, nombre, ...extra }).returning('id');
      for (const pl of precioEn) await trx('commercial.product_prices').insert({ tenant_id: M, price_list_id: pl, product_id: p.id, price: 10 });
    };
    await alta('MCP75IT A BUENO', { sku: 'MCP75IT-A' });
    await alta('MCP75IT B APAGADO', { sku: 'MCP75IT-B', activo: false });
    await alta('* DESCONTINUADO MCP75IT C', { sku: 'MCP75IT-C' });
    await alta('MCP75IT D DESCONTINUADO SIN ASTERISCO', { sku: 'MCP75IT-D' });
    await alta('MCP75IT E VOLT', { sku: 'MCP75IT-E' });
    await alta('MCP75IT F VOLT FANTASMA', { sku: null, articulo: 'MCP75IT-E' });
    await alta('MCP75IT G GEMELO EN OTRA LISTA', { sku: 'MCP75IT-G' }, [otra.id as string]);
    await alta('MCP75IT H FANTASMA DE G', { sku: null, articulo: 'MCP75IT-G' });
    await alta('MCP75IT I FANTASMA SIN GEMELO', { sku: null, articulo: 'MCP75IT-Z' });
    await alta('MCP75IT J GEMELO BORRADO', { sku: 'MCP75IT-J', deleted_at: trx.fn.now() });
    await alta('MCP75IT K FANTASMA DE J', { sku: null, articulo: 'MCP75IT-J' });
  }, 120_000);

  afterAll(async () => {
    if (trx && !trx.isCompleted()) await trx.rollback();
    if (knex) await knex.destroy();
  });

  const leer = async (delVendedor: boolean): Promise<string[]> => {
    const q = trx('catalog.products as p')
      .join('commercial.product_prices as pp', function () {
        this.on('pp.product_id', '=', 'p.id').andOn('pp.tenant_id', '=', 'p.tenant_id').andOnVal('pp.price_list_id', lista).andOnNull('pp.deleted_at');
      })
      .whereNull('p.deleted_at')
      .where('p.nombre', 'like', '%MCP75IT%')
      .select('p.nombre');
    if (delVendedor) soloLoQueElVendedorOfrece(q, lista);
    return ((await q) as Array<{ nombre: string }>).map((r) => r.nombre).sort();
  };

  it('⭐ fuera: el apagado (D5), el «* DESCONTINUADO» (D8) y el fantasma cuyo gemelo está en la lista (D11)', async () => {
    const todos = await leer(false);
    const vendedor = await leer(true);
    expect(todos.filter((n) => !vendedor.includes(n))).toEqual(['* DESCONTINUADO MCP75IT C', 'MCP75IT B APAGADO', 'MCP75IT F VOLT FANTASMA']);
  });

  it('NEGATIVO: se quedan el gemelo, el fantasma cuyo gemelo está en OTRA lista o borrado, el que no tiene gemelo y «descontinuado» sin asterisco', async () => {
    expect(await leer(true)).toEqual([
      'MCP75IT A BUENO',
      'MCP75IT D DESCONTINUADO SIN ASTERISCO',
      'MCP75IT E VOLT',
      'MCP75IT H FANTASMA DE G',
      'MCP75IT I FANTASMA SIN GEMELO',
      'MCP75IT K FANTASMA DE J',
    ]);
  });
});
