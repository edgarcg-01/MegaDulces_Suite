/**
 * ⭐ `[ICR.SEG.4]` **A quién puede designar Prevención** (C3 del seguimiento), contra una base real.
 *
 * Prevención no tiene la llave de asignar del inventario, así que la pantalla no puede usar «personas asignables». La
 * lista sale de la designación misma: toda persona interna y activa, con las designadas, las de la sucursal del folio y
 * las del equipo del inventario primero, y de cada una cuántas tareas vivas no puede recontar porque las contó.
 * El valor esperado sale de un testigo SQL, no del código que se prueba. ⛔ Sólo base LOCAL (`TP_IT_DB`).
 */
import type { Knex } from 'knex';
import { createRequire } from 'node:module';
import { resolve as resolvePath } from 'node:path';
import { BusinessDefinitionsService, TenantKnexService, todayMx } from '@megadulces/platform-core';
import { InventoryCountService } from '../inventory-count.service';
import { crearBaseDesechable, type BaseDesechable } from '../trece-mas-trece/base-desechable.arnes-it';
import { generarAlmacen } from '../trece-mas-trece/piso';
import { Recuento13Service } from '../trece-mas-trece/recuento13.service';
import { correrEscenario, TENANT, type Escenario, type ResultadoDelPiso } from '../trece-mas-trece/simulador-de-piso.arnes-it';
import { DEFINICION_CLASES_ABC, DEFINICION_DIFERENCIA_MINIMA, DEFINICION_PLAZO_DIAS, DEFINICIONES_SEGUIMIENTO, LISTAS_SEGUIMIENTO } from './seguimiento';
import { SeguimientoService, type FollowUpCandidate } from './seguimiento.service';

const URL = process.env.TP_IT_DB ?? '';
const local = /@(localhost|127\.0\.0\.1):\d+\//.test(URL);
const suite = URL && local ? describe : describe.skip;
if (!URL) console.log('[ICR.SEG.4] NO MEDIDO: sin TP_IT_DB los candidatos del seguimiento no se ejercen.');

const mig = (f: string) =>
  createRequire(__filename)(resolvePath(__dirname, '../../../../../../database/migrations-newdb/' + f)) as { up: (k: Knex) => Promise<void> };

const ESCENARIO: Escenario = {
  id: 'SEG4C', semilla: 'seg4-candidatos',
  almacen: generarAlmacen('almacen-seg4', { anaqueles: 3, niveles: 3, productos: 40, vacios: 0, enDos: 0, keplerDifiere: 4, fantasmas: 2, minimo: 10 }),
  contadores: 2, recontadores: 0, conducta: { errorPorContador: { c1: 1 } },
};

suite('[ICR.SEG.4] A quién puede designar Prevención (servicio real, rol de la app, base desechable)', { timeout: 60_000 }, () => {
  let base: BaseDesechable;
  let r: ResultadoDelPiso;
  let u: Record<string, string>;
  let folio: string;

  const ctxDe = (userId: string) => ({ requireTenantId: () => TENANT, get: () => ({ tenantId: TENANT, userId, username: 'sim13_seg4' }) });
  const comoApp = <T>(fn: (trx: Knex.Transaction) => Promise<T>) =>
    base.knex.transaction(async (trx) => {
      await trx.raw(`SELECT set_config('app.tenant_id', ?, true)`, [TENANT]);
      await trx.raw('SET LOCAL ROLE app_runtime');
      return fn(trx);
    });
  const seg = (userId: string) => new SeguimientoService({ run: comoApp } as never, ctxDe(userId) as never);
  const recuento = (userId: string) => {
    const tk = new TenantKnexService(base.knex as never, ctxDe(userId) as never);
    const conteo = new InventoryCountService(tk as never, ctxDe(userId) as never, { emitFolioEvent: () => undefined } as never);
    return new Recuento13Service(tk as never, ctxDe(userId) as never, conteo);
  };

  /** El testigo: por SQL directo, sin el código que se prueba. */
  const testigo = async () => {
    const internas = (await base.knex('identity.users')
      .where({ activo: true }).whereNull('deleted_at').whereRaw(`coalesce(kind, 'interno') = 'interno'`).pluck('id')) as string[];
    const equipo = (await base.knex('commercial.inventory_count_assignments').where({ count_id: folio }).distinct('user_id').pluck('user_id')) as string[];
    const vivas = (await base.knex('commercial.inventory_count_recounts')
      .where({ count_id: folio }).whereIn('list', [...LISTAS_SEGUIMIENTO]).whereIn('status', ['pendiente', 'tomada'])
      .select('excluded_user_ids')) as { excluded_user_ids: string[] | null }[];
    const excluidas = new Map<string, number>();
    for (const t of vivas) for (const x of t.excluded_user_ids ?? []) excluidas.set(x, (excluidas.get(x) ?? 0) + 1);
    return { internas, equipo, excluidas };
  };

  beforeAll(async () => {
    base = await crearBaseDesechable(URL, 'seg4');
    await base.knex.raw(`CREATE TABLE analytics.v_abc_class (tenant_id uuid, warehouse_id uuid, product_id uuid, abc_class text)`);
    await base.knex.raw(`GRANT SELECT ON analytics.v_abc_class TO app_runtime`);
    await mig('20261209172648_icr_seg_2_vista_del_seguimiento.js').up(base.knex);
    await mig('20261210092547_icr_seg_2_2_la_vista_lee_la_siembra.js').up(base.knex);

    r = await correrEscenario(base.knex, ESCENARIO);
    u = r.contexto.usuario;
    folio = r.contexto.folio;
    await base.knex('commercial.inventory_counts').where({ id: folio }).update({ captain_user_id: u['cap'] });
    await recuento(u['edgar']).firmarActa(folio, true, 'Se cierra sin los recuentos pendientes; lo no recontado queda como Kepler.');
    await base.knex.raw(
      `INSERT INTO analytics.v_abc_class (tenant_id, warehouse_id, product_id, abc_class)
       SELECT i.tenant_id, c.warehouse_id, i.product_id, 'A' FROM commercial.inventory_count_items i
         JOIN commercial.inventory_counts c ON c.id = i.count_id WHERE i.count_id = ?`,
      [folio],
    );
    await base.knex('commercial.inventory_counts').where({ id: folio }).update({ cut_at: base.knex.raw(`now() - interval '1 hour'`) });
    const { kc, sku } = (await base.knex.raw(
      `SELECT w.kepler_code AS kc,
              (SELECT p.sku FROM commercial.inventory_count_items i JOIN catalog.products p ON p.id = i.product_id
                WHERE i.count_id = c.id AND i.count_1 IS NULL AND i.expected_qty > 0 ORDER BY p.sku DESC LIMIT 1) AS sku
         FROM commercial.inventory_counts c JOIN commercial.warehouses w ON w.id = c.warehouse_id WHERE c.id = ?`,
      [folio],
    )).rows[0] as { kc: string; sku: string };
    await base.knex('kepler_ods.kdij').insert({
      sucursal: kc, c1: kc, c2: 0, c3: sku, c4: 'U', c5: 'D', c6: 10, c7: 1, c8: 'SEG4V1', c9: 1,
      c10: base.knex.raw(`(now() + interval '1 day')::date`), c11: 1, c12: 'PZA', c13: 1,
    });
    const defs = new BusinessDefinitionsService(new TenantKnexService(base.knex as never, ctxDe(u['edgar']) as never) as never, ctxDe(u['edgar']) as never);
    const valores: Record<string, unknown> = { [DEFINICION_DIFERENCIA_MINIMA]: 500, [DEFINICION_CLASES_ABC]: ['A'], [DEFINICION_PLAZO_DIAS]: 7 };
    for (const key of DEFINICIONES_SEGUIMIENTO) {
      const def = (await base.knex('platform.business_definitions').where({ key }).first('id')) as { id: string };
      await defs.actualizar(def.id, { assigned_to: u['edgar'] });
      await defs.contestar(def.id, { value: valores[key], valid_from: todayMx(), note: 'Prueba de los candidatos del seguimiento.' });
    }
    const cierre = await recuento(u['edgar']).cerrarConAjuste(folio, true, { modo: 'tal_cual' });
    expect(cierre.seguimiento).toMatchObject({ estado: 'sembrada' });
    // La sucursal del folio para una persona de fuera del equipo, y una inactiva. En prod la sucursal del usuario es el
    // código de Kepler del almacén («02», 2 letras); el simulador usa 6 y la columna del usuario admite 4, así que ya
    // cerrado (el libro ya no se lee) el almacén toma un código corto. `designar` y `candidatos` no leen el libro.
    const wh = ((await base.knex('commercial.inventory_counts').where({ id: folio }).first('warehouse_id')) as { warehouse_id: string }).warehouse_id;
    await base.knex('commercial.warehouses').where({ id: wh }).update({ kepler_code: 'Z4' });
    await base.knex('identity.users').where({ id: u['edgar'] }).update({ warehouse_code: 'Z4' });
    await base.knex('identity.users').where({ id: u['cap'] }).update({ activo: false });
  }, 300_000);

  afterAll(async () => {
    await base?.destruir();
  }, 60_000);

  it('son todas las internas activas, ni una más ni una menos, y cada bandera coincide con el testigo', async () => {
    const t = await testigo();
    const c = await seg(u['edgar']).candidatos(folio);
    expect(c.map((p) => p.user_id).sort()).toEqual([...t.internas].sort());
    expect(c.map((p) => p.user_id)).not.toContain(u['cap']);
    expect(t.equipo.length).toBeGreaterThan(1);
    for (const p of c) {
      expect(p.in_count, p.user_id).toBe(t.equipo.includes(p.user_id));
      expect(p.excluded_tasks, p.user_id).toBe(t.excluidas.get(p.user_id) ?? 0);
      expect(p.assigned).toBe(false);
    }
    // Quien contó en el inventario tiene tareas que no puede recontar: el testigo tiene que poder dar otro número.
    expect([...t.excluidas.values()].some((n) => n > 0)).toBe(true);
  });

  it('el orden: la sucursal del folio primero, luego el equipo del inventario, luego por nombre', async () => {
    const c = await seg(u['edgar']).candidatos(folio);
    expect(c[0]).toMatchObject({ user_id: u['edgar'], same_branch: true });
    const rango = (p: FollowUpCandidate) => (p.assigned ? 0 : p.same_branch ? 1 : p.in_count ? 2 : 3);
    expect(c.map(rango)).toEqual([...c.map(rango)].sort((a, b) => a - b));
  });

  it('después de designar, las designadas van primero', async () => {
    const d = await seg(u['edgar']).designar(folio, { user_ids: [u['c2']], reason: 'Prueba: designar a la segunda persona' });
    expect(d.personas).toEqual([u['c2']]);
    const c = await seg(u['edgar']).candidatos(folio);
    expect(c[0]).toMatchObject({ user_id: u['c2'], assigned: true });
    expect(c.filter((p) => p.assigned).map((p) => p.user_id)).toEqual([u['c2']]);
  });
});
