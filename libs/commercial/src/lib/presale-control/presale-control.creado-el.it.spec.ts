/**
 * `[MCP.37]` Prueba de INTEGRACIÓN del tope de filas de «Mis pedidos»: con más de 500 pedidos abiertos de una
 * vendedora, los que levantó HOY tienen que salir al pedir su día. Medido en prod el 2026-11-30: con 554 abiertos,
 * los de hoy quedaban en los lugares 538 a 554 del orden y la lista del día salía vacía, sin aviso.
 *
 * TODO en una transacción que se revierte; sólo con `TP_IT_DB` LOCAL que no sea prod (se compara el
 * `system_identifier`). Sin base, la suite se salta y lo dice (NO MEDIDO), nunca pasa en verde.
 */
import knexFactory, { type Knex } from 'knex';
import { PresaleControlService } from './presale-control.service';

const URL = process.env.TP_IT_DB ?? '';
const PROD_SYSTEM_ID = '7688376744939610156';
const M = '00000000-0000-0000-0000-00000000d01c';
/** Más que el tope (500) para que los viejos lo llenen. */
const VIEJOS = 520;

const local = /@(localhost|127\.0\.0\.1):\d+\//.test(URL);
const suite = URL && local ? describe : describe.skip;
if (!URL) console.log('[MCP.37] NO MEDIDO: sin TP_IT_DB la prueba de integración del tope no corre.');

suite('[MCP.37] Mis pedidos: el día se filtra antes del tope de 500 (Postgres real, transacción revertida)', () => {
  let knex: Knex;
  let trx: Knex.Transaction;
  let svc: PresaleControlService;
  let vendedora = '';
  let hoy = '';
  const deHoy: string[] = [];

  beforeAll(async () => {
    knex = knexFactory({ client: 'pg', connection: URL, pool: { min: 1, max: 1 } });
    const { rows } = await knex.raw('SELECT system_identifier::text AS id FROM pg_control_system()');
    if (rows[0].id === PROD_SYSTEM_ID) throw new Error('TP_IT_DB es PRODUCCIÓN. Me niego.');
    trx = await knex.transaction();
    await trx.raw(`SELECT set_config('app.tenant_id', ?, true)`, [M]);

    const tk = { run: <T>(fn: (t: Knex.Transaction) => Promise<T>) => trx.transaction((sp) => fn(sp)) };
    const tenantCtx = { requireTenantId: () => M, get: () => ({ tenantId: M }) };
    svc = new PresaleControlService(tk as never, tenantCtx as never, {} as never);

    vendedora = (await trx.raw('SELECT id FROM identity.users LIMIT 1')).rows[0]?.id;
    if (!vendedora) throw new Error('NO MEDIDO: la base local no tiene usuarios.');
    hoy = (await trx.raw(`SELECT to_char((now() AT TIME ZONE 'America/Mexico_City')::date, 'YYYY-MM-DD') AS d`)).rows[0].d;

    const [w] = await trx('commercial.warehouses').insert({ tenant_id: M, code: 'MCP-37', name: 'MCP37IT almacén' }).returning('id');
    const [cli] = await trx('commercial.customers').insert({ tenant_id: M, code: 'MCP37IT-CLI', name: 'MCP37IT Abarrotes' }).returning('id');
    const base = { tenant_id: M, customer_id: cli.id, user_id: vendedora, warehouse_id: w.id, status: 'confirmed', delivery_type: 'route', total: 100 };

    // Los viejos: abiertos (confirmados, sin entrega), levantados hace 60 días y con entrega vieja: van primero en el orden.
    const viejos = Array.from({ length: VIEJOS }, (_, i) => ({
      ...base, code: `PD-MCP37V${String(i).padStart(4, '0')}`,
      requested_delivery_date: trx.raw(`(now() AT TIME ZONE 'America/Mexico_City')::date - 60`),
      created_at: trx.raw(`now() - interval '60 days'`),
    }));
    for (let i = 0; i < viejos.length; i += 200) await trx('commercial.orders').insert(viejos.slice(i, i + 200));

    // Los de hoy: levantados ahora, para entregar hoy: caen al final del orden, fuera del tope.
    for (const code of ['PD-MCP37H1', 'PD-MCP37H2']) {
      const [o] = await trx('commercial.orders')
        .insert({ ...base, code, requested_delivery_date: hoy, created_at: trx.raw('now()') })
        .returning('id');
      deHoy.push(o.id as string);
    }
  }, 180_000);

  afterAll(async () => {
    if (trx && !trx.isCompleted()) await trx.rollback();
    if (knex) await knex.destroy();
  });

  it('CONTROL (el defecto): sin `creadoEl`, el tope de 500 se llena con los viejos y los de hoy no vienen', async () => {
    const todos = await trx.transaction((sp) => svc.pedidosParaGuias(sp, { almacenes: null, autorId: vendedora }));
    const mios = todos.filter((p) => p.code.startsWith('PD-MCP37'));
    expect(todos.length).toBeLessThanOrEqual(500);
    expect(mios.some((p) => deHoy.includes(p.id))).toBe(false);
  });

  it('⭐ con `creadoEl` = hoy, salen exactamente los dos de hoy', async () => {
    const delDia = await trx.transaction((sp) => svc.pedidosParaGuias(sp, { almacenes: null, autorId: vendedora, creadoEl: hoy }));
    const mios = delDia.filter((p) => p.code.startsWith('PD-MCP37'));
    expect(mios.map((p) => p.id).sort()).toEqual([...deHoy].sort());
  });

  it('NEGATIVA: un día sin pedidos de ella devuelve vacío, no los viejos', async () => {
    const otro = await trx.transaction((sp) => svc.pedidosParaGuias(sp, { almacenes: null, autorId: vendedora, creadoEl: '2001-01-01' }));
    expect(otro.filter((p) => p.code.startsWith('PD-MCP37'))).toEqual([]);
  });
});
