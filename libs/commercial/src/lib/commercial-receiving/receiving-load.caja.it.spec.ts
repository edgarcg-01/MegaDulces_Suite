import knexFactory, { Knex } from 'knex';
import { randomUUID } from 'node:crypto';
import { ScopeService, TenantContextService, TenantKnexService } from '@megadulces/platform-core';
import { CommercialInventoryService } from '../commercial-inventory/commercial-inventory.service';
import { ReceivingClaimsService } from './receiving-claims.service';
import { cajaPorEtiqueta, traspasarCajasDelVale } from './receiving-boxes.service';
import { ReceivingLoadService, TIPO_ETIQUETA_AL_CERRAR } from './receiving-load.service';
import { ReceivingSessionService } from './receiving-session.service';
import { baseRealDisponible } from '@megadulces/contracts/testing/suite-contra-base-real';
import { llaveDeEtiquetasDeCarga } from '@megadulces/contracts';

/**
 * `[PQ.199]` R1 — La caja etiquetada se cuenta por su etiqueta en la carga de traspaso (anexo T.8, DT40 y DT43), contra
 * Postgres REAL conectado como `app_runtime`, con los servicios de verdad. Lo que un doble no ve: el índice que impide contar
 * una caja dos veces, el candado de la fila de la caja con dos personas a la vez, la RLS y que el cierre deje el evento.
 *
 *     TP_IT_DB=postgresql://postgres:postgres@127.0.0.1:5432/<base> \
 *       npx vitest run --root libs/commercial receiving-load.caja.it.spec
 *
 * Corre en el CI, en «Pruebas contra Postgres real» (`TP_IT_DB`, todas las migraciones): siembra y limpia con esa URL y
 * ejerce el servicio conectado como `app_runtime` en la misma base. `RECEPCION_CARGA_TEST_DB_URL` y
 * `RECEPCION_CARGA_TEST_ADMIN_URL`, si están, mandan sobre ella. Requiere el esquema completo con 20261218120514. La URL admin sólo siembra y limpia (sucursales `82` y `83`, que no existen
 * en ninguna base real, y números de caja `49…`). Los pasos van en orden. ⚠️ Sin las dos variables se SALTA y lo dice.
 * Nunca contra prod.
 */
const BASE = baseRealDisponible('la caja en la carga de traspaso no se ejerce contra base real', '[PQ.199]');
/** La misma base, como la app: `app_runtime`, nunca el superusuario (ley 8). */
const comoApp = (u: string): string => {
  if (!u) return '';
  const x = new globalThis.URL(u);
  x.username = 'app_runtime';
  x.password = 'app_runtime';
  return x.toString();
};
const URL = process.env.RECEPCION_CARGA_TEST_DB_URL || comoApp(BASE.URL);
const ADMIN = process.env.RECEPCION_CARGA_TEST_ADMIN_URL || BASE.URL;
const T = '00000000-0000-0000-0000-00000000d01c';
const RECIBE = '82';
const EMBARCA = '83';
const N = Date.now() % 100_000;
const folio = (i: number): string => String(N * 10 + i).padStart(7, '0');
/** Números de caja de la prueba: `49` + 8 dígitos, lejos de los que da la secuencia. */
const caja = (i: number): string => String(4_900_000_000 + N * 10 + i);

describe.skipIf(!URL || !ADMIN)('[PQ.199] la caja etiquetada en la carga de traspaso (Postgres real)', () => {
  let knex: Knex;
  let admin: Knex;
  let svc: ReceivingLoadService;
  let ids: string[];
  let wh: string;
  let origen: string;
  const productos: Record<string, string> = {};
  let userId = '';

  const leer = (barcode: string, mas: Record<string, unknown> = {}) => svc.leer({ session_ids: ids, barcode, client_uuid: randomUUID(), ...mas });
  const error = async (p: Promise<unknown>): Promise<{ status?: number; body?: Record<string, unknown> }> => {
    try { await p; return {}; } catch (e) {
      const x = e as { getStatus?: () => number; getResponse?: () => unknown; message: string };
      return { status: x.getStatus?.(), body: (x.getResponse?.() as Record<string, unknown>) ?? { message: x.message } };
    }
  };
  const vivasDeCaja = async (numero: string): Promise<number> =>
    Number((await admin('commercial.receiving_scans as s').join('commercial.receiving_boxes as b', 'b.id', 's.box_id')
      .where('b.numero', numero).whereNull('s.undone_at').count('* as n').first())?.n ?? 0);
  const traspasos = (): Promise<Array<{ numero: string; antes: { sucursal: string }; despues: { sucursal: string; embarque: string; vale: string } }>> =>
    admin('commercial.receiving_box_events as e').join('commercial.receiving_boxes as b', 'b.id', 'e.box_id')
      .whereIn('b.numero', [1, 2, 3, 4].map(caja)).where('e.evento', 'traspasada').orderBy('b.numero')
      .select(admin.raw('b.numero::text AS numero'), 'e.antes', 'e.despues');

  beforeAll(async () => {
    knex = knexFactory({ client: 'pg', connection: URL as string, pool: { min: 0, max: 8 } });
    admin = knexFactory({ client: 'pg', connection: ADMIN as string, pool: { min: 1, max: 1 } });
    const sysid = (await admin.raw('SELECT system_identifier::text AS s FROM pg_control_system()')).rows[0].s;
    if (sysid === '7688376744939610156') throw new Error('Esta base es PRODUCCIÓN: la prueba no corre aquí.');
    await admin.raw(`SELECT set_config('app.tenant_id', ?, false)`, [T]);

    const ctx = { requireTenantId: () => T, get: () => ({ tenantId: T, userId, username: 'prueba_caja', roleName: 'prueba' }) } as unknown as TenantContextService;
    const tk = new TenantKnexService(knex, ctx);
    const scope = Object.assign(Object.create(ScopeService.prototype), {
      current: async () => ({ dims: { warehouse: { mode: 'list', values: [RECIBE], modeWrite: 'list', valuesWrite: [RECIBE] } } }),
    }) as ScopeService;
    const sesiones = new ReceivingSessionService(tk, ctx, new CommercialInventoryService(tk, ctx), new ReceivingClaimsService(tk, ctx), scope);
    svc = new ReceivingLoadService(tk, ctx, sesiones, scope);

    if (await admin('commercial.warehouses').whereIn('code', [RECIBE, EMBARCA]).first()) throw new Error(`La base ya tiene las sucursales ${RECIBE}/${EMBARCA}.`);
    userId = (await admin('identity.users').where({ tenant_id: T }).first('id')).id;
    const alta = async (code: string, name: string) => (await admin('commercial.warehouses').insert({ tenant_id: T, code, name }).returning('id'))[0].id as string;
    wh = await alta(RECIBE, 'Prueba recibe caja');
    origen = await alta(EMBARCA, 'Prueba embarca caja');
    await admin('analytics.transfer_dest_map').insert([
      { tenant_id: T, dest_code: 'TI982', warehouse_id: wh }, { tenant_id: T, dest_code: 'TI983', warehouse_id: origen },
    ]);
    // En el piloto: cierra sin fechas de renglón (DT26); el interruptor de Kepler, apagado.
    await admin('commercial.kepler_push_switch').insert({ tenant_id: T, sucursal: RECIBE, tipo: 'recepcion_traspaso', encendida: false });
    // R2: esta sucursal etiqueta al cerrar las cajas que llegan sin etiqueta (DT41).
    await admin('commercial.kepler_push_switch').insert({ tenant_id: T, sucursal: RECIBE, tipo: TIPO_ETIQUETA_AL_CERRAR, encendida: true });
    const brand = (await admin('catalog.brands').where({ tenant_id: T }).first('id')).id;
    for (const [sku, nombre] of [['98A025', 'PALETA CAJA'], ['98B705', 'GALLETA CAJA']] as const)
      productos[sku] = (await admin('catalog.products').insert({ tenant_id: T, brand_id: brand, sku, nombre }).returning('id'))[0].id;
    // La ficha, en las dos sucursales: la caja nueva se numera en la que recibe (DT41).
    await admin('kepler_ods.kdii').insert([EMBARCA, RECIBE].flatMap((sucursal) => [
      { sucursal, c1: '98A025', c2: 'PALETA CAJA', c11: 'PZA', c80: 'PAQ', c81: 9, c83: 'CJA', c84: 216, c7: '098A', c82: '98A025', c85: 'C98A025' },
      { sucursal, c1: '98B705', c2: 'GALLETA CAJA', c11: 'PAQ', c83: 'CJA', c84: 12, c7: '098B', c85: 'C98B705' },
    ]));
    const hoy = (await admin.raw(`SELECT (now() AT TIME ZONE 'America/Mexico_City')::date AS d`)).rows[0].d as Date;
    const base = { sucursal: EMBARCA, c1: EMBARCA, c2: 'U', c3: 'D', c4: 41, c5: 2, c6: folio(1) };
    await admin('kepler_ods.kdm1').insert({ ...base, c9: new Date(hoy.getFullYear(), hoy.getMonth(), hoy.getDate() - 1), c10: 'TI982', c16: 100 });
    // Dos cajas de PALETA (216 piezas cada una) y una de GALLETA (12 paquetes).
    await admin('kepler_ods.kdm2').insert([
      { ...base, c7: 1, c8: '98A025', c9: 432, c10: '98A025', c11: 'PZA', c12: '1', c13: '1', c55: 'CJA', c58: '216' },
      { ...base, c7: 2, c8: '98B705', c9: 12, c10: '98B705', c11: 'PAQ', c12: '1', c13: '1', c55: 'CJA', c58: '12' },
    ]);

    // Las cajas, como las dejó la recepción de la compra en el origen. La 3 está anulada; la 4 ya está en otra sucursal.
    const cajaDe = (i: number, mas: Record<string, unknown> = {}) => ({
      tenant_id: T, numero: caja(i), sucursal: EMBARCA, sku: '98A025', nombre: 'PALETA CAJA', unidad: 'CJA', unidad_base: 'PZA', uxc: 216,
      consecutivo: i, caducidad: '2027-08-01', dia_recepcion: hoy, color_rollo: 'prueba', created_by: 'prueba_caja', ...mas,
    });
    await admin('commercial.receiving_boxes').insert([
      cajaDe(1), cajaDe(2),
      cajaDe(3, { estado: 'anulada', anulada_at: new Date(), anulada_by: 'prueba_caja', anulada_motivo: 'prueba' }),
      cajaDe(4, { sucursal: RECIBE }),
    ]);
    ids = (await svc.abrir({ warehouse: RECIBE, origin: EMBARCA })).session_ids;
  }, 60_000);

  afterAll(async () => {
    if (admin) {
      await admin.raw(`SET session_replication_role = replica`);
      const numeros = [1, 2, 3, 4].map(caja);
      const cajas = admin('commercial.receiving_boxes').whereIn('numero', numeros).select('id');
      await admin('commercial.receiving_box_events').whereIn('box_id', cajas.clone()).del();
      if (wh) {
        const ses = admin('commercial.receiving_sessions').where({ warehouse_id: wh }).select('id');
        const nuevas = admin('commercial.receiving_boxes').whereIn('receiving_session_id', ses.clone()).select('id');
        await admin('commercial.receiving_box_events').whereIn('box_id', nuevas.clone()).del();
        await admin('commercial.receiving_boxes').whereIn('receiving_session_id', ses.clone()).del();
        for (const t of ['receiving_claims', 'receiving_scans']) await admin(`commercial.${t}`).whereIn('session_id', ses.clone()).del();
        await admin('commercial.receiving_lot_captures').where({ warehouse_id: wh }).del();
        await admin('commercial.receiving_lines').whereIn('session_id', ses.clone()).del();
        await admin('commercial.receiving_sessions').where({ warehouse_id: wh }).del();
        const { rows } = await admin.raw(
          `SELECT table_name AS t FROM information_schema.columns c JOIN information_schema.tables x USING (table_schema, table_name)
            WHERE table_schema = 'commercial' AND column_name = 'warehouse_id' AND table_name LIKE 'stock%' AND table_type = 'BASE TABLE'`,
        );
        for (const { t } of rows) await admin(`commercial.${t}`).where({ warehouse_id: wh }).del();
      }
      await admin('commercial.receiving_boxes').whereIn('numero', numeros).del();
      await admin('commercial.kepler_push_switch').where({ sucursal: RECIBE }).del();
      await admin('analytics.transfer_dest_map').whereIn('dest_code', ['TI982', 'TI983']).del();
      for (const t of ['kdm1', 'kdm2', 'kdii']) await admin(`kepler_ods.${t}`).whereIn('sucursal', [RECIBE, EMBARCA]).del();
      await admin('catalog.products').whereIn('id', Object.values(productos)).del();
      await admin('commercial.warehouses').whereIn('id', [wh, origen].filter(Boolean)).del();
      await admin.destroy();
    }
    await knex?.destroy();
  });

  it('⭐ la etiqueta se cuenta como ESA caja: una caja de su producto, con su número y su caducidad (DT40)', async () => {
    const l = await leer(caja(1));
    expect(l).toMatchObject({
      barcode: caja(1), sku: '98A025', qty: 1, unit: 'CJA', line_qty: 216, line_unit: 'PZA', by_hand: false,
      box: { number: caja(1), consecutive: 1, expiry: '2027-08-01' },
    });
    const guardada = await admin('commercial.receiving_scans').where({ client_uuid: l.client_uuid }).first('code', 'box_id');
    expect(guardada.code).toBe('C98A025'); // el reparto entre embarques la resuelve como su producto en caja
    expect(guardada.box_id).toBeTruthy();
  });

  it('⛔ la misma caja no se cuenta dos veces', async () => {
    expect(await error(leer(caja(1)))).toMatchObject({ status: 409, body: { error: 'caja_ya_contada', numero: caja(1) } });
    expect(await vivasDeCaja(caja(1))).toBe(1);
  });

  it('⛔ dos personas escanean la misma caja a la vez: se cuenta una vez', async () => {
    const r = await Promise.allSettled([leer(caja(2)), leer(caja(2))]);
    expect(r.filter((x) => x.status === 'fulfilled')).toHaveLength(1);
    const rechazo = r.find((x): x is PromiseRejectedResult => x.status === 'rejected');
    expect((rechazo?.reason as { getResponse: () => { error: string } }).getResponse().error).toBe('caja_ya_contada');
    expect(await vivasDeCaja(caja(2))).toBe(1);
  });

  it('⛔ la anulada, la que está en otra sucursal y la que no existe no se cuentan, y dicen por qué', async () => {
    expect(await error(leer(caja(3)))).toMatchObject({ status: 409, body: { error: 'caja_anulada' } });
    expect(await error(leer(caja(4)))).toMatchObject({ status: 409, body: { error: 'caja_de_otra_sucursal' } });
    expect(await error(leer(caja(9)))).toMatchObject({ status: 404, body: { error: 'caja_desconocida' } });
    expect(await vivasDeCaja(caja(3))).toBe(0);
    expect(await vivasDeCaja(caja(4))).toBe(0);
  });

  it('⛔ «Varias iguales» no aplica a una etiqueta: cada caja tiene su número', async () => {
    expect(await error(leer(caja(1), { qty: 5 }))).toMatchObject({ status: 400, body: { error: 'caja_una_por_una' } });
  });

  it('deshacer libera la caja, y se puede volver a contar', async () => {
    const [primera] = await admin('commercial.receiving_scans as s').join('commercial.receiving_boxes as b', 'b.id', 's.box_id')
      .where('b.numero', caja(1)).whereNull('s.undone_at').select('s.client_uuid');
    await svc.deshacer({ session_ids: ids, client_uuid: primera.client_uuid });
    expect(await vivasDeCaja(caja(1))).toBe(0);
    expect((await leer(caja(1))).box?.number).toBe(caja(1));
    expect(await vivasDeCaja(caja(1))).toBe(1);
  });

  it('un código de producto sigue contando como siempre, sin caja', async () => {
    const l = await leer('C98B705');
    expect(l).toMatchObject({ sku: '98B705', line_qty: 12, box: null });
  });

  it('con el interruptor apagado no pide caducidades: la sucursal cierra como hoy (ley 15)', async () => {
    const apagar = (encendida: boolean) => admin('commercial.kepler_push_switch').where({ sucursal: RECIBE, tipo: TIPO_ETIQUETA_AL_CERRAR }).update({ encendida });
    await apagar(false);
    try {
      const visto = await svc.terminar({ session_ids: ids });
      expect(visto.to_label).toEqual([]);
      expect(visto.labeled_boxes).toBe(2);
    } finally {
      await apagar(true);
    }
  });

  it('⭐ al cerrar, las cajas leídas quedan en la sucursal que recibe, con su embarque (DT43)', async () => {
    const visto = await svc.terminar({ session_ids: ids });
    expect(visto.differences).toEqual([]);
    expect(visto.labeled_boxes).toBe(2);
    expect(visto.to_label).toEqual([{ sku: '98B705', name: 'GALLETA CAJA', boxes: 1 }]);

    // ⛔ DT41: la caja que llegó sin etiqueta no cierra sin su caducidad, y no se cierra nada.
    const sin = await error(svc.cerrar({ session_ids: ids, revision: visto.revision }));
    expect(sin.status).toBe(409);
    expect(sin.body).toMatchObject({ error: 'faltan_caducidades', skus: ['98B705'] });
    expect((await admin('commercial.receiving_sessions').whereIn('id', ids).where({ status: 'closed' })).length).toBe(0);
    expect((await error(svc.cerrar({ session_ids: ids, revision: visto.revision, expiries: [{ sku: '98B705', expiry: '2020-01-01' }] }))).status).toBe(400);

    const r = await svc.cerrar({ session_ids: ids, revision: visto.revision, expiries: [{ sku: '98b705 ', expiry: '2027-09-15' }] });
    expect(r.failed).toEqual([]);
    // ⭐ La caja sin etiqueta se numera UNA vez, en la sucursal que recibe, con su caducidad y su embarque.
    expect(r.labels).toHaveLength(1);
    expect(r.labels?.[0]).toMatchObject({ request_key: llaveDeEtiquetasDeCarga(ids[0], '98B705') });
    expect(r.labels?.[0].etiquetas).toHaveLength(1);
    const nuevas = await admin('commercial.receiving_boxes').where({ receiving_session_id: ids[0] })
      .select(admin.raw('numero::text AS numero'), 'sucursal', 'sku', 'vale_folio', admin.raw("to_char(caducidad,'YYYY-MM-DD') AS caducidad"));
    expect(nuevas).toEqual([{ numero: r.labels?.[0].etiquetas[0].numero, sucursal: RECIBE, sku: '98B705', vale_folio: folio(1), caducidad: '2027-09-15' }]);
    expect(r.closed.map((e) => e.session_id)).toEqual(ids);

    const t = await traspasos();
    expect(t.map((x) => x.numero)).toEqual([caja(1), caja(2)]);
    for (const x of t) {
      expect(x.antes).toEqual({ sucursal: EMBARCA });
      expect(x.despues).toEqual({ sucursal: RECIBE, embarque: folio(1), vale: ids[0] });
    }
    await admin.transaction(async (trx) => {
      await trx.raw(`SELECT set_config('app.tenant_id', ?, true)`, [T]);
      expect((await cajaPorEtiqueta(trx, caja(1)))?.sucursal_actual).toBe(RECIBE);
      expect((await cajaPorEtiqueta(trx, caja(3)))?.sucursal_actual).toBe(EMBARCA); // la anulada no viajó
    });
  });

  it('repetir el cierre o el traspaso no duplica el evento ni la etiqueta', async () => {
    const visto = await svc.terminar({ session_ids: ids });
    expect(visto.to_label).toEqual([]); // lo ya etiquetado no se vuelve a pedir
    const antes = await admin('commercial.receiving_boxes').where({ receiving_session_id: ids[0] }).select(admin.raw('numero::text AS numero'));
    const r = await svc.cerrar({ session_ids: ids, revision: visto.revision });
    expect(r.labels?.flatMap((e) => e.etiquetas.map((x) => x.numero))).toEqual(antes.map((x) => x.numero));
    expect(await admin('commercial.receiving_boxes').where({ receiving_session_id: ids[0] }).count('* as n').first()).toMatchObject({ n: '1' });
    const n = await traspasarCajasDelVale(admin, { tenantId: T, sessionId: ids[0], origen: EMBARCA, destino: RECIBE, embarque: folio(1), quien: 'prueba_caja' });
    expect(n).toBe(0);
    expect(await traspasos()).toHaveLength(2);
  });
});
