/**
 * `[MCP.40.2.2]` Prueba de INTEGRACIÓN de «Cobrar en Kepler» del lado de la Suite, contra Postgres REAL: el pedido de
 * preventa revisado, la compuerta con los datos de la base (revisión, cliente con clave, vendedor de la ruta, interruptor y
 * tope), y la liga con origen `suite` que nace al escribir. La migración `[MCP.40.2.2]` se aplica con su `up()` real dentro
 * de la transacción.
 *
 * El escritor de Kepler se SIMULA aquí (en el CI no hay ERP): lo que escribe en Kepler lo prueba
 * `database/scripts/mcp40-ensayo-local.js` contra una base con la estructura de Kepler y el caso real de la prueba en vivo.
 * Esta prueba verifica que la Suite le pide al escritor lo correcto y que liga lo que él devuelve.
 *
 * TODO en una transacción que se revierte; sólo con `TP_IT_DB` LOCAL que no sea prod (se compara el `system_identifier`).
 * Sin base, la suite se salta y lo dice (NO MEDIDO), nunca pasa en verde.
 */
import { createRequire } from 'node:module';
import { resolve as resolvePath } from 'node:path';
import knexFactory, { type Knex } from 'knex';

import { PresaleControlService } from '../presale-control.service';
import type { EntregaTicket, ResultadoTicketKepler } from './kepler-ticket-preventa-sink.adapter';
import { TicketKeplerService } from './ticket-kepler.service';
import { baseRealDisponible } from '@megadulces/contracts/testing/suite-contra-base-real';
const MIG = createRequire(__filename)(
  resolvePath(__dirname, '../../../../../../database/migrations-newdb/20261205230057_mcp40_ticket_preventa_interruptor_y_liga_suite.js'),
) as { up: (k: Knex) => Promise<void> };
/** `[MCP.64]` La que le pone su caja a la fila de la 01. */
const MIG_CAJA = createRequire(__filename)(
  resolvePath(__dirname, '../../../../../../database/migrations-newdb/20261216090312_mcp64_caja_de_ruta_en_el_interruptor.js'),
) as { up: (k: Knex) => Promise<void> };

const URL = process.env.TP_IT_DB ?? '';
const PROD_SYSTEM_ID = '7688376744939610156';
const M = '00000000-0000-0000-0000-00000000d01c';
const suite = baseRealDisponible('la prueba de integración de «Cobrar en Kepler» no corre', '[MCP.40.2.2]').medir ? describe : describe.skip;

suite('[MCP.40.2.2] Cobrar en Kepler: compuerta y liga del lado de la Suite (Postgres real, transacción revertida)', () => {
  let knex: Knex;
  let trx: Knex.Transaction;
  let svc: TicketKeplerService;
  let usuario = '';
  let hoy = '';
  let pedido = '';
  let codigo = '';
  const llamadas: EntregaTicket[] = [];
  let respuesta: ResultadoTicketKepler;
  let marcaEnKepler: string | null = null;
  /** Lo que pasa en la Suite MIENTRAS Kepler escribe (la carrera de la liga). */
  let carrera: (() => Promise<void>) | null = null;

  beforeAll(async () => {
    knex = knexFactory({ client: 'pg', connection: URL, pool: { min: 1, max: 1 } });
    const { rows } = await knex.raw('SELECT system_identifier::text AS id FROM pg_control_system()');
    if (rows[0].id === PROD_SYSTEM_ID) throw new Error('TP_IT_DB es PRODUCCIÓN. Me niego.');
    trx = await knex.transaction();
    await trx.raw(`SELECT set_config('app.tenant_id', ?, true)`, [M]);
    // La fila nace aquí, como la crea su migración. Una base al día ya la trae ENCENDIDA y sin tope (20261214094556), y la
    // migración no toca una fila que existe: sin quitarla, la prueba medía la historia de la base. Todo se revierte.
    await trx('commercial.kepler_push_switch').where({ tenant_id: M, sucursal: '01', tipo: 'ticket_preventa' }).del();
    await MIG.up(trx);
    await MIG_CAJA.up(trx);
    hoy = (await trx.raw(`SELECT to_char((now() AT TIME ZONE 'America/Mexico_City')::date, 'YYYY-MM-DD') AS d`)).rows[0].d;
    usuario = (await trx.raw('SELECT id FROM identity.users LIMIT 1')).rows[0]?.id;
    if (!usuario) throw new Error('NO MEDIDO: la base local no tiene usuarios.');
    const marca = (await trx.raw('SELECT id FROM catalog.brands LIMIT 1')).rows[0]?.id;

    const [ruta] = await trx('trade.catalogs').insert({
      tenant_id: M, catalog_id: 'rutas', value: '9V901 MCP40IT', erp_vendor_code: '9V901', erp_source_branch: '01',
    }).returning('id');
    await trx('identity.users').where({ id: usuario }).update({ route_id: ruta.id });
    const [w] = await trx('commercial.warehouses').insert({ tenant_id: M, code: 'MCP40IT', name: 'MCP40IT Padre Hidalgo', kepler_code: '01' }).returning('id');
    const [cli] = await trx('commercial.customers').insert({
      tenant_id: M, code: 'K01-MCP40IT', name: 'MCP40IT Abarrotes', erp_customer_code: '10449', erp_source_branch: '01',
    }).returning('id');
    const [p1] = await trx('catalog.products').insert({ tenant_id: M, brand_id: marca, nombre: 'MCP40IT PAPA', sku: 'MCP40IT1' }).returning('id');
    const [p2] = await trx('catalog.products').insert({ tenant_id: M, brand_id: marca, nombre: 'MCP40IT GRANEL', sku: 'MCP40IT2' }).returning('id');
    codigo = 'PD-2026-94001';
    const [o] = await trx('commercial.orders').insert({
      tenant_id: M, code: codigo, customer_id: cli.id, user_id: usuario, warehouse_id: w.id, status: 'confirmed', delivery_type: 'route',
      total: 21.64, requested_delivery_date: hoy,
    }).returning('id');
    pedido = o.id as string;
    await trx('commercial.order_lines').insert([
      { tenant_id: M, order_id: pedido, product_id: p1.id, line_number: 1, quantity: 3, unit_price: 6.21, line_subtotal: 18.63, line_tax: 0, line_total: 18.63, qty_unit: 'PZA', qty_factor: 1 },
      { tenant_id: M, order_id: pedido, product_id: p2.id, line_number: 2, quantity: 1, unit_price: 3.01, line_subtotal: 3.01, line_tax: 0, line_total: 3.01, qty_unit: 'PZA', qty_factor: 1 },
    ]);
    // Surtido y revisado, en orden (las restricciones de presale_picks: inicio ≤ fin ≤ revisión, con quién y cómo).
    await trx('commercial.presale_picks').insert({
      tenant_id: M, order_id: pedido, warehouse_id: w.id, started_by: usuario, started_by_name: 'MCP40IT',
      started_at: trx.raw(`now() - interval '10 minutes'`), finished_at: trx.raw(`now() - interval '5 minutes'`), finished_by: usuario,
      outcome: 'completo', reviewed_at: trx.fn.now(), reviewed_by: usuario, reviewed_by_name: 'MCP40IT', review: JSON.stringify({ resultado: 'ok' }),
    });

    const tk = { run: <T>(fn: (t: Knex.Transaction) => Promise<T>) => trx.transaction((sp) => fn(sp)) };
    const tenantCtx = { requireTenantId: () => M, get: () => ({ tenantId: M, userId: usuario }) };
    const scope = { readParam: async () => null };
    const mesa = new PresaleControlService(tk as never, tenantCtx as never, scope as never);
    const escritor = {
      configuracion: () => ({ encendida: true, motivos: [] as string[] }),
      estadoParaCobrar: async () => ({ caja: { apertura: 143, abiertaEl: hoy }, marcaEnKepler }),
      escribir: async (e: EntregaTicket) => { llamadas.push(e); if (carrera) await carrera(); return respuesta; },
    };
    svc = new TicketKeplerService(tk as never, tenantCtx as never, mesa, escritor as never);
  }, 120_000);

  afterAll(async () => {
    if (trx && !trx.isCompleted()) await trx.rollback();
    if (knex) await knex.destroy();
  });

  const interruptor = (encendida: boolean) =>
    trx('commercial.kepler_push_switch').where({ tenant_id: M, sucursal: '01', tipo: 'ticket_preventa' }).update({ encendida });

  it('la migración deja el interruptor de la 01 APAGADO con tope 1, y la vista previa lo dice', async () => {
    const sw = await trx('commercial.kepler_push_switch').where({ tenant_id: M, sucursal: '01', tipo: 'ticket_preventa' }).first();
    expect(sw).toMatchObject({ encendida: false, tope_dia: 1 });
    const v = await svc.vistaPrevia(pedido, {});
    expect(v.can_write).toBe(false);
    expect(v.reasons.join(' | ')).toMatch(/La escritura de tickets está apagada en la 01/);
  });

  it('con el interruptor encendido, la vista previa deja escribir y trae caja, apertura, renglones y total con impuestos', async () => {
    await interruptor(true);
    const v = await svc.vistaPrevia(pedido, {});
    expect(v.reasons).toEqual([]);
    expect(v).toMatchObject({ can_write: true, order_code: codigo, branch: '01', register: 4, opening: { number: 143, opened_on: hoy }, linked_document: null, total_with_taxes: 21.64 });
    expect(v.lines.map((l) => [l.sku, l.quantity, l.unit, l.amount_with_taxes])).toEqual([['MCP40IT1', 3, 'PZA', 18.63], ['MCP40IT2', 1, 'PZA', 3.01]]);
  });

  it('cobrar le pide al escritor el ticket correcto y liga lo que devuelve, con origen suite', async () => {
    respuesta = { estado: 'escrito', kepler: { sucursal: '01', caja: 4, ticket: '0004013', folioDigital: '01UD1004-0004013', factura: '0003462', total: 21.64, tablaPoliza: 'kdc22612', poliza: 4742 } };
    const r = await svc.cobrar(pedido, {});
    expect(r).toEqual({ status: 'escrito', order_id: pedido, folio_digital: '01UD1004-0004013', invoice: 'UD1201-0003462', total_with_taxes: 21.64, journal_entry: 4742, journal_table: 'kdc22612' });
    expect(llamadas).toHaveLength(1);
    expect(llamadas[0]).toEqual({
      sucursal: '01', caja: 4, marca: codigo, vendedor: '9V901', cliente: '10449', descuentoCanasta: 0,
      // El tope del interruptor viaja al escritor: lo vuelve a contar en Kepler bajo el candado de la apertura.
      tope: 1,
      // [TK.UI.1] El escritor vuelve a buscar, bajo su candado, un ticket tecleado a mano desde el día del pedido.
      aMano: { desde: hoy, ignorar: [] },
      lineas: [
        { sku: 'MCP40IT1', cantidad: 3, presentacion: 'PZA', factor: 1, importe: 18.63 },
        { sku: 'MCP40IT2', cantidad: 1, presentacion: 'PZA', factor: 1, importe: 3.01 },
      ],
    });
    const liga = await trx('commercial.order_kepler_documents').where({ order_id: pedido }).whereNull('unlinked_at').first();
    expect(liga).toMatchObject({ sucursal: '01', folio_digital: '01UD1004-0004013', link_source: 'suite', linked_by: usuario });
  });

  it('un segundo clic no escribe otro: la compuerta ve la liga (y el tope del día)', async () => {
    const r = await svc.cobrar(pedido, {});
    expect(r.status).toBe('rechazado');
    expect(r.status === 'rechazado' ? r.reasons.join(' | ') : '').toMatch(/ya tiene el documento de Kepler 01UD1004-0004013 ligado/);
    expect(r.status === 'rechazado' ? r.reasons.join(' | ') : '').toMatch(/es el tope del día/);
    expect(llamadas).toHaveLength(1);
  });

  it('si Kepler ya tiene el ticket con la marca y la Suite no lo ligó, se liga ése y no se escribe otro', async () => {
    await trx('commercial.order_kepler_documents').where({ order_id: pedido }).update({ unlinked_at: trx.fn.now(), unlinked_by: usuario, unlink_reason: 'MCP40IT' });
    marcaEnKepler = '01UD1004-0004013';
    try {
      const r = await svc.cobrar(pedido, {});
      expect(r).toEqual({ status: 'ya_estaba', order_id: pedido, folio_digital: '01UD1004-0004013' });
      expect(llamadas).toHaveLength(1);
      const ligas = await trx('commercial.order_kepler_documents').where({ order_id: pedido }).whereNull('unlinked_at');
      expect(ligas).toHaveLength(1);
      expect(ligas[0]).toMatchObject({ link_source: 'suite', folio_digital: '01UD1004-0004013' });
    } finally {
      marcaEnKepler = null;
    }
  });

  it('sin la revisión terminada o con kg a granel sin el peso real, no se escribe y se dice por qué', async () => {
    await trx('commercial.order_kepler_documents').where({ order_id: pedido }).whereNull('unlinked_at').update({ unlinked_at: trx.fn.now(), unlinked_by: usuario, unlink_reason: 'MCP40IT' });
    await trx('commercial.kepler_push_switch').where({ tenant_id: M, sucursal: '01', tipo: 'ticket_preventa' }).update({ tope_dia: null });
    await trx('commercial.presale_picks').where({ order_id: pedido }).update({ reviewed_at: null, reviewed_by: null, review: null });
    await trx('commercial.order_lines').where({ order_id: pedido, line_number: 2 }).update({ qty_unit: 'KG' });
    const v = await svc.vistaPrevia(pedido, {});
    expect(v.can_write).toBe(false);
    expect(v.reasons.join(' | ')).toMatch(/La revisión del pedido no está terminada/);
    expect(v.reasons.join(' | ')).toMatch(/Falta el peso real de MCP40IT2/);
    const r = await svc.cobrar(pedido, {});
    expect(r.status).toBe('rechazado');
    expect(llamadas).toHaveLength(1);
  });

  it('[MCP.40.3.1b] con el peso real del granel la compuerta abre, y al escritor le llega lo pesado al precio por kg del pedido', async () => {
    // El renglón 2 sigue en KG (1 kg pedido, $3.01 con impuestos); la revisión vuelve a estar terminada.
    await trx('commercial.presale_picks').where({ order_id: pedido }).update({ reviewed_at: trx.fn.now(), reviewed_by: usuario, review: JSON.stringify({ resultado: 'ok' }) });
    const sinPeso = await svc.vistaPrevia(pedido, {});
    expect(sinPeso.reasons).toEqual(['Falta el peso real de MCP40IT2']);
    const granel = sinPeso.lines.find((l) => l.needs_weight);
    expect(granel).toMatchObject({ sku: 'MCP40IT2', quantity: 1, amount_with_taxes: 3.01, ordered_quantity: null });
    expect(sinPeso.lines.filter((l) => l.needs_weight)).toHaveLength(1);
    const id = granel?.line_id as string;
    expect(id).toBeTruthy();

    // La vista previa con el peso, como la pide la pantalla: 0.9 kg × $3.01 = $2.71; el total baja de $21.64 a $21.34.
    const conPeso = await svc.vistaPrevia(pedido, { weights: `${id}:0.9` });
    expect(conPeso.reasons).toEqual([]);
    expect(conPeso.can_write).toBe(true);
    expect(conPeso.lines.find((l) => l.line_id === id)).toMatchObject({ quantity: 0.9, amount_with_taxes: 2.71, ordered_quantity: 1 });
    expect(conPeso.total_with_taxes).toBe(21.34);

    // Un peso disparatado no abre la compuerta: 9 kg contra 1 pedido.
    const mal = await svc.vistaPrevia(pedido, { weights: `${id}:9` });
    expect(mal.can_write).toBe(false);
    expect(mal.reasons.join(' | ')).toMatch(/MCP40IT2: 9 kg queda fuera de la mitad y el doble de lo pedido/);

    // Cobrar con el cuerpo de la pantalla. El escritor simulado rechaza, para no dejar una liga: se mira lo que RECIBIÓ.
    const antes = llamadas.length;
    const previa = respuesta;
    respuesta = { estado: 'rechazado', motivos: ['MCP40IT: rechazo simulado'] } as ResultadoTicketKepler;
    try {
      const r = await svc.cobrar(pedido, {}, { weights: [{ line_id: id, kg: 0.9 }] });
      expect(r.status).toBe('rechazado');
      expect(llamadas).toHaveLength(antes + 1);
      expect(llamadas[antes].lineas[1]).toMatchObject({ sku: 'MCP40IT2', cantidad: 0.9, importe: 2.71, pesoConfirmado: true });
      // NEGATIVA: sin el cuerpo, el mismo pedido no llega al escritor.
      const sin = await svc.cobrar(pedido, {});
      expect(sin.status).toBe('rechazado');
      expect(llamadas).toHaveLength(antes + 1);
    } finally {
      respuesta = previa;
    }
  });

  it('si otra liga entra mientras Kepler escribe, el ticket ya escrito se dice con su folio (no queda como no cobrado)', async () => {
    // De vuelta a un pedido cobrable: revisión terminada, sin granel, sin liga viva; el tope quedó en null.
    await trx('commercial.presale_picks').where({ order_id: pedido }).update({ reviewed_at: trx.fn.now(), reviewed_by: usuario, review: JSON.stringify({ resultado: 'ok' }) });
    await trx('commercial.order_lines').where({ order_id: pedido, line_number: 2 }).update({ qty_unit: 'PZA' });
    expect((await svc.vistaPrevia(pedido, {})).reasons).toEqual([]);
    carrera = async () => {
      await trx('commercial.order_kepler_documents').insert({ tenant_id: M, order_id: pedido, sucursal: '01', folio_digital: '01UD1004-0004099', link_source: 'mesa', linked_by: usuario });
    };
    respuesta = { estado: 'escrito', kepler: { sucursal: '01', caja: 4, ticket: '0004014', folioDigital: '01UD1004-0004014', factura: '0003463', total: 21.64, tablaPoliza: 'kdc22612', poliza: 4743 } };
    const antes = llamadas.length;
    try {
      await expect(svc.cobrar(pedido, {})).rejects.toThrow(
        /Kepler ya tiene el ticket 01UD1004-0004014 de este pedido, pero la Suite no lo pudo ligar: El pedido ya tiene ligado el documento 01UD1004-0004099/);
      // Se cuenta desde antes de este cobro: los casos de arriba ya dejaron sus llamadas (el del peso sumó una).
      expect(llamadas).toHaveLength(antes + 1);
      expect(llamadas[antes].tope).toBeNull();
    } finally {
      carrera = null;
    }
  });

  it('[MCP.70] D-70.2 la vista previa ofrece ligar el ticket que Kepler ya tiene; con la liga hecha, ya no', async () => {
    await trx('commercial.order_kepler_documents').where({ order_id: pedido }).whereNull('unlinked_at').update({ unlinked_at: trx.fn.now(), unlinked_by: usuario, unlink_reason: 'MCP70IT' });
    marcaEnKepler = '01UD1004-0004013';
    try {
      const v = await svc.vistaPrevia(pedido, {});
      expect(v.can_write).toBe(false);
      expect(v.ticket_to_link).toBe('01UD1004-0004013');
      // El botón usa el mismo cobro: liga ése y no le pide otro al escritor.
      const antes = llamadas.length;
      expect(await svc.cobrar(pedido, {})).toEqual({ status: 'ya_estaba', order_id: pedido, folio_digital: '01UD1004-0004013' });
      expect(llamadas).toHaveLength(antes);
      // NEGATIVO: ya ligado, no se ofrece otra vez.
      expect((await svc.vistaPrevia(pedido, {})).ticket_to_link).toBeNull();
    } finally {
      marcaEnKepler = null;
    }
  });
});
