import knexFactory, { Knex } from 'knex';
import { TenantContextService, TenantKnexService, ScopeService } from '@megadulces/platform-core';
import { ReceivingSessionService } from './receiving-session.service';
import { transferRef } from './receiving-transfer';
import type { CommercialInventoryService } from '../commercial-inventory/commercial-inventory.service';
import type { ReceivingClaimsService } from './receiving-claims.service';
import { baseRealDisponible } from '@megadulces/contracts/testing/suite-contra-base-real';

/**
 * `[PQ.193]` R2 — `POST commercial/receiving/sessions/:id/scan` y `…/scans/:scanId/undo` contra Postgres REAL, conectado
 * como `app_runtime` y con lo que mandará la pantalla (`barcode`, `qty`, `client_uuid`, `line_qty`). Ley 6: un endpoint
 * que escribe no está probado hasta que corrió contra base real. Lo que un doble no ve: la RLS forzada, los CHECK de
 * `receiving_scans` (q × f, a mano con factor 1), el índice único de la llave, que la vista del embarque traiga la
 * presentación y que la ficha se lea de `kepler_ods.kdii` con `kdiiPorCodigo`.
 *
 *     RECEPCION_SCAN_TEST_DB_URL=postgresql://app_runtime:app_runtime@127.0.0.1:5432/<base> \
 *     RECEPCION_SCAN_TEST_ADMIN_URL=postgresql://postgres:postgres@127.0.0.1:5432/<base> \
 *       npx vitest run --config libs/commercial/vitest.config.ts \
 *       libs/commercial/src/lib/commercial-receiving/receiving-transfer-scan.servicio-real.spec.ts
 *
 * Requiere las migraciones 20260817120000, 20260917180000 y 20261213120456 aplicadas. La URL admin sólo siembra y
 * limpia (sucursal `84`, que no existe en ninguna base real ni la usa otra prueba). Sólo se sustituye `detailTx`, que
 * arma la respuesta y no escribe. ⚠️ Sin las dos variables se SALTA y lo dice. Nunca contra prod.
 */
const URL = process.env.RECEPCION_SCAN_TEST_DB_URL;
const ADMIN = process.env.RECEPCION_SCAN_TEST_ADMIN_URL;
const T = '00000000-0000-0000-0000-00000000d01c';
const SUC = '84';
const FOLIO = String(Date.now() % 10_000_000).padStart(7, '0');
const REF = transferRef({ origen: SUC, serie: 2, folio: FOLIO });

const BASE_REAL = baseRealDisponible('las lecturas del vale de traspaso no se ejercen contra base real', '[PQ.193]', { variable: 'RECEPCION_SCAN_TEST_DB_URL' });
const BASE_REAL_ADMIN = baseRealDisponible('las lecturas del vale de traspaso no se ejercen: falta el rol administrador de la base de prueba', '[PQ.193]', { variable: 'RECEPCION_SCAN_TEST_ADMIN_URL' });
describe.skipIf(!BASE_REAL.medir || !BASE_REAL_ADMIN.medir)('[PQ.193] lecturas del vale de traspaso (Postgres real)', () => {
  let knex: Knex;
  let admin: Knex;
  let svc: ReceivingSessionService;
  let ses: string;
  let compra: string;
  const linea: Record<string, string> = {};

  const recibido = async (sku: string): Promise<number> =>
    Number((await admin('commercial.receiving_lines').where({ session_id: ses, expected_sku: sku }).sum('received_qty as s').first())?.s ?? 0);
  const lecturas = async (): Promise<number> => Number((await admin('commercial.receiving_scans').where({ session_id: ses }).count('* as n').first())?.n ?? 0);
  const error = async (p: Promise<unknown>): Promise<{ status?: number; body?: Record<string, unknown> }> => {
    try { await p; return {}; } catch (e) {
      const x = e as { getStatus?: () => number; getResponse?: () => unknown };
      return { status: x.getStatus?.(), body: x.getResponse?.() as Record<string, unknown> };
    }
  };

  beforeAll(async () => {
    knex = knexFactory({ client: 'pg', connection: URL as string, pool: { min: 0, max: 4 } });
    admin = knexFactory({ client: 'pg', connection: ADMIN as string, pool: { min: 0, max: 2 } });
    const ctx = { requireTenantId: () => T, get: () => ({ tenantId: T, userId: null, username: 'prueba_lecturas' }) } as unknown as TenantContextService;
    svc = new ReceivingSessionService(
      new TenantKnexService(knex, ctx), ctx,
      {} as CommercialInventoryService, {} as ReceivingClaimsService, {} as ScopeService,
    );
    // Sólo la respuesta: el detalle del vale lee tablas que esta prueba no siembra y no escribe nada.
    vi.spyOn(ReceivingSessionService.prototype as unknown as { detailTx: () => Promise<unknown> }, 'detailTx').mockResolvedValue({ id: 'detalle' });

    const ocupado = await admin('kepler_ods.kdii').where({ sucursal: SUC }).first();
    if (ocupado) throw new Error(`La base ya tiene datos de la sucursal ${SUC}: esta prueba necesita ese código libre.`);
    // Fichas REALES de la 08 (las de escaneo-con-factor.spec.ts), sembradas como si fueran de la 84.
    await admin('kepler_ods.kdii').insert([
      { sucursal: SUC, c1: '20025', c2: 'CANELS ICEE MINI MORA 450 GR / 9', c11: 'PZA', c80: 'PAQ', c81: 9, c83: 'CJA', c84: 216, c7: '020025', c93: '018804701351', c82: '20025', c95: '018804057182', c85: 'C20025' },
      { sucursal: SUC, c1: '44705', c2: 'GALL HOJALDRADAS CAJETA-CHOC 315G', c11: 'PZA', c80: 'PAQ', c81: 7, c83: 'CJA', c84: 84, c7: '044705', c93: '7501008730331', c82: '44705', c95: '7501008730751', c85: 'C44705' },
      { sucursal: SUC, c1: '71065', c2: 'ARBOLITO NAVIDEÑO 110G', c11: 'PAQ', c80: 'PAQ', c81: 1, c83: 'CJA', c84: 40, c7: '71065', c93: '603554079555', c82: '71065', c85: 'C71065' },
      { sucursal: SUC, c1: '70216', c2: 'VELA A', c11: 'PAQ', c80: 'CJA', c81: 20, c7: '45300', c82: 'C70216' },
      { sucursal: SUC, c1: '84234', c2: 'VELA B', c11: 'PAQ', c80: 'CJA', c81: 20, c7: '45300', c82: 'C84234' },
    ]);
    // El embarque: CANELS en PZA embarcado en CJA de 216 (2 cajas), GALLETAS en PAQ embarcado en CJA de 12 (1 caja).
    const r = (c7: string, c8: string, c9: number, c11: string, c55: string, c58: number) =>
      ({ sucursal: SUC, c1: SUC, c2: 'U', c3: 'D', c4: '41', c5: '2', c6: FOLIO, c7, c8, c9, c10: c8, c11, c12: '1', c13: '1', c55, c58: String(c58) });
    await admin('kepler_ods.kdm2').insert([r('1', '20025', 432, 'PZA', 'CJA', 216), r('2', '44705', 12, 'PAQ', 'CJA', 12)]);
    await admin.raw(`SELECT set_config('app.tenant_id', ?, false)`, [T]);
    const wh = (await admin('commercial.warehouses').where({ tenant_id: T }).first('id')).id;
    ses = (await admin('commercial.receiving_sessions').insert({ tenant_id: T, folio: `VE-PQ193-${FOLIO}`, warehouse_id: wh, source_kind: 'erp_transfer', source_ref: REF, status: 'open' }).returning('id'))[0].id;
    for (const [sku, q] of [['20025', 432], ['44705', 12]] as const)
      linea[sku] = (await admin('commercial.receiving_lines').insert({ tenant_id: T, session_id: ses, expected_sku: sku, expected_qty: q }).returning('id'))[0].id;
    // Un vale de COMPRAS con el mismo producto: DT20, no cambia.
    compra = (await admin('commercial.receiving_sessions').insert({ tenant_id: T, folio: `VE-PQ193C-${FOLIO}`, warehouse_id: wh, source_kind: 'erp_receipt', source_ref: `${SUC}/${FOLIO}`, status: 'open' }).returning('id'))[0].id;
    await admin('commercial.receiving_lines').insert({ tenant_id: T, session_id: compra, expected_sku: '20025', expected_qty: 432 });
  });

  afterAll(async () => {
    if (admin) {
      await admin.raw(`SELECT set_config('app.tenant_id', ?, false)`, [T]);
      for (const s of [ses, compra].filter(Boolean)) {
        await admin('commercial.receiving_scans').where({ session_id: s }).del();
        await admin('commercial.receiving_lines').where({ session_id: s }).del();
        await admin('commercial.receiving_sessions').where({ id: s }).del();
      }
      await admin('kepler_ods.kdm2').where({ sucursal: SUC }).del();
      await admin('kepler_ods.kdii').where({ sucursal: SUC }).del();
      await admin.destroy();
    }
    await knex?.destroy();
  });

  it('⭐ una caja suma 216 PZA y deja su lectura con el factor del embarque', async () => {
    const res = (await svc.scan(ses, { barcode: 'C20025' })) as { scan: { origen: string; qty_line: number; factor: number; id: string } };
    expect(res.scan).toMatchObject({ origen: 'embarque', factor: 216, qty_line: 216 });
    expect(await recibido('20025')).toBe(216);
  });

  it('dos paquetes de 9 suman 18 PZA con el factor de la ficha', async () => {
    const res = (await svc.scan(ses, { barcode: '20025', qty: 2 })) as { scan: { origen: string; qty_line: number } };
    expect(res.scan).toMatchObject({ origen: 'ficha', qty_line: 18 });
    expect(await recibido('20025')).toBe(234);
  });

  it('⭐ la misma lectura reintentada con su llave no suma otra vez (ley 6)', async () => {
    const llave = '7d0c4f7e-93b1-4d1e-9a51-0c1d2e3f4a5b';
    const a = (await svc.scan(ses, { barcode: '020025', client_uuid: llave })) as { scan: { id: string; repetida: boolean } };
    const b = (await svc.scan(ses, { barcode: '020025', client_uuid: llave })) as { scan: { id: string; repetida: boolean } };
    expect(a.scan.repetida).toBe(false);
    expect(b.scan).toMatchObject({ id: a.scan.id, repetida: true });
    expect(await recibido('20025')).toBe(235);
  });

  it('⭐ la pieza de una ficha en otra base no suma: pide la cantidad a mano y no escribe nada (DT19)', async () => {
    const antes = await lecturas();
    const e = await error(svc.scan(ses, { barcode: '044705' }));
    expect(e.status).toBe(409);
    expect(e.body).toMatchObject({ error: 'contar_a_mano', motivo: 'otra_base', sku: '44705', unidad_del_renglon: 'PAQ' });
    expect(await lecturas()).toBe(antes);
    expect(await recibido('44705')).toBe(0);
  });

  it('a mano: 7 PAQ en la unidad del renglón, factor 1', async () => {
    const res = (await svc.scan(ses, { barcode: '044705', line_qty: 7 })) as { scan: { origen: string; factor: number; qty_line: number; line_unit: string } };
    expect(res.scan).toMatchObject({ origen: 'a_mano', factor: 1, qty_line: 7, line_unit: 'PAQ' });
    expect(await recibido('44705')).toBe(7);
  });

  it('⭐ otra base: la caja suma los 12 PAQ del embarque y queda marcada', async () => {
    const res = (await svc.scan(ses, { barcode: 'C44705' })) as { scan: { qty_line: number; discrepa: boolean } };
    expect(res.scan).toMatchObject({ qty_line: 12, discrepa: true });
    expect(await recibido('44705')).toBe(19);
  });

  it('⭐ deshacer la caja recalcula el renglón con las lecturas vivas; deshacerla otra vez no se puede', async () => {
    const caja = await admin('commercial.receiving_scans').where({ session_id: ses, code: 'C20025' }).first('id');
    const res = (await svc.undoScan(ses, caja.id)) as { scan: { undone_at: string | null } };
    expect(res.scan.undone_at).not.toBeNull();
    expect(await recibido('20025')).toBe(19);
    expect((await error(svc.undoScan(ses, caja.id))).status).toBe(409);
    expect(await admin('commercial.receiving_scans').where({ id: caja.id }).first('id')).toBeTruthy(); // no se borró
  });

  it('un ajuste a mano del total de un renglón que se cuenta por lecturas se frena (ley 13)', async () => {
    const e = await error(svc.setLine(ses, linea['20025'], { received_qty: 500 }));
    expect(e.status).toBe(409);
    expect(await recibido('20025')).toBe(19);
  });

  it('un producto que el embarque no trae es sobrante, en la base de la ficha', async () => {
    const res = (await svc.scan(ses, { barcode: 'C71065' })) as { scan: { origen: string; qty_line: number; line_unit: string } };
    expect(res.scan).toMatchObject({ origen: 'sobrante', qty_line: 40, line_unit: 'PAQ' });
    const l = await admin('commercial.receiving_lines').where({ session_id: ses, expected_sku: '71065' }).first('expected_qty', 'received_qty', 'discrepancy_kind');
    expect(l).toMatchObject({ discrepancy_kind: 'sobrante' });
    expect(Number(l.received_qty)).toBe(40);
  });

  it('código que no está en la ficha del origen → 404; código de dos productos → 409; nada se escribe', async () => {
    const antes = await lecturas();
    expect((await error(svc.scan(ses, { barcode: '7500000000000' }))).body).toMatchObject({ error: 'codigo_desconocido' });
    const amb = await error(svc.scan(ses, { barcode: '45300' }));
    expect(amb).toMatchObject({ status: 409, body: { error: 'codigo_ambiguo', candidatos: ['70216', '84234'] } });
    expect(await lecturas()).toBe(antes);
  });

  it('prueba negativa (DT20): el vale de compras sigue sumando como hoy, sin lecturas', async () => {
    const p = await admin('catalog.products').where({ tenant_id: T, sku: '20025' }).first('id');
    if (!p) await admin('catalog.products').insert({ tenant_id: T, sku: '20025', nombre: 'CANELS' });
    await svc.scan(compra, { barcode: '20025' });
    const l = await admin('commercial.receiving_lines').where({ session_id: compra }).first('received_qty');
    expect(Number(l.received_qty)).toBe(1);
    expect(Number((await admin('commercial.receiving_scans').where({ session_id: compra }).count('* as n').first())?.n)).toBe(0);
  });
});
