/**
 * **Las lecturas de `fiscal.cfdis` que comparten Finanzas y Fiscal** (ley 9: una sola pieza por acto). Viven aquí
 * porque `libs/fiscal` no importa `libs/finance`: `[CPAG.2]` (complementos de pago, en Fiscal) necesitó la misma liga
 * CFDI ↔ Kepler que `[PGP.108]` (en Finanzas). El texto es el mismo que corría en Finanzas, que lo reexporta.
 */

/**
 * **El día (México) de un CFDI de `fiscal.cfdis`, según su fuente.** `fecha` tiene DOS convenciones:
 *
 * - `contpaqi_add` guarda la hora LOCAL del atributo `Fecha` del XML como si fuera UTC. Medido en prod el
 *   2026-11-26: **2,232 de 2,232** recibidas desde octubre coinciden con el XML leídas en UTC y **0** leídas en hora
 *   de México (S.13 lo midió antes: 2,005 de 2,005).
 * - `descarga_masiva` guarda el instante real: se lee en hora de México.
 *
 * Leer todas en hora de México corre un día las de ContPAQi timbradas de 00:00 a 05:59. En el freno de la PUE
 * (`[PGP.225]`) eso pasaba **21 PUE de 2026 al mes anterior** (timbradas el día 1 de madrugada) y las habría
 * detenido por error. Una sola lectura para todos (ADR-056): S.13, el Calendario y los complementos la usan.
 *
 * ⚠️ Deuda con nombre: `SQL_PAGADAS_CANCELADAS` (`[PGP.178]`, `cfdi-factura.sql.ts`) todavía lee el día en hora de
 * México para sus ventanas de 45 y 120 días; cambiarlo mueve su cifra y va con su medición.
 */
export function sqlDiaDelCfdi(alias = 'c'): string {
  return `to_char(CASE WHEN ${alias}.source = 'descarga_masiva' THEN ${alias}.fecha AT TIME ZONE 'America/Mexico_City'
                       ELSE ${alias}.fecha AT TIME ZONE 'UTC' END, 'YYYY-MM-DD')`;
}

/**
 * **El IVA trasladado de un CFDI de `fiscal.cfdis`.** La descarga de ContPAQi lo trae resumido (`iva_trasladado`); la
 * descarga masiva guarda el nodo crudo del XML (`Traslados.Traslado`, un objeto o una lista): ahí es la suma de los
 * traslados del impuesto 002. Nunca `total_trasladados`, que incluye el IEPS. Sin ninguno de los dos, `NULL` (no
 * medido), nunca 0. Vive aquí desde `[CPAG.2]`: Finanzas la escribió para las facturas del SAT (`facturas-sat`) y
 * los complementos de pago, en Fiscal, la necesitaron igual.
 *
 * ⚠️ Deuda con nombre: `SQL_CFDIS_CANDIDATOS` (abajo, `[PGP.108]`) todavía lee sólo el resumen; cambiarlo mueve el IVA
 * que muestra el Calendario y va con su medición.
 */
export function sqlIvaDelCfdi(alias = 'c'): string {
  return `COALESCE(nullif(${alias}.impuestos ->> 'iva_trasladado', '')::float8,
  (SELECT sum(nullif(t ->> '@_Importe', '')::float8)
     FROM jsonb_array_elements(CASE jsonb_typeof(${alias}.impuestos #> '{Traslados,Traslado}')
                                 WHEN 'array' THEN ${alias}.impuestos #> '{Traslados,Traslado}'
                                 WHEN 'object' THEN jsonb_build_array(${alias}.impuestos #> '{Traslados,Traslado}')
                                 ELSE '[]'::jsonb END) t
    WHERE t ->> '@_Impuesto' = '002'))`;
}

/**
 * `[PGP.108]` Los CFDI recibidos tipo I, no cancelados, de esos RFC y alrededor de esas fechas: los candidatos de la
 * liga con el documento de Kepler (`cfdisDeFacturas`). El IVA y el IEPS salen del propio CFDI (`impuestos`), nunca se
 * calculan. Parámetros: `[tenant, rfcs (text[]), desde, hasta]`.
 */
export const SQL_CFDIS_CANDIDATOS = `
SELECT c.uuid::text AS uuid, upper(btrim(c.emisor_rfc)) AS emisor_rfc, c.total::float8 AS total,
       ${sqlDiaDelCfdi('c')} AS fecha,
       c.metodo_pago, c.forma_pago,
       c.estatus_sat, c.receptor_uso_cfdi, c.receptor_regimen, c.emisor_regimen,
       nullif(c.impuestos ->> 'iva_trasladado', '')::float8 AS iva,
       nullif(c.impuestos ->> 'ieps_trasladado', '')::float8 AS ieps,
       c.total_retenidos::float8 AS retenido
  FROM fiscal.cfdis c
 WHERE c.tenant_id = ? AND c.rol = 'recibidas' AND c.tipo_comprobante = 'I' AND c.estatus_sat <> 'cancelado'
   AND c.emisor_rfc = ANY(?::text[])
   AND c.fecha >= ?::date AND c.fecha < (?::date + 1)`;
