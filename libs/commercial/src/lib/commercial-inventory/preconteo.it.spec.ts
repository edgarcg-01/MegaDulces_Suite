/**
 * ⭐⭐ `[ICR.PB.4]` **El preconteo de la bodega, de punta a punta** — contra Postgres real, en una transacción que se
 * revierte (el arnés de `reserva-por-tipo.it.spec.ts`). Anexo de preconteo de bodega, §3, §3b (B1) y §10.
 *
 * El croquis: BD01 y BD02 (BODEGA pura, 2 niveles), TM01 (mixto: nivel 1 de venta, nivel 2 de bodega) y TA01 (venta).
 * La verdad del piso coincide con Kepler salvo una VENTA entre el preconteo y el corte (P3 de 5 a 4): el corte la
 * tiene que tomar, y lo sellado no se mueve.
 *
 *  1. Abrir EN PRECONTEO: 'open', sin corte, sin foto y sin congelar.
 *  2. Sólo cuenta quien tiene la bodega reservada, y sólo la bodega PURA (ni TM01 ni TA01). Fuera de su reserva la
 *     captura se rechaza; sin nivel, también. El motor no escribe nada sin corte.
 *  3. El corte: foto del libro EN ESE instante (P3 = 4, no 5), lo preconteado conserva lo contado, congela, y el motor
 *     reparte. Lo preconteado es «preconteado» en el tablero; el acta dice que hay sellos sin revisar.
 *  4. Los sellos: quien preconteó no revisa el suyo (403); intacto vale; roto deshace lo preconteado y el anaquel vuelve
 *     a la cola; un anaquel que no se preconteó no tiene sello (409); revisar dos veces lo mismo es idempotente.
 *  5. El día: cuentan los demás (la bodega rota la recuenta otra persona con reserva), el acta deja de pedir sellos y
 *     los veredictos de quien preconteó no cuentan para el alto temprano.
 *
 * ⛔ Sólo corre con `TP_IT_DB` apuntando a una base LOCAL que no sea prod.
 */
import { createRequire } from 'node:module';
import { resolve as resolvePath } from 'node:path';
import { randomUUID } from 'node:crypto';
import knexFactory, { type Knex } from 'knex';
import { InventoryCountService } from './inventory-count.service';
import { InventoryRackQueueService } from './inventory-rack-queue.service';
import { asegurarVistasDelCorte } from './libro-del-corte.arnes-it';
import { reconstruir13 } from './trece-mas-trece/reconciliador';
import { armarRepeticion, leerParaRepetir } from './trece-mas-trece/entradas-de-la-base';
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

/**
 * Excepción autorizada por Edgar el 2026-12-07 («yo apruebo que se use prod»): con `TP_IT_PROD_ROLLBACK=revertir`
 * la prueba corre también contra prod, TODO en UNA transacción que se revierte al final (ni una fila queda; el
 * contador de folios es una tabla y se revierte también), con `lock_timeout` corto para no hacer cola delante de
 * nadie. Fuera de horario hábil: las migraciones de la prueba toman candado de tablas del inventario mientras dura.
 *
 * ⛔ Antes, con `TP_IT_DB` apuntando a otra base y SIN la bandera, esta suite entera se saltaba en silencio y la
 * corrida se leía verde. Ahora `baseRealDisponible` lanza en ese caso, y cuando la bandera sí está declara por
 * stderr contra qué host va a escribir.
 */
const contraProdRevertida = process.env.TP_IT_PROD_ROLLBACK === 'revertir';
const suite = baseRealDisponible('el preconteo de bodega no se ejerce contra base real', '[ICR.PB.4]', {
  admiteProdRevertida: true,
}).medir
  ? describe
  : describe.skip;

type Quien = 'cap' | 'b1' | 'b2' | 'c1' | 'c2' | 'r1' | 's1';
type Prod = 'P1' | 'P2' | 'P3' | 'P4' | 'P5' | 'P6';
/** [código del nivel, rack, nivel, recorrido, tipo] */
const UBIC: [string, number, number, number, string][] = [
  ['BD011', 1, 1, 10, 'bodega'], ['BD012', 1, 2, 11, 'bodega'],
  ['BD021', 2, 1, 20, 'bodega'], ['BD022', 2, 2, 21, 'bodega'],
  ['TM011', 1, 1, 30, 'venta'], ['TM012', 1, 2, 31, 'bodega'],
  ['TA011', 1, 1, 40, 'venta'], ['TA012', 1, 2, 41, 'venta'],
];
/** Kepler el día del preconteo. P3 se vende entre el preconteo y el corte (5 → 4). */
const LIBRO: Record<Prod, number> = { P1: 10, P2: 6, P3: 5, P4: 9, P5: 3, P6: 2 };
/** Lo que hay en cada nivel (P4 vive en bodega Y en piso: 4 + 5). */
const PISO: Record<string, [Prod, number][]> = {
  BD011: [['P1', 10]], BD012: [['P4', 4]], BD021: [['P2', 6]], BD022: [['P5', 3]],
  TM011: [['P6', 2]], TM012: [], TA011: [['P3', 4]], TA012: [['P4', 5]],
};

suite('[ICR.PB.4] el preconteo de la bodega (Postgres real, transacción revertida)', () => {
  let knex: Knex;
  let trx: Knex.Transaction;
  const U = {} as Record<Quien, string>;
  const P = {} as Record<Prod, string>;
  const bin: Record<string, string> = {};
  const rack: Record<string, string> = {};
  const codigoDe: Record<string, string> = {};
  let wh = '';
  let kc = '';
  let folio = '';
  let n = 0;
  const sufijo = () => `${(++n).toString(36)}${Math.random().toString(36).slice(2, 6)}`.toUpperCase();

  const tk = { run: <T>(fn: (t: Knex.Transaction) => Promise<T>) => trx.transaction((sp) => fn(sp)) };
  const ctx = (uid: string) => ({ requireTenantId: () => M, get: () => ({ tenantId: M, userId: uid, username: 'icr-pb4' }) });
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
  const anotar = (q: Quien, nivel: string, filas: [Prod, number][]) =>
    Promise.all([]).then(async () => {
      for (const [p, cantidad] of filas)
        await svc(q).submitCount(folio, {
          product_id: P[p], quantity: cantidad, scan_uuid: randomUUID(), capture_pass: 1, aisle_id: rack[nivel.slice(0, 4)], capture_kind: 'add', bin_id: bin[nivel],
        } as never);
    });
  const contar = async (q: Quien, r: string) => {
    for (const nivel of [`${r}1`, `${r}2`]) await anotar(q, nivel, PISO[nivel]);
  };
  const cerrar = (q: Quien, r: string) =>
    cola(q).finish(folio, { aisle_id: rack[r], niveles_vacios: [`${r}1`, `${r}2`].filter((x) => !PISO[x].length).map((x) => bin[x]), por_subir: 0 } as never);
  const toma = async (q: Quien) => {
    const t: any = await cola(q).takeNext(folio);
    return t.rack?.aisle_id ? codigoDe[t.rack.aisle_id] : t.estado;
  };
  const item = (p: Prod) => trx('commercial.inventory_count_items').where({ count_id: folio, product_id: P[p] }).first('expected_qty', 'count_1', 'status');

  beforeAll(async () => {
    knex = knexFactory({ client: 'pg', connection: URL, pool: { min: 1, max: 1 } });
    const { rows } = await knex.raw('SELECT system_identifier::text AS sid FROM pg_control_system()');
    const esProd = rows[0].sid === PROD_SYSTEM_ID;
    if (esProd && !contraProdRevertida) throw new Error('⛔ TP_IT_DB apunta a PRODUCCIÓN. Abortado.');
    trx = await knex.transaction();
    if (esProd) {
      // No hacer cola delante del tráfico: si algo tiene el candado, la prueba falla en vez de esperar.
      await trx.raw(`SET LOCAL lock_timeout = '3s'`);
      await trx.raw(`SET LOCAL statement_timeout = '60s'`);
      console.log('[ICR.PB.4] contra PRODUCCIÓN, en una transacción que se REVIERTE al final.');
    }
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
    // La migración propia SIEMPRE se corre (idempotente): así esta prueba también ejerce su `up`.
    await migUp(MIG('20261207155641_icr_pb4_sello_del_anaquel_preconteo.js'), trx);
    await asegurarVistasDelCorte(trx);

    const s = sufijo();
    for (const q of ['cap', 'b1', 'b2', 'c1', 'c2', 'r1', 's1'] as Quien[]) {
      const [u] = await trx('identity.users')
        .insert({ tenant_id: M, username: `icrpb4_${q}_${s.toLowerCase()}`, nombre: `PB4 ${q.toUpperCase()}`, password_hash: 'x', role_name: 'admin' })
        .returning('id');
      U[q] = u.id as string;
    }
    kc = `PB${s}`.slice(0, 10);
    const [w] = await trx('commercial.warehouses').insert({ tenant_id: M, code: `ICRP-${s}`, name: `ICR.PB4 ${s}`, kepler_code: kc }).returning('id');
    wh = w.id as string;
    for (const [code, r, nivel, seq, clase] of UBIC) {
      const [b] = await trx('commercial.warehouse_bins')
        .insert({ tenant_id: M, warehouse_id: wh, code, familia: 'ubicacion', zona: code[0], pasillo: code[1], rack: r, nivel, estado: 'activa', pick_sequence: seq })
        .returning('id');
      bin[code] = b.id as string;
      await trx('commercial.warehouse_bins').where({ id: b.id }).update({ inventory_class: clase });
    }
    for (const r of (await trx('commercial.v_warehouse_racks').where({ warehouse_id: wh }).select('id', 'code')) as { id: string; code: string }[]) {
      const corto = r.code.slice(0, 4);
      rack[corto] = r.id;
      codigoDe[r.id] = corto;
    }
    const [m] = await trx('catalog.brands').insert({ tenant_id: M, nombre: `ICR.PB4 marca ${s}` }).returning('id');
    for (const p of Object.keys(LIBRO) as Prod[]) {
      const sku = `Q${s}${p}`.slice(0, 20);
      const [row] = await trx('catalog.products').insert({ tenant_id: M, brand_id: m.id, nombre: `PB4 ${p}`, sku }).returning('id');
      P[p] = row.id as string;
      await trx('kepler_ods.kdii').insert({ sucursal: kc, c1: sku, c11: 'PZA' });
      await trx('kepler_ods.kdil').insert({ sucursal: kc, c1: kc, c2: 0, c3: sku, c4: LIBRO[p], c8: 0, c9: 0, c6: trx.fn.now(), c7: trx.fn.now() });
    }
  }, 180_000);

  afterAll(async () => {
    if (trx && !trx.isCompleted()) await trx.rollback();
    if (knex) await knex.destroy();
  });

  it('1 · abrir EN PRECONTEO: abierto, sin corte, sin foto y sin congelar', async () => {
    // CONTROL: el preconteo es del 13+13; un folio de dos vueltas no lo admite.
    expect((await rechazo(svc('cap').openCount({ warehouse_id: wh, type: 'full', precount: true } as never))).status).toBe(400);
    const r: any = await svc('cap').openCount({
      warehouse_id: wh, type: 'full', freeze_movements: true, recount_threshold_pct: 5, captain_user_id: U.cap, method: 'trece_mas_trece', precount: true,
    } as never);
    folio = r.id;
    expect(r).toMatchObject({ status: 'open', precount: true, cut_at: null, expected_items: 0, freeze_movements: false });
    const f = await trx('commercial.inventory_counts').where({ id: folio }).first();
    expect(f).toMatchObject({ status: 'open', cut_at: null, freeze_movements: false, method: 'trece_mas_trece' });
    // ⭐ `[ICR.PB.4b]` (2026-12-08) El folio nace con su UNIVERSO (para que el buscador y la captura tengan productos),
    // pero SIN teórico: ningún renglón trae lo que dice Kepler hasta el corte.
    const renglones = await trx('commercial.inventory_count_items').where({ count_id: folio }).select('expected_qty');
    expect(renglones.length).toBeGreaterThan(0);
    expect(renglones.every((x: any) => Number(x.expected_qty) === 0)).toBe(true);

    await svc('cap').setAssignments(folio, 'counter', [U.b1, U.b2, U.c1, U.c2]);
    await svc('cap').setAssignments(folio, 'recounter', [U.r1]);
    await svc('cap').setAssignments(folio, 'supervisor', [U.s1]);
    // `[ICR.PB.4]` Sin reserva nadie puede precontar: el tablero lo dice (ningún anaquel es de la reserva).
    const sinReserva: any = await cola('s1').board(folio);
    expect(sinReserva.reserva).toEqual({ medida: true, tipos: [] });
    expect(sinReserva.racks.filter((r: any) => r.de_la_reserva)).toEqual([]);
    await svc('cap').setReservation(folio, U.b1, ['bodega']);
    await svc('cap').setReservation(folio, U.b2, ['bodega']);
  });

  it('2 · sólo cuenta la bodega reservada, y sólo la PURA; fuera de la reserva la captura se rechaza; el motor no escribe', async () => {
    // ⛔ `[ICR.PB.4]` El camino del TELÉFONO: «Contar», «Mi trabajo» y su guard entran por `counts/mine`. Sin el folio
    // en preconteo ahí, nadie llegaba a precontar (lo encontró la auditoría de diseño; esta prueba llamaba directo).
    const mios: any[] = await svc('b1').myCountingFolios();
    expect(mios.map((x) => x.id)).toContain(folio);
    expect(await toma('c1')).toBe('preconteo');
    const de: Record<'b1' | 'b2', string> = { b1: await toma('b1'), b2: await toma('b2') };
    expect(new Set(Object.values(de))).toEqual(new Set(['BD01', 'BD02']));

    // Fuera de la reserva (un nivel de venta) y sin nivel: rechazados, con su llave.
    const fuera = await rechazo(svc('b1').submitCount(folio, { product_id: P.P3, quantity: 4, scan_uuid: randomUUID(), capture_pass: 1, aisle_id: rack.TA01, capture_kind: 'add', bin_id: bin.TA011 } as never));
    expect(fuera).toEqual({ status: 403, code: 'PRECONTEO_SOLO_RESERVADO' });
    const sinNivel = await rechazo(svc('b1').submitCount(folio, { product_id: P.P1, quantity: 1, scan_uuid: randomUUID(), capture_pass: 1, aisle_id: rack[de.b1], capture_kind: 'add' } as never));
    expect(sinNivel).toEqual({ status: 400, code: 'PRECONTEO_SIN_NIVEL' });
    // El mixto tampoco se captura: su nivel de venta no es de la reserva.
    expect((await rechazo(svc('b1').submitCount(folio, { product_id: P.P6, quantity: 2, scan_uuid: randomUUID(), capture_pass: 1, aisle_id: rack.TM01, capture_kind: 'add', bin_id: bin.TM011 } as never))).code).toBe('PRECONTEO_SOLO_RESERVADO');

    await contar('b1', de.b1);
    await contar('b2', de.b2);
    const fin1: any = await cerrar('b1', de.b1);
    const fin2: any = await cerrar('b2', de.b2);
    // Ya no queda bodega pura: ni el mixto ni la venta se les dan.
    expect(['terminado', 'sin_libres']).toContain(fin1.siguiente.estado);
    expect(['terminado', 'sin_libres']).toContain(fin2.siguiente.estado);

    // ⛔ El motor no escribe nada sin corte: ni una tarea.
    expect(Number((await trx('commercial.inventory_count_recounts').where({ count_id: folio }).count('* as n'))[0].n)).toBe(0);
    const t: any = await cola('s1').board(folio);
    expect(t.preconteo).toBe(true);
    // `[ICR.PB.4]` «X de Y anaqueles de bodega cerrados» sale de aquí: la bodega PURA, con la regla de la cola
    // (ni el mixto TM01 ni la venta TA01), y las dos cerradas.
    expect(t.reserva).toEqual({ medida: true, tipos: ['bodega'] });
    const deBodega = t.racks.filter((r: any) => r.pass === 1 && r.de_la_reserva);
    expect(deBodega.map((r: any) => r.code).sort()).toEqual(['BD01', 'BD02']);
    expect(deBodega.every((r: any) => r.status === 'done')).toBe(true);
    // ⛔ La lista de folios no puede decir el avance de un preconteo con sus renglones (`[ICR.PB.4b]`: es el universo
    // entero, sin teórico, y en preconteo sólo se cuenta la bodega). Por eso la lista dice «en preconteo».
    const enLista: any = (await svc('cap').listCounts(wh)).find((x: any) => x.id === folio);
    expect(Number(enLista.items_counted)).toBeLessThan(Number(enLista.items_total));
  });

  it('3 · el corte: la foto es la del instante del corte, lo preconteado se conserva y el acta pide revisar los sellos', async () => {
    // ⚠️ Artefacto de la transacción única: `now()` es el arranque de la transacción, así que el corte (`now()`) y los
    // cierres del preconteo (`now()`) empatarían. En el piso el preconteo es el día anterior: se lleva un día atrás.
    await trx.raw(`UPDATE commercial.inventory_counts SET started_at = now() - interval '2 days', created_at = now() - interval '2 days' WHERE id = ?`, [folio]);
    await trx.raw(`UPDATE commercial.inventory_count_scan_log SET applied_at = now() - interval '1 day' - interval '5 minutes' WHERE count_id = ?`, [folio]);
    await trx.raw(`UPDATE commercial.inventory_count_level_state SET declared_at = now() - interval '1 day' - interval '1 minute' WHERE count_id = ? AND declared_at IS NOT NULL`, [folio]);
    await trx.raw(`UPDATE commercial.inventory_count_rack_state SET finished_at = now() - interval '1 day' WHERE count_id = ? AND status = 'done'`, [folio]);
    await trx.raw(`UPDATE commercial.inventory_count_assignments SET work_finished_at = now() - interval '1 day' + interval '1 minute' WHERE count_id = ? AND work_finished_at IS NOT NULL`, [folio]);
    // La venta entre el preconteo y el corte.
    await trx.raw(`UPDATE kepler_ods.kdil SET c4 = 4 WHERE sucursal = ? AND c3 = (SELECT sku FROM catalog.products WHERE id = ?)`, [kc, P.P3]);

    // CONTROL: revisar un sello antes del corte no se puede.
    expect((await rechazo(svc('s1').revisarSello(folio, { aisle_id: rack.BD01, sello: 'intacto' }))).code).toBe('SELLO_SIN_CORTE');

    const c: any = await svc('cap').cortarPreconteo(folio, {});
    expect(c).toMatchObject({ status: 'counting', freeze_movements: true, anaqueles_preconteados: 2, anaqueles_a_medias: 0, expected_items: 6 });
    // Cortar otra vez: no está en preconteo.
    expect((await rechazo(svc('cap').cortarPreconteo(folio, {}))).code).toBe('NO_ESTA_EN_PRECONTEO');

    expect(Number((await item('P3')).expected_qty)).toBe(4); // la foto del CORTE, no la del preconteo
    expect(Number((await item('P1')).expected_qty)).toBe(10);
    expect(Number((await item('P1')).count_1)).toBe(10); // lo preconteado se conserva
    expect(Number((await item('P4')).count_1)).toBe(4); // sólo la parte de bodega, por ahora

    const t: any = await cola('s1').board(folio);
    expect(t.preconteo).toBe(false);
    expect(t.racks.filter((r: any) => r.precontado).map((r: any) => codigoDe[r.aisle_id]).sort()).toEqual(['BD01', 'BD02']);
    const rr = await tk.run((x) => reconstruir13(x, folio));
    const cond1 = rr.r.folio.acta().condiciones[0];
    expect(cond1.cumple).toBe(false);
    expect(cond1.detalle).toContain('sellos sin revisar: 2');
    const rep = armarRepeticion(await tk.run((x) => leerParaRepetir(x, folio)));
    expect([...(rep.cfg.precontadores ?? [])].sort()).toEqual([U.b1, U.b2].sort());
  });

  it('4 · los sellos: el propio no; intacto vale; roto deshace y devuelve a la cola; sin preconteo no hay sello', async () => {
    // El tablero ya dice de quién es cada sello: la pantalla no ofrece revisar lo propio (misma regla que SELLO_PROPIO).
    const propio = async (quien: string, code: string) => ((await cola(quien).board(folio)) as any).racks.find((r: any) => r.code === code && r.pass === 1)?.contado_por_mi;
    expect([await propio('b1', 'BD01'), await propio('b1', 'BD02'), await propio('s1', 'BD01'), await propio('b1', 'TA01')]).toEqual([true, false, false, false]);
    expect(await rechazo(svc('b1').revisarSello(folio, { aisle_id: rack.BD01, sello: 'intacto' }))).toEqual({ status: 403, code: 'SELLO_PROPIO' });
    expect(await rechazo(svc('b2').revisarSello(folio, { aisle_id: rack.BD02, sello: 'roto' }))).toEqual({ status: 403, code: 'SELLO_PROPIO' });
    expect((await rechazo(svc('s1').revisarSello(folio, { aisle_id: rack.TA01, sello: 'intacto' }))).code).toBe('SELLO_NO_PRECONTEADO');

    expect(await svc('s1').revisarSello(folio, { aisle_id: rack.BD01, sello: 'intacto' })).toMatchObject({ ok: true, sello: 'intacto', deshechas: 0 });
    expect(await svc('s1').revisarSello(folio, { aisle_id: rack.BD01, sello: 'intacto' })).toMatchObject({ duplicate: true });
    expect((await rechazo(svc('r1').revisarSello(folio, { aisle_id: rack.BD01, sello: 'roto' }))).code).toBe('SELLO_YA_REVISADO');

    const roto: any = await svc('r1').revisarSello(folio, { aisle_id: rack.BD02, sello: 'roto' });
    expect(roto).toMatchObject({ ok: true, sello: 'roto', deshechas: 2 });
    const fila = await trx('commercial.inventory_count_rack_state').where({ count_id: folio, aisle_id: rack.BD02, pass: 1 }).first();
    expect(fila).toMatchObject({ status: 'free', holder_id: null, finished_at: null, seal_status: 'roto', seal_by: U.r1 });
    expect(await item('P2')).toMatchObject({ count_1: null, status: 'pending' });
    expect(Number((await item('P1')).count_1)).toBe(10); // el intacto no se toca

    const rr = await tk.run((x) => reconstruir13(x, folio));
    const cond1 = rr.r.folio.acta().condiciones[0];
    expect(cond1.detalle).not.toContain('sellos sin revisar'); // BD01 revisado, BD02 abierto otra vez
    expect(cond1.detalle).toContain('abiertos');
  });

  it('5 · el día: la bodega rota la recuenta otra persona con reserva, el resto cuenta normal y el acta deja de pedir sellos', async () => {
    // Quien preconteó ya terminó (D-PB7): el capitán le da la bodega del día a otra persona.
    await svc('cap').setReservation(folio, U.c2, ['bodega']);
    expect(await toma('b1')).toBe('terminado');
    const c2 = await toma('c2');
    expect(['BD02', 'TM01']).toContain(c2); // lo de su reserva primero
    const c1 = await toma('c1');
    expect(c1).toBe('TA01'); // ni la bodega ni el mixto: son de la reserva

    await contar('c2', c2);
    await contar('c1', c1);
    await trx('commercial.inventory_count_scan_log').where({ count_id: folio }).andWhere('applied_at', '>=', trx.raw('now()')).update({ applied_at: trx.fn.now() });
    await cerrar('c2', c2);
    await cerrar('c1', c1);
    const otro = c2 === 'BD02' ? 'TM01' : 'BD02';
    expect(await toma('c2')).toBe(otro);
    await contar('c2', otro);
    await trx('commercial.inventory_count_scan_log').where({ count_id: folio }).andWhere('applied_at', '>=', trx.raw('now()')).update({ applied_at: trx.fn.now() });
    await cerrar('c2', otro);

    for (const p of Object.keys(LIBRO) as Prod[]) {
      const i = await item(p);
      expect([p, Number(i.count_1)]).toEqual([p, p === 'P3' ? 4 : LIBRO[p]]);
    }
    const rr = await tk.run((x) => reconstruir13(x, folio));
    const a = rr.r.folio.acta();
    expect(a.condiciones[0]).toMatchObject({ cumple: true, detalle: 'todos cerrados' });
    // `[ICR.PB.6]` (a26ba888b, Edgar 2026-12-08, La Piedad Abastos, opción B): lo precapturado en bodega es la verdad;
    // su garantía es el SELLO, no una muestra. A quien preconteó NO se le sortea muestra (antes sí, y en un folio chico
    // salía como recuento completo que ABRÍA el anaquel sellado: el hallazgo que esta decisión cerró). Quien cuenta el
    // día conserva la suya.
    const muestras = rr.r.folio.todas().filter((x: any) => x.tipo === 'muestra' || x.tipo === 'recuento_completo');
    expect(new Set(muestras.map((x: any) => x.de))).toEqual(new Set([U.c1, U.c2]));
    expect(muestras.some((x: any) => x.de === U.b1)).toBe(false);
    expect(muestras.some((x: any) => x.anaquel === rack.BD01)).toBe(false); // el anaquel sellado nadie lo abre
  });
});
