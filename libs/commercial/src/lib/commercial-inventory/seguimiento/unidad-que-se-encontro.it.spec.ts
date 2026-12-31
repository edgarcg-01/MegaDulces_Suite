/**
 * `[ICR.SEG.32]` **Se cuenta en la unidad que se encontró, y Prevención dice cuánto trae la que Kepler no conoce** (DS27), contra una base
 * real: servicio real, rol de la app (`app_runtime`), tenant en la transacción y el cierre real de un inventario.
 *
 * Los casos salen de lo que Edgar pidió el 2026-12-31: «siempre debemos agregar que seleccionen las unidades de medida que encuentren».
 * Los esperados están hechos a mano; lo guardado se lee por SQL. ⛔ Sólo base LOCAL (`TP_IT_DB`).
 */
import { createRequire } from 'node:module';
import { resolve as resolvePath } from 'node:path';
import type { Knex } from 'knex';
import { TenantKnexService } from '@megadulces/platform-core';
import { baseRealDisponible } from '@megadulces/contracts/testing/suite-contra-base-real';
import { hayFormaDelAjuste } from '../ajuste-kepler/salida-y-entrada';
import { InventoryCountService } from '../inventory-count.service';
import { crearBaseDesechable, type BaseDesechable } from '../trece-mas-trece/base-desechable.arnes-it';
import { hayApartados } from '../trece-mas-trece/por-revisar';
import { Recuento13Service } from '../trece-mas-trece/recuento13.service';
import { correrEscenario, TENANT, type ResultadoDelPiso } from '../trece-mas-trece/simulador-de-piso.arnes-it';
import { SeguimientoService } from './seguimiento.service';

const URL = process.env.TP_IT_DB ?? '';
const suite = baseRealDisponible('la unidad que se encontró no se ejerce', '[ICR.SEG.32]').medir ? describe : describe.skip;
const R = 'commercial.inventory_count_recounts';
const SEG = 'commercial.inventory_count_followups';
interface Tarea { id: string; status: string; quantity: string | null; qty_factor_source: string | null; note: string | null; item_id: string }

const SANO = 'P00001';
/** En la lista, contado en un anaquel. Su ficha sólo tiene la pieza. */
const PIEZA = 'P00002';
/** Sin lugar en el mapa. Su ficha sólo tiene el paquete: el caso de 106 de los 181 productos medidos. */
const PAQUETE = 'P00003';
const OTRO = 'P00004';
const NO_HAY = 'P00005';

suite('[ICR.SEG.32] la unidad que se encontró (servicio real, base desechable)', { timeout: 60_000 }, () => {
  let base: BaseDesechable;
  let t: ResultadoDelPiso;
  let u: Record<string, string>;
  let w: { id: string; kc: string };
  let anaquel: string;
  const bodega = 'BQ911';
  const folio = () => t.contexto.folio;
  const ctx = (userId: string) => ({ requireTenantId: () => TENANT, get: () => ({ tenantId: TENANT, userId, username: 'seg32' }) });
  const comoApp = <T>(fn: (trx: Knex.Transaction) => Promise<T>) =>
    base.knex.transaction(async (trx) => {
      await trx.raw(`SELECT set_config('app.tenant_id', ?, true)`, [TENANT]);
      await trx.raw('SET LOCAL ROLE app_runtime');
      return fn(trx);
    });
  const seg = (quien: string) => {
    const s = new SeguimientoService({ run: comoApp } as never, ctx(u[quien]) as never);
    (s as unknown as { avisar: () => void }).avisar = () => undefined;
    return s;
  };
  const codigo = async (p: Promise<unknown>) => {
    try {
      await p;
      return 'NO RECHAZÓ';
    } catch (e) {
      const r = (e as { getResponse?: () => unknown }).getResponse?.() as { code?: string; statusCode?: number } | undefined;
      return r?.code ?? r?.statusCode ?? (e as Error).message;
    }
  };
  const pid = (caso: string) => t.contexto.productoDe[caso];
  const tarea = async (caso: string) => (await base.knex(R).where({ count_id: folio(), product_id: pid(caso) }).whereIn('list', ['seguimiento_buscar', 'seguimiento_recontar']).first()) as Tarea;
  const id = async (caso: string) => (await tarea(caso)).id;
  const fila = async (caso: string) => (await seg('edgar').lista(folio())).rows.find((r) => r.product_id === pid(caso))!;
  const estadoDeLaLista = async () => ((await base.knex(SEG).where({ count_id: folio() }).first('status')) as { status: string }).status;
  const mig = (f: string) => base.knex.transaction((trx) =>
    (createRequire(__filename)(resolvePath(__dirname, '../../../../../../database/migrations-newdb', f)) as { up: (k: Knex) => Promise<void> }).up(trx));

  beforeAll(async () => {
    base = await crearBaseDesechable(URL, 'seg32');
    if (!(await hayApartados(base.knex))) await mig('20261228010000_icr_8e23_apartar_un_producto_dudoso.js');
    if (!(await hayFormaDelAjuste(base.knex))) await mig('20261228030000_icr_8e34_salida_de_todo_y_entradas.js');
    await mig('20261229131039_icr_8e44_salida_de_lo_viejo.js');
    await base.knex.raw(`CREATE TABLE IF NOT EXISTS analytics.v_abc_class (tenant_id uuid, warehouse_id uuid, product_id uuid, abc_class text)`);
    await base.knex.raw(`GRANT SELECT ON analytics.v_abc_class TO app_runtime`);
    await mig('20261209172648_icr_seg_2_vista_del_seguimiento.js');
    await mig('20261210092547_icr_seg_2_2_la_vista_lee_la_siembra.js');
    await mig('20261218141147_icr_seg_14_paradas_del_recorrido.js');
    await mig('20261229161312_icr_seg_28_volver_a_contar.js');
    // Dos veces: la segunda no rompe ni repite nada.
    await mig('20261231131216_icr_seg_32_unidad_que_se_encontro.js');
    await mig('20261231131216_icr_seg_32_unidad_que_se_encontro.js');

    t = await correrEscenario(base.knex, {
      id: 'SEG32', semilla: 'seg32-unidad', contadores: 1, recontadores: 1, conducta: {},
      almacen: {
        anaqueles: [
          { id: 'A001', niveles: [{ nivel: '1', productos: { [SANO]: 10 } }] },
          { id: 'A002', niveles: [{ nivel: '1', productos: { [PIEZA]: 9 } }] },
        ],
        kepler: { [SANO]: 10, [PIEZA]: 70, [PAQUETE]: 3, [OTRO]: 5, [NO_HAY]: 2 },
      },
    });
    u = t.contexto.usuario;
    await base.knex('commercial.inventory_counts').where({ id: folio() }).update({ captain_user_id: u['cap'], cut_at: base.knex.raw(`now() - interval '1 hour'`) });
    const conteo = (quien: string) => {
      const tk = new TenantKnexService(base.knex as never, ctx(u[quien]) as never);
      return new Recuento13Service(tk as never, ctx(u[quien]) as never, new InventoryCountService(tk as never, ctx(u[quien]) as never, { emitFolioEvent: () => undefined } as never));
    };
    await conteo('cap').firmarActa(folio(), false);
    const casos = [PIEZA, PAQUETE, OTRO, NO_HAY];
    await base.knex('commercial.inventory_count_items').where({ count_id: folio() }).whereIn('product_id', casos.map(pid))
      .update({ set_aside_at: base.knex.fn.now(), set_aside_by: u['edgar'], set_aside_reason: 'IT: no me convence' });
    w = (await base.knex('commercial.inventory_counts as c').join('commercial.warehouses as x', 'x.id', 'c.warehouse_id').where({ 'c.id': folio() }).first('x.id', 'x.kepler_code as kc')) as typeof w;
    // Los negativos que entran solos son de otra prueba.
    process.env.SEGUIMIENTO_NEGATIVOS_APAGADOS = w.kc;
    const clave = async (caso: string) => ((await base.knex('catalog.products').where({ id: pid(caso) }).first(base.knex.raw('btrim(sku) AS sku'))) as { sku: string }).sku;
    await base.knex('kepler_ods.kdij').insert({
      sucursal: w.kc, c1: w.kc, c2: 0, c3: await clave(SANO), c4: 'U', c5: 'D', c6: 10, c7: 1, c8: 'SEG32', c9: 1, c10: base.knex.raw(`(now() + interval '1 day')::date`), c11: 1, c12: 'PZA', c13: 1,
    });
    await base.knex.raw(`UPDATE kepler_ods.kdii SET c11 = 'PAQ' WHERE sucursal = ? AND btrim(c1) = ?`, [w.kc, await clave(PAQUETE)]);
    await conteo('edgar').cerrarConAjuste(folio(), true, { modo: 'inicial' });

    await base.knex(SEG).insert({
      tenant_id: TENANT, count_id: folio(), warehouse_id: w.id, status: 'abierta', min_variance_value: 0, abc_classes: ['A'], days: 7,
      due_at: base.knex.raw(`now() + interval '2 days'`), rule_answers: JSON.stringify({}), products_search: 3, products_recount: 1,
    });
    for (const caso of casos) {
      const item = (await base.knex('commercial.inventory_count_items').where({ count_id: folio(), product_id: pid(caso) }).first('id')) as { id: string };
      await base.knex(R).insert({ tenant_id: TENANT, count_id: folio(), item_id: item.id, product_id: pid(caso), list: caso === PIEZA ? 'seguimiento_recontar' : 'seguimiento_buscar', status: 'pendiente' });
    }
    await base.knex('commercial.warehouse_bins').insert({ tenant_id: TENANT, warehouse_id: w.id, code: bodega, familia: 'ubicacion', zona: 'B', pasillo: 'Q', rack: 91, nivel: 1, estado: 'activa', pick_sequence: 9999 });
    await base.knex('identity.users').whereIn('id', [u['edgar'], u['cap']]).update({ warehouse_id: w.id });
    const tareas = await seg('edgar').misTareas();
    const enTienda = tareas.find((x) => x.task_id === idDePieza(tareas));
    expect(enTienda?.units).toEqual([{ unit: 'PZA', factor: 1, native: true }]);
    anaquel = String(enTienda?.counted_bins?.[0]);
    function idDePieza(ts: { task_id: string; kind: string }[]) { return ts.find((x) => x.kind === 'recontar')?.task_id; }
  }, 300_000);
  afterAll(async () => { delete process.env.SEGUIMIENTO_NEGATIVOS_APAGADOS; await base?.destruir(); }, 60_000);

  it('⛔ la base sólo acepta un lugar sin cantidad si dice que falta la equivalencia y trae lo que se tecleó', async () => {
    const parada = async (o: Record<string, unknown>) => base.knex.transaction(async (trx) => {
      await trx(R).insert({
        tenant_id: TENANT, count_id: folio(), parent_id: await id(PIEZA), product_id: pid(PIEZA), list: 'seguimiento_parada', status: 'hecha',
        quantity: null, qty_unit: 'PAQ', recounted_by: u['cap'], recounted_at: base.knex.fn.now(), ...o,
      });
      await trx.rollback(new Error('ENTRÓ'));
    });
    await expect(parada({ qty_factor_source: 'nativa', qty_parts: '[]' })).rejects.toThrow('ck_inv_recounts_seg_parada');
    await expect(parada({ qty_factor_source: 'sin_equivalencia' })).rejects.toThrow('ck_inv_recounts_seg_parada');
    // Control: con las dos cosas sí entra (y la prueba lo deshace).
    await expect(parada({ qty_factor_source: 'sin_equivalencia', qty_parts: '[]' })).rejects.toThrow('ENTRÓ');
  });

  it('⭐ 3 paquetes de 12 + 5 piezas en tienda y 2 paquetes en bodega: se guarda como se encontró y no cierra', async () => {
    const yo = seg('cap');
    const cuerpo = {
      bin_code: anaquel, parts: [{ unit: 'PAQ', quantity: 3, holds: 12 }, { unit: 'PZA', quantity: 5 }], also: [{ bin_code: bodega, quantity: 2, unit: 'paq' }],
    };
    const r = await yo.contarParada(await id(PIEZA), cuerpo);
    expect(r.stop).toMatchObject({ quantity: null, unit_factor: null, repeated: false });
    expect(r.task).toEqual({ status: 'tomada', quantity: null, pending_stops: [] });
    expect(r.list.status).toBe('abierta');
    // El teléfono ya no lo ofrece: no le falta ningún lugar.
    expect(r.route.steps.flatMap((p) => p.stops.flatMap((s) => s.task_ids))).not.toContain(await id(PIEZA));

    const guardado = await base.knex(R).where({ parent_id: await id(PIEZA), list: 'seguimiento_parada' }).orderByRaw('jsonb_array_length(qty_parts) DESC').select('quantity', 'qty_factor', 'qty_factor_source', 'qty_parts');
    expect(guardado).toEqual([
      { quantity: null, qty_factor: null, qty_factor_source: 'sin_equivalencia', qty_parts: [{ unit: 'PAQ', quantity: 3, factor: null, holds: 12 }, { unit: 'PZA', quantity: 5, factor: 1, holds: null }] },
      { quantity: null, qty_factor: null, qty_factor_source: 'sin_equivalencia', qty_parts: [{ unit: 'PAQ', quantity: 2, factor: null, holds: null }] },
    ]);
    expect((await tarea(PIEZA)).note).toMatch(/contó 3 PAQ \+ 5 PZA \(falta la equivalencia\) en /);

    // Se perdió la respuesta y lo vuelve a mandar: no duplica. Con otra cantidad, se rechaza.
    expect((await yo.contarParada(await id(PIEZA), cuerpo)).stop.repeated).toBe(true);
    expect(await codigo(yo.contarParada(await id(PIEZA), { ...cuerpo, parts: [{ unit: 'PAQ', quantity: 4 }, { unit: 'PZA', quantity: 5 }] }))).toBe('PARADA_YA_CONTADA');
  });

  it('Prevención ve qué falta, lo que dijo la sucursal y lo contado en cada lugar; no lo ve como contado', async () => {
    const f = await fila(PIEZA);
    expect([f.recount, f.verdict, f.rectification]).toEqual([null, null, null]);
    expect(f.unit_doubts).toEqual([{ unit: 'PAQ', holder_unit: 'PAQ', held_unit: 'PZA', said: [12] }]);
    expect(f.place_counts.map((l) => [l.bin_code, l.parts])).toEqual(expect.arrayContaining([
      [anaquel, [{ unit: 'PAQ', quantity: 3, factor: null }, { unit: 'PZA', quantity: 5, factor: 1 }]],
      [bodega, [{ unit: 'PAQ', quantity: 2, factor: null }]],
    ]));
    expect((await fila(OTRO)).unit_doubts).toEqual([]);
  });

  it('⛔ una respuesta que no sirve, una unidad que nadie contó o un producto ajeno no cambian nada', async () => {
    const p = seg('edgar');
    const confirmar = async (caso: string, dto: unknown) => codigo(p.confirmarUnidad(folio(), await id(caso), dto as never));
    for (const holds of [0, -3, 1.5, 'doce', undefined, 7501000000000]) expect(await confirmar(PIEZA, { unit: 'PAQ', holds })).toBe(400);
    expect(await confirmar(PIEZA, { unit: 'BOLSA', holds: 12 })).toBe(400);
    expect(await confirmar(PIEZA, { unit: 'CJA', holds: 24 })).toBe('SIN_DUDA_DE_UNIDAD');
    expect(await confirmar(OTRO, { unit: 'PAQ', holds: 12 })).toBe('SIN_DUDA_DE_UNIDAD');
    expect((await tarea(PIEZA)).status).toBe('tomada');
  });

  it('⭐ «el paquete trae 12»: 3 × 12 + 5 + 2 × 12 = 65 piezas, una sola vez aunque se confirme dos veces a la vez', async () => {
    const tid = await id(PIEZA);
    const [a, b] = await Promise.all([1, 2].map(() => seg('edgar').confirmarUnidad(folio(), tid, { unit: 'paq', holds: 12 })));
    expect([a.repeated, b.repeated].sort()).toEqual([false, true]);
    for (const x of [a, b]) expect(x).toMatchObject({ status: 'hecha', quantity: 65, pending_units: [], list_closed: false });
    const hecha = await tarea(PIEZA);
    expect([hecha.status, Number(hecha.quantity), hecha.qty_factor_source]).toEqual(['hecha', 65, 'prevencion']);
    expect((hecha.note ?? '').match(/confirmó que 1 paquete trae 12 piezas/g)).toHaveLength(1);
    const partes = (await base.knex(R).where({ parent_id: tid, list: 'seguimiento_parada' }).select('quantity', 'qty_parts')) as { quantity: string; qty_parts: { unit: string; factor: number; confirmed_by?: string }[] }[];
    expect(partes.map((x) => Number(x.quantity)).sort((x, y) => x - y)).toEqual([24, 41]);
    for (const x of partes.flatMap((y) => y.qty_parts).filter((y) => y.unit === 'PAQ')) expect(x).toMatchObject({ factor: 12, confirmed_by: u['edgar'] });

    // Ya vale como cualquier conteo: contra las 70 de Kepler faltan 5.
    const f = await fila(PIEZA);
    expect(f.recount).toMatchObject({ quantity: 65, unit_factor_source: 'prevencion', counted_by: { user_id: u['cap'] } });
    expect([f.verdict, f.rectification, f.unit_doubts, f.place_counts]).toEqual(['no_cuadra', -5, [], []]);
    // Lo confirmado no se corrige encima.
    expect(await codigo(seg('edgar').confirmarUnidad(folio(), tid, { unit: 'PAQ', holds: 10 }))).toBe('UNIDAD_YA_CONFIRMADA');
  });

  it('«no hay» en cualquier unidad es cero y cierra sin preguntar nada', async () => {
    const r = await seg('cap').contarParada(await id(NO_HAY), { bin_code: null, quantity: 0, unit: 'CJA' });
    expect(r.task).toMatchObject({ status: 'hecha', quantity: 0 });
  });

  it('si la unidad está mal puesta, se vuelve a contar: otra persona, sin equivalencia de por medio', async () => {
    const antes = await id(OTRO);
    await seg('cap').contarParada(antes, { bin_code: null, quantity: 4, unit: 'BTO' });
    const r = await seg('edgar').volverAContar(folio(), antes, { reason: 'eran piezas' });
    expect(r.repeated).toBe(false);
    const nueva = (await base.knex(R).where({ id: r.task_id }).first()) as Tarea;
    expect(nueva.status).toBe('pendiente');
    expect(await codigo(seg('cap').contarParada(r.task_id, { bin_code: null, quantity: 4 }))).not.toBe('NO RECHAZÓ');
    expect((await seg('edgar').contarParada(r.task_id, { bin_code: null, quantity: 4, unit: 'PZA' })).task).toMatchObject({ status: 'hecha', quantity: 4 });
  });

  it('⭐ ficha por paquete y nadie supo: 3 paquetes + 6 piezas; con 12 por paquete son 3.5, y con eso la lista termina', async () => {
    const r = await seg('cap').contarParada(await id(PAQUETE), { bin_code: null, parts: [{ unit: 'PAQ', quantity: 3 }, { unit: 'PZA', quantity: 6 }] });
    expect(r.task.status).toBe('tomada');
    // Es lo último: la lista no termina con un producto que todavía no vale.
    expect(await estadoDeLaLista()).toBe('abierta');
    expect((await fila(PAQUETE)).unit_doubts).toEqual([{ unit: 'PZA', holder_unit: 'PAQ', held_unit: 'PZA', said: [] }]);
    const c = await seg('edgar').confirmarUnidad(folio(), await id(PAQUETE), { unit: 'PZA', holds: 12 });
    expect(c).toMatchObject({ status: 'hecha', quantity: 3.5, list_closed: true });
    expect(await estadoDeLaLista()).toBe('terminada');
  });
});
