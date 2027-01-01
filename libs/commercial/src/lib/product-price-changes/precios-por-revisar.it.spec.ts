/**
 * ⭐ `[CPK.1.9.5]` — **«Precios por revisar», con el servicio real contra Postgres real** y el rol de la app. Todo se revierte.
 *
 *  1. ⛔ la consulta encuentra lo mismo que `cruzadosEntreUnidades`, la cuenta del freno, en productos al azar;
 *  2. dice el precio más alejado de su mínimo, dónde, y lo que más se vende primero; corregido, sale solo;
 *  3. sin venta, descontinuado o de un centavo no entra. CONTROL: con la regla vacía no hay ninguno;
 *  4. un costo nuevo visto en Kepler lo pone hasta que se redondea (D27);
 *  5. se topa sin mentir el total, y sólo la abre quien propone o quien aprueba.
 *
 * ⛔ Sólo base LOCAL (`TP_IT_DB`), verificada por `system_identifier`. Sin la variable se salta y lo DICE.
 */
import 'reflect-metadata';
import { ANY_PERMISSIONS_KEY, Permission } from '@megadulces/platform-core';
import { ProductPriceChangesController } from './product-price-changes.controller';
import { createRequire } from 'node:module';
import { resolve as resolvePath } from 'node:path';
import knexFactory, { type Knex } from 'knex';
import { baseRealDisponible } from '@megadulces/contracts/testing/suite-contra-base-real';
import { cruzadosEntreUnidades } from '@megadulces/platform-core';
import { armarEstados } from './estado-de-precio';
import { FICHAS_DEL_PRODUCTO_SQL, LISTA_DEL_PRODUCTO_SQL, TRAMOS_DEL_PRODUCTO_SQL } from './estado-de-precio.sql';
import { ProductPriceChangesService } from './product-price-changes.service';

/* eslint-disable @typescript-eslint/no-explicit-any */

const { medir, URL } = baseRealDisponible('la lista de precios por revisar no se ejerce contra base real', '[CPK.1.9.5]');
const suite = medir ? describe : describe.skip;
const SID_PROD = '7688376744939610156';
const M = '00000000-0000-0000-0000-00000000d01c';
const MIG = (f: string) => `../../../../../database/migrations-newdb/${f}`;

async function migUp(rel: string, k: Knex): Promise<void> {
  const m = createRequire(__filename)(resolvePath(__dirname, rel)) as { up: (k: Knex) => Promise<void> };
  await m.up(k);
}

suite('[CPK.1.9.5] precios por revisar (Postgres real, transacción revertida)', () => {
  let knex: Knex;
  let trx: Knex.Transaction;
  let servidores: string[] = [];
  const U: Record<string, string> = {};
  let n = 0;
  const clave = () => `CPKPR${(++n).toString(36)}${Math.random().toString(36).slice(2, 6)}`.toUpperCase();

  /** Corre el servicio con el tenant puesto y con el rol de la app (ley 8). */
  const corredor = {
    run: <T>(fn: (t: Knex.Transaction) => Promise<T>) =>
      trx.transaction(async (sp) => {
        await sp.raw(`SELECT set_config('app.tenant_id', ?, true)`, [M]);
        await sp.raw(`SET LOCAL ROLE app_runtime`);
        const r = await fn(sp);
        // ⚠️ SET LOCAL dura hasta el final de la transacción de AFUERA: se devuelve el rol.
        await sp.raw(`RESET ROLE`);
        return r;
      }),
  };
  const ctx = (uid: string) => ({ requireTenantId: () => M, get: () => ({ tenantId: M, userId: uid, username: 'cpk-it' }) });
  const almacen = { signedUrl: async (key: string) => `https://firmado.invalid/${key}` };
  const como = (p: string) => new ProductPriceChangesService(corredor as never, ctx(U[p]) as never, almacen as never);
  /** Las dos reglas del tenant, como dato (ley 5). */
  const minimo = async (pct: number | null, redondea = true) => {
    await trx('commercial.pricing_settings').insert({ tenant_id: M, ...(redondea ? { redondeo_modo: '50_arriba', redondeo_tope_pct: 2 } : { redondeo_modo: null, redondeo_tope_pct: null }), min_unit_gap_pct: pct })
      .onConflict('tenant_id').merge(['redondeo_modo', 'redondeo_tope_pct', 'min_unit_gap_pct']);
  };
  /**
   * Las otras pruebas de este cambio alteran estas tablas y se rinden a los 5 s. Ésta espera a que terminen sin formarse en la
   * fila (NOWAIT): formada, las detenía. Medido el 2026-12-31: sin esto, una de las otras se caía en 3 de 3 corridas.
   */
  async function esperarTurno(): Promise<void> {
    for (let i = 0; i < 240; i++) {
      if (!(await trx.raw(`SELECT to_regclass('commercial.product_price_changes') AS t`)).rows[0].t) return;
      const libre = await trx.transaction((sp) => sp.raw('LOCK TABLE commercial.product_price_changes IN ACCESS EXCLUSIVE MODE NOWAIT')).then(() => true, (e) => { if (e.code !== '55P03') throw e; return false; });
      if (libre) return;
      await new Promise((r) => setTimeout(r, 250));
    }
    throw new Error('las tablas del cambio de precio siguen ocupadas después de un minuto');
  }

  beforeAll(async () => {
    knex = knexFactory({ client: 'pg', connection: URL, pool: { min: 1, max: 1 } });
    const { rows } = await knex.raw('SELECT system_identifier::text AS sid FROM pg_control_system()');
    if (rows[0].sid === SID_PROD) throw new Error('⛔ TP_IT_DB apunta a PRODUCCIÓN. Abortado.');
    trx = await knex.transaction();
    await esperarTurno();
    await trx.raw(`SELECT set_config('app.tenant_id', ?, true)`, [M]);
    const hayRastro = (await trx.raw(`SELECT to_regclass('analytics.state_transitions') AS t`)).rows[0].t;
    if (!hayRastro) await migUp(MIG('20261211132045_icr_r3a_el_estado_del_folio_deja_rastro.js'), trx);
    if (!hayRastro) await migUp(MIG('20261214104058_icr_r3b_el_mapa_del_estado_frena.js'), trx);
    // Sólo si faltan: en el CI ya están, y volverlas a correr detiene las tablas para las otras pruebas de este cambio.
    const falta = !(await trx.raw(`SELECT 1 FROM pg_attribute WHERE attrelid = to_regclass('commercial.pricing_settings') AND attname = 'min_unit_gap_pct' AND NOT attisdropped`)).rows.length;
    if (falta) for (const f of ['20261220214656_cpk_1_1_propuesta_de_costo_y_precio.js', '20261221125544_cpk_1_3_llaves_proponer_y_aprobar.js',
      '20261229180500_cpk_1_7_1_precio_por_volumen.js', '20261230005057_cpk_1_8_1_ficha_unica.js', '20261231163438_cpk_1_9_1_minimo_entre_unidades.js']) await migUp(MIG(f), trx);

    // La venta es una vista que se refresca de noche: dentro de esta transacción la sustituye una tabla con lo que hace falta.
    const venta = 'mv_kepler_standard_cost_activity';
    if ((await trx.raw(`SELECT to_regclass('analytics.${venta}') AS t`)).rows[0].t) await trx.raw(`ALTER MATERIALIZED VIEW analytics.${venta} RENAME TO ${venta}_real`);
    await trx.raw(`CREATE TABLE analytics.${venta} (sucursal text, sku text, venta_bruta numeric); GRANT SELECT ON analytics.${venta} TO app_runtime`);

    // Las bases esperadas: las que ya tenga la base de prueba, y si no hay dos, dos de mentira.
    servidores = ((await trx.raw(`SELECT DISTINCT kepler_code AS s FROM commercial.warehouses WHERE deleted_at IS NULL AND kepler_code ~ '^[0-9]{2}$' ORDER BY 1`)).rows as { s: string }[]).map((r) => r.s);
    for (const s of ['98', '99']) {
      if (servidores.length >= 2) break;
      await trx('commercial.warehouses').insert({ tenant_id: M, code: `CPKPR-${s}`, name: `CPK.1.9.5 ${s}`, kepler_code: s });
      servidores.push(s);
    }
    // La base del CI no trae este puesto, y sin él las personas de la prueba no entran (`fk_users_tenant_role`).
    await trx.raw(`INSERT INTO identity.role_permissions (tenant_id, role_name, permissions) VALUES (?, 'auxiliar_compras', '{}'::jsonb) ON CONFLICT (tenant_id, role_name) DO NOTHING`, [M]);
    for (const p of ['compras', 'jefa']) {
      const [u] = await trx('identity.users').insert({ tenant_id: M, username: `cpkpr_${p}_${clave().toLowerCase()}`, nombre: `CPK ${p}`, password_hash: 'x', role_name: 'auxiliar_compras' }).returning('id');
      U[p] = u.id;
    }
  }, 90_000);
  beforeEach(() => minimo(0.5));

  afterAll(async () => {
    await trx?.rollback().catch(() => undefined);
    await knex?.destroy();
  });

  type Precios = { u?: [string, string, string]; f?: [number, number]; p: [number, number, number]; t?: [string, number, number][]; d?: string };
  async function producto(x: Precios | ((s: string, i: number) => Precios), venta = 100, k = clave()): Promise<string> {
    const fichas: object[] = [], tramos: object[] = [];
    for (const [i, s] of servidores.entries()) {
      const { u = ['PZA', 'CJA', ''], f = [10, 0], p, t = [], d = 'PRODUCTO DE PRUEBA CPK' } = typeof x === 'function' ? x(s, i) : x;
      fichas.push({ sucursal: s, c1: k, c2: d, c8: '00010', c11: u[0], c80: u[1], c83: u[2], c81: f[0], c84: f[1],
        c77: 40, c78: 400, c79: 0, c87: 20, c88: 10, c89: 0, c90: p[0], c91: p[1], c92: p[2], c18: 0, c19: 0 });
      for (const [j, [un, desde, precio]] of t.entries()) tramos.push({ sucursal: s, c1: k, c2: un, c3: j, c4: desde, c5: 999999, c6: 15, c7: precio });
    }
    await trx('kepler_ods.kdii').insert(fichas);
    if (tramos.length) await trx('kepler_ods.kdpv_prod_util').insert(tramos);
    if (venta) await trx('analytics.mv_kepler_standard_cost_activity').insert({ sucursal: servidores[0], sku: k, venta_bruta: venta });
    return k;
  }
  const lista = (tope?: number) => como('compras').porRevisar(tope);
  const de = async (k: string) => (await lista()).items.find((x) => x.product_code === k);

  it('1 · ⛔ la consulta encuentra lo mismo que la cuenta del freno, en 120 productos al azar', async () => {
    let semilla = 20261231;
    const azar = (n: number) => { semilla = (semilla * 1103515245 + 12345) % 2147483648; return semilla % n; };
    const nuestros: string[] = [], formas: Precios['u'][] = [['PZA', 'CJA', ''], ['PZA', 'PAQ', 'CJA'], ['PZA', 'PZA', 'CJA'], ['PAQ', 'CJA', 'CJA'], ['pza ', 'CJA', '']];
    for (let i = 0; i < 120; i++) {
      const u = formas[azar(formas.length)] as [string, string, string], base = 500 + azar(9000), f1 = u[1].trim() === u[0].trim() ? 1 : [3, 7, 10, 12.5][azar(4)], f2 = u[2] ? f1 * [1, 2, 6][azar(3)] : 0;
      const cerca = (veces: number) => Math.round(base * veces * (0.985 + azar(30) / 1000)) / 100; // alrededor del mínimo, a los dos lados
      const deLaRed: Precios = { u, f: [f1, f2], p: [base / 100, azar(12) ? cerca(f1) : 0, f2 ? cerca(f2) : 0], t: [[u[0].trim(), 3, azar(9) ? cerca(1) : 0], [u[0].trim(), 100, cerca(0.99)], ...(azar(2) ? [[u[1], 3, cerca(f1)] as [string, number, number]] : [])] };
      nuestros.push(await producto((_s, j) => (j === 1 && i % 5 === 0 ? { ...deLaRed, p: [deLaRed.p[0], cerca(f1), deLaRed.p[2]] } : deLaRed), 1 + azar(500)));
    }
    const por = new Map((await lista()).items.map((x) => [x.product_code, x]));
    let cruzados = 0;
    for (const k of nuestros) {
      const [f, l, t] = [await trx.raw(FICHAS_DEL_PRODUCTO_SQL, [k]), await trx.raw(LISTA_DEL_PRODUCTO_SQL, [k]), await trx.raw(TRAMOS_DEL_PRODUCTO_SQL, [k])];
      const malos = cruzadosEntreUnidades(armarEstados(f.rows, l.rows, t.rows), '0.500'), fila = por.get(k);
      expect([k, !!fila, fila?.servers ?? []]).toEqual([k, malos.length > 0, [...new Set(malos.map((m) => m.servidor))].sort()]);
      if (!fila) continue;
      cruzados++;
      expect(fila.prices_below).toBe(new Set(malos.map((m) => m.texto.replace(/ queda en .*/, ''))).size);
      // El que se muestra es uno de los del freno, con su precio, su mínimo y lo que sale por la mayor.
      expect(malos.map((m) => m.texto).some((x) => x.includes(`$${fila.price},`) && x.endsWith(`$${fila.minimum}`) && x.includes(`sale a $${fila.price_by_larger} `)), `${k} ${JSON.stringify(fila)} ${JSON.stringify(malos)}`).toBe(true);
    }
    expect(cruzados).toBeGreaterThan(30);
    expect(cruzados).toBeLessThan(115);
  }, 60_000);

  it('2 · el más alejado de su mínimo, dónde, y primero lo que más se vende; corregido, sale solo', async () => {
    // La caja de 10 a 440.00: por caja sale a 44.00 y el mínimo de 0.5 % es 44.22.
    const poco = await producto({ p: [48, 440, 0], t: [['PZA', 3, 44], ['PZA', 6, 43]] }, 1e9), mucho = await producto((_s, i) => ({ p: [48, 440, 0], t: [['PZA', 3, i ? 46 : 44]] }), 2e9);
    const l = await lista();
    expect(l.items.slice(0, 2).map((x) => x.product_code)).toEqual([mucho, poco]);
    expect(l.items[1]).toMatchObject({ reasons: ['unit_gap'], unit: 'PZA', from: '6', price: '43.00', minimum: '44.22', larger_unit: 'CJA', price_by_larger: '44.00', prices_below: 2, servers: servidores, active_change: null });
    expect(l.items[0]).toMatchObject({ from: '3', price: '44.00', prices_below: 1, servers: [servidores[0]] });
    expect(l).toMatchObject({ min_unit_gap_pct: '0.500', rounding_on: true, servers_total: servidores.length });
    await trx('kepler_ods.kdpv_prod_util').where({ c1: poco }).update({ c7: 44.5 });
    expect(await de(poco)).toBeUndefined();
  });

  it('3 · sin venta, descontinuado o de un centavo no entra. CONTROL: con la regla vacía, ninguno', async () => {
    const malo: Precios = { p: [44, 440, 0] };
    const vivo = await producto(malo), otros = [await producto(malo, 0), await producto({ ...malo, d: '* DESCONTINUADO' }), await producto({ p: [0.01, 440, 0] })];
    const claves = (await lista()).items.map((x) => x.product_code);
    expect(claves).toContain(vivo);
    for (const k of otros) expect(claves).not.toContain(k);
    await minimo(null);
    expect(await lista()).toMatchObject({ items: [], total: 0, by_reason: { unit_gap: 0, new_cost: 0 }, min_unit_gap_pct: null });
  });

  it('4 · D27: un costo visto en Kepler lo pone hasta que se redondea; con el redondeo apagado, no', async () => {
    const k = await producto({ p: [48.13, 440, 0] }), redondo = await producto({ p: [48.5, 440, 0] });
    /** Un cambio ya visto en Kepler, puesto directo: su recorrido lo prueba el testigo. */
    const costo = async (product_code: string, kind = 'supplier_cost', captured_at = '2026-12-30T12:00:00-06:00') => {
      await trx.raw('SET LOCAL session_replication_role = replica');
      await trx('commercial.product_price_changes').insert({ tenant_id: M, product_code, kind, status: 'captured', match: 'match', inputs: '{}', proposed: '{}', planner_version: 'it', reason: 'prueba', created_by: U['compras'], decided_by: U['jefa'], decided_at: captured_at, captured_at });
      await trx.raw('SET LOCAL session_replication_role = DEFAULT');
    };
    await costo(k); await costo(redondo);
    expect(await de(k)).toMatchObject({ reasons: ['new_cost'], unit: null, price: null, servers: [], cost_seen_at: '2026-12-30T18:00:00.000Z' });
    expect(await de(redondo)).toBeUndefined();
    await minimo(0.5, false);
    expect(await de(k)).toBeUndefined();
    await minimo(0.5);
    await costo(k, 'price_sheet', '2026-12-30T13:00:00-06:00');
    expect(await de(k)).toBeUndefined();
  });

  it('5 · topada, dice cuántos son en total; y la abre quien propone o quien aprueba', async () => {
    await producto({ p: [44, 440, 0] }); await producto({ p: [44, 440, 0] });
    const todos = await lista(), una = await lista(1);
    expect(una.items).toHaveLength(1);
    expect(una.total).toBe(todos.items.length);
    expect(una.by_reason).toEqual(todos.by_reason);
    const llaves = Reflect.getMetadata(ANY_PERMISSIONS_KEY, ProductPriceChangesController.prototype.porRevisar) as Permission[];
    expect([...llaves].sort()).toEqual([Permission.COMMERCIAL_PRICE_CHANGE_APROBAR, Permission.COMMERCIAL_PRICE_CHANGE_PROPONER].sort());
  });
});
