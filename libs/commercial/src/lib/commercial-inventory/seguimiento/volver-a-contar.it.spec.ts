/**
 * `[ICR.SEG.28]` **Volver a contar un producto, y que el recuento vaya a la bodega**, contra una base real: servicio real, rol
 * de la app (`app_runtime`) y tenant en la transacción, con el cierre real de un inventario.
 *
 * Los dos casos medidos en Padre Hidalgo (INV-2026-00034, 2026-12-29): el mapa sólo trae la tienda y el recuento cerraba sin
 * ir a la bodega, donde el inventario sí había encontrado mercancía; y no había cómo pedir otra vez un conteo que no se
 * sostiene. El testigo es la base leída por SQL.
 * ⛔ Sólo base LOCAL (`TP_IT_DB`).
 */
import { createRequire } from 'node:module';
import { resolve as resolvePath } from 'node:path';
import type { Knex } from 'knex';
import { BusinessDefinitionsService, TenantKnexService, todayMx } from '@megadulces/platform-core';
import { baseRealDisponible } from '@megadulces/contracts/testing/suite-contra-base-real';
import { leerPrevencionDelAjuste } from '../ajuste-kepler/prevencion-del-ajuste';
import { InventoryCountService } from '../inventory-count.service';
import { crearBaseDesechable, type BaseDesechable } from '../trece-mas-trece/base-desechable.arnes-it';
import { leerEtapaDelCierre } from '../trece-mas-trece/etapa-del-cierre';
import { generarAlmacen } from '../trece-mas-trece/piso';
import { Recuento13Service } from '../trece-mas-trece/recuento13.service';
import { correrEscenario, TENANT, type Escenario } from '../trece-mas-trece/simulador-de-piso.arnes-it';
import { DEFINICION_CLASES_ABC, DEFINICION_DIFERENCIA_MINIMA, DEFINICION_PLAZO_DIAS, DEFINICIONES_SEGUIMIENTO, SQL_LISTAS_SEGUIMIENTO } from './seguimiento';
import { SeguimientoService, type MyFollowUpRoute } from './seguimiento.service';

const URL = process.env.TP_IT_DB ?? '';
const suite = baseRealDisponible('volver a contar no se ejerce', '[ICR.SEG.28]').medir ? describe : describe.skip;
const mig = (f: string) =>
  createRequire(__filename)(resolvePath(__dirname, '../../../../../../database/migrations-newdb/' + f)) as { up: (k: Knex) => Promise<void>; down: (k: Knex) => Promise<void> };
const SEG28 = mig('20261229161312_icr_seg_28_volver_a_contar.js');
const R = 'commercial.inventory_count_recounts';
const MOTIVO = 'Se contó otro producto';
const ESCENARIO: Escenario = {
  id: 'SEG28', semilla: 'seg28-volver-a-contar',
  almacen: generarAlmacen('almacen-seg28', { anaqueles: 4, niveles: 3, productos: 40, vacios: 0, enDos: 8, keplerDifiere: 5, fantasmas: 3, minimo: 10 }),
  contadores: 2, recontadores: 0, conducta: { errorPorContador: { c1: 1 } },
};

suite('[ICR.SEG.28] volver a contar (base desechable, rol de la app)', { timeout: 60_000 }, () => {
  let base: BaseDesechable;
  let u: Record<string, string>;
  let folio: string;
  let w: { id: string; kc: string };
  const ctxDe = (userId: string) => ({ requireTenantId: () => TENANT, get: () => ({ tenantId: TENANT, userId, username: 'seg28' }) });
  const comoApp = <T>(fn: (trx: Knex.Transaction) => Promise<T>) =>
    base.knex.transaction(async (trx) => {
      await trx.raw(`SELECT set_config('app.tenant_id', ?, true)`, [TENANT]);
      await trx.raw('SET LOCAL ROLE app_runtime');
      return fn(trx);
    });
  const seg = (userId: string) => new SeguimientoService({ run: comoApp } as never, ctxDe(userId) as never);
  const pedir = (id: string, reason: string | undefined = MOTIVO) => seg(u['cap']).volverAContar(folio, id, { reason });
  const codigo = async (p: Promise<unknown>) => {
    try {
      await p;
      return 'NO RECHAZÓ';
    } catch (e) {
      const r = (e as { getResponse?: () => unknown }).getResponse?.() as { code?: string; statusCode?: number } | undefined;
      return r?.code ?? r?.statusCode ?? (e as Error).message;
    }
  };
  const lugares = (r: MyFollowUpRoute, id: string) => r.steps.flatMap((s) => s.stops).filter((p) => p.task_ids.includes(id)).map((p) => p.bin_code);
  const fila = async (id: string) => (await base.knex(R).where({ id }).first()) as Record<string, unknown>;
  const estado = async () => JSON.stringify([await base.knex(R).where({ count_id: folio }).orderBy('id'), await base.knex('commercial.inventory_count_followups').where({ count_id: folio })]);
  const resumen = async () => (await seg(u['cap']).lista(folio)).list;
  /** Cuenta un producto en todos sus lugares, como lo hace el teléfono. */
  const contarTodo = async (quien: string, id: string, cantidad: number) => {
    for (const bin_code of lugares(await seg(quien).miRecorrido(), id)) await seg(quien).contarParada(id, { bin_code, quantity: cantidad });
  };
  let hechas: string[] = [];

  beforeAll(async () => {
    base = await crearBaseDesechable(URL, 'seg28');
    await base.knex.raw(`CREATE TABLE analytics.v_abc_class (tenant_id uuid, warehouse_id uuid, product_id uuid, abc_class text)`);
    await base.knex.raw(`GRANT SELECT ON analytics.v_abc_class TO app_runtime`);
    await mig('20261209172648_icr_seg_2_vista_del_seguimiento.js').up(base.knex);
    await mig('20261210092547_icr_seg_2_2_la_vista_lee_la_siembra.js').up(base.knex);
    await mig('20261218141147_icr_seg_14_paradas_del_recorrido.js').up(base.knex);
    const x = await correrEscenario(base.knex, ESCENARIO);
    u = x.contexto.usuario;
    folio = x.contexto.folio;
    await base.knex('commercial.inventory_counts').where({ id: folio }).update({ captain_user_id: u['cap'] });
    const de = (id: string) => {
      const tk = new TenantKnexService(base.knex as never, ctxDe(id) as never);
      return new Recuento13Service(tk as never, ctxDe(id) as never, new InventoryCountService(tk as never, ctxDe(id) as never, { emitFolioEvent: () => undefined } as never));
    };
    await de(u['edgar']).firmarActa(folio, true, 'Se cierra sin los recuentos pendientes.');
    await base.knex.raw(
      `INSERT INTO analytics.v_abc_class (tenant_id, warehouse_id, product_id, abc_class)
       SELECT i.tenant_id, c.warehouse_id, i.product_id, 'A' FROM commercial.inventory_count_items i JOIN commercial.inventory_counts c ON c.id = i.count_id WHERE i.count_id = ?`, [folio]);
    // Una venta de la tienda después del corte: sin ella el cierre «tal cual» se niega, y con razón.
    await base.knex('commercial.inventory_counts').where({ id: folio }).update({ cut_at: base.knex.raw(`now() - interval '1 hour'`) });
    const v = (await base.knex.raw(
      `SELECT w.id, w.kepler_code AS kc,
              (SELECT p.sku FROM commercial.inventory_count_items i JOIN catalog.products p ON p.id = i.product_id
                WHERE i.count_id = c.id AND i.expected_qty > 0 ORDER BY (i.count_1 IS NULL) DESC, p.sku DESC LIMIT 1) AS sku
         FROM commercial.inventory_counts c JOIN commercial.warehouses w ON w.id = c.warehouse_id WHERE c.id = ?`, [folio])).rows[0] as { id: string; kc: string; sku: string };
    w = v;
    await base.knex('kepler_ods.kdij').insert({
      sucursal: v.kc, c1: v.kc, c2: 0, c3: v.sku, c4: 'U', c5: 'D', c6: 10, c7: 1, c8: 'SEGV28', c9: 1,
      c10: base.knex.raw(`(now() + interval '1 day')::date`), c11: 1, c12: 'PZA', c13: 1,
    });
    const defs = new BusinessDefinitionsService(new TenantKnexService(base.knex as never, ctxDe(u['edgar']) as never) as never, ctxDe(u['edgar']) as never);
    const valores: Record<string, unknown> = { [DEFINICION_DIFERENCIA_MINIMA]: 1, [DEFINICION_CLASES_ABC]: ['A'], [DEFINICION_PLAZO_DIAS]: 7 };
    for (const key of DEFINICIONES_SEGUIMIENTO) {
      const def = (await base.knex('platform.business_definitions').where({ key }).first('id')) as { id: string };
      await defs.actualizar(def.id, { assigned_to: u['edgar'] });
      await defs.contestar(def.id, { value: valores[key], valid_from: todayMx(), note: 'Prueba de volver a contar.' });
    }
    expect((await de(u['edgar']).cerrarConAjuste(folio, true, { modo: 'tal_cual' })).seguimiento).toMatchObject({ estado: 'sembrada' });
    // Edgar cuenta primero; el capitán pide que se vuelva a contar y lo cuenta él.
    await base.knex('identity.users').whereIn('id', [u['edgar'], u['cap']]).update({ warehouse_id: w.id });
    const ids = (await seg(u['edgar']).misTareas()).map((t) => t.task_id);
    expect(ids.length).toBeGreaterThan(5);
    hechas = ids.slice(0, 4);
  }, 300_000);
  afterAll(async () => { await base?.destruir(); }, 60_000);

  it('⛔ EL CASO DE PADRE HIDALGO: el mapa sólo trae la tienda y el inventario lo encontró también en la bodega; manda a los dos y no cierra sin la bodega', async () => {
    const t = (await seg(u['edgar']).misTareas()).find((x) => x.counted_bins.length === 1 && !hechas.includes(x.task_id));
    if (!t) throw new Error('el escenario no trae un producto contado en un solo lugar: la prueba no mediría nada');
    const { product_id } = (await fila(t.task_id)) as { product_id: string };
    const enBodega = t.counted_bins[0];
    const [enTienda] = (await base.knex('commercial.warehouse_bins').where({ warehouse_id: w.id }).whereNot({ code: enBodega }).orderBy('code').limit(1).select('id', 'code')) as { id: string; code: string }[];
    await base.knex('commercial.bin_assignments').where({ warehouse_id: w.id, product_id }).delete();
    await base.knex('commercial.bin_assignments').insert({ tenant_id: TENANT, warehouse_id: w.id, product_id, bin_id: enTienda.id, presentacion: 1, papel: 'surtido_fijo' });
    expect(lugares(await seg(u['edgar']).miRecorrido(), t.task_id).sort()).toEqual([enTienda.code, enBodega].sort());
    expect((await seg(u['edgar']).contarParada(t.task_id, { bin_code: enTienda.code, quantity: 2 })).task.status).toBe('tomada');
    expect((await seg(u['edgar']).contarParada(t.task_id, { bin_code: enBodega, quantity: 5 })).task.status).toBe('hecha');
    expect(Number((await fila(t.task_id))['quantity'])).toBe(7);
  });

  it('⛔ sin la migración, la base rechaza cancelar lo ya contado', async () => {
    await contarTodo(u['edgar'], hechas[0], 3);
    expect((await fila(hechas[0]))['status']).toBe('hecha');
    const antes = await estado();
    expect(await codigo(pedir(hechas[0]))).toMatch(/ck_inv_recounts_list|FUERA_DEL_MAPA/);
    expect(await estado()).toBe(antes);
  });

  it('la migración se puede correr dos veces y se deshace sola', async () => {
    const mapa = async () => Number((await base.knex('analytics.state_machine_transitions').where({ tenant_id: TENANT, machine: 'inventory_count_recount', from_status: 'hecha', to_status: 'cancelada' }).count({ n: '*' }))[0].n);
    const corre = (que: 'up' | 'down') => base.knex.transaction((trx) => SEG28[que](trx as never));
    await corre('up');
    await corre('up');
    expect(await mapa()).toBe(1);
    await corre('down');
    expect(await mapa()).toBe(0);
    await corre('up');
    expect(await mapa()).toBe(1);
  });

  it('rechaza sin escribir nada: sin motivo, sin contar, ya rectificado, lista terminada y sin nadie que lo pueda contar', async () => {
    const antes = await estado();
    for (const r of [undefined, '', '  a ', 'x'.repeat(201)]) expect(await codigo(seg(u['cap']).volverAContar(folio, hechas[0], { reason: r }))).toBe(400);
    expect(await codigo(pedir(hechas[3]))).toBe('SIN_RECUENTO');
    const s = seg(u['cap']) as unknown as { recuentoDelSeguimiento: (...a: unknown[]) => Promise<object>; volverAContar: SeguimientoService['volverAContar'] };
    const leer = s.recuentoDelSeguimiento.bind(s);
    s.recuentoDelSeguimiento = async (...a) => ({ ...(await leer(...a)), rectified_at: new Date() });
    expect(await codigo(s.volverAContar(folio, hechas[0], { reason: MOTIVO }))).toBe('YA_RECTIFICADA');
    const activos = (await base.knex('identity.users').where({ warehouse_id: w.id, activo: true }).whereNot({ id: u['edgar'] }).pluck('id')) as string[];
    await base.knex('identity.users').whereIn('id', activos).update({ activo: false });
    expect(await codigo(pedir(hechas[0]))).toBe('NADIE_LO_PUEDE_CONTAR');
    await base.knex('identity.users').whereIn('id', activos).update({ activo: true });
    expect(await estado()).toBe(antes);
    const l = () => base.knex('commercial.inventory_count_followups').where({ count_id: folio });
    await l().update({ status: 'terminada', close_reason: 'se_conto_todo', closed_at: base.knex.fn.now() });
    expect(await codigo(pedir(hechas[0]))).toBe('LISTA_TERMINADA');
    await l().update({ status: 'abierta', close_reason: null, closed_at: null });
  });

  it('⭐ lo contado se conserva con su motivo, nace otra tarea para OTRA persona y nada se cuenta doble', async () => {
    const vieja = await fila(hechas[0]);
    const antes = { lista: await resumen(), filas: (await seg(u['cap']).lista(folio)).rows.length, etapa: await base.knex.transaction((t) => leerEtapaDelCierre(t, folio)) };
    const r = await pedir(hechas[0], `  ${MOTIVO}  `);
    expect(r).toMatchObject({ status: 'pendiente', replaced_task_id: hechas[0], repeated: false });
    expect(r.task_id).not.toBe(hechas[0]);
    expect(await fila(hechas[0])).toMatchObject({
      list: 'seguimiento_sustituida', status: 'cancelada', cancel_reason: MOTIVO, updated_by: u['cap'],
      quantity: vieja['quantity'], book_qty: vieja['book_qty'], recounted_by: u['edgar'], recounted_at: vieja['recounted_at'],
    });
    expect(await base.knex(R).where({ parent_id: hechas[0], list: 'seguimiento_parada' }).count({ n: '*' }).then((x) => Number(x[0].n))).toBeGreaterThan(0);
    const nueva = await fila(r.task_id);
    expect(nueva).toMatchObject({ list: vieja['list'], status: 'pendiente', item_id: vieja['item_id'], product_id: vieja['product_id'], quantity: null, taken_by: null });
    expect(nueva['excluded_user_ids']).toEqual(expect.arrayContaining([...((vieja['excluded_user_ids'] as string[] | null) ?? []), u['edgar']]));
    // Quien lo contó ya no lo ve; otra persona sí.
    expect((await seg(u['edgar']).misTareas()).map((t) => t.task_id)).not.toContain(r.task_id);
    expect((await seg(u['cap']).misTareas()).map((t) => t.task_id)).toContain(r.task_id);
    // Ninguna lectura cuenta el producto dos veces.
    const ahora = { lista: await resumen(), filas: (await seg(u['cap']).lista(folio)).rows, etapa: await base.knex.transaction((t) => leerEtapaDelCierre(t, folio)) };
    expect(ahora.filas.length).toBe(antes.filas);
    expect(ahora.filas.filter((f) => f.item_id === vieja['item_id']).map((f) => [f.task_id, f.status])).toEqual([[r.task_id, 'pendiente']]);
    expect(ahora.lista.tasks).toEqual({ ...antes.lista.tasks, done: antes.lista.tasks.done - 1, pending: antes.lista.tasks.pending + 1 });
    expect([ahora.etapa?.total, ahora.etapa?.contados]).toEqual([antes.etapa?.total, (antes.etapa?.contados ?? 0) - 1]);
    // La compuerta y el informe del folio apartan TODO lo del seguimiento, también la sustituida.
    const { rows } = await base.knex.raw(`SELECT count(*)::int AS n FROM ${R} WHERE id = ? AND list NOT IN (${SQL_LISTAS_SEGUIMIENTO})`, [hechas[0]]);
    expect(rows[0].n).toBe(0);
    // La historia dice qué se había contado, quién lo contó, quién pidió repetirlo y por qué; esta línea, sin identificadores.
    const lineas = (await seg(u['cap']).ficha(folio, String(vieja['item_id']))).history;
    expect(lineas.at(-2)).toContain(`contó ${Number(vieja['quantity'])} `);
    const historia = lineas.at(-1);
    expect(historia).toMatch(new RegExp(`\\d{4}-\\d{2}-\\d{2} .+ pidió volver a contarlo: ${MOTIVO}\\. Lo había contado .+$`));
    expect(historia).not.toMatch(/[0-9a-f]{8}-[0-9a-f]{4}-/);
  });

  it('repetirlo devuelve la misma tarea y no cambia nada', async () => {
    const antes = await estado();
    expect(await pedir(hechas[0], 'Otro motivo')).toMatchObject({ repeated: true, replaced_task_id: hechas[0], status: 'pendiente' });
    expect(await estado()).toBe(antes);
  });

  it('⛔ dos peticiones a la vez: nace UNA sola tarea', async () => {
    await contarTodo(u['edgar'], hechas[1], 4);
    const { item_id } = await fila(hechas[1]);
    const [a, b] = await Promise.all([pedir(hechas[1]), pedir(hechas[1])]);
    expect(a.task_id).toBe(b.task_id);
    expect([a.repeated, b.repeated].sort()).toEqual([false, true]);
    expect((await base.knex(R).where({ count_id: folio, item_id }).whereIn('list', ['seguimiento_buscar', 'seguimiento_recontar'])).length).toBe(1);
  });

  it('⭐ otra persona lo cuenta en todos sus lugares y ese conteo es el que manda, también para Kepler', async () => {
    const { item_id } = await fila(hechas[0]);
    const { task_id } = await pedir(hechas[0]);
    expect(await codigo(seg(u['edgar']).contarParada(task_id, { bin_code: null, quantity: 1 }))).not.toBe('NO RECHAZÓ');
    const donde = lugares(await seg(u['cap']).miRecorrido(), task_id);
    expect(donde.length).toBeGreaterThan(0);
    await contarTodo(u['cap'], task_id, 11);
    const f = (await seg(u['cap']).lista(folio)).rows.find((r) => r.item_id === item_id);
    expect([f?.status, f?.recount?.quantity, f?.recount?.counted_by.user_id]).toEqual(['hecha', 11 * donde.length, u['cap']]);
    const p = await base.knex.transaction((t) => leerPrevencionDelAjuste(t, { id: folio, kepler_code: w.kc, fecha_corte: todayMx() }));
    expect([...p.productos.values()].filter((x) => x.sku === String(f?.sku).trim()).map((x) => [x.recount_id, x.recuento])).toEqual([[task_id, 11 * donde.length]]);
    // Y se puede volver a pedir: queda la última.
    expect(await codigo(pedir(task_id))).toBe('NADIE_LO_PUEDE_CONTAR');
  });
});
