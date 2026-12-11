/**
 * ⭐⭐ `[ICR.R2d]` — **«No hay» se dice con un botón, y queda dicho** (D16), contra Postgres real, en una transacción
 * que se revierte.
 *
 * Medido en prod el 2026-12-11: 93 capturas y 14 recuentos con cantidad 0, ninguno distinguible de un dedo que se
 * resbaló (Recontar pedía «0 si no hay ninguna»).
 *
 *  A. Contar (`submitCount`):
 *     1. «No hay» entra como una captura `add` de 0 MARCADA (`none_found`), y la respuesta lo dice;
 *     2. ⛔ con algo tuyo ya anotado de ese producto aquí, se rechaza (409 `NO_HAY_CON_LO_ANOTADO`) y no escribe nada;
 *     3. ⛔ «No hay» con cantidad, o con «Corregir», se rechaza (400) antes de tocar la base;
 *     4. CONTROL (D16): un 0 tecleado sin marca sigue entrando un inventario más, y queda SIN marca;
 *     5. ⛔ la base misma no deja guardar un «No hay» con cantidad (`ck_inv_scanlog_none_found`).
 *  B. Recontar (`Recuento13Service.hacer`) en un 13+13 real:
 *     6. «No hay» deja la tarea hecha con 0 y marcada; ⛔ en el barrido se rechaza.
 *  C. Fijar a mano (`resolveItem`):
 *     7. ⛔ 2.5 en un producto que Kepler lleva en piezas se rechaza (`FRACCION_EN_UNIDAD_ENTERA`); CONTROL: en kilos no.
 *
 * ⛔ Sólo base LOCAL (`TP_IT_DB`), verificada por `system_identifier`. Sin la variable se salta y lo DICE; la compuerta
 * `check:pruebas-del-inventario` la exige en el CI. ⚠️ No se ejerce RLS (superusuario).
 */
import { randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';
import { resolve as resolvePath } from 'node:path';
import knexFactory, { type Knex } from 'knex';
import { InventoryCountService, type SubmitCountDto } from './inventory-count.service';
import { InventoryRackQueueService } from './inventory-rack-queue.service';
import { asegurarVistasDelCorte } from './libro-del-corte.arnes-it';
import { Recuento13Service } from './trece-mas-trece/recuento13.service';

/* eslint-disable @typescript-eslint/no-explicit-any */

const URL = process.env.TP_IT_DB ?? '';
const SID_PROD = '7688376744939610156';
const M = '00000000-0000-0000-0000-00000000d01c';
const MIG = (f: string) => `../../../../../database/migrations-newdb/${f}`;
const local = /@(localhost|127\.0\.0\.1):\d+\//.test(URL);
const suite = URL && local ? describe : describe.skip;
if (!URL) console.log('[ICR.R2d] NO MEDIDO: sin TP_IT_DB «No hay» no se ejerce contra base real.');

async function migUp(rel: string, k: Knex): Promise<void> {
  const m = createRequire(__filename)(resolvePath(__dirname, rel)) as { up: (k: Knex) => Promise<void> };
  await m.up(k);
}

suite('[ICR.R2d] «No hay» con el botón (Postgres real, transacción revertida)', () => {
  let knex: Knex;
  let trx: Knex.Transaction;
  let n = 0;
  const s = () => `${(++n).toString(36)}${Math.random().toString(36).slice(2, 6)}`.toUpperCase();
  const U: Record<string, string> = {};
  let marca = '';

  const tk = {
    run: <T>(fn: (t: Knex.Transaction) => Promise<T>) =>
      trx.transaction(async (sp) => {
        await sp.raw(`SELECT set_config('app.tenant_id', ?, true)`, [M]);
        return fn(sp);
      }),
  };
  const ctx = (uid: string) => ({ requireTenantId: () => M, get: () => ({ tenantId: M, userId: uid, username: 'icr-r2d' }) });
  const conteo = (p: string) => new InventoryCountService(tk as never, ctx(U[p]) as never, { emitFolioEvent: () => undefined } as never);
  const cola = (p: string) => new InventoryRackQueueService(tk as never, ctx(U[p]) as never);
  const rec = (p: string) => new Recuento13Service(tk as never, ctx(U[p]) as never, conteo(p));

  async function rechazo(x: Promise<unknown>): Promise<{ status: number; code?: string; message: string }> {
    try {
      await x;
    } catch (e: any) {
      const r = typeof e?.getResponse === 'function' ? e.getResponse() : null;
      return { status: typeof e?.getStatus === 'function' ? e.getStatus() : -1, code: r?.code, message: String(r?.message ?? e?.message ?? e) };
    }
    throw new Error('Se esperaba un rechazo y la llamada PASÓ.');
  }

  /** Un producto con su ficha de Kepler en la unidad base `base` (PZA o KG). */
  async function producto(kc: string, existencia: number, base = 'PZA'): Promise<{ p: string; sku: string }> {
    const sku = `NH${s()}`.slice(0, 20);
    const [p] = await trx('catalog.products').insert({ tenant_id: M, brand_id: marca, nombre: `ICR.R2d ${sku}`, sku }).returning('id');
    await trx('kepler_ods.kdil').insert({ sucursal: kc, c1: kc, c2: 0, c3: sku, c4: existencia, c8: 0, c9: 0, c6: trx.fn.now(), c7: trx.fn.now() });
    await trx('kepler_ods.kdii').insert({ sucursal: kc, c1: sku, c11: base, c83: 'CJA', c84: 24, c77: '10', c79: 240 });
    return { p: p.id as string, sku };
  }

  beforeAll(async () => {
    knex = knexFactory({ client: 'pg', connection: URL, pool: { min: 1, max: 1 } });
    const { rows } = await knex.raw('SELECT system_identifier::text AS sid FROM pg_control_system()');
    if (rows[0].sid === SID_PROD) throw new Error('⛔ TP_IT_DB apunta a PRODUCCIÓN. Abortado.');
    trx = await knex.transaction();
    await trx.raw(`SELECT set_config('app.tenant_id', ?, true)`, [M]);
    const tiene = async (t: string) =>
      (await trx.raw(`SELECT 1 FROM information_schema.columns WHERE table_schema = 'commercial' AND table_name = ? AND column_name = 'none_found'`, [t])).rows.length > 0;
    if (!(await tiene('inventory_count_scan_log')) || !(await tiene('inventory_count_recounts')))
      await migUp(MIG('20261211083136_icr_r2d_no_hay_se_dice_con_un_boton.js'), trx);
    await asegurarVistasDelCorte(trx);
    for (const p of ['sup', 'ana', 'c1', 'r1', 'edgar']) {
      const [u] = await trx('identity.users').insert({ tenant_id: M, username: `r2d_${p}_${s().toLowerCase()}`, nombre: `R2d ${p}`, password_hash: 'x', role_name: 'admin' }).returning('id');
      U[p] = u.id;
    }
    const [b] = await trx('catalog.brands').insert({ tenant_id: M, nombre: 'ICR.R2d marca' }).returning('id');
    marca = b.id as string;
  }, 120_000);

  afterAll(async () => {
    if (trx && !trx.isCompleted()) await trx.rollback();
    if (knex) await knex.destroy();
  });

  // ── A. Contar ───────────────────────────────────────────────────────────────────────────────────────────────
  describe('A · submitCount', () => {
    let folio = '';
    let X = '';
    let Y = '';
    let Z = '';
    const contar = (p: string, dto: Partial<SubmitCountDto>) =>
      conteo('ana').submitCount(folio, { product_id: p, quantity: 0, capture_kind: 'add', scan_uuid: randomUUID(), ...dto } as SubmitCountDto) as Promise<Record<string, unknown>>;
    const filas = (p: string) =>
      trx('commercial.inventory_count_scan_log as l')
        .join('commercial.inventory_count_items as i', 'i.id', 'l.item_id')
        .where({ 'l.count_id': folio, 'i.product_id': p })
        .orderBy('l.applied_at')
        .select('l.capture_kind', 'l.quantity_native', 'l.none_found');

    beforeAll(async () => {
      const k = s();
      const kc = `NA${k}`.slice(0, 10);
      const [w] = await trx('commercial.warehouses').insert({ tenant_id: M, code: `R2D-${k}`, name: `ICR.R2d ${k}`, kepler_code: kc }).returning('id');
      X = (await producto(kc, 10)).p;
      Y = (await producto(kc, 5)).p;
      Z = (await producto(kc, 3)).p;
      folio = (await conteo('sup').openCount({ warehouse_id: w.id, type: 'full', blind_double_count: false, recount_threshold_pct: 0, recount_threshold_ack: true } as never)).id as string;
    }, 120_000);

    it('1 · «No hay» entra como una captura add de 0 MARCADA, y la respuesta lo dice', async () => {
      const r = await contar(Y, { none_found: true });
      expect(r['none_found']).toBe(true);
      const f = await filas(Y);
      expect(f.map((x: any) => [x.capture_kind, Number(x.quantity_native), x.none_found])).toEqual([['add', 0, true]]);
    });

    it('2 · ⛔ con algo tuyo ya anotado aquí, «No hay» se rechaza (409) y no escribe nada', async () => {
      await contar(X, { quantity: 5 });
      const r = await rechazo(contar(X, { none_found: true }));
      expect(r).toMatchObject({ status: 409, code: 'NO_HAY_CON_LO_ANOTADO' });
      expect(r.message).toContain('Ya anotaste 5');
      expect((await filas(X)).map((x: any) => x.none_found)).toEqual([false]);
    });

    it('3 · ⛔ «No hay» con cantidad, con «Corregir» o con un valor que no es sí/no: 400 antes de tocar la base', async () => {
      expect(await rechazo(contar(Z, { none_found: true, quantity: 3 }))).toMatchObject({ status: 400, code: 'NO_HAY_CON_CANTIDAD' });
      expect(await rechazo(contar(Z, { none_found: true, capture_kind: 'replace' }))).toMatchObject({ status: 400, code: 'NO_HAY_CON_LO_ANOTADO' });
      expect(await rechazo(contar(Z, { none_found: 'si' as never }))).toMatchObject({ status: 400, code: 'NO_HAY_INVALIDO' });
      expect(await filas(Z)).toEqual([]);
    });

    it('4 · CONTROL (D16): un 0 tecleado sin marca sigue entrando, y queda SIN marca', async () => {
      const r = await contar(Z, { quantity: 0 });
      expect(r['none_found']).toBe(false);
      expect((await filas(Z)).map((x: any) => [Number(x.quantity_native), x.none_found])).toEqual([[0, false]]);
    });

    it('5 · ⛔ la base no deja guardar un «No hay» con cantidad (ck_inv_scanlog_none_found)', async () => {
      const item = (await trx('commercial.inventory_count_items').where({ count_id: folio, product_id: X }).first('id')).id;
      const intento = trx.transaction((sp) =>
        sp('commercial.inventory_count_scan_log').insert({
          tenant_id: M, count_id: folio, scan_uuid: randomUUID(), item_id: item, slot: 'count_1', applied_by: U.ana, applied_at: sp.fn.now(),
          quantity: 2, quantity_native: 2, capture_kind: 'add', none_found: true,
        }),
      );
      await expect(intento).rejects.toThrow(/ck_inv_scanlog_none_found/);
    });

    it('7 · ⛔ fijar a mano 2.5 en un producto en piezas: FRACCION_EN_UNIDAD_ENTERA; CONTROL: 2 no tropieza con esa regla', async () => {
      const item = (await trx('commercial.inventory_count_items').where({ count_id: folio, product_id: X }).first('id')).id;
      expect(await rechazo(conteo('sup').resolveItem(folio, item, { final_qty: 2.5, reason_code: 'error_conteo' } as never))).toMatchObject({ status: 400, code: 'FRACCION_EN_UNIDAD_ENTERA' });
      const entero = await rechazo(conteo('sup').resolveItem(folio, item, { final_qty: 2, reason_code: 'error_conteo' } as never)).catch(() => null);
      expect(entero?.code).not.toBe('FRACCION_EN_UNIDAD_ENTERA');
    });

    it('7b · CONTROL: en un producto que Kepler lleva en kilos, 2.5 no tropieza con esa regla', async () => {
      const k = s();
      const kc = `NK${k}`.slice(0, 10);
      const [w] = await trx('commercial.warehouses').insert({ tenant_id: M, code: `R2K-${k}`, name: `ICR.R2d kg ${k}`, kepler_code: kc }).returning('id');
      const K = (await producto(kc, 4, 'KG')).p;
      const f2 = (await conteo('sup').openCount({ warehouse_id: w.id, type: 'full', blind_double_count: false, recount_threshold_pct: 0, recount_threshold_ack: true } as never)).id as string;
      const item = (await trx('commercial.inventory_count_items').where({ count_id: f2, product_id: K }).first('id')).id;
      const r = await rechazo(conteo('sup').resolveItem(f2, item, { final_qty: 2.5, reason_code: 'error_conteo' } as never)).catch(() => null);
      expect(r?.code).not.toBe('FRACCION_EN_UNIDAD_ENTERA');
    });
  });

  // ── B. Recontar en un 13+13 ─────────────────────────────────────────────────────────────────────────────────
  describe('B · Recuento13Service.hacer con «No hay»', () => {
    let folio = '';
    let X = '';
    let tarea: { tarea_id: string; pide: string } | null = null;

    beforeAll(async () => {
      const k = s();
      const kc = `NB${k}`.slice(0, 10);
      const [w] = await trx('commercial.warehouses').insert({ tenant_id: M, code: `R2B-${k}`, name: `ICR.R2d 13 ${k}`, kepler_code: kc }).returning('id');
      X = (await producto(kc, 48)).p;
      const ids: string[] = [];
      for (let nv = 1; nv <= 2; nv++) {
        const [bin] = await trx('commercial.warehouse_bins')
          .insert({ tenant_id: M, warehouse_id: w.id, code: `BN01${nv}`, familia: 'ubicacion', zona: 'B', pasillo: 'N', rack: 1, nivel: nv, estado: 'activa', pick_sequence: 10 + nv })
          .returning('id');
        ids.push(bin.id);
      }
      const abierto: any = await conteo('sup').openCount({ warehouse_id: w.id, recount_threshold_pct: 0, recount_threshold_ack: true, method: 'trece_mas_trece', signer_user_id: U.edgar, sample_seed: 'semilla-r2d' } as any);
      folio = abierto.id;
      for (const [rol, ps] of Object.entries({ counter: ['c1'], recounter: ['r1'], supervisor: ['sup'] }))
        await conteo('edgar').setAssignments(folio, rol as any, ps.map((p) => U[p]));
      const itemX = (await trx('commercial.inventory_count_items').where({ count_id: folio, product_id: X }).first('id')).id;
      const t = await cola('c1').takeNext(folio);
      const rack = t.rack!.aisle_id!;
      await trx('commercial.inventory_count_scan_log').insert({
        tenant_id: M, count_id: folio, scan_uuid: randomUUID(), item_id: itemX, slot: 'count_1', applied_by: U.c1, applied_at: trx.fn.now(),
        quantity_native: 50, quantity: 50, aisle_id: rack, bin_id: ids[0], capture_kind: 'add',
      });
      await cola('c1').finish(folio, { aisle_id: rack, niveles_vacios: [ids[1]], por_subir: 0 });
      for (let i = 0; i < 10 && !tarea; i++) {
        const sig = await rec('r1').siguiente(folio);
        if (!sig.tarea) break;
        const fila = await trx('commercial.inventory_count_recounts').where({ id: sig.tarea.tarea_id }).first('product_id');
        if (fila?.product_id === X && (sig.tarea.pide === 'cantidad' || sig.tarea.pide === 'encontrado')) tarea = sig.tarea;
        else await rec('r1').soltar(folio, sig.tarea.tarea_id);
      }
    }, 120_000);

    it('hay una tarea de X que pide un número (si no, el escenario no prueba nada)', () => {
      expect(tarea, 'el motor no generó un recuento de X para r1').not.toBeNull();
    });

    it('6 · ⛔ «No hay» con un número se rechaza y la tarea sigue tomada; sin número, queda hecha con 0 y MARCADA', async () => {
      const campo = tarea!.pide === 'encontrado' ? 'encontrado' : 'cantidad';
      expect(await rechazo(rec('r1').hacer(folio, tarea!.tarea_id, { none_found: true, [campo]: 2 }))).toMatchObject({ status: 400, code: 'NO_HAY_CON_CANTIDAD' });
      expect((await trx('commercial.inventory_count_recounts').where({ id: tarea!.tarea_id }).first('status')).status).toBe('tomada');
      await rec('r1').hacer(folio, tarea!.tarea_id, { none_found: true });
      const f = await trx('commercial.inventory_count_recounts').where({ id: tarea!.tarea_id }).first();
      expect(f.status).toBe('hecha');
      expect(Number(f.quantity)).toBe(0);
      expect(f.none_found).toBe(true);
      // Las columnas de la rectificación de Prevención no se tocan (las llena sólo esa acción).
      // (sólo si esa columna ya existe en la base de prueba)
      if ('rectified_at' in f) expect(f.rectified_at).toBeNull();
    });
  });
});
