/**
 * `[ICR.13+13.O6.C2]` El recuento del 13+13 por su API, con los servicios REALES y contra una base real (regla 13):
 *
 *  · `siguiente` entrega en orden de llegada lo que el MODELO deja tomar a esa persona, sin teórico ni primer conteo;
 *  · `hacer` pasa el comando por el modelo ANTES de escribir: cantidad inválida, tarea ajena o regla 6 → nada se escribe;
 *  · el motor corre en la misma respuesta: un dirigido que no coincide crea su tercer conteo, que sólo un supervisor toma;
 *  · `teorico` deja huella antes de responder y le quita a quien lo vio la tarea de ese producto;
 *  · el barrido registra sus hallazgos; lo que ve y el folio no trae lo da de alta (`[ICR.13+13.BARRIDO]`,
 *    5c9938c70), y lo que no puede modelar (un producto BORRADO del catálogo) lo niega con su código;
 *  · los dos guards, contra la base: en un 13+13 el contador y el recontador NO pasan a una ruta de supervisor.
 *
 * El piso es físico y conocido (la «verdad» de abajo); el contador c1 se equivoca en X (anota 14, hay 10) y nadie
 * encuentra V, que está en el anaquel que toque barrer. El recontador y los supervisores contestan lo que hay, y al final el modelo
 * tiene que llegar a la verdad: X = 10 y V = 6.
 *
 * ⛔ Sólo base LOCAL (`TP_IT_DB`), verificada por `system_identifier`. Todo en UNA transacción que se revierte.
 * ⚠️ Las capturas del piso llevan `now()` (el inicio de la transacción: empatan); las acciones de recuento,
 * `clock_timestamp()`, que sí avanza. ⚠️ No se ejerce RLS (superusuario).
 */
import { ForbiddenException, Logger } from '@nestjs/common';
import knexFactory, { type Knex } from 'knex';
import { randomUUID } from 'node:crypto';
import { InventoryCountService } from '../inventory-count.service';
import { InventoryRackQueueService } from '../inventory-rack-queue.service';
import { asegurarVistasDelCorte } from '../libro-del-corte.arnes-it';
import { ContarOAsignadoGuard } from '../contar-o-asignado.guard';
import { NoContadorDelFolioGuard, CODIGO_ERES_CONTADOR, CODIGO_SUPERVISOR_DEL_13_13 } from '../no-contador-del-folio.guard';
import { InventoryRackQueueController } from '../inventory-rack-queue.controller';
import { InventoryCountController } from '../inventory-count.controller';
import { Reflector } from '@nestjs/core';
import { reconciliar13, reconstruir13 } from './reconciliador';
import { verificarReglas } from './invariantes';
import { Recuento13Service, PRODUCTO_FUERA_DEL_FOLIO, type HacerRecuento13Dto, type TareaCiega13 } from './recuento13.service';
import { Recuento13Controller } from './recuento13.controller';
import { baseRealDisponible } from '@megadulces/contracts/testing/suite-contra-base-real';

/* eslint-disable @typescript-eslint/no-explicit-any */

const URL = process.env.TP_IT_DB ?? '';
const SID_PROD = '7688376744939610156';
const M = '00000000-0000-0000-0000-00000000d01c';
const suite = baseRealDisponible('el recuento del 13+13 no se ejerce contra base real', '[ICR.13+13.O6.C2]').medir ? describe : describe.skip;

/** Llaves que una respuesta de recuento NUNCA trae (regla 6: quien recuenta no vio el primer conteo ni Kepler). */
const PROHIBIDAS = ['expected_qty', 'esperado', 'count_1', 'quantity', 'cantidad', 'capturado', 'kepler', 'teorico', 'reviewed_user_id', 'de'];
function llavesDe(x: unknown, out = new Set<string>()): Set<string> {
  if (Array.isArray(x)) x.forEach((v) => llavesDe(v, out));
  else if (x && typeof x === 'object')
    for (const [k, v] of Object.entries(x)) {
      out.add(k);
      llavesDe(v, out);
    }
  return out;
}

suite('[ICR.13+13.O6.C2] El recuento del 13+13 por su API (servicios reales, transacción revertida)', () => {
  let knex: Knex;
  let trx: Knex.Transaction;
  let n = 0;
  const s = () => `${(++n).toString(36)}${Math.random().toString(36).slice(2, 6)}`.toUpperCase();
  const U: Record<string, string> = {};
  const errores: string[] = [];

  const tk = {
    run: <T>(fn: (t: Knex.Transaction) => Promise<T>) =>
      trx.transaction(async (sp) => {
        await sp.raw(`SELECT set_config('app.tenant_id', ?, true)`, [M]);
        return fn(sp);
      }),
  };
  const ctx = (uid: string) => ({ requireTenantId: () => M, get: () => ({ tenantId: M, userId: uid, username: 'icr-13-it' }) });
  const cola = (p: string) => new InventoryRackQueueService(tk as never, ctx(U[p]) as never);
  const conteo = (p: string) => new InventoryCountService(tk as never, ctx(U[p]) as never, { emitFolioEvent: () => undefined } as never);
  const rec = (p: string) => new Recuento13Service(tk as never, ctx(U[p]) as never, conteo(p));

  async function rechazo(x: Promise<unknown>): Promise<{ status: number; code?: string; message: string }> {
    try {
      await x;
    } catch (e: any) {
      const r = typeof e?.getResponse === 'function' ? e.getResponse() : null;
      return { status: typeof e?.getStatus === 'function' ? e.getStatus() : -1, code: r?.code, message: String(r?.message ?? e?.message ?? e) };
    }
    throw new Error('Se esperaba un rechazo y la llamada PASÓ.');
  }

  // ── El almacén: 2 anaqueles de 2 niveles, y lo que de verdad hay en cada nivel ─────────────────────────────────
  let folio = '';
  let wh = '';
  const producto: Record<string, string> = {};
  /** `[ICR.13+13.O4]` La clave (SKU) de cada producto, como está en el catálogo. */
  const clave_sku: Record<string, string> = {};
  const item: Record<string, string> = {};
  const racks: string[] = []; // id del anaquel (su nivel 1)
  const niveles: Record<string, string[]> = {};
  /** La verdad física: (nivel, producto) → piezas. V la pone `probarBarrido` en el anaquel que toque barrer: ningún contador la vio. */
  const verdad = new Map<string, number>();
  const verdadTotal: Record<string, number> = { X: 10, Y: 5, Z: 3, V: 6 };
  const clave = (bin: string, k: string) => `${bin}|${k}`;
  const keyDeItem = (id: string) => Object.keys(item).find((k) => item[k] === id)!;

  beforeAll(async () => {
    knex = knexFactory({ client: 'pg', connection: URL, pool: { min: 1, max: 1 } });
    const { rows } = await knex.raw('SELECT system_identifier::text AS sid FROM pg_control_system()');
    if (rows[0].sid === SID_PROD) throw new Error('⛔ TP_IT_DB apunta a PRODUCCIÓN. Abortado.');
    trx = await knex.transaction();
    await trx.raw(`SELECT set_config('app.tenant_id', ?, true)`, [M]);
    await asegurarVistasDelCorte(trx);
    for (const p of ['c1', 'c2', 'r1', 'r2', 'sup', 'sup2', 'edgar', 'ajeno']) {
      const [u] = await trx('identity.users').insert({ tenant_id: M, username: `r13_${p}_${s().toLowerCase()}`, nombre: `R13 ${p}`, password_hash: 'x', role_name: 'admin' }).returning('id');
      U[p] = u.id;
    }
    const [marca] = await trx('catalog.brands').insert({ tenant_id: M, nombre: 'ICR 13+13 recuento' }).returning('id');
    const k = s();
    const kc = `R13${k}`.slice(0, 10);
    const [w] = await trx('commercial.warehouses').insert({ tenant_id: M, code: `R13-${k}`, name: `ICR recuento ${k}`, kepler_code: kc }).returning('id');
    wh = w.id;
    // Kepler: X 10, Y 5, Z 3, V 6. «FUERA» existe en el catálogo pero no en el libro: no es renglón del folio.
    for (const [key, q] of Object.entries({ X: 10, Y: 5, Z: 3, V: 6, FUERA: null as number | null })) {
      const sku = `R13${k}${key}`.slice(0, 20);
      const [p] = await trx('catalog.products').insert({ tenant_id: M, brand_id: marca.id, nombre: `ICR recuento ${key} ${k}`, sku }).returning('id');
      producto[key] = p.id;
      clave_sku[key] = sku;
      // `[ICR.13+13.O6.C3]` La unidad nativa de X la declara su código principal: la tarea la tiene que decir.
      if (key === 'X') await trx('catalog.product_barcodes').insert({ tenant_id: M, sku, barcode: `75${k}1`.slice(0, 20), unit: 'PZA', factor: 1, source: 'icr-13-c3', is_primary: true, product_id: p.id });
      if (q != null) await trx('kepler_ods.kdil').insert({ sucursal: kc, c1: kc, c2: 0, c3: sku, c4: q, c8: 0, c9: 0, c6: trx.fn.now(), c7: trx.fn.now() });
    }
    for (let r = 1; r <= 2; r++) {
      const ids: string[] = [];
      for (let nv = 1; nv <= 2; nv++) {
        const [b] = await trx('commercial.warehouse_bins')
          .insert({ tenant_id: M, warehouse_id: wh, code: `BR${String(r).padStart(2, '0')}${nv}`, familia: 'ubicacion', zona: 'B', pasillo: 'R', rack: r, nivel: nv, estado: 'activa', pick_sequence: r * 10 + nv })
          .returning('id');
        ids.push(b.id);
      }
      racks.push(ids[0]);
      niveles[ids[0]] = ids;
    }
    const abierto: any = await conteo('sup').openCount({ warehouse_id: wh, recount_threshold_pct: 0, recount_threshold_ack: true, method: 'trece_mas_trece', signer_user_id: U.edgar, sample_seed: 'semilla-del-recuento' } as any);
    folio = abierto.id;
    // `[ICR.13+13.RC]` Este recorrido se escribió con la regla vieja (quien contó poco se recuenta completo solo): se abre con ella.
    await trx.raw(`UPDATE commercial.inventory_counts SET method_params = jsonb_set(method_params::jsonb, '{parametros,recuento_completo_automatico}', '1') WHERE id = ?`, [folio]);
    // ⭐ `[ICR.13+13.O6.C3]` (C3-1) El equipo se arma con el MISMO camino que la pantalla (`POST :id/assignments`,
    // `{ role, user_ids }`), no insertando en la base: hasta C3 el recontador de fuera no tenía forma de asignarse.
    for (const [rol, ps] of Object.entries({ counter: ['c1', 'c2'], recounter: ['r1'], supervisor: ['sup', 'sup2'] }))
      expect(await conteo('edgar').setAssignments(folio, rol as any, ps.map((p) => U[p]))).toMatchObject({ ok: true, count: ps.length });
    const filas = (await trx('commercial.inventory_count_items').where({ count_id: folio }).select('id', 'product_id')) as any[];
    for (const [key, pid] of Object.entries(producto)) {
      const f = filas.find((x) => x.product_id === pid);
      if (f) item[key] = f.id;
    }
    vi.spyOn(Logger.prototype, 'error').mockImplementation((m: unknown) => void errores.push(String(m)));
  }, 120_000);

  afterAll(async () => {
    vi.restoreAllMocks();
    if (trx && !trx.isCompleted()) await trx.rollback();
    if (knex) await knex.destroy();
  });

  const capturar = async (p: string, rack: string, nivel: number, k: string, q: number) =>
    trx('commercial.inventory_count_scan_log').insert({
      tenant_id: M, count_id: folio, scan_uuid: randomUUID(), item_id: item[k], slot: 'count_1', applied_by: U[p], applied_at: trx.fn.now(),
      quantity_native: q, quantity: q, aisle_id: rack, bin_id: niveles[rack][nivel - 1], capture_kind: 'add',
    });
  const filaDe = (id: string) => trx('commercial.inventory_count_recounts').where({ id }).first();

  it('el piso: c1 cuenta X de más (14, hay 10) e Y; c2 cuenta Z y declara vacío su nivel 2; los dos terminan', async () => {
    const t1 = await cola('c1').takeNext(folio);
    const t2 = await cola('c2').takeNext(folio);
    const rc1 = t1.rack!.aisle_id!;
    const rc2 = t2.rack!.aisle_id!;
    expect(new Set([rc1, rc2])).toEqual(new Set(racks));
    verdad.set(clave(niveles[rc1][0], 'X'), 10);
    verdad.set(clave(niveles[rc1][1], 'Y'), 5);
    verdad.set(clave(niveles[rc2][0], 'Z'), 3);
    await capturar('c1', rc1, 1, 'X', 14);
    await capturar('c1', rc1, 2, 'Y', 5);
    await capturar('c2', rc2, 1, 'Z', 3);
    // ⛔ `[ICR.13+13.E9]` Mientras trae su anaquel, «Recontar» no le ofrece el folio (`CONTADOR_PUEDE_RECONTAR`).
    expect(await rec('c1').misFolios()).toEqual([]);
    // `[ICR.FL.E1]` Dos anaqueles tomados y sin cerrar; «Mi trabajo» todavía manda a c1 a contar.
    expect((await rec('sup').misFolios())[0]).toMatchObject({ racks_open: 2, recounts_ready: 0 });
    const suyo = async () => ((await conteo('c1').myCountingFolios()) as { id: string; finished: boolean; is_practice: boolean }[]).find((x) => x.id === folio);
    expect(await suyo()).toMatchObject({ finished: false, is_practice: false });
    // ⛔ `[EA-C2]` A media captura, el acta del panel dice qué la detiene por código de anaquel y nombre de persona, nunca por id.
    const det = Object.fromEntries((await rec('sup').estado(folio)).acta.condiciones.map((c) => [c.numero, c.detalle]));
    expect(Object.values(det).filter((d) => /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i.test(d))).toEqual([]);
    expect(det[1]).toBe('abiertos: BR01, BR02');
    expect(det[4]).toBe('sin veredicto de muestra: R13 c1, R13 c2');
    expect((await cola('c1').finish(folio, { aisle_id: rc1, niveles_vacios: [], por_subir: 0 })).siguiente.estado).toBe('terminado');
    expect((await cola('c2').finish(folio, { aisle_id: rc2, niveles_vacios: [niveles[rc2][1]], por_subir: 0 })).siguiente.estado).toBe('terminado');
    const vivas = ((await trx('commercial.inventory_count_recounts').where({ count_id: folio, status: 'pendiente' }).select('list')) as any[]).map((x) => x.list);
    expect(vivas).toContain('dirigido');
    expect(vivas).toContain('busqueda');
    expect(vivas).toContain('barrido');
    expect(errores).toEqual([]);
    // ⭐ `[ICR.FL.E1]` Terminó: ya no se le manda a contar, y lo que la portada le anuncia es lo que la base no le excluye.
    expect(await suyo()).toMatchObject({ finished: true });
    const filas = (await trx('commercial.inventory_count_recounts').where({ count_id: folio, status: 'pendiente' }).whereNot('list', 'barrido_hallazgo')) as any[];
    const [deC1] = await rec('c1').misFolios();
    const esperadas = filas.filter((f) => f.list !== 'tercer_conteo' && !(f.excluded_user_ids ?? []).includes(U.c1)).length;
    expect(esperadas).toBeGreaterThan(0);
    expect(esperadas).toBeLessThan(filas.length);
    expect(deC1).toMatchObject({ racks_open: 0, recounts_ready: esperadas });
  });

  it('⭐ `[ICR.13+13.E13]` un contador que ya terminó pide recuento: recibe uno que NO contó —nunca lo suyo—, y lo suelta', async () => {
    // Antes (papeles exclusivos) el modelo no le daba ninguno (`NO_ES_RECONTADOR`). Edgar, 2026-12-08: «será la misma
    // gente, que se pueda recontar pero no en el que contaron ellos».
    const r = await rec('c1').siguiente(folio);
    expect(r.estado).toBe('asignada');
    const fila = await filaDe(r.tarea!.tarea_id);
    expect(fila).toMatchObject({ status: 'tomada', taken_by: U.c1 });
    expect(fila.excluded_user_ids ?? []).not.toContain(U.c1);
    // Nada de lo que c1 anotó: ni X ni Y (sus productos), ni un renglón o un barrido de su anaquel.
    const rc1 = racks.find((rk) => verdad.has(clave(niveles[rk][0], 'X')))!;
    expect([item.X, item.Y]).not.toContain(fila.item_id);
    expect(fila.aisle_id).not.toBe(rc1);
    expect([...llavesDe(r)].filter((k) => PROHIBIDAS.includes(k))).toEqual([]);
    // Se suelta: lo que sigue empieza como antes (c1 sin tareas tomadas).
    await rec('c1').soltar(folio, r.tarea!.tarea_id);
    expect(await trx('commercial.inventory_count_recounts').where({ count_id: folio, taken_by: U.c1 }).count('* as n').first()).toEqual({ n: '0' });
  });

  it('⭐ `[ICR.13+13.E14]` la excepción a la regla 5: sólo sin nadie más, la autoriza el supervisor del folio, queda en la nota y en el acta, y sólo ESA persona lo recuenta', async () => {
    // Todo en un punto de guardado propio: aquí se saca gente del equipo y se apartan tareas, y lo de abajo no lo ve.
    const afuera = trx;
    trx = await afuera.transaction();
    try {
      const candidata = (await trx('commercial.inventory_count_recounts')
        .where({ count_id: folio, status: 'pendiente' })
        .whereIn('list', ['dirigido', 'muestra', 'escalamiento', 'anaquel', 'recuento_completo'])
        .whereRaw('?::uuid = ANY(excluded_user_ids)', [U.c1])
        .orderBy([{ column: 'created_at' }, { column: 'id' }])
        .first('id', 'list')) as { id: string; list: string } | undefined;
      expect(candidata, 'una tarea pendiente que contó c1').toBeTruthy();
      const id = candidata!.id;
      // CONTROL: con r1 y c2 en el equipo hay quien la haga sin excepción.
      expect(await rechazo(rec('sup2').autorizarExcepcion(folio, id, { persona: U.c1 }))).toMatchObject({ status: 409, code: 'HAY_QUIEN_LA_HAGA' });
      expect((await filaDe(id)).note ?? null).toBeNull();
      // Sin ellos, sólo queda quien la contó: el panel la dice atorada, con c1 como única candidata.
      await trx('commercial.inventory_count_assignments').where({ count_id: folio }).whereIn('user_id', [U.r1, U.c2]).whereIn('assignment_role', ['recounter', 'counter']).del();
      const e = await rec('sup').estado(folio);
      expect(e.atoradas.find((x) => x.tarea_id === id)?.candidatos.map((c) => c.user_id)).toEqual([U.c1]);
      expect(e.puede_autorizar_excepcion).toBe(true);
      // ⛔ Sin excepción, c1 no la recibe; y quien no es supervisor del folio ni capitán no la autoriza.
      const antes = await rec('c1').siguiente(folio);
      expect(antes.tarea?.tarea_id).not.toBe(id);
      if (antes.tarea) await rec('c1').soltar(folio, antes.tarea.tarea_id);
      expect(await rechazo(rec('c1').autorizarExcepcion(folio, id, { persona: U.c1 }))).toMatchObject({ status: 403, code: 'NO_PUEDE_AUTORIZAR' });
      // El supervisor la autoriza: la nota dice quién, a quién, cuándo y por qué, y c1 sale de los excluidos de la fila.
      const x = await rec('sup2').autorizarExcepcion(folio, id, { persona: U.c1 });
      expect(x).toMatchObject({ tarea_id: id, user_id: U.c1, nombre: 'R13 c1', por: U.sup2, por_nombre: 'R13 sup2', motivo: 'Sin más gente disponible' });
      const fila = await filaDe(id);
      expect(fila.excluded_user_ids ?? []).not.toContain(U.c1);
      expect(JSON.parse(fila.note).excepcion_regla5).toEqual([{ persona: U.c1, por: U.sup2, motivo: 'Sin más gente disponible', en: x.en }]);
      expect(await rechazo(rec('sup2').autorizarExcepcion(folio, id, { persona: U.c1 }))).toMatchObject({ status: 409, code: 'EXCEPCION_YA_AUTORIZADA' });
      // c1 la recibe y la hace (las demás pendientes se apartan para que le toque ESA, la base la vuelve a vigilar).
      await trx('commercial.inventory_count_recounts').where({ count_id: folio, status: 'pendiente' }).whereNot({ id }).update({ status: 'cancelada', cancel_reason: 'prueba: apartada' });
      const s1 = await rec('c1').siguiente(folio);
      expect([s1.estado, s1.tarea?.tarea_id]).toEqual(['asignada', id]);
      expect((await rec('c1').hacer(folio, id, { cantidad: 5 })).hecho.tarea_id).toBe(id);
      expect(await filaDe(id)).toMatchObject({ status: 'hecha', recounted_by: U.c1 });
      // La reconstrucción la repite: ninguna inconsistencia de la regla 5, las 8 reglas la aceptan y el acta y el panel la dicen.
      const { r } = await tk.run((sp) => reconstruir13(sp, folio));
      expect(r.inconsistencias.filter((i) => i.codigo === 'RECONTADOR_YA_LO_CONTO')).toEqual([]);
      expect(r.folio.acta().excepciones_regla5.map((y) => [y.persona, y.por, y.motivo])).toEqual([[U.c1, U.sup2, 'Sin más gente disponible']]);
      expect(verificarReglas(r.folio.bitacora).filter((v) => v.regla === 5)).toEqual([]);
      expect((await rec('sup').estado(folio)).excepciones).toEqual([expect.objectContaining({ tarea_id: id, user_id: U.c1, por: U.sup2, estado: 'hecha' })]);
      expect(errores).toEqual([]);
    } finally {
      await trx.rollback();
      trx = afuera;
    }
  });

  it('⛔ [SIM] el supervisor del folio sin terceros conteos pendientes: se le dice eso, no «no eres recontador»', async () => {
    const r = await rec('sup').siguiente(folio);
    expect([r.estado, r.tarea]).toEqual(['sin_tareas', null]);
    expect(r.rechazos['NO_ES_RECONTADOR']).toBeGreaterThan(0);
    expect(r.motivo).toBe('No hay terceros conteos pendientes. Los demás recuentos los hacen los recontadores.');
    expect(await trx('commercial.inventory_count_recounts').where({ count_id: folio, taken_by: U.sup }).count('* as n').first()).toEqual({ n: '0' });
  });

  it('[SIM] el panel dice cuántos renglones anotó cada contador, y la condición 2 nombra su universo', async () => {
    const e = await rec('sup').estado(folio);
    for (const c of e.contadores) expect(c.renglones, c.nombre ?? c.user_id).toBeGreaterThan(0);
    expect(e.acta.condiciones.find((c) => c.numero === 2)?.detalle).toMatch(/^\d+ recuentos de producto por hacer, \d+ productos en espera$/);
  });

  const equipo = (rol: string) =>
    trx('commercial.inventory_count_assignments').where({ count_id: folio, assignment_role: rol }).orderBy('user_id').select('user_id', 'work_finished_at');

  it('⭐ C3-1: volver a guardar el equipo de un 13+13 no borra el «terminó» de nadie, y nadie es contador y recontador a la vez', async () => {
    const antes = await equipo('counter');
    expect(antes.length).toBe(2);
    expect(antes.every((a: any) => a.work_finished_at !== null)).toBe(true);
    // La pantalla manda la lista COMPLETA del rol, aunque no cambie nada.
    await conteo('edgar').setAssignments(folio, 'counter', [U.c1, U.c2]);
    expect(await equipo('counter')).toEqual(antes);
    expect(await rechazo(conteo('edgar').setAssignments(folio, 'recounter', [U.r1, U.c1]))).toMatchObject({ status: 409, code: 'CONTADOR_Y_RECONTADOR' });
    expect(await rechazo(conteo('edgar').setAssignments(folio, 'counter', [U.c1, U.c2, U.r1]))).toMatchObject({ status: 409, code: 'CONTADOR_Y_RECONTADOR' });
    expect((await equipo('recounter')).map((a: any) => a.user_id)).toEqual([U.r1]);
    expect(await equipo('counter')).toEqual(antes);
  });

  let dirigido: TareaCiega13;
  it('⭐ el recontador recibe la MÁS VIEJA (el dirigido de X), con dónde buscarla y sin ningún número; pedir otra vez devuelve la misma', async () => {
    const r = await rec('r1').siguiente(folio);
    expect(r.estado).toBe('asignada');
    dirigido = r.tarea!;
    expect([dirigido.tipo, dirigido.pide, dirigido.producto?.item_id]).toEqual(['dirigido', 'cantidad', item.X]);
    // `[ICR.13+13.O6.C3]` La unidad del renglón viaja con la tarea: la pantalla pregunta «¿cuántas <unidad>?».
    // ⛔ No `unit_label`: en un folio total se guarda NULL. Es la nativa, por el mismo resolvedor que el conteo.
    expect(dirigido.producto?.unidad).toBe('PZA');
    // `[ICR.13+13.O4]` Y la CLAVE: el renglón de un folio total guarda `product_sku` en NULL (control abajo), así que
    // tiene que salir del catálogo. Lo encontró el simulador de piso: la tarea llegaba al teléfono sin clave.
    expect(await trx('commercial.inventory_count_items').where({ id: item.X }).first('product_sku')).toEqual({ product_sku: null });
    expect(dirigido.producto?.sku).toBe(clave_sku.X);
    expect(dirigido.donde_se_anoto.map((x) => x.id)).toEqual([racks.find((rk) => verdad.has(clave(niveles[rk][0], 'X')))]);
    // ⭐ `[ICR.13+13.E12]` A dónde ir: el anaquel y el NIVEL donde se anotó (X no tiene ubicación en el mapa de este folio).
    const iX = racks.indexOf(racks.find((rk) => verdad.has(clave(niveles[rk][0], 'X')))!) + 1;
    expect(dirigido.ir_a).toEqual([{ anaquel: `BR0${iX}`, nivel: 1, ubicacion: `BR0${iX}1`, zona: 'B', por: 'anotado' }]);
    expect([...llavesDe(r)].filter((k) => PROHIBIDAS.includes(k))).toEqual([]);
    expect(await filaDe(dirigido.tarea_id)).toMatchObject({ status: 'tomada', taken_by: U.r1 });
    const otra = await rec('r1').siguiente(folio);
    expect([otra.estado, otra.tarea?.tarea_id]).toEqual(['ya_era_tuya', dirigido.tarea_id]);
  });

  it('⛔ nadie más hace la tarea de r1, y una cantidad inválida no escribe nada', async () => {
    expect(await rechazo(rec('sup').hacer(folio, dirigido.tarea_id, { cantidad: 10 }))).toMatchObject({ status: 409, code: 'TAREA_NO_ES_TUYA' });
    expect(await rechazo(rec('r1').hacer(folio, dirigido.tarea_id, { cantidad: -1 }))).toMatchObject({ status: 400, code: 'CANTIDAD_INVALIDA' });
    expect(await rechazo(rec('r1').hacer(folio, dirigido.tarea_id, { cantidad: 2.5 }))).toMatchObject({ status: 400, code: 'CANTIDAD_INVALIDA' });
    expect((await rechazo(rec('r1').hacer(folio, dirigido.tarea_id, {}))).status).toBe(400);
    expect((await rechazo(rec('r1').hacer(folio, dirigido.tarea_id, { encontrado: 3 }))).status).toBe(400);
    expect(await filaDe(dirigido.tarea_id)).toMatchObject({ status: 'tomada', taken_by: U.r1, quantity: null, recounted_by: null });
  });

  it('⛔ `[ICR.13+13.O4]` si el motor CANCELA la tarea que r1 trae tomada, se le dice con su código: ni «hacer» ni «soltar» lo dejan colgado', async () => {
    // Pasa de verdad: el 2.º error de una muestra cancela lo que faltaba de ella, y alguien puede traer una en la mano.
    // Antes: «Esa tarea no está tomada por ti» al hacerla y «no está tomada por nadie» al soltarla. Lo encontró el simulador.
    const tabla = () => trx('commercial.inventory_count_recounts').where({ id: dirigido.tarea_id });
    // `[ICR.R3b]` Una tarea cancelada no vuelve a «tomada» (la base lo rechaza): la cancelación va en un savepoint que
    // se deshace, y la tarea queda como estaba para lo que sigue.
    await trx.raw('SAVEPOINT r3b_tarea_cancelada');
    try {
      await tabla().update({ status: 'cancelada', cancel_reason: 'prueba: el motor la canceló' });
      expect(await rechazo(rec('r1').hacer(folio, dirigido.tarea_id, { cantidad: 12 }))).toMatchObject({ status: 409, code: 'TAREA_CANCELADA' });
      expect(await rechazo(rec('r1').soltar(folio, dirigido.tarea_id))).toMatchObject({ status: 409, code: 'TAREA_CANCELADA' });
      // CONTROL: nada se escribió.
      expect(await filaDe(dirigido.tarea_id)).toMatchObject({ status: 'cancelada', taken_by: U.r1, quantity: null, recounted_by: null });
    } finally {
      await trx.raw('ROLLBACK TO SAVEPOINT r3b_tarea_cancelada');
    }
    expect(await filaDe(dirigido.tarea_id)).toMatchObject({ status: 'tomada', taken_by: U.r1, quantity: null });
  });

  it('⭐ r1 recuenta X y no coincide con nadie (12): el motor crea el tercer conteo en la misma respuesta, y a r1 no se lo da', async () => {
    const h = await rec('r1').hacer(folio, dirigido.tarea_id, { cantidad: 12 });
    expect([h.hecho.tipo, h.motor]).toEqual(['dirigido', 'al_dia']);
    const hecha = await filaDe(dirigido.tarea_id);
    expect([hecha.status, hecha.recounted_by, Number(hecha.quantity)]).toEqual(['hecha', U.r1, 12]);
    const tercero = await trx('commercial.inventory_count_recounts').where({ count_id: folio, list: 'tercer_conteo', status: 'pendiente' }).first('id', 'item_id', 'excluded_user_ids');
    expect(tercero).toMatchObject({ item_id: item.X });
    expect(tercero.excluded_user_ids).toEqual(expect.arrayContaining([U.c1, U.r1]));
    expect(h.siguiente.tarea?.tipo).not.toBe('tercer_conteo');
    expect([...llavesDe(h)].filter((k) => PROHIBIDAS.includes(k))).toEqual([]);
    // r1 se quedó con la siguiente (mínimos clics): se suelta para que lo de abajo empiece limpio.
    if (h.siguiente.tarea) await rec('r1').soltar(folio, h.siguiente.tarea.tarea_id);
  });

  it('⛔ regla 6: el supervisor que ve el teórico de X pierde el tercer conteo que traía, y ya no lo puede tomar', async () => {
    const t = await rec('sup').siguiente(folio);
    expect([t.estado, t.tarea?.tipo]).toEqual(['asignada', 'tercer_conteo']);
    const v = await rec('sup').teorico(folio, producto.X);
    // ⛔ La cantidad dice su unidad, y es la MISMA en que se pidió la tarea (la nativa). Antes salía de `unit_label`,
    // que en un folio total es NULL: en el folio real el supervisor habría leído «10» sin saber si piezas o cajas.
    expect(v.renglones).toEqual([expect.objectContaining({ item_id: item.X, sku: clave_sku.X, esperado: 10, unidad: 'PZA' })]);
    expect(await trx('commercial.inventory_count_items').where({ id: item.X }).first('unit_label')).toEqual({ unit_label: null });
    expect(v.soltadas).toBe(1);
    expect(await trx('commercial.inventory_count_book_views').where({ count_id: folio, user_id: U.sup, product_id: producto.X }).count('* as n').first()).toEqual({ n: '1' });
    expect(await filaDe(t.tarea!.tarea_id)).toMatchObject({ status: 'pendiente', taken_by: null });
    const otra = await rec('sup').siguiente(folio);
    expect(otra.estado).toBe('sin_tareas');
    expect(otra.rechazos['RECONTADOR_VIO_EL_TEORICO']).toBe(1);
    expect(await rechazo(rec('sup').teorico(folio, producto.FUERA))).toMatchObject({ status: 404 });
  });

  it('soltar: el dueño sí, un supervisor del folio sí, alguien ajeno no', async () => {
    const r = await rec('r1').siguiente(folio);
    expect(r.estado).toBe('asignada');
    const id = r.tarea!.tarea_id;
    expect(await rechazo(rec('c1').soltar(folio, id))).toMatchObject({ status: 409, code: 'TAREA_NO_ES_TUYA' });
    await rec('sup2').soltar(folio, id);
    expect(await filaDe(id)).toMatchObject({ status: 'pendiente', taken_by: null, taken_at: null });
    expect(await rechazo(rec('r1').soltar(folio, id))).toMatchObject({ status: 409, code: 'TAREA_NO_TOMADA' });
  });

  /**
   * ⛔ El barrido se prueba cuando le TOCA a r1 (en orden de llegada), no apartando tareas a mano: una tarea apartada
   * en la base sería un desfase que el motor «corrige» y la prueba mediría su propio arreglo.
   * V (6 en Kepler, ningún contador la vio) está en el último nivel del primer anaquel que toque barrer.
   */
  async function probarBarrido(t: TareaCiega13): Promise<HacerRecuento13Dto> {
    const nivelV = t.niveles[t.niveles.length - 1].id;
    verdad.set(clave(nivelV, 'V'), 6);
    const otroRack = racks.find((rk) => rk !== t.anaquel!.id)!;
    const cuantos = () => trx('commercial.inventory_count_recounts').where({ count_id: folio, list: 'barrido_hallazgo' }).count('* as n').first();
    const antes = await cuantos();
    expect(await rechazo(rec('r1').hacer(folio, t.tarea_id, { vistos: [{ bin_id: niveles[otroRack][0], product_id: producto.V, cantidad: 6 }] }))).toMatchObject({ status: 400, code: 'NIVEL_DESCONOCIDO' });
    // `[ICR.13+13.BARRIDO]` (5c9938c70, 2026-12-08): lo que el barrido ve y el folio no trae se da de ALTA si el
    // producto vive en el catálogo (la alta la fija F-04 en el catálogo de escenarios). Sigue negado uno BORRADO, y
    // la negativa no escribe nada. Antes se probaba con FUERA vivo; esa llamada hoy pasa y CIERRA el barrido.
    await trx('catalog.products').where({ id: producto.FUERA }).update({ deleted_at: trx.fn.now() });
    try {
      expect(await rechazo(rec('r1').hacer(folio, t.tarea_id, { vistos: [{ bin_id: nivelV, product_id: producto.FUERA, cantidad: 1 }] }))).toMatchObject({ status: 409, code: PRODUCTO_FUERA_DEL_FOLIO });
    } finally {
      await trx('catalog.products').where({ id: producto.FUERA }).update({ deleted_at: null });
    }
    expect(await trx('commercial.inventory_count_items').where({ count_id: folio, product_id: producto.FUERA }).count('* as n').first()).toEqual({ n: '0' });
    expect((await rechazo(rec('r1').hacer(folio, t.tarea_id, { vistos: [{ bin_id: nivelV, product_id: producto.V, cantidad: 3 }, { bin_id: nivelV, product_id: producto.V, cantidad: 3 }] }))).status).toBe(400);
    expect(await rechazo(rec('r1').hacer(folio, t.tarea_id, { vistos: [{ bin_id: nivelV, product_id: producto.V, cantidad: 0 }] }))).toMatchObject({ status: 400, code: 'CANTIDAD_INVALIDA' });
    expect(await cuantos()).toEqual(antes);
    expect(await filaDe(t.tarea_id)).toMatchObject({ status: 'tomada', taken_by: U.r1 });
    barridoProbado = { tarea: t.tarea_id, nivel: nivelV, anaquel: t.anaquel!.id };
    return { vistos: [{ bin_id: nivelV, product_id: producto.V, cantidad: 6 }] };
  }
  let barridoProbado: { tarea: string; nivel: string; anaquel: string } | null = null;

  it('⭐ el recontador y el otro supervisor terminan TODO contestando lo que hay (siguiendo la tarea que les llega en la respuesta); el modelo llega a la verdad', async () => {
    const hechas: string[] = [];
    const contestar = async (t: TareaCiega13): Promise<HacerRecuento13Dto> => {
      const k = t.producto ? keyDeItem(t.producto.item_id) : null;
      if (t.pide === 'vistos') return barridoProbado ? { vistos: [] } : probarBarrido(t);
      if (t.pide === 'encontrado') return { encontrado: verdadTotal[k!] };
      if (t.tipo === 'dirigido' || t.tipo === 'tercer_conteo') return { cantidad: verdadTotal[k!] };
      return { cantidad: k ? (verdad.get(clave(t.nivel!.id, k)) ?? 0) : 0 };
    };
    for (let vuelta = 0; vuelta < 10; vuelta++) {
      let alguien = false;
      for (const p of ['r1', 'sup2']) {
        let t = (await rec(p).siguiente(folio)).tarea;
        for (let i = 0; t && i < 40; i++) {
          alguien = true;
          if (p === 'r1') expect(t.tipo).not.toBe('tercer_conteo');
          if (p === 'sup2') expect(t.tipo).toBe('tercer_conteo');
          const h = await rec(p).hacer(folio, t.tarea_id, await contestar(t));
          expect(h.motor).toBe('al_dia');
          expect([...llavesDe(h)].filter((x) => PROHIBIDAS.includes(x))).toEqual([]);
          hechas.push(`${p}:${t.tipo}`);
          t = h.siguiente.tarea;
        }
      }
      if (!alguien) break;
    }
    // Medido: el piso de arriba pide exactamente esto (más el dirigido de X, que se hizo antes).
    expect([...new Set(hechas)].sort()).toEqual(['r1:barrido', 'r1:busqueda', 'r1:recuento_completo', 'sup2:tercer_conteo']);
    expect(hechas.filter((x) => x === 'r1:recuento_completo')).toHaveLength(4); // los 4 renglones de c1 y c2 (uno es el nivel vacío)
    expect(barridoProbado).not.toBeNull();
    const hallazgos = ((await trx('commercial.inventory_count_recounts').where({ count_id: folio, list: 'barrido_hallazgo', parent_id: barridoProbado!.tarea }).select('item_id', 'bin_id', 'aisle_id', 'quantity', 'status', 'recounted_by')) as any[]).map((x) => ({ ...x, quantity: Number(x.quantity) }));
    expect(hallazgos).toEqual([{ item_id: item.V, bin_id: barridoProbado!.nivel, aisle_id: barridoProbado!.anaquel, quantity: 6, status: 'hecha', recounted_by: U.r1 }]);
    expect(await trx('commercial.inventory_count_recounts').where({ count_id: folio }).whereIn('status', ['pendiente', 'tomada']).whereNot('list', 'barrido_hallazgo').count('* as n').first()).toEqual({ n: '0' });

    const fin = await tk.run((t) => reconciliar13(t, folio, U.sup));
    expect([fin.insertadas, fin.canceladas, fin.inconsistencias, fin.no_modelado]).toEqual([0, 0, [], []]);
    const { r } = await tk.run((t) => reconstruir13(t, folio));
    expect(Object.fromEntries(['X', 'Y', 'Z', 'V'].map((k) => [k, r.folio.final(item[k])]))).toEqual({ X: 10, Y: 5, Z: 3, V: 6 });
    expect(fin.acta.condiciones.map((c) => [c.numero, c.medida, c.cumple])).toEqual([1, 2, 3, 4, 5].map((k) => [k, true, true]));
    expect(fin.acta.cumple).toBe(true);
    expect(errores).toEqual([]);
  }, 120_000);

  it('⛔ C3-1: no se puede quitar del equipo a quien ya recontó (sus recuentos dejarían de valer); a quien no, sí', async () => {
    expect(await rechazo(conteo('edgar').setAssignments(folio, 'recounter', []))).toMatchObject({ status: 409, code: 'YA_TIENE_RECUENTOS' });
    // sup2 hizo el tercer conteo.
    expect(await rechazo(conteo('edgar').setAssignments(folio, 'supervisor', [U.sup]))).toMatchObject({ status: 409, code: 'YA_TIENE_RECUENTOS' });
    await conteo('edgar').setAssignments(folio, 'recounter', [U.r1, U.r2]);
    expect((await equipo('recounter')).map((a: any) => a.user_id)).toEqual([U.r1, U.r2].sort());
    await conteo('edgar').setAssignments(folio, 'recounter', [U.r1]);
    expect((await equipo('recounter')).map((a: any) => a.user_id)).toEqual([U.r1]);
    // Y el folio sigue igual de reconstruible: el equipo no tocó ninguna decisión.
    const fin = await tk.run((t) => reconciliar13(t, folio, U.sup));
    expect([fin.insertadas, fin.canceladas, fin.inconsistencias]).toEqual([0, 0, []]);
  });

  it('C3-2 (regla 13): «Abrir folio» abre un 13+13 con el MISMO cuerpo que manda la pantalla', async () => {
    // El literal es el de `cuerpoDelTotal` (apps/view, comercial-inventory-sessions.component.ts), fijado también en
    // `comercial-inventory-sessions.trece.spec.ts`. Va en un savepoint propio que se revierte: no toca el folio del resto.
    const sp0 = await trx.transaction();
    try {
      const tk0 = {
        run: <T>(fn: (t: Knex.Transaction) => Promise<T>) =>
          sp0.transaction(async (sp) => {
            await sp.raw(`SELECT set_config('app.tenant_id', ?, true)`, [M]);
            return fn(sp);
          }),
      };
      await sp0.raw(`SELECT set_config('app.tenant_id', ?, true)`, [M]);
      const k = s();
      const kc = `R13B${k}`.slice(0, 10);
      const [w] = await sp0('commercial.warehouses').insert({ tenant_id: M, code: `R13B-${k}`, name: `ICR pantalla ${k}`, kepler_code: kc }).returning('id');
      const [marca] = await sp0('catalog.brands').insert({ tenant_id: M, nombre: `ICR pantalla ${k}` }).returning('id');
      const sku = `R13B${k}`.slice(0, 20);
      await sp0('catalog.products').insert({ tenant_id: M, brand_id: marca.id, nombre: `ICR pantalla ${k}`, sku });
      await sp0('kepler_ods.kdil').insert({ sucursal: kc, c1: kc, c2: 0, c3: sku, c4: 4, c8: 0, c9: 0, c6: sp0.fn.now(), c7: sp0.fn.now() });
      const pantalla = {
        warehouse_id: w.id,
        type: 'full',
        freeze_movements: true,
        blind_double_count: false,
        recount_threshold_pct: 5,
        captain_user_id: U.edgar,
        method: 'trece_mas_trece',
      };
      const svc = new InventoryCountService(tk0 as never, ctx(U.sup) as never, { emitFolioEvent: () => undefined } as never);
      const r: any = await svc.openCount(pantalla as any);
      const f = await sp0('commercial.inventory_counts').where({ id: r.id }).first();
      expect(f).toMatchObject({ method: 'trece_mas_trece', blind_double_count: false, freeze_movements: true, captain_user_id: U.edgar, type: 'full' });
      expect(Number(f.recount_threshold_pct)).toBe(5);
      const params = typeof f.method_params === 'string' ? JSON.parse(f.method_params) : f.method_params;
      // ⛔ La pantalla no inventa al firmante (D-F13: Edgar): el folio nace sin él y nadie puede firmar hasta que se fije.
      expect(params).toMatchObject({ version: 2, firmante_user_id: null, parametros: { recuento_completo_automatico: 0 } });
      // CONTROL: la misma pantalla con la doble vuelta encendida en un 13+13 la niega el servidor (por eso la manda apagada).
      const r2 = await rechazo(svc.openCount({ ...pantalla, blind_double_count: true } as any));
      expect(r2.status).toBe(400);
    } finally {
      await sp0.rollback().catch(() => undefined);
    }
  });

  it('C3: «Recontar» sabe a qué folio entrar: el recontador y el supervisor lo ven con su papel y la sucursal por nombre; el contador, al terminar lo suyo', async () => {
    const [f] = await rec('r1').misFolios();
    expect(f).toMatchObject({ id: folio, es_prueba: false, papeles: ['recounter'], recuenta_como_contador: false });
    expect(f.sucursal).toMatch(/^ICR recuento /);
    expect((await rec('sup').misFolios()).map((x) => [x.id, x.papeles])).toEqual([[folio, ['supervisor']]]);
    // ⭐ `[ICR.13+13.E9]` c1 ya terminó y no trae anaquel: el folio le aparece, como contador que recuenta (al contar, no:
    // lo prueba «el piso»).
    expect((await rec('c1').misFolios()).map((x) => [x.id, x.papeles, x.recuenta_como_contador])).toEqual([[folio, ['counter'], true]]);
    // La ruta no lleva guard de asignación (la pide «Mi trabajo» para todos): lo que la hace segura es que sólo lee
    // las asignaciones de quien pregunta. Quien no está en el equipo recibe la lista vacía, no la del folio.
    expect(await rec('edgar').misFolios()).toEqual([]);
    expect([...llavesDe(f)].filter((k) => PROHIBIDAS.includes(k))).toEqual([]);
  });

  it('el estado del supervisor: motor al día, quién hizo qué, y ⛔ ninguna cantidad', async () => {
    const e = await rec('sup').estado(folio);
    expect(e.supervisores.map((x) => x.user_id).sort()).toEqual([U.sup, U.sup2].sort());
    expect(e.folio).toMatchObject({ id: folio, es_prueba: false });
    expect(e.folio.sucursal).toMatch(/^ICR recuento /);
    expect(e.motor).toEqual({ al_dia: true, faltan: 0, sobran: 0 });
    expect(e.tomadas).toEqual([]);
    expect(e.recontadores).toEqual([{ user_id: U.r1, nombre: 'R13 r1' }]);
    expect(e.contadores.every((c) => c.termino !== null)).toBe(true);
    expect(e.tareas.find((t) => t.tipo === 'tercer_conteo')).toMatchObject({ hecha: 1 });
    expect(e.inconsistencias).toEqual([]);
    expect([...llavesDe(e)].filter((k) => ['expected_qty', 'esperado', 'count_1', 'quantity', 'cantidad', 'modelo', 'servicio', 'kepler'].includes(k))).toEqual([]);
    expect(e.capturas_vs_count_1.no_cuadran.every((x) => typeof x === 'string')).toBe(true);
  });

  it('⛔ un folio que no es 13+13 no tiene recuento ni estado', async () => {
    await trx('commercial.inventory_counts').where({ id: folio }).update({ method: 'dos_vueltas' });
    try {
      expect(await rechazo(rec('r1').siguiente(folio))).toMatchObject({ status: 409, code: 'NO_ES_13_13' });
      expect(await rechazo(rec('sup').estado(folio))).toMatchObject({ status: 409, code: 'NO_ES_13_13' });
      // `[ICR.13+13.O6.C3]` El recontador de fuera es del 13+13: en otro folio no se asigna.
      expect(await rechazo(conteo('edgar').setAssignments(folio, 'recounter', [U.r1]))).toMatchObject({ status: 400 });
      expect(await rec('r1').misFolios()).toEqual([]);
    } finally {
      await trx('commercial.inventory_counts').where({ id: folio }).update({ method: 'trece_mas_trece' });
    }
  });

  describe('los guards, contra la base', () => {
    const usuario = (p: string) => ({ sub: U[p], tenant_id: M, role_name: 'supervisor', username: `r13_${p}`, permissions: {} });
    const http = (user: unknown, handler?: () => unknown) => {
      const request = { user, params: { id: folio }, method: 'GET', url: '/x' };
      return { getType: () => 'http', getHandler: () => handler ?? (() => undefined), getClass: () => Recuento13Controller, switchToHttp: () => ({ getRequest: () => request }) } as never;
    };
    const reflector = { getAllAndOverride: () => false } as never;

    it('⛔ NoContadorDelFolioGuard: en un 13+13 (una vuelta) el contador, el recontador y —C3-3— el supervisor del folio NO pasan a una ruta sin marca; quien no está en el equipo sí', async () => {
      const g = new NoContadorDelFolioGuard(reflector, trx as never);
      for (const p of ['c1', 'r1']) {
        const e = await g.canActivate(http(usuario(p))).catch((x) => x);
        expect(e).toBeInstanceOf(ForbiddenException);
        expect((e as ForbiddenException).getResponse()).toMatchObject({ code: CODIGO_ERES_CONTADOR });
      }
      // `[ICR.13+13.O6.C3]` El supervisor del folio hace el tercer conteo: en las rutas de SU folio es ciego (regla 6).
      const e = await g.canActivate(http(usuario('sup'))).catch((x) => x);
      expect(e).toBeInstanceOf(ForbiddenException);
      expect((e as ForbiddenException).getResponse()).toMatchObject({ code: CODIGO_SUPERVISOR_DEL_13_13 });
      await expect(g.canActivate(http(usuario('ajeno')))).resolves.toBe(true);
    });

    it('⭐ C3-3: las rutas marcadas en los controladores reales abren al supervisor del folio y a nadie más del equipo; sin folio en la URL no se le niega nada', async () => {
      const g = new NoContadorDelFolioGuard(new Reflector(), trx as never);
      const rec = Recuento13Controller.prototype as any;
      const cola = InventoryRackQueueController.prototype as any;
      const marcadas: [unknown, () => unknown][] = [
        [Recuento13Controller, rec.estado],
        [Recuento13Controller, rec.teorico],
        // `[ICR.13+13.RC]` La orden de recontar todo lo de quien contó poco: del supervisor del folio, nadie más del equipo.
        [Recuento13Controller, rec.recuentoCompleto],
        [InventoryRackQueueController, cola.board],
      ];
      const ctx = (user: unknown, clase: unknown, handler: () => unknown, id: string | null = folio) => {
        const request = { user, params: id ? { id } : {}, method: 'GET', url: '/x' };
        return { getType: () => 'http', getHandler: () => handler, getClass: () => clase, switchToHttp: () => ({ getRequest: () => request }) } as never;
      };
      for (const [clase, h] of marcadas) {
        await expect(g.canActivate(ctx(usuario('sup'), clase, h))).resolves.toBe(true);
        // La marca es del SUPERVISOR: el contador y el recontador siguen ciegos ahí.
        await expect(g.canActivate(ctx(usuario('c1'), clase, h))).rejects.toBeInstanceOf(ForbiddenException);
        await expect(g.canActivate(ctx(usuario('r1'), clase, h))).rejects.toBeInstanceOf(ForbiddenException);
      }
      // Control: una ruta real del mismo folio SIN la marca (el mapa del conteo) le sigue cerrada.
      const sinMarca = await g.canActivate(ctx(usuario('sup'), InventoryRackQueueController, cola.mapa)).catch((x) => x);
      expect((sinMarca as ForbiddenException).getResponse()).toMatchObject({ code: CODIGO_SUPERVISOR_DEL_13_13 });
      // Sin folio en la URL: el supervisor no queda fuera de las pantallas de otros folios.
      await expect(g.canActivate(ctx(usuario('sup'), InventoryRackQueueController, cola.mapa, null))).resolves.toBe(true);
    });

    it('ContarOAsignadoGuard: las rutas de recuento (marcadas en el controlador real) abren al recontador, al supervisor y al contador del folio, no a un ajeno', async () => {
      const g = new ContarOAsignadoGuard(trx as never, undefined);
      const proto = Recuento13Controller.prototype as any;
      for (const ruta of ['siguiente', 'hacer', 'soltar']) {
        await expect(g.canActivate(http(usuario('r1'), proto[ruta]))).resolves.toBe(true);
        await expect(g.canActivate(http(usuario('sup2'), proto[ruta]))).resolves.toBe(true);
        // `[ICR.13+13.E9]` (decisión del PM, 2026-12-08, dc3afebec): el contador del folio también recuenta lo que NO
        // contó, así que la ruta le abre. Abrir no es dejar hacer: que nunca reciba lo suyo lo prueba `[ICR.13+13.E13]`.
        await expect(g.canActivate(http(usuario('c1'), proto[ruta]))).resolves.toBe(true);
        await expect(g.canActivate(http(usuario('ajeno'), proto[ruta]))).rejects.toBeInstanceOf(ForbiddenException);
      }
      // Control: una ruta sin la marca sigue siendo del contador.
      await expect(g.canActivate(http(usuario('c1')))).resolves.toBe(true);
      await expect(g.canActivate(http(usuario('r1')))).rejects.toBeInstanceOf(ForbiddenException);
    });

    it('⭐ C3 (frontera): el buscador ciego del folio —lo usan el barrido del recontador y «Ver el teórico» del panel— pasa los DOS guards para el recontador y el supervisor del folio', async () => {
      // La pantalla del supervisor y la de «Recontar» llaman a `GET :id/products/search` del controlador del conteo,
      // que no es el del recuento: si cualquiera de sus dos guards les cerrara, el barrido no podría anotar y el
      // panel no podría pedir un teórico. Se prueba con el handler REAL y sus marcas reales.
      const buscar = (InventoryCountController.prototype as any).buscarProductos as () => unknown;
      const ctx = (user: unknown) => {
        const request = { user, params: { id: folio }, method: 'GET', url: '/x' };
        return { getType: () => 'http', getHandler: () => buscar, getClass: () => InventoryCountController, switchToHttp: () => ({ getRequest: () => request }) } as never;
      };
      const ciego = new NoContadorDelFolioGuard(new Reflector(), trx as never);
      const asignado = new ContarOAsignadoGuard(trx as never, undefined);
      for (const p of ['r1', 'sup', 'sup2', 'c1']) {
        await expect(ciego.canActivate(ctx(usuario(p))), `ciego · ${p}`).resolves.toBe(true);
        await expect(asignado.canActivate(ctx(usuario(p))), `asignado · ${p}`).resolves.toBe(true);
      }
      // Control: quien no está en el equipo ni trae la clave de contar no busca en el folio.
      await expect(asignado.canActivate(ctx(usuario('ajeno')))).rejects.toBeInstanceOf(ForbiddenException);
    });
  });
});
