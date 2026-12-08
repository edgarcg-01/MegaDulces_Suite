/**
 * ⭐ `[ICR.PB.2]` **La bodega reservada a personas con nombre** — contra Postgres real, en una transacción que se
 * revierte (el arnés de `inventory-level-help.it.spec.ts`). Anexo de preconteo de bodega, §3b, pieza A.
 *
 * El croquis: TC06 (venta, 2 niveles, primero del recorrido), TC07 (BODEGA, 3 niveles), TC08 (venta, 1 nivel) y
 * el montón «sin rack».
 *
 *  1. CONTROL sin reservas: la cola entrega en orden de recorrido, y la bodega le toca a cualquiera.
 *  2. Con la bodega reservada a Ana: quien no la tiene nunca recibe TC07; Ana la recibe PRIMERO aunque TC06 vaya antes.
 *  3. La ayuda por niveles tampoco manda a la bodega a quien no está reservado (CONTROL: sin el filtro le tocaría
 *     TC07, el de más niveles pendientes); otra persona con la misma reserva sí ayuda ahí.
 *  4. Quitar la reserva devuelve la bodega a la cola de todos.
 *  5. `setReservation`: tipo desconocido 400, quien no cuenta 404; la lista la publica; y reemplazar la lista de
 *     contadores (dos vueltas) no borra la reserva de quien sigue.
 *
 * ⛔ Sólo corre con `TP_IT_DB` apuntando a una base LOCAL que no sea prod.
 */
import { createRequire } from 'node:module';
import { resolve as resolvePath } from 'node:path';
import knexFactory, { type Knex } from 'knex';
import { InventoryCountService } from './inventory-count.service';
import { InventoryRackQueueService, TERMINADO_13_CON_RESERVA } from './inventory-rack-queue.service';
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
if (!URL) console.log('[ICR.PB.2] NO MEDIDO: sin TP_IT_DB la reserva por tipo de ubicación no se ejerce contra base real.');

interface Esc { wh: string; rack: Record<string, string>; bin: Record<string, string> }
type Quien = 'laura' | 'pedro' | 'juan' | 'ana' | 'beto' | 'luis' | 'sup';

suite('[ICR.PB.2] la bodega reservada (Postgres real, transacción revertida)', () => {
  let knex: Knex;
  let trx: Knex.Transaction;
  let marca = '';
  const U: Record<Quien, string> = { laura: '', pedro: '', juan: '', ana: '', beto: '', luis: '', sup: '' };
  let n = 0;
  const sufijo = () => `${(++n).toString(36)}${Math.random().toString(36).slice(2, 6)}`.toUpperCase();

  const tk = { run: <T>(fn: (t: Knex.Transaction) => Promise<T>) => trx.transaction((sp) => fn(sp)) };
  const ctx = (uid: string) => ({ requireTenantId: () => M, get: () => ({ tenantId: M, userId: uid, username: 'icr-pb2' }) });
  const svc = (uid: string) => new InventoryCountService(tk as never, ctx(uid) as never, { emitFolioEvent: () => undefined } as never);
  const cola = (uid: string) => new InventoryRackQueueService(tk as never, ctx(uid) as never);
  const existe = async (obj: string) => !!(await trx.raw(`SELECT to_regclass(?) AS r`, [obj])).rows[0].r;
  const tieneColumna = async (t: string, c: string) =>
    (await trx.raw(`SELECT 1 FROM information_schema.columns WHERE table_schema = 'commercial' AND table_name = ? AND column_name = ?`, [t, c])).rows.length > 0;

  async function estatus(p: Promise<unknown>): Promise<number> {
    try { await p; } catch (e) { const x = e as { getStatus?: () => number }; return typeof x.getStatus === 'function' ? x.getStatus() : -1; }
    throw new Error('Se esperaba un rechazo y la llamada PASÓ.');
  }

  async function persona(corto: string): Promise<string> {
    const [u] = await trx('identity.users')
      .insert({ tenant_id: M, username: `icrpb2_${corto}_${sufijo().toLowerCase()}`, nombre: corto[0].toUpperCase() + corto.slice(1), password_hash: 'x', role_name: 'admin' })
      .returning('id');
    return u.id as string;
  }

  async function escenario(): Promise<Esc> {
    const s = sufijo();
    const kc = `IB${s}`.slice(0, 10);
    const [w] = await trx('commercial.warehouses').insert({ tenant_id: M, code: `ICRB-${s}`, name: `ICR.PB2 almacén ${s}`, kepler_code: kc }).returning('id');
    // Un producto con existencia: sin él el folio no abre.
    const sku = `B${s}`.slice(0, 20);
    await trx('catalog.products').insert({ tenant_id: M, brand_id: marca, nombre: `ICR.PB2 ${s}`, sku });
    await trx('kepler_ods.kdil').insert({ sucursal: kc, c1: kc, c2: 0, c3: sku, c4: 10, c8: 0, c9: 0, c6: trx.fn.now(), c7: trx.fn.now() });
    await trx('kepler_ods.kdii').insert({ sucursal: kc, c1: sku, c11: 'PZA', c80: 'CJA', c81: 12 });
    const e: Esc = { wh: w.id as string, rack: {}, bin: {} };
    const ubic: [string, number, number, number, string][] = [
      ['TC061', 6, 1, 1, 'venta'], ['TC062', 6, 2, 2, 'venta'],
      ['TC071', 7, 1, 10, 'bodega'], ['TC072', 7, 2, 11, 'bodega'], ['TC073', 7, 3, 12, 'bodega'],
      ['TC081', 8, 1, 20, 'venta'],
    ];
    for (const [code, rack, nivel, seq, clase] of ubic) {
      const [b] = await trx('commercial.warehouse_bins')
        .insert({ tenant_id: M, warehouse_id: e.wh, code, familia: 'ubicacion', zona: 'T', pasillo: 'C', rack, nivel, estado: 'activa', pick_sequence: seq })
        .returning('id');
      e.bin[code] = b.id as string;
      await trx('commercial.warehouse_bins').where({ id: b.id }).update({ inventory_class: clase });
    }
    for (const r of (await trx('commercial.v_warehouse_racks').where({ warehouse_id: e.wh }).select('id', 'code')) as { id: string; code: string }[]) e.rack[r.code] = r.id;
    return e;
  }

  const abrir = async (wh: string) =>
    (await svc(U.sup).openCount({ warehouse_id: wh, type: 'full', ritmo: 'trimestral', recount_threshold_pct: 0, recount_threshold_ack: true } as never)).id as string;
  const contadores = (folio: string, quienes: Quien[]) => svc(U.sup).setAssignments(folio, 'counter', quienes.map((q) => U[q]));
  const reservar = (folio: string, q: Quien, classes: string[]) => svc(U.sup).setReservation(folio, U[q], classes);
  const toma = async (folio: string, q: Quien) => {
    const r = await cola(U[q]).takeNext(folio);
    return r.rack?.code ?? (r.ayuda ? `ayuda:${r.ayuda.code}` : r.estado);
  };

  beforeAll(async () => {
    knex = knexFactory({ client: 'pg', connection: URL, pool: { min: 1, max: 1 } });
    const { rows } = await knex.raw('SELECT system_identifier::text AS sid FROM pg_control_system()');
    if (rows[0].sid === PROD_SYSTEM_ID) throw new Error('⛔ TP_IT_DB apunta a PRODUCCIÓN. Abortado.');
    trx = await knex.transaction();
    await trx.raw(`SELECT set_config('app.tenant_id', ?, true)`, [M]);
    if (!(await existe('commercial.v_product_bin_location'))) await migUp(MIG('20261127150434_icr_c0_v_product_bin_location.js'), trx);
    if (!(await tieneColumna('inventory_count_scan_log', 'unit_source'))) await migUp(MIG('20261201134131_icr_m44_procedencia_del_factor_declarado.js'), trx);
    if (!(await tieneColumna('inventory_counts', 'cut_at'))) await migUp(MIG('20261202000453_icr_z0_corte_y_capitan_del_folio_total.js'), trx);
    if (!(await tieneColumna('inventory_count_rack_state', 'closed_empty'))) await migUp(MIG('20261202000315_icr_z1_2_rack_cerrado_vacio.js'), trx);
    if (!(await tieneColumna('inventory_count_scan_log', 'capture_kind'))) await migUp(MIG('20261202000639_icr_z1_14_la_captura_suma_y_se_deshace.js'), trx);
    if (!(await tieneColumna('inventory_count_scan_log', 'client_captured_at')) || !(await existe('commercial.inventory_count_needs_other_counter')))
      await migUp(MIG('20261202005143_icr_z1_3_la_captura_lleva_el_nivel_y_el_mapa_se_completa.js'), trx);
    if (!(await existe('commercial.inventory_count_level_owner'))) await migUp(MIG('20261202071719_icr_z1_16_ayuda_por_niveles.js'), trx);
    if (!(await tieneColumna('warehouse_bins', 'inventory_class'))) await migUp(MIG('20261202072156_icr_z1_7_tipo_de_ubicacion_para_el_inventario.js'), trx);
    if (!(await tieneColumna('inventory_counts', 'method'))) await migUp(MIG('20261204163437_icr_13_13_estructura_cola_acta_y_teorico.js'), trx);
    // La migración propia SIEMPRE se corre (idempotente): así esta prueba también ejerce su `up`.
    await migUp(MIG('20261207103703_icr_pb2_reserva_por_tipo_de_ubicacion.js'), trx);
    await asegurarVistasDelCorte(trx);
    if (!(await existe('analytics.v_erp_unit_cost')))
      await trx.raw(`CREATE VIEW analytics.v_erp_unit_cost AS SELECT NULL::uuid AS tenant_id, NULL::uuid AS warehouse_id, NULL::uuid AS product_id, NULL::numeric AS costo_unitario WHERE false`);
    for (const k of Object.keys(U) as Quien[]) U[k] = await persona(k);
    const [b] = await trx('catalog.brands').insert({ tenant_id: M, nombre: 'ICR.PB2 marca' }).returning('id');
    marca = b.id as string;
  }, 120_000);

  afterAll(async () => {
    if (trx && !trx.isCompleted()) await trx.rollback();
    if (knex) await knex.destroy();
  });

  it('CONTROL sin reservas: la cola va en orden de recorrido y la bodega (TC07) le toca a quien llegue', async () => {
    const e = await escenario();
    const folio = await abrir(e.wh);
    await contadores(folio, ['pedro', 'juan', 'ana']);
    expect(await toma(folio, 'pedro')).toBe('TC06');
    expect(await toma(folio, 'juan')).toBe('TC07');
    expect(await toma(folio, 'ana')).toBe('TC08');
  });

  it('⭐ con la bodega reservada a Ana: nadie más recibe TC07, y Ana la recibe primero aunque TC06 vaya antes', async () => {
    const e = await escenario();
    const folio = await abrir(e.wh);
    await contadores(folio, ['pedro', 'juan', 'ana', 'beto']);
    await reservar(folio, 'ana', ['bodega']);
    expect(await toma(folio, 'pedro')).toBe('TC06');
    expect(await toma(folio, 'juan')).toBe('TC08');
    expect(await toma(folio, 'beto')).toBe('Sin rack');
    // Ana pide al final y le toca su bodega.
    expect(await toma(folio, 'ana')).toBe('TC07');

    // Y en otro folio, Ana pide PRIMERO: lo suyo antes que TC06.
    const e2 = await escenario();
    const f2 = await abrir(e2.wh);
    await contadores(f2, ['ana', 'pedro']);
    await reservar(f2, 'ana', ['bodega']);
    expect(await toma(f2, 'ana')).toBe('TC07');
    expect(await toma(f2, 'pedro')).toBe('TC06');
  });

  it('⛔ la ayuda por niveles no manda a la bodega reservada a quien no la tiene; otra persona con la reserva sí ayuda ahí', async () => {
    // CONTROL: sin reserva, quien se queda sin anaquel ayuda en TC07 (3 niveles pendientes, el que más tiene).
    const c = await escenario();
    const fc = await abrir(c.wh);
    await contadores(fc, ['ana', 'pedro', 'juan', 'beto', 'laura']);
    for (const q of ['ana', 'pedro', 'juan', 'beto'] as Quien[]) await toma(fc, q);
    expect(await toma(fc, 'laura')).toBe('ayuda:TC07');

    // Con la reserva: Laura ayuda en TC06 (el único otro con 2+ pendientes); Luis, reservado, ayuda en TC07.
    const e = await escenario();
    const folio = await abrir(e.wh);
    await contadores(folio, ['ana', 'pedro', 'juan', 'beto', 'laura', 'luis']);
    await reservar(folio, 'ana', ['bodega']);
    await reservar(folio, 'luis', ['bodega']);
    expect(await toma(folio, 'ana')).toBe('TC07');
    expect(await toma(folio, 'pedro')).toBe('TC06');
    expect(await toma(folio, 'juan')).toBe('TC08');
    expect(await toma(folio, 'beto')).toBe('Sin rack');
    expect(await toma(folio, 'laura')).toBe('ayuda:TC06');
    expect(await toma(folio, 'luis')).toBe('ayuda:TC07');
  });

  it('quitar la reserva devuelve la bodega a la cola de todos', async () => {
    const e = await escenario();
    const folio = await abrir(e.wh);
    await contadores(folio, ['ana', 'pedro', 'juan']);
    await reservar(folio, 'ana', ['bodega']);
    expect(await toma(folio, 'pedro')).toBe('TC06');
    expect(await toma(folio, 'juan')).toBe('TC08');
    await reservar(folio, 'ana', []);
    const a = await trx('commercial.inventory_count_assignments').where({ count_id: folio, user_id: U.ana }).first('reserved_classes');
    expect(a.reserved_classes).toBeNull();
    // Juan cierra TC08 vacío y pide otro: ahora sí le toca la bodega.
    await cola(U.juan).finish(folio, { aisle_id: e.rack['TC08'], niveles_vacios: [e.bin['TC081']] } as never);
    expect(await toma(folio, 'juan')).toBe('TC07');
  });

  it('setReservation: tipo desconocido 400, quien no cuenta 404; la lista la publica, y reemplazar la lista no la borra', async () => {
    const e = await escenario();
    const folio = await abrir(e.wh);
    await contadores(folio, ['ana', 'pedro']);
    expect(await estatus(reservar(folio, 'ana', ['sotano']))).toBe(400);
    expect(await estatus(reservar(folio, 'juan', ['bodega']))).toBe(404);
    const r = await reservar(folio, 'ana', ['bodega', 'anden', 'bodega']);
    expect(r.reserved_classes).toEqual(['anden', 'bodega']);
    const lista = (await svc(U.sup).listAssignments(folio)) as { user_id: string; reserved_classes: string[] | null }[];
    expect(lista.find((x) => x.user_id === U.ana)?.reserved_classes).toEqual(['anden', 'bodega']);
    expect(lista.find((x) => x.user_id === U.pedro)?.reserved_classes).toBeNull();
    // Reemplazar la lista (dos vueltas: borra e inserta) conserva la reserva de Ana.
    await contadores(folio, ['ana', 'juan']);
    const a = await trx('commercial.inventory_count_assignments').where({ count_id: folio, user_id: U.ana, assignment_role: 'counter' }).first('reserved_classes');
    expect(a.reserved_classes).toEqual(['anden', 'bodega']);
    // La base niega una reserva vacía o de un tipo que no existe.
    const sp = await trx.transaction();
    await expect(sp('commercial.inventory_count_assignments').where({ count_id: folio, user_id: U.juan }).update({ reserved_classes: [] })).rejects.toThrow(/ck_inv_assign_reserved_classes/);
    await sp.rollback();
  });

  it('el aviso de «terminaste» en un 13+13 dice que lo que queda está reservado', () => {
    expect(TERMINADO_13_CON_RESERVA).toContain('reservado a otras personas');
  });
});
