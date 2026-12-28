/**
 * ⭐ `[ICR.8E.8]` **Pasar un anaquel** y `[ICR.8E.9]` **agregar lo que se saltaron en un nivel cerrado**, contra Postgres real y
 * con `TenantKnexService`: lo que el supervisor hace desde su panel sin pedirle la cuenta a nadie.
 *
 * Tres anaqueles de cuatro niveles. La cola los reparte al azar: aquí se habla de «el de c1» y «el de c2».
 *
 * ⛔ Sólo corre con `TP_IT_DB` apuntando a una base LOCAL que no sea prod.
 */
import { randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';
import { resolve as resolvePath } from 'node:path';
import knexFactory, { type Knex } from 'knex';
import { TenantKnexService } from '@megadulces/platform-core';
import { baseRealDisponible } from '@megadulces/contracts/testing/suite-contra-base-real';
import { InventoryCountService } from '../inventory-count.service';
import { InventoryRackQueueService } from '../inventory-rack-queue.service';
import { crearBaseDesechable, type BaseDesechable } from './base-desechable.arnes-it';
import { Recuento13Service } from './recuento13.service';

/* eslint-disable @typescript-eslint/no-explicit-any */

const URL = process.env.TP_IT_DB ?? '';
const M = '00000000-0000-0000-0000-00000000d01c';
const suite = baseRealDisponible('Pasar un anaquel y agregar lo que faltó no se ejercen contra base real', '[ICR.8E.8]').medir ? describe : describe.skip;

const NIVELES = ['TA01', 'TB01', 'TC01'].flatMap((r) => [1, 2, 3, 4].map((n) => `${r}${n}`));
const PRODUCTOS = ['A', 'B', 'C', 'D'];
/** Lo que dice Kepler de cada uno. */
const LIBRO: Record<string, number> = { A: 4, B: 10, C: 7, D: 5 };
const GENTE = ['cap', 'c1', 'c2', 'c3', 'r1'];

suite('[ICR.8E.8][ICR.8E.9] el supervisor pasa un anaquel y agrega lo que faltó (Postgres real)', () => {
  let base: BaseDesechable;
  let knex: Knex;
  const U: Record<string, string> = {};
  const bin: Record<string, string> = {};
  const rack: Record<string, string> = {};
  const codigo: Record<string, string> = {};
  const prod: Record<string, string> = {};
  let wh = '';
  let folio = '';
  /** El anaquel que le tocó a cada quien. */
  let suyo: Record<string, string> = {};

  const ctx = (q: string) => ({ requireTenantId: () => M, get: () => ({ tenantId: M, userId: U[q], username: q }) });
  const tk = (q: string) => new TenantKnexService(knex as never, ctx(q) as never);
  const avisos: unknown[] = [];
  const svc = (q: string) => new InventoryCountService(tk(q) as never, ctx(q) as never, { emitFolioEvent: (...x: unknown[]) => avisos.push(x) } as never);
  const cola = (q: string) => new InventoryRackQueueService(tk(q) as never, ctx(q) as never);
  const rec = (q: string) => new Recuento13Service(tk(q) as never, ctx(q) as never, svc(q));
  const conTenant = <T>(fn: (t: Knex.Transaction) => Promise<T>) =>
    knex.transaction(async (t) => {
      await t.raw(`SELECT set_config('app.tenant_id', ?, true)`, [M]);
      return fn(t);
    });

  const anotar = (q: string, n: string, p: string, cuantos: number) =>
    svc(q).submitCount(folio, { product_id: prod[p], quantity: cuantos, scan_uuid: randomUUID(), capture_pass: 1, aisle_id: rack[n.slice(0, 4)], capture_kind: 'add', bin_id: bin[n] } as never);

  /** Abre y le da un anaquel a cada uno de los que se piden. */
  const abrir = async (...toman: string[]) => {
    const r: any = await svc('cap').openCount({
      warehouse_id: wh, type: 'full', freeze_movements: false, recount_threshold_pct: 5, captain_user_id: U['cap'], method: 'trece_mas_trece', recount_flow: 'differences',
    } as never);
    folio = r.id;
    await svc('cap').setAssignments(folio, 'counter', [U['c1'], U['c2'], U['c3']]);
    await svc('cap').setAssignments(folio, 'recounter', [U['r1']]);
    suyo = {};
    for (const q of toman) suyo[q] = codigo[((await cola(q).takeNext(folio)) as any).rack.aisle_id];
  };
  const estadoDe = (r: string) => conTenant((t) => t('commercial.inventory_count_rack_state').where({ count_id: folio, aisle_id: rack[r], pass: 1 }).first()) as Promise<any>;
  const pasar = (r: string, q: string, part: 'todo' | 'mitad' = 'todo') => cola('cap').pasar(folio, { aisle_id: rack[r], pass: 1, to_user_id: U[q], part, reason: 'prueba' });
  const capturasDe = (p: string) =>
    conTenant((t) =>
      t('commercial.inventory_count_scan_log as l').join('commercial.inventory_count_items as i', 'i.id', 'l.item_id').where({ 'l.count_id': folio, 'i.product_id': prod[p] }).select('l.*'),
    ) as Promise<any[]>;
  const tarea = (p: string) => conTenant((t) => t('commercial.inventory_count_recounts').where({ count_id: folio, list: 'diferencia', product_id: prod[p] }).first()) as Promise<any>;
  const codigoDe = async (f: () => Promise<unknown>): Promise<string> => {
    try {
      await f();
      return 'pasó';
    } catch (e: any) {
      return e?.getResponse?.()?.code ?? e?.message ?? String(e);
    }
  };

  beforeAll(async () => {
    base = await crearBaseDesechable(URL, 'pasaragregar');
    knex = knexFactory({ client: 'pg', connection: base.url, pool: { min: 0, max: 10 } });
    for (const m of ['20261214145104_icr_rd1b_reconteo_de_diferencias.js', '20261224150904_icr_pb8_equipos_por_pasillo.js', '20261228030153_icr_8e9_motivo_de_la_captura_tardia.js'])
      await (createRequire(__filename)(resolvePath(__dirname, `../../../../../../database/migrations-newdb/${m}`)) as { up: (k: Knex) => Promise<void> }).up(knex);
    await conTenant(async (t) => {
      for (const q of GENTE) {
        const [u] = await t('identity.users').insert({ tenant_id: M, username: `icr8e9_${q}`, nombre: q.toUpperCase(), password_hash: 'x', role_name: 'admin' }).returning('id');
        U[q] = u.id;
      }
      const [w] = await t('commercial.warehouses').insert({ tenant_id: M, code: 'ICR8E9', name: 'ICR.8E.9', kepler_code: 'E09' }).returning('id');
      wh = w.id;
      const [marca] = await t('catalog.brands').insert({ tenant_id: M, nombre: 'ICR.8E.9 marca' }).returning('id');
      for (const [i, n] of NIVELES.entries()) {
        const [b] = await t('commercial.warehouse_bins')
          .insert({ tenant_id: M, warehouse_id: wh, code: n, familia: 'ubicacion', zona: n[0], pasillo: n[1], rack: Number(n.slice(2, 4)), nivel: Number(n[4]), estado: 'activa', pick_sequence: i + 1 })
          .returning('id');
        bin[n] = b.id;
      }
      for (const p of PRODUCTOS) {
        const sku = `E09${p}`;
        const [x] = await t('catalog.products').insert({ tenant_id: M, brand_id: marca.id, nombre: `Producto ${p}`, sku }).returning('id');
        prod[p] = x.id;
        await t('kepler_ods.kdii').insert({ sucursal: 'E09', c1: sku, c11: 'PZA' });
        await t('kepler_ods.kdil').insert({ sucursal: 'E09', c1: 'E09', c2: 0, c3: sku, c4: LIBRO[p], c8: 0, c9: 0, c6: t.fn.now(), c7: t.fn.now() });
      }
      for (const r of (await t('commercial.v_warehouse_racks').where({ warehouse_id: wh }).select('id', 'code')) as { id: string; code: string }[]) {
        rack[r.code.slice(0, 4)] = r.id;
        codigo[r.id] = r.code.slice(0, 4);
      }
    });
  }, 240_000);

  afterAll(async () => {
    if (knex) await knex.destroy();
    if (base) await base.destruir();
  }, 60_000);

  afterEach(async () => {
    if (folio) await conTenant((t) => t('commercial.inventory_counts').where({ id: folio }).update({ status: 'cancelled' }));
    folio = '';
  });

  // ─── [ICR.8E.8] ───

  it('⭐ «todo»: cambia de dueño, lo contado se queda, y lo que el teléfono del anterior traía sin subir todavía entra', async () => {
    await abrir('c1');
    const mio = suyo['c1'];
    await anotar('c1', `${mio}1`, 'A', 4);
    const r: any = await pasar(mio, 'c3');
    expect([r.ok, r.de, r.a.user_id, r.capturas_conservadas, r.niveles]).toEqual([true, U['c1'], U['c3'], 1, null]);
    const f = await estadoDe(mio);
    expect([f.status, f.holder_id]).toEqual(['taken', U['c3']]);
    expect(f.held_by).toEqual(expect.arrayContaining([U['c1'], U['c3']]));
    // Quien lo recibe toca «Dame el siguiente» y le sale ése; el anterior recibe otro, no el mismo.
    const c3: any = await cola('c3').takeNext(folio);
    expect([c3.estado, codigo[c3.rack.aisle_id]]).toEqual(['ya_era_tuyo', mio]);
    const c1: any = await cola('c1').takeNext(folio);
    expect(codigo[c1.rack.aisle_id]).not.toBe(mio);
    expect(await codigoDe(() => anotar('c1', `${mio}2`, 'B', 1))).toBe('pasó');
    expect(await codigoDe(() => anotar('c3', `${mio}2`, 'B', 9))).toBe('pasó');
  }, 180_000);

  it('⛔ no se relaja ninguna regla de la cola, y lo que se rechaza no mueve nada', async () => {
    await abrir('c1', 'c2');
    const antes = await estadoDe(suyo['c1']);
    expect(await codigoDe(() => pasar(suyo['c1'], 'c1'))).toBe('YA_ES_SUYO');
    expect(await codigoDe(() => pasar(suyo['c1'], 'c2'))).toBe('TRAE_OTRO_ANAQUEL');
    expect(await codigoDe(() => pasar(suyo['c1'], 'r1'))).toBe('NO_ES_CONTADOR_DEL_FOLIO');
    expect(await estadoDe(suyo['c1'])).toEqual(antes);
    await cola('c1').finish(folio, { aisle_id: rack[suyo['c1']], niveles_vacios: NIVELES.filter((n) => n.startsWith(suyo['c1'])).map((n) => bin[n]), vacio: true, por_subir: 0 } as never);
    expect(await codigoDe(() => pasar(suyo['c1'], 'c3'))).toBe('ANAQUEL_CERRADO');
  }, 180_000);

  it('⭐ «mitad»: el dueño sigue, quien ayuda se lleva la mitad de lo que falta, y no cabe una tercera persona', async () => {
    await abrir('c1');
    const mio = suyo['c1'];
    await anotar('c1', `${mio}1`, 'A', 4);
    const r: any = await pasar(mio, 'c3', 'mitad');
    expect(r.niveles.length).toBeGreaterThan(0);
    expect(r.niveles).not.toContain(`${mio}1`);
    expect((await estadoDe(mio)).holder_id).toBe(U['c1']);
    const c3: any = await cola('c3').takeNext(folio);
    expect([c3.estado, c3.ayuda.mis_niveles.map((n: any) => n.code)]).toEqual(['ayuda', r.niveles]);
    expect(await codigoDe(() => pasar(mio, 'c2', 'mitad'))).toBe('NADA_QUE_REPARTIR');
  }, 180_000);

  it('a quien ya había terminado se le vuelve a dar trabajo: su teléfono deja de decir «Terminaste»', async () => {
    await abrir('c1');
    await conTenant((t) => t('commercial.inventory_count_assignments').where({ count_id: folio, user_id: U['c3'], assignment_role: 'counter' }).update({ work_finished_at: t.fn.now() }));
    expect(((await cola('c3').takeNext(folio)) as any).estado).toBe('terminado');
    await pasar(suyo['c1'], 'c3');
    const c3: any = await cola('c3').takeNext(folio);
    expect([c3.estado, codigo[c3.rack.aisle_id]]).toEqual(['ya_era_tuyo', suyo['c1']]);
  }, 180_000);

  // ─── [ICR.8E.9] ───

  /** Una persona cuenta y cierra los tres anaqueles: en el primero anotó A; los otros dos los declaró vacíos. */
  const todoCerrado = async (): Promise<string[]> => {
    await abrir();
    await svc('cap').setAssignments(folio, 'counter', [U['c1']]);
    const hechos: string[] = [];
    for (let i = 0; i < 3; i++) {
      const r = codigo[((await cola('c1').takeNext(folio)) as any).rack.aisle_id];
      if (i === 0) await anotar('c1', `${r}1`, 'A', 4);
      const vacios = NIVELES.filter((n) => n.startsWith(r) && !(i === 0 && n.endsWith('1'))).map((n) => bin[n]);
      await cola('c1').finish(folio, { aisle_id: rack[r], niveles_vacios: vacios, ...(i === 0 ? {} : { vacio: true }), por_subir: 0 } as never);
      hechos.push(r);
    }
    return hechos;
  };
  const agregar = (nivel: string, p: string, cantidad: number, o: Record<string, unknown> = {}, q = 'cap') =>
    rec(q).agregarFaltante(folio, { nivel, product_id: prod[p], cantidad, motivo: 'Se saltaron el fondo', envio: randomUUID(), ...o } as never);

  it('⭐ entra en el nivel cerrado, a nombre de quien lo agrega y con su motivo; el nivel deja de estar vacío; repetirlo no duplica', async () => {
    const [mio] = await todoCerrado();
    const envio = randomUUID();
    // La etiqueta se escribe como sea: con guion, espacio o en minúsculas.
    const r = await agregar(`${mio.toLowerCase()}-2`, 'D', 5, { envio });
    expect([r.repetido, r.motor]).toEqual([false, 'al_dia']);
    expect(r.agregados.map((x) => [x.lugar, x.sku, x.motivo, x.por])).toEqual([[`${mio}2`, 'E09D', 'Se saltaron el fondo', 'CAP']]);
    expect((await capturasDe('D')).map((c) => [Number(c.quantity_native), c.bin_id, c.applied_by, c.late_reason])).toEqual([[5, bin[`${mio}2`], U['cap'], 'Se saltaron el fondo']]);
    const nivel: any = await conTenant((t) => t('commercial.inventory_count_level_state').where({ count_id: folio, bin_id: bin[`${mio}2`], pass: 1 }).first());
    expect(nivel?.empty).toBe(false);
    expect((await estadoDe(mio)).status).toBe('done');
    // Cuadra con Kepler: nadie lo recuenta, y sale de «no se encontró».
    expect(await tarea('D')).toBeUndefined();
    const e = await rec('cap').estado(folio);
    expect([e.inconsistencias, e.no_modelado, e.motor.al_dia, e.agregados.length]).toEqual([[], [], true, 1]);
    expect(JSON.stringify(e.agregados)).not.toContain('cantidad');

    expect((await agregar(`${mio}2`, 'D', 5, { envio })).repetido).toBe(true);
    expect(await capturasDe('D')).toHaveLength(1);
  }, 180_000);

  it('en un anaquel que se cerró sin mercancía, el anaquel deja de decir que está vacío', async () => {
    const [, otro] = await todoCerrado();
    expect((await estadoDe(otro)).closed_empty).toBe(true);
    await agregar(`${otro}3`, 'D', 5);
    expect((await estadoDe(otro)).closed_empty).toBeNull();
    const e = await rec('cap').estado(folio);
    expect([e.inconsistencias, e.no_modelado, e.motor.al_dia]).toEqual([[], [], true]);
  }, 180_000);

  it('⭐ si no cuadra con Kepler, lo recuenta otra persona, nunca quien lo agregó', async () => {
    const [mio] = await todoCerrado();
    await agregar(`${mio}3`, 'B', 6);
    const t = await tarea('B');
    expect(t?.status).toMatch(/pendiente|tomada/);
    expect(t.excluded_user_ids).toContain(U['cap']);
    expect(t.taken_by).not.toBe(U['cap']);
  }, 180_000);

  it('⛔ lo que no se puede agregar no deja rastro', async () => {
    await abrir('c1');
    expect(await codigoDe(() => agregar(`${suyo['c1']}2`, 'D', 5))).toBe('ANAQUEL_ABIERTO');
    await conTenant((t) => t('commercial.inventory_counts').where({ id: folio }).update({ status: 'cancelled' }));
    const [mio] = await todoCerrado();
    expect(await codigoDe(() => agregar('ZZ999', 'D', 5))).toBe('NIVEL_NO_EXISTE');
    expect(await codigoDe(() => agregar(`${mio}1`, 'A', 5))).toBe('YA_ESTA_EN_ESE_NIVEL');
    expect(await codigoDe(() => agregar(`${mio}2`, 'D', 2.5))).toBe('CANTIDAD_INVALIDA');
    expect(await codigoDe(() => agregar(`${mio}2`, 'D', 5, { product_id: randomUUID() }))).toBe('PRODUCTO_DESCONOCIDO');
    await conTenant((t) => t('commercial.inventory_count_book_views').insert({ tenant_id: M, count_id: folio, user_id: U['cap'], product_id: prod['D'], source: 'prueba' }));
    expect(await codigoDe(() => agregar(`${mio}2`, 'D', 5))).toBe('RECONTADOR_VIO_EL_TEORICO');
    expect(await capturasDe('D')).toHaveLength(0);
    // CONTROL: otro producto, en el mismo nivel, sí entra.
    expect(await codigoDe(() => agregar(`${mio}2`, 'C', 7))).toBe('pasó');
  }, 180_000);
});
