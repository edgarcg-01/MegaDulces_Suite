/**
 * ⭐ `[ICR.UM.1]` **Contar y recontar en kilos con decimales, contra Postgres real** (Edgar, 2026-12-27: «definir el tipo de datos de
 * cada unidad… para back y front»). El arnés de `sin-equivalencia.it.spec.ts`, en una transacción que se revierte.
 *
 * P1 vive en KILOS y P2 en piezas. c1 anota 14.25 kilos de P1 (Kepler 10): nace un reconteo.
 *  0. Al contar, 14.25 kilos entran y «2.5 piezas» se rechaza en el servidor (hasta hoy lo frenaba sólo el teléfono).
 *  1. La tarea ofrece, detrás de «Otra», las unidades que faltan: con las de siempre están todas.
 *  2. ⛔ 2.5 CAJAS de P1 se rechaza y la tarea sigue tomada; 12.5 kilos se guarda tal cual.
 *  3. El folio se reconstruye sin inconsistencias (la repetición vuelve a pasar el 12.5 por el motor) y el reenvío no duplica.
 *
 * ⛔ Sólo corre con `TP_IT_DB` apuntando a una base LOCAL que no sea prod.
 */
import { createRequire } from 'node:module';
import { resolve as resolvePath } from 'node:path';
import { randomUUID } from 'node:crypto';
import knexFactory, { type Knex } from 'knex';
import { InventoryCountService } from '../inventory-count.service';
import { InventoryRackQueueService } from '../inventory-rack-queue.service';
import { asegurarVistasDelCorte } from '../libro-del-corte.arnes-it';
import { reconciliar13, reconstruir13 } from './reconciliador';
import { Recuento13Service } from './recuento13.service';
import { parametrosParaAbrir } from './metodo';
import { PARAMETROS_DIFERENCIAS } from './reglas';
import { UNIDADES_QUE_SE_OFRECEN } from '@megadulces/contracts';
import { baseRealDisponible } from '@megadulces/contracts/testing/suite-contra-base-real';

/* eslint-disable @typescript-eslint/no-explicit-any */

const URL = process.env.TP_IT_DB ?? '';
const PROD_SYSTEM_ID = '7688376744939610156';
const M = '00000000-0000-0000-0000-00000000d01c';
const MIG = (f: string) => `../../../../../../database/migrations-newdb/${f}`;
const RD1B = '20261214145104_icr_rd1b_reconteo_de_diferencias.js';
const RD13 = '20261221094107_icr_rd13_reconteo_sin_equivalencia.js';

async function migUp(rel: string, k: Knex): Promise<void> {
  const m = createRequire(__filename)(resolvePath(__dirname, rel)) as { up: (k: Knex) => Promise<void> };
  await m.up(k);
}

const suite = baseRealDisponible('el conteo en kilos no se ejerce contra base real', '[ICR.UM.1]').medir ? describe : describe.skip;

type Quien = 'cap' | 'c1' | 'c2' | 'r1' | 's1';
type Prod = 'P1' | 'P2' | 'P3' | 'P4' | 'P5' | 'P6';
const LIBRO: Record<Prod, number> = { P1: 10, P2: 6, P3: 5, P4: 9, P5: 3, P6: 2 };
/** [rack, nivel] y lo que se ANOTA en él. TA01 lo cuenta c1 (P1 de más); TA02, c2. P6 no lo anota nadie. */
const PISO: Record<string, [number, number, [Prod, number][]]> = {
  TA011: [1, 1, [['P1', 14.25], ['P2', 6]]],
  TA012: [1, 2, [['P3', 5]]],
  TA021: [2, 1, [['P4', 9]]],
  TA022: [2, 2, [['P5', 3]]],
};

suite('[ICR.UM.1] contar y recontar en kilos (Postgres real, transacción revertida)', () => {
  let knex: Knex;
  let trx: Knex.Transaction;
  const U = {} as Record<Quien, string>;
  const P = {} as Record<Prod, string>;
  const bin: Record<string, string> = {};
  const rack: Record<string, string> = {};
  const codigoDe: Record<string, string> = {};
  let wh = '';
  let folio = '';
  let tareaP1 = '';
  let n = 0;
  const sufijo = () => `${(++n).toString(36)}${Math.random().toString(36).slice(2, 6)}`.toUpperCase();

  const tk = { run: <T>(fn: (t: Knex.Transaction) => Promise<T>) => trx.transaction((sp) => fn(sp)) };
  const ctx = (uid: string) => ({ requireTenantId: () => M, get: () => ({ tenantId: M, userId: uid, username: 'icr-rd13' }) });
  const svc = (q: Quien) => new InventoryCountService(tk as never, ctx(U[q]) as never, { emitFolioEvent: () => undefined } as never);
  const cola = (q: Quien) => new InventoryRackQueueService(tk as never, ctx(U[q]) as never);
  const rec = (q: Quien) => new Recuento13Service(tk as never, ctx(U[q]) as never, svc(q));
  const existe = async (obj: string) => !!(await trx.raw(`SELECT to_regclass(?) AS r`, [obj])).rows[0].r;
  const tieneColumna = async (t: string, c: string) =>
    (await trx.raw(`SELECT 1 FROM information_schema.columns WHERE table_schema = 'commercial' AND table_name = ? AND column_name = ?`, [t, c])).rows.length > 0;
  const tareas = (list: string) => trx('commercial.inventory_count_recounts').where({ count_id: folio, list }).select('id', 'status', 'bin_id', 'item_id', 'cancel_reason', 'excluded_user_ids');
  const itemDe = async (p: Prod) => (await trx('commercial.inventory_count_items').where({ count_id: folio, product_id: P[p] }).first('id')).id as string;
  const tomar = async (q: Quien) => codigoDe[((await cola(q).takeNext(folio)) as any).rack.aisle_id];
  const contar = async (q: Quien, r: string) => {
    for (const nivel of [`${r}1`, `${r}2`])
      for (const [p, cantidad] of PISO[nivel][2])
        await svc(q).submitCount(folio, { product_id: P[p], quantity: cantidad, scan_uuid: randomUUID(), capture_pass: 1, aisle_id: rack[r], capture_kind: 'add', bin_id: bin[nivel] } as never);
  };
  const cerrar = (q: Quien, r: string) => cola(q).finish(folio, { aisle_id: rack[r], niveles_vacios: [], por_subir: 0 } as never);

  beforeAll(async () => {
    knex = knexFactory({ client: 'pg', connection: URL, pool: { min: 1, max: 1 } });
    const { rows } = await knex.raw('SELECT system_identifier::text AS sid FROM pg_control_system()');
    if (rows[0].sid === PROD_SYSTEM_ID) throw new Error('⛔ TP_IT_DB apunta a PRODUCCIÓN. Abortado.');
    trx = await knex.transaction();
    await trx.raw(`SELECT set_config('app.tenant_id', ?, true)`, [M]);
    if (!(await existe('commercial.v_product_bin_location'))) await migUp(MIG('20261127150434_icr_c0_v_product_bin_location.js'), trx);
    if (!(await tieneColumna('inventory_count_scan_log', 'unit_source'))) await migUp(MIG('20261201134131_icr_m44_procedencia_del_factor_declarado.js'), trx);
    if (!(await tieneColumna('inventory_counts', 'cut_at'))) await migUp(MIG('20261202000453_icr_z0_corte_y_capitan_del_folio_total.js'), trx);
    if (!(await tieneColumna('inventory_count_rack_state', 'closed_empty'))) await migUp(MIG('20261202000315_icr_z1_2_rack_cerrado_vacio.js'), trx);
    if (!(await tieneColumna('inventory_count_scan_log', 'capture_kind'))) await migUp(MIG('20261202000639_icr_z1_14_la_captura_suma_y_se_deshace.js'), trx);
    if (!(await tieneColumna('inventory_count_scan_log', 'client_captured_at')) || !(await existe('commercial.inventory_count_needs_other_counter')))
      await migUp(MIG('20261202005143_icr_z1_3_la_captura_lleva_el_nivel_y_el_mapa_se_completa.js'), trx);
    if (!(await existe('commercial.inventory_count_level_owner'))) await migUp(MIG('20261202071719_icr_z1_16_ayuda_por_niveles.js'), trx);
    if (!(await tieneColumna('warehouse_bins', 'inventory_class'))) await migUp(MIG('20261202072156_icr_z1_7_tipo_de_ubicacion_para_el_inventario.js'), trx);
    if (!(await tieneColumna('inventory_counts', 'method'))) await migUp(MIG('20261204163437_icr_13_13_estructura_cola_acta_y_teorico.js'), trx);
    await migUp(MIG('20261207103703_icr_pb2_reserva_por_tipo_de_ubicacion.js'), trx);
    await migUp(MIG('20261207155641_icr_pb4_sello_del_anaquel_preconteo.js'), trx);
    await migUp(MIG('20261207174528_icr_13_13_recuento_completo_por_orden_del_supervisor.js'), trx);
    if (!(await existe('commercial.inventory_count_followups'))) await migUp(MIG('20261210092546_icr_seg_2_1_siembra_del_seguimiento.js'), trx);
    await asegurarVistasDelCorte(trx);

    const s = sufijo();
    for (const q of ['cap', 'c1', 'c2', 'r1', 's1'] as Quien[]) {
      const [u] = await trx('identity.users')
        .insert({ tenant_id: M, username: `icrrd13_${q}_${s.toLowerCase()}`, nombre: `RD ${q.toUpperCase()}`, password_hash: 'x', role_name: 'admin' })
        .returning('id');
      U[q] = u.id as string;
    }
    const kc = `RD${s}`.slice(0, 10);
    const [w] = await trx('commercial.warehouses').insert({ tenant_id: M, code: `ICRRD-${s}`, name: `ICR.RD ${s}`, kepler_code: kc }).returning('id');
    wh = w.id as string;
    for (const [code, [r, nivel]] of Object.entries(PISO)) {
      const [b] = await trx('commercial.warehouse_bins')
        .insert({ tenant_id: M, warehouse_id: wh, code, familia: 'ubicacion', zona: code[0], pasillo: code[1], rack: r, nivel, estado: 'activa', pick_sequence: r * 10 + nivel })
        .returning('id');
      bin[code] = b.id as string;
    }
    for (const r of (await trx('commercial.v_warehouse_racks').where({ warehouse_id: wh }).select('id', 'code')) as { id: string; code: string }[]) {
      rack[r.code.slice(0, 4)] = r.id;
      codigoDe[r.id] = r.code.slice(0, 4);
    }
    const [m] = await trx('catalog.brands').insert({ tenant_id: M, nombre: `ICR.RD marca ${s}` }).returning('id');
    for (const p of Object.keys(LIBRO) as Prod[]) {
      const sku = `D${s}${p}`.slice(0, 20);
      const [row] = await trx('catalog.products').insert({ tenant_id: M, brand_id: m.id, nombre: `RD ${p}`, sku }).returning('id');
      P[p] = row.id as string;
      await trx('kepler_ods.kdii').insert({ sucursal: kc, c1: sku, c11: p === 'P1' ? 'KG' : 'PZA' });
      await trx('kepler_ods.kdil').insert({ sucursal: kc, c1: kc, c2: 0, c3: sku, c4: LIBRO[p], c8: 0, c9: 0, c6: trx.fn.now(), c7: trx.fn.now() });
    }
  }, 180_000);

  afterAll(async () => {
    if (trx && !trx.isCompleted()) await trx.rollback();
    if (knex) await knex.destroy();
  });

  it('0 y 1 · 14.25 kilos entran al contar, «2.5 piezas» no; la tarea ofrece todas las unidades', async () => {
    await migUp(MIG(RD1B), trx);
    await migUp(MIG(RD13), trx);
    const r: any = await svc('cap').openCount({ warehouse_id: wh, type: 'full', freeze_movements: true, recount_threshold_pct: 5, captain_user_id: U.cap, method: 'trece_mas_trece' } as never);
    folio = r.id;
    const f = await trx('commercial.inventory_counts').where({ id: folio }).first('method_params');
    const mp = typeof f.method_params === 'string' ? JSON.parse(f.method_params) : f.method_params;
    await trx('commercial.inventory_counts').where({ id: folio }).update({ method_params: JSON.stringify(parametrosParaAbrir(mp.firmante_user_id, PARAMETROS_DIFERENCIAS)) });
    await svc('cap').setAssignments(folio, 'counter', [U.c1, U.c2]);
    await svc('cap').setAssignments(folio, 'recounter', [U.r1]);
    await svc('cap').setAssignments(folio, 'supervisor', [U.s1]);
    const r1 = await tomar('c1');
    const r2 = await tomar('c2');
    const deC1 = r1 === 'TA01' ? 'c1' : 'c2';
    const deC2 = deC1 === 'c1' ? 'c2' : 'c1';
    void r2;
    await contar(deC1, 'TA01');
    await trx.raw('SAVEPOINT um_fraccion');
    await expect(
      svc(deC1).submitCount(folio, { product_id: P.P2, quantity: 2.5, scan_uuid: randomUUID(), capture_pass: 1, aisle_id: rack.TA01, capture_kind: 'add', bin_id: bin.TA011 } as never),
    ).rejects.toMatchObject({ response: { code: 'FRACCION_EN_UNIDAD_ENTERA' } });
    await trx.raw('ROLLBACK TO SAVEPOINT um_fraccion');
    await contar(deC2, 'TA02');
    await cerrar(deC1, 'TA01');
    await cerrar(deC2, 'TA02');
    await trx.raw(`UPDATE commercial.inventory_counts SET started_at = now() - interval '2 hours', cut_at = now() - interval '2 hours' WHERE id = ?`, [folio]);
    await trx.raw(`UPDATE commercial.inventory_count_scan_log SET applied_at = now() - interval '30 minutes' WHERE count_id = ?`, [folio]);
    await trx.raw(`UPDATE commercial.inventory_count_rack_state SET finished_at = now() - interval '20 minutes' WHERE count_id = ? AND status = 'done'`, [folio]);
    await trx.raw(`UPDATE commercial.inventory_count_assignments SET work_finished_at = now() - interval '19 minutes' WHERE count_id = ? AND work_finished_at IS NOT NULL`, [folio]);
    expect((await tk.run((x) => reconciliar13(x, folio, U.s1))).inconsistencias).toEqual([]);
    const [t] = await tareas('diferencia');
    tareaP1 = t.id;
    const s: any = await rec('r1').siguiente(folio);
    expect(s).toMatchObject({ estado: 'asignada', tarea: { tarea_id: tareaP1, tipo: 'diferencia', pide: 'cantidad' } });
    const p = s.tarea.producto as { unidad: string; unidades: { unidad: string; factor: number | null }[]; otras_unidades: { unidad: string; factor: number | null }[] };
    expect(p.unidades[0]).toEqual({ unidad: 'KG', factor: 1 });
    expect(p.otras_unidades).toEqual([{ unidad: 'BTO', factor: null }, { unidad: 'CUB', factor: null }]);
    expect([...p.unidades, ...p.otras_unidades].map((u) => u.unidad).sort()).toEqual([...UNIDADES_QUE_SE_OFRECEN].sort());
  });

  it('2 · ⛔ 2.5 cajas se rechaza y la tarea sigue tomada; 12.5 kilos se guarda tal cual', async () => {
    await trx.raw('SAVEPOINT um_cajas');
    await expect(rec('r1').hacer(folio, tareaP1, { cantidad: 2.5, unidad: 'CJA' } as never)).rejects.toMatchObject({ response: { code: 'CANTIDAD_INVALIDA' } });
    await trx.raw('ROLLBACK TO SAVEPOINT um_cajas');
    expect(await trx('commercial.inventory_count_recounts').where({ id: tareaP1 }).first('status', 'quantity')).toEqual({ status: 'tomada', quantity: null });
    const h: any = await rec('r1').hacer(folio, tareaP1, { cantidad: 12.5 } as never);
    expect(h.motor).toBe('al_dia');
    const fila = await trx('commercial.inventory_count_recounts').where({ id: tareaP1 }).first('status', 'quantity');
    expect(fila.status).toBe('hecha');
    expect(Number(fila.quantity)).toBe(12.5);
  });

  it('3 · el folio se reconstruye sin inconsistencias, y el reenvío no duplica (otro número se rechaza)', async () => {
    const rr = await tk.run((x) => reconstruir13(x, folio));
    expect(rr.r.inconsistencias).toEqual([]);
    const p1 = await itemDe('P1');
    // 14.25 contados, 12.5 recontados y 10 en Kepler: no coincide ninguno, y las cifras llegan enteras a Prevención.
    expect(rr.r.folio.enPrevencion().find((p) => p.sku === p1)).toMatchObject({ contado: 14.25, recontado: 12.5, kepler: 10 });
    const h: any = await rec('r1').hacer(folio, tareaP1, { cantidad: 12.5 } as never);
    expect(h.hecho).toMatchObject({ tarea_id: tareaP1, repeated: true });
    await trx.raw('SAVEPOINT um_otro');
    await expect(rec('r1').hacer(folio, tareaP1, { cantidad: 12.6 } as never)).rejects.toMatchObject({ response: { code: 'TAREA_YA_HECHA' } });
    await trx.raw('ROLLBACK TO SAVEPOINT um_otro');
  });
});
