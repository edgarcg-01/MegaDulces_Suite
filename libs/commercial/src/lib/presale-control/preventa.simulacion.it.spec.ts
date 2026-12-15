/**
 * `[MCP.5]` `[MCP.6]` `[MCP.7]` `[MCP.40]` `[MCP.51]` — **SIMULACIÓN por papeles de la preventa, de punta a punta.**
 *
 * Diez escenarios encadenados, cada uno con los ojos de un papel: la vendedora, el surtidor, la cajera que revisa y
 * cobra, la cajera de las guías y la cajera que liquida. Corren los SERVICIOS REALES (`PresalePickingService`,
 * `PresaleReviewService`, `TicketKeplerService`, `LoadGuideService`, `PresaleControlService`) contra Postgres real, como
 * `app_runtime` (RLS), con el cuerpo que manda cada pantalla. Complementa a `gp-embarque.simulacion.it.spec.ts`, que
 * simula el lado del almacén de Telemarketing.
 *
 * Lo que NO es real: el escritor de Kepler (aquí devuelve el ticket que escribiría; lo que escribe en Kepler lo prueban
 * `ticket-kepler.ticket-a-mano.it.spec.ts` y el ensayo de `database/scripts/`), el PDF (Chromium) y los avisos al
 * celular. Todo va en UNA transacción que se revierte: no queda nada.
 *
 * ⛔ Sólo corre con `TP_IT_DB` apuntando a localhost y NO a prod (se compara el `system_identifier`). Sin la variable se
 * salta y lo DICE.
 *
 *   TP_IT_DB=postgresql://…@127.0.0.1:5432/<base local migrada> npx vitest run src/lib/presale-control/preventa.simulacion.it.spec.ts
 */
import { createRequire } from 'node:module';
import { resolve as resolvePath } from 'node:path';
import knexFactory, { type Knex } from 'knex';

import { PresaleControlService } from './presale-control.service';
import { LoadGuideService, type QuienPide } from './load-guide.service';
import { TicketKeplerService } from './ticket-kepler/ticket-kepler.service';
import type { EntregaTicket, ResultadoTicketKepler } from './ticket-kepler/kepler-ticket-preventa-sink.adapter';
import { PresalePickingService } from '../presale-picking/presale-picking.service';
import { PresaleReviewService } from '../presale-picking/presale-review.service';

const URL = process.env.TP_IT_DB ?? '';
const PROD_SYSTEM_ID = '7688376744939610156';
const M = '00000000-0000-0000-0000-00000000d01c';
const MIG = (f: string) => resolvePath(__dirname, `../../../../../database/migrations-newdb/${f}`);
const PQ20 = '20261028092626_pq20_interruptor_escritura_kepler.js';
const MCP40 = '20261205230057_mcp40_ticket_preventa_interruptor_y_liga_suite.js';
const MCP71 = '20261010042824_mcp71_ticket_credit_notes.js';
const FOLIO_A = '01UD1004-0009001';

const local = /@(localhost|127\.0\.0\.1):\d+\//.test(URL);
const suite = URL && local ? describe : describe.skip;
if (!URL) console.log('[MCP] NO MEDIDO: sin TP_IT_DB la simulación por papeles de la preventa no corre.');

/** El status HTTP de una excepción de Nest; `null` si no falló. */
async function status(p: Promise<unknown>): Promise<number | null> {
  try { await p; return null; } catch (e) { return (e as { getStatus?: () => number }).getStatus?.() ?? -1; }
}

/** El mensaje con que falló, para comprobar que falló por la razón esperada y no por otra. */
async function mensaje(p: Promise<unknown>): Promise<string> {
  try { await p; return ''; } catch (e) { return (e as Error).message; }
}

const VENDEDORA: QuienPide = { repartidor: false, god: false };
const CAJA: QuienPide = { repartidor: false, god: false };

suite('[MCP] SIMULACIÓN por papeles: vender → surtir → revisar → cobrar → guía → entregar → liquidar', () => {
  let knex: Knex;
  let trx: Knex.Transaction;
  const u: Record<'v1' | 'v2' | 'surtidor' | 'surtidor2' | 'revisa' | 'guias' | 'liquida', string> =
    { v1: '', v2: '', surtidor: '', surtidor2: '', revisa: '', guias: '', liquida: '' };
  const pedido: Record<'A' | 'B' | 'D' | 'E' | 'F', string> = { A: '', B: '', D: '', E: '', F: '' };
  const llamadas: EntregaTicket[] = [];
  let guia1 = '';

  const tk = { run: <T>(a: unknown, b?: unknown) => trx.transaction((sp) => (typeof a === 'function' ? (a as (t: Knex.Transaction) => Promise<T>) : (b as (t: Knex.Transaction) => Promise<T>))(sp)) };
  /** Alcance con todas las sucursales (las reglas de alcance tienen sus propias pruebas). */
  const scope = { readParam: async () => null, warehouseIds: async () => null, current: async () => ({}), assertCanWrite: async () => undefined };
  const ctx = (userId: string) => ({ requireTenantId: () => M, get: () => ({ tenantId: M, userId }) });
  /** Si el surtido o la revisión completos llaman a la mesa de pedidos, la simulación lo dice en vez de esconderlo. */
  const ordenes = new Proxy({}, { get: (_t, k) => () => { throw new Error(`la simulación no esperaba orders.${String(k)}`); } });
  const mesa = (userId: string) => new PresaleControlService(tk as never, ctx(userId) as never, scope as never);
  const surtido = (userId: string) => new PresalePickingService(tk as never, ctx(userId) as never, scope as never, ordenes as never, mesa(userId),
    { emitTo: () => undefined } as never, { sendToUser: async () => undefined } as never);
  const revision = (userId: string) => new PresaleReviewService(tk as never, scope as never, ordenes as never, surtido(userId));
  /** El PDF simulado guarda el HTML que se le pidió, para ver qué papel salió. */
  const papeles: string[] = [];
  const pdf = { renderPdf: async (html: string) => { papeles.push(html); return Buffer.from('%PDF-sim'); } };
  const guias = (userId: string) => new LoadGuideService(tk as never, ctx(userId) as never, scope as never, mesa(userId), pdf as never);
  /** El escritor de Kepler simulado: con la caja 4 abierta, sin ticket a mano, devuelve el ticket que escribiría. */
  const escritor = (hoy: string) => ({
    configuracion: () => ({ encendida: true, motivos: [] as string[] }),
    estadoParaCobrar: async () => ({ caja: { apertura: 143, abiertaEl: hoy }, marcaEnKepler: llamadas.length ? (llamadas[0].marca as string) : null, ticketsAMano: [] }),
    escribir: async (e: EntregaTicket): Promise<ResultadoTicketKepler> => {
      llamadas.push(e);
      return { estado: 'escrito', kepler: { sucursal: '01', caja: 4, ticket: '0009001', folioDigital: FOLIO_A, factura: '0009901', total: 20, tablaPoliza: 'kdc22612', poliza: 9001 } } as ResultadoTicketKepler;
    },
  });
  let hoy = '';
  const cobro = (userId: string) => new TicketKeplerService(tk as never, ctx(userId) as never, mesa(userId), escritor(hoy) as never);
  /** El renglón vivo del pedido (en una transacción now() no avanza: el quitado y el nuevo comparten hora). */
  const enGuia = async (orderId: string) =>
    (await trx('commercial.load_guide_orders').where({ order_id: orderId }).orderByRaw("(status = 'quitado'), added_at DESC").first('status', 'guide_id', 'removed_reason')) as
      { status: string; guide_id: string; removed_reason: string | null } | undefined;

  beforeAll(async () => {
    knex = knexFactory({ client: 'pg', connection: URL, pool: { min: 1, max: 1 } });
    const { rows } = await knex.raw('SELECT system_identifier::text AS id FROM pg_control_system()');
    if (rows[0].id === PROD_SYSTEM_ID) throw new Error('TP_IT_DB es PRODUCCIÓN. Me niego.');
    trx = await knex.transaction();
    await trx.raw(`SELECT set_config('app.tenant_id', ?, true)`, [M]);
    if (!(await trx.raw(`SELECT to_regclass('commercial.kepler_push_switch') AS r`)).rows[0].r) await (createRequire(__filename)(MIG(PQ20)) as { up: (k: Knex) => Promise<void> }).up(trx);
    // Una base local atrasada puede no traer la función de notas de crédito del ODS (en el CI y en prod existe).
    if (!(await trx.raw("SELECT to_regproc('analytics.erp_ticket_credit_notes') AS r")).rows[0].r) await (createRequire(__filename)(MIG(MCP71)) as { up: (k: Knex) => Promise<void> }).up(trx);
    await (createRequire(__filename)(MIG(MCP40)) as { up: (k: Knex) => Promise<void> }).up(trx);
    await trx('commercial.kepler_push_switch').where({ tenant_id: M, sucursal: '01', tipo: 'ticket_preventa' }).update({ encendida: true, tope_dia: 5 });
    hoy = (await trx.raw(`SELECT to_char((now() AT TIME ZONE 'America/Mexico_City')::date, 'YYYY-MM-DD') AS d`)).rows[0].d;

    const us = (await trx.raw(`SELECT id FROM identity.users WHERE tenant_id = ? AND deleted_at IS NULL ORDER BY created_at LIMIT 7`, [M])).rows as Array<{ id: string }>;
    // Siete personas si la base las tiene; con dos alcanza: las que deben ser distintas (dos vendedoras, dos
    // surtidores, quien entrega y quien liquida) caen en usuarios distintos.
    if (us.length < 2) throw new Error('NO MEDIDO: la base necesita al menos dos usuarios del tenant.');
    const de = (i: number, otro: number) => us[i]?.id ?? us[otro % us.length].id;
    [u.v1, u.v2, u.surtidor, u.surtidor2, u.revisa, u.guias, u.liquida] = [de(0, 0), de(1, 1), de(2, 0), de(3, 1), de(4, 0), de(5, 0), de(6, 1)];
    const [r1] = await trx('trade.catalogs').insert({ tenant_id: M, catalog_id: 'rutas', value: '9V911 SIM', erp_vendor_code: '9V911', erp_source_branch: '01' }).returning('id');
    const [r2] = await trx('trade.catalogs').insert({ tenant_id: M, catalog_id: 'rutas', value: '9V912 SIM', erp_vendor_code: '9V912', erp_source_branch: '01' }).returning('id');
    await trx('identity.users').where({ id: u.v1 }).update({ route_id: r1.id });
    await trx('identity.users').where({ id: u.v2 }).update({ route_id: r2.id });

    const w = (await trx('commercial.warehouses').where({ tenant_id: M, kepler_code: '01' }).first('id'))
      ?? (await trx('commercial.warehouses').insert({ tenant_id: M, code: 'SIM01', name: 'SIM 01', kepler_code: '01' }).returning('id'))[0];
    const marca = (await trx.raw('SELECT id FROM catalog.brands LIMIT 1')).rows[0]?.id;
    const [p1] = await trx('catalog.products').insert({ tenant_id: M, brand_id: marca, nombre: 'SIM PALETA', sku: 'SIMPV01' }).returning('id');
    const crear = async (k: keyof typeof pedido, vendedora: string, cliente: string, codigo: string) => {
      const [c] = await trx('commercial.customers').insert({ tenant_id: M, code: `K01-${cliente}`, name: `SIM ${cliente}`, erp_customer_code: cliente, erp_source_branch: '01' }).returning('id');
      const [o] = await trx('commercial.orders').insert({
        tenant_id: M, code: codigo, customer_id: c.id, user_id: vendedora, warehouse_id: w.id, status: 'confirmed', delivery_type: 'route', total: 20, requested_delivery_date: hoy,
      }).returning('id');
      await trx('commercial.order_lines').insert({ tenant_id: M, order_id: o.id, product_id: p1.id, line_number: 1, quantity: 2, unit_price: 10, line_subtotal: 20, line_tax: 0, line_total: 20, qty_unit: 'PZA', qty_factor: 1 });
      pedido[k] = o.id as string;
    };
    await crear('A', u.v1, '91101', 'PD-2026-95001');
    await crear('B', u.v1, '91102', 'PD-2026-95002');
    await crear('D', u.v1, '91103', 'PD-2026-95003');
    await crear('E', u.v2, '91104', 'PD-2026-95004');
    await crear('F', u.v1, '91105', 'PD-2026-95005');

    // De aquí en adelante, como la app: RLS vigente (FORCE) y sin privilegios de superusuario.
    await trx.raw('SET LOCAL ROLE app_runtime');
  }, 240_000);

  afterAll(async () => {
    if (trx && !trx.isCompleted()) await trx.rollback();
    await knex?.destroy();
  });

  it('1 · [vendedora] en «Llevar» ve sus pedidos A, B, D y F; el de otra vendedora (E) no', async () => {
    const campo = await guias(u.v1).campo({}, VENDEDORA);
    const mios = campo.available.map((p) => p.id);
    expect(mios).toEqual(expect.arrayContaining([pedido.A, pedido.B, pedido.D, pedido.F]));
    expect(mios).not.toContain(pedido.E);
    expect(campo.source).toBe('propios');
  });

  it('2 · [surtidor] empieza y surte A completo; otro surtidor no lo puede cerrar', async () => {
    await surtido(u.surtidor).start(pedido.A);
    const d = await surtido(u.surtidor).detail(pedido.A);
    const lines = d.lines.map((l) => ({ line_id: l.line_id, picked: l.qty }));
    expect(await status(surtido(u.surtidor2).finish(pedido.A, { lines }))).toBe(403);
    const r = await surtido(u.surtidor).finish(pedido.A, { lines });
    expect(r.outcome).toBe('completo');
    expect(await status(surtido(u.surtidor).finish(pedido.A, { lines }))).toBe(409);
  });

  it('3 · [cajera que revisa] cuenta A completo y lo da por revisado; revisarlo otra vez no se permite', async () => {
    const d = await revision(u.revisa).detail(pedido.A);
    const lines = d.lines.map((l) => ({ key: l.key, final: l.picked, counted: l.picked, identified_by: 'sku' as const }));
    await revision(u.revisa).finish(pedido.A, { lines });
    const pick = await trx('commercial.presale_picks').where({ order_id: pedido.A }).first('reviewed_at', 'reviewed_by');
    expect(pick.reviewed_at).toBeTruthy();
    expect(pick.reviewed_by).toBe(u.revisa);
    expect(await status(revision(u.revisa).finish(pedido.A, { lines }))).toBe(409);
  });

  it('4 · [cajera] cobra A en Kepler: un solo ticket, ligado con origen suite; el segundo clic no escribe otro', async () => {
    const v = await cobro(u.revisa).vistaPrevia(pedido.A, {});
    expect(v.reasons).toEqual([]);
    const r = await cobro(u.revisa).cobrar(pedido.A, {});
    expect(r.status).toBe('escrito');
    const r2 = await status(cobro(u.revisa).cobrar(pedido.A, {}));
    expect(llamadas).toHaveLength(1);
    expect(r2 === null || r2 === 409).toBe(true);
    const liga = await trx('commercial.order_kepler_documents').where({ order_id: pedido.A }).whereNull('unlinked_at').first('folio_digital', 'link_source');
    expect(liga).toMatchObject({ folio_digital: FOLIO_A, link_source: 'suite' });
    // B no se ha surtido: la compuerta no lo deja cobrar.
    expect((await cobro(u.revisa).vistaPrevia(pedido.B, {})).reasons.length).toBeGreaterThan(0);
  });

  it('5 · [vendedora] pesca A, B y D en una guía abierta; repetir A o que otra vendedora pesque A, no', async () => {
    const r = await guias(u.v1).cargar([pedido.A, pedido.B, pedido.D], {}, VENDEDORA);
    expect(r.mine).toHaveLength(1);
    guia1 = r.mine[0].id;
    expect(r.mine[0].status).toBe('abierta');
    expect(await status(guias(u.v1).cargar([pedido.A], {}, VENDEDORA))).toBe(409);
    expect(await status(guias(u.v2).cargar([pedido.A], {}, VENDEDORA))).toBe(404);
    // ⚠️ Hoy se pueden pescar B y D aunque no estén surtidos, revisados ni cobrados (lo que cambia MCP.53).
    expect((await enGuia(pedido.B))?.status).toBe('cargado');
  });

  it('6 · [vendedora] quita B de la guía mientras está abierta y lo vuelve a pescar', async () => {
    await guias(u.v1).descargar(pedido.B, {}, VENDEDORA);
    expect((await enGuia(pedido.B))?.status).toBe('quitado');
    const r = await guias(u.v1).cargar([pedido.B], {}, VENDEDORA);
    expect(r.mine.map((g) => g.id)).toEqual([guia1]);
    expect((await enGuia(pedido.B))?.status).toBe('cargado');
  });

  it('7 · [cajera de guías] D se canceló: al imprimir sale de la guía con motivo; la guía se congela con A y B', async () => {
    await trx('commercial.orders').where({ id: pedido.D }).update({ status: 'cancelled', cancelled_at: trx.fn.now() });
    const lista = await guias(u.guias).listar({}, CAJA);
    expect(lista.data.map((g) => g.id)).toContain(guia1);
    const { guia, pdf: papel } = await guias(u.guias).imprimir(guia1, {}, CAJA);
    expect(papel.length).toBeGreaterThan(0);
    expect(guia.status).toBe('impresa');
    expect((await enGuia(pedido.D))).toMatchObject({ status: 'quitado', removed_reason: 'Pedido cancelado antes de imprimir la guía' });
    const snap = (await trx('commercial.load_guides').where({ id: guia1 }).first('snapshot')).snapshot as { pedidos: Array<{ code: string }> };
    expect(snap.pedidos.map((p) => p.code).sort()).toEqual(['PD-2026-95001', 'PD-2026-95002']);
    // Reimprimir no cambia el papel firmado; quitar B ya no se puede.
    expect(papeles.at(-1)).not.toMatch(/REIMPRESIÓN/);
    expect((await guias(u.guias).imprimir(guia1, {}, CAJA)).guia.status).toBe('impresa');
    expect(papeles.at(-1)).toMatch(/REIMPRESIÓN/);
    expect((await trx('commercial.load_guides').where({ id: guia1 }).first('print_count')).print_count).toBe(2);
    expect(await status(guias(u.v1).descargar(pedido.B, {}, VENDEDORA))).toBe(409);
  });

  it('8 · [vendedora] lo que pesca después de imprimir va a OTRA guía, que no se entrega sin imprimir', async () => {
    const r = await guias(u.v1).cargar([pedido.F], {}, VENDEDORA);
    const nueva = (await enGuia(pedido.F))?.guide_id;
    expect(nueva).toBeTruthy();
    expect(nueva).not.toBe(guia1);
    expect(r.mine.map((g) => g.id)).toEqual(expect.arrayContaining([guia1, nueva]));
    expect(await mensaje(guias(u.v1).entregar({ order_id: pedido.F, folio_digital: '01UD1004-0009005', outcome: 'completo', cash_amount: 20, transfer_amount: 0 }, {}, VENDEDORA))).toMatch(/no se ha impreso/);
    expect(await mensaje(guias(u.v1).noEntregado({ order_id: pedido.F, reason: 'Tienda cerrada' }, {}, VENDEDORA))).toMatch(/impres/);
  });

  it('9 · [vendedora en ruta] entrega A con $20 en efectivo y B no se entregó (con motivo); repetir la entrega no duplica', async () => {
    const cuerpo = { order_id: pedido.A, folio_digital: FOLIO_A, outcome: 'completo' as const, cash_amount: 20, transfer_amount: 0 };
    await guias(u.v1).entregar(cuerpo, {}, VENDEDORA);
    await guias(u.v1).entregar(cuerpo, {}, VENDEDORA);
    expect(await trx('commercial.load_guide_orders').where({ order_id: pedido.A, status: 'entregado' }).count({ n: '*' }).first()).toMatchObject({ n: '1' });
    expect(await status(guias(u.v1).noEntregado({ order_id: pedido.B, reason: 'x' }, {}, VENDEDORA))).toBe(400);
    await guias(u.v1).noEntregado({ order_id: pedido.B, reason: 'Tienda cerrada' }, {}, VENDEDORA);
    expect((await enGuia(pedido.B))?.status).toBe('no_entregado');
  });

  it('10 · [cajera que liquida] cuadra la vuelta: la vendedora no liquida la suya; otra cajera cuenta $20 y cierra la guía una sola vez', async () => {
    const p = await guias(u.liquida).previewLiquidacion({ guide_ids: [guia1] }, {}, CAJA);
    expect(p).toMatchObject({ delivered: 1, not_delivered: 1, declared_cash: 20, declared_transfer: 0, blocked_reason: null });
    const cuerpo = { guide_ids: [guia1], cash_breakdown: { '20': 1 }, expected_declared_cash: 20, expected_declared_transfer: 0 };
    expect(await status(guias(u.v1).liquidar(cuerpo, {}, CAJA))).toBe(403);
    const { liquidacion } = await guias(u.liquida).liquidar(cuerpo, {}, CAJA);
    expect(liquidacion).toBeTruthy();
    expect((await trx('commercial.load_guides').where({ id: guia1 }).first('status')).status).toBe('liquidada');
    expect(await status(guias(u.liquida).liquidar(cuerpo, {}, CAJA))).toBe(409);
  });
});
