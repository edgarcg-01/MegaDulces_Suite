import type { Knex } from 'knex';
import { ESTADOS_VIGENTES_DE_NOMINA } from '@megadulces/contracts';
import { nombrePropio } from '@megadulces/contracts/personas/nombre-propio';

import type { AsignacionTarjeta } from './compras-tarjeta.tarjetas';

/**
 * `[CB.118]` La lectura de lo que Finanzas confirmó de cada tarjeta (`finance.bank_card_assignments`). En su propio archivo
 * porque la usan las dos: la lista de tarjetas y la propuesta de cada compra.
 */

type Db = Knex | Knex.Transaction;
export const TABLA_TARJETAS = 'finance.bank_card_assignments';
export const NOMINA = 'contpaqi_ods.v_nomina_empleado';
const t = (v: unknown): string => String(v ?? '').trim();

export async function existe(db: Db, objeto: string): Promise<boolean> {
  return !!(await db.raw('SELECT to_regclass(?) AS x', [objeto])).rows[0]?.x;
}

/** `empleado_vigente`: `false` = quien la trae ya es baja en la nómina; `null` = no aplica o no se pudo leer. */
export type Asignacion = AsignacionTarjeta & { anulada: boolean; empleado_vigente: boolean | null };

/** Las asignaciones con el nombre de la nómina. Sin la tabla (la migración no ha llegado) no hay ninguna, y nada se rompe. */
export async function leerAsignaciones(db: Db, tenantId: string, solo?: { cuenta: string; tarjeta: string }): Promise<Asignacion[]> {
  if (!(await existe(db, TABLA_TARJETAS))) return [];
  const conNomina = await existe(db, NOMINA);
  const filas = (await db.raw(`
    SELECT a.id::text AS id, a.account_label AS cuenta, a.card_last4 AS tarjeta, a.usage_label AS uso, a.kepler_branch AS sucursal,
           a.holder_employee_code AS empleado, a.holder_name AS escrito, ${conNomina ? 'e.full_name' : 'NULL::text'} AS de_nomina, ${conNomina ? 'e.status' : 'NULL::text'} AS estado_nomina,
           to_char(a.valid_from, 'YYYY-MM-DD') AS desde, to_char(a.valid_to, 'YYYY-MM-DD') AS hasta, a.ended_reason AS cierre,
           a.confirmed_by_name AS confirmada_por, a.created_at AS confirmada_en, (a.deleted_at IS NOT NULL) AS anulada
      FROM ${TABLA_TARJETAS} a ${conNomina ? `LEFT JOIN ${NOMINA} e ON e.employee_code = a.holder_employee_code` : ''}
     WHERE a.tenant_id = ? ${solo ? 'AND a.account_label = ? AND a.card_last4 = ?' : ''}
     ORDER BY a.valid_from DESC, a.created_at DESC`, [tenantId, ...(solo ? [solo.cuenta, solo.tarjeta] : [])])).rows as
    (Omit<Asignacion, 'nombre' | 'empleado_vigente' | 'confirmada_en'> & { escrito: string | null; de_nomina: string | null; estado_nomina: string | null; confirmada_en: Date | string })[];
  return filas.map(({ escrito, de_nomina, estado_nomina, ...f }) => ({
    ...f,
    nombre: f.empleado ? (de_nomina ? nombrePropio(de_nomina) : `Clave ${f.empleado}, sin nombre en la nómina`) : escrito,
    empleado_vigente: f.empleado && conNomina ? ESTADOS_VIGENTES_DE_NOMINA.includes(t(estado_nomina)) : null,
    confirmada_en: new Date(f.confirmada_en).toISOString(),
  }));
}
