/**
 * ⭐ `[CPK.1.8.4]` — **La ficha única se captura en dos pantallas de Kepler: el testigo y el aviso a la tienda, con los
 * servicios reales contra Postgres real** (ley 6) y con el rol de la app. Todo se revierte.
 *
 *  1. ⛔ 70 y 76: la ficha sin los niveles queda a medias, dice qué falta y dónde, y marca el nivel más caro que el normal;
 *     con los niveles, cierra;
 *  2. 77: con sólo los niveles, cierra sin esperar la ficha;
 *  3. ⛔ cancelar a la mitad conserva lo visto y dice que Kepler no se regresa;
 *  4. 72: la tienda recibe el precio normal y el de volumen, y el producto cuenta una vez;
 *  5. ⛔ una unidad que Kepler movió de paso trae su cantidad; si su primer nivel no se movió, no se avisa;
 *  6. ⛔ lo detenido no tapa a lo nuevo: una corrida que se topa sigue donde quedó.
 *
 * ⛔ Sólo base LOCAL (`TP_IT_DB`), verificada por `system_identifier`. Sin la variable se salta y lo DICE.
 */
import { createRequire } from 'node:module';
import { resolve as resolvePath } from 'node:path';
import knexFactory, { type Knex } from 'knex';
import { resumirCambios } from '@megadulces/contracts';
import { baseRealDisponible } from '@megadulces/contracts/testing/suite-contra-base-real';
import { ProductPriceChangesService } from './product-price-changes.service';
import { TestigoDeKeplerService } from './testigo-de-kepler.service';
import { CommercialLabelsService } from '../commercial-labels/commercial-labels.service';

/* eslint-disable @typescript-eslint/no-explicit-any */

const { medir, URL } = baseRealDisponible('el testigo de la ficha única no se ejerce contra base real', '[CPK.1.8.4]');
const suite = medir ? describe : describe.skip;
const SID_PROD = '7688376744939610156';
const M = '00000000-0000-0000-0000-00000000d01c';
const MIG = (f: string) => `../../../../../database/migrations-newdb/${f}`;
const MOTIVO = 'baja de markup';

async function migUp(rel: string, k: Knex): Promise<void> {
  const m = createRequire(__filename)(resolvePath(__dirname, rel)) as { up: (k: Knex) => Promise<void> };
  await m.up(k);
}

suite('[CPK.1.8.4] el testigo y el aviso de la ficha única (Postgres real, transacción revertida)', () => {
  let knex: Knex;
  let trx: Knex.Transaction;
  let servidores: string[] = [];
  const U: Record<string, string> = {};
  let n = 0;
  const clave = () => `CPKFU${(++n).toString(36)}${Math.random().toString(36).slice(2, 6)}`.toUpperCase();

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

  /**
   * Pieza con costo 40 y markup 20 → 48.00, con niveles de 3 a 5 (15 % → 46.00) y de 6 en adelante (12 % → 44.80). Caja de 10
   * con costo 400 y markup 15 → 460.00, con niveles de 2 a 4 (14 % → 456.00) y de 5 en adelante (13 % → 452.00).
   */
  async function producto(): Promise<string> {
    const k = clave();
    for (const s of servidores) {
      await trx('kepler_ods.kdii').insert({
        sucursal: s, c1: k, c2: 'PRODUCTO DE PRUEBA CPK', c8: '00010', c11: 'PZA', c80: 'CJA', c83: '', c81: 10, c84: 0,
        c77: 40, c78: 400, c79: 0, c87: 20, c88: 15, c89: 0, c90: 48, c91: 460, c92: 0, c18: 0, c19: 0,
      });
      await trx('kepler_ods.kdpv_prov_prod').insert({ sucursal: s, c1: '00010', c2: k, c4: 400, c5: 0, c6: 0, c8: 40, c9: 400, c10: 0 });
      for (const [u, c3, c4, c5, c6, c7] of [['PZA', 0, 3, 5, 15, 46], ['PZA', 1, 6, 999999, 12, 44.8], ['CJA', 0, 2, 4, 14, 456], ['CJA', 1, 5, 999999, 13, 452]])
        await trx('kepler_ods.kdpv_prod_util').insert({ sucursal: s, c1: k, c2: u, c3, c4, c5, c6, c7 });
    }
    return k;
  }
  /** La regla de redondeo del tenant, como dato (ley 5). */
  const regla = async (modo: string | null, tope: number | null) => {
    await trx('commercial.pricing_settings').insert({ tenant_id: M, redondeo_modo: modo, redondeo_tope_pct: tope })
      .onConflict('tenant_id').merge(['redondeo_modo', 'redondeo_tope_pct']);
  };

  /** Kepler guarda una parte de lo aprobado en esas sucursales. Al guardar la ficha recalcula los niveles con su markup. */
  async function capturar(id: string, k: string, que: 'ficha' | 'niveles', donde: string[] = servidores): Promise<void> {
    const cs = (await trx('commercial.product_price_change_fields').where({ change_id: id }).whereIn('server', donde)) as any[];
    for (const s of donde) {
      const suyas = cs.filter((c) => c.server === s), editada = (c: any) => suyas.some((x) => x.kepler_table === 'kdpv_prod_util' && x.field === 'c4' && x.row_key.split('|')[0] === c.row_key.split('|')[0]);
      if (que === 'ficha') {
        await trx('kepler_ods.kdii').where({ sucursal: s, c1: k }).update(Object.fromEntries(suyas.filter((c) => c.kepler_table === 'kdii').map((c) => [c.field, c.planned_value])));
        for (const c of suyas.filter((x) => x.kepler_table === 'kdpv_prod_util' && !editada(x)))
          await trx('kepler_ods.kdpv_prod_util').where({ sucursal: s, c1: k, c2: c.row_key.split('|')[0], c3: Number(c.row_key.split('|')[1]) }).update({ c7: c.planned_value });
        const b = Object.fromEntries(suyas.filter((c) => c.kepler_table === 'kdpv_bitacora_precios').map((c) => [`${c.row_key}|${c.field}`, c.planned_value]));
        for (const u of [...new Set(Object.keys(b).map((x) => x.split('|')[0]))])
          await trx.raw(`INSERT INTO kepler_ods.kdpv_bitacora_precios (sucursal, c1, c2, c3, c4, c5, c6, c7, c8, c9)
            SELECT ?, date_trunc('day', m), to_char(m, 'HH24:MI:SS.US'), ?, ?, '', ?, ?, ?, ? FROM (SELECT (now() AT TIME ZONE 'America/Mexico_City') + interval '1 second' AS m) x`,
          [s, k, u, b[`${u}|c6`], b[`${u}|c7`], b[`${u}|c8`], b[`${u}|c9`]]);
      } else {
        const filas = new Map<string, Record<string, unknown>>();
        for (const c of suyas.filter((x) => x.kepler_table === 'kdpv_prod_util' && editada(x))) {
          const [u, nivel] = c.row_key.split('|');
          if (c.planned_value !== '') filas.set(c.row_key, { ...(filas.get(c.row_key) ?? { sucursal: s, c1: k, c2: u, c3: Number(nivel) }), [c.field]: c.planned_value });
        }
        for (const u of [...new Set([...filas.values()].map((f) => f['c2'] as string))]) await trx('kepler_ods.kdpv_prod_util').where({ sucursal: s, c1: k, c2: u }).del();
        await trx('kepler_ods.kdpv_prod_util').insert([...filas.values()]);
      }
    }
  }
  const tk = { run: (a: any, b?: any) => (typeof a === 'function' ? corredor(M, true).run(a) : corredor(a, true).run(b)) };
  const testigo = new TestigoDeKeplerService(tk as never);
  const revisar = (id: string, ahora = new Date()) => corredor(M, true).run((t) => testigo.revisar(t, id, ahora));
  const etiquetas = () => new CommercialLabelsService(tk as never, { requireTenantId: () => M } as never);
  const delDia = async (k: string, plaza = servidores[0]) => {
    const hoy = (await trx.raw(`SELECT (now() AT TIME ZONE 'America/Mexico_City')::date::text AS d`)).rows[0].d;
    return (await corredor(M, true).run((t) => etiquetas().filasDelDia(t, plaza, hoy))).filter((f) => f.sku === k);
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

    // Las bases esperadas: las que ya tenga la base de prueba, y si no hay dos, dos de mentira.
    servidores = ((await trx.raw(`SELECT DISTINCT kepler_code AS s FROM commercial.warehouses WHERE deleted_at IS NULL AND kepler_code ~ '^[0-9]{2}$' ORDER BY 1`)).rows as { s: string }[]).map((r) => r.s);
    for (const s of ['98', '99']) {
      if (servidores.length >= 2) break;
      await trx('commercial.warehouses').insert({ tenant_id: M, code: `CPKFU-${s}`, name: `CPK.1.3 ${s}`, kepler_code: s });
      servidores.push(s);
    }
    // La base del CI no trae este puesto, y sin él las personas de la prueba no entran (`fk_users_tenant_role`).
    await trx.raw(`INSERT INTO identity.role_permissions (tenant_id, role_name, permissions) VALUES (?, 'auxiliar_compras', '{}'::jsonb) ON CONFLICT (tenant_id, role_name) DO NOTHING`, [M]);
    for (const p of ['compras', 'jefa', 'otro']) {
      const [u] = await trx('identity.users').insert({ tenant_id: M, username: `cpkfu_${p}_${clave().toLowerCase()}`, nombre: `CPK ${p}`, password_hash: 'x', role_name: 'auxiliar_compras' }).returning('id');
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
  const aprobada = async (unidad: Record<string, unknown>, antes: (k: string) => Promise<unknown> = async () => undefined) => {
    const k = await producto();
    await antes(k);
    const r = await proponer(k, unidad);
    await como('jefa').aprobar(r.id);
    return { k, id: r.id };
  };

  it('1 · ⛔ 70 y 76: la ficha sin los niveles queda a medias, con lo que falta; con ellos, cierra', async () => {
    const { k, id } = await aprobada({ markup: '11' });
    expect(await revisar(id)).toBe('sin_captura');
    expect(await como('jefa').detalle(id)).toMatchObject({ half_captured_since: null, capture: { dearer: [] } });
    await capturar(id, k, 'niveles', servidores.slice(0, 1));
    await capturar(id, k, 'ficha');
    expect(await revisar(id)).toBe('en_curso');
    const d = await como('jefa').detalle(id), estado = (i: number) => servidores.map((_, n) => (n === 0 || i === 0 ? 'seen' : 'missing'));
    expect(d.status).toBe('approved');
    expect(d.capture?.steps.map((p) => [p.what, p.unit, ...p.servers.map((x) => x.state)])).toEqual([['sheet', null, ...estado(0)], ['levels', 'PZA', ...estado(1)]]);
    // El normal ya es 44.50; donde no llegaron los niveles, llevar 3 cuesta 46.00 la pieza.
    expect(d.capture?.dearer.filter((x) => x.server === servidores[1])).toMatchObject([{ unit: 'PZA', from: '3', level_price: '46', normal_price: '44.50' }, { unit: 'PZA', from: '6', level_price: '44.8' }]);
    expect(d.capture?.dearer.some((x) => x.server === servidores[0])).toBe(false);
    expect((await como('jefa').listar({ status: 'approved', product_code: k })).items[0].half_captured_since).toEqual(expect.any(String));
    await capturar(id, k, 'niveles');
    expect(await revisar(id)).toBe('visto');
    expect(await cambio(id)).toMatchObject({ status: 'captured', match: 'match' });
    expect((await como('jefa').detalle(id)).half_captured_since).toBeNull();
  });

  it('2 · 77: con sólo los niveles, cierra sin esperar la ficha', async () => {
    const { k, id } = await aprobada({ levels: [{ from: '4', to: null, markup: '13' }] });
    await capturar(id, k, 'niveles');
    expect(await revisar(id)).toBe('visto');
    expect(await cambio(id)).toMatchObject({ status: 'captured', match: 'match' });
  });

  it('3 · ⛔ cancelar a la mitad conserva lo visto y dice que Kepler no se regresa', async () => {
    const { k, id } = await aprobada({ markup: '11' });
    await capturar(id, k, 'ficha');
    await revisar(id);
    expect((await como('compras').cancelar(id, { note: 'se capturó mal' })).message).toMatch(/no se regresa solo/);
    expect((await como('jefa').detalle(id)).capture?.steps[0].servers.every((x) => x.state === 'seen')).toBe(true);
    // CONTROL: sin nada capturado no lo dice.
    expect((await como('compras').cancelar((await aprobada({ markup: '11' })).id, { note: 'ya no va' })).message).toBe('Cancelado.');
  });

  it('4 · 72: el precio normal y el de volumen, y el producto cuenta una vez', async () => {
    const { k, id } = await aprobada({ markup: '11' });
    await capturar(id, k, 'ficha');
    await revisar(id);
    expect((await delDia(k)).map((f) => [f.unidad, f.volumen != null])).toEqual([['PZA', false]]); // a medias: sólo el normal
    await capturar(id, k, 'niveles');
    expect(await revisar(id)).toBe('visto');
    const filas = await delDia(k);
    expect(filas).toHaveLength(2);
    expect(filas.find((f) => f.volumen)).toMatchObject({ unidad: 'PZA', precio_anterior: 46, volumen: { desde_anterior: 3, desde_nuevo: 3 } });
    expect(resumirCambios(filas)).toMatchObject({ productos: 1, bajan: 1 });
  });

  it('5 · ⛔ lo que Kepler movió de paso trae su cantidad; si el primer nivel no se movió, no se avisa', async () => {
    // El costo de la caja en la ficha se quedó en 390 y la lista ya dice 400: al guardar la ficha, Kepler lo pone al día.
    const atrasada = (primero: number) => async (k: string) => {
      await trx('kepler_ods.kdii').where({ c1: k }).update({ c78: 390, c91: 448.5 });
      await trx('kepler_ods.kdpv_prod_util').where({ c1: k, c2: 'CJA', c3: 0 }).update({ c7: primero });
      await trx('kepler_ods.kdpv_prod_util').where({ c1: k, c2: 'CJA', c3: 1 }).update({ c7: 440.7 });
    };
    const capturada = async (antes: (k: string) => Promise<unknown>) => {
      const { k, id } = await aprobada({ markup: '11' }, antes);
      await capturar(id, k, 'niveles');
      await capturar(id, k, 'ficha');
      expect(await revisar(id)).toBe('visto');
      expect((await trx('commercial.product_price_change_fields').where({ change_id: id, kepler_table: 'kdpv_prod_util' }).whereLike('row_key', 'CJA|%').distinct('field')).map((x: any) => x.field)).toEqual(['c7']);
      return (await delDia(k)).filter((f) => f.unidad === 'CJA' && f.volumen);
    };
    expect(await capturada(atrasada(444.6))).toMatchObject([{ precio_anterior: 444.6, precio_nuevo: 456, volumen: { desde_anterior: 2, desde_nuevo: 2 } }]);
    expect(await capturada(atrasada(456))).toEqual([]);
  });

  it('6 · ⛔ lo detenido no tapa a lo nuevo: una corrida que se topa sigue donde quedó', async () => {
    // Todo en la misma transacción lleva la misma hora: aquí se separan, para saber cuál es el más viejo.
    const ids: string[] = [];
    for (let i = 0; i < 3; i++) {
      const { k, id } = await aprobada({ markup: '11' });
      await trx('commercial.product_price_changes').where({ id }).update({ decided_at: trx.raw(`now() - interval '${900 - i} days'`) });
      if (i < 2) await capturar(id, k, 'ficha'); else { await capturar(id, k, 'ficha'); await capturar(id, k, 'niveles'); }
      ids.push(id);
    }
    expect(await testigo.corrida(M, new Date(), 2)).toMatchObject({ revisados: 2, en_curso: 2, vistos: 0 });
    expect((await cambio(ids[2])).status).toBe('approved');
    expect((await testigo.corrida(M, new Date(), 2)).vistos).toBe(1);
    expect((await cambio(ids[2])).status).toBe('captured');
  });
});
