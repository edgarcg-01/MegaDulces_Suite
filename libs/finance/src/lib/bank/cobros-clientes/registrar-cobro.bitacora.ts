import type { Knex } from 'knex';
import type { RegistroDeLaSuiteDto } from '@megadulces/contracts';

import type { BitacoraAltas, CamposAlta, FilaAlta, NuevaAlta } from './registrar-cobro.motor';

/**
 * `[CAU.1.3]` La bitácora del alta (`finance.bank_customer_payment_kepler_writes`, migración
 * `20261214143237_cau13_bitacora_cobros_clientes_kepler`) y las lecturas del depósito. Cada operación de la bitácora va
 * en su propia transacción: el reclamo tiene que quedar escrito ANTES de pedir el alta a Kepler.
 */

type Db = Knex | Knex.Transaction;
export const TABLA_ALTAS = 'finance.bank_customer_payment_kepler_writes';
const ISO = (col: string): string => `to_char(${col} AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')`;

export function bitacoraAltasKnex(
  run: <T>(fn: (trx: Knex.Transaction) => Promise<T>) => Promise<T>,
  tenantId: string,
  usuarioId: string | null,
): BitacoraAltas {
  return {
    leer: (id) => run(async (trx) => (await trx(TABLA_ALTAS).where({ tenant_id: tenantId, statement_line_id: id }).first(
      trx.raw('statement_line_id::text AS statement_line_id'), 'status', 'attempts', 'kepler_folio', 'kepler_uuid', 'note',
      trx.raw(`${ISO('updated_at')} AS updated_at`),
    )) as FilaAlta | undefined ?? null),

    reclamar: (n: NuevaAlta, previo: FilaAlta | null) => run(async (trx) => {
      if (!previo) {
        const ins = await trx(TABLA_ALTAS).insert({
          tenant_id: tenantId, statement_line_id: n.statement_line_id, kepler_branch: n.kepler_branch, customer_code: n.customer_code,
          invoice_docto: n.invoice_docto, bank_key: n.bank_key, deposit_date: n.deposit_date, amount: n.amount, payment_form: n.payment_form,
          status: 'escribiendo', attempts: 1, evidence: JSON.stringify(n.evidence), created_by: usuarioId, updated_by: usuarioId,
        }).onConflict(['tenant_id', 'statement_line_id']).ignore().returning('id');
        return ins.length === 1;
      }
      const k = await trx(TABLA_ALTAS)
        .where({ tenant_id: tenantId, statement_line_id: n.statement_line_id, status: previo.status, attempts: previo.attempts })
        .update({
          status: 'escribiendo', attempts: trx.raw('attempts + 1'), kepler_branch: n.kepler_branch, customer_code: n.customer_code,
          invoice_docto: n.invoice_docto, bank_key: n.bank_key, deposit_date: n.deposit_date, amount: n.amount, payment_form: n.payment_form,
          evidence: JSON.stringify(n.evidence), updated_at: trx.fn.now(), updated_by: usuarioId,
        });
      return k === 1;
    }),

    guardar: (id: string, c: CamposAlta) => run(async (trx) => {
      await trx(TABLA_ALTAS).where({ tenant_id: tenantId, statement_line_id: id })
        .update({ ...c, updated_at: trx.fn.now(), updated_by: usuarioId });
    }),
  };
}

export interface RenglonParaAlta {
  id: string;
  fecha: string;
  hora: string | null;
}

/** El renglón de la descarga por su llave (la que lleva la bandeja). `bank_statement_lines` tiene RLS. */
export async function leerRenglonParaAlta(db: Db, lineKey: string): Promise<RenglonParaAlta | null> {
  const r = await db.raw(
    `SELECT id::text AS id, to_char(movement_date, 'YYYY-MM-DD') AS fecha, nullif(btrim(movement_time), '') AS hora
       FROM finance.bank_statement_lines WHERE line_key = ? AND amount_in > 0 ORDER BY created_at LIMIT 1`,
    [lineKey],
  );
  return (r.rows[0] as RenglonParaAlta | undefined) ?? null;
}

/**
 * La clave de la cuenta del depósito en el catálogo de bancos de Kepler de ESA sucursal: la misma resolución que los
 * cobros de terminal (la clave igual a la etiqueta, o la que termina en ella; cuentas `102…`). `null` si no hay.
 */
export async function claveDeBancoEnSucursal(db: Db, statementLineId: string, sucursal: string): Promise<string | null> {
  const r = await db.raw(
    `SELECT (SELECT btrim(k.c1) FROM kepler_ods.kdb1 k
              WHERE k.sucursal = ? AND btrim(coalesce(k.c1, '')) <> '' AND btrim(k.c5) LIKE '102%'
                AND (btrim(k.c1) = ba.account_label OR (length(ba.account_label) >= 3 AND btrim(k.c1) LIKE '%' || ba.account_label))
              ORDER BY (btrim(k.c1) = ba.account_label) DESC, length(btrim(k.c1)) LIMIT 1) AS clave
       FROM finance.bank_statement_lines l JOIN finance.bank_accounts ba ON ba.id = l.bank_account_id
      WHERE l.id = ?::uuid`,
    [sucursal, statementLineId],
  );
  return (r.rows[0]?.clave as string | null | undefined) ?? null;
}

/** El nombre de la sucursal como lo muestra Kepler (`kdms.c2`), que el formulario del alta lleva. */
export async function nombreDeSucursalKepler(db: Db, sucursal: string): Promise<string | null> {
  const r = await db.raw(`SELECT btrim(c2) AS nombre FROM kepler_ods.kdms WHERE sucursal = ? AND btrim(c1) = sucursal LIMIT 1`, [sucursal]);
  return (r.rows[0]?.nombre as string | undefined) || null;
}

/**
 * `[CAU.1.3]` Lo que la Suite hizo en Kepler con los depósitos del rango, por la llave del renglón (la de la bandeja).
 * Sin la tabla (falta la migración) devuelve vacío: la bandeja sigue sirviendo, sólo sin registro.
 */
export async function registrosDelRango(db: Db, desde: string, hasta: string): Promise<Map<string, RegistroDeLaSuiteDto>> {
  if (!(await db.raw('SELECT to_regclass(?) AS r', [TABLA_ALTAS])).rows[0]?.r) return new Map();
  const r = await db.raw(
    `SELECT l.line_key, w.status, w.kepler_folio, w.note
       FROM ${TABLA_ALTAS} w JOIN finance.bank_statement_lines l ON l.id = w.statement_line_id
      WHERE l.movement_date BETWEEN ?::date AND ?::date`,
    [desde, hasta],
  );
  return new Map((r.rows as { line_key: string; status: RegistroDeLaSuiteDto['estado']; kepler_folio: string | null; note: string | null }[])
    .map((x) => [x.line_key, { estado: x.status, folio: x.kepler_folio, nota: x.note }]));
}
