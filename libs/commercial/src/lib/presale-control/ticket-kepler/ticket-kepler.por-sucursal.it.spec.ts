/**
 * `[MCP.64]` INTEGRACIÓN contra Postgres REAL: el mismo pedido revisado en la 01, la 05 y la 07. La migración `[MCP.64]` corre
 * con su `up()` real, la caja sale de `kepler_push_switch` y el escritor (simulado: en el CI no hay ERP) recibe la sucursal y
 * la caja de CADA una. Y el SQL de la cuenta de ventas, contra tablas `md` con la forma de Kepler.
 *
 * TODO en transacciones que se revierten; sólo con `TP_IT_DB` LOCAL que no sea prod. Sin base se salta y lo dice.
 */
import { createRequire } from 'node:module';
import { resolve as resolvePath } from 'node:path';
import knexFactory, { type Knex } from 'knex';
import { Client, type PoolClient } from 'pg';
import { baseRealDisponible } from '@megadulces/contracts/testing/suite-contra-base-real';

import { PresaleControlService } from '../presale-control.service';
import { KeplerTicketPreventaSinkAdapter, type EntregaTicket } from './kepler-ticket-preventa-sink.adapter';
import { TicketKeplerService } from './ticket-kepler.service';

const MIG = createRequire(__filename)(
  resolvePath(__dirname, '../../../../../../database/migrations-newdb/20261216090312_mcp64_caja_de_ruta_en_el_interruptor.js'),
) as { up: (k: Knex) => Promise<void> };

const { medir, URL } = baseRealDisponible('la prueba por sucursal de «Cobrar en Kepler» no corre', '[MCP.64]');
const PROD_SYSTEM_ID = '7688376744939610156';
const M = '00000000-0000-0000-0000-00000000d01c';
const suite = medir ? describe : describe.skip;

suite('[MCP.64] Cobrar en Kepler por sucursal (Postgres real, transacción revertida)', () => {
  let knex: Knex;
  let trx: Knex.Transaction;
  let svc: TicketKeplerService;
  let hoy = '';
  let usuario = '';
  let producto = '';
  const llamadas: EntregaTicket[] = [];
  const preguntas: [string, number][] = [];

  beforeAll(async () => {
    knex = knexFactory({ client: 'pg', connection: URL, pool: { min: 1, max: 1 } });
    const { rows } = await knex.raw('SELECT system_identifier::text AS id FROM pg_control_system()');
    if (rows[0].id === PROD_SYSTEM_ID) throw new Error('TP_IT_DB es PRODUCCIÓN. Me niego.');
    trx = await knex.transaction();
    await trx.raw(`SELECT set_config('app.tenant_id', ?, true)`, [M]);
    // Desde cero: la 05 y la 07 como las deja la migración en una base que sólo tenía la 01.
    await trx('commercial.kepler_push_switch').where({ tenant_id: M, tipo: 'ticket_preventa' }).whereIn('sucursal', ['05', '07']).del();
    await MIG.up(trx);
    hoy = (await trx.raw(`SELECT to_char((now() AT TIME ZONE 'America/Mexico_City')::date, 'YYYY-MM-DD') AS d`)).rows[0].d;
    usuario = (await trx.raw('SELECT id FROM identity.users LIMIT 1')).rows[0]?.id;
    if (!usuario) throw new Error('NO MEDIDO: la base local no tiene usuarios.');
    const marca = (await trx.raw('SELECT id FROM catalog.brands LIMIT 1')).rows[0]?.id;
    producto = (await trx('catalog.products').insert({ tenant_id: M, brand_id: marca, nombre: 'MCP64IT PAPA', sku: 'MCP64IT1' }).returning('id'))[0].id;

    const tk = { run: <T>(fn: (t: Knex.Transaction) => Promise<T>) => trx.transaction((sp) => fn(sp)) };
    const tenantCtx = { requireTenantId: () => M, get: () => ({ tenantId: M, userId: usuario }) };
    const mesa = new PresaleControlService(tk as never, tenantCtx as never, { readParam: async () => null } as never);
    const escritor = {
      configuracion: () => ({ encendida: true, motivos: [] as string[] }),
      estadoParaCobrar: async (s: string, c: number) => { preguntas.push([s, c]); return { caja: { apertura: 7, abiertaEl: hoy }, marcaEnKepler: null }; },
      escribir: async (e: EntregaTicket) => {
        llamadas.push(e);
        const folio = `${e.sucursal}UD10${String(e.caja).padStart(2, '0')}-9064001`;
        return { estado: 'escrito', kepler: { sucursal: e.sucursal, caja: e.caja, ticket: '9064001', folioDigital: folio, factura: '9064001', total: 18.63, tablaPoliza: 'kdc22612', poliza: 1 } };
      },
    };
    svc = new TicketKeplerService(tk as never, tenantCtx as never, mesa, escritor as never);
  }, 120_000);

  afterAll(async () => {
    if (trx && !trx.isCompleted()) await trx.rollback();
    if (knex) await knex.destroy();
  });

  /** Un pedido de preventa surtido y revisado hoy en esa sucursal, con cliente y ruta suyos. */
  async function pedidoRevisado(sucursal: string, n: number, vendedor: string): Promise<{ id: string; code: string }> {
    const [ruta] = await trx('trade.catalogs').insert({
      tenant_id: M, catalog_id: 'rutas', value: `${vendedor} MCP64IT`, erp_vendor_code: vendedor, erp_source_branch: sucursal,
    }).returning('id');
    await trx('identity.users').where({ id: usuario }).update({ route_id: ruta.id });
    const w = (await trx('commercial.warehouses').where({ tenant_id: M, kepler_code: sucursal }).first('id'))
      ?? (await trx('commercial.warehouses').insert({ tenant_id: M, code: `MCP64-${sucursal}`, name: `MCP64IT ${sucursal}`, kepler_code: sucursal }).returning('id'))[0];
    const [cli] = await trx('commercial.customers').insert({
      tenant_id: M, code: `K${sucursal}-MCP64IT${n}`, name: `MCP64IT ${sucursal}`, erp_customer_code: `9064${n}`, erp_source_branch: sucursal,
    }).returning('id');
    const code = `PD-2026-9964${n}`;
    const [o] = await trx('commercial.orders').insert({
      tenant_id: M, code, customer_id: cli.id, user_id: usuario, warehouse_id: w.id, status: 'confirmed', delivery_type: 'route',
      total: 18.63, requested_delivery_date: hoy,
    }).returning('id');
    await trx('commercial.order_lines').insert({
      tenant_id: M, order_id: o.id, product_id: producto, line_number: 1, quantity: 3, unit_price: 6.21, line_subtotal: 18.63, line_tax: 0,
      line_total: 18.63, qty_unit: 'PZA', qty_factor: 1,
    });
    await trx('commercial.presale_picks').insert({
      tenant_id: M, order_id: o.id, warehouse_id: w.id, started_by: usuario, started_by_name: 'MCP64IT',
      started_at: trx.raw(`now() - interval '10 minutes'`), finished_at: trx.raw(`now() - interval '5 minutes'`), finished_by: usuario,
      outcome: 'completo', reviewed_at: trx.fn.now(), reviewed_by: usuario, reviewed_by_name: 'MCP64IT', review: JSON.stringify({ resultado: 'ok' }),
    });
    return { id: o.id as string, code };
  }
  const encender = (sucursal: string) =>
    trx('commercial.kepler_push_switch').where({ tenant_id: M, sucursal, tipo: 'ticket_preventa' }).update({ encendida: true, tope_dia: 1 });

  it('la migración deja la 01 con su caja 4, y la 05 y la 07 con la suya, apagadas y con tope 1', async () => {
    const f = await trx('commercial.kepler_push_switch').where({ tenant_id: M, tipo: 'ticket_preventa' }).whereIn('sucursal', ['01', '05', '07'])
      .orderBy('sucursal').select('sucursal', 'caja', 'encendida', 'tope_dia');
    expect(f.map((x) => [x.sucursal, x.caja])).toEqual([['01', 4], ['05', 2], ['07', 4]]);
    for (const x of f.slice(1)) expect(x).toMatchObject({ encendida: false, tope_dia: 1 });
  });

  it('volver a correrla no apaga lo encendido ni pisa una caja corregida', async () => {
    await trx.transaction(async (sp) => {
      await sp('commercial.kepler_push_switch').where({ tenant_id: M, sucursal: '05', tipo: 'ticket_preventa' }).update({ encendida: true, tope_dia: null, caja: 5 });
      await MIG.up(sp);
      expect(await sp('commercial.kepler_push_switch').where({ tenant_id: M, sucursal: '05', tipo: 'ticket_preventa' }).first())
        .toMatchObject({ encendida: true, tope_dia: null, caja: 5 });
      await sp.rollback();
    }).catch((e: Error) => { if (!/rejected with non-error/.test(e.message)) throw e; });
  });

  it.each([['01', 4, '9V901', 1], ['05', 2, '9V902', 2], ['07', 4, '9V903', 3]] as const)(
    'la %s cobra en su caja %i: el escritor la recibe y el pedido queda ligado', async (sucursal, caja, vendedor, n) => {
      const p = await pedidoRevisado(sucursal, n, vendedor);
      if (sucursal !== '01') {
        const antes = await svc.vistaPrevia(p.id, {});
        expect(antes.can_write).toBe(false);
        expect(antes.reasons).toEqual([`La escritura de tickets está apagada en la ${sucursal}: cobra en Kepler como siempre y liga el ticket en Pedidos › Preventa`]);
        const no = await svc.cobrar(p.id, {});
        expect(no.status).toBe('rechazado');
        expect(llamadas.filter((x) => x.sucursal === sucursal)).toHaveLength(0);
      }
      await encender(sucursal);
      const v = await svc.vistaPrevia(p.id, {});
      expect(v).toMatchObject({ can_write: true, reasons: [], branch: sucursal, register: caja });
      expect(preguntas.at(-1)).toEqual([sucursal, caja]);

      const r = await svc.cobrar(p.id, {});
      expect(r.status).toBe('escrito');
      expect(llamadas.at(-1)).toMatchObject({ sucursal, caja, vendedor, marca: p.code, cliente: `9064${n}`, tope: 1 });
      const liga = await trx('commercial.order_kepler_documents').where({ order_id: p.id }).whereNull('unlinked_at').first();
      expect(liga).toMatchObject({ sucursal, link_source: 'suite', folio_digital: `${sucursal}UD10${String(caja).padStart(2, '0')}-9064001` });
    });

  it('encendida pero sin caja registrada: no pregunta ni escribe, y dice qué falta', async () => {
    const p = await pedidoRevisado('05', 4, '9V904');
    await trx('commercial.kepler_push_switch').where({ tenant_id: M, sucursal: '05', tipo: 'ticket_preventa' }).update({ encendida: true, caja: null, tope_dia: null });
    const [a, b] = [preguntas.length, llamadas.length];
    const r = await svc.cobrar(p.id, {});
    expect(r.status === 'rechazado' ? r.reasons : []).toEqual(['La 05 no tiene registrada la caja de su ruta vecinal: avisa a Sistemas para que la registre']);
    expect([preguntas.length, llamadas.length]).toEqual([a, b]);
  });
});

/** Sólo abre `cuentaPorGrupo`: la consulta es la del escritor, sin copiarla. */
class Lector extends KeplerTicketPreventaSinkAdapter {
  leer(c: Client, cliente: string) { return this.cuentaPorGrupo(c as unknown as PoolClient, cliente); }
}

suite('[MCP.64] la consulta de la cuenta de ventas, contra tablas con la forma de Kepler', () => {
  let c: Client;
  beforeAll(async () => {
    c = new Client({ connectionString: URL });
    await c.connect();
    if ((await c.query('SELECT system_identifier::text AS id FROM pg_control_system()')).rows[0].id === PROD_SYSTEM_ID) throw new Error('TP_IT_DB es PRODUCCIÓN. Me niego.');
    await c.query('BEGIN');
    // Un `md` vacío sólo dentro de esta transacción: el que ya tenga la base (vistas, en local) vuelve con el ROLLBACK.
    if ((await c.query(`SELECT to_regnamespace('md') IS NOT NULL AS ok`)).rows[0].ok) await c.query('ALTER SCHEMA md RENAME TO md_mcp64it');
    await c.query('CREATE SCHEMA md');
  });
  afterAll(async () => { await c?.query('ROLLBACK').catch(() => undefined); await c?.end(); });

  it('sin la tabla (o sin permiso) devuelve null en vez de tronar', async () => {
    expect(await new Lector().leer(c, 'C1')).toBeNull();
  });

  it('cruza el grupo con relleno de espacios, y el grupo vacío no toma la cuenta de otro', async () => {
    await c.query('CREATE TABLE md.kdud (c2 char(10), c13 char(8))');
    await c.query('CREATE TABLE md.kduj (c1 char(8), c3 char(12))');
    await c.query(`INSERT INTO md.kdud VALUES ('C1', '3VR01'), ('C2', ''), ('C3', 'NOEXISTE'), ('C4', NULL)`);
    await c.query(`INSERT INTO md.kduj VALUES ('3VR01', '401-003'), ('', '401-009')`);
    const l = new Lector();
    expect(await l.leer(c, 'C1')).toEqual({ ok: true, cuenta: '401-003' });
    expect(await l.leer(c, 'C2')).toEqual({ ok: true, cuenta: null });
    expect(await l.leer(c, 'C4')).toEqual({ ok: true, cuenta: null });
    expect(await l.leer(c, 'C3')).toMatchObject({ ok: false });
  });
});
