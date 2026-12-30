/**
 * ⭐ `[CPK.1.8.3]` — **La ficha única (markup, precio y volumen en una propuesta), con el servicio real contra Postgres
 * real** (ley 6), con el rol de la app y con lo que manda la pantalla. Todo dentro de una transacción que se revierte.
 *
 *  1. la vista previa sugiere con la regla guardada, y proponer guarda la ficha, el historial y la escala, una casilla por campo;
 *  2. ⛔ 75: sin la huella de la vista previa, o si Kepler o la regla cambiaron desde entonces, no se propone;
 *  3. ⛔ 68: si la regla de redondeo cambia entre proponer y aprobar, vence; si cambia Kepler, también. CONTROL: sin cambio, se aprueba;
 *  4. 69: la misma captura en otro orden devuelve la que ya estaba, aunque la huella ya sea vieja; otra es un choque;
 *  5. ⛔ siempre segunda firma, también con documento;
 *  6. con la regla apagada calcula los niveles y no redondea; ⛔ con una regla que no es de aquí, lo dice;
 *  7. ⭐ lo que decimos que se publica después es lo que dice la vista viva con el precio normal NUEVO;
 *  8. quien aprueba ve lo sugerido, lo puesto a mano y los avisos que vio quien propuso; ⛔ otro tenant, no;
 *  9. ⛔ con sólo la ficha capturada, el testigo no la cierra ni la vence (`[CPK.1.8.4]`, `testigo-de-ficha-unica.it.spec.ts`).
 *
 * ⛔ Sólo base LOCAL (`TP_IT_DB`), verificada por `system_identifier`. Sin la variable se salta y lo DICE.
 */
import { createRequire } from 'node:module';
import { resolve as resolvePath } from 'node:path';
import knexFactory, { type Knex } from 'knex';
import { baseRealDisponible } from '@megadulces/contracts/testing/suite-contra-base-real';
import { ProductPriceChangesService } from './product-price-changes.service';
import { TestigoDeKeplerService } from './testigo-de-kepler.service';

/* eslint-disable @typescript-eslint/no-explicit-any */

const { medir, URL } = baseRealDisponible('la ficha única de precios no se ejerce contra base real', '[CPK.1.8.3]');
const suite = medir ? describe : describe.skip;
const SID_PROD = '7688376744939610156';
const M = '00000000-0000-0000-0000-00000000d01c';
const OTRO = '00000000-0000-0000-0000-0000000000ff';
const MIG = (f: string) => `../../../../../database/migrations-newdb/${f}`;
const MOTIVO = 'baja de markup';

async function migUp(rel: string, k: Knex): Promise<void> {
  const m = createRequire(__filename)(resolvePath(__dirname, rel)) as { up: (k: Knex) => Promise<void> };
  await m.up(k);
}

suite('[CPK.1.8.3] la ficha única de markup, precio y volumen (Postgres real, transacción revertida)', () => {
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
    new ProductPriceChangesService(corredor(o.tenant ?? M, o.comoApp ?? true) as never, ctx(U[p], o.tenant) as never, almacen as never);

  /** Pieza con costo 40 y markup 20 → 48.00. Niveles: 3 a 5 con 15 % → 46.00 · 6 en adelante con 12 % → 44.80. */
  async function producto(): Promise<string> {
    const k = clave();
    for (const s of servidores) {
      await trx('kepler_ods.kdii').insert({
        sucursal: s, c1: k, c2: 'PRODUCTO DE PRUEBA CPK', c8: '00010', c11: 'PZA', c80: '', c83: '', c81: 0, c84: 0,
        c77: 40, c78: 0, c79: 0, c87: 20, c88: 0, c89: 0, c90: 48, c91: 0, c92: 0, c18: 0, c19: 0,
      });
      await trx('kepler_ods.kdpv_prov_prod').insert({ sucursal: s, c1: '00010', c2: k, c4: 40, c5: 0, c6: 0, c8: 40, c9: 0, c10: 0 });
      await trx('kepler_ods.kdpv_prod_util').insert({ sucursal: s, c1: k, c2: 'PZA', c3: 0, c4: 3, c5: 5, c6: 15, c7: 46 });
      await trx('kepler_ods.kdpv_prod_util').insert({ sucursal: s, c1: k, c2: 'PZA', c3: 1, c4: 6, c5: 999999, c6: 12, c7: 44.8 });
    }
    return k;
  }
  /** La regla de redondeo del tenant, como dato (ley 5). */
  const regla = async (modo: string | null, tope: number | null) => {
    await trx('commercial.pricing_settings').insert({ tenant_id: M, redondeo_modo: modo, redondeo_tope_pct: tope })
      .onConflict('tenant_id').merge(['redondeo_modo', 'redondeo_tope_pct']);
  };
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
    await migUp(MIG('20261230005057_cpk_1_8_1_ficha_unica.js'), trx);
    await regla('50_arriba', 2);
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
  const ficha = (k: string, unidad: Record<string, unknown>, extra: Record<string, unknown> = {}) =>
    ({ product_code: k, kind: 'price_sheet' as const, sheet: [{ unit: 'PZA', ...unidad }], reason: MOTIVO, ...extra });
  /** Lo que hace la pantalla: calcula, y propone con la huella de lo que vio. */
  const proponer = async (k: string, unidad: Record<string, unknown>, extra: Record<string, unknown> = {}) => {
    const vista = await como('compras').vistaPrevia(ficha(k, unidad, extra));
    return como('compras').proponer(ficha(k, unidad, { ...extra, fingerprint: vista.fingerprint as string }));
  };
  const cambio = (id: string) => trx('commercial.product_price_changes').where({ id }).first();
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


  it('1 · sugiere con la regla guardada, y guarda una casilla por campo', async () => {
    const k = await producto();
    const vista = await como('compras').vistaPrevia(ficha(k, { markup: '17' }));
    expect(vista).toMatchObject({ why_not: [], can_propose: true, applies_without_second_signature: false });
    expect(vista.sheet).toMatchObject({ rule: { mode: '50_arriba', cap_pct: '2.000' }, also_changes: [], capture_order: [{ what: 'levels', unit: 'PZA' }, { what: 'sheet', unit: null }] });
    const [u] = vista.sheet!.units;
    expect([u.normal, ...u.levels].map((p) => [p.origin, p.exact_price, p.price, p.markup])).toEqual([
      ['suggested', '46.80', '47.00', '17.5000'], ['suggested', '44.80', '45.00', '12.5000'], ['suggested', '43.60', '44.00', '10.0000']]);
    const r = await proponer(k, { markup: '17' });
    expect(r).toMatchObject({ status: 'proposed', outcome: 'done' });
    const filas = await trx('commercial.product_price_change_fields').where({ change_id: r.id, server: servidores[0] }).orderBy(['kepler_table', 'row_key', 'field']);
    expect(filas.map((c: any) => `${c.kepler_table} ${c.row_key} ${c.field} ${c.planned_value}`)).toEqual([
      'kdii  c87 17.5000', 'kdii  c90 47.00',
      'kdpv_bitacora_precios PZA c6 48.0000', 'kdpv_bitacora_precios PZA c7 47.0000', 'kdpv_bitacora_precios PZA c8 -1.0000', `kdpv_bitacora_precios PZA c9 ${MOTIVO}`,
      'kdpv_prod_util PZA|0 c4 3', 'kdpv_prod_util PZA|0 c5 5', 'kdpv_prod_util PZA|0 c6 12.5000', 'kdpv_prod_util PZA|0 c7 45.00',
      'kdpv_prod_util PZA|1 c4 6', 'kdpv_prod_util PZA|1 c5 999999', 'kdpv_prod_util PZA|1 c6 10.0000', 'kdpv_prod_util PZA|1 c7 44.00']);
    expect(vista.fields_total).toBe(filas.length * servidores.length);
    // Lo tecleado va aparte de lo sugerido: 17 %, no 17.5.
    expect(await cambio(r.id)).toMatchObject({ kind: 'price_sheet', planner_version: 'CPK.1.8.2@2026-12-30', proposed: { sheet: [{ unit: 'PZA', markup: '17.0000', price: null, round: false, levels: null }] } });
    expect(await trx('analytics.state_transitions').where({ entity_id: r.id }).select('from_status', 'to_status')).toEqual([{ from_status: null, to_status: 'proposed' }]);
  });

  it('2 · ⛔ 75: sin huella, o con Kepler o la regla ya cambiados, no se propone', async () => {
    const k = await producto();
    await falla(como('compras').proponer(ficha(k, { markup: '17' })), /VISTA_PREVIA_VIEJA 409 Falta calcular/);
    const { fingerprint } = await como('compras').vistaPrevia(ficha(k, { markup: '17' }));
    const conEsa = () => como('compras').proponer(ficha(k, { markup: '17' }, { fingerprint: fingerprint as string }));
    await regla('50_arriba', 3);
    await falla(conEsa(), /VISTA_PREVIA_VIEJA 409 Los precios cambiaron/);
    await regla('50_arriba', 2);
    await trx('kepler_ods.kdpv_prod_util').where({ sucursal: servidores[0], c1: k, c3: 0 }).update({ c4: 4 });
    await falla(conEsa(), /VISTA_PREVIA_VIEJA 409/);
    expect(await trx('commercial.product_price_changes').where({ product_code: k })).toHaveLength(0);
    await trx('kepler_ods.kdpv_prod_util').where({ sucursal: servidores[0], c1: k, c3: 0 }).update({ c4: 3 });
    expect((await conEsa()).status).toBe('proposed'); // CONTROL: con todo como se vio, sí
  });

  it('3 · ⛔ 68: la regla o Kepler cambian entre proponer y aprobar: vence, y dice cuál', async () => {
    const a = await proponer(await producto(), { markup: '17' });
    await regla(null, null);
    expect(await como('jefa').aprobar(a.id)).toMatchObject({ status: 'expired', outcome: 'expired', message: expect.stringMatching(/la regla para redondear cambió/) });
    await regla('50_arriba', 2);
    const k = await producto(), b = await proponer(k, { markup: '17' });
    await trx('kepler_ods.kdii').where({ sucursal: servidores[0], c1: k }).update({ c87: 21, c90: 48.4 });
    expect(await como('jefa').aprobar(b.id)).toMatchObject({ status: 'expired', message: expect.stringMatching(/Kepler cambió/) });
    const c = await proponer(await producto(), { markup: '17' });
    expect(await como('jefa').aprobar(c.id)).toMatchObject({ status: 'approved', outcome: 'done' }); // CONTROL
    // Cambiar la regla después no toca lo aprobado.
    await regla('50_arriba', 1);
    expect((await cambio(c.id)).status).toBe('approved');
    await regla('50_arriba', 2);
  });

  it('4 · 69: la misma captura en otro orden no duplica; otra es un choque', async () => {
    const k = await producto();
    const niveles: Nivel[] = [{ from: '3', to: '5' }, { from: '6', to: null, markup: '9' }];
    const a = await proponer(k, { markup: '17', levels: niveles });
    const b = await como('compras').proponer({ ...ficha(k, { markup: '17.00', levels: [{ from: '6.0', markup: '9.0' }, { from: '3', to: '5.00' }] }), sheet: [
      { unit: 'CJA' }, { unit: 'pza', markup: '17.00', levels: [{ from: '6.0', markup: '9.0' }, { from: '3', to: '5.00' }] }] });
    expect(b).toMatchObject({ id: a.id, folio: a.folio, outcome: 'already' });
    await falla(proponer(k, { markup: '18' }), /CAMBIO_ACTIVO|409/);
    expect(await trx('commercial.product_price_changes').where({ product_code: k })).toHaveLength(1);
  });

  it('5 · ⛔ siempre segunda firma, también con documento', async () => {
    const r = await proponer(await producto(), { markup: '17' }, { evidence_url: 'https://ejemplo.invalid/acuerdo.pdf' });
    expect(r.status).toBe('proposed');
    await falla(como('compras').aprobar(r.id), /QUIEN_PROPONE_NO_DECIDE/);
    await falla(enLaBase(`UPDATE commercial.product_price_changes SET status = 'approved', decided_by = created_by, decided_at = now() WHERE id = ?`, [r.id]), /ppc_no_autoaprobacion_ck|23514/);
  });

  it('6 · la regla apagada calcula sin redondear; ⛔ una que no es de aquí se dice', async () => {
    const k = await producto();
    await regla(null, null);
    const v = await como('compras').vistaPrevia(ficha(k, { markup: '17' }));
    expect(v.sheet?.rule).toBeNull();
    expect([v.sheet!.units[0].normal, ...v.sheet!.units[0].levels].map((p) => p.price)).toEqual(['46.80', '44.80', '43.60']);
    await regla('99', null);
    await falla(como('compras').vistaPrevia(ficha(k, { markup: '17' })), /REGLA_DE_REDONDEO 409/);
    await regla('50_arriba', 2);
    await falla(como('compras').vistaPrevia(ficha(k, { markup: '17', price: '47' })), /PROPUESTA_INVALIDA/);
    const nada = await como('compras').vistaPrevia(ficha(k, { levels: [{ from: '3', to: '5' }, { from: '6', to: null }] }));
    expect(nada).toMatchObject({ can_propose: false, fields_total: 0 });
    expect(nada.why_not.join()).toMatch(/no hay nada que cambiar/);
  });

  it('7 · ⭐ lo publicado después usa el precio normal nuevo, igual que la vista viva', async () => {
    // El normal sube a 50 y el nivel de 3 queda en 49: contra el normal de hoy (48) no se publicaría; contra el nuevo, sí.
    // Al revés, el normal baja a 45.50 y el nivel de 3 se queda en 46: hoy se publica y después no.
    for (const [unidad, sePublica] of [[{ price: '50', levels: [{ from: '3', to: null, price: '49' }] }, true], [{ price: '45.50', levels: [{ from: '3', to: null, price: '46' }] }, false]] as const) {
      const k = await producto(), id = await enCatalogo(k, 48);
      const v = (await como('compras').vistaPrevia(ficha(k, unidad))).volume;
      expect(v?.published.flatMap((p) => (p.before ? [p.before] : []))).toEqual(await deLaVista(id));
      const l = v!.scales[0].levels[0];
      await trx('kepler_ods.kdpv_prod_util').where({ c1: k }).del();
      for (const s of servidores) await trx('kepler_ods.kdpv_prod_util').insert({ sucursal: s, c1: k, c2: 'PZA', c3: 0, c4: l.from, c5: l.to, c6: l.markup, c7: l.price });
      await trx('commercial.product_prices').where({ product_id: id }).update({ price: unidad.price });
      const despues = v?.published.flatMap((p) => (p.after ? [p.after] : []));
      expect(despues).toEqual(await deLaVista(id));
      expect(despues?.length).toBe(sePublica ? 1 : 0);
    }
  });

  it('8 · quien aprueba ve lo mismo que quien propuso; ⛔ otro tenant, no', async () => {
    const k = await producto();
    const unidad = { markup: '17', levels: [{ from: '3', to: '5', price: '43' }, { from: '6', to: null }] };
    const vista = await como('compras').vistaPrevia(ficha(k, unidad));
    expect(vista.servers[0].notices.join(' ')).toMatch(/cuesta más que 3 a 5/);
    expect(vista.sheet?.units[0].levels[0]).toMatchObject({ origin: 'manual', price: '43.00', suggested_price: '45.00', today: { price: '46' } });
    const r = await proponer(k, unidad);
    const d = await como('jefa').detalle(r.id);
    expect(d.sheet).toEqual(vista.sheet);
    expect(d.volume).toEqual(vista.volume);
    expect(d.servers.map((s) => s.notices)).toEqual(vista.servers.map((s) => s.notices));
    await falla(como('jefa', { tenant: OTRO }).detalle(r.id), /no existe|404/);
  });

  it('9 · ⛔ con sólo la ficha capturada, el testigo no la cierra ni la vence', async () => {
    const k = await producto(), r = await proponer(k, { markup: '17' });
    await como('jefa').aprobar(r.id);
    await trx('kepler_ods.kdii').where({ c1: k }).update({ c87: 17.5, c90: 47 });
    expect(await corredor(M, true).run((t) => new TestigoDeKeplerService({} as never).revisar(t, r.id, new Date()))).toBe('en_curso');
    expect((await cambio(r.id)).status).toBe('approved');
  });

  it('10 · ⛔ markup, precio y volumen por separado ya no se proponen ni se calculan; el costo sí', async () => {
    const k = await producto();
    const viejos = [{ kind: 'markup' as const, markups: ['12', null, null] }, { kind: 'price' as const, prices: ['50', null, null] }, { kind: 'volume' as const, tiers: [{ unit: 'PZA', levels: [{ from: '3', markup: '4' }] }] }];
    for (const v of viejos) {
      const dto = { product_code: k, reason: MOTIVO, ...v } as never;
      await falla(como('compras').proponer(dto), /TIPO_REEMPLAZADO 400 .*«Markup y precios»/);
      await falla(como('compras').vistaPrevia(dto), /TIPO_REEMPLAZADO 400/);
    }
    expect(await trx('commercial.product_price_changes').where({ product_code: k })).toHaveLength(0);
    expect((await proponer(k, { markup: '17' })).status).toBe('proposed'); // [control]
  });
});
