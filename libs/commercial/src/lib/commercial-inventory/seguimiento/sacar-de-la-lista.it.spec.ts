/**
 * `[ICR.SEG.27]` **Sacar de la lista lo que la sucursal no puede contar**, contra una base real: servicio real, rol de la app
 * (`app_runtime`) y tenant en la transacción, con el cierre real de un inventario de salida y entrada.
 *
 * El caso medido en 8 Esquinas (2026-12-29): 240 de 241 productos hechos y el último, sin ficha de Kepler, que contar rechaza.
 * La lista no terminaba y la entrada de Prevención no nacía. El testigo es la base leída por SQL y los documentos guardados.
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
import type { Almacen } from '../trece-mas-trece/piso';
import { hayApartados } from '../trece-mas-trece/por-revisar';
import { Recuento13Service } from '../trece-mas-trece/recuento13.service';
import { correrEscenario, TENANT, type ResultadoDelPiso } from '../trece-mas-trece/simulador-de-piso.arnes-it';
import { SeguimientoService } from './seguimiento.service';

const URL = process.env.TP_IT_DB ?? '';
const suite = baseRealDisponible('sacar de la lista no se ejerce', '[ICR.SEG.27]').medir ? describe : describe.skip;
const MOTIVO = 'No tiene ficha en Kepler';
const REC = 'commercial.inventory_count_recounts';

/** Kepler no tiene ni SIN1 ni SIN2, y en el piso sí hay: son los productos sin ficha. TENIA pierde su ficha, pero Kepler tenía 5. */
const [NORMAL, SIN1, SIN2, CONTADO, TENIA] = ['P00001', 'P00002', 'P00003', 'P00004', 'P00005'];
const ALMACEN: Almacen = {
  anaqueles: [
    { id: 'A001', niveles: [{ nivel: '1', productos: { [NORMAL]: 10, [SIN1]: 3 } }, { nivel: '2', productos: { [SIN2]: 12 } }] },
    { id: 'A002', niveles: [{ nivel: '1', productos: { [CONTADO]: 8 } }, { nivel: '2', productos: { [TENIA]: 5 } }] },
  ],
  kepler: { [NORMAL]: 10, [CONTADO]: 8, [TENIA]: 5 },
};

suite('[ICR.SEG.27] Sacar de la lista (servicio real, rol de la app, base desechable)', { timeout: 60_000 }, () => {
  let base: BaseDesechable;
  let x: ResultadoDelPiso;
  let folio: string;
  let kc: string;
  let edgar: string;
  const tarea: Record<string, string> = {};
  const sku: Record<string, string> = {};

  const ctx = () => ({ requireTenantId: () => TENANT, get: () => ({ tenantId: TENANT, userId: edgar, username: 'sim13_seg27' }) });
  const comoApp = <T>(fn: (trx: Knex.Transaction) => Promise<T>) =>
    base.knex.transaction(async (trx) => {
      await trx.raw(`SELECT set_config('app.tenant_id', ?, true)`, [TENANT]);
      await trx.raw('SET LOCAL ROLE app_runtime');
      return fn(trx);
    });
  const ajuste = () => new AjusteKeplerService({ run: comoApp } as never, ctx() as never);
  const seg = () => new SeguimientoService({ run: comoApp } as never, ctx() as never, ajuste());
  const sacar = (p: string, reason: string | undefined = MOTIVO) => seg().sacarDeLaLista(folio, tarea[p], { reason });
  const codigo = async (p: Promise<unknown>) => {
    try {
      await p;
      return 'NO RECHAZÓ';
    } catch (e) {
      const r = (e as { getResponse?: () => unknown }).getResponse?.() as { code?: string; statusCode?: number } | undefined;
      return r?.code ?? r?.statusCode ?? (e as Error).message;
    }
  };
  const fila = async (p: string) => (await base.knex(REC).where({ id: tarea[p] }).first('status', 'cancel_reason', 'updated_by', 'note', 'quantity')) as
    { status: string; cancel_reason: string | null; updated_by: string | null; note: string | null; quantity: string | null };
  const lista = async () => (await base.knex('commercial.inventory_count_followups').where({ count_id: folio }).first('status', 'close_reason', 'closed_by')) as
    { status: string; close_reason: string | null; closed_by: string | null };
  /** Todo lo que «sacar» podría cambiar, para probar que un rechazo no deja nada escrito. */
  const estado = async () => JSON.stringify([await base.knex(REC).where({ count_id: folio }).orderBy('id'), await lista()]);
  /** Como lo hace la app: primero se toma y luego se cuenta (la base no deja saltarse el paso). */
  const recontar = async (p: string, quantity: number) => {
    await base.knex(REC).where({ id: tarea[p] }).update({ status: 'tomada', taken_by: edgar, taken_at: base.knex.fn.now() });
    await base.knex(REC).where({ id: tarea[p] }).update({
      status: 'hecha', quantity, book_qty: quantity, book_read_at: base.knex.fn.now(), recounted_at: base.knex.fn.now(), recounted_by: edgar,
    });
  };
  const documentos = async () =>
    (await base.knex('commercial.inventory_adjustment_batch_lines as l').join('commercial.inventory_adjustment_batches as b', 'b.id', 'l.batch_id')
      .where({ 'b.count_id': folio, 'b.seccion': 'prevencion' }).select('b.documento', base.knex.raw('btrim(l.sku) AS sku'), base.knex.raw('l.cantidad::float8 AS cantidad'))) as
      { documento: string; sku: string; cantidad: number }[];

  beforeAll(async () => {
    base = await crearBaseDesechable(URL, 'seg27');
    const mig = (f: string) => base.knex.transaction((trx) =>
      (createRequire(__filename)(resolvePath(__dirname, '../../../../../../database/migrations-newdb', f)) as { up: (k: Knex) => Promise<void> }).up(trx));
    if (!(await hayApartados(base.knex))) await mig('20261228010000_icr_8e23_apartar_un_producto_dudoso.js');
    if (!(await hayFormaDelAjuste(base.knex))) await mig('20261228030000_icr_8e34_salida_de_todo_y_entradas.js');
    await mig('20261229131039_icr_8e44_salida_de_lo_viejo.js');
    // El ABC de Kepler no existe en la base del CI: la vista del seguimiento sólo lo lee, así que va vacío.
    await base.knex.raw('CREATE TABLE analytics.v_abc_class (tenant_id uuid, warehouse_id uuid, product_id uuid, abc_class text)');
    await base.knex.raw('GRANT SELECT ON analytics.v_abc_class TO app_runtime');
    await mig('20261209172648_icr_seg_2_vista_del_seguimiento.js');
    await mig('20261210092547_icr_seg_2_2_la_vista_lee_la_siembra.js');
    await mig('20261218141147_icr_seg_14_paradas_del_recorrido.js');
    x = await correrEscenario(base.knex, { id: 'SEG27', semilla: 'seg27-sin-ficha', almacen: ALMACEN, contadores: 1, recontadores: 1, conducta: {} });
    folio = x.contexto.folio;
    edgar = x.contexto.usuario['edgar'];
    const deCierre = (uid: string) => {
      const c = { requireTenantId: () => TENANT, get: () => ({ tenantId: TENANT, userId: uid, username: 'sim13_seg27' }) };
      const tk = new TenantKnexService(base.knex as never, c as never);
      return new Recuento13Service(tk as never, c as never, new InventoryCountService(tk as never, c as never, { emitFolioEvent: () => undefined } as never));
    };
    await base.knex('commercial.inventory_counts').where({ id: folio }).update({ captain_user_id: x.contexto.usuario['cap'] });
    await deCierre(edgar).firmarActa(folio, true, 'Se cierra con lo contado.');
    await base.knex('commercial.inventory_counts').where({ id: folio }).update({ cut_at: base.knex.raw(`now() - interval '1 hour'`) });
    const w = (await base.knex('commercial.inventory_counts as c').join('commercial.warehouses as w', 'w.id', 'c.warehouse_id').where('c.id', folio)
      .first('w.id', base.knex.raw('btrim(w.kepler_code) AS kc'))) as { id: string; kc: string };
    kc = w.kc;
    for (const p of [NORMAL, SIN1, SIN2, CONTADO, TENIA])
      sku[p] = ((await base.knex('catalog.products').where({ id: x.contexto.productoDe[p] }).first(base.knex.raw('btrim(sku) AS sku'))) as { sku: string }).sku;
    // Una venta posterior al corte: sin ella, el cierre no sabe qué se vendió y no cierra.
    await base.knex('kepler_ods.kdij').insert({
      sucursal: kc, c1: kc, c2: 0, c3: sku[NORMAL], c4: 'U', c5: 'D', c6: 10, c7: 1, c8: 'SEG27V1', c9: 1,
      c10: base.knex.raw(`(now() + interval '1 day')::date`), c11: 1, c12: 'PZA', c13: 1,
    });
    const dePrevencion = [SIN1, SIN2, CONTADO, TENIA];
    for (const p of dePrevencion)
      await base.knex('commercial.inventory_count_items').where({ count_id: folio, product_id: x.contexto.productoDe[p] })
        .update({ set_aside_at: base.knex.fn.now(), set_aside_by: edgar, set_aside_reason: 'IT: lo decide Prevención' });
    await deCierre(edgar).cerrarConAjuste(folio, true, { modo: 'inicial' });
    await base.knex('commercial.inventory_count_followups').insert({
      tenant_id: TENANT, count_id: folio, warehouse_id: w.id, status: 'abierta', min_variance_value: 0, abc_classes: ['A'], days: 2,
      due_at: base.knex.raw(`now() + interval '2 days'`), rule_answers: JSON.stringify({}), products_search: 0, products_recount: dePrevencion.length,
    });
    for (const p of dePrevencion) {
      const it = (await base.knex('commercial.inventory_count_items').where({ count_id: folio, product_id: x.contexto.productoDe[p] }).first('id', 'close_class')) as { id: string; close_class: string };
      expect([p, it.close_class]).toEqual([p, 'P']);
      [{ id: tarea[p] }] = (await base.knex(REC).insert({
        tenant_id: TENANT, count_id: folio, item_id: it.id, product_id: x.contexto.productoDe[p], list: 'seguimiento_recontar', status: 'pendiente',
      }).returning('id')) as { id: string }[];
    }
    await ajuste().generar(folio);
  }, 300_000);

  afterAll(async () => {
    await base?.destruir();
  }, 60_000);

  /** Quita la ficha de Kepler de un producto; devuelve cómo regresarla. */
  const sinFicha = async (p: string) => {
    const quitadas = await base.knex('kepler_ods.kdii').where({ sucursal: kc, c1: sku[p] }).delete().returning('*');
    expect(quitadas.length).toBe(1);
    return () => base.knex('kepler_ods.kdii').insert(quitadas);
  };

  it('un producto CON ficha no se saca: la sucursal lo tiene que contar, y no se escribe nada', async () => {
    const antes = await estado();
    expect(await codigo(sacar(SIN1))).toBe('TIENE_FICHA_EN_KEPLER');
    expect(await estado()).toBe(antes);
  });

  it('si no se leen fichas de la sucursal, no se da por «sin ficha»: se rechaza', async () => {
    const antes = await estado();
    await base.knex('kepler_ods.kdii').where({ sucursal: kc }).update({ sucursal: 'zz' });
    try {
      expect(await codigo(sacar(SIN1))).toBe('FICHAS_SIN_LEER');
    } finally {
      await base.knex('kepler_ods.kdii').where({ sucursal: 'zz' }).update({ sucursal: kc });
    }
    expect(await estado()).toBe(antes);
  });

  it('sin ficha pero con existencia en Kepler al corte: no se saca, porque la salida ya se la quitó', async () => {
    const regresar = await sinFicha(TENIA);
    expect(await codigo(sacar(TENIA))).toBe('KEPLER_LO_TENIA');
    await regresar();
  });

  it('si no se sabe cuánto tenía Kepler al corte, no se toma como cero: se rechaza', async () => {
    const regresar = await sinFicha(TENIA);
    // La base no deja un renglón sin su foto; se fuerza en la lectura para probar que, si algún día falta, no pasa por cero.
    const s = seg() as unknown as { recuentoDelSeguimiento: (...a: unknown[]) => Promise<{ expected_qty: string | null }>; sacarDeLaLista: SeguimientoService['sacarDeLaLista'] };
    const leer = s.recuentoDelSeguimiento.bind(s);
    s.recuentoDelSeguimiento = async (...a) => ({ ...(await leer(...a)), expected_qty: null });
    const antes = await estado();
    expect(await codigo(s.sacarDeLaLista(folio, tarea[TENIA], { reason: MOTIVO }))).toBe('FOTO_SIN_DATO');
    expect(await estado()).toBe(antes);
    await regresar();
  });

  it('la lista dice si se leyeron fichas de la sucursal, para que la pantalla no culpe a los productos', async () => {
    expect((await seg().lista(folio)).kepler_items_read).toBe(true);
    await base.knex('kepler_ods.kdii').where({ sucursal: kc }).update({ sucursal: 'zz' });
    try {
      const l = await seg().lista(folio);
      expect([l.kepler_items_read, l.rows.every((r) => r.unit_base === null)]).toEqual([false, true]);
    } finally {
      await base.knex('kepler_ods.kdii').where({ sucursal: 'zz' }).update({ sucursal: kc });
    }
  });

  it('con la lista ya terminada no se saca nada', async () => {
    const regresar = await sinFicha(SIN1);
    const l = () => base.knex('commercial.inventory_count_followups').where({ count_id: folio });
    await l().update({ status: 'terminada', close_reason: 'vencio_el_plazo', closed_at: base.knex.fn.now() });
    expect(await codigo(sacar(SIN1))).toBe('LISTA_TERMINADA');
    await l().update({ status: 'abierta', close_reason: null, closed_at: null });
    await regresar();
  });

  it('lo que ya se contó no se saca, ni entero ni a medias, aunque no tenga ficha', async () => {
    await recontar(CONTADO, 7);
    expect(await codigo(sacar(CONTADO))).toBe('YA_SE_CONTO');
    await sinFicha(SIN1);
    const [{ id }] = (await base.knex(REC).insert({
      tenant_id: TENANT, count_id: folio, product_id: x.contexto.productoDe[SIN1], list: 'seguimiento_parada', parent_id: tarea[SIN1],
      status: 'hecha', quantity: 1, qty_unit: 'PZA', recounted_by: edgar, recounted_at: base.knex.fn.now(),
    }).returning('id')) as { id: string }[];
    expect(await codigo(sacar(SIN1))).toBe('YA_SE_CONTO');
    await base.knex(REC).where({ id }).delete();
  });

  it('el motivo es obligatorio', async () => {
    const antes = await estado();
    for (const r of [undefined, '', '  a ', 'x'.repeat(201)]) expect(await codigo(seg().sacarDeLaLista(folio, tarea[SIN1], { reason: r }))).toBe(400);
    expect(await estado()).toBe(antes);
  });

  it('sin ficha y sin contar: sale con quién, cuándo y por qué; si queda algo por contar, la lista sigue abierta', async () => {
    expect(await sacar(SIN1, `  ${MOTIVO}  `)).toEqual({ task_id: tarea[SIN1], status: 'cancelada', repeated: false, list_closed: false });
    const f = await fila(SIN1);
    expect(f).toMatchObject({ status: 'cancelada', cancel_reason: MOTIVO, updated_by: edgar, quantity: null });
    expect(f.note).toMatch(new RegExp(`\\d{4}-\\d{2}-\\d{2} .+ lo sacó de la lista: ${MOTIVO}$`));
    expect(f.note).not.toMatch(/[0-9a-f]{8}-[0-9a-f]{4}-/);
    expect(await lista()).toMatchObject({ status: 'abierta', close_reason: null });
  });

  it('repetirlo no cambia nada, ni el motivo', async () => {
    const antes = await estado();
    expect(await sacar(SIN1, 'Otro motivo')).toMatchObject({ repeated: true, list_closed: false });
    expect(await estado()).toBe(antes);
  });

  it('⭐ el caso de 8 Esquinas: sin sacarlo no hay rectificación; al sacar el último, la lista termina y la rectificación nace sin él', async () => {
    await recontar(TENIA, 6);
    await ajuste().generar(folio);
    expect(await documentos()).toEqual([]);
    await sinFicha(SIN2);
    // Como el 17178 de otra sucursal: Kepler lo tenía en negativo. No hay existencia que perder, así que se puede sacar.
    await base.knex('commercial.inventory_count_items').where({ count_id: folio, product_id: x.contexto.productoDe[SIN2] }).update({ expected_qty: -2 });
    await base.knex(REC).where({ id: tarea[SIN2] }).update({ status: 'tomada', taken_by: x.contexto.usuario['cap'], taken_at: base.knex.fn.now() });
    expect(await sacar(SIN2)).toMatchObject({ repeated: false, list_closed: true });
    expect(await lista()).toEqual({ status: 'terminada', close_reason: 'se_conto_todo', closed_by: edgar });
    const g = await ajuste().generar(folio);
    expect(g.resumen.lotes.some((l) => l.seccion === 'prevencion')).toBe(true);
    // Entraron con 8 y 5, y recontaron 7 y 6. Los que salieron de la lista no están en ningún documento.
    const de = async (d: string) => Object.fromEntries((await documentos()).filter((l) => l.documento === d).map((l) => [l.sku, l.cantidad]));
    expect(await de('N-D-30')).toEqual({ [sku[CONTADO]]: 8, [sku[TENIA]]: 5 });
    expect(await de('N-A-30')).toEqual({ [sku[CONTADO]]: 7, [sku[TENIA]]: 6 });
    expect(await sacar(SIN2)).toMatchObject({ repeated: true, list_closed: true });
  });
});
