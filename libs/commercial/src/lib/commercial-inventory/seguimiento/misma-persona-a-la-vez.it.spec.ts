/**
 * ⭐⭐ `[ICR.SEG.26]` **El producto que se está viendo no cambia solo**, contra una base real y a la vez.
 *
 * El 2026-12-29, en Padre Hidalgo, un teléfono mostró un producto, lo cambió por otro un segundo después y la persona
 * guardó en el segundo lo que había contado del primero. La pantalla aparta lo que muestra y, al mismo tiempo, vuelve a
 * pedir el recorrido (le llega el aviso de su propio conteo): apartar tenía la fila bloqueada, `SKIP LOCKED` se la
 * saltaba y el recorrido le daba el siguiente. Las pruebas de antes abrían dos PERSONAS a la vez; nunca a una sola.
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
const suite = baseRealDisponible('el teléfono que pide dos veces no se ejerce', '[ICR.SEG.26]').medir ? describe : describe.skip;
const mig = (f: string) =>
  createRequire(__filename)(resolvePath(__dirname, '../../../../../../database/migrations-newdb/' + f)) as { up: (k: Knex) => Promise<void> };
const R = 'commercial.inventory_count_recounts';
const ESCENARIO: Escenario = {
  id: 'SEG26', semilla: 'seg26-misma-persona',
  almacen: generarAlmacen('almacen-seg26', { anaqueles: 4, niveles: 3, productos: 40, vacios: 0, enDos: 8, keplerDifiere: 5, fantasmas: 3, minimo: 10 }),
  contadores: 2, recontadores: 0, conducta: { errorPorContador: { c1: 1 } },
};

suite('[ICR.SEG.26] el teléfono de una persona pide dos veces a la vez (base desechable, rol de la app)', { timeout: 60_000 }, () => {
  let base: BaseDesechable;
  let u: Record<string, string>;
  let folio: string;
  const ctxDe = (userId: string) => ({ requireTenantId: () => TENANT, get: () => ({ tenantId: TENANT, userId, username: 'seg26' }) });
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

  beforeAll(async () => {
    base = await crearBaseDesechable(URL, 'seg26');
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
      sucursal: kc, c1: kc, c2: 0, c3: sku, c4: 'U', c5: 'D', c6: 10, c7: 1, c8: 'SEGV26', c9: 1,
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

  const miProducto = async () => { await soltarTodo(); const r = await seg(u['edgar']).miRecorrido(); return enPantalla(r); };
  const enMiMano = async () =>
    ((await base.knex(R).where({ count_id: folio, taken_by: u['edgar'], status: 'tomada' }).whereNull('parent_id').select('id')) as { id: string }[]).map((f) => f.id);

  it('⛔ apartar lo que se ve y volver a pedir el recorrido, diez veces: el producto en pantalla no cambia ni se aparta otro', async () => {
    for (let i = 0; i < 10; i++) {
      const visto = await miProducto();
      expect(visto).toBeDefined();
      const [, recarga] = await Promise.all([seg(u['edgar']).tomar(visto), seg(u['edgar']).miRecorrido()]);
      expect(enPantalla(recarga)).toBe(visto);
      expect(await enMiMano()).toEqual([visto]);
    }
  });

  it('⛔ guardar un conteo y volver a pedir el recorrido a la vez: queda UN solo producto en la mano', async () => {
    for (let i = 0; i < 4; i++) {
      await soltarTodo();
      const r = await seg(u['edgar']).miRecorrido();
      const id = enPantalla(r);
      const lugares = lugaresPorTarea(r).get(id) ?? [];
      const [guardado] = await Promise.all([
        seg(u['edgar']).contarParada(id, { bin_code: lugares[0], quantity: 3 }),
        seg(u['edgar']).miRecorrido(),
      ]);
      const sigue = enPantalla(guardado.route);
      expect(sigue).toBeDefined();
      const sinEmpezar = (await enMiMano()).filter((x) => x !== id);
      expect(sinEmpezar.length).toBeLessThanOrEqual(1);
      expect(enPantalla(await seg(u['edgar']).miRecorrido())).toBe(sigue);
    }
  });

  it('⛔ volver a pedir el recorrido se queda en el producto que se está viendo, aunque ya tenga un lugar contado', async () => {
    await soltarTodo();
    const r = await seg(u['cap']).miRecorrido();
    const [empezado] = [...lugaresPorTarea(r)].find(([, l]) => l.length > 1) ?? [];
    const otro = [...lugaresPorTarea(r).keys()].find((id) => id !== empezado);
    if (!empezado || !otro) throw new Error('el escenario no trae un producto en dos lugares: la prueba no mediría nada');
    await soltarTodo();
    const lugar = lugaresPorTarea(r).get(empezado)?.[0] ?? null;
    await seg(u['edgar']).tomar(otro);
    await seg(u['edgar']).contarParada(empezado, { bin_code: lugar, quantity: 2 });
    await seg(u['edgar']).tomar(empezado); // lo que hace la pantalla al mostrar su segundo lugar
    expect(enPantalla(await seg(u['edgar']).miRecorrido())).toBe(empezado);
  });
});
