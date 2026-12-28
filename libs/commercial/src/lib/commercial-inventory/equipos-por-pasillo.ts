/**
 * `[ICR.PB.8]` — **Equipos por pasillo.** Edgar, 2026-12-18: «equipos por pasillo para que no se vayan todos a un solo
 * pasillo». Anexo: `docs/IMPLEMENTACION/FASES/FASE_ICR_ANEXO_PRECONTEO_DE_BODEGA_2026-12-07.md` §11, M3.
 *
 * El capitán le da a un contador uno o más pasillos (`inventory_count_assignments.assigned_aisles`). La cola le entrega
 * primero los anaqueles de SUS pasillos; al acabarlos, los de pasillos sin equipo; al final, los de otros equipos.
 *
 * ⛔ Es un ORDEN, no un candado: nadie se queda parado porque su pasillo se acabó, y ningún anaquel se queda sin quien
 * lo cuente porque su equipo no llegó. Lo que sí es candado es la reserva de bodega (`reserva-por-tipo.ts`), y va antes.
 * ⭐ Sin equipos en el folio, o sin la columna (migración sin aplicar), la cola no cambia en nada.
 *
 * ⛔ No revive la Fase PA.3 (`inventory_count_aisle_assignments`, retirada el 2026-12-01 en `[ICR.T0]`): aquélla era un
 * segundo repartidor y le negaba a la gente su propio anaquel. Aquí reparte la cola, y esto sólo le dice por dónde empezar.
 *
 * La llave de un pasillo es zona + pasillo, como está escrito en el anaquel: «TA», «BD».
 */
import type { Knex } from 'knex';

export interface EquiposDelFolio {
  /** Los pasillos de ESTA persona. */
  mios: string[];
  /** Los pasillos que tienen equipo y no son de ella. */
  deOtros: string[];
}

export interface PasilloDelFolio {
  key: string;
  racks: number;
}

/** La llave del pasillo de un `warehouse_bins` (alias). Un anaquel sin zona ni pasillo no tiene: NULL. */
const LLAVE = (bin: string): string => `NULLIF(COALESCE(${bin}.zona, '') || COALESCE(${bin}.pasillo, ''), '')`;

/** ¿La base ya puede guardar equipos por pasillo? */
export async function equiposExisten(t: Knex | Knex.Transaction): Promise<boolean> {
  const { rows } = (await t.raw(
    `SELECT EXISTS (SELECT 1 FROM pg_attribute WHERE attrelid = to_regclass('commercial.inventory_count_assignments')
                      AND attname = 'assigned_aisles' AND NOT attisdropped) AS ok`,
  )) as { rows: { ok: boolean }[] };
  return !!rows[0]?.ok;
}

export async function leerEquipos(t: Knex | Knex.Transaction, countId: string, uid: string): Promise<EquiposDelFolio> {
  if (!(await equiposExisten(t))) return { mios: [], deOtros: [] };
  const { rows } = (await t.raw(
    `SELECT user_id, assigned_aisles FROM commercial.inventory_count_assignments
      WHERE count_id = ? AND assignment_role = 'counter' AND assigned_aisles IS NOT NULL`,
    [countId],
  )) as { rows: { user_id: string; assigned_aisles: string[] }[] };
  const mios = [...new Set(rows.filter((r) => r.user_id === uid).flatMap((r) => r.assigned_aisles))].sort();
  const deOtros = [...new Set(rows.flatMap((r) => r.assigned_aisles))].filter((p) => !mios.includes(p)).sort();
  return { mios, deOtros };
}

/** Criterio para el `ORDER BY` (ascendente): 0 = un pasillo mío, 1 = un pasillo sin equipo, 2 = el de otro equipo. */
export function primeroMiPasillo(rack: string, e: EquiposDelFolio): { sql: string; bindings: string[][] } {
  // ⛔ Una constante sola en ORDER BY es un número de COLUMNA: va con cast.
  if (!e.mios.length && !e.deOtros.length) return { sql: '0::int', bindings: [] };
  return {
    sql: `(CASE WHEN ${LLAVE(rack)} = ANY(?::text[]) THEN 0 WHEN ${LLAVE(rack)} = ANY(?::text[]) THEN 2 ELSE 1 END)`,
    bindings: [e.mios, e.deOtros],
  };
}

/** El pasillo de cada anaquel (`warehouse_bins.id`). Uno sin zona ni pasillo no sale. */
export async function pasillosDeAnaqueles(t: Knex | Knex.Transaction, anaqueles: readonly string[]): Promise<Map<string, string>> {
  if (!anaqueles.length) return new Map();
  const { rows } = (await t.raw(`SELECT wb.id, ${LLAVE('wb')} AS key FROM commercial.warehouse_bins wb WHERE wb.id = ANY(?::uuid[]) AND ${LLAVE('wb')} IS NOT NULL`, [[...anaqueles]])) as { rows: { id: string; key: string }[] };
  return new Map(rows.map((r) => [r.id, r.key]));
}

/** Los pasillos que el folio reparte, con cuántos anaqueles tiene cada uno. Un folio de prueba acotado, sólo los suyos. */
export async function pasillosDelFolio(
  t: Knex | Knex.Transaction,
  folio: { warehouse_id: string; es_prueba?: boolean | null; test_aisle_ids?: string[] | null },
): Promise<PasilloDelFolio[]> {
  const acotado = folio.es_prueba && Array.isArray(folio.test_aisle_ids) && folio.test_aisle_ids.length ? folio.test_aisle_ids : null;
  const { rows } = (await t.raw(
    `SELECT ${LLAVE('wb')} AS key, count(*)::int AS racks
       FROM commercial.v_warehouse_racks a
       JOIN commercial.warehouse_bins wb ON wb.id = a.id
      WHERE a.warehouse_id = ? AND ${LLAVE('wb')} IS NOT NULL
        AND (?::uuid[] IS NULL OR a.id = ANY(?::uuid[]))
      GROUP BY 1 ORDER BY 1`,
    [folio.warehouse_id, acotado, acotado],
  )) as { rows: PasilloDelFolio[] };
  return rows;
}
