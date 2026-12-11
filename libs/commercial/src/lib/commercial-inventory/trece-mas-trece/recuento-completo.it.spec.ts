/**
 * ⭐ `[ICR.13+13.RC]` **El recuento completo de quien contó poco lo ordena el supervisor** — contra Postgres real, en
 * una transacción que se revierte (el arnés de `preconteo.it.spec.ts`). Regla 13: un endpoint que ESCRIBE no está
 * probado hasta que una prueba lo ejerció contra una base real con el payload de la pantalla (`{ user_id }`).
 *
 * Edgar, 2026-12-07: «consideremos opcional que si contó menos de tantos renglones se recuente todo; es decisión del
 * supervisor», persona por persona. Dos contadores cuentan 3 renglones cada uno (todo cuadra con Kepler):
 *
 *  1. El folio nuevo se abre con `method_params.version` 2 y el recuento completo NO automático.
 *  2. Al cerrar el último anaquel los dos terminan y llevan su MUESTRA (no recuento completo), y el estado del
 *     supervisor los ofrece para «Recontar todo lo suyo».
 *  3. Lo que la ruta rechaza: quien no es supervisor del folio (403), quien no contó (409), un id inválido (400).
 *  4. La orden: la muestra de c1 se cancela con su motivo, nacen sus recuentos completos, la asignación guarda quién
 *     y cuándo, y el motor queda al día. Repetirla, 409 sin tocar nada. Reconciliar otra vez no cambia nada.
 *  5. El plan B lee la misma orden y da la misma lista.
 *  6. Un folio de la versión 1 (antes del 2026-12-07) se sigue leyendo con la regla automática.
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

/* eslint-disable @typescript-eslint/no-explicit-any */

const URL = process.env.TP_IT_DB ?? '';
const PROD_SYSTEM_ID = '7688376744939610156';
const M = '00000000-0000-0000-0000-00000000d01c';
const MIG = (f: string) => `../../../../../../database/migrations-newdb/${f}`;
const planB = createRequire(__filename)(resolvePath(__dirname, '../../../../../../database/scripts/icr/plan-b-13-13.js')) as any;

async function migUp(rel: string, k: Knex): Promise<void> {
  const m = createRequire(__filename)(resolvePath(__dirname, rel)) as { up: (k: Knex) => Promise<void> };
  await m.up(k);
}

const local = /@(localhost|127\.0\.0\.1):\d+\//.test(URL);
const suite = URL && local ? describe : describe.skip;
if (!URL) console.log('[ICR.13+13.RC] NO MEDIDO: sin TP_IT_DB la orden de recuento completo no se ejerce contra base real.');

type Quien = 'cap' | 'c1' | 'c2' | 'r1' | 's1';
type Prod = 'P1' | 'P2' | 'P3' | 'P4' | 'P5' | 'P6';
const LIBRO: Record<Prod, number> = { P1: 10, P2: 6, P3: 5, P4: 9, P5: 3, P6: 2 };
/** [código del nivel, rack, nivel] y lo que hay en él. TA01 lo cuenta c1; TA02, c2. */
const PISO: Record<string, [number, number, [Prod, number][]]> = {
  TA011: [1, 1, [['P1', 10], ['P2', 6]]],
  TA012: [1, 2, [['P3', 5]]],
  TA021: [2, 1, [['P4', 9]]],
  TA022: [2, 2, [['P5', 3], ['P6', 2]]],
};

suite('[ICR.13+13.RC] el recuento completo lo ordena el supervisor (Postgres real, transacción revertida)', () => {
  let knex: Knex;
  let trx: Knex.Transaction;
  const U = {} as Record<Quien, string>;
  const P = {} as Record<Prod, string>;
  const bin: Record<string, string> = {};
  const rack: Record<string, string> = {};
  const codigoDe: Record<string, string> = {};
  let wh = '';
  let folio = '';
  let n = 0;
  const sufijo = () => `${(++n).toString(36)}${Math.random().toString(36).slice(2, 6)}`.toUpperCase();

  const tk = { run: <T>(fn: (t: Knex.Transaction) => Promise<T>) => trx.transaction((sp) => fn(sp)) };
  const ctx = (uid: string) => ({ requireTenantId: () => M, get: () => ({ tenantId: M, userId: uid, username: 'icr-rc' }) });
  const svc = (q: Quien) => new InventoryCountService(tk as never, ctx(U[q]) as never, { emitFolioEvent: () => undefined } as never);
  const cola = (q: Quien) => new InventoryRackQueueService(tk as never, ctx(U[q]) as never);
  const rec = (q: Quien) => new Recuento13Service(tk as never, ctx(U[q]) as never, svc(q));
  const existe = async (obj: string) => !!(await trx.raw(`SELECT to_regclass(?) AS r`, [obj])).rows[0].r;
  const tieneColumna = async (t: string, c: string) =>
    (await trx.raw(`SELECT 1 FROM information_schema.columns WHERE table_schema = 'commercial' AND table_name = ? AND column_name = ?`, [t, c])).rows.length > 0;

  async function rechazo(p: Promise<unknown>): Promise<{ status: number; code: string | null }> {
    try {
      await p;
    } catch (e) {
      const x = e as { getStatus?: () => number; getResponse?: () => unknown };
      const r = typeof x.getResponse === 'function' ? (x.getResponse() as { code?: string }) : null;
      return { status: typeof x.getStatus === 'function' ? x.getStatus() : -1, code: r?.code ?? null };
    }
    throw new Error('Se esperaba un rechazo y la llamada PASÓ.');
  }
  const tareas = (list: string, de?: Quien) =>
    trx('commercial.inventory_count_recounts')
      .where({ count_id: folio, list })
      .modify((q) => (de ? q.where({ reviewed_user_id: U[de] }) : q))
      .select('id', 'status', 'cancel_reason', 'reviewed_user_id', 'excluded_user_ids');
  /** Tomar el anaquel: los dos lo toman ANTES de cerrar (al cerrar, la cola le da a quien cerró el siguiente libre). */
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
    // La migración propia SIEMPRE se corre (idempotente): así esta prueba también ejerce su `up`. Dos veces, a propósito.
    await migUp(MIG('20261207174528_icr_13_13_recuento_completo_por_orden_del_supervisor.js'), trx);
    await migUp(MIG('20261207174528_icr_13_13_recuento_completo_por_orden_del_supervisor.js'), trx);
    await asegurarVistasDelCorte(trx);

    const s = sufijo();
    for (const q of ['cap', 'c1', 'c2', 'r1', 's1'] as Quien[]) {
      const [u] = await trx('identity.users')
        .insert({ tenant_id: M, username: `icrrc_${q}_${s.toLowerCase()}`, nombre: `RC ${q.toUpperCase()}`, password_hash: 'x', role_name: 'admin' })
        .returning('id');
      U[q] = u.id as string;
    }
    const kc = `RC${s}`.slice(0, 10);
    const [w] = await trx('commercial.warehouses').insert({ tenant_id: M, code: `ICRRC-${s}`, name: `ICR.RC ${s}`, kepler_code: kc }).returning('id');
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
    const [m] = await trx('catalog.brands').insert({ tenant_id: M, nombre: `ICR.RC marca ${s}` }).returning('id');
    for (const p of Object.keys(LIBRO) as Prod[]) {
      const sku = `R${s}${p}`.slice(0, 20);
      const [row] = await trx('catalog.products').insert({ tenant_id: M, brand_id: m.id, nombre: `RC ${p}`, sku }).returning('id');
      P[p] = row.id as string;
      await trx('kepler_ods.kdii').insert({ sucursal: kc, c1: sku, c11: 'PZA' });
      await trx('kepler_ods.kdil').insert({ sucursal: kc, c1: kc, c2: 0, c3: sku, c4: LIBRO[p], c8: 0, c9: 0, c6: trx.fn.now(), c7: trx.fn.now() });
    }
  }, 180_000);

  afterAll(async () => {
    if (trx && !trx.isCompleted()) await trx.rollback();
    if (knex) await knex.destroy();
  });

  it('1 · el folio nuevo nace con la versión 2: el recuento completo NO es automático', async () => {
    const r: any = await svc('cap').openCount({ warehouse_id: wh, type: 'full', freeze_movements: true, recount_threshold_pct: 5, captain_user_id: U.cap, method: 'trece_mas_trece' } as never);
    folio = r.id;
    const f = await trx('commercial.inventory_counts').where({ id: folio }).first('method_params');
    const mp = typeof f.method_params === 'string' ? JSON.parse(f.method_params) : f.method_params;
    expect(mp.version).toBe(2);
    expect(mp.parametros).toMatchObject({ recuento_completo_automatico: 0, recuento_completo_hasta: 26 });
    await svc('cap').setAssignments(folio, 'counter', [U.c1, U.c2]);
    await svc('cap').setAssignments(folio, 'recounter', [U.r1]);
    await svc('cap').setAssignments(folio, 'supervisor', [U.s1]);
  });

  it('2 · al terminar, quien contó poco lleva su MUESTRA y el supervisor lo ve para «Recontar todo lo suyo»', async () => {
    const r1 = await tomar('c1');
    const r2 = await tomar('c2');
    expect([r1, r2].sort()).toEqual(['TA01', 'TA02']);
    // Los dos capturan ANTES de cerrar: al cerrar, la cola le ofrece a quien cerró un nivel libre del otro (ayuda por niveles).
    await contar('c1', r1);
    await contar('c2', r2);
    await cerrar('c1', r1);
    await cerrar('c2', r2);
    // ⚠️ Artefacto de la transacción única: `now()` es el arranque de la transacción, así que los cierres (`now()`) quedan
    // ANTES que las capturas (`clock_timestamp()`) y el motor las vería tarde. En el piso son transacciones distintas.
    // Se pone cada hecho en su orden real y se reconcilia, como haría la siguiente acción del piso.
    // El CORTE también: un folio que no abre en preconteo se corta al abrir (cut_at = now()), y dejarlo en «ahora»
    // ponía las capturas ANTES del corte: el motor las leía como precaptura de bodega y, desde `[ICR.PB.6]`
    // (a26ba888b, Edgar 2026-12-08: a quien precapturó no se le sortea muestra), nadie tenía muestra.
    await trx.raw(`UPDATE commercial.inventory_counts SET started_at = now() - interval '2 hours', cut_at = now() - interval '2 hours' WHERE id = ?`, [folio]);
    await trx.raw(`UPDATE commercial.inventory_count_scan_log SET applied_at = now() - interval '30 minutes' WHERE count_id = ?`, [folio]);
    await trx.raw(`UPDATE commercial.inventory_count_rack_state SET finished_at = now() - interval '20 minutes' WHERE count_id = ? AND status = 'done'`, [folio]);
    await trx.raw(`UPDATE commercial.inventory_count_assignments SET work_finished_at = now() - interval '19 minutes' WHERE count_id = ? AND work_finished_at IS NOT NULL`, [folio]);
    await tk.run((x) => reconciliar13(x, folio, U.s1));
    expect((await tareas('muestra', 'c1')).map((t: any) => t.status)).toEqual(['pendiente', 'pendiente', 'pendiente']);
    expect((await tareas('muestra', 'c2'))).toHaveLength(3);
    expect(await tareas('recuento_completo')).toEqual([]);
    const e = await rec('s1').estado(folio);
    expect(e.recuento_completo).toMatchObject({ hasta: 26, automatico: false });
    expect(e.recuento_completo.elegibles.map((x) => [x.user_id, x.renglones]).sort()).toEqual([[U.c1, 3], [U.c2, 3]].sort());
    expect(e.recuento_completo.elegibles.find((x) => x.user_id === U.c1)?.nombre).toBe('RC C1');
  });

  it('3 · lo que la ruta rechaza, sin escribir nada', async () => {
    expect(await rechazo(rec('c2').ordenarRecuentoCompleto(folio, U.c1))).toEqual({ status: 403, code: 'NO_ES_SUPERVISOR_DEL_FOLIO' });
    expect(await rechazo(rec('s1').ordenarRecuentoCompleto(folio, U.r1))).toEqual({ status: 409, code: 'NO_HA_TERMINADO' });
    expect((await rechazo(rec('s1').ordenarRecuentoCompleto(folio, 'no-es-uuid'))).status).toBe(400);
    expect(await trx('commercial.inventory_count_assignments').where({ count_id: folio }).whereNotNull('full_recount_ordered_at')).toEqual([]);
  });

  it('4 · la orden: cancela la muestra con su motivo, nacen los recuentos completos, queda quién y cuándo; repetirla es 409', async () => {
    const r = await rec('s1').ordenarRecuentoCompleto(folio, U.c1);
    expect(r).toEqual({ ordenado: true, user_id: U.c1, motor: 'al_dia' });
    const muestra = await tareas('muestra', 'c1');
    expect(muestra.map((t: any) => t.status)).toEqual(['cancelada', 'cancelada', 'cancelada']);
    expect(muestra[0].cancel_reason).toBe('el supervisor ordenó recontar todo lo de esta persona');
    const rc = await tareas('recuento_completo', 'c1');
    expect(rc).toHaveLength(3);
    expect(rc.every((t: any) => t.status === 'pendiente' && t.excluded_user_ids.includes(U.c1))).toBe(true);
    expect((await tareas('muestra', 'c2')).map((t: any) => t.status)).toEqual(['pendiente', 'pendiente', 'pendiente']); // c2 no cambia
    const a = await trx('commercial.inventory_count_assignments').where({ count_id: folio, user_id: U.c1, assignment_role: 'counter' }).first('full_recount_ordered_by', 'full_recount_ordered_at');
    expect(a.full_recount_ordered_by).toBe(U.s1);
    expect(a.full_recount_ordered_at).not.toBeNull();

    expect(await rechazo(rec('s1').ordenarRecuentoCompleto(folio, U.c1))).toEqual({ status: 409, code: 'YA_SE_RECUENTA_TODO' });
    expect(await tareas('recuento_completo', 'c1')).toHaveLength(3);

    // Reconciliar otra vez no cambia nada, y el estado ya no ofrece a c1.
    const again = await tk.run((x) => reconciliar13(x, folio, U.s1));
    expect(again).toMatchObject({ insertadas: 0, canceladas: 0, inconsistencias: [] });
    const e = await rec('s1').estado(folio);
    expect(e.motor.al_dia).toBe(true);
    expect(e.recuento_completo.elegibles.map((x) => x.user_id)).toEqual([U.c2]);
    expect(e.veredictos.find((v) => v.user_id === U.c1)?.veredicto).toBe('recuento_completo');
  });

  it('5 · el plan B lee la misma orden: c1 a recuento completo, c2 con su muestra', async () => {
    const l = await tk.run((x) => planB.leer(x, folio));
    const r = planB.armar(l);
    const de = (q: Quien) => r.muestra.find((m: any) => m.persona === U[q]);
    expect(de('c1')).toMatchObject({ estado: 'recuento_completo', ordenado_por_el_supervisor: true, renglones_suyos: 3 });
    expect(de('c2')).toMatchObject({ estado: 'muestra', renglones_suyos: 3 });
  });

  it('6 · un folio de la versión 1 (antes del 2026-12-07) se sigue leyendo con la regla automática', async () => {
    await tk.run(async (x) => {
      const f = await x('commercial.inventory_counts').where({ id: folio }).first('method_params');
      const mp = typeof f.method_params === 'string' ? JSON.parse(f.method_params) : f.method_params;
      const { recuento_completo_automatico: _fuera, ...v1 } = mp.parametros;
      await x('commercial.inventory_counts').where({ id: folio }).update({ method_params: JSON.stringify({ version: 1, parametros: v1, firmante_user_id: mp.firmante_user_id }) });
      const rr = await reconstruir13(x, folio);
      expect(rr.a.cfg.parametros?.recuento_completo_automatico).toBe(1);
      // La regla automática manda recontar a los dos; la orden de c1 ya no aplica en un folio así, y se DICE.
      expect(rr.r.inconsistencias.map((i) => i.codigo)).toEqual(['RECUENTO_COMPLETO_AUTOMATICO']);
      expect(rr.r.folio.pendientes().filter((t) => t.tipo === 'recuento_completo')).toHaveLength(6);
      throw new Error('revertir');
    }).catch((e) => expect((e as Error).message).toBe('revertir'));
  });
});
