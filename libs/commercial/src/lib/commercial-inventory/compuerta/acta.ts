/**
 * `[ICR.UI.1]` ¿El folio tiene acta de cobertura firmada EN ESTA VUELTA?
 *
 * `null` = no se puede saber (la tabla no existe: falta la migración `20261202000427`) — quien
 * llama lo trata como «no firmada», nunca como firmada. Vive aparte, sin dependencias, para que
 * `inventory-count.service.ts` lo use sin importar la compuerta (que importa del servicio).
 */
import type { Knex } from 'knex';

export async function actaDeCoberturaFirmada(trx: Knex, countId: string, vuelta: number): Promise<boolean | null> {
  const { rows } = (await trx.raw(`SELECT to_regclass('commercial.inventory_count_coverage_acts') IS NOT NULL AS ok`)) as {
    rows: { ok: boolean }[];
  };
  if (!rows[0]?.ok) return null;
  const fila = await trx('commercial.inventory_count_coverage_acts').where({ count_id: countId, pass: vuelta }).first('id');
  return !!fila;
}
