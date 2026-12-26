/**
 * `[MCP.79]` R2 — La vendedora declara cómo le pagaron (tarjeta, crédito, cheque) al entregar, contra Postgres REAL como
 * `app_runtime` (RLS), en una transacción que se revierte. Corren los servicios reales con el cuerpo que manda la app
 * (`presale-load.component.ts`, `confirmarEntrega`).
 *
 * Lo que NO es real: el total del ticket en Kepler (`totalesDocumentos` lee el ODS, vacío en una base local; aquí un mapa
 * folio → total) y el PDF.
 *
 * ⛔ Sólo con `TP_IT_DB` local que no sea prod (`system_identifier`). Sin la variable se salta y lo dice.
 *
 *   TP_IT_DB=postgresql://…@127.0.0.1:<puerto>/<base local migrada> npx vitest run --root libs/commercial entrega-medios
 */
import { createRequire } from 'node:module';
import { resolve as resolvePath } from 'node:path';
import knexFactory, { type Knex } from 'knex';

import { hojaDeLiquidacion, type PresaleDeliverRequest } from '@megadulces/contracts';
import { baseRealDisponible } from '@megadulces/contracts/testing/suite-contra-base-real';
import { PresaleControlService } from './presale-control.service';
import { LoadGuideService, type QuienPide } from './load-guide.service';
import { DevolucionesService } from './devoluciones/devoluciones.service';

const URL = process.env.TP_IT_DB ?? '';
const PROD_SYSTEM_ID = '7688376744939610156';
const M = '00000000-0000-0000-0000-00000000d01c';
const MIG = (f: string) => createRequire(__filename)(resolvePath(__dirname, `../../../../../database/migrations-newdb/${f}`)) as {
  up: (k: Knex) => Promise<void>; down: (k: Knex) => Promise<void>;
};
const R1 = '20261223001905_mcp79_liquidacion_con_medios.js';
const R2 = '20261223074601_mcp79_medios_en_la_entrega.js';

const suite = baseRealDisponible('lo que declara la vendedora por medio no se ejerce', '[MCP.79 R2]').medir ? describe : describe.skip;

async function status(p: Promise<unknown>): Promise<number | null> {
  try { await p; return null; } catch (e) { return (e as { getStatus?: () => number }).getStatus?.() ?? -1; }
}

const VENDEDORA: QuienPide = { repartidor: false, god: false };
const CAJA: QuienPide = { repartidor: false, god: false };

/** Inventados. */
const FOLIO = { A: '01UD1004-0079011', B: '01UD1004-0079012', C: '01UD1004-0079013' } as const;
const TOTAL: Record<string, number> = { [FOLIO.A]: 100, [FOLIO.B]: 50, [FOLIO.C]: 80 };

suite('[MCP.79] R2 la vendedora dice cómo le pagaron (Postgres real, transacción revertida)', () => {
  let knex: Knex;
  let trx: Knex.Transaction;
  const u = { v1: '', caja: '' };
  const pedido: Record<'A' | 'B' | 'C', string> = { A: '', B: '', C: '' };
  let guia = '';
  let hoy = '';

  const tk = { run: <T>(a: unknown, b?: unknown) => trx.transaction((sp) => (typeof a === 'function' ? (a as (t: Knex.Transaction) => Promise<T>) : (b as (t: Knex.Transaction) => Promise<T>))(sp)) };
  const scope = { readParam: async () => null, warehouseIds: async () => null, current: async () => ({}), assertCanWrite: async () => undefined };
  const ctx = (userId: string) => ({ requireTenantId: () => M, get: () => ({ tenantId: M, userId }) });
  const papeles: string[] = [];
  const pdf = {
    renderPdf: async (html: string) => { papeles.push(html); return Buffer.from('%PDF-sim'); },
    renderRollo: async (html: string) => { papeles.push(html); return Buffer.from('%PDF-sim'); },
  };
  const presale = (userId: string) => new PresaleControlService(tk as never, ctx(userId) as never, scope as never);
  const guias = (userId: string) => {
    const s = new LoadGuideService(tk as never, ctx(userId) as never, scope as never, presale(userId), pdf as never);
    (s as unknown as { totalesDocumentos: (t: unknown, f: string[]) => Promise<Map<string, number | null>> }).totalesDocumentos =
      async (_t, folios) => new Map(folios.filter((f) => f in TOTAL).map((f) => [f, TOTAL[f]]));
    return s;
  };
  /** El cuerpo que arma la app: `confirmarEntrega` (declared_media sólo si hay algún medio). */
  const cuerpo = (k: keyof typeof pedido, x: Partial<PresaleDeliverRequest>): PresaleDeliverRequest =>
    ({ order_id: pedido[k], folio_digital: FOLIO[k], outcome: 'completo', cash_amount: 0, transfer_amount: 0, ...x });
  const renglon = (k: keyof typeof pedido) => trx('commercial.load_guide_orders').where({ order_id: pedido[k] }).first('status', 'cash_amount', 'declared_media');
  /** Una escritura que debe chocar con un CHECK, en un savepoint para no tumbar la transacción. */
  const choca = async (fn: (sp: Knex.Transaction) => Promise<unknown>): Promise<string> => {
    try { await trx.transaction(async (sp) => { await fn(sp); }); return ''; } catch (e) { return (e as { constraint?: string }).constraint ?? (e as Error).message; }
  };

  beforeAll(async () => {
    knex = knexFactory({ client: 'pg', connection: URL, pool: { min: 1, max: 1 } });
    const { rows } = await knex.raw('SELECT system_identifier::text AS id FROM pg_control_system()');
    if (rows[0].id === PROD_SYSTEM_ID) throw new Error('TP_IT_DB es PRODUCCIÓN. Me niego.');
    trx = await knex.transaction();
    await trx.raw(`SELECT set_config('app.tenant_id', ?, true)`, [M]);
    // Idempotentes: en una base local atrasada se aplican DENTRO de la transacción.
    await MIG(R1).up(trx);
    await MIG(R2).up(trx);
    hoy = (await trx.raw(`SELECT to_char((now() AT TIME ZONE 'America/Mexico_City')::date, 'YYYY-MM-DD') AS d`)).rows[0].d;
    const us = (await trx.raw(`SELECT id FROM identity.users WHERE tenant_id = ? AND deleted_at IS NULL ORDER BY created_at LIMIT 2`, [M])).rows as Array<{ id: string }>;
    if (us.length < 2) throw new Error('NO MEDIDO: la base necesita al menos dos usuarios del tenant.');
    [u.v1, u.caja] = [us[0].id, us[1].id];
    const [r1] = await trx('trade.catalogs').insert({ tenant_id: M, catalog_id: 'rutas', value: '9V978 MCP79B', erp_vendor_code: '9V978', erp_source_branch: '01' }).returning('id');
    await trx('identity.users').where({ id: u.v1 }).update({ route_id: r1.id });
    const w = (await trx('commercial.warehouses').where({ tenant_id: M, kepler_code: '01' }).first('id'))
      ?? (await trx('commercial.warehouses').insert({ tenant_id: M, code: 'MCP79B', name: 'MCP79B 01', kepler_code: '01' }).returning('id'))[0];
    const marca = (await trx.raw('SELECT id FROM catalog.brands LIMIT 1')).rows[0]?.id;
    const [prod] = await trx('catalog.products').insert({ tenant_id: M, brand_id: marca, nombre: 'MCP79B PALETA', sku: 'MCP79B1' }).returning('id');
    const crear = async (k: keyof typeof pedido, cliente: string, codigo: string, total: number) => {
      const [c] = await trx('commercial.customers').insert({ tenant_id: M, code: `K01-${cliente}`, name: `MCP79B ${cliente}`, erp_customer_code: cliente, erp_source_branch: '01' }).returning('id');
      const [o] = await trx('commercial.orders').insert({
        tenant_id: M, code: codigo, customer_id: c.id, user_id: u.v1, warehouse_id: w.id, status: 'confirmed', delivery_type: 'route', total, requested_delivery_date: hoy,
      }).returning('id');
      await trx('commercial.order_lines').insert({ tenant_id: M, order_id: o.id, product_id: prod.id, line_number: 1, quantity: 1, unit_price: total, line_subtotal: total, line_tax: 0, line_total: total, qty_unit: 'PZA', qty_factor: 1 });
      pedido[k] = o.id as string;
      await trx('commercial.order_kepler_documents').insert({ tenant_id: M, order_id: o.id, sucursal: '01', folio_digital: FOLIO[k], link_source: 'suite', linked_by: u.caja });
    };
    await crear('A', '97911', 'PD-2026-97911', 100);
    await crear('B', '97912', 'PD-2026-97912', 50);
    await crear('C', '97913', 'PD-2026-97913', 80);
    await trx.raw('SET LOCAL ROLE app_runtime');
    guia = (await guias(u.v1).cargar([pedido.A, pedido.B, pedido.C], {}, VENDEDORA)).mine[0].id;
    await guias(u.caja).imprimir(guia, {}, CAJA);
  }, 240_000);

  afterAll(async () => {
    if (trx && !trx.isCompleted()) await trx.rollback();
    await knex?.destroy();
  });

  it('la app recibe los medios que puede declarar: los de la regla de la caja que se reciben en la ruta', async () => {
    expect((await guias(u.v1).campoConMedios({}, VENDEDORA)).payment_media).toEqual(['tarjeta', 'creditos', 'cheques']);
  });

  it('NEGATIVO: un medio que no se recibe en la ruta, un importe raro o negativo no se guardan; el pedido sigue en camino', async () => {
    for (const malo of [{ bitcoin: 100 }, { retiros: 100 }, { transferencia: 100 }, { tarjeta: -1 }, { tarjeta: '0x64' }, { tarjeta: true }, { tarjeta: [100] }, [100]]) {
      expect(await status(guias(u.v1).entregar(cuerpo('A', { declared_media: malo as never }), {}, VENDEDORA))).toBe(400);
    }
    expect(await renglon('A')).toMatchObject({ status: 'cargado', declared_media: null });
  });

  it('NEGATIVO: si la caja apaga un medio, la app ya no lo ofrece y el servidor no lo acepta', async () => {
    await trx.raw('RESET ROLE');
    await trx('commercial.presale_liquidation_settings').where({ tenant_id: M }).update({ media: JSON.stringify(['tarjeta', 'transferencia', 'cheques', 'retiros']) });
    await trx.raw('SET LOCAL ROLE app_runtime');
    expect((await guias(u.v1).campoConMedios({}, VENDEDORA)).payment_media).toEqual(['tarjeta', 'cheques']);
    expect(await status(guias(u.v1).entregar(cuerpo('B', { declared_media: { creditos: 50 } }), {}, VENDEDORA))).toBe(400);
    await trx.raw('RESET ROLE');
    await trx('commercial.presale_liquidation_settings').where({ tenant_id: M })
      .update({ media: JSON.stringify(['tarjeta', 'transferencia', 'creditos', 'cheques', 'retiros']) });
    await trx.raw('SET LOCAL ROLE app_runtime');
  });

  it('un toque «Tarjeta $100», «Crédito $50» y «parte y parte» $30 + $50 cheque: se guarda por medio y repetir no duplica', async () => {
    // Lo que manda la app: el importe como número (ngModel de un input number) o como texto.
    await guias(u.v1).entregar(cuerpo('A', { declared_media: { tarjeta: 100 } }), {}, VENDEDORA);
    await guias(u.v1).entregar(cuerpo('B', { declared_media: { creditos: '50' as never } }), {}, VENDEDORA);
    const d = await guias(u.v1).entregar(cuerpo('C', { cash_amount: 30, declared_media: { cheques: 50 } }), {}, VENDEDORA);
    expect(await renglon('A')).toMatchObject({ status: 'entregado', declared_media: { tarjeta: 100 } });
    expect(await renglon('B')).toMatchObject({ status: 'entregado', declared_media: { creditos: 50 } });
    expect(await renglon('C')).toMatchObject({ status: 'entregado', declared_media: { cheques: 50 } });
    // La respuesta trae lo declarado por pedido, y la hoja de la app lo suma por medio.
    const g = d.mine.find((x) => x.id === guia)!;
    expect(g.orders.find((o) => o.order_id === pedido.A)?.declared_media).toEqual({ tarjeta: 100 });
    expect(hojaDeLiquidacion(g.orders)).toMatchObject({
      entregados: 3, efectivo: 30, cobrado: 230, tickets: 230, diferencia: 0,
      medios: { tarjeta: { total: 100, pedidos: 1 }, creditos: { total: 50, pedidos: 1 }, cheques: { total: 50, pedidos: 1 } },
    });
    // El reintento (doble toque, señal que vuelve) no escribe otra vez.
    await guias(u.v1).entregar(cuerpo('A', { declared_media: { tarjeta: 100 } }), {}, VENDEDORA);
    expect(await renglon('A')).toMatchObject({ declared_media: { tarjeta: 100 } });
  });

  it('la caja ve lo declarado por medio: vista previa, «sin explicar» en cero y el cuadre con medios no ve error de captura', async () => {
    const p = await guias(u.caja).previewLiquidacion({ guide_ids: [guia] }, {}, CAJA);
    expect(p).toMatchObject({ documents_total: 230, declared_cash: 30, declared_transfer: 0, declared_media: { tarjeta: 100, creditos: 50, cheques: 50 }, unexplained_difference: 0, blocked_reason: null });
    // La mesa (encargada) también lo ve en «Cobró».
    const [row] = await presale(u.caja).pedidosParaGuias(trx, { almacenes: null, orderIds: [pedido.A] });
    expect(row.delivery?.declared_media).toEqual({ tarjeta: 100 });
    // NEGATIVO: una pantalla vieja (sin `counted_media`) no puede cerrar lo declarado en tarjeta, crédito o cheque sin contarlo.
    expect(await status(guias(u.caja).liquidar({
      guide_ids: [guia], cash_breakdown: { '20': 1, '10': 1 }, expected_declared_cash: 30, expected_declared_transfer: 0, notes: 'pantalla vieja',
    }, {}, CAJA))).toBe(409);
    // La cajera cuenta $30 y los mismos medios: cuadra, sin incidencia.
    const { liquidacion } = await guias(u.caja).liquidar({
      guide_ids: [guia], cash_breakdown: { '20': 1, '10': 1 }, expected_declared_cash: 30, expected_declared_transfer: 0,
      expected_documents_total: 230, expected_documents_without_total: 0, counted_media: { tarjeta: 100, creditos: 50, cheques: 50 },
    }, {}, CAJA);
    expect(liquidacion).toMatchObject({ kepler_difference: 0, kepler_balanced: true, incident_type: null });
    // El comprobante que se firma dice con qué pagó cada pedido.
    const html = papeles.at(-1) ?? '';
    expect(html).toContain('Tarjeta $100.00');
    expect(html).toContain('Cheque $50.00');
  });

  it('devoluciones: pagado con tarjeta o cheque NO se lee como «sin cobrar»; a crédito, sí', async () => {
    const dev = new DevolucionesService(tk as never, ctx(u.caja) as never, scope as never, {} as never);
    const cobro = (k: keyof typeof pedido) => (dev as unknown as { cobro: (t: Knex.Transaction, o: string, f: string) => Promise<unknown> }).cobro(trx, pedido[k], FOLIO[k]);
    expect(await cobro('A')).toEqual({ medio: 'otro_medio', cobrado: 100 });
    expect(await cobro('C')).toEqual({ medio: 'otro_medio', cobrado: 80 });
    // Una venta a crédito no es cobro: el cliente no pagó (su nota baja lo que debe).
    expect(await cobro('B')).toEqual({ medio: 'sin_cobrar', cobrado: 0 });
  });

  it('la base frena lo que el servicio no debería dejar pasar (CHECK de la migración)', async () => {
    const upd = (k: keyof typeof pedido, m: unknown) => (sp: Knex.Transaction) =>
      sp('commercial.load_guide_orders').where({ order_id: pedido[k] }).update({ declared_media: JSON.stringify(m) });
    expect(await choca(upd('A', { bitcoin: 1 }))).toBe('load_guide_orders_medios_ck');
    expect(await choca(upd('A', { tarjeta: -1 }))).toBe('load_guide_orders_medios_ck');
    expect(await choca(upd('A', { tarjeta: '100' }))).toBe('load_guide_orders_medios_ck');
    expect(await choca(upd('A', [100]))).toBe('load_guide_orders_medios_ck');
    // Una forma válida sí entra (el CHECK no es más estricto que la regla).
    expect(await choca(upd('A', { tarjeta: 99.5, cheques: 0 }))).toBe('');
    // Devoluciones admite el cobro nuevo.
    const def = (await trx.raw(`SELECT pg_get_constraintdef(oid) AS d FROM pg_constraint WHERE conname = 'presale_returns_collected_ck'`)).rows[0]?.d ?? '';
    expect(def).toContain('otro_medio');
  });

  it('bajar la migración se niega si ya hay entregas con medios', async () => {
    await trx.raw('RESET ROLE');
    expect(await choca((sp) => MIG(R2).down(sp))).toMatch(/ya declararon medios/);
    await trx.raw('SET LOCAL ROLE app_runtime');
  });
});
