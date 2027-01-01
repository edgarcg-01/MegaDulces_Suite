import { PATRON_DESCONTINUADO_PG } from '@megadulces/contracts';

/**
 * `[CPK.1.9.5]` Los productos con precio por revisar, leídos de Kepler por el ODS sin guardar nada (ficha §4.19 y D27):
 *  · «suelto»: algún precio de una unidad menor, normal o por volumen, está debajo de su mínimo contra la mayor;
 *  · «costo»: un costo del proveedor ya se vio en Kepler y dejó el precio sin terminar en .00 ni .50.
 *
 * La cuenta del mínimo es la de `cruzadosEntreUnidades` (`ficha-unica.armador.ts`), aquí por conjunto porque son todas las
 * fichas a la vez: en enteros, el porcentaje antes de redondear, y el mínimo más alto de las sucursales. Una prueba exige que
 * las dos den lo mismo. Un precio en $0 es un dato que falta: no cuenta.
 *
 * Sólo lo que se vendió en 30 días (la misma venta que Catálogo › Precios), sin descontinuados ni precios de un centavo.
 * ⚠️ Los parámetros van con CAST(:x AS tipo): `:x::tipo` knex lo lee como un identificador. Son: `pct` (null = la regla apagada), `redondeo`,
 * `tenant`, `descontinuado` y `tope`.
 */
export const PRECIOS_POR_REVISAR_SQL = `
WITH venta AS (
  SELECT a.sku, sum(a.venta_bruta) AS v
    FROM analytics.mv_kepler_standard_cost_activity a
   GROUP BY a.sku HAVING sum(a.venta_bruta) > 0
), ficha AS (
  SELECT i.sucursal AS s, i.c1 AS k, btrim(coalesce(i.c2, '')) AS d,
         nullif(upper(btrim(i.c11)), '') AS u1, nullif(upper(btrim(i.c80)), '') AS u2, nullif(upper(btrim(i.c83)), '') AS u3,
         round(coalesce(i.c81, 0)::numeric * 1000) AS f2, round(coalesce(i.c84, 0)::numeric * 1000) AS f3,
         round(coalesce(i.c90, 0)::numeric * 100) AS p1, round(coalesce(i.c91, 0)::numeric * 100) AS p2, round(coalesce(i.c92, 0)::numeric * 100) AS p3
    FROM kepler_ods.kdii i JOIN venta v ON v.sku = i.c1
   WHERE coalesce(i.c2, '') !~* :descontinuado
), unidad AS MATERIALIZED (
  SELECT f.s, f.k, x.p, x.u, x.f, x.c
    FROM ficha f
   CROSS JOIN LATERAL (VALUES (1, f.u1, 1000::numeric, f.p1), (2, f.u2, f.f2, f.p2), (3, f.u3, f.f3, f.p3)) x(p, u, f, c)
   WHERE f.u1 IS NOT NULL AND x.u IS NOT NULL AND x.f > 0 AND f.p1 <> 1
     AND (x.p = 1 OR (x.p = 2 AND f.u2 <> f.u1) OR (x.p = 3 AND f.u3 <> f.u1 AND f.u3 IS DISTINCT FROM f.u2))
), par AS (
  SELECT s, k, u, f, lead(u) OVER w AS mu, lead(f) OVER w AS mf, lead(c) OVER w AS mc
    FROM unidad WINDOW w AS (PARTITION BY s, k ORDER BY p)
), piso AS (
  SELECT s, k, u, mu, mc * f / mf / 100 AS por_mayor,
         div(mc * f * (100000 + round(CAST(:pct AS numeric) * 1000)) + mf * 100000 - 1, mf * 100000) AS minimo
    FROM par WHERE mu IS NOT NULL AND mc > 0 AND CAST(:pct AS numeric) IS NOT NULL
), red AS (
  SELECT DISTINCT ON (k, u) k, u, mu, minimo, round(por_mayor, 2) AS por_mayor FROM piso ORDER BY k, u, minimo DESC, s
), precio AS (
  SELECT x.s, x.k, x.u, NULL::numeric AS desde, x.c FROM unidad x
  UNION ALL
  SELECT t.sucursal, t.c1, upper(btrim(t.c2)), t.c4::numeric, round(coalesce(t.c7, 0)::numeric * 100)
    FROM kepler_ods.kdpv_prod_util t JOIN unidad x ON x.s = t.sucursal AND x.k = t.c1 AND x.u = upper(btrim(t.c2))
), abajo AS (
  SELECT p.k, p.u, p.desde, min(p.c) AS c, r.mu, r.minimo, r.por_mayor, array_agg(DISTINCT p.s ORDER BY p.s) AS bases
    FROM precio p JOIN red r ON r.k = p.k AND r.u = p.u
   WHERE p.c > 0 AND p.c < r.minimo
   GROUP BY p.k, p.u, p.desde, r.mu, r.minimo, r.por_mayor
), suelto AS (
  SELECT DISTINCT ON (k) k, u, desde, c, mu, minimo, por_mayor,
         count(*) OVER (PARTITION BY k) AS cuantos
    FROM abajo ORDER BY k, minimo / c DESC, u, desde NULLS FIRST
), donde AS (
  SELECT a.k, array_agg(DISTINCT b.s ORDER BY b.s) AS bases FROM abajo a CROSS JOIN LATERAL unnest(a.bases) b(s) GROUP BY a.k
), costo AS (
  SELECT c.product_code AS k, max(c.captured_at) AS visto
    FROM commercial.product_price_changes c
   WHERE c.tenant_id = CAST(:tenant AS uuid) AND c.kind = 'supplier_cost' AND c.status = 'captured' AND CAST(:redondeo AS boolean)
     AND NOT EXISTS (SELECT 1 FROM commercial.product_price_changes h
                      WHERE h.tenant_id = c.tenant_id AND h.product_code = c.product_code AND h.kind = 'price_sheet'
                        AND h.status = 'captured' AND h.captured_at >= c.captured_at)
   GROUP BY c.product_code
), sin_redondeo AS (
  SELECT c.k, c.visto FROM costo c
   WHERE EXISTS (SELECT 1 FROM precio p WHERE p.k = c.k AND p.c > 0 AND mod(p.c, 50) <> 0)
), nombre AS (
  SELECT DISTINCT ON (k) k, d FROM ficha ORDER BY k, s
), lista AS (
  SELECT coalesce(s.k, r.k) AS k, s.u, s.desde, s.c, s.mu, s.minimo, s.por_mayor, coalesce(s.cuantos, 0) AS cuantos, d.bases, r.visto
    FROM suelto s FULL JOIN sin_redondeo r ON r.k = s.k LEFT JOIN donde d ON d.k = s.k
)
SELECT l.k, n.d, v.v::text AS venta, l.u, l.desde::text AS desde, (l.c / 100)::numeric(14,2)::text AS precio, l.mu,
       (l.minimo / 100)::numeric(14,2)::text AS minimo, l.por_mayor::text AS por_mayor, l.cuantos::int AS cuantos, l.bases, l.visto,
       a.id AS cambio, a.number AS numero, a.status AS estado,
       count(*) OVER ()::int AS total, count(l.u) OVER ()::int AS sueltos, count(l.visto) OVER ()::int AS costos
  FROM lista l
  JOIN venta v ON v.sku = l.k
  JOIN nombre n ON n.k = l.k
  LEFT JOIN LATERAL (SELECT c.id, c.number, c.status FROM commercial.product_price_changes c
                      WHERE c.tenant_id = CAST(:tenant AS uuid) AND c.product_code = l.k AND c.status IN ('proposed', 'approved') LIMIT 1) a ON true
 ORDER BY v.v DESC, l.k
 LIMIT :tope
`;

/** Lo que se le pasa siempre igual. */
export const DESCONTINUADO = PATRON_DESCONTINUADO_PG;
