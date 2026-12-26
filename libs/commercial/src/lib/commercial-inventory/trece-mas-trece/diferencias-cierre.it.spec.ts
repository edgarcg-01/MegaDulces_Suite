/**
 * ⭐ `[ICR.RD2]` **La hora de corte y el cierre del conteo y reconteo de diferencias, contra Postgres real** — en una
 * transacción que se revierte (el arnés de `diferencias.it.spec.ts`, el mismo piso). Ley 6: el endpoint que escribe no
 * está probado hasta que corrió contra base real, por el servicio, como lo manda la pantalla.
 *
 * Un folio con `method_params` versión 3. c1 anota P1 14 (Kepler 10); P6 no lo encuentra nadie; lo demás cuadra.
 *
 *  1. Al cerrar todo, el motor pide UN reconteo de ubicación (P1) y P6 pasa a Prevención.
 *  2. La hora de corte por el servicio: un contador no la puede dar; el supervisor sí, una vez; el reconteo vivo se
 *     cancela con su motivo, el folio guarda quién y cuándo, y P1 pasa a Prevención por la hora de corte.
 *  3. `[ICR.RD14]` El capitán firma el acta aunque lo de Prevención baje la exactitud: se reporta y no frena. Antes, sin
 *     nadie contando (1) y con el recuento vivo (2), no puede firmar.
 *  4. El cierre «sólo lo confirmado»: P1 y P6 cierran como P, sin ajuste y con su motivo; lo que cuadró, B y ajusta.
 *  5. `[ICR.RD3a]` Lo de Prevención entra a la bandeja del seguimiento aunque Dirección pida sólo clase A desde $500:
 *     P6 (nadie lo encontró) a buscar, P1 a recontar sin quien lo anotó; lo que cuadró no entra.
 *  6. `[ICR.RD3b]` El estado del supervisor: quién cortó, Prevención por motivo y la calidad, sin cantidades.
 *  7. `[ICR.RD3b]` Un folio se abre con el reconteo de diferencias sólo si se pide (`recount_flow`), y sólo en un 13+13.
 *  8. `[ICR.RD3c]` El cuerpo EXACTO de «Abrir folio» con la casilla y el preconteo: abre, se corta el preconteo y el
 *     folio sigue siendo de diferencias.
 *
 * Los valores esperados salen del piso (Kepler y lo anotado), no del cierre.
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
import { CODIGOS_FIRMA_13, Recuento13Service } from './recuento13.service';
import { ACCION_AJUSTA_13, ACCION_SALVEDAD_13 } from './cierre-con-ajuste';
import { parametrosParaAbrir } from './metodo';
import { PARAMETROS_DIFERENCIAS } from './reglas';
import { BusinessDefinitionsService, todayMx } from '@megadulces/platform-core';
import { DEFINICION_CLASES_ABC, DEFINICION_DIFERENCIA_MINIMA, DEFINICION_PLAZO_DIAS, DEFINICIONES_SEGUIMIENTO } from '../seguimiento/seguimiento';
import { sembrarSeguimiento } from '../seguimiento/seguimiento.db';
import { baseRealDisponible } from '@megadulces/contracts/testing/suite-contra-base-real';

/* eslint-disable @typescript-eslint/no-explicit-any */

const URL = process.env.TP_IT_DB ?? '';
const PROD_SYSTEM_ID = '7688376744939610156';
const M = '00000000-0000-0000-0000-00000000d01c';
const MIG = (f: string) => `../../../../../../database/migrations-newdb/${f}`;
const RD1B = '20261214145104_icr_rd1b_reconteo_de_diferencias.js';
const RD2 = '20261214153923_icr_rd2_el_acta_del_reconteo_de_diferencias.js';
const RD3A = '20261214162110_icr_rd3a_prevencion_en_el_seguimiento.js';

async function migUp(rel: string, k: Knex): Promise<void> {
  const m = createRequire(__filename)(resolvePath(__dirname, rel)) as { up: (k: Knex) => Promise<void> };
  await m.up(k);
}

const suite = baseRealDisponible('la hora de corte y el cierre del reconteo de diferencias no se ejercen contra base real', '[ICR.RD2]').medir ? describe : describe.skip;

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

suite('[ICR.RD2] la hora de corte y el cierre del reconteo de diferencias (Postgres real, transacción revertida)', () => {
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

  /** El código del rechazo HTTP, o falla si el servicio lo aceptó. */
  async function rechazo(fn: () => Promise<unknown>): Promise<string> {
    try {
      await fn();
    } catch (e) {
      const r = (e as { getResponse?: () => unknown }).getResponse?.() as { code?: string } | undefined;
      return r?.code ?? (e as Error).message;
    }
    throw new Error('Se esperaba un rechazo y el servicio lo ACEPTÓ.');
  }

  it('1 · al cerrar todo, el motor pide UN reconteo de ubicación (P1) y P6 pasa a Prevención', async () => {
    await migUp(MIG(RD1B), trx);
    await migUp(MIG(RD2), trx);
    await migUp(MIG(RD2), trx);
    if (!(await tieneColumna('inventory_count_items', 'close_class'))) await migUp(MIG('20261209172645_icr_seg_1_clase_del_cierre_en_su_columna.js'), trx);
    const r: any = await svc('cap').openCount({ warehouse_id: wh, type: 'full', freeze_movements: true, recount_threshold_pct: 5, captain_user_id: U.cap, method: 'trece_mas_trece' } as never);
    folio = r.id;
    const f = await trx('commercial.inventory_counts').where({ id: folio }).first('method_params');
    const mp = typeof f.method_params === 'string' ? JSON.parse(f.method_params) : f.method_params;
    // ⚠️ Ningún folio abre todavía el flujo 1 solo (ley 15): la prueba lo escribe como lo escribirá la apertura.
    await trx('commercial.inventory_counts').where({ id: folio }).update({ method_params: JSON.stringify(parametrosParaAbrir(mp.firmante_user_id, PARAMETROS_DIFERENCIAS)) });
    await svc('cap').setAssignments(folio, 'counter', [U.c1, U.c2]);
    await svc('cap').setAssignments(folio, 'recounter', [U.r1]);
    await svc('cap').setAssignments(folio, 'supervisor', [U.s1]);
    // ⛔ [ICR.RD14] Nadie ha tomado un anaquel: «cero abiertos» no es «todos cerrados», y el capitán no puede firmar.
    const sinEmpezar: any = await rec('s1').estado(folio);
    expect(sinEmpezar.acta).toMatchObject({ cumple: false, exactitud: { medida: false } });
    expect(sinEmpezar.acta.condiciones[0]).toMatchObject({ cumple: false, detalle: 'nadie ha empezado a contar' });
    expect(await rechazo(() => rec('cap').firmarActa(folio, false))).toBe(CODIGOS_FIRMA_13.noCumple);
    const r1 = await tomar('c1');
    const r2 = await tomar('c2');
    const deC1 = r1 === 'TA01' ? 'c1' : 'c2';
    const deC2 = deC1 === 'c1' ? 'c2' : 'c1';
    expect([r1, r2].sort()).toEqual(['TA01', 'TA02']);
    await contar(deC1, 'TA01');
    await contar(deC2, 'TA02');
    await cerrar(deC1, 'TA01');
    await cerrar(deC2, 'TA02');
    await trx.raw(`UPDATE commercial.inventory_counts SET started_at = now() - interval '2 hours', cut_at = now() - interval '2 hours' WHERE id = ?`, [folio]);
    await trx.raw(`UPDATE commercial.inventory_count_scan_log SET applied_at = now() - interval '30 minutes' WHERE count_id = ?`, [folio]);
    await trx.raw(`UPDATE commercial.inventory_count_rack_state SET finished_at = now() - interval '20 minutes' WHERE count_id = ? AND status = 'done'`, [folio]);
    await trx.raw(`UPDATE commercial.inventory_count_assignments SET work_finished_at = now() - interval '19 minutes' WHERE count_id = ? AND work_finished_at IS NOT NULL`, [folio]);
    const m = await tk.run((x) => reconciliar13(x, folio, U.s1));
    expect(m.inconsistencias).toEqual([]);
    const [t] = await tareas('diferencia');
    expect(t).toMatchObject({ status: 'pendiente', bin_id: bin.TA011, item_id: await itemDe('P1') });
    tareaP1 = t.id;
  });

  it('2 · la hora de corte por el servicio: sólo el supervisor o el capitán, una vez, y lo no recontado pasa a Prevención', async () => {
    expect(await rechazo(() => rec('cap').firmarActa(folio, false))).toBe(CODIGOS_FIRMA_13.noCumple); // [ICR.RD14] con el recuento vivo no se firma
    expect(await rechazo(() => rec('c1').cortarReconteo(folio))).toBe('NO_PUEDE_CORTAR');
    const c = await rec('s1').cortarReconteo(folio);
    expect(c).toMatchObject({ cortado: true, motor: 'al_dia' });
    const f = await trx('commercial.inventory_counts').where({ id: folio }).first('recount_cutoff_at', 'recount_cutoff_by');
    expect(f.recount_cutoff_by).toBe(U.s1);
    expect(new Date(f.recount_cutoff_at).toISOString()).toBe(c.en);
    expect(await tareas('diferencia')).toMatchObject([{ id: tareaP1, status: 'cancelada', cancel_reason: 'hora de corte: pasa a Prevención' }]);
    expect(await rechazo(() => rec('cap').cortarReconteo(folio))).toBe('YA_SE_CORTO');
    const rr = await tk.run((x) => reconstruir13(x, folio));
    expect(rr.r.inconsistencias).toEqual([]);
    expect(rr.r.folio.enPrevencion().map((p) => [p.sku, p.motivo])).toEqual(
      [[await itemDe('P1'), 'corte'], [await itemDe('P6'), 'no_se_encontro']].sort((a, b) => (a[0] < b[0] ? -1 : 1)),
    );
  });

  it('3 · [ICR.RD14] el capitán firma sin la clave de Dirección: la exactitud se reporta y no frena', async () => {
    const e: any = await rec('s1').estado(folio);
    // P2–P5 cuadraron; P1 y P6 pasaron a Prevención: 4 de 6, muy abajo del 95 % de antes.
    expect(e.acta).toMatchObject({ cumple: true, exactitud: { medida: true, verificados: 4, universo: 6 } });
    const mp = await trx('commercial.inventory_counts').where({ id: folio }).first(trx.raw("method_params -> 'parametros' ->> 'meta_exactitud' AS meta"));
    expect(mp.meta).toBe('0.95'); // así están abiertos los folios de hoy
    await rec('cap').firmarActa(folio, false);
    expect((await trx('commercial.inventory_counts').where({ id: folio }).first('status')).status).toBe('ready_to_reconcile');
    const acta = await trx('commercial.inventory_count_coverage_acts').where({ count_id: folio }).first(trx.raw("gate ->> 'flujo_diferencias' AS flujo"), trx.raw('jsonb_array_length(conditions) AS n'), 'cumple', trx.raw('exactitud_meta::float8 AS meta'), trx.raw('round(exactitud_inferior, 4)::float8 AS exactitud'));
    expect(acta).toEqual({ flujo: '1', n: 3, cumple: true, meta: 0, exactitud: 0.6667 });
    // ⛔ La base ata la forma a lo declarado: tres condiciones sin decir que es del flujo de diferencias, no entra.
    await trx.raw('SAVEPOINT rd2_acta');
    const sinFlujo = await trx('commercial.inventory_count_coverage_acts').where({ count_id: folio }).update({ gate: trx.raw("gate - 'flujo_diferencias'") }).then(() => 'ACEPTÓ', (x) => x.constraint);
    await trx.raw('ROLLBACK TO SAVEPOINT rd2_acta');
    expect(sinFlujo).toBe('ck_inv_acts_13_13');
  });

  it('4 · el cierre: P1 y P6 cierran como P, sin ajuste y con su motivo; lo que cuadró ajusta como B', async () => {
    const r: any = await rec('cap').cerrarConAjuste(folio, true, { modo: 'solo_confirmado' });
    expect(r.status).toBe('reconciled');
    expect(r.por_clase).toEqual({ P: 2, B: 4 });
    const filas = await trx('commercial.inventory_count_items').where({ count_id: folio }).select('product_id', 'close_class', 'adjustment_action', 'adjustment_qty', 'final_qty', 'notes');
    const de = (p: Prod) => filas.find((x: any) => x.product_id === P[p]);
    for (const [p, dice] of [['P1', 'no se recontó antes de cerrar el recuento'], ['P6', 'Kepler lo tiene y nadie lo encontró']] as [Prod, string][]) {
      expect(de(p)).toMatchObject({ close_class: 'P', adjustment_action: ACCION_SALVEDAD_13, final_qty: null });
      expect(Number(de(p).adjustment_qty)).toBe(0);
      expect(de(p).notes).toContain(`[13+13 · P] Salvedad, queda como Kepler: Pasa a Prevención: ${dice}`);
    }
    for (const p of ['P2', 'P3', 'P4', 'P5'] as Prod[]) {
      expect(de(p)).toMatchObject({ close_class: 'B', adjustment_action: ACCION_AJUSTA_13 });
      expect(Number(de(p).final_qty)).toBe(LIBRO[p]);
    }
  });

  it('5 · [ICR.RD3a] lo de Prevención entra a la bandeja aunque las reglas de Dirección lo dejarían fuera', async () => {
    // La clase ABC de prueba (la base del CI no tiene la de prod) y la vista del seguimiento encima, como en prod.
    if (!(await existe('analytics.v_abc_class'))) await trx.raw(`CREATE TABLE analytics.v_abc_class (tenant_id uuid, warehouse_id uuid, product_id uuid, abc_class text)`);
    await trx.raw(
      `INSERT INTO analytics.v_abc_class (tenant_id, warehouse_id, product_id, abc_class)
       SELECT i.tenant_id, ?::uuid, i.product_id, 'C' FROM commercial.inventory_count_items i WHERE i.count_id = ?`,
      [wh, folio],
    );
    await migUp(MIG('20261209172648_icr_seg_2_vista_del_seguimiento.js'), trx);
    await migUp(MIG('20261210092547_icr_seg_2_2_la_vista_lee_la_siembra.js'), trx);
    await migUp(MIG(RD3A), trx);
    await migUp(MIG(RD3A), trx);
    // Dirección: sólo clase A y desde $500. Ningún producto del folio es A: sin RD3a, la lista saldría vacía.
    const valores: Record<string, unknown> = { [DEFINICION_DIFERENCIA_MINIMA]: 500, [DEFINICION_CLASES_ABC]: ['A'], [DEFINICION_PLAZO_DIAS]: 7 };
    const defs = new BusinessDefinitionsService(tk as never, ctx(U.cap) as never);
    for (const key of DEFINICIONES_SEGUIMIENTO) {
      const def = (await trx('platform.business_definitions').where({ key }).first('id')) as { id: string };
      await defs.actualizar(def.id, { assigned_to: U.cap });
      await defs.contestar(def.id, { value: valores[key], valid_from: todayMx(), note: 'Prueba RD3a: sólo A desde 500.' });
    }
    const vista = await trx('commercial.v_inventory_count_followup').where({ count_id: folio }).select('product_id', 'follow_up_group');
    const grupo = (p: Prod) => vista.find((v: any) => v.product_id === P[p])?.follow_up_group;
    expect([grupo('P1'), grupo('P6'), grupo('P2')]).toEqual(['prevencion', 'prevencion', 'confirmado']);

    const s: any = await tk.run((x) => sembrarSeguimiento(x, folio, U.cap));
    expect(s).toMatchObject({ estado: 'sembrada', buscar: 1, recontar: 1 });
    const lista = await trx('commercial.inventory_count_recounts').where({ count_id: folio }).whereIn('list', ['seguimiento_buscar', 'seguimiento_recontar'])
      .select('product_id', 'list', 'status', 'excluded_user_ids');
    const quienAnotoP1 = (await trx('commercial.inventory_count_scan_log').where({ count_id: folio, item_id: await itemDe('P1') }).distinct('applied_by')).map((x: any) => x.applied_by);
    expect(lista.find((t: any) => t.product_id === P.P6)).toMatchObject({ list: 'seguimiento_buscar', status: 'pendiente', excluded_user_ids: [] });
    expect(lista.find((t: any) => t.product_id === P.P1)).toMatchObject({ list: 'seguimiento_recontar', status: 'pendiente', excluded_user_ids: quienAnotoP1 });
    expect(lista).toHaveLength(2);
  });

  it('6 · [ICR.RD3b] el estado del supervisor dice quién cortó, qué pasó a Prevención por motivo y la calidad, sin cantidades', async () => {
    const e: any = await rec('s1').estado(folio);
    expect(e.diferencias).toEqual({
      corte: { en: expect.any(String), user_id: U.s1, nombre: 'RD S1' },
      puede_cortar: false,
      no_corta: null,
      prevencion: { total: 2, por_motivo: { reconteo_no_cuadra: 0, no_se_encontro: 1, sobrante: 0, corte: 1 } },
      calidad: [], // el único reconteo se canceló con la hora de corte: nadie fue revisado
    });
  });

  it('7 · [ICR.RD3b] se abre con el reconteo de diferencias sólo si se pide, y sólo en un 13+13', async () => {
    const abrir = (extra: Record<string, unknown>) =>
      svc('cap').openCount({ warehouse_id: wh, type: 'full', freeze_movements: true, recount_threshold_pct: 5, captain_user_id: U.cap, ...extra } as never);
    const codigo = (p: Promise<unknown>) => p.then(() => 'ACEPTÓ', (x) => (x as { status?: number }).status ?? (x as Error).message);
    expect(await codigo(abrir({ recount_flow: 'differences' }))).toBe(400); // sin method: no es 13+13
    expect(await codigo(abrir({ method: 'trece_mas_trece', recount_flow: 'otro' }))).toBe(400);
    const r: any = await abrir({ method: 'trece_mas_trece', recount_flow: 'differences' });
    const f = await trx('commercial.inventory_counts').where({ id: r.id }).first('method_params');
    const mp = typeof f.method_params === 'string' ? JSON.parse(f.method_params) : f.method_params;
    expect([mp.version, mp.parametros.flujo_diferencias]).toEqual([3, 1]);
    const delCapitan: any = await rec('cap').estado(r.id);
    expect(delCapitan.diferencias).toMatchObject({ corte: null, puede_cortar: false, no_corta: 'Todavía hay anaqueles sin cerrar: primero se termina de contar.' });
    const deOtro: any = await rec('c1').estado(r.id);
    expect(deOtro.diferencias.no_corta).toBe('El recuento lo cierra un supervisor de este inventario o el capitán.');
  });

  it('8 · [ICR.RD3c] el cuerpo de «Abrir folio» con la casilla, en preconteo: se corta y sigue siendo de diferencias', async () => {
    // El folio que abrió la prueba 7 sigue abierto en este almacén: se cancela (la transacción se revierte al final).
    await trx('commercial.inventory_counts').where({ warehouse_id: wh }).whereNotIn('status', ['cancelled', 'reconciled', 'closed']).update({ status: 'cancelled' });
    // ⛔ Regla 13: el MISMO literal que fija la pantalla en comercial-inventory-sessions.diferencias.spec.ts.
    const cuerpo = {
      warehouse_id: wh, type: 'full', freeze_movements: true, blind_double_count: false, recount_threshold_pct: 5,
      captain_user_id: U.cap, method: 'trece_mas_trece', precount: true, recount_flow: 'differences',
    };
    const r: any = await svc('cap').openCount(cuerpo as never);
    expect(r).toMatchObject({ status: 'open', precount: true });
    const leer = async () => {
      const f = await trx('commercial.inventory_counts').where({ id: r.id }).first('status', 'method_params');
      const mp = typeof f.method_params === 'string' ? JSON.parse(f.method_params) : f.method_params;
      return [f.status, mp.version, mp.parametros.flujo_diferencias];
    };
    expect(await leer()).toEqual(['open', 3, 1]);
    await svc('cap').cortarPreconteo(r.id, {});
    expect(await leer()).toEqual(['counting', 3, 1]);
    const e: any = await rec('cap').estado(r.id);
    expect(e.diferencias).toMatchObject({ corte: null, puede_cortar: false, prevencion: { total: 0 }, calidad: [] });
  });
});
