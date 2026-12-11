/**
 * `[ICR.AJ.U1]` El renglón del ajuste a Kepler dice SU unidad, la base de la ficha de Kepler de la sucursal del folio,
 * y no el rótulo «unidad base Kepler». Medido el 2026-12-11: los 1,589 renglones de Abastos se guardaron con el rótulo
 * porque el 13+13 no llena `unit_label`. Lo que ya se guardó así (exportado, congelado) se LEE con la unidad de la ficha
 * sin editar el renglón. El testigo es la escalera del ODS leída por SQL, sin el código que se prueba.
 */
import { createRequire } from 'node:module';
import { resolve as resolvePath } from 'node:path';
import type { Knex } from 'knex';
import { TenantKnexService } from '@megadulces/platform-core';
import { AjusteKeplerService } from './ajuste-kepler.service';
import { UNIDAD_BASE } from './ajuste-contra-la-foto';
import { InventoryCountService } from '../inventory-count.service';
import { crearBaseDesechable, type BaseDesechable } from '../trece-mas-trece/base-desechable.arnes-it';
import { generarAlmacen } from '../trece-mas-trece/piso';
import { Recuento13Service } from '../trece-mas-trece/recuento13.service';
import { correrEscenario, TENANT, type Escenario } from '../trece-mas-trece/simulador-de-piso.arnes-it';

const URL = process.env.TP_IT_DB ?? '';
const local = /@(localhost|127\.0\.0\.1):\d+\//.test(URL);
const suite = URL && local ? describe : describe.skip;
if (!URL) console.log('[ICR.AJ.U1] NO MEDIDO: sin TP_IT_DB la unidad del ajuste no se ejerce.');

const mig = (f: string) =>
  createRequire(__filename)(resolvePath(__dirname, '../../../../../../database/migrations-newdb/' + f)) as { up: (k: Knex) => Promise<void> };

const FOLIO: Escenario = {
  id: 'AJU1', semilla: 'aju1-unidad',
  almacen: generarAlmacen('almacen-aju1', { anaqueles: 3, niveles: 3, productos: 40, vacios: 0, enDos: 0, keplerDifiere: 5, fantasmas: 2, minimo: 10 }),
  contadores: 2, recontadores: 0, conducta: { errorPorContador: { c1: 1 } },
};

suite('[ICR.AJ.U1] La unidad del renglón del ajuste sale de la ficha de Kepler (rol de la app, base desechable)', { timeout: 60_000 }, () => {
  let base: BaseDesechable;
  let u: Record<string, string>;
  let folio: string;
  /** El testigo: la unidad nativa de la ficha de la sucursal del folio, por SQL. */
  let testigo: Map<string, string>;

  const ctxDe = (userId: string) => ({ requireTenantId: () => TENANT, get: () => ({ tenantId: TENANT, userId, username: 'sim13_aju1' }) });
  const comoApp = <T>(fn: (trx: Knex.Transaction) => Promise<T>) =>
    base.knex.transaction(async (trx) => {
      await trx.raw(`SELECT set_config('app.tenant_id', ?, true)`, [TENANT]);
      await trx.raw('SET LOCAL ROLE app_runtime');
      return fn(trx);
    });
  const ajuste = (userId: string) => new AjusteKeplerService({ run: comoApp } as never, ctxDe(userId) as never);
  const recuento = (userId: string) => {
    const tk = new TenantKnexService(base.knex as never, ctxDe(userId) as never);
    const conteo = new InventoryCountService(tk as never, ctxDe(userId) as never, { emitFolioEvent: () => undefined } as never);
    return new Recuento13Service(tk as never, ctxDe(userId) as never, conteo);
  };
  const renglones = async () =>
    (await base.knex.raw(
      `SELECT r.id::text, l.id::text AS lote, l.estado, btrim(r.sku) AS sku, r.unidad
         FROM commercial.inventory_adjustment_batch_lines r JOIN commercial.inventory_adjustment_batches l ON l.id = r.batch_id
        WHERE l.count_id = ? ORDER BY l.created_at, r.renglon`, [folio])).rows as { id: string; lote: string; estado: string; sku: string; unidad: string }[];

  beforeAll(async () => {
    base = await crearBaseDesechable(URL, 'aju1');
    await base.knex.raw(`CREATE TABLE analytics.v_abc_class (tenant_id uuid, warehouse_id uuid, product_id uuid, abc_class text)`);
    await base.knex.raw(`GRANT SELECT ON analytics.v_abc_class TO app_runtime`);
    await mig('20261209172648_icr_seg_2_vista_del_seguimiento.js').up(base.knex);
    await mig('20261210092547_icr_seg_2_2_la_vista_lee_la_siembra.js').up(base.knex);
    await base.knex.transaction((trx) => mig('20261210173810_icr_seg_5_la_rectificacion_del_seguimiento.js').up(trx));
    const x = await correrEscenario(base.knex, FOLIO);
    u = x.contexto.usuario;
    folio = x.contexto.folio;
    await base.knex('commercial.inventory_counts').where({ id: folio }).update({ captain_user_id: u['cap'] });
    await recuento(u['edgar']).firmarActa(folio, true, 'Se cierra con lo contado.');
    await base.knex('commercial.inventory_counts').where({ id: folio }).update({ cut_at: base.knex.raw(`now() - interval '1 hour'`) });
    // Un ticket de la tienda posterior al corte: sin él, el cierre «tal cual» no sabe qué se vendió y se niega.
    const { kc, sku } = (await base.knex.raw(
      `SELECT w.kepler_code AS kc, (SELECT p.sku FROM commercial.inventory_count_items i JOIN catalog.products p ON p.id = i.product_id
                WHERE i.count_id = c.id ORDER BY p.sku LIMIT 1) AS sku
         FROM commercial.inventory_counts c JOIN commercial.warehouses w ON w.id = c.warehouse_id WHERE c.id = ?`, [folio])).rows[0] as { kc: string; sku: string };
    await base.knex('kepler_ods.kdij').insert({
      sucursal: kc, c1: kc, c2: 0, c3: sku, c4: 'U', c5: 'D', c6: 10, c7: 1, c8: 'AJU1V1', c9: 1,
      c10: base.knex.raw(`(now() + interval '1 day')::date`), c11: 1, c12: 'PZA', c13: 1,
    });
    await recuento(u['edgar']).cerrarConAjuste(folio, true, { modo: 'tal_cual' });
    const { rows } = (await base.knex.raw(
      `SELECT btrim(e.sku) AS sku, upper(btrim(e.u1_label)) AS u1
         FROM analytics.v_kepler_unit_ladder e
        WHERE btrim(e.sucursal) = (SELECT btrim(w.kepler_code) FROM commercial.inventory_counts c JOIN commercial.warehouses w ON w.id = c.warehouse_id WHERE c.id = ?)
          AND btrim(coalesce(e.u1_label, '')) <> ''`, [folio])) as { rows: { sku: string; u1: string }[] };
    testigo = new Map(rows.map((r) => [r.sku, r.u1 === 'KGS' ? 'KG' : r.u1]));
  }, 300_000);

  afterAll(async () => {
    await base?.destruir();
  }, 60_000);

  it('el 13+13 no trae unit_label, y la escalera del ODS sí tiene ficha para la sucursal del folio (las dos premisas)', async () => {
    const { n } = (await base.knex('commercial.inventory_count_items').where({ count_id: folio }).whereNotNull('unit_label').count('* as n').first()) as { n: string };
    expect(Number(n)).toBe(0);
    expect(testigo.size).toBeGreaterThan(10);
  });

  it('generar guarda cada renglón con la unidad de la ficha; el rótulo sólo donde la ficha no existe', async () => {
    const g = await ajuste(u['edgar']).generar(folio);
    expect(g.creados).toBeGreaterThan(0);
    const rs = await renglones();
    expect(rs.length).toBeGreaterThan(0);
    const conFicha = rs.filter((r) => testigo.has(r.sku));
    expect(conFicha.length).toBeGreaterThan(0);
    expect(conFicha.filter((r) => r.unidad !== testigo.get(r.sku))).toEqual([]);
    expect(rs.filter((r) => !testigo.has(r.sku) && r.unidad !== UNIDAD_BASE)).toEqual([]);
  });

  it('lo guardado con el rótulo se LEE con la unidad de la ficha (pantalla y archivo), y el renglón no se edita', async () => {
    const r0 = (await renglones()).find((r) => testigo.has(r.sku))!;
    // Como quedaron los de Abastos: el rótulo en lugar de la unidad (el lote sigue generado, así que se puede escribir aquí).
    await base.knex('commercial.inventory_adjustment_batch_lines').where({ id: r0.id }).update({ unidad: UNIDAD_BASE });
    const lote = (await ajuste(u['edgar']).resumen(folio)).lotes.find((l) => l.id === r0.lote)!;
    expect(lote.detalle!.find((d) => d.sku.trim() === r0.sku)!.unidad).toBe(testigo.get(r0.sku));
    const e = await ajuste(u['edgar']).exportar(folio, r0.lote);
    // El CSV entrecomilla sólo lo que lo necesita: renglon,sku,descripcion,unidad,cantidad,…
    const linea = e.archivo.contenido.split(/\r?\n/).find((l) => l.startsWith(`${(lote.detalle!.find((d) => d.sku.trim() === r0.sku)!).renglon},${r0.sku},`));
    expect(linea).toBeDefined();
    expect(linea).toContain(`,${testigo.get(r0.sku)},`);
    expect(e.archivo.contenido).not.toContain(`,${UNIDAD_BASE},`);
    const [ya] = (await renglones()).filter((r) => r.id === r0.id);
    expect([ya.estado, ya.unidad]).toEqual(['exportado', UNIDAD_BASE]);
  });
});
