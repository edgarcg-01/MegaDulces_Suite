/**
 * ⭐⭐ `[ICR.13+13.O15]` **El cierre del 13+13 con su ajuste, contra una base real** (Edgar, 2026-12-08: «sólo lo
 * confirmado»; 2026-12-09: «generemos el ajuste»).
 *
 * Regla 13 del proyecto: un endpoint que ESCRIBE no está probado hasta que una prueba lo ejerció contra una base real.
 * El folio sale del simulador de piso (K2, servicios reales), lo firma el capitán y se cierra con
 * `Recuento13Service.cerrarConAjuste`, el mismo método de `POST /inventory-counts/:id/trece/cerrar`. Después se generan
 * los lotes para Kepler con el servicio REAL del ajuste (`AjusteKeplerService.generar`): es la frontera entre las dos
 * piezas, y es donde el cuadre a cero borraría lo que nadie encontró.
 *
 * El control negativo (regla 12): un producto que Kepler tiene y nadie contó se agrega al folio DESPUÉS de firmar. El
 * cuadre a cero lo llevaría a 0 (salida de 9); aquí tiene que quedar como Kepler y no salir en ningún lote.
 *
 * ⛔ Sólo base LOCAL (`TP_IT_DB`), en una base DESECHABLE que se borra al terminar.
 * ⚠️ No se ejercen los guards: la clave llega como el booleano que el controlador saca de `request.user.permissions`.
 *
 * `[O15.3]` Y el modo «tal cual» (Edgar, 2026-12-09), en un segundo folio: lo no encontrado a cero, salvo lo vendido.
 */
import type { Knex } from 'knex';
import { TenantKnexService } from '@megadulces/platform-core';
import { InventoryCountService } from '../inventory-count.service';
import { AjusteKeplerService } from '../ajuste-kepler/ajuste-kepler.service';
import { crearBaseDesechable, type BaseDesechable } from './base-desechable.arnes-it';
import type { Almacen } from './piso';
import { reconstruir13 } from './reconciliador';
import { CODIGOS_CIERRE_13, Recuento13Service, lecturasDelModelo } from './recuento13.service';
import { correrEscenario, TENANT, type Escenario, type ResultadoDelPiso } from './simulador-de-piso.arnes-it';

const URL = process.env.TP_IT_DB ?? '';
const local = /@(localhost|127\.0\.0\.1):\d+\//.test(URL);
const suite = URL && local ? describe : describe.skip;
if (!URL) console.log('[ICR.13+13.O15] NO MEDIDO: sin TP_IT_DB el cierre con ajuste no se ejerce.');

// El mismo K2 de la firma (`firma-del-acta.it.spec.ts`): su acta cumple y tiene diferencias contra Kepler.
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

/** La sesión de una persona del folio, igual que la arma el simulador. */
function sesion(knex: Knex, userId: string) {
  const ctx = { requireTenantId: () => TENANT, get: () => ({ tenantId: TENANT, userId, username: 'sim13_cierre' }) };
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

const r3 = (n: number) => Math.round(n * 1000) / 1000;
// ⛔ `catalog.products.sku` es varchar(20): la clave de 21 caracteres tumbó la suite entera en el CI (964ac7bea).
const NADIE = 'SIM-NADIE';

interface Renglon {
  id: string;
  sku: string | null;
  expected_qty: string | null;
  final_qty: string | null;
  adjustment_qty: string | null;
  adjustment_action: string | null;
  notes: string | null;
}

suite('[ICR.13+13.O15] El cierre del 13+13 con su ajuste (servicio real, base desechable)', () => {
  let base: BaseDesechable;
  let r: ResultadoDelPiso;
  let finalDelModelo: Map<string, number>;
  const renglones = () =>
    base.knex('commercial.inventory_count_items as i')
      .leftJoin('catalog.products as p', 'p.id', 'i.product_id')
      .where('i.count_id', r.contexto.folio)
      .select('i.id', base.knex.raw('COALESCE(p.sku, i.product_sku) AS sku'), 'i.expected_qty', 'i.final_qty', 'i.adjustment_qty', 'i.adjustment_action', 'i.notes') as Promise<Renglon[]>;
  const folio = () => base.knex('commercial.inventory_counts').where({ id: r.contexto.folio }).first('status', 'reconciled_by');

  beforeAll(async () => {
    base = await crearBaseDesechable(URL, 'cierre');
    r = await correrEscenario(base.knex, k2('K2C'));
    await base.knex('commercial.inventory_counts').where({ id: r.contexto.folio }).update({ captain_user_id: r.contexto.usuario['cap'] });
    await sesion(base.knex, r.contexto.usuario['cap']).recuento.firmarActa(r.contexto.folio, false);
    // El control negativo: Kepler tiene 9 de un producto que nadie contó. Se copia un renglón del folio (todas sus
    // columnas) y se le quita todo conteo: es lo que en un folio real queda en «buscar».
    const sinConteo = async (nombre: string, sku: string | null) => {
      const [prod] = (await base.knex.raw(
        `INSERT INTO catalog.products (id, tenant_id, brand_id, nombre, sku, unit_sale, cost_base)
         SELECT gen_random_uuid(), tenant_id, brand_id, ?, ?::varchar, unit_sale, cost_base FROM catalog.products WHERE id = ?
         RETURNING id`, [nombre, sku, r.contexto.productoDe[A]])).rows as { id: string }[];
      await base.knex.raw(
        `INSERT INTO commercial.inventory_count_items
         SELECT (jsonb_populate_record(i, jsonb_build_object(
                   'id', gen_random_uuid(), 'product_id', ?::uuid, 'product_sku', ?::text, 'expected_qty', 9,
                   'count_1', NULL, 'counted_by_1', NULL, 'counted_at_1', NULL, 'count_2', NULL, 'counted_by_2', NULL, 'counted_at_2', NULL,
                   'count_3', NULL, 'counted_by_3', NULL, 'counted_at_3', NULL, 'final_qty', NULL, 'variance', NULL, 'reason_code', NULL,
                   'resolved_by', NULL, 'adjustment_qty', NULL, 'adjustment_action', NULL, 'notes', NULL,
                   'count_1_unit', NULL, 'count_1_factor', NULL, 'count_2_unit', NULL, 'count_2_factor', NULL, 'count_3_unit', NULL, 'count_3_factor', NULL))).*
           FROM commercial.inventory_count_items i WHERE i.count_id = ? LIMIT 1`,
        [prod.id, sku, r.contexto.folio]);
    };
    await sinConteo('SIM nadie lo encontró', NADIE);
    // `[O15.1]` El jamoncillo de INV-2026-00027: un producto sin clave de Kepler. Antes bloqueaba con 409 TODOS los lotes.
    await sinConteo('SIM sin clave de Kepler', null);
    // Lo que el modelo dice ANTES de cerrar (el número que el cierre tiene que escribir en lo confirmado).
    finalDelModelo = await base.knex.transaction(async (trx) => {
      const rec = await reconstruir13(trx, r.contexto.folio);
      return new Map([...lecturasDelModelo(rec.r.folio)].map(([id, l]) => [id, l.final]));
    });
  }, 240_000);

  afterAll(async () => {
    await base?.destruir();
  }, 60_000);

  it('punto de partida: el acta está firmada y el folio espera su cierre', async () => {
    expect((await folio()).status).toBe('ready_to_reconcile');
    const s = await sesion(base.knex, r.contexto.usuario['edgar']).recuento.estado(r.contexto.folio, true, true);
    expect(s.cierre).toEqual({ cerrado: false, puede_cerrar: true, motivo: null });
  });

  it('sin la clave no se cierra (403) y nada cambia', async () => {
    const s = sesion(base.knex, r.contexto.usuario['sup1']).recuento;
    expect((await s.estado(r.contexto.folio, false, false)).cierre).toMatchObject({ puede_cerrar: false, motivo: 'El folio lo cierra Dirección o quien concilia inventarios.' });
    expect(await codigo(s.cerrarConAjuste(r.contexto.folio, false))).toBe(CODIGOS_CIERRE_13.sinClave);
    expect((await folio()).status).toBe('ready_to_reconcile');
    expect((await renglones()).filter((x) => x.adjustment_action != null)).toEqual([]);
  });

  it('un folio sin el acta firmada no se cierra (409)', async () => {
    const otro = await correrEscenario(base.knex, k2('K2C-sin'));
    const s = sesion(base.knex, otro.contexto.usuario['edgar']).recuento;
    expect((await s.estado(otro.contexto.folio, true, true)).cierre).toMatchObject({ puede_cerrar: false, motivo: 'Primero se firma el acta.' });
    expect(await codigo(s.cerrarConAjuste(otro.contexto.folio, true))).toBe(CODIGOS_CIERRE_13.sinActa);
  }, 180_000);

  it('cierra: lo confirmado fija el número del modelo; lo que nadie encontró se queda como Kepler', async () => {
    const res = await sesion(base.knex, r.contexto.usuario['edgar']).recuento.cerrarConAjuste(r.contexto.folio, true);
    const f = await folio();
    expect(f.status).toBe('reconciled');
    expect(f.reconciled_by).toBe(r.contexto.usuario['edgar']);

    const filas = await renglones();
    for (const x of filas) {
      const kepler = x.expected_qty == null ? 0 : Number(x.expected_qty);
      if (x.adjustment_action === 'ajusta') {
        expect(x.final_qty, x.sku ?? '(sin clave)').not.toBeNull();
        expect(Number(x.final_qty), x.sku ?? '(sin clave)').toBe(r3(finalDelModelo.get(x.id)!));
        expect(Number(x.adjustment_qty), x.sku ?? '(sin clave)').toBe(r3(Number(x.final_qty) - kepler));
      } else {
        expect(x.adjustment_action, x.sku ?? '(sin clave)').toBe('no_ajusta_recuento');
        expect(x.final_qty, x.sku ?? '(sin clave)').toBeNull();
        expect(Number(x.adjustment_qty), x.sku ?? '(sin clave)').toBe(0);
      }
    }
    const nadie = filas.find((x) => x.sku === NADIE)!;
    expect(nadie).toMatchObject({ final_qty: null, adjustment_action: 'no_ajusta_recuento' });
    expect(Number(nadie.adjustment_qty)).toBe(0);
    expect(nadie.notes).toContain('[13+13 · D]');
    const sinClave = filas.filter((x) => !x.sku);
    expect(sinClave).toHaveLength(1);
    expect(sinClave[0]).toMatchObject({ final_qty: null, adjustment_action: 'no_ajusta_recuento' });
    expect(sinClave[0].notes).toContain('[13+13 · K]');
    expect(res.por_clase['K']).toBe(1);

    const mueven = filas.filter((x) => x.adjustment_action === 'ajusta' && Number(x.adjustment_qty) !== 0);
    expect(mueven.length).toBeGreaterThan(0); // K2 tiene diferencias confirmadas: si no, la prueba no prueba nada
    expect(res.ajustan).toBe(mueven.length);
    expect(Object.values(res.por_clase).reduce((t, n) => t + n, 0)).toBe(filas.length);
    expect(res.por_clase['D']).toBeGreaterThanOrEqual(1);
    expect((await sesion(base.knex, r.contexto.usuario['edgar']).recuento.estado(r.contexto.folio, true, true)).cierre).toEqual({ cerrado: true, puede_cerrar: false, motivo: null });
  });

  it('una segunda vez se rechaza (409)', async () => {
    expect(await codigo(sesion(base.knex, r.contexto.usuario['edgar']).recuento.cerrarConAjuste(r.contexto.folio, true))).toBe(CODIGOS_CIERRE_13.yaCerrado);
  });

  it('⛔ los lotes para Kepler llevan SÓLO lo confirmado: lo que nadie encontró no sale a cero', async () => {
    await sesion(base.knex, r.contexto.usuario['edgar']).ajuste.generar(r.contexto.folio);
    const lineas = (await base.knex('commercial.inventory_adjustment_batch_lines as l')
      .join('commercial.inventory_adjustment_batches as b', 'b.id', 'l.batch_id')
      .where('b.count_id', r.contexto.folio)
      .whereIn('b.documento', ['N-A-30', 'N-D-30'])
      .select('b.documento', 'l.sku', 'l.cantidad', 'l.caso')) as { documento: string; sku: string; cantidad: string; caso: string }[];
    const filas = await renglones();
    const esperado = filas
      .filter((x) => x.adjustment_action === 'ajusta' && Number(x.adjustment_qty) !== 0)
      .map((x) => [Number(x.adjustment_qty) > 0 ? 'N-A-30' : 'N-D-30', x.sku, Math.abs(Number(x.adjustment_qty))])
      .sort((a, b) => String(a[1]).localeCompare(String(b[1])));
    const salio = lineas.map((x) => [x.documento, x.sku, Number(x.cantidad)]).sort((a, b) => String(a[1]).localeCompare(String(b[1])));
    expect(salio).toEqual(esperado);
    expect(lineas.map((x) => x.sku)).not.toContain(NADIE);
    expect(lineas.filter((x) => x.caso === 'no_contado_pasa_a_cero')).toEqual([]);
  });

  it('⛔ [O15.1] el escritor directo no escribe un 13+13: su acta llevaría lo no confirmado', async () => {
    const res = await sesion(base.knex, r.contexto.usuario['edgar']).ajuste.resumen(r.contexto.folio);
    expect(res.escritor.puede_escribir).toBe(false);
    expect(res.escritor.motivos.some((m) => m.includes('13+13'))).toBe(true);
    // `[O15.1]` El renglón sin clave no bloqueó la generación (la prueba de arriba generó) y queda declarado.
    expect(res.bloqueos).toEqual([]);
    expect(res.declarado.some((d) => d.includes('sin clave de Kepler'))).toBe(true);
  });
  /**
   * `[ICR.13+13.O15.3]` El modo «tal cual» (Edgar, 2026-12-09): lo no encontrado va a cero, salvo lo que se vendió
   * después del corte. Otro folio K2 con dos productos que nadie contó: uno sin venta (a cero) y uno con un ticket de
   * mostrador posterior al corte en el kárdex de Kepler (se queda). Controles negativos: sin ningún ticket posterior
   * no se cierra en este modo (no se adivina) y simular no escribe nada.
   */
  describe('[ICR.13+13.O15.3] «tal cual»', () => {
    let t: ResultadoDelPiso;
    const CERO = 'SIM-CERO';
    const VENDIDO = 'SIM-VENDIDO';
    const filasDe = () =>
      base.knex('commercial.inventory_count_items as i')
        .leftJoin('catalog.products as p', 'p.id', 'i.product_id')
        .where('i.count_id', t.contexto.folio)
        .select('i.id', base.knex.raw('COALESCE(p.sku, i.product_sku) AS sku'), 'i.expected_qty', 'i.final_qty', 'i.adjustment_qty', 'i.adjustment_action', 'i.notes') as Promise<Renglon[]>;
    const edgar = () => sesion(base.knex, t.contexto.usuario['edgar']).recuento;

    beforeAll(async () => {
      t = await correrEscenario(base.knex, k2('K2C-tal'));
      await base.knex('commercial.inventory_counts').where({ id: t.contexto.folio }).update({ captain_user_id: t.contexto.usuario['cap'] });
      await sesion(base.knex, t.contexto.usuario['cap']).recuento.firmarActa(t.contexto.folio, false);
      for (const [nombre, sku] of [['SIM a cero', CERO], ['SIM vendido después del corte', VENDIDO]]) {
        const [prod] = (await base.knex.raw(
          `INSERT INTO catalog.products (id, tenant_id, brand_id, nombre, sku, unit_sale, cost_base)
           SELECT gen_random_uuid(), tenant_id, brand_id, ?, ?::varchar, unit_sale, cost_base FROM catalog.products WHERE id = ?
           RETURNING id`, [nombre, sku, t.contexto.productoDe[A]])).rows as { id: string }[];
        await base.knex.raw(
          `INSERT INTO commercial.inventory_count_items
           SELECT (jsonb_populate_record(i, jsonb_build_object(
                     'id', gen_random_uuid(), 'product_id', ?::uuid, 'product_sku', ?::text, 'expected_qty', 9,
                     'count_1', NULL, 'counted_by_1', NULL, 'counted_at_1', NULL, 'count_2', NULL, 'counted_by_2', NULL, 'counted_at_2', NULL,
                     'count_3', NULL, 'counted_by_3', NULL, 'counted_at_3', NULL, 'final_qty', NULL, 'variance', NULL, 'reason_code', NULL,
                     'resolved_by', NULL, 'adjustment_qty', NULL, 'adjustment_action', NULL, 'notes', NULL,
                     'count_1_unit', NULL, 'count_1_factor', NULL, 'count_2_unit', NULL, 'count_2_factor', NULL, 'count_3_unit', NULL, 'count_3_factor', NULL))).*
             FROM commercial.inventory_count_items i WHERE i.count_id = ? LIMIT 1`,
          [prod.id, sku, t.contexto.folio]);
      }
      await base.knex('commercial.inventory_counts').where({ id: t.contexto.folio }).update({ cut_at: base.knex.raw(`now() - interval '1 hour'`) });
    }, 240_000);

    it('un modo que no existe se rechaza (400) y nada cambia', async () => {
      expect(await codigo(edgar().cerrarConAjuste(t.contexto.folio, true, { modo: 'todo_a_cero' }))).toBe(CODIGOS_CIERRE_13.modo);
      expect((await base.knex('commercial.inventory_counts').where({ id: t.contexto.folio }).first('status')).status).toBe('ready_to_reconcile');
    });

    it('⛔ sin ningún ticket de la sucursal después del corte, «tal cual» no cierra (409): no adivina qué se vendió', async () => {
      expect(await codigo(edgar().cerrarConAjuste(t.contexto.folio, true, { modo: 'tal_cual' }))).toBe(CODIGOS_CIERRE_13.ventaNoMedida);
      expect((await filasDe()).filter((x) => x.adjustment_action != null)).toEqual([]);
    });

    it('simular dice lo que haría y no escribe nada', async () => {
      // El ticket de mostrador del producto vendido, mañana (después del corte), en la sucursal del almacén del folio.
      const { kc } = (await base.knex.raw(
        `SELECT w.kepler_code AS kc FROM commercial.inventory_counts c JOIN commercial.warehouses w ON w.id = c.warehouse_id WHERE c.id = ?`,
        [t.contexto.folio])).rows[0] as { kc: string };
      await base.knex('kepler_ods.kdij').insert({
        sucursal: kc, c1: kc, c2: 0, c3: VENDIDO, c4: 'U', c5: 'D', c6: 10, c7: 1, c8: 'SIMV1', c9: 1,
        c10: base.knex.raw(`(now() + interval '1 day')::date`), c11: 1, c12: 'PZA', c13: 1,
      });
      const sim = await edgar().cerrarConAjuste(t.contexto.folio, true, { modo: 'tal_cual', simular: true });
      expect(sim).toMatchObject({ simulado: true, modo: 'tal_cual', status: 'ready_to_reconcile', venta_tras_corte: { medida: true } });
      expect(sim.por_clase['DV']).toBe(1);
      expect(sim.mueven_por_clase['D']?.productos).toBeGreaterThanOrEqual(1);
      expect((await base.knex('commercial.inventory_counts').where({ id: t.contexto.folio }).first('status')).status).toBe('ready_to_reconcile');
      expect((await filasDe()).filter((x) => x.adjustment_action != null)).toEqual([]);
    });

    it('cierra: lo no encontrado sin venta va a cero; lo vendido después del corte se queda como Kepler', async () => {
      const res = await edgar().cerrarConAjuste(t.contexto.folio, true, { modo: 'tal_cual' });
      expect(res).toMatchObject({ simulado: false, modo: 'tal_cual', status: 'reconciled' });
      const filas = await filasDe();
      const cero = filas.find((x) => x.sku === CERO)!;
      expect(cero).toMatchObject({ adjustment_action: 'ajusta' });
      expect(Number(cero.final_qty)).toBe(0);
      expect(Number(cero.adjustment_qty)).toBe(-9);
      expect(cero.notes).toContain('[13+13 · D] Ajusta');
      const vendido = filas.find((x) => x.sku === VENDIDO)!;
      expect(vendido).toMatchObject({ final_qty: null, adjustment_action: 'no_ajusta_recuento' });
      expect(Number(vendido.adjustment_qty)).toBe(0);
      expect(vendido.notes).toContain('[13+13 · DV]');
      expect(res.por_clase['DV']).toBe(1);
      expect(Object.values(res.por_clase).reduce((n, x) => n + x, 0)).toBe(filas.length);
    });

    it('⛔ los lotes para Kepler llevan lo que va a cero y NO lo vendido', async () => {
      await sesion(base.knex, t.contexto.usuario['edgar']).ajuste.generar(t.contexto.folio);
      const lineas = (await base.knex('commercial.inventory_adjustment_batch_lines as l')
        .join('commercial.inventory_adjustment_batches as b', 'b.id', 'l.batch_id')
        .where('b.count_id', t.contexto.folio)
        .whereIn('b.documento', ['N-A-30', 'N-D-30'])
        .select('b.documento', 'l.sku', 'l.cantidad')) as { documento: string; sku: string; cantidad: string }[];
      expect(lineas.filter((x) => x.sku === CERO).map((x) => [x.documento, Number(x.cantidad)])).toEqual([['N-D-30', 9]]);
      expect(lineas.map((x) => x.sku)).not.toContain(VENDIDO);
    });
  });
});
