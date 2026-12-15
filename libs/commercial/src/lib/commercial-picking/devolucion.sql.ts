import type { Knex } from 'knex';
import { cabeceraVigenteSql } from './kepler-origen';
import { CANCELADO } from './devolucion.reglas';

/**
 * `[GP.16]` Lo que las colas de checar, acomodar y cargar le preguntan a la devolución, en SQL. Un solo lugar:
 * checado y embarque usan esta misma condición.
 */

let tablaVista = false;

/**
 * ¿Ya existe `commercial.order_returns`? Mientras su migración no se aplique, NINGÚN pedido tiene devolución, y
 * referenciar la tabla tumbaría la consulta entera de la cola. Se pregunta a la base (no se supone) y, una vez vista,
 * se recuerda: una tabla no desaparece con la API corriendo.
 */
export async function hayTablaDeDevoluciones(trx: Knex | Knex.Transaction): Promise<boolean> {
  if (tablaVista) return true;
  const { rows } = await trx.raw(`SELECT to_regclass('commercial.order_returns') IS NOT NULL AS hay`);
  tablaVista = !!rows[0]?.hay;
  return tablaVista;
}

/**
 * La condición «este pedido NO tiene devolución» (abierta o cerrada: cerrada también, porque ya se regresó).
 * Sin la tabla, `true`. ⚠️ `orderIdSql` es una EXPRESIÓN de la consulta externa (`oc.order_id`), nunca un valor
 * del usuario.
 */
export function sinDevolucionSql(orderIdSql: string, hayTabla: boolean): string {
  return hayTabla ? `NOT EXISTS (SELECT 1 FROM commercial.order_returns gp16r WHERE gp16r.order_id = ${orderIdSql})` : 'true';
}

/**
 * Los checados (de una lista) cuyo pedido está CANCELADO en Kepler (GP.10.0) o ya tiene devolución: sus bultos se
 * regresan, no se embarcan. Devuelve sus `order_code`.
 */
export async function checadosCancelados(trx: Knex | Knex.Transaction, checkIds: readonly string[]): Promise<string[]> {
  if (!checkIds.length) return [];
  const hay = await hayTablaDeDevoluciones(trx);
  const { rows } = await trx.raw(
    `SELECT oc.order_code
       FROM commercial.order_checks oc
       LEFT JOIN LATERAL (
         ${cabeceraVigenteSql({ sucursal: 'oc.kepler_sucursal', serie: 'oc.kepler_serie', folio: 'oc.kepler_folio' })}
       ) hh ON true
      WHERE oc.id = ANY(?::uuid[])
        AND (hh.estatus = '${CANCELADO}' OR NOT (${sinDevolucionSql('oc.order_id', hay)}))
      ORDER BY oc.order_code`,
    [[...checkIds]],
  );
  return (rows as Array<{ order_code: string }>).map((r) => r.order_code);
}
