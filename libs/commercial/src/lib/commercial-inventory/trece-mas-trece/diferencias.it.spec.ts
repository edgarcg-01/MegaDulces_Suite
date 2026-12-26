/**
 * ⭐ `[ICR.RD1b]` **El conteo y reconteo de diferencias, contra Postgres real** — en una transacción que se revierte
 * (el arnés de `recuento-completo.it.spec.ts`). Ley 6: lo que escribe no está probado hasta que corrió contra base real.
 *
 * Un folio abierto con `method_params` versión 3 (flujo 1). c1 cuenta TA01 y c2 TA02; Kepler dice P1 10 y c1 anota 14;
 * P6 no lo encuentra nadie. Lo demás cuadra.
 *
 *  1. La migración RD1b corre dos veces (idempotente) y el folio queda en la versión 3.
 *  2. Al cerrar todo, el motor pide UN reconteo de ubicación (P1 en TA011, sin c1) y nada más: ni muestra, ni barrido,
 *     ni búsqueda. P6 pasa a Prevención sin tarea.
 *  3. La base hace cumplir la forma: una `diferencia` sin nivel, o dos vivas en el mismo renglón, se rechazan.
 *  4. La hora de corte, guardada en el folio, cancela el reconteo vivo con su motivo y manda P1 a Prevención; sin
 *     quién cortó, la base la rechaza.
 *  5. r1 recuenta 10 (lo de Kepler): P1 queda en 10, la calidad dice que c1 falló en su ubicación, y el estado del
 *     supervisor muestra el acta de tres condiciones.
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
import { baseRealDisponible } from '@megadulces/contracts/testing/suite-contra-base-real';

/* eslint-disable @typescript-eslint/no-explicit-any */

const URL = process.env.TP_IT_DB ?? '';
const PROD_SYSTEM_ID = '7688376744939610156';
const M = '00000000-0000-0000-0000-00000000d01c';
const MIG = (f: string) => `../../../../../../database/migrations-newdb/${f}`;
const RD1B = '20261214145104_icr_rd1b_reconteo_de_diferencias.js';

async function migUp(rel: string, k: Knex): Promise<void> {
  const m = createRequire(__filename)(resolvePath(__dirname, rel)) as { up: (k: Knex) => Promise<void> };
  await m.up(k);
}

const suite = baseRealDisponible('el conteo y reconteo de diferencias no se ejerce contra base real', '[ICR.RD1b]').medir ? describe : describe.skip;

type Quien = 'cap' | 'c1' | 'c2' | 'r1' | 's1';
type Prod = 'P1' | 'P2' | 'P3' | 'P4' | 'P5' | 'P6';
const LIBRO: Record<Prod, number> = { P1: 10, P2: 6, P3: 5, P4: 9, P5: 3, P6: 2 };
/** [rack, nivel] y lo que se ANOTA en él. TA01 lo cuenta c1 (P1 de más); TA02, c2. P6 no lo anota nadie. */
const PISO: Record<string, [number, number, [Prod, number][]]> = {
  TA011: [1, 1, [['P1', 14], ['P2', 6]]],
  TA012: [1, 2, [['P3', 5]]],
  TA021: [2, 1, [['P4', 9]]],
  TA022: [2, 2, [['P5', 3]]],
};

suite('[ICR.RD1b] el conteo y reconteo de diferencias (Postgres real, transacción revertida)', () => {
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
  const ctx = (uid: string) => ({ requireTenantId: () => M, get: () => ({ tenantId: M, userId: uid, username: 'icr-rd1b' }) });
  const svc = (q: Quien) => new InventoryCountService(tk as never, ctx(U[q]) as never, { emitFolioEvent: () => undefined } as never);
  const cola = (q: Quien) => new InventoryRackQueueService(tk as never, ctx(U[q]) as never);
  const rec = (q: Quien) => new Recuento13Service(tk as never, ctx(U[q]) as never, svc(q));
  const existe = async (obj: string) => !!(await trx.raw(`SELECT to_regclass(?) AS r`, [obj])).rows[0].r;
  const tieneColumna = async (t: string, c: string) =>
    (await trx.raw(`SELECT 1 FROM information_schema.columns WHERE table_schema = 'commercial' AND table_name = ? AND column_name = ?`, [t, c])).rows.length > 0;
  const tareas = (list: string) => trx('commercial.inventory_count_recounts').where({ count_id: folio, list }).select('id', 'status', 'bin_id', 'item_id', 'cancel_reason', 'excluded_user_ids');
  const itemDe = async (p: Prod) => (await trx('commercial.inventory_count_items').where({ count_id: folio, product_id: P[p] }).first('id')).id as string;
  /** Lo que la base rechaza, dentro de su propio punto de guardado (la transacción sigue viva). */
  async function laBaseRechaza(fn: () => Promise<unknown>): Promise<string> {
    await trx.raw('SAVEPOINT rd1b_rechazo');
    try {
      await fn();
    } catch (e) {
      await trx.raw('ROLLBACK TO SAVEPOINT rd1b_rechazo');
      return String((e as { constraint?: string }).constraint ?? (e as Error).message);
    }
    await trx.raw('ROLLBACK TO SAVEPOINT rd1b_rechazo');
    throw new Error('Se esperaba que la base lo rechazara y lo ACEPTÓ.');
  }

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
        .insert({ tenant_id: M, username: `icrrd_${q}_${s.toLowerCase()}`, nombre: `RD ${q.toUpperCase()}`, password_hash: 'x', role_name: 'admin' })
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
      await trx('kepler_ods.kdii').insert({ sucursal: kc, c1: sku, c11: 'PZA' });
      await trx('kepler_ods.kdil').insert({ sucursal: kc, c1: kc, c2: 0, c3: sku, c4: LIBRO[p], c8: 0, c9: 0, c6: trx.fn.now(), c7: trx.fn.now() });
    }
  }, 180_000);

  afterAll(async () => {
    if (trx && !trx.isCompleted()) await trx.rollback();
    if (knex) await knex.destroy();
  });

  it('1 · la migración corre dos veces y el folio queda en la versión 3 (flujo de diferencias)', async () => {
    await migUp(MIG(RD1B), trx);
    await migUp(MIG(RD1B), trx);
    const r: any = await svc('cap').openCount({ warehouse_id: wh, type: 'full', freeze_movements: true, recount_threshold_pct: 5, captain_user_id: U.cap, method: 'trece_mas_trece' } as never);
    folio = r.id;
    const f = await trx('commercial.inventory_counts').where({ id: folio }).first('method_params');
    const mp = typeof f.method_params === 'string' ? JSON.parse(f.method_params) : f.method_params;
    // ⚠️ Hasta RD2 ningún folio abre el flujo 1 solo (ley 15): la prueba lo escribe como lo escribirá la apertura.
    await trx('commercial.inventory_counts').where({ id: folio }).update({ method_params: JSON.stringify(parametrosParaAbrir(mp.firmante_user_id, PARAMETROS_DIFERENCIAS)) });
    await svc('cap').setAssignments(folio, 'counter', [U.c1, U.c2]);
    await svc('cap').setAssignments(folio, 'recounter', [U.r1]);
    await svc('cap').setAssignments(folio, 'supervisor', [U.s1]);
    const rr = await tk.run((x) => reconstruir13(x, folio));
    expect(rr.a.cfg.parametros?.flujo_diferencias).toBe(1);
  });

  it('2 · al cerrar todo, el motor pide UN reconteo de ubicación y nada más; lo no encontrado va a Prevención', async () => {
    const r1 = await tomar('c1');
    const r2 = await tomar('c2');
    expect([r1, r2].sort()).toEqual(['TA01', 'TA02']);
    const deC1 = r1 === 'TA01' ? 'c1' : 'c2';
    const deC2 = deC1 === 'c1' ? 'c2' : 'c1';
    await contar(deC1, 'TA01');
    await contar(deC2, 'TA02');
    await cerrar(deC1, 'TA01');
    await cerrar(deC2, 'TA02');
    // ⚠️ La transacción única: cada hecho a su orden real (ver `recuento-completo.it.spec.ts`).
    await trx.raw(`UPDATE commercial.inventory_counts SET started_at = now() - interval '2 hours', cut_at = now() - interval '2 hours' WHERE id = ?`, [folio]);
    await trx.raw(`UPDATE commercial.inventory_count_scan_log SET applied_at = now() - interval '30 minutes' WHERE count_id = ?`, [folio]);
    await trx.raw(`UPDATE commercial.inventory_count_rack_state SET finished_at = now() - interval '20 minutes' WHERE count_id = ? AND status = 'done'`, [folio]);
    await trx.raw(`UPDATE commercial.inventory_count_assignments SET work_finished_at = now() - interval '19 minutes' WHERE count_id = ? AND work_finished_at IS NOT NULL`, [folio]);
    const r = await tk.run((x) => reconciliar13(x, folio, U.s1));
    expect(r.inconsistencias).toEqual([]);
    const todas = await trx('commercial.inventory_count_recounts').where({ count_id: folio }).select('list');
    expect(todas.map((t: any) => t.list)).toEqual(['diferencia']);
    const [t] = await tareas('diferencia');
    expect(t).toMatchObject({ status: 'pendiente', bin_id: bin.TA011, item_id: await itemDe('P1') });
    expect(t.excluded_user_ids).toEqual([U[deC1]]);
    tareaP1 = t.id;
    const rr = await tk.run((x) => reconstruir13(x, folio));
    expect(rr.r.folio.enPrevencion()).toEqual([{ sku: await itemDe('P6'), motivo: 'no_se_encontro', contado: 0, recontado: null, kepler: 2 }]);
  });

  it('3 · la base hace cumplir la forma: sin nivel, o dos vivas en el mismo renglón, se rechaza', async () => {
    const base = { tenant_id: M, count_id: folio, list: 'diferencia', status: 'pendiente', aisle_id: rack.TA01, item_id: await itemDe('P1'), excluded_user_ids: [] };
    expect(await laBaseRechaza(() => trx('commercial.inventory_count_recounts').insert({ ...base }))).toBe('ck_inv_recounts_dif_forma');
    expect(await laBaseRechaza(() => trx('commercial.inventory_count_recounts').insert({ ...base, bin_id: bin.TA011 }))).toBe('uq_inv_recounts_dif_viva_renglon');
    expect(await laBaseRechaza(() => trx('commercial.inventory_counts').where({ id: folio }).update({ recount_cutoff_at: trx.raw('clock_timestamp()') }))).toBe('ck_inv_counts_recount_cutoff');
  });

  it('4 · la hora de corte cancela el reconteo vivo con su motivo y manda el producto a Prevención', async () => {
    const s = await rec('r1').siguiente(folio);
    expect(s).toMatchObject({ estado: 'asignada', tarea: { tarea_id: tareaP1, tipo: 'diferencia', pide: 'cantidad', nivel: { codigo: 'TA011' } } });
    // `[ICR.FL.RD2]` r1 no contó P1 en TA011: el aviso «no es repetido» es cierto. A quien sí lo contó no se le dice.
    expect(s.tarea!.counted_by_me).toBe(false);
    const contoP1 = (await tareas('diferencia'))[0].excluded_user_ids[0];
    await trx.raw('SAVEPOINT rd2_suyo');
    await trx('commercial.inventory_count_recounts').where({ id: tareaP1 }).update({ excluded_user_ids: [], taken_by: contoP1 });
    const suya = await rec(Object.keys(U).find((k) => (U as Record<string, string>)[k] === contoP1) as never).siguiente(folio);
    expect(suya).toMatchObject({ estado: 'ya_era_tuya', tarea: { tarea_id: tareaP1, counted_by_me: true } });
    await trx.raw('ROLLBACK TO SAVEPOINT rd2_suyo');
    await trx.raw('SAVEPOINT rd1b_corte');
    await trx.raw(`UPDATE commercial.inventory_counts SET recount_cutoff_at = clock_timestamp(), recount_cutoff_by = ? WHERE id = ?`, [U.s1, folio]);
    const r = await tk.run((x) => reconciliar13(x, folio, U.s1));
    expect(r.inconsistencias).toEqual([]);
    expect(await tareas('diferencia')).toMatchObject([{ id: tareaP1, status: 'cancelada', cancel_reason: 'hora de corte: pasa a Prevención' }]);
    const rr = await tk.run((x) => reconstruir13(x, folio));
    expect(rr.r.folio.enPrevencion().map((p) => p.motivo).sort()).toEqual(['corte', 'no_se_encontro']);
    await trx.raw('ROLLBACK TO SAVEPOINT rd1b_corte');
    expect(await tareas('diferencia')).toMatchObject([{ id: tareaP1, status: 'tomada' }]);
  });

  it('5 · el reconteo da lo de Kepler: P1 queda en 10, c1 falló en su ubicación, y el acta es de tres condiciones', async () => {
    const h: any = await rec('r1').hacer(folio, tareaP1, { cantidad: 10 } as never);
    expect(h.motor).toBe('al_dia');
    const rr = await tk.run((x) => reconstruir13(x, folio));
    expect(rr.r.inconsistencias).toEqual([]);
    expect(rr.r.folio.resolucion(await itemDe('P1'))).toEqual({ valor: 10, por: 'recuento_igual_a_kepler' });
    const quienContoP1 = (await tareas('diferencia'))[0].excluded_user_ids[0];
    expect(rr.r.folio.calidadPorContador()).toEqual([{ persona: quienContoP1, revisados: 1, aciertos: 0 }]);
    const e: any = await rec('s1').estado(folio);
    expect(e.acta.condiciones.map((c: any) => c.numero)).toEqual([1, 2, 3]);
    expect(e.acta.condiciones[1]).toMatchObject({ nombre: 'Recuento de diferencias terminado o cerrado', cumple: true });
  });
});
