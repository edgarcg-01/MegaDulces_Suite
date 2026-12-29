/**
 * ⭐⭐ `[ICR.SEG.22]` **Dos personas no reciben el mismo producto**, contra una base real y a la vez.
 *
 * El 2026-12-28, en 8 Esquinas, dos teléfonos mostraban el mismo producto: el servidor sabía apartar y la pantalla lo
 * pedía, pero entre pintar y apartar pasaban segundos. Cada mitad tenía su prueba; ninguna abría dos recorridos juntos.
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
import { Recuento13Service } from '../trece-mas-trece/recuento13.service';
import { correrEscenario, TENANT, type Escenario } from '../trece-mas-trece/simulador-de-piso.arnes-it';
import { DEFINICION_CLASES_ABC, DEFINICION_DIFERENCIA_MINIMA, DEFINICION_PLAZO_DIAS, DEFINICIONES_SEGUIMIENTO } from './seguimiento';
import { SeguimientoService, type MyFollowUpRoute } from './seguimiento.service';

const URL = process.env.TP_IT_DB ?? '';
const suite = baseRealDisponible('el reparto a la vez no se ejerce', '[ICR.SEG.22]').medir ? describe : describe.skip;
const mig = (f: string) =>
  createRequire(__filename)(resolvePath(__dirname, '../../../../../../database/migrations-newdb/' + f)) as { up: (k: Knex) => Promise<void> };
const R = 'commercial.inventory_count_recounts';
const ESCENARIO: Escenario = {
  id: 'SEG22', semilla: 'seg22-a-la-vez',
  almacen: generarAlmacen('almacen-seg22', { anaqueles: 4, niveles: 3, productos: 40, vacios: 0, enDos: 8, keplerDifiere: 5, fantasmas: 3, minimo: 10 }),
  contadores: 2, recontadores: 0, conducta: { errorPorContador: { c1: 1 } },
};

suite('[ICR.SEG.22] dos personas abren el recorrido a la vez (base desechable, rol de la app)', { timeout: 60_000 }, () => {
  let base: BaseDesechable;
  let u: Record<string, string>;
  let folio: string;
  const ctxDe = (userId: string) => ({ requireTenantId: () => TENANT, get: () => ({ tenantId: TENANT, userId, username: 'seg22' }) });
  const comoApp = <T>(fn: (trx: Knex.Transaction) => Promise<T>) =>
    base.knex.transaction(async (trx) => {
      await trx.raw(`SELECT set_config('app.tenant_id', ?, true)`, [TENANT]);
      await trx.raw('SET LOCAL ROLE app_runtime');
      return fn(trx);
    });
  const seg = (userId: string) => new SeguimientoService({ run: comoApp } as never, ctxDe(userId) as never);
  /** Lo que la pantalla pinta: la primera tarea de la primera parada. */
  const enPantalla = (r: MyFollowUpRoute) => r.steps[0]?.stops[0]?.task_ids[0];
  /** Los lugares que le faltan a cada producto, en el orden del recorrido. */
  const lugaresPorTarea = (r: MyFollowUpRoute) => {
    const m = new Map<string, (string | null)[]>();
    for (const s of r.steps) for (const p of s.stops) for (const id of p.task_ids) m.set(id, [...(m.get(id) ?? []), p.bin_code]);
    return m;
  };
  const soltarTodo = () => base.knex(R).where({ count_id: folio }).whereNull('parent_id').whereIn('status', ['pendiente', 'tomada']).update({ status: 'pendiente', taken_by: null, taken_at: null });
  const haceMinutos = (id: string, m: number) => base.knex(R).where({ id }).update({ taken_at: base.knex.raw('now() - make_interval(mins => ?)', [m]) });

  beforeAll(async () => {
    base = await crearBaseDesechable(URL, 'seg22');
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
      sucursal: kc, c1: kc, c2: 0, c3: sku, c4: 'U', c5: 'D', c6: 10, c7: 1, c8: 'SEGV22', c9: 1,
      c10: base.knex.raw(`(now() + interval '1 day')::date`), c11: 1, c12: 'PZA', c13: 1,
    });
    const defs = new BusinessDefinitionsService(new TenantKnexService(base.knex as never, ctxDe(u['edgar']) as never) as never, ctxDe(u['edgar']) as never);
    const valores: Record<string, unknown> = { [DEFINICION_DIFERENCIA_MINIMA]: 1, [DEFINICION_CLASES_ABC]: ['A'], [DEFINICION_PLAZO_DIAS]: 7 };
    for (const key of DEFINICIONES_SEGUIMIENTO) {
      const def = (await base.knex('platform.business_definitions').where({ key }).first('id')) as { id: string };
      await defs.actualizar(def.id, { assigned_to: u['edgar'] });
      await defs.contestar(def.id, { value: valores[key], valid_from: todayMx(), note: 'Prueba del reparto a la vez.' });
    }
    expect((await de(u['edgar']).cerrarConAjuste(folio, true, { modo: 'tal_cual' })).seguimiento).toMatchObject({ estado: 'sembrada' });
    // Las dos personas de la prueba son de la sucursal y no contaron el inventario: ven exactamente la misma lista.
    const { warehouse_id } = (await base.knex('commercial.inventory_counts').where({ id: folio }).first('warehouse_id')) as { warehouse_id: string };
    await base.knex('identity.users').whereIn('id', [u['edgar'], u['cap']]).update({ warehouse_id });
    expect((await seg(u['cap']).misTareas()).length).toBeGreaterThan(5);
  }, 300_000);
  afterAll(async () => { await base?.destruir(); }, 60_000);

  it('control: sin apartar, las dos verían el mismo producto', async () => {
    const sinApartar = (uid: string) => comoApp((trx) => (seg(uid) as unknown as { recorridoDe: (t: Knex.Transaction, id: string) => Promise<MyFollowUpRoute> }).recorridoDe(trx, uid));
    const [a, b] = await Promise.all([sinApartar(u['edgar']), sinApartar(u['cap'])]);
    expect(enPantalla(a)).toBeDefined();
    expect(enPantalla(a)).toBe(enPantalla(b));
  });

  it('⛔ abiertas a la vez, diez veces: siempre dos productos distintos, y cada uno a nombre de quien lo ve', async () => {
    for (let i = 0; i < 10; i++) {
      await soltarTodo();
      const [a, b] = await Promise.all([seg(u['edgar']).miRecorrido(), seg(u['cap']).miRecorrido()]);
      expect(enPantalla(a)).toBeDefined();
      expect(enPantalla(b)).toBeDefined();
      expect(enPantalla(a)).not.toBe(enPantalla(b));
      const duenos = (await base.knex(R).whereIn('id', [enPantalla(a), enPantalla(b)]).select('id', 'taken_by')) as { id: string; taken_by: string }[];
      expect(Object.fromEntries(duenos.map((d) => [d.id, d.taken_by]))).toEqual({ [enPantalla(a)]: u['edgar'], [enPantalla(b)]: u['cap'] });
    }
  });

  it('salir y volver a entrar conserva el mismo producto, y no aparta otro', async () => {
    await soltarTodo();
    const primero = enPantalla(await seg(u['edgar']).miRecorrido());
    expect(enPantalla(await seg(u['edgar']).miRecorrido())).toBe(primero);
    expect(Number((await base.knex(R).where({ count_id: folio, taken_by: u['edgar'], status: 'tomada' }).count('* as n').first())?.['n'])).toBe(1);
  });

  it('⛔ lo empezado no pasa a otra persona a los 16 minutos; lo que nadie contó, sí', async () => {
    await soltarTodo();
    const sinContar = enPantalla(await seg(u['edgar']).miRecorrido());
    const ve = async (id: string) => (await seg(u['cap']).misTareas()).some((t) => t.task_id === id);
    expect(await ve(sinContar)).toBe(false);
    await haceMinutos(sinContar, 16);
    expect(await ve(sinContar)).toBe(true);

    // Lo empezado es un producto con dos lugares y uno solo contado (con todos contados ya estaría cerrado, DS24).
    const lugares = lugaresPorTarea(await seg(u['edgar']).miRecorrido());
    const [empezado, bins] = [...lugares].find(([, b]) => b.length > 1)!;
    await seg(u['edgar']).tomar(empezado);
    const r = await seg(u['edgar']).contarParada(empezado, { bin_code: bins[0], quantity: 1 });
    expect(r.task).toEqual({ status: 'tomada', quantity: null, pending_stops: bins.slice(1) });
    expect((await base.knex(R).where({ id: enPantalla(r.route) }).first('taken_by'))?.taken_by, 'al guardar, el siguiente ya viene apartado').toBe(u['edgar']);
    await haceMinutos(empezado, 16);
    expect(await ve(empezado)).toBe(false);
    await haceMinutos(empezado, 8 * 60 + 1);
    expect(await ve(empezado)).toBe(true);
  });

  it('⛔ DS24: cierra al contar su único lugar, y el conteo de cualquiera cierra lo que otra persona dejó completo', async () => {
    await soltarTodo();
    const conParadas = new Set(await base.knex(R).where({ count_id: folio }).whereNotNull('parent_id').pluck('parent_id'));
    const [uno, otro, dejado] = [...lugaresPorTarea(await seg(u['edgar']).miRecorrido())].filter(([id, b]) => b.length === 1 && !conParadas.has(id));
    await seg(u['edgar']).tomar(uno[0]);
    const r = await seg(u['edgar']).contarParada(uno[0], { bin_code: uno[1][0], quantity: 7 });
    expect(r.task).toEqual({ status: 'hecha', quantity: 7, pending_stops: [] });
    expect(r.route.tasks.length, 'le queda recorrido: no cerró por haber terminado').toBeGreaterThan(0);

    // Como estaban los 25 de 8 Esquinas: completo, pero abierto por la regla anterior. Lo cierra el conteo de otra persona,
    // y queda a nombre de quien lo contó.
    await seg(u['edgar']).tomar(dejado[0]);
    await base.knex.raw(
      `INSERT INTO ${R} (tenant_id, count_id, list, parent_id, bin_id, status, quantity, qty_unit, qty_factor, qty_factor_source, recounted_by, recounted_at, created_by, updated_by)
       SELECT h.tenant_id, h.count_id, h.list, ?::uuid, (SELECT b.id FROM commercial.warehouse_bins b JOIN commercial.inventory_counts c ON c.warehouse_id = b.warehouse_id WHERE c.id = h.count_id AND btrim(b.code) = ?),
              h.status, 5, h.qty_unit, h.qty_factor, h.qty_factor_source, h.recounted_by, h.recounted_at, h.created_by, h.updated_by FROM ${R} h WHERE h.parent_id = ?::uuid`,
      [dejado[0], dejado[1][0], uno[0]]);
    const leer = async () => (await base.knex(R).where({ id: dejado[0] }).first('status', 'quantity', 'recounted_by')) as { status: string; quantity: string | null; recounted_by: string | null };
    expect((await leer()).status).toBe('tomada');
    await seg(u['cap']).tomar(otro[0]);
    await seg(u['cap']).contarParada(otro[0], { bin_code: otro[1][0], quantity: 1 });
    const cerrado = await leer();
    expect([cerrado.status, Number(cerrado.quantity), cerrado.recounted_by]).toEqual(['hecha', 5, u['edgar']]);
  });
});
