/**
 * ⭐ `[ICR.R2a]` — **Recontar en otra unidad**, contra Postgres real, en una transacción que se revierte.
 *
 *  1. La tarea trae las unidades en que se puede recontar, cada una con el factor que `hacer` va a aplicar: la
 *     nativa con 1 y la caja con el 24 de la escalera con testigo de costo (lo que la pantalla dirá «= 48 pza»).
 *  2. ⛔ El tope mira lo CONVERTIDO (como `[ICR.M47]` en el conteo): 50,000 cajas × 24 = 1,200,000 pasa del tope y se
 *     rechaza con la cuenta; la tarea sigue tomada y sin cantidad.
 *  3. CONTROL: 1 caja entra como 24.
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
if (!URL) console.log('[ICR.R2a] NO MEDIDO: sin TP_IT_DB las unidades de la tarea de recuento no se ejercen contra base real.');

suite('[ICR.R2a] recontar en otra unidad (Postgres real, transacción revertida)', () => {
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
  const ctx = (uid: string) => ({ requireTenantId: () => M, get: () => ({ tenantId: M, userId: uid, username: 'icr-r2a' }) });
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

  let marca = '';
  /** Un producto con su ficha de Kepler: base PZA, caja de 24 con testigo de costo (10 la pieza, 240 la caja). */
  async function productoConCaja(kc: string, existencia: number): Promise<{ p: string; sku: string }> {
    const sku = `RU${s()}`.slice(0, 20);
    const [p] = await trx('catalog.products').insert({ tenant_id: M, brand_id: marca, nombre: `ICR.R2a ${sku}`, sku }).returning('id');
    await trx('kepler_ods.kdil').insert({ sucursal: kc, c1: kc, c2: 0, c3: sku, c4: existencia, c8: 0, c9: 0, c6: trx.fn.now(), c7: trx.fn.now() });
    await trx('kepler_ods.kdii').insert({ sucursal: kc, c1: sku, c11: 'PZA', c83: 'CJA', c84: 24, c77: '10', c79: 240 });
    return { p: p.id as string, sku };
  }

  beforeAll(async () => {
    knex = knexFactory({ client: 'pg', connection: URL, pool: { min: 1, max: 1 } });
    const { rows } = await knex.raw('SELECT system_identifier::text AS sid FROM pg_control_system()');
    if (rows[0].sid === SID_PROD) throw new Error('⛔ TP_IT_DB apunta a PRODUCCIÓN. Abortado.');
    trx = await knex.transaction();
    await trx.raw(`SELECT set_config('app.tenant_id', ?, true)`, [M]);
    await asegurarVistasDelCorte(trx);
    for (const p of ['c1', 'r1', 'sup', 'edgar']) {
      const [u] = await trx('identity.users').insert({ tenant_id: M, username: `r2a_${p}_${s().toLowerCase()}`, nombre: `R2a ${p}`, password_hash: 'x', role_name: 'admin' }).returning('id');
      U[p] = u.id;
    }
    const [b] = await trx('catalog.brands').insert({ tenant_id: M, nombre: 'ICR.R2a marca' }).returning('id');
    marca = b.id as string;
  }, 120_000);

  afterAll(async () => {
    if (trx && !trx.isCompleted()) await trx.rollback();
    if (knex) await knex.destroy();
  });

  // ── B. El recuento de punta a punta ──────────────────────────────────────────────────────────────────────────
  describe('B · Recuento13Service.hacer con unidad', () => {
    let folio = '';
    let X = '';
    let tarea: { tarea_id: string; pide: string } | null = null;

    beforeAll(async () => {
      const k = s();
      const kc = `RB${k}`.slice(0, 10);
      const [w] = await trx('commercial.warehouses').insert({ tenant_id: M, code: `R2A-${k}`, name: `ICR.R2a ${k}`, kepler_code: kc }).returning('id');
      X = (await productoConCaja(kc, 48)).p;
      const ids: string[] = [];
      for (let nv = 1; nv <= 2; nv++) {
        const [bin] = await trx('commercial.warehouse_bins')
          .insert({ tenant_id: M, warehouse_id: w.id, code: `BR01${nv}`, familia: 'ubicacion', zona: 'B', pasillo: 'R', rack: 1, nivel: nv, estado: 'activa', pick_sequence: 10 + nv })
          .returning('id');
        ids.push(bin.id);
      }
      const abierto: any = await conteo('sup').openCount({ warehouse_id: w.id, recount_threshold_pct: 0, recount_threshold_ack: true, method: 'trece_mas_trece', signer_user_id: U.edgar, sample_seed: 'semilla-r2a' } as any);
      folio = abierto.id;
      for (const [rol, ps] of Object.entries({ counter: ['c1'], recounter: ['r1'], supervisor: ['sup'] }))
        await conteo('edgar').setAssignments(folio, rol as any, ps.map((p) => U[p]));
      const itemX = (await trx('commercial.inventory_count_items').where({ count_id: folio, product_id: X }).first('id')).id;
      // c1 anota 50 donde hay 48: el motor pide un recuento de X.
      const t = await cola('c1').takeNext(folio);
      const rack = t.rack!.aisle_id!;
      await trx('commercial.inventory_count_scan_log').insert({
        tenant_id: M, count_id: folio, scan_uuid: randomUUID(), item_id: itemX, slot: 'count_1', applied_by: U.c1, applied_at: trx.fn.now(),
        quantity_native: 50, quantity: 50, aisle_id: rack, bin_id: ids[0], capture_kind: 'add',
      });
      await cola('c1').finish(folio, { aisle_id: rack, niveles_vacios: [ids[1]], por_subir: 0 });
      // El recontador toma tareas hasta la primera que pide una CANTIDAD de X (dirigido, muestra…) o lo ENCONTRADO.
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

    it('1 · la tarea trae sus unidades con el factor que se va a aplicar: PZA 1 y CJA 24 (sigue ciega)', async () => {
      const sig = await rec('r1').siguiente(folio);
      expect(sig.tarea?.tarea_id).toBe(tarea!.tarea_id);
      expect(sig.tarea?.producto?.unidad).toBe('PZA');
      expect(sig.tarea?.producto?.unidades).toEqual([{ unidad: 'PZA', factor: 1 }, { unidad: 'CJA', factor: 24 }]);
      expect(JSON.stringify(sig.tarea)).not.toMatch(/esperado|expected|teorico|"quantity"/);
    });

    it('2 · ⛔ el tope mira lo convertido: 50,000 cajas × 24 se rechaza con la cuenta, y la tarea sigue tomada sin cantidad', async () => {
      const campo = tarea!.pide === 'encontrado' ? 'encontrado' : 'cantidad';
      const r = await rechazo(rec('r1').hacer(folio, tarea!.tarea_id, { [campo]: 50_000, unidad: 'CJA' }));
      expect(r).toMatchObject({ status: 400, code: 'CANTIDAD_SOBRE_EL_TOPE' });
      expect(r.message).toContain('50000 CJA × 24 = 1200000');
      expect(await trx('commercial.inventory_count_recounts').where({ id: tarea!.tarea_id }).first('status', 'quantity', 'qty_unit'))
        .toEqual({ status: 'tomada', quantity: null, qty_unit: null });
    });

    it('3 · CONTROL: 1 caja entra como 24', async () => {
      const campo = tarea!.pide === 'encontrado' ? 'encontrado' : 'cantidad';
      await rec('r1').hacer(folio, tarea!.tarea_id, { [campo]: 1, unidad: 'CJA' });
      const f = await trx('commercial.inventory_count_recounts').where({ id: tarea!.tarea_id }).first('status', 'quantity', 'qty_unit');
      expect(f.status).toBe('hecha');
      expect(Number(f.quantity)).toBe(24);
      expect(f.qty_unit).toBe('CJA');
    });
  });
});
