/**
 * ⭐ `[CPK.1.3]` — **Proponer y decidir un cambio de costo o precio, con el servicio real contra Postgres real** (ley 6:
 * un endpoint que escribe no está probado hasta que corre contra base real, con el rol de la app y con lo que manda la
 * pantalla). Todo dentro de una transacción que se revierte.
 *
 *  1. proponer un markup guarda el cambio y su plan casilla por casilla; nace `proposed` con rastro (ley 3);
 *  2. ⛔ quien propone no aprueba (403); otra persona sí, y la decisión queda con su nombre y su nota;
 *  3. ⛔ el doble clic no duplica: proponer lo mismo devuelve el que ya estaba; otra propuesta para el mismo producto
 *     es un choque (409);
 *  4. ⛔ si Kepler cambia entre proponer y aprobar, aprobar VENCE la propuesta (§4.8) y no la aprueba;
 *  5. D4: un costo de lista con su evidencia queda aprobado por quien lo propuso, y la base lo acepta; ⛔ un markup no;
 *  6. ⛔ rechazar sin nota no pasa; cancelar lo hace quien propuso, ⛔ no un tercero sin la clave de aprobar;
 *  7. ⛔ un producto no homogéneo no se puede proponer;
 *  8. con el rol de la app (`app_runtime`), no como superusuario (ley 8); ⛔ con otro tenant no se ve el cambio;
 *  9. la cola cuenta por estado y el detalle trae el plan y la historia;
 * 10. `[CPK.1.4]` lo que pide la pantalla: si lo propuso quien mira, las unidades y los impuestos con que se propuso, el
 *     nombre del proveedor y la evidencia (⛔ un archivo que no es PDF ni imagen no se sube).
 *
 * ⛔ Sólo base LOCAL (`TP_IT_DB`), verificada por `system_identifier`. Sin la variable se salta y lo DICE.
 */
import { createRequire } from 'node:module';
import { resolve as resolvePath } from 'node:path';
import knexFactory, { type Knex } from 'knex';
import { baseRealDisponible } from '@megadulces/contracts/testing/suite-contra-base-real';
import { ProductPriceChangesService } from './product-price-changes.service';

/* eslint-disable @typescript-eslint/no-explicit-any */

const { medir, URL } = baseRealDisponible('el cambio de costo y precio no se ejerce contra base real', '[CPK.1.3]');
const suite = medir ? describe : describe.skip;
const SID_PROD = '7688376744939610156';
const M = '00000000-0000-0000-0000-00000000d01c';
const OTRO = '00000000-0000-0000-0000-0000000000ff';
const MIG = (f: string) => `../../../../../database/migrations-newdb/${f}`;
const MOTIVO = 'lista de precios del proveedor';

async function migUp(rel: string, k: Knex): Promise<void> {
  const m = createRequire(__filename)(resolvePath(__dirname, rel)) as { up: (k: Knex) => Promise<void> };
  await m.up(k);
}

suite('[CPK.1.3] el cambio de costo y precio (Postgres real, transacción revertida)', () => {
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
  const subidos: { folder: string; tipo: string }[] = [];
  const almacen = {
    putBuffer: async (_b: Buffer, tipo: string, folder: string, nombre: string) => { subidos.push({ folder, tipo }); return { key: `${folder}/prueba-${nombre}` }; },
    signedUrl: async (key: string) => `https://firmado.invalid/${key}`,
  };
  const como = (p: string, o: { tenant?: string; comoApp?: boolean } = {}) =>
    // `[CPK.1.8.5]` Este tipo ya no se propone; aquí se crea para probar que los que quedaron abiertos siguen su camino.
    Object.assign(new ProductPriceChangesService(corredor(o.tenant ?? M, o.comoApp ?? true) as never, ctx(U[p], o.tenant) as never, almacen as never), { reemplazados: [] });

  /** Un producto homogéneo en todas las bases: costo 2.50, markup 10 → 2.75, un tramo con markup 5 → 2.63. */
  async function producto(sobre: Record<string, Record<string, unknown>> = {}): Promise<string> {
    const k = clave();
    for (const s of servidores) {
      await trx('kepler_ods.kdii').insert({
        sucursal: s, c1: k, c2: 'PRODUCTO DE PRUEBA CPK', c8: '00010', c11: 'PZA', c80: '', c83: '', c81: 0, c84: 0,
        c77: '2.50', c78: 0, c79: 0, c87: 10, c88: 0, c89: 0, c90: 2.75, c91: 0, c92: 0, c18: 0, c19: 0, ...(sobre[s] ?? {}),
      });
      await trx('kepler_ods.kdpv_prov_prod').insert({ sucursal: s, c1: '00010', c2: k, c4: 2.5, c5: 0, c6: 0, c8: 2.5, c9: 0, c10: 0 });
      await trx('kepler_ods.kdpv_prod_util').insert({ sucursal: s, c1: k, c2: 'PZA', c3: 0, c4: 12, c5: 0, c6: 5, c7: 2.63 });
    }
    return k;
  }
  const markup = (k: string, extra: Record<string, unknown> = {}) =>
    ({ product_code: k, kind: 'markup' as const, markups: ['12', null, null] as [string, null, null], reason: MOTIVO, ...extra });
  const costoDeLista = (k: string, extra: Record<string, unknown> = {}) =>
    ({ product_code: k, kind: 'supplier_cost' as const, supplier_code: '00010', cost: '2.60', discounts: ['0', '0', '0'] as [string, string, string], reason: MOTIVO, ...extra });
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

  it('1 · proponer un markup guarda el cambio y su plan casilla por casilla, y nace con rastro', async () => {
    const k = await producto();
    const vista = await como('compras').vistaPrevia(markup(k));
    expect(vista.why_not).toEqual([]);
    expect(vista.can_propose).toBe(true);
    expect(vista.applies_without_second_signature).toBe(false);
    const r = await como('compras').proponer(markup(k));
    expect(r).toMatchObject({ status: 'proposed', outcome: 'done' });
    const casillas = await trx('commercial.product_price_change_fields').where({ change_id: r.id });
    expect(casillas.length).toBe(vista.fields_total);
    // markup 12 sobre 2.50 → 2.80, en cada base
    const precio = casillas.filter((c: any) => c.kepler_table === 'kdii' && c.field === 'c90');
    expect(precio.map((c: any) => [c.server, c.planned_value]).sort()).toEqual(servidores.map((s) => [s, '2.80']).sort());
    const rastro = await trx('analytics.state_transitions').where({ entity_id: r.id }).select('from_status', 'to_status', 'actor');
    expect(rastro).toEqual([{ from_status: null, to_status: 'proposed', actor: U['compras'] }]);
  });

  it('2 · ⛔ quien propone no aprueba; otra persona sí, con su nombre y su nota', async () => {
    const k = await producto();
    const r = await como('compras').proponer(markup(k));
    await falla(como('compras').aprobar(r.id), /QUIEN_PROPONE_NO_DECIDE/);
    const a = await como('jefa').aprobar(r.id, { note: 'de acuerdo' });
    expect(a).toMatchObject({ status: 'approved', outcome: 'done' });
    const fila = await trx('commercial.product_price_changes').where({ id: r.id }).first();
    expect(fila).toMatchObject({ status: 'approved', decided_by: U['jefa'], decision_note: 'de acuerdo' });
    expect(await como('jefa').aprobar(r.id)).toMatchObject({ outcome: 'already' });
    // ⛔ otra persona sobre lo ya aprobado: no le cambia el nombre a la decisión
    await falla(como('otro').aprobar(r.id), /TRANSICION_NO_PERMITIDA|409/);
    expect((await trx('commercial.product_price_changes').where({ id: r.id }).first()).decided_by).toBe(U['jefa']);
    // ⛔ y la base lo frena aunque alguien se salte el servicio
    await falla(enLaBase(`UPDATE commercial.product_price_changes SET decided_by = created_by WHERE id = ?`, [r.id]), /ppc_no_autoaprobacion_ck|23514/);
  });

  it('3 · ⛔ el doble clic no duplica; otra propuesta para el mismo producto es un choque', async () => {
    const k = await producto();
    const a = await como('compras').proponer(markup(k));
    const b = await como('compras').proponer(markup(k));
    expect(b).toMatchObject({ id: a.id, outcome: 'already' });
    await falla(como('jefa').proponer(markup(k, { markups: ['15', null, null] })), /CAMBIO_ACTIVO|409/);
    expect(await trx('commercial.product_price_changes').where({ product_code: k }).count({ n: '*' })).toEqual([{ n: '1' }]);
  });

  it('4 · ⛔ si Kepler cambia entre proponer y aprobar, la propuesta se vence', async () => {
    const k = await producto();
    const r = await como('compras').proponer(markup(k));
    await trx('kepler_ods.kdii').where({ sucursal: servidores[0], c1: k }).update({ c90: 2.76 });
    const a = await como('jefa').aprobar(r.id);
    expect(a).toMatchObject({ status: 'expired', outcome: 'expired' });
    const fila = await trx('commercial.product_price_changes').where({ id: r.id }).first();
    expect(fila.status).toBe('expired');
    expect(fila.decided_by).toBeNull();
  });

  it('5 · D4: un costo de lista con su evidencia lo aplica quien lo propone; ⛔ sin evidencia, no', async () => {
    const k = await producto();
    const con = await como('compras').proponer(costoDeLista(k, { evidence_url: 'https://ejemplo.invalid/lista.pdf' }));
    expect(con).toMatchObject({ status: 'approved', outcome: 'done' });
    const fila = await trx('commercial.product_price_changes').where({ id: con.id }).first();
    expect(fila.decided_by).toBe(U['compras']);
    expect(fila.decided_by).toBe(fila.created_by);

    const k2 = await producto();
    const sin = await como('compras').proponer(costoDeLista(k2));
    expect(sin).toMatchObject({ status: 'proposed' });
    // ⛔ la excepción de D4 en la base es sólo para el costo de lista con evidencia
    const m = await como('compras').proponer(markup(await producto(), { evidence_url: 'https://ejemplo.invalid/lista.pdf' }));
    expect(m.status).toBe('proposed');
    await falla(enLaBase(`UPDATE commercial.product_price_changes SET status = 'approved', decided_by = created_by, decided_at = now() WHERE id = ?`, [m.id]), /ppc_no_autoaprobacion_ck|23514/);
  });

  it('6 · ⛔ rechazar exige nota; cancela quien propuso, no un tercero sin la clave de aprobar', async () => {
    const k = await producto();
    const r = await como('compras').proponer(markup(k));
    await falla(como('jefa').rechazar(r.id, { note: '' }), /FALTA_LA_NOTA/);
    await falla(como('otro').cancelar(r.id, { note: 'no me toca' }, false), /SOLO_QUIEN_PROPUSO/);
    expect(await como('compras').cancelar(r.id, { note: 'me equivoqué de producto' })).toMatchObject({ status: 'cancelled', outcome: 'done' });
    const rastro = await trx('analytics.state_transitions').where({ entity_id: r.id }).orderBy('id').select('to_status', 'reason');
    expect(rastro.at(-1)).toEqual({ to_status: 'cancelled', reason: 'me equivoqué de producto' });

    const k2 = await producto();
    const r2 = await como('compras').proponer(markup(k2));
    expect(await como('jefa').rechazar(r2.id, { note: 'el markup no corresponde' })).toMatchObject({ status: 'rejected' });
  });

  it('7 · ⛔ un producto con otra ficha en una base no se puede proponer', async () => {
    const k = await producto({ [servidores[0]]: { c77: '2.40', c90: 2.64 } });
    const vista = await como('compras').vistaPrevia(markup(k));
    expect(vista.can_propose).toBe(false);
    expect(vista.why_not.join(' ')).toMatch(/homogéneos/);
    await falla(como('compras').proponer(markup(k)), /NO_SE_PUEDE_PROPONER/);
  });

  it('8 · ⛔ con otro tenant en la sesión el cambio no se ve; CONTROL: con el suyo, sí', async () => {
    const k = await producto();
    const r = await como('compras').proponer(markup(k));
    await falla(como('jefa', { tenant: OTRO }).detalle(r.id), /no existe|404/);
    expect((await como('jefa', { tenant: OTRO }).listar({ product_code: k })).total).toBe(0);
    expect((await como('jefa').listar({ product_code: k })).total).toBe(1);
  });

  it('9 · la cola cuenta por estado y el detalle trae el plan por base y la historia con nombres', async () => {
    const k = await producto();
    const r = await como('compras').proponer(markup(k));
    await como('jefa').aprobar(r.id, { note: 'va' });
    const cola = await como('jefa').listar({ product_code: k });
    expect(cola.by_status.approved).toBe(1);
    expect(cola.items[0]).toMatchObject({ folio: r.folio, description: 'PRODUCTO DE PRUEBA CPK', proposed_by: 'CPK compras', decided_by: 'CPK jefa' });
    const d = await como('jefa').detalle(r.id);
    expect(d.servers.map((s) => s.server)).toEqual([...servidores].sort());
    expect(d.servers[0].fields[0].table).toBe('kdii'); // un markup no toca la lista: la ficha va primero
    expect(d.history.map((h) => [h.from, h.to, h.who])).toEqual([[null, 'proposed', 'CPK compras'], ['proposed', 'approved', 'CPK jefa']]);
    expect(d.history_complete).toBe(true);
    expect(d.money).toEqual({ currency: 'MXN', cost_taxes: 'excluded', price_taxes: 'as_in_ficha' });
  });

  it('10 · [CPK.1.4] lo que pide la pantalla: quién lo propuso, unidades, proveedor y evidencia', async () => {
    // El proveedor del producto de prueba, en el catálogo de la Suite (si la base de prueba ya lo trae, vale el suyo).
    const ya = await trx('catalog.suppliers').where({ tenant_id: M, code: '00010' }).first('name');
    if (!ya) await trx('catalog.suppliers').insert({ tenant_id: M, code: '00010', name: 'PROVEEDOR CPK DE PRUEBA' });
    const nombre = ya?.name ?? 'PROVEEDOR CPK DE PRUEBA';

    const k = await producto();
    expect((await como('compras').estado(k)).supplier_names).toEqual({ '00010': nombre });

    // ⛔ la evidencia se valida por lo que el archivo ES: un texto con nombre de PDF no entra
    await falla(como('compras').subirEvidencia({ originalname: 'lista.pdf', buffer: Buffer.from('no soy un pdf') }), /TIPO_NO_PERMITIDO/);
    await falla(como('compras').subirEvidencia({ originalname: 'vacio.pdf', buffer: Buffer.alloc(0) }), /FALTA_EL_ARCHIVO/);
    const ev = await como('compras').subirEvidencia({ originalname: 'lista.pdf', buffer: Buffer.from('%PDF-1.4 prueba') });
    expect(ev).toEqual({ key: 'cpk/evidencia/prueba-lista.pdf', file_name: 'lista.pdf', content_type: 'application/pdf' });
    expect(subidos.at(-1)).toEqual({ folder: 'cpk/evidencia', tipo: 'application/pdf' });

    // Sin evidencia, el costo de lista espera segunda firma: así se ve quién lo propuso desde los dos lados.
    const r = await como('compras').proponer(costoDeLista(k));
    expect((await como('compras').listar({ product_code: k })).items[0].proposed_by_me).toBe(true);
    expect((await como('jefa').listar({ product_code: k })).items[0].proposed_by_me).toBe(false);
    const d = await como('jefa').detalle(r.id);
    expect(d.proposed_by_me).toBe(false);
    expect(d.units).toEqual(['PZA', null, null]);
    expect([d.iva, d.ieps]).toEqual(['0', '0']);
    expect(d.supplier_names).toEqual({ '00010': nombre });
    expect(d.evidence_view_url).toBeNull();
    await como('compras').cancelar(r.id, { note: 'falta la lista' });

    // Con la llave propia, el enlace sale firmado; un enlace externo va tal cual.
    const conLlave = await como('compras').proponer(costoDeLista(k, { evidence_url: ev.key }));
    expect((await como('jefa').detalle(conLlave.id)).evidence_view_url).toBe('https://firmado.invalid/cpk/evidencia/prueba-lista.pdf');
    const k2 = await producto();
    const externo = await como('compras').proponer(costoDeLista(k2, { evidence_url: 'https://ejemplo.invalid/lista.pdf' }));
    expect((await como('jefa').detalle(externo.id)).evidence_view_url).toBe('https://ejemplo.invalid/lista.pdf');
  });
});
