/**
 * El cálculo de `commercial.customer_360` (Fase M, Sprint M.0; CT-C.1b; `[ALC.10.2g]`): un solo UPSERT por tenant,
 * o por un cliente si `porCliente` (dos parámetros: el id del cliente, dos veces).
 *
 * Vive aparte del servicio para que su prueba contra Postgres corra ESTE texto
 * (`database/tests/test-newdb-alc10-2g-customer-360-venta-erp.js`), no una copia.
 * `tenant_id` sale de `public.current_tenant_id()` y la RLS (WITH CHECK) lo valida.
 */
export const customer360UpsertSql = (porCliente: boolean): string => {
  const baseFilter = porCliente ? 'AND o.customer_id = ?' : '';
  const aggFilter = porCliente ? 'AND c.id = ?' : '';
  return `
      WITH order_days AS (
        SELECT DISTINCT o.customer_id,
          (o.created_at AT TIME ZONE 'America/Mexico_City')::date AS order_day
        FROM commercial.orders o
        WHERE o.status IN ('confirmed', 'fulfilled')
          AND o.deleted_at IS NULL
          ${baseFilter}
      ),
      gaps AS (
        SELECT customer_id,
          (order_day - LAG(order_day) OVER (
            PARTITION BY customer_id ORDER BY order_day
          ))::numeric AS gap_days
        FROM order_days
      ),
      cadence AS (
        SELECT customer_id,
          percentile_cont(0.5) WITHIN GROUP (ORDER BY gap_days) AS cadence_days
        FROM gaps
        WHERE gap_days IS NOT NULL
        GROUP BY customer_id
      ),
      agg AS (
        SELECT
          c.id AS customer_id,
          COUNT(o.id)::int AS orders_count,
          MIN(o.created_at) AS first_order_at,
          MAX(o.created_at) AS last_order_at,
          COUNT(o.id) FILTER (WHERE o.created_at >= NOW() - INTERVAL '90 days')::int AS frequency_90d,
          COALESCE(SUM(o.total) FILTER (WHERE o.created_at >= NOW() - INTERVAL '90 days'), 0)::numeric AS monetary_90d,
          COALESCE(AVG(o.total), 0)::numeric AS aov
        FROM commercial.customers c
        LEFT JOIN commercial.orders o
          ON o.customer_id = c.id
          AND o.status IN ('confirmed', 'fulfilled')
          AND o.deleted_at IS NULL
        WHERE c.deleted_at IS NULL
          ${aggFilter}
        GROUP BY c.id
      ),
      -- CT-C.1b: venta REAL del ERP por cliente; commercial.orders casi vacío en Mega Dulces, el ERP es la fuente.
      -- [ALC.10.2g] La ficha es 'K' + sucursal + '-' + clave, y la venta está guardada por la clave rellenada a
      -- 5 dígitos: cruzar por el código entero no encontraba a nadie (0 de 1,476 fichas K, medido el 2026-12-08).
      -- Se cruza por el puente de analytics.erp_customers ([ALC.10.2b]), que sólo existe si esa venta es de UNA
      -- clave, sólo si la clave es de UNA ficha y sólo si es UN cliente en todas sus sucursales (one_customer):
      -- la venta no dice sucursal, y la misma clave puede ser dos personas según la plaza.
      fichas_k AS (
        SELECT c.id AS customer_id, substring(c.code from 5) AS clave,
               count(*) OVER (PARTITION BY substring(c.code from 5)) AS fichas
        FROM commercial.customers c
        WHERE c.deleted_at IS NULL AND c.code ~ '^K[0-9]{2}-'
      ),
      cps_agg AS (
        SELECT f.customer_id,
               SUM(cps.revenue_90d)::numeric        AS erp_monetary_90d,
               MAX(cps.last_purchase_date)::timestamptz AS erp_last
        FROM fichas_k f
        JOIN analytics.erp_customers ec
          ON ec.tenant_id = public.current_tenant_id() AND ec.erp_code = f.clave AND ec.sales_code IS NOT NULL
         AND ec.one_customer
        JOIN analytics.customer_product_sales cps
          ON cps.tenant_id = public.current_tenant_id() AND cps.erp_code = ec.sales_code
        WHERE f.fichas = 1
        GROUP BY f.customer_id
      ),
      metrics AS (
        SELECT agg.*,
          cad.cadence_days,
          -- combina app (commercial.orders) + ERP (customer_product_sales); prefiere lo más reciente / la venta real.
          GREATEST(agg.last_order_at, ce.erp_last) AS combined_last,
          COALESCE(NULLIF(agg.monetary_90d, 0), ce.erp_monetary_90d, 0) AS combined_monetary,
          CASE WHEN GREATEST(agg.last_order_at, ce.erp_last) IS NULL THEN NULL
               ELSE EXTRACT(EPOCH FROM (NOW() - GREATEST(agg.last_order_at, ce.erp_last))) / 86400.0
          END AS recency_f
        FROM agg
        LEFT JOIN cadence cad ON cad.customer_id = agg.customer_id
        LEFT JOIN cps_agg ce ON ce.customer_id = agg.customer_id
      )
      INSERT INTO commercial.customer_360 (
        id, tenant_id, customer_id, orders_count, first_order_at, last_order_at,
        recency_days, frequency_90d, monetary_90d, aov, cadence_days,
        next_order_estimate, lifecycle_stage, computed_at, created_at, updated_at
      )
      SELECT
        gen_random_uuid(),
        public.current_tenant_id(),
        m.customer_id,
        m.orders_count,
        m.first_order_at,
        m.combined_last,
        CASE WHEN m.recency_f IS NULL THEN NULL ELSE FLOOR(m.recency_f)::int END,
        m.frequency_90d,
        ROUND(m.combined_monetary, 2),
        ROUND(m.aov, 2),
        ROUND(m.cadence_days::numeric, 2),
        CASE WHEN m.combined_last IS NOT NULL AND m.cadence_days IS NOT NULL
             THEN ((m.combined_last + (m.cadence_days || ' days')::interval) AT TIME ZONE 'America/Mexico_City')::date
             ELSE NULL
        END,
        CASE
          WHEN m.combined_last IS NULL THEN 'new'  -- CT-C.1b: sin actividad NI en app NI en ERP (no orders_count=0, que ahora incluye clientes ERP reales)
          WHEN m.first_order_at >= NOW() - INTERVAL '30 days' AND m.orders_count <= 2 THEN 'new'
          WHEN m.cadence_days IS NOT NULL THEN
            CASE
              WHEN m.recency_f <= m.cadence_days * 1.5 THEN 'active'
              WHEN m.recency_f <= m.cadence_days * 3 THEN 'at_risk'
              ELSE 'lost'
            END
          ELSE
            CASE
              WHEN m.recency_f <= 45 THEN 'active'
              WHEN m.recency_f <= 90 THEN 'at_risk'
              ELSE 'lost'
            END
        END,
        NOW(), NOW(), NOW()
      FROM metrics m
      ON CONFLICT (tenant_id, customer_id) DO UPDATE SET
        orders_count = EXCLUDED.orders_count,
        first_order_at = EXCLUDED.first_order_at,
        last_order_at = EXCLUDED.last_order_at,
        recency_days = EXCLUDED.recency_days,
        frequency_90d = EXCLUDED.frequency_90d,
        monetary_90d = EXCLUDED.monetary_90d,
        aov = EXCLUDED.aov,
        cadence_days = EXCLUDED.cadence_days,
        next_order_estimate = EXCLUDED.next_order_estimate,
        lifecycle_stage = EXCLUDED.lifecycle_stage,
        computed_at = NOW(),
        updated_at = NOW()
  `;
};
