/**
 * ⭐⭐ `[ICR.SEG.2]` **La siembra del seguimiento, contra una base real** (C1 del plan del seguimiento, Edgar
 * 2026-12-09/10: «sí firmo D8, confirmo la regla, empieza C0» → «sigue con C1»).
 *
 * Al cerrar un folio del 13+13, la sucursal recibe la lista de lo que tiene que buscar (lo escrito a cero) y recontar
 * (lo contado una sola vez o quedado como Kepler), sólo de las clases y desde la diferencia que decidió Dirección. Lo
 * que se prueba aquí, con servicios reales sobre una base DESECHABLE:
 *  · sin las respuestas de Dirección, el folio cierra igual y la lista no se siembra, y se dice por qué;
 *  · Dirección contesta por su servicio (`BusinessDefinitionsService`, el mismo de `/admin/definiciones`) y el cierre
 *    siembra; la lista sale de un testigo independiente (SQL sobre la vista del cierre), no del código que siembra;
 *  · sembrar dos veces, o dos a la vez, deja una sola lista;
 *  · quien contó un producto en el inventario no lo recuenta: queda excluido, y la base lo frena aunque se intente;
 *  · dos personas sobre el mismo producto: un solo dueño por producto, y la base frena una segunda tarea;
 *  · una persona que se detiene: sus pendientes pasan a la otra; lo hecho no se toca;
 *  · la lista no termina antes de tiempo, termina sola al contar el último, y vence: lo no contado se cancela;
 *  · el informe y la compuerta del folio no cuentan las tareas del seguimiento.
 *
 * ⚠️ `analytics.v_abc_class` no existe en la base del CI (es del agente O): se crea aquí una tabla con ese nombre y
 * clases conocidas, y se aplican encima las dos migraciones de la vista. ⚠️ La captura del recuento (C2) todavía no
 * existe: la tarea «hecha» se escribe como dato de la prueba, con las reglas de la tabla.
 * ⛔ Sólo base LOCAL (`TP_IT_DB`). Las escrituras del seguimiento se prueban con `app_runtime` (ley 8), no como
 * superusuario.
 */
import { createRequire } from 'node:module';
import { resolve as resolvePath } from 'node:path';
import type { Knex } from 'knex';
import { BusinessDefinitionsService, TenantKnexService, todayMx } from '@megadulces/platform-core';
import { InventoryCountService } from '../inventory-count.service';
import { leerEntradaCompuerta } from '../compuerta/compuerta.sql';
import { leerExtrasDelInforme } from '../informe/informe.lectura';
import { crearBaseDesechable, type BaseDesechable } from '../trece-mas-trece/base-desechable.arnes-it';
import { generarAlmacen, type Almacen } from '../trece-mas-trece/piso';
import { Recuento13Service } from '../trece-mas-trece/recuento13.service';
import { correrEscenario, TENANT, type Escenario, type ResultadoDelPiso } from '../trece-mas-trece/simulador-de-piso.arnes-it';
import {
  DEFINICION_CLASES_ABC,
  DEFINICION_DIFERENCIA_MINIMA,
  DEFINICION_PLAZO_DIAS,
  DEFINICIONES_SEGUIMIENTO,
  LISTA_BUSCAR,
  LISTA_RECONTAR,
  LISTAS_SEGUIMIENTO,
  MOTIVO_VENCIO,
} from './seguimiento';
import { designarPersonas, ErrorDelSeguimiento, sembrarSeguimiento, terminarSiToca } from './seguimiento.db';
import { baseRealDisponible } from '@megadulces/contracts/testing/suite-contra-base-real';

const URL = process.env.TP_IT_DB ?? '';
const suite = baseRealDisponible('la siembra del seguimiento no se ejerce', '[ICR.SEG.2]').medir ? describe : describe.skip;

const mig = (f: string) =>
  createRequire(__filename)(resolvePath(__dirname, '../../../../../../database/migrations-newdb/' + f)) as { up: (k: Knex) => Promise<void> };

// Las reglas que contesta «Dirección» en la prueba: las sugeridas de DS1 a DS3.
const MINIMO = 500;
const CLASES = ['A'];
const DIAS = 7;

// K2: el folio chico de respuesta conocida (todo se confirma). Sirve para «sin respuestas» y para la siembra a la vez.
const ALMACEN_K2: Almacen = {
  anaqueles: [
    { id: 'A001', niveles: [{ nivel: '1', productos: { P00001: 10, P00002: 10, P00004: 10 } }, { nivel: '2', productos: {} }] },
    { id: 'A002', niveles: [{ nivel: '1', productos: { P00003: 12 } }, { nivel: '2', productos: { P00006: 5 } }, { nivel: '3', productos: { P00005: 8 } }] },
  ],
  kepler: { P00001: 10, P00002: 10, P00003: 20, P00004: 14, P00005: 8, P00006: 5, F00001: 7 },
};
const K2: Escenario = {
  id: 'SEG2K2', semilla: 'k2-respuesta-conocida', almacen: ALMACEN_K2, contadores: 1, recontadores: 1,
  conducta: { fijo: { 'A001|1|P00002': 14, 'A001|1|P00004': 18, 'A002|2|P00006': null } },
};
// El folio que deja trabajo: nadie recuenta, así que el cierre «tal cual» escribe a cero lo que nadie encontró (D),
// ajusta lo contado una vez (C0) y deja como Kepler lo que no se puede decidir (CX, DV).
const SIN_RECUENTO: Escenario = {
  id: 'SEG2X', semilla: 'seg2-nadie-reconto',
  almacen: generarAlmacen('almacen-seg2', { anaqueles: 4, niveles: 3, productos: 70, vacios: 0, enDos: 0, keplerDifiere: 5, fantasmas: 3, minimo: 10 }),
  contadores: 2, recontadores: 0, conducta: { errorPorContador: { c1: 1 } },
};

interface Tarea {
  id: string;
  item_id: string;
  list: string;
  status: string;
  taken_by: string | null;
  recounted_by: string | null;
  excluded_user_ids: string[];
  cancel_reason: string | null;
  note: string | null;
}

suite('[ICR.SEG.2] La siembra del seguimiento (servicios reales, base desechable)', { timeout: 60_000 }, () => {
  let base: BaseDesechable;
  let k2: ResultadoDelPiso;
  let x: ResultadoDelPiso;
  let u: Record<string, string>;

  const ctxDe = (userId: string) => ({ requireTenantId: () => TENANT, get: () => ({ tenantId: TENANT, userId, username: 'sim13_seg' }) });
  const recuento = (userId: string) => {
    const tk = new TenantKnexService(base.knex as never, ctxDe(userId) as never);
    const conteo = new InventoryCountService(tk as never, ctxDe(userId) as never, { emitFolioEvent: () => undefined } as never);
    return new Recuento13Service(tk as never, ctxDe(userId) as never, conteo);
  };
  const definiciones = (userId: string) =>
    new BusinessDefinitionsService(new TenantKnexService(base.knex as never, ctxDe(userId) as never) as never, ctxDe(userId) as never);
  /** Como la API: el rol de la app y el tenant en la transacción. */
  const comoApp = <T>(fn: (trx: Knex.Transaction) => Promise<T>) =>
    base.knex.transaction(async (trx) => {
      await trx.raw(`SELECT set_config('app.tenant_id', ?, true)`, [TENANT]);
      await trx.raw('SET LOCAL ROLE app_runtime');
      return fn(trx);
    });
  const tareas = (folio: string) =>
    base.knex('commercial.inventory_count_recounts').where({ count_id: folio }).whereIn('list', [...LISTAS_SEGUIMIENTO])
      .select('id', 'item_id', 'list', 'status', 'taken_by', 'recounted_by', 'excluded_user_ids', 'cancel_reason', 'note') as Promise<Tarea[]>;
  const encabezado = (folio: string) => base.knex('commercial.inventory_count_followups').where({ count_id: folio }).first();
  const rechazo = async (p: Promise<unknown>) => {
    try {
      await p;
      return 'NO RECHAZÓ';
    } catch (e) {
      return (e as { code?: string; constraint?: string }).constraint ?? (e as { code?: string }).code ?? (e as Error).message;
    }
  };
  const vivas = (ts: Tarea[]) => ts.filter((t) => t.status === 'pendiente' || t.status === 'tomada');
  const orden = <T>(a: T[]) => [...a].sort();

  beforeAll(async () => {
    base = await crearBaseDesechable(URL, 'seg2');
    // La clase ABC de prueba y la vista del seguimiento encima (C0 y C1), como en prod.
    await base.knex.raw(`CREATE TABLE analytics.v_abc_class (tenant_id uuid, warehouse_id uuid, product_id uuid, abc_class text)`);
    await base.knex.raw(`GRANT SELECT ON analytics.v_abc_class TO app_runtime`);
    await mig('20261209172648_icr_seg_2_vista_del_seguimiento.js').up(base.knex);
    await mig('20261210092547_icr_seg_2_2_la_vista_lee_la_siembra.js').up(base.knex);

    k2 = await correrEscenario(base.knex, K2);
    x = await correrEscenario(base.knex, SIN_RECUENTO);
    u = x.contexto.usuario;
    for (const f of [k2, x]) {
      await base.knex('commercial.inventory_counts').where({ id: f.contexto.folio }).update({ captain_user_id: f.contexto.usuario['cap'] });
    }
    await recuento(k2.contexto.usuario['cap']).firmarActa(k2.contexto.folio, false);
    // Sin recuentos el acta no cumple: Dirección firma con salvedades.
    await recuento(u['edgar']).firmarActa(x.contexto.folio, true, 'Se cierra sin los recuentos pendientes; lo no recontado queda como Kepler.');

    const folio = x.contexto.folio;
    // Clases conocidas: 1 de cada 9 sin clase, 1 de cada 4 B, el resto A.
    await base.knex.raw(
      `INSERT INTO analytics.v_abc_class (tenant_id, warehouse_id, product_id, abc_class)
       SELECT i.tenant_id, c.warehouse_id, i.product_id, CASE WHEN x.n % 4 = 0 THEN 'B' ELSE 'A' END
         FROM (SELECT id, row_number() OVER (ORDER BY product_id) AS n FROM commercial.inventory_count_items WHERE count_id = ?) x
         JOIN commercial.inventory_count_items i ON i.id = x.id
         JOIN commercial.inventory_counts c ON c.id = i.count_id
        WHERE x.n % 9 <> 0`,
      [folio],
    );
    // Tres productos A que nadie encontró, sin costo en Kepler ni en la ficha: su diferencia no se puede medir y entran
    // igual (DS1). Se quita en la fuente, como un producto real sin costo; el cierre congela lo que lee de ahí.
    const { rows: sinCosto } = (await base.knex.raw(
      `SELECT p.id, p.sku FROM commercial.inventory_count_items i
         JOIN catalog.products p ON p.id = i.product_id
         JOIN analytics.v_abc_class a ON a.product_id = i.product_id AND a.abc_class = 'A'
        WHERE i.count_id = ? AND i.count_1 IS NULL AND i.expected_qty > 0
        ORDER BY p.sku LIMIT 3`,
      [folio],
    )) as { rows: { id: string; sku: string }[] };
    await base.knex('catalog.products').whereIn('id', sinCosto.map((p) => p.id)).update({ cost_base: 0 });
    await base.knex('kepler_ods.kdik').whereIn('c2', sinCosto.map((p) => p.sku)).update({ c16: 0 });
    await base.knex('kepler_ods.kdii').whereIn('c1', sinCosto.map((p) => p.sku)).update({ c77: '0' });
    // «Tal cual» pide la venta después del corte: un ticket de mostrador de un producto que nadie encontró (DV).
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
  }, 300_000);

  afterAll(async () => {
    await base?.destruir();
  }, 60_000);

  it('sin las respuestas de Dirección, el folio cierra igual y la lista no se siembra: se dice por qué', async () => {
    const res = await recuento(k2.contexto.usuario['edgar']).cerrarConAjuste(k2.contexto.folio, true);
    expect(res).toMatchObject({ status: 'reconciled', simulado: false });
    expect(res.seguimiento).toMatchObject({ estado: 'sin_sembrar' });
    expect(res.seguimiento?.estado === 'sin_sembrar' && res.seguimiento.motivo).toContain('Dirección no ha contestado');
    expect(await encabezado(k2.contexto.folio)).toBeUndefined();
    expect(await tareas(k2.contexto.folio)).toEqual([]);
  });

  it('Dirección contesta las tres reglas por su servicio (asigna y contesta, como en /admin/definiciones)', async () => {
    const edgar = u['edgar'];
    const svc = definiciones(edgar);
    const valores: Record<string, unknown> = { [DEFINICION_DIFERENCIA_MINIMA]: MINIMO, [DEFINICION_CLASES_ABC]: CLASES, [DEFINICION_PLAZO_DIAS]: DIAS };
    for (const key of DEFINICIONES_SEGUIMIENTO) {
      const def = (await base.knex('platform.business_definitions').where({ key }).first('id')) as { id: string };
      await svc.actualizar(def.id, { assigned_to: edgar });
      await svc.contestar(def.id, { value: valores[key], valid_from: todayMx(), note: 'Prueba del seguimiento: lo sugerido en DS1 a DS3.' });
    }
    expect(await base.knex('platform.business_definition_answers').count<{ n: string }[]>({ n: '*' }).then((r) => Number(r[0].n))).toBe(3);
  });

  it('al cerrar se siembra: busca lo escrito a cero y recuenta lo contado una vez o quedado como Kepler, sólo A y desde el mínimo', async () => {
    const folio = x.contexto.folio;
    const res = await recuento(u['edgar']).cerrarConAjuste(folio, true, { modo: 'tal_cual' });
    expect(res).toMatchObject({ status: 'reconciled', modo: 'tal_cual' });
    expect(res.seguimiento).toMatchObject({ estado: 'sembrada' });

    // El testigo: la regla de DS1 y DS2 escrita en SQL sobre la vista del cierre, sin el código que siembra.
    const { rows: universo } = (await base.knex.transaction(async (trx) => {
      await trx.raw(`SELECT set_config('app.tenant_id', ?, true)`, [TENANT]);
      return trx.raw(
        `SELECT item_id::text, follow_up_group AS grupo, abc_class AS clase, variance_value::float8 AS valor, counted_by::text[] AS contaron
           FROM commercial.v_inventory_count_followup
          WHERE count_id = ? AND follow_up_group IN ('escrito_a_cero', 'contado_una_vez', 'quedo_como_kepler')`,
        [folio],
      );
    })) as { rows: { item_id: string; grupo: string; clase: string | null; valor: number | null; contaron: string[] | null }[] };
    const entra = universo.filter((r) => r.clase !== null && CLASES.includes(r.clase) && (r.valor === null || r.valor >= MINIMO));
    const esperado = entra.map((r) => `${r.item_id}|${r.grupo === 'escrito_a_cero' ? LISTA_BUSCAR : LISTA_RECONTAR}`);
    // El escenario ejerce cada rama de la regla; si alguna queda vacía, la prueba no prueba esa rama.
    expect(universo.filter((r) => r.clase === 'B').length).toBeGreaterThan(0);
    expect(universo.filter((r) => r.clase === null).length).toBeGreaterThan(0);
    expect(universo.filter((r) => r.clase === 'A' && r.valor !== null && r.valor < MINIMO).length).toBeGreaterThan(0);
    expect(entra.filter((r) => r.valor === null).length).toBeGreaterThan(0);
    expect(entra.filter((r) => r.grupo === 'escrito_a_cero').length).toBeGreaterThan(0);
    expect(entra.filter((r) => r.grupo !== 'escrito_a_cero').length).toBeGreaterThan(0);

    const ts = await tareas(folio);
    expect(orden(ts.map((t) => `${t.item_id}|${t.list}`))).toEqual(orden(esperado));
    expect(ts.every((t) => t.status === 'pendiente' && t.taken_by === null)).toBe(true);
    const s = res.seguimiento as { buscar: number; recontar: number };
    expect([s.buscar, s.recontar]).toEqual([ts.filter((t) => t.list === LISTA_BUSCAR).length, ts.filter((t) => t.list === LISTA_RECONTAR).length]);

    // El encabezado congela las reglas y su origen; vence al final del día, en México, siete días después del cierre.
    const h = await encabezado(folio);
    expect(h).toMatchObject({ status: 'abierta', abc_classes: CLASES, days: DIAS, products_search: s.buscar, products_recount: s.recontar });
    expect(Number(h.min_variance_value)).toBe(MINIMO);
    expect(Object.keys(h.rule_answers).sort()).toEqual([...DEFINICIONES_SEGUIMIENTO].sort());
    const { rows: [v] } = (await base.knex.raw(
      `SELECT to_char(h.due_at AT TIME ZONE 'America/Mexico_City', 'YYYY-MM-DD HH24:MI:SS') AS vence,
              ((c.reconciled_at AT TIME ZONE 'America/Mexico_City')::date + ?::int)::text AS dia
         FROM commercial.inventory_count_followups h JOIN commercial.inventory_counts c ON c.id = h.count_id WHERE h.count_id = ?`,
      [DIAS, folio],
    )) as { rows: { vence: string; dia: string }[] };
    expect(v.vence).toBe(`${v.dia} 23:59:59`);
  });

  it('quien contó un producto en el inventario no lo recuenta: queda excluido, y la base lo frena', async () => {
    const folio = x.contexto.folio;
    const { rows } = (await base.knex.transaction(async (trx) => {
      await trx.raw(`SELECT set_config('app.tenant_id', ?, true)`, [TENANT]);
      return trx.raw(`SELECT item_id::text, counted_by::text[] AS contaron FROM commercial.v_inventory_count_followup WHERE count_id = ?`, [folio]);
    })) as { rows: { item_id: string; contaron: string[] | null }[] };
    const contaron = new Map(rows.map((r) => [r.item_id, orden(r.contaron ?? [])]));
    const ts = await tareas(folio);
    for (const t of ts) expect(orden(t.excluded_user_ids)).toEqual(contaron.get(t.item_id));
    const excluida = ts.find((t) => t.excluded_user_ids.length > 0)!;
    expect(excluida).toBeDefined();
    expect(await rechazo(comoApp((trx) =>
      trx('commercial.inventory_count_recounts').where({ id: excluida.id })
        .update({ status: 'tomada', taken_by: excluida.excluded_user_ids[0], taken_at: trx.raw('clock_timestamp()') })))).toBe('ck_inv_recounts_13_ciego');
  });

  it('dos personas sobre el mismo producto: la base no deja una segunda tarea del seguimiento', async () => {
    const folio = x.contexto.folio;
    const [t] = await tareas(folio);
    expect(await rechazo(comoApp((trx) =>
      trx('commercial.inventory_count_recounts').insert({
        tenant_id: trx.raw('public.current_tenant_id()'), count_id: folio, item_id: t.item_id, list: LISTA_RECONTAR, status: 'pendiente',
        excluded_user_ids: [], note: 'prueba: una segunda tarea del mismo producto',
      })))).toBe('uq_inv_recounts_seg_producto');
  });

  it('sembrar otra vez no duplica, y dos siembras a la vez dejan una sola lista', async () => {
    const folio = x.contexto.folio;
    const antes = (await tareas(folio)).length;
    const otra = await comoApp((trx) => sembrarSeguimiento(trx, folio, u['edgar']));
    expect(otra).toMatchObject({ estado: 'ya_estaba' });
    expect((await tareas(folio)).length).toBe(antes);

    // K2 cerró sin lista; ahora con las reglas, dos siembras a la vez: una siembra, la otra la encuentra.
    const f2 = k2.contexto.folio;
    const ambas = await Promise.all([1, 2].map(() => comoApp((trx) => sembrarSeguimiento(trx, f2, u['edgar']))));
    expect(orden(ambas.map((s) => s.estado))).toEqual(['sembrada', 'ya_estaba']);
    expect(await base.knex('commercial.inventory_count_followups').where({ count_id: f2 }).count<{ n: string }[]>({ n: '*' }).then((r) => Number(r[0].n))).toBe(1);
    // K2 se confirmó entero: no hay nada que buscar ni recontar, y la lista nace terminada.
    expect(await encabezado(f2)).toMatchObject({ status: 'terminada', close_reason: 'sin_productos' });
    expect(await tareas(f2)).toEqual([]);
  });

  it('se reparte entre dos personas: cada producto con un solo dueño, nunca quien lo contó, y la carga pareja', async () => {
    const folio = x.contexto.folio;
    const d = await comoApp((trx) => designarPersonas(trx, folio, [u['c1'], u['c2']], u['edgar'], 'arranque del seguimiento'));
    const ts = await tareas(folio);
    for (const t of ts) {
      expect([u['c1'], u['c2']]).toContain(t.taken_by);
      expect(t.status).toBe('tomada');
      expect(t.excluded_user_ids).not.toContain(t.taken_by);
      expect(t.note).toContain('arranque del seguimiento');
    }
    expect(d.sin_quien).toEqual([]);
    const c1 = ts.filter((t) => t.taken_by === u['c1']).length;
    const c2 = ts.filter((t) => t.taken_by === u['c2']).length;
    expect(c1 + c2).toBe(ts.length);
    expect(Math.abs(c1 - c2)).toBeLessThanOrEqual(1);
    expect(d.carga).toEqual({ [u['c1']]: c1, [u['c2']]: c2 });
    expect((await encabezado(folio)).assignees).toEqual([u['c1'], u['c2']]);
  });

  it('una persona se detiene: sus pendientes pasan a la otra, lo hecho no se toca y lo que la otra contó se queda pendiente', async () => {
    const folio = x.contexto.folio;
    // c1 ya recontó uno (la captura es de C2: aquí es dato de la prueba, con las reglas de la tabla).
    const hecha = (await tareas(folio)).find((t) => t.taken_by === u['c1'])!;
    await comoApp((trx) => trx('commercial.inventory_count_recounts').where({ id: hecha.id })
      .update({ status: 'hecha', recounted_by: u['c1'], recounted_at: trx.raw('clock_timestamp()'), quantity: 3, result: 'encontrado' }));
    const deC2 = new Set((await tareas(folio)).filter((t) => t.taken_by === u['c2']).map((t) => t.id));

    const d = await comoApp((trx) => designarPersonas(trx, folio, [u['c2']], u['edgar'], 'c1 se detuvo'));
    const ts = await tareas(folio);
    expect(ts.find((t) => t.id === hecha.id)).toMatchObject({ status: 'hecha', recounted_by: u['c1'], taken_by: u['c1'] });
    expect(vivas(ts).some((t) => t.taken_by === u['c1'])).toBe(false);
    const queC2Conto = vivas(ts).filter((t) => t.excluded_user_ids.includes(u['c2']));
    expect(queC2Conto.length).toBeGreaterThan(0);
    for (const t of queC2Conto) expect(t).toMatchObject({ status: 'pendiente', taken_by: null });
    expect(orden(d.sin_quien)).toEqual(orden(queC2Conto.map((t) => t.item_id)));
    for (const t of vivas(ts).filter((t) => !t.excluded_user_ids.includes(u['c2']))) expect(t).toMatchObject({ status: 'tomada', taken_by: u['c2'] });
    for (const t of ts.filter((t) => !deC2.has(t.id) && t.id !== hecha.id)) expect(t.note).toContain('c1 se detuvo');

    // c1 vuelve: recibe lo que nadie podía, y c2 conserva lo suyo (no se lo quitan a medio contar).
    const tieneC2 = new Set(vivas(ts).filter((t) => t.taken_by === u['c2']).map((t) => t.id));
    await comoApp((trx) => designarPersonas(trx, folio, [u['c1'], u['c2']], u['edgar'], 'c1 regresó'));
    const despues = await tareas(folio);
    for (const t of despues.filter((t) => tieneC2.has(t.id))) expect(t.taken_by).toBe(u['c2']);
    for (const t of despues.filter((t) => queC2Conto.some((q) => q.id === t.id))) expect(t).toMatchObject({ status: 'tomada', taken_by: u['c1'] });
  });

  it('designar se niega a lo que no se puede, y no cambia nada', async () => {
    const folio = x.contexto.folio;
    const antes = JSON.stringify(await tareas(folio));
    const falla = (personas: string[], motivo = 'prueba') =>
      comoApp((trx) => designarPersonas(trx, folio, personas, u['edgar'], motivo)).then(() => 'NO RECHAZÓ', (e) => (e instanceof ErrorDelSeguimiento ? 'rechazó' : String(e)));
    expect(await falla([])).toBe('rechazó');
    expect(await falla([u['c1'], u['c2'], u['cap']])).toBe('rechazó');
    expect(await falla([u['c1']], ' ')).toBe('rechazó');
    expect(await falla(['00000000-0000-0000-0000-000000000bad'])).toBe('rechazó');
    expect(JSON.stringify(await tareas(folio))).toBe(antes);
    expect(await comoApp((trx) => designarPersonas(trx, k2.contexto.folio, [u['c1']], u['edgar'], 'prueba')).then(() => 'NO RECHAZÓ', (e) => (e as Error).message))
      .toBe('la lista ya terminó');
  });

  /**
   * ⭐ Actualizada el 2026-12-28 por **DS23** (Edgar, 27-dic). Hasta hoy este caso terminaba afirmando que al
   * vencer el plazo la lista se cerraba y lo que nadie contó quedaba `cancelada`. Eso es justo lo que borró de
   * la pantalla los 135 productos de La Piedad. La parte de vencer se movió al caso `[ICR.SEG.17]` de abajo,
   * con la regla nueva; aquí queda lo que no cambió: la lista no termina antes de tiempo y termina sola al
   * contar lo último.
   */
  it('la lista no termina antes de tiempo y termina sola al contar lo último', async () => {
    const folio = x.contexto.folio;
    expect(await comoApp((trx) => terminarSiToca(trx, folio, u['edgar']))).toMatchObject({ estado: 'abierta' });
    expect(await encabezado(folio)).toMatchObject({ status: 'abierta' });

    // Si se contara todo, termina sola (se prueba y se deshace).
    const ROLLBACK = new Error('rollback');
    const alContarTodo = await comoApp(async (trx) => {
      await trx('commercial.inventory_count_recounts').where({ count_id: folio }).whereIn('list', [...LISTAS_SEGUIMIENTO]).where({ status: 'tomada' })
        .update({ status: 'hecha', recounted_by: trx.raw('taken_by'), recounted_at: trx.raw('clock_timestamp()'), quantity: 1, result: 'encontrado' });
      const r = await terminarSiToca(trx, folio, u['edgar']);
      throw Object.assign(ROLLBACK, { r });
    }).catch((e) => (e as { r?: unknown }).r);
    expect(alContarTodo).toMatchObject({ estado: 'terminada', motivo: 'se_conto_todo', canceladas: 0 });
    expect(await encabezado(folio)).toMatchObject({ status: 'abierta' });

    // ⛔ Lo que pasa al vencer vive ahora en el caso [ICR.SEG.17] de abajo: desde DS23, vencer NO cierra
    // la lista ni cancela lo pendiente. Mirarla de nuevo sin haber contado todo la deja igual, abierta.
    expect(await comoApp((trx) => terminarSiToca(trx, folio, u['edgar']))).toMatchObject({ estado: 'abierta' });
    expect(await encabezado(folio)).toMatchObject({ status: 'abierta', close_reason: null });
  });

  /**
   * `[ICR.SEG.17]` **DS23 (Edgar, 2026-12-27): vencer NO borra el trabajo pendiente.**
   *
   * ⛔ El caso: la lista de La Piedad venció con 135 productos y cero capturas, el sistema la cerró sola y
   * los 135 quedaron `cancelada`, fuera de la pantalla, sin que nadie los hubiera mirado. Desde hoy una
   * lista vencida sigue abierta, con todo su trabajo vivo, hasta que una persona decida cerrarla.
   *
   * ⚠️ La prueba de arriba, escrita antes de DS23, afirma lo contrario y por eso está en rojo: espera su
   * actualización. Ésta es la que fija la regla nueva.
   */
  it('[ICR.SEG.17] al vencer, la lista SIGUE abierta y lo pendiente sigue vivo (DS23)', async () => {
    const folio = x.contexto.folio;
    await base.knex('commercial.inventory_count_followups').where({ count_id: folio })
      .update({ status: 'abierta', closed_at: null, closed_by: null, close_reason: null });
    await base.knex('commercial.inventory_count_recounts').where({ count_id: folio }).whereIn('list', [...LISTAS_SEGUIMIENTO])
      .where({ status: 'cancelada' }).update({ status: 'pendiente', cancel_reason: null });
    await base.knex('commercial.inventory_count_followups').where({ count_id: folio })
      .update({ due_at: base.knex.raw(`clock_timestamp() - interval '3 days'`) });

    const antes = vivas(await tareas(folio));
    expect(antes.length).toBeGreaterThan(0);

    const fin = await comoApp((trx) => terminarSiToca(trx, folio, u['edgar']));
    expect(fin).toMatchObject({ estado: 'abierta', vivas: antes.length, vencio: true });

    // ⭐ Lo que mide el caso de La Piedad: ni una sola tarea se canceló, y el encabezado sigue abierto.
    const despues = await tareas(folio);
    expect(vivas(despues).map((t) => t.id).sort()).toEqual(antes.map((t) => t.id).sort());
    expect(despues.filter((t) => t.cancel_reason === MOTIVO_VENCIO).length).toBe(0);
    const h = await encabezado(folio);
    expect(h).toMatchObject({ status: 'abierta', close_reason: null, closed_at: null, closed_by: null });

    // Mirarla otra vez tampoco la cierra: el reloj nunca cierra, sólo una persona o contarlo todo.
    expect(await comoApp((trx) => terminarSiToca(trx, folio, u['edgar']))).toMatchObject({ estado: 'abierta', vencio: true });
  });

  it('el informe y la compuerta del folio no cuentan las tareas del seguimiento', async () => {
    const folio = x.contexto.folio;
    const sinSeg = (await base.knex('commercial.inventory_count_recounts').where({ count_id: folio }).whereNotIn('list', [...LISTAS_SEGUIMIENTO])
      .select('item_id')) as { item_id: string | null }[];
    expect((await tareas(folio)).length).toBeGreaterThan(0);
    const entrada = await base.knex.transaction(async (trx) => {
      await trx.raw(`SELECT set_config('app.tenant_id', ?, true)`, [TENANT]);
      return leerEntradaCompuerta(trx, folio);
    });
    expect(entrada.recuentos).toMatchObject({ medido: true });
    const r = entrada.recuentos as { medido: true; datos: unknown[] };
    const rev = entrada.revisiones_de_sobrante as { medido: true; datos: unknown[] };
    expect(r.datos.length + rev.datos.length).toBe(sinSeg.filter((t) => t.item_id !== null).length);
    const informe = await base.knex.transaction(async (trx) => {
      await trx.raw(`SELECT set_config('app.tenant_id', ?, true)`, [TENANT]);
      return leerExtrasDelInforme(trx, { countId: folio, warehouseId: null, sucursal: null, fechaCorte: null, anterior: null });
    });
    // El testigo tiene que poder dar otro número: con las tareas del seguimiento (una ya hecha y encontrada), los
    // encontrados cambian. Si no cambiaran, esta prueba no distinguiría un informe que las cuenta.
    const encontrados = async (seg: boolean) => Number((await base.knex('commercial.inventory_count_recounts')
      .where({ count_id: folio, result: 'encontrado' })
      .modify((q) => { if (!seg) q.whereNotIn('list', [...LISTAS_SEGUIMIENTO]); })
      .countDistinct<{ n: string }[]>({ n: 'item_id' }))[0].n);
    expect(await encontrados(true)).not.toBe(await encontrados(false));
    expect(informe.recuentos).toMatchObject({
      ok: true,
      datos: { enviados: new Set(sinSeg.map((t) => t.item_id).filter(Boolean)).size, encontrados: await encontrados(false) },
    });
  });
});
