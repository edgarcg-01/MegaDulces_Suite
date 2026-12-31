import type { Knex } from 'knex';

/**
 * `[CAU.8.12]` — **Lo que lee y escribe «Asignar cliente».** Las cuentas del banco con su marca de cobros de crédito
 * (D-A4, `finance.bank_accounts.credit_collections_since`) y, por renglón del banco, si su cuenta la tiene y si la
 * conciliación de Bancos ya lo ligó a un documento de Kepler (`bank_recon_matches` por `client_uuid = 'banco:' || line_key`).
 * Tablas de la Suite que ya existen, con RLS (ley 1 y 8): el tenant lo pone `TenantKnexService`.
 */

type Db = Knex | Knex.Transaction;

/** Lo que sabe la Suite de la cuenta de un renglón del banco, para D-A1. */
export interface CuentaDelRenglon {
  line_key: string;
  cuenta_id: string;
  cuenta: string;
  /** `credit_collections_since`, `YYYY-MM-DD`; `null` = la cuenta no recibe cobros de crédito. */
  desde: string | null;
  /** La conciliación de Bancos ya lo ligó a un documento de Kepler (una venta de contado, un cobro capturado a mano…). */
  ligado: boolean;
}

/**
 * Los movimientos del banco que la conciliación ya ligó, por su `client_uuid` (`'banco:' || line_key`, la misma liga que
 * usa Bancos), de una ventana de fechas. ⛔ Se calcula UNA vez y se une: como `EXISTS` por renglón, con el RLS de
 * `app_runtime`, Postgres rehacía el cruce de todos los movimientos por cada renglón y pasaba de 60 s (medido en prod el
 * 2026-12-31, diciembre); así tarda 75 ms y cuenta lo mismo que sin la ventana (2,825 ligados en los dos casos).
 */
const LIGADOS_SQL = `(SELECT DISTINCT m.client_uuid FROM finance.bank_movements m JOIN finance.bank_recon_matches x ON x.bank_movement_id = m.id
                       WHERE m.deleted_at IS NULL AND m.movement_date BETWEEN ?::date - 7 AND ?::date + 7)`;

/** Los depósitos del rango cuya cuenta recibe cobros de crédito, con su marca y si ya están ligados. */
export async function leerCuentasDeLosDepositos(db: Db, desde: string, hasta: string): Promise<Map<string, CuentaDelRenglon>> {
  const r = await db.raw(
    `SELECT l.line_key, ba.id::text AS cuenta_id, coalesce(nullif(btrim(ba.alias), ''), ba.account_label) AS cuenta,
            to_char(ba.credit_collections_since, 'YYYY-MM-DD') AS desde, (lig.client_uuid IS NOT NULL) AS ligado
       FROM finance.bank_statement_lines l JOIN finance.bank_accounts ba ON ba.id = l.bank_account_id
       LEFT JOIN ${LIGADOS_SQL} lig ON lig.client_uuid = 'banco:' || l.line_key
      WHERE l.amount_in > 0 AND l.movement_date BETWEEN ?::date AND ?::date
        AND ba.credit_collections_since IS NOT NULL AND l.movement_date >= ba.credit_collections_since`,
    [desde, hasta, desde, hasta],
  );
  return new Map((r.rows as CuentaDelRenglon[]).map((x) => [x.line_key, { ...x, ligado: !!x.ligado }]));
}

/** La cuenta de UN renglón, para que el registro compruebe D-A1 en el servidor y no sólo en la pantalla. */
export async function leerCuentaDelRenglon(db: Db, lineKey: string): Promise<CuentaDelRenglon | null> {
  const r = await db.raw(
    `SELECT l.line_key, ba.id::text AS cuenta_id, coalesce(nullif(btrim(ba.alias), ''), ba.account_label) AS cuenta,
            to_char(ba.credit_collections_since, 'YYYY-MM-DD') AS desde,
            EXISTS (SELECT 1 FROM finance.bank_movements m JOIN finance.bank_recon_matches x ON x.bank_movement_id = m.id
                     WHERE m.client_uuid = ? AND m.deleted_at IS NULL) AS ligado
       FROM finance.bank_statement_lines l JOIN finance.bank_accounts ba ON ba.id = l.bank_account_id
      WHERE l.line_key = ? AND l.amount_in > 0 ORDER BY l.created_at LIMIT 1`,
    [`banco:${lineKey}`, lineKey],
  );
  const x = r.rows[0] as CuentaDelRenglon | undefined;
  return x ? { ...x, ligado: !!x.ligado } : null;
}

/** Una cuenta del banco con su marca de cobros de crédito, quién la puso y cuándo. */
export interface CuentaConMarca {
  id: string;
  cuenta: string;
  banco: string | null;
  desde: string | null;
  puesta_por: string | null;
  puesta_el: string | null;
}

export async function leerCuentasConMarca(db: Db): Promise<CuentaConMarca[]> {
  const r = await db.raw(
    `SELECT ba.id::text AS id, coalesce(nullif(btrim(ba.alias), ''), ba.account_label) AS cuenta, nullif(btrim(ba.bank), '') AS banco,
            to_char(ba.credit_collections_since, 'YYYY-MM-DD') AS desde,
            CASE WHEN ba.credit_collections_set_by IS NULL THEN NULL
                 ELSE coalesce(nullif(btrim(u.nombre), ''), u.username, ba.credit_collections_set_by::text) END AS puesta_por,
            to_char(ba.credit_collections_set_at AT TIME ZONE 'America/Mexico_City', 'YYYY-MM-DD"T"HH24:MI') AS puesta_el
       FROM finance.bank_accounts ba
       LEFT JOIN identity.users u ON u.tenant_id = ba.tenant_id AND u.id = ba.credit_collections_set_by
      WHERE ba.kind = 'bank'
      ORDER BY (ba.credit_collections_since IS NULL), coalesce(nullif(btrim(ba.alias), ''), ba.account_label)`,
  );
  return r.rows as CuentaConMarca[];
}

/**
 * Pone o quita la marca. Devuelve `false` si la cuenta no existe o no es de banco. Quitarla también deja quién y cuándo:
 * la marca es un dato con dueño (ley 5), y su historia vive en estos dos campos.
 */
export async function marcarCuenta(db: Db, id: string, desde: string | null, actor: string | null): Promise<boolean> {
  const n = await db('finance.bank_accounts').where({ id, kind: 'bank' }).update({
    credit_collections_since: desde, credit_collections_set_by: actor, credit_collections_set_at: db.fn.now(), updated_at: db.fn.now(),
  });
  return Number(n) > 0;
}
