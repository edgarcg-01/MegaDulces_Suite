/**
 * `[MCP.95]` Prueba de INTEGRACIÓN: lo cobrado SIEMPRE le sale al vendedor para su guía. Dos defectos: (1) con más de 500
 * pedidos abiertos el tope se llenaba con los más viejos y escondía lo cobrado hoy; (2) lo cobrado a un cliente sin alta
 * en Kepler (sale a CONTADO) quedaba fuera. Todo en una transacción que se revierte; sólo con `TP_IT_DB` local.
 */
import knexFactory, { type Knex } from 'knex';
import { PresaleControlService } from './presale-control.service';
import { baseRealDisponible } from '@megadulces/contracts/testing/suite-contra-base-real';

const M = '00000000-0000-0000-0000-00000000d01c';
const PROD_SYSTEM_ID = '7688376744939610156';
const suite = baseRealDisponible('lo cobrado para llevar no se mide', '[MCP.95]').medir ? describe : describe.skip;

suite('[MCP.95] lo cobrado sale para la guía (Postgres real, transacción revertida)', () => {
  let knex: Knex;
  let trx: Knex.Transaction;
  let svc: PresaleControlService;
  let vendedor = '';
  const codigos = async (f: { soloAbiertos?: boolean } = {}): Promise<string[]> =>
    (await trx.transaction((sp) => svc.pedidosParaGuias(sp, { almacenes: null, autorId: vendedor, soloAbiertos: true, paraPescar: true, ...f })))
      .map((p) => p.code).filter((c) => c.startsWith('PD-MCP95'));

  beforeAll(async () => {
    knex = knexFactory({ client: 'pg', connection: process.env.TP_IT_DB ?? '', pool: { min: 1, max: 1 } });
    const { rows } = await knex.raw('SELECT system_identifier::text AS id FROM pg_control_system()');
    if (rows[0].id === PROD_SYSTEM_ID) throw new Error('TP_IT_DB es PRODUCCIÓN. Me niego.');
    trx = await knex.transaction();
    await trx.raw(`SELECT set_config('app.tenant_id', ?, true)`, [M]);
    const tk = { run: <T>(fn: (t: Knex.Transaction) => Promise<T>) => trx.transaction((sp) => fn(sp)) };
    svc = new PresaleControlService(tk as never, { requireTenantId: () => M, get: () => ({ tenantId: M }) } as never, {} as never);
    vendedor = (await trx.raw('SELECT id FROM identity.users LIMIT 1')).rows[0]?.id;
    if (!vendedor) throw new Error('NO MEDIDO: la base local no tiene usuarios.');

    const [w] = await trx('commercial.warehouses').insert({ tenant_id: M, code: '95', name: 'MCP95IT almacén' }).returning('id');
    const [con] = await trx('commercial.customers')
      .insert({ tenant_id: M, code: 'MCP95IT-CON', name: 'MCP95IT con alta', erp_customer_code: '95001', erp_source_branch: '95' }).returning('id');
    const [sin] = await trx('commercial.customers').insert({ tenant_id: M, code: 'MCP95IT-SIN', name: 'MCP95IT sin alta' }).returning('id');
    const pedido = (code: string, cliente: string, dias: number) => ({
      tenant_id: M, code, customer_id: cliente, user_id: vendedor, warehouse_id: w.id, status: 'confirmed', delivery_type: 'route', total: 100,
      requested_delivery_date: trx.raw(`(now() AT TIME ZONE 'America/Mexico_City')::date - ?::int`, [dias]),
      created_at: trx.raw(`now() - make_interval(days => ?::int)`, [dias]),
    });
    const viejos = Array.from({ length: 520 }, (_, i) => pedido(`PD-MCP95V${String(i).padStart(4, '0')}`, con.id, 60));
    for (let i = 0; i < viejos.length; i += 130) await trx('commercial.orders').insert(viejos.slice(i, i + 130));
    const cobrar = async (code: string, cliente: string, dias: number, folio: string): Promise<void> => {
      const [o] = await trx('commercial.orders').insert(pedido(code, cliente, dias)).returning('id');
      await trx('commercial.order_kepler_documents')
        .insert({ tenant_id: M, order_id: o.id, sucursal: '95', folio_digital: folio, link_source: 'suite', linked_by: vendedor });
    };
    await cobrar('PD-MCP95HOY', con.id, 0, '95UD1004-0000001');
    await cobrar('PD-MCP95SIN', sin.id, 0, '95UD1004-0000002');
    await cobrar('PD-MCP95ANT', con.id, 90, '95UD1004-0000003');
    await trx('commercial.orders').insert(pedido('PD-MCP95NOPAGA', sin.id, 0));
    // Un pedido SIN día de entrega: la columna es nullable y en prod hay 37 pescables así (2026-12-30).
    // Sin este caso sembrado, las cuatro pruebas de arriba pasan con la lista rota.
    await trx('commercial.orders').insert({ ...pedido('PD-MCP95SINDIA', con.id, 0), requested_delivery_date: null });
  }, 180_000);

  afterAll(async () => {
    if (trx && !trx.isCompleted()) await trx.rollback();
    if (knex) await knex.destroy();
  });

  it('⭐ con 520 viejos abiertos, lo cobrado hoy sale; también lo cobrado hace mucho', async () => {
    expect(await codigos()).toEqual(expect.arrayContaining(['PD-MCP95HOY', 'PD-MCP95ANT']));
  });

  it('⭐ lo cobrado a un cliente sin alta en Kepler también sale', async () => {
    expect(await codigos()).toContain('PD-MCP95SIN');
  });

  it('⛔ sin alta y sin cobrar sigue fuera: no hay con qué llevarlo', async () => {
    expect(await codigos()).not.toContain('PD-MCP95NOPAGA');
  });

  it('el orden no cambia: por día de entrega, lo más viejo primero', async () => {
    const c = await codigos();
    expect(c[0]).toBe('PD-MCP95ANT');
    expect(c.filter((x) => x !== 'PD-MCP95SINDIA').slice(-2).sort()).toEqual(['PD-MCP95HOY', 'PD-MCP95SIN']);
  });

  // ⛔ Las cuatro de arriba pasaban con la lista rota: ninguna sembraba un pedido sin día de entrega.
  // Con `DESC` pelón, Postgres sube los NULL a la cabeza del tope, y ahí el orden en memoria le leía
  // `.localeCompare` a un null: TypeError, y se caía la lista ENTERA. En prod son 37 pedidos (2026-12-30).
  it('⛔ un pedido SIN día de entrega no tira la lista, y va al final', async () => {
    const c = await codigos();
    expect(c).toContain('PD-MCP95SINDIA');
    expect(c[c.length - 1]).toBe('PD-MCP95SINDIA');
  });
});
