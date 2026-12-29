/**
 * `[ICR.8E.45]` **Qué dejó el primer conteo en los lugares que el recuento no visitó.** Sólo lectura; cómo se usa lo decide
 * `loRectificado` (`salida-y-entrada.ts`).
 *
 * El recorrido del recuento manda a los lugares del mapa. Hay sucursales cuyo mapa no tiene la bodega, y productos que el primer
 * conteo encontró en un anaquel que el mapa no les conoce: el producto se da por contado sin que nadie vuelva ahí. Cuando el
 * recorrido visita todos los lugares, esto da cero.
 *
 * Cada lugar vale su último conteo: el de la lista de diferencias si dejó cantidad; si no, lo capturado y no deshecho. Testigo,
 * medido en INV-2026-00034: sumado por producto da lo contado al cierre en sus 2,429 productos, sin una excepción.
 *
 * No se suma nada cuando no se puede afirmar que el lugar faltó: un recuento que no dice en qué lugares se hizo (sin paradas, o
 * con una parada sin lugar) es de todo el producto, y una captura del primer conteo sin lugar pudo salir de uno de los visitados.
 */
import type { Knex } from 'knex';

export interface LoDelPrimerConteo {
  /** En los lugares que el recuento no visitó. */
  sin_visitar: number;
  /** En todos sus lugares: si no suma lo del cierre, `sin_visitar` no es de fiar. */
  en_todos: number;
}

export async function leerLugaresSinVisitar(
  trx: Knex.Transaction, countId: string, recountIds: readonly string[],
): Promise<Map<string, LoDelPrimerConteo>> {
  if (!recountIds.length) return new Map();
  const { rows } = (await trx.raw(
    `WITH tarea AS (
       SELECT r.id, r.item_id FROM commercial.inventory_count_recounts r WHERE r.count_id = :folio AND r.id = ANY(:ids::uuid[])
     ), capturado AS (
       SELECT s.item_id, s.bin_id, sum(s.quantity * COALESCE(s.unit_factor, 1)) AS q
         FROM commercial.inventory_count_scan_log s
        WHERE s.count_id = :folio AND s.item_id IN (SELECT item_id FROM tarea) AND s.capture_kind = 'add'
          AND NOT EXISTS (SELECT 1 FROM commercial.inventory_count_scan_log x
                           WHERE x.tenant_id = s.tenant_id AND x.count_id = s.count_id AND x.capture_kind = 'undo' AND x.undoes_scan_uuid = s.scan_uuid)
        GROUP BY s.item_id, s.bin_id
     ), corregido AS (
       SELECT DISTINCT ON (d.item_id, d.bin_id) d.item_id, d.bin_id, d.quantity AS q
         FROM commercial.inventory_count_recounts d
        WHERE d.count_id = :folio AND d.item_id IN (SELECT item_id FROM tarea) AND d.list = 'diferencia' AND d.status = 'hecha' AND d.quantity IS NOT NULL
        ORDER BY d.item_id, d.bin_id, d.recounted_at DESC
     ), lugar AS (
       SELECT COALESCE(c.item_id, k.item_id) AS item_id, COALESCE(c.bin_id, k.bin_id) AS bin_id, COALESCE(k.q, c.q) AS q
         FROM capturado c FULL JOIN corregido k ON k.item_id = c.item_id AND k.bin_id = c.bin_id
     ), parada AS (
       SELECT p.parent_id, p.bin_id FROM commercial.inventory_count_recounts p
        WHERE p.count_id = :folio AND p.list = 'seguimiento_parada' AND p.parent_id IN (SELECT id FROM tarea)
     )
     SELECT t.id::text AS recount_id, COALESCE(sum(l.q), 0)::float8 AS en_todos,
            COALESCE(sum(l.q) FILTER (WHERE l.bin_id IS NOT NULL AND t.id IN (SELECT parent_id FROM parada)
              AND NOT EXISTS (SELECT 1 FROM parada p WHERE p.parent_id = t.id AND (p.bin_id IS NULL OR p.bin_id = l.bin_id))), 0)::float8 AS sin_visitar
       FROM tarea t JOIN lugar l ON l.item_id = t.item_id
      GROUP BY t.id`,
    { folio: countId, ids: [...recountIds] },
  )) as { rows: ({ recount_id: string } & LoDelPrimerConteo)[] };
  const r4 = (v: number): number => Math.round(Number(v) * 1e4) / 1e4;
  return new Map(rows.map((r) => [r.recount_id, { sin_visitar: r4(r.sin_visitar), en_todos: r4(r.en_todos) }]));
}
