/**
 * ⭐⭐ `[ICR.R3a]` — **El estado del folio y de sus recuentos deja rastro** (ley 3, D23–D29), contra Postgres real, en
 * una transacción que se revierte.
 *
 * Medido en prod el 2026-12-11: ningún historial de estados; ocho caminos escriben el estado del folio sin método
 * común; `reconcile()` acepta un folio que todavía se cuenta. R3a OBSERVA: anota cada cambio y marca el que cae fuera
 * del mapa. No rechaza nada todavía (eso es R3b).
 *
 *  A. El folio (`commercial.inventory_counts`):
 *     1. abrir y cancelar por el servicio dejan su rastro, dentro del mapa, con quién;
 *     2. ⛔ un folio que pasa de «contando» a «conciliado» no pasa: desde R3b la base lo rechaza (D25, D29);
 *     3. CONTROL: un UPDATE que no cambia el estado no deja rastro;
 *     4. lo que declara el método (`app.actor`, `app.reason`) gana sobre lo que trae la fila;
 *     5. CONTROL del instrumento: sin el disparador, el cambio no deja rastro (la prueba 1 distingue).
 *  B. Los recuentos (`commercial.inventory_count_recounts`):
 *     6. nace, se toma, se suelta, se toma y se hace: todo dentro del mapa; cancelar anota su motivo;
 *     7. ⛔ «hecha» → «pendiente» no pasa: la base lo rechaza (R3b).
 *  C. Con el rol de la app (`app_runtime`), no como superusuario (ley 8):
 *     8. el cambio de estado pasa y deja su rastro; ⛔ el rastro no se puede editar ni borrar;
 *     9. ⛔ con otro tenant en la sesión, el rastro de éste no se ve.
 *
 * ⛔ Sólo base LOCAL (`TP_IT_DB`), verificada por `system_identifier`. Sin la variable se salta y lo DICE.
 */
import { createRequire } from 'node:module';
import { resolve as resolvePath } from 'node:path';
import knexFactory, { type Knex } from 'knex';
import { InventoryCountService } from './inventory-count.service';
import { asegurarVistasDelCorte } from './libro-del-corte.arnes-it';

/* eslint-disable @typescript-eslint/no-explicit-any */

const URL = process.env.TP_IT_DB ?? '';
const SID_PROD = '7688376744939610156';
const M = '00000000-0000-0000-0000-00000000d01c';
const OTRO = '00000000-0000-0000-0000-0000000000ff';
const MIG = (f: string) => `../../../../../database/migrations-newdb/${f}`;
const local = /@(localhost|127\.0\.0\.1):\d+\//.test(URL);
const suite = URL && local ? describe : describe.skip;
if (!URL) console.log('[ICR.R3a] NO MEDIDO: sin TP_IT_DB el rastro de estados no se ejerce contra base real.');

async function migUp(rel: string, k: Knex): Promise<void> {
  const m = createRequire(__filename)(resolvePath(__dirname, rel)) as { up: (k: Knex) => Promise<void> };
  await m.up(k);
}

suite('[ICR.R3a] el estado del folio deja rastro (Postgres real, transacción revertida)', () => {
  let knex: Knex;
  let trx: Knex.Transaction;
  let n = 0;
  const s = () => `${(++n).toString(36)}${Math.random().toString(36).slice(2, 6)}`.toUpperCase();
  const U: Record<string, string> = {};

  const tk = {
    run: <T>(fn: (t: Knex.Transaction) => Promise<T>) =>
      trx.transaction(async (sp) => {
        await sp.raw(`SELECT set_config('app.tenant_id', ?, true)`, [M]);
        return fn(sp);
      }),
  };
  const ctx = (uid: string) => ({ requireTenantId: () => M, get: () => ({ tenantId: M, userId: uid, username: 'icr-r3a' }) });
  const conteo = (p: string) => new InventoryCountService(tk as never, ctx(U[p]) as never, { emitFolioEvent: () => undefined } as never);

  const rastro = (id: string, k: Knex | Knex.Transaction = trx) =>
    k('analytics.state_transitions').where({ entity_id: id }).orderBy('id')
      .select('machine', 'from_status', 'to_status', 'in_map', 'actor', 'actor_source', 'reason');
  const pares = async (id: string) => (await rastro(id)).map((r: any) => `${r.from_status ?? '∅'}→${r.to_status}${r.in_map ? '' : ' (fuera)'}`);

  let marca = '';
  /** Un folio abierto en un almacén propio: sólo puede haber un folio abierto por almacén. */
  async function folioAbierto(): Promise<string> {
    const k = s();
    const kc = `R3${k}`.slice(0, 10);
    const [w] = await trx('commercial.warehouses').insert({ tenant_id: M, code: `R3A-${k}`, name: `ICR.R3a ${k}`, kepler_code: kc }).returning('id');
    const sku = `R3${s()}`.slice(0, 20);
    await trx('catalog.products').insert({ tenant_id: M, brand_id: marca, nombre: `ICR.R3a ${sku}`, sku });
    await trx('kepler_ods.kdil').insert({ sucursal: kc, c1: kc, c2: 0, c3: sku, c4: 7, c8: 0, c9: 0, c6: trx.fn.now(), c7: trx.fn.now() });
    await trx('kepler_ods.kdii').insert({ sucursal: kc, c1: sku, c11: 'PZA', c83: 'CJA', c84: 24, c77: '10', c79: 240 });
    return (await conteo('sup').openCount({ warehouse_id: w.id, type: 'full', blind_double_count: false, recount_threshold_pct: 0, recount_threshold_ack: true } as never)).id as string;
  }

  beforeAll(async () => {
    knex = knexFactory({ client: 'pg', connection: URL, pool: { min: 1, max: 1 } });
    const { rows } = await knex.raw('SELECT system_identifier::text AS sid FROM pg_control_system()');
    if (rows[0].sid === SID_PROD) throw new Error('⛔ TP_IT_DB apunta a PRODUCCIÓN. Abortado.');
    trx = await knex.transaction();
    await trx.raw(`SELECT set_config('app.tenant_id', ?, true)`, [M]);
    // Sin la tabla, o con el mapa vacío para este tenant (la base nació antes que el tenant): se corre la migración,
    // que es idempotente y siembra el mapa de cada tenant que exista.
    const hayRastro = (await trx.raw(`SELECT to_regclass('analytics.state_transitions') AS t`)).rows[0].t;
    const hayMapa = hayRastro
      ? Number((await trx.raw(`SELECT count(*) AS n FROM analytics.state_machine_transitions WHERE tenant_id = ?`, [M])).rows[0].n) > 0
      : false;
    if (!hayRastro || !hayMapa) await migUp(MIG('20261211132045_icr_r3a_el_estado_del_folio_deja_rastro.js'), trx);
    // R3b (D29): el mismo disparador rechaza lo que cae fuera del mapa. CREATE OR REPLACE, dentro de la transacción revertida.
    await migUp(MIG('20261214104058_icr_r3b_el_mapa_del_estado_frena.js'), trx);
    await asegurarVistasDelCorte(trx);
    for (const p of ['sup', 'ana', 'c1']) {
      const [u] = await trx('identity.users').insert({ tenant_id: M, username: `r3a_${p}_${s().toLowerCase()}`, nombre: `R3a ${p}`, password_hash: 'x', role_name: 'admin' }).returning('id');
      U[p] = u.id;
    }
    const [b] = await trx('catalog.brands').insert({ tenant_id: M, nombre: 'ICR.R3a marca' }).returning('id');
    marca = b.id as string;
  }, 120_000);

  afterAll(async () => {
    if (trx && !trx.isCompleted()) await trx.rollback();
    if (knex) await knex.destroy();
  });

  // ── A. El folio ───────────────────────────────────────────────────────────────────────────────────────────
  describe('A · el folio', () => {
    it('1 · abrir y cancelar por el servicio dejan su rastro, dentro del mapa, con quién', async () => {
      const f = await folioAbierto();
      await conteo('sup').cancel(f, 'ICR.R3a prueba de rastro');
      expect(await pares(f)).toEqual(['∅→counting', 'counting→cancelled']);
      const r = await rastro(f);
      expect(r[0]).toMatchObject({ machine: 'inventory_count', actor: U.sup, actor_source: 'created_by' });
    });

    it('2 · ⛔ «contando» → «conciliado» no pasa: desde R3b la base lo rechaza (D25: conciliar exige el estado correcto)', async () => {
      const f = await folioAbierto();
      // Desde R3b (D29) lo que cae fuera del mapa no ocurre: el rechazo va en un savepoint para que la prueba siga.
      const e = await trx.transaction((sp) => sp.raw(`UPDATE commercial.inventory_counts SET status = 'reconciled' WHERE id = ?`, [f])).then(() => null, (x) => x);
      expect([e?.code, String(e?.message).includes('FUERA_DEL_MAPA')]).toEqual(['23514', true]);
      expect(await pares(f)).toEqual(['∅→counting']);
    });

    it('3 · CONTROL: un UPDATE que no cambia el estado no deja rastro', async () => {
      const f = await folioAbierto();
      await trx.raw(`UPDATE commercial.inventory_counts SET status = status, notes = 'x' WHERE id = ?`, [f]);
      expect(await pares(f)).toEqual(['∅→counting']);
    });

    it('4 · lo que declara el método (app.actor, app.reason) gana sobre lo que trae la fila', async () => {
      const f = await folioAbierto();
      await trx.transaction(async (sp) => {
        await sp.raw(`SELECT set_config('app.actor', ?, true), set_config('app.reason', 'se reinició el inventario', true)`, [U.c1]);
        await sp.raw(`UPDATE commercial.inventory_counts SET status = 'cancelled', updated_by = ? WHERE id = ?`, [U.sup, f]);
      });
      // ⚠️ set_config(…, true) dura hasta el final de la transacción de AFUERA, no del savepoint: se limpia.
      await trx.raw(`SELECT set_config('app.actor', '', true), set_config('app.reason', '', true)`);
      const r = await rastro(f);
      expect(r[1]).toMatchObject({ to_status: 'cancelled', in_map: true, actor: U.c1, actor_source: 'app.actor', reason: 'se reinició el inventario' });
    });

    it('5 · CONTROL del instrumento: sin el disparador, el cambio NO deja rastro (la prueba 1 distingue)', async () => {
      const f = await folioAbierto();
      let sinDisparador = -1;
      await trx.transaction(async (sp) => {
        await sp.raw(`DROP TRIGGER trg_state_transitions ON commercial.inventory_counts`);
        await sp.raw(`UPDATE commercial.inventory_counts SET status = 'cancelled' WHERE id = ?`, [f]);
        sinDisparador = (await rastro(f, sp)).length;
        throw new Error('REVERTIR');
      }).catch((e) => { if (!String(e?.message).includes('REVERTIR')) throw e; });
      expect(sinDisparador).toBe(1); // sólo el ∅→counting de antes: el cambio a «cancelled» no dejó rastro
      expect(await trx.raw(`SELECT count(*)::int n FROM pg_trigger WHERE tgname = 'trg_state_transitions'`).then((x) => x.rows[0].n)).toBe(2);
    });
  });

  // ── B. Los recuentos ──────────────────────────────────────────────────────────────────────────────────────
  describe('B · los recuentos', () => {
    let folio = '';
    let item = '';
    const tarea = async (): Promise<string> => {
      const [t] = await trx('commercial.inventory_count_recounts')
        .insert({ tenant_id: M, count_id: folio, list: 'dirigido', item_id: item, status: 'pendiente', created_by: U.sup })
        .returning('id');
      return t.id as string;
    };
    const mover = (id: string, cambios: Record<string, unknown>) => trx('commercial.inventory_count_recounts').where({ id }).update(cambios);

    beforeAll(async () => {
      folio = await folioAbierto();
      item = (await trx('commercial.inventory_count_items').where({ count_id: folio }).first('id')).id;
    });

    it('6 · nace, se toma, se suelta, se toma y se hace: todo dentro del mapa; cancelar anota su motivo', async () => {
      const t = await tarea();
      await mover(t, { status: 'tomada', taken_by: U.c1, taken_at: trx.fn.now() });
      await mover(t, { status: 'pendiente', taken_by: null, taken_at: null });
      await mover(t, { status: 'tomada', taken_by: U.c1, taken_at: trx.fn.now(), updated_by: U.c1 });
      await mover(t, { status: 'hecha', quantity: 3, recounted_by: U.c1, recounted_at: trx.fn.now() });
      expect(await pares(t)).toEqual(['∅→pendiente', 'pendiente→tomada', 'tomada→pendiente', 'pendiente→tomada', 'tomada→hecha']);
      const r = await rastro(t);
      expect(r[3]).toMatchObject({ actor: U.c1, actor_source: 'updated_by' });
      // ⛔ El updated_by que NO cambió en ese UPDATE no se toma como el autor (VP.3.1: la columna vieja miente).
      expect(r[4]).toMatchObject({ actor: null, actor_source: null });

      const t2 = await tarea();
      await mover(t2, { status: 'cancelada', cancel_reason: 'el folio se cerró' });
      expect((await rastro(t2))[1]).toMatchObject({ from_status: 'pendiente', to_status: 'cancelada', in_map: true, reason: 'el folio se cerró' });
    });

    it('7 · ⛔ «hecha» → «pendiente» no pasa: la base lo rechaza (R3b)', async () => {
      const t = await tarea();
      await mover(t, { status: 'tomada', taken_by: U.c1, taken_at: trx.fn.now() });
      await mover(t, { status: 'hecha', quantity: 1, recounted_by: U.c1, recounted_at: trx.fn.now() });
      const e = await trx.transaction((sp) => sp('commercial.inventory_count_recounts').where({ id: t }).update({ status: 'pendiente', taken_by: null, taken_at: null })).then(() => null, (x) => x);
      expect([e?.code, String(e?.message).includes('FUERA_DEL_MAPA')]).toEqual(['23514', true]);
      expect((await pares(t)).at(-1)).toBe('tomada→hecha');
    });
  });

  // ── C. Con el rol de la app ───────────────────────────────────────────────────────────────────────────────
  describe('C · con el rol de la app (app_runtime), no como superusuario', () => {
    const comoApp = <T>(tenant: string, fn: (sp: Knex.Transaction) => Promise<T>) =>
      trx.transaction(async (sp) => {
        await sp.raw(`SELECT set_config('app.tenant_id', ?, true)`, [tenant]);
        await sp.raw(`SET LOCAL ROLE app_runtime`);
        const r = await fn(sp);
        // ⚠️ SET LOCAL dura hasta el final de la transacción de AFUERA, no del savepoint: se devuelve el rol y el tenant.
        await sp.raw(`RESET ROLE`);
        await sp.raw(`SELECT set_config('app.tenant_id', ?, true)`, [M]);
        return r;
      });

    it('8 · el cambio pasa y deja su rastro; ⛔ el rastro no se puede editar ni borrar', async () => {
      const f = await folioAbierto();
      await comoApp(M, (sp) => sp.raw(`UPDATE commercial.inventory_counts SET status = 'review' WHERE id = ?`, [f]));
      const r = await comoApp(M, (sp) => sp('analytics.state_transitions').where({ entity_id: f }).orderBy('id').select('from_status', 'to_status', 'in_map', 'db_role'));
      expect(r.at(-1)).toMatchObject({ from_status: 'counting', to_status: 'review', in_map: true, db_role: 'app_runtime' });
      await expect(comoApp(M, (sp) => sp.raw(`UPDATE analytics.state_transitions SET reason = 'x' WHERE entity_id = ?`, [f]))).rejects.toThrow(/permission denied/);
      await expect(comoApp(M, (sp) => sp.raw(`DELETE FROM analytics.state_transitions WHERE entity_id = ?`, [f]))).rejects.toThrow(/permission denied/);
    });

    it('9 · ⛔ con otro tenant en la sesión, el rastro de éste no se ve; CONTROL: con el suyo, sí', async () => {
      const f = await folioAbierto();
      const ver = (t: string) => comoApp(t, (sp) => sp('analytics.state_transitions').where({ entity_id: f }).count<{ n: string }[]>('* as n')).then((x) => Number(x[0].n));
      expect(await ver(M)).toBe(1);
      expect(await ver(OTRO)).toBe(0);
    });
  });

  it('el mapa tiene dueño y vigencia en cada fila (ley 5)', async () => {
    const malas = await trx('analytics.state_machine_transitions').where({ tenant_id: M })
      .where((q) => q.whereNull('owner').orWhereRaw(`btrim(owner) = ''`).orWhereNull('valid_from')).count<{ n: string }[]>('* as n');
    expect(Number(malas[0].n)).toBe(0);
  });
});
