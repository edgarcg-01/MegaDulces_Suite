/**
 * `[ICR.8E.44]` **Salida de todo, entrada de todo lo contado y rectificación de Prevención** contra base real, con el cierre real.
 *
 * El testigo no es el cálculo: es una cuenta de Kepler llevada aparte. Empieza con lo que Kepler tenía al corte, aplica los
 * documentos GUARDADOS como los aplicaría quien los captura, y al final tiene que dar lo que se contó, producto por producto.
 *
 * ⛔ Sólo con `TP_IT_DB` local (la base desechable lo exige). Sin ella se salta y lo dice.
 */
import { createRequire } from 'node:module';
import { resolve as resolvePath } from 'node:path';
import type { Knex } from 'knex';
import { TenantKnexService } from '@megadulces/platform-core';
import { InventoryCountService } from '../inventory-count.service';
import { AjusteKeplerService } from './ajuste-kepler.service';
import { hayFormaDelAjuste } from './salida-y-entrada';
import { hayApartados } from '../trece-mas-trece/por-revisar';
import { crearBaseDesechable, type BaseDesechable } from '../trece-mas-trece/base-desechable.arnes-it';
import type { Almacen } from '../trece-mas-trece/piso';
import { Recuento13Service } from '../trece-mas-trece/recuento13.service';
import { correrEscenario, TENANT, type Escenario, type ResultadoDelPiso } from '../trece-mas-trece/simulador-de-piso.arnes-it';
import { baseRealDisponible } from '@megadulces/contracts/testing/suite-contra-base-real';


const URL = process.env.TP_IT_DB ?? '';
const suite = baseRealDisponible('el ajuste de cuatro documentos no se ejerce', '[ICR.8E.44]').medir ? describe : describe.skip;

// El mismo K2 del cierre (`cierre-con-ajuste.it.spec.ts`): su acta cumple y tiene diferencias contra Kepler.
const A = 'P00001';
const B = 'P00002';
const C = 'P00003';
const D = 'P00004';
const E = 'P00005';
const G = 'P00006';
const F = 'F00001';
const ALMACEN_K2: Almacen = {
  anaqueles: [
    { id: 'A001', niveles: [{ nivel: '1', productos: { [A]: 10, [B]: 10, [D]: 10 } }, { nivel: '2', productos: {} }] },
    { id: 'A002', niveles: [{ nivel: '1', productos: { [C]: 12 } }, { nivel: '2', productos: { [G]: 5 } }, { nivel: '3', productos: { [E]: 8 } }] },
  ],
  kepler: { [A]: 10, [B]: 10, [C]: 20, [D]: 14, [E]: 8, [G]: 5, [F]: 7 },
};
const k2 = (id: string): Escenario => ({
  id,
  semilla: 'k2-respuesta-conocida',
  almacen: ALMACEN_K2,
  contadores: 1,
  recontadores: 1,
  conducta: { fijo: { [`A001|1|${B}`]: 14, [`A001|1|${D}`]: 18, [`A002|2|${G}`]: null } },
});

function sesion(knex: Knex, userId: string) {
  const ctx = { requireTenantId: () => TENANT, get: () => ({ tenantId: TENANT, userId, username: 'sim13_complemento' }) };
  const tk = new TenantKnexService(knex as never, ctx as never);
  const conteo = new InventoryCountService(tk as never, ctx as never, { emitFolioEvent: () => undefined } as never);
  return { recuento: new Recuento13Service(tk as never, ctx as never, conteo), ajuste: new AjusteKeplerService(tk as never, ctx as never) };
}

async function codigo(p: Promise<unknown>): Promise<string> {
  try {
    await p;
    return 'NO RECHAZÓ';
  } catch (e) {
    const r = (e as { getResponse?: () => unknown }).getResponse?.() as { code?: string } | undefined;
    return r?.code ?? `SIN CÓDIGO: ${(e as Error).message}`;
  }
}

const VENDIDO = 'SIM-VEND-C';
const DE_PREVENCION = [A, C, E];
const LOTES = 'commercial.inventory_adjustment_batches';
type Linea = { seccion: string; documento: string; sku: string; cantidad: number; caso: string };

suite('[ICR.8E.44] El ajuste inicial sale completo y entra con lo contado (servicio real, base desechable)', () => {
  let base: BaseDesechable;
  let t: ResultadoDelPiso;
  let kc = '';
  let vendidoId = '';
  /** Clave de Kepler del producto del caso (la prueba habla de A, B, C; los documentos, de su SKU). */
  const clave = new Map<string, string>();
  const enCaso = (xs: { sku: string; cantidad: number }[]) => Object.fromEntries(xs.map((x) => [clave.get(x.sku) ?? x.sku, x.cantidad]));
  /** Lo que tendría Kepler si alguien capturara los documentos: arranca en la foto. */
  const kepler = new Map<string, number>();
  const edgar = () => sesion(base.knex, t.contexto.usuario['edgar']);
  const lineas = async (seccion?: string): Promise<Linea[]> =>
    ((await base.knex('commercial.inventory_adjustment_batch_lines as l').join(LOTES + ' as b', 'b.id', 'l.batch_id')
      .where({ 'b.count_id': t.contexto.folio, ...(seccion ? { 'b.seccion': seccion } : {}) })
      .select('b.seccion', 'b.documento', 'l.sku', 'l.cantidad', 'l.caso')) as (Omit<Linea, 'cantidad'> & { cantidad: string })[]).map((x) => ({ ...x, cantidad: Number(x.cantidad) }));
  const renglones = async () => ((await base.knex('commercial.inventory_count_items as i').leftJoin('catalog.products as p', 'p.id', 'i.product_id')
    .where({ 'i.count_id': t.contexto.folio })
    .select('i.id', base.knex.raw('btrim(COALESCE(p.sku, i.product_sku)) AS sku'), 'i.expected_qty', 'i.final_qty', 'i.adjustment_qty', 'i.close_class')) as
    { id: string; sku: string; expected_qty: string; final_qty: string | null; adjustment_qty: string; close_class: string }[])
    .map((x) => ({ ...x, foto: Number(x.expected_qty), queda: Number(x.expected_qty) + Number(x.adjustment_qty) }));
  const capturar = async (ls: Linea[]) => { for (const l of ls) kepler.set(l.sku, (kepler.get(l.sku) ?? 0) + (l.documento === 'N-A-30' ? 1 : -1) * l.cantidad); };

  beforeAll(async () => {
    base = await crearBaseDesechable(URL, 'tresdoc');
    const mig = (f: string) => base.knex.transaction((trx) =>
      (createRequire(__filename)(resolvePath(__dirname, '../../../../../../database/migrations-newdb', f)) as { up: (k: Knex) => Promise<void> }).up(trx));
    if (!(await hayApartados(base.knex))) await mig('20261228010000_icr_8e23_apartar_un_producto_dudoso.js');
    if (!(await hayFormaDelAjuste(base.knex))) await mig('20261228030000_icr_8e34_salida_de_todo_y_entradas.js');
    await mig('20261229131039_icr_8e44_salida_de_lo_viejo.js');
    t = await correrEscenario(base.knex, k2('K2-TRES'));
    await base.knex('commercial.inventory_counts').where({ id: t.contexto.folio }).update({ captain_user_id: t.contexto.usuario['cap'] });
    await sesion(base.knex, t.contexto.usuario['cap']).recuento.firmarActa(t.contexto.folio, false);
    // Un producto que Kepler tiene (9) y nadie contó, vendido después del corte: el cierre «tal cual» lo deja como Kepler (DV).
    const [prod] = (await base.knex.raw(
      `INSERT INTO catalog.products (id, tenant_id, brand_id, nombre, sku, unit_sale, cost_base)
       SELECT gen_random_uuid(), tenant_id, brand_id, 'SIM vendido, nadie lo encontró', ?::varchar, unit_sale, cost_base FROM catalog.products WHERE id = ?
       RETURNING id`, [VENDIDO, t.contexto.productoDe[A]])).rows as { id: string }[];
    vendidoId = prod.id;
    await base.knex.raw(
      `INSERT INTO commercial.inventory_count_items
       SELECT (jsonb_populate_record(i, jsonb_build_object(
                 'id', gen_random_uuid(), 'product_id', ?::uuid, 'product_sku', ?::text, 'expected_qty', 9,
                 'count_1', NULL, 'counted_by_1', NULL, 'counted_at_1', NULL, 'count_2', NULL, 'counted_by_2', NULL, 'counted_at_2', NULL,
                 'count_3', NULL, 'counted_by_3', NULL, 'counted_at_3', NULL, 'final_qty', NULL, 'variance', NULL, 'reason_code', NULL,
                 'resolved_by', NULL, 'adjustment_qty', NULL, 'adjustment_action', NULL, 'notes', NULL,
                 'count_1_unit', NULL, 'count_1_factor', NULL, 'count_2_unit', NULL, 'count_2_factor', NULL, 'count_3_unit', NULL, 'count_3_factor', NULL))).*
         FROM commercial.inventory_count_items i WHERE i.count_id = ? LIMIT 1`,
      [prod.id, VENDIDO, t.contexto.folio]);
    await base.knex('commercial.inventory_counts').where({ id: t.contexto.folio }).update({ cut_at: base.knex.raw(`now() - interval '1 hour'`) });
    kc = ((await base.knex.raw(
      `SELECT w.kepler_code AS kc FROM commercial.inventory_counts c JOIN commercial.warehouses w ON w.id = c.warehouse_id WHERE c.id = ?`,
      [t.contexto.folio])).rows[0] as { kc: string }).kc;
    await base.knex('kepler_ods.kdij').insert({
      sucursal: kc, c1: kc, c2: 0, c3: VENDIDO, c4: 'U', c5: 'D', c6: 10, c7: 1, c8: 'SIMC1', c9: 1,
      c10: base.knex.raw(`(now() + interval '1 day')::date`), c11: 1, c12: 'PZA', c13: 1,
    });
    await base.knex('kepler_ods.kdii').insert({ sucursal: kc, c1: VENDIDO, c11: 'PZA' });
    for (const [caso, id] of Object.entries(t.contexto.productoDe))
      clave.set(((await base.knex('catalog.products').where({ id }).first(base.knex.raw('btrim(sku) AS sku'))) as { sku: string }).sku, caso);
    // Tres productos que el supervisor apartó: esos los decide Prevención (clase P).
    for (const s of DE_PREVENCION)
      await base.knex('commercial.inventory_count_items').where({ count_id: t.contexto.folio, product_id: t.contexto.productoDe[s] })
        .update({ set_aside_at: base.knex.fn.now(), set_aside_by: t.contexto.usuario['edgar'], set_aside_reason: 'IT: no me convence' });
  }, 300_000);

  afterAll(async () => {
    await base?.destruir();
  }, 60_000);

  it('el ajuste inicial deja escrita la forma en el folio; simularlo, no', async () => {
    const forma = async () => ((await base.knex('commercial.inventory_counts').where({ id: t.contexto.folio }).first('adjustment_form')) as { adjustment_form: string | null }).adjustment_form;
    await edgar().recuento.cerrarConAjuste(t.contexto.folio, true, { modo: 'inicial', simular: true });
    expect(await forma()).toBeNull();
    const res = await edgar().recuento.cerrarConAjuste(t.contexto.folio, true, { modo: 'inicial' });
    expect(await forma()).toBe('salida_y_entrada');
    expect(res.por_clase['P']).toBe(3);
  }, 120_000);

  it('salen los ocho productos que Kepler tenía y entra todo lo contado, también lo que revisa Prevención', async () => {
    const g = await edgar().ajuste.generar(t.contexto.folio);
    expect(g.creados).toBe(2);
    const ls = await lineas();
    // La foto del caso, escrita a mano arriba (`ALMACEN_K2.kepler`) más el vendido (9).
    expect(enCaso(ls.filter((l) => l.documento === 'N-D-30'))).toEqual({ [A]: 10, [B]: 10, [C]: 20, [D]: 14, [E]: 8, [G]: 5, [F]: 7, [VENDIDO]: 9 });
    // Lo que hay de verdad en el piso simulado; F no existe y el vendido se queda como Kepler.
    expect(enCaso(ls.filter((l) => l.documento === 'N-A-30'))).toEqual({ [A]: 10, [B]: 10, [C]: 12, [D]: 10, [E]: 8, [G]: 5, [VENDIDO]: 9 });
  }, 60_000);

  it('testigo: capturados los dos documentos, Kepler dice lo que cerró el inventario y, en lo de Prevención, lo contado', async () => {
    for (const x of await renglones()) kepler.set(x.sku, x.foto);
    await capturar(await lineas());
    const CONTADO_AL_CIERRE: Record<string, number> = { [A]: 10, [C]: 12, [E]: 8 };
    for (const x of await renglones()) expect([x.sku, kepler.get(x.sku)]).toEqual([x.sku, x.close_class === 'P' ? CONTADO_AL_CIERRE[clave.get(x.sku) as string] : x.queda]);
  });

  it('el resumen dice lo que espera a Prevención, no lo suma al resultado y no da por terminado el inventario', async () => {
    const r = await edgar().ajuste.resumen(t.contexto.folio);
    expect(r.forma).toBe('salida_y_entrada');
    expect(r.lotes.map((l) => l.documento)).toEqual(['N-D-30', 'N-A-30']);
    expect(r.espera_a_prevencion?.productos).toBe(3);
    expect(r.terminado).toBe(false);
    expect(r.neto_sin_iva).toBeCloseTo(r.neto_del_cierre_sin_iva as number, 2);
    // De lo suyo sólo C tiene diferencia (Kepler 20, contado 12): lo que falta para el neto es exactamente eso, y es pérdida.
    expect(r.espera_a_prevencion?.sin_iva).toBeLessThan(0);
    expect(r.bruto.entradas_sin_iva - r.bruto.salidas_sin_iva).toBeCloseTo(r.neto_sin_iva + (r.espera_a_prevencion?.sin_iva as number), 2);
    expect(r.complemento_disponible).toBe(false);
    expect(await codigo(edgar().ajuste.complemento(t.contexto.folio, { simular: true }))).toBe('COMPLEMENTO_NO_APLICA');
    const [p] = (await renglones()).filter((x) => x.close_class === 'P');
    expect(await codigo(base.knex.transaction((trx) => edgar().ajuste.sumarAlSeguimiento(trx, t.contexto.folio,
      { recount_id: p.id, product_id: null, sku: p.sku, nombre: null, unidad: 'PZA', kepler_al_recontar: 1, recuento: 2, rectificacion: 1 }, t.contexto.usuario['edgar'])))).toBe('ENTRA_CON_EL_AJUSTE');
  }, 60_000);

  describe('Prevención', () => {
    /** Minutos después del corte, en la hora de la base. */
    const alMinuto = (m: number) => base.knex.raw(`(SELECT cut_at FROM commercial.inventory_counts WHERE id = '${t.contexto.folio}') + interval '${m} minutes'`);
    const idDe = (caso: string) => (caso === VENDIDO ? vendidoId : t.contexto.productoDe[caso]);
    const recontar = async (caso: string, quantity: number, book: number, minuto: number) => {
      const tarea = () => base.knex('commercial.inventory_count_recounts').where({ count_id: t.contexto.folio, product_id: idDe(caso), list: 'seguimiento_recontar' });
      await tarea().update({ status: 'tomada', taken_by: t.contexto.usuario['edgar'], taken_at: alMinuto(minuto) });
      await tarea().update({ status: 'hecha', quantity, book_qty: book, book_read_at: alMinuto(minuto), recounted_at: alMinuto(minuto), recounted_by: t.contexto.usuario['edgar'] });
    };
    const skuDe = (caso: string) => [...clave].find(([, c]) => c === caso)?.[0] as string;
    /** Un documento del kárdex como los deja Kepler: cabecera con su hora al minuto y sus renglones. */
    const documento = async (genero: string, naturaleza: string, grupo: number, folio: string, minuto: number, ls: { sku: string; cantidad: number }[]) => {
      const { dia, hora } = (await base.knex.raw(`SELECT x.t::date::text AS dia, to_char(x.t, 'HH24:MI') AS hora
          FROM (SELECT (${alMinuto(minuto).toString()}) AT TIME ZONE 'America/Mexico_City' AS t) x`)).rows[0] as { dia: string; hora: string };
      await base.knex('kepler_ods.kdm1').insert({ sucursal: kc, c1: kc, c2: genero, c3: naturaleza, c4: grupo, c5: 1, c6: folio, c9: dia, c68: dia, c69: hora });
      for (const [i, l] of ls.entries())
        await base.knex('kepler_ods.kdij').insert({ sucursal: kc, c1: kc, c2: i + 1, c3: l.sku, c4: genero, c5: naturaleza, c6: grupo, c7: 1, c8: folio, c9: 1, c10: dia, c11: l.cantidad, c12: 'PZA', c13: 1 });
    };
    const lista = (o: Record<string, unknown>) => base.knex('commercial.inventory_count_followups').where({ count_id: t.contexto.folio }).update(o);

    beforeAll(async () => {
      const { warehouse_id } = (await base.knex('commercial.inventory_counts').where({ id: t.contexto.folio }).first('warehouse_id')) as { warehouse_id: string };
      await base.knex('commercial.inventory_count_followups').insert({
        tenant_id: TENANT, count_id: t.contexto.folio, warehouse_id, status: 'abierta', min_variance_value: 0, abc_classes: ['A'], days: 2,
        due_at: base.knex.raw(`now() + interval '2 days'`), rule_answers: JSON.stringify({}), products_search: 0, products_recount: 4,
      });
      // Los tres de Prevención y uno que el cierre ya había dejado como Kepler (el vendido que nadie encontró), y aun así está en la lista.
      expect((await renglones()).find((y) => y.sku === VENDIDO)?.close_class).toBe('DV');
      for (const x of (await renglones()).filter((y) => y.close_class === 'P' || y.sku === VENDIDO))
        await base.knex('commercial.inventory_count_recounts').insert({
          tenant_id: TENANT, count_id: t.contexto.folio, item_id: x.id, product_id: idDe(clave.get(x.sku) ?? x.sku), list: 'seguimiento_recontar', status: 'pendiente',
        });
      // La salida, capturada: ocho productos con la hora del CORTE, que es como quedó la de INV-2026-00027. La entrada, al minuto 10.
      await documento('N', 'D', 30, '0000274', 0, (await lineas('folio')).filter((x) => x.documento === 'N-D-30'));
      await documento('N', 'A', 30, '0000275', 10, (await lineas('folio')).filter((x) => x.documento === 'N-A-30'));
      // Del corte a los conteos se vendió una pieza de E (minuto 20) y otra después de contarlo (minuto 55).
      await documento('U', 'D', 10, 'T1', 20, [{ sku: skuDe(E), cantidad: 1 }]);
      await documento('U', 'D', 10, 'T2', 55, [{ sku: skuDe(E), cantidad: 1 }]);
    });

    it('con tres contados y otro pendiente, todavía no hay rectificación', async () => {
      await recontar(A, 10, 10, 4); // confirmado
      await recontar(C, 15, 20, 5); // Kepler todavía decía 20: la salida no había llegado
      await recontar(VENDIDO, 6, 9, 6); // el cierre lo dejó en 9
      const g = await edgar().ajuste.generar(t.contexto.folio);
      expect([g.creados, g.actualizados, g.sin_cambio]).toEqual([0, 0, 2]);
      expect(g.resumen.falta.join(' ')).toContain('Prevención lleva 3 de 4 productos revisados');
      expect(g.resumen.falta.join(' ')).toContain('con ella se cierra el inventario');
      expect(await lineas('prevencion')).toEqual([]);
    }, 60_000);

    it('al terminar sale lo viejo y entra lo rectificado, sólo de lo que cambió, y el testigo da lo que contaron', async () => {
      await recontar(E, 5, 7, 50); // Kepler ya tenía la salida y la entrada, y se había vendido una
      await lista({ status: 'terminada', close_reason: 'se_conto_todo', closed_at: base.knex.fn.now() });
      const g = await edgar().ajuste.generar(t.contexto.folio);
      expect([g.creados, g.sin_cambio, g.requieren_contraajuste]).toEqual([2, 2, []]);
      const ls = await lineas('prevencion');
      const de = (caso: string) => enCaso(ls.filter((l) => l.caso === caso));
      expect(de('salida_de_lo_viejo')).toEqual({ [C]: 12, [E]: 7, [VENDIDO]: 9 }); // A se confirmó: no se mueve
      expect(de('entrada_de_prevencion')).toEqual({ [C]: 15, [E]: 5, [VENDIDO]: 6 });
      expect(ls.every((l) => (l.caso === 'salida_de_lo_viejo') === (l.documento === 'N-D-30'))).toBe(true);
      kepler.set(skuDe(E), (kepler.get(skuDe(E)) as number) - 2);
      await capturar(ls);
      // A y C: lo que contaron. E: contaron 5 y después se vendió una.
      expect([...[A, C, E].map(skuDe), VENDIDO].map((x) => kepler.get(x))).toEqual([10, 15, 4, 6]);
      expect(g.resumen.bloqueos).toEqual([]);
      expect(g.resumen.declarado.join(' ')).not.toContain('Revisa su existencia');
      expect(g.resumen.espera_a_prevencion).toBeUndefined();
      expect(g.resumen.lotes.map((l) => `${l.seccion} ${l.documento}`)).toEqual(['folio N-D-30', 'folio N-A-30', 'prevencion N-D-30', 'prevencion N-A-30']);
    }, 60_000);

    it('generar otra vez no cambia nada', async () => {
      const g = await edgar().ajuste.generar(t.contexto.folio);
      expect([g.creados, g.actualizados, g.sin_cambio]).toEqual([0, 0, 4]);
    }, 60_000);

    it('con los cuatro documentos acusados, el inventario queda terminado', async () => {
      const [tercero] = (await base.knex('identity.users').insert({ tenant_id: TENANT, username: 'it_8e34_tercero', nombre: 'IT quien captura en Kepler', password_hash: 'x', role_name: 'admin' }).returning('id')) as { id: string }[];
      const otra = sesion(base.knex, tercero.id).ajuste;
      for (const [i, l] of (await otra.resumen(t.contexto.folio)).lotes.entries()) {
        const x = await otra.exportar(t.contexto.folio, l.id as string);
        expect(x.archivo.contenido).toContain(l.documento);
        await otra.acusar(t.contexto.folio, l.id as string, { kepler_folio: i === 0 ? '274' : `90${i}` });
      }
      const r = await otra.resumen(t.contexto.folio);
      expect([r.falta, r.terminado]).toEqual([[], true]);
    }, 60_000);
  });
});
