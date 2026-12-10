/**
 * `[ICR.SEG.0.1]` **El cierre del 13+13 guarda la clase y lo contado de cada producto en su columna**, contra una base
 * real (ley 6: un endpoint que escribe no está probado hasta que corrió contra base real).
 *
 * El seguimiento después del inventario (anexo de Prevención) arma la lista que la sucursal busca o recuenta con la
 * clase que el cierre le dio a cada producto. Hasta el 2026-12-09 esa clase sólo vivía dentro del texto de `notes`, y lo
 * contado según el modelo no se guardaba para lo que no se ajustó. Esta prueba cierra un folio con el mismo método del
 * endpoint (`Recuento13Service.cerrarConAjuste`) y compara las columnas contra dos testigos que no salen del UPDATE:
 *  · la marca `[13+13 · <clase>]` que el mismo cierre escribe en la nota, y
 *  · lo contado que el modelo reconstruye ANTES de cerrar (`lecturasDelModelo`).
 *
 * El control con respuesta conocida: un producto que Kepler tiene y que nadie contó se agrega después de firmar. Nadie
 * lo encontró, así que su clase es `D` y lo contado es 0 (no «sin dato»).
 *
 * ⛔ Sólo base LOCAL (`TP_IT_DB`), en una base DESECHABLE que se borra al terminar.
 */
import type { Knex } from 'knex';
import { TenantKnexService } from '@megadulces/platform-core';
import { InventoryCountService } from '../inventory-count.service';
import { crearBaseDesechable, type BaseDesechable } from './base-desechable.arnes-it';
import type { Almacen } from './piso';
import { reconstruir13 } from './reconciliador';
import { Recuento13Service, lecturasDelModelo } from './recuento13.service';
import { correrEscenario, TENANT, type Escenario, type ResultadoDelPiso } from './simulador-de-piso.arnes-it';

const URL = process.env.TP_IT_DB ?? '';
const local = /@(localhost|127\.0\.0\.1):\d+\//.test(URL);
const suite = URL && local ? describe : describe.skip;
if (!URL) console.log('[ICR.SEG.0.1] NO MEDIDO: sin TP_IT_DB la clase del cierre no se ejerce.');

// El K2 de la firma y del cierre: su acta cumple y tiene diferencias contra Kepler.
const ALMACEN_K2: Almacen = {
  anaqueles: [
    { id: 'A001', niveles: [{ nivel: '1', productos: { P00001: 10, P00002: 10, P00004: 10 } }, { nivel: '2', productos: {} }] },
    { id: 'A002', niveles: [{ nivel: '1', productos: { P00003: 12 } }, { nivel: '2', productos: { P00006: 5 } }, { nivel: '3', productos: { P00005: 8 } }] },
  ],
  kepler: { P00001: 10, P00002: 10, P00003: 20, P00004: 14, P00005: 8, P00006: 5, F00001: 7 },
};
const k2 = (id: string): Escenario => ({
  id,
  semilla: 'k2-respuesta-conocida',
  almacen: ALMACEN_K2,
  contadores: 1,
  recontadores: 1,
  conducta: { fijo: { 'A001|1|P00002': 14, 'A001|1|P00004': 18, 'A002|2|P00006': null } },
});
// ⛔ `catalog.products.sku` es varchar(20).
const NADIE = 'SIM-SEG-NADIE';

function sesion(knex: Knex, userId: string) {
  const ctx = { requireTenantId: () => TENANT, get: () => ({ tenantId: TENANT, userId, username: 'sim13_seg' }) };
  const tk = new TenantKnexService(knex as never, ctx as never);
  const conteo = new InventoryCountService(tk as never, ctx as never, { emitFolioEvent: () => undefined } as never);
  return new Recuento13Service(tk as never, ctx as never, conteo);
}

const r3 = (n: number) => Math.round(n * 1000) / 1000;

interface Renglon {
  id: string;
  sku: string | null;
  notes: string | null;
  close_class: string | null;
  close_counted_qty: string | null;
}

suite('[ICR.SEG.0.1] El cierre del 13+13 guarda la clase y lo contado en su columna (base desechable)', () => {
  let base: BaseDesechable;
  let r: ResultadoDelPiso;
  let contadoDelModelo: Map<string, number>;

  beforeAll(async () => {
    base = await crearBaseDesechable(URL, 'seguimiento');
    r = await correrEscenario(base.knex, k2('K2SEG'));
    await base.knex('commercial.inventory_counts').where({ id: r.contexto.folio }).update({ captain_user_id: r.contexto.usuario['cap'] });
    await sesion(base.knex, r.contexto.usuario['cap']).firmarActa(r.contexto.folio, false);
    // El control: Kepler tiene 9 de un producto que nadie contó (se copia un renglón del folio y se le quita todo conteo).
    const [prod] = (await base.knex.raw(
      `INSERT INTO catalog.products (id, tenant_id, brand_id, nombre, sku, unit_sale, cost_base)
       SELECT gen_random_uuid(), tenant_id, brand_id, 'SIM nadie lo encontró (seguimiento)', ?::varchar, unit_sale, cost_base FROM catalog.products WHERE id = ?
       RETURNING id`, [NADIE, r.contexto.productoDe['P00001']])).rows as { id: string }[];
    await base.knex.raw(
      `INSERT INTO commercial.inventory_count_items
       SELECT (jsonb_populate_record(i, jsonb_build_object(
                 'id', gen_random_uuid(), 'product_id', ?::uuid, 'product_sku', ?::text, 'expected_qty', 9,
                 'count_1', NULL, 'counted_by_1', NULL, 'counted_at_1', NULL, 'count_2', NULL, 'counted_by_2', NULL, 'counted_at_2', NULL,
                 'count_3', NULL, 'counted_by_3', NULL, 'counted_at_3', NULL, 'final_qty', NULL, 'variance', NULL, 'reason_code', NULL,
                 'resolved_by', NULL, 'adjustment_qty', NULL, 'adjustment_action', NULL, 'notes', NULL,
                 'close_class', NULL, 'close_counted_qty', NULL,
                 'count_1_unit', NULL, 'count_1_factor', NULL, 'count_2_unit', NULL, 'count_2_factor', NULL, 'count_3_unit', NULL, 'count_3_factor', NULL))).*
         FROM commercial.inventory_count_items i WHERE i.count_id = ? LIMIT 1`,
      [prod.id, NADIE, r.contexto.folio]);
    // Lo que el modelo dice ANTES de cerrar: el testigo de lo contado.
    const lecturas = await base.knex.transaction(async (trx) => lecturasDelModelo((await reconstruir13(trx, r.contexto.folio)).r.folio));
    contadoDelModelo = new Map([...lecturas].map(([id, l]) => [id, l.contado]));
  }, 240_000);

  afterAll(async () => {
    await base?.destruir();
  }, 60_000);

  it('punto de partida: ningún renglón trae clase antes de cerrar', async () => {
    const antes = await base.knex('commercial.inventory_count_items').where({ count_id: r.contexto.folio }).whereNotNull('close_class').count<{ n: string }[]>({ n: '*' });
    expect(Number(antes[0].n)).toBe(0);
  });

  it('al cerrar, cada renglón guarda su clase (la misma de su nota) y lo contado según el modelo', async () => {
    const res = await sesion(base.knex, r.contexto.usuario['edgar']).cerrarConAjuste(r.contexto.folio, true);
    const filas = (await base.knex('commercial.inventory_count_items as i')
      .leftJoin('catalog.products as p', 'p.id', 'i.product_id')
      .where('i.count_id', r.contexto.folio)
      .select('i.id', base.knex.raw('COALESCE(p.sku, i.product_sku) AS sku'), 'i.notes', 'i.close_class', 'i.close_counted_qty')) as Renglon[];
    expect(filas.length).toBeGreaterThan(1);

    let conMarca = 0;
    for (const x of filas) {
      const etiqueta = x.sku ?? '(sin clave)';
      expect(x.close_class, etiqueta).not.toBeNull();
      const marca = /\[13\+13 · ([A-Z0-9]+)\]/.exec(x.notes ?? '')?.[1];
      if (marca) {
        conMarca++;
        expect(x.close_class, etiqueta).toBe(marca);
      }
      const contado = contadoDelModelo.get(x.id);
      if (contado == null) expect(x.close_counted_qty, etiqueta).toBeNull();
      else expect(Number(x.close_counted_qty), etiqueta).toBe(r3(contado));
    }
    expect(conMarca).toBeGreaterThan(0); // si ninguna nota trae marca, la comparación no probó nada

    // El control con respuesta conocida.
    const nadie = filas.find((x) => x.sku === NADIE)!;
    expect(nadie.close_class).toBe('D');
    expect(nadie.close_counted_qty).not.toBeNull();
    expect(Number(nadie.close_counted_qty)).toBe(0);

    // La columna cuenta lo mismo que el resumen del cierre.
    const porColumna: Record<string, number> = {};
    for (const x of filas) porColumna[x.close_class as string] = (porColumna[x.close_class as string] ?? 0) + 1;
    expect(porColumna).toEqual(res.por_clase);
  });
});
