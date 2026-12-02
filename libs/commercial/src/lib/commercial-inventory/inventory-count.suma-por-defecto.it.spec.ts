/**
 * ⭐⭐ `[ICR.Z1.14]` **La misma persona, el mismo producto, el mismo rack: SUMA** — contra Postgres
 * real, en una transacción que se revierte (mismo arnés que `inventory-count.escrituras.it.spec.ts`).
 *
 * Edgar, 2026-12-01: *«en vez de reemplazar es mejor sumarlos»*. Medido en prod (folios 00016 y
 * 00017): 48 recapturas del mismo producto/rack/persona, **21 con la MISMA cantidad** (doble toque).
 * Por eso la suma va con dos candados en la pantalla (doble toque, «Deshacer») y aquí se fija:
 *
 *  1. `add` suma en la misma identidad; `replace` («Corregir») deja la identidad en su número; sin
 *     `capture_kind` (pantalla vieja) reemplaza como siempre — CONTROL de que nada se reinterpreta.
 *  2. La suma no depende del orden de llegada (la cola sin red).
 *  3. Deshacer: sólo lo propio, append-only, idempotente, y sin nada vivo el renglón vuelve a NULL
 *     («no contado»), nunca a 0.
 *  4. La segregación por vuelta y el desempate (`recount`/count_3) siguen intactos con `add`.
 *  5. Una captura sin equivalencia que queda sumada DEBAJO de otra la nombra el renglón.
 *
 * ⛔ Sólo corre con `TP_IT_DB` apuntando a una base LOCAL que no sea prod. Sin la variable se salta
 * y lo DICE. La migración de `[ICR.Z1.14]` se aplica DENTRO de la transacción si la base no la trae.
 */
import { createRequire } from 'node:module';
import { resolve as resolvePath } from 'node:path';
import knexFactory, { type Knex } from 'knex';
import { InventoryCountService, type SubmitCountDto } from './inventory-count.service';
import { asegurarVistasDelCorte } from './libro-del-corte.arnes-it';

const URL = process.env.TP_IT_DB ?? '';
const PROD_SYSTEM_ID = '7688376744939610156';
const M = '00000000-0000-0000-0000-00000000d01c';
const MIG = (f: string) => `../../../../../database/migrations-newdb/${f}`;

async function migUp(rel: string, k: Knex): Promise<void> {
  const m = createRequire(__filename)(resolvePath(__dirname, rel)) as { up: (k: Knex) => Promise<void> };
  await m.up(k);
}

const local = /@(localhost|127\.0\.0\.1):\d+\//.test(URL);
const suite = URL && local ? describe : describe.skip;
if (!URL) console.log('[ICR.Z1.14] NO MEDIDO: sin TP_IT_DB la suma por defecto no se ejerce contra base real.');

interface Rechazo { status: number; message: string; code: string | null }
/** Lo que este archivo lee de una respuesta de captura (el contrato completo está en el servicio). */
interface Resp {
  slot: string;
  capture_mode?: string;
  capture_kind?: string;
  capture_uuid?: string;
  previous_own_qty?: number | null;
  own_total?: number | null;
  own_parts?: number[];
  duplicate?: boolean;
  undone?: boolean;
  already_undone?: boolean;
}

suite('[ICR.Z1.14] la captura SUMA por defecto, con «Corregir» y «Deshacer» (Postgres real, transacción revertida)', () => {
  let knex: Knex;
  let trx: Knex.Transaction;
  let marca = '';
  const U: Record<'ana' | 'beto' | 'cata' | 'sup', string> = { ana: '', beto: '', cata: '', sup: '' };
  let n = 0;
  const sufijo = () => `${(++n).toString(36)}${Math.random().toString(36).slice(2, 6)}`.toUpperCase();

  const svc = (uid: string | null) => {
    const tk = { run: <T>(fn: (t: Knex.Transaction) => Promise<T>) => trx.transaction((sp) => fn(sp)) };
    const ctx = { requireTenantId: () => M, get: () => ({ tenantId: M, userId: uid, username: 'icr-z114' }) };
    const monitor = { emitFolioEvent: () => undefined };
    return new InventoryCountService(tk as never, ctx as never, monitor as never);
  };
  const existe = async (obj: string) => !!(await trx.raw(`SELECT to_regclass(?) AS r`, [obj])).rows[0].r;
  const tieneColumna = async (t: string, c: string) =>
    (await trx.raw(`SELECT 1 FROM information_schema.columns WHERE table_schema = 'commercial' AND table_name = ? AND column_name = ?`, [t, c])).rows.length > 0;

  async function rechazo(p: Promise<unknown>): Promise<Rechazo> {
    let err: unknown = null;
    try { await p; } catch (e) { err = e ?? new Error('rechazo sin error'); }
    if (!err) throw new Error('Se esperaba un rechazo y la llamada PASÓ.');
    const x = err as { getStatus?: () => number; getResponse?: () => unknown; message?: string };
    const body = typeof x.getResponse === 'function' ? x.getResponse() : null;
    const code = body && typeof body === 'object' && typeof (body as { code?: unknown }).code === 'string' ? (body as { code: string }).code : null;
    return { status: typeof x.getStatus === 'function' ? x.getStatus() : -1, message: String(x.message ?? err), code };
  }

  async function persona(corto: string): Promise<string> {
    const [u] = await trx('identity.users')
      .insert({ tenant_id: M, username: `icrz114_${corto}_${sufijo().toLowerCase()}`, nombre: `ICR.Z114 ${corto}`, password_hash: 'x', role_name: 'admin' })
      .returning('id');
    return u.id as string;
  }

  /** Un almacén con un producto (Kepler dice 20) y `racks` racks reales. */
  async function escenario(racks = 2): Promise<{ wh: string; p: string; racks: string[]; kc: string }> {
    const s = sufijo();
    const kc = `IZ${s}`;
    const [w] = await trx('commercial.warehouses')
      .insert({ tenant_id: M, code: `ICRZ-${s}`, name: `ICR.Z114 almacén ${s}`, kepler_code: kc })
      .returning('id');
    const ids: string[] = [];
    for (let r = 1; r <= racks; r++) {
      const [b] = await trx('commercial.warehouse_bins')
        .insert({ tenant_id: M, warehouse_id: w.id, code: `BA${String(r).padStart(2, '0')}1`, familia: 'ubicacion', zona: 'B', pasillo: 'A', rack: r, nivel: 1, estado: 'activa' })
        .returning('id');
      ids.push(b.id as string);
    }
    const sku = `Z${s}`.slice(0, 20);
    const [p] = await trx('catalog.products').insert({ tenant_id: M, brand_id: marca, nombre: `ICR.Z114 p ${s}`, sku }).returning('id');
    await trx('kepler_ods.kdil').insert({ sucursal: kc, c1: kc, c2: 0, c3: sku, c4: 20, c8: 0, c9: 0, c6: trx.fn.now(), c7: trx.fn.now() });
    return { wh: w.id as string, p: p.id as string, racks: ids, kc };
  }
  const abrir = async (wh: string, extra: Record<string, unknown> = {}) =>
    (await svc(U.sup).openCount({ warehouse_id: wh, recount_threshold_pct: 0, recount_threshold_ack: true, ...extra })).id as string;
  const contar = async (folio: string, uid: string, p: string, quantity: number, extra: Partial<SubmitCountDto> = {}) =>
    (await svc(uid).submitCount(folio, { product_id: p, quantity, ...extra })) as unknown as Resp;
  const deshacer = async (folio: string, uid: string, undoOf: string, extra: Partial<SubmitCountDto> = {}) =>
    (await svc(uid).submitCount(folio, { undo_of: undoOf, quantity: 0, ...extra })) as unknown as Resp;
  const renglon = (folio: string, p: string) => trx('commercial.inventory_count_items').where({ count_id: folio, product_id: p }).first();
  const bitacora = (folio: string) => trx('commercial.inventory_count_scan_log').where({ count_id: folio }).count<{ n: string }[]>('* as n').then((r) => Number(r[0].n));
  const num = (v: unknown) => (v == null ? null : Number(v));
  const uuid = (k: number) => `0f0f0f0f-2222-4333-8444-${String(k).padStart(12, '0')}`;

  beforeAll(async () => {
    knex = knexFactory({ client: 'pg', connection: URL, pool: { min: 1, max: 1 } });
    const { rows } = await knex.raw('SELECT system_identifier::text AS sid FROM pg_control_system()');
    if (rows[0].sid === PROD_SYSTEM_ID) throw new Error('⛔ TP_IT_DB apunta a PRODUCCIÓN. Abortado.');
    trx = await knex.transaction();
    await trx.raw(`SELECT set_config('app.tenant_id', ?, true)`, [M]);
    if (!(await existe('commercial.v_product_bin_location'))) await migUp(MIG('20261127150434_icr_c0_v_product_bin_location.js'), trx);
    if (!(await tieneColumna('inventory_count_scan_log', 'unit_source'))) await migUp(MIG('20261201134131_icr_m44_procedencia_del_factor_declarado.js'), trx);
    // `[ICR.Z0]` abrir un folio TOTAL escribe `cut_at` (la hora del corte): la base local puede no traerla.
    const conCorte = (await trx.raw(`SELECT 1 FROM information_schema.columns WHERE table_schema = 'commercial' AND table_name = 'inventory_counts' AND column_name = 'cut_at'`)).rows.length > 0;
    if (!conCorte) await migUp(MIG('20261202000453_icr_z0_corte_y_capitan_del_folio_total.js'), trx);
    if (!(await tieneColumna('inventory_count_scan_log', 'capture_kind'))) await migUp(MIG('20261202000639_icr_z1_14_la_captura_suma_y_se_deshace.js'), trx);
    // Un folio TOTAL no se abre sin el libro del corte (`[ICR.Z0.1]`): el arnés compartido lo deja en la transacción.
    await asegurarVistasDelCorte(trx);
    if (!(await existe('analytics.v_erp_unit_cost')))
      await trx.raw(`CREATE VIEW analytics.v_erp_unit_cost AS SELECT NULL::uuid AS tenant_id, NULL::uuid AS warehouse_id, NULL::uuid AS product_id, NULL::numeric AS costo_unitario WHERE false`);
    for (const k of Object.keys(U) as (keyof typeof U)[]) U[k] = await persona(k);
    const [b] = await trx('catalog.brands').insert({ tenant_id: M, nombre: 'ICR.Z114 marca' }).returning('id');
    marca = b.id as string;
  }, 120_000);

  afterAll(async () => {
    if (trx && !trx.isCompleted()) await trx.rollback();
    if (knex) await knex.destroy();
  });

  it('⭐ `add` SUMA en el mismo rack («llevas 18 (12 + 6)»); otro rack y otra persona también suman', async () => {
    const e = await escenario();
    const folio = await abrir(e.wh);
    const [r1, r2] = e.racks;
    const a = await contar(folio, U.ana, e.p, 12, { aisle_id: r1, capture_kind: 'add' });
    expect(a).toMatchObject({ capture_mode: 'first', capture_kind: 'add', own_total: 12, own_parts: [12], previous_own_qty: null });
    const b = await contar(folio, U.ana, e.p, 6, { aisle_id: r1, capture_kind: 'add' });
    expect(b).toMatchObject({ capture_mode: 'summed', capture_kind: 'add', previous_own_qty: 12, own_total: 18, own_parts: [12, 6] });
    expect(num((await renglon(folio, e.p)).count_1)).toBe(18);
    await contar(folio, U.ana, e.p, 3, { aisle_id: r2, capture_kind: 'add' });
    const c = await contar(folio, U.beto, e.p, 2, { aisle_id: r1, capture_kind: 'add' });
    // Lo de Beto es SU identidad: su «llevas» es 2, y lo de Ana no se le dice (ciego).
    expect(c).toMatchObject({ capture_mode: 'added', own_total: 2, own_parts: [2] });
    expect(num((await renglon(folio, e.p)).count_1)).toBe(23);
  });

  it('⭐ `replace` («Corregir») deja la identidad en su número, y lo que se suma después se suma a ése', async () => {
    const e = await escenario();
    const folio = await abrir(e.wh);
    const [r1, r2] = e.racks;
    await contar(folio, U.ana, e.p, 12, { aisle_id: r1, capture_kind: 'add' });
    await contar(folio, U.ana, e.p, 6, { aisle_id: r1, capture_kind: 'add' });
    await contar(folio, U.ana, e.p, 5, { aisle_id: r2, capture_kind: 'add' });
    const corr = await contar(folio, U.ana, e.p, 9, { aisle_id: r1, capture_kind: 'replace' });
    expect(corr).toMatchObject({ capture_mode: 'correction', capture_kind: 'replace', previous_own_qty: 18, own_total: 9, own_parts: [9] });
    // 9 (corrige 12 + 6) + 5 del otro rack, que NO se toca. ⛔ Si sumara: 32; si corrigiera el folio entero: 9.
    expect(num((await renglon(folio, e.p)).count_1)).toBe(14);
    const mas = await contar(folio, U.ana, e.p, 1, { aisle_id: r1, capture_kind: 'add' });
    expect(mas).toMatchObject({ own_total: 10, own_parts: [9, 1] });
    expect(num((await renglon(folio, e.p)).count_1)).toBe(15);
    // Append-only: cada captura es una fila con lo que ES.
    const kinds = await trx('commercial.inventory_count_scan_log').where({ count_id: folio }).orderBy('applied_at').pluck('capture_kind');
    expect(kinds).toEqual(['add', 'add', 'add', 'replace', 'add']);
  });

  it('⛔ CONTROL: sin `capture_kind` (la pantalla vieja) REEMPLAZA como siempre y se guarda NULL — nada se reinterpreta', async () => {
    const e = await escenario();
    const folio = await abrir(e.wh);
    const [r1] = e.racks;
    await contar(folio, U.ana, e.p, 12, { aisle_id: r1 });
    const viejo = await contar(folio, U.ana, e.p, 18, { aisle_id: r1 }); // el «Sumar 12 + 6 = 18» de la pantalla vieja
    expect(viejo).toMatchObject({ capture_mode: 'correction', capture_kind: 'replace', previous_own_qty: 12 });
    // ⛔ Si el servidor sumara por defecto, el «Sumar» viejo daría 30.
    expect(num((await renglon(folio, e.p)).count_1)).toBe(18);
    const kinds = await trx('commercial.inventory_count_scan_log').where({ count_id: folio }).pluck('capture_kind');
    expect(kinds).toEqual([null, null]);
    expect((await rechazo(contar(folio, U.ana, e.p, 1, { aisle_id: r1, capture_kind: 'sumar' as never }))).status).toBe(400);
  });

  it('⭐ la suma NO depende del orden de llegada (la cola sin red sube en cualquier orden)', async () => {
    const totales: number[] = [];
    for (const orden of [[5, 7, 11], [11, 5, 7], [7, 11, 5]]) {
      const e = await escenario(1);
      const folio = await abrir(e.wh);
      for (const q of orden) await contar(folio, U.ana, e.p, q, { aisle_id: e.racks[0], capture_kind: 'add' });
      totales.push(num((await renglon(folio, e.p)).count_1) as number);
    }
    expect(totales).toEqual([23, 23, 23]);
  });

  it('⭐ «Deshacer»: saca SÓLO esa captura, es idempotente, y sin nada vivo el renglón vuelve a «no contado» (NULL, no 0)', async () => {
    const e = await escenario();
    const folio = await abrir(e.wh);
    const [r1] = e.racks;
    await contar(folio, U.ana, e.p, 12, { aisle_id: r1, capture_kind: 'add', scan_uuid: uuid(1) });
    await contar(folio, U.ana, e.p, 12, { aisle_id: r1, capture_kind: 'add', scan_uuid: uuid(2) }); // el doble toque
    expect(num((await renglon(folio, e.p)).count_1)).toBe(24);

    const d = await deshacer(folio, U.ana, uuid(2), { scan_uuid: uuid(3) });
    expect(d).toMatchObject({ undone: true, already_undone: false, own_total: 12, own_parts: [12] });
    expect(num((await renglon(folio, e.p)).count_1)).toBe(12);
    // Replay de la cola (mismo scan_uuid): no-op. Otro deshacer del mismo blanco: no escribe otra fila.
    expect((await deshacer(folio, U.ana, uuid(2), { scan_uuid: uuid(3) })).duplicate).toBe(true);
    expect((await deshacer(folio, U.ana, uuid(2), { scan_uuid: uuid(4) })).already_undone).toBe(true);
    expect(await bitacora(folio)).toBe(3);
    expect(num((await renglon(folio, e.p)).count_1)).toBe(12);

    await deshacer(folio, U.ana, uuid(1));
    const row = await renglon(folio, e.p);
    // ⛔ Borrar no es contar cero.
    expect(row.count_1).toBeNull();
    expect(row.status).toBe('pending');
    // Append-only: las dos capturas siguen en la bitácora, con sus dos deshacer.
    expect(await bitacora(folio)).toBe(4);
  });

  it('⛔ NEGATIVA: no se deshace lo AJENO, lo inexistente ni en un folio cerrado — y no queda rastro', async () => {
    const e = await escenario();
    const folio = await abrir(e.wh);
    await contar(folio, U.ana, e.p, 8, { aisle_id: e.racks[0], capture_kind: 'add', scan_uuid: uuid(11) });
    const ajena = await rechazo(deshacer(folio, U.beto, uuid(11)));
    expect(ajena.status).toBe(403);
    expect(ajena.code).toBe('DESHACER_AJENA');
    const nada = await rechazo(deshacer(folio, U.ana, uuid(99)));
    expect(nada.status).toBe(404);
    expect(nada.code).toBe('CAPTURA_NO_ENCONTRADA');
    expect((await rechazo(deshacer(folio, U.ana, 'no-soy-uuid'))).status).toBe(400);
    expect(await bitacora(folio)).toBe(1);
    expect(num((await renglon(folio, e.p)).count_1)).toBe(8);
    await trx('commercial.inventory_counts').where({ id: folio }).update({ status: 'cancelled' });
    const cerrado = await rechazo(deshacer(folio, U.ana, uuid(11)));
    expect(cerrado.status).toBe(409);
    expect(cerrado.code).toBe('FOLIO_NO_ADMITE_CONTEOS');
    expect(await bitacora(folio)).toBe(1);
  });

  it('⛔ NEGATIVA: con `add` la segregación sigue: nadie es su propio 2.º conteo ni su propio desempate', async () => {
    const e = await escenario();
    const folio = await abrir(e.wh);
    const [r1] = e.racks;
    await contar(folio, U.ana, e.p, 10, { aisle_id: r1, capture_kind: 'add' });
    await contar(folio, U.ana, e.p, 2, { aisle_id: r1, capture_kind: 'add' });
    await trx('commercial.inventory_counts').where({ id: folio }).update({ current_pass: 2 });
    const propia = await rechazo(contar(folio, U.ana, e.p, 12, { aisle_id: r1, capture_kind: 'add' }));
    expect(propia.status).toBe(409);
    expect(propia.code).toBe('SEGREGACION_POR_VUELTA');
    // CONTROL: otra persona sí, y su suma vive en count_2 sin tocar count_1.
    await contar(folio, U.beto, e.p, 7, { aisle_id: r1, capture_kind: 'add' });
    await contar(folio, U.beto, e.p, 5, { aisle_id: r1, capture_kind: 'add' });
    let row = await renglon(folio, e.p);
    expect([num(row.count_1), num(row.count_2)]).toEqual([12, 12]);
    const tercero = await rechazo(contar(folio, U.beto, e.p, 1, { aisle_id: r1, capture_kind: 'add', recount: true }));
    expect(tercero.code).toBe('SEGREGACION_POR_VUELTA');
    const c3 = await contar(folio, U.cata, e.p, 4, { aisle_id: r1, capture_kind: 'add', recount: true });
    expect(c3.slot).toBe('count_3');
    await contar(folio, U.cata, e.p, 4, { aisle_id: r1, capture_kind: 'add', recount: true });
    row = await renglon(folio, e.p);
    expect([num(row.count_1), num(row.count_2), num(row.count_3)]).toEqual([12, 12, 8]);
  });

  it('⛔ NEGATIVA: una caja SIN equivalencia sumada DEBAJO de piezas la nombra el renglón (no se comparan cajas con piezas)', async () => {
    const e = await escenario();
    const folio = await abrir(e.wh);
    const [r1] = e.racks;
    await contar(folio, U.ana, e.p, 10, { aisle_id: r1, capture_kind: 'add', unit: 'CJA' });
    await contar(folio, U.ana, e.p, 5, { aisle_id: r1, capture_kind: 'add' }); // la ÚLTIMA fila dice factor conocido
    const row = await renglon(folio, e.p);
    expect(num(row.count_1)).toBe(15);
    expect(row.count_1_unit).toBe('CJA');
    expect(row.count_1_factor).toBeNull();
    const bloqueos = (await svc(U.sup).getProgress(folio)).bloqueos.map((b: { code: string }) => b.code);
    expect(bloqueos).toContain('sin_equivalencia');
    // CONTROL: deshacer la caja quita el bloqueo del renglón (queda sólo lo que sí se puede comparar).
    const cja = await trx('commercial.inventory_count_scan_log').where({ count_id: folio, unit: 'CJA' }).first();
    await deshacer(folio, U.ana, String(cja.scan_uuid));
    const despues = await renglon(folio, e.p);
    expect(num(despues.count_1)).toBe(5);
    expect(despues.count_1_factor).not.toBeNull();
  });

  it('⭐ `[ICR.Z0.1]` folio TOTAL: lo encontrado al contar entra con el teórico del LIBRO, aunque sea NEGATIVO (−3, no 0)', async () => {
    const e = await escenario(1);
    const folio = await abrir(e.wh);
    // Un producto que no estaba en el folio (sin libro ni ubicación al abrir) y que el libro pone en −3 después.
    const sku = 'ZN' + sufijo();
    const [q] = await trx('catalog.products').insert({ tenant_id: M, brand_id: marca, nombre: 'ICR.Z114 negativo', sku }).returning('id');
    expect(await renglon(folio, q.id as string)).toBeUndefined();
    await trx('kepler_ods.kdil').insert({ sucursal: e.kc, c1: e.kc, c2: 0, c3: sku, c4: -3, c8: 0, c9: 0, c6: trx.fn.now(), c7: trx.fn.now() });
    await contar(folio, U.ana, q.id as string, 4, { aisle_id: e.racks[0], capture_kind: 'add' });
    const row = await renglon(folio, q.id as string);
    expect(num(row.expected_qty)).toBe(-3);
    expect(num(row.count_1)).toBe(4);
  });

  it('CONTROL `[ICR.Z0.1]`: en un CÍCLICO lo encontrado sigue con la hermana (piso 0), no con el libro', async () => {
    const e = await escenario(1);
    const folio = await abrir(e.wh, { type: 'cycle', product_ids: [e.p] });
    const sku = 'ZC' + sufijo();
    const [q] = await trx('catalog.products').insert({ tenant_id: M, brand_id: marca, nombre: 'ICR.Z114 negativo ciclico', sku }).returning('id');
    await trx('kepler_ods.kdil').insert({ sucursal: e.kc, c1: e.kc, c2: 0, c3: sku, c4: -3, c8: 0, c9: 0, c6: trx.fn.now(), c7: trx.fn.now() });
    await contar(folio, U.ana, q.id as string, 4, { aisle_id: e.racks[0], capture_kind: 'add' });
    expect(num((await renglon(folio, q.id as string)).expected_qty)).toBe(0);
  });
});
