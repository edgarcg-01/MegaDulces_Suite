/**
 * ⭐ `[ICR.PB.8]` **Equipos por pasillo** y `[ICR.PB.7]` **quien termina la bodega se suma a los pasillos** (Edgar,
 * 2026-12-18 y 2026-12-24) — contra Postgres real, en una transacción que se revierte (el arnés de `preconteo.it.spec.ts`).
 * Anexo de preconteo de bodega, §11, M2 y M3.
 *
 * El croquis: TA01, TA02, TB01, TB02 (venta) y BD01 (bodega). El recorrido empieza por el pasillo A.
 *
 * ⛔ Sólo corre con `TP_IT_DB` apuntando a una base LOCAL que no sea prod.
 */
import { createRequire } from 'node:module';
import { resolve as resolvePath } from 'node:path';
import { randomUUID } from 'node:crypto';
import knexFactory, { type Knex } from 'knex';
import { InventoryCountService } from './inventory-count.service';
import { BODEGA_LISTA_ESPERA_CORTE, InventoryRackQueueService } from './inventory-rack-queue.service';
import { asegurarVistasDelCorte } from './libro-del-corte.arnes-it';
import { baseRealDisponible } from '@megadulces/contracts/testing/suite-contra-base-real';

/* eslint-disable @typescript-eslint/no-explicit-any */

const URL = process.env.TP_IT_DB ?? '';
const PROD_SYSTEM_ID = '7688376744939610156';
const M = '00000000-0000-0000-0000-00000000d01c';
const MIG = (f: string) => `../../../../../database/migrations-newdb/${f}`;

async function migUp(rel: string, k: Knex): Promise<void> {
  const m = createRequire(__filename)(resolvePath(__dirname, rel)) as { up: (k: Knex) => Promise<void> };
  await m.up(k);
}

const suite = baseRealDisponible('los equipos por pasillo no se ejercen contra base real', '[ICR.PB.8]').medir ? describe : describe.skip;

type Quien = 'cap' | 'b1' | 'c1' | 'c2' | 'c3';
/** [código del nivel, rack, recorrido, tipo]. Un nivel por anaquel; el recorrido empieza por el pasillo A. */
const UBIC: [string, number, number, string][] = [
  ['TA011', 1, 10, 'venta'], ['TA021', 2, 20, 'venta'],
  ['TB011', 1, 30, 'venta'], ['TB021', 2, 40, 'venta'],
  ['BD011', 1, 50, 'bodega'],
];

suite('[ICR.PB.8] equipos por pasillo y la bodega que se suma al piso (Postgres real, transacción revertida)', () => {
  let knex: Knex;
  let trx: Knex.Transaction;
  const U = {} as Record<Quien, string>;
  const bin: Record<string, string> = {};
  const rack: Record<string, string> = {};
  const codigoDe: Record<string, string> = {};
  let wh = '';
  let kc = '';
  let folio = '';
  let n = 0;
  const sufijo = () => `${(++n).toString(36)}${Math.random().toString(36).slice(2, 6)}`.toUpperCase();

  const tk = { run: <T>(fn: (t: Knex.Transaction) => Promise<T>) => trx.transaction((sp) => fn(sp)) };
  const ctx = (uid: string) => ({ requireTenantId: () => M, get: () => ({ tenantId: M, userId: uid, username: 'icr-pb8' }) });
  const svc = (q: Quien) => new InventoryCountService(tk as never, ctx(U[q]) as never, { emitFolioEvent: () => undefined } as never);
  const cola = (q: Quien) => new InventoryRackQueueService(tk as never, ctx(U[q]) as never);
  const existe = async (obj: string) => !!(await trx.raw(`SELECT to_regclass(?) AS r`, [obj])).rows[0].r;
  const tieneColumna = async (t: string, c: string) =>
    (await trx.raw(`SELECT 1 FROM information_schema.columns WHERE table_schema = 'commercial' AND table_name = ? AND column_name = ?`, [t, c])).rows.length > 0;

  /** El rechazo esperado: su estado HTTP y su llave (`code`), o lanza si la llamada pasó. */
  async function rechazo(p: Promise<unknown>): Promise<{ status: number; code: string | null }> {
    try { await p; } catch (e) {
      const x = e as { getStatus?: () => number; getResponse?: () => unknown };
      const r = typeof x.getResponse === 'function' ? (x.getResponse() as { code?: string }) : null;
      return { status: typeof x.getStatus === 'function' ? x.getStatus() : -1, code: r?.code ?? null };
    }
    throw new Error('Se esperaba un rechazo y la llamada PASÓ.');
  }
  const cerrarVacio = (q: Quien, r: string) =>
    cola(q).finish(folio, { aisle_id: rack[r], niveles_vacios: [bin[`${r}1`]], por_subir: 0 } as never);
  const toma = async (q: Quien) => {
    const t: any = await cola(q).takeNext(folio);
    return t.rack?.aisle_id ? codigoDe[t.rack.aisle_id] : t.estado;
  };
  const abrir = async (extra: Record<string, unknown>) => {
    const r: any = await svc('cap').openCount({ warehouse_id: wh, type: 'full', freeze_movements: false, recount_threshold_pct: 5, captain_user_id: U.cap, method: 'trece_mas_trece', recount_flow: 'differences', ...extra } as never);
    folio = r.id;
  };
  /** Cada prueba corre en su propio punto de retorno: un solo inventario abierto por sucursal. */
  const caso = (nombre: string, fn: () => Promise<void>) =>
    it(nombre, async () => {
      await trx.raw('SAVEPOINT caso');
      try { await fn(); } finally { await trx.raw('ROLLBACK TO SAVEPOINT caso'); }
    });

  beforeAll(async () => {
    knex = knexFactory({ client: 'pg', connection: URL, pool: { min: 1, max: 1 } });
    const { rows } = await knex.raw('SELECT system_identifier::text AS sid FROM pg_control_system()');
    const esProd = rows[0].sid === PROD_SYSTEM_ID;
    if (esProd) throw new Error('⛔ TP_IT_DB apunta a PRODUCCIÓN. Abortado.');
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
    await migUp(MIG('20261207103703_icr_pb2_reserva_por_tipo_de_ubicacion.js'), trx);
    await migUp(MIG('20261207155641_icr_pb4_sello_del_anaquel_preconteo.js'), trx);
    // La migración propia SIEMPRE se corre, dos veces: así esta prueba ejerce su `up` y que es idempotente.
    await migUp(MIG('20261224150904_icr_pb8_equipos_por_pasillo.js'), trx);
    await migUp(MIG('20261224150904_icr_pb8_equipos_por_pasillo.js'), trx);
    await asegurarVistasDelCorte(trx);

    const s = sufijo();
    for (const q of ['cap', 'b1', 'c1', 'c2', 'c3'] as Quien[]) {
      const [u] = await trx('identity.users')
        .insert({ tenant_id: M, username: `icrpb8_${q}_${s.toLowerCase()}`, nombre: `PA3 ${q.toUpperCase()}`, password_hash: 'x', role_name: 'admin' })
        .returning('id');
      U[q] = u.id as string;
    }
    kc = `PA${s}`.slice(0, 10);
    const [w] = await trx('commercial.warehouses').insert({ tenant_id: M, code: `ICRE-${s}`, name: `ICR.PB8 ${s}`, kepler_code: kc }).returning('id');
    wh = w.id as string;
    for (const [code, r, seq, clase] of UBIC) {
      const [b] = await trx('commercial.warehouse_bins')
        .insert({ tenant_id: M, warehouse_id: wh, code, familia: 'ubicacion', zona: code[0], pasillo: code[1], rack: r, nivel: 1, estado: 'activa', pick_sequence: seq })
        .returning('id');
      bin[code] = b.id as string;
      await trx('commercial.warehouse_bins').where({ id: b.id }).update({ inventory_class: clase });
    }
    for (const r of (await trx('commercial.v_warehouse_racks').where({ warehouse_id: wh }).select('id', 'code')) as { id: string; code: string }[]) {
      const corto = r.code.slice(0, 4);
      rack[corto] = r.id;
      codigoDe[r.id] = corto;
    }
    const [m] = await trx('catalog.brands').insert({ tenant_id: M, nombre: `ICR.PB8 marca ${s}` }).returning('id');
    const sku = `Q${s}`.slice(0, 20);
    await trx('catalog.products').insert({ tenant_id: M, brand_id: m.id, nombre: 'PA3 producto', sku });
    await trx('kepler_ods.kdii').insert({ sucursal: kc, c1: sku, c11: 'PZA' });
    await trx('kepler_ods.kdil').insert({ sucursal: kc, c1: kc, c2: 0, c3: sku, c4: 5, c8: 0, c9: 0, c6: trx.fn.now(), c7: trx.fn.now() });
  }, 180_000);

  afterAll(async () => {
    if (trx && !trx.isCompleted()) await trx.rollback();
    if (knex) await knex.destroy();
  });

  caso('CONTROL · sin equipos la cola sigue el recorrido: el primero va al pasillo A', async () => {
    await abrir({});
    await svc('cap').setAssignments(folio, 'counter', [U.c1, U.c2]);
    expect(await toma('c1')).toBe('TA01');
  });

  caso('⭐ con equipo recibe SU pasillo; quien no tiene va a los que no tienen equipo; al acabar el suyo no se queda parado', async () => {
    await abrir({});
    await svc('cap').setAssignments(folio, 'counter', [U.c1, U.c2]);
    expect(await svc('cap').listAisles(folio)).toEqual({ measured: true, aisles: [{ key: 'BD', racks: 1 }, { key: 'TA', racks: 2 }, { key: 'TB', racks: 2 }] });
    expect(await svc('cap').setCounterAisles(folio, [{ user_id: U.c1, aisles: ['TB'] }])).toEqual({ ok: true, teams: 1 });
    expect(await toma('c1')).toBe('TB01');
    // TB02 es del equipo de c1: a c2 le tocan los otros tres, en el orden del recorrido.
    for (const r of ['TA01', 'TA02', 'BD01']) {
      expect(await toma('c2')).toBe(r);
      if (r !== 'BD01') await cerrarVacio('c2', r);
    }
    await cerrarVacio('c1', 'TB01');
    expect(await toma('c1')).toBe('TB02');
  });

  caso('quien no tiene equipo se salta el pasillo de otro equipo aunque sea el primero del recorrido', async () => {
    await abrir({});
    await svc('cap').setAssignments(folio, 'counter', [U.c1, U.c2]);
    await svc('cap').setCounterAisles(folio, [{ user_id: U.c1, aisles: ['TA'] }]);
    expect(await toma('c2')).toBe('TB01');
  });

  caso('⛔ es orden y no candado: el pasillo de otro equipo se entrega cuando ya no queda nada más', async () => {
    await abrir({});
    await svc('cap').setAssignments(folio, 'counter', [U.c1, U.c2]);
    // Todo es de c1, que nunca llega: c2 no se queda parado.
    await svc('cap').setCounterAisles(folio, [{ user_id: U.c1, aisles: ['TA', 'TB', 'BD'] }]);
    expect(await toma('c2')).toBe('TA01');
  });

  caso('la reserva de bodega va antes que el pasillo', async () => {
    await abrir({});
    await svc('cap').setAssignments(folio, 'counter', [U.b1, U.c1]);
    await svc('cap').setReservation(folio, U.b1, ['bodega']);
    await svc('cap').setCounterAisles(folio, [{ user_id: U.b1, aisles: ['TB'] }]);
    expect(await toma('b1')).toBe('BD01');
    await cerrarVacio('b1', 'BD01');
    expect(await toma('b1')).toBe('TB01');
  });

  caso('los rechazos, y quién queda con pasillo', async () => {
    await abrir({});
    await svc('cap').setAssignments(folio, 'counter', [U.c1, U.c2]);
    expect((await rechazo(svc('cap').setCounterAisles(folio, [{ user_id: U.c1, aisles: ['ZZ'] }]))).status).toBe(400);
    expect((await rechazo(svc('cap').setCounterAisles(folio, [{ user_id: U.c3, aisles: ['TA'] }]))).status).toBe(404);
    expect((await rechazo(svc('cap').setCounterAisles(folio, [{ user_id: U.c1, aisles: ['TA'] }, { user_id: U.c1, aisles: ['TB'] }]))).status).toBe(400);
    const pasillos = async () => Object.fromEntries(((await svc('cap').listAssignments(folio)) as any[]).filter((a) => a.assignment_role === 'counter').map((a) => [a.user_id, a.assigned_aisles]));
    await svc('cap').setCounterAisles(folio, [{ user_id: U.c1, aisles: ['TB', 'TA', 'TB'] }, { user_id: U.c2, aisles: ['BD'] }]);
    expect(await pasillos()).toEqual({ [U.c1]: ['TA', 'TB'], [U.c2]: ['BD'] });
    // Agregar a alguien a «Contadores» no borra los pasillos de los demás.
    await svc('cap').setAssignments(folio, 'counter', [U.c1, U.c2, U.c3]);
    expect(await pasillos()).toEqual({ [U.c1]: ['TA', 'TB'], [U.c2]: ['BD'], [U.c3]: null });
    // La lista es completa: quien no viene queda sin pasillo.
    await svc('cap').setCounterAisles(folio, [{ user_id: U.c2, aisles: ['BD'] }]);
    expect(await pasillos()).toEqual({ [U.c1]: null, [U.c2]: ['BD'], [U.c3]: null });
  });

  caso('en un inventario de dos vueltas, volver a guardar los contadores tampoco los borra', async () => {
    await abrir({ method: undefined, recount_flow: undefined });
    await svc('cap').setAssignments(folio, 'counter', [U.c1]);
    await svc('cap').setCounterAisles(folio, [{ user_id: U.c1, aisles: ['TB'] }]);
    await svc('cap').setAssignments(folio, 'counter', [U.c1, U.c2]);
    expect(await toma('c1')).toBe('TB01');
  });

  caso('sin la columna (migración sin aplicar) la cola reparte como antes y la pantalla lo sabe', async () => {
    await trx.raw('ALTER TABLE commercial.inventory_count_assignments DROP COLUMN assigned_aisles');
    await abrir({});
    await svc('cap').setAssignments(folio, 'counter', [U.c1]);
    expect(await svc('cap').listAisles(folio)).toEqual({ measured: false, aisles: [] });
    expect((await rechazo(svc('cap').setCounterAisles(folio, []))).status).toBe(409);
    expect(await toma('c1')).toBe('TA01');
  });

  caso('⭐⭐ [ICR.PB.7] quien acabó la bodega espera el corte y después recibe pasillo', async () => {
    await abrir({ precount: true });
    await svc('cap').setAssignments(folio, 'counter', [U.b1, U.c1]);
    await svc('cap').setReservation(folio, U.b1, ['bodega']);
    expect(await toma('b1')).toBe('BD01');
    const fin: any = await cerrarVacio('b1', 'BD01');
    expect([fin.siguiente.estado, fin.siguiente.motivo]).toEqual(['preconteo', BODEGA_LISTA_ESPERA_CORTE]);
    const fila = await trx('commercial.inventory_count_assignments').where({ count_id: folio, user_id: U.b1, assignment_role: 'counter' }).first('work_finished_at');
    expect(fila.work_finished_at).toBeNull();
    await svc('cap').cortarPreconteo(folio, {});
    expect(await toma('b1')).toBe('TA01');
  });

  caso('CONTROL · el 13+13 anterior no cambia: quien preconteó queda terminado (D-PB7)', async () => {
    await abrir({ precount: true, recount_flow: undefined });
    await svc('cap').setAssignments(folio, 'counter', [U.b1, U.c1]);
    await svc('cap').setReservation(folio, U.b1, ['bodega']);
    await toma('b1');
    const fin: any = await cerrarVacio('b1', 'BD01');
    expect(fin.siguiente.estado).toBe('terminado');
    await svc('cap').cortarPreconteo(folio, {});
    expect(await toma('b1')).toBe('terminado');
  });
});
