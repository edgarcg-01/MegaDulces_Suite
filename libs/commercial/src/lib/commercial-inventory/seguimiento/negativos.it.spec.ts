/**
 * `[ICR.SEG.29]` **Mandar a contar los negativos de Kepler**, contra una base real: servicio real, rol de la app (`app_runtime`)
 * y tenant en la transacción, con el cierre real de un inventario.
 *
 * El testigo es el caso escrito a mano: foto −5, vendidas 2 y contadas 3 tienen que dar una entrada de 10, porque Kepler queda
 * en 3 sólo si se le suman 10 a sus −7. Y con la rectificación ya en Kepler (8 Esquinas, 2026-12-29), lo que se cuente después
 * no puede cambiar esos documentos.
 * ⛔ Sólo base LOCAL (`TP_IT_DB`).
 */
import { createRequire } from 'node:module';
import { resolve as resolvePath } from 'node:path';
import type { Knex } from 'knex';
import { TenantKnexService } from '@megadulces/platform-core';
import { baseRealDisponible } from '@megadulces/contracts/testing/suite-contra-base-real';
import { AjusteKeplerService } from '../ajuste-kepler/ajuste-kepler.service';
import { hayFormaDelAjuste } from '../ajuste-kepler/salida-y-entrada';
import { InventoryCountService } from '../inventory-count.service';
import { crearBaseDesechable, type BaseDesechable } from '../trece-mas-trece/base-desechable.arnes-it';
import { hayApartados } from '../trece-mas-trece/por-revisar';
import { Recuento13Service } from '../trece-mas-trece/recuento13.service';
import { correrEscenario, TENANT, type ResultadoDelPiso } from '../trece-mas-trece/simulador-de-piso.arnes-it';
import { SeguimientoService } from './seguimiento.service';

const URL = process.env.TP_IT_DB ?? '';
const suite = baseRealDisponible('mandar los negativos no se ejerce', '[ICR.SEG.29]').medir ? describe : describe.skip;
const R = 'commercial.inventory_count_recounts';
const SEG = 'commercial.inventory_count_followups';
const LOTES = 'commercial.inventory_adjustment_batches';
interface Tarea { id: string; list: string; status: string; quantity: string | null; note: string | null; excluded_user_ids: string[] }

/** Se contó bien y se vende: sin ventas después del corte no hay cierre. */
const SANO = 'P00001';
/** Kepler −5, nadie lo encontró, se vendieron 2 más. */
const NEG = 'P00002';
/** Kepler −4, nadie lo encontró y la sucursal tampoco. */
const CERO = 'P00003';
/** Se contaron 6 y hoy está otra vez en negativo. */
const VOLVIO = 'P00004';
/** Kepler −3, sin salida desde antes del inventario. */
const VIEJO = 'P00005';
/** Kepler −2 y sin ficha en la sucursal. */
const SIN_FICHA = 'P00006';
/** Negativo hoy, pero ya está en la lista. */
const EN_LISTA = 'P00007';

suite('[ICR.SEG.29] mandar los negativos a contar (servicio real, base desechable)', { timeout: 60_000 }, () => {
  let base: BaseDesechable;
  let t: ResultadoDelPiso;
  let u: Record<string, string>;
  let w: { id: string; kc: string };
  let corte: string;
  const folio = () => t.contexto.folio;
  const ctx = (userId: string) => ({ requireTenantId: () => TENANT, get: () => ({ tenantId: TENANT, userId, username: 'seg29' }) });
  const comoApp = <T>(fn: (trx: Knex.Transaction) => Promise<T>) =>
    base.knex.transaction(async (trx) => {
      await trx.raw(`SELECT set_config('app.tenant_id', ?, true)`, [TENANT]);
      await trx.raw('SET LOCAL ROLE app_runtime');
      return fn(trx);
    });
  const ajuste = () => new AjusteKeplerService({ run: comoApp } as never, ctx(u['edgar']) as never);
  const avisos: string[] = [];
  const seg = (quien: string) => {
    const s = new SeguimientoService({ run: comoApp } as never, ctx(quien) as never);
    (s as unknown as { avisar: (...a: string[]) => void }).avisar = (_c, id) => { avisos.push(id); };
    return s;
  };
  const codigo = async (p: Promise<unknown>) => {
    try {
      await p;
      return 'NO RECHAZÓ';
    } catch (e) {
      const r = (e as { getResponse?: () => unknown }).getResponse?.() as { code?: string; statusCode?: number } | undefined;
      return r?.code ?? r?.statusCode ?? (e as Error).message;
    }
  };
  const pid = (caso: string) => t.contexto.productoDe[caso];
  const tarea = async (caso: string) => (await base.knex(R).where({ count_id: folio(), product_id: pid(caso) }).whereIn('list', ['seguimiento_buscar', 'seguimiento_recontar']).first()) as Tarea | undefined;
  const lista = async () => (await base.knex(SEG).where({ count_id: folio() }).first()) as Record<string, unknown>;
  const estado = async () => JSON.stringify([await base.knex(R).where({ count_id: folio() }).orderBy('id'), await lista()]);
  /** Los renglones guardados de la rectificación, por producto y con su signo. */
  const rectificacion = async () => {
    const ls = (await base.knex('commercial.inventory_adjustment_batch_lines as l').join(`${LOTES} as b`, 'b.id', 'l.batch_id')
      .where({ 'b.count_id': folio(), 'b.seccion': 'prevencion' }).select('b.documento', 'l.product_id', 'l.cantidad')) as { documento: string; product_id: string; cantidad: string }[];
    return Object.fromEntries([NEG, CERO, VOLVIO, VIEJO, SIN_FICHA, EN_LISTA].map((c) =>
      [c, ls.filter((l) => l.product_id === pid(c)).map((l) => (l.documento === 'N-A-30' ? 1 : -1) * Number(l.cantidad)).sort((a, b) => a - b)]).filter(([, v]) => v.length));
  };

  beforeAll(async () => {
    base = await crearBaseDesechable(URL, 'seg29');
    const mig = (f: string) => base.knex.transaction((trx) =>
      (createRequire(__filename)(resolvePath(__dirname, '../../../../../../database/migrations-newdb', f)) as { up: (k: Knex) => Promise<void> }).up(trx));
    if (!(await hayApartados(base.knex))) await mig('20261228010000_icr_8e23_apartar_un_producto_dudoso.js');
    if (!(await hayFormaDelAjuste(base.knex))) await mig('20261228030000_icr_8e34_salida_de_todo_y_entradas.js');
    await mig('20261229131039_icr_8e44_salida_de_lo_viejo.js');
    await base.knex.raw(`CREATE TABLE IF NOT EXISTS analytics.v_abc_class (tenant_id uuid, warehouse_id uuid, product_id uuid, abc_class text)`);
    await mig('20261209172648_icr_seg_2_vista_del_seguimiento.js');
    await mig('20261210092547_icr_seg_2_2_la_vista_lee_la_siembra.js');
    await mig('20261218141147_icr_seg_14_paradas_del_recorrido.js');
    // Lo que hoy está en negativo lo pone cada caso: la vista real sale del ODS y aquí no hay ventas de semanas.
    const tipo = (await base.knex.raw(`SELECT relkind::text AS k FROM pg_class WHERE oid = to_regclass('analytics.v_kepler_negative_stock')`)).rows[0]?.k as string | undefined;
    if (tipo) await base.knex.raw(`ALTER ${tipo === 'v' ? 'VIEW' : 'TABLE'} analytics.v_kepler_negative_stock RENAME TO v_kepler_negative_stock_real`);
    await base.knex.raw(`CREATE TABLE analytics.v_kepler_negative_stock (tenant_id uuid, warehouse_id uuid, kepler_code text, product_id uuid, sku text, existencia numeric, ult_entrada date, ult_salida date)`);
    await base.knex.raw(`GRANT SELECT ON analytics.v_kepler_negative_stock, analytics.v_abc_class TO app_runtime`);

    t = await correrEscenario(base.knex, {
      id: 'SEG29', semilla: 'seg29-negativos', contadores: 1, recontadores: 1, conducta: {},
      almacen: {
        anaqueles: [
          { id: 'A001', niveles: [{ nivel: '1', productos: { [SANO]: 10, [VOLVIO]: 6 } }] },
          { id: 'A002', niveles: [{ nivel: '1', productos: { [EN_LISTA]: 9 } }] },
        ],
        kepler: { [SANO]: 10, [NEG]: -5, [CERO]: -4, [VOLVIO]: 6, [VIEJO]: -3, [SIN_FICHA]: -2, [EN_LISTA]: 7 },
      },
    });
    u = t.contexto.usuario;
    await base.knex('commercial.inventory_counts').where({ id: folio() }).update({ captain_user_id: u['cap'], cut_at: base.knex.raw(`now() - interval '1 hour'`) });
    const conteo = (quien: string) => {
      const tk = new TenantKnexService(base.knex as never, ctx(quien) as never);
      return new Recuento13Service(tk as never, ctx(quien) as never, new InventoryCountService(tk as never, ctx(quien) as never, { emitFolioEvent: () => undefined } as never));
    };
    await conteo(u['cap']).firmarActa(folio(), false);
    await base.knex('commercial.inventory_count_items').where({ count_id: folio(), product_id: pid(EN_LISTA) })
      .update({ set_aside_at: base.knex.fn.now(), set_aside_by: u['edgar'], set_aside_reason: 'IT: no me convence' });
    w = (await base.knex('commercial.inventory_counts as c').join('commercial.warehouses as x', 'x.id', 'c.warehouse_id').where({ 'c.id': folio() }).first('x.id', 'x.kepler_code as kc')) as { id: string; kc: string };
    const claveDe = async (caso: string) => ((await base.knex('catalog.products').where({ id: pid(caso) }).first(base.knex.raw('btrim(sku) AS sku'))) as { sku: string }).sku;
    await base.knex('kepler_ods.kdij').insert({
      sucursal: w.kc, c1: w.kc, c2: 0, c3: await claveDe(SANO), c4: 'U', c5: 'D', c6: 10, c7: 1, c8: 'SEG29', c9: 1, c10: base.knex.raw(`(now() + interval '1 day')::date`), c11: 1, c12: 'PZA', c13: 1,
    });
    await conteo(u['edgar']).cerrarConAjuste(folio(), true, { modo: 'inicial' });

    // La lista ya terminó con lo suyo, como las dos sucursales el 2026-12-30.
    await base.knex(SEG).insert({
      tenant_id: TENANT, count_id: folio(), warehouse_id: w.id, status: 'terminada', close_reason: 'se_conto_todo', closed_at: base.knex.fn.now(), closed_by: u['cap'], min_variance_value: 0,
      abc_classes: ['A'], days: 7, due_at: base.knex.raw(`now() + interval '1 day'`), rule_answers: JSON.stringify({}), products_search: 0, products_recount: 1,
    });
    const item = (await base.knex('commercial.inventory_count_items').where({ count_id: folio(), product_id: pid(EN_LISTA) }).first('id')) as { id: string };
    await base.knex(R).insert({
      tenant_id: TENANT, count_id: folio(), item_id: item.id, product_id: pid(EN_LISTA), list: 'seguimiento_recontar', status: 'hecha', quantity: 9, qty_unit: 'PZA', qty_factor: 1,
      recounted_by: u['cap'], recounted_at: base.knex.raw(`now() - interval '20 minutes'`),
    });
    // Se vendieron 2 de NEG entre el corte y el recuento.
    const { dia, hora } = (await base.knex.raw(`SELECT x.t::date::text AS dia, to_char(x.t, 'HH24:MI') AS hora FROM (SELECT (now() - interval '40 minutes') AT TIME ZONE 'America/Mexico_City' AS t) x`)).rows[0];
    await base.knex('kepler_ods.kdm1').insert({ sucursal: w.kc, c1: w.kc, c2: 'U', c3: 'D', c4: 10, c5: 1, c6: 'T1', c9: dia, c68: dia, c69: hora });
    await base.knex('kepler_ods.kdij').insert({ sucursal: w.kc, c1: w.kc, c2: 1, c3: await claveDe(NEG), c4: 'U', c5: 'D', c6: 10, c7: 1, c8: 'T1', c9: 1, c10: dia, c11: 2, c12: 'PZA', c13: 1 });
    await base.knex('kepler_ods.kdii').where({ sucursal: w.kc, c1: await claveDe(SIN_FICHA) }).delete();
    corte = (await base.knex.raw(`SELECT to_char(cut_at AT TIME ZONE 'America/Mexico_City', 'YYYY-MM-DD') AS d FROM commercial.inventory_counts WHERE id = ?`, [folio()])).rows[0].d;
    for (const [caso, existencia, salida] of [[NEG, -7, corte], [CERO, -4, corte], [VOLVIO, -1, corte], [VIEJO, -3, '2026-01-15'], [SIN_FICHA, -2, corte], [EN_LISTA, -1, corte]] as const)
      await base.knex('analytics.v_kepler_negative_stock').insert({ tenant_id: TENANT, warehouse_id: w.id, kepler_code: w.kc, product_id: pid(caso), sku: await claveDe(caso), existencia, ult_salida: salida });
    await base.knex('identity.users').whereIn('id', [u['edgar'], u['cap']]).update({ warehouse_id: w.id });
  }, 300_000);
  afterAll(async () => { await base?.destruir(); }, 60_000);

  it('el escenario trae el caso: NEG y CERO en negativo al corte y sin que nadie los contara', async () => {
    const filas = (await base.knex('commercial.inventory_count_items').where({ count_id: folio() }).whereIn('product_id', [pid(NEG), pid(CERO), pid(VOLVIO)]).orderBy('expected_qty').select('expected_qty', 'close_class')) as { expected_qty: string; close_class: string }[];
    expect(filas.map((f) => [Number(f.expected_qty), f.close_class === 'E1'])).toEqual([[-5, true], [-4, true], [6, false]]);
    expect(await tarea(NEG)).toBeUndefined();
  });

  it('dice cuántos son sin escribir nada: los que salieron desde el corte, sin el viejo, sin el que ya está y apartando el sin ficha', async () => {
    const antes = await estado();
    expect(await seg(u['edgar']).negativosPorContar(folio())).toEqual({ since: corte, total: 3, without_unit: 1, list_closed: true });
    expect(await seg(u['edgar']).negativosPorContar(folio(), '2026-01-01')).toMatchObject({ since: '2026-01-01', total: 4 });
    for (const mala of ['30-12-2026', '2026-02-31', '2999-01-01']) expect(await codigo(seg(u['edgar']).negativosPorContar(folio(), mala))).toBe(400);
    expect(await estado()).toBe(antes);
  });

  it('⭐ los manda, vuelve a abrir la lista con su plazo completo y deja dicho quién y por qué', async () => {
    const r = await seg(u['edgar']).mandarNegativos(folio(), {});
    expect(r).toMatchObject({ sent: 3, without_unit: 1, reopened: true });
    const l = await lista();
    expect([l['status'], l['close_reason'], l['closed_at'], l['closed_by'], l['products_search'], l['products_recount']]).toEqual(['abierta', null, null, null, 2, 2]);
    // Siete días completos: hasta el último segundo del séptimo día, en hora de México.
    expect((await base.knex.raw(`SELECT to_char(due_at AT TIME ZONE 'America/Mexico_City', 'YYYY-MM-DD HH24:MI:SS') = to_char((now() AT TIME ZONE 'America/Mexico_City') + interval '7 days', 'YYYY-MM-DD') || ' 23:59:59' AS ok FROM ${SEG} WHERE count_id = ?`, [folio()])).rows[0].ok).toBe(true);
    expect([(await tarea(NEG))?.list, (await tarea(CERO))?.list, (await tarea(VOLVIO))?.list]).toEqual(['seguimiento_buscar', 'seguimiento_buscar', 'seguimiento_recontar']);
    expect((await tarea(NEG))?.note).toMatch(/^\d{4}-\d{2}-\d{2} .+ mandó a contarlo: está en negativo en Kepler y tuvo salida desde el \d{4}-\d{2}-\d{2}\. La lista había terminado \(la cerró .+\) y se volvió a abrir\.$/);
    expect([await tarea(VIEJO), await tarea(SIN_FICHA)]).toEqual([undefined, undefined]);
    expect(avisos).toHaveLength(1);
  });

  it('repetirlo no duplica ni toca nada', async () => {
    const antes = await estado();
    expect(await seg(u['edgar']).mandarNegativos(folio(), {})).toMatchObject({ sent: 0, reopened: false });
    expect(await estado()).toBe(antes);
    expect(avisos).toHaveLength(1);
  });

  it('le salen a la sucursal, y quien lo contó en el inventario no lo vuelve a contar', async () => {
    const contaron = (await tarea(VOLVIO))?.excluded_user_ids ?? [];
    expect(contaron.length).toBeGreaterThan(0);
    await base.knex('identity.users').whereIn('id', contaron).update({ warehouse_id: w.id });
    const deQuien = async (quien: string) => (await seg(quien).misTareas()).map((x) => x.task_id);
    const quienPuede = [u['edgar'], u['cap']].find((x) => !contaron.includes(x)) as string;
    expect(await deQuien(quienPuede)).toEqual(expect.arrayContaining([(await tarea(NEG))?.id, (await tarea(CERO))?.id, (await tarea(VOLVIO))?.id]));
    expect(await deQuien(contaron[0])).not.toContain((await tarea(VOLVIO))?.id);
  });

  it('⭐ EL TESTIGO: foto −5, vendidas 2 y contadas 3 → entrada de 10; con cero contadas, sube a cero', async () => {
    const contaron = (await tarea(VOLVIO))?.excluded_user_ids ?? [];
    const quien = [u['edgar'], u['cap']].find((x) => !contaron.includes(x)) as string;
    for (const [caso, cantidad] of [[NEG, 3], [CERO, 0], [VOLVIO, 2]] as const) await seg(quien).contar(String((await tarea(caso))?.id), { quantity: cantidad });
    expect([(await lista())['status'], (await tarea(CERO))?.status, Number((await tarea(CERO))?.quantity)]).toEqual(['terminada', 'hecha', 0]);
    const neg = await tarea(NEG);
    // Antes de que salga la rectificación hay un solo camino: el de todo junto.
    expect(await codigo(comoApp((trx) => ajuste().sumarAlSeguimiento(trx, folio(), { recount_id: String(neg?.id), product_id: pid(NEG), sku: 'x', nombre: null, unidad: 'PZA', kepler_al_recontar: -7, recuento: 3, rectificacion: 10 }, u['edgar'])))).toBe('ENTRA_CON_EL_AJUSTE');
    const g = await ajuste().generar(folio());
    expect(g.resumen.bloqueos).toEqual([]);
    expect(await rectificacion()).toEqual({ [NEG]: [10], [CERO]: [4], [VOLVIO]: [-6, 2] });
  });

  it('⛔ EL CASO DE 8 ESQUINAS: con la rectificación ya en Kepler, lo que se manda después no la cambia y se rectifica aparte', async () => {
    for (const l of (await base.knex(LOTES).where({ count_id: folio(), estado: 'generado' }).orderBy('created_at').select('id')) as { id: string }[]) await ajuste().exportar(folio(), l.id);
    const documentos = await rectificacion();
    const difieren = async () => (await ajuste().resumen(folio())).lotes.filter((l) => l.difiere_del_calculo).map((l) => `${l.seccion} ${l.documento}`);
    expect(await difieren()).toEqual([]);

    expect(await seg(u['edgar']).mandarNegativos(folio(), { since: '2026-01-01' })).toMatchObject({ sent: 1, reopened: true });
    expect(await difieren()).toEqual([]);
    expect((await ajuste().resumen(folio())).falta.join(' ')).toMatch(/La rectificación del inventario ya salió: lo que cuenten ahora se rectifica en Seguimiento/);
    // Lo que ya salió no se vuelve a pedir ni se rectifica dos veces.
    const neg = await tarea(NEG);
    expect(await codigo(seg(u['cap']).volverAContar(folio(), String(neg?.id), { reason: 'No me convence' }))).toBe('YA_EN_KEPLER');
    const pedir = (caso: string, id: string) => comoApp((trx) => ajuste().sumarAlSeguimiento(trx, folio(), { recount_id: id, product_id: pid(caso), sku: 'x', nombre: null, unidad: 'PZA', kepler_al_recontar: -3, recuento: 5, rectificacion: 8 }, u['edgar']));
    expect(await codigo(pedir(NEG, String(neg?.id)))).toBe('YA_EN_KEPLER');

    const viejo = String((await tarea(VIEJO))?.id);
    await seg(u['cap']).contar(viejo, { quantity: 5 });
    await base.knex(R).where({ id: viejo }).update({ book_qty: -3 });
    expect((await lista())['status']).toBe('terminada');
    expect(await difieren()).toEqual([]);
    expect(await rectificacion()).toEqual(documentos);
    expect((await ajuste().resumen(folio())).falta.join(' ')).toMatch(/1 producto que se contó después de la rectificación no coincide con Kepler/);
    expect(await pedir(VIEJO, viejo)).toMatchObject({ documento: 'N-A-30' });
  });
});
