/**
 * ⭐ `[ICR.13+13.O15.4]` **El complemento «todo a lo contado», contra una base real** (Edgar, 2026-12-18, INV-2026-00027:
 * «salida a cero y entrada con lo contado»).
 *
 * Regla 13 del proyecto: un endpoint que ESCRIBE no está probado hasta que una prueba lo ejerció contra una base real. El
 * folio sale del simulador de piso (K2, servicios reales), se cierra «tal cual» con un producto que nadie encontró y se
 * vendió después del corte (DV: el cierre lo deja como Kepler) y se generan sus lotes del cierre. Después, el complemento
 * con el servicio REAL (`AjusteKeplerService.complemento`, el mismo de `POST …/ajuste-kepler/complemento`): el DV sale a
 * cero en un lote aparte, fechado al corte, y los lotes del cierre no se tocan.
 *
 * Controles negativos: simular no escribe; generar dos veces no duplica; regenerar los lotes del cierre no borra el
 * complemento; un folio sin cerrar no admite complemento (409).
 *
 * ⛔ Sólo base LOCAL (`TP_IT_DB`), en una base DESECHABLE que se borra al terminar.
 */
import type { Knex } from 'knex';
import { TenantKnexService } from '@megadulces/platform-core';
import { InventoryCountService } from '../inventory-count.service';
import { AjusteKeplerService } from './ajuste-kepler.service';
import { crearBaseDesechable, type BaseDesechable } from '../trece-mas-trece/base-desechable.arnes-it';
import type { Almacen } from '../trece-mas-trece/piso';
import { Recuento13Service } from '../trece-mas-trece/recuento13.service';
import { correrEscenario, TENANT, type Escenario, type ResultadoDelPiso } from '../trece-mas-trece/simulador-de-piso.arnes-it';
import { baseRealDisponible } from '@megadulces/contracts/testing/suite-contra-base-real';

const URL = process.env.TP_IT_DB ?? '';
const suite = baseRealDisponible('el complemento del 13+13 no se ejerce', '[ICR.13+13.O15.4]').medir ? describe : describe.skip;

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

suite('[ICR.13+13.O15.4] El complemento «todo a lo contado» (servicio real, base desechable)', () => {
  let base: BaseDesechable;
  let t: ResultadoDelPiso;
  const edgar = () => sesion(base.knex, t.contexto.usuario['edgar']);
  const lotes = (seccion: string) =>
    base.knex('commercial.inventory_adjustment_batches').where({ count_id: t.contexto.folio, seccion }).orderBy('documento')
      .select('id', 'documento', 'estado', 'huella', base.knex.raw(`to_char(fecha_documento, 'YYYY-MM-DD') AS fecha`)) as Promise<
      { id: string; documento: string; estado: string; huella: string; fecha: string }[]>;
  const lineas = (seccion: string) =>
    base.knex('commercial.inventory_adjustment_batch_lines as l')
      .join('commercial.inventory_adjustment_batches as b', 'b.id', 'l.batch_id')
      .where({ 'b.count_id': t.contexto.folio, 'b.seccion': seccion })
      .select('b.documento', 'l.sku', 'l.cantidad', 'l.caso') as Promise<{ documento: string; sku: string; cantidad: string; caso: string }[]>;

  beforeAll(async () => {
    base = await crearBaseDesechable(URL, 'complemento');
    t = await correrEscenario(base.knex, k2('K2-COMP'));
    await base.knex('commercial.inventory_counts').where({ id: t.contexto.folio }).update({ captain_user_id: t.contexto.usuario['cap'] });
    await sesion(base.knex, t.contexto.usuario['cap']).recuento.firmarActa(t.contexto.folio, false);
    // Un producto que Kepler tiene (9) y nadie contó, vendido después del corte: el cierre «tal cual» lo deja como Kepler (DV).
    const [prod] = (await base.knex.raw(
      `INSERT INTO catalog.products (id, tenant_id, brand_id, nombre, sku, unit_sale, cost_base)
       SELECT gen_random_uuid(), tenant_id, brand_id, 'SIM vendido, nadie lo encontró', ?::varchar, unit_sale, cost_base FROM catalog.products WHERE id = ?
       RETURNING id`, [VENDIDO, t.contexto.productoDe[A]])).rows as { id: string }[];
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
    const { kc } = (await base.knex.raw(
      `SELECT w.kepler_code AS kc FROM commercial.inventory_counts c JOIN commercial.warehouses w ON w.id = c.warehouse_id WHERE c.id = ?`,
      [t.contexto.folio])).rows[0] as { kc: string };
    await base.knex('kepler_ods.kdij').insert({
      sucursal: kc, c1: kc, c2: 0, c3: VENDIDO, c4: 'U', c5: 'D', c6: 10, c7: 1, c8: 'SIMC1', c9: 1,
      c10: base.knex.raw(`(now() + interval '1 day')::date`), c11: 1, c12: 'PZA', c13: 1,
    });
  }, 300_000);

  afterAll(async () => {
    await base?.destruir();
  }, 60_000);

  it('⛔ un folio sin cerrar no admite el complemento (409) y no escribe', async () => {
    expect(await codigo(edgar().ajuste.complemento(t.contexto.folio, { simular: true }))).toBe('COMPLEMENTO_NO_APLICA');
    expect(await lotes('complemento')).toEqual([]);
  });

  it('punto de partida: cerrado «tal cual», el vendido quedó como Kepler (DV) y fuera de los lotes del cierre', async () => {
    const res = await edgar().recuento.cerrarConAjuste(t.contexto.folio, true, { modo: 'tal_cual' });
    expect(res.por_clase['DV']).toBe(1);
    await edgar().ajuste.generar(t.contexto.folio);
    expect((await lineas('folio')).map((x) => x.sku)).not.toContain(VENDIDO);
  }, 120_000);

  it('simular dice qué saldría y no escribe nada', async () => {
    const sim = await edgar().ajuste.complemento(t.contexto.folio, { simular: true });
    expect(sim.simulado).toBe(true);
    expect(sim.bloqueos).toEqual([]);
    expect(sim.por_clase['DV']).toBe(1);
    const sal = sim.lotes.find((l) => l.documento === 'N-D-30')!;
    expect(sal.estado).toBe('sin_generar');
    expect(sal.detalle!.find((x) => x.sku === VENDIDO)).toMatchObject({ cantidad: 9, caso: 'no_contado_pasa_a_cero' });
    expect(await lotes('complemento')).toEqual([]);
  }, 120_000);

  it('genera: el DV sale a cero en un lote aparte, fechado al corte; los lotes del cierre no se tocan', async () => {
    const antes = await lotes('folio');
    const res = await edgar().ajuste.complemento(t.contexto.folio);
    expect(res.simulado).toBe(false);
    expect(res.creados).toBeGreaterThanOrEqual(1);
    const comp = await lineas('complemento');
    expect(comp.filter((x) => x.sku === VENDIDO).map((x) => [x.documento, Number(x.cantidad), x.caso])).toEqual([['N-D-30', 9, 'no_contado_pasa_a_cero']]);
    const fechaCorte = (await base.knex.raw(
      `SELECT to_char((cut_at AT TIME ZONE 'America/Mexico_City')::date, 'YYYY-MM-DD') AS f FROM commercial.inventory_counts WHERE id = ?`,
      [t.contexto.folio])).rows[0].f as string;
    expect((await lotes('complemento')).every((l) => l.fecha === fechaCorte && l.estado === 'generado')).toBe(true);
    expect(await lotes('folio')).toEqual(antes);
    expect(res.resumen.complemento?.length).toBe(res.lotes.length);
    expect(res.resumen.falta.some((x) => x.startsWith('Complemento N-D-30: generado'))).toBe(true);
  }, 120_000);

  it('⛔ generar dos veces no duplica', async () => {
    const antes = await lotes('complemento');
    const res = await edgar().ajuste.complemento(t.contexto.folio);
    expect([res.creados, res.actualizados]).toEqual([0, 0]);
    expect(await lotes('complemento')).toEqual(antes);
  }, 120_000);

  it('⛔ regenerar los lotes del cierre no borra el complemento', async () => {
    const antes = await lotes('complemento');
    await edgar().ajuste.generar(t.contexto.folio);
    expect(await lotes('complemento')).toEqual(antes);
  }, 120_000);

  it('se exporta con la fecha del corte y el acuse queda pendiente', async () => {
    const [sal] = (await lotes('complemento')).filter((l) => l.documento === 'N-D-30');
    const ex = await edgar().ajuste.exportar(t.contexto.folio, sal.id);
    expect(ex.archivo.nombre).toContain('_N-D-30_complemento');
    expect(ex.archivo.contenido).toContain(VENDIDO);
    expect(ex.lote.estado).toBe('exportado');
    expect(ex.lote.fecha_documento).toBe(sal.fecha);
    const res = await edgar().ajuste.resumen(t.contexto.folio);
    expect(res.falta.some((x) => x.startsWith('Complemento N-D-30: exportado, falta el acuse'))).toBe(true);
    // Ya salió: generar otra vez no lo toca.
    const otra = await edgar().ajuste.complemento(t.contexto.folio);
    expect(otra.creados).toBe(0);
    expect((await lotes('complemento')).find((l) => l.documento === 'N-D-30')!.estado).toBe('exportado');
  }, 120_000);
});
