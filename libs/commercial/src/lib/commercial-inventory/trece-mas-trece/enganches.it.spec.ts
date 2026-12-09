/**
 * `[ICR.13+13.O6.C1]` Los enganches del 13+13 en los servicios REALES, contra una base real (regla 13):
 *
 *  · `openCount` abre un folio 13+13 con sus parámetros congelados y su semilla, y niega lo que no es 13+13;
 *  · `takeNext` no le da anaquel al recontador de fuera, respeta la pausa del alto temprano y, cuando ya no hay
 *    nada para un contador, lo TERMINA (de ahí se sortea su muestra) y corre el motor;
 *  · `join` se niega (regla 4: un nivel, un dueño);
 *  · `finish` corre el motor al cerrar un anaquel entero: lo que el modelo pide aparece en la cola.
 *
 * ⛔ Sólo base LOCAL (`TP_IT_DB`), verificada por `system_identifier`. Todo en UNA transacción que se revierte;
 * cada `tk.run` del servicio es un SAVEPOINT, así que un fallo del motor se revierte solo, como en prod.
 * ⚠️ Dentro de una sola transacción `now()` no avanza: todas las horas empatan y el motor las ordena por tipo
 * (capturas, vacíos, cierres, términos). El orden real entre anaqueles lo prueba `reconciliador.it.spec.ts`.
 * ⚠️ No se ejerce RLS (superusuario).
 */
import { Logger } from '@nestjs/common';
import knexFactory, { type Knex } from 'knex';
import { randomUUID } from 'node:crypto';
import { InventoryGateService } from '../compuerta/compuerta.service';
import { InventoryCountService } from '../inventory-count.service';
import { InventoryRackQueueService, SIN_ANAQUEL_13, TERMINADO_13, TRECE_UN_NIVEL_UN_DUENO } from '../inventory-rack-queue.service';
import { asegurarVistasDelCorte } from '../libro-del-corte.arnes-it';
import { PARAMETROS_13_13 } from './reglas';
import { leerParaRepetir } from './entradas-de-la-base';
import { reconciliar13 } from './reconciliador';

/* eslint-disable @typescript-eslint/no-explicit-any */

const URL = process.env.TP_IT_DB ?? '';
const SID_PROD = '7688376744939610156';
const M = '00000000-0000-0000-0000-00000000d01c';
const local = /@(localhost|127\.0\.0\.1):\d+\//.test(URL);
const suite = URL && local ? describe : describe.skip;
if (!URL) console.log('[ICR.13+13.O6.C1] NO MEDIDO: sin TP_IT_DB los enganches del 13+13 no se ejercen contra base real.');

suite('[ICR.13+13.O6.C1] Los enganches del 13+13 en la cola y al abrir el folio (servicios reales, transacción revertida)', () => {
  let knex: Knex;
  let trx: Knex.Transaction;
  let n = 0;
  const s = () => `${(++n).toString(36)}${Math.random().toString(36).slice(2, 6)}`.toUpperCase();
  const U: Record<string, string> = {};
  let marca = '';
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

  async function rechazo(x: Promise<unknown>): Promise<{ status: number; code?: string; message: string }> {
    try {
      await x;
    } catch (e: any) {
      const r = typeof e?.getResponse === 'function' ? e.getResponse() : null;
      return { status: typeof e?.getStatus === 'function' ? e.getStatus() : -1, code: r?.code, message: String(r?.message ?? e?.message ?? e) };
    }
    throw new Error('Se esperaba un rechazo y la llamada PASÓ.');
  }

  /** Un almacén con su libro en Kepler y su croquis: `racks` anaqueles de 2 niveles. */
  async function almacen(libro: Record<string, number>, racks: number) {
    const k = s();
    const clave = `I13${k}`.slice(0, 10);
    const [w] = await trx('commercial.warehouses').insert({ tenant_id: M, code: `I13-${k}`, name: `ICR 13+13 ${k}`, kepler_code: clave }).returning('id');
    const producto: Record<string, string> = {};
    for (const [key, q] of Object.entries(libro)) {
      const sku = `T13${k}${key}`.slice(0, 20);
      const [p] = await trx('catalog.products').insert({ tenant_id: M, brand_id: marca, nombre: `ICR 13+13 ${key} ${k}`, sku }).returning('id');
      producto[key] = p.id;
      await trx('kepler_ods.kdil').insert({ sucursal: clave, c1: clave, c2: 0, c3: sku, c4: q, c8: 0, c9: 0, c6: trx.fn.now(), c7: trx.fn.now() });
    }
    const niveles: Record<string, string[]> = {}; // rack id (su nivel 1) → [nivel 1, nivel 2]
    for (let r = 1; r <= racks; r++) {
      const ids: string[] = [];
      for (let nv = 1; nv <= 2; nv++) {
        const [b] = await trx('commercial.warehouse_bins')
          .insert({ tenant_id: M, warehouse_id: w.id, code: `TA${String(r).padStart(2, '0')}${nv}`, familia: 'ubicacion', zona: 'T', pasillo: 'A', rack: r, nivel: nv, estado: 'activa', pick_sequence: r * 10 + nv })
          .returning('id');
        ids.push(b.id);
      }
      niveles[ids[0]] = ids;
    }
    return { wh: w.id as string, producto, niveles };
  }

  const abrir = (wh: string, extra: Record<string, unknown> = {}) =>
    conteo('sup').openCount({ warehouse_id: wh, recount_threshold_pct: 0, recount_threshold_ack: true, ...extra } as any);

  beforeAll(async () => {
    knex = knexFactory({ client: 'pg', connection: URL, pool: { min: 1, max: 1 } });
    const { rows } = await knex.raw('SELECT system_identifier::text AS sid FROM pg_control_system()');
    if (rows[0].sid === SID_PROD) throw new Error('⛔ TP_IT_DB apunta a PRODUCCIÓN. Abortado.');
    trx = await knex.transaction();
    await trx.raw(`SELECT set_config('app.tenant_id', ?, true)`, [M]);
    const creado = await asegurarVistasDelCorte(trx);
    if (creado.length) console.log(`[ICR.13+13] creado dentro de la transacción (se revierte): ${creado.join(', ')}`);
    for (const p of ['c1', 'c2', 'c3', 'c4', 'r1', 'sup', 'edgar']) {
      const [u] = await trx('identity.users').insert({ tenant_id: M, username: `i13_${p}_${s().toLowerCase()}`, nombre: `I13 ${p}`, password_hash: 'x', role_name: 'admin' }).returning('id');
      U[p] = u.id;
    }
    const [b] = await trx('catalog.brands').insert({ tenant_id: M, nombre: 'ICR 13+13 marca' }).returning('id');
    marca = b.id;
    // ⛔ El motor nunca frena el conteo y por eso su fallo sólo se REGISTRA: aquí se escucha, para que no pase callado.
    vi.spyOn(Logger.prototype, 'error').mockImplementation((m: unknown) => void errores.push(String(m)));
  }, 120_000);

  afterAll(async () => {
    vi.restoreAllMocks();
    if (trx && !trx.isCompleted()) await trx.rollback();
    if (knex) await knex.destroy();
  });

  describe('abrir el folio', () => {
    it('⛔ lo que no es un 13+13 se niega con su motivo, antes de tocar la base', async () => {
      const { wh } = await almacen({ X: 1 }, 1);
      expect(await rechazo(abrir(wh, { method: 'tres_vueltas' }))).toMatchObject({ status: 400, message: 'method desconocido: tres_vueltas' });
      expect((await rechazo(abrir(wh, { method: 'trece_mas_trece', type: 'cycle' }))).message).toMatch(/folio total/);
      expect((await rechazo(abrir(wh, { method: 'trece_mas_trece', blind_double_count: true }))).message).toMatch(/una sola vuelta/);
      expect((await rechazo(abrir(wh, { method: 'trece_mas_trece', sample_seed: 'corta' }))).message).toMatch(/8 caracteres/);
      expect((await rechazo(abrir(wh, { method: 'trece_mas_trece', signer_user_id: 'edgar' }))).message).toMatch(/signer_user_id/);
      expect(await trx('commercial.inventory_counts').where({ warehouse_id: wh }).count('* as n').first()).toEqual({ n: '0' });
    });

    it('un 13+13 nace con sus parámetros congelados, su firmante y su semilla —que no viaja en la respuesta—; el de siempre, no', async () => {
      const a = await almacen({ X: 10, Y: 5 }, 1);
      const r: any = await abrir(a.wh, { method: 'trece_mas_trece', signer_user_id: U.edgar, sample_seed: 'semilla-del-ensayo' });
      expect([r.method, r.blind_double_count, 'sample_seed' in r, r.expected_items]).toEqual(['trece_mas_trece', false, false, 2]);
      const f = await trx('commercial.inventory_counts').where({ id: r.id }).first('method', 'method_params', 'sample_seed', 'blind_double_count');
      expect(f).toEqual({
        method: 'trece_mas_trece',
        // `[ICR.13+13.RC]` Versión 2: el recuento completo de quien contó poco lo ordena el supervisor (`recuento_completo_automatico: 0`).
        method_params: { version: 2, parametros: { ...PARAMETROS_13_13 }, firmante_user_id: U.edgar },
        sample_seed: 'semilla-del-ensayo',
        blind_double_count: false,
      });
      // Control: el mismo servicio sin `method` abre el de siempre.
      const b = await almacen({ X: 1 }, 1);
      const r2: any = await abrir(b.wh);
      expect(await trx('commercial.inventory_counts').where({ id: r2.id }).first('method', 'blind_double_count', 'sample_seed')).toEqual({ method: 'dos_vueltas', blind_double_count: true, sample_seed: null });
      expect(r2.method).toBe('dos_vueltas');
    });

    it('sin semilla dada, el 13+13 se abre con una al azar (y queda escrita)', async () => {
      const a = await almacen({ X: 3 }, 1);
      const r: any = await abrir(a.wh, { method: 'trece_mas_trece' });
      const f = await trx('commercial.inventory_counts').where({ id: r.id }).first('sample_seed');
      expect(f.sample_seed).toMatch(/^[0-9a-f-]{36}$/);
    });
  });

  it('⭐ cerrar un anaquel SIN terminar ya pone a trabajar a los recontadores: el dirigido está en la cola al instante', async () => {
    const a = await almacen({ X: 10, Y: 2 }, 2);
    const folio = ((await abrir(a.wh, { method: 'trece_mas_trece', sample_seed: 'semilla-sin-terminar' })) as any).id;
    await trx('commercial.inventory_count_assignments').insert({ tenant_id: M, count_id: folio, user_id: U.c1, assignment_role: 'counter' });
    const filas = (await trx('commercial.inventory_count_items').where({ count_id: folio }).select('id', 'product_id')) as any[];
    const itemX = filas.find((f) => f.product_id === a.producto.X).id;
    const t = await cola('c1').takeNext(folio);
    const rack = t.rack!.aisle_id!;
    await trx('commercial.inventory_count_scan_log').insert({
      tenant_id: M, count_id: folio, scan_uuid: randomUUID(), item_id: itemX, slot: 'count_1', applied_by: U.c1, applied_at: trx.fn.now(),
      quantity_native: 14, quantity: 14, aisle_id: rack, bin_id: a.niveles[rack][0], capture_kind: 'add',
    });
    const r = await cola('c1').finish(folio, { aisle_id: rack, niveles_vacios: [a.niveles[rack][1]], por_subir: 0 });
    expect(r.siguiente.estado).toBe('asignado'); // queda el otro anaquel: c1 sigue contando, no terminó
    expect(await termino13(folio, 'c1')).toBeNull();
    const vivas = (await trx('commercial.inventory_count_recounts').where({ count_id: folio }).whereIn('status', ['pendiente', 'tomada']).select('list', 'item_id')) as any[];
    expect(vivas).toEqual([{ list: 'dirigido', item_id: itemX }]);
  });

  const termino13 = async (folio: string, p: string) =>
    (await trx('commercial.inventory_count_assignments').where({ count_id: folio, user_id: U[p] }).first('work_finished_at'))?.work_finished_at ?? null;

  describe('la cola de un folio 13+13', () => {
    let folio = '';
    let a: Awaited<ReturnType<typeof almacen>>;
    const rackDe: Record<string, string> = {};
    let item: Record<string, string> = {};

    const capturar = async (p: string, nivel: number, k: string, q: number) => {
      const rack = rackDe[p];
      await trx('commercial.inventory_count_scan_log').insert({
        tenant_id: M, count_id: folio, scan_uuid: randomUUID(), item_id: item[k], slot: 'count_1', applied_by: U[p], applied_at: trx.fn.now(),
        quantity_native: q, quantity: q, aisle_id: rack, bin_id: a.niveles[rack][nivel - 1], capture_kind: 'add',
      });
    };
    const vivas = async () =>
      ((await trx('commercial.inventory_count_recounts').where({ count_id: folio }).whereIn('status', ['pendiente', 'tomada']).select('list', 'reviewed_user_id')) as any[])
        .map((x) => `${x.list}${x.reviewed_user_id ? `:${Object.keys(U).find((k) => U[k] === x.reviewed_user_id)}` : ''}`)
        .sort();
    const termino = async (p: string) => (await trx('commercial.inventory_count_assignments').where({ count_id: folio, user_id: U[p] }).first('work_finished_at'))?.work_finished_at ?? null;

    beforeAll(async () => {
      a = await almacen({ X: 10, Y: 5, Z: 3, W: 4 }, 3);
      folio = ((await abrir(a.wh, { method: 'trece_mas_trece', signer_user_id: U.edgar, sample_seed: 'semilla-de-la-cola' })) as any).id;
      // `[ICR.13+13.RC]` Esta cola se escribió con la regla vieja (quien contó poco se recuenta completo solo): se abre con ella.
      await trx.raw(`UPDATE commercial.inventory_counts SET method_params = jsonb_set(method_params::jsonb, '{parametros,recuento_completo_automatico}', '1') WHERE id = ?`, [folio]);
      for (const [p, rol] of Object.entries({ c1: 'counter', c2: 'counter', c3: 'counter', r1: 'recounter', sup: 'supervisor' }))
        await trx('commercial.inventory_count_assignments').insert({ tenant_id: M, count_id: folio, user_id: U[p], assignment_role: rol });
      const filas = (await trx('commercial.inventory_count_items').where({ count_id: folio }).select('id', 'product_id')) as any[];
      item = Object.fromEntries(Object.entries(a.producto).map(([k, pid]) => [k, filas.find((f) => f.product_id === pid).id]));
    }, 60_000);

    it('el recontador de fuera no recibe anaquel', async () => {
      const r = await cola('r1').takeNext(folio);
      expect([r.estado, r.rack]).toEqual(['recontador', null]);
      expect(await trx('commercial.inventory_count_rack_state').where({ count_id: folio, holder_id: U.r1 }).count('* as n').first()).toEqual({ n: '0' });
    });

    it('dos contadores reciben su anaquel; ⛔ unirse al de otro se niega (regla 4)', async () => {
      for (const p of ['c1', 'c2']) {
        const r = await cola(p).takeNext(folio);
        expect(r.estado).toBe('asignado');
        rackDe[p] = r.rack!.aisle_id!;
      }
      expect(rackDe.c1).not.toBe(rackDe.c2);
      expect(await rechazo(cola('c3').join(folio, { aisle_id: rackDe.c2 }))).toMatchObject({ status: 409, code: TRECE_UN_NIVEL_UN_DUENO });
    });

    it('⭐ con el alto temprano la cola no entrega anaquel; a quien ya tiene uno no se lo quita; sin pausa, entrega', async () => {
      await trx('commercial.inventory_counts').where({ id: folio }).update({ paused_until: trx.raw(`now() + interval '15 minutes'`), paused_reason: 'Alto temprano (D-F10): prueba' });
      const r = await cola('c3').takeNext(folio);
      expect([r.estado, r.rack, r.pausa?.motivo]).toEqual(['pausado', null, 'Alto temprano (D-F10): prueba']);
      expect(await trx('commercial.inventory_count_rack_state').where({ count_id: folio, holder_id: U.c3 }).count('* as n').first()).toEqual({ n: '0' });
      expect((await cola('c1').takeNext(folio)).estado).toBe('ya_era_tuyo');
      await trx('commercial.inventory_counts').where({ id: folio }).update({ paused_until: trx.raw(`now() - interval '1 minute'`) });
      const r2 = await cola('c3').takeNext(folio);
      expect(r2.estado).toBe('asignado');
      rackDe.c3 = r2.rack!.aisle_id!;
    });

    it('⭐ c1 cierra: el motor reparte (X salió de más → dirigido) y, sin nada más para c1, lo TERMINA y sortea su muestra', async () => {
      await capturar('c1', 1, 'X', 14);
      await capturar('c1', 2, 'Y', 5);
      await capturar('c2', 1, 'Z', 3);
      await capturar('c3', 1, 'W', 4);
      const r = await cola('c1').finish(folio, { aisle_id: rackDe.c1, niveles_vacios: [], por_subir: 0 });
      expect(r.cerrado.niveles).toEqual({ total: 2, contados: 2, vacios: 0 });
      // A los otros dos anaqueles les queda UN nivel cada uno: no hay qué partir, así que c1 terminó.
      expect([r.siguiente.estado, r.siguiente.motivo]).toEqual(['terminado', TERMINADO_13]);
      expect(await termino('c1')).not.toBeNull();
      expect(await vivas()).toEqual(['dirigido', 'recuento_completo:c1', 'recuento_completo:c1']);
      expect((await cola('c1').takeNext(folio)).estado).toBe('terminado');
      expect(errores.filter((e) => e.includes('[ICR.13+13]'))).toEqual([]);
    });

    it('c2 y c3 cierran (con su nivel vacío): al último cierre, barrido y la muestra de todos; el motor ya está al día', async () => {
      const b = await cola('c2').finish(folio, { aisle_id: rackDe.c2, niveles_vacios: [a.niveles[rackDe.c2][1]], por_subir: 0 });
      expect(b.siguiente.estado).toBe('terminado');
      const c = await cola('c3').finish(folio, { aisle_id: rackDe.c3, niveles_vacios: [a.niveles[rackDe.c3][1]], por_subir: 0 });
      expect(c.siguiente.estado).toBe('terminado');
      expect(await termino('c2')).not.toBeNull();
      expect(await termino('c3')).not.toBeNull();
      const v = await vivas();
      expect(v.filter((x) => x !== 'barrido')).toEqual(['dirigido', ...['c1', 'c1', 'c2', 'c2', 'c3', 'c3'].map((p) => `recuento_completo:${p}`)]);
      expect(v.filter((x) => x === 'barrido').length).toBeGreaterThanOrEqual(1);
      const r = await tk.run((t) => reconciliar13(t, folio, U.sup));
      expect([r.insertadas, r.canceladas, r.inconsistencias, r.no_modelado]).toEqual([0, 0, [], []]);
      expect(r.acta.condiciones[0].cumple).toBe(true); // todos los anaqueles cerrados
      expect(errores.filter((e) => e.includes('[ICR.13+13]'))).toEqual([]);
    });

    it('⛔ [SIM] quien llega cuando ya no queda anaquel NO lee «Terminaste»: lee que no quedó anaquel para él', async () => {
      // El simulacro del 7-dic: a quien llegó tarde la pantalla le decía «Terminaste» sin haber contado un producto.
      await trx('commercial.inventory_count_assignments').insert({ tenant_id: M, count_id: folio, user_id: U.c4, assignment_role: 'counter' });
      const r = await cola('c4').takeNext(folio);
      expect([r.estado, r.motivo]).toEqual(['terminado', SIN_ANAQUEL_13]);
      // Y al volver a pedir, lo mismo (ya está terminado para el modelo).
      expect((await cola('c4').takeNext(folio)).motivo).toBe(SIN_ANAQUEL_13);
      // CONTROL: quien sí contó sigue leyendo «Terminaste».
      expect((await cola('c1').takeNext(folio)).motivo).toBe(TERMINADO_13);
    });
  });

  /*
    ⛔ `[ICR.13+13.O5]` LOS ARREGLOS DEL CONTEO EN EL SERVIDOR (D1, D2 y D3 de la especificación, §10 «O5 · diseño»).
    Cada bloque trae su CONTROL: la misma llamada en un folio de dos vueltas se sigue portando como antes. Sin él,
    una guarda que rechazara todo pasaría estas pruebas.
  */
  describe('[ICR.13+13.O5] los arreglos del conteo en el servidor', () => {
    let f13 = '';
    let fDos = '';
    let a: Awaited<ReturnType<typeof almacen>>;
    let b: Awaited<ReturnType<typeof almacen>>;
    let item: Record<string, string> = {};
    const compuerta = (p: string) => new InventoryGateService(tk as never, ctx(U[p]) as never);
    /** El código del rechazo, o «PASÓ» si la llamada entró. Para los controles, que no siempre rechazan. */
    const codigo = async (x: Promise<unknown>): Promise<string> => {
      try {
        await x;
        return 'PASÓ';
      } catch (e: any) {
        const r = typeof e?.getResponse === 'function' ? e.getResponse() : null;
        return String(r?.code ?? `SIN_CODIGO:${typeof e?.getStatus === 'function' ? e.getStatus() : e?.message}`);
      }
    };
    /** La escalera de Kepler de cada producto (base PZA, caja de 12): sin ella `submitCount` no resuelve la unidad. */
    const conFicha = async (x: Awaited<ReturnType<typeof almacen>>) => {
      const w = await trx('commercial.warehouses').where({ id: x.wh }).first('kepler_code');
      const ps = (await trx('catalog.products').whereIn('id', Object.values(x.producto)).select('sku')) as { sku: string }[];
      for (const p of ps) await trx('kepler_ods.kdii').insert({ sucursal: w.kepler_code, c1: p.sku, c11: 'PZA', c80: 'CJA', c81: 12 });
    };
    const rackDe = async (folio: string, p: string) => {
      const r = await cola(p).takeNext(folio);
      if (!r.rack?.aisle_id) throw new Error(`la cola no le dio un anaquel a ${p}: ${JSON.stringify(r)}`);
      return r.rack.aisle_id;
    };
    const estadoRack = (folio: string, aisle: string) => trx('commercial.inventory_count_rack_state').where({ count_id: folio, aisle_id: aisle, pass: 1 }).first('status', 'holder_id', 'closed_empty');
    const capturas = async (folio: string, p: string) => Number((await trx('commercial.inventory_count_scan_log').where({ count_id: folio, applied_by: U[p] }).count('* as n').first())!.n);

    beforeAll(async () => {
      a = await almacen({ X: 10, Y: 5 }, 3);
      b = await almacen({ X: 10, Y: 5 }, 2);
      await conFicha(a);
      await conFicha(b);
      f13 = ((await abrir(a.wh, { method: 'trece_mas_trece', sample_seed: 'semilla-de-los-arreglos' })) as any).id;
      fDos = ((await abrir(b.wh)) as any).id;
      for (const folio of [f13, fDos])
        for (const [p, rol] of Object.entries({ c1: 'counter', c2: 'counter', c3: 'counter', sup: 'supervisor' }))
          await trx('commercial.inventory_count_assignments').insert({ tenant_id: M, count_id: folio, user_id: U[p], assignment_role: rol });
      const filas = (await trx('commercial.inventory_count_items').where({ count_id: f13 }).select('id', 'product_id')) as any[];
      item = Object.fromEntries(Object.entries(a.producto).map(([k, pid]) => [k, filas.find((f) => f.product_id === pid).id]));
    }, 60_000);

    describe('D3 (teléfono) · «mis folios» dice el método de cada folio', () => {
      it('el 13+13 llega como «trece_mas_trece» y el de dos vueltas como «dos_vueltas»: con eso el teléfono decide si enseña «Corregir»', async () => {
        const mios = (await conteo('c1').myCountingFolios()) as { id: string; method?: string }[];
        const metodo = Object.fromEntries(mios.map((m) => [m.id, m.method]));
        expect([metodo[f13], metodo[fDos]]).toEqual(['trece_mas_trece', 'dos_vueltas']);
      });
    });

    describe('D1 · un 13+13 no sale por las puertas del método anterior', () => {
      const nivel = () => Object.values(a.niveles)[0][0];
      const puertas = (folio: string, it: string, bin: string): Record<string, () => Promise<unknown>> => ({
        'avanzar de vuelta': () => conteo('sup').advancePass(folio),
        'avanzar de vuelta, forzando con motivo': () => conteo('sup').advancePass(folio, { forzar: true, motivo: 'se fuerza el avance a propósito, para la prueba' }),
        'calcular diferencias': () => conteo('sup').computeDiscrepancies(folio),
        'firmar el acta de cobertura': () => compuerta('sup').sign(folio),
        'registrar un recuento «Sí está»': () => compuerta('sup').registrarRecuento(folio, { item_id: it, lista: 'pasan_a_cero', resultado: 'encontrado' }),
        'declarar «fuera de recorrido»': () => compuerta('sup').declararFuera(folio, { tipo: 'transito', nota: 'no hay nada en tránsito' }),
        'guardar la muestra por zona': () =>
          compuerta('sup').guardarMuestra(folio, { zona: 'T', ronda: 1, renglones: [{ direccion: 'anaquel_a_captura', elegido: 'azar', ubicacion_id: bin, item_id: it, en_anaquel: true }] } as any),
      });

      it('⛔ las seis rutas (y el avance forzado) contestan 409 FOLIO_13_13 y no escriben nada', async () => {
        const antes = await trx('commercial.inventory_count_recounts').where({ count_id: f13 }).count('* as n').first();
        for (const [que, llamar] of Object.entries(puertas(f13, item.X, nivel()))) {
          const r = await rechazo(llamar());
          expect([que, r.status, r.code], que).toEqual([que, 409, 'FOLIO_13_13']);
          expect(r.message, que).toMatch(/13\+13/);
        }
        const f = await trx('commercial.inventory_counts').where({ id: f13 }).first('status', 'current_pass', 'notes');
        expect([f.status, Number(f.current_pass)]).toEqual(['counting', 1]);
        expect(String(f.notes ?? '')).not.toContain('[Avance forzado]');
        expect(await trx('commercial.inventory_count_items').where({ count_id: f13 }).whereNotNull('final_qty').count('* as n').first()).toEqual({ n: '0' });
        expect(await trx('commercial.inventory_count_coverage_acts').where({ count_id: f13 }).count('* as n').first()).toEqual({ n: '0' });
        expect(await trx('commercial.inventory_count_recounts').where({ count_id: f13 }).count('* as n').first()).toEqual(antes);
        expect(await trx('commercial.inventory_count_out_of_route').where({ count_id: f13 }).count('* as n').first()).toEqual({ n: '0' });
      });

      it('⛔ la guarda de adentro: `cerrarNoContadosTrasActa` se niega con la fila real de un 13+13, y nada pasa a cero', async () => {
        const fila = await trx('commercial.inventory_counts').where({ id: f13 }).first();
        const r = await rechazo(tk.run((t) => (conteo('sup') as any).cerrarNoContadosTrasActa(t, fila)));
        expect([r.status, r.code]).toEqual([409, 'FOLIO_13_13']);
        expect(await trx('commercial.inventory_count_items').where({ count_id: f13 }).whereNotNull('final_qty').count('* as n').first()).toEqual({ n: '0' });
      });

      it('CONTROL: en un folio de dos vueltas ninguna contesta FOLIO_13_13 (se portan como siempre)', async () => {
        const filas = (await trx('commercial.inventory_count_items').where({ count_id: fDos }).select('id')) as any[];
        const respuestas: Record<string, string> = {};
        for (const [que, llamar] of Object.entries(puertas(fDos, filas[0].id, Object.values(b.niveles)[0][0]))) respuestas[que] = await codigo(llamar());
        expect(Object.values(respuestas)).not.toContain('FOLIO_13_13');
        // Y la guarda de adentro deja pasar a un folio que no es 13+13: devuelve cuántos renglones tocó.
        const fila = await trx('commercial.inventory_counts').where({ id: fDos }).first();
        let tocados: unknown = 'no corrió';
        await trx
          .transaction(async (sp) => {
            tocados = await (conteo('sup') as any).cerrarNoContadosTrasActa(sp, fila);
            throw new Error('revertir'); // sólo se quería ver que pasa: lo que tocó se deshace
          })
          .catch((e: Error) => {
            if (e.message !== 'revertir') throw e;
          });
        expect(tocados).toBe(filas.length);
      });
    });

    describe('D2 · el cierre del anaquel se niega por estructura', () => {
      let rack = '';
      it('⛔ (c) sin `por_subir`, o con algo que no es un entero de 0 en adelante → 409 CIERRE_SIN_POR_SUBIR; con pendientes → 409 CAPTURAS_POR_SUBIR', async () => {
        rack = await rackDe(f13, 'c1');
        for (const mal of [undefined, null, -1, 1.5, '0', NaN]) {
          const r = await rechazo(cola('c1').finish(f13, { aisle_id: rack, niveles_vacios: a.niveles[rack], por_subir: mal } as any));
          expect([String(mal), r.status, r.code]).toEqual([String(mal), 409, 'CIERRE_SIN_POR_SUBIR']);
        }
        const r = await rechazo(cola('c1').finish(f13, { aisle_id: rack, niveles_vacios: a.niveles[rack], por_subir: 2 }));
        expect([r.status, r.code]).toEqual([409, 'CAPTURAS_POR_SUBIR']);
        expect(r.message).toMatch(/Faltan 2 captura/);
        expect(await estadoRack(f13, rack)).toMatchObject({ status: 'taken', holder_id: U.c1 });
        expect(await trx('commercial.inventory_count_level_state').where({ count_id: f13 }).count('* as n').first()).toEqual({ n: '0' });
      });

      it('⛔ (a) un anaquel sin capturas, cerrado SIN la lista de niveles, no cierra: 409 NIVELES_SIN_DECLARAR', async () => {
        const r = await rechazo(cola('c1').finish(f13, { aisle_id: rack, por_subir: 0 }));
        expect([r.status, r.code]).toEqual([409, 'NIVELES_SIN_DECLARAR']);
        expect(await estadoRack(f13, rack)).toMatchObject({ status: 'taken', holder_id: U.c1 });
      });

      it('⭐ (b) «Está vacío» para el anaquel entero deja un vacío POR NIVEL con el nombre de quien cerró, y el motor lo lee', async () => {
        const r = await cola('c1').finish(f13, { aisle_id: rack, vacio: true, por_subir: 0 });
        expect(r.cerrado.vacio).toBe(true);
        expect(r.cerrado.niveles).toEqual({ total: 2, contados: 0, vacios: 2 });
        expect(await estadoRack(f13, rack)).toMatchObject({ status: 'done', closed_empty: true });
        const vacios = (await trx('commercial.inventory_count_level_state').where({ count_id: f13, aisle_id: rack, pass: 1 }).select('bin_id', 'empty', 'declared_by')) as any[];
        expect(vacios.map((v) => [v.bin_id, v.empty, v.declared_by]).sort()).toEqual(a.niveles[rack].map((n) => [n, true, U.c1]).sort());
        const l = await leerParaRepetir(trx, f13);
        expect(l.vacios.filter((v) => v.aisle_id === rack).map((v) => v.bin_id).sort()).toEqual([...a.niveles[rack]].sort());
        const m = await tk.run((t) => reconciliar13(t, f13, U.sup));
        expect([m.inconsistencias, m.no_modelado]).toEqual([[], []]);
        expect(errores.filter((e) => e.includes('[ICR.13+13]'))).toEqual([]);
      });

      it('CONTROL: un folio de dos vueltas cierra como siempre, sin `por_subir` y sin la lista', async () => {
        const rk = await rackDe(fDos, 'c1');
        const r = await cola('c1').finish(fDos, { aisle_id: rk });
        expect(r.ok).toBe(true);
        expect(await trx('commercial.inventory_count_rack_state').where({ count_id: fDos, aisle_id: rk, pass: 1 }).first('status')).toEqual({ status: 'done' });
      });
    });

    describe('D3 · en un 13+13 la captura sólo suma, y sólo en su única vuelta', () => {
      let rack = '';
      const capturar = (folio: string, p: string, x: Awaited<ReturnType<typeof almacen>>, rk: string | null, extra: Record<string, unknown>) =>
        conteo(p).submitCount(folio, { product_id: x.producto.X, quantity: 3, ...(rk ? { aisle_id: rk, bin_id: x.niveles[rk][0] } : {}), capture_pass: 1, scan_uuid: randomUUID(), ...extra } as any);

      it('⛔ «Corregir» (`replace`), sin tipo, «segunda vuelta» y desempate se rechazan con su motivo; la bitácora no cambia', async () => {
        rack = await rackDe(f13, 'c2');
        const casos: [string, Record<string, unknown>, string][] = [
          ['replace', { capture_kind: 'replace' }, 'SOLO_SUMA_EN_13_13'],
          ['sin tipo (pantalla vieja)', {}, 'SOLO_SUMA_EN_13_13'],
          ['segunda vuelta', { capture_kind: 'add', capture_pass: 2 }, 'UNA_VUELTA_EN_13_13'],
          ['desempate', { capture_kind: 'add', recount: true }, 'UNA_VUELTA_EN_13_13'],
        ];
        for (const [que, extra, code] of casos) {
          const r = await rechazo(capturar(f13, 'c2', a, rack, extra));
          expect([que, r.status, r.code]).toEqual([que, 409, code]);
        }
        expect(await capturas(f13, 'c2')).toBe(0);
      });

      it('`add` entra en la vuelta 1; reenviada con otro tipo se sigue reconociendo como repetida (la idempotencia va antes)', async () => {
        const scan = randomUUID();
        const r: any = await capturar(f13, 'c2', a, rack, { capture_kind: 'add', scan_uuid: scan });
        expect(r.ok).toBe(true);
        expect(await trx('commercial.inventory_count_scan_log').where({ count_id: f13, applied_by: U.c2 }).select('slot', 'capture_kind')).toEqual([{ slot: 'count_1', capture_kind: 'add' }]);
        const otra: any = await capturar(f13, 'c2', a, rack, { capture_kind: 'replace', scan_uuid: scan });
        expect(otra.duplicate).toBe(true);
        expect(await capturas(f13, 'c2')).toBe(1);
      });

      it('CONTROL: en un folio de dos vueltas «Corregir» sigue entrando', async () => {
        // Sin anaquel: en dos vueltas la cola reparte también el grupo «Sin rack», y aquí sólo importa el tipo de captura.
        const r: any = await capturar(fDos, 'c2', b, null, { capture_kind: 'replace' });
        expect(r.ok).toBe(true);
        expect(await capturas(fDos, 'c2')).toBe(1);
      });
    });
  });
});
