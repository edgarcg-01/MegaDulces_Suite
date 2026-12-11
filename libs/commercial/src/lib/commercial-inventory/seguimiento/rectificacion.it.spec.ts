/**
 * ⭐⭐ `[ICR.SEG.5]` **Rectificar el seguimiento, contra una base real** (C2b, Edgar 2026-12-10: «producto por producto»;
 * «ensayo verde y se aplica»; «el día que se escribe»).
 *
 * Con los servicios reales, el rol de la app (`app_runtime`) y el tenant en la transacción, sobre una base DESECHABLE:
 *  · rectificar manda `recuento − Kepler al recontar` al lote abierto del seguimiento: entrada si sobra, salida si
 *    falta; el renglón y el recuento se escriben juntos, y el doble clic no repite;
 *  · tres controles (ley 4): la suma de los lotes contra la suma de las rectificaciones de la tabla, cada renglón
 *    contra su recuento, y un testigo SQL que no usa el código que se prueba;
 *  · lo que cuadra, lo que no se recontó y el recuento propio no se rectifican;
 *  · el cierre del folio no ve ni borra los lotes del seguimiento;
 *  · deshacer saca el renglón y renumera; el lote vacío se borra; lo que ya salió a Kepler no se deshace.
 * ⛔ Sólo base LOCAL (`TP_IT_DB`).
 */
import { createRequire } from 'node:module';
import { resolve as resolvePath } from 'node:path';
import type { Knex } from 'knex';
import { BusinessDefinitionsService, TenantKnexService, todayMx } from '@megadulces/platform-core';
import { AjusteKeplerService } from '../ajuste-kepler/ajuste-kepler.service';
import { InventoryCountService } from '../inventory-count.service';
import { crearBaseDesechable, type BaseDesechable } from '../trece-mas-trece/base-desechable.arnes-it';
import { generarAlmacen } from '../trece-mas-trece/piso';
import { Recuento13Service } from '../trece-mas-trece/recuento13.service';
import { correrEscenario, TENANT, type Escenario, type ResultadoDelPiso } from '../trece-mas-trece/simulador-de-piso.arnes-it';
import { DEFINICION_CLASES_ABC, DEFINICION_DIFERENCIA_MINIMA, DEFINICION_PLAZO_DIAS, DEFINICIONES_SEGUIMIENTO } from './seguimiento';
import { SeguimientoService } from './seguimiento.service';

const URL = process.env.TP_IT_DB ?? '';
const local = /@(localhost|127\.0\.0\.1):\d+\//.test(URL);
const suite = URL && local ? describe : describe.skip;
if (!URL) console.log('[ICR.SEG.5] NO MEDIDO: sin TP_IT_DB la rectificación del seguimiento no se ejerce.');

const mig = (f: string) =>
  createRequire(__filename)(resolvePath(__dirname, '../../../../../../database/migrations-newdb/' + f)) as { up: (k: Knex) => Promise<void> };

const FOLIO: Escenario = {
  id: 'SEG5', semilla: 'seg5-rectificar',
  almacen: generarAlmacen('almacen-seg5', { anaqueles: 4, niveles: 3, productos: 70, vacios: 0, enDos: 0, keplerDifiere: 5, fantasmas: 3, minimo: 10 }),
  contadores: 2, recontadores: 0, conducta: { errorPorContador: { c1: 1 } },
};

interface Lote { id: string; documento: string; estado: string; libro_fuente: string; renglones: number; cantidad_total: number; importe_sin_iva: number; huella: string }
interface Renglon { batch_id: string; renglon: number; sku: string; unidad: string; caso: string; foto: number; contado: number; cantidad: number; fuente_cantidad: string; recount_id: string; costo_unitario: number | null; importe_sin_iva: number | null }

suite('[ICR.SEG.5] Rectificar el seguimiento (servicios reales, rol de la app, base desechable)', { timeout: 60_000 }, () => {
  let base: BaseDesechable;
  let x: ResultadoDelPiso;
  let u: Record<string, string>;
  let folio: string;
  /** Las tareas de c1 ya recontadas: +3, +5 y −2 contra Kepler, una que cuadra y una sin recontar. */
  const t: Record<'sobra' | 'sobraOtra' | 'falta' | 'cuadra' | 'sinRecuento', string> = { sobra: '', sobraOtra: '', falta: '', cuadra: '', sinRecuento: '' };
  const kepler: Record<string, number> = {};

  const ctxDe = (userId: string) => ({ requireTenantId: () => TENANT, get: () => ({ tenantId: TENANT, userId, username: 'sim13_seg5' }) });
  /** Como la API: el rol de la app y el tenant en la transacción. */
  const comoApp = <T>(fn: (trx: Knex.Transaction) => Promise<T>) =>
    base.knex.transaction(async (trx) => {
      await trx.raw(`SELECT set_config('app.tenant_id', ?, true)`, [TENANT]);
      await trx.raw('SET LOCAL ROLE app_runtime');
      return fn(trx);
    });
  const ajuste = (userId: string) => new AjusteKeplerService({ run: comoApp } as never, ctxDe(userId) as never);
  const seg = (userId: string) => new SeguimientoService({ run: comoApp } as never, ctxDe(userId) as never, ajuste(userId));
  const recuento = (userId: string) => {
    const tk = new TenantKnexService(base.knex as never, ctxDe(userId) as never);
    const conteo = new InventoryCountService(tk as never, ctxDe(userId) as never, { emitFolioEvent: () => undefined } as never);
    return new Recuento13Service(tk as never, ctxDe(userId) as never, conteo);
  };
  const codigo = async (p: Promise<unknown>) => {
    try {
      await p;
      return 'NO RECHAZÓ';
    } catch (e) {
      const r = (e as { getResponse?: () => unknown }).getResponse?.() as { code?: string; message?: string } | undefined;
      return r?.code ?? (e as Error).message;
    }
  };
  /** El testigo: los lotes y renglones del seguimiento leídos por SQL, sin el código que se prueba. */
  const lotes = async (): Promise<Lote[]> =>
    (await base.knex.raw(
      `SELECT id::text, documento, estado, libro_fuente, renglones, cantidad_total::float8, importe_sin_iva::float8, huella
         FROM commercial.inventory_adjustment_batches WHERE count_id = ? AND seccion = 'seguimiento' ORDER BY created_at`, [folio])).rows as Lote[];
  const renglones = async (): Promise<Renglon[]> =>
    (await base.knex.raw(
      `SELECT r.batch_id::text, r.renglon, r.sku, r.unidad, r.caso, r.foto::float8, r.contado::float8, r.cantidad::float8, r.fuente_cantidad,
              r.recount_id::text, r.costo_unitario::float8, r.importe_sin_iva::float8
         FROM commercial.inventory_adjustment_batch_lines r JOIN commercial.inventory_adjustment_batches l ON l.id = r.batch_id
        WHERE l.count_id = ? AND l.seccion = 'seguimiento' ORDER BY r.batch_id, r.renglon`, [folio])).rows as Renglon[];
  const rec = async (id: string) =>
    (await base.knex('commercial.inventory_count_recounts').where({ id }).first('rectified_at', 'rectified_by', 'rectified_batch_id')) as
      { rectified_at: Date | null; rectified_by: string | null; rectified_batch_id: string | null };

  beforeAll(async () => {
    base = await crearBaseDesechable(URL, 'seg5');
    await base.knex.raw(`CREATE TABLE analytics.v_abc_class (tenant_id uuid, warehouse_id uuid, product_id uuid, abc_class text)`);
    await base.knex.raw(`GRANT SELECT ON analytics.v_abc_class TO app_runtime`);
    await mig('20261209172648_icr_seg_2_vista_del_seguimiento.js').up(base.knex);
    await mig('20261210092547_icr_seg_2_2_la_vista_lee_la_siembra.js').up(base.knex);
    await base.knex.transaction((trx) => mig('20261210173810_icr_seg_5_la_rectificacion_del_seguimiento.js').up(trx));

    x = await correrEscenario(base.knex, FOLIO);
    u = x.contexto.usuario;
    folio = x.contexto.folio;
    await base.knex('commercial.inventory_counts').where({ id: folio }).update({ captain_user_id: u['cap'] });
    await recuento(u['edgar']).firmarActa(folio, true, 'Se cierra sin los recuentos pendientes; lo no recontado queda como Kepler.');
    await base.knex.raw(
      `INSERT INTO analytics.v_abc_class (tenant_id, warehouse_id, product_id, abc_class)
       SELECT i.tenant_id, c.warehouse_id, i.product_id, 'A' FROM commercial.inventory_count_items i
         JOIN commercial.inventory_counts c ON c.id = i.count_id WHERE i.count_id = ?`, [folio]);
    await base.knex('commercial.inventory_counts').where({ id: folio }).update({ cut_at: base.knex.raw(`now() - interval '1 hour'`) });
    // Un ticket de la tienda posterior al corte: sin él, el cierre «tal cual» no sabe qué se vendió y no cierra.
    const { kc, sku } = (await base.knex.raw(
      `SELECT w.kepler_code AS kc,
              (SELECT p.sku FROM commercial.inventory_count_items i JOIN catalog.products p ON p.id = i.product_id
                WHERE i.count_id = c.id AND i.count_1 IS NULL AND i.expected_qty > 0 ORDER BY p.sku DESC LIMIT 1) AS sku
         FROM commercial.inventory_counts c JOIN commercial.warehouses w ON w.id = c.warehouse_id WHERE c.id = ?`, [folio])).rows[0] as { kc: string; sku: string };
    await base.knex('kepler_ods.kdij').insert({
      sucursal: kc, c1: kc, c2: 0, c3: sku, c4: 'U', c5: 'D', c6: 10, c7: 1, c8: 'SEG5V1', c9: 1,
      c10: base.knex.raw(`(now() + interval '1 day')::date`), c11: 1, c12: 'PZA', c13: 1,
    });
    const defs = new BusinessDefinitionsService(new TenantKnexService(base.knex as never, ctxDe(u['edgar']) as never) as never, ctxDe(u['edgar']) as never);
    const valores: Record<string, unknown> = { [DEFINICION_DIFERENCIA_MINIMA]: 500, [DEFINICION_CLASES_ABC]: ['A'], [DEFINICION_PLAZO_DIAS]: 7 };
    for (const key of DEFINICIONES_SEGUIMIENTO) {
      const def = (await base.knex('platform.business_definitions').where({ key }).first('id')) as { id: string };
      await defs.actualizar(def.id, { assigned_to: u['edgar'] });
      await defs.contestar(def.id, { value: valores[key], valid_from: todayMx(), note: 'Prueba de la rectificación del seguimiento.' });
    }
    const cierre = await recuento(u['edgar']).cerrarConAjuste(folio, true, { modo: 'tal_cual' });
    expect(cierre.seguimiento).toMatchObject({ estado: 'sembrada' });
    await seg(u['edgar']).designar(folio, { user_ids: [u['c1']], reason: 'prueba de la rectificación' });

    // c1 recuenta cinco tareas contra lo que Kepler tiene hoy (libro del ODS, leído por SQL).
    const mias = await seg(u['c1']).misTareas();
    expect(mias.length).toBeGreaterThanOrEqual(5);
    const { rows: libro } = (await base.knex.raw(
      `SELECT r.id::text AS task_id, coalesce(sum(b.qty_stock_units), 0)::float8 AS kepler
         FROM commercial.inventory_count_recounts r JOIN commercial.inventory_counts c ON c.id = r.count_id
         LEFT JOIN analytics.v_inventory_count_book b ON b.warehouse_id = c.warehouse_id AND b.product_id = r.product_id
        WHERE r.id = ANY(string_to_array(?, ',')::uuid[]) GROUP BY r.id`, [mias.map((m) => m.task_id).join(',')])) as { rows: { task_id: string; kepler: number }[] };
    for (const l of libro) kepler[l.task_id] = l.kepler;
    const conPiezas = mias.filter((m) => kepler[m.task_id] >= 2);
    expect(conPiezas.length).toBeGreaterThanOrEqual(2);
    t.falta = conPiezas[0].task_id;
    const resto = mias.filter((m) => m.task_id !== t.falta);
    [t.sobra, t.sobraOtra, t.cuadra, t.sinRecuento] = resto.slice(0, 4).map((m) => m.task_id);
    const contar = (id: string, delta: number) => seg(u['c1']).contar(id, { quantity: kepler[id] + delta });
    await contar(t.sobra, 3);
    await contar(t.sobraOtra, 5);
    await contar(t.falta, -2);
    await contar(t.cuadra, 0);
  }, 300_000);

  afterAll(async () => {
    await base?.destruir();
  }, 60_000);

  it('lo que sobra va a una ENTRADA del seguimiento, contra Kepler al recontar, con su recuento y en la unidad base', async () => {
    const r = await seg(u['edgar']).rectificar(folio, t.sobra);
    expect(r).toMatchObject({ status: 'rectificada', repeated: false, document: 'N-A-30', rectification: 3 });
    const [l] = await lotes();
    expect(l).toMatchObject({ id: r.batch_id, documento: 'N-A-30', estado: 'generado', libro_fuente: 'al_recontar', renglones: 1, cantidad_total: 3 });
    const [g] = await renglones();
    expect(g).toMatchObject({ renglon: 1, unidad: 'PZA', caso: 'sobrante', foto: kepler[t.sobra], contado: kepler[t.sobra] + 3, cantidad: 3,
      fuente_cantidad: 'recuento_menos_kepler_al_recontar', recount_id: t.sobra });
    // Sin costo confiable no hay importe; con costo, el importe es cantidad × costo. Nunca $0 inventado.
    expect(g.importe_sin_iva === null).toBe(g.costo_unitario === null);
    if (g.costo_unitario !== null) expect(g.importe_sin_iva).toBe(Math.round(3 * g.costo_unitario * 100) / 100);
    expect(await rec(t.sobra)).toMatchObject({ rectified_by: u['edgar'], rectified_batch_id: r.batch_id });
  });

  it('el doble clic no repite: devuelve lo mismo y el lote sigue con un renglón', async () => {
    const r = await seg(u['edgar']).rectificar(folio, t.sobra);
    expect(r).toMatchObject({ status: 'rectificada', repeated: true });
    expect((await renglones()).length).toBe(1);
  });

  it('lo que falta va a una SALIDA; otra que sobra se suma a la misma entrada abierta con el renglón siguiente', async () => {
    expect(await seg(u['edgar']).rectificar(folio, t.falta)).toMatchObject({ document: 'N-D-30', rectification: -2 });
    expect(await seg(u['edgar']).rectificar(folio, t.sobraOtra)).toMatchObject({ document: 'N-A-30', rectification: 5 });
    const ls = await lotes();
    expect(ls.map((l) => [l.documento, l.renglones, l.cantidad_total])).toEqual([['N-A-30', 2, 8], ['N-D-30', 1, 2]]);
    const entrada = (await renglones()).filter((g) => g.batch_id === ls[0].id);
    expect(entrada.map((g) => [g.renglon, g.recount_id])).toEqual([[1, t.sobra], [2, t.sobraOtra]]);
    expect((await renglones()).find((g) => g.recount_id === t.falta)).toMatchObject({ caso: 'faltante', cantidad: 2, foto: kepler[t.falta], contado: kepler[t.falta] - 2 });
  });

  it('tres controles: la suma de los lotes = la suma de lo rectificado en la tabla = el testigo SQL de los recuentos', async () => {
    const ls = await lotes();
    const sumaLotes = ls.reduce((s, l) => s + (l.documento === 'N-A-30' ? 1 : -1) * l.cantidad_total, 0);
    const { rows } = await seg(u['edgar']).lista(folio);
    const rectificadas = rows.filter((r) => r.rectified);
    const sumaTabla = rectificadas.reduce((s, r) => s + (r.rectification ?? 0), 0);
    const { rows: [w] } = (await base.knex.raw(
      `SELECT coalesce(sum(quantity - book_qty), 0)::float8 AS s, count(*)::int AS n FROM commercial.inventory_count_recounts
        WHERE count_id = ? AND rectified_at IS NOT NULL`, [folio])) as { rows: { s: number; n: number }[] };
    expect([sumaLotes, sumaTabla, w.s]).toEqual([6, 6, 6]);
    expect(rectificadas.length).toBe(w.n);
    // Uno por uno: cada renglón dice lo que su recuento.
    for (const g of await renglones()) {
      const r = rows.find((x) => x.task_id === g.recount_id)!;
      expect((g.caso === 'sobrante' ? 1 : -1) * g.cantidad).toBe(r.rectification);
      expect(r.rectified).toMatchObject({ batch_id: g.batch_id, batch_status: 'generado', kepler_folio: null, by: { user_id: u['edgar'] } });
    }
  });

  it('lo que cuadra, lo que no se recontó y el recuento propio no se rectifican', async () => {
    expect(await codigo(seg(u['edgar']).rectificar(folio, t.cuadra))).toBe('CUADRA');
    expect(await codigo(seg(u['edgar']).rectificar(folio, t.sinRecuento))).toBe('SIN_RECUENTO');
    expect(await codigo(seg(u['c1']).rectificar(folio, t.sinRecuento))).toBe('SIN_RECUENTO');
    // El recuento propio: c1 recontó la de +3… pero ya está rectificada; se prueba con una que no.
    await base.knex('commercial.inventory_count_recounts').where({ id: t.cuadra }).update({ quantity: kepler[t.cuadra] + 1 });
    expect(await codigo(seg(u['c1']).rectificar(folio, t.cuadra))).toBe('RECONTO_EL_MISMO');
    await base.knex('commercial.inventory_count_recounts').where({ id: t.cuadra }).update({ quantity: kepler[t.cuadra] });
    expect((await lotes()).length).toBe(2);
  });

  it('el cierre del folio no ve los lotes del seguimiento, y no los toca', async () => {
    const antes = await lotes();
    const resumen = await ajuste(u['edgar']).resumen(folio);
    expect(resumen.lotes.some((l) => l.seccion === 'seguimiento')).toBe(false);
    expect(await lotes()).toEqual(antes);
  });

  it('deshacer saca el renglón, renumera y recalcula; el lote que se queda vacío se borra', async () => {
    const d = await seg(u['edgar']).deshacerRectificacion(folio, t.sobra);
    expect(d).toMatchObject({ status: 'sin_rectificar', repeated: false, batch_deleted: false });
    expect(await rec(t.sobra)).toEqual({ rectified_at: null, rectified_by: null, rectified_batch_id: null });
    const entrada = (await lotes()).find((l) => l.documento === 'N-A-30')!;
    expect([entrada.renglones, entrada.cantidad_total]).toEqual([1, 5]);
    expect((await renglones()).filter((g) => g.batch_id === entrada.id).map((g) => [g.renglon, g.recount_id])).toEqual([[1, t.sobraOtra]]);
    // Deshacer otra vez no hace nada; y la última de la salida la deja vacía: se borra.
    expect(await seg(u['edgar']).deshacerRectificacion(folio, t.sobra)).toMatchObject({ repeated: true });
    expect(await seg(u['edgar']).deshacerRectificacion(folio, t.falta)).toMatchObject({ batch_deleted: true });
    expect((await lotes()).map((l) => l.documento)).toEqual(['N-A-30']);
    // Y se puede volver a rectificar: nace otra salida.
    expect(await seg(u['edgar']).rectificar(folio, t.falta)).toMatchObject({ document: 'N-D-30', repeated: false });
  });

  it('lo que ya salió a Kepler no se deshace (se contraajusta), y una rectificación nueva abre otro lote', async () => {
    const salida = (await lotes()).find((l) => l.documento === 'N-D-30')!;
    // Sistemas la escribió (C4): el lote sale de «generado».
    await base.knex('commercial.inventory_adjustment_batches').where({ id: salida.id })
      .update({ estado: 'exportado', via: 'escritor', exportado_at: base.knex.fn.now(), exportado_por: u['edgar'] });
    const error = await codigo(seg(u['edgar']).deshacerRectificacion(folio, t.falta));
    expect(error).toMatch(/contraajuste/);
    expect((await rec(t.falta)).rectified_batch_id).toBe(salida.id);
    expect((await seg(u['edgar']).lista(folio)).rows.find((r) => r.task_id === t.falta)?.rectified?.batch_status).toBe('exportado');
    // La de +3 vuelve a entrar: a la entrada que sigue abierta, no a una escrita.
    expect(await seg(u['edgar']).rectificar(folio, t.sobra)).toMatchObject({ document: 'N-A-30' });
    expect((await lotes()).map((l) => [l.documento, l.estado, l.renglones])).toEqual([['N-A-30', 'generado', 2], ['N-D-30', 'exportado', 1]]);
  });
});
