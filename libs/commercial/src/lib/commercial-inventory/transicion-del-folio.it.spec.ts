/**
 * ⭐⭐ `[ICR.R3b]` — **El estado cambia por un solo método, y el mapa frena** (ley 3, D23–D29), contra Postgres real,
 * en una transacción que se revierte.
 *
 *  A. El método `cambiarEstado()` (`libs/platform-core`):
 *     1. una transición del mapa pasa, escribe las demás columnas y deja su rastro con quién y por qué;
 *     2. ⛔ una fuera del mapa es un 409 TRANSICION_NO_PERMITIDA con los dos estados; la fila no cambia, sin rastro;
 *     3. mismo estado: no es transición — escribe las demás columnas, `cambio: false`, sin rastro;
 *     4. ⛔ el motivo no se hereda: el recuento que se cancela después, en la misma transacción, anota el SUYO;
 *     5. ⛔ una fila del mapa que todavía no rige (valid_from mañana) no permite nada (ley 5: vigencia).
 *  B. El candado en la base (respaldo de lo que no pasa por el método):
 *     6. ⛔ un UPDATE directo fuera del mapa lo rechaza la base: 23514 FUERA_DEL_MAPA;
 *     7. CONTROL: un UPDATE directo dentro del mapa pasa (el candado no frena todo).
 *  C. Por el servicio y con el rol de la app:
 *     8. cancelar por el servicio deja el motivo escrito en el rastro, con quién;
 *     (Conciliar exige «revisión» o «lista para conciliar» de entrada, con su mensaje: R3c, D25.)
 *     9. como app_runtime (no superusuario) el método lee el mapa y deja el rastro.
 *
 * ⛔ Sólo base LOCAL (`TP_IT_DB`), verificada por `system_identifier`. Sin la variable se salta y lo DICE.
 */
import { createRequire } from 'node:module';
import { resolve as resolvePath } from 'node:path';
import knexFactory, { type Knex } from 'knex';
import { cambiarEstado, TransicionNoPermitida } from '@megadulces/platform-core';
import { InventoryCountService } from './inventory-count.service';
import { asegurarVistasDelCorte } from './libro-del-corte.arnes-it';

/* eslint-disable @typescript-eslint/no-explicit-any */

const URL = process.env.TP_IT_DB ?? '';
const SID_PROD = '7688376744939610156';
const M = '00000000-0000-0000-0000-00000000d01c';
const MIG = (f: string) => `../../../../../database/migrations-newdb/${f}`;
const R3A = '20261211132045_icr_r3a_el_estado_del_folio_deja_rastro.js';
const R3B = '20261214104058_icr_r3b_el_mapa_del_estado_frena.js';
const local = /@(localhost|127\.0\.0\.1):\d+\//.test(URL);
const suite = URL && local ? describe : describe.skip;
if (!URL) console.log('[ICR.R3b] NO MEDIDO: sin TP_IT_DB el método de estado y su candado no se ejercen contra base real.');

async function migUp(rel: string, k: Knex): Promise<void> {
  const m = createRequire(__filename)(resolvePath(__dirname, rel)) as { up: (k: Knex) => Promise<void> };
  await m.up(k);
}

const FOLIO = { machine: 'inventory_count', table: 'commercial.inventory_counts' } as const;

suite('[ICR.R3b] el estado cambia por un solo método y el mapa frena (Postgres real, transacción revertida)', () => {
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
  const ctx = (uid: string) => ({ requireTenantId: () => M, get: () => ({ tenantId: M, userId: uid, username: 'icr-r3b' }) });
  const conteo = (p: string) => new InventoryCountService(tk as never, ctx(U[p]) as never, { emitFolioEvent: () => undefined } as never);

  const rastro = (id: string, k: Knex | Knex.Transaction = trx) =>
    k('analytics.state_transitions').where({ entity_id: id }).orderBy('id')
      .select('from_status', 'to_status', 'in_map', 'actor', 'actor_source', 'reason', 'db_role');
  const estado = async (id: string) => (await trx('commercial.inventory_counts').where({ id }).first('status', 'notes')) as { status: string; notes: string | null };
  /** Corre fn en un savepoint y devuelve el error que lanzó (o null); el savepoint se revierte si falló. */
  const error = async (fn: (sp: Knex.Transaction) => Promise<unknown>) => {
    try { await trx.transaction(async (sp) => { await fn(sp); }); return null; } catch (e) { return e as any; }
  };

  let marca = '';
  async function folioAbierto(): Promise<string> {
    const k = s();
    const kc = `R3${k}`.slice(0, 10);
    const [w] = await trx('commercial.warehouses').insert({ tenant_id: M, code: `R3B-${k}`, name: `ICR.R3b ${k}`, kepler_code: kc }).returning('id');
    const sku = `R3${s()}`.slice(0, 20);
    await trx('catalog.products').insert({ tenant_id: M, brand_id: marca, nombre: `ICR.R3b ${sku}`, sku });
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
    const hayRastro = (await trx.raw(`SELECT to_regclass('analytics.state_transitions') AS t`)).rows[0].t;
    const hayMapa = hayRastro
      ? Number((await trx.raw(`SELECT count(*) AS n FROM analytics.state_machine_transitions WHERE tenant_id = ?`, [M])).rows[0].n) > 0
      : false;
    if (!hayRastro || !hayMapa) await migUp(MIG(R3A), trx);
    // R3b reemplaza la función (CREATE OR REPLACE): se corre siempre, dentro de la transacción que se revierte.
    await migUp(MIG(R3B), trx);
    await asegurarVistasDelCorte(trx);
    for (const p of ['sup', 'c1']) {
      const [u] = await trx('identity.users').insert({ tenant_id: M, username: `r3b_${p}_${s().toLowerCase()}`, nombre: `R3b ${p}`, password_hash: 'x', role_name: 'admin' }).returning('id');
      U[p] = u.id;
    }
    const [b] = await trx('catalog.brands').insert({ tenant_id: M, nombre: 'ICR.R3b marca' }).returning('id');
    marca = b.id as string;
  }, 120_000);

  afterAll(async () => {
    if (trx && !trx.isCompleted()) await trx.rollback();
    if (knex) await knex.destroy();
  });

  // ── A. El método ──────────────────────────────────────────────────────────────────────────────────────────
  describe('A · el método cambiarEstado()', () => {
    it('1 · una transición del mapa pasa, escribe las demás columnas y deja su rastro con quién y por qué', async () => {
      const f = await folioAbierto();
      const r = await cambiarEstado(trx, { ...FOLIO, id: f, to: 'review', actor: U.c1, reason: 'se terminó de contar', set: { notes: 'r3b-1' } });
      expect(r).toEqual({ from: 'counting', to: 'review', cambio: true });
      expect(await estado(f)).toMatchObject({ status: 'review', notes: 'r3b-1' });
      expect((await rastro(f)).at(-1)).toMatchObject({ from_status: 'counting', to_status: 'review', in_map: true, actor: U.c1, actor_source: 'app.actor', reason: 'se terminó de contar' });
    });

    it('2 · ⛔ fuera del mapa: 409 TRANSICION_NO_PERMITIDA con los dos estados; la fila no cambia y no hay rastro', async () => {
      const f = await folioAbierto();
      const e = await error((sp) => cambiarEstado(sp, { ...FOLIO, id: f, to: 'reconciled', actor: U.c1, nombre: 'El folio X' }));
      expect(e).toBeInstanceOf(TransicionNoPermitida);
      expect(e.getStatus()).toBe(409);
      expect(e.getResponse()).toMatchObject({ code: 'TRANSICION_NO_PERMITIDA', from: 'counting', to: 'reconciled' });
      expect(e.getResponse().message).toContain('El folio X está en «counting»');
      expect((await estado(f)).status).toBe('counting');
      expect((await rastro(f)).map((x: any) => x.to_status)).toEqual(['counting']);
    });

    it('3 · mismo estado: no es transición — escribe las demás columnas, cambio:false, sin rastro', async () => {
      const f = await folioAbierto();
      const r = await cambiarEstado(trx, { ...FOLIO, id: f, to: 'counting', actor: U.c1, set: { notes: 'r3b-3' } });
      expect(r).toEqual({ from: 'counting', to: 'counting', cambio: false });
      expect((await estado(f)).notes).toBe('r3b-3');
      expect(await rastro(f)).toHaveLength(1);
    });

    it('4 · ⛔ el motivo no se hereda: el recuento que se cancela después, en la misma transacción, anota el SUYO', async () => {
      const f = await folioAbierto();
      const item = (await trx('commercial.inventory_count_items').where({ count_id: f }).first('id')).id;
      const [t] = await trx('commercial.inventory_count_recounts')
        .insert({ tenant_id: M, count_id: f, list: 'dirigido', item_id: item, status: 'pendiente', created_by: U.sup }).returning('id');
      await trx.raw(`SELECT set_config('app.actor', 'quien-estaba-antes', true)`);
      await cambiarEstado(trx, { ...FOLIO, id: f, to: 'cancelled', actor: U.c1, reason: 'motivo del folio' });
      const despues = (await trx.raw(`SELECT current_setting('app.actor', true) a, current_setting('app.reason', true) r`)).rows[0];
      await trx('commercial.inventory_count_recounts').where({ id: t.id }).update({ status: 'cancelada', cancel_reason: 'el folio se canceló' });
      await trx.raw(`SELECT set_config('app.actor', '', true)`);
      expect(despues).toEqual({ a: 'quien-estaba-antes', r: '' });
      expect((await rastro(t.id)).at(-1)).toMatchObject({ to_status: 'cancelada', reason: 'el folio se canceló', actor: 'quien-estaba-antes' });
      expect((await rastro(f)).at(-1)).toMatchObject({ to_status: 'cancelled', reason: 'motivo del folio', actor: U.c1 });
    });

    it('5 · ⛔ una fila del mapa que todavía no rige (valid_from mañana) no permite nada (ley 5)', async () => {
      const f = await folioAbierto();
      const e = await error(async (sp) => {
        await sp('analytics.state_machine_transitions').where({ tenant_id: M, machine: 'inventory_count', from_status: 'counting', to_status: 'review' })
          .update({ valid_from: sp.raw(`current_date + 1`) });
        await cambiarEstado(sp, { ...FOLIO, id: f, to: 'review', actor: U.c1 });
      });
      expect(e).toBeInstanceOf(TransicionNoPermitida);
      // CONTROL: el savepoint se revirtió y la fila vuelve a regir.
      expect((await cambiarEstado(trx, { ...FOLIO, id: f, to: 'review', actor: U.c1 })).cambio).toBe(true);
    });
  });

  // ── B. El candado en la base ──────────────────────────────────────────────────────────────────────────────
  describe('B · el candado en la base', () => {
    it('6 · ⛔ un UPDATE directo fuera del mapa lo rechaza la base: 23514 FUERA_DEL_MAPA', async () => {
      const f = await folioAbierto();
      const e = await error((sp) => sp.raw(`UPDATE commercial.inventory_counts SET status = 'reconciled' WHERE id = ?`, [f]));
      expect(e?.code).toBe('23514');
      expect(String(e?.message)).toContain('FUERA_DEL_MAPA');
      expect((await estado(f)).status).toBe('counting');
    });

    it('7 · CONTROL: un UPDATE directo dentro del mapa pasa (el candado no frena todo)', async () => {
      const f = await folioAbierto();
      expect(await error((sp) => sp.raw(`UPDATE commercial.inventory_counts SET status = 'review' WHERE id = ?`, [f]))).toBeNull();
      expect((await estado(f)).status).toBe('review');
    });
  });

  // ── C. Por el servicio y con el rol de la app ─────────────────────────────────────────────────────────────
  describe('C · por el servicio y con el rol de la app', () => {
    it('8 · cancelar por el servicio deja el motivo escrito en el rastro, con quién', async () => {
      const f = await folioAbierto();
      await conteo('sup').cancel(f, 'ICR.R3b se abrió en el almacén equivocado');
      expect((await rastro(f)).at(-1)).toMatchObject({
        from_status: 'counting', to_status: 'cancelled', actor: U.sup, actor_source: 'app.actor', reason: 'ICR.R3b se abrió en el almacén equivocado',
      });
    });

    it('9 · como app_runtime (no superusuario) el método lee el mapa y deja el rastro', async () => {
      const f = await folioAbierto();
      const r = await trx.transaction(async (sp) => {
        await sp.raw(`SELECT set_config('app.tenant_id', ?, true)`, [M]);
        await sp.raw(`SET LOCAL ROLE app_runtime`);
        const res = await cambiarEstado(sp, { ...FOLIO, id: f, to: 'review', actor: U.c1 });
        const ultimo = await sp('analytics.state_transitions').where({ entity_id: f }).orderBy('id', 'desc').first('to_status', 'db_role', 'actor');
        await sp.raw(`RESET ROLE`);
        return { res, ultimo };
      });
      expect(r.res.cambio).toBe(true);
      expect(r.ultimo).toMatchObject({ to_status: 'review', db_role: 'app_runtime', actor: U.c1 });
    });
  });
});
