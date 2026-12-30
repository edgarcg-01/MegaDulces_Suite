/**
 * ⭐ `[CPK.1.7.3]` — **Proponer y decidir un precio por volumen, con el servicio real contra Postgres real** (ley 6),
 * con el rol de la app y con lo que manda la pantalla. Todo dentro de una transacción que se revierte.
 *
 *  1. proponer guarda la escala completa, casilla por casilla, en cada base, y nace `proposed` con rastro;
 *  2. un nivel que se quita se guarda vacío, y la base lo acepta;
 *  3. ⛔ D19: ni con documento se aplica solo; quien propone no aprueba, y la base tampoco lo deja;
 *  4. ⛔ repetir la captura en otro orden no duplica; otra escala es un choque;
 *  5. ⛔ si en Kepler cambia sólo una cantidad entre proponer y aprobar, la propuesta se vence;
 *  6. ⭐ lo que decimos que se publica hoy es lo que dice `analytics.product_volume_tiers`, y lo de después también;
 *  7. quien aprueba ve los mismos avisos y lo mismo publicado que quien propuso;
 *  8. `[CPK.1.7.4]` capturado igual: visto en Kepler, y el producto queda libre;
 *  9. `[CPK.1.7.4]` ⛔ con un nivel viejo de sobra no cierra ni vence hasta que el espejo se limpió de verdad.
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

const { medir, URL } = baseRealDisponible('el precio por volumen no se ejerce contra base real', '[CPK.1.7.3]');
const suite = medir ? describe : describe.skip;
const SID_PROD = '7688376744939610156';
const M = '00000000-0000-0000-0000-00000000d01c';
const OTRO = '00000000-0000-0000-0000-0000000000ff';
const MIG = (f: string) => `../../../../../database/migrations-newdb/${f}`;
const MOTIVO = 'mayoreo nuevo';

async function migUp(rel: string, k: Knex): Promise<void> {
  const m = createRequire(__filename)(resolvePath(__dirname, rel)) as { up: (k: Knex) => Promise<void> };
  await m.up(k);
}

suite('[CPK.1.7.3] el precio por volumen (Postgres real, transacción revertida)', () => {
  let knex: Knex;
  let trx: Knex.Transaction;
  let servidores: string[] = [];
  const U: Record<string, string> = {};
  let n = 0;
  const clave = () => `CPKIT${(++n).toString(36)}${Math.random().toString(36).slice(2, 6)}`.toUpperCase();

  /** Corre el servicio con el tenant puesto y, por omisión, con el rol de la app (ley 8). */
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
  const ctx = (uid: string, tenant = M) => ({ requireTenantId: () => tenant, get: () => ({ tenantId: tenant, userId: uid, username: 'cpk-it' }) });
  /** `[CPK.1.4]` El almacenamiento, de mentira: la subida y la firma no tocan la base, y aquí se prueba la base. */
  const almacen = { signedUrl: async (key: string) => `https://firmado.invalid/${key}` };
  const como = (p: string, o: { tenant?: string; comoApp?: boolean } = {}) =>
    // `[CPK.1.8.5]` Este tipo ya no se propone; aquí se crea para probar que los que quedaron abiertos siguen su camino.
    Object.assign(new ProductPriceChangesService(corredor(o.tenant ?? M, o.comoApp ?? true) as never, ctx(U[p], o.tenant) as never, almacen as never), { reemplazados: [] });

  /** Un producto homogéneo: costo 2.50, markup 10 → 2.75, y dos niveles: 3 a 5 con 5 % → 2.63 · 6 en adelante con 3 % → 2.58. */
  async function producto(numera = 0): Promise<string> {
    const k = clave();
    for (const s of servidores) {
      await trx('kepler_ods.kdii').insert({
        sucursal: s, c1: k, c2: 'PRODUCTO DE PRUEBA CPK', c8: '00010', c11: 'PZA', c80: '', c83: '', c81: 0, c84: 0,
        c77: '2.50', c78: 0, c79: 0, c87: 10, c88: 0, c89: 0, c90: 2.75, c91: 0, c92: 0, c18: 0, c19: 0,
      });
      await trx('kepler_ods.kdpv_prov_prod').insert({ sucursal: s, c1: '00010', c2: k, c4: 2.5, c5: 0, c6: 0, c8: 2.5, c9: 0, c10: 0 });
      await trx('kepler_ods.kdpv_prod_util').insert({ sucursal: s, c1: k, c2: 'PZA', c3: numera, c4: 3, c5: 5, c6: 5, c7: 2.63 });
      await trx('kepler_ods.kdpv_prod_util').insert({ sucursal: s, c1: k, c2: 'PZA', c3: numera + 1, c4: 6, c5: 999999, c6: 3, c7: 2.58 });
    }
    return k;
  }
  /** Una negativa directa contra la base, en un savepoint: un error en la transacción de afuera la abortaría entera. */
  const enLaBase = (sql: string, b: unknown[]) => trx.transaction((sp) => sp.raw(sql, b as any));
  const falla = async (p: Promise<unknown>, patron: RegExp) => {
    const e = await p.then(() => null, (x) => x);
    expect(e, 'tenía que fallar').not.toBeNull();
    expect(`${e?.response?.code ?? ''} ${e?.status ?? ''} ${e?.message ?? ''}`).toMatch(patron);
  };

  beforeAll(async () => {
    knex = knexFactory({ client: 'pg', connection: URL, pool: { min: 1, max: 1 } });
    const { rows } = await knex.raw('SELECT system_identifier::text AS sid FROM pg_control_system()');
    if (rows[0].sid === SID_PROD) throw new Error('⛔ TP_IT_DB apunta a PRODUCCIÓN. Abortado.');
    trx = await knex.transaction();
    await trx.raw(`SELECT set_config('app.tenant_id', ?, true)`, [M]);
    const hayRastro = (await trx.raw(`SELECT to_regclass('analytics.state_transitions') AS t`)).rows[0].t;
    if (!hayRastro) await migUp(MIG('20261211132045_icr_r3a_el_estado_del_folio_deja_rastro.js'), trx);
    if (!hayRastro) await migUp(MIG('20261214104058_icr_r3b_el_mapa_del_estado_frena.js'), trx);
    // Idempotentes: en el CI ya están aplicadas; aquí se vuelven a correr dentro de la transacción revertida.
    await migUp(MIG('20261220214656_cpk_1_1_propuesta_de_costo_y_precio.js'), trx);
    await migUp(MIG('20261221125544_cpk_1_3_llaves_proponer_y_aprobar.js'), trx);
    await migUp(MIG('20261229180500_cpk_1_7_1_precio_por_volumen.js'), trx);
    // La base del CI no llega a la versión vigente de `product_volume_tiers` (le falta la vista del costo): aquí se
    // completa, con el costo de la ficha, y se corre su última migración. Sin eso el caso 6 compara contra la vista vieja.
    if (!(await trx.raw(`SELECT to_regclass('analytics.v_kepler_standard_cost') AS v`)).rows[0].v) {
      await trx.raw(`CREATE VIEW analytics.v_kepler_standard_cost AS SELECT sucursal, c1 AS sku, NULLIF(c77::text, '')::numeric AS costo_estandar FROM kepler_ods.kdii`);
      await migUp(MIG('20261106144119_product_volume_tiers_costo_materializado.js'), trx);
    }

    // Las bases esperadas: las que ya tenga la base de prueba, y si no hay dos, dos de mentira.
    servidores = ((await trx.raw(`SELECT DISTINCT kepler_code AS s FROM commercial.warehouses WHERE deleted_at IS NULL AND kepler_code ~ '^[0-9]{2}$' ORDER BY 1`)).rows as { s: string }[]).map((r) => r.s);
    for (const s of ['98', '99']) {
      if (servidores.length >= 2) break;
      await trx('commercial.warehouses').insert({ tenant_id: M, code: `CPKIT-${s}`, name: `CPK.1.3 ${s}`, kepler_code: s });
      servidores.push(s);
    }
    // La base del CI no trae este puesto, y sin él las personas de la prueba no entran (`fk_users_tenant_role`).
    await trx.raw(`INSERT INTO identity.role_permissions (tenant_id, role_name, permissions) VALUES (?, 'auxiliar_compras', '{}'::jsonb) ON CONFLICT (tenant_id, role_name) DO NOTHING`, [M]);
    for (const p of ['compras', 'jefa', 'otro']) {
      const [u] = await trx('identity.users').insert({ tenant_id: M, username: `cpkit_${p}_${clave().toLowerCase()}`, nombre: `CPK ${p}`, password_hash: 'x', role_name: 'auxiliar_compras' }).returning('id');
      U[p] = u.id;
    }
  });

  afterAll(async () => {
    await trx?.rollback().catch(() => undefined);
    await knex?.destroy();
  });

  type Nivel = { from: string; to?: string | null; markup?: string; price?: string };
  const volumen = (k: string, levels: Nivel[], extra: Record<string, unknown> = {}) =>
    ({ product_code: k, kind: 'volume' as const, tiers: [{ unit: 'PZA', levels }], reason: MOTIVO, ...extra });
  const NUEVA: Nivel[] = [{ from: '3', to: '9', markup: '4' }, { from: '10', to: null, markup: '2' }];
  /** Pone el producto en el catálogo de la Suite con su precio normal: sin eso la vista no publica nada. */
  async function enCatalogo(k: string, normal: number): Promise<string> {
    const marca = (await trx('catalog.brands').where({ tenant_id: M }).first('id'))
      ?? (await trx('catalog.brands').insert({ tenant_id: M, nombre: 'MARCA CPK DE PRUEBA' }).returning('id'))[0];
    const [p] = await trx('catalog.products').insert({ tenant_id: M, sku: k, nombre: `PRODUCTO DE PRUEBA ${k}`, brand_id: marca.id }).returning('id');
    const lista = (await trx('commercial.price_lists').where({ tenant_id: M, code: 'BASE-MXN' }).first('id'))
      ?? (await trx('commercial.price_lists').insert({ tenant_id: M, code: 'BASE-MXN', name: 'Base' }).returning('id'))[0];
    await trx('commercial.product_prices').insert({ tenant_id: M, product_id: p.id, price_list_id: lista.id, price: normal, min_qty: 1 });
    return p.id;
  }
  const deLaVista = async (productId: string) =>
    ((await trx('analytics.product_volume_tiers').where({ product_id: productId }).orderBy('min_qty').select('min_qty', 'price')) as { min_qty: number; price: string }[])
      .map((r) => ({ min_qty: Number(r.min_qty), price: String(r.price) }));

  it('1 · proponer guarda la escala completa en cada base y nace con rastro', async () => {
    const k = await producto();
    const vista = await como('compras').vistaPrevia(volumen(k, NUEVA));
    expect(vista).toMatchObject({ why_not: [], can_propose: true, applies_without_second_signature: false, fields_total: 8 * servidores.length });
    expect(vista.volume?.scales).toEqual([{ unit: 'PZA', removed: 0, levels: [
      { from: '3', to: '9', markup: '4.0000', price: '2.60' }, { from: '10', to: '999999', markup: '2.0000', price: '2.55' }] }]);
    const r = await como('compras').proponer(volumen(k, NUEVA));
    expect(r).toMatchObject({ status: 'proposed', outcome: 'done' });
    const filas = await trx('commercial.product_price_change_fields').where({ change_id: r.id, server: servidores[0] }).orderBy(['row_key', 'field']);
    expect(filas.map((c: any) => `${c.kepler_table} ${c.row_key} ${c.field} ${Number(c.old_value)} → ${c.planned_value}`)).toEqual([
      'kdpv_prod_util PZA|0 c4 3 → 3', 'kdpv_prod_util PZA|0 c5 5 → 9', 'kdpv_prod_util PZA|0 c6 5 → 4.0000', 'kdpv_prod_util PZA|0 c7 2.63 → 2.60',
      'kdpv_prod_util PZA|1 c4 6 → 10', 'kdpv_prod_util PZA|1 c5 999999 → 999999', 'kdpv_prod_util PZA|1 c6 3 → 2.0000', 'kdpv_prod_util PZA|1 c7 2.58 → 2.55']);
    const fila = await trx('commercial.product_price_changes').where({ id: r.id }).first();
    expect(fila).toMatchObject({ kind: 'volume', planner_version: 'CPK.1.7.2@2026-12-29' });
    expect(await trx('analytics.state_transitions').where({ entity_id: r.id }).select('from_status', 'to_status')).toEqual([{ from_status: null, to_status: 'proposed' }]);
  });

  it('2 · un nivel que se quita se guarda vacío', async () => {
    const k = await producto();
    const r = await como('compras').proponer(volumen(k, [{ from: '3', to: null, price: '2.60' }]));
    const quita = await trx('commercial.product_price_change_fields').where({ change_id: r.id, row_key: 'PZA|1' }).select('planned_value');
    expect(quita.length).toBe(4 * servidores.length);
    expect(quita.every((x: any) => x.planned_value === '')).toBe(true);
    const d = await como('jefa').detalle(r.id);
    expect(d.volume?.scales).toEqual([{ unit: 'PZA', removed: 1, levels: [{ from: '3', to: '999999', markup: '4.0000', price: '2.60' }] }]);
  });

  it('3 · ⛔ siempre segunda firma, también con documento', async () => {
    const k = await producto();
    const r = await como('compras').proponer(volumen(k, NUEVA, { evidence_url: 'https://ejemplo.invalid/acuerdo.pdf' }));
    expect(r.status).toBe('proposed');
    await falla(como('compras').aprobar(r.id), /QUIEN_PROPONE_NO_DECIDE/);
    await falla(enLaBase(`UPDATE commercial.product_price_changes SET status = 'approved', decided_by = created_by, decided_at = now() WHERE id = ?`, [r.id]), /ppc_no_autoaprobacion_ck|23514/);
    expect(await como('jefa').aprobar(r.id)).toMatchObject({ status: 'approved', outcome: 'done', message: 'Aprobado: captúralo en el Concentrador y la Suite lo cierra sola cuando lo vea en Kepler.' });
  });

  it('4 · ⛔ la misma captura en otro orden no duplica; otra escala es un choque', async () => {
    const k = await producto();
    const a = await como('compras').proponer(volumen(k, NUEVA));
    const b = await como('compras').proponer(volumen(k, [{ from: '10.00', markup: '2.0' }, { from: '3', to: '9', markup: '4.0000' }]));
    expect(b).toMatchObject({ id: a.id, outcome: 'already' });
    await falla(como('compras').proponer(volumen(k, [{ from: '3', to: null, markup: '4' }])), /CAMBIO_ACTIVO|409/);
  });

  it('5 · ⛔ si en Kepler cambia sólo una cantidad, se vence al aprobar', async () => {
    const k = await producto();
    const r = await como('compras').proponer(volumen(k, NUEVA));
    await trx('kepler_ods.kdpv_prod_util').where({ sucursal: servidores[0], c1: k, c3: 0 }).update({ c4: 4 });
    expect(await como('jefa').aprobar(r.id)).toMatchObject({ status: 'expired', outcome: 'expired' });
  });

  it('6 · ⭐ lo publicado antes y después es lo que dice la vista viva', async () => {
    // Numerada 1, 2: hoy no publica nada. Al quedar 0, 1 aparece el nivel de 3 piezas.
    for (const [numera, niveles] of [[1, NUEVA], [0, NUEVA], [0, [{ from: '3', to: null, markup: '-2' }]]] as [number, Nivel[]][]) {
      const k = await producto(numera);
      const id = await enCatalogo(k, 2.75);
      const v = (await como('compras').vistaPrevia(volumen(k, niveles))).volume;
      expect(v?.published.flatMap((p) => (p.before ? [p.before] : []))).toEqual(await deLaVista(id));
      // Kepler guarda: borra los niveles de la unidad y los escribe desde 0.
      await trx('kepler_ods.kdpv_prod_util').where({ c1: k }).del();
      for (const s of servidores) for (const [i, l] of (v?.scales[0].levels ?? []).entries())
        await trx('kepler_ods.kdpv_prod_util').insert({ sucursal: s, c1: k, c2: 'PZA', c3: i, c4: l.from, c5: l.to, c6: l.markup, c7: l.price });
      expect(v?.published.flatMap((p) => (p.after ? [p.after] : []))).toEqual(await deLaVista(id));
    }
    // CONTROL: que las dos listas no estén vacías por casualidad.
    const k = await producto(1);
    await enCatalogo(k, 2.75);
    expect((await como('compras').vistaPrevia(volumen(k, NUEVA))).volume?.published).toEqual([
      { unit: 'PZA', base_unit: 'PZA', before: null, after: { min_qty: 3, price: '2.6000' }, why_not_after: null }]);
  });

  it('7 · quien aprueba ve los avisos y lo publicado que vio quien propuso', async () => {
    const k = await producto();
    const niveles: Nivel[] = [{ from: '3', to: null, markup: '-2' }];
    const vista = await como('compras').vistaPrevia(volumen(k, niveles));
    expect(vista.servers[0].notices.join(' ')).toMatch(/bajo el costo/);
    const r = await como('compras').proponer(volumen(k, niveles));
    const d = await como('jefa').detalle(r.id);
    expect(d.servers.map((s) => s.notices)).toEqual(vista.servers.map((s) => s.notices));
    expect(d.volume).toEqual(vista.volume);
    // ⛔ con otro tenant no se ve (ley 8)
    await falla(como('jefa', { tenant: OTRO }).detalle(r.id), /no existe|404/);
  });

  /** El testigo con el rol de la app, como corre en el servidor. */
  const revisar = (id: string, ahora: Date) => corredor(M, true).run((t) => new TestigoDeKeplerService({} as never).revisar(t, id, ahora));
  /** Kepler guarda: escribe los niveles aprobados desde 0. Los que ya no van siguen en el espejo si `limpia` es falso. */
  async function guardar(id: string, k: string, limpia: boolean): Promise<void> {
    const cs = await trx('commercial.product_price_change_fields').where({ change_id: id });
    for (const s of servidores) for (const nivel of [0, 1]) {
      const v = Object.fromEntries(cs.filter((c: any) => c.server === s && c.row_key === `PZA|${nivel}`).map((c: any) => [c.field, c.planned_value]));
      const llave = { sucursal: s, c1: k, c2: 'PZA', c3: nivel };
      if (v['c4'] === '') { if (limpia) await trx('kepler_ods.kdpv_prod_util').where(llave).del(); continue; }
      if (!(await trx('kepler_ods.kdpv_prod_util').where(llave).update(v))) await trx('kepler_ods.kdpv_prod_util').insert({ ...llave, ...v });
    }
  }
  const poner = async (tabla: string, llave: object, valores: object) => {
    if (!(await trx(tabla).where(llave).update(valores))) await trx(tabla).insert({ ...llave, ...valores });
  };
  const alDia = async (en: Date, limpieza: { status: string; suc?: string[] }) => {
    await poner('kepler_ods._sync_status', { table_name: 'kdpv_prod_util' }, { last_push_at: en });
    await poner('analytics.cron_runs', { tenant_id: M, job_key: 'cdc_reconcile_chicas' }, { status: limpieza.status, last_start: en, last_finish: en });
    for (const s of limpieza.suc ?? servidores) await poner('analytics.ods_branch_checks', { tenant_id: M, lane: 'ods_live_mirror', sucursal: s }, { last_check_at: en, last_error: null });
  };
  const estadoDe = async (id: string) => (await trx('commercial.product_price_changes').where({ id }).first()).status;

  it('8 · [CPK.1.7.4] capturado igual: visto en Kepler, y el producto queda libre', async () => {
    const k = await producto();
    const r = await como('compras').proponer(volumen(k, NUEVA));
    await como('jefa').aprobar(r.id);
    expect(await revisar(r.id, new Date())).toBe('sin_captura');
    await guardar(r.id, k, true);
    expect(await revisar(r.id, new Date())).toBe('visto');
    expect(await trx('commercial.product_price_changes').where({ id: r.id }).first()).toMatchObject({ status: 'captured', match: 'match' });
    expect((await como('compras').proponer(volumen(k, [{ from: '4', to: null, markup: '3' }]))).status).toBe('proposed');
  });

  it('9 · [CPK.1.7.4] ⛔ un nivel viejo de sobra no cierra ni vence hasta que el espejo se limpió de verdad', async () => {
    const t0 = new Date(), mas = (min: number) => new Date(t0.getTime() + min * 60_000), tarde = new Date(t0.getTime() + ESPERA_MS + 60_000);
    const nuevo = async () => {
      const k = await producto();
      const r = await como('compras').proponer(volumen(k, [{ from: '3', to: null, markup: '4' }]));
      await como('jefa').aprobar(r.id);
      await guardar(r.id, k, false);
      expect(await revisar(r.id, t0)).toBe('en_curso');
      return { k, id: r.id };
    };
    const a = await nuevo();
    const sobra = await trx('commercial.product_price_change_fields').where({ change_id: a.id, row_key: 'PZA|1', field: 'c4' });
    expect(sobra.every((c: any) => c.result === 'not_seen' && Number(c.observed_value) === 6)).toBe(true);
    await alDia(mas(60), { status: 'error' });
    expect(await revisar(a.id, tarde)).toBe('en_curso'); // la limpieza no terminó bien
    await trx('kepler_ods.kdpv_prod_util').where({ c1: a.k, c3: 1 }).del(); // el espejo se limpia: era del espejo
    expect(await revisar(a.id, tarde)).toBe('visto');

    const b = await nuevo();
    await alDia(mas(60), { status: 'ok' });
    await trx('analytics.ods_branch_checks').where({ tenant_id: M, lane: 'ods_live_mirror' }).update({ last_error: 'no conecta' });
    // El carril rápido sí las revisó, pero no trae esta tabla: no prueba nada.
    for (const s of servidores) await poner('analytics.ods_branch_checks', { tenant_id: M, lane: 'ods_live_hot', sucursal: s }, { last_check_at: mas(60), last_error: null });
    expect(await revisar(b.id, tarde)).toBe('en_curso'); // ⛔ «ok», pero sin revisar las sucursales
    await alDia(mas(60), { status: 'ok' });
    expect(await revisar(b.id, tarde)).toBe('vencido'); // CONTROL: limpio y revisado, la sobra sí es de Kepler
    expect(await estadoDe(b.id)).toBe('expired');
  });
});
