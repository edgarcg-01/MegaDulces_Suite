import type { Knex } from 'knex';

import type { ClienteDeSucursal, RenglonDeposito } from './propuesta-cobro';
import type { AplicacionFactura, CobroKepler } from './sombra-cobro';

/**
 * `[CAU.1.4]` — **Lo que lee la bandeja de cobros de clientes.** Sólo lee; las mismas cuatro lecturas de la sombra
 * retroactiva del 2026-12-12. Todo del ODS por vista o de tablas de la Suite que ya existen (ley 1).
 *
 * ⚠️ `analytics.customer_receivables_current` no tiene RLS: el tenant se filtra aquí. `finance.bank_statement_lines` sí.
 */

export interface FacturaDeCartera {
  sucursal: string;
  cliente: string;
  folio: string;
  doc_code: string;
  importe: number;
  saldo: number;
  fecha: string;
  vencimiento: string | null;
  aplicaciones: AplicacionFactura[] | null;
}

export interface DepositoDelBanco extends RenglonDeposito {
  fecha: string;
}

export interface HechosCobrosClientes {
  depositos: DepositoDelBanco[];
  clientes: ClienteDeSucursal[];
  facturas: FacturaDeCartera[];
  cobros: CobroKepler[];
  cartera_al: string | null;
}

/** Las facturas se leen con el saldo de hoy; se le regresa lo aplicado desde este margen antes del depósito. */
const DIAS_ANTES_DE_APLICAR = 3;
/** Los cobros de Kepler se buscan una semana alrededor del rango (el testigo mira ±5 días). */
const DIAS_DE_COBROS = 7;

export async function leerHechosCobrosClientes(trx: Knex.Transaction, tenantId: string, desde: string, hasta: string): Promise<HechosCobrosClientes> {
  const depositos = (await trx.raw(
    `SELECT line_key, to_char(movement_date, 'YYYY-MM-DD') AS fecha, amount_in::float8 AS importe,
            concept, reference, counterparty_rfc
       FROM finance.bank_statement_lines
      WHERE amount_in > 0 AND movement_date BETWEEN ?::date AND ?::date
      ORDER BY movement_date, line_key`,
    [desde, hasta],
  )).rows.map((r: { line_key: string; fecha: string; importe: number; concept: string | null; reference: string | null; counterparty_rfc: string | null }) => ({
    line_key: r.line_key, fecha: r.fecha, importe: r.importe,
    textos: [r.concept, r.reference].filter((t): t is string => !!t), rfc_ordenante: r.counterparty_rfc,
  }));

  const clientes: ClienteDeSucursal[] = (await trx.raw(
    // Las mismas filas que antes (una por sucursal, código y RFC): el nombre se toma de una de ellas, sin multiplicar
    // cuentas, porque la propuesta cuenta cuentas con estas filas. `btrim` no quita `\r` (las fichas lo traen).
    `SELECT DISTINCT ON (sucursal, btrim(c2), nullif(btrim(c10), ''))
            sucursal, btrim(c2) AS codigo, nullif(btrim(c10), '') AS rfc,
            nullif(btrim(regexp_replace(coalesce(c3, ''), '[\\r\\n\\t]+', ' ', 'g')), '') AS nombre
       FROM kepler_ods.kdud WHERE btrim(c2) <> ''
      ORDER BY sucursal, btrim(c2), nullif(btrim(c10), ''), (nullif(btrim(c3), '') IS NULL)`,
  )).rows;

  const facturas: FacturaDeCartera[] = (await trx.raw(
    `SELECT sucursal, cliente_code AS cliente, folio, doc_code, importe::float8 AS importe, saldo_documento::float8 AS saldo,
            to_char(fecha, 'YYYY-MM-DD') AS fecha, to_char(vencimiento, 'YYYY-MM-DD') AS vencimiento, aplicaciones
       FROM analytics.customer_receivables_current r
      WHERE r.tenant_id = ? AND r.doc_tipo = 'factura' AND r.fecha <= ?::date
        AND (r.saldo_documento > 0.005 OR EXISTS (
              SELECT 1 FROM jsonb_array_elements(coalesce(r.aplicaciones, '[]'::jsonb)) a
               WHERE left(a->>'fecha', 10) >= to_char(?::date - ${DIAS_ANTES_DE_APLICAR}, 'YYYY-MM-DD')))`,
    [tenantId, hasta, desde],
  )).rows;

  const cobros: CobroKepler[] = (await trx.raw(
    `SELECT h.sucursal, btrim(h.c6::text) AS folio, btrim(h.c10) AS cliente, h.c16::float8 AS total,
            coalesce(max(substr(p.c7, 1, 10)), to_char(h.c9, 'YYYY-MM-DD')) AS fecha_pago, max(p.c8) AS forma_pago,
            coalesce(array_agg(DISTINCT btrim(m.c11::text)) FILTER (WHERE m.c11 IS NOT NULL), '{}') AS facturas
       FROM kepler_ods.kdm1 h
       LEFT JOIN kepler_ods.kdfe33pagm1 p ON p.sucursal = h.sucursal AND p.c2 = h.sucursal || 'UA0701' AND p.c3 = btrim(h.c6::text)
       LEFT JOIN analytics.kepler_kdm5_vigente m ON m.sucursal = h.sucursal AND btrim(m.c1) = h.sucursal AND m.c2 = 'U' AND m.c3 = 'A'
                                  AND m.c4::text = '7' AND m.c6 = h.c6
      WHERE btrim(h.c1) = h.sucursal AND h.c2 = 'U' AND h.c3 = 'A' AND h.c4::text = '7' AND btrim(h.c43) <> 'C'
        AND h.c9::date BETWEEN (?::date - ${DIAS_DE_COBROS}) AND (?::date + ${DIAS_DE_COBROS})
      GROUP BY h.sucursal, h.c6, h.c10, h.c16, h.c9`,
    [desde, hasta],
  )).rows;

  const cartera = (await trx.raw(
    `SELECT to_char(max(computed_at) AT TIME ZONE 'America/Mexico_City', 'YYYY-MM-DD"T"HH24:MI') AS al
       FROM analytics.customer_receivables_current WHERE tenant_id = ?`,
    [tenantId],
  )).rows[0];

  return { depositos, clientes, facturas, cobros, cartera_al: cartera?.al ?? null };
}
