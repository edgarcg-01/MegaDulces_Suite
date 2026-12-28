import type { Knex } from 'knex';

/**
 * `[PAM.1.7]` R1.3 — El candado por proveedor y año, en un solo lugar.
 *
 * Todo camino que toca un plan o la liga de un acuerdo a su renglón lo toma primero, así no chocan aunque el plan
 * todavía no exista. El orden de bloqueo es candado → plan → renglón → acuerdo (ficha R1.3 de
 * `FASE_PAM_PLAN_ANUAL_MERCADOTECNIA.md`, «Por dónde pasa cada camino que escribe»). Lo usan el servicio del plan
 * (`supplier-plans.service.ts`) y la liga en Acuerdos (`promo-agreements.service.ts`): si cada uno armara su llave,
 * bastaría una mayúscula para que dos caminos que deben esperarse corrieran a la vez.
 *
 * Es de transacción (`pg_advisory_xact_lock`): se suelta solo al terminar, también si algo falla.
 */
export function llaveDelCandadoDelPlan(tenantId: string, proveedor: string, anio: number): string {
  return `mkt_supplier_plan:${tenantId.trim().toLowerCase()}:${proveedor.trim().toLowerCase()}:${anio}`;
}

/**
 * Toma los candados de varios proveedor-año, sin repetir y siempre en el mismo orden: así dos caminos que necesitan
 * los mismos dos (una edición que cambia de proveedor, de ida y de vuelta) se esperan en vez de trabarse.
 */
export async function tomarCandadosDelPlan(
  trx: Knex | Knex.Transaction,
  tenantId: string,
  pares: ReadonlyArray<{ proveedor: string; anio: number }>,
): Promise<void> {
  const llaves = [...new Set(pares.map((p) => llaveDelCandadoDelPlan(tenantId, p.proveedor, p.anio)))].sort();
  for (const llave of llaves) await trx.raw('SELECT pg_advisory_xact_lock(hashtextextended(?, 0))', [llave]);
}
