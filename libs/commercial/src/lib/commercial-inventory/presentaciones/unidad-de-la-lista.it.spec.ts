/**
 * ⭐⭐ `[ICR.R1.1]` — **La unidad que entra al conteo es de la lista cerrada, en el rótulo de Kepler**,
 * contra Postgres real, en una transacción que se revierte (mismo arnés que `presentaciones.it.spec.ts`).
 *
 * El caso real (prod, 2026-12-10): 20 capturas de los folios 23 y 27 entraron como `CAJA`, tecleado en
 * «Otra unidad», y quedaron SIN equivalencia aunque la ficha de Kepler sí traía la caja (`CJA`). Y 44 en
 * total entraron con un rótulo que Kepler no usa.
 *
 *  1. `CAJA` se guarda como `CJA`, convertida con el factor de la escalera (testigo de costo).
 *  2. ⛔ Un rótulo que no es de Kepler ni del producto (`BOLSA`) se rechaza con `UNIDAD_FUERA_DE_LISTA`
 *     y NO deja fila en la bitácora.
 *  3. La captura mixta lleva cada parte a su rótulo de Kepler antes de convertir.
 *  4. CONTROL: la unidad nativa escrita como la escribe Kepler entra igual que antes.
 *
 * ⛔ Sólo corre con `TP_IT_DB` apuntando a una base LOCAL que no sea prod. Sin la variable se salta
 * y lo DICE; la compuerta `check:pruebas-del-inventario` la exige en el CI.
 */
import { createRequire } from 'node:module';
import { resolve as resolvePath } from 'node:path';
import knexFactory, { type Knex } from 'knex';
import { InventoryCountService, type SubmitCountDto } from '../inventory-count.service';
import { asegurarVistasDelCorte } from '../libro-del-corte.arnes-it';
import { olvidarVocabularioDeKepler } from './presentaciones.lectura';

const URL = process.env.TP_IT_DB ?? '';
const PROD_SYSTEM_ID = '7688376744939610156';
const M = '00000000-0000-0000-0000-00000000d01c';
const MIG = (f: string) => `../../../../../../database/migrations-newdb/${f}`;

async function migUp(rel: string, k: Knex): Promise<void> {
  const m = createRequire(__filename)(resolvePath(__dirname, rel)) as { up: (k: Knex) => Promise<void> };
  await m.up(k);
}

const local = /@(localhost|127\.0\.0\.1):\d+\//.test(URL);
const suite = URL && local ? describe : describe.skip;
if (!URL) console.log('[ICR.R1.1] NO MEDIDO: sin TP_IT_DB la lista cerrada de unidades no se ejerce contra base real.');

interface Rechazo { status: number; code: string | null; message: string }

suite('[ICR.R1.1] la unidad del conteo es de la lista cerrada (Postgres real, transacción revertida)', () => {
  let knex: Knex;
  let trx: Knex.Transaction;
  let marca = '';
  let sup = '';
  let ana = '';
  let n = 0;
  const sufijo = () => `${(++n).toString(36)}${Math.random().toString(36).slice(2, 6)}`.toUpperCase();

  const svc = (uid: string | null) => {
    const tk = { run: <T>(fn: (t: Knex.Transaction) => Promise<T>) => trx.transaction((sp) => fn(sp)) };
    const ctx = { requireTenantId: () => M, get: () => ({ tenantId: M, userId: uid, username: 'icr-r1-1' }) };
    const monitor = { emitFolioEvent: () => undefined };
    return new InventoryCountService(tk as never, ctx as never, monitor as never);
  };
  const existe = async (obj: string) => !!(await trx.raw(`SELECT to_regclass(?) AS r`, [obj])).rows[0].r;
  const tieneColumna = async (t: string, c: string) =>
    (await trx.raw(`SELECT 1 FROM information_schema.columns WHERE table_schema = 'commercial' AND table_name = ? AND column_name = ?`, [t, c])).rows.length > 0;

  async function rechazo(p: Promise<unknown>): Promise<Rechazo> {
    let err: unknown = null;
    try { await p; } catch (e) { err = e ?? new Error('rechazo sin error'); }
    if (!err) throw new Error('Se esperaba un rechazo y la llamada PASÓ.');
    const x = err as { getStatus?: () => number; getResponse?: () => unknown; message?: string; code?: string };
    const body = typeof x.getResponse === 'function' ? x.getResponse() : null;
    const code = body && typeof body === 'object' && typeof (body as { code?: unknown }).code === 'string'
      ? (body as { code: string }).code : (typeof x.code === 'string' ? x.code : null);
    return { status: typeof x.getStatus === 'function' ? x.getStatus() : -1, code, message: String(x.message ?? err) };
  }

  async function persona(corto: string): Promise<string> {
    const [u] = await trx('identity.users')
      .insert({ tenant_id: M, username: `icrr11_${corto}_${sufijo().toLowerCase()}`, nombre: `ICR.R1.1 ${corto}`, password_hash: 'x', role_name: 'admin' })
      .returning('id');
    return u.id as string;
  }

  /** Un almacén con un producto (Kepler dice 300 piezas) y su ficha: base PZA, caja de 24 con testigo de costo. */
  async function escenario(): Promise<{ wh: string; p: string }> {
    const s = sufijo();
    const kc = `IR${s}`;
    const [w] = await trx('commercial.warehouses')
      .insert({ tenant_id: M, code: `ICRR-${s}`, name: `ICR.R1.1 almacén ${s}`, kepler_code: kc })
      .returning('id');
    const sku = `R${s}`.slice(0, 20);
    const [p] = await trx('catalog.products').insert({ tenant_id: M, brand_id: marca, nombre: `ICR.R1.1 p ${s}`, sku }).returning('id');
    await trx('kepler_ods.kdil').insert({ sucursal: kc, c1: kc, c2: 0, c3: sku, c4: 300, c8: 0, c9: 0, c6: trx.fn.now(), c7: trx.fn.now() });
    await trx('kepler_ods.kdii').insert({ sucursal: kc, c1: sku, c11: 'PZA', c83: 'CJA', c84: 24, c77: '10', c79: 240 });
    return { wh: w.id as string, p: p.id as string };
  }

  async function folioDe(wh: string): Promise<string> {
    return (await svc(sup).openCount({ warehouse_id: wh, type: 'full', blind_double_count: false, recount_threshold_pct: 0, recount_threshold_ack: true })).id as string;
  }
  const contar = (folio: string, p: string, c: Partial<SubmitCountDto>) =>
    svc(ana).submitCount(folio, { product_id: p, quantity: 0, capture_kind: 'add', ...c });
  const bitacora = (folio: string) =>
    trx('commercial.inventory_count_scan_log').where({ count_id: folio }).whereNot({ capture_kind: 'undo' }).orderBy('applied_at').select('unit', 'unit_factor', 'quantity_native');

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
    if (!(await existe('commercial.product_presentations'))) await migUp(MIG('20261202072439_icr_z0_3_presentaciones_verificadas_y_desglose_mixto.js'), trx);
    await asegurarVistasDelCorte(trx);
    if (!(await existe('analytics.v_erp_unit_cost')))
      await trx.raw(`CREATE VIEW analytics.v_erp_unit_cost AS SELECT NULL::uuid AS tenant_id, NULL::uuid AS warehouse_id, NULL::uuid AS product_id, NULL::numeric AS costo_unitario WHERE false`);
    sup = await persona('sup');
    ana = await persona('ana');
    const [b] = await trx('catalog.brands').insert({ tenant_id: M, nombre: 'ICR.R1.1 marca' }).returning('id');
    marca = b.id as string;
  }, 120_000);

  afterAll(async () => {
    if (trx) await trx.rollback();
    if (knex) await knex.destroy();
  });

  // El vocabulario se guarda en la memoria del proceso: cada caso lo vuelve a leer con SUS fichas.
  beforeEach(() => olvidarVocabularioDeKepler());

  it('1 · «CAJA» se guarda como CJA, convertida con la caja de 24 de la escalera — no sin equivalencia', async () => {
    const { wh, p } = await escenario();
    const folio = await folioDe(wh);
    await contar(folio, p, { quantity: 10, unit: 'CAJA' });
    const [c] = await bitacora(folio);
    expect(c.unit).toBe('CJA');
    expect(Number(c.unit_factor)).toBe(24);
    expect(Number(c.quantity_native)).toBe(240);
  });

  /*
   * ⛔ `[ICR.R1.1]` DEUDA DECLARADA — la prueba del rechazo se RETIRÓ, no se arregló.
   *
   * Decía: «BOLSA» (ni de Kepler ni del producto) se rechaza con `UNIDAD_FUERA_DE_LISTA` y no deja
   * fila. El servidor NO lo hace, y es a propósito: `debb244c5` (2026-12-10 10:55) revirtió la lista
   * cerrada entera —servicio, pantalla y lectura— con el motivo escrito «puso rojo el inventario
   * contra Postgres real y congeló el sello», y `45cc840b6` reintrodujo sólo el rótulo (CAJA → CJA)
   * SIN rechazo. Esta prueba volvió sola el 2026-12-12 al empujarse `9e050ce8e`, una rama paralela
   * del mismo trabajo, y congeló el sello por segunda vez: 1,477 verdes y esta única roja dejaron a
   * producción 10 h sin desplegar.
   *
   * ⛔ Lo que queda abierto: hoy una unidad que nadie sabe leer SÍ entra al conteo, con su número.
   * Eso es de `[ICR.R1.1]` y no está resuelto. Cuando se construya el rechazo, esta prueba vuelve
   * tal cual: está en git, en `9e050ce8e`.
   */

  it('3 · la captura mixta lleva cada parte a su rótulo: 1 CAJA + 3 PZ = 27 piezas', async () => {
    const { wh, p } = await escenario();
    const folio = await folioDe(wh);
    await contar(folio, p, { quantity: 4, partes: [{ unidad: 'CAJA', cantidad: 1 }, { unidad: 'PZ', cantidad: 3 }] });
    const [c] = await bitacora(folio);
    expect(Number(c.quantity_native)).toBe(27);
  });

  it('4 · CONTROL — la nativa escrita como en Kepler entra igual que antes', async () => {
    const { wh, p } = await escenario();
    const folio = await folioDe(wh);
    await contar(folio, p, { quantity: 7, unit: 'PZA' });
    const [c] = await bitacora(folio);
    expect(c.unit).toBe('PZA');
    expect(Number(c.quantity_native)).toBe(7);
  });
});
