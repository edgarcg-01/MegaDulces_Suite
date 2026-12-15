/**
 * ⭐⭐ `[ICR.R4a]` — **Reenviar un recuento no duplica ni falla** (ley 6), contra Postgres real, en una transacción que se
 * revierte.
 *
 * El caso: el recontador manda su número, el servidor lo guarda, y la respuesta no llega (la red se cayó a la mitad).
 * El teléfono reenvía lo mismo. Antes la tarea ya no estaba «tomada» y contestaba `TAREA_NO_ES_TUYA`: la persona no
 * recibía la siguiente tarea y no sabía si su número había entrado.
 *
 *  1. el mismo número otra vez → `repeated: true` y la siguiente tarea; la fila no se reescribe y el motor no crea nada;
 *  2. el mismo número dicho en otra unidad (2 cajas = 48 piezas) → también es «el mismo»;
 *  3. ⛔ otro número → 409 `TAREA_YA_HECHA` y lo asentado se queda (ley 3);
 *  4. ⛔ otra persona que manda esa tarea → sigue siendo `TAREA_NO_ES_TUYA` (el reenvío es sólo de quien la hizo).
 *
 * ⛔ Sólo base LOCAL (`TP_IT_DB`), verificada por `system_identifier`. Sin la variable se salta y lo DICE; la compuerta
 * `check:pruebas-del-inventario` la exige en el CI. ⚠️ No se ejerce RLS (superusuario).
 */
import { randomUUID } from 'node:crypto';
import knexFactory, { type Knex } from 'knex';
import { InventoryCountService } from '../inventory-count.service';
import { InventoryRackQueueService } from '../inventory-rack-queue.service';
import { asegurarVistasDelCorte } from '../libro-del-corte.arnes-it';
import { Recuento13Service } from './recuento13.service';

/* eslint-disable @typescript-eslint/no-explicit-any */

const URL = process.env.TP_IT_DB ?? '';
const SID_PROD = '7688376744939610156';
const M = '00000000-0000-0000-0000-00000000d01c';
const local = /@(localhost|127\.0\.0\.1):\d+\//.test(URL);
const suite = URL && local ? describe : describe.skip;
if (!URL) console.log('[ICR.R4a] NO MEDIDO: sin TP_IT_DB el reenvío del recuento no se ejerce contra base real.');

suite('[ICR.R4a] reenviar un recuento (Postgres real, transacción revertida)', () => {
  let knex: Knex;
  let trx: Knex.Transaction;
  let n = 0;
  const s = () => `${(++n).toString(36)}${Math.random().toString(36).slice(2, 6)}`.toUpperCase();
  const U: Record<string, string> = {};

  const tk = {
    run: <T>(fn: (t: Knex.Transaction) => Promise<T>) =>
      trx.transaction(async (sp) => {
        await sp.raw(`SELECT set_config('app.tenant_id', ?, true)`, [M]);
        return fn(sp);
      }),
  };
  const ctx = (uid: string) => ({ requireTenantId: () => M, get: () => ({ tenantId: M, userId: uid, username: 'icr-r4a' }) });
  const cola = (p: string) => new InventoryRackQueueService(tk as never, ctx(U[p]) as never);
  const conteo = (p: string) => new InventoryCountService(tk as never, ctx(U[p]) as never, { emitFolioEvent: () => undefined } as never);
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

  let folio = '';
  let X = '';
  let tarea: { tarea_id: string; pide: string } | null = null;
  let campo: 'cantidad' | 'encontrado' = 'cantidad';
  /** La fila tal como quedó al hacerla la primera vez: ningún reenvío la puede cambiar. */
  let asentada: Record<string, unknown> = {};
  const filaDe = (id: string) =>
    trx('commercial.inventory_count_recounts').where({ id }).first('status', 'quantity', 'recounted_by', 'recounted_at', 'updated_at', 'qty_unit', 'qty_factor');
  const tareasDelFolio = async () => Number((await trx('commercial.inventory_count_recounts').where({ count_id: folio }).count('* as n'))[0].n);

  beforeAll(async () => {
    knex = knexFactory({ client: 'pg', connection: URL, pool: { min: 1, max: 1 } });
    const { rows } = await knex.raw('SELECT system_identifier::text AS sid FROM pg_control_system()');
    if (rows[0].sid === SID_PROD) throw new Error('⛔ TP_IT_DB apunta a PRODUCCIÓN. Abortado.');
    trx = await knex.transaction();
    await trx.raw(`SELECT set_config('app.tenant_id', ?, true)`, [M]);
    await asegurarVistasDelCorte(trx);
    for (const p of ['c1', 'r1', 'r2', 'sup', 'edgar']) {
      const [u] = await trx('identity.users').insert({ tenant_id: M, username: `r4a_${p}_${s().toLowerCase()}`, nombre: `R4a ${p}`, password_hash: 'x', role_name: 'admin' }).returning('id');
      U[p] = u.id;
    }
    const [b] = await trx('catalog.brands').insert({ tenant_id: M, nombre: 'ICR.R4a marca' }).returning('id');
    const k = s();
    const kc = `R4${k}`.slice(0, 10);
    const [w] = await trx('commercial.warehouses').insert({ tenant_id: M, code: `R4A-${k}`, name: `ICR.R4a ${k}`, kepler_code: kc }).returning('id');
    // X: base PZA, caja de 24 con testigo de costo; Kepler dice 48.
    const sku = `R4${s()}`.slice(0, 20);
    const [p] = await trx('catalog.products').insert({ tenant_id: M, brand_id: b.id, nombre: `ICR.R4a ${sku}`, sku }).returning('id');
    X = p.id as string;
    await trx('kepler_ods.kdil').insert({ sucursal: kc, c1: kc, c2: 0, c3: sku, c4: 48, c8: 0, c9: 0, c6: trx.fn.now(), c7: trx.fn.now() });
    await trx('kepler_ods.kdii').insert({ sucursal: kc, c1: sku, c11: 'PZA', c83: 'CJA', c84: 24, c77: '10', c79: 240 });
    const ids: string[] = [];
    for (let nv = 1; nv <= 2; nv++) {
      const [bin] = await trx('commercial.warehouse_bins')
        .insert({ tenant_id: M, warehouse_id: w.id, code: `BR01${nv}`, familia: 'ubicacion', zona: 'B', pasillo: 'R', rack: 1, nivel: nv, estado: 'activa', pick_sequence: 10 + nv })
        .returning('id');
      ids.push(bin.id);
    }
    const abierto: any = await conteo('sup').openCount({ warehouse_id: w.id, recount_threshold_pct: 0, recount_threshold_ack: true, method: 'trece_mas_trece', signer_user_id: U.edgar, sample_seed: 'semilla-r4a' } as any);
    folio = abierto.id;
    for (const [rol, ps] of Object.entries({ counter: ['c1'], recounter: ['r1', 'r2'], supervisor: ['sup'] }))
      await conteo('edgar').setAssignments(folio, rol as any, ps.map((q) => U[q]));
    const itemX = (await trx('commercial.inventory_count_items').where({ count_id: folio, product_id: X }).first('id')).id;
    // c1 anota 50 donde hay 48: el motor pide un recuento de X.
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
    if (tarea) {
      campo = tarea.pide === 'encontrado' ? 'encontrado' : 'cantidad';
      // La primera vez: 48 piezas, sin unidad. Esto es lo que quedó asentado.
      const primera = await rec('r1').hacer(folio, tarea.tarea_id, { [campo]: 48 });
      expect(primera.hecho.repeated).toBeUndefined();
      asentada = await filaDe(tarea.tarea_id);
    }
  }, 120_000);

  afterAll(async () => {
    if (trx && !trx.isCompleted()) await trx.rollback();
    if (knex) await knex.destroy();
  });

  it('hay una tarea de X hecha por r1 (si no, el escenario no prueba nada)', () => {
    expect(tarea, 'el motor no generó un recuento de X para r1').not.toBeNull();
    expect(asentada).toMatchObject({ status: 'hecha', recounted_by: U.r1 });
    expect(Number(asentada.quantity)).toBe(48);
  });

  it('1 · ⭐ el mismo número otra vez: «ya quedó», con la siguiente tarea; la fila no se reescribe y el motor no crea nada', async () => {
    const antes = await tareasDelFolio();
    const r = await rec('r1').hacer(folio, tarea!.tarea_id, { [campo]: 48 });
    expect(r.hecho).toMatchObject({ tarea_id: tarea!.tarea_id, repeated: true });
    expect(r).toHaveProperty('siguiente');
    expect(await filaDe(tarea!.tarea_id)).toEqual(asentada);
    expect(await tareasDelFolio()).toBe(antes);
  });

  it('2 · el mismo número dicho en cajas (2 × 24 = 48) también es «el mismo»', async () => {
    const r = await rec('r1').hacer(folio, tarea!.tarea_id, { [campo]: 2, unidad: 'CAJA' });
    expect(r.hecho.repeated).toBe(true);
    expect(await filaDe(tarea!.tarea_id)).toEqual(asentada);
  });

  it('3 · ⛔ otro número: 409 TAREA_YA_HECHA y lo asentado se queda', async () => {
    const r = await rechazo(rec('r1').hacer(folio, tarea!.tarea_id, { [campo]: 50 }));
    expect(r).toMatchObject({ status: 409, code: 'TAREA_YA_HECHA' });
    expect(r.message).toMatch(/ya lo hiciste/);
    expect(await filaDe(tarea!.tarea_id)).toEqual(asentada);
  });

  it('4 · ⛔ otra persona que manda esa tarea: sigue siendo TAREA_NO_ES_TUYA', async () => {
    expect(await rechazo(rec('r2').hacer(folio, tarea!.tarea_id, { [campo]: 48 }))).toMatchObject({ status: 409, code: 'TAREA_NO_ES_TUYA' });
    expect(await filaDe(tarea!.tarea_id)).toEqual(asentada);
  });
});
