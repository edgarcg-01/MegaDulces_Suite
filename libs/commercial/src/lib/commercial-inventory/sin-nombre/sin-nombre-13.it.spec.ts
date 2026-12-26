/**
 * ⭐ `[ICR.FL.R7]` `[ICR.R6a]` **Un código que nadie reconoce se nombra durante el conteo, y un rechazo deja su porqué** —
 * contra Postgres real, en una transacción que se revierte (el piso de `diferencias-cierre.it.spec.ts`).
 *
 * De dónde sale lo esperado: en La Piedad (8-dic) hubo 52 códigos no reconocidos y 0 resueltos, y 523 capturas
 * rechazadas sin motivo guardado (anexo de la auditoría visual, filas R6 y R7).
 *
 *  1. El código desconocido queda pendiente y el estado del supervisor lo cuenta.
 *  2. El supervisor lo nombra con el anaquel abierto: entra al folio a nombre de quien contó y deja de contarse.
 *  3. Con el anaquel ya cerrado también se puede nombrar.
 *  4. Un rechazo se guarda con su código, con el rol de la app; y la app no puede editarlo ni borrarlo.
 *
 * ⛔ Sólo corre con `TP_IT_DB` apuntando a una base LOCAL que no sea prod.
 */
import { createRequire } from 'node:module';
import { resolve as resolvePath } from 'node:path';
import { randomUUID } from 'node:crypto';
import { AsyncLocalStorage } from 'node:async_hooks';
import knexFactory, { type Knex } from 'knex';
import { InventoryCountService } from '../inventory-count.service';
import { InventoryRackQueueService } from '../inventory-rack-queue.service';
import { asegurarVistasDelCorte } from '../libro-del-corte.arnes-it';
import { Recuento13Service } from '../trece-mas-trece/recuento13.service';
import { parametrosParaAbrir } from '../trece-mas-trece/metodo';
import { PARAMETROS_DIFERENCIAS } from '../trece-mas-trece/reglas';
import { InventorySinNombreService } from './sin-nombre.service';
import { RechazosDeCapturaInterceptor } from '../rechazos/rechazos-de-captura.interceptor';
import { baseRealDisponible } from '@megadulces/contracts/testing/suite-contra-base-real';

/* eslint-disable @typescript-eslint/no-explicit-any */

const URL = process.env.TP_IT_DB ?? '';
const PROD_SYSTEM_ID = '7688376744939610156';
const M = '00000000-0000-0000-0000-00000000d01c';
const MIG = (f: string) => `../../../../../../database/migrations-newdb/${f}`;
const RD1B = '20261214145104_icr_rd1b_reconteo_de_diferencias.js';
const RD2 = '20261214153923_icr_rd2_el_acta_del_reconteo_de_diferencias.js';
const R6A = '20261224102603_icr_r6a_por_que_se_rechaza_una_captura.js';

async function migUp(rel: string, k: Knex): Promise<void> {
  const m = createRequire(__filename)(resolvePath(__dirname, rel)) as { up: (k: Knex) => Promise<void> };
  await m.up(k);
}

const suite = baseRealDisponible('los códigos sin nombre del 13+13 no se ejercen contra base real', '[ICR.FL.R7]').medir ? describe : describe.skip;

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

suite('[ICR.FL.R7] [ICR.R6a] códigos sin nombre y capturas rechazadas en un 13+13 (Postgres real, transacción revertida)', () => {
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
  /** El contexto de verdad se cambia con `run` (nombrar un código entra a nombre de quien contó): aquí igual. */
  const als = new AsyncLocalStorage<{ userId: string }>();
  const ctx = (uid: string) => ({
    requireTenantId: () => M,
    get: () => ({ tenantId: M, username: 'icr-r7', userId: als.getStore()?.userId ?? uid }),
    run: <T>(c: { userId: string }, fn: () => T): T => als.run(c, fn),
  });
  const sinNombre = (q: Quien) => new InventorySinNombreService(tk as never, ctx(U[q]) as never, svc(q));
  const svc = (q: Quien) => new InventoryCountService(tk as never, ctx(U[q]) as never, { emitFolioEvent: () => undefined } as never);
  const cola = (q: Quien) => new InventoryRackQueueService(tk as never, ctx(U[q]) as never);
  const rec = (q: Quien) => new Recuento13Service(tk as never, ctx(U[q]) as never, svc(q));
  const existe = async (obj: string) => !!(await trx.raw(`SELECT to_regclass(?) AS r`, [obj])).rows[0].r;
  const tieneColumna = async (t: string, c: string) =>
    (await trx.raw(`SELECT 1 FROM information_schema.columns WHERE table_schema = 'commercial' AND table_name = ? AND column_name = ?`, [t, c])).rows.length > 0;

  const tomar = async (q: Quien) => codigoDe[((await cola(q).takeNext(folio)) as any).rack.aisle_id];
  const cerrar = (q: Quien, r: string) => cola(q).finish(folio, { aisle_id: rack[r], niveles_vacios: [bin[r + '2']], por_subir: 0 } as never);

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

  /** Lo que hace la ruta POST :id/count con un código desconocido: rechaza y lo deja pendiente. */
  const escanearDesconocido = async (q: Quien, r: string, codigo: string, cantidad: number): Promise<unknown> => {
    const dto = { barcode: codigo, quantity: cantidad, scan_uuid: randomUUID(), capture_pass: 1, aisle_id: rack[r], capture_kind: 'add', bin_id: bin[r + '1'], unit: 'PZA' } as never;
    try {
      await svc(q).submitCount(folio, dto).catch((e: unknown) => sinNombre(q).anotarSiDesconocido(folio, dto, e));
    } catch (e) {
      return e;
    }
    throw new Error('El código desconocido debía rechazarse.');
  };
  const estado = async () => (await rec('s1').estado(folio)) as unknown as { sin_nombre: number | null };
  const pendientes = async () => {
    const l = await sinNombre('s1').pendientes(folio);
    return l.medido ? l.pendientes : [];
  };
  const loAnotado = async (p: Prod) =>
    (await trx('commercial.inventory_count_scan_log as l').join('commercial.inventory_count_items as i', 'i.id', 'l.item_id')
      .where({ 'l.count_id': folio, 'i.product_id': P[p] }).select('l.quantity', 'l.applied_by')) as { quantity: string; applied_by: string }[];
  let rechazado: unknown;
  let mio = '';

  it('1 · un código desconocido queda pendiente y el estado del supervisor lo cuenta', async () => {
    await migUp(MIG(RD1B), trx);
    await migUp(MIG(RD2), trx);
    await migUp(MIG('20261202085730_icr_z1_17_productos_sin_nombre.js'), trx);
    const r: any = await svc('cap').openCount({ warehouse_id: wh, type: 'full', freeze_movements: true, recount_threshold_pct: 5, captain_user_id: U.cap, method: 'trece_mas_trece' } as never);
    folio = r.id;
    const f = await trx('commercial.inventory_counts').where({ id: folio }).first('method_params');
    const mp = typeof f.method_params === 'string' ? JSON.parse(f.method_params) : f.method_params;
    await trx('commercial.inventory_counts').where({ id: folio }).update({ method_params: JSON.stringify(parametrosParaAbrir(mp.firmante_user_id, PARAMETROS_DIFERENCIAS)) });
    await svc('cap').setAssignments(folio, 'counter', [U.c1, U.c2]);
    await svc('cap').setAssignments(folio, 'supervisor', [U.s1]);
    mio = await tomar('c1');
    expect((await estado()).sin_nombre).toBe(0);
    rechazado = await escanearDesconocido('c1', mio, '7509999000011', 7);
    expect((await estado()).sin_nombre).toBe(1);
  });

  it('2 · el supervisor lo nombra con el anaquel abierto: entra a nombre de quien contó', async () => {
    const [p] = await pendientes();
    await sinNombre('s1').ponerNombre(folio, p.id, { product_id: P.P2 });
    expect(await loAnotado('P2')).toMatchObject([{ applied_by: U.c1 }]);
    expect(Number((await loAnotado('P2'))[0].quantity)).toBe(7);
    expect((await estado()).sin_nombre).toBe(0);
  });

  it('3 · también con el anaquel ya cerrado', async () => {
    await escanearDesconocido('c1', mio, '7509999000028', 5);
    await cerrar('c1', mio);
    const [p] = await pendientes();
    await sinNombre('s1').ponerNombre(folio, p.id, { product_id: P.P3 });
    expect(await loAnotado('P3')).toMatchObject([{ applied_by: U.c1 }]);
    expect(await estado()).toMatchObject({ sin_nombre: 0, inconsistencias: [], motor: { al_dia: true } });
  });

  it('4 · [ICR.R6a] el rechazo se guarda con su código, y la app no lo edita ni lo borra', async () => {
    const comoApp = {
      run: <T>(fn: (t: Knex.Transaction) => Promise<T>) =>
        trx.transaction(async (sp) => {
          await sp.raw(`SELECT set_config('app.tenant_id', ?, true)`, [M]);
          await sp.raw('SET LOCAL ROLE app_runtime');
          const r = await fn(sp);
          await sp.raw('RESET ROLE');
          return r;
        }),
    };
    const inter = new RechazosDeCapturaInterceptor(comoApp as never, ctx(U.c1) as never);
    // Sin la tabla (migración sin aplicar) no truena. Se quita aquí, dentro de la transacción: el CI ya la trae puesta.
    await trx.raw('DROP TABLE IF EXISTS commercial.inventory_capture_rejections');
    await inter.guardar(folio, {}, rechazado);
    await migUp(MIG(R6A), trx);
    await migUp(MIG(R6A), trx); // idempotente
    await inter.guardar(folio, { aisle_id: rack[mio], scan_uuid: 'no-es-uuid' }, rechazado);
    await inter.guardar(folio, {}, new Error('se cayó la base')); // un 5xx no es un rechazo
    const filas = await trx('commercial.inventory_capture_rejections').where({ count_id: folio });
    expect(filas).toHaveLength(1);
    expect(filas[0]).toMatchObject({ user_id: U.c1, status_code: 404, code: 'CODIGO_DESCONOCIDO', aisle_id: rack[mio], scan_uuid: null });
    for (const sql of ['UPDATE commercial.inventory_capture_rejections SET code = NULL', 'DELETE FROM commercial.inventory_capture_rejections'])
      await expect(comoApp.run((t) => t.raw(sql) as never)).rejects.toThrow(/permission denied|permiso denegado/);
  });
});
