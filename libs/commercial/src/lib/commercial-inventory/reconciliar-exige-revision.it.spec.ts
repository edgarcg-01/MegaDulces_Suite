/**
 * ⭐⭐ `[ICR.R3c]` — **Sólo se concilia un folio revisado** (ley 3, D25), contra Postgres real, en una transacción
 * que se revierte.
 *
 *  1. ⛔ conciliar un folio que todavía se cuenta es un 409 TRANSICION_NO_PERMITIDA, con el porqué y la salida en
 *     palabras; el folio no cambia, no se anota ajuste ni movimiento;
 *  2. el avance (`getProgress`) lo avisa ANTES: el primer bloqueo es `estado` y el folio no se puede reconciliar;
 *  3. CONTROL: un folio en revisión no trae el bloqueo `estado` (los demás bloqueos siguen siendo suyos);
 *  4. ⛔ lo decide el MAPA, no una lista en el código (ley 5): con la fila revisión→conciliado vigente desde mañana,
 *     el folio en revisión sí trae el bloqueo;
 *  5. el porqué, en palabras, por estado (pura).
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
const MIG = (f: string) => `../../../../../database/migrations-newdb/${f}`;
const R3A = '20261211132045_icr_r3a_el_estado_del_folio_deja_rastro.js';
const R3B = '20261214104058_icr_r3b_el_mapa_del_estado_frena.js';
const local = /@(localhost|127\.0\.0\.1):\d+\//.test(URL);
const suite = URL && local ? describe : describe.skip;
if (!URL) console.log('[ICR.R3c] NO MEDIDO: sin TP_IT_DB la regla «sólo se concilia lo revisado» no se ejerce contra base real.');

async function migUp(rel: string, k: Knex): Promise<void> {
  const m = createRequire(__filename)(resolvePath(__dirname, rel)) as { up: (k: Knex) => Promise<void> };
  await m.up(k);
}


suite('[ICR.R3c] sólo se concilia un folio revisado (D25, Postgres real, transacción revertida)', () => {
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
  const ctx = (uid: string) => ({ requireTenantId: () => M, get: () => ({ tenantId: M, userId: uid, username: 'icr-r3c' }) });
  const conteo = (p: string) => new InventoryCountService(tk as never, ctx(U[p]) as never, { emitFolioEvent: () => undefined } as never);

  const estado = async (id: string) => (await trx('commercial.inventory_counts').where({ id }).first('status', 'notes')) as { status: string; notes: string | null };

  let marca = '';
  async function folioAbierto(): Promise<string> {
    const k = s();
    const kc = `R3${k}`.slice(0, 10);
    const [w] = await trx('commercial.warehouses').insert({ tenant_id: M, code: `R3C-${k}`, name: `ICR.R3c ${k}`, kepler_code: kc }).returning('id');
    const sku = `R3${s()}`.slice(0, 20);
    await trx('catalog.products').insert({ tenant_id: M, brand_id: marca, nombre: `ICR.R3c ${sku}`, sku });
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
      const [u] = await trx('identity.users').insert({ tenant_id: M, username: `r3c_${p}_${s().toLowerCase()}`, nombre: `R3c ${p}`, password_hash: 'x', role_name: 'admin' }).returning('id');
      U[p] = u.id;
    }
    const [b] = await trx('catalog.brands').insert({ tenant_id: M, nombre: 'ICR.R3c marca' }).returning('id');
    marca = b.id as string;
  }, 120_000);

  afterAll(async () => {
    if (trx && !trx.isCompleted()) await trx.rollback();
    if (knex) await knex.destroy();
  });

  const movimientos = async (id: string) =>
    Number((await trx('commercial.stock_movements').where({ reference_type: 'inventory_count', reference_id: id }).count('* as n'))[0].n)
    + Number((await trx('inventory.warehouse_stock_movements').where({ reference_type: 'inventory_count', reference_id: id }).count('* as n'))[0].n);

  it('1 · ⛔ conciliar un folio que todavía se cuenta: 409 con el porqué y la salida; nada cambia', async () => {
    const f = await folioAbierto();
    expect((await estado(f)).status).toBe('counting');
    // Sin un savepoint propio alrededor: el servicio abre el suyo (tk.run) y lo revierte al fallar.
    const e: any = await conteo('sup').reconcile(f).then(() => null, (x) => x);
    expect(e?.getStatus?.()).toBe(409);
    expect(e.getResponse()).toMatchObject({ code: 'TRANSICION_NO_PERMITIDA', from: 'counting', to: 'reconciled' });
    expect(e.getResponse().message).toBe('No se puede reconciliar: El folio todavía se está contando: ciérralo con «Cerrar conteo y revisar» y después reconcílialo.');
    const fila = await trx('commercial.inventory_counts').where({ id: f }).first('status', 'reconciled_at');
    expect(fila).toMatchObject({ status: 'counting', reconciled_at: null });
    expect(await movimientos(f)).toBe(0);
  });

  it('2 · el avance lo avisa antes: el primer bloqueo es «estado» y no se puede reconciliar', async () => {
    const f = await folioAbierto();
    const p: any = await conteo('sup').getProgress(f);
    expect(p.bloqueos[0]).toMatchObject({ code: 'estado', items: 0 });
    expect(p.bloqueos[0].mensaje).toContain('todavía se está contando');
    expect(p.puede_reconciliar).toBe(false);
  });

  it('3 · CONTROL: un folio en revisión no trae el bloqueo «estado»', async () => {
    const f = await folioAbierto();
    await trx('commercial.inventory_counts').where({ id: f }).update({ status: 'review' });
    const p: any = await conteo('sup').getProgress(f);
    expect(p.status).toBe('review');
    expect(p.bloqueos.map((b: any) => b.code)).not.toContain('estado');
  });

  it('4 · ⛔ lo decide el mapa (ley 5): con revisión→conciliado vigente desde mañana, el folio en revisión se bloquea', async () => {
    const f = await folioAbierto();
    await trx('commercial.inventory_counts').where({ id: f }).update({ status: 'review' });
    await trx.raw('SAVEPOINT r3c_mapa');
    await trx('analytics.state_machine_transitions')
      .where({ tenant_id: M, machine: 'inventory_count', from_status: 'review', to_status: 'reconciled' })
      .update({ valid_from: trx.raw('current_date + 1') });
    const p: any = await conteo('sup').getProgress(f);
    await trx.raw('ROLLBACK TO SAVEPOINT r3c_mapa');
    const codigos = p.bloqueos.map((b: any) => b.code);
    expect(codigos).toContain('estado');
  });

  it('5 · el porqué en palabras, por estado (pura)', () => {
    expect(InventoryCountService.porQueElEstadoNoConcilia('counting')).toContain('«Cerrar conteo y revisar»');
    expect(InventoryCountService.porQueElEstadoNoConcilia('open')).toBe('El folio está en preconteo: el conteo todavía no empieza.');
    expect(InventoryCountService.porQueElEstadoNoConcilia('cancelled')).toBe('El folio no está en revisión: sólo un folio revisado se reconcilia.');
  });
});
