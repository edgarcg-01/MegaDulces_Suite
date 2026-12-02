/**
 * ⭐⭐ `[ICR.Z1.16]` **Ayuda automática por niveles** (decisión 22) — contra Postgres real, en una
 * transacción que se revierte (el arnés de `inventory-count.niveles.it.spec.ts`).
 *
 *  1. Parte bien: sin anaquel libre, la cola da la MITAD SUPERIOR de los pendientes del anaquel con
 *     más niveles por contar; idempotente; la dueña ve el reparto.
 *  2. ⛔ Mínimo 2 pendientes: con 1 no se parte → recontador, y el supervisor lo ve en espera.
 *  3. ⛔ Dueño único: el nivel del otro → 409 `NIVEL_DE_OTRO` (en los dos sentidos); CONTROL: un
 *     anaquel sin partir no se restringe.
 *  4. Cierre por partes: cada dueño cierra los suyos (409 sólo con SUS pendientes); si la dueña
 *     termina primero, el anaquel pasa a quien sigue; se cierra entero cuando no queda nadie.
 *  5. ⛔ Segregación: quien ayudó en el primer conteo no recibe el segundo de ese anaquel, ni como
 *     anaquel ni como ayuda.
 *
 * ⛔ Sólo corre con `TP_IT_DB` apuntando a una base LOCAL que no sea prod.
 */
import { createRequire } from 'node:module';
import { resolve as resolvePath } from 'node:path';
import knexFactory, { type Knex } from 'knex';
import { InventoryCountService, type SubmitCountDto } from './inventory-count.service';
import { InventoryRackQueueService, type CerrarRackPedido } from './inventory-rack-queue.service';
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
if (!URL) console.log('[ICR.Z1.16] NO MEDIDO: sin TP_IT_DB la ayuda por niveles no se ejerce contra base real.');

interface Rechazo { status: number; code: string | null; body: Record<string, unknown> | null }
interface Esc { wh: string; rack: Record<string, string>; bin: Record<string, string>; p: Record<string, string> }
type Quien = 'laura' | 'pedro' | 'juan' | 'ana' | 'beto' | 'sup';

suite('[ICR.Z1.16] ayuda automática por niveles (Postgres real, transacción revertida)', () => {
  let knex: Knex;
  let trx: Knex.Transaction;
  let marca = '';
  const U: Record<Quien, string> = { laura: '', pedro: '', juan: '', ana: '', beto: '', sup: '' };
  let n = 0;
  const sufijo = () => `${(++n).toString(36)}${Math.random().toString(36).slice(2, 6)}`.toUpperCase();

  const tk = { run: <T>(fn: (t: Knex.Transaction) => Promise<T>) => trx.transaction((sp) => fn(sp)) };
  const ctx = (uid: string) => ({ requireTenantId: () => M, get: () => ({ tenantId: M, userId: uid, username: 'icr-z116' }) });
  const svc = (uid: string) => new InventoryCountService(tk as never, ctx(uid) as never, { emitFolioEvent: () => undefined } as never);
  const cola = (uid: string) => new InventoryRackQueueService(tk as never, ctx(uid) as never);
  const existe = async (obj: string) => !!(await trx.raw(`SELECT to_regclass(?) AS r`, [obj])).rows[0].r;
  const tieneColumna = async (t: string, c: string) =>
    (await trx.raw(`SELECT 1 FROM information_schema.columns WHERE table_schema = 'commercial' AND table_name = ? AND column_name = ?`, [t, c])).rows.length > 0;

  async function rechazo(p: Promise<unknown>): Promise<Rechazo> {
    let err: unknown = null;
    try { await p; } catch (e) { err = e ?? new Error('rechazo sin error'); }
    if (!err) throw new Error('Se esperaba un rechazo y la llamada PASÓ.');
    const x = err as { getStatus?: () => number; getResponse?: () => unknown };
    const body = typeof x.getResponse === 'function' ? x.getResponse() : null;
    const obj = body && typeof body === 'object' ? (body as Record<string, unknown>) : null;
    return { status: typeof x.getStatus === 'function' ? x.getStatus() : -1, code: obj && typeof obj['code'] === 'string' ? (obj['code'] as string) : null, body: obj };
  }

  async function persona(corto: string): Promise<string> {
    const [u] = await trx('identity.users')
      .insert({ tenant_id: M, username: `icrz116_${corto}_${sufijo().toLowerCase()}`, nombre: corto[0].toUpperCase() + corto.slice(1), password_hash: 'x', role_name: 'admin' })
      .returning('id');
    return u.id as string;
  }

  /** `TC06` con 5 niveles (el primero del recorrido) y `TC07` con 1 nivel. */
  async function escenario(prods: string[]): Promise<Esc> {
    const s = sufijo();
    const kc = `IL${s}`.slice(0, 10);
    const [w] = await trx('commercial.warehouses').insert({ tenant_id: M, code: `ICRL-${s}`, name: `ICR.Z116 almacén ${s}`, kepler_code: kc }).returning('id');
    const e: Esc = { wh: w.id as string, rack: {}, bin: {}, p: {} };
    const ubic: [string, number, number, number][] = [
      ['TC061', 6, 1, 1], ['TC062', 6, 2, 2], ['TC063', 6, 3, 3], ['TC064', 6, 4, 4], ['TC065', 6, 5, 5],
      ['TC071', 7, 1, 20],
    ];
    for (const [code, rack, nivel, seq] of ubic) {
      const [b] = await trx('commercial.warehouse_bins')
        .insert({ tenant_id: M, warehouse_id: e.wh, code, familia: 'ubicacion', zona: 'T', pasillo: 'C', rack, nivel, estado: 'activa', pick_sequence: seq })
        .returning('id');
      e.bin[code] = b.id as string;
    }
    for (const r of (await trx('commercial.v_warehouse_racks').where({ warehouse_id: e.wh }).select('id', 'code')) as { id: string; code: string }[]) e.rack[r.code] = r.id;
    for (const [i, key] of prods.entries()) {
      const sku = `L${s}${i}`.slice(0, 20);
      const [p] = await trx('catalog.products').insert({ tenant_id: M, brand_id: marca, nombre: `ICR.Z116 ${key} ${s}`, sku }).returning('id');
      e.p[key] = p.id as string;
      await trx('kepler_ods.kdil').insert({ sucursal: kc, c1: kc, c2: 0, c3: sku, c4: 10, c8: 0, c9: 0, c6: trx.fn.now(), c7: trx.fn.now() });
      await trx('kepler_ods.kdii').insert({ sucursal: kc, c1: sku, c11: 'PZA', c80: 'CJA', c81: 12 });
    }
    return e;
  }

  const abrir = async (wh: string, ciego = false) =>
    (await svc(U.sup).openCount({ warehouse_id: wh, type: 'full', ritmo: 'trimestral', recount_threshold_pct: 0, recount_threshold_ack: true, blind_double_count: ciego } as never)).id as string;
  const contar = (folio: string, uid: string, p: string, quantity: number, extra: Partial<SubmitCountDto> = {}) =>
    svc(uid).submitCount(folio, { product_id: p, quantity, capture_kind: 'add', ...extra }) as Promise<Record<string, unknown>>;
  const cerrar = (folio: string, uid: string, dto: CerrarRackPedido) => cola(uid).finish(folio, dto);
  const estadoRack = (folio: string, aisle: string, pass = 1) => trx('commercial.inventory_count_rack_state').where({ count_id: folio, aisle_id: aisle, pass }).first();
  const codes = (xs: { code: string }[] | undefined) => (xs ?? []).map((x) => x.code);

  /** Laura toma TC06, Juan TC07 y Ana el montón: ya no queda anaquel libre. */
  async function todoTomado(folio: string): Promise<void> {
    expect((await cola(U.laura).takeNext(folio)).rack?.code).toBe('TC06');
    expect((await cola(U.juan).takeNext(folio)).rack?.code).toBe('TC07');
    expect((await cola(U.ana).takeNext(folio)).rack?.code).toBe('Sin rack');
  }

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
    // La migración propia SIEMPRE se corre (idempotente): así esta prueba también ejerce su `up`.
    await migUp(MIG('20261202071719_icr_z1_16_ayuda_por_niveles.js'), trx);
    await asegurarVistasDelCorte(trx);
    if (!(await existe('analytics.v_erp_unit_cost')))
      await trx.raw(`CREATE VIEW analytics.v_erp_unit_cost AS SELECT NULL::uuid AS tenant_id, NULL::uuid AS warehouse_id, NULL::uuid AS product_id, NULL::numeric AS costo_unitario WHERE false`);
    for (const k of Object.keys(U) as Quien[]) U[k] = await persona(k);
    const [b] = await trx('catalog.brands').insert({ tenant_id: M, nombre: 'ICR.Z116 marca' }).returning('id');
    marca = b.id as string;
  }, 120_000);

  afterAll(async () => {
    if (trx && !trx.isCompleted()) await trx.rollback();
    if (knex) await knex.destroy();
  });

  it('⭐ sin anaquel libre, Pedro recibe SOLO la mitad superior de los pendientes (4 y 5), idempotente, y Laura ve quién le ayuda', async () => {
    const e = await escenario(['a']);
    const folio = await abrir(e.wh);
    await todoTomado(folio);

    const r = await cola(U.pedro).takeNext(folio);
    expect(r.estado).toBe('ayuda');
    expect(r.rack).toBeNull();
    expect(r.ayuda).toMatchObject({ code: 'TC06', pass: 1, dueno: { user_id: U.laura, nombre: 'Laura' } });
    expect(codes(r.ayuda?.mis_niveles)).toEqual(['TC064', 'TC065']);
    expect(codes(r.ayuda?.niveles_del_dueno)).toEqual(['TC061', 'TC062', 'TC063']);
    // Pedro entra en held_by (puede capturar ahí; segunda vuelta vedada). La dueña NO cambia.
    const st = await estadoRack(folio, e.rack['TC06']);
    expect([st.holder_id, (st.held_by as string[]).includes(U.pedro)]).toEqual([U.laura, true]);

    // Idempotente: pedir otra vez devuelve lo mismo y no escribe filas nuevas.
    const otra = await cola(U.pedro).takeNext(folio);
    expect([otra.estado, codes(otra.ayuda?.mis_niveles)]).toEqual(['ayuda', ['TC064', 'TC065']]);
    expect(await trx('commercial.inventory_count_level_owner').where({ count_id: folio }).select('bin_id', 'owner_user_id', 'given_by_user_id')).toHaveLength(2);

    // La dueña: «Te ayuda Pedro con los niveles 4 y 5».
    const laura = await cola(U.laura).takeNext(folio);
    expect(laura.estado).toBe('ya_era_tuyo');
    expect(laura.rack?.reparto?.partido).toBe(true);
    expect(laura.rack?.reparto?.otros.map((o) => [o.nombre, codes(o.niveles)])).toEqual([['Pedro', ['TC064', 'TC065']]]);
    expect(laura.rack?.reparto?.mis_niveles.sort()).toEqual([e.bin['TC061'], e.bin['TC062'], e.bin['TC063']].sort());
    // Y el mismo dato sin tocar la cola.
    const rep = await cola(U.laura).reparto(folio);
    expect(rep.reparto?.otros[0]?.nombre).toBe('Pedro');
    const repPedro = await cola(U.pedro).reparto(folio);
    expect(codes(repPedro.ayuda?.mis_niveles)).toEqual(['TC064', 'TC065']);
  });

  it('⛔ mínimo 2 pendientes: con 1 no se parte → recontador con el texto de la decisión, y «Atiende ahora» lo ve; CONTROL: con 2 sí se parte (1 y 1)', async () => {
    const e = await escenario(['a']);
    const folio = await abrir(e.wh);
    await todoTomado(folio);
    // Laura cuenta 1, 2 y 3: le quedan 4 y 5 → Pedro se lleva el 5.
    for (const b of ['TC061', 'TC062', 'TC063']) await contar(folio, U.laura, e.p['a'], 1, { aisle_id: e.rack['TC06'], bin_id: e.bin[b] });
    const p = await cola(U.pedro).takeNext(folio);
    expect([p.estado, codes(p.ayuda?.mis_niveles), codes(p.ayuda?.niveles_del_dueno)]).toEqual(['ayuda', ['TC065'], ['TC061', 'TC062', 'TC063', 'TC064']]);
    // Ya nadie tiene 2+ pendientes (Laura 1, Pedro 1, TC07 tiene un nivel): Beto pasa a recontador.
    const b = await cola(U.beto).takeNext(folio);
    expect(b.estado).toBe('recontador');
    expect(b.motivo).toBe('Ya no quedan anaqueles por repartir: ve con tu supervisor por la lista de recuento');
    const espera = await cola(U.sup).enEspera(folio);
    expect(espera.map((x) => x.nombre)).toEqual(['Beto']);
    // Pedro (con ayuda abierta) NO está en espera.
    expect(espera.some((x) => x.user_id === U.pedro)).toBe(false);
  });

  it('⛔ dueño único: Laura no captura en el nivel de Pedro ni Pedro en el de Laura (409 NIVEL_DE_OTRO, sin fila); CONTROL: en un anaquel sin partir no se restringe', async () => {
    const e = await escenario(['a']);
    const folio = await abrir(e.wh);
    await todoTomado(folio);
    await cola(U.pedro).takeNext(folio);
    const tc06 = e.rack['TC06'];

    const deLaura = await rechazo(contar(folio, U.laura, e.p['a'], 3, { aisle_id: tc06, bin_id: e.bin['TC064'] }));
    expect([deLaura.status, deLaura.code, (deLaura.body?.['dueno'] as { nombre: string }).nombre]).toEqual([409, 'NIVEL_DE_OTRO', 'Pedro']);
    const dePedro = await rechazo(contar(folio, U.pedro, e.p['a'], 3, { aisle_id: tc06, bin_id: e.bin['TC062'] }));
    expect([dePedro.code, (dePedro.body?.['dueno'] as { nombre: string }).nombre]).toEqual(['NIVEL_DE_OTRO', 'Laura']);
    expect(await trx('commercial.inventory_count_scan_log').where({ count_id: folio })).toHaveLength(0);

    // Cada quien en lo suyo, sí.
    expect((await contar(folio, U.pedro, e.p['a'], 3, { aisle_id: tc06, bin_id: e.bin['TC064'] }))['bin_id']).toBe(e.bin['TC064']);
    expect((await contar(folio, U.laura, e.p['a'], 2, { aisle_id: tc06, bin_id: e.bin['TC061'] }))['bin_id']).toBe(e.bin['TC061']);
    // CONTROL: TC07 no está partido; Juan captura en su único nivel sin restricción nueva.
    expect((await contar(folio, U.juan, e.p['a'], 1, { aisle_id: e.rack['TC07'], bin_id: e.bin['TC071'] }))['bin_id']).toBe(e.bin['TC071']);
  });

  it('⭐ cierre por partes: Pedro cierra SOLO los suyos (409 con su lista), el anaquel sigue de Laura; Laura cierra y el anaquel se cierra entero', async () => {
    const e = await escenario(['a']);
    const folio = await abrir(e.wh);
    await todoTomado(folio);
    await cola(U.pedro).takeNext(folio);
    const tc06 = e.rack['TC06'];

    const falta = await rechazo(cerrar(folio, U.pedro, { aisle_id: tc06, niveles_vacios: [] }));
    expect([falta.status, falta.code, codes(falta.body?.['niveles'] as { code: string }[])]).toEqual([409, 'NIVELES_SIN_DECLARAR', ['TC064', 'TC065']]);
    // ⛔ Declarar vacío un nivel de Laura no le toca a Pedro.
    expect((await rechazo(cerrar(folio, U.pedro, { aisle_id: tc06, niveles_vacios: [e.bin['TC061']] }))).code).toBe('NIVEL_DE_OTRO');

    // Laura cuenta sus tres niveles mientras tanto.
    for (const b of ['TC061', 'TC062', 'TC063']) await contar(folio, U.laura, e.p['a'], 1, { aisle_id: tc06, bin_id: e.bin[b] });

    await contar(folio, U.pedro, e.p['a'], 3, { aisle_id: tc06, bin_id: e.bin['TC064'] });
    const parte = await cerrar(folio, U.pedro, { aisle_id: tc06, niveles_vacios: [e.bin['TC065']] });
    expect(parte.cerrado.mi_parte).toMatchObject({ niveles: { total: 2, contados: 1, vacios: 1 }, paso_a: null });
    expect(parte.cerrado.mi_parte?.sigue_contando.map((s) => s.nombre)).toEqual(['Laura']);
    expect((await estadoRack(folio, tc06)).status).toBe('taken');
    expect((await estadoRack(folio, tc06)).holder_id).toBe(U.laura);
    // Ya no queda qué partir (TC06 sin pendientes, TC07 tiene un nivel): Pedro pasa a recontador.
    expect(parte.siguiente.estado).toBe('recontador');

    // Laura cierra: nadie más tiene niveles abiertos → el anaquel se cierra ENTERO por el camino normal.
    const fin = await cerrar(folio, U.laura, { aisle_id: tc06, niveles_vacios: [] });
    expect(fin.cerrado.mi_parte).toBeUndefined();
    expect(fin.cerrado.niveles).toEqual({ total: 5, contados: 4, vacios: 1 });
    expect((await estadoRack(folio, tc06)).status).toBe('done');
  });

  it('⭐ si la dueña termina primero, el anaquel PASA a quien sigue; ella recibe su siguiente y él cierra el anaquel entero', async () => {
    const e = await escenario(['a']);
    const folio = await abrir(e.wh);
    await todoTomado(folio);
    await cola(U.pedro).takeNext(folio);
    const tc06 = e.rack['TC06'];
    for (const b of ['TC061', 'TC062']) await contar(folio, U.laura, e.p['a'], 1, { aisle_id: tc06, bin_id: e.bin[b] });
    const laura = await cerrar(folio, U.laura, { aisle_id: tc06, niveles_vacios: [e.bin['TC063']] });
    expect(laura.cerrado.mi_parte?.paso_a).toEqual({ user_id: U.pedro, nombre: 'Pedro' });
    const st = await estadoRack(folio, tc06);
    expect([st.status, st.holder_id]).toEqual(['taken', U.pedro]);
    // Laura no se queda con el anaquel: recibe trabajo nuevo (aquí, partir lo de Pedro: 2 pendientes → el 5).
    expect([laura.siguiente.estado, codes(laura.siguiente.ayuda?.mis_niveles)]).toEqual(['ayuda', ['TC065']]);

    // Pedro ya tiene el anaquel: su «Dame el siguiente» se lo devuelve.
    expect((await cola(U.pedro).takeNext(folio)).estado).toBe('ya_era_tuyo');
    await contar(folio, U.pedro, e.p['a'], 2, { aisle_id: tc06, bin_id: e.bin['TC064'] });
    // ⛔ Pedro no puede cerrar el anaquel mientras Laura tiene el 5 abierto: cierra su parte y pasa a ella.
    const ped = await cerrar(folio, U.pedro, { aisle_id: tc06, niveles_vacios: [] });
    expect(ped.cerrado.mi_parte?.paso_a?.nombre).toBe('Laura');
    await contar(folio, U.laura, e.p['a'], 1, { aisle_id: tc06, bin_id: e.bin['TC065'] });
    const fin = await cerrar(folio, U.laura, { aisle_id: tc06, niveles_vacios: [] });
    expect(fin.cerrado.mi_parte).toBeUndefined();
    expect((await estadoRack(folio, tc06)).status).toBe('done');
  });

  it('⛔ segregación: quien ayudó en el primer conteo no recibe el segundo de ese anaquel (ni entero ni como ayuda); la dueña tampoco', async () => {
    const e = await escenario(['a']);
    const folio = await abrir(e.wh, true);
    await todoTomado(folio);
    await cola(U.pedro).takeNext(folio);
    const tc06 = e.rack['TC06'];
    await contar(folio, U.pedro, e.p['a'], 1, { aisle_id: tc06, bin_id: e.bin['TC064'] });
    // Laura ya visitó los suyos (uno con captura); si no, al cerrar Pedro la cola le daría el nivel 3.
    await contar(folio, U.laura, e.p['a'], 1, { aisle_id: tc06, bin_id: e.bin['TC061'] });
    await contar(folio, U.laura, e.p['a'], 1, { aisle_id: tc06, bin_id: e.bin['TC062'] });
    await contar(folio, U.laura, e.p['a'], 1, { aisle_id: tc06, bin_id: e.bin['TC063'] });
    await cerrar(folio, U.pedro, { aisle_id: tc06, niveles_vacios: [e.bin['TC065']] });
    const fin = await cerrar(folio, U.laura, { aisle_id: tc06, niveles_vacios: [] });
    // El segundo conteo de TC06 nació libre, y NO le cae a Laura (lo contó) ...
    expect((await estadoRack(folio, tc06, 2)).status).toBe('free');
    expect(fin.siguiente.rack?.code ?? null).not.toBe('TC06');
    // ... ni a Pedro (ayudó).
    const p = await cola(U.pedro).takeNext(folio);
    expect(p.rack?.code ?? null).not.toBe('TC06');
    // Beto sí lo recibe; y Pedro, libre, no puede ayudarle ahí.
    expect((await cola(U.beto).takeNext(folio)).rack).toMatchObject({ code: 'TC06', pass: 2 });
    // TC06 vuelta 2 tiene 5 pendientes, pero ni Pedro ni Laura pueden ayudar ahí.
    expect((await cola(U.pedro).takeNext(folio)).estado).toBe('recontador');
    expect((await cola(U.laura).takeNext(folio)).estado).toBe('recontador');
    const st2 = await estadoRack(folio, tc06, 2);
    expect((st2.held_by as string[]).includes(U.pedro)).toBe(false);
    expect(await trx('commercial.inventory_count_level_owner').where({ count_id: folio, pass: 2 })).toHaveLength(0);
  });
});
