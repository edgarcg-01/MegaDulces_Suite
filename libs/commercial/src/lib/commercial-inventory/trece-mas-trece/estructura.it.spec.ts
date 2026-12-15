/**
 * `[ICR.13+13.O6.C0]` La estructura del 13+13 en la base (migración `20261204163437`): lo que el método
 * prohíbe, la base lo NIEGA. Cada regla escrita como CHECK se rompe a propósito aquí y tiene que dar rojo
 * con el nombre de su restricción (regla 12: un candado sin prueba negativa es una intención).
 *
 * ⛔ Sólo base LOCAL (`TP_IT_DB`), verificada por `system_identifier`; todo dentro de UNA transacción que se
 *    revierte, cada intento en su SAVEPOINT.
 * ⚠️ No se ejerce RLS: la conexión de pruebas es superusuario y lo salta (declarado, no probado aquí).
 */
import { createRequire } from 'node:module';
import { resolve as resolvePath } from 'node:path';
import knexFactory, { type Knex } from 'knex';
import { folioEnEstado } from '../folio-en-estado.arnes-it';
import { baseRealDisponible } from '@megadulces/contracts/testing/suite-contra-base-real';

/* eslint-disable @typescript-eslint/no-explicit-any */

const URL = process.env.TP_IT_DB ?? '';
const SID_PROD = '7688376744939610156';
const M = '00000000-0000-0000-0000-00000000d01c';
const MIG = '../../../../../../database/migrations-newdb/20261204163437_icr_13_13_estructura_cola_acta_y_teorico.js';
const suite = baseRealDisponible('la estructura del 13+13 no se ejerce contra base real: lo que el metodo prohibe, nadie comprueba que la base lo niegue', '[ICR.13+13.O6.C0]').medir ? describe : describe.skip;

const PARAMS = { tolerancia_pct: 0.02, tolerancia_min: 1, muestra_por_ronda: 13, meta: 0.95 };
const cinco = (cambiar?: (c: any[]) => void) => {
  const c = [1, 2, 3, 4, 5].map((numero) => ({ numero, medida: true, cumple: true }));
  cambiar?.(c);
  return JSON.stringify(c);
};

suite('[ICR.13+13.O6.C0] La estructura del 13+13: lo que el método prohíbe, la base lo niega', () => {
  let knex: Knex;
  let trx: Knex.Transaction;
  const U: Record<'c1' | 'c2' | 'r1' | 'sup', string> = {} as never;
  let wh = '';
  let folio = '';
  let item = '';
  let item2 = '';
  let bin = '';
  let n = 0;

  /** Corre `fn` en un SAVEPOINT; devuelve la restricción que la negó (o null si pasó). */
  async function intento(fn: () => Promise<unknown>): Promise<string | null> {
    const sp = `sp_${++n}`;
    await trx.raw(`SAVEPOINT ${sp}`);
    try {
      await fn();
      await trx.raw(`RELEASE SAVEPOINT ${sp}`);
      return null;
    } catch (e) {
      await trx.raw(`ROLLBACK TO SAVEPOINT ${sp}`);
      const x = e as { constraint?: string; message?: string };
      return x.constraint ?? String(x.message);
    }
  }
  const tarea = (o: Record<string, unknown>) => trx('commercial.inventory_count_recounts').insert({ tenant_id: M, count_id: folio, ...o }).returning('id');
  const acta = (o: Record<string, unknown>) =>
    trx('commercial.inventory_count_coverage_acts').insert({ tenant_id: M, count_id: folio, pass: 1, signed_by: U.sup, read_at: trx.fn.now(), gate: '{}', method: 'trece_mas_trece', ...o });
  /** `[ICR.R3b]` Nace contando y llega a su estado por el mapa (un folio que nace cancelado lo rechaza la base). El ritmo
   *  «mensual» lo separa del folio contando del almacén (uno abierto por almacén y ritmo). Un CHECK que falla, falla al nacer. */
  const nuevoFolio = async (o: Record<string, unknown>) =>
    [{ id: await folioEnEstado(trx, { tenant_id: M, warehouse_id: wh, folio: `T13-${++n}-${Date.now()}`, type: 'full', status: 'cancelled', ...(o.status ? {} : { ritmo: 'mensual' }), ...o }) }];

  beforeAll(async () => {
    knex = knexFactory({ client: 'pg', connection: URL, pool: { min: 1, max: 1 } });
    const { rows } = await knex.raw('SELECT system_identifier::text AS sid FROM pg_control_system()');
    if (rows[0].sid === SID_PROD) throw new Error('⛔ TP_IT_DB apunta a PRODUCCIÓN. Abortado.');
    trx = await knex.transaction();
    await trx.raw(`SELECT set_config('app.tenant_id', ?, true)`, [M]);
    // La migración, dentro de la transacción si a la base le falta (se revierte con ella).
    if (!(await trx.schema.withSchema('commercial').hasColumn('inventory_counts', 'method'))) {
      const m = createRequire(__filename)(resolvePath(__dirname, MIG)) as { up: (k: Knex) => Promise<void> };
      await m.up(trx);
    }
    const s = Date.now().toString(36);
    for (const p of ['c1', 'c2', 'r1', 'sup'] as (keyof typeof U)[]) {
      const [u] = await trx('identity.users').insert({ tenant_id: M, username: `t13_${p}_${s}`, nombre: `T13 ${p}`, password_hash: 'x', role_name: 'admin', activo: true }).returning('id');
      U[p] = u.id;
    }
    const [w] = await trx('commercial.warehouses').insert({ tenant_id: M, code: `T13-${s}`.slice(0, 20), name: `T13 ${s}` }).returning('id');
    wh = w.id;
    const [b] = await trx('commercial.warehouse_bins')
      .insert({ tenant_id: M, warehouse_id: wh, code: 'TA011', familia: 'ubicacion', zona: 'T', pasillo: 'A', rack: 1, nivel: 1, estado: 'activa' })
      .returning('id');
    bin = b.id;
    const [f] = await nuevoFolio({ method: 'trece_mas_trece', method_params: JSON.stringify(PARAMS), sample_seed: 'semilla-prueba', blind_double_count: false, status: 'counting' });
    folio = f.id;
    const [i1] = await trx('commercial.inventory_count_items').insert({ tenant_id: M, count_id: folio, expected_qty: 10 }).returning('id');
    const [i2] = await trx('commercial.inventory_count_items').insert({ tenant_id: M, count_id: folio, expected_qty: 5 }).returning('id');
    item = i1.id;
    item2 = i2.id;
  }, 60_000);

  afterAll(async () => {
    if (trx && !trx.isCompleted()) await trx.rollback();
    if (knex) await knex.destroy();
  });

  describe('el folio', () => {
    it('un folio sin método es «dos_vueltas» (lo de hoy no cambia)', async () => {
      const [f] = await nuevoFolio({});
      const r = await trx('commercial.inventory_counts').where({ id: f.id }).first('method');
      expect(r.method).toBe('dos_vueltas');
    });
    it('un 13+13 es de UNA vuelta ciega: con doble conteo se niega', async () => {
      expect(await intento(() => nuevoFolio({ method: 'trece_mas_trece', method_params: JSON.stringify(PARAMS), sample_seed: 's', blind_double_count: true }))).toBe('ck_inv_counts_13_13');
    });
    it('un 13+13 sin semilla registrada o sin parámetros se niega', async () => {
      expect(await intento(() => nuevoFolio({ method: 'trece_mas_trece', method_params: JSON.stringify(PARAMS), blind_double_count: false }))).toBe('ck_inv_counts_13_13');
      expect(await intento(() => nuevoFolio({ method: 'trece_mas_trece', method_params: JSON.stringify(PARAMS), sample_seed: '  ', blind_double_count: false }))).toBe('ck_inv_counts_13_13');
      expect(await intento(() => nuevoFolio({ method: 'trece_mas_trece', sample_seed: 's', blind_double_count: false }))).toBe('ck_inv_counts_13_13');
    });
    it('un método que no existe se niega; una pausa sin motivo, también', async () => {
      expect(await intento(() => nuevoFolio({ method: 'tres_vueltas' }))).toBe('ck_inv_counts_method');
      expect(await intento(() => trx('commercial.inventory_counts').where({ id: folio }).update({ paused_until: trx.fn.now() }))).toBe('ck_inv_counts_pausa');
      expect(await intento(() => trx('commercial.inventory_counts').where({ id: folio }).update({ paused_until: trx.fn.now(), paused_reason: 'alto temprano: 4 de 5 escalaron' }))).toBeNull();
    });
  });

  describe('la cola de recuento ciego', () => {
    it('una tarea nace pendiente, sin resultado ni persona', async () => {
      expect(await intento(() => tarea({ list: 'dirigido', item_id: item, status: 'pendiente', excluded_user_ids: [U.c1] }))).toBeNull();
    });
    it('una tarea del 13+13 sin estado se niega', async () => {
      expect(await intento(() => tarea({ list: 'busqueda', item_id: item2 }))).toBe('ck_inv_recounts_13_status');
    });
    it('⛔ regla 5: quien contó no la toma ni la hace', async () => {
      expect(await intento(() => tarea({ list: 'busqueda', item_id: item2, status: 'tomada', taken_by: U.c1, taken_at: trx.fn.now(), excluded_user_ids: [U.c1] }))).toBe('ck_inv_recounts_13_ciego');
      expect(
        await intento(() => tarea({ list: 'busqueda', item_id: item2, status: 'hecha', quantity: 0, result: 'no_esta', recounted_by: U.c2, recounted_at: trx.fn.now(), excluded_user_ids: [U.c1, U.c2] })),
      ).toBe('ck_inv_recounts_13_ciego');
      // Control: la hace alguien que no la contó.
      expect(
        await intento(() => tarea({ list: 'busqueda', item_id: item2, status: 'hecha', quantity: 0, result: 'no_esta', recounted_by: U.r1, recounted_at: trx.fn.now(), excluded_user_ids: [U.c1, U.c2] })),
      ).toBeNull();
    });
    it('hecha sin cantidad, tomada sin quién y cancelada sin motivo se niegan (un NULL no pasa)', async () => {
      expect(await intento(() => tarea({ list: 'tercer_conteo', item_id: item, status: 'hecha', recounted_by: U.sup, recounted_at: trx.fn.now() }))).toBe('ck_inv_recounts_13_cantidad');
      expect(await intento(() => tarea({ list: 'tercer_conteo', item_id: item, status: 'tomada' }))).toBe('ck_inv_recounts_13_tomada');
      expect(await intento(() => tarea({ list: 'tercer_conteo', item_id: item, status: 'cancelada' }))).toBe('ck_inv_recounts_13_cancelada');
      expect(await intento(() => tarea({ list: 'tercer_conteo', item_id: item, status: 'cancelada', cancel_reason: '  ' }))).toBe('ck_inv_recounts_13_cancelada');
      expect(await intento(() => tarea({ list: 'tercer_conteo', item_id: item, status: 'hecha', quantity: -1, recounted_by: U.sup, recounted_at: trx.fn.now() }))).toBe('ck_inv_recounts_13_cantidad_pos');
    });
    it('una sola tarea VIVA por producto: la segunda se niega; hecha la primera, la siguiente entra', async () => {
      // Ya hay un dirigido pendiente de `item` (primera prueba).
      expect(await intento(() => tarea({ list: 'dirigido', item_id: item, status: 'pendiente' }))).toBe('uq_inv_recounts_13_viva_producto');
      // `[ICR.R3b]` Por el mapa: se toma y se hace (de «pendiente» a «hecha» de un salto la base lo rechaza).
      const viva = () => trx('commercial.inventory_count_recounts').where({ count_id: folio, list: 'dirigido', item_id: item, status: 'pendiente' });
      await viva().update({ status: 'tomada', taken_by: U.r1, taken_at: trx.fn.now() });
      await trx('commercial.inventory_count_recounts').where({ count_id: folio, list: 'dirigido', item_id: item, status: 'tomada' }).update({ status: 'hecha', quantity: 9, recounted_by: U.r1, recounted_at: trx.fn.now() });
      expect(await intento(() => tarea({ list: 'dirigido', item_id: item, status: 'pendiente' }))).toBeNull();
    });
    it('la forma de cada tipo: muestra con ronda, de quién y renglón; barrido con anaquel; hallazgo con su barrido', async () => {
      expect(await intento(() => tarea({ list: 'muestra', item_id: item, bin_id: bin, reviewed_user_id: U.c1, status: 'pendiente' }))).toBe('ck_inv_recounts_13_forma');
      expect(await intento(() => tarea({ list: 'muestra', item_id: item, bin_id: bin, sample_round: 3, reviewed_user_id: U.c1, status: 'pendiente' }))).toBe('ck_inv_recounts_13_forma');
      expect(await intento(() => tarea({ list: 'muestra', item_id: item, bin_id: bin, sample_round: 1, reviewed_user_id: U.c1, status: 'pendiente', excluded_user_ids: [U.c1] }))).toBeNull();
      expect(await intento(() => tarea({ list: 'barrido', status: 'pendiente' }))).toBe('ck_inv_recounts_13_forma');
      const [padre] = await tarea({ list: 'barrido', aisle_id: bin, status: 'pendiente', excluded_user_ids: [U.c1] });
      expect(await intento(() => tarea({ list: 'barrido_hallazgo', item_id: item2, bin_id: bin, status: 'hecha', quantity: 4, recounted_by: U.r1, recounted_at: trx.fn.now() }))).toBe('ck_inv_recounts_13_forma');
      expect(await intento(() => tarea({ list: 'barrido_hallazgo', parent_id: padre.id, item_id: item2, bin_id: bin, status: 'hecha', quantity: 4, recounted_by: U.r1, recounted_at: trx.fn.now() }))).toBeNull();
    });
    it('⛔ el nivel declarado vacío también se muestrea (sin producto), y no admite DOS tareas vivas: un NULL no se cuela por el índice', async () => {
      // El modelo sortea renglones vacíos (anexo, paso 4.1). Sin COALESCE en el índice, dos NULL no chocarían.
      const vacio = { list: 'muestra', item_id: null, bin_id: bin, sample_round: 1, reviewed_user_id: U.c2, status: 'pendiente', excluded_user_ids: [U.c2] };
      expect(await intento(() => tarea(vacio))).toBeNull();
      expect(await intento(() => tarea(vacio))).toBe('uq_inv_recounts_13_viva_renglon');
      expect(await intento(() => tarea({ list: 'muestra', item_id: null, bin_id: null, sample_round: 1, reviewed_user_id: U.c2, status: 'pendiente' }))).toBe('ck_inv_recounts_13_forma');
    });
    it('lo de hoy sigue igual: un recuento «pasan_a_cero» sin resultado o sin quién se niega', async () => {
      expect(await intento(() => tarea({ list: 'pasan_a_cero', item_id: item, recounted_by: U.r1 }))).toBe('ck_inv_recounts_legado');
      expect(await intento(() => tarea({ list: 'pasan_a_cero', item_id: item, result: 'no_esta' }))).toBe('ck_inv_recounts_legado');
      expect(await intento(() => tarea({ list: 'pasan_a_cero', result: 'no_esta', recounted_by: U.r1 }))).toBe('ck_inv_recounts_legado');
      expect(await intento(() => tarea({ list: 'pasan_a_cero', item_id: item, result: 'no_esta', recounted_by: U.r1 }))).toBeNull();
      expect(await intento(() => tarea({ list: 'inventada', item_id: item, status: 'pendiente', result: 'no_esta', recounted_by: U.r1 }))).toBe('ck_inv_recounts_list');
    });
  });

  describe('el acta', () => {
    it('⛔ regla 8: «cumple» con la exactitud bajo la meta se niega', async () => {
      expect(await intento(() => acta({ cumple: true, exactitud_medida: true, exactitud_inferior: 0.94, exactitud_meta: 0.95, conditions: cinco() }))).toBe('ck_inv_acts_cumple');
    });
    it('⛔ regla 8: «cumple» con una condición sin medir, o sin cumplir, o sin la exactitud medida, se niega', async () => {
      expect(await intento(() => acta({ cumple: true, exactitud_medida: true, exactitud_inferior: 0.97, exactitud_meta: 0.95, conditions: cinco((c) => (c[2].medida = false)) }))).toBe('ck_inv_acts_cumple');
      expect(await intento(() => acta({ cumple: true, exactitud_medida: true, exactitud_inferior: 0.97, exactitud_meta: 0.95, conditions: cinco((c) => (c[4].cumple = false)) }))).toBe('ck_inv_acts_cumple');
      expect(await intento(() => acta({ cumple: true, exactitud_medida: false, exactitud_inferior: 0.97, exactitud_meta: 0.95, conditions: cinco() }))).toBe('ck_inv_acts_cumple');
      expect(await intento(() => acta({ cumple: true, exactitud_medida: true, exactitud_meta: 0.95, conditions: cinco() }))).toBe('ck_inv_acts_cumple');
    });
    it('un acta 13+13 con cuatro condiciones, o sin decir si cumple, se niega', async () => {
      expect(await intento(() => acta({ cumple: false, forced_reason: 'motivo suficientemente largo', exactitud_medida: false, exactitud_meta: 0.95, conditions: JSON.stringify([1, 2, 3, 4].map((numero) => ({ numero, medida: true, cumple: true }))) }))).toBe('ck_inv_acts_13_13');
      expect(await intento(() => acta({ exactitud_medida: true, exactitud_inferior: 0.97, exactitud_meta: 0.95, conditions: cinco() }))).toBe('ck_inv_acts_13_13');
    });
    it('una firma forzada sin motivo (o con menos de 10 caracteres) se niega', async () => {
      const base = { cumple: false, exactitud_medida: true, exactitud_inferior: 0.9, exactitud_meta: 0.95, conditions: cinco((c) => (c[2].cumple = false)) };
      expect(await intento(() => acta(base))).toBe('ck_inv_acts_forzada');
      expect(await intento(() => acta({ ...base, forced_reason: 'muy corto' }))).toBe('ck_inv_acts_forzada');
    });
    it('el acta que cumple de verdad entra, y una segunda acta 13+13 del mismo folio se niega', async () => {
      expect(await intento(() => acta({ cumple: true, exactitud_medida: true, exactitud_inferior: 0.951, exactitud_meta: 0.95, conditions: cinco() }))).toBeNull();
      expect(await intento(() => acta({ cumple: false, forced_reason: 'segunda firma del mismo folio', exactitud_medida: true, exactitud_inferior: 0.9, exactitud_meta: 0.95, conditions: cinco() }))).toBe('uq_inv_acts_13_13');
    });
  });

  describe('personas y teórico', () => {
    it('el recontador de fuera es un rol; uno inventado se niega', async () => {
      expect(await intento(() => trx('commercial.inventory_count_assignments').insert({ tenant_id: M, count_id: folio, user_id: U.r1, assignment_role: 'recounter' }))).toBeNull();
      expect(await intento(() => trx('commercial.inventory_count_assignments').insert({ tenant_id: M, count_id: folio, user_id: U.r1, assignment_role: 'auditor' }))).toBe('commercial_inv_assign_role_valid');
    });
    it('sólo un CONTADOR termina su trabajo (de ahí sale su muestra); un recontador terminado se niega', async () => {
      expect(await intento(() => trx('commercial.inventory_count_assignments').insert({ tenant_id: M, count_id: folio, user_id: U.r1, assignment_role: 'counter', work_finished_at: trx.fn.now() }))).toBeNull();
      expect(await intento(() => trx('commercial.inventory_count_assignments').insert({ tenant_id: M, count_id: folio, user_id: U.r1, assignment_role: 'recounter', work_finished_at: trx.fn.now() }))).toBe('ck_inv_assign_termino');
    });
    it('quién vio el teórico queda escrito, con de dónde lo vio', async () => {
      expect(await intento(() => trx('commercial.inventory_count_book_views').insert({ tenant_id: M, count_id: folio, product_id: null, user_id: U.sup, source: 'revision del supervisor' }))).toBeNull();
      expect(await intento(() => trx('commercial.inventory_count_book_views').insert({ tenant_id: M, count_id: folio, user_id: U.sup, source: ' ' }))).toBe('ck_inv_book_views_source');
    });
  });
});
