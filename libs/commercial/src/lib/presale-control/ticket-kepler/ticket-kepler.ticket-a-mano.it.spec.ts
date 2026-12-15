/**
 * `[TK.UI.1]` Integración, contra Postgres REAL local (transacción que se revierte): «Cobrar en Kepler» no escribe un segundo
 * ticket a un pedido que la cajera ya cobró a mano en Kepler.
 *
 *  · El servicio le pregunta a Kepler por los tickets del cliente desde la captura del pedido, descarta los que ya son el cobro
 *    de OTRO pedido vivo en la Suite y, si queda alguno, no escribe; si no, le pasa al escritor qué ignorar para que lo vuelva
 *    a buscar bajo el candado de la apertura.
 *  · La consulta del adaptador corre contra una tabla `md.kdm1` local con tickets de ejemplo: con y sin la marca `PD-`, de
 *    otro cliente, de otra caja, de antes de la captura y cancelados.
 *
 * El escritor del servicio se SIMULA (en el CI no hay ERP). Sólo con `TP_IT_DB` LOCAL que no sea prod (`system_identifier`).
 * Sin base, la suite se salta y lo dice (NO MEDIDO), nunca pasa en verde.
 */
import { createRequire } from 'node:module';
import { resolve as resolvePath } from 'node:path';
import knexFactory, { type Knex } from 'knex';
import { Client, type PoolClient } from 'pg';
import { PresaleControlService } from '../presale-control.service';
import { KeplerTicketPreventaSinkAdapter, type EntregaTicket, type ResultadoTicketKepler } from './kepler-ticket-preventa-sink.adapter';
import type { TicketAMano } from './ticket-kepler.compuerta';
import { TicketKeplerService } from './ticket-kepler.service';

const req = createRequire(__filename);
const mig = (f: string) => req(resolvePath(__dirname, '../../../../../../database/migrations-newdb', f)) as { up: (k: Knex) => Promise<void> };
const INTERRUPTOR = mig('20261028092626_pq20_interruptor_escritura_kepler.js');
const TICKET = mig('20261205230057_mcp40_ticket_preventa_interruptor_y_liga_suite.js');
const URL = process.env.TP_IT_DB ?? '';
const PROD_SYSTEM_ID = '7688376744939610156';
const M = '00000000-0000-0000-0000-00000000d01c';
const local = /@(localhost|127\.0\.0\.1):\d+\//.test(URL);
const suite = URL && local ? describe : describe.skip;
if (!URL) console.log('[TK.UI.1] NO MEDIDO: sin TP_IT_DB la prueba de integración del ticket a mano no corre.');

suite('[TK.UI.1] el ticket tecleado a mano frena «Cobrar en Kepler» (Postgres real, transacción revertida)', () => {
  let knex: Knex;
  let trx: Knex.Transaction;
  let svc: TicketKeplerService;
  let usuario = '';
  let hoy = '';
  let pedido = '';
  let otro = '';
  let cli = '';
  let w = '';
  const llamadas: EntregaTicket[] = [];
  const preguntas: unknown[][] = [];
  let aMano: TicketAMano[] = [];
  const respuesta: ResultadoTicketKepler = { estado: 'rechazado', motivos: ['simulado'], reintentable: false };
  /** Si la base no tiene `md.kdm1` (la del CI), se crea una mínima y se borra al final; la de desarrollo ya la trae. */
  let creado: 'nada' | 'tabla' | 'esquema' = 'nada';

  beforeAll(async () => {
    knex = knexFactory({ client: 'pg', connection: URL, pool: { min: 1, max: 1 } });
    const { rows } = await knex.raw('SELECT system_identifier::text AS id FROM pg_control_system()');
    if (rows[0].id === PROD_SYSTEM_ID) throw new Error('TP_IT_DB es PRODUCCIÓN. Me niego.');
    if (!(await knex.raw(`SELECT to_regclass('md.kdm1') AS r`)).rows[0].r) {
      creado = (await knex.raw(`SELECT to_regnamespace('md') AS n`)).rows[0].n ? 'tabla' : 'esquema';
      await knex.raw('CREATE SCHEMA IF NOT EXISTS md');
      await knex.raw(`CREATE TABLE md.kdm1 (sucursal text, c1 text, c2 text, c3 text, c4 numeric, c5 numeric, c6 text, c9 timestamp,
        c10 text, c12 text, c16 numeric, c24 text, c43 text, c67 text)`);
    }
    trx = await knex.transaction();
    await trx.raw(`SELECT set_config('app.tenant_id', ?, true)`, [M]);
    if (!(await trx.raw(`SELECT to_regclass('commercial.kepler_push_switch') AS r`)).rows[0].r) await INTERRUPTOR.up(trx);
    await TICKET.up(trx);
    await trx('commercial.kepler_push_switch').where({ tenant_id: M, sucursal: '01', tipo: 'ticket_preventa' }).update({ encendida: true, tope_dia: null });
    hoy = (await trx.raw(`SELECT to_char((now() AT TIME ZONE 'America/Mexico_City')::date, 'YYYY-MM-DD') AS d`)).rows[0].d;
    usuario = (await trx.raw('SELECT id FROM identity.users LIMIT 1')).rows[0]?.id;
    if (!usuario) throw new Error('NO MEDIDO: la base local no tiene usuarios.');
    const marca = (await trx.raw('SELECT id FROM catalog.brands LIMIT 1')).rows[0]?.id;
    const [ruta] = await trx('trade.catalogs').insert({
      tenant_id: M, catalog_id: 'rutas', value: '9V901 TKUI1IT', erp_vendor_code: '9V901', erp_source_branch: '01',
    }).returning('id');
    await trx('identity.users').where({ id: usuario }).update({ route_id: ruta.id });
    // El almacén de Kepler `01` (la clave es única: si la base ya lo tiene, se usa ése).
    w = (await trx('commercial.warehouses').where({ tenant_id: M, kepler_code: '01' }).first('id'))?.id
      ?? (await trx('commercial.warehouses').insert({ tenant_id: M, code: 'TKUI1IT', name: 'TKUI1IT Padre Hidalgo', kepler_code: '01' }).returning('id'))[0].id;
    [{ id: cli }] = await trx('commercial.customers').insert({
      tenant_id: M, code: 'K01-TKUI1IT', name: 'TKUI1IT Abarrotes', erp_customer_code: '10449', erp_source_branch: '01',
    }).returning('id');
    const [p1] = await trx('catalog.products').insert({ tenant_id: M, brand_id: marca, nombre: 'TKUI1IT PAPA', sku: 'TKUI1IT1' }).returning('id');
    const nuevo = async (code: string): Promise<string> => {
      const [o] = await trx('commercial.orders').insert({
        tenant_id: M, code, customer_id: cli, user_id: usuario, warehouse_id: w, status: 'confirmed', delivery_type: 'route',
        total: 18.63, requested_delivery_date: hoy,
      }).returning('id');
      await trx('commercial.order_lines').insert({
        tenant_id: M, order_id: o.id, product_id: p1.id, line_number: 1, quantity: 3, unit_price: 6.21, line_subtotal: 18.63, line_tax: 0,
        line_total: 18.63, qty_unit: 'PZA', qty_factor: 1,
      });
      await trx('commercial.presale_picks').insert({
        tenant_id: M, order_id: o.id, warehouse_id: w, started_by: usuario, started_by_name: 'TKUI1IT',
        started_at: trx.raw(`now() - interval '10 minutes'`), finished_at: trx.raw(`now() - interval '5 minutes'`), finished_by: usuario,
        outcome: 'completo', reviewed_at: trx.fn.now(), reviewed_by: usuario, reviewed_by_name: 'TKUI1IT', review: JSON.stringify({ resultado: 'ok' }),
      });
      return o.id as string;
    };
    pedido = await nuevo('PD-2026-94101');
    otro = await nuevo('PD-2026-94102');

    const tk = { run: <T>(fn: (t: Knex.Transaction) => Promise<T>) => trx.transaction((sp) => fn(sp)) };
    const tenantCtx = { requireTenantId: () => M, get: () => ({ tenantId: M, userId: usuario }) };
    const scope = { readParam: async () => null };
    const mesa = new PresaleControlService(tk as never, tenantCtx as never, scope as never);
    const escritor = {
      configuracion: () => ({ encendida: true, motivos: [] as string[] }),
      estadoParaCobrar: async (...args: unknown[]) => {
        preguntas.push(args);
        return { caja: { apertura: 143, abiertaEl: hoy }, marcaEnKepler: null, ticketsAMano: aMano };
      },
      escribir: async (e: EntregaTicket) => { llamadas.push(e); return respuesta; },
    };
    svc = new TicketKeplerService(tk as never, tenantCtx as never, mesa, escritor as never);
  }, 120_000);

  afterAll(async () => {
    if (trx && !trx.isCompleted()) await trx.rollback();
    if (knex && creado !== 'nada') {
      await knex.raw('DROP TABLE IF EXISTS md.kdm1');
      if (creado === 'esquema') await knex.raw('DROP SCHEMA IF EXISTS md');
    }
    if (knex) await knex.destroy();
  });

  const T1: TicketAMano = { folioDigital: '01UD1004-0004206', fecha: '', total: 18.63 };

  it('le pregunta a Kepler por el cliente del pedido desde el día de su captura', async () => {
    aMano = [];
    await svc.vistaPrevia(pedido, {});
    expect(preguntas.at(-1)).toEqual(['01', 4, 'PD-2026-94101', { cliente: '10449', desde: hoy }]);
  });

  it('⭐ pedido capturado hace semanas y revisado hoy: busca desde la REVISIÓN, no desde la captura (prod, PD-2026-01220)', async () => {
    const antes = (await trx('commercial.orders').where({ id: pedido }).first('created_at')).created_at;
    const pick = await trx('commercial.presale_picks').where({ order_id: pedido }).first('started_at', 'finished_at', 'reviewed_at');
    try {
      aMano = [];
      await trx('commercial.orders').where({ id: pedido }).update({ created_at: trx.raw(`now() - interval '22 days'`) });
      await svc.vistaPrevia(pedido, {});
      expect(preguntas.at(-1)).toEqual(['01', 4, 'PD-2026-94101', { cliente: '10449', desde: hoy }]);
      // Revisado ayer y cobrado hoy: desde el día de la revisión, en hora de México.
      // (la revisión no puede ser antes del surtido: el check `presale_picks_revision_ck`; se recorre todo un día)
      await trx('commercial.presale_picks').where({ order_id: pedido }).update({
        started_at: trx.raw(`now() - interval '1 day 10 minutes'`), finished_at: trx.raw(`now() - interval '1 day 5 minutes'`),
        reviewed_at: trx.raw(`now() - interval '1 day'`),
      });
      const ayer = (await trx.raw(`SELECT to_char(((now() - interval '1 day') AT TIME ZONE 'America/Mexico_City')::date, 'YYYY-MM-DD') AS d`)).rows[0].d;
      await svc.vistaPrevia(pedido, {});
      expect(preguntas.at(-1)).toEqual(['01', 4, 'PD-2026-94101', { cliente: '10449', desde: ayer }]);
    } finally {
      await trx('commercial.orders').where({ id: pedido }).update({ created_at: antes });
      await trx('commercial.presale_picks').where({ order_id: pedido }).update(pick);
    }
  });

  it('[MCP.40.2.2] un renglón sin clave de Kepler: el motivo NOMBRA el producto y dice qué hacer', async () => {
    aMano = [];
    await trx('catalog.products').where({ tenant_id: M, sku: 'TKUI1IT1' }).update({ sku: null });
    try {
      const v = await svc.vistaPrevia(pedido, {});
      expect(v.can_write).toBe(false);
      const m = v.reasons.find((x) => x.includes('sin clave de producto')) ?? '';
      expect(m).toContain('«TKUI1IT PAPA»');
      expect(m).toContain('Cobra este pedido a mano en Kepler');
    } finally {
      await trx('catalog.products').where({ tenant_id: M, nombre: 'TKUI1IT PAPA' }).update({ sku: 'TKUI1IT1' });
    }
  });

  it('⭐ con un ticket a mano del cliente: la vista previa no deja cobrar y cobrar NO llama al escritor', async () => {
    aMano = [{ ...T1, fecha: hoy }];
    const v = await svc.vistaPrevia(pedido, {});
    expect(v.can_write).toBe(false);
    expect(v.reasons.join(' | ')).toContain('01UD1004-0004206');
    const antes = llamadas.length;
    const r = await svc.cobrar(pedido, {});
    expect(r.status).toBe('rechazado');
    expect(r.status === 'rechazado' ? r.reasons.join(' | ') : '').toContain('capturado a mano');
    expect(llamadas.length).toBe(antes);
  });

  it('si ese ticket ya es el cobro de OTRO pedido vivo, no frena éste, y el escritor recibe qué ignorar bajo el candado', async () => {
    aMano = [{ ...T1, fecha: hoy }];
    await trx('commercial.order_kepler_documents').insert({
      tenant_id: M, order_id: otro, sucursal: '01', folio_digital: '01UD1004-0004206',
      linked_by: usuario, link_source: 'mesa',
    });
    const v = await svc.vistaPrevia(pedido, {});
    expect(v.reasons).toEqual([]);
    expect(v.can_write).toBe(true);
    const antes = llamadas.length;
    await svc.cobrar(pedido, {});
    expect(llamadas.length).toBe(antes + 1);
    expect(llamadas.at(-1)?.aMano).toEqual({ desde: hoy, ignorar: ['01UD1004-0004206'] });
  });

  it('NEGATIVO: si el otro pedido está cancelado, su ticket vuelve a frenar', async () => {
    aMano = [{ ...T1, fecha: hoy }];
    await trx('commercial.orders').where({ id: otro }).update({ status: 'cancelled' });
    const v = await svc.vistaPrevia(pedido, {});
    expect(v.can_write).toBe(false);
    expect(v.reasons.join(' | ')).toContain('01UD1004-0004206');
  });

  it('⭐ bajo el candado: la escritura del adaptador REAL vuelve a buscar y rechaza antes de escribir nada; lo ignorado no frena', async () => {
    // El adaptador real contra la base local (nunca un Kepler): la caja abierta y los tickets a mano, simulados; la marca y la
    // plantilla las consulta de verdad en `md.kdm1` local, que sin sucursal en la sesión no devuelve nada.
    const T: TicketAMano = { folioDigital: '01UD1004-0004206', fecha: hoy, total: 18.63 };
    class EscritorLocal extends KeplerTicketPreventaSinkAdapter {
      protected override get env(): Record<string, string | undefined> { return { KEPLER_TICKET_PREVENTA_ESCRITURA: 'encendida', KEPLER_PUSH_URL_01: URL }; }
      protected override async aperturaAbierta(): Promise<{ apertura: number; abiertaEl: string }> { return { apertura: 143, abiertaEl: this.hoy }; }
      protected override async ticketsAMano(): Promise<TicketAMano[]> { return [T]; }
    }
    const esc = new EscritorLocal();
    const entrega: EntregaTicket = {
      sucursal: '01', caja: 4, marca: 'PD-2026-94101', vendedor: '9V901', cliente: '10449', descuentoCanasta: 0,
      lineas: [{ sku: 'TKUI1IT1', cantidad: 3, presentacion: 'PZA', factor: 1, importe: 18.63 }],
    };
    try {
      const r = await esc.escribir({ ...entrega, aMano: { desde: hoy, ignorar: [] } });
      expect(r.estado).toBe('rechazado');
      expect(r.estado === 'rechazado' ? r.motivos.join(' | ') : '').toContain('01UD1004-0004206');
      // Si ese ticket es el cobro de otro pedido, la búsqueda no frena: sigue y se detiene en lo siguiente (sin plantilla).
      const s = await esc.escribir({ ...entrega, aMano: { desde: hoy, ignorar: ['01UD1004-0004206'] } });
      expect(s.estado).toBe('rechazado');
      expect(s.estado === 'rechazado' ? s.motivos.join(' | ') : '').not.toContain('capturado a mano');
      expect(s.estado === 'rechazado' ? s.motivos.join(' | ') : '').toContain('del que copiar');
    } finally {
      await esc.onModuleDestroy();
    }
  });

  it('la consulta del adaptador a Kepler: sólo los tickets vivos del cliente, en su caja, desde la captura, sin la marca PD-', async () => {
    // Una conexión aparte a la misma base, en su propia transacción que se revierte: `md.kdm1` local (vacía) con ejemplos.
    const c = new Client({ connectionString: URL });
    await c.connect();
    try {
      const sid = (await c.query('SELECT system_identifier::text AS id FROM pg_control_system()')).rows[0].id;
      if (sid === PROD_SYSTEM_ID) throw new Error('TP_IT_DB es PRODUCCIÓN. Me niego.');
      await c.query('BEGIN');
      // La `md.kdm1` local es una vista del ODS que simula el Kepler de UNA sucursal (`app.kepler_sucursal`).
      await c.query("SELECT set_config('app.kepler_sucursal', '01', true)");
      const fila = (folio: string, fecha: string, cliente: string, caja: number, c24: string | null, c43: string | null, total: number) =>
        c.query(`INSERT INTO md.kdm1 (sucursal, c1, c2, c3, c4, c5, c6, c9, c10, c16, c24, c43) VALUES ('01','01','U','D',10,$1,$2,$3::date,$4,$5,$6,$7)`,
          [caja, folio, fecha, cliente, total, c24, c43]);
      await fila('0004206', '2026-12-14', '10449', 4, null, 'N', 18.63);         // ✔ a mano, hoy
      await fila('0004207', '2026-12-14', '10449', 4, '', 'F', 40.5);           // ✔ a mano, ya facturado
      await fila('0004208', '2026-12-14', '10449', 4, 'PD-2026-94101', 'N', 18.63); // ✘ lo escribió la Suite
      await fila('0004209', '2026-12-14', '20001', 4, null, 'N', 99);           // ✘ otro cliente
      await fila('0004210', '2026-12-14', '10449', 1, null, 'N', 99);           // ✘ otra caja
      await fila('0004100', '2026-12-10', '10449', 4, null, 'N', 99);           // ✘ antes de la captura
      await fila('0004211', '2026-12-14', '10449', 4, null, 'C', 99);           // ✘ cancelado
      class Probe extends KeplerTicketPreventaSinkAdapter {
        leer(pc: PoolClient, desde: string): Promise<TicketAMano[]> { return this.ticketsAMano(pc, '01', 4, '10449', desde); }
      }
      const r = await new Probe().leer(c as unknown as PoolClient, '2026-12-13');
      expect(r).toEqual([
        { folioDigital: '01UD1004-0004207', fecha: '2026-12-14', total: 40.5 },
        { folioDigital: '01UD1004-0004206', fecha: '2026-12-14', total: 18.63 },
      ]);
    } finally {
      await c.query('ROLLBACK').catch(() => undefined);
      await c.end();
    }
  });
});
