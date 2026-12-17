/**
 * ⭐⭐ `[ICR.UI.S]` Las lecturas del panel del supervisor contra Postgres real, en una transacción que
 * se revierte (el arnés de `inventory-level-help.it.spec.ts`). Las capturas entran por el camino
 * REAL (`submitCount` con `bin_id` y `captured_at`, la cola de A/H), no por inserts a mano.
 *
 *  1. ⛔ Con el conteo del anaquel ABIERTO ninguna cantidad viaja (desglose y en vivo); al cerrarlo, sí.
 *  2. Nivel por nivel: contado · vacío y quién · pendiente; lo del mapa sin capturar en SU nivel.
 *  3. La gente: nivel actual, capturas por hora con la hora del TELÉFONO (y cuántas con la de
 *     llegada), recorrido con inicio y cierre; la regla SQL de la hora = la regla pura.
 *  4. ⛔ Quién: quien cuenta no es supervisor (403); el supervisor de otra zona no ve el anaquel
 *     (403 `FUERA_DE_TU_ZONA`) ni a su gente; CONTROL: sí ve lo de su zona.
 *  5. Tiempos con 3,000 capturas: cada lectura < 500 ms.
 *
 * ⛔ Sólo corre con `TP_IT_DB` apuntando a una base LOCAL que no sea prod.
 */
import { createRequire } from 'node:module';
import { resolve as resolvePath } from 'node:path';
import knexFactory, { type Knex } from 'knex';
import { InventoryCountService, type SubmitCountDto } from '../inventory-count.service';
import { InventoryRackQueueService } from '../inventory-rack-queue.service';
import { asegurarVistasDelCorte } from '../libro-del-corte.arnes-it';
import { InventorySupervisorLecturaService } from './supervisor-lectura.service';
import { ZONA_HORARIA, diaDelNegocio, horaDeLaCaptura } from './supervisor-lectura';
import { baseRealDisponible } from '@megadulces/contracts/testing/suite-contra-base-real';

const URL = process.env.TP_IT_DB ?? '';
const PROD_SYSTEM_ID = '7688376744939610156';
const M = '00000000-0000-0000-0000-00000000d01c';
const MIG = (f: string) => `../../../../../../database/migrations-newdb/${f}`;

async function migUp(rel: string, k: Knex): Promise<void> {
  const m = createRequire(__filename)(resolvePath(__dirname, rel)) as { up: (k: Knex) => Promise<void> };
  await m.up(k);
}

const suite = baseRealDisponible('las lecturas del supervisor no se ejercen contra base real', '[ICR.UI.S]').medir ? describe : describe.skip;

type Quien = 'laura' | 'pedro' | 'sup' | 'zsup';
interface Rechazo { status: number; code: string | null }

suite('[ICR.UI.S] lecturas del supervisor (Postgres real, transacción revertida)', () => {
  let knex: Knex;
  let trx: Knex.Transaction;
  let marca = '';
  const U: Record<Quien, string> = { laura: '', pedro: '', sup: '', zsup: '' };
  let n = 0;
  const sufijo = () => `${(++n).toString(36)}${Math.random().toString(36).slice(2, 6)}`.toUpperCase();

  const tk = { run: <T>(fn: (t: Knex.Transaction) => Promise<T>) => trx.transaction((sp) => fn(sp)) };
  const ctx = (uid: string) => ({ requireTenantId: () => M, get: () => ({ tenantId: M, userId: uid, username: 'icr-uis' }) });
  const svc = (uid: string) => new InventoryCountService(tk as never, ctx(uid) as never, { emitFolioEvent: () => undefined } as never);
  const cola = (uid: string) => new InventoryRackQueueService(tk as never, ctx(uid) as never);
  const lectura = (uid: string) => new InventorySupervisorLecturaService(tk as never, ctx(uid) as never);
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
    return { status: typeof x.getStatus === 'function' ? x.getStatus() : -1, code: obj && typeof obj['code'] === 'string' ? (obj['code'] as string) : null };
  }

  async function persona(corto: string): Promise<string> {
    const [u] = await trx('identity.users')
      .insert({ tenant_id: M, username: `icruis_${corto}_${sufijo().toLowerCase()}`, nombre: corto[0].toUpperCase() + corto.slice(1), password_hash: 'x', role_name: 'admin' })
      .returning('id');
    return u.id as string;
  }

  interface Esc { wh: string; rack: Record<string, string>; bin: Record<string, string>; p: Record<string, string> }
  /** `TC06` (Tienda) con 3 niveles; `BA01` (Bodega) con 1 nivel. El mapa pone `c` en TC062. */
  async function escenario(): Promise<Esc> {
    const s = sufijo();
    const kc = `IS${s}`.slice(0, 10);
    const [w] = await trx('commercial.warehouses').insert({ tenant_id: M, code: `ICRS-${s}`, name: `ICR.UIS almacén ${s}`, kepler_code: kc }).returning('id');
    const e: Esc = { wh: w.id as string, rack: {}, bin: {}, p: {} };
    const ubic: [string, string, string, number, number, number][] = [
      ['TC061', 'T', 'C', 6, 1, 1], ['TC062', 'T', 'C', 6, 2, 2], ['TC063', 'T', 'C', 6, 3, 3],
      ['BA011', 'B', 'A', 1, 1, 20],
    ];
    for (const [code, zona, pasillo, rack, nivel, seq] of ubic) {
      const [b] = await trx('commercial.warehouse_bins')
        .insert({ tenant_id: M, warehouse_id: e.wh, code, familia: 'ubicacion', zona, pasillo, rack, nivel, estado: 'activa', pick_sequence: seq })
        .returning('id');
      e.bin[code] = b.id as string;
    }
    for (const r of (await trx('commercial.v_warehouse_racks').where({ warehouse_id: e.wh }).select('id', 'code')) as { id: string; code: string }[]) e.rack[r.code] = r.id;
    for (const [i, key] of ['a', 'b', 'c'].entries()) {
      const sku = `S${s}${i}`.slice(0, 20);
      const [p] = await trx('catalog.products').insert({ tenant_id: M, brand_id: marca, nombre: `UIS ${key} ${s}`, sku }).returning('id');
      e.p[key] = p.id as string;
      await trx('kepler_ods.kdil').insert({ sucursal: kc, c1: kc, c2: 0, c3: sku, c4: 10, c8: 0, c9: 0, c6: trx.fn.now(), c7: trx.fn.now() });
      await trx('kepler_ods.kdii').insert({ sucursal: kc, c1: sku, c11: 'PZA', c80: 'CJA', c81: 12 });
    }
    await trx('commercial.bin_assignments').insert({ tenant_id: M, warehouse_id: e.wh, product_id: e.p['c'], bin_id: e.bin['TC062'], presentacion: 1, papel: 'exhibicion_tienda' });
    return e;
  }

  async function abrir(wh: string): Promise<string> {
    const id = (await svc(U.sup).openCount({ warehouse_id: wh, type: 'full', ritmo: 'trimestral', recount_threshold_pct: 0, recount_threshold_ack: true, blind_double_count: true } as never)).id as string;
    await trx('commercial.inventory_count_assignments')
      .insert([
        { tenant_id: M, count_id: id, user_id: U.sup, assignment_role: 'supervisor', assigned_by: U.sup },
        { tenant_id: M, count_id: id, user_id: U.zsup, assignment_role: 'supervisor', assigned_by: U.sup },
        { tenant_id: M, count_id: id, user_id: U.laura, assignment_role: 'counter', assigned_by: U.sup },
        { tenant_id: M, count_id: id, user_id: U.pedro, assignment_role: 'counter', assigned_by: U.sup },
      ])
      .onConflict()
      .ignore();
    await trx('commercial.inventory_count_supervisor_zones').insert({ tenant_id: M, count_id: id, user_id: U.zsup, zona: 'BA', created_by: U.sup, updated_by: U.sup });
    return id;
  }
  const contar = (folio: string, uid: string, p: string, quantity: number, extra: Partial<SubmitCountDto> = {}) =>
    svc(uid).submitCount(folio, { product_id: p, quantity, capture_kind: 'add', ...extra }) as Promise<Record<string, unknown>>;

  /**
   * Milisegundos transcurridos del día en la ZONA DEL NEGOCIO, que no es la del runner. `people` cuenta
   * sólo las capturas de ese día (`(hora AT TIME ZONE 'America/Mexico_City')::date = ?`), así que para
   * desfasar la hora de un teléfono hacia atrás hay que saber cuánto margen queda antes de cruzarlo.
   */
  const transcurridoDelDia = (t: Date) => {
    const p = new Intl.DateTimeFormat('en-GB', { timeZone: ZONA_HORARIA, hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false }).formatToParts(t);
    const n = (tipo: string) => Number(p.find((x) => x.type === tipo)?.value ?? '0');
    return ((n('hour') * 60 + n('minute')) * 60 + n('second')) * 1_000;
  };

  beforeAll(async () => {
    knex = knexFactory({ client: 'pg', connection: URL, pool: { min: 1, max: 1 } });
    const { rows } = await knex.raw('SELECT system_identifier::text AS sid FROM pg_control_system()');
    if (rows[0].sid === PROD_SYSTEM_ID) throw new Error('⛔ TP_IT_DB apunta a PRODUCCIÓN. Abortado.');
    trx = await knex.transaction();
    await trx.raw(`SELECT set_config('app.tenant_id', ?, true)`, [M]);
    if (!(await existe('commercial.v_product_bin_location'))) await migUp(MIG('20261127150434_icr_c0_v_product_bin_location.js'), trx);
    if (!(await tieneColumna('inventory_count_scan_log', 'unit_source'))) await migUp(MIG('20261201134131_icr_m44_procedencia_del_factor_declarado.js'), trx);
    // Las del 2-dic, idempotentes, en orden de marca de tiempo (bitácora §4).
    for (const m of [
      '20261202000315_icr_z1_2_rack_cerrado_vacio.js',
      '20261202000427_icr_z1_6_compuerta_recuentos_muestras_fuera_y_acta.js',
      '20261202000453_icr_z0_corte_y_capitan_del_folio_total.js',
      '20261202000639_icr_z1_14_la_captura_suma_y_se_deshace.js',
      '20261202005143_icr_z1_3_la_captura_lleva_el_nivel_y_el_mapa_se_completa.js',
      '20261202071719_icr_z1_16_ayuda_por_niveles.js',
    ])
      await migUp(MIG(m), trx);
    await asegurarVistasDelCorte(trx);
    if (!(await existe('analytics.v_erp_unit_cost')))
      await trx.raw(`CREATE VIEW analytics.v_erp_unit_cost AS SELECT NULL::uuid AS tenant_id, NULL::uuid AS warehouse_id, NULL::uuid AS product_id, NULL::numeric AS costo_unitario WHERE false`);
    for (const k of Object.keys(U) as Quien[]) U[k] = await persona(k);
    const [b] = await trx('catalog.brands').insert({ tenant_id: M, nombre: 'ICR.UIS marca' }).returning('id');
    marca = b.id as string;
  }, 120_000);

  afterAll(async () => {
    if (trx && !trx.isCompleted()) await trx.rollback();
    if (knex) await knex.destroy();
  });

  it('⛔ con el conteo de TC06 ABIERTO: nivel por nivel sin una sola cantidad (ni en vivo); al cerrarlo, cantidades y el vacío con quién', async () => {
    const e = await escenario();
    const folio = await abrir(e.wh);
    expect((await cola(U.laura).takeNext(folio)).rack?.code).toBe('TC06');
    const tc06 = e.rack['TC06'];
    const telefono = new Date(Date.now() - 12 * 60_000).toISOString();
    await contar(folio, U.laura, e.p['a'], 7, { aisle_id: tc06, bin_id: e.bin['TC061'], captured_at: telefono });
    await contar(folio, U.laura, e.p['b'], 3, { aisle_id: tc06, bin_id: e.bin['TC062'] });

    const abierto = await lectura(U.sup).rack(folio, tc06);
    const v1 = abierto.vueltas[0];
    expect([v1.vuelta, v1.estado, v1.ciega, v1.tiene]).toEqual([1, 'tomada', true, 'Laura']);
    expect(v1.niveles.map((x) => [x.codigo, x.estado])).toEqual([['TC061', 'contado'], ['TC062', 'contado'], ['TC063', 'pendiente']]);
    expect(v1.niveles[0].capturados[0]).toMatchObject({ unidades: expect.any(Array), cantidades: null, por: ['Laura'] });
    // Lo del mapa: `c` vive en TC062 y nadie lo capturó.
    expect(v1.niveles[1].sin_capturar.map((m) => m.item_id).length).toBe(1);
    // ⛔ La negativa: en TODO el cuerpo no aparece ninguna cantidad (ni 7 ni 3 en una llave «cantidad»).
    expect(JSON.stringify(abierto)).not.toMatch(/"cantidad"/);
    const vivoAbierto = await lectura(U.sup).live(folio, tc06, 10);
    expect(vivoAbierto.capturas).toHaveLength(2);
    expect(vivoAbierto.capturas.every((c) => c.cantidad === null)).toBe(true);
    expect(JSON.stringify(vivoAbierto)).not.toMatch(/"cantidad":\{/);
    expect(vivoAbierto.vueltas_abiertas).toEqual([1]);
    // La de `a` lleva la hora del teléfono; la de `b`, la de llegada. La más reciente primero.
    const deA = vivoAbierto.capturas.find((c) => c.nivel === 'TC061');
    expect([deA?.fuente_hora, deA?.hora]).toEqual(['telefono', telefono]);
    expect(vivoAbierto.capturas[0].nivel).toBe('TC062');

    await cola(U.laura).finish(folio, { aisle_id: tc06, niveles_vacios: [e.bin['TC063']] });
    const cerrado = await lectura(U.sup).rack(folio, tc06);
    const c1 = cerrado.vueltas.find((x) => x.vuelta === 1);
    expect([c1?.estado, c1?.ciega]).toEqual(['cerrada', false]);
    expect(c1?.niveles[2]).toMatchObject({ estado: 'vacio', vacio: { por: 'Laura' } });
    expect(c1?.niveles[0].capturados[0].cantidades?.map((q) => q.cantidad)).toEqual([7]);
    const vivoCerrado = await lectura(U.sup).live(folio, tc06, 10);
    expect(vivoCerrado.capturas.map((c) => c.cantidad?.cantidad).sort()).toEqual([3, 7]);
  });

  it('la gente: nivel actual, capturas del día con cuántas por hora del teléfono, recorrido con cierre; la regla SQL de la hora = la pura', async () => {
    const e = await escenario();
    const folio = await abrir(e.wh);
    await cola(U.laura).takeNext(folio);
    const tc06 = e.rack['TC06'];
    // ⛔ El desfase de la hora del teléfono NO puede cruzar el DÍA DEL NEGOCIO. Un «hace 20 min» fijo, corrido
    // a las 00:09, deja esa captura en el día ANTERIOR y `people` no la cuenta: daba `[1, 0]` en vez de
    // `[2, 1]`. No era intermitencia —fallaba todos los días entre 00:00 y 00:20—, y el 2026-12-17 frenó el
    // sello de `main` con producción cinco versiones atrás. El arreglo es de la prueba, no del código: el día
    // del negocio en hora de México es lo correcto. Se parte de la hora REAL de la fila (no del reloj del
    // runner), el desfase se recorta a lo que lleva el día y ese día se le pasa a `people`.
    const falta = 2_000 - transcurridoDelDia(new Date()); // en los primeros 2 s del día no hay margen que recortar
    if (falta > 0) await new Promise((r) => setTimeout(r, falta));
    const r1 = await contar(folio, U.laura, e.p['a'], 1, { aisle_id: tc06, bin_id: e.bin['TC061'] });
    const fila = (await trx('commercial.inventory_count_scan_log').where({ count_id: folio, bin_id: e.bin['TC061'] }).first('applied_at')) as { applied_at: Date };
    const llegada = new Date(fila.applied_at);
    const dia = diaDelNegocio(llegada);
    const telefono = new Date(llegada.getTime() - Math.min(20 * 60_000, transcurridoDelDia(llegada) - 1_000)).toISOString();
    // ⛔ La negativa del arreglo: si alguna vez volviera a cruzar el día, esto lo dice acá y no 30 líneas abajo.
    expect(diaDelNegocio(new Date(telefono))).toBe(dia);
    await contar(folio, U.laura, e.p['b'], 1, { aisle_id: tc06, bin_id: e.bin['TC062'], captured_at: telefono });

    const g = await lectura(U.sup).people(folio, dia);
    expect(g.dia).toBe(dia); // el día que se pide es el que se lee: si no, las cuentas de abajo medirían otro día
    const laura = g.personas.find((p) => p.user_id === U.laura);
    expect(laura?.ahora).toMatchObject({ codigo: 'TC06', vuelta: 1 });
    // Su última captura por la hora del teléfono es la de TC061 (la de TC062 lleva una hora anterior).
    expect(laura?.ahora?.nivel?.codigo).toBe('TC061');
    expect([laura?.capturas_hoy, laura?.con_hora_del_telefono]).toEqual([2, 1]);
    expect(laura?.ultima_captura?.fuente).toBe('llegada');
    expect(laura?.recorrido.map((t) => [t.codigo, t.estado])).toEqual([['TC06', 'contando']]);
    // Pedro asignado y sin empezar: aparece sin anaquel (no como cero de ritmo).
    expect(g.personas.find((p) => p.user_id === U.pedro)).toMatchObject({ ahora: null, ritmo: null, capturas_hoy: 0 });

    // La regla SQL coincide con la pura, fila por fila.
    const filas = (await trx('commercial.inventory_count_scan_log').where({ count_id: folio }).select('scan_uuid', 'client_captured_at', 'applied_at')) as { scan_uuid: string; client_captured_at: Date | null; applied_at: Date }[];
    const vivo = await lectura(U.sup).live(folio, tc06, 50);
    for (const f of filas) expect(vivo.capturas.find((c) => c.scan_uuid === f.scan_uuid)?.fuente_hora).toBe(horaDeLaCaptura(f.client_captured_at, f.applied_at).fuente);
    expect(r1['bin_id']).toBe(e.bin['TC061']);

    await cola(U.laura).finish(folio, { aisle_id: tc06, niveles_vacios: [e.bin['TC063']] });
    const g2 = await lectura(U.sup).people(folio);
    const tramo = g2.personas.find((p) => p.user_id === U.laura)?.recorrido[0];
    expect([tramo?.estado, !!tramo?.inicio, !!tramo?.fin, tramo?.niveles]).toEqual(['cerrado', true, true, ['TC061', 'TC062']]);
  });

  it('⛔ quien cuenta no es supervisor (403); el supervisor de Bodega no ve TC06 ni a Laura; CONTROL: sí ve BA01', async () => {
    const e = await escenario();
    const folio = await abrir(e.wh);
    await cola(U.laura).takeNext(folio);
    await contar(folio, U.laura, e.p['a'], 1, { aisle_id: e.rack['TC06'], bin_id: e.bin['TC061'] });

    expect(await rechazo(lectura(U.laura).rack(folio, e.rack['TC06']))).toEqual({ status: 403, code: 'NO_ERES_SUPERVISOR_DEL_FOLIO' });
    expect(await rechazo(lectura(U.laura).people(folio))).toEqual({ status: 403, code: 'NO_ERES_SUPERVISOR_DEL_FOLIO' });
    expect(await rechazo(lectura(U.zsup).rack(folio, e.rack['TC06']))).toEqual({ status: 403, code: 'FUERA_DE_TU_ZONA' });
    expect(await rechazo(lectura(U.zsup).live(folio, e.rack['TC06']))).toEqual({ status: 403, code: 'FUERA_DE_TU_ZONA' });
    expect((await lectura(U.zsup).people(folio)).personas.some((p) => p.user_id === U.laura)).toBe(false);
    // CONTROL: su zona sí, y el capitán/supervisor sin zona ve a Laura.
    expect((await lectura(U.zsup).rack(folio, e.rack['BA01'])).anaquel.codigo).toBe('BA01');
    expect((await lectura(U.sup).people(folio)).personas.some((p) => p.user_id === U.laura)).toBe(true);
  });

  it('tiempos: con 3,000 capturas en el folio, cada lectura tarda menos de 500 ms', async () => {
    const e = await escenario();
    const folio = await abrir(e.wh);
    await cola(U.laura).takeNext(folio);
    const items = (await trx('commercial.inventory_count_items').where({ count_id: folio }).pluck('id')) as string[];
    expect(items.length).toBeGreaterThan(0);
    await trx.raw(
      `INSERT INTO commercial.inventory_count_scan_log
         (tenant_id, count_id, scan_uuid, item_id, slot, applied_by, applied_at, client_captured_at, quantity, quantity_native, unit, aisle_id, bin_id, capture_kind)
       SELECT ?, ?, gen_random_uuid(), (?::uuid[])[1 + g % ?], 'count_1', (?::uuid[])[1 + g % 2],
              now() - (g || ' seconds')::interval, now() - (g + 5 || ' seconds')::interval, 1, 1, 'PZA',
              (?::uuid[])[1 + g % 2], (?::uuid[])[1 + g % 3], 'add'
         FROM generate_series(1, 3000) g`,
      [M, folio, items, items.length, [U.laura, U.pedro], [e.rack['TC06'], e.rack['TC06']], [e.bin['TC061'], e.bin['TC062'], e.bin['TC063']]],
    );
    const medir = async (nombre: string, f: () => Promise<unknown>) => {
      await f(); // en caliente, como en el piso (el panel relee cada 30 s)
      const t0 = performance.now();
      await f();
      const ms = performance.now() - t0;
      console.log(`[ICR.UI.S] ${nombre}: ${ms.toFixed(0)} ms con 3,000 capturas`);
      return ms;
    };
    expect(await medir('people', () => lectura(U.sup).people(folio))).toBeLessThan(500);
    expect(await medir('rack', () => lectura(U.sup).rack(folio, e.rack['TC06']))).toBeLessThan(500);
    expect(await medir('live', () => lectura(U.sup).live(folio, e.rack['TC06'], 20))).toBeLessThan(500);
  }, 60_000);
});
