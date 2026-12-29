/**
 * `[MCP.90]` Integración, contra Postgres REAL local (transacción que se revierte): un renglón que llegó SIN unidad cuyo
 * producto se vende por kilo en Kepler pide su peso en la vista previa y se cobra con él; si Kepler dice pieza, no se pesa
 * (PD-2026-05287, 29-dic: «17066: falta confirmar el peso real» sin casilla de peso).
 *
 * Mismo montaje que `ticket-kepler.gemelo.it.spec.ts`, en la 08 y con un usuario propio (las otras pruebas tocan la 01, la 02,
 * la 03, la 05 y la 06). El escritor se SIMULA (en el CI no hay ERP). Sólo con `TP_IT_DB` LOCAL que no sea prod
 * (`system_identifier`). Sin base, se salta y lo dice (NO MEDIDO), nunca pasa en verde.
 */
import knexFactory, { type Knex } from 'knex';

import { PresaleControlService } from '../presale-control.service';
import type { EntregaTicket, ResultadoTicketKepler } from './kepler-ticket-preventa-sink.adapter';
import { TicketKeplerService } from './ticket-kepler.service';
import { baseRealDisponible } from '@megadulces/contracts/testing/suite-contra-base-real';

const URL = process.env.TP_IT_DB ?? '';
const PROD_SYSTEM_ID = '7688376744939610156';
const M = '00000000-0000-0000-0000-00000000d01c';
const suite = baseRealDisponible('la prueba de integración del renglón sin unidad no corre', '[MCP.90]').medir ? describe : describe.skip;

suite('[MCP.90] el renglón sin unidad se pesa si Kepler lo vende por kilo (Postgres real, transacción revertida)', () => {
  let knex: Knex;
  let trx: Knex.Transaction;
  let svc: TicketKeplerService;
  let pedido = '';
  let renglonKg = '';
  const llamadas: EntregaTicket[] = [];
  const respuesta: ResultadoTicketKepler = {
    estado: 'escrito',
    kepler: { sucursal: '08', caja: 4, ticket: '0009001', folioDigital: '08UD1004-0009001', factura: '0009001', total: 124.48, tablaPoliza: 'kdc22612', poliza: 9001 },
  };
  /** Lo que el Kepler simulado dice de la unidad base de cada producto. */
  const bases = new Map([['MCP90IT1', 'KG'], ['MCP90IT2', 'PZA']]);

  beforeAll(async () => {
    knex = knexFactory({ client: 'pg', connection: URL, pool: { min: 1, max: 1 } });
    const { rows } = await knex.raw('SELECT system_identifier::text AS id FROM pg_control_system()');
    if (rows[0].id === PROD_SYSTEM_ID) throw new Error('TP_IT_DB es PRODUCCIÓN. Me niego.');
    trx = await knex.transaction();
    await trx.raw(`SELECT set_config('app.tenant_id', ?, true)`, [M]);
    await trx('commercial.kepler_push_switch').where({ tenant_id: M, sucursal: '08', tipo: 'ticket_preventa' }).del();
    await trx('commercial.kepler_push_switch').insert({ tenant_id: M, sucursal: '08', tipo: 'ticket_preventa', encendida: true, tope_dia: null, caja: 4, nota: 'MCP90IT' });
    const hoy = (await trx.raw(`SELECT to_char((now() AT TIME ZONE 'America/Mexico_City')::date, 'YYYY-MM-DD') AS d`)).rows[0].d;
    const marca = (await trx.raw('SELECT id FROM catalog.brands LIMIT 1')).rows[0]?.id;

    const [ruta] = await trx('trade.catalogs').insert({
      tenant_id: M, catalog_id: 'rutas', value: '8V990 MCP90IT', erp_vendor_code: '8V990', erp_source_branch: '08',
    }).returning('id');
    const [u] = await trx('identity.users').insert({
      tenant_id: M, username: 'mcp90it_sin_unidad', nombre: 'MCP90IT', password_hash: 'x', role_name: 'admin', route_id: ruta.id,
    }).returning('id');
    const usuario = u.id as string;
    // `kepler_code` es único: si la base ya tiene el almacén de la 08, se usa ése.
    const w = ((await trx('commercial.warehouses').where({ tenant_id: M, kepler_code: '08' }).first('id')) as { id: string } | undefined)
      ?? (await trx('commercial.warehouses').insert({ tenant_id: M, code: 'MCP90IT', name: 'MCP90IT Sucursal', kepler_code: '08' }).returning('id'))[0];
    const [cli] = await trx('commercial.customers').insert({
      tenant_id: M, code: 'K08-MCP90IT', name: 'MCP90IT Abarrotes', erp_customer_code: '99090', erp_source_branch: '08',
    }).returning('id');
    const [kg] = await trx('catalog.products').insert({ tenant_id: M, brand_id: marca, nombre: 'MCP90IT ROLLO 1KG', sku: 'MCP90IT1' }).returning('id');
    const [pza] = await trx('catalog.products').insert({ tenant_id: M, brand_id: marca, nombre: 'MCP90IT LATA', sku: 'MCP90IT2' }).returning('id');

    const [o] = await trx('commercial.orders').insert({
      tenant_id: M, code: 'PD-2026-94090', customer_id: cli.id, user_id: usuario, warehouse_id: w.id, status: 'confirmed', delivery_type: 'route',
      total: 124.52, requested_delivery_date: hoy,
    }).returning('id');
    pedido = o.id as string;
    // Los dos llegaron SIN unidad, como los de PD-2026-05287.
    const [l1, l2] = await trx('commercial.order_lines').insert([
      { tenant_id: M, order_id: pedido, product_id: kg.id, line_number: 1, quantity: 1, unit_price: 63.62, line_subtotal: 63.62, line_tax: 0, line_total: 63.62 },
      { tenant_id: M, order_id: pedido, product_id: pza.id, line_number: 2, quantity: 15, unit_price: 4.06, line_subtotal: 60.9, line_tax: 0, line_total: 60.9 },
    ]).returning('id');
    renglonKg = l1.id as string;
    expect(l2.id).toBeTruthy();
    await trx('commercial.presale_picks').insert({
      tenant_id: M, order_id: pedido, warehouse_id: w.id, started_by: usuario, started_by_name: 'MCP90IT',
      started_at: trx.raw(`now() - interval '10 minutes'`), finished_at: trx.raw(`now() - interval '5 minutes'`), finished_by: usuario,
      outcome: 'completo', reviewed_at: trx.fn.now(), reviewed_by: usuario, reviewed_by_name: 'MCP90IT', review: JSON.stringify({ resultado: 'ok' }),
    });

    const tk = { run: <T>(fn: (t: Knex.Transaction) => Promise<T>) => trx.transaction((sp) => fn(sp)) };
    const tenantCtx = { requireTenantId: () => M, get: () => ({ tenantId: M, userId: usuario }) };
    const scope = { readParam: async () => null };
    const mesa = new PresaleControlService(tk as never, tenantCtx as never, scope as never);
    const escritor = {
      configuracion: () => ({ encendida: true, motivos: [] as string[] }),
      estadoParaCobrar: async () => ({ caja: { apertura: 190, abiertaEl: hoy }, marcaEnKepler: null }),
      productosSinCosto: async () => [],
      unidadesBase: async (_s: string, skus: readonly string[]) => new Map(skus.filter((s) => bases.has(s)).map((s) => [s, bases.get(s) as string])),
      escribir: async (e: EntregaTicket) => { llamadas.push(e); return respuesta; },
    };
    svc = new TicketKeplerService(tk as never, tenantCtx as never, mesa, escritor as never);
  }, 120_000);

  afterAll(async () => {
    if (trx && !trx.isCompleted()) await trx.rollback();
    if (knex) await knex.destroy();
  });

  it('⭐ la vista previa pide el peso del que Kepler vende por kilo, y no el de la pieza', async () => {
    const v = await svc.vistaPrevia(pedido, {});
    expect(v.lines.map((l) => [l.sku, l.needs_weight])).toEqual([['MCP90IT1', true], ['MCP90IT2', false]]);
  });

  it('NEGATIVO: sin peso no llega al escritor', async () => {
    const v = await svc.vistaPrevia(pedido, {});
    expect(v.can_write).toBe(false);
    // Y lo único que frena es el peso: si el montaje trajera otro motivo, el cobro de abajo fallaría por él y no por el peso.
    expect(v.reasons).toEqual(['Falta el peso real de MCP90IT1']);
    expect(llamadas).toHaveLength(0);
  });

  it('con el peso, se cobra en kilos por lo que pesó', async () => {
    const r = await svc.cobrar(pedido, {}, { payment_method: 'cash', weights: [{ line_id: renglonKg, kg: 1.02 }] });
    expect(r).toMatchObject({ status: 'escrito' });
    expect(llamadas).toHaveLength(1);
    expect(llamadas[0].lineas.map((l) => [l.sku, l.presentacion, l.cantidad, l.pesoConfirmado ?? false])).toEqual([
      ['MCP90IT1', 'KG', 1.02, true],
      ['MCP90IT2', null, 15, false],
    ]);
  });
});
