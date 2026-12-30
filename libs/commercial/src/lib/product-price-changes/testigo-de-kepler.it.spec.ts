/**
 * ⭐ `[CPK.1.6]` — **El testigo contra Postgres real, con el rol de la app** (ley 6: lo que escribe no está probado hasta
 * que corre contra base real). Todo dentro de una transacción que se revierte. El cambio nace por el servicio de verdad
 * (proponer y aprobar); la captura en el Concentrador se imita escribiendo en el espejo del ODS lo que el plan dice.
 *
 *  1. aprobado y sin capturar: la corrida no escribe nada y el producto sigue tomado;
 *  2. capturado igual: se ve en Kepler al momento, la base acepta el estado (CHECK de `captured`), la historia trae el
 *     motivo sin persona, y ⛔ el producto queda libre: se propone otro sin choque;
 *  3. ⛔ otro valor en Kepler: primero espera (guarda lo visto); asentado, vence lo aprobado y lo dice;
 *  4. ⛔ repetir la corrida no escribe nada (ley 6);
 *  5. ⛔ un cambio cancelado a la mitad no se toca;
 *  6. ⛔ la corrida de otro tenant no ve el cambio (RLS forzado).
 *
 * ⛔ Sólo base LOCAL (`TP_IT_DB`), verificada por `system_identifier`. Sin la variable se salta y lo DICE.
 */
import { createRequire } from 'node:module';
import { resolve as resolvePath } from 'node:path';
import knexFactory, { type Knex } from 'knex';
import { baseRealDisponible } from '@megadulces/contracts/testing/suite-contra-base-real';
import { ProductPriceChangesService } from './product-price-changes.service';
import { TestigoDeKeplerService } from './testigo-de-kepler.service';
import { ESPERA_MS } from './testigo-de-kepler';

/* eslint-disable @typescript-eslint/no-explicit-any */

const { medir, URL } = baseRealDisponible('el testigo de Kepler no se ejerce contra base real', '[CPK.1.6]');
const suite = medir ? describe : describe.skip;
const SID_PROD = '7688376744939610156';
const M = '00000000-0000-0000-0000-00000000d01c';
const OTRO = '00000000-0000-0000-0000-0000000000ff';
const MIG = (f: string) => `../../../../../database/migrations-newdb/${f}`;
const MOTIVO = 'lista de precios del proveedor';
const COLUMNAS_DE_FICHA = new Set(['c8', 'c77', 'c78', 'c79', 'c87', 'c88', 'c89', 'c90', 'c91', 'c92']);
const COLUMNAS_DE_LISTA = new Set(['c4', 'c5', 'c6', 'c8', 'c9', 'c10']);

async function migUp(rel: string, k: Knex): Promise<void> {
  const m = createRequire(__filename)(resolvePath(__dirname, rel)) as { up: (k: Knex) => Promise<void> };
  await m.up(k);
}

suite('[CPK.1.6] el testigo de Kepler (Postgres real, transacción revertida)', () => {
  let knex: Knex;
  let trx: Knex.Transaction;
  let servidores: string[] = [];
  const U: Record<string, string> = {};
  let n = 0;
  const clave = () => `CPKTS${(++n).toString(36)}${Math.random().toString(36).slice(2, 6)}`.toUpperCase();

  /** Corre con el tenant puesto y con el rol de la app (ley 8), como `TenantKnexService.run`. */
  const correr = <T>(tenant: string, fn: (t: Knex.Transaction) => Promise<T>) =>
    trx.transaction(async (sp) => {
      await sp.raw(`SELECT set_config('app.tenant_id', ?, true)`, [tenant]);
      await sp.raw(`SET LOCAL ROLE app_runtime`);
      const r = await fn(sp);
      await sp.raw(`RESET ROLE`);
      await sp.raw(`SELECT set_config('app.tenant_id', ?, true)`, [M]);
      return r;
    });
  const tk = (tenant = M) => ({
    run: (a: any, b?: any) => (typeof a === 'function' ? correr(tenant, a) : correr(a, b)),
  });
  const ctx = (uid: string) => ({ requireTenantId: () => M, get: () => ({ tenantId: M, userId: uid, username: 'cpk-testigo' }) });
  const almacen = { putBuffer: async () => ({ key: 'x' }), signedUrl: async () => 'https://firmado.invalid/x' };
  // `[CPK.1.8.5]` Este tipo ya no se propone; aquí se crea para probar que los que quedaron abiertos siguen su camino.
  const como = (p: string) => Object.assign(new ProductPriceChangesService(tk() as never, ctx(U[p]) as never, almacen as never), { reemplazados: [] });
  const testigo = () => new TestigoDeKeplerService(tk() as never);

  /** Un producto homogéneo en todas las bases: costo 2.50, markup 10 → 2.75, un tramo con markup 5 → 2.63. */
  async function producto(): Promise<string> {
    const k = clave();
    for (const s of servidores) {
      await trx('kepler_ods.kdii').insert({
        sucursal: s, c1: k, c2: 'PRODUCTO DE PRUEBA CPK', c8: '00010', c11: 'PZA', c80: '', c83: '', c81: 0, c84: 0,
        c77: '2.50', c78: 0, c79: 0, c87: 10, c88: 0, c89: 0, c90: 2.75, c91: 0, c92: 0, c18: 0, c19: 0,
      });
      await trx('kepler_ods.kdpv_prov_prod').insert({ sucursal: s, c1: '00010', c2: k, c4: 2.5, c5: 0, c6: 0, c8: 2.5, c9: 0, c10: 0 });
      await trx('kepler_ods.kdpv_prod_util').insert({ sucursal: s, c1: k, c2: 'PZA', c3: 0, c4: 12, c5: 0, c6: 5, c7: 2.63 });
    }
    return k;
  }
  /** Propuesto por Compras y aprobado por otra persona: el cambio del día a día. */
  async function aprobado(markup = '12'): Promise<{ id: string; k: string }> {
    const k = await producto();
    const r = await como('compras').proponer({ product_code: k, kind: 'markup', markups: [markup, null, null], reason: MOTIVO });
    expect((await como('jefa').aprobar(r.id)).status).toBe('approved');
    return { id: r.id, k };
  }
  /** El Concentrador guarda: escribe en el espejo lo que el plan dice (o lo que `cambiar` devuelva), con su historial. */
  async function capturar(id: string, k: string, cambiar: (c: any) => string = (c) => c.planned_value): Promise<void> {
    const cs = await trx('commercial.product_price_change_fields').where({ change_id: id });
    const historial = new Map<string, Record<string, string>>();
    for (const c of cs) {
      const v = cambiar(c);
      if (c.kepler_table === 'kdii' && COLUMNAS_DE_FICHA.has(c.field)) {
        await trx('kepler_ods.kdii').where({ sucursal: c.server, c1: k }).update({ [c.field]: v });
      } else if (c.kepler_table === 'kdpv_prov_prod' && COLUMNAS_DE_LISTA.has(c.field)) {
        await trx('kepler_ods.kdpv_prov_prod').where({ sucursal: c.server, c1: c.row_key, c2: k }).update({ [c.field]: v });
      } else if (c.kepler_table === 'kdpv_prod_util') {
        const [u, nivel] = String(c.row_key).split('|');
        await trx('kepler_ods.kdpv_prod_util').where({ sucursal: c.server, c1: k, c2: u }).whereRaw('c3 = ?::numeric', [nivel]).update({ [c.field]: v });
      } else if (c.kepler_table === 'kdpv_bitacora_precios') {
        const h = historial.get(`${c.server}|${c.row_key}`) ?? { s: c.server, u: c.row_key };
        h[c.field] = v;
        historial.set(`${c.server}|${c.row_key}`, h);
      }
    }
    // Un minuto después de la propuesta, en hora de México: el reloj de la transacción es el mismo para todo.
    for (const h of historial.values()) {
      await trx.raw(
        `INSERT INTO kepler_ods.kdpv_bitacora_precios (sucursal, c1, c2, c3, c4, c5, c6, c7, c8, c9)
         SELECT ?, date_trunc('day', m), to_char(m, 'HH24:MI:SS.US'), ?, ?, '', ?, ?, ?, ?
           FROM (SELECT (now() AT TIME ZONE 'America/Mexico_City') + interval '1 minute' AS m) x`,
        [h.s, k, h.u, h.c6, h.c7, h.c8, h.c9],
      );
    }
  }
  /** La ingesta de cada tabla del espejo pasó en `en`. */
  async function ingesta(en: Date): Promise<void> {
    for (const t of ['kdii', 'kdpv_prov_prod', 'kdpv_prod_util', 'kdpv_bitacora_precios']) {
      const hay = await trx('kepler_ods._sync_status').where({ table_name: t }).update({ last_push_at: en });
      if (!hay) await trx('kepler_ods._sync_status').insert({ table_name: t, last_push_at: en, rows_last: 0, rows_seen: 0 });
    }
  }
  const fila = (id: string) => trx('commercial.product_price_changes').where({ id }).first();
  const casillas = (id: string) => trx('commercial.product_price_change_fields').where({ change_id: id }).orderBy('id');

  beforeAll(async () => {
    knex = knexFactory({ client: 'pg', connection: URL, pool: { min: 1, max: 1 } });
    const { rows } = await knex.raw('SELECT system_identifier::text AS sid FROM pg_control_system()');
    if (rows[0].sid === SID_PROD) throw new Error('⛔ TP_IT_DB apunta a PRODUCCIÓN. Abortado.');
    trx = await knex.transaction();
    await trx.raw(`SELECT set_config('app.tenant_id', ?, true)`, [M]);
    const hayRastro = (await trx.raw(`SELECT to_regclass('analytics.state_transitions') AS t`)).rows[0].t;
    if (!hayRastro) await migUp(MIG('20261211132045_icr_r3a_el_estado_del_folio_deja_rastro.js'), trx);
    if (!hayRastro) await migUp(MIG('20261214104058_icr_r3b_el_mapa_del_estado_frena.js'), trx);
    await migUp(MIG('20261220214656_cpk_1_1_propuesta_de_costo_y_precio.js'), trx);
    await migUp(MIG('20261221125544_cpk_1_3_llaves_proponer_y_aprobar.js'), trx);
    // El historial de precios del espejo: en el CI ya existe (lo leen vistas de etiquetas); en una base local puede faltar.
    if (!(await trx.raw(`SELECT to_regclass('kepler_ods.kdpv_bitacora_precios') AS t`)).rows[0].t) {
      await trx.raw(`CREATE TABLE kepler_ods.kdpv_bitacora_precios (sucursal text NOT NULL, c1 timestamp NOT NULL, c2 text NOT NULL,
        c3 text NOT NULL, c4 text NOT NULL, c5 text, c6 numeric, c7 numeric, c8 numeric, c9 text, PRIMARY KEY (sucursal, c1, c2, c3, c4))`);
      await trx.raw(`GRANT SELECT ON kepler_ods.kdpv_bitacora_precios TO app_runtime`);
    }
    servidores = ((await trx.raw(`SELECT DISTINCT kepler_code AS s FROM commercial.warehouses WHERE deleted_at IS NULL AND kepler_code ~ '^[0-9]{2}$' ORDER BY 1`)).rows as { s: string }[]).map((r) => r.s);
    for (const s of ['98', '99']) {
      if (servidores.length >= 2) break;
      await trx('commercial.warehouses').insert({ tenant_id: M, code: `CPKTS-${s}`, name: `CPK.1.6 ${s}`, kepler_code: s });
      servidores.push(s);
    }
    // La base del CI no trae este puesto, y sin él las personas de la prueba no entran (`fk_users_tenant_role`).
    await trx.raw(`INSERT INTO identity.role_permissions (tenant_id, role_name, permissions) VALUES (?, 'auxiliar_compras', '{}'::jsonb) ON CONFLICT (tenant_id, role_name) DO NOTHING`, [M]);
    for (const p of ['compras', 'jefa']) {
      const [u] = await trx('identity.users').insert({ tenant_id: M, username: `cpkts_${p}_${clave().toLowerCase()}`, nombre: `CPK ${p}`, password_hash: 'x', role_name: 'auxiliar_compras' }).returning('id');
      U[p] = u.id;
    }
  });

  afterAll(async () => {
    await trx?.rollback().catch(() => undefined);
    await knex?.destroy();
  });

  it('1 · aprobado y sin capturar: la corrida no escribe nada y el producto sigue tomado', async () => {
    const { id } = await aprobado();
    const antes = await casillas(id);
    const r = await correr(M, (t) => testigo().revisar(t, id, new Date()));
    expect(r).toBe('sin_captura');
    expect(await casillas(id)).toEqual(antes);
    expect((await fila(id)).status).toBe('approved');
  });

  it('2 · capturado igual: visto en Kepler al momento, con rastro sin persona, y el producto queda libre', async () => {
    const { id, k } = await aprobado();
    await capturar(id, k);
    await ingesta(new Date(Date.now() - 60_000));
    const r = await correr(M, (t) => testigo().revisar(t, id, new Date()));
    expect(r).toBe('visto');
    const f = await fila(id);
    expect(f).toMatchObject({ status: 'captured', match: 'match' });
    expect(f.captured_at).not.toBeNull();
    expect(f.decided_by).toBe(U['jefa']); // ⛔ el testigo no se hace pasar por quien decidió
    const cs = await casillas(id);
    expect(cs.every((c: any) => c.result === 'equal' && c.observed_at != null)).toBe(true);
    expect(cs.some((c: any) => c.kepler_table === 'kdpv_bitacora_precios')).toBe(true);
    const rastro = await trx('analytics.state_transitions').where({ entity_id: id }).orderBy('changed_at').select('to_status', 'actor', 'reason');
    expect(rastro[rastro.length - 1]).toEqual({ to_status: 'captured', actor: null, reason: `Visto en Kepler en las ${servidores.length} sucursales: igual a lo aprobado` });
    // ⛔ libre: otra propuesta para el mismo producto ya no choca con lo aprobado.
    const otra = await como('compras').proponer({ product_code: k, kind: 'markup', markups: ['14', null, null], reason: MOTIVO });
    expect(otra.status).toBe('proposed');
    // La siguiente corrida ya no lo revisa: no está aprobado.
    expect(await correr(M, (t) => testigo().revisar(t, id, new Date()))).toBe('ya_no');
  });

  it('3 · ⛔ otro valor en Kepler: espera y guarda lo visto; asentado, vence lo aprobado', async () => {
    const { id, k } = await aprobado();
    await capturar(id, k, (c) => (c.kepler_table === 'kdii' && c.field === 'c87' ? '15' : c.planned_value));
    const t0 = new Date();
    await ingesta(new Date(t0.getTime() - 60_000));
    expect(await correr(M, (t) => testigo().revisar(t, id, t0))).toBe('en_curso');
    expect((await fila(id)).status).toBe('approved');
    const markup = (await casillas(id)).filter((c: any) => c.kepler_table === 'kdii' && c.field === 'c87');
    expect(markup.every((c: any) => c.result === 'different' && Number(c.observed_value) === 15)).toBe(true);

    // 4 · ⛔ repetir sin novedades no escribe nada.
    const antes = await casillas(id);
    expect(await correr(M, (t) => testigo().revisar(t, id, new Date(t0.getTime() + 60_000)))).toBe('en_curso');
    expect(await casillas(id)).toEqual(antes);

    // Asentado: dos horas sin novedades y una ingesta posterior.
    await ingesta(new Date(t0.getTime() + 60 * 60_000));
    expect(await correr(M, (t) => testigo().revisar(t, id, new Date(t0.getTime() + ESPERA_MS + 60_000)))).toBe('vencido');
    expect((await fila(id)).status).toBe('expired');
    const rastro = await trx('analytics.state_transitions').where({ entity_id: id, to_status: 'expired' }).first('actor', 'reason');
    expect(rastro).toEqual({ actor: null, reason: `En Kepler quedó otro valor en las ${servidores.length} sucursales: lo aprobado ya no corresponde` });
  });

  it('5 · ⛔ un cambio cancelado no se toca', async () => {
    const { id, k } = await aprobado();
    await como('compras').cancelar(id, { note: 'ya no va' });
    await capturar(id, k);
    expect(await correr(M, (t) => testigo().revisar(t, id, new Date()))).toBe('ya_no');
    expect((await casillas(id)).every((c: any) => c.result === 'pending')).toBe(true);
  });

  it('6 · ⛔ la corrida de otro tenant no ve el cambio; la de su tenant, sí', async () => {
    const { id, k } = await aprobado();
    await capturar(id, k);
    await ingesta(new Date(Date.now() - 60_000));
    const ajena = await testigo().corrida(OTRO, new Date());
    expect(ajena.revisados).toBe(0);
    expect((await fila(id)).status).toBe('approved');
    const propia = await testigo().corrida(M, new Date());
    expect(propia.vistos).toBeGreaterThanOrEqual(1);
    expect((await fila(id)).status).toBe('captured');
  });
});
