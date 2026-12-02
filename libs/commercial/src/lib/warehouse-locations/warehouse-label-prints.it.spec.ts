/**
 * `[ICR.Z.P2]` Prueba de INTEGRACIÓN de «qué etiquetas de nivel ya se imprimieron»: el servicio real contra
 * Postgres real, con el payload que manda la pantalla (`{ warehouse_id, bin_ids, paper }`) — regla 13.
 *
 * ⛔ Sólo corre con `TP_IT_DB` apuntando a una base LOCAL que NO sea prod (se compara el
 * `system_identifier`). Sin la variable se salta y lo DICE. Todo dentro de una transacción que se revierte.
 */
import { createRequire } from 'node:module';
import { resolve as resolvePath } from 'node:path';
import knexFactory, { type Knex } from 'knex';
import { WarehouseLabelPrintsService } from './warehouse-label-prints.service';

const URL = process.env.TP_IT_DB ?? '';
const PROD_SYSTEM_ID = '7688376744939610156';
const M = '00000000-0000-0000-0000-00000000d01c';
const USER = '00000000-0000-0000-0000-00000000b301';
const MIG = (f: string) => `../../../../../database/migrations-newdb/${f}`;
const MIGS = {
  ub1: MIG('20261008012049_ub1_ubicaciones_catalogo.js'),
  ub2: MIG('20261008040747_ub2_ubicaciones_captura_masiva.js'),
  ub3: MIG('20261010030108_ub3_ubicaciones_asignaciones.js'),
  p2: MIG('20261202071937_icr_z_p2_etiquetas_de_nivel_impresas.js'),
};
async function migUp(rel: string, trx: Knex.Transaction): Promise<void> {
  const m = createRequire(__filename)(resolvePath(__dirname, rel)) as { up: (k: Knex) => Promise<void> };
  await m.up(trx);
}

const local = /@(localhost|127\.0\.0\.1):\d+\//.test(URL);
const suite = URL && local ? describe : describe.skip;
if (!URL) console.log('[ICR.Z.P2] NO MEDIDO: sin TP_IT_DB la prueba de integración de etiquetas impresas no corre.');

/** El código SQLSTATE de lo que falló dentro de un SAVEPOINT; `null` si NO falló. */
async function falla(trx: Knex.Transaction, fn: (sp: Knex.Transaction) => Promise<unknown>): Promise<string | null> {
  try {
    await trx.transaction(async (sp) => { await fn(sp); });
    return null;
  } catch (e) {
    return (e as { code?: string }).code ?? 'sin-codigo';
  }
}

const status = async (p: Promise<unknown>): Promise<number | 'ok'> => {
  try { await p; return 'ok'; } catch (e) { return (e as { getStatus?: () => number }).getStatus?.() ?? -1; }
};

suite('[ICR.Z.P2] Etiquetas de nivel impresas, contra Postgres real (transacción revertida)', () => {
  let knex: Knex;
  let trx: Knex.Transaction;
  let svc: WarehouseLabelPrintsService;
  const ids: Record<string, string> = {};

  const nuevoSvc = (t: Knex.Transaction) => {
    const tk = { run: <T>(fn: (x: Knex.Transaction) => Promise<T>) => t.transaction((sp) => fn(sp)) };
    const tenantCtx = { requireTenantId: () => M, get: () => ({ tenantId: M, userId: USER }) };
    const scope = { warehouseIds: async () => null, current: async () => ({}), canWrite: () => false };
    return new WarehouseLabelPrintsService(tk as never, tenantCtx as never, scope as never);
  };

  beforeAll(async () => {
    knex = knexFactory({ client: 'pg', connection: URL, pool: { min: 1, max: 1 } });
    const { rows } = await knex.raw('SELECT system_identifier::text AS id FROM pg_control_system()');
    if (rows[0].id === PROD_SYSTEM_ID) throw new Error('TP_IT_DB es PRODUCCIÓN. Me niego.');
    trx = await knex.transaction();
    await trx.raw(`SELECT set_config('app.tenant_id', ?, true)`, [M]);
    if (!(await trx.schema.withSchema('commercial').hasColumn('warehouse_bins', 'familia'))) await migUp(MIGS.ub1, trx);
    const existe = async (obj: string) => !!(await trx.raw('SELECT to_regclass(?) AS r', [obj])).rows[0].r;
    if (!(await existe('commercial.location_capture_batches'))) await migUp(MIGS.ub2, trx);
    if (!(await existe('commercial.bin_assignments'))) await migUp(MIGS.ub3, trx);
    await migUp(MIGS.p2, trx);
    await migUp(MIGS.p2, trx); // idempotente: la segunda corrida no falla

    const [w] = await trx('commercial.warehouses').insert({ tenant_id: M, code: 'P2-97', name: 'P2IT Yurécuaro', kepler_code: '97' }).returning('id');
    const [otro] = await trx('commercial.warehouses').insert({ tenant_id: M, code: 'P2-96', name: 'P2IT otro', kepler_code: '96' }).returning('id');
    ids['w'] = w.id;
    ids['otro'] = otro.id;
    const nivel = (wh: string, code: string) => ({
      tenant_id: M, warehouse_id: wh, code, familia: 'ubicacion', zona: code[0], pasillo: code[1], rack: Number(code.slice(2, 4)), nivel: Number(code.slice(4)), estado: 'activa',
    });
    const filas = await trx('commercial.warehouse_bins')
      .insert([nivel(w.id, 'TC061'), nivel(w.id, 'TC062'), nivel(w.id, 'TC063'), nivel(otro.id, 'TC061')])
      .returning(['id', 'code', 'warehouse_id']);
    for (const f of filas as Array<{ id: string; code: string; warehouse_id: string }>) ids[f.warehouse_id === otro.id ? `otro:${f.code}` : f.code] = f.id;
    svc = nuevoSvc(trx);
  }, 120_000);

  afterAll(async () => {
    if (trx && !trx.isCompleted()) await trx.rollback();
    if (knex) await knex.destroy();
  });

  it('⭐ sin nada impreso: medido y vacío (no «no medido»)', async () => {
    const r = await svc.list(ids['w']);
    expect(r).toEqual({ medido: true, warehouse_id: ids['w'], impresas: [] });
  });

  it('⭐ el payload de la pantalla anota quién, cuándo y cuáles; la lectura lo devuelve', async () => {
    const r = await svc.register({ warehouse_id: ids['w'], bin_ids: [ids['TC061'], ids['TC062']], paper: 'rollo_55x25' });
    expect(r.anotadas).toBe(2);
    expect(r.ignoradas).toBe(0);
    const filas = await trx('commercial.warehouse_bin_label_prints').where({ print_batch_id: r.print_batch_id }).select('code', 'paper', 'printed_by', 'tenant_id', 'created_by');
    expect(filas.map((f: { code: string }) => f.code).sort()).toEqual(['TC061', 'TC062']);
    expect(filas.every((f: { paper: string; printed_by: string; tenant_id: string; created_by: string }) =>
      f.paper === 'rollo_55x25' && f.printed_by === USER && f.created_by === USER && f.tenant_id === M)).toBe(true);
    const l = await svc.list(ids['w']);
    if (!l.medido) throw new Error('debía estar medido');
    expect(l.impresas.map((x) => x.bin_id).sort()).toEqual([ids['TC061'], ids['TC062']].sort());
    expect(l.impresas.every((x) => x.veces === 1 && !!x.ultima_por)).toBe(true);
  });

  it('⭐ reimprimir suma una vez más; el nivel que nunca salió sigue fuera de la lista', async () => {
    await svc.register({ warehouse_id: ids['w'], bin_ids: [ids['TC061']], paper: 'carta_30' });
    const l = await svc.list(ids['w']);
    if (!l.medido) throw new Error('debía estar medido');
    expect(l.impresas.find((x) => x.bin_id === ids['TC061'])?.veces).toBe(2);
    expect(l.impresas.find((x) => x.bin_id === ids['TC063'])).toBeUndefined();
  });

  it('⛔ NEGATIVA: un nivel de OTRA sucursal no se anota en ésta (se cuenta como ignorado)', async () => {
    const r = await svc.register({ warehouse_id: ids['w'], bin_ids: [ids['otro:TC061'], ids['TC063']], paper: 'rollo_60x29' });
    expect(r).toMatchObject({ anotadas: 1, ignoradas: 1 });
    const l = await svc.list(ids['otro']);
    expect(l).toEqual({ medido: true, warehouse_id: ids['otro'], impresas: [] });
  });

  it('⛔ NEGATIVA: papel inventado, lista vacía o id basura → 400; la base no recibe nada', async () => {
    const antes = Number((await trx('commercial.warehouse_bin_label_prints').count('* as n'))[0].n);
    expect(await status(svc.register({ warehouse_id: ids['w'], bin_ids: [ids['TC061']], paper: 'a4' as never }))).toBe(400);
    expect(await status(svc.register({ warehouse_id: ids['w'], bin_ids: [], paper: 'rollo_55x25' }))).toBe(400);
    expect(await status(svc.register({ warehouse_id: ids['w'], bin_ids: ['TC061'], paper: 'rollo_55x25' }))).toBe(400);
    expect(Number((await trx('commercial.warehouse_bin_label_prints').count('* as n'))[0].n)).toBe(antes);
  });

  it('⛔ NEGATIVA: la BASE rechaza papel NULL o desconocido y un nivel de otro almacén (aunque el servicio se equivoque)', async () => {
    const fila = (extra: Record<string, unknown>) => ({
      tenant_id: M, warehouse_id: ids['w'], bin_id: ids['TC061'], code: 'TC061', paper: 'rollo_55x25', print_batch_id: ids['w'],
      printed_by: USER, printed_by_name: 'P2IT', created_by: USER, updated_by: USER, ...extra,
    });
    expect(await falla(trx, (sp) => sp('commercial.warehouse_bin_label_prints').insert(fila({ paper: null })))).toBe('23502');
    expect(await falla(trx, (sp) => sp('commercial.warehouse_bin_label_prints').insert(fila({ paper: 'a4' })))).toBe('23514');
    expect(await falla(trx, (sp) => sp('commercial.warehouse_bin_label_prints').insert(fila({ bin_id: ids['otro:TC061'] })))).toBe('23503');
    expect(await falla(trx, (sp) => sp('commercial.warehouse_bin_label_prints').insert(fila({ code: '  ' })))).toBe('23514');
    expect(await falla(trx, (sp) => sp('commercial.warehouse_bin_label_prints').insert(fila({})))).toBeNull();
  });

  it('⭐ sin la tabla (migración sin aplicar): leer dice NO MEDIDO y anotar da 503, nunca «ninguna impresa»', async () => {
    let lectura: unknown = null;
    let anotar: number | 'ok' | null = null;
    await falla(trx, async (sp) => {
      await sp.raw('DROP TABLE commercial.warehouse_bin_label_prints');
      const s2 = nuevoSvc(sp);
      lectura = await s2.list(ids['w']);
      anotar = await status(s2.register({ warehouse_id: ids['w'], bin_ids: [ids['TC061']], paper: 'rollo_55x25' }));
      throw new Error('revertir el DROP');
    });
    expect(lectura).toMatchObject({ medido: false, warehouse_id: ids['w'] });
    expect(anotar).toBe(503);
    // La tabla volvió (el DROP se revirtió con el savepoint).
    expect((await trx.raw(`SELECT to_regclass('commercial.warehouse_bin_label_prints') AS t`)).rows[0].t).not.toBeNull();
  });

  it('⭐ RLS habilitado y forzado; sin DELETE para la app si el rol existe', async () => {
    const { rows } = await trx.raw(`SELECT c.relrowsecurity AS on, c.relforcerowsecurity AS forced FROM pg_class c
      JOIN pg_namespace n ON n.oid = c.relnamespace WHERE n.nspname = 'commercial' AND c.relname = 'warehouse_bin_label_prints'`);
    expect(rows[0]).toEqual({ on: true, forced: true });
    const rol = (await trx.raw(`SELECT 1 FROM pg_roles WHERE rolname = 'app_runtime'`)).rows.length;
    if (rol) {
      const p = (await trx.raw(`SELECT has_table_privilege('app_runtime', 'commercial.warehouse_bin_label_prints', 'DELETE') AS d`)).rows[0].d;
      expect(p).toBe(false);
    }
  });
});
