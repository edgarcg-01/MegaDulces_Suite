/**
 * ⭐⭐ `[ICR.R1.1b]` — **Un recuento dice en qué unidad se contó**, contra Postgres real, en una transacción que se
 * revierte.
 *
 * Medido en prod el 2026-12-10: 649 recuentos hechos traen cantidad y ninguno dice su unidad (la tabla no tenía dónde).
 * La captura del conteo ya se convertía con el factor verificado (`[ICR.Z0.3]`); el recuento no tenía cómo.
 *
 *  A. La pieza (`enLaUnidadDelProducto`), directa:
 *     1. sin unidad → el número se queda y no se sella nada (nunca «pieza»);
 *     2. `CAJA` → `CJA`, × 24 de la escalera con testigo de costo, sellado con su origen;
 *     3. ⛔ `BOLSA` (sin factor verificado) → NO se convierte, y dice cuál unidad.
 *  B. El recuento de punta a punta (`Recuento13Service.hacer`), sobre un folio 13+13 real:
 *     4. ⛔ con `BOLSA` se rechaza (`UNIDAD_SIN_EQUIVALENCIA`) y la tarea sigue tomada, sin cantidad;
 *     5. con `CAJA` la cantidad entra en piezas (2 × 24 = 48) y la fila guarda CJA, 24 y su origen.
 *
 * ⛔ Sólo base LOCAL (`TP_IT_DB`), verificada por `system_identifier`. Sin la variable se salta y lo DICE; la compuerta
 * `check:pruebas-del-inventario` la exige en el CI. ⚠️ No se ejerce RLS (superusuario).
 */
import { randomUUID } from 'node:crypto';
import knexFactory, { type Knex } from 'knex';
import { InventoryCountService } from '../inventory-count.service';
import { InventoryRackQueueService } from '../inventory-rack-queue.service';
import { asegurarVistasDelCorte } from '../libro-del-corte.arnes-it';
import { enLaUnidadDelProducto } from '../presentaciones/presentaciones.lectura';
import { Recuento13Service } from './recuento13.service';

/* eslint-disable @typescript-eslint/no-explicit-any */

const URL = process.env.TP_IT_DB ?? '';
const SID_PROD = '7688376744939610156';
const M = '00000000-0000-0000-0000-00000000d01c';
const local = /@(localhost|127\.0\.0\.1):\d+\//.test(URL);
const suite = URL && local ? describe : describe.skip;
if (!URL) console.log('[ICR.R1.1b] NO MEDIDO: sin TP_IT_DB la unidad del recuento no se ejerce contra base real.');

suite('[ICR.R1.1b] la unidad del recuento (Postgres real, transacción revertida)', () => {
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
  const ctx = (uid: string) => ({ requireTenantId: () => M, get: () => ({ tenantId: M, userId: uid, username: 'icr-r1-1b' }) });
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
    const [p] = await trx('catalog.products').insert({ tenant_id: M, brand_id: marca, nombre: `ICR.R1.1b ${sku}`, sku }).returning('id');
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
      const [u] = await trx('identity.users').insert({ tenant_id: M, username: `r1b_${p}_${s().toLowerCase()}`, nombre: `R1b ${p}`, password_hash: 'x', role_name: 'admin' }).returning('id');
      U[p] = u.id;
    }
    const [b] = await trx('catalog.brands').insert({ tenant_id: M, nombre: 'ICR.R1.1b marca' }).returning('id');
    marca = b.id as string;
  }, 120_000);

  afterAll(async () => {
    if (trx && !trx.isCompleted()) await trx.rollback();
    if (knex) await knex.destroy();
  });

  // ── A. La pieza ─────────────────────────────────────────────────────────────────────────────────────────────
  describe('A · enLaUnidadDelProducto', () => {
    let p = '';
    beforeAll(async () => {
      p = (await productoConCaja(`RA${s()}`.slice(0, 10), 100)).p;
    });

    it('1 · sin unidad: el número se queda y no se sella nada (nunca «pieza»)', async () => {
      expect(await enLaUnidadDelProducto(trx, p, 7, undefined)).toEqual({ ok: true, n: 7, sello: null });
      expect(await enLaUnidadDelProducto(trx, p, 7, '  ')).toEqual({ ok: true, n: 7, sello: null });
    });

    it('2 · «CAJA» → CJA, × 24 de la escalera, sellado con su origen', async () => {
      const r = await enLaUnidadDelProducto(trx, p, 2, 'caja');
      expect(r).toMatchObject({ ok: true, n: 48, sello: { qty_unit: 'CJA', qty_factor: 24 } });
      expect(r.ok && r.sello?.qty_factor_source).toBeTruthy();
    });

    it('3 · ⛔ «BOLSA» no tiene factor verificado: NO se convierte, y dice cuál unidad', async () => {
      expect(await enLaUnidadDelProducto(trx, p, 3, 'BOLSA')).toMatchObject({ ok: false, unidad: 'BOLSA' });
    });

    it('CONTROL · la nativa escrita como en Kepler: factor 1', async () => {
      expect(await enLaUnidadDelProducto(trx, p, 5, 'PZA')).toMatchObject({ ok: true, n: 5, sello: { qty_unit: 'PZA', qty_factor: 1 } });
    });
  });

  // ── B. El recuento de punta a punta ──────────────────────────────────────────────────────────────────────────
  describe('B · Recuento13Service.hacer con unidad', () => {
    let folio = '';
    let X = '';
    let tarea: { tarea_id: string; pide: string } | null = null;

    beforeAll(async () => {
      const k = s();
      const kc = `RB${k}`.slice(0, 10);
      const [w] = await trx('commercial.warehouses').insert({ tenant_id: M, code: `R1B-${k}`, name: `ICR.R1.1b ${k}`, kepler_code: kc }).returning('id');
      X = (await productoConCaja(kc, 48)).p;
      const ids: string[] = [];
      for (let nv = 1; nv <= 2; nv++) {
        const [bin] = await trx('commercial.warehouse_bins')
          .insert({ tenant_id: M, warehouse_id: w.id, code: `BR01${nv}`, familia: 'ubicacion', zona: 'B', pasillo: 'R', rack: 1, nivel: nv, estado: 'activa', pick_sequence: 10 + nv })
          .returning('id');
        ids.push(bin.id);
      }
      const abierto: any = await conteo('sup').openCount({ warehouse_id: w.id, recount_threshold_pct: 0, recount_threshold_ack: true, method: 'trece_mas_trece', signer_user_id: U.edgar, sample_seed: 'semilla-r1b' } as any);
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

    it('4 · ⛔ con «BOLSA» se rechaza (UNIDAD_SIN_EQUIVALENCIA) y la tarea sigue tomada, sin cantidad', async () => {
      const campo = tarea!.pide === 'encontrado' ? 'encontrado' : 'cantidad';
      const r = await rechazo(rec('r1').hacer(folio, tarea!.tarea_id, { [campo]: 2, unidad: 'BOLSA' }));
      expect(r).toMatchObject({ status: 400, code: 'UNIDAD_SIN_EQUIVALENCIA' });
      expect(r.message).toContain('BOLSA');
      expect(await trx('commercial.inventory_count_recounts').where({ id: tarea!.tarea_id }).first('status', 'quantity', 'qty_unit'))
        .toEqual({ status: 'tomada', quantity: null, qty_unit: null });
    });

    it('5 · con «CAJA» la cantidad entra en piezas (2 × 24 = 48) y la fila guarda CJA, 24 y su origen', async () => {
      const campo = tarea!.pide === 'encontrado' ? 'encontrado' : 'cantidad';
      await rec('r1').hacer(folio, tarea!.tarea_id, { [campo]: 2, unidad: 'CAJA' });
      const f = await trx('commercial.inventory_count_recounts').where({ id: tarea!.tarea_id }).first('status', 'quantity', 'qty_unit', 'qty_factor', 'qty_factor_source');
      expect(f.status).toBe('hecha');
      expect(Number(f.quantity)).toBe(48);
      expect(f.qty_unit).toBe('CJA');
      expect(Number(f.qty_factor)).toBe(24);
      expect(f.qty_factor_source).toBeTruthy();
    });
  });
});
