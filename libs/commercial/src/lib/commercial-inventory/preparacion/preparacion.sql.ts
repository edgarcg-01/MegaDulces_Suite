/**
 * `[ICR.8E.24]` `[ICR.8E.25]` Lo que se lee para la revisión del día anterior. Sólo lectura, con `trx` dentro del tenant.
 *
 * Cada lectura va en su propio savepoint (`medir`): si una falla, su punto sale «no medido» y las demás siguen.
 * ⛔ `v_kepler_unapplied_receipts` y `v_kepler_transfers_in_transit` van en consultas separadas: juntas en una sola, el
 * planeador anida ciclos sobre `kdm2` y pasa de 450 ms a más de 60 s (`negative-stock.service.ts`).
 */
import type { Knex } from 'knex';
import type { ProductoSinLugar } from '@megadulces/contracts';
import { ROTULO_DEL_RACK } from '../folio-de-prueba.sql';
import { leerInventarioReal, sucursalDelAlmacen } from '../inventario-real';
import type { LoLeido } from './preparacion';

export interface AlmacenARevisar { id: string; code: string | null; kepler_code: string | null; name: string }

const VIVOS = ['open', 'counting', 'review', 'ready_to_reconcile'];

export async function medir<T>(trx: Knex.Transaction, fn: (t: Knex.Transaction) => Promise<T>, alFallar: (e: unknown) => void): Promise<T | null> {
  try {
    return await trx.transaction(fn);
  } catch (e) {
    alFallar(e);
    return null;
  }
}

const una = async <T>(t: Knex.Transaction, sql: string, b: Record<string, string>): Promise<T> => ((await t.raw(sql, b)) as { rows: T[] }).rows[0];

const EXISTENCIA_SIN_LUGAR = `
  FROM analytics.v_erp_stock_on_hand e
 WHERE e.tenant_id = public.current_tenant_id() AND e.warehouse_id = :w AND e.qty_stock_units > 0`;
/** El conteo toma los niveles activos con anaquel: un lugar apagado no cuenta como lugar. */
const TIENE_LUGAR = `EXISTS (
     SELECT 1 FROM commercial.bin_assignments a
       JOIN commercial.warehouse_bins b ON b.id = a.bin_id AND b.active AND b.rack IS NOT NULL
      WHERE a.warehouse_id = :w AND a.product_id = e.product_id AND a.deleted_at IS NULL)`;

export async function leerPreparacion(trx: Knex.Transaction, w: AlmacenARevisar, alFallar: (que: string, e: unknown) => void): Promise<LoLeido> {
  const b = { w: w.id };
  const lee = <T>(que: string, fn: (t: Knex.Transaction) => Promise<T>) => medir(trx, fn, (e) => alFallar(que, e));

  const mapa = await lee('mapa', async (t) => {
    const r = await una<Record<string, unknown>>(t, `
      WITH racks AS (
        SELECT ${ROTULO_DEL_RACK} AS codigo, bool_or(b.active) AS vivo, count(*) FILTER (WHERE b.active) AS niveles,
               bool_and(b.inventory_class IS NOT DISTINCT FROM 'bodega') FILTER (WHERE b.active) AS bodega
          FROM commercial.warehouse_bins b
         WHERE b.warehouse_id = :w AND b.rack IS NOT NULL
         GROUP BY b.zona, b.pasillo, b.rack)
      SELECT count(*) FILTER (WHERE vivo)::int AS anaqueles, coalesce(sum(niveles), 0)::int AS niveles,
             count(*) FILTER (WHERE vivo AND bodega)::int AS de_bodega,
             coalesce(array_agg(codigo ORDER BY codigo) FILTER (WHERE NOT vivo), '{}') AS apagados,
             (SELECT count(*) FROM commercial.warehouse_bins x WHERE x.warehouse_id = :w AND x.active AND x.rack IS NULL)::int AS niveles_sin_anaquel,
             (SELECT count(DISTINCT a.product_id) FROM commercial.bin_assignments a WHERE a.warehouse_id = :w AND a.deleted_at IS NULL)::int AS con_producto
        FROM racks`, b);
    return r as unknown as NonNullable<LoLeido['mapa']>;
  });

  const sin_lugar = await lee('sin_lugar', (t) => una<NonNullable<LoLeido['sin_lugar']>>(t, `
    SELECT count(*)::int AS con_existencia, count(*) FILTER (WHERE NOT ${TIENE_LUGAR})::int AS sin_lugar ${EXISTENCIA_SIN_LUGAR}`, b));

  const entradas = await lee('entradas', (t) => una<NonNullable<LoLeido['entradas']>>(t, `
    WITH v AS MATERIALIZED (
      SELECT sku, piezas, desde, folios FROM analytics.v_kepler_unapplied_receipts WHERE tenant_id = public.current_tenant_id() AND warehouse_id = :w)
    SELECT count(DISTINCT sku)::int AS productos, coalesce(sum(piezas), 0)::float8 AS piezas, min(desde)::text AS desde,
           (SELECT count(DISTINCT btrim(x)) FROM v, unnest(string_to_array(v.folios, ',')) x WHERE btrim(x) <> '')::int AS vales FROM v`, b));

  const traspasos = await lee('traspasos', (t) => una<NonNullable<LoLeido['traspasos']>>(t, `
    WITH v AS MATERIALIZED (
      SELECT sku, desde, folios FROM analytics.v_kepler_transfers_in_transit WHERE tenant_id = public.current_tenant_id() AND warehouse_id = :w)
    SELECT count(DISTINCT sku)::int AS productos, min(desde)::text AS desde,
           (SELECT count(DISTINCT btrim(x)) FROM v, unnest(string_to_array(v.folios, ',')) x WHERE btrim(x) <> '')::int AS embarques FROM v`, b));

  const suc = sucursalDelAlmacen(w);
  const kepler: LoLeido['kepler'] = !suc
    ? { aplica: false, status: null, minutos: null }
    : await lee('kepler', async (t) => {
      const r = await una<{ status: string | null; seg: number | null } | undefined>(t, `
        SELECT status, edad_seg::float8 AS seg FROM analytics.v_feed_freshness WHERE origen = 'cron' AND feed = :feed`, { feed: `kepler_server_${suc}` });
      return { aplica: true, status: r?.status ?? null, minutos: r?.seg === null || r?.seg === undefined ? null : Math.floor(Number(r.seg) / 60) };
    });

  const folios = await lee('folios', async (t) => {
    const filas = (await t('commercial.inventory_counts').where({ warehouse_id: w.id, type: 'full' }).whereIn('status', VIVOS)
      .select('folio', 'es_prueba').orderBy('folio')) as Array<{ folio: string; es_prueba: boolean | null }>;
    return { real: filas.find((x) => x.es_prueba !== true)?.folio ?? null, prueba: filas.find((x) => x.es_prueba === true)?.folio ?? null };
  });

  const real = await lee('real', async (t) => (await leerInventarioReal(t, w)).estado);
  return { mapa, sin_lugar, entradas, traspasos, kepler, folios, real };
}

/** `[ICR.8E.25]` Los productos con existencia y sin lugar, primero los que más valor guardan. El valor ordena y no sale. */
export async function leerSinLugar(trx: Knex.Transaction, warehouseId: string): Promise<ProductoSinLugar[]> {
  const { rows } = (await trx.raw(`
    WITH falta AS MATERIALIZED (SELECT e.product_id, e.sku, e.qty_stock_units ${EXISTENCIA_SIN_LUGAR} AND NOT ${TIENE_LUGAR})
    SELECT f.product_id::text AS product_id, coalesce(p.sku, f.sku) AS sku, coalesce(p.nombre, 'Producto sin nombre') AS nombre, m.nombre AS marca
      FROM falta f
      LEFT JOIN catalog.products p ON p.id = f.product_id
      LEFT JOIN catalog.brands m ON m.id = p.brand_id
      LEFT JOIN analytics.v_kepler_unit_cost c ON c.tenant_id = public.current_tenant_id() AND c.warehouse_id = :w AND c.product_id = f.product_id
     ORDER BY f.qty_stock_units * c.costo_unitario DESC NULLS LAST, f.sku`, { w: warehouseId })) as { rows: ProductoSinLugar[] };
  return rows;
}
