/**
 * ⭐⭐ `[ICR.SEG.23]` **El siguiente producto llega sin hacer fila**, contra una base real.
 *
 * El 2026-12-28, en 8 Esquinas, la lista tardaba 5.5 s y guardar 9.6 s. La vista de Prevención recalculaba la clase ABC
 * de todas las sucursales cuatro veces por conteo, cada lectura bloqueaba el folio y cada apartado hacía recargar a
 * todos. El testigo de la lectura rápida es la propia vista: si una de las dos cambia sola, esto se pone rojo.
 * ⛔ Sólo base LOCAL (`TP_IT_DB`).
 */
import { createRequire } from 'node:module';
import { resolve as resolvePath } from 'node:path';
import type { Knex } from 'knex';
import { BusinessDefinitionsService, TenantKnexService, todayMx } from '@megadulces/platform-core';
import { baseRealDisponible } from '@megadulces/contracts/testing/suite-contra-base-real';
import { InventoryCountService } from '../inventory-count.service';
import { crearBaseDesechable, type BaseDesechable } from '../trece-mas-trece/base-desechable.arnes-it';
import { generarAlmacen } from '../trece-mas-trece/piso';
import { candado13 } from '../trece-mas-trece/reconciliador';
import { Recuento13Service } from '../trece-mas-trece/recuento13.service';
import { correrEscenario, TENANT, type Escenario } from '../trece-mas-trece/simulador-de-piso.arnes-it';
import { DEFINICION_CLASES_ABC, DEFINICION_DIFERENCIA_MINIMA, DEFINICION_PLAZO_DIAS, DEFINICIONES_SEGUIMIENTO } from './seguimiento';
import { SeguimientoService } from './seguimiento.service';

const URL = process.env.TP_IT_DB ?? '';
const suite = baseRealDisponible('la lectura del teléfono no se ejerce', '[ICR.SEG.23]').medir ? describe : describe.skip;
const mig = (f: string) =>
  createRequire(__filename)(resolvePath(__dirname, '../../../../../../database/migrations-newdb/' + f)) as { up: (k: Knex) => Promise<void> };
const R = 'commercial.inventory_count_recounts';
const ESCENARIO: Escenario = {
  id: 'SEG23', semilla: 'seg23-lectura',
  almacen: generarAlmacen('almacen-seg23', { anaqueles: 4, niveles: 3, productos: 40, vacios: 0, enDos: 8, keplerDifiere: 5, fantasmas: 3, minimo: 10 }),
  contadores: 2, recontadores: 0, conducta: { errorPorContador: { c1: 1 } },
};

suite('[ICR.SEG.23] la lectura del teléfono (base desechable, rol de la app)', { timeout: 60_000 }, () => {
  let base: BaseDesechable;
  let u: Record<string, string>;
  let folio: string;
  const ctxDe = (userId: string) => ({ requireTenantId: () => TENANT, get: () => ({ tenantId: TENANT, userId, username: 'seg23' }) });
  const comoApp = <T>(fn: (trx: Knex.Transaction) => Promise<T>) =>
    base.knex.transaction(async (trx) => {
      await trx.raw(`SELECT set_config('app.tenant_id', ?, true)`, [TENANT]);
      await trx.raw('SET LOCAL ROLE app_runtime');
      return fn(trx);
    });
  const avisos: { task_id: string; state: string }[] = [];
  const monitor = { emitFollowUpEvent: (_t: string, _c: string, e: { task_id: string; state: string }) => avisos.push(e) };
  const seg = (userId: string) => new SeguimientoService({ run: comoApp } as never, ctxDe(userId) as never, undefined, monitor as never);

  beforeAll(async () => {
    base = await crearBaseDesechable(URL, 'seg23');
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
    const { kc, sku } = (await base.knex.raw(
      `SELECT w.kepler_code AS kc,
              (SELECT p.sku FROM commercial.inventory_count_items i JOIN catalog.products p ON p.id = i.product_id
                WHERE i.count_id = c.id AND i.expected_qty > 0 ORDER BY (i.count_1 IS NULL) DESC, p.sku DESC LIMIT 1) AS sku
         FROM commercial.inventory_counts c JOIN commercial.warehouses w ON w.id = c.warehouse_id WHERE c.id = ?`, [folio])).rows[0] as { kc: string; sku: string };
    await base.knex('kepler_ods.kdij').insert({
      sucursal: kc, c1: kc, c2: 0, c3: sku, c4: 'U', c5: 'D', c6: 10, c7: 1, c8: 'SEGV23', c9: 1,
      c10: base.knex.raw(`(now() + interval '1 day')::date`), c11: 1, c12: 'PZA', c13: 1,
    });
    const defs = new BusinessDefinitionsService(new TenantKnexService(base.knex as never, ctxDe(u['edgar']) as never) as never, ctxDe(u['edgar']) as never);
    const valores: Record<string, unknown> = { [DEFINICION_DIFERENCIA_MINIMA]: 1, [DEFINICION_CLASES_ABC]: ['A'], [DEFINICION_PLAZO_DIAS]: 7 };
    for (const key of DEFINICIONES_SEGUIMIENTO) {
      const def = (await base.knex('platform.business_definitions').where({ key }).first('id')) as { id: string };
      await defs.actualizar(def.id, { assigned_to: u['edgar'] });
      await defs.contestar(def.id, { value: valores[key], valid_from: todayMx(), note: 'Prueba de la lectura del teléfono.' });
    }
    expect((await de(u['edgar']).cerrarConAjuste(folio, true, { modo: 'tal_cual' })).seguimiento).toMatchObject({ estado: 'sembrada' });
    // Las dos personas de la prueba son de la sucursal y no contaron el inventario: ven exactamente la misma lista.
    const { warehouse_id } = (await base.knex('commercial.inventory_counts').where({ id: folio }).first('warehouse_id')) as { warehouse_id: string };
    await base.knex('identity.users').whereIn('id', [u['edgar'], u['cap']]).update({ warehouse_id });
    expect((await seg(u['cap']).misTareas()).length).toBeGreaterThan(5);
  }, 300_000);
  afterAll(async () => { await base?.destruir(); }, 60_000);

  it('⛔ trae lo mismo que la vista de Prevención: los productos, sus lugares y su orden', async () => {
    const vista = await comoApp(async (trx) => (await trx('commercial.v_inventory_count_followup').where({ count_id: folio }).whereIn('followup_task_status', ['pendiente', 'tomada'])
      .select('followup_task_id', 'sku', 'product_name', 'map_bins', 'counted_bins', 'variance_value', 'item_id')) as
      { followup_task_id: string; sku: string; product_name: string; map_bins: string[] | null; counted_bins: string[] | null; variance_value: string | null; item_id: string }[]);
    const mias = await seg(u['cap']).misTareas();
    const forma = (x: { id: string; sku: string | null; name: string | null; map: string[] | null; con: string[] | null }) => ({ ...x, map: x.map ?? [], con: x.con ?? [] });
    const porId = (x: { id: string }, y: { id: string }) => x.id.localeCompare(y.id);
    expect(mias.map((m) => forma({ id: m.task_id, sku: m.sku, name: m.name, map: m.map_bins, con: m.counted_bins ?? null })).sort(porId))
      .toEqual(vista.map((v) => forma({ id: v.followup_task_id, sku: v.sku, name: v.product_name, map: v.map_bins, con: v.counted_bins })).sort(porId));
    // El orden es el del valor de la diferencia: sale de la vista, no del código que se prueba.
    const valor = new Map(vista.map((v) => [v.followup_task_id, v.variance_value === null ? -1 : Number(v.variance_value)]));
    const valores = mias.map((m) => valor.get(m.task_id) as number);
    expect(valores).toEqual([...valores].sort((x, y) => y - x));
    // Control: el escenario ejerce lo que se compara (productos con lugares contados, y alguno con más de uno).
    expect(vista.filter((v) => (v.counted_bins ?? []).length > 0).length).toBeGreaterThan(0);
    expect(vista.some((v) => new Set([...(v.map_bins ?? []), ...(v.counted_bins ?? [])]).size > 1)).toBe(true);
    expect(new Set(valores).size).toBeGreaterThan(1);
  });

  it('⛔ leer la lista no espera a quien está guardando', async () => {
    let soltar: () => void = () => undefined;
    const suelta = new Promise<void>((r) => { soltar = r; });
    let tomado: () => void = () => undefined;
    const yaTomado = new Promise<void>((r) => { tomado = r; });
    const guardando = comoApp(async (trx) => {
      await candado13(trx, folio);
      await trx('commercial.inventory_count_followups').where({ count_id: folio }).forUpdate().first('id');
      tomado();
      await suelta;
    });
    await yaTomado;
    const leida = await Promise.race([seg(u['cap']).miRecorrido().then((r) => r.tasks.length), new Promise<string>((r) => setTimeout(() => r('SE QUEDÓ ESPERANDO'), 8_000))]);
    soltar();
    await guardando;
    expect(leida).toBeGreaterThan(5);
  });

  it('apartar lo que ya era suyo no avisa a nadie; apartar uno libre, una sola vez', async () => {
    await base.knex(R).where({ count_id: folio }).whereNull('parent_id').whereIn('status', ['pendiente', 'tomada']).update({ status: 'pendiente', taken_by: null, taken_at: null });
    const id = (await seg(u['cap']).misTareas())[0].task_id;
    avisos.length = 0;
    await seg(u['cap']).tomar(id);
    expect(avisos.map((x) => [x.task_id, x.state])).toEqual([[id, 'tomada']]);
    await seg(u['cap']).tomar(id);
    expect(avisos).toHaveLength(1);
  });
});
