/**
 * ⭐ `[ICR.8E.1]`–`[ICR.8E.4]` **Ninguna captura se queda sólo en el teléfono** — contra Postgres real, en una
 * transacción que se revierte (el mismo piso de `sin-nombre-13.it.spec.ts`).
 *
 * De dónde sale lo esperado: el inventario de 8 Esquinas (2026-12-27). 69 capturas rechazadas quedaron sólo en los
 * teléfonos; 20 fueron de dos personas a las que se quitó a medio anaquel; 15, de un nivel que cambió de dueño después
 * de anotarse; y 3,701 de los 3,967 rechazos fueron el teléfono preguntando por la misma captura cada 30 segundos.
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
import { ContarOAsignadoGuard, EntregaLoContado } from '../contar-o-asignado.guard';
import { baseRealDisponible } from '@megadulces/contracts/testing/suite-contra-base-real';

/* eslint-disable @typescript-eslint/no-explicit-any */

const URL = process.env.TP_IT_DB ?? '';
const PROD_SYSTEM_ID = '7688376744939610156';
const M = '00000000-0000-0000-0000-00000000d01c';
const MIG = (f: string) => `../../../../../../database/migrations-newdb/${f}`;
const RD1B = '20261214145104_icr_rd1b_reconteo_de_diferencias.js';
const RD2 = '20261214153923_icr_rd2_el_acta_del_reconteo_de_diferencias.js';
const E81 = '20261228002000_icr_8e1_toda_captura_llega_al_servidor.js';

async function migUp(rel: string, k: Knex): Promise<void> {
  const m = createRequire(__filename)(resolvePath(__dirname, rel)) as { up: (k: Knex) => Promise<void> };
  await m.up(k);
}

const suite = baseRealDisponible('las capturas rechazadas no se ejercen contra base real', '[ICR.8E.1]').medir ? describe : describe.skip;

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

suite('[ICR.8E.1] toda captura llega al servidor (Postgres real, transacción revertida)', () => {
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
    get: () => ({ tenantId: M, username: 'icr-8e1', userId: als.getStore()?.userId ?? uid }),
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
        .insert({ tenant_id: M, username: `icr8e_${q}_${s.toLowerCase()}`, nombre: `RD ${q.toUpperCase()}`, password_hash: 'x', role_name: 'admin' })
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

  type Envio = { p?: Prod; codigo?: string; r: string; n?: string; cant: number; uuid?: string; hora?: string };
  const dtoDe = (e: Envio) => ({
    ...(e.p ? { product_id: P[e.p] } : { barcode: e.codigo }), quantity: e.cant, scan_uuid: e.uuid ?? randomUUID(), capture_pass: 1,
    aisle_id: rack[e.r], capture_kind: 'add', bin_id: bin[e.r + (e.n ?? '1')], unit: 'PZA', ...(e.hora ? { captured_at: e.hora } : {}),
  });
  /** Lo que hace la ruta POST :id/count. */
  const mandar = async (q: Quien, dto: any): Promise<any> => {
    try { return { ok: await svc(q).submitCount(folio, dto).catch((e: unknown) => sinNombre(q).anotarSiDesconocido(folio, dto, e)) }; }
    catch (e: any) { return { status: e.getStatus?.(), ...(typeof e.getResponse?.() === 'object' ? e.getResponse() : { message: e.message }) }; }
  };
  const pendientes = async () => { const l = await sinNombre('s1').pendientes(folio); return l.medido ? l.pendientes : []; };
  const anotado = async (uuid: string) => (await trx('commercial.inventory_count_scan_log').where({ count_id: folio, scan_uuid: uuid }).select('quantity_native', 'applied_by')) as any[];
  const codigoDelError = async (f: Promise<unknown>) => f.then(() => 'NO FALLÓ', (e: any) => e.getResponse?.()?.code ?? e.message);
  let deC1 = '';
  let deC2 = '';

  it('0 · folio en captura: cada quien con su anaquel', async () => {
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
    deC1 = await tomar('c1');
    deC2 = await tomar('c2');
    expect(deC1).not.toBe(deC2);
  });

  it('1 · sin su migración todo sigue como antes; con ella, la rechazada queda guardada con su producto y su motivo', async () => {
    const dto = dtoDe({ p: 'P1', r: deC2, cant: 4 });
    // El CI ya trae la migración puesta: se quita aquí, dentro de la transacción.
    await trx.raw('ALTER TABLE commercial.inventory_count_unidentified_scans DROP COLUMN IF EXISTS reason_code CASCADE, DROP COLUMN IF EXISTS discarded_at CASCADE');
    const antes = await mandar('c1', dto);
    expect(antes.status).toBeGreaterThanOrEqual(400);
    expect(antes.guardada).toBeUndefined();
    expect(await pendientes()).toHaveLength(0);
    await migUp(MIG(E81), trx);
    await migUp(MIG(E81), trx); // idempotente
    const r = await mandar('c1', dto);
    expect(r).toMatchObject({ status: antes.status, code: antes.code, guardada: true });
    const [p] = await pendientes();
    expect(p).toMatchObject({ scan_uuid: dto.scan_uuid, barcode: null, cantidad: 4, motivo_codigo: r.code, producto: { product_id: P.P1 } });
    expect(p.motivo).toBeTruthy();
    // Reenviarla no la duplica.
    await mandar('c1', dto);
    expect(await pendientes()).toHaveLength(1);
    expect(await anotado(dto.scan_uuid)).toHaveLength(0);
  });

  it('2 · «Que entre»: entra una vez, a nombre de quien contó, y el teléfono se entera preguntando', async () => {
    const [p] = await pendientes();
    expect(await sinNombre('c1').consultar(folio, p.scan_uuid)).toMatchObject({ estado: 'pendiente', duplicate: false });
    await sinNombre('s1').ponerNombre(folio, p.id, {} as never);
    expect(await anotado(p.scan_uuid)).toMatchObject([{ applied_by: U.c1 }]);
    expect(Number((await anotado(p.scan_uuid))[0].quantity_native)).toBe(4);
    expect(await pendientes()).toHaveLength(0);
    expect(await sinNombre('c1').consultar(folio, p.scan_uuid)).toMatchObject({ estado: 'entro', duplicate: true, product_id: P.P1 });
    // El teléfono la reenvía sin saberlo: contesta «repetida», no suma otra vez.
    expect((await mandar('c1', dtoDe({ p: 'P1', r: deC2, cant: 4, uuid: p.scan_uuid }))).ok).toMatchObject({ duplicate: true });
    expect(await anotado(p.scan_uuid)).toHaveLength(1);
    // Y nadie pregunta por lo de otra persona.
    expect(await sinNombre('c2').consultar(folio, p.scan_uuid)).toMatchObject({ estado: 'no_esta' });
  });

  it('3 · «Descartar» pide motivo, es definitivo y el reenvío no la mete', async () => {
    const dto = dtoDe({ p: 'P3', r: deC2, cant: 8 });
    await mandar('c1', dto);
    const [p] = await pendientes();
    await expect(sinNombre('s1').descartar(folio, p.id, ' ')).rejects.toThrow(/por qué/);
    await sinNombre('s1').descartar(folio, p.id, 'ya está anotada en otro nivel');
    expect(await pendientes()).toHaveLength(0);
    expect(await codigoDelError(sinNombre('s1').descartar(folio, p.id, 'otra vez'))).toBe('YA_TIENE_NOMBRE');
    expect(await codigoDelError(sinNombre('s1').ponerNombre(folio, p.id, {} as never))).toMatch(/CAPTURA_DESCARTADA|YA_TIENE_NOMBRE/);
    // El teléfono la reenvía desde el anaquel que sí es suyo: tampoco entra.
    expect(await mandar('c1', { ...dto, aisle_id: rack[deC1], bin_id: bin[deC1 + '1'] })).toMatchObject({ status: 409, code: 'CAPTURA_DESCARTADA', message: expect.stringContaining('ya está anotada en otro nivel') });
    expect(await anotado(dto.scan_uuid)).toHaveLength(0);
    expect(await sinNombre('c1').consultar(folio, dto.scan_uuid)).toMatchObject({ estado: 'descartada', motivo: 'ya está anotada en otro nivel' });
    expect(await trx('commercial.inventory_count_unidentified_scans').where({ scan_uuid: dto.scan_uuid }).first()).toMatchObject({ discarded_by: U.s1 });
  });

  it('4 · quien la anotó la deshace antes de que la resuelvan: ya no se le ofrece al supervisor', async () => {
    const dto = dtoDe({ p: 'P4', r: deC2, cant: 9 });
    await mandar('c1', dto);
    const [p] = await pendientes();
    const deshacer = { scan_uuid: randomUUID(), undo_of: dto.scan_uuid, quantity: 0 };
    expect((await mandar('c2', deshacer)).status).toBe(404); // de otra persona: no
    expect(await pendientes()).toHaveLength(1);
    expect((await mandar('c1', deshacer)).ok).toMatchObject({ undone: true });
    expect((await mandar('c1', deshacer)).ok).toMatchObject({ undone: true }); // el reenvío contesta igual
    expect(await pendientes()).toHaveLength(0);
    expect(await codigoDelError(sinNombre('s1').ponerNombre(folio, p.id, {} as never))).toMatch(/CAPTURA_DESCARTADA|YA_TIENE_NOMBRE/);
    expect(await anotado(dto.scan_uuid)).toHaveLength(0);
  });

  it('5 · [ICR.8E.4] el nivel cambió de dueño: entra lo anotado ANTES y queda pendiente lo de después', async () => {
    const hace = (min: number) => new Date(Date.now() - min * 60_000).toISOString();
    await trx('commercial.inventory_count_level_owner').insert({
      tenant_id: M, count_id: folio, aisle_id: rack[deC1], bin_id: bin[deC1 + '2'], pass: 1, owner_user_id: U.c2, since: hace(10),
    });
    const antes = dtoDe({ p: 'P3', r: deC1, n: '2', cant: 5, hora: hace(20) });
    const despues = dtoDe({ p: 'P5', r: deC1, n: '2', cant: 3, hora: hace(5) });
    const sinHora = dtoDe({ p: 'P6', r: deC1, n: '2', cant: 2 });
    expect((await mandar('c1', antes)).ok).toBeTruthy();
    expect(await mandar('c1', despues)).toMatchObject({ code: 'NIVEL_DE_OTRO', guardada: true });
    expect(await mandar('c1', sinHora)).toMatchObject({ code: 'NIVEL_DE_OTRO', guardada: true });
    expect(await anotado(antes.scan_uuid)).toHaveLength(1);
    const ps = await pendientes();
    expect(ps.map((p) => p.cantidad).sort()).toEqual([2, 3]);
    for (const p of ps) await sinNombre('s1').ponerNombre(folio, p.id, {} as never);
    expect(await anotado(despues.scan_uuid)).toMatchObject([{ applied_by: U.c1 }]);
    expect(await pendientes()).toHaveLength(0);
  });

  it('6 · a quien se quitó del equipo se le recibe lo que traía; a quien nunca contó aquí, no', async () => {
    await svc('cap').setAssignments(folio, 'counter', [U.c1]);
    class Ruta { entrega() { return 0; } otra() { return 0; } }
    (EntregaLoContado() as any)(Ruta.prototype, 'entrega', Object.getOwnPropertyDescriptor(Ruta.prototype, 'entrega'));
    const guarda = new ContarOAsignadoGuard(trx as never, { getPermissionsForUser: async () => ({}), getRolesForUser: async () => ['contador_x'] } as never);
    const pasa = async (q: Quien, m: 'entrega' | 'otra') => {
      const req: any = { params: { id: folio }, user: { sub: U[q], id: U[q], tenant_id: M, role_name: 'contador_x', permissions: {} } };
      try { return { pasa: await guarda.canActivate({ getType: () => 'http', switchToHttp: () => ({ getRequest: () => req }), getHandler: () => Ruta.prototype[m], getClass: () => Ruta } as never), solo: req.solo_entrega ?? false }; }
      catch (e: any) { return { pasa: false, status: e.getStatus?.() ?? e.message }; }
    };
    expect(await pasa('c2', 'entrega')).toEqual({ pasa: true, solo: true });
    expect(await pasa('c2', 'otra')).toEqual({ pasa: false, status: 403 });
    expect(await pasa('r1', 'entrega')).toEqual({ pasa: false, status: 403 });
    expect(await pasa('c1', 'entrega')).toEqual({ pasa: true, solo: false });

    const dto = dtoDe({ p: 'P4', r: deC2, cant: 9 });
    const err = await sinNombre('c2').recibirDeQuienYaNoEsta(folio, dto as never).then(() => null, (e: any) => e.getResponse());
    expect(err).toMatchObject({ statusCode: 403, guardada: true });
    expect(await anotado(dto.scan_uuid)).toHaveLength(0);
    const [p] = await pendientes();
    await sinNombre('s1').ponerNombre(folio, p.id, {} as never);
    expect(await anotado(dto.scan_uuid)).toMatchObject([{ applied_by: U.c2 }]);
    expect(await sinNombre('c2').recibirDeQuienYaNoEsta(folio, dto as never)).toMatchObject({ estado: 'entro' });
  });

  it('7 · un código desconocido sigue como siempre, y un producto que se elige después no borra el código', async () => {
    const dto = dtoDe({ codigo: '7509999000011', r: deC1, cant: 7 });
    expect(await mandar('c1', dto)).toMatchObject({ status: 404, code: 'CODIGO_DESCONOCIDO' });
    const [p] = await pendientes();
    expect(p).toMatchObject({ barcode: '7509999000011', motivo_codigo: null, producto: null });
    expect(await codigoDelError(sinNombre('s1').ponerNombre(folio, p.id, {} as never))).toMatch(/Elige el producto/);
    await sinNombre('s1').ponerNombre(folio, p.id, { product_id: P.P2 });
    expect(await anotado(dto.scan_uuid)).toHaveLength(1);
  });
});
