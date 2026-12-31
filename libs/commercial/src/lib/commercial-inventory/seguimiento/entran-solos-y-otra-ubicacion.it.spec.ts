/**
 * `[ICR.SEG.30]` **Los negativos entran solos a la lista** y `[ICR.SEG.31]` **un producto se guarda en varias ubicaciones a la vez**,
 * contra una base real: servicio real, rol de la app (`app_runtime`), tenant en la transacción y el cierre real de un inventario.
 *
 * Los casos salen de lo que Edgar pidió el 2026-12-31: «siempre hay que mandar a re-contar a sus negativos» y «me manda a tienda pero yo
 * sé que existe en bodega». Los esperados están escritos a mano; lo guardado se lee por SQL.
 * ⛔ Sólo base LOCAL (`TP_IT_DB`).
 */
import { createRequire } from 'node:module';
import { resolve as resolvePath } from 'node:path';
import type { Knex } from 'knex';
import { TenantKnexService } from '@megadulces/platform-core';
import { baseRealDisponible } from '@megadulces/contracts/testing/suite-contra-base-real';
import { AjusteKeplerService } from '../ajuste-kepler/ajuste-kepler.service';
import { hayFormaDelAjuste } from '../ajuste-kepler/salida-y-entrada';
import { InventoryCountService } from '../inventory-count.service';
import { crearBaseDesechable, type BaseDesechable } from '../trece-mas-trece/base-desechable.arnes-it';
import { hayApartados } from '../trece-mas-trece/por-revisar';
import { Recuento13Service } from '../trece-mas-trece/recuento13.service';
import { correrEscenario, TENANT, type ResultadoDelPiso } from '../trece-mas-trece/simulador-de-piso.arnes-it';
import { SeguimientoService } from './seguimiento.service';

const URL = process.env.TP_IT_DB ?? '';
const suite = baseRealDisponible('los negativos que entran solos no se ejercen', '[ICR.SEG.30]').medir ? describe : describe.skip;
const R = 'commercial.inventory_count_recounts';
const SEG = 'commercial.inventory_count_followups';
const LOTES = 'commercial.inventory_adjustment_batches';
const NEGATIVOS = 'analytics.v_kepler_negative_stock';
interface Tarea { id: string; list: string; status: string; quantity: string | null; note: string | null; created_by: string | null }

/** Se contó bien y se vende: sin ventas después del corte no hay cierre. */
const SANO = 'P00001';
/** En la lista desde el cierre; se contó en un anaquel. */
const EN_LISTA = 'P00002';
/** En la lista desde el cierre y sin ningún lugar. */
const SIN_LUGAR = 'P00003';
/** Kepler −5, nadie lo encontró, con salida después del inventario. */
const NEG = 'P00004';
/** Kepler −2, con salida el mismo día del inventario. */
const MISMO_DIA = 'P00005';
/** Se contaron 6 y hoy está otra vez en negativo. */
const VOLVIO = 'P00006';
/** Cae en negativo mientras la sucursal está contando. */
const TARDE = 'P00007';

suite('[ICR.SEG.30 y 31] negativos que entran solos y otra ubicación (servicio real, base desechable)', { timeout: 60_000 }, () => {
  let base: BaseDesechable;
  let t: ResultadoDelPiso;
  let u: Record<string, string>;
  let w: { id: string; kc: string };
  let corte: string;
  let despues: string;
  const bin: Record<'T' | 'B' | 'T2', string> = { T: '', B: '', T2: '' };
  const folio = () => t.contexto.folio;
  const ctx = (userId: string) => ({ requireTenantId: () => TENANT, get: () => ({ tenantId: TENANT, userId, username: 'seg30' }) });
  const comoApp = <T>(fn: (trx: Knex.Transaction) => Promise<T>) =>
    base.knex.transaction(async (trx) => {
      await trx.raw(`SELECT set_config('app.tenant_id', ?, true)`, [TENANT]);
      await trx.raw('SET LOCAL ROLE app_runtime');
      return fn(trx);
    });
  const ajuste = () => new AjusteKeplerService({ run: comoApp } as never, ctx(u['edgar']) as never);
  const avisos: string[] = [];
  const seg = (quien: string) => {
    const s = new SeguimientoService({ run: comoApp } as never, ctx(quien) as never);
    (s as unknown as { avisar: (...a: unknown[]) => void }).avisar = (_c, id, estado) => { if (estado === 'libre') avisos.push(String(id)); };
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
  const claveDe = async (caso: string) => ((await base.knex('catalog.products').where({ id: pid(caso) }).first(base.knex.raw('btrim(sku) AS sku'))) as { sku: string }).sku;
  const tarea = async (caso: string) => (await base.knex(R).where({ count_id: folio(), product_id: pid(caso) }).whereIn('list', ['seguimiento_buscar', 'seguimiento_recontar']).first()) as Tarea | undefined;
  const lista = async () => (await base.knex(SEG).where({ count_id: folio() }).first()) as Record<string, unknown>;
  const enLaLista = async () => {
    const casos = [EN_LISTA, SIN_LUGAR, NEG, MISMO_DIA, VOLVIO, TARDE];
    const hay = await Promise.all(casos.map(tarea));
    return casos.filter((_c, i) => hay[i]);
  };
  const negativo = async (caso: string, existencia: number, salida: string) =>
    base.knex(NEGATIVOS).insert({ tenant_id: TENANT, warehouse_id: w.id, kepler_code: w.kc, product_id: pid(caso), sku: await claveDe(caso), existencia, ult_salida: salida });
  /** Lo guardado por lugar, por SQL: «TQ911 2». */
  const porLugar = async (caso: string) => {
    const filas = (await base.knex(`${R} as r`).leftJoin('commercial.warehouse_bins as b', 'b.id', 'r.bin_id').where({ 'r.parent_id': (await tarea(caso))?.id, 'r.list': 'seguimiento_parada' })
      .select('b.code', 'r.quantity')) as { code: string | null; quantity: string }[];
    return filas.map((f) => `${f.code?.trim() ?? 'sin lugar'} ${Number(f.quantity)}`).sort();
  };

  beforeAll(async () => {
    base = await crearBaseDesechable(URL, 'seg30');
    const mig = (f: string) => base.knex.transaction((trx) =>
      (createRequire(__filename)(resolvePath(__dirname, '../../../../../../database/migrations-newdb', f)) as { up: (k: Knex) => Promise<void> }).up(trx));
    if (!(await hayApartados(base.knex))) await mig('20261228010000_icr_8e23_apartar_un_producto_dudoso.js');
    if (!(await hayFormaDelAjuste(base.knex))) await mig('20261228030000_icr_8e34_salida_de_todo_y_entradas.js');
    await mig('20261229131039_icr_8e44_salida_de_lo_viejo.js');
    await base.knex.raw(`CREATE TABLE IF NOT EXISTS analytics.v_abc_class (tenant_id uuid, warehouse_id uuid, product_id uuid, abc_class text)`);
    await mig('20261209172648_icr_seg_2_vista_del_seguimiento.js');
    await mig('20261210092547_icr_seg_2_2_la_vista_lee_la_siembra.js');
    await mig('20261218141147_icr_seg_14_paradas_del_recorrido.js');
    // Lo que hoy está en negativo lo pone cada caso: la vista real sale del ODS y aquí no hay ventas de semanas.
    const tipo = (await base.knex.raw(`SELECT relkind::text AS k FROM pg_class WHERE oid = to_regclass('${NEGATIVOS}')`)).rows[0]?.k as string | undefined;
    if (tipo) await base.knex.raw(`ALTER ${tipo === 'v' ? 'VIEW' : 'TABLE'} ${NEGATIVOS} RENAME TO v_kepler_negative_stock_real`);
    await base.knex.raw(`CREATE TABLE ${NEGATIVOS} (tenant_id uuid, warehouse_id uuid, kepler_code text, product_id uuid, sku text, existencia numeric, ult_entrada date, ult_salida date)`);
    await base.knex.raw(`GRANT SELECT ON ${NEGATIVOS}, analytics.v_abc_class TO app_runtime`);

    t = await correrEscenario(base.knex, {
      id: 'SEG30', semilla: 'seg30-entran-solos', contadores: 1, recontadores: 1, conducta: {},
      almacen: {
        anaqueles: [
          { id: 'A001', niveles: [{ nivel: '1', productos: { [SANO]: 10, [VOLVIO]: 6 } }] },
          { id: 'A002', niveles: [{ nivel: '1', productos: { [EN_LISTA]: 9 } }] },
        ],
        kepler: { [SANO]: 10, [EN_LISTA]: 7, [SIN_LUGAR]: 3, [NEG]: -5, [MISMO_DIA]: -2, [VOLVIO]: 6, [TARDE]: 4 },
      },
    });
    u = t.contexto.usuario;
    await base.knex('commercial.inventory_counts').where({ id: folio() }).update({ captain_user_id: u['cap'], cut_at: base.knex.raw(`now() - interval '1 hour'`) });
    const conteo = (quien: string) => {
      const tk = new TenantKnexService(base.knex as never, ctx(quien) as never);
      return new Recuento13Service(tk as never, ctx(quien) as never, new InventoryCountService(tk as never, ctx(quien) as never, { emitFolioEvent: () => undefined } as never));
    };
    await conteo(u['cap']).firmarActa(folio(), false);
    await base.knex('commercial.inventory_count_items').where({ count_id: folio() }).whereIn('product_id', [pid(EN_LISTA), pid(SIN_LUGAR)])
      .update({ set_aside_at: base.knex.fn.now(), set_aside_by: u['edgar'], set_aside_reason: 'IT: no me convence' });
    w = (await base.knex('commercial.inventory_counts as c').join('commercial.warehouses as x', 'x.id', 'c.warehouse_id').where({ 'c.id': folio() }).first('x.id', 'x.kepler_code as kc')) as { id: string; kc: string };
    await base.knex('kepler_ods.kdij').insert({
      sucursal: w.kc, c1: w.kc, c2: 0, c3: await claveDe(SANO), c4: 'U', c5: 'D', c6: 10, c7: 1, c8: 'SEG30', c9: 1, c10: base.knex.raw(`(now() + interval '1 day')::date`), c11: 1, c12: 'PZA', c13: 1,
    });
    await conteo(u['edgar']).cerrarConAjuste(folio(), true, { modo: 'inicial' });

    // La lista, abierta y a la mitad de su plazo, con dos productos por contar.
    await base.knex(SEG).insert({
      tenant_id: TENANT, count_id: folio(), warehouse_id: w.id, status: 'abierta', min_variance_value: 0, abc_classes: ['A'], days: 7,
      due_at: base.knex.raw(`now() + interval '2 days'`), rule_answers: JSON.stringify({}), products_search: 1, products_recount: 1,
    });
    for (const [caso, list] of [[EN_LISTA, 'seguimiento_recontar'], [SIN_LUGAR, 'seguimiento_buscar']] as const) {
      const item = (await base.knex('commercial.inventory_count_items').where({ count_id: folio(), product_id: pid(caso) }).first('id')) as { id: string };
      await base.knex(R).insert({ tenant_id: TENANT, count_id: folio(), item_id: item.id, product_id: pid(caso), list, status: 'pendiente' });
    }
    const claves = { [EN_LISTA]: await claveDe(EN_LISTA) };
    const dias = (await base.knex.raw(
      `SELECT to_char(d, 'YYYY-MM-DD') AS corte, to_char(d + 1, 'YYYY-MM-DD') AS despues FROM (SELECT (cut_at AT TIME ZONE 'America/Mexico_City')::date AS d FROM commercial.inventory_counts WHERE id = ?) x`, [folio()])).rows[0] as { corte: string; despues: string };
    ({ corte, despues } = dias);
    await negativo(NEG, -5, despues);
    await negativo(MISMO_DIA, -2, corte);
    await negativo(VOLVIO, -1, despues);
    // EN_LISTA se contó en un anaquel de tienda: ahí manda la lista. Hay además uno de bodega y otro de tienda que no le conoce.
    for (const [k, zona, rack] of [['B', 'B', 91], ['T2', 'T', 92]] as const) {
      const [b] = (await base.knex('commercial.warehouse_bins').insert({ tenant_id: TENANT, warehouse_id: w.id, code: `${zona}Q${rack}1`, familia: 'ubicacion', zona, pasillo: 'Q', rack, nivel: 1, estado: 'activa', pick_sequence: rack })
        .returning(['id', 'code'])) as { id: string; code: string }[];
      bin[k] = b.code.trim();
    }
    await base.knex('identity.users').whereIn('id', [u['edgar'], u['cap']]).update({ warehouse_id: w.id });
    const enLista = (await seg(u['edgar']).misTareas()).find((x) => x.sku === claves[EN_LISTA]);
    expect(enLista?.counted_bins).toHaveLength(1);
    bin.T = String(enLista?.counted_bins?.[0]);
  }, 300_000);
  afterAll(async () => { delete process.env.SEGUIMIENTO_NEGATIVOS_APAGADOS; await base?.destruir(); }, 60_000);

  // ── [ICR.SEG.30] ──────────────────────────────────────────────────────────────────────────────────────
  it('⛔ apagado para la sucursal, abrir la lista no mete nada (y la lista abre igual)', async () => {
    process.env.SEGUIMIENTO_NEGATIVOS_APAGADOS = w.kc;
    const r = await seg(u['cap']).miRecorrido();
    delete process.env.SEGUIMIENTO_NEGATIVOS_APAGADOS;
    expect(r.tasks.length).toBeGreaterThan(0);
    expect(await enLaLista()).toEqual([EN_LISTA, SIN_LUGAR]);
  });

  it('⭐ al abrir la lista entra el que salió después del inventario: no el del mismo día, ni el encontrado que espera su ajuste', async () => {
    const antes = await lista();
    const deCap = seg(u['cap']);
    const r = await deCap.miRecorrido();
    expect(await enLaLista()).toEqual([EN_LISTA, SIN_LUGAR, NEG]);
    const neg = await tarea(NEG);
    expect([neg?.list, neg?.status, neg?.created_by]).toEqual(['seguimiento_buscar', 'pendiente', null]);
    expect(neg?.note).toMatch(new RegExp(`^\\d{4}-\\d{2}-\\d{2} Entró solo: está en negativo en Kepler y tuvo salida desde el ${despues}, después del inventario\\.$`));
    expect(avisos).toEqual([neg?.id]);
    // Sale en el mismo recorrido que lo metió, y el plazo de la lista no se mueve.
    expect(r.tasks.map((x) => x.task_id)).toContain(neg?.id);
    const l = await lista();
    expect([l['status'], l['products_search'], l['products_recount'], String(l['due_at'])]).toEqual(['abierta', 2, 1, String(antes['due_at'])]);

    // Volver a abrir, en este servidor o en otro, no lo repite. Y éste no vuelve a buscar hasta que pasen 30 minutos.
    await negativo(TARDE, -4, despues);
    await deCap.miRecorrido();
    expect(await enLaLista()).toEqual([EN_LISTA, SIN_LUGAR, NEG]);
    expect(await base.knex(R).where({ count_id: folio(), product_id: pid(NEG) }).whereIn('list', ['seguimiento_buscar', 'seguimiento_recontar'])).toHaveLength(1);
  });

  // ── [ICR.SEG.31] ──────────────────────────────────────────────────────────────────────────────────────
  it('las ubicaciones para escoger son las de la sucursal, y sólo para su gente', async () => {
    const id = String((await tarea(EN_LISTA))?.id);
    const todas = (await base.knex('commercial.warehouse_bins').where({ warehouse_id: w.id }).select('code')) as { code: string }[];
    const lugares = await seg(u['edgar']).lugares(id);
    expect(lugares.map((l) => l.code).sort()).toEqual(todas.map((x) => x.code.trim()).sort());
    expect(lugares.find((l) => l.code === bin.B)).toEqual({ code: bin.B, zone: 'B', aisle: 'Q' });
    const [ajeno] = Object.values(u).filter((x) => ![u['edgar'], u['cap']].includes(x));
    expect(await codigo(seg(ajeno).lugares(id))).toBe(403);
  });

  it('⛔ si una de las ubicaciones no sirve, no se guarda ninguna', async () => {
    const id = String((await tarea(EN_LISTA))?.id);
    const contar = (also: unknown) => codigo(seg(u['cap']).contarParada(id, { bin_code: bin.T, quantity: 2, also } as never));
    expect(await contar([{ bin_code: bin.B, quantity: 4 }, { bin_code: 'NO-EXISTE-99', quantity: 1 }])).toBe('UBICACION_NO_EXISTE');
    expect(await contar([{ bin_code: bin.T.toLowerCase(), quantity: 4 }])).toBe('UBICACION_REPETIDA');
    expect(await contar([{ bin_code: bin.B, quantity: 4 }, { bin_code: bin.B, quantity: 1 }])).toBe('UBICACION_REPETIDA');
    expect(await contar([{ bin_code: bin.B, quantity: 0 }])).toBe(400);
    expect(await porLugar(EN_LISTA)).toEqual([]);
    expect((await tarea(EN_LISTA))?.status).not.toBe('hecha');
  });

  it('⭐ «me manda a tienda y también hay en bodega»: se guardan las tres a la vez y el producto cierra con la suma', async () => {
    const id = String((await tarea(EN_LISTA))?.id);
    const yo = seg(u['cap']);
    const cuerpo = { bin_code: bin.T, quantity: 2, also: [{ bin_code: bin.B.toLowerCase(), quantity: 40 }, { bin_code: bin.T2, quantity: 5 }] };
    expect((await yo.contarParada(id, cuerpo)).task).toEqual({ status: 'hecha', quantity: 47, pending_stops: [] });
    const guardado = [`${bin.B} 40`, `${bin.T} 2`, `${bin.T2} 5`].sort();
    expect(await porLugar(EN_LISTA)).toEqual(guardado);
    const hecha = await tarea(EN_LISTA);
    expect([hecha?.status, Number(hecha?.quantity)]).toEqual(['hecha', 47]);
    // Prevención lee cada lugar con lo suyo en «Qué pasó».
    const lineas = (hecha?.note ?? '').split('\n').filter((l) => / contó /.test(l));
    expect(lineas).toHaveLength(3);
    for (const [codigoDelLugar, n] of [[bin.T, 2], [bin.B, 40], [bin.T2, 5]] as const) expect(lineas.some((l) => l.includes(` contó ${n} `) && l.includes(` en ${codigoDelLugar}`))).toBe(true);

    // Se perdió la respuesta y lo vuelve a mandar: no duplica. Con otra cantidad, se rechaza.
    expect((await yo.contarParada(id, cuerpo)).stop.repeated).toBe(true);
    expect(await codigo(yo.contarParada(id, { ...cuerpo, also: [{ bin_code: bin.B, quantity: 41 }] }))).toBe('PARADA_YA_CONTADA');
    expect(await porLugar(EN_LISTA)).toEqual(guardado);
  });

  it('un producto sin lugar en el mapa se guarda en la ubicación donde apareció', async () => {
    const id = String((await tarea(SIN_LUGAR))?.id);
    const r = await seg(u['edgar']).contarParada(id, { bin_code: null, quantity: 0, also: [{ bin_code: bin.B, quantity: 3 }] });
    expect(r.task).toMatchObject({ status: 'hecha', quantity: 3 });
    expect(await porLugar(SIN_LUGAR)).toEqual([`${bin.B} 3`, 'sin lugar 0']);
  });

  // ── [ICR.SEG.30], mientras se cuenta ──────────────────────────────────────────────────────────────────
  it('⭐ al contar el último, entra el que cayó en negativo mientras contaban, y la lista no termina', async () => {
    const r = await seg(u['cap']).contarParada(String((await tarea(NEG))?.id), { bin_code: null, quantity: 1 });
    expect(r.task).toMatchObject({ status: 'hecha', quantity: 1 });
    expect(r.list.status).toBe('abierta');
    expect((await tarea(TARDE))?.status).toMatch(/pendiente|tomada/);
    expect((await lista())['status']).toBe('abierta');
  });

  it('⛔ el que el inventario sí encontró entra hasta que su ajuste está en Kepler: exportar el archivo no basta', async () => {
    await ajuste().generar(folio());
    const lotes = (await base.knex(LOTES).where({ count_id: folio(), estado: 'generado', seccion: 'folio' }).select('id')) as { id: string }[];
    expect(lotes.length).toBeGreaterThan(0);
    for (const l of lotes) await ajuste().exportar(folio(), l.id);
    await base.knex(LOTES).where({ count_id: folio(), seccion: 'folio' }).update({ exportado_at: base.knex.raw(`now() - interval '2 hours'`) });
    await seg(u['cap']).miRecorrido();
    expect(await tarea(VOLVIO)).toBeUndefined();
    await base.knex('kepler_ods.kdij').insert({
      sucursal: w.kc, c1: w.kc, c2: 9, c3: await claveDe(VOLVIO), c4: 'N', c5: 'A', c6: 30, c7: 1, c8: 'INV30', c9: 1, c10: despues, c11: 6, c12: 'PZA', c13: 1,
    });
    await seg(u['cap']).miRecorrido();
    expect((await tarea(VOLVIO))?.list).toBe('seguimiento_recontar');
  });

  it('⛔ vencida la lista ya no entra ninguno: si no, nunca cerraría', async () => {
    await base.knex(NEGATIVOS).where({ product_id: pid(MISMO_DIA) }).update({ ult_salida: despues });
    const { due_at } = (await lista()) as { due_at: Date };
    await base.knex(SEG).where({ count_id: folio() }).update({ due_at: base.knex.raw(`now() - interval '1 minute'`) });
    await seg(u['cap']).miRecorrido();
    expect(await tarea(MISMO_DIA)).toBeUndefined();
    // Control: con el plazo de antes, sí entra.
    await base.knex(SEG).where({ count_id: folio() }).update({ due_at });
    await seg(u['cap']).miRecorrido();
    expect(await tarea(MISMO_DIA)).toBeDefined();
  });

  it('⛔ si la búsqueda falla, la lista abre y el conteo se guarda igual', async () => {
    await base.knex.raw(`ALTER TABLE ${NEGATIVOS} RENAME COLUMN ult_salida TO rota`);
    const pendientes = [TARDE, VOLVIO, MISMO_DIA];
    expect((await seg(u['cap']).miRecorrido()).tasks.length).toBeGreaterThan(0);
    const excluidos = async (caso: string) => ((await base.knex(R).where({ id: (await tarea(caso))?.id }).first('excluded_user_ids')) as { excluded_user_ids: string[] | null }).excluded_user_ids ?? [];
    for (const caso of pendientes) {
      const fuera = await excluidos(caso);
      const quien = [u['cap'], u['edgar']].find((x) => !fuera.includes(x)) as string;
      await base.knex(R).where({ id: (await tarea(caso))?.id }).update({ status: 'pendiente', taken_by: null, taken_at: null });
      await seg(quien).contar(String((await tarea(caso))?.id), { quantity: 1 });
    }
    expect((await Promise.all(pendientes.map(tarea))).map((x) => x?.status)).toEqual(['hecha', 'hecha', 'hecha']);
  });
});
