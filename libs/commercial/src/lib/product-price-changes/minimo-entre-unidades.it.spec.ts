/**
 * ⭐ `[CPK.1.9.3]` — **Que no se proponga ni se apruebe un precio suelto más barato que por la unidad mayor, con el servicio
 * real contra Postgres real** (ley 6), con el rol de la app. Todo dentro de una transacción que se revierte.
 *
 *  1. encendida, la vista previa corrige lo sugerido y lo dice; se propone, se aprueba y quien aprueba lo ve;
 *  2. ⛔ 108: lo tecleado abajo del mínimo no se propone por la API. CONTROL: con la regla vacía, pasa y avisa como antes;
 *  3. ⛔ 107: si la regla se enciende o cambia con algo por aprobar, vence y dice por qué. CONTROL: lo ya aprobado sigue y se
 *     cierra contra lo firmado;
 *  4. ⛔ 108: un cambio de los de antes, que no salió de la ficha, tampoco se aprueba cruzado; se puede rechazar;
 *  5. 109: un costo del proveedor o de una sucursal pasa y avisa; quien aprueba lee el aviso. Vacía, no dice nada.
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

const { medir, URL } = baseRealDisponible('el freno entre unidades no se ejerce contra base real', '[CPK.1.9.3]');
const suite = medir ? describe : describe.skip;
const SID_PROD = '7688376744939610156';
const M = '00000000-0000-0000-0000-00000000d01c';
const MIG = (f: string) => `../../../../../database/migrations-newdb/${f}`;
const MOTIVO = 'baja de markup';

async function migUp(rel: string, k: Knex): Promise<void> {
  const m = createRequire(__filename)(resolvePath(__dirname, rel)) as { up: (k: Knex) => Promise<void> };
  await m.up(k);
}

suite('[CPK.1.9.3] el freno entre unidades al proponer y al aprobar (Postgres real, transacción revertida)', () => {
  let knex: Knex;
  let trx: Knex.Transaction;
  let servidores: string[] = [];
  const U: Record<string, string> = {};
  let n = 0;
  const clave = () => `CPKMU${(++n).toString(36)}${Math.random().toString(36).slice(2, 6)}`.toUpperCase();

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
  /** Como estaba el servicio antes de la ficha única: así nacieron los cambios de precio que pueden seguir abiertos. */
  const deAntes = (p: string) => Object.assign(como(p), { reemplazados: [] });

  /** La pieza a 48.00 y su caja de 10 a 440.00: por caja sale a 44.00 y el mínimo de 0.5 % es 44.22. De 3 a 5, 46.00; de 6, `ultimo`. */
  async function producto(ultimo: [number, number] = [12, 44.8]): Promise<string> {
    const k = clave();
    for (const s of servidores) {
      await trx('kepler_ods.kdii').insert({
        sucursal: s, c1: k, c2: 'PRODUCTO DE PRUEBA CPK', c8: '00010', c11: 'PZA', c80: 'CJA', c83: '', c81: 10, c84: 0,
        c77: 40, c78: 400, c79: 0, c87: 20, c88: 10, c89: 0, c90: 48, c91: 440, c92: 0, c18: 0, c19: 0,
      });
      await trx('kepler_ods.kdpv_prov_prod').insert({ sucursal: s, c1: '00010', c2: k, c4: 400, c5: 0, c6: 0, c8: 40, c9: 400, c10: 0 });
      await trx('kepler_ods.kdpv_prod_util').insert([
        { sucursal: s, c1: k, c2: 'PZA', c3: 0, c4: 3, c5: 5, c6: 15, c7: 46 },
        { sucursal: s, c1: k, c2: 'PZA', c3: 1, c4: 6, c5: 999999, c6: ultimo[0], c7: ultimo[1] }]);
    }
    return k;
  }
  /** Las dos reglas del tenant, como dato (ley 5). */
  const minimo = async (pct: number | null) => {
    await trx('commercial.pricing_settings').insert({ tenant_id: M, redondeo_modo: '50_arriba', redondeo_tope_pct: 2, min_unit_gap_pct: pct })
      .onConflict('tenant_id').merge(['redondeo_modo', 'redondeo_tope_pct', 'min_unit_gap_pct']);
  };
  const falla = async (p: Promise<unknown>, patron: RegExp) => {
    const e = await p.then(() => null, (x) => x);
    expect(e, 'tenía que fallar').not.toBeNull();
    expect(`${e?.response?.code ?? ''} ${e?.status ?? ''} ${e?.message ?? ''}`).toMatch(patron);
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

    // Las bases esperadas: las que ya tenga la base de prueba, y si no hay dos, dos de mentira.
    servidores = ((await trx.raw(`SELECT DISTINCT kepler_code AS s FROM commercial.warehouses WHERE deleted_at IS NULL AND kepler_code ~ '^[0-9]{2}$' ORDER BY 1`)).rows as { s: string }[]).map((r) => r.s);
    for (const s of ['98', '99']) {
      if (servidores.length >= 2) break;
      await trx('commercial.warehouses').insert({ tenant_id: M, code: `CPKMU-${s}`, name: `CPK.1.9 ${s}`, kepler_code: s });
      servidores.push(s);
    }
    // La base del CI no trae este puesto, y sin él las personas de la prueba no entran (`fk_users_tenant_role`).
    await trx.raw(`INSERT INTO identity.role_permissions (tenant_id, role_name, permissions) VALUES (?, 'auxiliar_compras', '{}'::jsonb) ON CONFLICT (tenant_id, role_name) DO NOTHING`, [M]);
    for (const p of ['compras', 'jefa']) {
      const [u] = await trx('identity.users').insert({ tenant_id: M, username: `cpkmu_${p}_${clave().toLowerCase()}`, nombre: `CPK ${p}`, password_hash: 'x', role_name: 'auxiliar_compras' }).returning('id');
      U[p] = u.id;
    }
  }, 90_000);
  beforeEach(() => minimo(0.5));

  afterAll(async () => {
    await trx?.rollback().catch(() => undefined);
    await knex?.destroy();
  });

  const ficha = (k: string, unidad: Record<string, unknown>, extra: Record<string, unknown> = {}) =>
    ({ product_code: k, kind: 'price_sheet' as const, sheet: [{ unit: 'PZA', ...unidad }], reason: MOTIVO, ...extra });
  /** Lo que hace la pantalla: calcula, y propone con la huella de lo que vio. */
  const proponer = async (k: string, unidad: Record<string, unknown>) => {
    const vista = await como('compras').vistaPrevia(ficha(k, unidad));
    return como('compras').proponer(ficha(k, unidad, { fingerprint: vista.fingerprint as string }));
  };
  const cambio = (id: string) => trx('commercial.product_price_changes').where({ id }).first();
  const casilla = async (id: string, row_key: string, field: string) =>
    (await trx('commercial.product_price_change_fields').where({ change_id: id, server: servidores[0], row_key, field }).first('planned_value'))?.planned_value;
  const abajo = { markup: '17', levels: [{ from: '3', to: '5' }, { from: '6', to: null, price: '44' }] };

  it('1 · 97: lo sugerido sale corregido, y quien aprueba ve lo mismo', async () => {
    const k = await producto();
    const v = await como('compras').vistaPrevia(ficha(k, { markup: '17' }));
    expect(v).toMatchObject({ can_propose: true, why_not: [], sheet: { min_unit_gap_pct: '0.500' } });
    expect(v.sheet?.unit_gap_brakes).toBeUndefined();
    expect(v.sheet?.units[0].levels.map((l) => [l.price, l.raised])).toEqual([['45.00', undefined], ['44.50', { before: '44.00', minimum: '44.22' }]]);
    const r = await proponer(k, { markup: '17' });
    expect(await casilla(r.id, 'PZA|1', 'c7')).toBe('44.50');
    expect((await como('jefa').detalle(r.id)).sheet).toEqual(JSON.parse(JSON.stringify(v.sheet)));
    expect(await como('jefa').aprobar(r.id)).toMatchObject({ status: 'approved', outcome: 'done' });
  });

  it('2 · ⛔ 98 y 108: lo tecleado abajo no se propone por la API; con la regla vacía, pasa y avisa', async () => {
    const k = await producto();
    const v = await como('compras').vistaPrevia(ficha(k, abajo));
    expect(v.can_propose).toBe(false);
    expect(v.why_not.join()).toMatch(/pieza, 6 en adelante: el precio de \$44\.00 debe ser de al menos \$44\.22/);
    expect(v.sheet?.unit_gap_brakes).toEqual([{ unit: 'PZA', from: '6', price: '44.00', minimum: '44.22', suggested_price: '44.50', larger_unit: 'CJA', price_by_larger: '44.00', server: null }]);
    await falla(como('compras').proponer(ficha(k, abajo, { fingerprint: v.fingerprint as string })), /NO_SE_PUEDE_PROPONER 400 .*44\.22/);
    expect(await trx('commercial.product_price_changes').where({ product_code: k })).toHaveLength(0);
    await minimo(null); // CONTROL
    const libre = await como('compras').vistaPrevia(ficha(k, abajo));
    expect(libre).toMatchObject({ can_propose: true });
    expect(libre.sheet).not.toHaveProperty('min_unit_gap_pct');
    expect(libre.servers[0].notices.join()).toMatch(/comprar por caja deja de convenir/);
    expect((await proponer(k, abajo)).status).toBe('proposed');
  });

  it('3 · ⛔ 107: la regla se enciende o cambia con algo por aprobar: vence; lo aprobado sigue y se cierra', async () => {
    await minimo(null);
    const a = await proponer(await producto(), { markup: '19' }), b = await proponer(await producto(), abajo);
    const k = await producto(), firmado = await proponer(k, abajo);
    expect((await como('jefa').aprobar(firmado.id)).status).toBe('approved');
    await minimo(0.5);
    for (const x of [a, b])
      expect(await como('jefa').aprobar(x.id)).toMatchObject({ status: 'expired', outcome: 'expired', message: expect.stringMatching(/la regla para que suelto no salga más barato que por la unidad mayor cambió/) });
    const c = await proponer(await producto(), { markup: '17' });
    await minimo(1);
    expect(await como('jefa').aprobar(c.id)).toMatchObject({ status: 'expired', message: expect.stringMatching(/suelto no salga más barato/) });
    // Lo firmado con la regla vacía queda en 44.00 aunque hoy no pasaría: el testigo compara contra lo firmado.
    const casillas = (await trx('commercial.product_price_change_fields').where({ change_id: firmado.id })) as { server: string; kepler_table: string; row_key: string; field: string; planned_value: string }[];
    for (const f of casillas) {
      if (f.kepler_table === 'kdii') await trx('kepler_ods.kdii').where({ sucursal: f.server, c1: k }).update({ [f.field]: f.planned_value });
      if (f.kepler_table === 'kdpv_prod_util') await trx('kepler_ods.kdpv_prod_util').where({ sucursal: f.server, c1: k, c2: 'PZA', c3: Number(f.row_key.split('|')[1]) }).update({ [f.field]: f.planned_value });
    }
    for (const s of servidores) {
      const b1 = Object.fromEntries(casillas.filter((f) => f.server === s && f.kepler_table === 'kdpv_bitacora_precios').map((f) => [f.field, f.planned_value]));
      await trx.raw(`INSERT INTO kepler_ods.kdpv_bitacora_precios (sucursal, c1, c2, c3, c4, c5, c6, c7, c8, c9)
        SELECT ?, date_trunc('day', m), to_char(m, 'HH24:MI:SS.US'), ?, 'PZA', '', ?, ?, ?, ? FROM (SELECT (now() AT TIME ZONE 'America/Mexico_City') + interval '1 second' AS m) x`, [s, k, b1['c6'], b1['c7'], b1['c8'], b1['c9']]);
    }
    expect(await corredor.run((t) => new TestigoDeKeplerService({} as never).revisar(t, firmado.id, new Date()))).toBe('visto');
    expect(await cambio(firmado.id)).toMatchObject({ status: 'captured', match: 'match' });
  });

  it('4 · ⛔ 108: un cambio de los de antes no se aprueba cruzado; se rechaza, y uno que cumple sí se aprueba', async () => {
    const deVolumen = async (price: string) => {
      const k = await producto();
      return deAntes('compras').proponer({ product_code: k, kind: 'volume', tiers: [{ unit: 'PZA', levels: [{ from: '3', to: null, price }] }], reason: MOTIVO } as never);
    };
    await minimo(null);
    const mal = await deVolumen('44'), bien = await deVolumen('45');
    await minimo(0.5);
    await falla(como('jefa').aprobar(mal.id), /SUELTO_MAS_BARATO 409 No se puede aprobar: pieza desde 3 queda en \$44\.00, y por caja sale a \$44\.00 por pieza: debe costar al menos \$44\.22/);
    expect((await cambio(mal.id)).status).toBe('proposed');
    expect((await como('jefa').rechazar(mal.id, { note: 'suelto más barato que por caja' })).status).toBe('rejected');
    expect((await como('jefa').aprobar(bien.id)).status).toBe('approved'); // CONTROL
  });

  it('5 · 109: el costo pasa y avisa, y quien aprueba lo lee; con la regla vacía no dice nada', async () => {
    const lista = (k: string) => ({ product_code: k, kind: 'supplier_cost' as const, supplier_code: '00010', cost: '410', discounts: ['0', '0', '0'] as [string, string, string], reason: 'sube el costo' });
    const sucursal = (k: string) => ({ ...lista(k), kind: 'branch_cost' as const, branch: servidores[1], evidence_url: 'https://ejemplo.invalid/acuerdo.pdf' });
    for (const dto of [lista, sucursal]) {
      const k = await producto([9, 43.6]); // ya venía abajo del mínimo, y el costo mueve todo por igual
      const v = await como('compras').vistaPrevia(dto(k));
      expect(v.can_propose).toBe(true);
      const conAviso = v.servers.filter((s) => s.notices.join().match(/pieza desde 6 queda en .* debe costar al menos .* revisa sus precios/)).map((s) => s.server);
      expect(conAviso).toEqual(dto === lista ? servidores : [servidores[1]]);
      const r = await como('compras').proponer(dto(k));
      expect(r.status).toBe('proposed');
      expect((await como('jefa').detalle(r.id)).servers.filter((s) => s.notices.length).map((s) => s.server)).toEqual(conAviso);
      expect((await como('jefa').aprobar(r.id)).status).toBe('approved');
    }
    await minimo(null);
    const nada = await como('compras').vistaPrevia(lista(await producto([9, 43.6])));
    expect(nada).toMatchObject({ can_propose: true });
    expect(nada.servers.flatMap((s) => s.notices).join()).not.toMatch(/debe costar al menos/);
  });
});
