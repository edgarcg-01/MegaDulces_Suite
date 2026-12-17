import knexFactory, { Knex } from 'knex';
import { randomUUID } from 'node:crypto';
import { ScopeService, TenantContextService, TenantKnexService } from '@megadulces/platform-core';
import type { CargaAbierta, ResultadoDeCarga } from '@megadulces/contracts';
import { CommercialInventoryService } from '../commercial-inventory/commercial-inventory.service';
import { ReceivingClaimsService } from './receiving-claims.service';
import { ReceivingLoadService } from './receiving-load.service';
import { ReceivingSessionService } from './receiving-session.service';
import { baseRealDisponible } from '@megadulces/contracts/testing/suite-contra-base-real';

/**
 * `[PQ.190]` R1 — La carga de traspaso contra Postgres REAL, conectado como `app_runtime`, con los servicios de verdad
 * (vale, existencia y reclamos) y con lo que mandará la pantalla. Ley 6: un endpoint que escribe no está probado hasta que
 * corrió contra base real. Lo que un doble no ve: la RLS, los CHECK y el índice de la llave por parte, los candados con dos
 * personas a la vez, y que el cierre dé de alta la existencia y levante el reclamo.
 *
 *     RECEPCION_CARGA_TEST_DB_URL=postgresql://app_runtime:app_runtime@127.0.0.1:5432/<base> \
 *     RECEPCION_CARGA_TEST_ADMIN_URL=postgresql://postgres:postgres@127.0.0.1:5432/<base> \
 *       npx vitest run --config libs/commercial/vitest.config.ts \
 *       libs/commercial/src/lib/commercial-receiving/receiving-load.servicio-real.spec.ts
 *
 * Requiere el esquema completo con 20261213020026, 20261213120456 y 20261215234400. La URL admin sólo siembra y limpia
 * (sucursales `84` y `85`, que no existen en ninguna base real). Los pasos van en orden: es una carga de principio a fin.
 * ⚠️ Sin las dos variables se SALTA y lo dice. Nunca contra prod.
 */
const URL = process.env.RECEPCION_CARGA_TEST_DB_URL;
const ADMIN = process.env.RECEPCION_CARGA_TEST_ADMIN_URL;
const T = '00000000-0000-0000-0000-00000000d01c';
const RECIBE = '84';
const EMBARCA = '85';
const N = Date.now() % 100_000;
const folio = (i: number): string => String(N * 10 + i).padStart(7, '0');
/** Cómo se nombra un embarque al elegirlo (DT29). */
const ref = (i: number): string => `UD41/${EMBARCA}/2/${folio(i)}`;
const iso = (d: Date): string => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
/** Todo lo que delataría lo embarcado antes de «Terminé de contar» (DT11). */
const DELATA = /expected|esperad|missing|falt|sobra|surplus|"kind"|discrep|mismatch|shipment|embarque|matched|arrived|difference|amount|monto/i;

const BASE_REAL = baseRealDisponible('la carga de traspaso, de abrir a cerrar, no se ejerce contra base real', '[PQ.190]', { variable: 'RECEPCION_CARGA_TEST_DB_URL' });
const BASE_REAL_ADMIN = baseRealDisponible('la carga de traspaso no se ejerce: falta el rol administrador de la base de prueba', '[PQ.190]', { variable: 'RECEPCION_CARGA_TEST_ADMIN_URL' });
describe.skipIf(!BASE_REAL.medir || !BASE_REAL_ADMIN.medir)('[PQ.190] la carga de traspaso, de abrir a cerrar (Postgres real)', () => {
  let knex: Knex;
  let admin: Knex;
  let svc: ReceivingLoadService;
  let sesiones: ReceivingSessionService;
  let ids: string[];
  let wh: string;
  let origen: string;
  let visto: ResultadoDeCarga;
  const usuarios: string[] = [];
  const productos: Record<string, string> = {};
  let userId = '';
  let alcance: string[] | 'all' = [RECIBE];
  let hoy = new Date();
  const dia = (atras: number): Date => new Date(hoy.getFullYear(), hoy.getMonth(), hoy.getDate() - atras);
  const antesDeTerminar: unknown[] = [];
  const ciego = <R>(r: R): R => { antesDeTerminar.push(r); return r; };

  const leer = async (barcode: string, mas: Record<string, unknown> = {}) => ciego(await svc.leer({ session_ids: ids, barcode, client_uuid: randomUUID(), ...mas }));
  /** Recibido por embarque: `{ '1': 432 }` = el primer embarque trae 432 de ese producto. */
  const recibido = async (sku: string): Promise<Record<string, number>> => {
    const filas: Array<{ source_ref: string; q: string }> = await admin('commercial.receiving_lines as l')
      .join('commercial.receiving_sessions as s', 's.id', 'l.session_id').whereIn('s.id', ids).where('l.expected_sku', sku)
      .groupBy('s.source_ref').select('s.source_ref').sum('l.received_qty as q');
    return Object.fromEntries(filas.map((f) => [f.source_ref.slice(-1), Number(f.q)] as const).filter(([, q]) => q > 0));
  };
  const filas = async (filtro: Record<string, unknown> = {}): Promise<number> =>
    Number((await admin('commercial.receiving_scans').whereIn('session_id', ids).where(filtro).count('* as n').first())?.n ?? 0);
  const embarcar = async (i: number, atras: number, renglones: Array<[string, number, string, string, number]>): Promise<void> => {
    const base = { sucursal: EMBARCA, c1: EMBARCA, c2: 'U', c3: 'D', c4: 41, c5: 2, c6: folio(i) };
    await admin('kepler_ods.kdm1').insert({ ...base, c9: dia(atras), c10: 'TI984', c16: 100 });
    await admin('kepler_ods.kdm2').insert(renglones.map(([c8, c9, c11, c55, c58], n) => ({ ...base, c7: n + 1, c8, c9, c10: c8, c11, c12: '1', c13: '1', c55, c58: String(c58) })));
  };
  const recibirEnKepler = (i: number, atras: number) => admin('kepler_ods.kdm1')
    .insert({ sucursal: RECIBE, c1: RECIBE, c2: 'U', c3: 'A', c4: 50, c5: 1, c6: folio(i), c9: dia(atras), c10: 'TI985', c37: 41, c38: 2, c39: folio(i) });
  const error = async (p: Promise<unknown>): Promise<{ status?: number; body?: Record<string, unknown> }> => {
    try { await p; return {}; } catch (e) {
      const x = e as { getStatus?: () => number; getResponse?: () => unknown; message: string };
      return { status: x.getStatus?.(), body: (x.getResponse?.() as Record<string, unknown>) ?? { message: x.message } };
    }
  };

  beforeAll(async () => {
    knex = knexFactory({ client: 'pg', connection: URL as string, pool: { min: 0, max: 8 } });
    admin = knexFactory({ client: 'pg', connection: ADMIN as string, pool: { min: 1, max: 1 } });
    const sysid = (await admin.raw('SELECT system_identifier::text AS s FROM pg_control_system()')).rows[0].s;
    if (sysid === '7688376744939610156') throw new Error('Esta base es PRODUCCIÓN: la prueba no corre aquí.');
    await admin.raw(`SELECT set_config('app.tenant_id', ?, false)`, [T]);

    const ctx = { requireTenantId: () => T, get: () => ({ tenantId: T, userId, username: 'prueba_carga', roleName: 'prueba' }) } as unknown as TenantContextService;
    const tk = new TenantKnexService(knex, ctx);
    // `canRead` y `canWrite` son los de verdad; sólo se dice qué sucursales alcanza quien pregunta.
    const scope = Object.assign(Object.create(ScopeService.prototype), {
      current: async () => {
        const v = alcance === 'all' ? [] : alcance;
        const mode = alcance === 'all' ? 'all' : 'list';
        return { dims: { warehouse: { mode, values: v, modeWrite: mode, valuesWrite: v } } };
      },
    }) as ScopeService;
    sesiones = new ReceivingSessionService(tk, ctx, new CommercialInventoryService(tk, ctx), new ReceivingClaimsService(tk, ctx), scope);
    svc = new ReceivingLoadService(tk, ctx, sesiones, scope);

    if (await admin('commercial.warehouses').whereIn('code', [RECIBE, EMBARCA]).first()) throw new Error(`La base ya tiene las sucursales ${RECIBE}/${EMBARCA}.`);
    for (const u of await admin('identity.users').where({ tenant_id: T }).limit(2).select('id')) usuarios.push(u.id);
    userId = usuarios[0];
    const alta = async (code: string, name: string) => (await admin('commercial.warehouses').insert({ tenant_id: T, code, name }).returning('id'))[0].id as string;
    wh = await alta(RECIBE, 'Prueba recibe');
    origen = await alta(EMBARCA, 'Prueba embarca');
    await admin('analytics.transfer_dest_map').insert([
      { tenant_id: T, dest_code: 'TI984', warehouse_id: wh }, { tenant_id: T, dest_code: 'TI985', warehouse_id: origen },
    ]);
    const brand = (await admin('catalog.brands').where({ tenant_id: T }).first('id')).id;
    for (const [sku, nombre] of [['99A025', 'PALETA'], ['99B705', 'GALLETA'], ['99C065', 'ARBOLITO'], ['99D001', 'CHICLE'], ['99G001', 'BARQUILLO']] as const)
      productos[sku] = (await admin('catalog.products').insert({ tenant_id: T, brand_id: brand, sku, nombre }).returning('id'))[0].id;

    // La ficha del origen. La GALLETA está en PZA y se embarca en PAQ (otra base, DT19).
    await admin('kepler_ods.kdii').insert([
      { sucursal: EMBARCA, c1: '99A025', c2: 'PALETA', c11: 'PZA', c80: 'PAQ', c81: 9, c83: 'CJA', c84: 216, c7: '099A', c82: '99A025', c85: 'C99A025' },
      { sucursal: EMBARCA, c1: '99B705', c2: 'GALLETA', c11: 'PZA', c80: 'PAQ', c81: 7, c83: 'CJA', c84: 84, c7: '099B', c82: '99B705', c85: 'C99B705' },
      { sucursal: EMBARCA, c1: '99C065', c2: 'ARBOLITO', c11: 'PAQ', c83: 'CJA', c84: 40, c7: '99C065', c85: 'C99C065' },
      { sucursal: EMBARCA, c1: '99D001', c2: 'CHICLE', c11: 'PAQ', c83: 'CJA', c84: 40, c7: '99D001', c85: 'C99D001' },
      { sucursal: EMBARCA, c1: '99E001', c2: 'VELA', c11: 'PAQ', c80: 'CJA', c81: 20, c7: '99E001', c82: 'C99E001' },
      { sucursal: EMBARCA, c1: '99G001', c2: 'BARQUILLO', c11: 'PZA', c80: 'PAQ', c81: 7, c83: 'CJA', c84: 84, c7: '099G', c82: '99G001', c85: 'C99G001' },
      { sucursal: EMBARCA, c1: '99F001', c2: 'GLOBO A', c11: 'PAQ', c7: '99453' },
      { sucursal: EMBARCA, c1: '99F002', c2: 'GLOBO B', c11: 'PAQ', c7: '99453' },
    ]);
    hoy = (await admin.raw(`SELECT (now() AT TIME ZONE 'America/Mexico_City')::date AS d`)).rows[0].d as Date;
    // 1: 2 cajas de PALETA y una de GALLETA. 2: una de PALETA y dos de ARBOLITO. 3: una de CHICLE, que no va a bajar.
    // 4: ya recibido en Kepler. Ninguno de los dos últimos estorba.
    await embarcar(1, 3, [['99A025', 432, 'PZA', 'CJA', 216], ['99B705', 12, 'PAQ', 'CJA', 12]]);
    await embarcar(2, 2, [['99A025', 216, 'PZA', 'CJA', 216], ['99C065', 80, 'PAQ', 'CJA', 40]]);
    await embarcar(3, 1, [['99D001', 40, 'PAQ', 'CJA', 40]]);
    await embarcar(4, 4, [['99D001', 40, 'PAQ', 'CJA', 40]]);
    await recibirEnKepler(4, 3);
  }, 60_000);

  afterAll(async () => {
    if (admin) {
      // Sin los candados de borrado: son movimientos de existencia y reclamos de una sucursal que no existe.
      await admin.raw(`SET session_replication_role = replica`);
      const ses = admin('commercial.receiving_sessions').where({ warehouse_id: wh ?? null }).select('id');
      if (wh) {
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
      await admin('commercial.kepler_push_switch').where({ sucursal: RECIBE }).del();
      await admin('analytics.transfer_dest_map').whereIn('dest_code', ['TI984', 'TI985']).del();
      for (const t of ['kdm1', 'kdm2', 'kdii']) await admin(`kepler_ods.${t}`).whereIn('sucursal', [RECIBE, EMBARCA]).del();
      await admin('catalog.products').whereIn('id', Object.values(productos)).del();
      await admin('commercial.warehouses').whereIn('id', [wh, origen].filter(Boolean)).del();
      await admin.destroy();
    }
    await knex?.destroy();
  });

  // ── Abrir ──────────────────────────────────────────────────────────────────────────────────────────────────────

  it('la lista dice de dónde viene y desde cuándo, y nadie la ha contado', async () => {
    const r = ciego(await svc.pendientes(RECIBE));
    expect(r.loads).toHaveLength(1);
    expect(r.loads[0]).toMatchObject({ origin: EMBARCA, origin_name: 'Prueba embarca', counting: false });
    expect(Object.keys(r.loads[0]).sort()).toEqual(['counting', 'origin', 'origin_name', 'since']);
  });

  it('⭐ los embarques que esperan, por folio y día: sin productos, sin importes y sin lo ya recibido (DT29)', async () => {
    const r = await svc.embarquesPorRecibir(RECIBE, EMBARCA);
    expect(r).toMatchObject({ origin: EMBARCA, origin_name: 'Prueba embarca', warehouse_name: 'Prueba recibe' });
    expect(r.shipments.map((s) => [s.shipment, s.counting])).toEqual([1, 2, 3].map((i) => [folio(i), false])); // el 4, no
    expect(r.shipments[0].ref).toBe(ref(1));
    expect(r.shipments.map((s) => s.day)).toEqual([3, 2, 1].map((a) => iso(dia(a))));
    expect(Object.keys(r.shipments[0]).sort()).toEqual(['counting', 'day', 'ref', 'shipment']);
  });

  it('⭐ sólo abren vale los embarques elegidos; con uno que ya no se puede, no abre ninguno (DT29)', async () => {
    const abrir = (shipments: unknown) => svc.abrir({ warehouse: RECIBE, origin: EMBARCA, shipments: shipments as string[] });
    const vales = async () => Number((await admin('commercial.receiving_sessions').where({ warehouse_id: wh }).count('* as n').first())?.n);
    expect(await error(abrir([ref(1), ref(4)]))).toMatchObject({ status: 409, body: { error: 'embarque_no_pendiente' } });
    for (const mal of [[], 'x', ['x'], [`UD41/86/2/${folio(1)}`], Array(61).fill(ref(1))]) expect((await error(abrir(mal))).status).toBe(400);
    expect(await vales()).toBe(0);
    const c = await abrir([ref(2), ref(1), ref(2)]);
    expect(c.session_ids).toHaveLength(2);
    expect((await abrir([ref(1), ref(2)])).session_ids).toEqual(c.session_ids);
    expect((await abrir([ref(2)])).session_ids).toEqual([c.session_ids[1]]); // del más viejo al más nuevo
    expect(await vales()).toBe(2);
  });

  it('⭐ dos personas la abren a la vez y tienen los mismos vales; abrirla otra vez, también', async () => {
    const pedir = () => svc.abrir({ warehouse: RECIBE, origin: EMBARCA });
    const [a, b] = await Promise.all([pedir(), pedir()]);
    const c: CargaAbierta = ciego(await pedir());
    ids = a.session_ids;
    expect(ids).toHaveLength(3); // el 4 ya está recibido en Kepler
    expect(b.session_ids).toEqual(ids);
    expect(c.session_ids).toEqual(ids);
    expect(c).toMatchObject({ products: [], last: null, origin_name: 'Prueba embarca', warehouse_name: 'Prueba recibe' });
    expect(Number((await admin('commercial.receiving_sessions').where({ warehouse_id: wh }).count('* as n').first())?.n)).toBe(3);
  });

  it('un origen sin nada pendiente → 404', async () => {
    expect((await error(svc.abrir({ warehouse: RECIBE, origin: '86' }))).status).toBe(404);
  });

  // ── Contar ─────────────────────────────────────────────────────────────────────────────────────────────────────

  it('⭐ el mismo envío dos veces A LA VEZ suma una sola vez, y después también', async () => {
    const llave = randomUUID();
    const pedir = () => svc.leer({ session_ids: ids, barcode: 'C99A025', client_uuid: llave });
    const r = await Promise.all([pedir(), pedir()]);
    expect(r.map((x) => x.repeated).sort()).toEqual([false, true]);
    expect(ciego(await pedir())).toMatchObject({ sku: '99A025', name: 'PALETA', qty: 1, unit: 'CJA', line_qty: 216, line_unit: 'PZA', repeated: true });
    expect(await recibido('99A025')).toEqual({ 1: 216 });
  });

  it('⭐ dos personas leen a la vez y no se pierde ninguna', async () => {
    const quien = async (u: string) => { userId = u; return leer('99A025'); };
    await Promise.all(Array.from({ length: 12 }, (_, i) => quien(usuarios[i % 2])));
    userId = usuarios[0];
    expect(await recibido('99A025')).toEqual({ 1: 216 + 12 * 9 });
  });

  it('recontar un producto lo deja en cero y conserva las lecturas marcadas', async () => {
    const r = ciego(await svc.recontar({ session_ids: ids, sku: '99A025' }));
    expect(r.products).toEqual([]);
    expect(await recibido('99A025')).toEqual({});
    expect(await filas()).toBe(13);
  });

  it('la galleta suma los 12 paquetes de la caja del embarque; su pieza pide la cantidad a mano', async () => {
    expect(await leer('C99B705')).toMatchObject({ line_qty: 12, line_unit: 'PAQ' });
    expect(await error(leer('099B'))).toMatchObject({ status: 409, body: { error: 'contar_a_mano', sku: '99B705', unidad_del_renglon: 'PAQ' } });
    expect(await error(leer('099B', { line_qty: 1, line_unit: 'CJA' }))).toMatchObject({ status: 409, body: { motivo: 'otra_unidad' } });
    expect(await leer('099B', { line_qty: 3, line_unit: 'paq' })).toMatchObject({ qty: 3, line_qty: 3, line_unit: 'PAQ', by_hand: true });
    expect(await recibido('99B705')).toEqual({ 1: 15 });
  });

  it('al pedir la cantidad a mano dice el nombre del producto, también en otra unidad; y la lectura trae lo escaneado', async () => {
    expect((await error(leer('099B'))).body).toMatchObject({ name: 'GALLETA', unidad_del_renglon: 'PAQ' });
    expect((await error(leer('099B', { line_qty: 1, line_unit: 'CJA' }))).body).toMatchObject({ name: 'GALLETA', motivo: 'otra_unidad' });
    expect((await error(leer('99453'))).body).not.toHaveProperty('name'); // es de dos productos: no se nombra ninguno
    expect((await svc.contado({ session_ids: ids })).last?.barcode).toBe('099B');
  });

  it('código que no existe → 404, de dos productos → 409, y nada se escribe', async () => {
    const antes = await filas();
    expect(await error(leer('7500000000000'))).toMatchObject({ status: 404, body: { error: 'codigo_desconocido' } });
    expect(await error(leer('99453'))).toMatchObject({ status: 409, body: { error: 'codigo_ambiguo' } });
    for (const mal of [{ qty: 1.5 }, { qty: 0 }, { qty: 7501008730331 }, { line_qty: 2 }, { client_uuid: 'x' }]) expect((await error(leer('C99A025', mal))).status).toBe(400);
    expect(await filas()).toBe(antes);
  });

  it('⭐ lo que no venía se cuenta igual que lo demás: no se avisa', async () => {
    expect(await leer('C99E001')).toMatchObject({ sku: '99E001', name: 'VELA', qty: 1, unit: 'CJA', line_qty: 20, line_unit: 'PAQ', repeated: false });
  });

  it('tres cajas iguales son UNA lectura; el último que leí es lo que deshace «Deshacer»', async () => {
    const llave = randomUUID();
    const r = await leer('C99A025', { qty: 3, client_uuid: llave });
    expect(r).toMatchObject({ qty: 3, unit: 'CJA', line_qty: 648 });
    const c = ciego(await svc.contado({ session_ids: ids }));
    expect(c.last).toMatchObject({ client_uuid: llave, qty: 3 });
    expect(c.products[0]).toMatchObject({ sku: '99A025', by_unit: [{ unit: 'CJA', qty: 3 }], line_qty: 648 });
    userId = usuarios[1];
    expect((await svc.contado({ session_ids: ids })).last?.client_uuid ?? null).toBeNull(); // a la otra persona no le ofrece la mía
    userId = usuarios[0];
  });

  it('⛔ nada de lo que se contestó hasta aquí delata lo que venía (DT11)', () => {
    expect(antesDeTerminar.length).toBeGreaterThan(15);
    for (const r of antesDeTerminar) expect(JSON.stringify(r)).not.toMatch(DELATA);
    expect('{"expected":1}').toMatch(DELATA); // la prueba sí sabe encontrarlo
  });

  // ── Terminar ───────────────────────────────────────────────────────────────────────────────────────────────────

  it('⭐ al terminar, las tres cajas se parten: dos al embarque viejo y una al otro', async () => {
    await leer('C99C065');
    visto = await svc.terminar({ session_ids: ids });
    expect(await recibido('99A025')).toEqual({ 1: 432, 2: 216 });
    expect(visto.arrived.map((e) => e.shipment)).toEqual([folio(1), folio(2)]);
    expect(visto.not_arrived.map((e) => e.shipment)).toEqual([folio(3)]);
    expect(visto.matched).toBe(1); // la PALETA
  });

  it('las diferencias dicen qué, cuánto y de qué embarque; del que no llegó no se dice que falte cada producto', () => {
    const d = Object.fromEntries(visto.differences.map((x) => [x.sku, x]));
    expect(Object.keys(d).sort()).toEqual(['99B705', '99C065', '99E001']);
    expect(d['99C065']).toMatchObject({ kind: 'faltante', expected: 80, counted: 40, unit: 'PAQ', pack: { unit: 'CJA', factor: 40 }, shipments: [folio(2)] });
    expect(d['99B705']).toMatchObject({ kind: 'sobrante', expected: 12, counted: 15, pack: null, factor_mismatch: true });
    expect(d['99E001']).toMatchObject({ kind: 'sobrante', expected: 0, counted: 20, unit: 'PAQ', shipments: [] });
  });

  it('⭐ terminar otra vez no mueve nada y da la misma revisión', async () => {
    const antes = await filas();
    expect(await svc.terminar({ session_ids: ids })).toEqual(visto);
    expect(await filas()).toBe(antes);
  });

  it('después de partirla sigue siendo una lectura de tres, y deshacerla la quita de los dos embarques', async () => {
    const c = await svc.contado({ session_ids: ids });
    expect(c.products.find((p) => p.sku === '99A025')).toMatchObject({ by_unit: [{ unit: 'CJA', qty: 3 }], line_qty: 648 });
    const llave = (await admin('commercial.receiving_scans').whereIn('session_id', ids).where({ sku: '99A025', part: 2 }).first('client_uuid')).client_uuid;
    expect(await svc.deshacer({ session_ids: ids, client_uuid: llave })).toMatchObject({ qty: 3, line_qty: 648, repeated: false });
    expect(await recibido('99A025')).toEqual({});
    expect(await svc.deshacer({ session_ids: ids, client_uuid: llave })).toMatchObject({ qty: 3, repeated: true });
    // El equipo que no supo que se deshizo y la reenvía: no vuelve a sumar.
    expect(await svc.leer({ session_ids: ids, barcode: 'C99A025', qty: 3, client_uuid: llave })).toMatchObject({ repeated: true });
    expect(await recibido('99A025')).toEqual({});
  });

  // ── Cerrar ─────────────────────────────────────────────────────────────────────────────────────────────────────

  it('⭐ si alguien contó después de ver las diferencias, no se cierra nada', async () => {
    expect(await error(svc.cerrar({ session_ids: ids, revision: visto.revision }))).toMatchObject({ status: 409, body: { error: 'conteo_cambio' } });
    await leer('C99A025', { qty: 3 });
    visto = await svc.terminar({ session_ids: ids });
    await leer('99A025');
    expect(await error(svc.cerrar({ session_ids: ids, revision: visto.revision }))).toMatchObject({ status: 409, body: { error: 'conteo_cambio' } });
    expect(await admin('commercial.receiving_sessions').whereIn('id', ids).where({ status: 'open' })).toHaveLength(3);
    await svc.recontar({ session_ids: ids, sku: '99A025' });
    await leer('C99A025', { qty: 3 });
    visto = await svc.terminar({ session_ids: ids });
  });

  it('⭐ lo que alguien escriba en la pantalla de hoy también cuenta como un cambio', async () => {
    const chicle = (await admin('commercial.receiving_lines').where({ session_id: ids[2], expected_sku: '99D001' }).first('id')).id;
    await sesiones.setLine(ids[2], chicle, { received_qty: 40 });
    expect((await error(svc.cerrar({ session_ids: ids, revision: visto.revision }))).body).toMatchObject({ error: 'conteo_cambio' });
    expect((await svc.terminar({ session_ids: ids })).arrived).toHaveLength(3);
    await svc.recontar({ session_ids: ids, sku: '99D001' });
    visto = await svc.terminar({ session_ids: ids });
    expect(visto.not_arrived.map((e) => e.session_id)).toEqual([ids[2]]);
  });

  it('lo que suma igual pero se movió de renglón también es un cambio', async () => {
    const q = async (n: number) => {
      const [a, b] = await admin('commercial.receiving_lines').whereIn('session_id', ids).where('received_qty', '>', 20).orderBy('id').limit(2).select('id');
      await admin('commercial.receiving_lines').where({ id: a.id }).increment('received_qty', n);
      await admin('commercial.receiving_lines').where({ id: b.id }).decrement('received_qty', n);
    };
    await q(5);
    expect((await error(svc.cerrar({ session_ids: ids, revision: visto.revision }))).body).toMatchObject({ error: 'conteo_cambio' });
    await q(-5);
  });

  it('⭐ si alguien cuenta justo mientras se cierra, no cierra nada', async () => {
    const llave = randomUUID();
    const espia = vi.spyOn(svc as unknown as { esPiloto: () => Promise<boolean> }, 'esPiloto').mockImplementationOnce(async () => {
      await svc.leer({ session_ids: ids, barcode: '99A025', client_uuid: llave }); // entra entre la revisión y el primer cierre
      return true;
    });
    const r = await svc.cerrar({ session_ids: ids, revision: visto.revision });
    espia.mockRestore();
    expect(r.closed).toEqual([]);
    expect(r.failed.map((f) => f.reason)).toEqual([expect.stringMatching(/Alguien contó/), expect.stringMatching(/Alguien contó/)]);
    await svc.deshacer({ session_ids: ids, client_uuid: llave });
    visto = await svc.terminar({ session_ids: ids });
  });

  it('⛔ un vale con cajas contadas no se cancela: puede traer cajas de otro embarque', async () => {
    expect((await error(sesiones.cancel(ids[0]))).status).toBe(409);
    expect((await admin('commercial.receiving_sessions').where({ id: ids[0] }).first('status')).status).toBe('open');
  });

  it('fuera del piloto sigue pidiendo las fechas: no cierra y dice por qué', async () => {
    const r = await svc.cerrar({ session_ids: ids, revision: visto.revision });
    expect(r.closed).toEqual([]);
    expect(r.failed).toHaveLength(2);
    expect(r.failed[0].reason).toMatch(/fechas de caducidad/i);
    expect(await admin('commercial.receiving_sessions').whereIn('id', ids).where({ status: 'open' })).toHaveLength(3);
  });

  it('⭐ en el piloto: un vale que no puede cerrar no detiene al otro, y repetir termina lo que faltó', async () => {
    await admin('commercial.kepler_push_switch').insert({ tenant_id: T, sucursal: RECIBE, tipo: 'recepcion_traspaso', encendida: false });
    // El segundo tiene un lote esperando autorización (ADR-044): ése no cierra todavía.
    const linea = (await admin('commercial.receiving_lines').where({ session_id: ids[1], expected_sku: '99C065' }).first('id')).id;
    const [cap] = await admin('commercial.receiving_lot_captures')
      .insert({ tenant_id: T, warehouse_id: wh, product_id: productos['99C065'], receiving_line_id: linea, quantity: 1, verdict: 'red', status: 'pending_authorization' }).returning('id');
    const r1 = await svc.cerrar({ session_ids: ids, revision: visto.revision });
    expect(r1.closed.map((e) => e.session_id)).toEqual([ids[0]]);
    expect(r1.failed.map((e) => e.session_id)).toEqual([ids[1]]);
    expect(r1.failed[0].reason).toMatch(/pendientes de autorización/);

    await admin('commercial.receiving_lot_captures').where({ id: cap.id }).del();
    const r2 = await svc.cerrar({ session_ids: ids, revision: visto.revision });
    expect(r2.closed.map((e) => e.session_id)).toEqual([ids[0], ids[1]]);
    expect(r2.failed).toEqual([]);
    expect(r2.not_arrived.map((e) => e.session_id)).toEqual([ids[2]]);
    expect(r2.to_report.map((d) => d.sku).sort()).toEqual(['99B705', '99E001']);
  });

  it('⭐ entró a existencia una sola vez, el faltante quedó reclamado y las fechas, a nombre de quien recibió', async () => {
    const mov: Array<{ product_id: string; q: string }> = await admin('commercial.stock_movements').where({ warehouse_id: wh, movement_type: 'in', reference_type: 'receiving_session' })
      .groupBy('product_id').select('product_id').sum('quantity as q');
    expect(Object.fromEntries(mov.map((m) => [m.product_id, Number(m.q)]))).toEqual({ [productos['99A025']]: 648, [productos['99B705']]: 15, [productos['99C065']]: 40 });
    const rec = await admin('commercial.receiving_claims').whereIn('session_id', ids).where({ kind: 'faltante' });
    expect(rec.map((x: { sku: string; qty_claimed: string }) => [x.sku, Number(x.qty_claimed)])).toEqual([['99C065', 40]]);
    const vales = await admin('commercial.receiving_sessions').whereIn('id', ids).orderBy('source_ref').select('status', 'closed_by', 'expiry_waiver_by', 'expiry_waiver_reason');
    expect(vales.map((v: { status: string }) => v.status)).toEqual(['closed', 'closed', 'open']);
    expect(vales[0]).toMatchObject({ closed_by: usuarios[0], expiry_waiver_by: usuarios[0] });
    expect(vales[0].expiry_waiver_reason).toMatch(/DT26/);
    expect(vales[2].expiry_waiver_reason).toBeNull();
  });

  it('con la carga ya cerrada no se cuenta; abrirla otra vez da sólo el embarque que no llegó', async () => {
    expect(await error(leer('C99A025'))).toMatchObject({ status: 409, body: { error: 'carga_cerrada' } });
    expect((await error(svc.terminar({ session_ids: ids }))).status).toBe(409);
    // El equipo que no supo si su última caja entró: sí se contó, y se le dice, aunque alguien ya haya cerrado.
    const llave = (await admin('commercial.receiving_scans').whereIn('session_id', ids).where({ sku: '99A025' }).whereNull('undone_at').first('client_uuid')).client_uuid;
    expect(await svc.leer({ session_ids: ids, barcode: 'C99A025', qty: 3, client_uuid: llave })).toMatchObject({ qty: 3, line_qty: 648, repeated: true });
    expect((await error(svc.deshacer({ session_ids: ids, client_uuid: llave }))).status).toBe(409); // pero ya no se deshace
    expect((await svc.abrir({ warehouse: RECIBE, origin: EMBARCA })).session_ids).toEqual([ids[2]]);
    expect((await svc.pendientes(RECIBE)).loads).toMatchObject([{ origin: EMBARCA, counting: false }]);
  });

  it('el embarque que ya se cerró no se vuelve a ofrecer, aunque Kepler no lo tenga recibido; el que no llegó, sí', async () => {
    const r = await svc.embarquesPorRecibir(RECIBE, EMBARCA);
    expect(r.shipments).toEqual([{ ref: ref(3), shipment: folio(3), day: iso(dia(1)), counting: false }]);
    expect(await error(svc.abrir({ warehouse: RECIBE, origin: EMBARCA, shipments: [ref(1)] }))).toMatchObject({ status: 409, body: { error: 'embarque_no_pendiente' } });
  });

  it('la pantalla del Andén sabe qué se recibe por carga: en la lista, al buscar el folio y en lo que quedó a medias', async () => {
    const enMenu = async () => (await sesiones.pendingErpBranches()).sucursales.find((b) => b.warehouse_code === RECIBE)?.by_load;
    const enCurso = async () => (await sesiones.inProgress()).find((v) => v.id === ids[2])?.load;
    await embarcar(12, 0, [['99C065', 40, 'PAQ', 'CJA', 40]]);
    const buscado = async () => (await sesiones.searchErpOrders(folio(12)))[0]?.by_load;
    const listado = async () => (await sesiones.pendingErpOrders(RECIBE)).find((v) => v.folio === folio(12))?.by_load;
    expect([await enMenu(), await enCurso(), await buscado(), await listado(), (await svc.pendientes(RECIBE)).by_load])
      .toEqual([true, { warehouse: RECIBE, origin: EMBARCA }, true, true, true]);
    const piloto = await admin('commercial.kepler_push_switch').where({ sucursal: RECIBE }).first();
    await admin('commercial.kepler_push_switch').where({ sucursal: RECIBE }).del();
    // Con el interruptor de otro documento encendido tampoco: la sucursal recibe por carga sólo con el suyo.
    await admin('commercial.kepler_push_switch').insert({ ...piloto, tipo: 'traspaso', encendida: true });
    expect([await enMenu(), await enCurso(), await buscado(), await listado(), (await svc.pendientes(RECIBE)).by_load])
      .toEqual([false, undefined, false, false, false]);
    await admin('commercial.kepler_push_switch').where({ sucursal: RECIBE }).del();
    await admin('commercial.kepler_push_switch').insert(piloto);
    await recibirEnKepler(12, 0);
  });

  // ── Otra carga, en la misma sucursal ───────────────────────────────────────────────────────────────────────────

  it('si sólo se leyó algo que nadie mandó, no llegó ningún embarque y el sobrante sí se dice', async () => {
    await embarcar(5, 1, [['99G001', 20, 'PAQ', 'CJA', 10]]);
    await embarcar(6, 0, [['99G001', 60, 'PAQ', 'CJA', 12]]);
    ids = (await svc.abrir({ warehouse: RECIBE, origin: EMBARCA })).session_ids;
    expect(ids).toHaveLength(3); // los dos nuevos y el que no llegó
    await leer('C99E001');
    const r = await svc.terminar({ session_ids: ids });
    expect(r.arrived).toEqual([]);
    expect(r.differences).toMatchObject([{ sku: '99E001', kind: 'sobrante', counted: 20 }]);
    await svc.recontar({ session_ids: ids, sku: '99E001' });
  });

  it('⭐ la misma caja trae 10 en un embarque y 12 en el otro: cada quien con la suya, escaneada o a mano', async () => {
    await leer('C99G001', { qty: 7 });
    expect((await svc.terminar({ session_ids: ids })).matched).toBe(1);
    expect(await recibido('99G001')).toEqual({ 5: 20, 6: 60 });
    await leer('C99G001'); // una de más: no cabe en ninguno, y en el segundo no se cuela como si trajera 10
    expect((await svc.terminar({ session_ids: ids })).differences).toMatchObject([{ kind: 'sobrante', expected: 80, counted: 90 }]);
    expect(await recibido('99G001')).toEqual({ 5: 30, 6: 60 });

    await svc.recontar({ session_ids: ids, sku: '99g001' });
    await leer('099G', { line_qty: 80, line_unit: 'PAQ' });
    expect(await svc.terminar({ session_ids: ids })).toMatchObject({ matched: 1, differences: [] });
    expect(await recibido('99G001')).toEqual({ 5: 20, 6: 60 });
  });

  it('lo ya contado sigue en la carga aunque alguien lo reciba en Kepler; un vale abandonado no la ensucia', async () => {
    await recibirEnKepler(5, 0);
    await admin('commercial.receiving_sessions').insert({ tenant_id: T, folio: `VE-P190-${N}-viejo`, warehouse_id: wh, source_kind: 'erp_transfer', source_ref: `UD41/${EMBARCA}/2/${folio(7)}`, status: 'open' });
    expect((await svc.abrir({ warehouse: RECIBE, origin: EMBARCA })).session_ids).toEqual(ids);
    expect((await svc.pendientes(RECIBE)).loads).toMatchObject([{ origin: EMBARCA, counting: true }]);
  });

  it('⭐ quien llega a ayudar ve qué embarques ya se están contando, y no los que el primero dejó fuera (DT29)', async () => {
    await embarcar(13, 0, [['99C065', 40, 'PAQ', 'CJA', 40]]);
    const ver = async () => Object.fromEntries((await svc.embarquesPorRecibir(RECIBE, EMBARCA)).shipments.map((s) => [Number(s.shipment) - N * 10, s.counting]));
    // 5 tiene algo contado; 6 se abrió con él y nadie lo ha leído; 3 se abrió hoy también; 13 sigue en camino.
    expect(await ver()).toEqual({ 3: true, 5: true, 6: true, 13: false });
    await admin('commercial.receiving_sessions').where({ source_ref: ref(3) }).update({ created_at: dia(2) });
    expect((await ver())[3]).toBe(false); // lo abrió otra carga, otro día
    await admin('commercial.receiving_sessions').where({ source_ref: ref(3) }).update({ created_at: admin.fn.now() });
    await recibirEnKepler(13, 0);
  });

  // ── Junto a la pantalla del Andén de hoy ───────────────────────────────────────────────────────────────────────

  const enAnden = (i: number) => sesiones.open({ source_kind: 'erp_transfer', erp_sucursal: EMBARCA, erp_serie: 2, erp_folio: folio(i) });
  const valesDe = (i: number): Promise<Array<{ id: string; status: string }>> =>
    admin('commercial.receiving_sessions').where({ source_ref: `UD41/${EMBARCA}/2/${folio(i)}` }).whereNot({ status: 'cancelled' }).select('id', 'status');

  it('⭐ el mismo embarque abierto a la vez en el Andén y en la carga queda con UN vale', async () => {
    await embarcar(8, 0, [['99C065', 120, 'PAQ', 'CJA', 40]]);
    await Promise.all([error(enAnden(8)), svc.abrir({ warehouse: RECIBE, origin: EMBARCA }), error(enAnden(8)), svc.abrir({ warehouse: RECIBE, origin: EMBARCA })]);
    expect(await valesDe(8)).toHaveLength(1);
  });

  it('⭐ lo que ya se había recibido a mano no se borra: se suma, y terminar dos veces da lo mismo', async () => {
    const [{ id }] = await valesDe(8);
    const linea = (await admin('commercial.receiving_lines').where({ session_id: id, expected_sku: '99C065' }).first('id')).id;
    await sesiones.setLine(id, linea, { received_qty: 40 });
    const c = await svc.abrir({ warehouse: RECIBE, origin: EMBARCA });
    ids = c.session_ids;
    expect(c.products.find((p) => p.sku === '99C065')).toMatchObject({ line_qty: 40, line_unit: 'PAQ' });
    await leer('C99C065');
    expect(await recibido('99C065')).toEqual({ 8: 80 });
    const a = await svc.terminar({ session_ids: ids });
    expect(a.differences.find((d) => d.sku === '99C065')).toMatchObject({ kind: 'faltante', expected: 120, counted: 80 });
    expect(await svc.terminar({ session_ids: ids })).toEqual(a);
    await svc.recontar({ session_ids: ids, sku: '99C065' });
    expect(await recibido('99C065')).toEqual({});
    // Y si se escribe a mano con la carga ya abierta, la siguiente lectura tampoco lo borra: ni en la carga ni en el vale.
    await sesiones.setLine(id, linea, { received_qty: 15 });
    await leer('C99C065');
    expect(await recibido('99C065')).toEqual({ 8: 55 });
    await svc.recontar({ session_ids: ids, sku: '99C065' });
    await sesiones.setLine(id, linea, { received_qty: 15 });
    await sesiones.scan(id, { barcode: 'C99C065', client_uuid: randomUUID() });
    expect(await recibido('99C065')).toEqual({ 8: 55 });
    await sesiones.setLine(id, linea, { notes: 'sólo una nota' });
    await svc.recontar({ session_ids: ids, sku: '99C065' });
    await sesiones.setLine(id, linea, { received_qty: 15 });
    await svc.recontar({ session_ids: ids, sku: '99C065' }); // recontar también borra lo escrito
    expect(await recibido('99C065')).toEqual({});
  });

  it('⭐ el Andén no cierra un vale a media lectura: la caja que estaba entrando también llega a existencia', async () => {
    const [{ id }] = await valesDe(8);
    const tk = (svc as unknown as { tk: TenantKnexService }).tk;
    const pausa = (ms: number) => new Promise((r) => setTimeout(r, ms));
    await leer('C99C065');
    // Una lectura que ya escribió y todavía no confirma, mientras el Andén cierra.
    const lenta = tk.run(async (trx) => {
      await (svc as unknown as { leerEnTx: (...a: unknown[]) => Promise<unknown> }).leerEnTx(
        trx, [id], { dims: { warehouse: { mode: 'all', modeWrite: 'all', values: [], valuesWrite: [] } } }, randomUUID(), { codigo: 'C99C065', qty: 1, lineQty: null, lineUnit: '' });
      await pausa(700);
    });
    await pausa(250);
    await sesiones.close(id, { reason: 'prueba de la carrera' });
    await lenta;
    const l = await admin('commercial.receiving_lines').where({ session_id: id, expected_sku: '99C065' }).first('received_qty');
    const e = await admin('commercial.stock_movements').where({ reference_id: id, movement_type: 'in' }).sum('quantity as q').first();
    expect(Number(l.received_qty)).toBe(80);
    expect(Number(e?.q)).toBe(80);
  });

  it('⭐ lo escrito a mano en un embarque se queda en él, aunque otro más viejo traiga el mismo producto', async () => {
    await embarcar(9, 0, [['99C065', 80, 'PAQ', 'CJA', 40]]);
    await embarcar(10, 0, [['99C065', 40, 'PAQ', 'CJA', 40]]);
    ids = (await svc.abrir({ warehouse: RECIBE, origin: EMBARCA })).session_ids;
    const [[{ id: viejo }], [{ id: nuevo }]] = [await valesDe(9), await valesDe(10)];
    const linea = (await admin('commercial.receiving_lines').where({ session_id: nuevo }).first('id')).id;
    // Escrito en el más nuevo (su folio acaba en 0) con la carga ya abierta, y sin leer nada después.
    await sesiones.setLine(nuevo, linea, { received_qty: 20 });
    const llegaron = (await svc.terminar({ session_ids: ids })).arrived.map((e) => e.session_id);
    expect([llegaron.includes(viejo), llegaron.includes(nuevo)]).toEqual([false, true]);
    expect(await recibido('99C065')).toEqual({ 0: 20 });
    // Tres cajas en una lectura y 40 escritos: son 160. Al terminar, una caja busca lugar y no lo hace a costa de lo escrito.
    await svc.recontar({ session_ids: ids, sku: '99C065' });
    await leer('C99C065', { qty: 3 });
    await sesiones.setLine(nuevo, linea, { received_qty: 40 });
    const r = await svc.terminar({ session_ids: ids });
    expect(r.differences.find((d) => d.sku === '99C065')).toMatchObject({ kind: 'sobrante', expected: 120, counted: 160 });
    expect((await recibido('99C065'))[0]).toBeGreaterThanOrEqual(40);
  });

  it('⭐ nada se escribe en un vale mientras se está cerrando: todo espera y luego dice que ya se cerró', async () => {
    const [{ id }] = await valesDe(8);
    const linea = (await admin('commercial.receiving_lines').where({ session_id: id }).first('id')).id;
    const salieron: number[] = [];
    let todas: Array<Promise<void>> = [];
    await admin.transaction(async (t) => {
      await t('commercial.receiving_sessions').where({ id }).forUpdate().first('id');
      todas = [
        () => sesiones.setLine(id, linea, { received_qty: 1 }),
        () => sesiones.scan(id, { barcode: 'C99C065', client_uuid: randomUUID() }),
        () => sesiones.undoScan(id, randomUUID()),
        () => sesiones.close(id, { reason: 'otra vez' }),
        () => sesiones.cancel(id),
      ].map((f) => error(f()).then((e) => { salieron.push(e.status); }));
      await new Promise((r) => setTimeout(r, 500));
      expect(salieron).toEqual([]);
    });
    await Promise.all(todas);
    expect(salieron).toEqual([409, 409, 409, 409, 409]);
  });

  // ── Lo que no se deja ──────────────────────────────────────────────────────────────────────────────────────────

  it('⛔ quien no alcanza esa sucursal no la ve, no la cuenta y no la cierra', async () => {
    alcance = ['07'];
    const c = { session_ids: ids };
    const intentos = [
      svc.pendientes(RECIBE), svc.abrir({ warehouse: RECIBE, origin: EMBARCA }), svc.contado(c), svc.terminar(c),
      svc.leer({ ...c, barcode: 'C99D001', client_uuid: randomUUID() }), svc.deshacer({ ...c, client_uuid: randomUUID() }),
      svc.recontar({ ...c, sku: '99D001' }), svc.cerrar({ ...c, revision: '0.0.0.000' }),
    ];
    expect(await Promise.all(intentos.map((p) => error(p).then((e) => e.status)))).toEqual(Array(8).fill(403));
    alcance = [RECIBE];
  });

  it('⛔ no se mezclan orígenes, ni vales de compras, ni vales que no existen', async () => {
    const vale = async (kind: string, ref: string) => (await admin('commercial.receiving_sessions')
      .insert({ tenant_id: T, folio: `VE-P190-${N}-${kind.slice(4, 6)}${ref.length}`, warehouse_id: wh, source_kind: kind, source_ref: ref, status: 'open' }).returning('id'))[0].id as string;
    const otro = await vale('erp_transfer', `UD41/86/2/${folio(9)}`);
    const compra = await vale('erp_receipt', `84/${folio(8)}`);
    for (const x of [[ids[0], otro], [compra], [], ['no-es-uuid']]) expect((await error(svc.contado({ session_ids: x }))).status).toBe(400);
    expect((await error(svc.contado({ session_ids: [randomUUID()] }))).status).toBe(404);
  });
});
