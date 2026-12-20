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
  /**
   * `[CAU.4.6]` El método de pago con que Kepler la timbró (`kdfe33m1.c26`): `PPD`, `PUE`, o `null` sin timbre. Sólo una
   * `PPD` lleva complemento de pago: Kepler no ofrece las demás en el formulario del cobro CFDI (medido el 2026-12-18,
   * el primer reparto automático se rechazó por una PUE). Opcional: quien no lo lee no lo afirma.
   */
  metodo_pago?: string | null;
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

/**
 * `[CAU.1.7]` El recorte de UN cliente, para el detalle de Crédito. Cada lectura se acota sin cambiar la respuesta:
 * - depósitos: los que traen su código (sin espacios ni guiones, como los lee `leerCodigosDeCliente`) o su RFC;
 * - fichas: TODAS las cuentas con los códigos o RFC que esos depósitos traen (así «varias cuentas» sigue saliendo);
 * - facturas: las de esas cuentas; cobros de Kepler: los de esos importes (así «otro cliente» sigue saliendo).
 * `null` en un campo = sin recorte. El recorte de fichas y cobros sale de los depósitos: lo arma quien los leyó.
 */
export interface RecorteDeHechos {
  /** Código y RFC (normalizado) del cliente, para escoger sus depósitos. */
  deposito?: { codigo: string; rfc: string | null } | null;
  /** Códigos (en mayúsculas) y RFC (normalizados) de las fichas a leer. */
  fichas?: { codigos: string[]; rfcs: string[] } | null;
  /** Importes de los cobros de Kepler a leer: cada uno, o hasta un peso menos (`[CAU.4.5]`, el redondeo del cliente). */
  importes?: number[] | null;
}

/** El RFC como lo normaliza `normalizarClaveFiscal` (mayúsculas, sin espacios, guiones ni puntos). */
const RFC_SQL = (col: string) => `upper(regexp_replace(coalesce(${col}, ''), '[[:space:].-]', '', 'g'))`;

/**
 * El patrón LIKE de un código en el texto del banco sin espacios ni guiones. Un `C####` se lee suelto; cualquier otro
 * (`25025`, `01`) sólo detrás de `MD` + sucursal (`REFERENCIA_MD`): un número suelto no es cliente, y buscarlo suelto
 * traería casi todos los depósitos.
 */
export function patronDeCodigo(codigo: string): string {
  const c = codigo.trim().toUpperCase().replace(/[ -]/g, '');
  return /^C\d{4}$/.test(c) ? `%${c}%` : `%MD__${c}%`;
}

export async function leerDepositos(trx: Knex.Transaction, desde: string, hasta: string, r: RecorteDeHechos['deposito'] = null): Promise<DepositoDelBanco[]> {
  const filtro = r
    ? `AND (upper(regexp_replace(coalesce(concept, '') || ' ' || coalesce(reference, ''), '[ -]', '', 'g')) LIKE ?${r.rfc ? ` OR ${RFC_SQL('counterparty_rfc')} = ?` : ''})`
    : '';
  const params: string[] = [desde, hasta];
  if (r) { params.push(patronDeCodigo(r.codigo)); if (r.rfc) params.push(r.rfc); }
  return (await trx.raw(
    `SELECT line_key, to_char(movement_date, 'YYYY-MM-DD') AS fecha, amount_in::float8 AS importe,
            concept, reference, counterparty_rfc
       FROM finance.bank_statement_lines
      WHERE amount_in > 0 AND movement_date BETWEEN ?::date AND ?::date ${filtro}
      ORDER BY movement_date, line_key`,
    params,
  )).rows.map((x: { line_key: string; fecha: string; importe: number; concept: string | null; reference: string | null; counterparty_rfc: string | null }) => ({
    line_key: x.line_key, fecha: x.fecha, importe: x.importe,
    textos: [x.concept, x.reference].filter((t): t is string => !!t), rfc_ordenante: x.counterparty_rfc,
  }));
}

export async function leerHechosCobrosClientes(
  trx: Knex.Transaction, tenantId: string, desde: string, hasta: string, recorte: RecorteDeHechos = {},
): Promise<HechosCobrosClientes> {
  const depositos = await leerDepositos(trx, desde, hasta, recorte.deposito ?? null);

  const fichas = recorte.fichas ?? null;
  const clientes: ClienteDeSucursal[] = (await trx.raw(
    // Las mismas filas que antes (una por sucursal, código y RFC): el nombre se toma de una de ellas, sin multiplicar
    // cuentas, porque la propuesta cuenta cuentas con estas filas. `btrim` no quita `\r` (las fichas lo traen).
    `SELECT DISTINCT ON (sucursal, btrim(c2), nullif(btrim(c10), ''))
            sucursal, btrim(c2) AS codigo, nullif(btrim(c10), '') AS rfc,
            nullif(btrim(regexp_replace(coalesce(c3, ''), '[\\r\\n\\t]+', ' ', 'g')), '') AS nombre
       FROM kepler_ods.kdud WHERE btrim(c2) <> ''
        ${fichas ? `AND (upper(btrim(c2)) = ANY(?::text[]) OR ${RFC_SQL('c10')} = ANY(?::text[]))` : ''}
      ORDER BY sucursal, btrim(c2), nullif(btrim(c10), ''), (nullif(btrim(c3), '') IS NULL)`,
    fichas ? [fichas.codigos, fichas.rfcs] : [],
  )).rows;

  const cuentas = fichas ? clientes.map((c) => `${c.sucursal}|${c.codigo}`) : null;
  const facturas: FacturaDeCartera[] = (await trx.raw(
    `SELECT sucursal, cliente_code AS cliente, folio, doc_code, importe::float8 AS importe, saldo_documento::float8 AS saldo,
            to_char(fecha, 'YYYY-MM-DD') AS fecha, to_char(vencimiento, 'YYYY-MM-DD') AS vencimiento, aplicaciones,
            (SELECT max(btrim(t.c26)) FROM kepler_ods.kdfe33m1 t
              WHERE t.sucursal = r.sucursal AND t.c2 = r.sucursal || r.doc_code AND btrim(t.c3) = r.folio AND btrim(t.c25) = 'I') AS metodo_pago
       FROM analytics.customer_receivables_current r
      WHERE r.tenant_id = ? AND r.doc_tipo = 'factura' AND r.fecha <= ?::date
        ${cuentas ? `AND (r.sucursal || '|' || r.cliente_code) = ANY(?::text[])` : ''}
        AND (r.saldo_documento > 0.005 OR EXISTS (
              SELECT 1 FROM jsonb_array_elements(coalesce(r.aplicaciones, '[]'::jsonb)) a
               WHERE left(a->>'fecha', 10) >= to_char(?::date - ${DIAS_ANTES_DE_APLICAR}, 'YYYY-MM-DD')))`,
    cuentas ? [tenantId, hasta, cuentas, desde] : [tenantId, hasta, desde],
  )).rows;

  const importes = recorte.importes ?? null;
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
        ${importes ? 'AND EXISTS (SELECT 1 FROM unnest(?::numeric[]) i WHERE round(h.c16::numeric, 2) > i - 1 AND round(h.c16::numeric, 2) <= i)' : ''}
      GROUP BY h.sucursal, h.c6, h.c10, h.c16, h.c9`,
    importes ? [desde, hasta, importes] : [desde, hasta],
  )).rows;

  const cartera = (await trx.raw(
    `SELECT to_char(max(computed_at) AT TIME ZONE 'America/Mexico_City', 'YYYY-MM-DD"T"HH24:MI') AS al
       FROM analytics.customer_receivables_current WHERE tenant_id = ?`,
    [tenantId],
  )).rows[0];

  return { depositos, clientes, facturas, cobros, cartera_al: cartera?.al ?? null };
}
