/**
 * ⭐⭐ `[ICR.Z0.3]` + `[ICR.Z1.4]` **`submitCount` usa el factor VERIFICADO y acepta la captura mixta**
 * (enganche del agente L sobre las piezas del agente N2) — contra Postgres real, transacción revertida.
 *
 *  1. Caja con factor verificado (Kepler con testigo de costo, o presentación verificada) → convierte, y
 *     la bitácora dice de dónde salió (`unit_source`).
 *  2. ⛔ Caja SIN factor verificado (la ficha trae 24 pero sin costo que lo confirme) → sin equivalencia,
 *     nunca convertida con un número adivinado; CONTROL: lo que declara quien cuenta sigue mandando.
 *  3. Mixta completa «3 cajas + 7 piezas» → UNA fila en la unidad nativa con su desglose.
 *  4. ⛔ Mixta con una parte sin factor → `MIXTA`, sin equivalencia, con el desglose para el supervisor.
 *  5. ⛔ Rechazos: PARTES_NO_SUMAN, PARTES_SOLO_SUMAN, PARTES_VACIAS, UNIDAD_REPETIDA,
 *     FRACCION_EN_UNIDAD_ENTERA; CONTROL: el kilo sí lleva decimales.
 *
 * ⛔ Sólo corre con `TP_IT_DB` apuntando a una base LOCAL que no sea prod.
 */
import { createRequire } from 'node:module';
import { resolve as resolvePath } from 'node:path';
import knexFactory, { type Knex } from 'knex';
import { InventoryCountService, type SubmitCountDto } from './inventory-count.service';
import { asegurarVistasDelCorte } from './libro-del-corte.arnes-it';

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
if (!URL) console.log('[ICR.Z1.4] NO MEDIDO: sin TP_IT_DB la captura mixta no se ejerce contra base real.');

interface Rechazo { status: number; code: string | null }
interface FilaDeBitacora { unit: string | null; unit_factor: string | number | null; unit_source: string | null; quantity_native: string | number; presentation_breakdown: { unidad: string; cantidad: number; factor: number | null; base: number | null }[] | null }

suite('[ICR.Z0.3][ICR.Z1.4] submitCount con factor verificado y captura mixta (Postgres real, transacción revertida)', () => {
  let knex: Knex;
  let trx: Knex.Transaction;
  let marca = '';
  let sup = '';
  let ana = '';
  let n = 0;
  const sufijo = () => `${(++n).toString(36)}${Math.random().toString(36).slice(2, 6)}`.toUpperCase();
  const tk = { run: <T>(fn: (t: Knex.Transaction) => Promise<T>) => trx.transaction((sp) => fn(sp)) };
  const svc = (uid: string) =>
    new InventoryCountService(tk as never, { requireTenantId: () => M, get: () => ({ tenantId: M, userId: uid, username: 'icr-z14' }) } as never, { emitFolioEvent: () => undefined } as never);
  const existe = async (obj: string) => !!(await trx.raw(`SELECT to_regclass(?) AS r`, [obj])).rows[0].r;
  const tieneColumna = async (t: string, c: string) =>
    (await trx.raw(`SELECT 1 FROM information_schema.columns WHERE table_schema = 'commercial' AND table_name = ? AND column_name = ?`, [t, c])).rows.length > 0;

  async function rechazo(p: Promise<unknown>): Promise<Rechazo> {
    let err: unknown = null;
    try { await p; } catch (e) { err = e ?? new Error('rechazo sin error'); }
    if (!err) throw new Error('Se esperaba un rechazo y la llamada PASÓ.');
    const x = err as { getStatus?: () => number; getResponse?: () => unknown };
    const body = typeof x.getResponse === 'function' ? x.getResponse() : null;
    const code = body && typeof body === 'object' && typeof (body as { code?: unknown }).code === 'string' ? (body as { code: string }).code : null;
    return { status: typeof x.getStatus === 'function' ? x.getStatus() : -1, code };
  }

  /** Un almacén con un producto (Kepler: 300 en la base) y su ficha de Kepler (`kdii`). */
  async function escenario(ficha: Record<string, unknown>): Promise<{ folio: string; p: string }> {
    const s = sufijo();
    const kc = `IX${s}`;
    const [w] = await trx('commercial.warehouses').insert({ tenant_id: M, code: `ICRX-${s}`, name: `ICR.Z14 almacén ${s}`, kepler_code: kc }).returning('id');
    const sku = `X${s}`.slice(0, 20);
    const [p] = await trx('catalog.products').insert({ tenant_id: M, brand_id: marca, nombre: `ICR.Z14 p ${s}`, sku }).returning('id');
    await trx('kepler_ods.kdil').insert({ sucursal: kc, c1: kc, c2: 0, c3: sku, c4: 300, c8: 0, c9: 0, c6: trx.fn.now(), c7: trx.fn.now() });
    await trx('kepler_ods.kdii').insert({ sucursal: kc, c1: sku, c11: 'PZA', ...ficha });
    const folio = (await svc(sup).openCount({ warehouse_id: w.id, type: 'full', blind_double_count: false, recount_threshold_pct: 0, recount_threshold_ack: true } as never)).id as string;
    return { folio, p: p.id as string };
  }
  const contar = (folio: string, p: string, dto: Partial<SubmitCountDto>) =>
    svc(ana).submitCount(folio, { product_id: p, quantity: 0, capture_kind: 'add', ...dto }) as Promise<Record<string, unknown>>;
  const bitacora = async (folio: string): Promise<FilaDeBitacora[]> =>
    trx('commercial.inventory_count_scan_log').where({ count_id: folio }).orderBy('applied_at').select('unit', 'unit_factor', 'unit_source', 'quantity_native', 'presentation_breakdown');
  const num = (v: unknown) => (v == null ? null : Number(v));

  beforeAll(async () => {
    knex = knexFactory({ client: 'pg', connection: URL, pool: { min: 1, max: 1 } });
    const { rows } = await knex.raw('SELECT system_identifier::text AS sid FROM pg_control_system()');
    if (rows[0].sid === PROD_SYSTEM_ID) throw new Error('⛔ TP_IT_DB apunta a PRODUCCIÓN. Abortado.');
    trx = await knex.transaction();
    await trx.raw(`SELECT set_config('app.tenant_id', ?, true)`, [M]);
    if (!(await existe('commercial.v_product_bin_location'))) await migUp(MIG('20261127150434_icr_c0_v_product_bin_location.js'), trx);
    if (!(await tieneColumna('inventory_count_scan_log', 'unit_source'))) await migUp(MIG('20261201134131_icr_m44_procedencia_del_factor_declarado.js'), trx);
    if (!(await tieneColumna('inventory_counts', 'cut_at'))) await migUp(MIG('20261202000453_icr_z0_corte_y_capitan_del_folio_total.js'), trx);
    if (!(await tieneColumna('inventory_count_scan_log', 'capture_kind'))) await migUp(MIG('20261202000639_icr_z1_14_la_captura_suma_y_se_deshace.js'), trx);
    if (!(await tieneColumna('inventory_count_scan_log', 'client_captured_at'))) await migUp(MIG('20261202005143_icr_z1_3_la_captura_lleva_el_nivel_y_el_mapa_se_completa.js'), trx);
    await migUp(MIG('20261202072439_icr_z0_3_presentaciones_verificadas_y_desglose_mixto.js'), trx);
    await asegurarVistasDelCorte(trx);
    if (!(await existe('analytics.v_erp_unit_cost')))
      await trx.raw(`CREATE VIEW analytics.v_erp_unit_cost AS SELECT NULL::uuid AS tenant_id, NULL::uuid AS warehouse_id, NULL::uuid AS product_id, NULL::numeric AS costo_unitario WHERE false`);
    for (const k of ['sup', 'ana'] as const) {
      const [u] = await trx('identity.users').insert({ tenant_id: M, username: `icrz14_${k}_${sufijo().toLowerCase()}`, nombre: `ICR.Z14 ${k}`, password_hash: 'x', role_name: 'admin' }).returning('id');
      if (k === 'sup') sup = u.id as string; else ana = u.id as string;
    }
    const [b] = await trx('catalog.brands').insert({ tenant_id: M, nombre: 'ICR.Z14 marca' }).returning('id');
    marca = b.id as string;
  }, 120_000);

  afterAll(async () => {
    if (trx && !trx.isCompleted()) await trx.rollback();
    if (knex) await knex.destroy();
  });

  it('⭐ caja con factor VERIFICADO (Kepler con testigo de costo) convierte y lo dice: 3 CJA = 72 piezas, erp_resuelto', async () => {
    const e = await escenario({ c83: 'CJA', c84: 24, c77: '10', c79: 240 });
    const r = await contar(e.folio, e.p, { quantity: 3, unit: 'CJA' });
    expect(r['factor_origen']).toBe('erp_resuelto');
    const [f] = await bitacora(e.folio);
    expect([f.unit, num(f.unit_factor), num(f.quantity_native), f.unit_source]).toEqual(['CJA', 24, 72, 'erp_resuelto']);
  });

  it('⭐ una presentación verificada en el conteo gana sobre la ficha', async () => {
    const e = await escenario({ c83: 'CJA', c84: 24, c77: '10', c79: 240 });
    await trx('commercial.product_presentations').insert({
      tenant_id: M, product_id: e.p, unit: 'CJA', factor: 20, origin: 'verificado_en_conteo', method: 'declarado', status: 'vigente', verified_by: sup, created_by: sup, updated_by: sup,
    });
    await contar(e.folio, e.p, { quantity: 2, unit: 'CJA' });
    const [f] = await bitacora(e.folio);
    expect([num(f.unit_factor), num(f.quantity_native), f.unit_source]).toEqual([20, 40, 'verificado_en_conteo']);
  });

  it('⛔ caja SIN factor verificado (24 sin testigo de costo) queda SIN EQUIVALENCIA, nunca convertida; CONTROL: el factor que declara quien cuenta manda', async () => {
    const e = await escenario({ c83: 'CJA', c84: 24 });
    // El RELLENO que antes convertía: el código de la caja trae 24 en el catálogo, sin nadie que lo verificara.
    const { sku } = await trx('catalog.products').where({ id: e.p }).first();
    await trx('catalog.product_barcodes').insert({ tenant_id: M, sku, barcode: `99${sufijo()}`, unit: 'CJA', factor: 24, source: 'icr-z14', is_primary: false, product_id: e.p });
    const r = await contar(e.folio, e.p, { quantity: 3, unit: 'CJA' });
    expect(r['conversion_pendiente']).toBe(true);
    const e2 = await escenario({ c83: 'CJA', c84: 24 });
    await contar(e2.folio, e2.p, { quantity: 3, unit: 'CJA', unit_factor: 10 });
    const [sin] = await bitacora(e.folio);
    const [dec] = await bitacora(e2.folio);
    expect([sin.unit, sin.unit_factor, num(sin.quantity_native)]).toEqual(['CJA', null, 3]);
    expect([num(dec.unit_factor), num(dec.quantity_native), dec.unit_source]).toEqual([10, 30, 'declarado_por_contador']);
  });

  it('⭐ mixta completa «3 cajas + 7 piezas» → UNA fila en la nativa (79) con su desglose', async () => {
    const e = await escenario({ c83: 'CJA', c84: 24, c77: '10', c79: 240 });
    const r = await contar(e.folio, e.p, { quantity: 10, partes: [{ unidad: 'CJA', cantidad: 3 }, { unidad: 'PZA', cantidad: 7 }] });
    expect(r['partes']).toMatchObject({ completa: true, base_total: 79, pendientes: [] });
    const filas = await bitacora(e.folio);
    expect(filas).toHaveLength(1);
    expect([filas[0].unit, num(filas[0].unit_factor), num(filas[0].quantity_native), filas[0].unit_source]).toEqual(['PZA', 1, 79, 'captura_mixta']);
    expect(filas[0].presentation_breakdown?.map((d) => [d.unidad, d.cantidad, d.factor, d.base])).toEqual([['CJA', 3, 24, 72], ['PZA', 7, 1, 7]]);
    expect(num((await trx('commercial.inventory_count_items').where({ count_id: e.folio, product_id: e.p }).first()).count_1)).toBe(79);
  });

  it('⛔ mixta con una parte sin factor → MIXTA sin equivalencia, y el desglose dice cuál falta', async () => {
    const e = await escenario({ c83: 'CJA', c84: 24, c77: '10', c79: 240 });
    const r = await contar(e.folio, e.p, { quantity: 5, partes: [{ unidad: 'CJA', cantidad: 3 }, { unidad: 'PAQ', cantidad: 2 }] });
    expect(r['partes']).toMatchObject({ completa: false, pendientes: ['PAQ'] });
    expect(r['conversion_pendiente']).toBe(true);
    const [f] = await bitacora(e.folio);
    expect([f.unit, f.unit_factor]).toEqual(['MIXTA', null]);
    expect(f.presentation_breakdown?.map((d) => [d.unidad, d.base])).toEqual([['CJA', 72], ['PAQ', null]]);
  });

  it('⛔ rechazos de la mixta con su código; nada queda en la bitácora; CONTROL: el kilo lleva decimales', async () => {
    const e = await escenario({ c83: 'CJA', c84: 24, c77: '10', c79: 240 });
    const casos: [Partial<SubmitCountDto>, string][] = [
      [{ quantity: 9, partes: [{ unidad: 'CJA', cantidad: 3 }, { unidad: 'PZA', cantidad: 7 }] }, 'PARTES_NO_SUMAN'],
      [{ quantity: 10, capture_kind: 'replace', partes: [{ unidad: 'CJA', cantidad: 3 }, { unidad: 'PZA', cantidad: 7 }] }, 'PARTES_SOLO_SUMAN'],
      [{ quantity: 0, partes: [] }, 'PARTES_VACIAS'],
      [{ quantity: 4, partes: [{ unidad: 'CJA', cantidad: 3 }, { unidad: 'cja', cantidad: 1 }] }, 'UNIDAD_REPETIDA'],
      [{ quantity: 2.5, partes: [{ unidad: 'CJA', cantidad: 2.5 }] }, 'FRACCION_EN_UNIDAD_ENTERA'],
    ];
    for (const [dto, code] of casos) {
      const x = await rechazo(contar(e.folio, e.p, dto));
      expect([x.status, x.code]).toEqual([400, code]);
    }
    expect(await bitacora(e.folio)).toHaveLength(0);

    // Granel por kilo: la base de la ficha es KG y 1.25 kg es válido.
    const kilo = await escenario({ c11: 'KG' });
    const r = await contar(kilo.folio, kilo.p, { quantity: 1.25, partes: [{ unidad: 'KG', cantidad: 1.25 }] });
    expect(r['partes']).toMatchObject({ completa: true, base_total: 1.25 });
  });
});
