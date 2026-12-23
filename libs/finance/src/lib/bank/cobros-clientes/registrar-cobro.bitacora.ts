import type { Knex } from 'knex';
import type { CobroEscritoPorSuiteDto, RegistroDeLaSuiteDto } from '@megadulces/contracts';

import type { BitacoraAltas, CamposAlta, FilaAlta, NuevaAlta } from './registrar-cobro.motor';
import type { AltaEscrita } from './sin-timbre';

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

/** El catálogo SAT de Kepler, clave → descripción, como lo muestra Kepler. */
export interface CatalogoSatKepler {
  /** Regímenes fiscales (`kepler_ods.kdfe33satrf`). */
  regimenes: Record<string, string>;
  /** Formas de pago (`kepler_ods.kdfe33satfopg`). */
  formas: Record<string, string>;
}

const aMapa = (rows: { clave: string; descripcion: string }[]): Record<string, string> =>
  Object.fromEntries(rows.map((r) => [r.clave, r.descripcion]));

/**
 * `[CAU.1.3]` **Los catálogos SAT de Kepler de una sucursal, del ODS.** El alta lleva la descripción del régimen y de
 * la forma de pago tal como Kepler la muestra en sus listas; Kepler la saca de `md.kdfe33satrf` y `md.kdfe33satfopg`,
 * que `kepler_push` no puede leer y el ODS replica (19 regímenes y 22 formas, iguales en las nueve bases, medido el
 * 2026-12-15). Una clave sin descripción no entra: el alta se niega antes que mandar un texto vacío.
 */
export async function catalogoSatKepler(db: Db, sucursal: string): Promise<CatalogoSatKepler> {
  const leer = async (tabla: string) => aMapa((await db.raw(
    `SELECT btrim(c1) AS clave, btrim(c2) AS descripcion FROM kepler_ods.${tabla}
      WHERE sucursal = ? AND btrim(c1) <> '' AND btrim(c2) <> ''`, [sucursal])).rows);
  return { regimenes: await leer('kdfe33satrf'), formas: await leer('kdfe33satfopg') };
}

/** `[CAU.1.3]` Las formas de pago que el catálogo de Kepler tiene en TODAS las sucursales: para avisar en la bandeja. */
export async function formasEnElCatalogo(db: Db): Promise<string[]> {
  const r = await db.raw(
    `SELECT btrim(c1) AS clave FROM kepler_ods.kdfe33satfopg
      WHERE btrim(c1) <> '' AND btrim(c2) <> ''
      GROUP BY 1 HAVING count(DISTINCT sucursal) = (SELECT count(DISTINCT sucursal) FROM kepler_ods.kdfe33satfopg)
      ORDER BY 1`);
  return (r.rows as { clave: string }[]).map((x) => x.clave);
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

/**
 * `[CAU.1.6]` Las altas `escrito` de la bitácora (de cualquier fecha) con lo que el ODS dice de su cobro: si tiene su
 * nodo de pago (`kdfe33pagm1`, o sea timbrado) y si Kepler lo canceló (`kdm1.c43 = 'C'`). La decisión de avisar es de
 * `cobrosSinTimbre`. Sin la tabla (falta la migración) devuelve vacío.
 */
export async function leerAltasEscritas(db: Db): Promise<AltaEscrita[]> {
  if (!(await db.raw('SELECT to_regclass(?) AS r', [TABLA_ALTAS])).rows[0]?.r) return [];
  const r = await db.raw(
    `SELECT l.line_key AS renglon_banco, to_char(w.deposit_date, 'YYYY-MM-DD') AS fecha_banco, w.kepler_branch AS sucursal,
            w.kepler_folio AS folio, w.customer_code AS cliente, w.invoice_docto AS factura, w.amount::float8 AS importe,
            w.payment_form AS forma_pago, coalesce(w.written_at, w.updated_at) AS registrado_en,
            (SELECT nullif(btrim(regexp_replace(coalesce(k.c3, ''), '[\\r\\n\\t]+', ' ', 'g')), '')
               FROM kepler_ods.kdud k WHERE k.sucursal = w.kepler_branch AND btrim(k.c2) = w.customer_code
              ORDER BY (nullif(btrim(k.c3), '') IS NULL) LIMIT 1) AS cliente_nombre,
            EXISTS (SELECT 1 FROM kepler_ods.kdfe33pagm1 p
                     WHERE p.sucursal = w.kepler_branch AND p.c2 = w.kepler_branch || 'UA0701' AND btrim(p.c3) = w.kepler_folio) AS timbrado,
            EXISTS (SELECT 1 FROM kepler_ods.kdm1 h
                     WHERE h.sucursal = w.kepler_branch AND btrim(h.c1) = w.kepler_branch AND h.c2 = 'U' AND h.c3 = 'A'
                       AND h.c4::text = '7' AND btrim(h.c6::text) = w.kepler_folio AND btrim(h.c43) = 'C') AS cancelado
       FROM ${TABLA_ALTAS} w JOIN finance.bank_statement_lines l ON l.id = w.statement_line_id
      WHERE w.status = 'escrito' AND w.kepler_folio IS NOT NULL`,
  );
  return r.rows as AltaEscrita[];
}

/**
 * `[CAU.1.9]` El posible DUPLICADO de un cobro que la Suite registró: otro cobro vivo `U-A-7` en la misma sucursal, por el
 * mismo importe (±50 centavos), fechado entre 3 días antes y 5 después del depósito, que la Suite NO escribió. Es lo que
 * pasa cuando Crédito teclea en Kepler un depósito que la Suite ya registró (medido el 2026-12-22: el cobro 0000816 de
 * Morelia Abastos repitió el 0000780, un solo depósito en el banco y dos CFDI de pago). Sólo para lo `escrito` y vivo.
 */
export const SQL_DUPLICADOS = `CASE WHEN w.status <> 'escrito' OR w.kepler_folio IS NULL THEN '[]'::jsonb ELSE coalesce((
              SELECT jsonb_agg(jsonb_build_object(
                       'folio', btrim(d.c6::text), 'cliente', btrim(d.c10),
                       'cliente_nombre', (SELECT nullif(btrim(regexp_replace(coalesce(k.c3, ''), '[\\r\\n\\t]+', ' ', 'g')), '')
                                            FROM kepler_ods.kdud k WHERE k.sucursal = d.sucursal AND btrim(k.c2) = btrim(d.c10)
                                           ORDER BY (nullif(btrim(k.c3), '') IS NULL) LIMIT 1),
                       'total', d.c16::float8, 'fecha', to_char(d.c9, 'YYYY-MM-DD'), 'capturado', to_char(d.c68, 'YYYY-MM-DD'))
                     ORDER BY d.c6)
                FROM kepler_ods.kdm1 d
               WHERE d.sucursal = w.kepler_branch AND btrim(d.c1) = w.kepler_branch AND d.c2 = 'U' AND d.c3 = 'A' AND d.c4::text = '7'
                 AND btrim(d.c43) <> 'C' AND btrim(d.c6::text) <> w.kepler_folio
                 AND abs(d.c16::numeric - w.amount) < 0.5
                 AND d.c9::date BETWEEN w.deposit_date - 3 AND w.deposit_date + 5
                 AND NOT EXISTS (SELECT 1 FROM ${TABLA_ALTAS} o
                                  WHERE o.kepler_branch = w.kepler_branch AND o.kepler_folio = btrim(d.c6::text))
                 AND NOT EXISTS (SELECT 1 FROM kepler_ods.kdm1 c
                                  WHERE c.sucursal = w.kepler_branch AND btrim(c.c1) = w.kepler_branch AND c.c2 = 'U' AND c.c3 = 'A'
                                    AND c.c4::text = '7' AND btrim(c.c6::text) = w.kepler_folio AND btrim(c.c43) = 'C')
            ), '[]'::jsonb) END`;

/**
 * `[CAU.1.8]` «Escritas por la Suite»: TODO lo que la Suite intentó registrar en Kepler desde `desde` (por la fecha del
 * intento), salga como salga, lo más nuevo primero. Quién: `created_by` nulo es la Suite sola; si no, la persona del
 * botón. `timbrado` y `cancelado` los dice el ODS de Kepler, igual que en `leerAltasEscritas`.
 */
export async function leerCobrosEscritos(db: Db, desde: string): Promise<CobroEscritoPorSuiteDto[]> {
  if (!(await db.raw('SELECT to_regclass(?) AS r', [TABLA_ALTAS])).rows[0]?.r) return [];
  const r = await db.raw(
    `SELECT l.line_key AS renglon_banco, to_char(w.deposit_date, 'YYYY-MM-DD') AS fecha_banco, w.kepler_branch AS sucursal,
            w.customer_code AS cliente, w.invoice_docto AS factura, w.amount::float8 AS importe, w.payment_form AS forma_pago,
            w.status AS estado, w.kepler_folio AS folio, w.attempts AS intentos, w.note AS nota,
            ${ISO('coalesce(w.written_at, w.updated_at)')} AS registrado_en,
            CASE WHEN w.created_by IS NULL THEN 'sola' ELSE 'clic' END AS origen,
            (SELECT nullif(btrim(u.nombre), '') FROM identity.users u WHERE u.id = w.created_by) AS quien,
            (SELECT nullif(btrim(regexp_replace(coalesce(k.c3, ''), '[\\r\\n\\t]+', ' ', 'g')), '')
               FROM kepler_ods.kdud k WHERE k.sucursal = w.kepler_branch AND btrim(k.c2) = w.customer_code
              ORDER BY (nullif(btrim(k.c3), '') IS NULL) LIMIT 1) AS cliente_nombre,
            CASE WHEN w.kepler_folio IS NULL THEN NULL ELSE EXISTS (SELECT 1 FROM kepler_ods.kdfe33pagm1 p
                     WHERE p.sucursal = w.kepler_branch AND p.c2 = w.kepler_branch || 'UA0701' AND btrim(p.c3) = w.kepler_folio) END AS timbrado,
            w.kepler_folio IS NOT NULL AND EXISTS (SELECT 1 FROM kepler_ods.kdm1 h
                     WHERE h.sucursal = w.kepler_branch AND btrim(h.c1) = w.kepler_branch AND h.c2 = 'U' AND h.c3 = 'A'
                       AND h.c4::text = '7' AND btrim(h.c6::text) = w.kepler_folio AND btrim(h.c43) = 'C') AS cancelado,
            ${SQL_DUPLICADOS} AS duplicados
       FROM ${TABLA_ALTAS} w JOIN finance.bank_statement_lines l ON l.id = w.statement_line_id
      WHERE w.created_at >= (?::date)::timestamp AT TIME ZONE 'America/Mexico_City'
      ORDER BY coalesce(w.written_at, w.updated_at) DESC`,
    [desde],
  );
  return r.rows as CobroEscritoPorSuiteDto[];
}
