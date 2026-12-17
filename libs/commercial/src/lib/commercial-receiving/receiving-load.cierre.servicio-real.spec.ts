import knexFactory, { Knex } from 'knex';
import { randomUUID } from 'node:crypto';
import { ScopeService, TenantContextService, TenantKnexService } from '@megadulces/platform-core';
import { baseRealDisponible } from '@megadulces/contracts/testing/suite-contra-base-real';
import { CommercialInventoryService } from '../commercial-inventory/commercial-inventory.service';
import { ReceivingClaimsService } from './receiving-claims.service';
import { ReceivingLoadService } from './receiving-load.service';
import { ReceivingSessionService } from './receiving-session.service';

/**
 * `[PQ.190]` R3 — Lo que se ve al terminar y al cerrar una carga, contra Postgres REAL y como `app_runtime`: quién destapó
 * las diferencias por primera vez, el producto que le sobra a un embarque y le falta a otro, cuántos faltantes quedaron
 * reclamados y qué se recibió sin entrar a la existencia.
 *
 * Se corre igual que `receiving-load.servicio-real.spec.ts` (las mismas dos variables) y pide además la migración
 * 20261216125445. Siembra y limpia sólo las sucursales `82` y `83`, que no existen. Nunca contra prod.
 */
const T = '00000000-0000-0000-0000-00000000d01c';
const RECIBE = '82';
const EMBARCA = '83';
const N = Date.now() % 100_000;
const folio = (i: number): string => String(N * 10 + i).padStart(7, '0');

const BASE_REAL = baseRealDisponible('el cierre de una carga de traspaso no se ejerce contra base real', '[PQ.190]', { variable: 'RECEPCION_CARGA_TEST_DB_URL' });
const BASE_REAL_ADMIN = baseRealDisponible('el cierre de una carga no se ejerce: falta el rol administrador de la base de prueba', '[PQ.190]', { variable: 'RECEPCION_CARGA_TEST_ADMIN_URL' });
describe.skipIf(!BASE_REAL.medir || !BASE_REAL_ADMIN.medir)('[PQ.190] terminar y cerrar una carga de traspaso (Postgres real)', () => {
  let knex: Knex;
  let admin: Knex;
  let svc: ReceivingLoadService;
  let ids: string[];
  const almacenes: string[] = [];
  const usuarios: string[] = [];
  let producto = '';
  let userId = '';

  const leer = (barcode: string, mas: Record<string, unknown> = {}) => svc.leer({ session_ids: ids, barcode, client_uuid: randomUUID(), ...mas });
  const vales = (): Promise<Array<{ id: string; status: string; cuando: Date | null; quien: string | null }>> =>
    admin('commercial.receiving_sessions').whereIn('id', ids).orderBy('source_ref').select('id', 'status', 'expected_revealed_at as cuando', 'expected_revealed_by as quien');

  beforeAll(async () => {
    knex = knexFactory({ client: 'pg', connection: BASE_REAL.URL, pool: { min: 0, max: 4 } });
    admin = knexFactory({ client: 'pg', connection: BASE_REAL_ADMIN.URL, pool: { min: 1, max: 1 } });
    const sysid = (await admin.raw('SELECT system_identifier::text AS s FROM pg_control_system()')).rows[0].s;
    if (sysid === '7688376744939610156') throw new Error('Esta base es PRODUCCIÓN: la prueba no corre aquí.');
    await admin.raw(`SELECT set_config('app.tenant_id', ?, false)`, [T]);

    const ctx = { requireTenantId: () => T, get: () => ({ tenantId: T, userId, username: 'prueba_cierre', roleName: 'prueba' }) } as unknown as TenantContextService;
    const tk = new TenantKnexService(knex, ctx);
    const scope = Object.assign(Object.create(ScopeService.prototype), {
      current: async () => ({ dims: { warehouse: { mode: 'list', values: [RECIBE], modeWrite: 'list', valuesWrite: [RECIBE] } } }),
    }) as ScopeService;
    svc = new ReceivingLoadService(tk, ctx, new ReceivingSessionService(tk, ctx, new CommercialInventoryService(tk, ctx), new ReceivingClaimsService(tk, ctx), scope), scope);

    if (await admin('commercial.warehouses').whereIn('code', [RECIBE, EMBARCA]).first()) throw new Error(`La base ya tiene las sucursales ${RECIBE}/${EMBARCA}.`);
    for (const u of await admin('identity.users').where({ tenant_id: T }).limit(2).select('id')) usuarios.push(u.id);
    userId = usuarios[0];
    for (const [code, name] of [[RECIBE, 'Prueba recibe'], [EMBARCA, 'Prueba embarca']])
      almacenes.push((await admin('commercial.warehouses').insert({ tenant_id: T, code, name }).returning('id'))[0].id);
    await admin('analytics.transfer_dest_map').insert({ tenant_id: T, dest_code: 'TI982', warehouse_id: almacenes[0] });
    await admin('commercial.kepler_push_switch').insert({ tenant_id: T, sucursal: RECIBE, tipo: 'recepcion_traspaso', encendida: false });
    const brand = (await admin('catalog.brands').where({ tenant_id: T }).first('id')).id;
    producto = (await admin('catalog.products').insert({ tenant_id: T, brand_id: brand, sku: '98A001', nombre: 'PALETA DE CIERRE' }).returning('id'))[0].id;
    await admin('kepler_ods.kdii').insert([
      { sucursal: EMBARCA, c1: '98A001', c2: 'PALETA', c11: 'PZA', c80: 'PAQ', c81: 9, c7: '098A', c82: '98A001' },
      { sucursal: EMBARCA, c1: '98V001', c2: 'VELA', c11: 'PAQ', c80: 'CJA', c81: 20, c7: '98V001', c82: 'C98V001' },
      { sucursal: EMBARCA, c1: '98C001', c2: 'CHICLE', c11: 'PAQ', c7: '98C001' },
    ]);
    // 1 y 2 traen PALETA en cantidades que el paquete de 9 no llena; 3 trae CHICLE y no va a bajar. Nadie manda VELA. BOMBON
    // viene en el 2, no está en el catálogo y no se cuenta: falta, pero no es algo recibido sin entrar a la existencia.
    const hoy = (await admin.raw(`SELECT (now() AT TIME ZONE 'America/Mexico_City')::date AS d`)).rows[0].d as Date;
    for (const [i, sku, qty, unidad, renglon] of [[1, '98A001', 20, 'PZA', 1], [2, '98A001', 16, 'PZA', 1], [2, '98B001', 5, 'PAQ', 2], [3, '98C001', 40, 'PAQ', 1]] as const) {
      const base = { sucursal: EMBARCA, c1: EMBARCA, c2: 'U', c3: 'D', c4: 41, c5: 2, c6: folio(i) };
      if (renglon === 1) await admin('kepler_ods.kdm1').insert({ ...base, c9: hoy, c10: 'TI982', c16: 100 });
      await admin('kepler_ods.kdm2').insert({ ...base, c7: renglon, c8: sku, c9: qty, c10: sku, c11: unidad, c12: '1', c13: '1', c55: unidad, c58: '1' });
    }
    ids = (await svc.abrir({ warehouse: RECIBE, origin: EMBARCA })).session_ids;
  }, 60_000);

  afterAll(async () => {
    if (admin) {
      // Sin los candados de borrado: son movimientos y reclamos de una sucursal que no existe.
      await admin.raw(`SET session_replication_role = replica`);
      const wh = almacenes[0];
      if (wh) {
        const ses = admin('commercial.receiving_sessions').where({ warehouse_id: wh }).select('id');
        for (const t of ['receiving_claims', 'receiving_scans', 'receiving_lines']) await admin(`commercial.${t}`).whereIn('session_id', ses.clone()).del();
        await admin('commercial.receiving_sessions').where({ warehouse_id: wh }).del();
        const { rows } = await admin.raw(
          `SELECT table_name AS t FROM information_schema.columns c JOIN information_schema.tables x USING (table_schema, table_name)
            WHERE table_schema = 'commercial' AND column_name = 'warehouse_id' AND table_name LIKE 'stock%' AND table_type = 'BASE TABLE'`,
        );
        for (const { t } of rows) await admin(`commercial.${t}`).where({ warehouse_id: wh }).del();
      }
      await admin('commercial.kepler_push_switch').where({ sucursal: RECIBE }).del();
      await admin('analytics.transfer_dest_map').where({ dest_code: 'TI982' }).del();
      for (const t of ['kdm1', 'kdm2', 'kdii']) await admin(`kepler_ods.${t}`).where({ sucursal: EMBARCA }).del();
      if (producto) await admin('catalog.products').where({ id: producto }).del();
      await admin('commercial.warehouses').whereIn('id', almacenes).del();
      await admin.destroy();
    }
    await knex?.destroy();
  }, 60_000);

  it('mientras se cuenta, nadie ha visto lo embarcado', async () => {
    expect(ids).toHaveLength(3);
    await leer('98A001', { qty: 4 }); // 36 piezas: justo las 20 y 16 de los dos embarques
    await leer('C98V001');
    expect((await svc.contado({ session_ids: ids })).revealed).toBe(false);
    expect((await svc.abrir({ warehouse: RECIBE, origin: EMBARCA })).revealed).toBe(false);
    expect((await vales()).map((v) => v.cuando)).toEqual([null, null, null]);
  });

  it('⭐ el producto cuadra en total y no por embarque: se dice aparte, con cada embarque', async () => {
    const r = await svc.terminar({ session_ids: ids });
    expect(r.matched).toBe(1);
    expect(r.differences).toMatchObject([{ sku: '98B001', kind: 'faltante' }, { sku: '98V001', kind: 'sobrante' }]);
    expect(r.crossed).toEqual([{
      sku: '98A001', name: 'PALETA DE CIERRE', unit: 'PZA',
      shipments: [{ shipment: folio(1), expected: 20, counted: 27 }, { shipment: folio(2), expected: 16, counted: 9 }],
    }]);
  });

  it('⭐ queda escrito quién lo vio primero y cuándo, sólo en los que llegaron; terminar otra vez no lo cambia', async () => {
    const antes = await vales();
    expect(antes.map((v) => v.quien)).toEqual([usuarios[0], usuarios[0], null]);
    expect(antes.map((v) => v.cuando != null)).toEqual([true, true, false]);
    userId = usuarios[1];
    const r = await svc.contado({ session_ids: ids });
    expect(r.revealed).toBe(true); // también para quien no fue
    await svc.terminar({ session_ids: ids });
    expect(await vales()).toEqual(antes);
    userId = usuarios[0];
  });

  it('el que llega después queda a nombre de quien lo destapó, sin mover a los otros', async () => {
    const antes = await vales();
    await leer('98C001', { qty: 40 });
    userId = usuarios[1];
    await svc.terminar({ session_ids: ids });
    userId = usuarios[0];
    const ahora = await vales();
    expect(ahora.slice(0, 2)).toEqual(antes.slice(0, 2));
    expect(ahora[2].quien).toBe(usuarios[1]);
    await svc.recontar({ session_ids: ids, sku: '98C001' });
  });

  it('sin nada cerrado no dice que quedó algo reclamado', async () => {
    const { revision } = await svc.terminar({ session_ids: ids });
    const espia = vi.spyOn((svc as unknown as { sessions: ReceivingSessionService }).sessions, 'cerrarEnTx').mockRejectedValue(new Error('se cayó'));
    const r = await svc.cerrar({ session_ids: ids, revision });
    espia.mockRestore();
    expect(r).toMatchObject({ closed: [], claimed: 0, not_stocked: [] });
    expect(r.failed.map((f) => f.reason)).toEqual(Array(2).fill('No se pudo cerrar. Vuelve a intentarlo.'));
  });

  it('⭐ al cerrar dice cuántos faltantes reclamó y qué no entró a la existencia; repetirlo contesta lo mismo', async () => {
    const { revision } = await svc.terminar({ session_ids: ids });
    const r = await svc.cerrar({ session_ids: ids, revision });
    expect(r.closed.map((e) => e.shipment)).toEqual([folio(1), folio(2)]);
    expect(r.not_arrived.map((e) => e.shipment)).toEqual([folio(3)]);
    expect(r.claimed).toBe(2); // BOMBON y las 7 piezas del segundo, aunque en total cuadre
    expect(r.not_stocked).toEqual([{ sku: '98V001', name: 'VELA' }]);
    const rec = await admin('commercial.receiving_claims').whereIn('session_id', ids).orderBy('sku');
    expect(rec.map((x: { sku: string; qty_claimed: string }) => [x.sku, Number(x.qty_claimed)])).toEqual([['98A001', 7], ['98B001', 5]]);
    // Otro reclamo del mismo embarque (una caducidad corta) no es un faltante.
    await admin('commercial.receiving_claims').insert({ ...rec[0], id: randomUUID(), kind: 'caducidad_corta', dedup_key: `${rec[0].dedup_key}|caducidad` });
    expect(await svc.cerrar({ session_ids: ids, revision })).toEqual(r);
    const mov = await admin('commercial.stock_movements').where({ warehouse_id: almacenes[0], movement_type: 'in' }).select('product_id');
    expect(new Set(mov.map((m: { product_id: string }) => m.product_id))).toEqual(new Set([producto]));
  });
});
