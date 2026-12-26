/**
 * `[PQ.203]` **Las entradas de una línea, leídas de Kepler por el ODS**, para que `comprar-a.ts` proponga a quién
 * comprarle y con qué costo. Sólo lectura.
 *
 * Trae las entradas de TODOS los productos de la línea, de cualquier proveedor: quien entregó no es la línea
 * (ése es el problema) y el costo se juzga por documento, no por renglón.
 *
 *  · Fuera los traspasos (`TI###`), las capturas que son copia de otra sucursal (`dup_of_sucursal`) y las internas: las que
 *    traen el RFC de la propia empresa (`fiscal.issuer_config`, el criterio de `entrada-interna.ts` de Finanzas) o un
 *    proveedor marcado `is_internal`. La carga inicial de una sucursal se captura a nombre propio y no es una compra. El RFC
 *    se busca también en la ficha del proveedor: hasta jul-2026 Kepler lo dejaba vacío en la entrada.
 *  · Lee `kdm1`/`kdm2` y no las vistas `analytics.erp_goods_receipt*`, que no usan el índice por documento y tardaban
 *    diez veces más. El criterio es el mismo: `test-newdb-comprar-a.js` compara las dos lecturas.
 *  · Un producto repetido en el documento se suma. El costo es el promedio de los renglones que TRAEN costo: uno
 *    de regalo en cero no lo abarata.
 *  · `nombre_hoy` sale de la MISMA sucursal de la entrada: así se ve si la clave cambió de dueño (D66).
 */
import type { Knex } from 'knex';
import type { EntradaDeProducto } from './comprar-a';

/** Hasta dónde se busca quién entregó. Lo más viejo cuenta como «sin entradas». */
export const DIAS_DE_HISTORIA = 365;

const SQL = `
WITH prod AS MATERIALIZED (
  SELECT p.id, btrim(p.sku) AS sku
    FROM catalog.products p
   WHERE p.tenant_id = :t AND p.supplier_id = ANY(:lineas) AND p.deleted_at IS NULL
), interno AS MATERIALIZED (
  SELECT DISTINCT btrim(s.code) AS code FROM catalog.suppliers s
   WHERE s.tenant_id = :t AND s.is_internal AND s.deleted_at IS NULL
), propio AS MATERIALIZED (
  SELECT upper(btrim(i.rfc)) AS rfc FROM fiscal.issuer_config i WHERE i.tenant_id = :t AND i.active AND i.rfc IS NOT NULL
), nombre AS MATERIALIZED (
  SELECT DISTINCT ON (k.sucursal, btrim(k.c2)) k.sucursal, btrim(k.c2) AS code, NULLIF(btrim(k.c3), '') AS nombre,
         upper(btrim(k.c10)) AS rfc
    FROM kepler_ods.kdxd k ORDER BY k.sucursal, btrim(k.c2), k.c1
), lin AS MATERIALIZED (
  SELECT prod.id AS product_id, l.sucursal, l.c1, l.c4, l.c5, l.c6,
         round(COALESCE(NULLIF(regexp_replace(l.c9::text, '[^0-9.-]', '', 'g'), '')::numeric, 0), 4) AS cantidad,
         round(COALESCE(NULLIF(regexp_replace(l.c12::text, '[^0-9.-]', '', 'g'), '')::numeric, 0), 4) AS costo
    FROM prod
    JOIN kepler_ods.kdm2 l ON btrim(l.c8) = prod.sku AND l.c2 = 'X' AND l.c3 = 'A' AND l.c4 = 20
), ren AS (
  SELECT lin.product_id, d.sucursal, btrim(d.c6) AS folio, d.c9::date AS fecha,
         btrim(d.c10) AS supplier_code, NULLIF(btrim(d.c32), '') AS supplier_name,
         sum(lin.cantidad) AS cantidad,
         sum(lin.cantidad * lin.costo) FILTER (WHERE lin.costo > 0)
           / NULLIF(sum(lin.cantidad) FILTER (WHERE lin.costo > 0), 0) AS costo_base
    FROM lin
    JOIN kepler_ods.kdm1 d ON d.sucursal = lin.sucursal AND d.c1 = lin.c1 AND d.c2 = 'X' AND d.c3 = 'A'
                          AND d.c4 = lin.c4 AND d.c5 = lin.c5 AND d.c6 = lin.c6
   WHERE lin.cantidad > 0 AND btrim(d.c1) = d.sucursal AND btrim(COALESCE(d.c43, '')) <> 'C'
     AND d.c9::date > :hoy::date - :dias::int AND d.c9::date <= :hoy::date
     AND NULLIF(btrim(d.c10), '') IS NOT NULL AND d.c10 !~* '^ *TI[0-9]'
     AND NOT EXISTS (SELECT 1 FROM interno WHERE interno.code = btrim(d.c10))
     AND NOT EXISTS (SELECT 1 FROM propio WHERE propio.rfc = upper(btrim(d.c22)))
     AND NOT EXISTS (SELECT 1 FROM analytics.erp_goods_receipt_dedup dd
                      WHERE dd.tenant_id = :t AND d.sucursal = '00' AND dd.cedis_folio = btrim(d.c6)
                        AND dd.status IN ('auto', 'confirmado') AND dd.dup_of_sucursal IS NOT NULL)
   GROUP BY 1, 2, 3, 4, 5, 6
)
SELECT ren.product_id, ren.sucursal, ren.folio, to_char(ren.fecha, 'YYYY-MM-DD') AS fecha,
       ren.supplier_code, ren.supplier_name, nombre.nombre AS nombre_hoy,
       ren.cantidad, round(ren.costo_base, 4) AS costo_base
  FROM ren
  LEFT JOIN nombre ON nombre.sucursal = ren.sucursal AND nombre.code = ren.supplier_code
 WHERE NOT EXISTS (SELECT 1 FROM propio WHERE propio.rfc = nombre.rfc)`;

/**
 * @param lineas ids de `catalog.suppliers` de las líneas
 * @param hoy fecha de México, `YYYY-MM-DD`
 */
export async function entradasDeLineas(
  db: Knex | Knex.Transaction, tenantId: string, lineas: readonly string[], hoy: string,
): Promise<EntradaDeProducto[]> {
  if (!lineas.length) return [];
  const { rows } = await db.raw(SQL, { t: tenantId, lineas: [...lineas], hoy, dias: DIAS_DE_HISTORIA });
  return (rows as Array<Record<string, unknown>>).map((r) => ({
    product_id: String(r['product_id']), sucursal: String(r['sucursal']), folio: String(r['folio']), fecha: String(r['fecha']),
    supplier_code: String(r['supplier_code']),
    supplier_name: r['supplier_name'] == null ? null : String(r['supplier_name']),
    nombre_hoy: r['nombre_hoy'] == null ? null : String(r['nombre_hoy']),
    cantidad: Number(r['cantidad']), costo_base: r['costo_base'] == null ? null : Number(r['costo_base']),
  }));
}

/** Las líneas encendidas (D60). Sin ninguna, la mesa trabaja como siempre. */
export async function lineasEncendidas(db: Knex | Knex.Transaction, tenantId: string): Promise<string[]> {
  const { rows } = await db.raw(
    `SELECT supplier_id FROM commercial.purchase_open_supplier_lines WHERE tenant_id = ? AND disabled_at IS NULL`, [tenantId]);
  return (rows as Array<{ supplier_id: string }>).map((r) => r.supplier_id);
}
