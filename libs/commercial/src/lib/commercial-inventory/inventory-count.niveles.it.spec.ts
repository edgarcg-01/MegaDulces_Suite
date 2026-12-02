/**
 * ⭐⭐ `[ICR.Z1.3]` + `[ICR.Z0.8]` **La captura lleva el nivel, el rack no se cierra con niveles sin
 * declarar, y el conteo completa el mapa** — contra Postgres real, en una transacción que se revierte
 * (el mismo arnés que `inventory-count.suma-por-defecto.it.spec.ts`).
 *
 * Edgar, 2026-12-02: *«primero se lee la etiqueta del rack con nivel, cuenta, termina y lee la
 * etiqueta del nivel 2, y cuenta, y así hasta terminar los niveles del rack»*.
 *
 *  1. `bin_id` válido queda en la bitácora; sin `aisle_id` el rack sale del nivel.
 *  2. ⛔ `bin_id` de OTRO rack → 409 `NIVEL_FUERA_DEL_RACK`; de un rack que la persona no tiene →
 *     409 `RACK_NO_ES_TUYO`.
 *  3. ⛔ CONTROL: sin `bin_id` todo funciona como hoy, y el nivel NO cambia el grano de la identidad
 *     (`add` en dos niveles suma; `replace` corrige la identidad entera).
 *  4. ⛔ El rack no se cierra con un nivel sin captura y sin declarar (409 `NIVELES_SIN_DECLARAR`, el
 *     rack sigue tuyo); un vacío con capturas es contradicción (409); con el vacío declarado cierra y
 *     queda la fila. Deshacer la única captura de un nivel lo vuelve pendiente. La pantalla vieja y el
 *     rack vacío entero (contrato de A) cierran como hoy. La tira de niveles sale en la cola.
 *  5. ⭐ El mapa: agrega lo encontrado donde no estaba (papel por zona, presentación de la escalera),
 *     no duplica, propone quitar lo no encontrado en un nivel medido (y en un rack contado sin
 *     niveles), y lo quita sólo cuando el supervisor aprueba por rack.
 *
 * ⛔ Sólo corre con `TP_IT_DB` apuntando a una base LOCAL que no sea prod. Sin la variable se salta y
 * lo DICE. Las migraciones que falten se aplican DENTRO de la transacción.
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
const MIG_NIVELES = '20261202005143_icr_z1_3_la_captura_lleva_el_nivel_y_el_mapa_se_completa.js';

async function migUp(rel: string, k: Knex): Promise<void> {
  const m = createRequire(__filename)(resolvePath(__dirname, rel)) as { up: (k: Knex) => Promise<void> };
  await m.up(k);
}

const local = /@(localhost|127\.0\.0\.1):\d+\//.test(URL);
const suite = URL && local ? describe : describe.skip;
if (!URL) console.log('[ICR.Z1.3] NO MEDIDO: sin TP_IT_DB el conteo por nivel no se ejerce contra base real.');

interface Rechazo { status: number; message: string; code: string | null; body: Record<string, unknown> | null }
interface Esc {
  wh: string;
  kc: string;
  /** Racks por código (`TC06`…) → `v_warehouse_racks.id`. */
  rack: Record<string, string>;
  /** Niveles por etiqueta (`TC061`…) → `warehouse_bins.id`. */
  bin: Record<string, string>;
  p: Record<string, string>;
}

suite('[ICR.Z1.3][ICR.Z0.8] la captura lleva el nivel y el conteo completa el mapa (Postgres real, transacción revertida)', () => {
  let knex: Knex;
  let trx: Knex.Transaction;
  let marca = '';
  const U: Record<'ana' | 'beto' | 'sup', string> = { ana: '', beto: '', sup: '' };
  let n = 0;
  const sufijo = () => `${(++n).toString(36)}${Math.random().toString(36).slice(2, 6)}`.toUpperCase();

  const tk = { run: <T>(fn: (t: Knex.Transaction) => Promise<T>) => trx.transaction((sp) => fn(sp)) };
  const ctx = (uid: string | null) => ({ requireTenantId: () => M, get: () => ({ tenantId: M, userId: uid, username: 'icr-z13' }) });
  const svc = (uid: string | null) => new InventoryCountService(tk as never, ctx(uid) as never, { emitFolioEvent: () => undefined } as never);
  const cola = (uid: string | null) => new InventoryRackQueueService(tk as never, ctx(uid) as never);
  const existe = async (obj: string) => !!(await trx.raw(`SELECT to_regclass(?) AS r`, [obj])).rows[0].r;
  const tieneColumna = async (t: string, c: string) =>
    (await trx.raw(`SELECT 1 FROM information_schema.columns WHERE table_schema = 'commercial' AND table_name = ? AND column_name = ?`, [t, c])).rows.length > 0;

  async function rechazo(p: Promise<unknown>): Promise<Rechazo> {
    let err: unknown = null;
    try { await p; } catch (e) { err = e ?? new Error('rechazo sin error'); }
    if (!err) throw new Error('Se esperaba un rechazo y la llamada PASÓ.');
    const x = err as { getStatus?: () => number; getResponse?: () => unknown; message?: string };
    const body = typeof x.getResponse === 'function' ? x.getResponse() : null;
    const obj = body && typeof body === 'object' ? (body as Record<string, unknown>) : null;
    return {
      status: typeof x.getStatus === 'function' ? x.getStatus() : -1,
      message: String(x.message ?? err),
      code: obj && typeof obj['code'] === 'string' ? (obj['code'] as string) : null,
      body: obj,
    };
  }

  async function persona(corto: string): Promise<string> {
    const [u] = await trx('identity.users')
      .insert({ tenant_id: M, username: `icrz13_${corto}_${sufijo().toLowerCase()}`, nombre: `ICR.Z13 ${corto}`, password_hash: 'x', role_name: 'admin' })
      .returning('id');
    return u.id as string;
  }

  /**
   * Un almacén con tres racks reales: `TC06` (tienda, niveles 1–3, el primero del recorrido), `BA01`
   * (bodega, niveles 1–2) y `TC07` (tienda, nivel 1). Productos con existencia en Kepler y su
   * escalera (`kdii`: base `PZA`, caja `CJA` de 12), salvo `sinFicha`.
   */
  async function escenario(prods: string[], sinFicha: string[] = []): Promise<Esc> {
    const s = sufijo();
    const kc = `IN${s}`.slice(0, 10);
    const [w] = await trx('commercial.warehouses')
      .insert({ tenant_id: M, code: `ICRN-${s}`, name: `ICR.Z13 almacén ${s}`, kepler_code: kc })
      .returning('id');
    const e: Esc = { wh: w.id as string, kc, rack: {}, bin: {}, p: {} };
    const ubic: [string, string, string, number, number, number][] = [
      // code, zona, pasillo, rack, nivel, pick_sequence
      ['TC061', 'T', 'C', 6, 1, 1], ['TC062', 'T', 'C', 6, 2, 2], ['TC063', 'T', 'C', 6, 3, 3],
      ['BA011', 'B', 'A', 1, 1, 10], ['BA012', 'B', 'A', 1, 2, 11],
      ['TC071', 'T', 'C', 7, 1, 20],
    ];
    for (const [code, zona, pasillo, rack, nivel, seq] of ubic) {
      const [b] = await trx('commercial.warehouse_bins')
        .insert({ tenant_id: M, warehouse_id: e.wh, code, familia: 'ubicacion', zona, pasillo, rack, nivel, estado: 'activa', pick_sequence: seq })
        .returning('id');
      e.bin[code] = b.id as string;
    }
    const racks = await trx('commercial.v_warehouse_racks').where({ warehouse_id: e.wh }).select('id', 'code');
    for (const r of racks as { id: string; code: string }[]) e.rack[r.code] = r.id;
    for (const [i, key] of prods.entries()) {
      const sku = `N${s}${i}`.slice(0, 20);
      const [p] = await trx('catalog.products').insert({ tenant_id: M, brand_id: marca, nombre: `ICR.Z13 ${key} ${s}`, sku }).returning('id');
      e.p[key] = p.id as string;
      await trx('kepler_ods.kdil').insert({ sucursal: kc, c1: kc, c2: 0, c3: sku, c4: 10, c8: 0, c9: 0, c6: trx.fn.now(), c7: trx.fn.now() });
      if (!sinFicha.includes(key))
        await trx('kepler_ods.kdii').insert({ sucursal: kc, c1: sku, c11: 'PZA', c80: 'CJA', c81: 12 });
    }
    return e;
  }

  const abrir = async (wh: string) =>
    (await svc(U.sup).openCount({ warehouse_id: wh, type: 'full', ritmo: 'trimestral', recount_threshold_pct: 0, recount_threshold_ack: true, blind_double_count: false } as never)).id as string;
  const contar = (folio: string, uid: string, p: string, quantity: number, extra: Partial<SubmitCountDto> = {}) =>
    svc(uid).submitCount(folio, { product_id: p, quantity, capture_kind: 'add', ...extra }) as Promise<Record<string, unknown>>;
  const cerrar = (folio: string, uid: string, dto: CerrarRackPedido) => cola(uid).finish(folio, dto);
  const renglon = (folio: string, p: string) => trx('commercial.inventory_count_items').where({ count_id: folio, product_id: p }).first();
  const estadoRack = (folio: string, aisle: string, pass = 1) =>
    trx('commercial.inventory_count_rack_state').where({ count_id: folio, aisle_id: aisle, pass }).first();
  const num = (v: unknown) => (v == null ? null : Number(v));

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
    if (!(await tieneColumna('inventory_count_scan_log', 'client_captured_at')) || !(await existe('commercial.inventory_count_needs_other_counter'))) await migUp(MIG(MIG_NIVELES), trx);
    await asegurarVistasDelCorte(trx);
    if (!(await existe('analytics.v_erp_unit_cost')))
      await trx.raw(`CREATE VIEW analytics.v_erp_unit_cost AS SELECT NULL::uuid AS tenant_id, NULL::uuid AS warehouse_id, NULL::uuid AS product_id, NULL::numeric AS costo_unitario WHERE false`);
    for (const k of Object.keys(U) as (keyof typeof U)[]) U[k] = await persona(k);
    const [b] = await trx('catalog.brands').insert({ tenant_id: M, nombre: 'ICR.Z13 marca' }).returning('id');
    marca = b.id as string;
  }, 120_000);

  afterAll(async () => {
    if (trx && !trx.isCompleted()) await trx.rollback();
    if (knex) await knex.destroy();
  });

  it('⭐ la cola entrega el rack con su TIRA de niveles (del mapa), y `bin_id` queda en la bitácora; sin `aisle_id` el rack sale del nivel', async () => {
    const e = await escenario(['a']);
    const folio = await abrir(e.wh);
    const t = await cola(U.ana).takeNext(folio);
    expect(t.rack?.code).toBe('TC06');
    expect(t.rack?.niveles?.map((x) => [x.code, x.nivel, x.estado])).toEqual([
      ['TC061', 1, 'pendiente'], ['TC062', 2, 'pendiente'], ['TC063', 3, 'pendiente'],
    ]);
    const r = await contar(folio, U.ana, e.p['a'], 5, { aisle_id: e.rack['TC06'], bin_id: e.bin['TC061'] });
    expect(r['bin_id']).toBe(e.bin['TC061']);
    // Sin `aisle_id`: el rack de la captura es el del nivel.
    const r2 = await contar(folio, U.ana, e.p['a'], 2, { bin_id: e.bin['TC062'] });
    expect(r2['aisle_id']).toBe(e.rack['TC06']);
    const log = await trx('commercial.inventory_count_scan_log').where({ count_id: folio }).orderBy('applied_at').select('bin_id', 'aisle_id');
    expect(log).toEqual([
      { bin_id: e.bin['TC061'], aisle_id: e.rack['TC06'] },
      { bin_id: e.bin['TC062'], aisle_id: e.rack['TC06'] },
    ]);
    const t2 = await cola(U.ana).takeNext(folio);
    expect(t2.rack?.niveles?.map((x) => x.estado)).toEqual(['contado', 'contado', 'pendiente']);
  });

  it('⛔ `bin_id` de otro rack → 409 NIVEL_FUERA_DEL_RACK; de un rack que no es tuyo → 409 RACK_NO_ES_TUYO; inválido → 400', async () => {
    const e = await escenario(['a']);
    const folio = await abrir(e.wh);
    await cola(U.ana).takeNext(folio); // Ana tiene TC06
    const otro = await rechazo(contar(folio, U.ana, e.p['a'], 1, { aisle_id: e.rack['TC06'], bin_id: e.bin['TC071'] }));
    expect([otro.status, otro.code]).toEqual([409, 'NIVEL_FUERA_DEL_RACK']);
    // Beto no tomó TC06: su captura con nivel de TC06 no entra.
    const ajeno = await rechazo(contar(folio, U.beto, e.p['a'], 1, { bin_id: e.bin['TC062'] }));
    expect([ajeno.status, ajeno.code]).toEqual([409, 'RACK_NO_ES_TUYO']);
    // Una ubicación de otro almacén tampoco.
    const e2 = await escenario(['z']);
    const fuera = await rechazo(contar(folio, U.ana, e.p['a'], 1, { bin_id: e2.bin['TC061'] }));
    expect([fuera.status, fuera.code]).toEqual([409, 'NIVEL_FUERA_DEL_RACK']);
    expect((await rechazo(contar(folio, U.ana, e.p['a'], 1, { bin_id: 'no-es-uuid' }))).status).toBe(400);
    // Nada de lo rechazado dejó fila.
    expect(Number((await trx('commercial.inventory_count_scan_log').where({ count_id: folio }).count<{ n: string }[]>('* as n'))[0].n)).toBe(0);
  });

  it('⛔ CONTROL: sin `bin_id` funciona como hoy, y el nivel NO es identidad: `add` en dos niveles suma, `replace` corrige la identidad entera', async () => {
    const e = await escenario(['a']);
    const folio = await abrir(e.wh);
    await cola(U.ana).takeNext(folio);
    const sin = await contar(folio, U.ana, e.p['a'], 4, { aisle_id: e.rack['TC06'] });
    expect(sin['bin_id']).toBeNull();
    await contar(folio, U.ana, e.p['a'], 5, { aisle_id: e.rack['TC06'], bin_id: e.bin['TC061'] });
    const tres = await contar(folio, U.ana, e.p['a'], 3, { aisle_id: e.rack['TC06'], bin_id: e.bin['TC062'] });
    expect(tres).toMatchObject({ capture_mode: 'summed', own_total: 12, own_parts: [4, 5, 3] });
    expect(num((await renglon(folio, e.p['a'])).count_1)).toBe(12);
    // «Corregir» en el nivel 3 deja la identidad (rack, persona, vuelta) en 7: el nivel no la parte.
    await contar(folio, U.ana, e.p['a'], 7, { aisle_id: e.rack['TC06'], bin_id: e.bin['TC063'], capture_kind: 'replace' });
    expect(num((await renglon(folio, e.p['a'])).count_1)).toBe(7);
  });

  it('⛔ el rack NO se cierra con un nivel sin visitar ni declarar; un vacío con capturas es contradicción; deshacer devuelve el nivel a pendiente; con el vacío declarado cierra y queda la fila', async () => {
    const e = await escenario(['a']);
    const folio = await abrir(e.wh);
    await cola(U.ana).takeNext(folio);
    const tc06 = e.rack['TC06'];
    await contar(folio, U.ana, e.p['a'], 5, { aisle_id: tc06, bin_id: e.bin['TC061'] });
    const c2 = await contar(folio, U.ana, e.p['a'], 2, { aisle_id: tc06, bin_id: e.bin['TC062'] });

    const falta = await rechazo(cerrar(folio, U.ana, { aisle_id: tc06, niveles_vacios: [] }));
    expect([falta.status, falta.code]).toEqual([409, 'NIVELES_SIN_DECLARAR']);
    expect((falta.body?.['niveles'] as { code: string }[]).map((x) => x.code)).toEqual(['TC063']);
    expect((await estadoRack(folio, tc06)).status).toBe('taken'); // sigue siendo suyo

    // La pantalla vieja (sin la lista) TAMBIÉN se frena si el rack ya tiene capturas con nivel.
    const viejaConNiveles = await rechazo(cerrar(folio, U.ana, { aisle_id: tc06 }));
    expect(viejaConNiveles.code).toBe('NIVELES_SIN_DECLARAR');

    const contra = await rechazo(cerrar(folio, U.ana, { aisle_id: tc06, niveles_vacios: [e.bin['TC061'], e.bin['TC063']] }));
    expect([contra.status, contra.code]).toEqual([409, 'NIVEL_VACIO_CON_CAPTURAS']);
    expect((await rechazo(cerrar(folio, U.ana, { aisle_id: tc06, niveles_vacios: [e.bin['TC071']] }))).status).toBe(400);

    // Deshacer la única captura del nivel 2 → el nivel 2 vuelve a pendiente.
    await svc(U.ana).submitCount(folio, { undo_of: String(c2['capture_uuid']), quantity: 0 });
    const tras = await rechazo(cerrar(folio, U.ana, { aisle_id: tc06, niveles_vacios: [e.bin['TC063']] }));
    expect((tras.body?.['niveles'] as { code: string }[]).map((x) => x.code)).toEqual(['TC062']);

    const ok = await cerrar(folio, U.ana, { aisle_id: tc06, niveles_vacios: [e.bin['TC062'], e.bin['TC063']] });
    expect(ok.cerrado).toMatchObject({ vacio: false, niveles: { total: 3, contados: 1, vacios: 2 } });
    expect((await estadoRack(folio, tc06)).status).toBe('done');
    const vacios = await trx('commercial.inventory_count_level_state').where({ count_id: folio }).orderBy('bin_id').select('aisle_id', 'pass', 'bin_id', 'empty', 'declared_by');
    expect(vacios).toHaveLength(2);
    expect(vacios.every((v: { aisle_id: string; pass: number; empty: boolean; declared_by: string }) => v.aisle_id === tc06 && Number(v.pass) === 1 && v.empty === true && v.declared_by === U.ana)).toBe(true);
    // El siguiente rack llega con su tira.
    expect(ok.siguiente.rack?.code).toBe('BA01');
    expect(ok.siguiente.rack?.niveles?.map((x) => x.code)).toEqual(['BA011', 'BA012']);
  });

  it('⛔ CONTROL: la pantalla vieja (sin lista, sin capturas con nivel) y el rack VACÍO entero (contrato de A) cierran como hoy', async () => {
    const e = await escenario(['a']);
    const folio = await abrir(e.wh);
    await cola(U.ana).takeNext(folio); // TC06
    await contar(folio, U.ana, e.p['a'], 3, { aisle_id: e.rack['TC06'] }); // sin nivel
    const vieja = await cerrar(folio, U.ana, { aisle_id: e.rack['TC06'] });
    expect(vieja.cerrado.niveles).toBeNull();
    expect(vieja.siguiente.rack?.code).toBe('BA01');
    const vacio = await cerrar(folio, U.ana, { aisle_id: e.rack['BA01'], vacio: true });
    expect(vacio.cerrado).toMatchObject({ vacio: true, niveles: null });
    expect((await estadoRack(folio, e.rack['BA01'])).closed_empty).toBe(true);
    expect(await trx('commercial.inventory_count_level_state').where({ count_id: folio })).toHaveLength(0);
  });

  it('⭐ el MAPA: agrega lo encontrado donde no estaba, no duplica, propone quitar lo no encontrado (nivel medido y rack sin niveles) y lo quita sólo al aprobar por rack', async () => {
    // a: asignado en TC061 y encontrado ahí (ya estaba) · b: asignado en TC062, no aparece (se propone quitar)
    // c: encontrado en TC063 sin asignar (exhibición) · d: encontrado en BA011 y BA012 (surtido fijo y reserva)
    // f: encontrado en TC061 sin ficha de Kepler (no se agrega, se dice) · g: asignado en TC071; TC07 se contó sin niveles y g no apareció
    const e = await escenario(['a', 'b', 'c', 'd', 'f', 'g'], ['f']);
    for (const [k, code] of [['a', 'TC061'], ['b', 'TC062'], ['g', 'TC071']] as const)
      await trx('commercial.bin_assignments').insert({ tenant_id: M, warehouse_id: e.wh, product_id: e.p[k], bin_id: e.bin[code], presentacion: 1, papel: 'exhibicion_tienda' });
    const folio = await abrir(e.wh);
    await cola(U.ana).takeNext(folio); // TC06
    const tc06 = e.rack['TC06'];
    await contar(folio, U.ana, e.p['a'], 4, { aisle_id: tc06, bin_id: e.bin['TC061'] });
    await contar(folio, U.ana, e.p['f'], 1, { aisle_id: tc06, bin_id: e.bin['TC061'] });
    await contar(folio, U.ana, e.p['a'], 2, { aisle_id: tc06, bin_id: e.bin['TC062'] }); // el nivel 2 se MIDIÓ (y b no está)
    await contar(folio, U.ana, e.p['c'], 6, { aisle_id: tc06, bin_id: e.bin['TC063'] });
    await cerrar(folio, U.ana, { aisle_id: tc06, niveles_vacios: [] });
    await contar(folio, U.ana, e.p['d'], 9, { aisle_id: e.rack['BA01'], bin_id: e.bin['BA011'] });
    await contar(folio, U.ana, e.p['d'], 2, { aisle_id: e.rack['BA01'], bin_id: e.bin['BA012'] });
    await cerrar(folio, U.ana, { aisle_id: e.rack['BA01'], niveles_vacios: [] });
    await cerrar(folio, U.ana, { aisle_id: e.rack['TC07'] }); // pantalla vieja: sin niveles, sin capturas

    const m = await cola(U.sup).mapa(folio);
    expect(m.puede_escribir).toBe(false);
    expect(m.motivo).toBe('MAPA_CONTEO_ABIERTO');
    expect(m.ya_estaban).toBe(1);
    expect(m.agregar.map((a) => [a.bin_code, a.product_id, a.papel, a.presentacion])).toEqual([
      ['BA011', e.p['d'], 'surtido_fijo', 1],
      ['BA012', e.p['d'], 'reserva_preferida', 1],
      ['TC062', e.p['a'], 'exhibicion_tienda', 1], // a también estaba en el nivel 2: se agrega ahí
      ['TC063', e.p['c'], 'exhibicion_tienda', 1],
    ]);
    expect(m.no_agregables.map((x) => [x.bin_code, x.product_id, x.motivo])).toEqual([['TC061', e.p['f'], 'sin_ficha_kepler']]);
    expect(m.quitar.map((g) => [g.rack_code, g.asignaciones.map((a) => [a.bin_code, a.product_id, a.medido])])).toEqual([
      ['TC06', [['TC062', e.p['b'], 'nivel']]],
      ['TC07', [['TC071', e.p['g'], 'rack']]],
    ]);

    // ⛔ Con el conteo abierto no se escribe nada en el mapa.
    const abierto = await rechazo(cola(U.sup).aplicarMapa(folio));
    expect([abierto.status, abierto.code]).toEqual([409, 'MAPA_CONTEO_ABIERTO']);
    await trx('commercial.inventory_counts').where({ id: folio }).update({ status: 'review' });

    const ap = await cola(U.sup).aplicarMapa(folio);
    expect(ap).toEqual({ agregadas: 4, ya_estaban: 1, no_agregables: 1 });
    const nuevas = await trx('commercial.bin_assignments').where({ origin_count_id: folio }).select('origin', 'created_by');
    expect(nuevas).toHaveLength(4);
    expect(nuevas.every((x: { origin: string; created_by: string }) => x.origin === 'encontrado_en_conteo' && x.created_by === U.sup)).toBe(true);
    // ⛔ No duplica: la segunda vez todo «ya estaba».
    expect(await cola(U.sup).aplicarMapa(folio)).toEqual({ agregadas: 0, ya_estaban: 5, no_agregables: 1 });
    expect(await trx('commercial.bin_assignments').where({ origin_count_id: folio })).toHaveLength(4);

    // ⛔ Proponer no es quitar: b y g siguen vivas hasta que el supervisor aprueba SU rack.
    const vivaB = () => trx('commercial.bin_assignments').where({ product_id: e.p['b'] }).first('deleted_at', 'deleted_by', 'removed_by_count_id');
    expect((await vivaB()).deleted_at).toBeNull();
    const q = await cola(U.sup).quitarDelMapa(folio, { aisle_id: tc06 });
    expect(q).toEqual({ quitadas: 1, siguen_propuestas: 0 });
    const b = await vivaB();
    expect(b.deleted_at).not.toBeNull();
    expect([b.deleted_by, b.removed_by_count_id]).toEqual([U.sup, folio]);
    expect((await trx('commercial.bin_assignments').where({ product_id: e.p['g'] }).first('deleted_at')).deleted_at).toBeNull();
    expect(await cola(U.sup).quitarDelMapa(folio, { aisle_id: tc06 })).toEqual({ quitadas: 0, siguen_propuestas: 0 });
    const despues = await cola(U.sup).mapa(folio);
    expect([despues.agregadas_por_este_folio, despues.quitadas_por_este_folio, despues.quitar.map((g) => g.rack_code)]).toEqual([4, 1, ['TC07']]);
  });

  it('⛔ el mapa sólo desde un folio TOTAL; un rack vacío entero propone quitar lo asignado ahí', async () => {
    const e = await escenario(['a']);
    await trx('commercial.bin_assignments').insert({ tenant_id: M, warehouse_id: e.wh, product_id: e.p['a'], bin_id: e.bin['TC063'], presentacion: 1, papel: 'exhibicion_tienda' });
    const folio = await abrir(e.wh);
    await cola(U.ana).takeNext(folio);
    await cerrar(folio, U.ana, { aisle_id: e.rack['TC06'], vacio: true });
    const m = await cola(U.sup).mapa(folio);
    expect(m.quitar.flatMap((g) => g.asignaciones.map((a) => [a.bin_code, a.medido]))).toEqual([['TC063', 'nivel']]);
    await trx('commercial.inventory_counts').where({ id: folio }).update({ type: 'cycle' });
    const ciclico = await rechazo(cola(U.sup).mapa(folio));
    expect([ciclico.status, ciclico.code]).toEqual([409, 'MAPA_SOLO_FOLIO_TOTAL']);
  });

  it('⛔ (simulación) «3 CJA» con el factor de relleno (1 por omisión) NO son 3 piezas: queda sin equivalencia; CONTROL: con factor 12 son 36', async () => {
    const e = await escenario(['a', 'b']);
    await trx('catalog.products').where({ id: e.p['a'] }).update({ unit_sale: 'PZA', unit_purchase: 'CJA', factor_purchase: null });
    await trx('catalog.products').where({ id: e.p['b'] }).update({ unit_sale: 'PZA', unit_purchase: 'CJA', factor_purchase: 12 });
    // `[ICR.Z0.3]` (enganche de L sobre N2) Un factor sólo convierte si está VERIFICADO: la ficha de
    // Kepler de «b» trae el testigo de costo (caja 120 = 12 × pieza 10). Sin él, el 12 del catálogo es
    // relleno y la captura queda sin equivalencia (lo prueba `inventory-count.mixta.it.spec.ts`).
    const { sku: skuB } = await trx('catalog.products').where({ id: e.p['b'] }).first('sku');
    await trx('kepler_ods.kdii').where({ c1: skuB }).update({ c77: '10', c78: 120 });
    // La vista del ERP publica display_box_factor = 1 cuando no resolvió el factor: el defecto lo tomaba.
    const erp = await trx.raw('SELECT display_box_factor::float8 AS f FROM analytics.v_erp_stock_on_hand WHERE product_id = ?', [e.p['a']]);
    expect(Number(erp.rows[0]?.f)).toBe(1);
    const folio = await abrir(e.wh);
    const a = await contar(folio, U.ana, e.p['a'], 3, { unit: 'CJA' });
    expect([a['unit_factor'], a['conversion_pendiente'], a['quantity_native']]).toEqual([null, true, 3]);
    expect((await renglon(folio, e.p['a'])).count_1_factor).toBeNull();
    const b = await contar(folio, U.ana, e.p['b'], 3, { unit: 'CJA' });
    expect([b['unit_factor'], b['conversion_pendiente'], b['quantity_native']]).toEqual([12, false, 36]);
  });

  it('⭐ (simulación) la cola le da el segundo conteo de un anaquel a quien contó el producto en el primero: NO se bloquea, queda «lo cuenta otro»; fuera de la cola sigue el 409', async () => {
    const e = await escenario(['a']);
    const folio = await abrir(e.wh);
    // Ana contó «a» en el primer conteo en TC07.
    await contar(folio, U.ana, e.p['a'], 4, { aisle_id: e.rack['TC07'] });
    // La cola le entrega a Ana el SEGUNDO conteo de TC06 (donde «a» también vive).
    await cola(U.ana).takeNext(folio);
    await trx('commercial.inventory_count_rack_state').where({ count_id: folio, aisle_id: e.rack['TC06'], pass: 1 })
      .update({ status: 'done', holder_id: null, held_by: trx.raw('ARRAY[?]::uuid[]', [U.beto]), finished_at: trx.fn.now(), finished_by: U.beto });
    await trx('commercial.inventory_count_rack_state').insert({ tenant_id: M, count_id: folio, aisle_id: e.rack['TC06'], pass: 2, status: 'taken', holder_id: U.ana, taken_at: trx.fn.now(), held_by: trx.raw('ARRAY[?]::uuid[]', [U.ana]) });
    const r = await contar(folio, U.ana, e.p['a'], 5, { aisle_id: e.rack['TC06'], bin_id: e.bin['TC062'], capture_pass: 2 });
    expect(r).toMatchObject({ ok: true, lo_cuenta_otro: true, slot: 'count_2', capture_uuid: null });
    expect(String(r['message'])).toContain('déjalo');
    expect(num((await renglon(folio, e.p['a'])).count_2)).toBeNull();
    expect(await trx('commercial.inventory_count_scan_log').where({ count_id: folio, slot: 'count_2' })).toHaveLength(0);
    // Reintento de la cola sin red: no duplica.
    await contar(folio, U.ana, e.p['a'], 5, { aisle_id: e.rack['TC06'], capture_pass: 2 });
    let lista = await cola(U.sup).loCuentaOtro(folio);
    expect(lista.map((x) => [x.rack_code, x.pass, x.bin_code, x.contado_por_otro])).toEqual([['TC06', 2, 'TC062', false]]);
    // ⛔ Fuera de la cola (TC07 en el segundo conteo no se lo dio nadie): el 409 de siempre.
    //    Y el segundo conteo de TC07 existe, pero lo tiene Beto: tampoco es de Ana.
    await trx('commercial.inventory_count_rack_state').insert({ tenant_id: M, count_id: folio, aisle_id: e.rack['TC07'], pass: 2, status: 'taken', holder_id: U.beto, taken_at: trx.fn.now(), held_by: trx.raw('ARRAY[?]::uuid[]', [U.beto]) });
    const fuera = await rechazo(contar(folio, U.ana, e.p['a'], 5, { aisle_id: e.rack['TC07'], capture_pass: 2 }));
    expect([fuera.status, fuera.code]).toEqual([409, 'SEGREGACION_POR_VUELTA']);
    // Cuando otra persona lo cuenta ahí, deja de estar pendiente.
    await trx('commercial.inventory_count_rack_state').where({ count_id: folio, aisle_id: e.rack['TC06'], pass: 2 }).update({ held_by: trx.raw('ARRAY[?, ?]::uuid[]', [U.ana, U.beto]) });
    await contar(folio, U.sup, e.p['a'], 5, { aisle_id: e.rack['TC06'], capture_pass: 2 });
    lista = await cola(U.sup).loCuentaOtro(folio);
    expect(lista[0].contado_por_otro).toBe(true);
  });

  it('⭐ la hora del TELÉFONO se guarda aparte de la llegada; una inválida no se guarda', async () => {
    const e = await escenario(['a']);
    const folio = await abrir(e.wh);
    const hace5 = new Date(Date.now() - 5 * 60_000).toISOString();
    await contar(folio, U.ana, e.p['a'], 1, { captured_at: hace5 });
    await contar(folio, U.ana, e.p['a'], 1, { captured_at: 'no-es-fecha' });
    const filas = await trx('commercial.inventory_count_scan_log').where({ count_id: folio }).orderBy('applied_at').select('client_captured_at');
    expect(new Date(filas[0].client_captured_at).toISOString()).toBe(hace5);
    expect(filas[1].client_captured_at).toBeNull();
  });
});
