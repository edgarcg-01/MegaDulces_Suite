/**
 * ⭐ `[ICR.R3d]` — **El detalle del folio dice lo que le pasó**: cada cambio de estado con quién, cuándo y por qué
 * (ley 3), leído del rastro que escribe la base (R3a), contra Postgres real, en una transacción que se revierte.
 *
 *  1. abrir y cancelar → `getProgress().historial` trae los dos cambios, viejo → nuevo, con el NOMBRE de quien
 *     los hizo y el motivo de cancelar; `historial_completo` = sí;
 *  2. con el rol de la app (`app_runtime`), no como superusuario (ley 8), se lee lo mismo;
 *  3. ⛔ con otro tenant en la sesión, el historial de éste no se ve; CONTROL: con el suyo, sí;
 *  4. ⛔ un folio anterior al rastro (sin su nacimiento) dice `historial_completo` = no: no se rellena (D28);
 *  5. ⛔ un actor que es un id sin persona no se pinta (regla 18): `quien` = null; uno que es un nombre, sí;
 *  6. CONTROL: un folio de otra máquina con el mismo id no se cuela (se filtra por tabla).
 *
 * ⛔ Sólo base LOCAL (`TP_IT_DB`), verificada por `system_identifier`. Sin la variable se salta y lo DICE.
 */
import { createRequire } from 'node:module';
import { resolve as resolvePath } from 'node:path';
import knexFactory, { type Knex } from 'knex';
import { historialDeEstados } from '@megadulces/platform-core';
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
if (!URL) console.log('[ICR.R3d] NO MEDIDO: sin TP_IT_DB el historial del folio no se ejerce contra base real.');

async function migUp(rel: string, k: Knex): Promise<void> {
  const m = createRequire(__filename)(resolvePath(__dirname, rel)) as { up: (k: Knex) => Promise<void> };
  await m.up(k);
}

suite('[ICR.R3d] el historial del folio (Postgres real, transacción revertida)', () => {
  let knex: Knex;
  let trx: Knex.Transaction;
  let n = 0;
  const s = () => `${(++n).toString(36)}${Math.random().toString(36).slice(2, 6)}`.toUpperCase();
  const U: Record<string, string> = {};

  /** Corre el servicio con el tenant puesto; `comoApp` además con el rol de la app (ley 8). */
  const corredor = (tenant: string, comoApp: boolean) => ({
    run: <T>(fn: (t: Knex.Transaction) => Promise<T>) =>
      trx.transaction(async (sp) => {
        await sp.raw(`SELECT set_config('app.tenant_id', ?, true)`, [tenant]);
        if (comoApp) await sp.raw(`SET LOCAL ROLE app_runtime`);
        const r = await fn(sp);
        // ⚠️ SET LOCAL dura hasta el final de la transacción de AFUERA: se devuelven el rol y el tenant.
        if (comoApp) await sp.raw(`RESET ROLE`);
        await sp.raw(`SELECT set_config('app.tenant_id', ?, true)`, [M]);
        return r;
      }),
  });
  const ctx = (uid: string, tenant = M) => ({ requireTenantId: () => tenant, get: () => ({ tenantId: tenant, userId: uid, username: 'icr-r3d' }) });
  const conteo = (p: string, o: { tenant?: string; comoApp?: boolean } = {}) =>
    new InventoryCountService(corredor(o.tenant ?? M, o.comoApp ?? false) as never, ctx(U[p], o.tenant) as never, { emitFolioEvent: () => undefined } as never);

  let marca = '';
  async function folioAbierto(): Promise<string> {
    const k = s();
    const kc = `R3${k}`.slice(0, 10);
    const [w] = await trx('commercial.warehouses').insert({ tenant_id: M, code: `R3D-${k}`, name: `ICR.R3d ${k}`, kepler_code: kc }).returning('id');
    const sku = `R3${s()}`.slice(0, 20);
    await trx('catalog.products').insert({ tenant_id: M, brand_id: marca, nombre: `ICR.R3d ${sku}`, sku });
    await trx('kepler_ods.kdil').insert({ sucursal: kc, c1: kc, c2: 0, c3: sku, c4: 7, c8: 0, c9: 0, c6: trx.fn.now(), c7: trx.fn.now() });
    await trx('kepler_ods.kdii').insert({ sucursal: kc, c1: sku, c11: 'PZA', c83: 'CJA', c84: 24, c77: '10', c79: 240 });
    return (await conteo('sup').openCount({ warehouse_id: w.id, type: 'full', blind_double_count: false, recount_threshold_pct: 0, recount_threshold_ack: true } as never)).id as string;
  }
  const sinHora = (h: any[]) => h.map(({ en, ...r }) => { expect(Number.isNaN(Date.parse(en))).toBe(false); return r; });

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
    if (!hayRastro || !hayMapa) await migUp(MIG('20261211132045_icr_r3a_el_estado_del_folio_deja_rastro.js'), trx);
    await migUp(MIG('20261214104058_icr_r3b_el_mapa_del_estado_frena.js'), trx);
    await asegurarVistasDelCorte(trx);
    for (const p of ['sup', 'ana']) {
      const [u] = await trx('identity.users').insert({ tenant_id: M, username: `r3d_${p}_${s().toLowerCase()}`, nombre: `R3d ${p}`, password_hash: 'x', role_name: 'admin' }).returning('id');
      U[p] = u.id;
    }
    const [b] = await trx('catalog.brands').insert({ tenant_id: M, nombre: 'ICR.R3d marca' }).returning('id');
    marca = b.id as string;
  }, 120_000);

  afterAll(async () => {
    if (trx && !trx.isCompleted()) await trx.rollback();
    if (knex) await knex.destroy();
  });

  it('1 · abrir y cancelar: dos cambios, viejo → nuevo, con el nombre de quien y el motivo; completo', async () => {
    const f = await folioAbierto();
    await conteo('ana').cancel(f, 'se abrió sobre el almacén equivocado');
    const p: any = await conteo('sup').getProgress(f);
    expect(sinHora(p.historial)).toEqual([
      { de: null, a: 'counting', quien: 'R3d sup', motivo: null },
      { de: 'counting', a: 'cancelled', quien: 'R3d ana', motivo: 'se abrió sobre el almacén equivocado' },
    ]);
    expect(p.historial_completo).toBe(true);
  });

  it('2 · con el rol de la app se lee lo mismo (ley 8)', async () => {
    const f = await folioAbierto();
    await conteo('sup').cancel(f, 'prueba con el rol de la app');
    const p: any = await conteo('sup', { comoApp: true }).getProgress(f);
    expect(p.historial.map((h: any) => `${h.de ?? '∅'}→${h.a} ${h.quien}`)).toEqual(['∅→counting R3d sup', 'counting→cancelled R3d sup']);
  });

  it('3 · ⛔ con otro tenant en la sesión el historial de éste no se ve; CONTROL: con el suyo, sí', async () => {
    const f = await folioAbierto();
    const leer = (tenant: string) =>
      corredor(tenant, true).run((sp) => historialDeEstados(sp, { tenantId: M, table: 'commercial.inventory_counts', id: f }));
    expect((await leer(M)).cambios).toHaveLength(1);
    expect((await leer(OTRO)).cambios).toHaveLength(0);
  });

  it('4 · ⛔ un folio anterior al rastro (sin su nacimiento) no se declara completo (D28: sin relleno)', async () => {
    const f = await folioAbierto();
    await conteo('sup').cancel(f, 'folio viejo de prueba');
    // Como si hubiera nacido antes del 11-dic: el rastro no tiene su nacimiento (esto lo hace la prueba, no la app).
    await trx('analytics.state_transitions').where({ entity_id: f }).whereNull('from_status').delete();
    const p: any = await conteo('sup').getProgress(f);
    expect(p.historial.map((h: any) => h.a)).toEqual(['cancelled']);
    expect(p.historial_completo).toBe(false);
  });

  it('5 · ⛔ un actor que es un id sin persona no se pinta; uno que es un nombre, sí', async () => {
    const f = await folioAbierto();
    const base = { tenant_id: M, machine: 'inventory_count', entity_table: 'commercial.inventory_counts', entity_id: f, in_map: true, db_role: 'prueba' };
    await trx('analytics.state_transitions').insert([
      { ...base, from_status: 'counting', to_status: 'review', actor: '11111111-2222-3333-4444-555555555555', actor_source: 'app.actor' },
      { ...base, from_status: 'review', to_status: 'cancelled', actor: 'superoot', actor_source: 'app.actor', reason: 'motivo' },
    ]);
    const h = await historialDeEstados(trx, { tenantId: M, table: 'commercial.inventory_counts', id: f });
    expect(h.cambios.map((c) => c.quien)).toEqual(['R3d sup', null, 'superoot']);
  });

  it('6 · CONTROL: lo de otra tabla con el mismo id no se cuela', async () => {
    const f = await folioAbierto();
    await trx('analytics.state_transitions').insert({
      tenant_id: M, machine: 'inventory_count_recount', entity_table: 'commercial.inventory_count_recounts', entity_id: f,
      from_status: null, to_status: 'pendiente', in_map: true, db_role: 'prueba',
    });
    const h = await historialDeEstados(trx, { tenantId: M, table: 'commercial.inventory_counts', id: f });
    expect(h.cambios.map((c) => c.a)).toEqual(['counting']);
  });
});
