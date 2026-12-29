/**
 * `[ICR.8E.45]` **Lo recontado más los lugares que nadie volvió a ver**, contra base real y con el cierre real.
 *
 * El testigo es el piso del caso, escrito a mano: con los documentos guardados capturados, Kepler tiene que decir lo que hay.
 *
 * ⛔ Sólo con `TP_IT_DB` local (la base desechable lo exige). Sin ella se salta y lo dice.
 */
import { createRequire } from 'node:module';
import { resolve as resolvePath } from 'node:path';
import type { Knex } from 'knex';
import { TenantKnexService } from '@megadulces/platform-core';
import { InventoryCountService } from '../inventory-count.service';
import { AjusteKeplerService } from './ajuste-kepler.service';
import { leerLugaresSinVisitar } from './lugares-sin-visitar';
import { hayFormaDelAjuste } from './salida-y-entrada';
import { hayApartados } from '../trece-mas-trece/por-revisar';
import { crearBaseDesechable, type BaseDesechable } from '../trece-mas-trece/base-desechable.arnes-it';
import { Recuento13Service } from '../trece-mas-trece/recuento13.service';
import { correrEscenario, TENANT, type ResultadoDelPiso } from '../trece-mas-trece/simulador-de-piso.arnes-it';
import { baseRealDisponible } from '@megadulces/contracts/testing/suite-contra-base-real';

const URL = process.env.TP_IT_DB ?? '';
const suite = baseRealDisponible('los lugares sin visitar no se ejercen', '[ICR.8E.45]').medir ? describe : describe.skip;

/** En tienda y en bodega: 4 + 12. */
const DOS = 'P00003';
/** Sólo en bodega. */
const BODEGA = 'P00005';
/** Sólo en tienda. */
const TIENDA = 'P00001';
/** En dos anaqueles de la tienda: 3 + 5. */
const DOS_DE_TIENDA = 'P00007';

suite('[ICR.8E.45] el recuento que no pasó por todos los lugares (servicio real, base desechable)', () => {
  let base: BaseDesechable;
  let t: ResultadoDelPiso;
  const folio = () => t.contexto.folio;
  const ctx = (userId: string) => ({ requireTenantId: () => TENANT, get: () => ({ tenantId: TENANT, userId, username: 'sim13_bodega' }) });
  const tk = (userId: string) => new TenantKnexService(base.knex as never, ctx(userId) as never);
  const recuento = (userId: string) => new Recuento13Service(tk(userId) as never, ctx(userId) as never,
    new InventoryCountService(tk(userId) as never, ctx(userId) as never, { emitFolioEvent: () => undefined } as never));
  const ajuste = () => new AjusteKeplerService(tk(t.contexto.usuario['edgar']) as never, ctx(t.contexto.usuario['edgar']) as never);
  const tarea: Record<string, string> = {};
  const leer = (caso: string) => base.knex.transaction((trx) => leerLugaresSinVisitar(trx, folio(), [tarea[caso]])).then((m) => m.get(tarea[caso]));
  /** Con todos los documentos capturados y lo que se vendió, lo que Kepler diría de un producto. */
  const kepler = async (caso: string, foto: number, movido: number) => {
    const ls = (await base.knex('commercial.inventory_adjustment_batch_lines as l').join('commercial.inventory_adjustment_batches as b', 'b.id', 'l.batch_id')
      .where({ 'b.count_id': folio(), 'l.product_id': t.contexto.productoDe[caso] }).select('b.documento', 'l.cantidad')) as { documento: string; cantidad: string }[];
    return ls.reduce((s, l) => s + (l.documento === 'N-A-30' ? 1 : -1) * Number(l.cantidad), foto + movido);
  };

  beforeAll(async () => {
    base = await crearBaseDesechable(URL, 'lugares');
    const mig = (f: string) => base.knex.transaction((trx) =>
      (createRequire(__filename)(resolvePath(__dirname, '../../../../../../database/migrations-newdb', f)) as { up: (k: Knex) => Promise<void> }).up(trx));
    if (!(await hayApartados(base.knex))) await mig('20261228010000_icr_8e23_apartar_un_producto_dudoso.js');
    if (!(await hayFormaDelAjuste(base.knex))) await mig('20261228030000_icr_8e34_salida_de_todo_y_entradas.js');
    await mig('20261229131039_icr_8e44_salida_de_lo_viejo.js');
    t = await correrEscenario(base.knex, {
      id: 'LUGARES', semilla: 'lugares-sin-visitar', contadores: 1, recontadores: 1, conducta: {},
      almacen: {
        anaqueles: [
          { id: 'A001', niveles: [{ nivel: '1', productos: { [TIENDA]: 10, [DOS]: 4, [DOS_DE_TIENDA]: 3 } }] },
          { id: 'A002', niveles: [{ nivel: '1', productos: { [DOS]: 12 } }, { nivel: '2', productos: { [BODEGA]: 8 } }] },
          { id: 'A003', niveles: [{ nivel: '1', productos: { [DOS_DE_TIENDA]: 5 } }] },
        ],
        kepler: { [TIENDA]: 10, [DOS]: 20, [BODEGA]: 8, [DOS_DE_TIENDA]: 6 },
      },
    });
    const u = t.contexto.usuario;
    await base.knex('commercial.inventory_counts').where({ id: folio() }).update({ captain_user_id: u['cap'] });
    await recuento(u['cap']).firmarActa(folio(), false);
    // El segundo anaquel es la bodega: la letra con que empieza el código es la zona.
    await base.knex('commercial.warehouse_bins').whereIn('id', [t.contexto.nivelDe['A002|1'], t.contexto.nivelDe['A002|2']])
      .update({ code: base.knex.raw(`'B' || substr(code, 2)`), zona: 'B' });
    await base.knex('commercial.inventory_counts').where({ id: folio() }).update({ cut_at: base.knex.raw(`now() - interval '1 hour'`) });
    for (const s of [TIENDA, DOS, BODEGA, DOS_DE_TIENDA])
      await base.knex('commercial.inventory_count_items').where({ count_id: folio(), product_id: t.contexto.productoDe[s] })
        .update({ set_aside_at: base.knex.fn.now(), set_aside_by: u['edgar'], set_aside_reason: 'IT: no me convence' });
    const { warehouse_id, kc } = (await base.knex('commercial.inventory_counts as c').join('commercial.warehouses as w', 'w.id', 'c.warehouse_id').where({ 'c.id': folio() })
      .first('c.warehouse_id', 'w.kepler_code as kc')) as { warehouse_id: string; kc: string };
    const claveDe = async (caso: string) => ((await base.knex('catalog.products').where({ id: t.contexto.productoDe[caso] }).first(base.knex.raw('btrim(sku) AS sku'))) as { sku: string }).sku;
    // El cierre pide que la tienda ya haya vendido después del corte.
    await base.knex('kepler_ods.kdij').insert({
      sucursal: kc, c1: kc, c2: 0, c3: await claveDe(TIENDA), c4: 'U', c5: 'D', c6: 10, c7: 1, c8: 'SIMC1', c9: 1, c10: base.knex.raw(`(now() + interval '1 day')::date`), c11: 1, c12: 'PZA', c13: 1,
    });
    await recuento(u['edgar']).cerrarConAjuste(folio(), true, { modo: 'inicial' });

    await base.knex('commercial.inventory_count_followups').insert({
      tenant_id: TENANT, count_id: folio(), warehouse_id, status: 'terminada', close_reason: 'se_conto_todo', closed_at: base.knex.fn.now(), min_variance_value: 0,
      abc_classes: ['A'], days: 2, due_at: base.knex.raw(`now() + interval '2 days'`), rule_answers: JSON.stringify({}), products_search: 0, products_recount: 4,
    });
    // Se vendió una pieza de DOS entre el corte y el recuento.
    const sku = await claveDe(DOS);
    const { dia, hora } = (await base.knex.raw(`SELECT x.t::date::text AS dia, to_char(x.t, 'HH24:MI') AS hora FROM (SELECT (now() - interval '40 minutes') AT TIME ZONE 'America/Mexico_City' AS t) x`)).rows[0];
    await base.knex('kepler_ods.kdm1').insert({ sucursal: kc, c1: kc, c2: 'U', c3: 'D', c4: 10, c5: 1, c6: 'T1', c9: dia, c68: dia, c69: hora });
    await base.knex('kepler_ods.kdij').insert({ sucursal: kc, c1: kc, c2: 1, c3: sku, c4: 'U', c5: 'D', c6: 10, c7: 1, c8: 'T1', c9: 1, c10: dia, c11: 1, c12: 'PZA', c13: 1 });
    const contar = async (caso: string, paradas: [string | null, number][]) => {
      const item = (await base.knex('commercial.inventory_count_items').where({ count_id: folio(), product_id: t.contexto.productoDe[caso] }).first('id')) as { id: string };
      const hecha = { tenant_id: TENANT, count_id: folio(), status: 'hecha', recounted_by: u['edgar'], recounted_at: base.knex.raw(`now() - interval '30 minutes'`), qty_unit: 'PZA', qty_factor: 1 };
      const [r] = (await base.knex('commercial.inventory_count_recounts').insert({
        ...hecha, item_id: item.id, product_id: t.contexto.productoDe[caso], list: 'seguimiento_recontar', quantity: paradas.reduce((s, [, q]) => s + q, 0),
      }).returning('id')) as { id: string }[];
      tarea[caso] = r.id;
      for (const [lugar, quantity] of paradas)
        await base.knex('commercial.inventory_count_recounts').insert({ ...hecha, parent_id: r.id, bin_id: lugar && t.contexto.nivelDe[lugar], list: 'seguimiento_parada', quantity });
    };
    await contar(TIENDA, [['A001|1', 9]]);
    await contar(DOS, [['A001|1', 2]]); // el mapa sólo tenía la tienda
    await contar(BODEGA, [['A002|2', 6]]);
    await contar(DOS_DE_TIENDA, [['A001|1', 2]]); // el otro anaquel no estaba en el mapa
  }, 300_000);

  afterAll(async () => {
    await base?.destruir();
  }, 60_000);

  it('mide por lugar lo del primer conteo, y sólo lo que el recuento no visitó', async () => {
    expect(await leer(DOS)).toEqual({ en_todos: 16, sin_visitar: 12 });
    expect(await leer(BODEGA)).toEqual({ en_todos: 8, sin_visitar: 0 }); // su único lugar sí se visitó
    expect(await leer(TIENDA)).toEqual({ en_todos: 10, sin_visitar: 0 });
    expect(await leer(DOS_DE_TIENDA)).toEqual({ en_todos: 8, sin_visitar: 5 }); // la tienda también cuenta
  });

  it('testigo: con los cuatro documentos capturados, Kepler dice lo que hay en el piso', async () => {
    const g = await ajuste().generar(folio());
    expect(g.resumen.bloqueos).toEqual([]);
    expect(g.resumen.lotes.map((l) => `${l.seccion} ${l.documento}`)).toEqual(['folio N-D-30', 'folio N-A-30', 'prevencion N-D-30', 'prevencion N-A-30']);
    // 2 en tienda y las 12 de la bodega, que nadie volvió a contar; 2 en un anaquel y las 5 del otro.
    expect([await kepler(DOS, 20, -1), await kepler(BODEGA, 8, 0), await kepler(TIENDA, 10, 0), await kepler(DOS_DE_TIENDA, 6, 0)]).toEqual([14, 6, 9, 7]);
    expect(g.resumen.declarado.join(' ')).toMatch(/2 producto\(s\) se recontaron sin pasar por todos los lugares/);
  }, 60_000);

  it('un recuento sin lugar es de todo el producto: no se le suma nada', async () => {
    const parada = () => base.knex('commercial.inventory_count_recounts').where({ parent_id: tarea[DOS] });
    await parada().update({ bin_id: null });
    expect((await leer(DOS))?.sin_visitar).toBe(0);
    await parada().update({ bin_id: t.contexto.nivelDe['A001|1'] });
    expect((await leer(DOS))?.sin_visitar).toBe(12);
  });

  it('⛔ si lo contado por lugar no suma lo del cierre, bloquea en vez de rectificar con una cantidad supuesta', async () => {
    const item = (await base.knex('commercial.inventory_count_items').where({ count_id: folio(), product_id: t.contexto.productoDe[DOS] }).first('id')) as { id: string };
    await base.knex('commercial.inventory_count_recounts').insert({
      tenant_id: TENANT, count_id: folio(), item_id: item.id, product_id: t.contexto.productoDe[DOS], bin_id: t.contexto.nivelDe['A002|1'], list: 'diferencia', status: 'hecha', quantity: 9,
      aisle_id: t.contexto.anaquelDe['A002'], recounted_by: t.contexto.usuario['edgar'], recounted_at: base.knex.fn.now(),
    });
    expect(await leer(DOS)).toEqual({ en_todos: 13, sin_visitar: 9 }); // el último conteo del lugar manda
    const r = await ajuste().resumen(folio());
    expect(r.bloqueos.map((b) => b.motivo).join(' ')).toContain('no suma lo del cierre');
  }, 60_000);
});
