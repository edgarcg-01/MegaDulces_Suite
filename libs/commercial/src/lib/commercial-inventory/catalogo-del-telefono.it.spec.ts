/**
 * ⭐⭐ `[ICR.Z1.19]` El catálogo del teléfono (red lenta) contra Postgres real, transacción revertida.
 *
 *  1. Trae lo que la tarjeta necesita: nombre, marca, códigos (el de CAJA con su unidad), unidades con
 *     su factor VERIFICADO (la caja con testigo de costo: 24; sin testigo: null, nunca el relleno) y la
 *     unidad por omisión.
 *  2. ⛔ CIEGO: ningún renglón trae existencia, teórico, conteos, precio ni costo (lista blanca), y la
 *     función que arma el renglón tira lo que no está en ella (negativa).
 *  3. El tamaño y el tiempo con un folio del tamaño real (~2,000 productos).
 *
 * ⛔ Sólo corre con `TP_IT_DB` apuntando a una base LOCAL que no sea prod.
 */
import { createRequire } from 'node:module';
import { resolve as resolvePath } from 'node:path';
import knexFactory, { type Knex } from 'knex';
import { InventoryCountService } from './inventory-count.service';
import { asegurarVistasDelCorte } from './libro-del-corte.arnes-it';
import { CAMPOS_DEL_CATALOGO, catalogoDelTelefono, filaDelCatalogo, type FilaDelCatalogoDelTelefono } from './catalogo-del-telefono';

const URL = process.env.TP_IT_DB ?? '';
const PROD_SYSTEM_ID = '7688376744939610156';
const M = '00000000-0000-0000-0000-00000000d01c';
const MIG = (f: string) => `../../../../../database/migrations-newdb/${f}`;
async function migUp(rel: string, k: Knex): Promise<void> {
  const m = createRequire(__filename)(resolvePath(__dirname, rel)) as { up: (k: Knex) => Promise<void> };
  await m.up(k);
}
const local = /@(localhost|127\.0\.0\.1):\d+\//.test(URL);
const suite = URL && local ? describe : describe.skip;
if (!URL) console.log('[ICR.Z1.19] NO MEDIDO: sin TP_IT_DB el catálogo del teléfono no se ejerce contra base real.');

suite('[ICR.Z1.19] catálogo del teléfono (Postgres real, transacción revertida)', () => {
  let knex: Knex;
  let trx: Knex.Transaction;
  let marca = '';
  let sup = '';
  let n = 0;
  const sufijo = () => `${(++n).toString(36)}${Math.random().toString(36).slice(2, 6)}`.toUpperCase();
  const tk = { run: <T>(fn: (t: Knex.Transaction) => Promise<T>) => trx.transaction((sp) => fn(sp)) };
  const svc = () => new InventoryCountService(tk as never, { requireTenantId: () => M, get: () => ({ tenantId: M, userId: sup, username: 'icr-z119' }) } as never, { emitFolioEvent: () => undefined } as never);
  const existe = async (obj: string) => !!(await trx.raw(`SELECT to_regclass(?) AS r`, [obj])).rows[0].r;
  const tieneColumna = async (t: string, c: string) =>
    (await trx.raw(`SELECT 1 FROM information_schema.columns WHERE table_schema = 'commercial' AND table_name = ? AND column_name = ?`, [t, c])).rows.length > 0;

  /** Un almacén con `cuantos` productos; el primero con caja verificada y código de caja. */
  async function escenario(cuantos: number): Promise<{ wh: string; kc: string; ids: string[]; skus: string[] }> {
    const s = sufijo();
    const kc = `IT${s}`.slice(0, 10);
    const [w] = await trx('commercial.warehouses').insert({ tenant_id: M, code: `ICRT-${s}`, name: `ICR.Z119 ${s}`, kepler_code: kc }).returning('id');
    const filas = Array.from({ length: cuantos }, (_, i) => ({ tenant_id: M, brand_id: marca, nombre: `ICR.Z119 producto ${i} ${s}`, sku: `T${s}${i}`.slice(0, 20) }));
    const ids: string[] = [];
    for (let i = 0; i < filas.length; i += 500) {
      const r = await trx('catalog.products').insert(filas.slice(i, i + 500)).returning('id');
      ids.push(...r.map((x: { id: string }) => x.id));
    }
    const skus = filas.map((f) => f.sku);
    for (let i = 0; i < skus.length; i += 500)
      await trx('kepler_ods.kdil').insert(skus.slice(i, i + 500).map((sku) => ({ sucursal: kc, c1: kc, c2: 0, c3: sku, c4: 10, c8: 0, c9: 0, c6: trx.fn.now(), c7: trx.fn.now() })));
    return { wh: w.id as string, kc, ids, skus };
  }

  beforeAll(async () => {
    knex = knexFactory({ client: 'pg', connection: URL, pool: { min: 1, max: 1 } });
    const { rows } = await knex.raw('SELECT system_identifier::text AS sid FROM pg_control_system()');
    if (rows[0].sid === PROD_SYSTEM_ID) throw new Error('⛔ TP_IT_DB apunta a PRODUCCIÓN. Abortado.');
    trx = await knex.transaction();
    await trx.raw(`SELECT set_config('app.tenant_id', ?, true)`, [M]);
    if (!(await existe('commercial.v_product_bin_location'))) await migUp(MIG('20261127150434_icr_c0_v_product_bin_location.js'), trx);
    if (!(await tieneColumna('inventory_counts', 'cut_at'))) await migUp(MIG('20261202000453_icr_z0_corte_y_capitan_del_folio_total.js'), trx);
    await migUp(MIG('20261202072439_icr_z0_3_presentaciones_verificadas_y_desglose_mixto.js'), trx);
    await asegurarVistasDelCorte(trx);
    if (!(await existe('analytics.v_erp_unit_cost')))
      await trx.raw(`CREATE VIEW analytics.v_erp_unit_cost AS SELECT NULL::uuid AS tenant_id, NULL::uuid AS warehouse_id, NULL::uuid AS product_id, NULL::numeric AS costo_unitario WHERE false`);
    const [u] = await trx('identity.users').insert({ tenant_id: M, username: `icrz119_${sufijo().toLowerCase()}`, nombre: 'ICR.Z119 sup', password_hash: 'x', role_name: 'admin' }).returning('id');
    sup = u.id as string;
    const [b] = await trx('catalog.brands').insert({ tenant_id: M, nombre: 'ICR.Z119 Ferrero' }).returning('id');
    marca = b.id as string;
  }, 120_000);

  afterAll(async () => {
    if (trx && !trx.isCompleted()) await trx.rollback();
    if (knex) await knex.destroy();
  });

  it('⭐ trae nombre, marca, códigos con su unidad, unidades con factor VERIFICADO y unidad por omisión', async () => {
    const e = await escenario(2);
    const [caja, suelto] = e.ids;
    // Caja verificada: la ficha de Kepler trae CJA 24 con testigo de costo (240 = 24 × 10).
    await trx('kepler_ods.kdii').insert({ sucursal: e.kc, c1: e.skus[0], c11: 'PZA', c83: 'CJA', c84: 24, c77: '10', c79: 240 });
    // El otro: caja 12 SIN testigo de costo (relleno): no es verificada.
    await trx('kepler_ods.kdii').insert({ sucursal: e.kc, c1: e.skus[1], c11: 'PZA', c83: 'CJA', c84: 12 });
    await trx('catalog.product_barcodes').insert([
      { tenant_id: M, sku: e.skus[0], barcode: `75${sufijo()}1`, unit: 'PZA', factor: 1, source: 'icr-z119', is_primary: true, product_id: caja },
      { tenant_id: M, sku: e.skus[0], barcode: `75${sufijo()}2`, unit: 'CJA', factor: 24, source: 'icr-z119', is_primary: false, product_id: caja },
      { tenant_id: M, sku: e.skus[1], barcode: `75${sufijo()}3`, unit: 'PZA', factor: 1, source: 'icr-z119', is_primary: true, product_id: suelto },
      { tenant_id: M, sku: e.skus[1], barcode: `75${sufijo()}4`, unit: 'CJA', factor: 12, source: 'icr-z119', is_primary: false, product_id: suelto },
    ]);
    const folio = (await svc().openCount({ warehouse_id: e.wh, type: 'full', blind_double_count: false, recount_threshold_pct: 0, recount_threshold_ack: true } as never)).id as string;
    const cat = await catalogoDelTelefono(trx, { id: folio, warehouse_id: e.wh });
    const a = cat.find((r) => r.product_id === caja) as FilaDelCatalogoDelTelefono;
    const b = cat.find((r) => r.product_id === suelto) as FilaDelCatalogoDelTelefono;
    expect(a).toMatchObject({ brand_name: 'ICR.Z119 Ferrero', unit_default: 'PZA' });
    expect(a.units_available).toEqual([
      { unit: 'PZA', factor: 1, factor_origen: 'nativa', es_nativa: true },
      { unit: 'CJA', factor: 24, factor_origen: 'erp_resuelto', es_nativa: false },
    ]);
    expect(a.barcodes.map((x) => x.unit).sort()).toEqual(['CJA', 'PZA']);
    // ⛔ El 12 del catálogo es relleno: la caja de «b» queda SIN factor (la captura quedará sin equivalencia).
    expect(b.units_available.find((u) => u.unit === 'CJA')).toEqual({ unit: 'CJA', factor: null, factor_origen: null, es_nativa: false });
  });

  it('⛔ CIEGO: sólo los campos de la lista blanca (ni existencia, ni teórico, ni conteos, ni precio); NEGATIVA: lo que se cuele se tira', async () => {
    const e = await escenario(3);
    const folio = (await svc().openCount({ warehouse_id: e.wh, type: 'full', blind_double_count: false, recount_threshold_pct: 0, recount_threshold_ack: true } as never)).id as string;
    const cat = await catalogoDelTelefono(trx, { id: folio, warehouse_id: e.wh });
    expect(cat.length).toBe(3);
    const prohibidos = /expected|teoric|existencia|stock|count_|conteo|precio|price|costo|cost|qty|cantidad/i;
    for (const r of cat) {
      expect(Object.keys(r).sort()).toEqual([...CAMPOS_DEL_CATALOGO].sort());
      expect(JSON.stringify(Object.keys(r)), 'un campo del conteo se coló al teléfono').not.toMatch(prohibidos);
    }
    // Negativa: si una consulta futura trajera el teórico, el armado del renglón lo tira.
    const colado = filaDelCatalogo({ ...cat[0], expected_qty: 99, count_1: 3, costo_unitario: 12.5 } as FilaDelCatalogoDelTelefono & Record<string, unknown>);
    expect(Object.keys(colado).sort()).toEqual([...CAMPOS_DEL_CATALOGO].sort());
    expect(JSON.stringify(colado)).not.toMatch(/expected_qty|count_1|costo_unitario/);
  });

  it('el tamaño y el tiempo con un folio del tamaño real (2,000 productos)', async () => {
    const e = await escenario(2000);
    const folio = (await svc().openCount({ warehouse_id: e.wh, type: 'full', blind_double_count: false, recount_threshold_pct: 0, recount_threshold_ack: true } as never)).id as string;
    const t0 = Date.now();
    const cat = await catalogoDelTelefono(trx, { id: folio, warehouse_id: e.wh });
    const ms = Date.now() - t0;
    const bytes = Buffer.byteLength(JSON.stringify(cat));
    console.log(`[ICR.Z1.19] catálogo del teléfono: ${cat.length} productos · ${(bytes / 1024).toFixed(0)} KB sin comprimir · ${ms} ms (base local)`);
    expect(cat.length).toBe(2000);
    expect(bytes).toBeLessThan(2_000_000);
  }, 180_000);
});
