/**
 * ⭐ `[CPK.1.7.6]` — **La tienda se entera de un precio por volumen, con los servicios reales contra Postgres real**, con el
 * rol de la app: se propone, se aprueba, se captura, el testigo lo ve y el aviso lo cuenta. Todo se revierte.
 *
 *  1. uno sin ver no sale; visto, sale con su cantidad y su precio, antes y después;
 *  2. el aviso lo cuenta, y la corrida siguiente lo conserva;
 *  3. ⛔ si la bitácora de la plaza no llegó, se avisa y se sigue declarando «sin dato»;
 *  4. ⛔ si sólo se mueve un nivel de más arriba, la etiqueta no cambia y no se avisa; si cambia la cantidad, sí;
 *  5. el día es el del cierre, no desde cuándo se veía; y otro tenant no lo ve;
 *  6. la lista de la tienda dice lo mismo que el aviso.
 *
 * ⛔ Sólo base LOCAL (`TP_IT_DB`), verificada por `system_identifier`. Sin la variable se salta y lo DICE.
 */
import { createRequire } from 'node:module';
import { resolve as resolvePath } from 'node:path';
import knexFactory, { type Knex } from 'knex';
import { baseRealDisponible } from '@megadulces/contracts/testing/suite-contra-base-real';
import { ProductPriceChangesService } from '../product-price-changes/product-price-changes.service';
import { TestigoDeKeplerService } from '../product-price-changes/testigo-de-kepler.service';
import { CommercialLabelsService } from './commercial-labels.service';
import { PriceChangeNoticesService } from './price-change-notices.service';

/* eslint-disable @typescript-eslint/no-explicit-any */

const { medir, URL } = baseRealDisponible('el aviso de precio por volumen no se ejerce contra base real', '[CPK.1.7.6]');
const suite = medir ? describe : describe.skip;
const SID_PROD = '7688376744939610156';
const M = '00000000-0000-0000-0000-00000000d01c';
const OTRO = '00000000-0000-0000-0000-0000000000ff';
const migUp = async (f: string, k: Knex): Promise<void> => {
  const m = createRequire(__filename)(resolvePath(__dirname, `../../../../../database/migrations-newdb/${f}`)) as { up: (k: Knex) => Promise<void> };
  await m.up(k);
};

type Nivel = { from: string; to?: string | null; markup?: string; price?: string };
const NUEVA: Nivel[] = [{ from: '3', to: '9', markup: '4' }, { from: '10', to: null, markup: '2' }];

suite('[CPK.1.7.6] el precio por volumen llega a la tienda (Postgres real, transacción revertida)', () => {
  let knex: Knex;
  let trx: Knex.Transaction;
  let servidores: string[] = [];
  let plaza = '';
  let hoy = '';
  const U: Record<string, string> = {};
  let n = 0;
  const clave = () => `CPKAV${(++n).toString(36)}${Math.random().toString(36).slice(2, 6)}`.toUpperCase();

  const corredor = (tenant: string) => {
    const correr = <T>(t: string, fn: (t: Knex.Transaction) => Promise<T>) =>
      trx.transaction(async (sp) => {
        await sp.raw(`SELECT set_config('app.tenant_id', ?, true)`, [t]);
        await sp.raw(`SET LOCAL ROLE app_runtime`);
        const r = await fn(sp);
        await sp.raw(`RESET ROLE`);
        await sp.raw(`SELECT set_config('app.tenant_id', ?, true)`, [M]);
        return r;
      });
    return { run: (a: any, b?: any) => (typeof a === 'function' ? correr(tenant, a) : correr(a, b)) };
  };
  // `[CPK.1.8.5]` El tipo «volume» ya no se propone; aquí se crea como los que quedaron abiertos.
  const como = (p: string) => Object.assign(new ProductPriceChangesService(corredor(M) as never,
    { requireTenantId: () => M, get: () => ({ tenantId: M, userId: U[p], username: 'cpk-it' }) } as never, {} as never), { reemplazados: [] });
  const etiquetas = (tenant = M) => new CommercialLabelsService(corredor(tenant) as never, { requireTenantId: () => tenant } as never);
  const avisos = () => new PriceChangeNoticesService(knex as never, corredor(M) as never, etiquetas());
  const delDia = (dia: string, tenant = M, suc = plaza) => corredor(tenant).run((t: Knex.Transaction) => etiquetas(tenant).filasDelDia(t, suc, dia));

  /** Costo 2.50, lista 2.75 y dos niveles: 3 a 5 a 2.63 · 6 en adelante a 2.58. */
  async function producto(desdeEnLaOtra = 3): Promise<string> {
    const k = clave();
    for (const s of servidores) {
      await trx('kepler_ods.kdii').insert({ sucursal: s, c1: k, c2: 'PRODUCTO DE PRUEBA CPK', c8: '00010', c11: 'PZA', c80: '', c83: '', c81: 0, c84: 0,
        c77: '2.50', c78: 0, c79: 0, c87: 10, c88: 0, c89: 0, c90: 2.75, c91: 0, c92: 0, c18: 0, c19: 0 });
      await trx('kepler_ods.kdpv_prov_prod').insert({ sucursal: s, c1: '00010', c2: k, c4: 2.5, c5: 0, c6: 0, c8: 2.5, c9: 0, c10: 0 });
      await trx('kepler_ods.kdpv_prod_util').insert({ sucursal: s, c1: k, c2: 'PZA', c3: 0, c4: s === plaza ? 3 : desdeEnLaOtra, c5: 5, c6: 5, c7: 2.63 });
      await trx('kepler_ods.kdpv_prod_util').insert({ sucursal: s, c1: k, c2: 'PZA', c3: 1, c4: 6, c5: 999999, c6: 3, c7: 2.58 });
    }
    return k;
  }
  async function aprobado(levels: Nivel[], desdeEnLaOtra?: number): Promise<{ id: string; k: string }> {
    const k = await producto(desdeEnLaOtra);
    const r = await como('compras').proponer({ product_code: k, kind: 'volume', tiers: [{ unit: 'PZA', levels }], reason: 'mayoreo nuevo' } as never);
    await como('jefa').aprobar(r.id);
    return { id: r.id, k };
  }
  /** Kepler guarda los niveles aprobados y el testigo los ve. */
  async function capturar(c: { id: string; k: string }): Promise<void> {
    await trx('kepler_ods.kdpv_prod_util').where({ c1: c.k }).del();
    const filas = new Map<string, Record<string, unknown>>();
    for (const x of await trx('commercial.product_price_change_fields').where({ change_id: c.id }).whereNot({ planned_value: '' })) {
      const llave = `${x.server}|${x.row_key}`;
      filas.set(llave, { ...(filas.get(llave) ?? { sucursal: x.server, c1: c.k, c2: 'PZA', c3: Number(x.row_key.split('|')[1]) }), [x.field]: x.planned_value });
    }
    await trx('kepler_ods.kdpv_prod_util').insert([...filas.values()]);
    expect(await corredor(M).run((t: Knex.Transaction) => new TestigoDeKeplerService({} as never).revisar(t, c.id, new Date()))).toBe('visto');
  }
  const bitacoraAl = (s: string, dia: string, k = clave()) => trx('kepler_ods.kdpv_bitacora_precios')
    .insert({ sucursal: s, c1: dia, c2: '09:00:00', c3: k, c4: 'PZA', c5: 'OTRO PRODUCTO', c6: 10, c7: 10.01, c8: 0, c9: '' });
  const soloMio = <T extends { sku: string }>(filas: T[], k: string) => filas.filter((f) => f.sku === k);

  beforeAll(async () => {
    knex = knexFactory({ client: 'pg', connection: URL, pool: { min: 1, max: 1 } });
    const { rows } = await knex.raw('SELECT system_identifier::text AS sid FROM pg_control_system()');
    if (rows[0].sid === SID_PROD) throw new Error('⛔ TP_IT_DB apunta a PRODUCCIÓN. Abortado.');
    trx = await knex.transaction();
    await trx.raw(`SELECT set_config('app.tenant_id', ?, true)`, [M]);
    if (!(await trx.raw(`SELECT to_regclass('analytics.state_transitions') AS t`)).rows[0].t) {
      await migUp('20261211132045_icr_r3a_el_estado_del_folio_deja_rastro.js', trx);
      await migUp('20261214104058_icr_r3b_el_mapa_del_estado_frena.js', trx);
    }
    for (const f of ['20261220214656_cpk_1_1_propuesta_de_costo_y_precio.js', '20261221125544_cpk_1_3_llaves_proponer_y_aprobar.js', '20261229180500_cpk_1_7_1_precio_por_volumen.js']) await migUp(f, trx);
    servidores = ((await trx.raw(`SELECT DISTINCT kepler_code AS s FROM commercial.warehouses WHERE deleted_at IS NULL AND kepler_code ~ '^[0-9]{2}$' ORDER BY 1`)).rows as { s: string }[]).map((r) => r.s);
    for (const s of ['98', '99']) {
      if (servidores.length >= 2) break;
      await trx('commercial.warehouses').insert({ tenant_id: M, code: `CPKAV-${s}`, name: `CPK.1.7.6 ${s}`, kepler_code: s });
      servidores.push(s);
    }
    plaza = servidores.filter((s) => s !== '00')[0];
    hoy = (await trx.raw(`SELECT (now() AT TIME ZONE 'America/Mexico_City')::date::text AS d`)).rows[0].d;
    // La base del CI no trae este puesto, y sin él las personas de la prueba no entran (`fk_users_tenant_role`).
    await trx.raw(`INSERT INTO identity.role_permissions (tenant_id, role_name, permissions) VALUES (?, 'auxiliar_compras', '{}'::jsonb) ON CONFLICT (tenant_id, role_name) DO NOTHING`, [M]);
    for (const p of ['compras', 'jefa']) {
      const [u] = await trx('identity.users').insert({ tenant_id: M, username: `cpkav_${p}_${clave().toLowerCase()}`, nombre: `CPK ${p}`, password_hash: 'x', role_name: 'auxiliar_compras' }).returning('id');
      U[p] = u.id;
    }
    // Lo que ya traiga la base no cuenta: aquí manda la bitácora que siembra cada prueba (todo se revierte).
    await trx('kepler_ods.kdpv_bitacora_precios').where('c1', '>=', trx.raw(`now() - interval '61 days'`)).del();
  });
  afterAll(async () => {
    await trx?.rollback().catch(() => undefined);
    await knex?.destroy();
  });

  it('1 · uno sin ver no sale; visto, sale con su cantidad y su precio', async () => {
    const c = await aprobado([{ from: '4', to: '9', markup: '4' }, { from: '10', to: null, markup: '2' }]);
    expect(soloMio(await delDia(hoy), c.k)).toEqual([]);
    await capturar(c);
    expect(soloMio(await delDia(hoy), c.k)).toEqual([{
      sku: c.k, name: 'PRODUCTO DE PRUEBA CPK', unidad: 'PZA', precio_anterior: 2.63, precio_nuevo: 2.6, delta: -0.03, es_baja: false,
      hora: expect.stringMatching(/^\d\d:\d\d:\d\d$/), volumen: { desde_anterior: 3, desde_nuevo: 4 },
    }]);
  });

  it('2 y 3 · ⭐ el aviso lo cuenta y la corrida siguiente lo conserva, también sin bitácora de ese día', async () => {
    await bitacoraAl(plaza, '2000-01-01'); // CONTROL: fuera de la ventana no hace plaza
    await trx.raw(`INSERT INTO kepler_ods.kdpv_bitacora_precios (sucursal, c1, c2, c3, c4, c5, c6, c7, c8, c9) VALUES (?, ?::date - 1, '09:00:00', 'X', 'PZA', 'X', 10, 10.01, 0, '')`, [plaza, hoy]);
    const antes = new Set((await delDia(hoy)).map((f) => f.sku)).size;
    await capturar(await aprobado(NUEVA));
    const leer = () => trx('commercial.price_change_notices').where({ tenant_id: M, plaza, corte: 'tarde', origen: 'auto' }).whereRaw('fecha = ?::date', [hoy]).select('productos', 'suben', 'bajan', 'sin_precio');
    const primera = await avisos().generarParaTenant(M, 'tarde', hoy);
    expect(primera).toMatchObject({ creados: 1, sin_dato: [plaza], sin_cambios: 0, errores: [] });
    const a = await leer();
    expect(a).toEqual([{ productos: antes + 1, suben: 0, bajan: antes + 1, sin_precio: 0 }]);
    await bitacoraAl(plaza, hoy); // llega la bitácora, con un cambio de un centavo: ruido
    expect(await avisos().generarParaTenant(M, 'tarde', hoy)).toMatchObject({ creados: 0, actualizados: 1, sin_dato: [] });
    expect(await leer()).toEqual(a);
    expect(await avisos().share({ plazas: [plaza], fecha: hoy }, U['compras'], null)).toMatchObject([{ estado: 'enviado', productos: antes + 1 }]);
  });

  it('4 · ⛔ cuenta lo que cambia el papel: el primer nivel, o su cantidad', async () => {
    const arriba = await aprobado([{ from: '3', to: '5', markup: '5' }, { from: '6', to: null, markup: '2' }]);
    await capturar(arriba);
    expect(soloMio(await delDia(hoy), arriba.k)).toEqual([]);
    const cantidad = await aprobado([{ from: '5', to: null, markup: '5' }]);
    await capturar(cantidad);
    expect(soloMio(await delDia(hoy), cantidad.k)).toMatchObject([{ delta: 0, volumen: { desde_anterior: 3, desde_nuevo: 5 } }]);
  });

  it('5 · el día es el del cierre, no desde cuándo se veía; y otro tenant no lo ve', async () => {
    const c = await aprobado(NUEVA);
    await capturar(c);
    await trx('commercial.product_price_changes').where({ id: c.id }).update({ captured_at: trx.raw(`now() - interval '2 days'`) });
    expect(soloMio(await delDia(hoy), c.k)).toHaveLength(1);
    const anteayer = (await trx.raw(`SELECT (?::date - 2)::text AS d`, [hoy])).rows[0].d;
    expect(soloMio(await delDia(anteayer), c.k)).toEqual([]);
    expect(soloMio(await delDia(hoy, OTRO), c.k)).toEqual([]);
  });

  it('5b · cada plaza lee lo suyo: lo que tenía antes puede ser distinto', async () => {
    const c = await aprobado(NUEVA, 4); // la otra plaza empezaba en 4
    await capturar(c);
    const otra = servidores.filter((s) => s !== plaza)[0];
    expect(soloMio(await delDia(hoy), c.k)).toMatchObject([{ volumen: { desde_anterior: 3, desde_nuevo: 3 } }]);
    expect(soloMio(await delDia(hoy, M, otra), c.k)).toMatchObject([{ volumen: { desde_anterior: 4, desde_nuevo: 3 } }]);
  });

  it('6 · la lista de la tienda dice lo mismo que el aviso', async () => {
    const svc = etiquetas();
    // Las columnas de Compras (proveedor, costos) no son de esta prueba, y la base local puede traer su vista vieja.
    vi.spyOn(svc as any, 'fichasCompras').mockResolvedValue({ fichas: [], historial_desde: null, historial_error: false });
    const lista = await svc.priceChanges(plaza, hoy);
    const orden = (f: { sku: string; unidad: string | null }[]) => f.map((x) => `${x.sku}|${x.unidad}`).sort();
    const aviso = await delDia(hoy);
    expect(aviso.length).toBeGreaterThan(2);
    expect(orden(lista.items)).toEqual(orden(aviso));
    expect(lista.ocultos_centavo).toBe(1); // el centavo de la bitácora, declarado
    expect(lista.items.every((x) => x.volumen)).toBe(true);
  });
});
