/**
 * ⭐⭐ `[ICR.SEG.3]` **La API del seguimiento, contra una base real** (C2 del plan del seguimiento, Edgar 2026-12-10:
 * «sigue con C2»; «toda unidad o caja, toda información debe salir del ODS»).
 *
 * Con el servicio real, el rol de la app (`app_runtime`) y el tenant en la transacción, sobre una base DESECHABLE:
 *  · Prevención ve la bandeja (la lista abierta y los folios que se pueden sembrar), siembra el que falta y designa;
 *  · la tabla sale en orden de prioridad y con las unidades de la ficha de Kepler de la sucursal (ODS);
 *  · la sucursal ve sólo sus tareas y a ciegas (sin el teórico ni lo que contó el inventario);
 *  · capturar congela lo que Kepler tiene en ese momento (el libro del ODS), y de ahí salen la rectificación, el
 *    veredicto y el hallazgo, comparados contra un testigo SQL independiente;
 *  · la caja se convierte con el factor de la ficha que confirma el costo; una unidad que el ODS no verifica se
 *    rechaza aunque exista una presentación fuera del ODS;
 *  · la tarea de otra persona, la ubicación que no existe, el doble clic y la lista vencida;
 *  · sin poder leer Kepler, la rectificación se declara NO MEDIDA, nunca cero.
 * ⛔ Sólo base LOCAL (`TP_IT_DB`).
 */
import { createRequire } from 'node:module';
import { resolve as resolvePath } from 'node:path';
import type { Knex } from 'knex';
import { BusinessDefinitionsService, TenantKnexService, todayMx } from '@megadulces/platform-core';
import { InventoryCountService } from '../inventory-count.service';
import { crearBaseDesechable, type BaseDesechable } from '../trece-mas-trece/base-desechable.arnes-it';
import { generarAlmacen, type Almacen } from '../trece-mas-trece/piso';
import { Recuento13Service } from '../trece-mas-trece/recuento13.service';
import { correrEscenario, TENANT, type Escenario, type ResultadoDelPiso } from '../trece-mas-trece/simulador-de-piso.arnes-it';
import { DEFINICION_CLASES_ABC, DEFINICION_DIFERENCIA_MINIMA, DEFINICION_PLAZO_DIAS, DEFINICIONES_SEGUIMIENTO, LISTAS_SEGUIMIENTO, prioridad, SQL_LISTAS_SEGUIMIENTO } from './seguimiento';
import { SeguimientoService, type FollowUpRow } from './seguimiento.service';
import { baseRealDisponible } from '@megadulces/contracts/testing/suite-contra-base-real';

const URL = process.env.TP_IT_DB ?? '';
const suite = baseRealDisponible('la API del seguimiento no se ejerce', '[ICR.SEG.3]').medir ? describe : describe.skip;

const mig = (f: string) =>
  createRequire(__filename)(resolvePath(__dirname, '../../../../../../database/migrations-newdb/' + f)) as { up: (k: Knex) => Promise<void> };

const ALMACEN_K2: Almacen = {
  anaqueles: [
    { id: 'A001', niveles: [{ nivel: '1', productos: { P00001: 10, P00002: 10, P00004: 10 } }, { nivel: '2', productos: {} }] },
    { id: 'A002', niveles: [{ nivel: '1', productos: { P00003: 12 } }, { nivel: '2', productos: { P00006: 5 } }, { nivel: '3', productos: { P00005: 8 } }] },
  ],
  kepler: { P00001: 10, P00002: 10, P00003: 20, P00004: 14, P00005: 8, P00006: 5, F00001: 7 },
};
const K2: Escenario = {
  id: 'SEG3K2', semilla: 'seg3-k2-respuesta', almacen: ALMACEN_K2, contadores: 1, recontadores: 1,
  conducta: { fijo: { 'A001|1|P00002': 14, 'A001|1|P00004': 18, 'A002|2|P00006': null } },
};
const SIN_RECUENTO: Escenario = {
  id: 'SEG3X', semilla: 'seg3-nadie-reconto',
  almacen: generarAlmacen('almacen-seg3', { anaqueles: 4, niveles: 3, productos: 70, vacios: 0, enDos: 0, keplerDifiere: 5, fantasmas: 3, minimo: 10 }),
  contadores: 2, recontadores: 0, conducta: { errorPorContador: { c1: 1 } },
};

interface Testigo { item_id: string; contado: number | null; kepler: number | null; costo: number | null; sku: string; product_id: string }

suite('[ICR.SEG.3] La API del seguimiento (servicio real, rol de la app, base desechable)', { timeout: 60_000 }, () => {
  let base: BaseDesechable;
  let k2: ResultadoDelPiso;
  let x: ResultadoDelPiso;
  let u: Record<string, string>;
  let folio: string;
  let almacen: string;

  const ctxDe = (userId: string) => ({ requireTenantId: () => TENANT, get: () => ({ tenantId: TENANT, userId, username: 'sim13_seg3' }) });
  /** Como la API: el rol de la app y el tenant en la transacción. */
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
  const codigo = async (p: Promise<unknown>) => {
    try {
      await p;
      return 'NO RECHAZÓ';
    } catch (e) {
      const r = (e as { getResponse?: () => unknown }).getResponse?.() as { code?: string } | undefined;
      return r?.code ?? (e as Error).message;
    }
  };
  /** El testigo, sin el código que se prueba: lo que contó el inventario y lo que Kepler tiene HOY, por SQL. */
  const testigo = async (itemId: string): Promise<Testigo> => {
    const { rows } = (await base.knex.transaction(async (trx) => {
      await trx.raw(`SELECT set_config('app.tenant_id', ?, true)`, [TENANT]);
      return trx.raw(
        `SELECT v.item_id::text, v.counted_qty::float8 AS contado, v.unit_cost::float8 AS costo, v.sku, v.product_id::text,
                (SELECT coalesce(sum(b.qty_stock_units), 0)::float8 FROM analytics.v_inventory_count_book b
                  WHERE b.warehouse_id = v.warehouse_id AND b.product_id = v.product_id) AS kepler
           FROM commercial.v_inventory_count_followup v WHERE v.count_id = ? AND v.item_id = ?`,
        [folio, itemId],
      );
    })) as { rows: Testigo[] };
    return rows[0];
  };
  const fila = async (itemId: string): Promise<FollowUpRow> => (await seg(u['edgar']).ficha(folio, itemId)).row;

  beforeAll(async () => {
    base = await crearBaseDesechable(URL, 'seg3');
    await base.knex.raw(`CREATE TABLE analytics.v_abc_class (tenant_id uuid, warehouse_id uuid, product_id uuid, abc_class text)`);
    await base.knex.raw(`GRANT SELECT ON analytics.v_abc_class TO app_runtime`);
    await mig('20261209172648_icr_seg_2_vista_del_seguimiento.js').up(base.knex);
    await mig('20261210092547_icr_seg_2_2_la_vista_lee_la_siembra.js').up(base.knex);

    k2 = await correrEscenario(base.knex, K2);
    x = await correrEscenario(base.knex, SIN_RECUENTO);
    u = x.contexto.usuario;
    folio = x.contexto.folio;
    for (const f of [k2, x]) await base.knex('commercial.inventory_counts').where({ id: f.contexto.folio }).update({ captain_user_id: f.contexto.usuario['cap'] });
    await recuento(k2.contexto.usuario['cap']).firmarActa(k2.contexto.folio, false);
    await recuento(u['edgar']).firmarActa(folio, true, 'Se cierra sin los recuentos pendientes; lo no recontado queda como Kepler.');
    almacen = ((await base.knex('commercial.inventory_counts').where({ id: folio }).first('warehouse_id')) as { warehouse_id: string }).warehouse_id;

    // Clase A para todo lo del folio: la lista sale grande y cada rama de la captura tiene con qué ejercerse.
    await base.knex.raw(
      `INSERT INTO analytics.v_abc_class (tenant_id, warehouse_id, product_id, abc_class)
       SELECT i.tenant_id, c.warehouse_id, i.product_id, 'A' FROM commercial.inventory_count_items i
         JOIN commercial.inventory_counts c ON c.id = i.count_id WHERE i.count_id IN (?, ?)`,
      [folio, k2.contexto.folio],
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
      sucursal: kc, c1: kc, c2: 0, c3: sku, c4: 'U', c5: 'D', c6: 10, c7: 1, c8: 'SEGV1', c9: 1,
      c10: base.knex.raw(`(now() + interval '1 day')::date`), c11: 1, c12: 'PZA', c13: 1,
    });

    // Dirección contesta (500 sin IVA, sólo A, 7 días) y K2 cierra sin lista; el folio grande cierra «tal cual» y siembra.
    await recuento(k2.contexto.usuario['edgar']).cerrarConAjuste(k2.contexto.folio, true);
    const defs = new BusinessDefinitionsService(new TenantKnexService(base.knex as never, ctxDe(u['edgar']) as never) as never, ctxDe(u['edgar']) as never);
    const valores: Record<string, unknown> = { [DEFINICION_DIFERENCIA_MINIMA]: 500, [DEFINICION_CLASES_ABC]: ['A'], [DEFINICION_PLAZO_DIAS]: 7 };
    for (const key of DEFINICIONES_SEGUIMIENTO) {
      const def = (await base.knex('platform.business_definitions').where({ key }).first('id')) as { id: string };
      await defs.actualizar(def.id, { assigned_to: u['edgar'] });
      await defs.contestar(def.id, { value: valores[key], valid_from: todayMx(), note: 'Prueba de la API del seguimiento.' });
    }
    const cierre = await recuento(u['edgar']).cerrarConAjuste(folio, true, { modo: 'tal_cual' });
    expect(cierre.seguimiento).toMatchObject({ estado: 'sembrada' });
  }, 300_000);

  afterAll(async () => {
    await base?.destruir();
  }, 60_000);

  it('la bandeja de Prevención: la lista abierta con sus números y K2, cerrado sin lista, para sembrar', async () => {
    const b = await seg(u['edgar']).bandeja();
    const l = b.lists.find((x) => x.count_id === folio)!;
    const h = await base.knex('commercial.inventory_count_followups').where({ count_id: folio }).first();
    const n = Number((await base.knex('commercial.inventory_count_recounts').where({ count_id: folio }).whereIn('list', [...LISTAS_SEGUIMIENTO]).count<{ n: string }[]>({ n: '*' }))[0].n);
    expect(l).toMatchObject({ status: 'abierta', expired: false, products: { search: h.products_search, recount: h.products_recount } });
    expect(l.tasks).toEqual({ pending: n, taken: 0, done: 0, cancelled: 0 });
    expect(b.unseeded.map((f) => f.count_id)).toContain(k2.contexto.folio);
    expect(b.unseeded.map((f) => f.count_id)).not.toContain(folio);
  });

  it('Prevención siembra el folio que cerró sin lista; repetirlo no duplica y sale de la bandeja', async () => {
    const s = await seg(u['edgar']).sembrar(k2.contexto.folio);
    expect(s.estado).toBe('sembrada');
    expect(await seg(u['edgar']).sembrar(k2.contexto.folio)).toMatchObject({ estado: 'ya_estaba' });
    expect((await seg(u['edgar']).bandeja()).unseeded.map((f) => f.count_id)).not.toContain(k2.contexto.folio);
  });

  it('la tabla sale en orden de prioridad (lo que no se mide primero, luego el valor) y con las unidades de la ficha de Kepler', async () => {
    const { rows } = await seg(u['edgar']).lista(folio);
    expect(rows.length).toBeGreaterThan(5);
    const ordenada = [...rows].sort((a, b) => prioridad({ valor: a.variance_value, item_id: a.item_id }, { valor: b.variance_value, item_id: b.item_id }));
    expect(rows.map((r) => r.item_id)).toEqual(ordenada.map((r) => r.item_id));
    // El simulador da a todo una ficha en PZA: la unidad base es la de la ficha, con factor 1.
    expect(rows.every((r) => r.unit_base === 'PZA' && r.units.length === 1 && r.units[0].factor === 1)).toBe(true);
    expect(rows.every((r) => r.recount === null && r.verdict === null && r.rectification === null)).toBe(true);
  });

  it('designar reparte entre las dos personas; cada una ve sólo lo suyo y a ciegas', async () => {
    const d = await seg(u['edgar']).designar(folio, { user_ids: [u['c1'], u['c2']], reason: 'arranque del seguimiento' });
    expect(d.sin_quien).toEqual([]);
    const m1 = await seg(u['c1']).misTareas();
    const m2 = await seg(u['c2']).misTareas();
    expect(m1.length).toBe(d.carga[u['c1']]);
    expect(m2.length).toBe(d.carga[u['c2']]);
    expect(new Set([...m1, ...m2].map((t) => t.task_id)).size).toBe(m1.length + m2.length);
    // A ciegas: ni el teórico, ni lo que contó el inventario, ni el valor de la diferencia.
    for (const t of [...m1, ...m2]) {
      // `counted_bins` se suma el 2026-12-28 (ICR.SEG.19): en una sucursal sin mapa es lo único que dice dónde buscar.
      expect(Object.keys(t).sort()).toEqual(['count_id', 'counted_bins', 'due_at', 'folio', 'kind', 'map_bins', 'name', 'sku', 'task_id', 'unit_base', 'units', 'warehouse']);
    }
    expect(await seg(u['edgar']).misTareas()).toEqual([]);
  });

  it('capturar congela lo que Kepler tiene AL RECONTAR (no al corte) y de ahí salen la rectificación, el veredicto y el hallazgo', async () => {
    const [t] = await seg(u['c1']).misTareas();
    const item = (await base.knex('commercial.inventory_count_recounts').where({ id: t.task_id }).first('item_id')).item_id as string;
    // Después del corte Kepler vende 2: el libro cambia y la rectificación tiene que verlo.
    const w = (await base.knex('commercial.warehouses').where({ id: almacen }).first('kepler_code')) as { kepler_code: string };
    await base.knex('kepler_ods.kdil').where({ sucursal: w.kepler_code, c3: t.sku }).update({ c9: base.knex.raw('c9 + 2') });
    const antes = await testigo(item);
    expect(antes.kepler).not.toBeNull();

    const contado = (antes.contado ?? 0) + 3;
    const r = await seg(u['c1']).contar(t.task_id, { quantity: contado });
    expect(r.done).toMatchObject({ task_id: t.task_id, quantity: contado, unit: 'PZA', unit_factor: 1, repeated: false });
    expect(r.next?.task_id).not.toBe(t.task_id);

    const f = await fila(item);
    expect(f.recount).toMatchObject({ quantity: contado, typed_quantity: contado, unit: 'PZA', unit_factor: 1, kepler_at_recount: antes.kepler });
    expect(f.recount?.counted_by.user_id).toBe(u['c1']);
    expect(f.rectification).toBe(contado - (antes.kepler as number));
    expect(f.verdict).toBe(contado === antes.kepler ? 'cuadra' : 'no_cuadra');
    expect(f.finding).toBe(antes.contado === null ? null : 'mal_conteo');
    if (antes.costo) expect(f.rectification_value).toBe(Math.round((contado - (antes.kepler as number)) * antes.costo * 100) / 100);
  });

  it('el doble clic devuelve lo mismo; otra cantidad sobre lo asentado se rechaza', async () => {
    const hecha = (await base.knex('commercial.inventory_count_recounts').where({ count_id: folio, status: 'hecha', recounted_by: u['c1'] }).first('id', 'quantity')) as { id: string; quantity: string };
    const otra = await seg(u['c1']).contar(hecha.id, { quantity: Number(hecha.quantity) });
    expect(otra.done.repeated).toBe(true);
    expect(await codigo(seg(u['c1']).contar(hecha.id, { quantity: Number(hecha.quantity) + 1 }))).toBe('TAREA_YA_HECHA');
  });

  it('la caja se convierte con el factor de la ficha que confirma el costo; una unidad que el ODS no verifica se rechaza aunque exista fuera del ODS', async () => {
    const w = (await base.knex('commercial.warehouses').where({ id: almacen }).first('kepler_code')) as { kepler_code: string };
    const mias = await seg(u['c1']).misTareas();
    // Sólo productos con costo de pieza: sin él no hay testigo de la caja.
    const { rows: conCosto } = (await base.knex.raw(
      `SELECT btrim(c1) AS sku FROM kepler_ods.kdii WHERE sucursal = ? AND btrim(c1) = ANY(?::text[]) AND NULLIF(regexp_replace(c77::text, '[^0-9.]', '', 'g'), '')::numeric > 0`,
      [w.kepler_code, mias.map((t) => t.sku ?? '')],
    )) as { rows: { sku: string }[] };
    const [caja, paquete] = mias.filter((t) => conCosto.some((c) => c.sku === t.sku));
    expect(paquete).toBeDefined();
    // Caja de 12 con testigo de costo (costo de la caja = 12 × costo de la pieza); paquete de 6 que el costo contradice.
    await base.knex.raw(`UPDATE kepler_ods.kdii SET c80 = 'CJA', c81 = 12, c78 = c77::numeric * 12 WHERE sucursal = ? AND btrim(c1) = ?`, [w.kepler_code, caja.sku]);
    await base.knex.raw(`UPDATE kepler_ods.kdii SET c80 = 'PAQ', c81 = 6, c78 = c77::numeric * 4 WHERE sucursal = ? AND btrim(c1) = ?`, [w.kepler_code, paquete.sku]);
    // Y una presentación de Compras para el paquete: no es del ODS, así que no debe entrar.
    const pq = (await base.knex('commercial.inventory_count_recounts').where({ id: paquete.task_id }).first('product_id')) as { product_id: string };
    await base.knex('commercial.product_presentations').insert({
      tenant_id: TENANT, product_id: pq.product_id, unit: 'PAQ', factor: 6, origin: 'verificado_por_compras', method: 'declarado', verified_by: u['edgar'],
    });

    const tareas = await seg(u['c1']).misTareas();
    expect(tareas.find((t) => t.task_id === caja.task_id)?.units).toEqual([{ unit: 'PZA', factor: 1, native: true }, { unit: 'CJA', factor: 12, native: false }]);
    expect(tareas.find((t) => t.task_id === paquete.task_id)?.units).toEqual([{ unit: 'PZA', factor: 1, native: true }]);

    expect(await codigo(seg(u['c1']).contar(paquete.task_id, { quantity: 2, unit: 'PAQ' }))).toBe('UNIDAD_SIN_EQUIVALENCIA');
    const r = await seg(u['c1']).contar(caja.task_id, { quantity: 2, unit: 'cja' });
    expect(r.done).toMatchObject({ quantity: 24, unit: 'CJA', unit_factor: 12 });
    const item = (await base.knex('commercial.inventory_count_recounts').where({ id: caja.task_id }).first('item_id')).item_id as string;
    expect((await fila(item)).recount).toMatchObject({ quantity: 24, typed_quantity: 2, unit: 'CJA', unit_factor: 12, unit_factor_source: 'erp_resuelto' });
  });

  it('[ICR.SEG.13] varias unidades en una captura: 1 caja de 12 + 5 piezas = 17 piezas, la nota dice las dos y repetirla no duplica', async () => {
    const w = (await base.knex('commercial.warehouses').where({ id: almacen }).first('kepler_code')) as { kepler_code: string };
    // Una tarea viva con costo de pieza (el testigo de la caja), de quien la tenga.
    let quien: string | null = null;
    let tarea: { task_id: string; sku: string | null } | undefined;
    for (const p of ['c1', 'c2']) {
      const mias = await seg(u[p]).misTareas();
      const { rows: conCosto } = (await base.knex.raw(
        `SELECT btrim(c1) AS sku FROM kepler_ods.kdii WHERE sucursal = ? AND btrim(c1) = ANY(?::text[]) AND NULLIF(regexp_replace(c77::text, '[^0-9.]', '', 'g'), '')::numeric > 0`,
        [w.kepler_code, mias.map((t) => t.sku ?? '')],
      )) as { rows: { sku: string }[] };
      tarea = mias.find((t) => conCosto.some((c) => c.sku === t.sku));
      if (tarea) { quien = p; break; }
    }
    expect(tarea).toBeDefined();
    await base.knex.raw(`UPDATE kepler_ods.kdii SET c80 = 'CJA', c81 = 12, c78 = c77::numeric * 12 WHERE sucursal = ? AND btrim(c1) = ?`, [w.kepler_code, tarea!.sku]);
    const yo = seg(u[quien!]);

    // ⛔ La forma mala se rechaza antes de tocar nada; una unidad sin equivalencia, también.
    await expect(yo.contar(tarea!.task_id, { parts: [{ unit: 'CJA', quantity: 0 }] })).rejects.toThrow('cada parte lleva una cantidad mayor que cero');
    expect(await codigo(yo.contar(tarea!.task_id, { parts: [{ unit: 'CJA', quantity: 1 }, { unit: 'BOLSA', quantity: 2 }] }))).toBe('UNIDAD_SIN_EQUIVALENCIA');

    const r = await yo.contar(tarea!.task_id, { parts: [{ unit: 'cja', quantity: 1 }, { unit: 'PZA', quantity: 5 }] });
    expect(r.done).toMatchObject({ quantity: 17, unit: 'PZA', unit_factor: 1, repeated: false });
    const item = (await base.knex('commercial.inventory_count_recounts').where({ id: tarea!.task_id }).first('item_id', 'note')) as { item_id: string; note: string };
    expect(item.note).toMatch(/contó 1 CJA \+ 5 PZA \(17 PZA\)/);
    expect((await fila(item.item_id)).recount).toMatchObject({ quantity: 17, typed_quantity: 17, unit: 'PZA', unit_factor: 1, unit_factor_source: 'erp_resuelto' });

    // La misma captura dicha de otra forma (17 piezas) es la misma: no duplica. Otra cantidad se rechaza.
    expect((await yo.contar(tarea!.task_id, { quantity: 17 })).done.repeated).toBe(true);
    expect((await yo.contar(tarea!.task_id, { parts: [{ unit: 'CJA', quantity: 1 }, { unit: 'PZA', quantity: 5 }] })).done.repeated).toBe(true);
    expect(await codigo(yo.contar(tarea!.task_id, { parts: [{ unit: 'CJA', quantity: 1 }, { unit: 'PZA', quantity: 6 }] }))).toBe('TAREA_YA_HECHA');
  });

  it('[ICR.SEG.14] el recorrido: tienda antes que bodega, se cuenta por lugar, la tarea cierra con la suma y las paradas no se cuelan en el inventario', async () => {
    await mig('20261218141147_icr_seg_14_paradas_del_recorrido.js').up(base.knex);
    // Una tarea viva de c1 o c2 (la que no usó el caso anterior).
    let quien: string | null = null;
    let tarea: { task_id: string; count_id: string } | undefined;
    for (const p of ['c1', 'c2']) {
      tarea = (await seg(u[p]).misTareas())[0];
      if (tarea) { quien = p; break; }
    }
    expect(tarea).toBeDefined();
    const yo = seg(u[quien!]);
    const madre = (await base.knex('commercial.inventory_count_recounts').where({ id: tarea!.task_id }).first('item_id', 'product_id')) as { item_id: string; product_id: string };

    // El mapa del producto, puesto por la prueba: una ubicación en tienda y otra en bodega. La de bodega lleva un número
    // de recorrido MENOR: el orden no se le pide a `pick_sequence` solo (DS14, tienda primero). Ubicaciones propias, en el
    // pasillo Q: el código se arma con zona, pasillo, rack y nivel (`ck_wh_bins_formato`), así que no se le cambia la zona
    // a una que ya existe.
    const ubicacion = async (zona: 'T' | 'B', rack: number, seq: number): Promise<{ id: string; code: string }> => {
      const code = `${zona}Q${rack}1`;
      const ya = (await base.knex('commercial.warehouse_bins').where({ warehouse_id: almacen, code }).first('id', 'code')) as { id: string; code: string } | undefined;
      if (ya) {
        await base.knex('commercial.warehouse_bins').where({ id: ya.id }).update({ pick_sequence: seq });
        return ya;
      }
      const [b] = (await base.knex('commercial.warehouse_bins')
        .insert({ tenant_id: TENANT, warehouse_id: almacen, code, familia: 'ubicacion', zona, pasillo: 'Q', rack, nivel: 1, estado: 'activa', pick_sequence: seq })
        .returning(['id', 'code'])) as { id: string; code: string }[];
      return b;
    };
    const binT = await ubicacion('T', 91, 500);
    const binB = await ubicacion('B', 91, 5);
    const binOtro = await ubicacion('T', 92, 600);
    await base.knex('commercial.bin_assignments').where({ warehouse_id: almacen, product_id: madre.product_id }).whereNull('deleted_at')
      .update({ deleted_at: base.knex.fn.now(), deleted_by: u['edgar'] });
    for (const b of [binT, binB])
      await base.knex('commercial.bin_assignments').insert({ tenant_id: TENANT, warehouse_id: almacen, product_id: madre.product_id, bin_id: b.id, presentacion: 1, papel: 'exhibicion_tienda' });

    const ruta = await yo.miRecorrido();
    const dondeVa = ruta.steps.flatMap((s) => s.stops.filter((p) => p.task_ids.includes(tarea!.task_id)).map((p) => `${s.key} ${p.bin_code}`));
    expect(dondeVa).toEqual([`T-Q ${binT.code.trim()}`, `B-Q ${binB.code.trim()}`]);
    // DS19: la persona tiene más recorrido que este producto (con unidad en Kepler); si no, la bodega cerraría todo.
    expect(ruta.tasks.filter((t) => t.task_id !== tarea!.task_id && t.unit_base).length, 'otra tarea contable de la persona').toBeGreaterThan(0);

    // ⛔ Con lugar en el mapa, «Lo que no tiene lugar» no aplica.
    expect(await codigo(yo.contarParada(tarea!.task_id, { bin_code: null, quantity: 1 }))).toBe('PARADA_CON_LUGAR');

    const r1 = await yo.contarParada(tarea!.task_id, { bin_code: binT.code, quantity: 3 });
    expect(r1.task).toEqual({ status: 'tomada', quantity: null, pending_stops: [binB.code.trim()] });
    // Doble clic: la misma suma no duplica; otra se rechaza. La captura de un solo golpe ya no se puede mezclar.
    expect((await yo.contarParada(tarea!.task_id, { bin_code: binT.code.toLowerCase(), quantity: 3 })).stop.repeated).toBe(true);
    expect(await codigo(yo.contarParada(tarea!.task_id, { bin_code: binT.code, quantity: 4 }))).toBe('PARADA_YA_CONTADA');
    expect(await codigo(yo.contar(tarea!.task_id, { quantity: 9 }))).toBe('USA_EL_RECORRIDO');

    // «Lo vi en otro lugar» se suma, pero no reemplaza a la bodega.
    const r2 = await yo.contarParada(tarea!.task_id, { bin_code: binOtro.code, quantity: 2 });
    expect(r2.task.pending_stops).toEqual([binB.code.trim()]);

    // DS19 (Edgar, 18-dic): con todas sus ubicaciones contadas, el producto NO cierra mientras la persona tenga recorrido.
    const r3 = await yo.contarParada(tarea!.task_id, { bin_code: binB.code, quantity: 4 });
    expect(r3.task).toEqual({ status: 'tomada', quantity: null, pending_stops: [] });
    expect(r3.route.steps.flatMap((s) => s.stops.flatMap((p) => p.task_ids))).not.toContain(tarea!.task_id);

    // Para que ésta sea su última parada, lo demás de la persona pasa un momento a alguien que no contó nada en el
    // inventario (se devuelve al final). No a la otra contadora: quien contó un producto no lo puede tomar
    // (`ck_inv_recounts_13_ciego`, `excluded_user_ids`).
    const [aparte] = (await base.knex('identity.users')
      .insert({ tenant_id: TENANT, username: `seg14_aparte_${Date.now()}`, nombre: 'SEG14 aparte', password_hash: 'x', role_name: 'admin' })
      .returning('id')) as { id: string }[];
    const suyas = (await base.knex('commercial.inventory_count_recounts')
      .where({ taken_by: u[quien!], status: 'tomada' }).whereIn('list', ['seguimiento_buscar', 'seguimiento_recontar']).whereNot({ id: tarea!.task_id })
      .pluck('id')) as string[];
    if (suyas.length) await base.knex('commercial.inventory_count_recounts').whereIn('id', suyas).update({ taken_by: aparte.id });

    // «Lo vi en otro lugar» DESPUÉS de su última ubicación del mapa (el producto de tienda que aparece en la bodega): se
    // acepta, y como era lo último del recorrido, el producto cierra con la suma de las cuatro paradas.
    const bin4 = await ubicacion('B', 93, 700);
    const bin5 = await ubicacion('B', 94, 800);
    const r4 = await yo.contarParada(tarea!.task_id, { bin_code: bin4.code, quantity: 1 });
    expect(r4.task).toEqual({ status: 'hecha', quantity: 10, pending_stops: [] });
    expect(r4.route.tasks.map((t) => t.task_id)).not.toContain(tarea!.task_id);

    // El testigo, por SQL: la tarea con la suma y Kepler de su última parada (DS18); cuatro paradas sin producto propio.
    const t = (await base.knex('commercial.inventory_count_recounts').where({ id: tarea!.task_id }).first('status', 'quantity', 'qty_factor', 'book_qty', 'note')) as
      { status: string; quantity: string; qty_factor: string; book_qty: string | null; note: string };
    expect([t.status, Number(t.quantity), Number(t.qty_factor)]).toEqual(['hecha', 10, 1]);
    expect(t.book_qty === null ? null : Number(t.book_qty)).toBe((await testigo(madre.item_id)).kepler);
    expect(t.note.split('\n').filter((l) => / contó 3 \S+ \(3 \S+\) en | contó 2 \S+ \(2 \S+\) en | contó 4 \S+ \(4 \S+\) en | contó 1 \S+ \(1 \S+\) en /.test(l))).toHaveLength(4);
    const hijas = (await base.knex('commercial.inventory_count_recounts').where({ parent_id: tarea!.task_id }).select('list', 'item_id', 'status')) as { list: string; item_id: string | null; status: string }[];
    expect(hijas).toHaveLength(4);
    expect(hijas.every((h) => h.list === 'seguimiento_parada' && h.item_id === null && h.status === 'hecha')).toBe(true);

    // Ya cerrada: la misma parada repetida no cambia nada; una nueva se rechaza.
    expect((await yo.contarParada(tarea!.task_id, { bin_code: binB.code, quantity: 4 })).stop.repeated).toBe(true);
    expect(await codigo(yo.contarParada(tarea!.task_id, { bin_code: bin5.code, quantity: 1 }))).toBe('TAREA_YA_HECHA');
    if (suyas.length) await base.knex('commercial.inventory_count_recounts').whereIn('id', suyas).update({ taken_by: u[quien!] });

    // ⛔ Las paradas no entran a lo que lee el inventario: quién contó el producto, y los recuentos del folio que leen
    // la compuerta y el informe (que apartan el seguimiento con SQL_LISTAS_SEGUIMIENTO).
    expect((await seg(u['edgar']).ficha(folio, madre.item_id)).counted_by.map((p) => p.user_id)).not.toContain(u[quien!]);
    const { rows: [fuga] } = (await base.knex.raw(
      `SELECT count(*)::int AS n FROM commercial.inventory_count_recounts WHERE count_id = ? AND list NOT IN (${SQL_LISTAS_SEGUIMIENTO})`,
      [tarea!.count_id],
    )) as { rows: { n: number }[] };
    const { rows: [sinSeguimiento] } = (await base.knex.raw(
      `SELECT count(*)::int AS n FROM commercial.inventory_count_recounts WHERE count_id = ? AND list NOT LIKE 'seguimiento%'`,
      [tarea!.count_id],
    )) as { rows: { n: number }[] };
    expect(fuga.n).toBe(sinSeguimiento.n);
  });

  /**
   * ⭐ Actualizada el 2026-12-28 por **DS20** (Edgar, 27-dic): cuenta cualquiera de la sucursal, así que una
   * tarea «de otra persona» ya no se rechaza — se toma. Lo que sí se rechaza es la de **otra sucursal**, que
   * es un límite más estricto que el de antes. La regla vieja («TAREA_NO_ES_TUYA») quedó sin efecto con el
   * dueño fijo: en 8 Esquinas dejaba 13 de 15 personas mirando trabajo que no podían tocar.
   */
  it('la tarea de otra sucursal y la ubicación que no existe se rechazan; la que existe queda en la ficha', async () => {
    const [deC2] = await seg(u['c2']).misTareas();
    expect(await codigo(seg(u['c1']).contar(deC2.task_id, { quantity: 1 }))).toBe('Ese producto es de otra sucursal.');
    expect(await codigo(seg(u['c2']).contar(deC2.task_id, { quantity: 1, bin_code: 'NO-EXISTE-99' }))).toBe('UBICACION_NO_EXISTE');
    const bin = (await base.knex('commercial.warehouse_bins').where({ warehouse_id: almacen }).first('code')) as { code: string };
    await seg(u['c2']).contar(deC2.task_id, { quantity: 1, bin_code: bin.code.toLowerCase() });
    const item = (await base.knex('commercial.inventory_count_recounts').where({ id: deC2.task_id }).first('item_id')).item_id as string;
    const ficha = await seg(u['edgar']).ficha(folio, item);
    expect(ficha.row.recount?.found_bin).toBe(bin.code);
    expect(ficha.history.some((l) => l.includes('arranque del seguimiento'))).toBe(true);
    expect(ficha.history.some((l) => l.includes(`en ${bin.code.toLowerCase()}`))).toBe(true);
  });

  it('sin poder leer Kepler, la rectificación queda NO MEDIDA, nunca cero, y la bandeja la cuenta aparte', async () => {
    const [t] = await seg(u['c2']).misTareas();
    await base.knex.raw('REVOKE SELECT ON analytics.v_inventory_count_book FROM app_runtime');
    try {
      await seg(u['c2']).contar(t.task_id, { quantity: 0 });
    } finally {
      await base.knex.raw('GRANT SELECT ON analytics.v_inventory_count_book TO app_runtime');
    }
    const item = (await base.knex('commercial.inventory_count_recounts').where({ id: t.task_id }).first('item_id')).item_id as string;
    const f = await fila(item);
    expect(f.recount).toMatchObject({ quantity: 0, kepler_at_recount: null, kepler_read_at: null });
    expect([f.verdict, f.rectification, f.rectification_value]).toEqual([null, null, null]);

    // La bandeja contra un testigo SQL de lo hecho.
    const { rows: [w] } = (await base.knex.raw(
      `SELECT count(*) FILTER (WHERE book_qty IS NOT NULL AND round(quantity - book_qty, 3) = 0)::int AS si,
              count(*) FILTER (WHERE book_qty IS NOT NULL AND round(quantity - book_qty, 3) <> 0)::int AS no,
              count(*) FILTER (WHERE book_qty IS NULL)::int AS nm
         FROM commercial.inventory_count_recounts WHERE count_id = ? AND status = 'hecha' AND list IN ('seguimiento_buscar', 'seguimiento_recontar')`,
      [folio],
    )) as { rows: { si: number; no: number; nm: number }[] };
    const l = (await seg(u['edgar']).bandeja()).lists.find((x) => x.count_id === folio)!;
    expect(l.done).toEqual({ matches: w.si, mismatches: w.no, not_measured: w.nm });
    expect(w.nm).toBe(1);
  });

  /**
   * ⭐ Actualizada el 2026-12-28 por **DS23** (Edgar, 27-dic): **vencer no cierra la lista ni borra lo
   * pendiente.** Antes, al pasar el plazo, la lista terminaba sola, la captura se rechazaba con
   * `LISTA_TERMINADA` y el trabajo quedaba `cancelada`. Eso hizo desaparecer los 135 productos de La Piedad
   * sin que nadie los contara. Ahora la lista vencida sigue abierta y **se puede seguir contando**: lo que
   * cambia es que Prevención la ve en rojo, no que el trabajo se pierda.
   */
  it('[ICR.SEG.17] la lista vencida SIGUE abierta y se puede seguir contando (DS23)', async () => {
    const [t] = await seg(u['c2']).misTareas();
    await base.knex('commercial.inventory_count_followups').where({ count_id: folio }).update({ due_at: base.knex.raw(`now() - interval '1 minute'`) });
    // La captura entra igual: vencer no es cerrar.
    expect(await codigo(seg(u['c2']).contar(t.task_id, { quantity: 1 }))).toBe('NO RECHAZÓ');
    expect(await base.knex('commercial.inventory_count_followups').where({ count_id: folio }).first('status', 'close_reason'))
      .toEqual({ status: 'abierta', close_reason: null });
    // Y lo que queda sigue en la lista de la gente: nadie pierde su trabajo por el reloj.
    expect((await seg(u['c2']).misTareas()).length).toBeGreaterThan(0);
  });
});
