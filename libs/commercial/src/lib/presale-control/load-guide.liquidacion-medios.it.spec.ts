/**
 * `[MCP.79]` La liquidación con medios cuadra contra los tickets de Kepler, contra Postgres REAL como `app_runtime` (RLS),
 * en una transacción que se revierte. Corren los servicios reales (`LoadGuideService`, `PresaleControlService`) con el
 * cuerpo que manda la pantalla de la cajera.
 *
 * Lo que NO es real:
 *  · el total del ticket en Kepler: `totalesDocumentos` lee el ODS (`analytics.erp_sale_tickets`), que en una base local
 *    viene vacío; aquí se sustituye por un mapa folio → total. La lectura del ODS no es de este cambio.
 *  · el PDF (se guarda el HTML que se pidió).
 *
 * ⛔ Sólo con `TP_IT_DB` local que no sea prod (`system_identifier`). Sin la variable se salta y lo dice.
 *
 *   TP_IT_DB=postgresql://…@127.0.0.1:<puerto>/<base local migrada> npx vitest run --root libs/commercial liquidacion-medios
 */
import { createRequire } from 'node:module';
import { resolve as resolvePath } from 'node:path';
import knexFactory, { type Knex } from 'knex';

import { PresaleControlService } from './presale-control.service';
import { LoadGuideService, type QuienPide } from './load-guide.service';
import { baseRealDisponible } from '@megadulces/contracts/testing/suite-contra-base-real';

const URL = process.env.TP_IT_DB ?? '';
const PROD_SYSTEM_ID = '7688376744939610156';
const M = '00000000-0000-0000-0000-00000000d01c';
const MIG = (f: string) => resolvePath(__dirname, `../../../../../database/migrations-newdb/${f}`);
const MCP79 = '20261223001905_mcp79_liquidacion_con_medios.js';

const suite = baseRealDisponible('la liquidación con medios no corre', '[MCP.79]').medir ? describe : describe.skip;

async function status(p: Promise<unknown>): Promise<number | null> {
  try { await p; return null; } catch (e) { return (e as { getStatus?: () => number }).getStatus?.() ?? -1; }
}
async function mensaje(p: Promise<unknown>): Promise<string> {
  try { await p; return ''; } catch (e) { return (e as Error).message; }
}

const VENDEDORA: QuienPide = { repartidor: false, god: false };
const CAJA: QuienPide = { repartidor: false, god: false };
const ENCARGADA: QuienPide = { repartidor: false, god: false, autorizaPreventa: true };

/** Folio → total del ticket en Kepler (lo que el ODS diría). Inventados. */
/** D no está en TOTAL: su ticket «no trae total en el ODS». */
const FOLIO = { A: '01UD1004-0079001', B: '01UD1004-0079002', C: '01UD1004-0079003', D: '01UD1004-0079004' } as const;
const TOTAL: Record<string, number> = { [FOLIO.A]: 100, [FOLIO.B]: 50, [FOLIO.C]: 300 };

suite('[MCP.79] la cajera liquida con medios y cuadra contra Kepler (Postgres real, transacción revertida)', () => {
  let knex: Knex;
  let trx: Knex.Transaction;
  const u = { v1: '', caja: '', encargada: '' };
  const pedido: Record<'A' | 'B' | 'C' | 'D', string> = { A: '', B: '', C: '', D: '' };
  let guia1 = '';
  let guia2 = '';
  let hoy = '';

  const tk = { run: <T>(a: unknown, b?: unknown) => trx.transaction((sp) => (typeof a === 'function' ? (a as (t: Knex.Transaction) => Promise<T>) : (b as (t: Knex.Transaction) => Promise<T>))(sp)) };
  const scope = { readParam: async () => null, warehouseIds: async () => null, current: async () => ({}), assertCanWrite: async () => undefined };
  const ctx = (userId: string) => ({ requireTenantId: () => M, get: () => ({ tenantId: M, userId }) });
  const papeles: string[] = [];
  const pdf = {
    renderPdf: async (html: string) => { papeles.push(html); return Buffer.from('%PDF-sim'); },
    renderRollo: async (html: string) => { papeles.push(html); return Buffer.from('%PDF-sim'); },
  };
  const guias = (userId: string) => {
    const s = new LoadGuideService(tk as never, ctx(userId) as never, scope as never, new PresaleControlService(tk as never, ctx(userId) as never, scope as never), pdf as never);
    (s as unknown as { totalesDocumentos: (t: unknown, f: string[]) => Promise<Map<string, number | null>> }).totalesDocumentos =
      async (_t, folios) => new Map(folios.filter((f) => f in TOTAL).map((f) => [f, TOTAL[f]]));
    return s;
  };
  const liquidaciones = async () => Number((await trx('commercial.load_guide_liquidations').count({ n: '*' }).first())?.n ?? 0);
  /** Una inserción que debe chocar con un CHECK, dentro de un savepoint para no tumbar la transacción. */
  const chocaCon = async (fila: Record<string, unknown>): Promise<string> => {
    try {
      await trx.transaction(async (sp) => { await sp('commercial.load_guide_liquidations').insert(fila); });
      return '';
    } catch (e) { return (e as { constraint?: string }).constraint ?? (e as Error).message; }
  };

  beforeAll(async () => {
    knex = knexFactory({ client: 'pg', connection: URL, pool: { min: 1, max: 1 } });
    const { rows } = await knex.raw('SELECT system_identifier::text AS id FROM pg_control_system()');
    if (rows[0].id === PROD_SYSTEM_ID) throw new Error('TP_IT_DB es PRODUCCIÓN. Me niego.');
    trx = await knex.transaction();
    await trx.raw(`SELECT set_config('app.tenant_id', ?, true)`, [M]);
    // Idempotente: en el CI ya viene aplicada; en una base local atrasada se aplica DENTRO de la transacción.
    await (createRequire(__filename)(MIG(MCP79)) as { up: (k: Knex) => Promise<void> }).up(trx);
    hoy = (await trx.raw(`SELECT to_char((now() AT TIME ZONE 'America/Mexico_City')::date, 'YYYY-MM-DD') AS d`)).rows[0].d;
    const us = (await trx.raw(`SELECT id FROM identity.users WHERE tenant_id = ? AND deleted_at IS NULL ORDER BY created_at LIMIT 3`, [M])).rows as Array<{ id: string }>;
    if (us.length < 2) throw new Error('NO MEDIDO: la base necesita al menos dos usuarios del tenant.');
    [u.v1, u.caja, u.encargada] = [us[0].id, us[1].id, (us[2] ?? us[1]).id];
    const [r1] = await trx('trade.catalogs').insert({ tenant_id: M, catalog_id: 'rutas', value: '9V979 MCP79', erp_vendor_code: '9V979', erp_source_branch: '01' }).returning('id');
    await trx('identity.users').where({ id: u.v1 }).update({ route_id: r1.id });
    const w = (await trx('commercial.warehouses').where({ tenant_id: M, kepler_code: '01' }).first('id'))
      ?? (await trx('commercial.warehouses').insert({ tenant_id: M, code: 'MCP79', name: 'MCP79 01', kepler_code: '01' }).returning('id'))[0];
    const marca = (await trx.raw('SELECT id FROM catalog.brands LIMIT 1')).rows[0]?.id;
    const [prod] = await trx('catalog.products').insert({ tenant_id: M, brand_id: marca, nombre: 'MCP79 PALETA', sku: 'MCP79P1' }).returning('id');
    const crear = async (k: keyof typeof pedido, cliente: string, codigo: string, total: number) => {
      const [c] = await trx('commercial.customers').insert({ tenant_id: M, code: `K01-${cliente}`, name: `MCP79 ${cliente}`, erp_customer_code: cliente, erp_source_branch: '01' }).returning('id');
      const [o] = await trx('commercial.orders').insert({
        tenant_id: M, code: codigo, customer_id: c.id, user_id: u.v1, warehouse_id: w.id, status: 'confirmed', delivery_type: 'route', total, requested_delivery_date: hoy,
      }).returning('id');
      await trx('commercial.order_lines').insert({ tenant_id: M, order_id: o.id, product_id: prod.id, line_number: 1, quantity: 1, unit_price: total, line_subtotal: total, line_tax: 0, line_total: total, qty_unit: 'PZA', qty_factor: 1 });
      pedido[k] = o.id as string;
      // «Cobrado» = su ticket ligado, como lo deja «Cobrar en Kepler».
      await trx('commercial.order_kepler_documents').insert({ tenant_id: M, order_id: o.id, sucursal: '01', folio_digital: FOLIO[k], link_source: 'suite', linked_by: u.caja });
    };
    await crear('A', '97901', 'PD-2026-97901', 100);
    await crear('B', '97902', 'PD-2026-97902', 50);
    await crear('C', '97903', 'PD-2026-97903', 300);
    await crear('D', '97904', 'PD-2026-97904', 80);
    await trx.raw('SET LOCAL ROLE app_runtime');

    // Guía 1: A se cobró $100 en efectivo; B se pagó con tarjeta (la app de hoy no tiene dónde decirlo: «con diferencia»).
    guia1 = (await guias(u.v1).cargar([pedido.A, pedido.B], {}, VENDEDORA)).mine[0].id;
    await guias(u.caja).imprimir(guia1, {}, CAJA);
    await guias(u.v1).entregar({ order_id: pedido.A, folio_digital: FOLIO.A, outcome: 'completo', cash_amount: 100, transfer_amount: 0 }, {}, VENDEDORA);
    await guias(u.v1).entregar({ order_id: pedido.B, folio_digital: FOLIO.B, outcome: 'con_diferencia', cash_amount: 0, transfer_amount: 0, note: 'Pagó con tarjeta' }, {}, VENDEDORA);
  }, 240_000);

  afterAll(async () => {
    if (trx && !trx.isCompleted()) await trx.rollback();
    await knex?.destroy();
  });

  it('la vista previa trae la regla como dato (tolerancia, tope y medios) y si quien pide autoriza', async () => {
    const p = await guias(u.caja).previewLiquidacion({ guide_ids: [guia1] }, {}, CAJA);
    expect(p).toMatchObject({ blocked_reason: null, documents_total: 150, declared_cash: 100, declared_transfer: 0, can_authorize: false });
    expect(p.rules).toEqual({ tolerance: 1, authorization_cap: 100, media: ['tarjeta', 'transferencia', 'creditos', 'cheques', 'retiros'] });
    expect((await guias(u.encargada).previewLiquidacion({ guide_ids: [guia1] }, {}, ENCARGADA)).can_authorize).toBe(true);
  });

  const base = () => ({
    guide_ids: [guia1], cash_breakdown: { '100': 1 }, expected_declared_cash: 100, expected_declared_transfer: 0,
    expected_documents_total: 150, expected_documents_without_total: 0,
  });

  it('NEGATIVO: un medio que no existe, un monto negativo o de otro tipo, o una incidencia sin medios no se liquidan; nada se escribe', async () => {
    const antes = await liquidaciones();
    expect(await status(guias(u.caja).liquidar({ ...base(), counted_media: { bitcoin: 50 } }, {}, CAJA))).toBe(400);
    expect(await status(guias(u.caja).liquidar({ ...base(), counted_media: { tarjeta: -50 } }, {}, CAJA))).toBe(400);
    for (const raro of [[50], true, '0x32', '5e1', ' ']) {
      expect(await status(guias(u.caja).liquidar({ ...base(), counted_media: { tarjeta: raro as never } }, {}, CAJA))).toBe(400);
    }
    expect(await status(guias(u.caja).liquidar({ ...base(), incident_type: 'robo', notes: 'no sé qué pasó' }, {}, CAJA))).toBe(400);
    expect(await status(guias(u.caja).liquidar({ ...base(), counted_media: { tarjeta: 50 }, incident_type: 'inventada', notes: 'xxxxx' }, {}, CAJA))).toBe(400);
    expect(await liquidaciones()).toBe(antes);
  });

  it('NEGATIVO: si los tickets de Kepler cambiaron desde la vista previa (o no se dice qué se vio), 409 y nada se escribe', async () => {
    const antes = await liquidaciones();
    expect(await status(guias(u.caja).liquidar({ ...base(), expected_documents_total: 140, counted_media: { tarjeta: 50 } }, {}, CAJA))).toBe(409);
    expect(await status(guias(u.caja).liquidar({ ...base(), expected_documents_without_total: undefined, counted_media: { tarjeta: 50 } }, {}, CAJA))).toBe(409);
    expect(await liquidaciones()).toBe(antes);
  });

  it('NEGATIVO: faltan $10 contra Kepler y no hay incidencia ni nota → frena y dice qué falta', async () => {
    const m = await mensaje(guias(u.caja).liquidar({ ...base(), counted_media: { tarjeta: 40 } }, {}, CAJA));
    expect(m).toMatch(/faltan \$10\.00 contra los tickets de Kepler/);
    expect(m).toMatch(/Escoge la incidencia/);
    expect(m).toMatch(/Escribe por qué no cuadra/);
  });

  it('NEGATIVO: cuadra contra Kepler pero trae incidencia → no se guarda una incidencia que no pasó', async () => {
    expect(await mensaje(guias(u.caja).liquidar({ ...base(), counted_media: { tarjeta: 50 }, incident_type: 'otro', notes: 'por si acaso' }, {}, CAJA)))
      .toMatch(/quita la incidencia/);
  });

  it('efectivo $100 + tarjeta $49.60 = tickets $150 − $0.40 → cuadra dentro de la tolerancia, SIN nota, aunque lo declarado no traía la tarjeta', async () => {
    const { liquidacion } = await guias(u.caja).liquidar({ ...base(), counted_media: { tarjeta: '49.60', cheques: 0 } as never }, {}, CAJA);
    expect(liquidacion).toMatchObject({
      counted_cash: 100, counted_media: { tarjeta: 49.6 }, kepler_difference: -0.4, kepler_balanced: true, kepler_measured: true, incident_type: null, notes: null,
    });
    const fila = await trx('commercial.load_guide_liquidations').where({ id: liquidacion.id }).first('rules', 'authorized_by');
    expect(fila).toEqual({
      rules: { tolerance: 1, authorization_cap: 100, media: ['tarjeta', 'transferencia', 'creditos', 'cheques', 'retiros'], measured: true, balanced: true },
      authorized_by: null,
    });
    expect((await trx('commercial.load_guides').where({ id: guia1 }).first('status')).status).toBe('liquidada');
    expect(papeles.at(-1)).toMatch(/Tarjeta/);
    expect(papeles.at(-1)).toMatch(/Contra Kepler: Cuadra \(dif\. \$0\.40, dentro de tolerancia\)/);
    // El doble clic no liquida dos veces.
    expect(await status(guias(u.caja).liquidar({ ...base(), counted_media: { tarjeta: 50 } }, {}, CAJA))).toBe(409);
  });

  it('faltan $150 (arriba del tope): la cajera no la cierra ni sin medios; la encargada sí, con incidencia y nota, y queda quién autorizó', async () => {
    guia2 = (await guias(u.v1).cargar([pedido.C], {}, VENDEDORA)).mine.find((g) => g.status === 'abierta')!.id;
    await guias(u.caja).imprimir(guia2, {}, CAJA);
    await guias(u.v1).entregar({ order_id: pedido.C, folio_digital: FOLIO.C, outcome: 'completo', cash_amount: 300, transfer_amount: 0 }, {}, VENDEDORA);
    const anterior = { guide_ids: [guia2], cash_breakdown: { '100': 1, '50': 1 }, expected_declared_cash: 300, expected_declared_transfer: 0, notes: 'Le robaron en la ruta, levantó acta' };
    // Sin medios (pantalla vieja o llamada directa) el tope también vale: no se escoge «sin tope» por no mandarlos.
    expect(await status(guias(u.caja).liquidar(anterior, {}, CAJA))).toBe(403);
    const cuerpo = { ...anterior, counted_media: {}, incident_type: 'robo', expected_documents_total: 300, expected_documents_without_total: 0 };
    expect(await mensaje(guias(u.caja).liquidar(cuerpo, {}, CAJA))).toMatch(/la autoriza la encargada/);
    const { liquidacion } = await guias(u.encargada).liquidar(cuerpo, {}, ENCARGADA);
    expect(liquidacion).toMatchObject({ kepler_difference: -150, kepler_balanced: false, incident_type: 'robo' });
    expect((await trx('commercial.load_guide_liquidations').where({ id: liquidacion.id }).first('authorized_by')).authorized_by).toBe(u.encargada);
    expect(papeles.at(-1)).toMatch(/Faltan \$150\.00 · Robo/);
  });

  it('un ticket entregado sin total en Kepler: no se puede afirmar que cuadra; pide incidencia y el papel dice NO MEDIDO', async () => {
    const g3 = (await guias(u.v1).cargar([pedido.D], {}, VENDEDORA)).mine.find((g) => g.status === 'abierta')!.id;
    await guias(u.caja).imprimir(g3, {}, CAJA);
    await guias(u.v1).entregar({ order_id: pedido.D, folio_digital: FOLIO.D, outcome: 'completo', cash_amount: 80, transfer_amount: 0 }, {}, VENDEDORA);
    const p = await guias(u.caja).previewLiquidacion({ guide_ids: [g3] }, {}, CAJA);
    expect(p).toMatchObject({ documents_total: 0, documents_without_total: 1 });
    const cuerpo = {
      guide_ids: [g3], cash_breakdown: { '50': 1, '20': 1, '10': 1 }, expected_declared_cash: 80, expected_declared_transfer: 0,
      expected_documents_total: 0, expected_documents_without_total: 1, counted_media: {},
    };
    expect(await mensaje(guias(u.caja).liquidar(cuerpo, {}, CAJA))).toMatch(/tickets entregados sin total en Kepler/);
    const { liquidacion } = await guias(u.encargada).liquidar({ ...cuerpo, incident_type: 'otro', notes: 'El ticket aún no baja de Kepler' }, {}, ENCARGADA);
    expect(liquidacion).toMatchObject({ kepler_measured: false, kepler_balanced: false, incident_type: 'otro' });
    expect(papeles.at(-1)).toMatch(/Contra Kepler: NO MEDIDO \(1 ticket\(s\) sin total\) · Otro/);
  });

  it('la base frena lo que el servicio no debería dejar pasar (CHECKs de la migración)', async () => {
    const fila = {
      tenant_id: M, folio: 'LQP-2099-99999', rider_user_id: u.v1, branch: '01', business_date: hoy, documents_total: 100,
      declared_cash: 100, declared_transfer: 0, counted_cash: 100, cash_breakdown: '{}', cash_difference: 0, unexplained_difference: 0,
      snapshot: '{}', liquidated_by: u.caja,
    };
    const reglas = (x: Record<string, unknown> = {}) => JSON.stringify({ tolerance: 1, authorization_cap: 100, measured: true, balanced: false, ...x });
    // Mitad y mitad: medios sin diferencia ni reglas.
    expect(await chocaCon({ ...fila, counted_media: '{}' })).toBe('load_guide_liquidations_modo_ck');
    // Reglas sin decir si se midió.
    expect(await chocaCon({ ...fila, counted_media: '{}', kepler_difference: 0, rules: JSON.stringify({ tolerance: 1, authorization_cap: 100 }) })).toBe('load_guide_liquidations_modo_ck');
    // Una incidencia en una liquidación del modo anterior.
    expect(await chocaCon({ ...fila, incident_type: 'robo', notes: 'acta levantada' })).toBe('load_guide_liquidations_modo_ck');
    // Fuera de tolerancia sin incidencia.
    expect(await chocaCon({ ...fila, counted_media: '{}', kepler_difference: -10, rules: reglas() })).toBe('load_guide_liquidations_nota_ck');
    // Diferencia 0 pero NO medido, sin incidencia.
    expect(await chocaCon({ ...fila, counted_media: '{}', kepler_difference: 0, rules: reglas({ measured: false }) })).toBe('load_guide_liquidations_nota_ck');
    // Incidencia sin nota.
    expect(await chocaCon({ ...fila, counted_media: '{}', kepler_difference: -10, rules: reglas(), incident_type: 'robo' })).toBe('load_guide_liquidations_incidencia_ck');
    // Arriba del tope sin quién autorizó.
    expect(await chocaCon({ ...fila, counted_media: '{}', kepler_difference: -500, rules: reglas(), incident_type: 'robo', notes: 'acta levantada' }))
      .toBe('load_guide_liquidations_autoriza_ck');
    // El modo anterior sigue igual: con diferencia de efectivo exige nota.
    expect(await chocaCon({ ...fila, counted_cash: 90, cash_difference: -10 })).toBe('load_guide_liquidations_nota_ck');
    // Y una fila válida del modo nuevo sí entra (el CHECK no es más estricto que la regla).
    expect(await chocaCon({ ...fila, counted_media: '{}', kepler_difference: 0, rules: reglas({ balanced: true }) })).toBe('');
  });
});
