/**
 * `[CAH.1.4e]` C2 — **Lo que se lee de la caja de efectivo de la caja de ahorro.** No escribe.
 *
 * La caja vive en el libro de efectivo (`cashbook`, cuenta `CAJA_AHORRO_MXN`), aparte de Caja General
 * (Edgar, 2026-12-28): el saldo, las piezas, los movimientos y los arqueos se leen de lo que ese libro
 * publica (`v_saldos`, `v_saldos_piezas`, `entries`, `counts`), sin copiarlos (ley 1).
 *
 * El testigo se resuelve con la MISMA consulta de permiso efectivo que usa el resto de la Suite
 * (`permisoEfectivoSql`: el ajuste de la persona manda, si no la unión de sus roles), más el god-mode
 * de plataforma, igual que el guardia del servidor.
 */
import type { Knex } from 'knex';
import { Permission, permisoEfectivoSql } from '@megadulces/platform-core';
import {
  CUENTA, type CajaDeEfectivoHttp, type LiquidacionParaLaCajaHttp, type MovimientoDeLaCajaHttp, type TestigoHttp,
} from '@megadulces/contracts';
import { loQueLeFaltaALaCaja, type EstadoDeLaCaja, type Piezas, type Testigo, type ValorDePieza } from '@megadulces/hr';

export const CODIGO_DE_LA_CAJA = CUENTA.efectivoDeCajaAhorro().code;

/** `[CAH.1.7]` Lo que la caja revisó para entregar en efectivo: lo que se escribe en el documento y en el libro. */
export interface EfectivoRevisado {
  motivo: string; piezas: Record<string, string>; testigoId: string; firmaDeQuienRecibe: string; firmaDelTestigo: string;
}

/**
 * `[CAH.1.7]` Cómo se entrega una baja o lo de un socio en el cierre. En efectivo, la caja pasa `revisar`:
 * el acto le dice cuánto entrega y cómo se nombra, y la caja revisa su efectivo, el conteo, las firmas y
 * el testigo (`revisarEfectivoQueSale`), o lanza la frase de por qué no.
 */
export type MedioDeEntrega =
  | { medio: 'transferencia'; cuentaId: unknown; referencia: unknown }
  | { medio: 'efectivo'; revisar: (importeMinor: bigint, de: string, es: string) => Promise<EfectivoRevisado> };

/**
 * Quien mueve la caja o un préstamo que puede tener efectivo adentro se forma en fila: las piezas y
 * el efectivo de cada préstamo se leen y se escriben juntos. La usan los cuatro actos de la caja y la
 * entrega por transferencia.
 */
export async function formarseEnLaCaja(trx: Knex.Transaction): Promise<void> {
  await trx.raw('SELECT pg_advisory_xact_lock(hashtext(?))', [`cah:caja:${CODIGO_DE_LA_CAJA}`]);
}
const LLAVE = Permission.HR_CAJA_AHORRO_TESTIGO;
const TENANT = `current_setting('app.tenant_id', true)::uuid`;
/** El nombre de la persona, no el usuario con que entra al sistema. */
const NOMBRE = (u: string) => `coalesce(nullif(btrim(${u}.nombre), ''), ${u}.username)`;
const DIA_MX = (col: string) => `(${col} AT TIME ZONE 'America/Mexico_City')::date`;

/** El valor de cada denominación de pesos, en centavos, del catálogo del libro. */
export async function valoresDePieza(trx: Knex.Transaction): Promise<ValorDePieza> {
  const { rows } = await trx.raw(`SELECT denom_key, value_minor::int AS v FROM cashbook.denominations WHERE currency = 'MXN'`);
  return Object.fromEntries((rows as { denom_key: string; v: number }[]).map((r) => [r.denom_key, r.v]));
}

/** Lo que la caja tiene por pieza. */
export async function piezasDeLaCaja(trx: Knex.Transaction): Promise<Piezas> {
  const { rows } = await trx.raw(
    `SELECT denom_key, pieces::int AS n FROM cashbook.v_saldos_piezas
      WHERE code = ? AND tenant_id = ${TENANT} AND pieces <> 0`, [CODIGO_DE_LA_CAJA]);
  return Object.fromEntries((rows as { denom_key: string; n: number }[]).map((r) => [r.denom_key, r.n]));
}

/** El saldo, el último movimiento y el último arqueo: lo que decide si se puede cobrar otro cheque. */
export async function estadoDeLaCaja(trx: Knex.Transaction): Promise<EstadoDeLaCaja> {
  const { rows } = await trx.raw(
    `SELECT coalesce((SELECT s.balance_minor FROM cashbook.v_saldos s WHERE s.code = a.code AND s.tenant_id = a.tenant_id), 0)::text AS saldo,
            (SELECT max(e.recorded_at) FROM cashbook.entry_lines l JOIN cashbook.entries e ON e.id = l.entry_id
              WHERE l.account_id = a.id) AS ultimo_movimiento,
            (SELECT max(c.counted_at) FROM cashbook.counts c WHERE c.account_id = a.id) AS ultimo_arqueo
       FROM cashbook.accounts a WHERE a.code = ? AND a.tenant_id = ${TENANT}`, [CODIGO_DE_LA_CAJA]);
  const r = rows[0] as { saldo: string; ultimo_movimiento: Date | null; ultimo_arqueo: Date | null } | undefined;
  return {
    saldoMinor: BigInt(r?.saldo ?? '0'),
    ultimoMovimientoEl: r?.ultimo_movimiento ? new Date(r.ultimo_movimiento) : null,
    ultimoArqueoEl: r?.ultimo_arqueo ? new Date(r.ultimo_arqueo) : null,
  };
}

/** Lo que tiene su efectivo en la caja. `folio` es el del préstamo, o la clave de una baja o de un cierre. */
export interface ConEfectivo { folio: string; principalMinor: bigint; tipo: 'prestamo' | 'baja' | 'cierre'; nombre: string }

/**
 * Lo que tiene HOY su efectivo en la caja: entró con un cheque, no regresó al banco y no se ha entregado.
 * Cada peso de la caja es de uno de ellos, así que lo que suman es lo que la caja debe tener.
 *  · Un préstamo, por su folio y por su importe (fijo desde que se autorizó). No filtra por estado: si la
 *    autorización vence con el efectivo adentro, sigue siendo suyo y regresa al banco con su folio.
 *  · `[CAH.1.7]` Una baja o lo de un socio en un cierre, por su clave y por el importe que cubrió el último
 *    cheque que la trajo (el de una baja se calcula en vivo hasta entregarse: el cheque lo fija).
 */
export async function conEfectivo(trx: Knex.Transaction): Promise<ConEfectivo[]> {
  const { rows } = await trx.raw(
    `WITH m AS (
       SELECT f.folio, sum(CASE e.event_kind WHEN 'fondeo_caja_ahorro' THEN 1 ELSE -1 END) AS n
         FROM cashbook.entries e
         CROSS JOIN LATERAL regexp_split_to_table(e.meta ->> 'prestamos', ',') AS f(folio)
        WHERE e.event_kind IN ('fondeo_caja_ahorro', 'devolucion_caja_ahorro') AND e.tenant_id = ${TENANT}
        GROUP BY f.folio)
     SELECT l.folio, l.principal_minor::text AS principal, l.employee_name AS nombre
       FROM hr.savings_loans l JOIN m ON m.folio = l.folio
      WHERE l.tenant_id = ${TENANT} AND m.n > 0 AND l.delivered_at IS NULL
      ORDER BY 1`);
  const { rows: liq } = await trx.raw(
    `WITH x AS (
       SELECT split_part(p.parte, '=', 1) AS clave, split_part(p.parte, '=', 2)::bigint AS centavos,
              e.event_kind, e.recorded_at, e.seq
         FROM cashbook.entries e
         CROSS JOIN LATERAL regexp_split_to_table(e.meta ->> 'liquidaciones', ',') AS p(parte)
        WHERE e.event_kind IN ('fondeo_caja_ahorro', 'devolucion_caja_ahorro') AND e.tenant_id = ${TENANT}
          AND e.meta ->> 'liquidaciones' IS NOT NULL),
     m AS (
       SELECT clave, sum(CASE event_kind WHEN 'fondeo_caja_ahorro' THEN 1 ELSE -1 END) AS n,
              (array_agg(centavos ORDER BY recorded_at DESC, seq DESC) FILTER (WHERE event_kind = 'fondeo_caja_ahorro'))[1] AS importe
         FROM x GROUP BY clave)
     SELECT m.clave, m.importe::text AS importe, w.employee_name AS nombre
       FROM m JOIN hr.savings_withdrawals w ON m.clave = 'baja:' || w.folio AND w.tenant_id = ${TENANT}
      WHERE m.n > 0 AND w.status = 'por_entregar'
     UNION ALL
     SELECT m.clave, m.importe::text, r.employee_name
       FROM m JOIN hr.savings_closing_lines r ON r.tenant_id = ${TENANT}
       JOIN hr.savings_closings c ON c.id = r.closing_id AND m.clave = 'cierre:' || c.folio || '|' || r.employee_code
      WHERE m.n > 0 AND r.status = 'por_entregar'
      ORDER BY 1`);
  return [
    ...(rows as { folio: string; principal: string; nombre: string }[])
      .map((r) => ({ folio: r.folio, principalMinor: BigInt(r.principal), tipo: 'prestamo' as const, nombre: r.nombre })),
    ...(liq as { clave: string; importe: string; nombre: string }[])
      .map((r) => ({
        folio: r.clave, principalMinor: BigInt(r.importe), tipo: r.clave.startsWith('baja:') ? 'baja' as const : 'cierre' as const, nombre: r.nombre,
      })),
  ];
}

const filtroDeTestigo = `u.deleted_at IS NULL AND u.activo AND u.tenant_id = ${TENANT} AND (
    ${permisoEfectivoSql('u')}
    OR lower(u.role_name) IN ('admin', 'superadmin')
    OR EXISTS (SELECT 1 FROM identity.user_roles ur WHERE ur.tenant_id = u.tenant_id AND ur.user_id = u.id
                  AND lower(ur.role_name) IN ('admin', 'superadmin')))`;

/** Quién puede ser testigo, sin quien opera. */
export async function testigos(trx: Knex.Transaction, quien: string | null): Promise<TestigoHttp[]> {
  const { rows } = await trx.raw(
    `SELECT u.id::text AS id, coalesce(nullif(btrim(u.nombre), ''), u.username) AS nombre
       FROM identity.users u
      WHERE ${filtroDeTestigo} AND u.id IS DISTINCT FROM ?::uuid
      ORDER BY 2`, [LLAVE, LLAVE, quien]);
  return rows as TestigoHttp[];
}

/** El testigo escogido, resuelto contra la base: si existe y si tiene la llave. `null` = no existe. */
export async function testigoDe(trx: Knex.Transaction, id: unknown): Promise<Testigo | null> {
  const s = String(id ?? '');
  if (!/^[0-9a-f-]{36}$/i.test(s)) return null;
  const { rows } = await trx.raw(
    `SELECT u.id::text AS id, (${filtroDeTestigo}) AS llave FROM identity.users u WHERE u.id = ?::uuid AND u.tenant_id = ${TENANT}`,
    [LLAVE, LLAVE, s]);
  const r = rows[0] as { id: string; llave: boolean } | undefined;
  return r ? { id: r.id, tieneLlave: r.llave === true } : null;
}

const QUE: Record<string, MovimientoDeLaCajaHttp['que']> = {
  fondeo_caja_ahorro: 'cheque', prestamo_caja_ahorro: 'entrega', devolucion_caja_ahorro: 'devolucion',
  retiro_caja_ahorro: 'baja', entrega_cierre_ahorro: 'cierre',
};

/**
 * La caja completa, como la ve Tesorería en la bandeja. `liquidaciones` son las bajas y cierres que se
 * pueden entregar en efectivo (`[CAH.1.7]`, `liquidacionesParaLaCaja`): las calcula quien llama.
 */
export async function leerCaja(
  trx: Knex.Transaction, hoy: string, quien: string | null, ahora: Date, liquidaciones: readonly LiquidacionParaLaCajaHttp[] = [],
): Promise<CajaDeEfectivoHttp> {
  const [valores, estado, conEf, quienes] = [
    await valoresDePieza(trx), await estadoDeLaCaja(trx), await conEfectivo(trx), await testigos(trx, quien),
  ];
  const { rows: arq } = await trx.raw(
    `SELECT c.counted_at, c.total_minor::text AS contado, c.expected_minor::text AS esperado,
            ${NOMBRE('uc')} AS por, ${NOMBRE('uw')} AS testigo
       FROM cashbook.counts c JOIN cashbook.accounts a ON a.id = c.account_id
       LEFT JOIN identity.users uc ON uc.id = c.counted_by
       LEFT JOIN identity.users uw ON uw.id = c.witness_by
      WHERE a.code = ? AND a.tenant_id = ${TENANT}
      ORDER BY c.counted_at DESC LIMIT 1`, [CODIGO_DE_LA_CAJA]);
  const a = arq[0] as { counted_at: Date; contado: string; esperado: string; por: string | null; testigo: string | null } | undefined;
  const { rows: movs } = await trx.raw(
    `SELECT e.recorded_at, e.event_kind, coalesce(e.meta ->> 'folio', '') AS folio, coalesce(e.meta ->> 'grano', '') AS grano,
            ${NOMBRE('u')} AS por
       FROM cashbook.entry_lines l
       JOIN cashbook.entries e ON e.id = l.entry_id
       JOIN cashbook.accounts ac ON ac.id = l.account_id
       LEFT JOIN identity.users u ON u.id = e.created_by
      WHERE ac.code = ? AND ac.tenant_id = ${TENANT} AND ${DIA_MX('e.recorded_at')} = ?::date
      ORDER BY e.recorded_at DESC, e.seq DESC`, [CODIGO_DE_LA_CAJA, hoy]);
  const falta = loQueLeFaltaALaCaja(estado, ahora);
  return {
    saldo: estado.saldoMinor.toString(),
    valores,
    ultimoMovimientoEl: estado.ultimoMovimientoEl?.toISOString() ?? null,
    ultimoArqueo: a ? {
      el: new Date(a.counted_at).toISOString(), contado: a.contado,
      diferencia: (BigInt(a.contado) - BigInt(a.esperado)).toString(), por: a.por, testigo: a.testigo,
    } : null,
    loQueFalta: falta ? falta.razon : null,
    conEfectivo: conEf.map((c) => ({ folio: c.folio, importeMinor: c.principalMinor.toString(), tipo: c.tipo, nombre: c.nombre })),
    liquidaciones: [...liquidaciones],
    hoy: (movs as { recorded_at: Date; event_kind: string; folio: string; grano: string; por: string | null }[])
      .map((m) => {
        const que = QUE[m.event_kind] ?? 'entrega';
        // La entrega (préstamo, baja o cierre) se nombra por su grano; el cheque y el depósito, por su número.
        const [referencia, empleado] = que === 'cheque' || que === 'devolucion' ? [m.folio, null] : m.grano.split('|');
        return { el: new Date(m.recorded_at).toISOString(), que, referencia, empleado: empleado ?? null, por: m.por };
      }),
    testigos: quienes,
  };
}
