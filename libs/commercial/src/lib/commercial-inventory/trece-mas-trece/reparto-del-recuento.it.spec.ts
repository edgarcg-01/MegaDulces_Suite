/**
 * ⭐⭐ `[ICR.RP.1]` **Varias personas pidiendo recuento A LA VEZ**, contra Postgres real y con transacciones que se confirman
 * (la copia desechable del simulador de piso), con `TenantKnexService`, la envoltura real.
 *
 * TA01 (4 niveles), TA02 (2), TB01 (2): un producto por nivel, todos contados de más, así que cada nivel pide recuento.
 *
 *  1. Ocho recontadores piden juntos: nadie comparte nivel, ningún anaquel pasa de dos, y quien no cupo espera.
 *  2. Al terminar uno, quien esperaba recibe el lugar libre; así hasta vaciar la lista, midiendo el piso en CADA paso.
 *  3. Con equipo de pasillo, recibe primero lo suyo.
 *  4. Con un anaquel que se está contando, ahí no entra nadie.
 *  5. `[ICR.13+13.DOS]` en Contar: la tercera persona no recibe ayuda en un anaquel que ya tiene dos.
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
const suite = baseRealDisponible('el reparto de Recontar no se ejerce contra base real', '[ICR.RP.1]').medir ? describe : describe.skip;

const NIVELES = ['TA011', 'TA012', 'TA013', 'TA014', 'TA021', 'TA022', 'TB011', 'TB012'];
const RECONTADORES = ['r1', 'r2', 'r3', 'r4', 'r5', 'r6', 'r7', 'r8'];
const GENTE = ['cap', 'c1', 'c2', 'c3', ...RECONTADORES];

suite('[ICR.RP.1] el reparto de Recontar con varias personas a la vez (Postgres real)', () => {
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

  /** El piso como lo tiene la BASE, no como lo cuenta el servicio: es el testigo. */
  const elPiso = async () => {
    const filas = (await conTenant((t) =>
      t('commercial.inventory_count_recounts').where({ count_id: folio, status: 'tomada' }).select('taken_by', 'aisle_id', 'bin_id'),
    )) as { taken_by: string; aisle_id: string; bin_id: string }[];
    const porNivel: Record<string, number> = {};
    const porAnaquel: Record<string, Set<string>> = {};
    for (const f of filas) {
      porNivel[f.bin_id] = (porNivel[f.bin_id] ?? 0) + 1;
      (porAnaquel[f.aisle_id] ??= new Set()).add(f.taken_by);
    }
    return { tomadas: filas.length, maxNivel: Math.max(0, ...Object.values(porNivel)), maxAnaquel: Math.max(0, ...Object.values(porAnaquel).map((x) => x.size)) };
  };

  /** Los tres contadores toman ANTES de que alguien cierre (cerrar entrega el siguiente). Devuelve quién contó qué anaquel. */
  const contarTodo = async (): Promise<Record<string, string>> => {
    const de: Record<string, string> = {};
    for (const q of ['c1', 'c2', 'c3']) de[codigo[((await cola(q).takeNext(folio)) as any).rack.aisle_id]] = q;
    expect(Object.keys(de).sort()).toEqual(['TA01', 'TA02', 'TB01']);
    for (const [r, q] of Object.entries(de)) {
      for (const n of NIVELES.filter((x) => x.startsWith(r)))
        await svc(q).submitCount(folio, { product_id: prod[n], quantity: 14, scan_uuid: randomUUID(), capture_pass: 1, aisle_id: rack[r], capture_kind: 'add', bin_id: bin[n] } as never);
    }
    for (const [r, q] of Object.entries(de)) await cola(q).finish(folio, { aisle_id: rack[r], niveles_vacios: [], por_subir: 0 } as never);
    return de;
  };

  const abrir = async () => {
    const r: any = await svc('cap').openCount({
      warehouse_id: wh, type: 'full', freeze_movements: false, recount_threshold_pct: 5, captain_user_id: U['cap'], method: 'trece_mas_trece', recount_flow: 'differences',
    } as never);
    folio = r.id;
    await svc('cap').setAssignments(folio, 'counter', [U['c1'], U['c2'], U['c3']]);
    await svc('cap').setAssignments(folio, 'recounter', RECONTADORES.map((q) => U[q]));
  };
  const cancelar = () => conTenant((t) => t('commercial.inventory_counts').where({ id: folio }).update({ status: 'cancelled' }));

  beforeAll(async () => {
    base = await crearBaseDesechable(URL, 'reparto');
    knex = knexFactory({ client: 'pg', connection: base.url, pool: { min: 0, max: 10 } });
    for (const m of ['20261214145104_icr_rd1b_reconteo_de_diferencias.js', '20261224150904_icr_pb8_equipos_por_pasillo.js'])
      await (createRequire(__filename)(resolvePath(__dirname, `../../../../../../database/migrations-newdb/${m}`)) as { up: (k: Knex) => Promise<void> }).up(knex);
    await conTenant(async (t) => {
      for (const q of GENTE) {
        const [u] = await t('identity.users').insert({ tenant_id: M, username: `icrrp_${q}`, nombre: q.toUpperCase(), password_hash: 'x', role_name: 'admin' }).returning('id');
        U[q] = u.id;
      }
      const [w] = await t('commercial.warehouses').insert({ tenant_id: M, code: 'ICRRP', name: 'ICR.RP', kepler_code: 'RPX' }).returning('id');
      wh = w.id;
      const [marca] = await t('catalog.brands').insert({ tenant_id: M, nombre: 'ICR.RP marca' }).returning('id');
      for (const [i, n] of NIVELES.entries()) {
        const [b] = await t('commercial.warehouse_bins')
          .insert({ tenant_id: M, warehouse_id: wh, code: n, familia: 'ubicacion', zona: n[0], pasillo: n[1], rack: Number(n.slice(2, 4)), nivel: Number(n[4]), estado: 'activa', pick_sequence: i + 1 })
          .returning('id');
        bin[n] = b.id;
        const sku = `RP${n}`;
        const [p] = await t('catalog.products').insert({ tenant_id: M, brand_id: marca.id, nombre: sku, sku }).returning('id');
        prod[n] = p.id;
        await t('kepler_ods.kdii').insert({ sucursal: 'RPX', c1: sku, c11: 'PZA' });
        await t('kepler_ods.kdil').insert({ sucursal: 'RPX', c1: 'RPX', c2: 0, c3: sku, c4: 10, c8: 0, c9: 0, c6: t.fn.now(), c7: t.fn.now() });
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
    if (folio) await cancelar();
    folio = '';
  });

  it('⭐ ocho piden juntos: uno por nivel, dos por anaquel; los demás esperan y van entrando sin romper la regla', async () => {
    await abrir();
    await contarTodo();
    const pend = await conTenant((t) => t('commercial.inventory_count_recounts').where({ count_id: folio, status: 'pendiente', list: 'diferencia' }).count('* as n'));
    expect(Number(pend[0].n)).toBe(8);

    const r = await Promise.all(RECONTADORES.map((q) => rec(q).siguiente(folio)));
    // Tres anaqueles × 2 = seis lugares para ocho personas.
    expect(await elPiso()).toEqual({ tomadas: 6, maxNivel: 1, maxAnaquel: 2 });
    const mano: Record<string, string | null> = Object.fromEntries(RECONTADORES.map((q, i) => [q, r[i].tarea?.tarea_id ?? null]));
    const esperan = r.filter((x) => x.estado === 'sin_tareas');
    expect(esperan).toHaveLength(2);
    for (const x of esperan) {
      expect(x.rechazos).toEqual({ ANAQUEL_OCUPADO: 2 });
      expect(x.motivo).toContain('En cuanto se libere un lugar');
    }

    // Hasta vaciar: uno termina (recibe la siguiente en la misma respuesta) y los que esperan vuelven a pedir juntos.
    let hechas = 0;
    for (let paso = 0; paso < 40 && hechas < 8; paso++) {
      const quien = RECONTADORES.find((q) => mano[q]);
      if (!quien) throw new Error(`nadie trae tarea y faltan ${8 - hechas}: el reparto se atoró`);
      const h: any = await rec(quien).hacer(folio, mano[quien]!, { cantidad: 14 } as never);
      hechas++;
      mano[quien] = h.siguiente.tarea?.tarea_id ?? null;
      const libres = RECONTADORES.filter((q) => !mano[q]);
      const nuevas = await Promise.all(libres.map((q) => rec(q).siguiente(folio)));
      libres.forEach((q, i) => (mano[q] = nuevas[i].tarea?.tarea_id ?? null));
      const p = await elPiso();
      expect(p.maxNivel).toBeLessThanOrEqual(1);
      expect(p.maxAnaquel).toBeLessThanOrEqual(2);
    }
    expect(hechas).toBe(8);
    const fin = await rec('r1').siguiente(folio);
    expect([fin.estado, fin.rechazos]).toEqual(['sin_tareas', {}]);
  }, 180_000);

  it('el contador con equipo recibe primero el recuento de su pasillo, y soltar libera el lugar', async () => {
    await abrir();
    const deQuien = await contarTodo();
    // El equipo de TB es de quien NO contó TB: lo suyo no se lo puede recontar nadie que lo contó.
    const q = deQuien['TA01'];
    await svc('cap').setCounterAisles(folio, [{ user_id: U[q], aisles: ['TB'] }]);
    const s = await rec(q).siguiente(folio);
    expect(s.tarea?.anaquel?.codigo?.slice(0, 4)).toBe('TB01');
    // CONTROL: sin equipo, a una persona nueva no le toca TB (ahí ya hay alguien): va al pasillo vacío.
    const otra = await rec('r1').siguiente(folio);
    expect(otra.tarea?.anaquel?.codigo?.slice(0, 2)).toBe('TA');
    const nivel = s.tarea!.nivel!.id;
    await rec(q).soltar(folio, s.tarea!.tarea_id);
    expect(await conTenant((t) => t('commercial.inventory_count_recounts').where({ count_id: folio, bin_id: nivel }).first('status', 'taken_by'))).toEqual({ status: 'pendiente', taken_by: null });
  }, 120_000);

  it('en un anaquel que alguien está contando no entra nadie a recontar', async () => {
    await abrir();
    await contarTodo();
    // Se vuelve a abrir TA01 a mano, sólo para la prueba: es el estado de un anaquel tomado.
    await conTenant((t) => t('commercial.inventory_count_rack_state').where({ count_id: folio, aisle_id: rack['TA01'] }).update({ status: 'taken', holder_id: U['cap'], taken_at: t.fn.now(), finished_at: null, finished_by: null, closed_empty: null }));
    const r = await Promise.all(RECONTADORES.map((q) => rec(q).siguiente(folio)));
    const anaqueles = r.flatMap((x) => (x.tarea?.anaquel?.codigo ? [x.tarea.anaquel.codigo.slice(0, 4)] : []));
    expect(anaqueles).not.toContain('TA01');
  }, 120_000);

  it('⛔ [ICR.13+13.DOS] en Contar, siete personas en tres anaqueles: dos por anaquel, y la séptima no recibe ayuda', async () => {
    await abrir();
    await svc('cap').setAssignments(folio, 'recounter', []);
    const siete = ['c1', 'c2', 'c3', 'r1', 'r2', 'r3', 'r4'];
    await svc('cap').setAssignments(folio, 'counter', siete.map((q) => U[q]));
    for (const q of siete.slice(0, 3)) expect(((await cola(q).takeNext(folio)) as any).estado).toBe('asignado');
    const ayudas: any[] = [];
    for (const q of siete.slice(3, 6)) ayudas.push(await cola(q).takeNext(folio));
    expect(ayudas.map((x) => x.estado)).toEqual(['ayuda', 'ayuda', 'ayuda']);
    expect(new Set(ayudas.map((x) => x.ayuda.aisle_id)).size).toBe(3);
    // TA01 tiene cuatro niveles: al dueño le quedan dos sin contar, así que SÍ había qué partir; lo niega la regla de dos.
    const enTa01 = ayudas.find((x) => x.ayuda.aisle_id === rack['TA01']).ayuda;
    expect(enTa01.niveles_del_dueno).toHaveLength(2);
    expect(((await cola('r4').takeNext(folio)) as any).estado).not.toBe('ayuda');
    // Y ningún nivel tiene dos personas: los del ayudante no están entre los del dueño.
    for (const { ayuda } of ayudas) {
      const suyos = new Set(ayuda.mis_niveles.map((x: any) => x.bin_id));
      expect(ayuda.niveles_del_dueno.filter((x: any) => suyos.has(x.bin_id))).toEqual([]);
    }
  }, 120_000);
});
