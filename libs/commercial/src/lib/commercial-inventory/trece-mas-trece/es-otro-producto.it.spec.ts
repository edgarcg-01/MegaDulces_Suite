/**
 * ⭐⭐ `[ICR.8E.19]` **«Es otro producto» al recontar**, contra Postgres real y con `TenantKnexService`.
 *
 * TA01 (3 niveles) y TB01 (1). En cada nivel hay un producto parecido a otro:
 *  · TA011: se anotó A (10 de más; sus 4 están en TB011); en realidad era AA, que nadie anotó.
 *  · TA012: se anotó B y también BB, los dos mal: el correcto ya tiene su recuento en ese mismo nivel.
 *  · TA013: se anotó C y también CC, que cuadra con Kepler: ya está anotado y no espera recuento.
 *
 *  1. Nadie anotó el correcto → entra como captura; el equivocado queda en cero; los dos o ninguno.
 *  2. El correcto espera recuento ahí mismo → ése es su recuento.
 *  3. Lo que se rechaza no deja rastro: el mismo producto, el ya anotado, sin cantidad, quien vio el teórico.
 *  4. Reenviarlo no duplica; con otro dato, se rechaza.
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
const suite = baseRealDisponible('«Es otro producto» no se ejerce contra base real', '[ICR.8E.19]').medir ? describe : describe.skip;

const NIVELES = ['TA011', 'TA012', 'TA013', 'TB011'];
const PRODUCTOS = ['A', 'AA', 'B', 'BB', 'C', 'CC', 'T'];
/** Lo que dice Kepler de cada uno. */
const LIBRO: Record<string, number> = { A: 4, AA: 10, B: 2, BB: 12, C: 2, CC: 6, T: 5 };
const GENTE = ['cap', 'c1', 'c2', 'r1', 'r2'];

suite('[ICR.8E.19] al recontar se corrige el producto equivocado (Postgres real)', () => {
  let base: BaseDesechable;
  let knex: Knex;
  const U: Record<string, string> = {};
  const bin: Record<string, string> = {};
  const rack: Record<string, string> = {};
  const codigo: Record<string, string> = {};
  const prod: Record<string, string> = {};
  let wh = '';
  let folio = '';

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

  /** Abre, cuenta y cierra los dos anaqueles. `recontadores` son quienes piden recuentos. */
  const abrirYContar = async (recontadores = ['r1', 'r2']) => {
    const r: any = await svc('cap').openCount({
      warehouse_id: wh, type: 'full', freeze_movements: false, recount_threshold_pct: 5, captain_user_id: U['cap'], method: 'trece_mas_trece', recount_flow: 'differences',
    } as never);
    folio = r.id;
    await svc('cap').setAssignments(folio, 'counter', [U['c1'], U['c2']]);
    await svc('cap').setAssignments(folio, 'recounter', recontadores.map((q) => U[q]));
    const de: Record<string, string> = {};
    for (const q of ['c1', 'c2']) de[codigo[((await cola(q).takeNext(folio)) as any).rack.aisle_id]] = q;
    await anotar(de['TA01'], 'TA011', 'A', 10);
    await anotar(de['TA01'], 'TA012', 'B', 12);
    await anotar(de['TA01'], 'TA012', 'BB', 3);
    await anotar(de['TA01'], 'TA013', 'C', 6);
    await anotar(de['TA01'], 'TA013', 'CC', 6);
    await anotar(de['TB01'], 'TB011', 'T', 5);
    await anotar(de['TB01'], 'TB011', 'A', 4);
    for (const [k, q] of Object.entries(de)) await cola(q).finish(folio, { aisle_id: rack[k], niveles_vacios: [], por_subir: 0 } as never);
    return de;
  };

  const tarea = (p: string, n: string) =>
    conTenant((t) => t('commercial.inventory_count_recounts').where({ count_id: folio, list: 'diferencia', product_id: prod[p], bin_id: bin[n] }).first()) as Promise<any>;
  const contado = async (p: string) =>
    Number(((await conTenant((t) => t('commercial.inventory_count_items').where({ count_id: folio, product_id: prod[p] }).first('count_1'))) as any)?.count_1 ?? NaN);
  const capturas = (p: string) =>
    conTenant((t) =>
      t('commercial.inventory_count_scan_log as l').join('commercial.inventory_count_items as i', 'i.id', 'l.item_id').where({ 'l.count_id': folio, 'i.product_id': prod[p] }).select('l.*'),
    ) as Promise<any[]>;

  /** Pone la tarea de `p` en `n` en manos de `q` por la puerta de siempre: pide hasta que le toca (suelta las demás). */
  const conLaTarea = async (q: string, p: string, n: string): Promise<string> => {
    const t = await tarea(p, n);
    expect(t?.status).toBe('pendiente');
    // El reparto decide el orden; aquí se toma directo, como quedaría si le hubiera tocado.
    await conTenant((x) => x('commercial.inventory_count_recounts').where({ id: t.id }).update({ status: 'tomada', taken_by: U[q], taken_at: x.raw('clock_timestamp()') }));
    return t.id;
  };
  const codigoDe = async (f: () => Promise<unknown>): Promise<string> => {
    try {
      await f();
      return 'pasó';
    } catch (e: any) {
      return e?.getResponse?.()?.code ?? e?.message ?? String(e);
    }
  };

  beforeAll(async () => {
    base = await crearBaseDesechable(URL, 'otroprod');
    knex = knexFactory({ client: 'pg', connection: base.url, pool: { min: 0, max: 10 } });
    for (const m of ['20261214145104_icr_rd1b_reconteo_de_diferencias.js', '20261224150904_icr_pb8_equipos_por_pasillo.js'])
      await (createRequire(__filename)(resolvePath(__dirname, `../../../../../../database/migrations-newdb/${m}`)) as { up: (k: Knex) => Promise<void> }).up(knex);
    await conTenant(async (t) => {
      for (const q of GENTE) {
        const [u] = await t('identity.users').insert({ tenant_id: M, username: `icr8e19_${q}`, nombre: q.toUpperCase(), password_hash: 'x', role_name: 'admin' }).returning('id');
        U[q] = u.id;
      }
      const [w] = await t('commercial.warehouses').insert({ tenant_id: M, code: 'ICR8E19', name: 'ICR.8E.19', kepler_code: 'E19' }).returning('id');
      wh = w.id;
      const [marca] = await t('catalog.brands').insert({ tenant_id: M, nombre: 'ICR.8E.19 marca' }).returning('id');
      for (const [i, n] of NIVELES.entries()) {
        const [b] = await t('commercial.warehouse_bins')
          .insert({ tenant_id: M, warehouse_id: wh, code: n, familia: 'ubicacion', zona: n[0], pasillo: n[1], rack: Number(n.slice(2, 4)), nivel: Number(n[4]), estado: 'activa', pick_sequence: i + 1 })
          .returning('id');
        bin[n] = b.id;
      }
      for (const p of PRODUCTOS) {
        const sku = `E19${p}`;
        const [x] = await t('catalog.products').insert({ tenant_id: M, brand_id: marca.id, nombre: `Producto ${p}`, sku }).returning('id');
        prod[p] = x.id;
        await t('kepler_ods.kdii').insert({ sucursal: 'E19', c1: sku, c11: 'PZA' });
        await t('kepler_ods.kdil').insert({ sucursal: 'E19', c1: 'E19', c2: 0, c3: sku, c4: LIBRO[p], c8: 0, c9: 0, c6: t.fn.now(), c7: t.fn.now() });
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

  it('⭐ nadie anotó el correcto: el equivocado queda en cero y el correcto entra en el mismo nivel; reenviarlo no duplica', async () => {
    await abrirYContar();
    const id = await conLaTarea('r1', 'A', 'TA011');
    avisos.length = 0;
    const mandar = { otro_producto: { product_id: prod['AA'], cantidad: 10 } };
    const h: any = await rec('r1').hacer(folio, id, mandar as never);
    expect([h.hecho.tarea_id, h.motor]).toEqual([id, 'al_dia']);

    const t = await tarea('A', 'TA011');
    expect([t.status, Number(t.quantity), t.none_found, t.recounted_by]).toEqual(['hecha', 0, true, U['r1']]);
    // La captura equivocada no se borra: el rastro dice quién anotó qué.
    expect(await capturas('A')).toHaveLength(2);
    const aa = await capturas('AA');
    expect(aa.map((x) => [Number(x.quantity_native), x.bin_id, x.applied_by])).toEqual([[10, bin['TA011'], U['r1']]]);
    expect(await contado('AA')).toBe(10);
    // Cuadra con Kepler: nadie tiene que volver a contarlo.
    expect(await tarea('AA', 'TA011')).toBeUndefined();

    // El supervisor lo ve, por su nombre y sin cantidades.
    const e = await rec('cap').estado(folio);
    expect(e.corregidos.map((x) => [x.lugar, x.antes.sku, x.despues.sku, x.por])).toEqual([['TA011', 'E19A', 'E19AA', 'R1']]);
    expect(JSON.stringify(e.corregidos)).not.toContain('cantidad');
    expect(e.no_modelado).toEqual([]);
    expect(e.inconsistencias).toEqual([]);
    expect(e.motor).toMatchObject({ al_dia: true });
    // AA estaba en Prevención («no se encontró»); con la corrección sale solo.
    expect(e.diferencias?.prevencion.total).toBe(0);

    // Se cayó la red después de guardar: el mismo envío es «ya quedó»; con otro número, no.
    const otra: any = await rec('r1').hacer(folio, id, mandar as never);
    expect(otra.hecho.repeated).toBe(true);
    expect(await capturas('AA')).toHaveLength(1);
    expect(await codigoDe(() => rec('r1').hacer(folio, id, { otro_producto: { product_id: prod['AA'], cantidad: 11 } } as never))).toBe('TAREA_YA_HECHA');
    expect(await codigoDe(() => rec('r1').hacer(folio, id, { cantidad: 0 } as never))).toBe('TAREA_YA_HECHA');
  }, 180_000);

  it('si el correcto no cuadra con Kepler, lo recuenta otra persona, nunca quien lo corrigió', async () => {
    await abrirYContar();
    const id = await conLaTarea('r1', 'A', 'TA011');
    await rec('r1').hacer(folio, id, { otro_producto: { product_id: prod['AA'], cantidad: 3 } } as never);
    const nueva = await tarea('AA', 'TA011');
    expect(nueva?.status).toMatch(/pendiente|tomada/);
    expect(nueva.excluded_user_ids).toContain(U['r1']);
    expect(nueva.taken_by).not.toBe(U['r1']);
  }, 180_000);

  it('⭐ el correcto ya esperaba recuento en ese nivel: ése es su recuento, y no nace una captura de más', async () => {
    await abrirYContar();
    const id = await conLaTarea('r1', 'B', 'TA012');
    expect((await tarea('BB', 'TA012')).status).toBe('pendiente');
    await rec('r1').hacer(folio, id, { otro_producto: { product_id: prod['BB'], cantidad: 12 } } as never);
    const [b, bb] = [await tarea('B', 'TA012'), await tarea('BB', 'TA012')];
    expect([b.status, Number(b.quantity)]).toEqual(['hecha', 0]);
    expect([bb.status, Number(bb.quantity), bb.recounted_by]).toEqual(['hecha', 12, U['r1']]);
    expect(await capturas('BB')).toHaveLength(1);
    const e = await rec('cap').estado(folio);
    expect([e.inconsistencias, e.no_modelado, e.motor.al_dia]).toEqual([[], [], true]);
  }, 180_000);

  it('⛔ lo que se rechaza no deja rastro: la tarea sigue tomada y no entra ninguna captura', async () => {
    await abrirYContar();
    const id = await conLaTarea('r1', 'C', 'TA013');
    const con = (o: unknown) => codigoDe(() => rec('r1').hacer(folio, id, o as never));
    expect(await con({ otro_producto: { product_id: prod['C'], cantidad: 6 } })).toBe('ES_EL_MISMO_PRODUCTO');
    expect(await con({ otro_producto: { product_id: prod['CC'], cantidad: 6 } })).toBe('YA_ESTA_ANOTADO_AQUI');
    expect(await con({ otro_producto: { product_id: prod['AA'], cantidad: 0 } })).toBe('OTRO_PRODUCTO_SIN_CANTIDAD');
    expect(await con({ otro_producto: { product_id: prod['AA'], cantidad: 2.5 } })).toBe('CANTIDAD_INVALIDA');
    expect(await con({ otro_producto: { product_id: randomUUID(), cantidad: 3 } })).toBe('PRODUCTO_DESCONOCIDO');
    // Quien vio lo que dice Kepler del correcto ya no es ciego para él.
    await conTenant((t) => t('commercial.inventory_count_book_views').insert({ tenant_id: M, count_id: folio, user_id: U['r1'], product_id: prod['AA'], source: 'prueba' }));
    expect(await con({ otro_producto: { product_id: prod['AA'], cantidad: 3 } })).toBe('RECONTADOR_VIO_EL_TEORICO');

    expect((await tarea('C', 'TA013')).status).toBe('tomada');
    expect(await capturas('AA')).toHaveLength(0);
    // CONTROL: la misma tarea, con una respuesta de siempre, sí entra.
    expect(await con({ none_found: true })).toBe('pasó');
  }, 180_000);

  it('⛔ si el correcto no puede entrar, el equivocado tampoco cambia (los dos o ninguno)', async () => {
    await abrirYContar();
    const id = await conLaTarea('r1', 'A', 'TA011');
    // La captura del correcto falla DESPUÉS de escribir el cero: el supervisor ya la había descartado.
    const s = rec('r1');
    (s as any).conteo = { enLaTransaccion: () => ({ submitCount: async () => { throw new Error('se cayó a la mitad'); } }), unidadesDeConteo: svc('r1').unidadesDeConteo.bind(svc('r1')) };
    expect(await codigoDe(() => s.hacer(folio, id, { otro_producto: { product_id: prod['AA'], cantidad: 10 } } as never))).toBe('se cayó a la mitad');
    const t = await tarea('A', 'TA011');
    expect([t.status, t.quantity, t.note]).toEqual(['tomada', null, null]);
  }, 180_000);
});
