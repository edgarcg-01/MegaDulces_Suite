/**
 * ⭐ `[ICR.8E.20]` **El recuento más caro se entrega primero**, contra Postgres real y con `TenantKnexService`.
 *
 * El mismo piso que `reparto-del-recuento.it.spec.ts` (TA01 con 4 niveles, TA02 y TB01 con 2; un producto por nivel, todos
 * contados de más). Aquí el costo sale de una vista de prueba con el MISMO nombre y columnas que la real.
 *
 *  1. Mismo folio, mismo piso: sin costo se entrega X; al ponerle costo a otro producto, se entrega ése.
 *  2. Lo caro no rompe los candados: con lo caro en un solo anaquel entran dos, y la tercera persona va a otro.
 *  3. Si el costo no se puede leer, el reparto sigue: nadie se queda sin tarea.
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
const suite = baseRealDisponible('el reparto por dinero no se ejerce contra base real', '[ICR.8E.20]').medir ? describe : describe.skip;

const NIVELES = ['TA011', 'TA012', 'TA013', 'TA014', 'TA021', 'TA022', 'TB011', 'TB012'];
const RECONTADORES = ['r1', 'r2', 'r3', 'r4'];
const GENTE = ['cap', 'c1', 'c2', 'c3', ...RECONTADORES];

suite('[ICR.8E.20] el recuento más caro se entrega primero (Postgres real)', () => {
  let base: BaseDesechable;
  let knex: Knex;
  const U: Record<string, string> = {};
  const bin: Record<string, string> = {};
  const codigo: Record<string, string> = {};
  const rack: Record<string, string> = {};
  const prod: Record<string, string> = {};
  let wh = '';
  let folio = '';

  const ctx = (q: string) => ({ requireTenantId: () => M, get: () => ({ tenantId: M, userId: U[q], username: q }) });
  const tk = (q: string) => new TenantKnexService(knex as never, ctx(q) as never);
  const svc = (q: string) => new InventoryCountService(tk(q) as never, ctx(q) as never, { emitFolioEvent: () => undefined } as never);
  const cola = (q: string) => new InventoryRackQueueService(tk(q) as never, ctx(q) as never);
  const rec = (q: string) => new Recuento13Service(tk(q) as never, ctx(q) as never, svc(q));
  const conTenant = <T>(fn: (t: Knex.Transaction) => Promise<T>) =>
    knex.transaction(async (t) => {
      await t.raw(`SELECT set_config('app.tenant_id', ?, true)`, [M]);
      return fn(t);
    });

  /** El costo de cada nivel; el que no se nombra queda sin costo confiable. */
  const costos = async (de: Record<string, number>) => {
    await knex('public.costo_8e20').del();
    for (const n of NIVELES)
      await knex('public.costo_8e20').insert({ tenant_id: M, warehouse_id: wh, product_id: prod[n], costo_unitario: de[n] ?? null, usable: de[n] !== undefined, veredicto: 'prueba', motivo: null, fuente: 'prueba' });
  };
  const nivelDe = (r: any): string => r.tarea?.nivel?.codigo ?? NIVELES.find((n) => bin[n] === r.tarea?.nivel?.id) ?? 'ninguno';

  const abrirYContar = async () => {
    const r: any = await svc('cap').openCount({
      warehouse_id: wh, type: 'full', freeze_movements: false, recount_threshold_pct: 5, captain_user_id: U['cap'], method: 'trece_mas_trece', recount_flow: 'differences',
    } as never);
    folio = r.id;
    await svc('cap').setAssignments(folio, 'counter', [U['c1'], U['c2'], U['c3']]);
    await svc('cap').setAssignments(folio, 'recounter', RECONTADORES.map((q) => U[q]));
    const de: Record<string, string> = {};
    for (const q of ['c1', 'c2', 'c3']) de[codigo[((await cola(q).takeNext(folio)) as any).rack.aisle_id]] = q;
    for (const [k, q] of Object.entries(de))
      for (const n of NIVELES.filter((x) => x.startsWith(k)))
        await svc(q).submitCount(folio, { product_id: prod[n], quantity: 14, scan_uuid: randomUUID(), capture_pass: 1, aisle_id: rack[k], capture_kind: 'add', bin_id: bin[n] } as never);
    for (const [k, q] of Object.entries(de)) await cola(q).finish(folio, { aisle_id: rack[k], niveles_vacios: [], por_subir: 0 } as never);
  };

  beforeAll(async () => {
    base = await crearBaseDesechable(URL, 'dinero');
    knex = knexFactory({ client: 'pg', connection: base.url, pool: { min: 0, max: 10 } });
    for (const m of ['20261214145104_icr_rd1b_reconteo_de_diferencias.js', '20261224150904_icr_pb8_equipos_por_pasillo.js'])
      await (createRequire(__filename)(resolvePath(__dirname, `../../../../../../database/migrations-newdb/${m}`)) as { up: (k: Knex) => Promise<void> }).up(knex);
    await knex.raw(`CREATE TABLE public.costo_8e20 (tenant_id uuid, warehouse_id uuid, product_id uuid, costo_unitario numeric, usable boolean, veredicto text, motivo text, fuente text)`);
    await knex.raw(`DROP VIEW IF EXISTS analytics.v_inventory_unit_cost CASCADE`);
    await knex.raw(`CREATE VIEW analytics.v_inventory_unit_cost AS SELECT * FROM public.costo_8e20`);
    await conTenant(async (t) => {
      for (const q of GENTE) {
        const [u] = await t('identity.users').insert({ tenant_id: M, username: `icr8e20_${q}`, nombre: q.toUpperCase(), password_hash: 'x', role_name: 'admin' }).returning('id');
        U[q] = u.id;
      }
      const [w] = await t('commercial.warehouses').insert({ tenant_id: M, code: 'ICR8E20', name: 'ICR.8E.20', kepler_code: 'E20' }).returning('id');
      wh = w.id;
      const [marca] = await t('catalog.brands').insert({ tenant_id: M, nombre: 'ICR.8E.20 marca' }).returning('id');
      for (const [i, n] of NIVELES.entries()) {
        const [b] = await t('commercial.warehouse_bins')
          .insert({ tenant_id: M, warehouse_id: wh, code: n, familia: 'ubicacion', zona: n[0], pasillo: n[1], rack: Number(n.slice(2, 4)), nivel: Number(n[4]), estado: 'activa', pick_sequence: i + 1 })
          .returning('id');
        bin[n] = b.id;
        const sku = `E20${n}`;
        const [p] = await t('catalog.products').insert({ tenant_id: M, brand_id: marca.id, nombre: sku, sku }).returning('id');
        prod[n] = p.id;
        await t('kepler_ods.kdii').insert({ sucursal: 'E20', c1: sku, c11: 'PZA' });
        await t('kepler_ods.kdil').insert({ sucursal: 'E20', c1: 'E20', c2: 0, c3: sku, c4: 10, c8: 0, c9: 0, c6: t.fn.now(), c7: t.fn.now() });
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

  it('⭐ el mismo piso, con y sin costo: sin él sale la de siempre; con él, la que más dinero mueve', async () => {
    await costos({});
    await abrirYContar();
    const antes = await rec('r1').siguiente(folio);
    const deSiempre = nivelDe(antes);
    expect(NIVELES).toContain(deSiempre);
    await rec('r1').soltar(folio, antes.tarea!.tarea_id);
    // CONTROL: sin tocar nada más, vuelve a salir la misma.
    const otraVez = await rec('r2').siguiente(folio);
    expect(nivelDe(otraVez)).toBe(deSiempre);
    await rec('r2').soltar(folio, otraVez.tarea!.tarea_id);

    // El más lejano de la lista y en otro anaquel: sin el dinero jamás saldría primero.
    const caro = [...NIVELES].reverse().find((n) => n.slice(0, 4) !== deSiempre.slice(0, 4))!;
    await costos(Object.fromEntries(NIVELES.map((n) => [n, n === caro ? 1000 : 1])));
    expect(nivelDe(await rec('r1').siguiente(folio))).toBe(caro);
    // Tomada la cara, la siguiente persona recibe trabajo del montón, no se queda esperando.
    const segunda = await rec('r2').siguiente(folio);
    expect(NIVELES).toContain(nivelDe(segunda));
    expect(nivelDe(segunda)).not.toBe(caro);
  }, 180_000);

  it('⛔ lo caro no amontona: con lo caro en un solo anaquel entran dos personas, y la tercera va a otro', async () => {
    await costos(Object.fromEntries(NIVELES.map((n) => [n, n.startsWith('TA01') ? 1000 : 1])));
    await abrirYContar();
    const niveles: string[] = [];
    for (const q of ['r1', 'r2', 'r3']) niveles.push(nivelDe(await rec(q).siguiente(folio)));
    expect(niveles.slice(0, 2).map((n) => n.slice(0, 4))).toEqual(['TA01', 'TA01']);
    expect(new Set(niveles).size).toBe(3);
    expect(niveles[2].slice(0, 4)).not.toBe('TA01');
  }, 180_000);

  it('si el costo no se puede leer, el reparto sigue con el orden de siempre', async () => {
    await costos({});
    await abrirYContar();
    await knex.raw(`ALTER VIEW analytics.v_inventory_unit_cost RENAME COLUMN usable TO usable_roto`);
    try {
      const r = await rec('r1').siguiente(folio);
      expect(NIVELES).toContain(nivelDe(r));
      const h: any = await rec('r1').hacer(folio, r.tarea!.tarea_id, { cantidad: 14 } as never);
      expect(NIVELES).toContain(nivelDe(h.siguiente));
    } finally {
      await knex.raw(`ALTER VIEW analytics.v_inventory_unit_cost RENAME COLUMN usable_roto TO usable`);
    }
  }, 180_000);
});
