/**
 * `[MCP.74]` Integración, contra Postgres REAL local (transacción que se revierte): el medio con que pagó el cliente viaja
 * de lo que manda la pantalla (`payment_method`) al escritor de Kepler, y uno que no es de los cuatro no escribe nada.
 *
 * Mismo montaje que `ticket-kepler.service.it.spec.ts` (pedido surtido y revisado), pero en la 03 y con OTRO usuario, sin
 * correr migraciones: esas pruebas corren a la vez y alteran el interruptor de la 01 (dos `ALTER TABLE` en paralelo
 * terminaban en deadlock, visto el 2026-12-17).
 * El escritor se SIMULA (en el CI no hay ERP); las columnas que escribe con cada medio las prueba
 * `ticket-kepler.medio-de-pago.spec.ts`. Sólo con `TP_IT_DB` LOCAL que no sea prod (`system_identifier`). Sin base, se
 * salta y lo dice (NO MEDIDO), nunca pasa en verde.
 */
import knexFactory, { type Knex } from 'knex';

import { PresaleControlService } from '../presale-control.service';
import type { EntregaTicket, ResultadoTicketKepler } from './kepler-ticket-preventa-sink.adapter';
import { TicketKeplerService } from './ticket-kepler.service';
import { baseRealDisponible } from '@megadulces/contracts/testing/suite-contra-base-real';

const URL = process.env.TP_IT_DB ?? '';
const PROD_SYSTEM_ID = '7688376744939610156';
const M = '00000000-0000-0000-0000-00000000d01c';
const suite = baseRealDisponible('la prueba de integración del medio de pago no corre', '[MCP.74]').medir ? describe : describe.skip;

suite('[MCP.74] el medio de pago, de la pantalla al escritor de Kepler (Postgres real, transacción revertida)', () => {
  let knex: Knex;
  let trx: Knex.Transaction;
  let svc: TicketKeplerService;
  let pedido = '';
  const llamadas: EntregaTicket[] = [];
  const respuesta: ResultadoTicketKepler = {
    estado: 'escrito',
    kepler: { sucursal: '03', caja: 4, ticket: '0004013', folioDigital: '03UD1004-0004013', factura: '0003462', total: 21.64, tablaPoliza: 'kdc22612', poliza: 4742 },
  };

  beforeAll(async () => {
    knex = knexFactory({ client: 'pg', connection: URL, pool: { min: 1, max: 1 } });
    const { rows } = await knex.raw('SELECT system_identifier::text AS id FROM pg_control_system()');
    if (rows[0].id === PROD_SYSTEM_ID) throw new Error('TP_IT_DB es PRODUCCIÓN. Me niego.');
    trx = await knex.transaction();
    await trx.raw(`SELECT set_config('app.tenant_id', ?, true)`, [M]);
    // La 03, encendida, sin tope y con su caja: aquí no se prueba el interruptor, sólo el medio.
    await trx('commercial.kepler_push_switch').where({ tenant_id: M, sucursal: '03', tipo: 'ticket_preventa' }).del();
    await trx('commercial.kepler_push_switch').insert({ tenant_id: M, sucursal: '03', tipo: 'ticket_preventa', encendida: true, tope_dia: null, caja: 4, nota: 'MCP74IT' });
    const hoy = (await trx.raw(`SELECT to_char((now() AT TIME ZONE 'America/Mexico_City')::date, 'YYYY-MM-DD') AS d`)).rows[0].d;
    const usuario = (await trx.raw('SELECT id FROM identity.users WHERE id <> (SELECT id FROM identity.users LIMIT 1) LIMIT 1')).rows[0]?.id;
    if (!usuario) throw new Error('NO MEDIDO: la base local no tiene dos usuarios.');
    const marca = (await trx.raw('SELECT id FROM catalog.brands LIMIT 1')).rows[0]?.id;

    const [ruta] = await trx('trade.catalogs').insert({
      tenant_id: M, catalog_id: 'rutas', value: '9V974 MCP74IT', erp_vendor_code: '9V974', erp_source_branch: '03',
    }).returning('id');
    await trx('identity.users').where({ id: usuario }).update({ route_id: ruta.id });
    const [w] = await trx('commercial.warehouses').insert({ tenant_id: M, code: 'MCP74IT', name: 'MCP74IT Padre Hidalgo', kepler_code: '03' }).returning('id');
    const [cli] = await trx('commercial.customers').insert({
      tenant_id: M, code: 'K01-MCP74IT', name: 'MCP74IT Abarrotes', erp_customer_code: '10449', erp_source_branch: '03',
    }).returning('id');
    const [p1] = await trx('catalog.products').insert({ tenant_id: M, brand_id: marca, nombre: 'MCP74IT PAPA', sku: 'MCP74IT1' }).returning('id');
    const [o] = await trx('commercial.orders').insert({
      tenant_id: M, code: 'PD-2026-94074', customer_id: cli.id, user_id: usuario, warehouse_id: w.id, status: 'confirmed', delivery_type: 'route',
      total: 18.63, requested_delivery_date: hoy,
    }).returning('id');
    pedido = o.id as string;
    await trx('commercial.order_lines').insert([
      { tenant_id: M, order_id: pedido, product_id: p1.id, line_number: 1, quantity: 3, unit_price: 6.21, line_subtotal: 18.63, line_tax: 0, line_total: 18.63, qty_unit: 'PZA', qty_factor: 1 },
    ]);
    await trx('commercial.presale_picks').insert({
      tenant_id: M, order_id: pedido, warehouse_id: w.id, started_by: usuario, started_by_name: 'MCP74IT',
      started_at: trx.raw(`now() - interval '10 minutes'`), finished_at: trx.raw(`now() - interval '5 minutes'`), finished_by: usuario,
      outcome: 'completo', reviewed_at: trx.fn.now(), reviewed_by: usuario, reviewed_by_name: 'MCP74IT', review: JSON.stringify({ resultado: 'ok' }),
    });

    const tk = { run: <T>(fn: (t: Knex.Transaction) => Promise<T>) => trx.transaction((sp) => fn(sp)) };
    const tenantCtx = { requireTenantId: () => M, get: () => ({ tenantId: M, userId: usuario }) };
    const scope = { readParam: async () => null };
    const mesa = new PresaleControlService(tk as never, tenantCtx as never, scope as never);
    const escritor = {
      configuracion: () => ({ encendida: true, motivos: [] as string[] }),
      estadoParaCobrar: async () => ({ caja: { apertura: 143, abiertaEl: hoy }, marcaEnKepler: null }),
      escribir: async (e: EntregaTicket) => { llamadas.push(e); return respuesta; },
    };
    svc = new TicketKeplerService(tk as never, tenantCtx as never, mesa, escritor as never);
  }, 120_000);

  afterAll(async () => {
    if (trx && !trx.isCompleted()) await trx.rollback();
    if (knex) await knex.destroy();
  });

  it('NEGATIVO: un medio que no es de los cuatro no llega al escritor y se dice en palabras', async () => {
    for (const malo of ['cheque', 'Efectivo', '', 'toString']) {
      const r = await svc.cobrar(pedido, {}, { payment_method: malo as never });
      expect(r).toEqual({ status: 'rechazado', order_id: pedido, reasons: ['Ese medio de pago no se puede cobrar en Kepler. Elige otro.'] });
    }
    expect(llamadas).toHaveLength(0);
  });

  it('⭐ lo que manda la pantalla (transferencia) es lo que recibe el escritor, y el pedido queda ligado', async () => {
    const r = await svc.cobrar(pedido, {}, { payment_method: 'transfer' });
    expect(r.status).toBe('escrito');
    expect(llamadas).toHaveLength(1);
    expect(llamadas[0].medio).toBe('transfer');
    const liga = await trx('commercial.order_kepler_documents').where({ order_id: pedido }).whereNull('unlinked_at').first();
    expect(liga).toMatchObject({ sucursal: '03', folio_digital: '03UD1004-0004013', link_source: 'suite' });
  });
});
