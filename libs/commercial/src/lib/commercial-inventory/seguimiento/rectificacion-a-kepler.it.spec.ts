/**
 * ⭐⭐ `[ICR.SEG.7]` **La rectificación sale a Kepler (C4), contra una base real.** Edgar, DS11: «ensayo verde y se
 * aplica»; DS12: «el día que se escribe».
 *
 * Lo que la Suite hace de su lado, con los servicios reales, el rol de la app (`app_runtime`) y el tenant en la
 * transacción, sobre una base DESECHABLE:
 *  · el resumen del ajuste trae los lotes del seguimiento APARTE: no tocan el bruto, el neto ni «falta» del cierre;
 *  · exportar un lote del seguimiento lo congela con la fecha del día (DS12) y su huella recalculada; la siguiente
 *    rectificación abre otro lote; lo exportado ya no se deshace; no se exporta dos veces (salvo COPIA);
 *  · el acuse lo captura un tercero, con el folio que dio Kepler.
 * Lo que se escribe en Kepler lo corre Sistemas desde `md` (`ops/prod/ensayo-inventario-kepler/`), no esta prueba.
 * ⛔ Sólo base LOCAL (`TP_IT_DB`).
 */
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { resolve as resolvePath } from 'node:path';
import type { Knex } from 'knex';
import { BusinessDefinitionsService, TenantKnexService, todayMx } from '@megadulces/platform-core';
import type { AjusteResumen } from '@megadulces/contracts';
import { AjusteKeplerService } from '../ajuste-kepler/ajuste-kepler.service';
import { huellaDeLote } from '../ajuste-kepler/ajuste-contra-la-foto';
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
if (!URL) console.log('[ICR.SEG.7] NO MEDIDO: sin TP_IT_DB la salida a Kepler de la rectificación no se ejerce.');

const mig = (f: string) =>
  createRequire(__filename)(resolvePath(__dirname, '../../../../../../database/migrations-newdb/' + f)) as { up: (k: Knex) => Promise<void> };

const FOLIO: Escenario = {
  id: 'SEG7', semilla: 'seg7-a-kepler',
  almacen: generarAlmacen('almacen-seg7', { anaqueles: 4, niveles: 3, productos: 70, vacios: 0, enDos: 0, keplerDifiere: 5, fantasmas: 3, minimo: 10 }),
  contadores: 2, recontadores: 0, conducta: { errorPorContador: { c1: 1 } },
};

interface Lote { id: string; documento: string; estado: string; fecha_documento: string; huella: string; renglones: number; cantidad_total: number }

suite('[ICR.SEG.7] La rectificación sale a Kepler (servicios reales, rol de la app, base desechable)', { timeout: 60_000 }, () => {
  let base: BaseDesechable;
  let x: ResultadoDelPiso;
  let u: Record<string, string>;
  let folio: string;
  let antes: AjusteResumen;
  const t: Record<'sobra' | 'sobraOtra' | 'falta', string> = { sobra: '', sobraOtra: '', falta: '' };
  const kepler: Record<string, number> = {};

  const ctxDe = (userId: string) => ({ requireTenantId: () => TENANT, get: () => ({ tenantId: TENANT, userId, username: 'sim13_seg7' }) });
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
  const error = async (p: Promise<unknown>) => {
    try {
      await p;
      return 'NO RECHAZÓ';
    } catch (e) {
      const r = (e as { getResponse?: () => unknown }).getResponse?.() as { code?: string; message?: string } | undefined;
      return r?.code ?? r?.message ?? (e as Error).message;
    }
  };
  /** El testigo: los lotes del seguimiento leídos por SQL, sin el código que se prueba. */
  const lotes = async (): Promise<Lote[]> =>
    (await base.knex.raw(
      `SELECT id::text, documento, estado, to_char(fecha_documento, 'YYYY-MM-DD') AS fecha_documento, huella, renglones, cantidad_total::float8
         FROM commercial.inventory_adjustment_batches WHERE count_id = ? AND seccion = 'seguimiento' ORDER BY created_at`, [folio])).rows as Lote[];

  beforeAll(async () => {
    base = await crearBaseDesechable(URL, 'seg7');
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
    const { kc, sku } = (await base.knex.raw(
      `SELECT w.kepler_code AS kc,
              (SELECT p.sku FROM commercial.inventory_count_items i JOIN catalog.products p ON p.id = i.product_id
                WHERE i.count_id = c.id AND i.count_1 IS NULL AND i.expected_qty > 0 ORDER BY p.sku DESC LIMIT 1) AS sku
         FROM commercial.inventory_counts c JOIN commercial.warehouses w ON w.id = c.warehouse_id WHERE c.id = ?`, [folio])).rows[0] as { kc: string; sku: string };
    await base.knex('kepler_ods.kdij').insert({
      sucursal: kc, c1: kc, c2: 0, c3: sku, c4: 'U', c5: 'D', c6: 10, c7: 1, c8: 'SEG7V1', c9: 1,
      c10: base.knex.raw(`(now() + interval '1 day')::date`), c11: 1, c12: 'PZA', c13: 1,
    });
    const defs = new BusinessDefinitionsService(new TenantKnexService(base.knex as never, ctxDe(u['edgar']) as never) as never, ctxDe(u['edgar']) as never);
    const valores: Record<string, unknown> = { [DEFINICION_DIFERENCIA_MINIMA]: 500, [DEFINICION_CLASES_ABC]: ['A'], [DEFINICION_PLAZO_DIAS]: 7 };
    for (const key of DEFINICIONES_SEGUIMIENTO) {
      const def = (await base.knex('platform.business_definitions').where({ key }).first('id')) as { id: string };
      await defs.actualizar(def.id, { assigned_to: u['edgar'] });
      await defs.contestar(def.id, { value: valores[key], valid_from: todayMx(), note: 'Prueba de la salida a Kepler del seguimiento.' });
    }
    const cierre = await recuento(u['edgar']).cerrarConAjuste(folio, true, { modo: 'tal_cual' });
    expect(cierre.seguimiento).toMatchObject({ estado: 'sembrada' });
    await seg(u['edgar']).designar(folio, { user_ids: [u['c1']], reason: 'prueba de la salida a Kepler' });

    const mias = await seg(u['c1']).misTareas();
    const { rows: libro } = (await base.knex.raw(
      `SELECT r.id::text AS task_id, coalesce(sum(b.qty_stock_units), 0)::float8 AS kepler
         FROM commercial.inventory_count_recounts r JOIN commercial.inventory_counts c ON c.id = r.count_id
         LEFT JOIN analytics.v_inventory_count_book b ON b.warehouse_id = c.warehouse_id AND b.product_id = r.product_id
        WHERE r.id = ANY(string_to_array(?, ',')::uuid[]) GROUP BY r.id`, [mias.map((m) => m.task_id).join(',')])) as { rows: { task_id: string; kepler: number }[] };
    for (const l of libro) kepler[l.task_id] = l.kepler;
    const conPiezas = mias.filter((m) => kepler[m.task_id] >= 2);
    expect(conPiezas.length).toBeGreaterThanOrEqual(1);
    t.falta = conPiezas[0].task_id;
    [t.sobra, t.sobraOtra] = mias.filter((m) => m.task_id !== t.falta).slice(0, 2).map((m) => m.task_id);
    const contar = (id: string, delta: number) => seg(u['c1']).contar(id, { quantity: kepler[id] + delta });
    await contar(t.sobra, 3);
    await contar(t.sobraOtra, 5);
    await contar(t.falta, -2);
    antes = await ajuste(u['edgar']).resumen(folio);
    await seg(u['edgar']).rectificar(folio, t.sobra);
    await seg(u['edgar']).rectificar(folio, t.falta);
  }, 300_000);

  afterAll(async () => {
    await base?.destruir();
  }, 60_000);

  it('el resumen del ajuste trae los lotes del seguimiento aparte, y el cierre no cambia', async () => {
    const r = await ajuste(u['edgar']).resumen(folio);
    expect(r.seguimiento?.map((l) => [l.documento, l.estado, l.renglones, l.cantidad_total])).toEqual([['N-A-30', 'generado', 1, 3], ['N-D-30', 'generado', 1, 2]]);
    expect(r.seguimiento?.[0].detalle?.[0]).toMatchObject({ caso: 'sobrante', cantidad: 3, contado: kepler[t.sobra] + 3, foto: kepler[t.sobra], fuente_cantidad: 'recuento_menos_kepler_al_recontar' });
    expect(r.lotes.some((l) => l.seccion === 'seguimiento')).toBe(false);
    expect([r.bruto, r.neto_sin_iva, r.falta, r.terminado]).toEqual([antes.bruto, antes.neto_sin_iva, antes.falta, antes.terminado]);
  });

  it('exportar un lote del seguimiento lo congela con la fecha del día y su huella; no se exporta dos veces', async () => {
    const entrada = (await lotes()).find((l) => l.documento === 'N-A-30')!;
    // El lote nació con otra fecha (la de la rectificación): la salida a Kepler la pone el día en que sale (DS12).
    await base.knex('commercial.inventory_adjustment_batches').where({ id: entrada.id }).update({ fecha_documento: '2026-12-01' });
    const e = await ajuste(u['edgar']).exportar(folio, entrada.id);
    expect(e.lote).toMatchObject({ estado: 'exportado', seccion: 'seguimiento', fecha_documento: todayMx() });
    expect(e.archivo.nombre).toContain('_N-A-30_seguimiento');
    const [ya] = (await lotes()).filter((l) => l.id === entrada.id);
    const detalle = (await ajuste(u['edgar']).resumen(folio)).seguimiento!.find((l) => l.id === entrada.id)!.detalle!;
    expect(ya).toMatchObject({ estado: 'exportado', fecha_documento: todayMx(), huella: huellaDeLote('seguimiento', 'N-A-30', todayMx(), detalle) });
    expect(await error(ajuste(u['edgar']).exportar(folio, entrada.id))).toMatch(/no se vuelve a exportar/);
    expect((await ajuste(u['edgar']).exportar(folio, entrada.id, { copia: true })).archivo.nombre).toContain('_COPIA');
  });

  it('el armador de C4 saca del lote EXPORTADO un renglón por producto, con su unidad y la fecha del día; y se niega a lo que no cuadra', async () => {
    const armador = resolvePath(__dirname, '../../../../../../ops/prod/ensayo-inventario-kepler/armar-seguimiento.js');
    const { numero, wh } = (await base.knex('commercial.inventory_counts').where({ id: folio }).first('folio as numero', 'warehouse_id as wh')) as { numero: string; wh: string };
    // El simulador nombra su almacén con una clave que no es de Kepler; el armador exige la sucursal de dos dígitos.
    const kcDelSimulador = ((await base.knex('commercial.warehouses').where({ id: wh }).first('kepler_code')) as { kepler_code: string }).kepler_code;
    expect(kcDelSimulador).not.toMatch(/^\d{2}$/);
    const sinSucursal = spawnSync(process.execPath, [armador], { encoding: 'utf8', env: { ...process.env, DATABASE_URL_NEW_RUNTIME: base.url, COUNT_ID: folio, MARCA: `${numero}-R1`, MODO: 'ensayo', PLANTILLAS: '0000217,0000157,0000145' } });
    expect([sinSucursal.status, sinSucursal.stderr.trim()]).toEqual([1, `El almacén de ${numero} no tiene sucursal de Kepler.`]);
    await base.knex('commercial.warehouses').where({ id: wh }).update({ kepler_code: '97' });
    const correr = (marca: string) => spawnSync(process.execPath, [armador], {
      encoding: 'utf8',
      env: { ...process.env, DATABASE_URL_NEW_RUNTIME: base.url, COUNT_ID: folio, MARCA: marca, MODO: 'ensayo', PLANTILLAS: '0000217,0000157,0000145' },
    });
    const ok = correr(`${numero}-R1`);
    expect(ok.stderr).toContain(`sucursal 97`);
    expect(ok.status).toBe(0);
    const cfg = JSON.parse(ok.stdout) as { fecha: string; folio_suite: string; zona: string; lineas: { sku: string; contado: number; diferencia_contra_foto: number; unidad: string }[]; lotes: { documento: string }[] };
    expect([cfg.fecha, cfg.folio_suite, cfg.zona]).toEqual([todayMx(), `${numero}-R1`, 'RECTIFICACION']);
    // Sólo la entrada está exportada (la salida sigue abierta): un renglón, +3, en la unidad de la ficha.
    expect(cfg.lotes.map((l) => l.documento)).toEqual(['N-A-30']);
    expect(cfg.lineas).toHaveLength(1);
    expect(cfg.lineas[0]).toMatchObject({ contado: kepler[t.sobra] + 3, diferencia_contra_foto: 3 });
    expect(cfg.lineas[0].unidad).toMatch(/\S/);
    // La marca tiene que ser la del folio con su vuelta.
    expect(correr('INV-OTRO-R1').status).toBe(1);
    // Un renglón que no cuadra consigo mismo (recuento − rectificación ≠ Kepler al recontar) no se escribe.
    const entrada = (await lotes()).find((l) => l.estado === 'exportado')!;
    await base.knex.raw(`ALTER TABLE commercial.inventory_adjustment_batch_lines DISABLE TRIGGER USER`);
    await base.knex('commercial.inventory_adjustment_batch_lines').where({ batch_id: entrada.id }).increment('foto', 1);
    const malo = correr(`${numero}-R1`);
    await base.knex('commercial.inventory_adjustment_batch_lines').where({ batch_id: entrada.id }).decrement('foto', 1);
    await base.knex.raw(`ALTER TABLE commercial.inventory_adjustment_batch_lines ENABLE TRIGGER USER`);
    expect(malo.status).toBe(1);
    expect(malo.stderr).toMatch(/Kepler al recontar/);
    await base.knex('commercial.warehouses').where({ id: wh }).update({ kepler_code: kcDelSimulador });
  });

  it('lo exportado ya no se deshace, y la rectificación siguiente abre otra entrada', async () => {
    expect(await error(seg(u['edgar']).deshacerRectificacion(folio, t.sobra))).toMatch(/contraajuste/);
    expect(await seg(u['edgar']).rectificar(folio, t.sobraOtra)).toMatchObject({ document: 'N-A-30', repeated: false });
    expect((await lotes()).map((l) => [l.documento, l.estado, l.renglones])).toEqual([
      ['N-A-30', 'exportado', 1], ['N-D-30', 'generado', 1], ['N-A-30', 'generado', 1],
    ]);
  });

  it('el acuse lo captura un tercero con el folio de Kepler; quien reconcilió no', async () => {
    const entrada = (await lotes()).find((l) => l.estado === 'exportado')!;
    expect(await error(ajuste(u['edgar']).acusar(folio, entrada.id, { kepler_folio: '02/A/0000159' }))).toBe('ACUSE_NO_TERCERO');
    const a = await ajuste(u['cap']).acusar(folio, entrada.id, { kepler_folio: '02/A/0000159', notas: 'INV-2026-00027-R1, acta 0000219' });
    expect(a).toMatchObject({ estado: 'acusado', kepler_folio: '02/A/0000159' });
    const fila = (await seg(u['edgar']).lista(folio)).rows.find((r) => r.task_id === t.sobra)!;
    expect(fila.rectified).toMatchObject({ batch_id: entrada.id, batch_status: 'acusado', kepler_folio: '02/A/0000159' });
  });

  it('un lote del seguimiento sin renglones no se exporta', async () => {
    const salida = (await lotes()).find((l) => l.documento === 'N-D-30' && l.estado === 'generado')!;
    await base.knex('commercial.inventory_adjustment_batch_lines').where({ batch_id: salida.id }).del();
    expect(await error(ajuste(u['edgar']).exportar(folio, salida.id))).toMatch(/no tiene renglones/);
  });
});
