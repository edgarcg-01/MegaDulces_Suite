/**
 * `[MCP.89]` La cajera elige a qué registro se carga el pedido de un cliente dado de alta dos veces. De la vista previa al escritor,
 * contra Postgres REAL en una transacción que se revierte. Sólo con `TP_IT_DB` LOCAL; sin base se salta y lo dice.
 */
import knexFactory, { type Knex } from 'knex';
import { baseRealDisponible } from '@megadulces/contracts/testing/suite-contra-base-real';

import { PresaleControlService } from '../presale-control.service';
import type { EntregaTicket } from './kepler-ticket-preventa-sink.adapter';
import { TicketKeplerService } from './ticket-kepler.service';

const { medir, URL } = baseRealDisponible('elegir el registro del cliente al cobrar no corre', '[MCP.89]');
const PROD_SYSTEM_ID = '7688376744939610156';
const M = '00000000-0000-0000-0000-00000000d01c';
const suite = medir ? describe : describe.skip;
const hoy = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Mexico_City' }).format(new Date());

suite('[MCP.89] de la vista previa al escritor (Postgres real, transacción revertida)', () => {
  let knex: Knex;
  let trx: Knex.Transaction;
  let svc: TicketKeplerService;
  const llamadas: EntregaTicket[] = [];
  const preguntas: unknown[][] = [];
  const pedidos: Record<string, string> = {};

  beforeAll(async () => {
    knex = knexFactory({ client: 'pg', connection: URL, pool: { min: 1, max: 1 } });
    if ((await knex.raw('SELECT system_identifier::text AS id FROM pg_control_system()')).rows[0].id === PROD_SYSTEM_ID) throw new Error('TP_IT_DB es PRODUCCIÓN. Me niego.');
    trx = await knex.transaction();
    await trx.raw(`SELECT set_config('app.tenant_id', ?, true)`, [M]);
    await trx('commercial.kepler_push_switch').where({ tenant_id: M, sucursal: '02', tipo: 'ticket_preventa' }).del();
    await trx('commercial.kepler_push_switch').insert({ tenant_id: M, sucursal: '02', tipo: 'ticket_preventa', encendida: true, tope_dia: null, caja: 4, nota: 'MCP89IT' });
    const usuario = (await trx.raw('SELECT id FROM identity.users ORDER BY id DESC LIMIT 1')).rows[0]?.id;
    if (!usuario) throw new Error('NO MEDIDO: la base local no tiene usuarios.');
    const marca = (await trx.raw('SELECT id FROM catalog.brands LIMIT 1')).rows[0]?.id;
    const [ruta] = await trx('trade.catalogs').insert({
      tenant_id: M, catalog_id: 'rutas', value: '9V989 MCP89IT', erp_vendor_code: '9V989', erp_source_branch: '02',
    }).returning('id');
    await trx('identity.users').where({ id: usuario }).update({ route_id: ruta.id });
    const w = (await trx('commercial.warehouses').where({ tenant_id: M, kepler_code: '02' }).first('id'))
      ?? (await trx('commercial.warehouses').insert({ tenant_id: M, code: 'MCP89IT', name: 'MCP89IT', kepler_code: '02' }).returning('id'))[0];
    const [p] = await trx('catalog.products').insert({ tenant_id: M, brand_id: marca, nombre: 'MCP89IT PAPA', sku: 'MCP89IT1' }).returning('id');
    const casos: [string, string | null, string | null][] = [['doble', '989001', '02'], ['solo', '989003', '02'], ['sin', null, null]];
    // El gemelo: mismo nombre con acento y espacios distintos, otra clave. Y uno igual pero de OTRA sucursal, que no cuenta.
    for (const [n, clave, suc, nombre] of [['G1', '989002', '02', 'mcp89it tiendá  DOBLE'], ['G2', '989004', '01', 'MCP89IT TIENDA solo'], ['G3', '989005', '02', 'MCP89IT TIENDA sin']]) {
      await trx('commercial.customers').insert({ tenant_id: M, code: `MCP89IT${n}`, name: nombre, erp_customer_code: clave, erp_source_branch: suc, phone: '3519890000' });
    }
    for (const [i, [caso, clave, suc]] of casos.entries()) {
      const [cli] = await trx('commercial.customers').insert({
        tenant_id: M, code: `MCP89IT${i}`, name: `MCP89IT  TIENDA ${caso}`, erp_customer_code: clave, erp_source_branch: suc,
      }).returning('id');
      const [o] = await trx('commercial.orders').insert({
        tenant_id: M, code: `PD-2026-9891${i}`, customer_id: cli.id, user_id: usuario, warehouse_id: w.id, status: 'confirmed', delivery_type: 'route',
        total: 18.63, requested_delivery_date: hoy,
      }).returning('id');
      pedidos[caso] = o.id as string;
      await trx('commercial.order_lines').insert({
        tenant_id: M, order_id: o.id, product_id: p.id, line_number: 1, quantity: 3, unit_price: 6.21, line_subtotal: 18.63, line_tax: 0,
        line_total: 18.63, qty_unit: 'PZA', qty_factor: 1,
      });
      await trx('commercial.presale_picks').insert({
        tenant_id: M, order_id: o.id, warehouse_id: w.id, started_by: usuario, started_by_name: 'MCP89IT',
        started_at: trx.raw(`now() - interval '10 minutes'`), finished_at: trx.raw(`now() - interval '5 minutes'`), finished_by: usuario,
        outcome: 'completo', reviewed_at: trx.fn.now(), reviewed_by: usuario, reviewed_by_name: 'MCP89IT', review: JSON.stringify({ resultado: 'ok' }),
      });
    }
    const tk = { run: <T>(fn: (t: Knex.Transaction) => Promise<T>) => trx.transaction((sp) => fn(sp)) };
    const tenantCtx = { requireTenantId: () => M, get: () => ({ tenantId: M, userId: usuario }) };
    const mesa = new PresaleControlService(tk as never, tenantCtx as never, { readParam: async () => null } as never);
    const escritor = {
      configuracion: () => ({ encendida: true, motivos: [] as string[] }),
      productosSinCosto: async () => [],
      estadoParaCobrar: async (...a: unknown[]) => { preguntas.push(a); return { caja: { apertura: 7, abiertaEl: hoy }, marcaEnKepler: null, ticketsAMano: [] }; },
      escribir: async (e: EntregaTicket) => {
        llamadas.push(e);
        const n = `989000${llamadas.length}`;
        return { estado: 'escrito', kepler: { sucursal: '02', caja: 4, ticket: n, folioDigital: `02UD1004-${n}`, factura: n, total: 18.63, tablaPoliza: 'kdc22612', poliza: 1 } };
      },
    };
    svc = new TicketKeplerService(tk as never, tenantCtx as never, mesa, escritor as never);
  }, 60_000);
  afterAll(async () => {
    if (trx && !trx.isCompleted()) await trx.rollback();
    if (knex) await knex.destroy();
  });

  it('⭐ con dos registros la vista previa los ofrece, el del pedido primero, y vigila los dos', async () => {
    const p = await svc.vistaPrevia(pedidos['doble'], {});
    expect(p).toMatchObject({ can_write: true, reasons: [] });
    expect(p.customer_records?.map((r) => [r.code, r.from_order])).toEqual([['989001', true], ['989002', false]]);
    expect(p.customer_records?.[1].phone).toBe('3519890000');
    expect(preguntas.at(-1)?.[3]).toMatchObject({ cliente: '989001', otrosRegistros: { claves: ['989002'], total: 18.63 } });
  });

  it('NEGATIVO: sin elegir, o con una clave ajena, no escribe', async () => {
    const antes = llamadas.length;
    const sin = await svc.cobrar(pedidos['doble'], {}, { payment_method: 'cash' });
    expect(sin.status === 'rechazado' ? sin.reasons.join() : '').toContain('más de un registro');
    const ajena = await svc.cobrar(pedidos['doble'], {}, { payment_method: 'cash', customer_code: '989004' });
    expect(ajena.status === 'rechazado' ? ajena.reasons.join() : '').toContain('no es de este cliente');
    expect(llamadas.length).toBe(antes);
  });

  it('⭐ al elegir el otro, el escritor recibe ESA clave y vigila la del pedido', async () => {
    expect((await svc.cobrar(pedidos['doble'], {}, { payment_method: 'cash', customer_code: '989002' })).status).toBe('escrito');
    expect(llamadas.at(-1)).toMatchObject({ cliente: '989002', aMano: { otrosRegistros: ['989001'] } });
  });

  it('un homónimo de otra sucursal no cuenta: cobra como siempre, sin preguntar', async () => {
    expect((await svc.vistaPrevia(pedidos['solo'], {})).customer_records).toBeUndefined();
    expect((await svc.cobrar(pedidos['solo'], {}, { payment_method: 'cash' })).status).toBe('escrito');
    expect(llamadas.at(-1)?.cliente).toBe('989003');
    expect(llamadas.at(-1)?.aMano).not.toHaveProperty('otrosRegistros');
  });

  it('NEGATIVO: el pedido sin clave en la sucursal sigue sin poder cobrarse, aunque haya un homónimo', async () => {
    const antes = llamadas.length;
    const p = await svc.vistaPrevia(pedidos['sin'], {});
    expect(p.can_write).toBe(false);
    expect(p.customer_records).toBeUndefined();
    expect((await svc.cobrar(pedidos['sin'], {}, { payment_method: 'cash', customer_code: '989005' })).status).toBe('rechazado');
    expect(llamadas.length).toBe(antes);
  });
});
