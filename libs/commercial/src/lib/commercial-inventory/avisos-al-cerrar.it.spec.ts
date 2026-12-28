/**
 * ⭐ `[ICR.8E.7]` `[ICR.8E.13]` `[ICR.8E.15]` `[ICR.8E.17]` `[ICR.8E.23]` **Lo que evita un número falso**, contra Postgres
 * real, en una transacción que se revierte (el mismo piso de `captura-rechazada.it.spec.ts`).
 *
 * De dónde sale lo esperado: el inventario de 8 Esquinas (2026-12-27). Tres anaqueles se cerraron con los mismos
 * productos y cantidades; al capitán lo agregaron a contar y perdió su panel; una familia completa no apareció y se supo
 * al final; y un producto contado dos veces quedó «confirmado».
 *
 * ⛔ Sólo corre con `TP_IT_DB` apuntando a una base LOCAL que no sea prod.
 */
import { createRequire } from 'node:module';
import { resolve as resolvePath } from 'node:path';
import { randomUUID } from 'node:crypto';
import { AsyncLocalStorage } from 'node:async_hooks';
import knexFactory, { type Knex } from 'knex';
import { InventoryCountService } from './inventory-count.service';
import { InventoryRackQueueService } from './inventory-rack-queue.service';
import { asegurarVistasDelCorte } from './libro-del-corte.arnes-it';
import { Recuento13Service } from './trece-mas-trece/recuento13.service';
import { parametrosParaAbrir } from './trece-mas-trece/metodo';
import { PARAMETROS_DIFERENCIAS } from './trece-mas-trece/reglas';
import { baseRealDisponible } from '@megadulces/contracts/testing/suite-contra-base-real';

/* eslint-disable @typescript-eslint/no-explicit-any */

const URL = process.env.TP_IT_DB ?? '';
const PROD_SYSTEM_ID = '7688376744939610156';
const M = '00000000-0000-0000-0000-00000000d01c';
const MIG = (f: string) => `../../../../../database/migrations-newdb/${f}`;
const RD1B = '20261214145104_icr_rd1b_reconteo_de_diferencias.js';
const RD2 = '20261214153923_icr_rd2_el_acta_del_reconteo_de_diferencias.js';
const E823 = '20261228010000_icr_8e23_apartar_un_producto_dudoso.js';

async function migUp(rel: string, k: Knex): Promise<void> {
  const m = createRequire(__filename)(resolvePath(__dirname, rel)) as { up: (k: Knex) => Promise<void> };
  await m.up(k);
}

const suite = baseRealDisponible('los avisos al cerrar no se ejercen contra base real', '[ICR.8E.13]').medir ? describe : describe.skip;

type Quien = 'cap' | 'c1' | 'c2' | 'r1' | 's1';
type Prod = 'P1' | 'P2' | 'P3' | 'P4' | 'P5' | 'P6' | 'F1' | 'F2' | 'F3';
const LIBRO: Record<Prod, number> = { P1: 10, P2: 6, P3: 5, P4: 9, P5: 3, P6: 2, F1: 4, F2: 8, F3: 1 };
/** [rack, nivel]. Los dos anaqueles se anotan IGUAL: los mismos cinco productos y las mismas cantidades. */
const PISO: Record<string, [number, number]> = { TA011: [1, 1], TA012: [1, 2], TA021: [2, 1], TA022: [2, 2] };
const REPETIDO: [Prod, number][] = [['P1', 14], ['P2', 6], ['P3', 5], ['P4', 9], ['P5', 3]];

suite('[ICR.8E.7/13/15/17/23] lo que se avisa antes de cerrar (Postgres real, transacción revertida)', () => {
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
  let faltante = '';
  const sufijo = () => `${(++n).toString(36)}${Math.random().toString(36).slice(2, 6)}`.toUpperCase();

  const tk = { run: <T>(fn: (t: Knex.Transaction) => Promise<T>) => trx.transaction((sp) => fn(sp)) };
  /** El contexto de verdad se cambia con `run` (nombrar un código entra a nombre de quien contó): aquí igual. */
  const als = new AsyncLocalStorage<{ userId: string }>();
  const ctx = (uid: string) => ({
    requireTenantId: () => M,
    get: () => ({ tenantId: M, username: 'icr-8e13', userId: als.getStore()?.userId ?? uid }),
    run: <T>(c: { userId: string }, fn: () => T): T => als.run(c, fn),
  });
  const svc = (q: Quien) => new InventoryCountService(tk as never, ctx(U[q]) as never, { emitFolioEvent: () => undefined } as never);
  const cola = (q: Quien) => new InventoryRackQueueService(tk as never, ctx(U[q]) as never);
  const rec = (q: Quien) => new Recuento13Service(tk as never, ctx(U[q]) as never, svc(q));
  const existe = async (obj: string) => !!(await trx.raw(`SELECT to_regclass(?) AS r`, [obj])).rows[0].r;
  const tieneColumna = async (t: string, c: string) =>
    (await trx.raw(`SELECT 1 FROM information_schema.columns WHERE table_schema = 'commercial' AND table_name = ? AND column_name = ?`, [t, c])).rows.length > 0;

  const tomar = async (q: Quien) => codigoDe[((await cola(q).takeNext(folio)) as any).rack.aisle_id];
  const cerrar = (q: Quien, r: string, confirmados?: string[]) =>
    cola(q).finish(folio, { aisle_id: rack[r], niveles_vacios: [bin[r + '2']], por_subir: 0, ...(confirmados ? { confirmados } : {}) } as never);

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
        .insert({ tenant_id: M, username: `icr813_${q}_${s.toLowerCase()}`, nombre: `RD ${q.toUpperCase()}`, password_hash: 'x', role_name: 'admin' })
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
    const marca = async (nombre: string) => (await trx('catalog.brands').insert({ tenant_id: M, nombre }).returning('id'))[0].id as string;
    const m = await marca(`ICR.RD marca ${s}`);
    const familia = await marca((faltante = `ICR.RD familia ${s}`));
    for (const p of Object.keys(LIBRO) as Prod[]) {
      const sku = `D${s}${p}`.slice(0, 20);
      const [row] = await trx('catalog.products').insert({ tenant_id: M, brand_id: p[0] === 'F' ? familia : m, nombre: `RD ${p}`, sku }).returning('id');
      P[p] = row.id as string;
      await trx('kepler_ods.kdii').insert({ sucursal: kc, c1: sku, c11: 'PZA' });
      await trx('kepler_ods.kdil').insert({ sucursal: kc, c1: kc, c2: 0, c3: sku, c4: LIBRO[p], c8: 0, c9: 0, c6: trx.fn.now(), c7: trx.fn.now() });
    }
  }, 180_000);

  afterAll(async () => {
    if (trx && !trx.isCompleted()) await trx.rollback();
    if (knex) await knex.destroy();
  });

  const anotar = (q: Quien, r: string, p: Prod, cant: number) =>
    svc(q).submitCount(folio, {
      product_id: P[p], quantity: cant, scan_uuid: randomUUID(), capture_pass: 1, aisle_id: rack[r], capture_kind: 'add', bin_id: bin[r + '1'], unit: 'PZA',
    } as never);
  /** Como lo lee el panel: dentro de su estado. */
  const porRevisar = async () => (await rec('s1').estado(folio)).por_revisar!;
  const error = async (f: Promise<unknown>): Promise<any> => f.then(() => ({ code: 'NO FALLÓ' }), (e: any) => ({ ...(e.getResponse?.() ?? {}), message: e.message }));
  const duenoDe = async (r: string) => (await trx('commercial.inventory_count_rack_state').where({ count_id: folio, aisle_id: rack[r], pass: 1 }).first('status', 'holder_id')) as any;
  let deC1 = '';
  let deC2 = '';

  it('0 · folio en captura: cada quien con su anaquel', async () => {
    await migUp(MIG(RD1B), trx);
    await migUp(MIG(RD2), trx);
    const r: any = await svc('cap').openCount({ warehouse_id: wh, type: 'full', freeze_movements: true, recount_threshold_pct: 5, captain_user_id: U.cap, method: 'trece_mas_trece' } as never);
    folio = r.id;
    const f = await trx('commercial.inventory_counts').where({ id: folio }).first('method_params');
    const mp = typeof f.method_params === 'string' ? JSON.parse(f.method_params) : f.method_params;
    await trx('commercial.inventory_counts').where({ id: folio }).update({ method_params: JSON.stringify(parametrosParaAbrir(mp.firmante_user_id, PARAMETROS_DIFERENCIAS)) });
    await svc('cap').setAssignments(folio, 'counter', [U.c1, U.c2]);
    await svc('cap').setAssignments(folio, 'supervisor', [U.s1]);
    deC1 = await tomar('c1');
    deC2 = await tomar('c2');
    expect(deC1).not.toBe(deC2);
  });

  it('1 · [8E.7] al capitán no se le agrega a contar, ni quien cuenta puede ser el capitán', async () => {
    const e = await error(svc('cap').setAssignments(folio, 'counter', [U.c1, U.c2, U.cap]));
    expect(e).toMatchObject({ code: 'CAPITAN_NO_CUENTA', message: expect.stringContaining('RD CAP es el capitán') });
    expect(await error(svc('cap').setCaptain(folio, U.c1))).toMatchObject({ code: 'CAPITAN_NO_CUENTA', message: expect.stringContaining('RD C1 está contando') });
    // Nada cambió, y lo permitido sigue: otro capitán, y entonces el anterior sí puede contar.
    expect((await trx('commercial.inventory_count_assignments').where({ count_id: folio, assignment_role: 'counter' }).pluck('user_id')).sort()).toEqual([U.c1, U.c2].sort());
    await svc('cap').setCaptain(folio, U.r1);
    await svc('cap').setAssignments(folio, 'counter', [U.c1, U.c2, U.cap]);
    // Quien ya estaba en la lista no frena a los demás, y se puede quitar.
    await trx('commercial.inventory_counts').where({ id: folio }).update({ captain_user_id: U.cap });
    await svc('cap').setAssignments(folio, 'counter', [U.c1, U.c2, U.cap]);
    await svc('cap').setAssignments(folio, 'counter', [U.c1, U.c2]);
  });

  it('2 · [8E.17] un nivel vacío con productos en el mapa se pregunta; contestado, cierra', async () => {
    await trx('commercial.bin_assignments').insert({ tenant_id: M, warehouse_id: wh, product_id: P.P6, bin_id: bin[deC1 + '2'], presentacion: 1, papel: 'exhibicion_tienda' });
    expect((await trx('commercial.v_product_bin_location').where({ bin_id: bin[deC1 + '2'] })).length).toBe(1); // si el mapa no lo ve, no se probó nada
    for (const [p, q] of REPETIDO) await anotar('c1', deC1, p, q);
    const e = await error(cerrar('c1', deC1, []));
    expect(e).toMatchObject({ code: 'CONFIRMA_EL_CIERRE', avisos: [{ clave: `vacio:${bin[deC1 + '2']}`, tipo: 'nivel_vacio_con_mapa', productos: ['RD P6'] }] });
    // El anaquel sigue siendo suyo y nada quedó declarado.
    expect(await duenoDe(deC1)).toMatchObject({ status: 'taken', holder_id: U.c1 });
    expect(await trx('commercial.inventory_count_level_state').where({ count_id: folio, aisle_id: rack[deC1] })).toHaveLength(0);
    await cerrar('c1', deC1, [e.avisos[0].clave]);
    expect(await duenoDe(deC1)).toMatchObject({ status: 'done' });
    // Al terminar, la cola manda a c1 a ayudar en el otro anaquel. Eso tiene sus propias pruebas: aquí c2 lo cuenta solo.
    await trx('commercial.inventory_count_level_owner').where({ count_id: folio }).del();
  });

  it('3 · [8E.13] el segundo anaquel igual se pregunta con el nombre del primero, sin cantidades', async () => {
    for (const [p, q] of REPETIDO.slice(0, 4)) await anotar('c2', deC2, p, q);
    // Con cuatro iguales todavía no: el control de que no pregunta por todo.
    const antes = await error(trx.transaction(async (sp) => {
      await new InventoryRackQueueService({ run: (f: any) => f(sp) } as never, ctx(U.c2) as never).finish(folio, { aisle_id: rack[deC2], niveles_vacios: [bin[deC2 + '2']], por_subir: 0, confirmados: [] } as never);
      throw new Error('revertir');
    }));
    expect(antes.message).toBe('revertir');
    await anotar('c2', deC2, ...REPETIDO[4]);
    const e = await error(cerrar('c2', deC2, []));
    expect(e).toMatchObject({ code: 'CONFIRMA_EL_CIERRE', avisos: [{ clave: `igual:${rack[deC1]}`, tipo: 'igual_a_otro' }] });
    expect(e.avisos[0].texto).toContain(`igual a lo contado en ${deC1}`);
    expect(await duenoDe(deC2)).toMatchObject({ status: 'taken', holder_id: U.c2 });
  });

  it('4 · [8E.15] con todo tomado, dice la familia que no apareció y el par repetido; con anaqueles libres, no', async () => {
    const v = await porRevisar();
    expect(v).toMatchObject({ listo: true, anaqueles_sin_tomar: 0, iguales: [{ a: 'TA01', b: 'TA02', productos: 5 }], apartados: [] });
    expect(v.marcas).toEqual([{ marca: faltante, esperados: 3, faltan: 3, completa: true }]);
    await trx('commercial.inventory_count_rack_state').where({ count_id: folio, aisle_id: rack[deC2], pass: 1 }).update({ status: 'free', holder_id: null });
    expect(await porRevisar()).toMatchObject({ listo: false, anaqueles_sin_tomar: 1, marcas: [] });
    await trx('commercial.inventory_count_rack_state').where({ count_id: folio, aisle_id: rack[deC2], pass: 1 }).update({ status: 'taken', holder_id: U.c2 });
    await anotar('c2', deC2, 'F1', 2);
    expect((await porRevisar()).marcas).toEqual([]);
  });

  it('5 · un teléfono con la versión anterior cierra como siempre', async () => {
    await cerrar('c2', deC2);
    expect(await duenoDe(deC2)).toMatchObject({ status: 'done' });
  });

  it('6 · [8E.23] apartar pide motivo, se ve con su nombre, se puede regresar, y cerrado el folio ya no', async () => {
    // El CI ya trae la migración: se quita aquí para probar que sin ella el panel no truena.
    await trx.raw('ALTER TABLE commercial.inventory_count_items DROP COLUMN IF EXISTS set_aside_at CASCADE, DROP COLUMN IF EXISTS set_aside_by CASCADE, DROP COLUMN IF EXISTS set_aside_reason CASCADE');
    expect((await porRevisar()).apartados).toEqual([]);
    await migUp(MIG(E823), trx);
    await migUp(MIG(E823), trx); // idempotente
    await expect(rec('s1').apartar(folio, { product_id: P.P1, motivo: ' ' })).rejects.toThrow(/por qué/);
    expect(await rec('s1').apartar(folio, { product_id: P.P1, motivo: 'está en los dos anaqueles' })).toMatchObject([{ product_id: P.P1, producto: 'RD P1', motivo: 'está en los dos anaqueles', por: 'RD S1' }]);
    await expect(rec('s1').apartar(folio, { product_id: randomUUID(), motivo: 'no existe aquí' })).rejects.toThrow(/no está en este folio/);
    expect(await rec('s1').apartar(folio, { product_id: P.P1, quitar: true })).toEqual([]);
    await trx('commercial.inventory_counts').where({ id: folio }).update({ status: 'cancelled' });
    expect(await error(rec('s1').apartar(folio, { product_id: P.P1, motivo: 'ya es tarde' }))).toMatchObject({ code: 'YA_CERRADO' });
  });
});
