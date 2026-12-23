/**
 * `[MCP.75.1]` Integración, contra Postgres REAL local (transacción que se revierte): un pedido con el renglón de un legado sin
 * sku (el «fantasma») se cobra con el sku de su gemelo, y uno sin gemelo sigue frenando con su nombre (PD-2026-04341).
 *
 * Mismo montaje que `ticket-kepler.medio-de-pago.it.spec.ts`, en la 06 y con un usuario propio: esas pruebas corren a la vez y
 * tocan la 01, la 03 y la 05. El escritor se SIMULA (en el CI no hay ERP). Sólo con `TP_IT_DB` LOCAL que no sea prod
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
const suite = baseRealDisponible('la prueba de integración del cobro del fantasma no corre', '[MCP.75.1]').medir ? describe : describe.skip;

suite('[MCP.75.1] el fantasma se cobra con el sku de su gemelo (Postgres real, transacción revertida)', () => {
  let knex: Knex;
  let trx: Knex.Transaction;
  let svc: TicketKeplerService;
  const pedidos: Record<'conGemelo' | 'huerfano', string> = { conGemelo: '', huerfano: '' };
  const llamadas: EntregaTicket[] = [];
  const respuesta: ResultadoTicketKepler = {
    estado: 'escrito',
    kepler: { sucursal: '06', caja: 4, ticket: '0007501', folioDigital: '06UD1004-0007501', factura: '0007501', total: 173.76, tablaPoliza: 'kdc22612', poliza: 7501 },
  };

  beforeAll(async () => {
    knex = knexFactory({ client: 'pg', connection: URL, pool: { min: 1, max: 1 } });
    const { rows } = await knex.raw('SELECT system_identifier::text AS id FROM pg_control_system()');
    if (rows[0].id === PROD_SYSTEM_ID) throw new Error('TP_IT_DB es PRODUCCIÓN. Me niego.');
    trx = await knex.transaction();
    await trx.raw(`SELECT set_config('app.tenant_id', ?, true)`, [M]);
    await trx('commercial.kepler_push_switch').where({ tenant_id: M, sucursal: '06', tipo: 'ticket_preventa' }).del();
    await trx('commercial.kepler_push_switch').insert({ tenant_id: M, sucursal: '06', tipo: 'ticket_preventa', encendida: true, tope_dia: null, caja: 4, nota: 'MCP75IT' });
    const hoy = (await trx.raw(`SELECT to_char((now() AT TIME ZONE 'America/Mexico_City')::date, 'YYYY-MM-DD') AS d`)).rows[0].d;
    const marca = (await trx.raw('SELECT id FROM catalog.brands LIMIT 1')).rows[0]?.id;

    const [ruta] = await trx('trade.catalogs').insert({
      tenant_id: M, catalog_id: 'rutas', value: '6V975 MCP75IT', erp_vendor_code: '6V975', erp_source_branch: '06',
    }).returning('id');
    const [u] = await trx('identity.users').insert({
      tenant_id: M, username: 'mcp75it_gemelo', nombre: 'MCP75IT', password_hash: 'x', role_name: 'admin', route_id: ruta.id,
    }).returning('id');
    const usuario = u.id as string;
    const [w] = await trx('commercial.warehouses').insert({ tenant_id: M, code: 'MCP75IT', name: 'MCP75IT Sucursal', kepler_code: '06' }).returning('id');
    const [cli] = await trx('commercial.customers').insert({
      tenant_id: M, code: 'K06-MCP75IT', name: 'MCP75IT Abarrotes', erp_customer_code: '10475', erp_source_branch: '06',
    }).returning('id');
    // El gemelo (lo que dio de alta el ERP) y el fantasma: sin sku, con el artículo del gemelo. Y un huérfano sin gemelo.
    await trx('catalog.products').insert({ tenant_id: M, brand_id: marca, nombre: 'MCP75IT VOLT LATA', sku: 'MCP75IT1' });
    const [fantasma] = await trx('catalog.products').insert({ tenant_id: M, brand_id: marca, nombre: 'MCP75IT VOLT FANTASMA', sku: null, articulo: 'MCP75IT1' }).returning('id');
    const [huerfano] = await trx('catalog.products').insert({ tenant_id: M, brand_id: marca, nombre: 'MCP75IT HUERFANO', sku: null, articulo: 'MCP75ITX' }).returning('id');

    const crear = async (code: string, productId: string): Promise<string> => {
      const [o] = await trx('commercial.orders').insert({
        tenant_id: M, code, customer_id: cli.id, user_id: usuario, warehouse_id: w.id, status: 'confirmed', delivery_type: 'route',
        total: 173.76, requested_delivery_date: hoy,
      }).returning('id');
      await trx('commercial.order_lines').insert({
        tenant_id: M, order_id: o.id, product_id: productId, line_number: 1, quantity: 144, unit_price: 1.2067, line_subtotal: 173.76,
        line_tax: 0, line_total: 173.76, qty_unit: 'CJA', qty_factor: 12,
      });
      await trx('commercial.presale_picks').insert({
        tenant_id: M, order_id: o.id, warehouse_id: w.id, started_by: usuario, started_by_name: 'MCP75IT',
        started_at: trx.raw(`now() - interval '10 minutes'`), finished_at: trx.raw(`now() - interval '5 minutes'`), finished_by: usuario,
        outcome: 'completo', reviewed_at: trx.fn.now(), reviewed_by: usuario, reviewed_by_name: 'MCP75IT', review: JSON.stringify({ resultado: 'ok' }),
      });
      return o.id as string;
    };
    pedidos.conGemelo = await crear('PD-2026-94075', fantasma.id);
    pedidos.huerfano = await crear('PD-2026-94076', huerfano.id);

    const tk = { run: <T>(fn: (t: Knex.Transaction) => Promise<T>) => trx.transaction((sp) => fn(sp)) };
    const tenantCtx = { requireTenantId: () => M, get: () => ({ tenantId: M, userId: usuario }) };
    const scope = { readParam: async () => null };
    const mesa = new PresaleControlService(tk as never, tenantCtx as never, scope as never);
    const escritor = {
      configuracion: () => ({ encendida: true, motivos: [] as string[] }),
      estadoParaCobrar: async () => ({ caja: { apertura: 175, abiertaEl: hoy }, marcaEnKepler: null }),
      productosSinCosto: async () => [],
      escribir: async (e: EntregaTicket) => { llamadas.push(e); return respuesta; },
    };
    svc = new TicketKeplerService(tk as never, tenantCtx as never, mesa, escritor as never);
  }, 120_000);

  afterAll(async () => {
    if (trx && !trx.isCompleted()) await trx.rollback();
    if (knex) await knex.destroy();
  });

  it('NEGATIVO: el fantasma sin gemelo sigue frenando el cobro, con su nombre, y no llega al escritor', async () => {
    const v = await svc.vistaPrevia(pedidos.huerfano, {});
    expect(v.can_write).toBe(false);
    expect(v.reasons.join(' | ')).toContain('sin clave de producto en Kepler: «MCP75IT HUERFANO»');
    expect(llamadas).toHaveLength(0);
  });

  it('⭐ la vista previa ya no dice «sin clave» y el escritor recibe el sku del gemelo', async () => {
    const v = await svc.vistaPrevia(pedidos.conGemelo, {});
    expect(v.reasons.join(' | ')).not.toContain('sin clave de producto');
    const r = await svc.cobrar(pedidos.conGemelo, {}, { payment_method: 'transfer' });
    expect(r.status).toBe('escrito');
    expect(llamadas).toHaveLength(1);
    expect(llamadas[0].lineas.map((l) => [l.sku, l.cantidad, l.importe])).toEqual([['MCP75IT1', 144, 173.76]]);
  });
});
