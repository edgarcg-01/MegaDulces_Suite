/* eslint-disable no-console */
/**
 * RA-PRO.31 — Refresca analytics.replenishment_plan (fact del pedido, almacén × producto).
 *
 * Materializa UNA VEZ las primitivas que /compras/pedido recomputaba en cada carga ×3 endpoints:
 * ratio de canal (scan sales_daily 90d), demanda 30d, existencia, tránsito, econ (suf/bf/uxc/costo),
 * topología y demanda efectiva (sucursal=propia; CEDIS=Σ hijos). Product_id ya CANÓNICO (aliases
 * plegados). Sin Kepler → corre directo contra la DB nueva (Railway o local).
 * Lo dispara el runner on-prem (nightly + ciclo stock-live), igual que import-demand-clean.
 *
 * Refresco IDEMPOTENTE sin churn: staging TEMP → UPSERT que solo escribe filas cambiadas
 * (IS DISTINCT FROM) → DELETE solo de lo que ya no viene. Antes hacía DELETE-all+INSERT
 * (reescribía toda la tabla cada 15-30 min); ese churn era costo Railway (WAL/bloat/autovacuum).
 *
 *   DATABASE_URL_NEW=…   node database/importers/kepler/import-replenishment-plan.js          # dry-run
 *   DST_URL=…railway     node database/importers/kepler/import-replenishment-plan.js --apply  # commit
 */

const { Client } = require('pg');
const hb = require('../lib/cron-heartbeat');

const M = '00000000-0000-0000-0000-00000000d01c';
const DST = process.env.DST_URL || process.env.DATABASE_URL_NEW || (() => { throw new Error('falta la URL de la DB destino: exporta DATABASE_URL_NEW — la copia local :5433/postgres_platform fue PURGADA 2026-09-08 (ver reference_prod_db_connection_topology)'); })();
const APPLY = process.argv.includes('--apply');

// ── `[RA-PERF.8]` LATIDO: cuándo quedó VERIFICADO el fact que publica /compras/pedido ──────────
// Este fact no tenía latido. La pantalla mostraba una píldora `measures="fetch"` ("cargado hace
// N"), que es la edad de la CONSULTA, no la del dato, y no había de dónde sacar la del dato:
//   · `replenishment_plan.computed_at` NO sirve. El UPSERT de abajo es sin churn
//     (`WHERE … IS DISTINCT FROM …`), así que esa columna dice **cuándo cambió esa fila**, no
//     cuándo se verificó. Medido en prod el 2026-10-07: 415 sellos distintos repartidos en 34
//     días, y el 31.5 % de las filas con más de un día — todas correctas, simplemente quietas.
//     Un `max()` diría "4 minutos" y un `min()` diría "34 días"; las dos serían mentira.
//   · El latido del CARRIL (`feed_stock`) tampoco alcanza: `run-prod-feeds.js` reporta `ok`
//     salvo que fallen TODOS sus pasos, así que un fallo de ESTE paso sale en verde.
// Por eso la llave es propia del importer: lo que late es la ENTREGA de este fact (ADR-053).
//
// ⚠️ La llave es parametrizable y NO por capricho: la PK de `analytics.cron_runs` es
// `(tenant_id, job_key)` sin host, y a este importer lo corren DOS carriles (`stock` @15 min y
// `nightly`). Dos emisores sobre una llave se pisan el renglón y `hb.begin()` cierra como ERROR
// la corrida que encuentre `running` → falsos "no reportó cierre". Es la misma trampa, con la
// misma solución, que `SALES_FACT_HB_KEY` en `import-sales-fact.js` (ahí: 304 falsos en 7 días).
const HB_ARG = process.argv.find((a) => a.startsWith('--hb='));
const HB_SUFIJO = HB_ARG ? HB_ARG.slice(5) : (process.env.RPLAN_HB_SUFIJO || '');
const HB_KEY = 'fact_replenishment_plan' + (HB_SUFIJO ? '_' + HB_SUFIJO : '');
const HB_LABEL = `Fact del pedido (replenishment_plan${HB_SUFIJO ? ', ' + HB_SUFIJO : ''})`;

// RA-PRO.38: el factor de caja ya NO se resuelve aquí. Viene del RESOLVEDOR CANÓNICO
// `analytics.v_product_box_factor` (override > c84 Kepler > etiquetera > factor_sale, con
// guarda anti-pallet) — la MISMA fuente que lee sell-out. uxc = box_factor de la vista.
const uxc = `GREATEST(COALESCE(kbf.bf, 1), 1)`;

// [PQ.200] GRANEL CON LA CAJA DE KEPLER. Los ajustes granel del 2026-07-28 (nota auto-seed KG) guardan en
// pieces_per_unit los kg de la CAJA y box_factor = 1. El renglón quedaba con caja 1 (u. única)
// aunque Kepler tuviera la caja (BTO x24 en el 94203): la mesa levantaba el traspaso en la unidad
// base x1 y el servidor rechazaba el lote entero (no_cuadra). Aquí la caja pasa a ser la de Kepler
// y el factor se reparte, suf = kg de la caja / caja, así que suf x bf (el divisor de la demanda)
// no cambia y la cantidad pedida tampoco. Medido en prod el 2026-12-22, sólo lectura: caen 12
// ajustes y ningún otro. Testigo, precio por unidad de la Suite contra el de la unidad base de
// Kepler en 60 días: 4.000 en el 94203, o sea 0.25 kg por bolsa = 6 / 24.
const GRANEL_CAJA_KEPLER = `(uov.sold_as = 'granel' AND uov.pieces_per_unit > 0 AND COALESCE(uov.box_factor, 1) <= 1 AND ${uxc} > 1)`;
// Un ajuste con suf explícito se respeta tal cual, también debajo de 1 (kg por bolsa de 250 g =
// 0.25): el GREATEST(..., 1) de antes lo subía a 1 y pedía 4 veces menos. Sin ajuste, igual que antes.
const SUF_ECON = `(CASE WHEN ${GRANEL_CAJA_KEPLER} THEN uov.pieces_per_unit / ${uxc}
                       WHEN uov.pieces_per_unit > 0 THEN uov.pieces_per_unit
                       ELSE GREATEST(CASE WHEN ${uxc} <= 1 AND ur.ratio >= 3 THEN ur.ratio ELSE 1 END, 1) END)`;
const BF_ECON = `(CASE WHEN ${GRANEL_CAJA_KEPLER} THEN ${uxc}
                      ELSE GREATEST(COALESCE(uov.box_factor, CASE WHEN ${uxc} <= 1 AND ur.ratio >= 3 THEN 1 ELSE ${uxc} END), 1) END)`;

const urBody = `SELECT z.product_id,
    (sum(z.rev) FILTER (WHERE z.ch='mayoreo')/NULLIF(sum(z.u) FILTER (WHERE z.ch='mayoreo'),0))
    / NULLIF(sum(z.rev) FILTER (WHERE z.ch='retail')/NULLIF(sum(z.u) FILTER (WHERE z.ch='retail'),0),0) AS ratio
  FROM (SELECT sd.product_id,
               CASE WHEN w.code LIKE 'MD-%' THEN 'mayoreo' WHEN w.code ~ '^[0-9]+$' AND w.code<>'00' THEN 'retail' ELSE 'other' END AS ch,
               sum(sd.units) u, sum(sd.revenue) rev
          FROM analytics.sales_daily sd
          JOIN commercial.warehouses w ON w.id=sd.warehouse_id AND w.tenant_id=sd.tenant_id
         WHERE sd.tenant_id=$1 AND sd.sale_date >= now() - interval '90 days' AND sd.units>0 AND sd.revenue>0
         GROUP BY sd.product_id, ch) z
  GROUP BY z.product_id`;

// TRÁNSITO (OC a recibir) — DERIVADO del ODS acá mismo, sin importer ni tabla intermedia.
// Cadena Kepler: OC `X-A-35` sin orden de entrada `X-A-40` aguas abajo vía su vale `X-A-37`
// (back-pointer c37=grupo / c39=folio). Ventana de 120 d: una OC abierta es reciente, y sin el
// filtro el NOT EXISTS correlacionado barre todo el histórico de kdm1.
//
// ⚠ UNIDAD: `kdm2.c9` viene en la unidad de `c11` — PAQ/PZA/KG/CJA mezcladas en la MISMA OC — y el
// NOMBRE de la unidad no sirve para convertir (en la sucursal 03 las líneas 'PZA' traen ratio de
// costo 13.5: son cajas). RA-PRO.43: la línea trae su PROPIA conversión declarada (`c58` = unidades
// de la línea por caja, `c55` = unidad de caja, `c57` = costo de esa caja; verificado `c12 × c58 =
// c57` exacto), y ésa manda cuando el costo de caja del documento cuadra con el nuestro. Si no
// cuadra —o el documento no la trae— se cae al fallback que infiere por costo. A/B sobre las 2,558
// líneas abiertas: 84.4 % usan el factor declarado y sólo 5 líneas cambian ($3.1k sobre $21.3M), o
// sea el dato confirma la heurística; se prefiere igual porque declarado > inferido.
// `t` sale en CAJAS, con los MISMOS factores que el resto del fact (`econ`) — la conversión
// ocurre UNA sola vez, acá.
//
// Esto reemplazó a `import-in-transit.js` + `analytics.purchase_in_transit` (2026-08-28): mientras
// fueron un importer y una tabla aparte, el rename `qty_in_transit` → `transit_cajas` se comió la
// conversión y el motor restaba ~bf veces de más. Ver GOTCHAS §25.
const IN_TRANSIT_DAYS = Math.max(1, Number(process.env.IN_TRANSIT_DAYS) || 120);

// `[CANON.5.8]` VELOCIDAD DE COMPRA, derivada aquí en vez de leerse de `analytics.purchase_velocity`.
// Era su ÚNICO lector, y la tabla la llenaba `import-purchase-velocity.js` una vez por noche: el
// plan del carril `stock` (cada 15 min) usaba la velocidad congelada a las 03:00. Mismo cálculo y
// mismo redondeo que aquel importer (entrada X-A-40 de `analytics.stock_movements`, ventana
// RA_PV_WINDOW_DAYS). Medido 2026-11-05: 6,857 de 7,011 iguales a la tabla; las 154 restantes son
// compras posteriores a las 03:00. ~275 ms. La tabla queda sin escritor (borrarla es D2).
const PV_WINDOW_DAYS = Math.max(1, Number(process.env.RA_PV_WINDOW_DAYS) || 90);
const purchaseVelocity = `(
  SELECT $1::uuid AS tenant_id, x.warehouse_id, x.product_id,
         round(x.qty_win / ${PV_WINDOW_DAYS}::numeric, 4) AS daily_rate,
         round(x.qty_win, 2) AS qty_90d,
         COALESCE(round(x.amt_win / NULLIF(x.qty_win, 0), 4), 0) AS real_unit_cost,
         x.order_days::int AS order_days, x.last_purchase   -- int, como la columna de la tabla
    FROM (SELECT m.warehouse_id, m.product_id,
                 SUM(m.qty) AS qty_win,
                 SUM(COALESCE(m.amount, m.qty * m.unit_cost)) AS amt_win,
                 COUNT(DISTINCT m.doc_date::date) AS order_days,
                 MAX(m.doc_date::date) AS last_purchase
            FROM analytics.stock_movements m
           WHERE m.tenant_id = $1
             AND m.movement_kind = 'entrada' AND m.genero = 'X' AND m.doc_type = '40'
             AND m.doc_date >= current_date - ${PV_WINDOW_DAYS}
             AND m.qty > 0
             AND m.product_id IS NOT NULL AND m.warehouse_id IS NOT NULL
           GROUP BY m.warehouse_id, m.product_id
          HAVING SUM(m.qty) > 0) x)`;

// RA-PRO.45 — NO TODO EL TRÁNSITO LLEGA. En Kepler la OC `X-A-35` se captura CUANDO SE RECIBE
// (81% de las del CEDIS y 95–100% de las de sucursal cierran el MISMO día), así que una OC que
// sigue abierta no es "el pipeline normal": es un documento estancado. Medido 2026-08-29 sobre las
// OCs de hace 180–400 d (ya todas resueltas, sin censura): de las que seguían abiertas al día 45
// sólo el 13.6% terminó recibiéndose. Restar el 100% de esas OCs sobrecreditaba $10.4M de $20.3M
// (51%) y dejaba 420 filas producto×almacén en piso CERO sin pedir. Ver reporte del 2026-08-29.
//
// En vez de un tope de antigüedad arbitrario, el motor pesa cada OC por P(llega | edad) — y esa
// curva se DERIVA del propio ODS cada corrida (cero captura manual, misma tesis que el lead time
// y la estación). Monótona no creciente por construcción; si un bucket no junta muestra (n<25)
// cae a la curva medida. Se guardan las dos cantidades: `t` = lo que dicen los papeles (lo que ve
// el comprador en la columna "En camino") y `te` = lo que el motor descuenta de verdad.
const SURV_MIN_N = 25;
// ⚠ MATERIALIZED en las dos: sin eso el planner las inlinea y re-evalúa `surv_raw` (2 s, barrido de
// 220 días de OCs con subconsulta correlacionada) POR CADA línea de OC del tránsito — la corrida
// pasó de 30 s a >15 min. Con MATERIALIZED se calcula una vez y el join contra 8 filas es gratis.
// RA-PRO.45.1 — FECHA DE ENTRADA por OC. Es el ÚNICO decode de la cadena que queda escrito a mano,
// y a propósito: `analytics.erp_purchase_orders` expone `cerrada` (booleano) pero NO la fecha,
// porque exponerla como columna de la vista costaba 213 s (un min() no corta al primer match como
// el EXISTS). Acá el barrido está acotado a la ventana histórica y corre UNA vez por corrida.
// De este CTE salen las DOS señales que necesitan la fecha: la curva y el lead time.
const ocHist = `
  oc_hist AS MATERIALIZED (
    SELECT o.sucursal, o.c1 AS almacen, o.c6 AS folio, o.c9::date AS f_oc,
           COALESCE(o.c43, 'N') AS estatus,
           (SELECT min(oe.c9::date)
              FROM kepler_ods.kdm1 vale
              JOIN kepler_ods.kdm1 oe ON oe.sucursal=vale.sucursal AND oe.c1=vale.c1
                                     AND oe.c2='X' AND oe.c3='A' AND oe.c4='40'
                                     AND oe.c37='37' AND oe.c39=vale.c6
             WHERE vale.sucursal=o.sucursal AND vale.c1=o.c1 AND vale.c2='X' AND vale.c3='A'
               AND vale.c4='37' AND vale.c37='35' AND vale.c39=o.c6) AS f_ent
      FROM kepler_ods.kdm1 o
     WHERE o.sucursal=o.c1 AND o.c2='X' AND o.c3='A' AND o.c4='35'
       AND o.c9::date >= CURRENT_DATE - 400
  )`;

const survOds = `
  surv_raw AS MATERIALIZED (
    SELECT f_oc, f_ent FROM oc_hist
     WHERE estatus <> 'C'                                  -- las canceladas no son "no llegó"
       AND f_oc BETWEEN CURRENT_DATE - 400 AND CURRENT_DATE - 180
  ),
  surv AS MATERIALIZED (
    SELECT edad, n,
           min(p_raw) OVER (ORDER BY edad ROWS BETWEEN UNBOUNDED PRECEDING AND CURRENT ROW) AS p
      FROM (
        SELECT b.d AS edad,
               count(*) FILTER (WHERE s.f_ent IS NULL OR s.f_ent - s.f_oc > b.d) AS n,
               CASE WHEN count(*) FILTER (WHERE s.f_ent IS NULL OR s.f_ent - s.f_oc > b.d) >= ${SURV_MIN_N}
                    THEN count(*) FILTER (WHERE s.f_ent IS NOT NULL AND s.f_ent - s.f_oc > b.d)::numeric
                       / count(*) FILTER (WHERE s.f_ent IS NULL OR s.f_ent - s.f_oc > b.d)
                    ELSE (CASE b.d WHEN 0 THEN 0.85 WHEN 4 THEN 0.75 WHEN 8 THEN 0.60 WHEN 15 THEN 0.50
                                   WHEN 22 THEN 0.45 WHEN 31 THEN 0.25 WHEN 46 THEN 0.13 ELSE 0.10 END)::numeric
               END AS p_raw
          FROM surv_raw s
         CROSS JOIN (VALUES (0),(4),(8),(15),(22),(31),(46),(61)) b(d)
         GROUP BY b.d) z
  )`;
// Bucket de edad de una OC → arista de la curva. Se toma la arista INFERIOR (probabilidad al
// ENTRAR al bucket, la más alta del tramo): conservador, acredita de más antes que de menos.
const survBucket = (age) => `(CASE WHEN ${age} <= 3 THEN 0 WHEN ${age} <= 7 THEN 4 WHEN ${age} <= 14 THEN 8
                                   WHEN ${age} <= 21 THEN 15 WHEN ${age} <= 30 THEN 22 WHEN ${age} <= 45 THEN 31
                                   WHEN ${age} <= 60 THEN 46 ELSE 61 END)`;

const trOds = `
  ${survOds},
  -- MATERIALIZED: la vista trae un EXISTS por OC (la cadena). Sin la barrera el planner lo mete
  -- adentro del join con las líneas y lo evalúa una vez POR RENGLÓN. Acá se resuelve el conjunto
  -- de OC abiertas primero (~180 filas, 0.3 s) y el resto es un join contra folios.
  oc_open AS MATERIALIZED (
    SELECT sucursal, folio, dias_abierta
      FROM analytics.erp_purchase_orders
     WHERE doc_date >= CURRENT_DATE - ${IN_TRANSIT_DAYS}
       -- [PQ.112.10] «En camino» lo dice la vista, en UNA expresión (en_camino): sin orden de entrada
       -- VIVA, no cancelada en Kepler y, si Kepler la dio por F o R, con un vale vivo. Antes aquí iba
       -- NOT cerrada AND estatus NOT IN ('F','C','R'), que sacaba a la F/R con vale vivo aunque nadie
       -- hubiera capturado su orden de entrada (24 OC el 2026-12-14). El «fantasma» del 2026-08-29 que
       -- motivó ese filtro ya no resta: POLITICA_TRANSITO = 'ignorar' (transito.ts), sólo se muestra.
       AND en_camino
  ),
  tr_ln AS (
    SELECT w.id AS warehouse_id, COALESCE(al.canonical_product_id, e.product_id) AS product_id,
           (CASE
                 -- 1) FACTOR DECLARADO POR EL DOCUMENTO. La línea de la OC trae su propia
                 --    conversión (unidad_caja / unidades_por_caja / costo_caja, normalizadas en
                 --    analytics.erp_purchase_doc_lines desde c55/c58/c57). Se acepta sólo
                 --    si la caja del documento CUADRA con la nuestra por dinero (±15% de
                 --    real_cost × bf) — si el proveedor empaca distinto a como lo tenemos en
                 --    catálogo, el costo de caja no cuadra y no se usa (cae al fallback).
                 WHEN l.unidades_por_caja > 0
                      AND e.real_cost > 0
                      AND l.costo_caja > 0
                      AND abs(l.costo_caja - e.real_cost * e.bf) <= 0.15 * (e.real_cost * e.bf)
                   THEN l.cantidad / l.unidades_por_caja
                 -- 2) FALLBACK — inferir la unidad por costo (lo único que había antes de RA-PRO.43):
                 --    cantidad × costo_unitario es invariante a la unidad, así que
                 --    costo_unitario / costo_por_unidad_de_stock dice cuántas unidades de stock
                 --    trae la línea; ÷bf la lleva a cajas.
                 ELSE (l.cantidad * CASE
                         WHEN e.real_cost <= 0 OR l.costo_unitario <= 0 THEN 1
                         WHEN l.costo_unitario / e.real_cost < 1.5 THEN 1
                         ELSE LEAST(l.costo_unitario / e.real_cost, GREATEST(e.bf, 1)) END
                      ) / GREATEST(e.bf, 1)
               END) AS cj,
           sv.p AS w
      FROM oc_open oc
      JOIN analytics.erp_purchase_doc_lines l
        ON l.doctype='XA3501' AND l.sucursal=oc.sucursal AND l.folio=oc.folio
      JOIN commercial.warehouses w
        ON w.tenant_id=$1 AND w.deleted_at IS NULL AND COALESCE(w.kepler_code, w.code)=oc.sucursal
      JOIN econ e ON e.sku = l.sku
      LEFT JOIN commercial.product_aliases al
        ON al.tenant_id=$1 AND al.alias_product_id=e.product_id AND al.deleted_at IS NULL
      JOIN surv sv ON sv.edad = ${survBucket('oc.dias_abierta')}
     WHERE l.cantidad > 0
  ),
  tr AS (
    SELECT warehouse_id, product_id, sum(cj) AS t, sum(cj * w) AS te
      FROM tr_ln GROUP BY 1, 2)`;
// Sin ODS (dev local sin réplica) el fact se arma igual, con tránsito 0 — no revienta.
const trEmpty = `tr AS (SELECT NULL::uuid AS warehouse_id, NULL::uuid AS product_id,
                              0::numeric AS t, 0::numeric AS te WHERE false)`;

// LEAD TIME PROVEEDOR — DERIVADO del ODS (RA-PRO.41, cero captura manual). Kepler captura la cadena
// de un jalón (84% de las OCs cierran el MISMO día → lag 0, sin señal); la señal real vive en el
// ~16% de OCs capturadas ANTES de recibir: mediana del lag OC(X-A-35)→entrada(X-A-40) por proveedor
// (n≥5; medido: mediana global 4d, p90 8d, 108 proveedores con señal). El fallback global viene en
// la fila `supplier_id IS NULL`; el motor remata con COALESCE(..., 4).
// RA-PRO.45.1: reusa `oc_hist` (la fecha de entrada ya está resuelta ahí) en vez de repetir el
// barrido de la cadena. Antes esta consulta era la TERCERA copia del mismo decode.
const leadOds = `
  lead_raw AS (
    SELECT DISTINCT p.supplier_id, o.sucursal, o.folio, (o.f_ent - o.f_oc) AS d
      FROM oc_hist o
      JOIN analytics.erp_purchase_doc_lines l
        ON l.doctype='XA3501' AND l.sucursal=o.sucursal AND l.folio=btrim(o.folio)
      JOIN catalog.products p ON p.tenant_id=$1 AND p.sku=l.sku AND p.supplier_id IS NOT NULL
     WHERE o.f_oc >= CURRENT_DATE - 240 AND o.f_ent > o.f_oc
  ),
  lead AS (
    SELECT supplier_id, percentile_cont(0.5) WITHIN GROUP (ORDER BY d) AS lead_d
      FROM lead_raw GROUP BY supplier_id HAVING count(*) >= 5
    UNION ALL
    SELECT NULL, percentile_cont(0.5) WITHIN GROUP (ORDER BY d) FROM lead_raw
  )`;
const leadEmpty = `lead AS (SELECT NULL::uuid AS supplier_id, NULL::numeric AS lead_d WHERE false)`;
const histEmpty = `oc_hist AS (SELECT NULL::text AS sucursal, NULL::text AS almacen, NULL::text AS folio,
                                     NULL::date AS f_oc, NULL::text AS estatus, NULL::date AS f_ent WHERE false)`;

// ÍNDICE ESTACIONAL (RA-PRO.41) — razón desestacionalizar→re-estacionalizar por producto (grano RED):
//   season_ratio = idx(próximos 30 días) / idx(últimos 30 días)
// El trailing-30d que usa el motor YA trae la estación del mes que pasó; multiplicar por el índice del
// horizonte SIN dividir por el del trailing duplica la estación (backtest: enero quedaba +35% en vez
// de −5%). Construcción: revenue mensual normalizado DENTRO de cada año (mata la deriva de crecimiento
// 2026>2025), jerárquico SKU→categoría→global con shrinkage n/(n+1) por años observados, mezcla de
// meses del horizonte ponderada por días, banda muerta 0.85–1.15 → 1 (los meses planos no se tocan),
// cap [0.5, 2.0]. Backtest ene–ago 2026: bias enero +39.6% → −4.7%; |bias| medio 9.4% → 5.0%.
const seasonCte = `
  hist AS (
    SELECT sd.product_id, p.category_id, extract(month from sd.sale_date)::int mes,
           extract(year from sd.sale_date)::int anio, sum(sd.revenue) rev
      FROM analytics.sales_daily sd
      JOIN catalog.products p ON p.id=sd.product_id AND p.tenant_id=sd.tenant_id
     WHERE sd.tenant_id=$1 AND sd.sale_date >= '2025-01-01' AND sd.sale_date < date_trunc('month', CURRENT_DATE)
     GROUP BY 1,2,3,4),
  gy  AS (SELECT anio, mes, sum(rev) rev_mes FROM hist GROUP BY 1,2),
  gyn AS (SELECT anio, avg(rev_mes) prom FROM gy GROUP BY 1),
  gidx AS (SELECT gy.mes, count(*) n, avg(gy.rev_mes / NULLIF(gyn.prom,0)) idx
             FROM gy JOIN gyn ON gyn.anio=gy.anio GROUP BY gy.mes),
  cy  AS (SELECT category_id, anio, mes, sum(rev) rev_mes FROM hist GROUP BY 1,2,3),
  cyn AS (SELECT category_id, anio, avg(rev_mes) prom FROM cy GROUP BY 1,2),
  cidx AS (SELECT cy.category_id, cy.mes, count(*) n, avg(cy.rev_mes / NULLIF(cyn.prom,0)) raw
             FROM cy JOIN cyn ON cyn.category_id=cy.category_id AND cyn.anio=cy.anio
            GROUP BY cy.category_id, cy.mes),
  sy  AS (SELECT product_id, anio, mes, sum(rev) rev_mes FROM hist GROUP BY 1,2,3 HAVING sum(rev) > 500),
  syn AS (SELECT product_id, anio, avg(rev_mes) prom FROM sy GROUP BY 1,2),
  sidx_m AS (SELECT sy.product_id, sy.mes, count(*) n, avg(sy.rev_mes / NULLIF(syn.prom,0)) raw
               FROM sy JOIN syn ON syn.product_id=sy.product_id AND syn.anio=sy.anio
              GROUP BY sy.product_id, sy.mes),
  mdays AS (  -- mezcla de meses de cada ventana de 30 días, ponderada por días calendario
    SELECT 'next' lado, extract(month from d)::int mes, count(*)/30.0 w
      FROM generate_series(CURRENT_DATE, CURRENT_DATE + 29, interval '1 day') d GROUP BY 2
    UNION ALL
    SELECT 'prev', extract(month from d)::int, count(*)/30.0
      FROM generate_series(CURRENT_DATE - 30, CURRENT_DATE - 1, interval '1 day') d GROUP BY 2),
  sprod AS (SELECT DISTINCT product_id, category_id FROM hist),
  slvl AS (  -- índice por (producto, lado): Σ w_mes × idx_jerárquico(mes)
    SELECT pr.product_id, md.lado,
           sum(md.w * COALESCE(
             (s.n::numeric/(s.n+1))*s.raw + (1-s.n::numeric/(s.n+1))*COALESCE((c.n::numeric/(c.n+1))*c.raw+(1-c.n::numeric/(c.n+1))*g.idx, g.idx, 1),
             (c.n::numeric/(c.n+1))*c.raw + (1-c.n::numeric/(c.n+1))*g.idx,
             g.idx, 1)) idx,
           (array_agg(CASE WHEN s.raw IS NOT NULL THEN 'sku' WHEN c.raw IS NOT NULL THEN 'cat' ELSE 'global' END ORDER BY md.w DESC))[1] src
      FROM sprod pr
     CROSS JOIN mdays md
      LEFT JOIN gidx g   ON g.mes=md.mes
      LEFT JOIN cidx c   ON c.category_id=pr.category_id AND c.mes=md.mes
      LEFT JOIN sidx_m s ON s.product_id=pr.product_id AND s.mes=md.mes
     GROUP BY pr.product_id, md.lado),
  season AS (
    SELECT n.product_id,
           CASE WHEN n.idx/NULLIF(p.idx,0) BETWEEN 0.85 AND 1.15 THEN 1
                ELSE LEAST(2.0, GREATEST(0.5, n.idx/NULLIF(p.idx,0))) END AS season_ratio,
           n.src AS season_src
      FROM slvl n JOIN slvl p ON p.product_id=n.product_id AND p.lado='prev'
     WHERE n.lado='next')`;

// COLCHÓN POR CUANTILES (RA-PRO.41) — robusto a la intermitencia. El 77% de los pares SKU×almacén
// venden <1/3 de los días → el CV clásico no discrimina (89% caía en clase Z y todo recibía el mismo
// 20%). En su lugar: sumas rodantes de 4 semanas (26 semanas, grano RED — la compra es de red) y el
// colchón = cuánto se aparta el cuantil de la media, por clase ABC (Pareto revenue 90d):
//   A → p90 cap 50% · B → p80 cap 35% · C → p70 cap 25%   (medido: A mediana 29%, C promedio 18% —
// más protección donde se pierde venta, menos capital muerto en la cola). NULL si <8 semanas con venta.
const safetyCte = `
  swk AS (SELECT product_id, date_trunc('week', sale_date)::date w, sum(revenue) rev
            FROM analytics.sales_daily
           WHERE tenant_id=$1 AND sale_date >= date_trunc('week', CURRENT_DATE) - interval '26 weeks'
             AND sale_date < date_trunc('week', CURRENT_DATE)
           GROUP BY 1,2),
  sgrid AS (SELECT p.product_id, g.w::date w
              FROM (SELECT DISTINCT product_id FROM swk) p
             CROSS JOIN generate_series(date_trunc('week', CURRENT_DATE) - interval '26 weeks',
                                        date_trunc('week', CURRENT_DATE) - interval '1 week', interval '1 week') g(w)),
  sfill AS (SELECT g.product_id, g.w, COALESCE(swk.rev,0) rev,
                   count(*) FILTER (WHERE swk.rev > 0) OVER (PARTITION BY g.product_id) wv
              FROM sgrid g LEFT JOIN swk ON swk.product_id=g.product_id AND swk.w=g.w),
  sroll AS (SELECT product_id, wv,
                   sum(rev) OVER (PARTITION BY product_id ORDER BY w ROWS BETWEEN 3 PRECEDING AND CURRENT ROW) s4,
                   row_number() OVER (PARTITION BY product_id ORDER BY w) rn
              FROM sfill),
  sq AS (SELECT product_id, max(wv) wv,
                percentile_cont(0.90) WITHIN GROUP (ORDER BY s4) p90,
                percentile_cont(0.80) WITHIN GROUP (ORDER BY s4) p80,
                percentile_cont(0.70) WITHIN GROUP (ORDER BY s4) p70,
                avg(s4) mean4
           FROM sroll WHERE rn >= 4 GROUP BY product_id),
  sabc AS (SELECT product_id, CASE WHEN pct <= 0.80 THEN 'A' WHEN pct <= 0.95 THEN 'B' ELSE 'C' END cls
             FROM (SELECT product_id, sum(r) OVER (ORDER BY r DESC)/NULLIF(sum(r) OVER (),0) pct
                     FROM (SELECT product_id, sum(revenue) r FROM analytics.sales_daily
                            WHERE tenant_id=$1 AND sale_date >= CURRENT_DATE - 90 GROUP BY 1) z0) z),
  saf AS (SELECT q.product_id,
                 CASE WHEN q.wv < 8 OR q.mean4 <= 0 THEN NULL
                      WHEN a.cls='A' THEN LEAST(0.50, GREATEST(0, q.p90/q.mean4 - 1))
                      WHEN a.cls='B' THEN LEAST(0.35, GREATEST(0, q.p80/q.mean4 - 1))
                      ELSE            LEAST(0.25, GREATEST(0, q.p70/q.mean4 - 1)) END AS safety_pct_q
            FROM sq q LEFT JOIN sabc a ON a.product_id=q.product_id)`;

// `hist` = oc_hist (la cadena OC→entrada resuelta una sola vez) o vacío si no hay ODS. Lo comparten
// la curva de supervivencia (dentro de `tr`) y el lead time, que antes lo derivaban por separado.
const cte = (hist, tr, lead) => `
  WITH ur AS (${urBody}),
  ${hist},
  ${seasonCte},
  ${safetyCte},
  ${lead},
  -- RUTAS → SUCURSAL MADRE (RA-PRO.41): la camioneta vende de su carga y se rellena de SU sucursal,
  -- así que su demanda ES demanda de la sucursal (11% de la red). Antes cada RUTA-* generaba filas
  -- propias de "comprar" (nadie compra para una camioneta) y en la vista por-sucursal se PERDÍAN
  -- (filtro de stock>0). El mapeo se DERIVA del rollup de ventas por ruta: WIN-<n> vive bajo la
  -- sucursal que la reporta (moda por revenue) — 21-28→01 · 501-505→06 · 321/322→MD-32. Cero manual.
  rmap AS (
    SELECT route_wh, home_wh FROM (
      SELECT rw.id route_wh, m.warehouse_id home_wh,
             row_number() OVER (PARTITION BY rw.id ORDER BY sum(m.revenue) DESC NULLS LAST) rn
        FROM commercial.warehouses rw
        JOIN analytics.sales_by_route_monthly m
          ON m.tenant_id = rw.tenant_id AND m.route_code = 'WIN-' || replace(rw.code, 'RUTA-', '')
       WHERE rw.tenant_id=$1 AND rw.code LIKE 'RUTA-%' AND rw.deleted_at IS NULL
       GROUP BY rw.id, m.warehouse_id) z
     WHERE rn = 1),
  pf AS (SELECT id AS product_id, sku, nombre, supplier_id, category_id,
                COALESCE(factor_sale,1)::numeric fs, COALESCE(cost_with_tax,0)::numeric cwt
           FROM catalog.products WHERE tenant_id=$1 AND activo=true AND deleted_at IS NULL),
  lbl AS (SELECT product_id, max(box_size) bs, max(pack_size) ps
            FROM commercial.v_product_label_prices WHERE tenant_id=$1 GROUP BY product_id),
  uov AS (SELECT product_id, pieces_per_unit, box_factor, sold_as
            FROM commercial.product_unit_overrides WHERE tenant_id=$1 AND deleted_at IS NULL),
  kbf AS (SELECT product_id, box_factor AS bf
            FROM analytics.v_product_box_factor WHERE tenant_id=$1),
  pv AS (SELECT COALESCE(al.canonical_product_id, v.product_id) AS product_id,
                sum(v.daily_rate) AS buy_rate,
                sum(v.qty_90d * v.real_unit_cost)/NULLIF(sum(v.qty_90d),0) AS cost,
                max(v.last_purchase) AS last_purchase, max(v.order_days) AS order_days,
                -- [CANON.5.8] desempate determinista: 189 productos empatan en el máximo (p.ej.
                -- 65022: 360 en cuatro almacenes) y el ganador lo decidía el orden físico de las
                -- filas. A igual cantidad gana donde se compró más reciente; luego el id.
                (array_agg(v.warehouse_id ORDER BY v.qty_90d DESC, v.last_purchase DESC, v.warehouse_id))[1] AS primary_wh
           FROM ${purchaseVelocity} v
           LEFT JOIN commercial.product_aliases al ON al.tenant_id=v.tenant_id AND al.alias_product_id=v.product_id AND al.deleted_at IS NULL
          WHERE v.tenant_id=$1 GROUP BY 1),
  econ AS (
    SELECT pf.product_id, pf.sku, pf.nombre, pf.supplier_id, pf.category_id,
           ${uxc} AS uxc,
           ${SUF_ECON} AS suf,   -- [PQ.200] ver GRANEL_CAJA_KEPLER
           ${BF_ECON} AS bf,
           ur.ratio,
           (uov.product_id IS NOT NULL) AS is_manual,
           COALESCE(pv.cost, pf.cwt, 0) AS real_cost,
           pv.buy_rate, pv.last_purchase, pv.order_days, pv.primary_wh,
           -- RA-PRO.46 — EL COSTO DE CAJA SE LEE DE KEPLER, NO SE CALCULA.
           -- "Costo Uni Mayor" (kdpv_prov_prod.c4) YA ES el costo de una caja. Reconstruirlo con
           -- real_cost × bf fallaba por los dos lados:
           --   1. el MULTIPLICADOR: bf no siempre está en el peldaño del costo. En el azúcar 99029
           --      lo pagado está en KG y bf=50 es el factor 500g→costal → $798.57 por un costal
           --      de $415 (+92%);
           --   2. la BASE: real_cost es el promedio ponderado de 90 d, o sea REZAGADO. En los
           --      cerillos 00303 las compras reales son $11.0793 clavado (50 pzas = $553.97
           --      exacto), pero una compra vieja a $11.8774 subía el promedio a $11.3454 →
           --      $567.27 por una caja de $553.97. Multiplicar bien una base podrida sigue dando mal.
           -- Medido: el costo del proveedor sigue a la ÚLTIMA compra con mediana 1.0000 (62.6%
           -- exacto al 0.5%); el promedio de 90 d da 1.0058 y sólo 37.6% exacto. Leerlo sacó $1.1M
           -- de costo inventado del catálogo. bf queda de respaldo para el 1.6% sin escalera.
           -- Ver docs/ERP_KEPLER.md §2.1 y §5 regla 0.
           lad.box_cost AS lad_box_cost
      FROM pf
      LEFT JOIN lbl ON lbl.product_id = pf.product_id
      LEFT JOIN uov ON uov.product_id = pf.product_id
      LEFT JOIN kbf ON kbf.product_id = pf.product_id
      LEFT JOIN ur  ON ur.product_id  = pf.product_id
      LEFT JOIN pv  ON pv.product_id  = pf.product_id
      LEFT JOIN analytics.v_supplier_cost_ladder lad ON lad.sku = pf.sku
  ),
  dem AS (SELECT COALESCE(al.canonical_product_id, pd.product_id) AS product_id,
                 COALESCE(rm.home_wh, pd.warehouse_id) AS warehouse_id,   -- ruta → su sucursal madre
                 sum(pd.daily_pieces) AS daily_pieces, sum(pd.revenue) AS revenue30
            FROM analytics.product_demand pd
            LEFT JOIN commercial.product_aliases al ON al.tenant_id=pd.tenant_id AND al.alias_product_id=pd.product_id AND al.deleted_at IS NULL
            LEFT JOIN rmap rm ON rm.route_wh = pd.warehouse_id
           WHERE pd.tenant_id=$1 AND pd.window_days=30 GROUP BY 1,2),
  -- [AB.17] FRENO DE FIN DE PICO. La demanda es el promedio de 30 dias, y despues de un pico esa
  -- ventana lo sigue cargando hasta un mes: el bombon 70012 en La Piedad vendia 2-10 piezas al dia,
  -- pico de 144 el 2-oct, de vuelta a 2-8 desde el 5-oct, y el motor seguia con 31.6 al dia (pedia
  -- 46 cajas). La temporalidad no lo corrige: es de RED (0.848) y tiene piso de 0.5.
  -- CRITERIO DE NEGOCIO (Francisco, 2026-10-12): el freno aplica SOLO despues de un PICO REAL --
  -- cualquier cosa que altere el ritmo semanal: promocion (Canels 5+1), oferta extraordinaria,
  -- temporada, una venta grande y unica -- y NUNCA cuando la venta cayo porque la existencia llego a
  -- 0 o casi 0: eso no es fin de pico, es VENTA NEGADA (fase DN), y frenarlo pediria menos justo
  -- cuando falta (agua 59108 por empaque, 17085 y 20606 por agotado de origen).
  -- Se frena cuando, en semanas COMPLETAS hasta ayer y medido en PESOS (inmune a la unidad):
  --   1. venta REGULAR: vendio en 6 o mas de las 8 semanas previas (semanas 5-12 hacia atras);
  --   2. hubo PICO: alguna de las ultimas 4 semanas vendio MAS de 2x su nivel normal (nivel
  --      normal = MEDIANA semanal de las semanas 5-12: no se deja arrastrar por un pico viejo);
  --   3. el pico INFLO el promedio: la venta de 30 dias quedo 1.5x o mas arriba del normal;
  --   4. el pico YA PASO: la ultima semana vende menos del 40% de la semana pico;
  --   5. NO falto mercancia: en 6 o mas de los ultimos 7 dias tuvo existencia para 3 dias de su
  --      venta normal (foto diaria analytics.stock_snapshots, AB.0b, con cobertura 6+ dias).
  -- Entonces la demanda baja a lo MAYOR entre la ultima semana y el nivel normal:
  -- razon = GREATEST(r7, normal) / r30, que reemplaza a la temporalidad si es menor.
  -- Las rutas se miden con su sucursal madre (rmap), igual que la demanda. Se suelta solo.
  -- Todo MATERIALIZED: suelto, el planificador lo mezclaba con el plan y pasaba de 60 s.
  -- Medido en prod 2026-10-12 (prototipo): ~3.4 s, 746 pares frenados, 241 con pico pero sin
  -- mercancia (no se frenan). SIN ACENTOS GRAVES: va dentro de un template literal.
  fp_d AS MATERIALIZED (
    SELECT COALESCE(al.canonical_product_id, sd.product_id) AS product_id,
           COALESCE(rm.home_wh, sd.warehouse_id) AS warehouse_id,
           sd.sale_date::date AS f, sum(sd.revenue) AS rev, sum(sd.units) AS u
      FROM analytics.sales_daily sd
      LEFT JOIN commercial.product_aliases al ON al.tenant_id=sd.tenant_id AND al.alias_product_id=sd.product_id AND al.deleted_at IS NULL
      LEFT JOIN rmap rm ON rm.route_wh = sd.warehouse_id
     WHERE sd.tenant_id=$1 AND sd.sale_date >= CURRENT_DATE - 91 AND sd.sale_date < CURRENT_DATE
     GROUP BY 1,2,3),
  fp_wk AS MATERIALIZED (
    SELECT warehouse_id, product_id, ((CURRENT_DATE - f) - 1) / 7 AS semana, sum(rev) AS rev, sum(u) AS u
      FROM fp_d GROUP BY 1,2,3),
  fp_g AS MATERIALIZED (SELECT DISTINCT warehouse_id, product_id FROM fp_wk WHERE semana BETWEEN 0 AND 3),
  fp_base AS MATERIALIZED (
    SELECT g.warehouse_id, g.product_id,
           percentile_cont(0.5) WITHIN GROUP (ORDER BY COALESCE(w.rev, 0)) / 7.0 AS b_rev,
           percentile_cont(0.5) WITHIN GROUP (ORDER BY COALESCE(w.u, 0)) / 7.0 AS b_u,
           count(*) FILTER (WHERE COALESCE(w.rev, 0) > 0) AS semanas_con_venta
      FROM fp_g g
     CROSS JOIN generate_series(5, 12) s(semana)
      LEFT JOIN fp_wk w ON w.warehouse_id = g.warehouse_id AND w.product_id = g.product_id AND w.semana = s.semana
     GROUP BY 1,2),
  fp_rec AS MATERIALIZED (
    SELECT warehouse_id, product_id,
           max(rev) FILTER (WHERE semana BETWEEN 0 AND 3) / 7.0 AS p7,
           COALESCE(sum(rev) FILTER (WHERE semana = 0), 0) / 7.0 AS r7
      FROM fp_wk GROUP BY 1,2),
  fp_r30 AS MATERIALIZED (
    SELECT warehouse_id, product_id, sum(rev) / 30.0 AS r30 FROM fp_d WHERE f >= CURRENT_DATE - 30 GROUP BY 1,2),
  fp_cob AS MATERIALIZED (
    SELECT warehouse_id, count(DISTINCT fecha_corte) AS dias
      FROM analytics.stock_snapshot_coverage
     WHERE tenant_id=$1 AND fecha_corte >= CURRENT_DATE - 7 AND fecha_corte < CURRENT_DATE
     GROUP BY 1),
  fp_cand AS MATERIALIZED (
    SELECT b.warehouse_id, b.product_id, b.b_rev, b.b_u, r.p7, r.r7, x.r30
      FROM fp_base b
      JOIN fp_rec r ON r.warehouse_id = b.warehouse_id AND r.product_id = b.product_id
      JOIN fp_r30 x ON x.warehouse_id = b.warehouse_id AND x.product_id = b.product_id
     WHERE b.b_rev > 0 AND b.b_u > 0 AND b.semanas_con_venta >= 6
       AND r.p7 > 2 * b.b_rev
       AND x.r30 >= 1.5 * b.b_rev
       AND r.r7 < 0.4 * r.p7
       AND x.r30 > GREATEST(r.r7, b.b_rev)),
  fp_stk AS MATERIALIZED (
    SELECT s.warehouse_id, s.product_id, count(DISTINCT s.fecha_corte) AS dias
      FROM analytics.stock_snapshots s
      JOIN fp_cand c ON c.warehouse_id = s.warehouse_id AND c.product_id = s.product_id
     WHERE s.tenant_id=$1 AND s.fecha_corte >= CURRENT_DATE - 7 AND s.fecha_corte < CURRENT_DATE
       AND s.unidades >= 3 * c.b_u
     GROUP BY 1,2),
  fpico AS MATERIALIZED (
    SELECT c.warehouse_id, c.product_id, GREATEST(c.r7, c.b_rev) / c.r30 AS razon
      FROM fp_cand c
      JOIN fp_cob cob ON cob.warehouse_id = c.warehouse_id AND cob.dias >= 6
      JOIN fp_stk k ON k.warehouse_id = c.warehouse_id AND k.product_id = c.product_id AND k.dias >= 6),
  -- ADR-055 — la existencia se DERIVA del ODS, ya no se lee la copia \`commercial.stock\`.
  -- Medido contra el POS en vivo (2026-09-02): la vista acierta 100.0% y la copia 91.0% (15,324
  -- unidades de error), porque el importer de la copia es delta contra un snapshot en disco que se
  -- desincroniza y deja valores fantasma para siempre.
  -- ⚠️ LA VISTA NO CONVIERTE UNIDADES, Y ESO ES DELIBERADO. Wincaja guarda la existencia en su
  -- unidad de venta (el PAQUETE en multipack) — pero su DEMANDA viene en esa MISMA unidad
  -- (verificado: \`analytics.sales_daily.units\` coincide 1:1 con \`wincaja.v_sales_daily.qty\` en
  -- los 182 multipack de MD-30), y \`reorder_policy\` se deriva de esa demanda. O sea existencia,
  -- demanda y umbrales son AUTO-CONSISTENTES por almacén. Convertir sólo la existencia rompe el
  -- pedido: se ve \`factor\` veces más grande que su demanda y el motor deja de pedir. Ya pasó —
  -- mig 20260902200000 lo revirtió. El problema de Wincaja es de DISPLAY (mostrar cajas), y para
  -- eso está \`display_box_factor\`, que NO se usa acá.
  -- El plegado de aliases se hace ACÁ a propósito: la vista es "existencia por almacén x producto"
  -- y no pliega (una sola responsabilidad).
  stk AS (SELECT COALESCE(al.canonical_product_id, v.product_id) AS product_id, v.warehouse_id, sum(v.qty_stock_units) AS quantity
            FROM analytics.v_erp_stock_on_hand v
            LEFT JOIN commercial.product_aliases al ON al.tenant_id=v.tenant_id AND al.alias_product_id=v.product_id AND al.deleted_at IS NULL
           WHERE v.tenant_id=$1 GROUP BY 1,2),
  ${tr},
  -- RA-PRO.42 — el TRÁNSITO BAJA POR EL ÁRBOL DE ABASTO. La compra está CENTRALIZADA: el 98% del
  -- tránsito se captura en el CEDIS '00' ($13.0M, que vende $0) y en Padre Hidalgo '01' ($8.3M),
  -- mientras Canindo '06' ($8.5M/mes de venta) y MD-30 ($14.6M/mes) tienen CERO. Atribuir el
  -- tránsito al almacén donde se captura hacía dos daños opuestos a la vez: el que captura
  -- sub-pide (su OC de red tapa su propia necesidad) y los demás SOBRE-piden (no reciben crédito
  -- de lo que ya viene para ellos) — y lo parkeado en el CEDIS se perdía del todo, porque el CEDIS
  -- tiene demanda propia 0 y ese crédito no le bajaba a nadie.
  -- Reparto proporcional a la demanda del subárbol que ese almacén surte (mismo criterio con que
  -- transferPlan reparte el stock del CEDIS). Σ tránsito de red se conserva: sólo cambia de manos.
  whtree AS (
    WITH RECURSIVE t AS (
      SELECT w.id AS anc, w.id AS des, 0 AS depth
        FROM commercial.warehouses w WHERE w.tenant_id=$1 AND w.deleted_at IS NULL
      UNION ALL
      SELECT t.anc, c.id, t.depth + 1
        FROM t JOIN commercial.warehouses c
          ON c.tenant_id=$1 AND c.deleted_at IS NULL AND c.source_warehouse_id = t.des
       WHERE t.depth < 5   -- guarda anti-ciclo (el árbol real tiene profundidad 2)
    ) SELECT DISTINCT anc, des FROM t),
  -- [RA-PERF.1] El denominador del reparto sale por VENTANA, no por un LEFT JOIN contra un
  -- agregado. Antes habia un CTE tr_sub (sin MATERIALIZED y referenciado UNA vez) que el
  -- planner inlineaba como lado INTERNO de un Nested Loop, porque estimaba el lado externo en
  -- 1 fila cuando trae 13,532 -- la cadena Kepler-ODS de tr no es estimable. Medido en prod:
  -- el HashAggregate de tr_sub re-escaneado 13,532 veces y 171,538,214 filas tiradas por el
  -- Join Filter = 100.3 s de los 153.9 s de la corrida (67%).
  --
  -- EQUIVALENCIA, y no es una aproximacion: tr ya viene agrupado por (warehouse_id, product_id)
  -- -- ver su propio GROUP BY 1,2 -- y whtree es DISTINCT (anc, des), asi que para cada fila de
  -- tr la particion (tr.warehouse_id, tr.product_id) cubre EXACTAMENTE el mismo subarbol que
  -- sumaba tr_sub. Un sub_dem NULL (subarbol sin demanda) y un 0 son indistintos acá: el CASE
  -- pregunta > 0, y NULL > 0 tampoco entra -- cae al mismo WHEN de abajo.
  --
  -- ⛔ ESTE PARCHE CUELGA DE QUE tr SEA UNICO POR (warehouse_id, product_id). Si alguna vez
  -- deja de serlo, la ventana cuenta el denominador de mas y el transito se SUB-ACREDITA ~6.7%
  -- EN SILENCIO (medido con un tr duplicado a proposito). Por eso el invariante se asera en
  -- cada corrida mas abajo, en vez de confiarle el contrato a este comentario.
  tr_x AS (
    SELECT wt.des AS warehouse_id, tr.product_id, tr.t, tr.te,
           (wt.anc = wt.des) AS es_propio,
           COALESCE(d.daily_pieces, 0) AS dp,
           sum(COALESCE(d.daily_pieces, 0))
             OVER (PARTITION BY tr.warehouse_id, tr.product_id) AS sub_dem
      FROM tr
      JOIN whtree wt ON wt.anc = tr.warehouse_id
      LEFT JOIN dem d ON d.warehouse_id = wt.des AND d.product_id = tr.product_id),
  tr_eff AS (   -- tránsito EFECTIVO por almacén: lo propio + su parte de lo que baja de sus padres
    SELECT warehouse_id, product_id,
           sum(t  * CASE WHEN sub_dem > 0 THEN dp / sub_dem WHEN es_propio THEN 1 ELSE 0 END) AS t,
           sum(te * CASE WHEN sub_dem > 0 THEN dp / sub_dem WHEN es_propio THEN 1 ELSE 0 END) AS te
      FROM tr_x
     GROUP BY 1,2),
  whs AS (SELECT w.id, w.source_warehouse_id,
                 -- hub REAL = tiene sucursales que surte (source_warehouse_id NULL solo no basta:
                 -- RUTA/aislados sin hijos NO son hub → su stock no es "sobrante de red")
                 EXISTS(SELECT 1 FROM commercial.warehouses c
                         WHERE c.tenant_id=w.tenant_id AND c.source_warehouse_id=w.id AND c.deleted_at IS NULL) AS is_hub
            FROM commercial.warehouses w WHERE w.tenant_id=$1 AND w.deleted_at IS NULL),
  child_dem AS (SELECT w.source_warehouse_id AS hub, d.product_id, sum(d.daily_pieces) AS eff
                  FROM dem d JOIN whs w ON w.id=d.warehouse_id AND w.source_warehouse_id IS NOT NULL
                 GROUP BY 1,2),
  base AS (
    SELECT warehouse_id, product_id FROM dem
    UNION SELECT warehouse_id, product_id FROM stk
    UNION SELECT warehouse_id, product_id FROM tr_eff
  ),
  -- ADR-055 — DIVISOR DE PRESENTACIÓN POR ALMACÉN (unidades nativas de ESE almacén por caja).
  -- OJO: sin backticks en estos comentarios — van dentro de un template literal de JS.
  -- bf (de analytics.v_product_box_factor) cuenta unidades BASE de Kepler por caja, y eso vale
  -- para las sucursales 01-06. Pero en los almacenes de Wincaja la existencia está en la unidad
  -- de venta de Wincaja (el PAQUETE en los multipack), así que dividir por bf mostraba la
  -- existencia ~10 veces más chica. La regla vive en la vista canónica
  -- analytics.v_warehouse_box_factor (mig 20260902220000) — acá sólo SE LEE.
  -- Medido: cambia 388 filas por almacén; saca $866,756 de sobre-pedido y hace visibles $2.68M
  -- de inventario en MD-30/MD-32/00. Las sucursales Kepler no se mueven ni un peso.
  dbf AS (SELECT product_id, warehouse_id, box_factor, factor_source
            FROM analytics.v_warehouse_box_factor WHERE tenant_id=$1),
  -- U.2 — el VEREDICTO DEL PELDAÑO, aquí y no en las pantallas. SIN BACKTICKS ACÁ.
  -- analytics.v_unit_rung_audit contrasta el divisor que usamos (display_bf, del CTE de arriba)
  -- contra el que implica el costo pagado por esa MISMA unidad (caja_cost / real_buy_cost en
  -- Kepler; costo_promedio de Wincaja en los suyos). Coinciden si y solo si el peldaño es el que
  -- creemos. Es la vista auditable y se queda como fuente de verdad, pero cuesta 8.2 s para las
  -- 552 filas marcadas y 25 s para el tenant entero (deriva escalera de costo + factor por almacen
  -- + existencia Wincaja). Joinearla desde /compras/pedido llevo el plan de traspaso de 4.5 s a
  -- 29 s. Acá se paga UNA vez por corrida y las seis pantallas leen una columna indexada.
  -- Solo se persisten los veredictos EN CONTRA: ok / sin_dato / z_no_arbitrable quedan NULL,
  -- porque el lector pregunta "hay algo que me impida valuar esto" y el default es NO.
  rung AS (SELECT product_id, warehouse_id, veredicto, display_bf_esperado, valor_arbitrado
             FROM analytics.v_unit_rung_audit
            WHERE tenant_id=$1 AND veredicto IN ('x1_inflada', 'x2_deflactada'))`;

// [PQ.91] bf es el divisor de la DEMANDA (unidades base de Kepler por caja) y display_bf el de la
// EXISTENCIA. Donde la ficha de Kepler de esa sucursal dice que NO hay caja (kepler_unidad_unica),
// las dos viven en la misma unidad base y la caja es 1 para ambas. Con bf del producto (el
// factor_sale de 40 del 15151 Lico) la demanda salía 40 veces más chica que la existencia y la
// mesa no pedía: medido 2026-11-07, 282 celdas, 117 que deben pedir contra 42.
// [PQ.105] Y no sólo donde no hay caja: donde la sucursal TIENE ficha de Kepler (la escalera de
// unidades, analytics.v_kepler_unit_ladder vía v_warehouse_box_factor) y la demanda viene en la
// unidad base de Kepler (suf = 1), la caja de la demanda es la de la ficha. Fuera quedan el
// override manual (el /15 sacado del NOMBRE del 99064 dividía su venta entre 15) y el factor_sale.
// Medido en prod el 2026-11-10, solo lectura: 321 celdas (86 productos) cambian; testigo del mismo
// grano (precio cobrado por unidad de demanda contra el precio base de la ficha de ESA sucursal):
// 200 de 204 con testigo traen la demanda en la unidad de la ficha. En lo que sube, el costo de la
// venta pasa de 6 % a 85 % de lo cobrado.
// ⛔ suf <> 1 NO se toca: es el granel, cuya demanda viene en KG (Wincaja) y la ficha cuenta en
// otra unidad (500 g, 250 g, cubeta). Ahí suf × bf ya es la caja en unidades de demanda y el
// dinero lo confirma (57009: cubeta de 20 KG, razón de precio 20.6); cambiarlo inflaba 20×.
// Wincaja y las rutas sin ficha siguen con su factor: no tienen escalera de Kepler (PQ.106).
const FICHA_KEPLER = `(db.factor_source IN ('kepler_unidad_unica', 'kepler_ficha', 'kepler_ficha_costo', 'kepler_ficha_contradice_costo') AND e.suf = 1)`;
const BF_ROW = `(CASE WHEN ${FICHA_KEPLER} THEN GREATEST(db.box_factor, 1) ELSE e.bf END)`;

const PROJECT = `
    SELECT $1::uuid AS tenant_id, b.warehouse_id, b.product_id, e.sku, e.nombre, e.supplier_id, e.category_id,
           w.source_warehouse_id, COALESCE(w.is_hub, false) AS is_hub,
           COALESCE(d.daily_pieces, 0) AS daily_pieces,
           COALESCE(d.revenue30, 0) AS revenue30,
           -- demanda efectiva: sucursal (tiene source) mide vs SU venta; hub PURO (sin source, con hijos)
           -- mide vs Σ hijos; el resto vs propia. Precedencia sucursal (igual que overstockList).
           CASE WHEN w.source_warehouse_id IS NOT NULL THEN COALESCE(d.daily_pieces, 0)
                WHEN w.is_hub THEN COALESCE(cd.eff, 0)
                ELSE COALESCE(d.daily_pieces, 0) END AS eff_daily,
           COALESCE(s.quantity, 0) AS stock_pz,
           -- ya viene en CAJAS del CTE tr (cajas de e.bf); se pasan a cajas de bf_row
           round((COALESCE(t.t, 0) * e.bf / ${BF_ROW})::numeric, 2) AS transit_cajas,
           -- RA-PRO.45: lo mismo pero pesado por P(llega|edad). transit_cajas es lo que dicen los
           -- papeles (lo que el comprador ve y puede rastrear folio por folio); ESTA es la que el
           -- motor descuenta de la necesidad.
           round((COALESCE(t.te, 0) * e.bf / ${BF_ROW})::numeric, 2) AS transit_eff_cajas,
           e.suf, ${BF_ROW} AS bf,
           -- Unidades nativas de ESTE almacén por caja. Es el divisor con el que la pantalla
           -- muestra existencia/reorden/máximo; el dato base NO se convierte (ver CTE dbf).
           GREATEST(COALESCE(db.box_factor, e.bf, 1), 1) AS display_bf,
           -- RA-PRO.46: se LEE de Kepler; bf sólo si el SKU no tiene escalera (ver econ).
           COALESCE(e.lad_box_cost, e.real_cost * ${BF_ROW}) AS caja_cost,
           -- Se DECLARA de dónde salió: kepler = lo dijo el ERP; bf = reconstruido (puede mezclar
           -- peldaños y arrastra el rezago del promedio de 90 d).
           CASE WHEN e.lad_box_cost IS NOT NULL THEN 'kepler' ELSE 'bf' END AS cost_source,
           round(e.ratio, 4) AS price_ratio,
           CASE WHEN ${FICHA_KEPLER} THEN 'kepler'   -- [PQ.105] la caja la dijo la ficha del ERP
                WHEN e.is_manual THEN 'manual'
                WHEN e.uxc <= 1 AND e.ratio >= 3 THEN 'granel'
                WHEN e.uxc > 1 AND e.ratio >= 3 AND (e.ratio/e.uxc < 0.5 OR e.ratio/e.uxc > 2) THEN 'revisar'
                ELSE 'catalog' END AS unit_source,
           e.buy_rate, e.real_cost AS real_buy_cost, e.last_purchase, e.order_days, e.primary_wh,
           -- [AB.17] El freno de fin de pico (CTE fpico) reemplaza a la temporalidad cuando es menor.
           round((CASE WHEN fp.razon IS NOT NULL THEN LEAST(COALESCE(se.season_ratio, 1), fp.razon)
                       ELSE se.season_ratio END)::numeric, 3) AS season_ratio,
           CASE WHEN fp.razon IS NOT NULL AND fp.razon < COALESCE(se.season_ratio, 1) THEN 'fin_pico'
                ELSE se.season_src END AS season_src,
           round(sa.safety_pct_q::numeric, 3) AS safety_pct_q,
           round(COALESCE(sl.lead_d, lg.lead_d)::numeric, 1) AS lead_days,
           -- U.2 — ver el CTE rung. NULL = sin veredicto en contra = se puede valuar.
           ru.veredicto AS rung_veredicto,
           round(ru.display_bf_esperado::numeric, 4) AS rung_bf_esperado,
           round(ru.valor_arbitrado::numeric, 2) AS rung_arbitrado,
           now() AS computed_at
      FROM base b
      JOIN econ e ON e.product_id = b.product_id
      LEFT JOIN whs w      ON w.id = b.warehouse_id
      LEFT JOIN dbf db     ON db.warehouse_id = b.warehouse_id AND db.product_id = b.product_id
      LEFT JOIN rung ru    ON ru.warehouse_id = b.warehouse_id AND ru.product_id = b.product_id
      LEFT JOIN dem d      ON d.warehouse_id = b.warehouse_id AND d.product_id = b.product_id
      LEFT JOIN stk s      ON s.warehouse_id = b.warehouse_id AND s.product_id = b.product_id
      LEFT JOIN tr_eff t   ON t.warehouse_id = b.warehouse_id AND t.product_id = b.product_id
      LEFT JOIN child_dem cd ON cd.hub = b.warehouse_id AND cd.product_id = b.product_id
      LEFT JOIN season se  ON se.product_id = b.product_id
      LEFT JOIN fpico fp   ON fp.warehouse_id = b.warehouse_id AND fp.product_id = b.product_id
      LEFT JOIN saf sa     ON sa.product_id = b.product_id
      LEFT JOIN lead sl    ON sl.supplier_id = e.supplier_id
      LEFT JOIN lead lg    ON lg.supplier_id IS NULL`;

// Orden EXACTO del INSERT. Key = PK; DATA = lo que se compara para saltar filas idénticas.
const COLS = ['tenant_id', 'warehouse_id', 'product_id', 'sku', 'nombre', 'supplier_id', 'category_id',
  'source_warehouse_id', 'is_hub', 'daily_pieces', 'revenue30', 'eff_daily', 'stock_pz', 'transit_cajas',
  'transit_eff_cajas',
  'suf', 'bf', 'display_bf', 'caja_cost', 'cost_source', 'price_ratio', 'unit_source', 'buy_rate', 'real_buy_cost', 'last_purchase',
  'order_days', 'primary_wh', 'season_ratio', 'season_src', 'safety_pct_q', 'lead_days',
  'rung_veredicto', 'rung_bf_esperado', 'rung_arbitrado', 'computed_at'];
const KEY = ['tenant_id', 'warehouse_id', 'product_id'];
const DATA = COLS.filter((c) => !KEY.includes(c) && c !== 'computed_at');
const SET_CLAUSE = DATA.map((c) => `${c}=EXCLUDED.${c}`).join(', ') + ', computed_at=now()';
const DIST_T = `(${DATA.map((c) => `t.${c}`).join(', ')})`;
const DIST_E = `(${DATA.map((c) => `EXCLUDED.${c}`).join(', ')})`;

(async () => {
  const db = new Client({ connectionString: DST, ssl: /rlwy|railway|proxy/i.test(DST) ? { rejectUnauthorized: false } : false });
  await db.connect();
  // `[RA-PERF.8]` El latido va en el APPLY, no en el dry-run: lo que se publica es que el fact
  // quedó VERIFICADO, no que el script corrió. Sólo así `/compras/pedido` puede declarar su edad.
  let hbStat = { status: 'ok', rows: 0 };
  if (APPLY) await hb.begin(HB_KEY, HB_LABEL).catch(() => {});
  try {
    console.log(`\n=== REPLENISHMENT PLAN → analytics.replenishment_plan (${APPLY ? 'APPLY' : 'DRY-RUN'}) ===\n`);
    // El tránsito y el lead time se derivan del ODS (sin tabla ni importer). Sin ODS igual se arma.
    const hasOds = !!(await db.query(`SELECT to_regclass('kepler_ods.kdm1') AS t`)).rows[0].t;
    const CTE = cte(hasOds ? ocHist : histEmpty, hasOds ? trOds : trEmpty, hasOds ? leadOds : leadEmpty);
    if (!hasOds) console.log('  ⚠ sin kepler_ods → tránsito = 0 y lead_days = NULL (dev local sin réplica)');

    // [DB-MEM.6] El conteo de control se hace ABAJO, sobre `stg_rplan` ya materializada.
    //
    // Acá había un `${CTE} SELECT count(*) … FROM base b JOIN econ e` — es decir, **el CTE
    // completo se ejecutaba DOS VECES por corrida**: una para este contador y otra para el
    // CREATE TEMP TABLE de abajo. Medido en prod con `pg_stat_statements`:
    //
    //   CREATE TEMP TABLE stg_rplan  ·  24 llamadas × 174,102 ms  =  4,178 s
    //   este conteo previo           ·  24 llamadas ×  37,609 ms  =    903 s   ← sólo un console.log
    //
    // 37.6 s por corrida, ~100 corridas al día (el carril `stock` va 4 veces por hora, más
    // nightly e intraday) ≈ **1 hora de CPU al día para imprimir una línea de log**.
    //
    // ⭐ Y contarlo desde `stg_rplan` no sólo es más barato: es **más correcto**. El conteo de
    // arriba medía `base ⋈ econ`, que es un cálculo PARALELO al que se materializa; si alguna vez
    // divergieran (un LEFT JOIN de `PROJECT` que multiplique), el log habría seguido reportando
    // el número viejo y nadie se enteraría. Ahora reporta lo que de verdad quedó en la tabla.
    const t0 = Date.now();
    await db.query('BEGIN');
    // [RA-PERF.2] JIT APAGADO A PROPOSITO, Y MEDIDO. El plan de este CTAS cuesta 1,798,852 -- 3.6x
    // por encima de `jit_inline_above_cost` y `jit_optimize_above_cost` (500,000, los dos en
    // default en este prod, verificado en pg_settings con source=default) -- asi que LLVM entra en
    // su tier mas caro y compila 2,860 funciones:
    //     Generation 320 + Inlining 1,333 + Optimization 23,867 + Emission 16,649 = 42,170 ms
    // de PURO COMPILAR, sin tocar un solo dato.
    //
    // Y el costo que dispara ese tier esta INFLADO por otra mala estimacion: el CTE `slvl` se
    // planea en 2,400,000 filas y devuelve 32,680 (73x). O sea que el planner compra el JIT mas
    // caro que hay para una consulta que nunca crece a ese tamano.
    //
    // Medido en prod, MISMO plan y practicamente los MISMOS buffers (1,744,443 vs 1,746,290,
    // +0.1%): 153,890 -> 99,443 ms. Lo que desaparece es CPU de compilacion, no lecturas.
    //
    // `SET LOCAL` muere con el COMMIT/ROLLBACK: no se filtra a la sesion ni a otro carril. Cubre
    // tambien el UPSERT (cost 2,010) y el DELETE (cost 7,485) de esta misma transaccion, que
    // estan muy por debajo de `jit_above_cost` y no lo usaban igual.
    //
    // ⚠️ DEUDA CON NOMBRE: esto ENMASCARA la mala estimacion, no la arregla. Con el parche de
    // `tr_eff` puesto el plan sigue costando 1,823,493 porque `slvl` se sigue planeando 73x de
    // mas. El dia que alguien saque este SET LOCAL, vuelven los 30-42 s de compilacion.
    await db.query('SET LOCAL jit = off');
    await db.query(`CREATE TEMP TABLE stg_rplan ON COMMIT DROP AS ${CTE} ${PROJECT}`, [M]);

    // ── Controles de cordura (RA-PRO.41, "que no se nos pase nada") — se imprimen en CADA corrida.
    // El bug del tránsito fantasma vivió 7 semanas porque nadie cruzaba dos magnitudes; ahora el
    // propio feed reporta lo que ve y lo que NO puede ver.
    const chk = (await db.query(`
      SELECT round(sum(transit_cajas*caja_cost)::numeric,0)            AS transito,
             round(sum(transit_eff_cajas*caja_cost)::numeric,0)        AS transito_eff,
             round(sum(stock_pz/GREATEST(bf,1)*caja_cost)::numeric,0)  AS inventario,
             count(DISTINCT product_id) FILTER (WHERE season_ratio IS DISTINCT FROM 1 AND season_ratio IS NOT NULL) AS prods_con_estacion,
             round(min(season_ratio)::numeric,2) AS season_min, round(max(season_ratio)::numeric,2) AS season_max,
             count(DISTINCT product_id) FILTER (WHERE safety_pct_q IS NOT NULL) AS prods_con_colchon,
             count(DISTINCT product_id) FILTER (WHERE lead_days IS NOT NULL)    AS prods_con_lead,
             -- [DB-MEM.6] el conteo de control, acá: sobre la tabla YA materializada y en el
             -- MISMO viaje que el resto de los controles. Antes costaba re-ejecutar el CTE entero.
             count(*)::int                        AS filas,
             count(DISTINCT product_id)::int      AS prods,
             count(DISTINCT warehouse_id)::int    AS whs
        FROM stg_rplan`)).rows[0];
    console.log(`  filas almacén×producto=${Number(chk.filas).toLocaleString()} · productos=${chk.prods} · almacenes=${chk.whs}`);
    const rutasResid = (await db.query(`
      SELECT count(*) n FROM stg_rplan s
        JOIN commercial.warehouses w ON w.id = s.warehouse_id
       WHERE w.code LIKE 'RUTA-%'`)).rows[0];
    const rutasSinMapa = (await db.query(`
      SELECT string_agg(rw.code, ', ') codes FROM commercial.warehouses rw
       WHERE rw.tenant_id=$1 AND rw.code LIKE 'RUTA-%' AND rw.deleted_at IS NULL
         AND NOT EXISTS (SELECT 1 FROM analytics.sales_by_route_monthly m
                          WHERE m.tenant_id=rw.tenant_id AND m.route_code = 'WIN-' || replace(rw.code,'RUTA-',''))`, [M])).rows[0];
    const mx = (n) => '$' + Number(n || 0).toLocaleString('es-MX', { maximumFractionDigits: 0 });
    console.log(`  cordura: tránsito ${mx(chk.transito)} vs inventario ${mx(chk.inventario)}${Number(chk.transito) > Number(chk.inventario) ? '  ⚠ TRÁNSITO > INVENTARIO — revisar unidad' : ''}`);
    // RA-PRO.45 — la curva de supervivencia se re-deriva cada corrida: hay que poder verla, y se
    // MATERIALIZA para que el motor y la bandeja de OCs abiertas lean la misma (un solo productor).
    if (hasOds) {
      const sv = (await db.query(`WITH ${ocHist}, ${survOds} SELECT edad, n, round(p*100,1) pct FROM surv ORDER BY edad`)).rows;
      const flacos = sv.filter((r) => Number(r.n) < SURV_MIN_N).length;
      console.log(`  supervivencia OC: ${sv.map((r) => `${r.edad}d→${r.pct}%`).join(' ')}${flacos ? `  ⚠ ${flacos} tramos sin muestra (fallback)` : ''}`);
      if (APPLY) {
        await db.query(`DELETE FROM analytics.oc_survival_curve WHERE tenant_id = $1`, [M]);
        for (const r of sv) {
          await db.query(
            `INSERT INTO analytics.oc_survival_curve (tenant_id, edad, muestra, p, fallback, computed_at)
             VALUES ($1, $2, $3, $4, $5, now())`,
            [M, r.edad, r.n, Number(r.pct) / 100, Number(r.n) < SURV_MIN_N]);
        }
      }
      const desc = Number(chk.transito) - Number(chk.transito_eff);
      console.log(`  tránsito descontado: papeles ${mx(chk.transito)} → efectivo ${mx(chk.transito_eff)} (se ignora ${mx(desc)}, ${chk.transito > 0 ? Math.round((desc / chk.transito) * 100) : 0}%)`);
    }
    console.log(`  estación: ${chk.prods_con_estacion} productos con ratio≠1 (rango ${chk.season_min}–${chk.season_max}) · colchón cuantílico: ${chk.prods_con_colchon} · lead derivado: ${chk.prods_con_lead}`);
    if (Number(rutasResid.n) > 0) console.log(`  ⚠ ${rutasResid.n} filas de RUTA-* siguen en el fact (el fold a sucursal no cubrió todo)`);
    if (rutasSinMapa.codes) console.log(`  ⚠ rutas sin mapeo a sucursal (demanda se queda en la ruta): ${rutasSinMapa.codes}`);
    // RA-PRO.43 — el proveedor declara su empaque en la OC (`c58` unidades por caja, `c57` costo de
    // esa caja). La señal accionable NO es "c58 ≠ bf" a secas (la línea puede venir en otra unidad:
    // 1,691 SKUs caen ahí y son ruido), sino la CONTRADICCIÓN: el dinero dice que hablamos de la
    // MISMA caja (c57 ≈ caja_cost) pero el conteo difiere → o el catálogo está mal o el proveedor
    // cambió la presentación. Eso descuadra el pedido ENTERO del SKU, no sólo su tránsito. Medido
    // al introducirlo: 11 de 5,368 cajas verificables por dinero.
    if (hasOds) {
      const bfx = (await db.query(`
        WITH oc AS (
          SELECT DISTINCT l.c8 AS sku,
                 NULLIF(btrim(l.c58::text), '')::numeric AS c58,
                 NULLIF(btrim(l.c57::text), '')::numeric AS c57
            FROM kepler_ods.kdm1 o
            JOIN kepler_ods.kdm2 l
              ON l.sucursal=o.sucursal AND l.c1=o.c1 AND l.c2=o.c2 AND l.c3=o.c3 AND l.c4=o.c4 AND l.c6=o.c6
           WHERE o.sucursal=o.c1 AND o.c2='X' AND o.c3='A' AND o.c4='35'
             AND o.c9::date >= CURRENT_DATE - 60
             AND NULLIF(btrim(l.c58::text), '')::numeric > 0),
        cat AS (SELECT DISTINCT sku, bf, caja_cost FROM stg_rplan)
        SELECT count(*) FILTER (WHERE cat.caja_cost > 0
                                 AND abs(oc.c57 - cat.caja_cost) <= 0.15 * cat.caja_cost
                                 AND abs(oc.c58 - cat.bf) >= 0.01)            AS contradicen,
               count(*) FILTER (WHERE cat.caja_cost > 0
                                 AND abs(oc.c57 - cat.caja_cost) <= 0.15 * cat.caja_cost) AS verificables
          FROM oc JOIN cat ON cat.sku = oc.sku`)).rows[0];
      if (Number(bfx?.contradicen) > 0) {
        console.log(`  ⚠ ${bfx.contradicen} de ${bfx.verificables} SKUs: el proveedor declara la MISMA caja por costo pero distinto conteo → revisar box_factor (descuadra todo el pedido de ese SKU)`);
      }
    }
    console.log(`  puntos ciegos conocidos: tránsito de MD-30/MD-32 (sus compras directas no están en el ODS — pendiente extender la replicación)`);

    // El dry-run ahora sí llega hasta acá: los controles se calculan sobre el staging real y se
    // tiran con el ROLLBACK. Antes salía antes de imprimirlos, que es justo cuando más se necesitan
    // (probar un cambio del motor sin escribir).
    if (!APPLY) { await db.query('ROLLBACK'); console.log('\n[DRY-RUN] nada cambió.'); return; }

    const up = await db.query(
      `INSERT INTO analytics.replenishment_plan AS t (${COLS.join(', ')})
       SELECT ${COLS.join(', ')} FROM stg_rplan
       ON CONFLICT (tenant_id, warehouse_id, product_id) DO UPDATE SET ${SET_CLAUSE}
       WHERE ${DIST_T} IS DISTINCT FROM ${DIST_E}`);
    const del = await db.query(
      `DELETE FROM analytics.replenishment_plan t
        WHERE t.tenant_id = $1
          AND NOT EXISTS (SELECT 1 FROM stg_rplan s
                           WHERE s.warehouse_id = t.warehouse_id AND s.product_id = t.product_id)`, [M]);
    await db.query('COMMIT');
    console.log(`\n[APPLY] COMMIT — ${up.rowCount} escritas (nuevas/cambiadas) · ${del.rowCount} borradas (desaparecidas) en ${((Date.now() - t0) / 1000).toFixed(1)}s.`);
    // ⚠️ `rows` es lo que CAMBIÓ, no lo verificado: el UPSERT es sin churn, así que una corrida
    // perfecta sobre un día quieto escribe 0 filas. **0 escritas es éxito, no silencio** — por eso
    // el veredicto del carril es `status`, nunca `rows > 0`.
    hbStat = { status: 'ok', rows: up.rowCount + del.rowCount, note: `${up.rowCount} upsert · ${del.rowCount} baja` };
  } catch (e) {
    await db.query('ROLLBACK').catch(() => {});
    console.error('\nERROR (rollback):', e.message);
    hbStat = { status: 'error', error: e.message };
    process.exitCode = 1;
  } finally {
    await db.end();
    if (APPLY) await hb.end(HB_KEY, hbStat).catch(() => {});
  }
})();
