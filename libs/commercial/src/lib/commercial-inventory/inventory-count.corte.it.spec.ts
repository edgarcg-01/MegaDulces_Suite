/**
 * ⭐⭐ `[ICR.Z0.1]` + `[ICR.Z0.4]` — **La foto del corte y el acta**, contra Postgres real
 * (etapas 1–3 del plan `FASE_ICR_PLAN_CUADRE_A_CERO.md`; reglas 12 y 13).
 *
 * Fija:
 *  1. Un folio TOTAL se siembra del libro con negativos (`analytics.v_inventory_count_book`): el
 *     negativo ENTRA con su teórico negativo, con o sin ubicación; guarda la hora de corte
 *     (`cut_at`, la misma transacción que la foto) y el capitán.
 *  2. ⛔ NEGATIVA: un folio CÍCLICO sigue sembrándose de la hermana (`v_erp_stock_on_hand`): el
 *     negativo NO entra, no hay hora de corte y no admite capitán.
 *  3. ⛔ NEGATIVA: sin la vista del libro, un folio total NO se abre (y no deja nada escrito).
 *  4. El acta de corte (`InventoryCutActService.getCutAct`) devuelve sus cuatro secciones medidas:
 *     último antes / primero después por tipo y caja, tránsito saliente sin recibir, y el
 *     documento con fecha anterior capturado después. Y un cíclico no tiene acta (409).
 *
 * ⛔ Sólo corre con `TP_IT_DB` apuntando a una base LOCAL (se compara el `system_identifier` contra
 * prod). TODO en UNA transacción que se revierte: lo que crea desaparece entero. Las vistas del
 * corte se crean dentro de esa transacción con el SELECT de su migración (`libro-del-corte.arnes-it`).
 */
import { createRequire } from 'node:module';
import { resolve as resolvePath } from 'node:path';
import knexFactory, { type Knex } from 'knex';
import { InventoryCountService, type OpenCountDto } from './inventory-count.service';
import { InventoryCutActService } from './inventory-cut-act.service';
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
if (!URL) console.log('[ICR.Z0] NO MEDIDO: sin TP_IT_DB la foto del corte y el acta no se ejercen contra base real.');

interface ProdDef {
  key: string;
  /** Existencia en Kepler (`kdil`). `null`/ausente = sin fila. */
  erp?: number | null;
  ubicado?: boolean;
}

interface Esc {
  wh: string;
  kc: string;
  p: Record<string, string>;
}

interface Rechazo {
  status: number;
  message: string;
}

suite('[ICR.Z0] Foto del corte con negativos y acta de corte, contra Postgres real (transacción revertida)', () => {
  let knex: Knex;
  let trx: Knex.Transaction;
  let marca = '';
  let sup = '';
  let capitan = '';
  let n = 0;
  const sufijo = () => `${(++n).toString(36)}${Math.random().toString(36).slice(2, 6)}`.toUpperCase();

  const tkDe = (base: () => Knex.Transaction) => ({
    run: <T>(fn: (t: Knex.Transaction) => Promise<T>) => base().transaction((sp) => fn(sp)),
  });
  /** El servicio REAL como `sup`; `base` permite correrlo dentro de un savepoint de la prueba. */
  const svc = (base: () => Knex.Transaction = () => trx) => {
    const ctx = { requireTenantId: () => M, get: () => ({ tenantId: M, userId: sup, username: 'icr-z0-it' }) };
    const monitor = { emitFolioEvent: () => undefined };
    return new InventoryCountService(tkDe(base) as never, ctx as never, monitor as never);
  };
  const acta = () => new InventoryCutActService(tkDe(() => trx) as never);

  async function rechazo(p: Promise<unknown>): Promise<Rechazo> {
    let err: unknown = null;
    try {
      await p;
    } catch (e) {
      err = e ?? new Error('rechazo sin error');
    }
    if (!err) throw new Error('Se esperaba un rechazo y la llamada PASÓ.');
    const x = err as { getStatus?: () => number; message?: string };
    return { status: typeof x.getStatus === 'function' ? x.getStatus() : -1, message: String(x.message ?? err) };
  }

  async function persona(corto: string): Promise<string> {
    const [u] = await trx('identity.users')
      .insert({ tenant_id: M, username: `icrz0_${corto}_${sufijo().toLowerCase()}`, nombre: `ICR.Z0 ${corto}`, password_hash: 'x', role_name: 'admin' })
      .returning('id');
    return u.id as string;
  }

  async function escenario(prods: ProdDef[], kc?: string): Promise<Esc> {
    const s = sufijo();
    const clave = kc ?? `IZ${s}`;
    const [w] = await trx('commercial.warehouses')
      .insert({ tenant_id: M, code: `ICZ0-${s}`, name: `ICR.Z0 almacén ${s}`, kepler_code: clave })
      .returning('id');
    const e: Esc = { wh: w.id as string, kc: clave, p: {} };
    let bin: string | null = null;
    for (const [i, def] of prods.entries()) {
      const sku = `Z${s}${i}`.slice(0, 20);
      const [p] = await trx('catalog.products')
        .insert({ tenant_id: M, brand_id: marca, nombre: `ICR.Z0 ${def.key} ${s}`, sku })
        .returning('id');
      e.p[def.key] = p.id as string;
      if (def.erp !== undefined && def.erp !== null) {
        await trx('kepler_ods.kdil').insert({
          sucursal: clave, c1: clave, c2: 0, c3: sku, c4: def.erp, c8: 0, c9: 0, c6: trx.fn.now(), c7: trx.fn.now(),
        });
      }
      if (def.ubicado) {
        if (!bin) {
          const [b] = await trx('commercial.warehouse_bins')
            .insert({ tenant_id: M, warehouse_id: e.wh, code: 'BA991', familia: 'ubicacion', zona: 'B', pasillo: 'A', rack: 99, nivel: 1, estado: 'activa' })
            .returning('id');
          bin = b.id as string;
        }
        await trx('commercial.bin_assignments').insert({
          tenant_id: M, warehouse_id: e.wh, product_id: p.id, bin_id: bin, presentacion: 1, papel: 'exhibicion_tienda',
        });
      }
    }
    return e;
  }

  const abrir = (e: Esc, extra: Partial<OpenCountDto> = {}, base?: () => Knex.Transaction) =>
    svc(base).openCount({ warehouse_id: e.wh, recount_threshold_pct: 0, recount_threshold_ack: true, ...extra });

  async function renglones(folio: string): Promise<Record<string, { expected_qty: string; unit_factor: string | null; unit_source: string | null }>> {
    const filas = (await trx('commercial.inventory_count_items').where({ count_id: folio }).select('product_id', 'expected_qty', 'unit_factor', 'unit_source')) as {
      product_id: string; expected_qty: string; unit_factor: string | null; unit_source: string | null;
    }[];
    return Object.fromEntries(filas.map((f) => [f.product_id, f]));
  }
  const num = (v: unknown) => (v == null ? null : Number(v));

  beforeAll(async () => {
    knex = knexFactory({ client: 'pg', connection: URL, pool: { min: 1, max: 1 } });
    const { rows } = await knex.raw('SELECT system_identifier::text AS sid FROM pg_control_system()');
    if (rows[0].sid === PROD_SYSTEM_ID) throw new Error('⛔ TP_IT_DB apunta a PRODUCCIÓN. Abortado.');
    trx = await knex.transaction();
    await trx.raw(`SELECT set_config('app.tenant_id', ?, true)`, [M]);

    const ex = async (o: string) => !!(await trx.raw(`SELECT to_regclass(?) AS r`, [o])).rows[0].r;
    const col = async (s: string, t: string, c: string) =>
      (await trx.raw(`SELECT 1 FROM information_schema.columns WHERE table_schema = ? AND table_name = ? AND column_name = ?`, [s, t, c])).rows.length > 0;
    if (!(await ex('commercial.v_product_bin_location'))) await migUp(MIG('20261127150434_icr_c0_v_product_bin_location.js'), trx);
    if (!(await col('commercial', 'inventory_counts', 'cut_at'))) await migUp(MIG('20261202000453_icr_z0_corte_y_capitan_del_folio_total.js'), trx);
    const creado = await asegurarVistasDelCorte(trx);
    if (creado.length) console.log(`[ICR.Z0] creado dentro de la transacción (se revierte): ${creado.join(', ')}`);

    sup = await persona('sup');
    capitan = await persona('capitan');
    const [b] = await trx('catalog.brands').insert({ tenant_id: M, nombre: 'ICR.Z0 marca' }).returning('id');
    marca = b.id as string;
  }, 120_000);

  afterAll(async () => {
    if (trx && !trx.isCompleted()) await trx.rollback();
    if (knex) await knex.destroy();
  });

  // ═══════════════════════════════════════════════════════════════════════════════════════
  it('⭐ ICR.Z0.1 · un folio TOTAL siembra el libro con NEGATIVOS, y guarda hora de corte y capitán', async () => {
    const e = await escenario([
      { key: 'conStock', erp: 10 },
      { key: 'negativo', erp: -5 },
      { key: 'negUbicado', erp: -3, ubicado: true },
      { key: 'ceroUbicado', erp: 0, ubicado: true },
      { key: 'cero', erp: 0 },
      { key: 'nada', erp: null },
    ]);
    const r = await abrir(e, { type: 'full', captain_user_id: capitan });

    expect(r.stock_source).toBe('erp_libro');
    expect(r.expected_items).toBe(4);
    expect(r.expected_negative_items).toBe(2);
    expect(r.captain_user_id).toBe(capitan);
    expect(r.cut_at).toEqual(expect.any(String));

    const it = await renglones(r.id);
    expect(Object.keys(it).sort()).toEqual([e.p['conStock'], e.p['negativo'], e.p['negUbicado'], e.p['ceroUbicado']].sort());
    // ⭐ El negativo ENTRA con su signo, con o sin ubicación (K1).
    expect(num(it[e.p['negativo']].expected_qty)).toBe(-5);
    expect(num(it[e.p['negUbicado']].expected_qty)).toBe(-3);
    expect(num(it[e.p['conStock']].expected_qty)).toBe(10);
    expect(num(it[e.p['ceroUbicado']].expected_qty)).toBe(0);
    // La unidad viaja en la misma fila que la cantidad (ADR-057).
    expect(num(it[e.p['negativo']].unit_factor)).toBe(1);
    expect(it[e.p['negativo']].unit_source).toBe('kepler');
    // En cero y sin ubicación sigue fuera (lo da de alta submitCount si aparece).
    expect(it[e.p['cero']]).toBeUndefined();
    expect(it[e.p['nada']]).toBeUndefined();

    // La hora de corte es la MISMA transacción que la foto: now() de la apertura = started_at.
    const f = await trx('commercial.inventory_counts').where({ id: r.id }).first();
    expect(f.stock_source).toBe('erp_libro');
    expect(f.captain_user_id).toBe(capitan);
    expect(f.cut_at).not.toBeNull();
    expect(new Date(f.cut_at).getTime()).toBe(new Date(f.started_at).getTime());
  });

  it('⛔ NEGATIVA · un folio CÍCLICO sigue en la hermana: el negativo NO entra, sin corte y sin capitán', async () => {
    const e = await escenario([
      { key: 'conStock', erp: 7 },
      { key: 'negativo', erp: -4 },
    ]);
    const ids = [e.p['conStock'], e.p['negativo']];

    const conCapitan = await rechazo(abrir(e, { type: 'cycle', product_ids: ids, captain_user_id: capitan }));
    expect(conCapitan.status).toBe(400);
    expect(conCapitan.message).toMatch(/capitán es del inventario TOTAL/);

    const r = await abrir(e, { type: 'cycle', product_ids: ids });
    expect(r.stock_source).toBe('erp');
    expect(r.expected_negative_items).toBeNull();
    expect(r.cut_at).toBeNull();
    const it = await renglones(r.id);
    expect(Object.keys(it)).toEqual([e.p['conStock']]);
    expect(it[e.p['negativo']]).toBeUndefined();
    const f = await trx('commercial.inventory_counts').where({ id: r.id }).first();
    expect(f.cut_at).toBeNull();
    expect(f.captain_user_id).toBeNull();
  });

  it('⛔ NEGATIVA · sin el libro con negativos, un folio TOTAL NO se abre ni deja nada escrito', async () => {
    const e = await escenario([{ key: 'neg', erp: -2 }, { key: 'pos', erp: 3 }]);
    const MARCA = 'rollback-a-proposito';
    await trx
      .transaction(async (sp) => {
        await sp.raw('DROP VIEW analytics.v_inventory_count_book');
        const x = await rechazo(abrir(e, { type: 'full' }, () => sp));
        expect(x.status).toBe(409);
        expect(x.message).toMatch(/libro con negativos/);
        const folios = await sp('commercial.inventory_counts').where({ warehouse_id: e.wh }).select('id');
        expect(folios).toHaveLength(0);
        throw new Error(MARCA); // revierte el DROP
      })
      .catch((err: Error) => {
        if (err.message !== MARCA) throw err;
      });
    // CONTROL: con la vista de vuelta, el mismo almacén SÍ abre, y con su negativo.
    const r = await abrir(e, { type: 'full' });
    expect(r.expected_negative_items).toBe(1);
  });

  it('⛔ NEGATIVA · capitán que no existe → 400, y no se abre el folio', async () => {
    const e = await escenario([{ key: 'a', erp: 1 }]);
    const x = await rechazo(abrir(e, { type: 'full', captain_user_id: '00000000-0000-4000-8000-00000000beef' }));
    expect(x.status).toBe(400);
    expect(x.message).toMatch(/capitán elegido no existe/);
    expect(await trx('commercial.inventory_counts').where({ warehouse_id: e.wh }).select('id')).toHaveLength(0);
  });

  // ═══════════════════════════════════════════════════════════════════════════════════════
  it('⭐ ICR.Z0.4 · el acta de corte devuelve sus secciones medidas, a partir de la hora guardada', async () => {
    // Una contraparte con clave de dos dígitos (sólo así un embarque es TRASPASO a otra sucursal).
    let destinoKc = '';
    for (let i = 90; i <= 99 && !destinoKc; i++) {
      const ocupada = await trx('commercial.warehouses').where({ kepler_code: String(i) }).first('id');
      if (!ocupada) destinoKc = String(i);
    }
    expect(destinoKc).not.toBe('');
    const destino = await escenario([], destinoKc);
    const e = await escenario([{ key: 'a', erp: 5 }]);
    const r = await abrir(e, { type: 'full', captain_user_id: capitan });

    // La hora de corte en hora local, al minuto (la misma cuenta que hace el servicio).
    const { rows } = (await trx.raw(
      `SELECT to_char(cut_at AT TIME ZONE 'America/Mexico_City', 'YYYY-MM-DD HH24:MI') AS corte,
              to_char((cut_at AT TIME ZONE 'America/Mexico_City') - interval '10 minutes', 'HH24:MI') AS antes_hm,
              to_char((cut_at AT TIME ZONE 'America/Mexico_City') - interval '10 minutes', 'YYYY-MM-DD') AS antes_dia,
              to_char((cut_at AT TIME ZONE 'America/Mexico_City') + interval '10 minutes', 'HH24:MI') AS despues_hm,
              to_char((cut_at AT TIME ZONE 'America/Mexico_City') + interval '10 minutes', 'YYYY-MM-DD') AS despues_dia
         FROM commercial.inventory_counts WHERE id = ?`,
      [r.id],
    )) as { rows: { corte: string; antes_hm: string; antes_dia: string; despues_hm: string; despues_dia: string }[] };
    const t = rows[0];

    const doc = (o: { c2: string; c3: string; c4: number; c5: number; c6: string; c9: string; c68: string; c69: string; c10?: string }) =>
      trx('kepler_ods.kdm1').insert({ sucursal: e.kc, c1: e.kc, c43: '', c10: null, ...o });
    // Venta de la caja 1: una antes y una después del corte.
    await doc({ c2: 'U', c3: 'D', c4: 10, c5: 1, c6: '0000101', c9: t.antes_dia, c68: t.antes_dia, c69: t.antes_hm });
    await doc({ c2: 'U', c3: 'D', c4: 10, c5: 1, c6: '0000102', c9: t.despues_dia, c68: t.despues_dia, c69: t.despues_hm });
    // Embarque a la otra sucursal antes del corte, sin recepción: tránsito SALIENTE.
    const destCode = `TI${destinoKc}${sufijo()}`.slice(0, 20);
    await trx('analytics.transfer_dest_map').insert({ tenant_id: M, dest_code: destCode, dest_label: 'ICR.Z0 destino', warehouse_id: destino.wh, updated_at: trx.fn.now() });
    await doc({ c2: 'U', c3: 'D', c4: 41, c5: 2, c6: '0000201', c9: t.antes_dia, c68: t.antes_dia, c69: t.antes_hm, c10: destCode });
    // Orden de entrada con FECHA de hace 5 días, capturada después del corte: «tardío».
    const { rows: hace5 } = (await trx.raw(`SELECT to_char(CAST(? AS timestamp)::date - 5, 'YYYY-MM-DD') AS d`, [t.corte])) as { rows: { d: string }[] };
    await doc({ c2: 'X', c3: 'A', c4: 40, c5: 1, c6: '0000301', c9: hace5[0].d, c68: t.despues_dia, c69: t.despues_hm });

    const a = await acta().getCutAct(r.id);
    expect(a.folio).toBe(r.folio);
    expect(a.corte).toBe(t.corte);
    expect(a.corte_origen).toBe('corte');
    expect(a.captain_user_id).toBe(capitan);
    expect(a.captain_name).toBe('ICR.Z0 capitan');
    expect(a.kepler_code).toBe(e.kc);

    // Las cuatro secciones, MEDIDAS.
    expect(a.frescura.medido && a.antes_despues.medido && a.transito.medido && a.tardios.medido).toBe(true);
    if (!a.frescura.medido || !a.antes_despues.medido || !a.transito.medido || !a.tardios.medido) return;

    // La frescura mira 3 días: la venta de después cuenta; el tardío (fecha de hace 5 días) no.
    expect(a.frescura.filas[0].documentos_despues_del_corte).toBe(1);
    const venta = a.antes_despues.filas.find((f) => f.doc_class === 'venta' && f.serie === 1);
    expect(venta).toMatchObject({ doc_type: 'U-D-10', antes_doc: `${e.kc}UD1001-0000101`, despues_doc: `${e.kc}UD1001-0000102`, en_el_minuto_del_corte: 0 });
    expect(a.transito.filas).toHaveLength(1);
    expect(a.transito.filas[0]).toMatchObject({ sentido: 'saliente', origen: e.kc, destino: destinoKc, recepcion_folio: null });
    expect(a.tardios.filas.map((f) => f.doc_label)).toEqual([`${e.kc}XA4001-0000301`]);
  });

  it('⛔ NEGATIVA · un folio CÍCLICO no tiene acta de corte (409); un id que no existe, 404', async () => {
    const e = await escenario([{ key: 'a', erp: 2 }]);
    const r = await abrir(e, { type: 'cycle', product_ids: [e.p['a']] });
    const x = await rechazo(acta().getCutAct(r.id));
    expect(x.status).toBe(409);
    expect(x.message).toMatch(/inventario TOTAL/);
    const y = await rechazo(acta().getCutAct('00000000-0000-4000-8000-000000000000'));
    expect(y.status).toBe(404);
  });
});
