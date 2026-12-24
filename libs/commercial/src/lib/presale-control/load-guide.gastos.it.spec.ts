/**
 * `[MCP.83]` Gastos de ruta contra Postgres REAL como `app_runtime` (RLS), en una transacción que se revierte: se registran,
 * se anulan, bajan a la vista previa de la caja y la liquidación cuadra contándolos en «Retiros».
 *
 * Lo que NO es real: el total del ticket en Kepler (un mapa), el PDF y la subida de la foto (Cloudinary).
 *
 * ⛔ Sólo con `TP_IT_DB` local que no sea prod (`system_identifier`). Sin la variable se salta y lo dice.
 */
import { createRequire } from 'node:module';
import { resolve as resolvePath } from 'node:path';
import knexFactory, { type Knex } from 'knex';

import type { PresaleDeliverRequest } from '@megadulces/contracts';
import { baseRealDisponible } from '@megadulces/contracts/testing/suite-contra-base-real';
import { PresaleControlService } from './presale-control.service';
import { LoadGuideService, type QuienPide } from './load-guide.service';
import { LoadGuideExpensesService } from './load-guide-expenses.service';

const URL = process.env.TP_IT_DB ?? '';
const PROD_SYSTEM_ID = '7688376744939610156';
const M = '00000000-0000-0000-0000-00000000d01c';
const MIG = (f: string) => createRequire(__filename)(resolvePath(__dirname, `../../../../../database/migrations-newdb/${f}`)) as {
  up: (k: Knex) => Promise<void>; down: (k: Knex) => Promise<void>;
};
const R1 = '20261223001905_mcp79_liquidacion_con_medios.js';
const R2 = '20261223074601_mcp79_medios_en_la_entrega.js';
const R3 = '20261224002753_mcp83_gastos_de_ruta.js';

const suite = baseRealDisponible('los gastos de ruta no se ejercen', '[MCP.83]').medir ? describe : describe.skip;

async function status(p: Promise<unknown>): Promise<number | null> {
  try { await p; return null; } catch (e) { return (e as { getStatus?: () => number }).getStatus?.() ?? -1; }
}

const VENDEDORA: QuienPide = { repartidor: false, god: false };
const CAJA: QuienPide = { repartidor: false, god: false };

/** Inventados. */
const FOLIO = { A: '01UD1004-0083011', B: '01UD1004-0083012', C: '01UD1004-0083013' } as const;
const TOTAL: Record<string, number> = { [FOLIO.A]: 100, [FOLIO.B]: 50, [FOLIO.C]: 80 };

suite('[MCP.83] gastos de ruta (Postgres real, transacción revertida)', () => {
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
    await MIG(R3).up(trx);
    hoy = (await trx.raw(`SELECT to_char((now() AT TIME ZONE 'America/Mexico_City')::date, 'YYYY-MM-DD') AS d`)).rows[0].d;
    const us = (await trx.raw(`SELECT id FROM identity.users WHERE tenant_id = ? AND deleted_at IS NULL ORDER BY created_at LIMIT 2`, [M])).rows as Array<{ id: string }>;
    if (us.length < 2) throw new Error('NO MEDIDO: la base necesita al menos dos usuarios del tenant.');
    [u.v1, u.caja] = [us[0].id, us[1].id];
    const [r1] = await trx('trade.catalogs').insert({ tenant_id: M, catalog_id: 'rutas', value: '9V983 MCP83', erp_vendor_code: '9V983', erp_source_branch: '01' }).returning('id');
    await trx('identity.users').where({ id: u.v1 }).update({ route_id: r1.id });
    const w = (await trx('commercial.warehouses').where({ tenant_id: M, kepler_code: '01' }).first('id'))
      ?? (await trx('commercial.warehouses').insert({ tenant_id: M, code: 'MCP83', name: 'MCP83 01', kepler_code: '01' }).returning('id'))[0];
    const marca = (await trx.raw('SELECT id FROM catalog.brands LIMIT 1')).rows[0]?.id;
    const [prod] = await trx('catalog.products').insert({ tenant_id: M, brand_id: marca, nombre: 'MCP83 PALETA', sku: 'MCP831' }).returning('id');
    const crear = async (k: keyof typeof pedido, cliente: string, codigo: string, total: number) => {
      const [c] = await trx('commercial.customers').insert({ tenant_id: M, code: `K01-${cliente}`, name: `MCP83 ${cliente}`, erp_customer_code: cliente, erp_source_branch: '01' }).returning('id');
      const [o] = await trx('commercial.orders').insert({
        tenant_id: M, code: codigo, customer_id: c.id, user_id: u.v1, warehouse_id: w.id, status: 'confirmed', delivery_type: 'route', total, requested_delivery_date: hoy,
      }).returning('id');
      await trx('commercial.order_lines').insert({ tenant_id: M, order_id: o.id, product_id: prod.id, line_number: 1, quantity: 1, unit_price: total, line_subtotal: total, line_tax: 0, line_total: total, qty_unit: 'PZA', qty_factor: 1 });
      pedido[k] = o.id as string;
      await trx('commercial.order_kepler_documents').insert({ tenant_id: M, order_id: o.id, sucursal: '01', folio_digital: FOLIO[k], link_source: 'suite', linked_by: u.caja });
    };
    await crear('A', '98311', 'PD-2026-98311', 100);
    await crear('B', '98312', 'PD-2026-98312', 50);
    await crear('C', '98313', 'PD-2026-98313', 80);
    await trx.raw('SET LOCAL ROLE app_runtime');
    guia = (await guias(u.v1).cargar([pedido.A, pedido.B, pedido.C], {}, VENDEDORA)).mine[0].id;
    await guias(u.caja).imprimir(guia, {}, CAJA);
  }, 240_000);

  afterAll(async () => {
    if (trx && !trx.isCompleted()) await trx.rollback();
    await knex?.destroy();
  });

  const E1 = '83000000-0000-4000-8000-000000000001', E2 = '83000000-0000-4000-8000-000000000002';
  const foto = { buffer: Buffer.from('x'), mimetype: 'image/jpeg' } as Express.Multer.File;
  const fotos = { uploadImage: async () => ({ secure_url: 'https://prueba.invalid/1.jpg', public_id: 'prueba' }), deleteImage: async () => undefined };
  const gastos = (userId: string) => new LoadGuideExpensesService(tk as never, ctx(userId) as never, guias(userId), fotos as never);
  const filas = async () => Number((await trx('commercial.load_guide_expenses').where({ guide_id: guia }).count('* as n').first())?.n);

  it('se registra, repetir el envío no duplica, y otra persona no puede', async () => {
    const g = { id: E1, guide_id: guia, amount: '40.50', concept: 'Gasolina' };
    await gastos(u.v1).registrar(foto, g);
    await gastos(u.v1).registrar(foto, g);
    expect(await filas()).toBe(1);
    expect(await status(gastos(u.caja).registrar(foto, { ...g, id: E2 }))).toBe(404);
    const r = await guias(u.v1).campoConMedios({}, VENDEDORA);
    expect(r.expenses_enabled).toBe(true);
    expect(r.mine.find((x) => x.id === guia)?.expenses).toMatchObject([{ id: E1, amount: 40.5, concept: 'Gasolina' }]);
  });

  it('anulado ya no cuenta, pero la fila se queda', async () => {
    await gastos(u.v1).registrar(foto, { id: E2, guide_id: guia, amount: 10, concept: 'Caseta' });
    await gastos(u.v1).anular(E2);
    expect((await guias(u.v1).campo({}, VENDEDORA)).mine.find((x) => x.id === guia)?.expenses).toHaveLength(1);
    expect(await filas()).toBe(2);
  });

  it('la base frena lo que el servicio no debería dejar pasar, y la app no puede borrar', async () => {
    const pon = (x: object) => choca((sp) => sp('commercial.load_guide_expenses').where({ id: E1 }).update(x));
    expect(await pon({ amount: 0 })).toBe('load_guide_expenses_amount_ck');
    expect(await pon({ concept: '  ' })).toBe('load_guide_expenses_concept_ck');
    expect(await pon({ voided_at: trx.fn.now() })).toBe('load_guide_expenses_voided_ck');
    expect(await choca((sp) => sp('commercial.load_guide_expenses').del())).toMatch(/permission denied|permiso denegado/);
  });

  it('la caja lo ve, no puede cerrar sin contarlo, y contándolo en «Retiros» cuadra; después ya no cambia', async () => {
    for (const k of ['A', 'B', 'C'] as const) await guias(u.v1).entregar(cuerpo(k, { cash_amount: TOTAL[FOLIO[k]] }), {}, VENDEDORA);
    const p = await guias(u.caja).previewLiquidacion({ guide_ids: [guia] }, {}, CAJA);
    expect(p).toMatchObject({ documents_total: 230, declared_cash: 230, declared_expenses: 40.5, expenses: [{ concept: 'Gasolina' }], blocked_reason: null });
    // 230 − 40.50 = 189.50 en billetes y monedas.
    const pide = {
      guide_ids: [guia], cash_breakdown: { '100': 1, '50': 1, '20': 1, '10': 1, '5': 1, '2': 2, '0.5': 1 }, expected_declared_cash: 230, expected_declared_transfer: 0,
      expected_documents_total: 230, expected_documents_without_total: 0, counted_media: { retiros: 40.5 },
    };
    expect(await status(guias(u.caja).liquidar(pide, {}, CAJA))).toBe(409);
    const { liquidacion } = await guias(u.caja).liquidar({ ...pide, expected_declared_expenses: 40.5 }, {}, CAJA);
    expect(liquidacion).toMatchObject({ kepler_difference: 0, kepler_balanced: true, incident_type: null });
    expect(papeles.at(-1)).toContain('Gasto de ruta: Gasolina');
    expect(await status(gastos(u.v1).anular(E1))).toBe(409);
  });

  it('bajar la migración se niega si ya hay gastos', async () => {
    await trx.raw('RESET ROLE');
    expect(await choca((sp) => MIG(R3).down(sp))).toMatch(/perdería/);
  });
});
