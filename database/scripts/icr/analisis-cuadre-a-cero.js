'use strict';

/**
 * [ICR.Z.A] Análisis de línea base del inventario físico total con «cuadre a cero».
 *
 * TODA cifra del plan `FASE_ICR_PLAN_CUADRE_A_CERO.md` sale de una de estas consultas (A1…A9, A11…A13;
 * A10 queda reservada a la medición del evento).
 * Si una cifra no está aquí, el plan la declara NO MEDIDA.
 *
 * SÓLO LECTURA: transacción READ ONLY, statement_timeout, e imprime el host (nunca la URL) y el
 * system_identifier de la base antes de medir. Prod viva = 7688376744939610156.
 *
 * Uso:   node database/scripts/icr/analisis-cuadre-a-cero.js [salida.md]
 *        (lee PROD_DB_URL del .env). Sin argumento, escribe a la consola.
 *
 * Reglas de medición que ya mordieron (no quitarlas):
 *  - kdm2 trae renglones DUPLICADOS en la réplica: se deduplica por (sucursal,c1,c3,c4,c5,c6,c7).
 *  - kdil.c9 son SALIDAS: existencia = c4 + c8 − c9, almacén principal (c1 = sucursal).
 *  - El CEDIS (00) se excluye: kdil.c9 no cuenta sus traspasos y su existencia es fantasma.
 *  - El costo de kdm2.c12 NO está confirmado y puede venir en otra unidad que la cantidad (A1b):
 *    los pesos de las diferencias de Kepler son INDICIO, no verdad.
 *  - Toda cifra con un «control» se publica junto a su control; sin él no significa nada.
 *  - En los documentos `U` (traspasos U-D-41 / U-A-50) `kdm1.c43` NO es «vivo = N»: 'F'/'A'/'R' son
 *    estados de facturación/embarque y sólo 'C' es cancelado. Filtrar `c43='N'` ahí tira el 95 %.
 *  - El costo «coherente con la unidad» se juzga con el veredicto que YA existe
 *    (`analytics.v_kepler_standard_cost.peldano_reposicion`: kdik.c16 contra los peldaños de la ficha
 *    c77/c78/c79), no con una regla nueva. `v_erp_unit_cost.veredicto` compara contra el CATÁLOGO
 *    (lo escriben importers): se publica al lado, como segundo testigo, no como árbitro.
 */
const path = require('path');
const fs = require('fs');
const R = path.join(__dirname, '..', '..', '..');
require(path.join(R, 'node_modules/dotenv')).config({ path: path.join(R, '.env'), quiet: true });
const url = process.env.PROD_DB_URL;
const knex = require(path.join(R, 'node_modules/knex'))({ client: 'pg', connection: url, pool: { min: 0, max: 1 } });
const SID_PROD = '7688376744939610156';
const SUCS = `('01','02','03','04','05','06','07','08')`;

// Renglones de la familia de inventario físico (acta N-A-45, sobrante N-A-30, faltante N-D-30), sin duplicados.
const RENGLONES = `
  SELECT DISTINCT ON (l.sucursal, l.c1, l.c3, l.c4, l.c5, l.c6, l.c7)
         m.sucursal AS suc, m.c9::date AS fecha, m.c3 AS nat, m.c4 AS td, m.c6 AS folio,
         btrim(l.c8) AS sku, l.c9::numeric AS qty, l.c11 AS uni, l.c12 AS costo, l.c13 AS imp
    FROM kepler_ods.kdm1 m
    JOIN kepler_ods.kdm2 l ON l.sucursal=m.sucursal AND l.c1=m.c1 AND l.c2=m.c2 AND l.c3=m.c3
                          AND l.c4=m.c4 AND l.c5=m.c5 AND l.c6=m.c6
   WHERE m.c2='N' AND m.c43='N' AND ((m.c3='A' AND m.c4 IN (30,45)) OR (m.c3='D' AND m.c4=30))
     AND m.c1 = m.sucursal AND btrim(l.c8) NOT IN ('00001','00002','00022')`;

const EXISTENCIA = `
  SELECT l.sucursal AS suc, btrim(l.c3) AS sku, (l.c4 + l.c8 - l.c9)::numeric AS qty,
         l.c6 AS ult_compra, l.c7 AS ult_venta
    FROM kepler_ods.kdil l WHERE l.c1 = l.sucursal`;

const COSTO = `SELECT k.sucursal AS suc, btrim(k.c2) AS sku, k.c16::numeric AS costo FROM kepler_ods.kdik k WHERE k.c1 = k.sucursal`;

const ULTIMO = `
  ult AS (SELECT m.sucursal AS suc, max(m.c9::date) AS fecha FROM kepler_ods.kdm1 m
           WHERE m.c2='N' AND m.c3='A' AND m.c4=45 AND m.c43='N' AND m.c1=m.sucursal AND m.c9 >= '2026-09-01' GROUP BY 1),
  contados AS (SELECT DISTINCT m.sucursal AS suc, btrim(l.c8) AS sku FROM kepler_ods.kdm1 m
           JOIN ult u ON u.suc=m.sucursal AND m.c9::date=u.fecha
           JOIN kepler_ods.kdm2 l ON l.sucursal=m.sucursal AND l.c1=m.c1 AND l.c2=m.c2 AND l.c3=m.c3 AND l.c4=m.c4 AND l.c5=m.c5 AND l.c6=m.c6
          WHERE m.c2='N' AND m.c3='A' AND m.c4=45 AND m.c43='N' AND m.c1=m.sucursal)`;

const A = [
  {
    id: 'A1', titulo: 'Inventarios físicos registrados en Kepler, por sucursal y fecha (exactitud por renglón)',
    nota: 'exactitud = productos contados que NO generaron ajuste / productos contados. tipo = carga_inicial cuando todo lo contado entró como sobrante (no es un conteo).',
    sql: `WITH r AS (${RENGLONES})
      SELECT suc, fecha,
        count(DISTINCT sku) FILTER (WHERE td=45) AS contados,
        count(DISTINCT sku) FILTER (WHERE td=30 AND nat='A') AS sobrantes,
        count(DISTINCT sku) FILTER (WHERE td=30 AND nat='D') AS faltantes,
        CASE WHEN count(DISTINCT sku) FILTER (WHERE td=30 AND nat='A') >= 0.95 * count(DISTINCT sku) FILTER (WHERE td=45)
             THEN 'carga_inicial' ELSE 'conteo' END AS tipo,
        round(100.0 * (1 - (count(DISTINCT sku) FILTER (WHERE td=30))::numeric / nullif(count(DISTINCT sku) FILTER (WHERE td=45),0)), 1) AS exactitud_pct
      FROM r GROUP BY 1,2 HAVING count(*) FILTER (WHERE td=45) > 0 ORDER BY 1,2`,
  },
  {
    id: 'A1b', titulo: 'Control del valor: los 8 sobrantes más caros de Yurécuaro 15-jun-2026',
    nota: 'Si el costo unitario viene en otra unidad que la cantidad, el valor de la diferencia es falso.',
    sql: `WITH r AS (${RENGLONES} AND m.sucursal='04' AND m.c9::date='2026-06-15')
      SELECT s.sku, left(s.uni,6) AS unidad, s.qty AS sobrante, a.qty AS contado, round(s.costo,2) AS costo_unit, round(s.imp) AS importe
        FROM r s LEFT JOIN r a ON a.sku=s.sku AND a.td=45
       WHERE s.td=30 AND s.nat='A' ORDER BY s.imp DESC NULLS LAST LIMIT 8`,
  },
  {
    id: 'A2', titulo: 'Universo HOY por sucursal: productos con existencia positiva y negativa (almacén principal)',
    nota: 'Con cuadre a cero, un negativo no encontrado pasa a 0: entra al folio. sin_costo = existencia ≠ 0 sin costo en kdik.',
    sql: `WITH e AS (${EXISTENCIA}), c AS (${COSTO})
      SELECT e.suc, count(*) FILTER (WHERE qty > 0) AS positivos, count(*) FILTER (WHERE qty < 0) AS negativos,
             count(*) FILTER (WHERE qty <> 0 AND (costo IS NULL OR costo <= 0)) AS sin_costo
        FROM e LEFT JOIN c USING (suc, sku) WHERE e.suc IN ${SUCS} GROUP BY 1 ORDER BY 1`,
  },
  {
    id: 'A3', titulo: 'Lo NO contado en el último inventario que existía antes y HOY sigue en positivo, con su CONTROL',
    nota: '«ya existía» = última compra anterior al inventario. pct_sin_venta = de esos, cuántos no se han vendido desde. CONTROL = la misma proporción en lo que SÍ se contó.',
    sql: `WITH ${ULTIMO}, e AS (${EXISTENCIA})
      SELECT e.suc, u.fecha AS ultimo_inventario,
        count(*) FILTER (WHERE e.qty > 0 AND ct.sku IS NULL AND (e.ult_compra IS NULL OR e.ult_compra::date < u.fecha)) AS no_contado_positivo,
        round(100.0 * count(*) FILTER (WHERE e.qty > 0 AND ct.sku IS NULL AND (e.ult_compra IS NULL OR e.ult_compra::date < u.fecha) AND (e.ult_venta IS NULL OR e.ult_venta::date < u.fecha))
          / nullif(count(*) FILTER (WHERE e.qty > 0 AND ct.sku IS NULL AND (e.ult_compra IS NULL OR e.ult_compra::date < u.fecha)),0), 1) AS pct_sin_venta,
        round(100.0 * count(*) FILTER (WHERE e.qty > 0 AND ct.sku IS NOT NULL AND (e.ult_compra IS NULL OR e.ult_compra::date < u.fecha) AND (e.ult_venta IS NULL OR e.ult_venta::date < u.fecha))
          / nullif(count(*) FILTER (WHERE e.qty > 0 AND ct.sku IS NOT NULL AND (e.ult_compra IS NULL OR e.ult_compra::date < u.fecha)),0), 1) AS control_pct_sin_venta_contados
      FROM e JOIN ult u ON u.suc=e.suc LEFT JOIN contados ct ON ct.suc=e.suc AND ct.sku=e.sku
      WHERE e.suc IN ${SUCS} GROUP BY 1,2 ORDER BY 1`,
  },
  {
    id: 'A4', titulo: 'Diferencias que son múltiplo exacto de un factor de empaque (2026, sucursales 01–06), con CONTROL',
    nota: 'CONTROL = cantidades contadas en las actas. Si las diferencias no son más «múltiplo» que lo contado, la regla «múltiplo = error de unidad» no tiene señal aquí.',
    sql: `WITH r AS (${RENGLONES} AND m.c9 >= '2026-03-01' AND m.sucursal IN ('01','02','03','04','05','06')),
           f AS (SELECT sucursal AS suc, sku, factor_dos, factor_tres FROM analytics.v_kepler_standard_cost)
      SELECT CASE WHEN r.td=45 THEN 'control: contado' WHEN r.nat='A' THEN 'sobrante' ELSE 'faltante' END AS grupo,
        count(*) FILTER (WHERE greatest(coalesce(f.factor_dos,0), coalesce(f.factor_tres,0)) > 1) AS con_factor,
        round(100.0 * count(*) FILTER (WHERE abs(r.qty) > 0 AND ((f.factor_dos > 1 AND abs(r.qty) % f.factor_dos = 0) OR (f.factor_tres > 1 AND abs(r.qty) % f.factor_tres = 0)))
          / nullif(count(*) FILTER (WHERE greatest(coalesce(f.factor_dos,0), coalesce(f.factor_tres,0)) > 1),0), 1) AS pct_multiplo
      FROM r LEFT JOIN f ON f.suc=r.suc AND f.sku=r.sku GROUP BY 1 ORDER BY 1`,
  },
  {
    id: 'A5', titulo: 'Ubicaciones dadas de alta por sucursal y zona (T = tienda, B = bodega)',
    nota: 'El mapa es el universo de cobertura del cuadre a cero.',
    sql: `SELECT w.kepler_code AS suc, coalesce(b.zona,'(sin zona)') AS zona, count(*) AS ubicaciones,
             count(*) FILTER (WHERE b.pick_sequence IS NOT NULL) AS con_orden, count(DISTINCT b.pasillo) AS pasillos
        FROM commercial.warehouse_bins b JOIN commercial.warehouses w ON w.id=b.warehouse_id
       WHERE b.active GROUP BY 1,2 ORDER BY 1,2`,
  },
  {
    id: 'A6', titulo: 'Folios de conteo de la Suite por estado',
    sql: `SELECT status, count(*) AS folios, min(created_at)::date AS desde, max(created_at)::date AS hasta,
             count(*) FILTER (WHERE reconciled_at IS NOT NULL) AS reconciliados
        FROM commercial.inventory_counts GROUP BY 1 ORDER BY 2 DESC`,
  },
  {
    id: 'A7', titulo: 'Ritmo de captura en los folios vivos (huecos de más de 10 min no cuentan)',
    nota: 'Muestra chica: es el arranque del piloto, no un ritmo. Se vuelve a correr al cerrar el folio.',
    sql: `WITH s AS (
        SELECT c.folio, s.applied_by, s.applied_at, s.slot,
               extract(epoch FROM s.applied_at - lag(s.applied_at) OVER (PARTITION BY s.count_id, s.applied_by ORDER BY s.applied_at))/60.0 AS gap
          FROM commercial.inventory_count_scan_log s JOIN commercial.inventory_counts c ON c.id=s.count_id
         WHERE c.status <> 'cancelled')
      SELECT folio, slot, count(DISTINCT applied_by) AS personas, count(*) AS capturas,
             round((sum(gap) FILTER (WHERE gap <= 10))::numeric, 1) AS min_activos,
             round(60.0 * count(*) / nullif(sum(gap) FILTER (WHERE gap <= 10), 0)::numeric, 1) AS capturas_por_hora_persona
        FROM s GROUP BY 1,2 ORDER BY 1,2`,
  },
  {
    id: 'A8', titulo: 'Documentos de venta POS (U-D-10) por día de la semana, últimos 90 días, sucursales 01–08',
    nota: 'isodow 1 = lunes … 7 = domingo. Es un documento por corte de caja, no por ticket: mide cuándo opera la tienda, no cuánto vende.',
    sql: `SELECT extract(isodow FROM m.c9)::int AS dia, count(*) AS docs,
             min(substr(m.c69,1,2)) AS primera_hora, max(substr(m.c69,1,2)) AS ultima_hora
        FROM kepler_ods.kdm1 m
       WHERE m.c2='U' AND m.c3='D' AND m.c4=10 AND m.c43='N' AND m.c9 >= now() - interval '90 days' AND m.sucursal IN ${SUCS}
       GROUP BY 1 ORDER BY 1`,
  },
  {
    id: 'A9', titulo: 'Clases ABC vigentes por sucursal (analytics.v_abc_class)',
    sql: `SELECT w.kepler_code AS suc, a.abc_class AS clase, count(*) AS productos
        FROM analytics.v_abc_class a JOIN commercial.warehouses w ON w.id=a.warehouse_id
       WHERE w.kepler_code ~ '^0[1-8]$' GROUP BY 1,2 ORDER BY 1,2`,
  },
  // ── A11 · ¿El costo con que se valuaría la diferencia corresponde a la unidad base? ───────────
  {
    id: 'A11', titulo: 'Costo incoherente con la unidad base: productos con existencia ≠ 0, por sucursal (01–08)',
    nota: 'Árbitro: el veredicto que YA existe, `v_kepler_standard_cost.peldano_reposicion` (kdik.c16 contra los peldaños de la ficha c77/c78/c79 de la MISMA sucursal). '
      + 'de_caja = c16 casa con el costo de la unidad dos o tres (±25 %): costo de caja sobre una cantidad en base. inverosimil = c16 < la mitad del costo base. '
      + 'no_resuelto = c16 ≥ 2× la base sin casar con ningún peldaño. sin_juicio = sin costo en kdik, sin estándar en la ficha o sin fila en la vista (no se puede juzgar: se declara). '
      + '2º testigo, al lado y NO sumado: cat_contradice = `v_erp_unit_cost.veredicto = contradicho_por_factor` (kdik contra el CATÁLOGO). '
      + 'salidas_fuera = el costo promedio de lo que YA salió (kdik.c9/c6) fuera de [0.5×, 2×] la base de la ficha: la historia de la valuación quedó contaminada aunque el c16 de hoy esté bien.',
    sql: `WITH e AS (${EXISTENCIA}),
           k AS (SELECT sucursal AS suc, btrim(c2) AS sku, c6::numeric AS c6, c9::numeric AS c9 FROM kepler_ods.kdik WHERE c1 = sucursal),
           u AS (SELECT w.kepler_code AS suc, x.sku::text AS sku, x.veredicto FROM analytics.v_erp_unit_cost x
                   JOIN commercial.warehouses w ON w.id = x.warehouse_id WHERE w.kepler_code IN ${SUCS})
      SELECT e.suc, count(*) AS con_existencia,
        count(*) FILTER (WHERE s.peldano_reposicion = 'base') AS coherente_base,
        count(*) FILTER (WHERE s.peldano_reposicion IN ('unidad_dos','unidad_tres')) AS de_caja,
        count(*) FILTER (WHERE s.peldano_reposicion = 'testigo_inverosimil') AS inverosimil,
        count(*) FILTER (WHERE s.peldano_reposicion = 'no_resuelto') AS no_resuelto,
        count(*) FILTER (WHERE s.peldano_reposicion IN ('unidad_dos','unidad_tres','testigo_inverosimil','no_resuelto')) AS incoherente,
        round(100.0 * count(*) FILTER (WHERE s.peldano_reposicion IN ('unidad_dos','unidad_tres','testigo_inverosimil','no_resuelto'))
          / nullif(count(*) FILTER (WHERE s.peldano_reposicion IS NOT NULL), 0), 1) AS pct_incoherente_de_juzgables,
        count(*) FILTER (WHERE s.peldano_reposicion IS NULL) AS sin_juicio,
        count(*) FILTER (WHERE u.veredicto = 'contradicho_por_factor') AS cat_contradice,
        count(*) FILTER (WHERE k.c6 > 0 AND s.costo_estandar > 0 AND (k.c9 / k.c6) / s.costo_estandar NOT BETWEEN 0.5 AND 2) AS salidas_fuera
        FROM e LEFT JOIN analytics.v_kepler_standard_cost s ON s.sucursal = e.suc AND s.sku = e.sku
               LEFT JOIN k ON k.suc = e.suc AND k.sku = e.sku
               LEFT JOIN u ON u.suc = e.suc AND u.sku = e.sku
       WHERE e.suc IN ${SUCS} AND e.qty <> 0 AND e.sku NOT IN ('00001','00002','00022')
       GROUP BY 1 ORDER BY 1`,
  },
  {
    id: 'A11b', titulo: 'CONTROL de A11: el caso conocido, Yurécuaro (04) SKU 20607 «VUALA VAINILLA», por cada costo que lo toca',
    nota: 'Respuesta conocida por otro camino [A1b]: el sobrante del acta del 15-jun-2026 se valuó a $949.25 la PZA, y la ficha dice PZA $12.49 · PAQ×6 · CJA×60. '
      + 'Misma regla de peldaños de la vista, aplicada a cada costo. Si el renglón «acta» NO sale marcado, la regla no ve el caso y A11 no vale.',
    sql: `WITH f AS (SELECT costo_estandar AS base, factor_dos AS f2, factor_tres AS f3, peldano_reposicion FROM analytics.v_kepler_standard_cost WHERE sucursal='04' AND sku='20607'),
           c AS (
             SELECT 'kdik.c16 HOY (con el que se valuaría el ajuste)' AS costo_de, c16::numeric AS costo FROM kepler_ods.kdik WHERE sucursal='04' AND c1='04' AND btrim(c2)='20607'
             UNION ALL
             SELECT 'kdik.c9/c6 (promedio de lo que YA salió)', round(c9::numeric / nullif(c6::numeric,0), 2) FROM kepler_ods.kdik WHERE sucursal='04' AND c1='04' AND btrim(c2)='20607'
             UNION ALL
             SELECT 'acta 15-jun-2026, sobrante N-A-30 (kdm2.c12)', max(l.c12::numeric) FROM kepler_ods.kdm1 m
               JOIN kepler_ods.kdm2 l ON l.sucursal=m.sucursal AND l.c1=m.c1 AND l.c2=m.c2 AND l.c3=m.c3 AND l.c4=m.c4 AND l.c5=m.c5 AND l.c6=m.c6
              WHERE m.sucursal='04' AND m.c1='04' AND m.c2='N' AND m.c3='A' AND m.c4=30 AND m.c43='N' AND m.c9::date='2026-06-15' AND btrim(l.c8)='20607')
      SELECT c.costo_de, round(c.costo, 2) AS costo, f.base AS base_ficha, round(c.costo / f.base, 2) AS razon,
        CASE WHEN c.costo IS NULL OR f.base IS NULL THEN 'sin_juicio'
             WHEN c.costo / f.base < 0.5 THEN 'testigo_inverosimil'
             WHEN f.f2 > 1 AND abs(c.costo / f.base / f.f2 - 1) <= 0.25 THEN 'unidad_dos'
             WHEN f.f3 > 1 AND abs(c.costo / f.base / f.f3 - 1) <= 0.25 THEN 'unidad_tres'
             WHEN c.costo / f.base < 2 THEN 'base'
             ELSE 'no_resuelto' END AS veredicto_peldano,
        f.peldano_reposicion AS veredicto_de_la_vista_hoy
        FROM c CROSS JOIN f`,
  },
  {
    id: 'A11c', titulo: 'CONTROL de A11 por un testigo independiente: la última compra (X-A-40 en el kardex) de cada producto juzgado',
    nota: 'Si «de_caja» es real, la última compra debió registrarse en otra unidad que la base y a un precio que casa con c16, nunca con el costo base de la ficha. '
      + 'compra_casa_c16 / compra_casa_base = precio de la compra (kdij.c13/c11) a ±10 % del c16 / del costo base de la ficha.',
    sql: `WITH e AS (${EXISTENCIA}),
           m AS (SELECT e.suc, e.sku, s.peldano_reposicion, s.costo_estandar, s.costo_reposicion, s.unidad_base
                   FROM e JOIN analytics.v_kepler_standard_cost s ON s.sucursal = e.suc AND s.sku = e.sku
                  WHERE e.suc IN ${SUCS} AND e.qty <> 0 AND s.peldano_reposicion IN ('base','unidad_dos','unidad_tres'))
      SELECT m.peldano_reposicion AS grupo, count(*) AS productos, count(x.c11) AS con_compra_en_kardex,
        count(*) FILTER (WHERE x.c11 > 0 AND btrim(x.c12) = btrim(m.unidad_base)) AS compra_en_unidad_base,
        count(*) FILTER (WHERE x.c11 > 0 AND abs(x.c13 / x.c11 / m.costo_reposicion - 1) <= 0.10) AS compra_casa_c16,
        count(*) FILTER (WHERE x.c11 > 0 AND abs(x.c13 / x.c11 / m.costo_estandar - 1) <= 0.10) AS compra_casa_base
        FROM m LEFT JOIN LATERAL (
          SELECT j.c11::numeric AS c11, j.c12, j.c13::numeric AS c13 FROM kepler_ods.kdij j
           WHERE j.sucursal = m.suc AND j.c1 = m.suc AND j.c3 = m.sku AND j.c4 = 'X' AND j.c5 = 'A' AND j.c6 = 40
           ORDER BY j.c10 DESC LIMIT 1) x ON true
       GROUP BY 1 ORDER BY 1`,
  },
  // ── A12 · ¿La existencia de las TIENDAS cuenta los traspasos? ──────────────────────────────────
  {
    id: 'A12', titulo: '¿kdil (c4 + c8 − c9) es la suma del kardex kdij (todas las entradas y salidas, traspasos incluidos)? Por sucursal, TODOS los SKU del almacén principal',
    nota: 'kdil.c4 = 0 en todas las filas de 00–08 (medido), así que kdil acumula desde el inicio de la ventana del kardex. cuadra = |kdil − (ΣE − ΣS)| < 0.001. '
      + 'CONTROL 1 (respuesta conocida): los SKU SIN ningún traspaso (U-D-41 ni U-A-50) deben cuadrar. '
      + 'Prueba de poder: si c9 NO contara los traspasos, c9 = ΣS − Σ(U-D-41) en los SKU que tienen salida por traspaso: la columna c9_sin_traspasos cuenta esos casos. '
      + 'La fila 00 (CEDIS/oficinas, excluida del plan) va como CONTRASTE, no como cifra.',
    sql: `WITH j AS (
        SELECT sucursal AS suc, c3 AS sku,
               sum(c11) FILTER (WHERE c30='E') AS e, sum(c11) FILTER (WHERE c30='S') AS s,
               sum(c11) FILTER (WHERE c30='S' AND c4='U' AND c5='D' AND c6=41) AS s41,
               count(*) FILTER (WHERE c4='U' AND ((c5='D' AND c6=41) OR (c5='A' AND c6=50))) AS n_tras
          FROM kepler_ods.kdij WHERE sucursal IN ('00','01','02','03','04','05','06','07','08') AND c1 = sucursal GROUP BY 1,2),
      v AS (SELECT sucursal AS suc, min(c10)::date AS desde FROM kepler_ods.kdij
             WHERE sucursal IN ('00','01','02','03','04','05','06','07','08') AND c1 = sucursal GROUP BY 1),
      x AS (SELECT l.sucursal AS suc, l.c9 AS c9, coalesce(j.s,0) AS s, coalesce(j.s41,0) AS s41, coalesce(j.n_tras,0) AS n_tras,
                   abs((l.c4 + l.c8 - l.c9) - (coalesce(j.e,0) - coalesce(j.s,0))) < 0.001 AS cuadra
              FROM kepler_ods.kdil l LEFT JOIN j ON j.suc = l.sucursal AND j.sku = l.c3
             WHERE l.sucursal IN ('00','01','02','03','04','05','06','07','08') AND l.c1 = l.sucursal
               AND btrim(l.c3) NOT IN ('00001','00002','00022'))
      SELECT x.suc, v.desde AS kardex_desde, count(*) AS skus,
        count(*) FILTER (WHERE cuadra) AS cuadran, round(100.0 * count(*) FILTER (WHERE cuadra) / count(*), 2) AS pct,
        count(*) FILTER (WHERE n_tras = 0) AS control_sin_traspaso, count(*) FILTER (WHERE n_tras = 0 AND cuadra) AS control_cuadran,
        count(*) FILTER (WHERE n_tras > 0) AS con_traspaso, count(*) FILTER (WHERE n_tras > 0 AND cuadra) AS con_traspaso_cuadran,
        count(*) FILTER (WHERE s41 <> 0) AS con_salida_traspaso,
        count(*) FILTER (WHERE s41 <> 0 AND abs(c9 - s) < 0.001) AS c9_cuenta_traspasos,
        count(*) FILTER (WHERE s41 <> 0 AND abs(c9 - (s - s41)) < 0.001) AS c9_sin_traspasos
        FROM x JOIN v USING (suc) GROUP BY 1,2 ORDER BY 1`,
  },
  {
    id: 'A12b', titulo: 'Los documentos de traspaso (U-D-41 enviado, U-A-50 recibido) contra el kardex de la misma sucursal, en su ventana',
    nota: 'Testigo independiente de kdil/kdij: los renglones de los documentos (kdm2, sin duplicados, cabecera no cancelada c43 <> C, almacén principal), '
      + 'de la fecha en que arranca el kardex de la plaza hasta antier. Si un traspaso falta en el kardex, también falta en kdil (A12).',
    sql: `WITH v AS (SELECT sucursal AS suc, min(c10) AS desde FROM kepler_ods.kdij
              WHERE sucursal IN ('00','01','02','03','04','05','06','07','08') AND c1 = sucursal GROUP BY 1),
      d AS (SELECT y.suc, y.nat, y.tipo, y.serie, y.folio, y.sku, sum(y.qty) AS qty FROM (
              SELECT DISTINCT ON (l.sucursal, l.c1, l.c2, l.c3, l.c4, l.c5, l.c6, l.c7)
                     l.sucursal AS suc, l.c3 AS nat, l.c4 AS tipo, l.c5 AS serie, l.c6 AS folio, btrim(l.c8) AS sku, l.c9::numeric AS qty
                FROM kepler_ods.kdm1 m
                JOIN kepler_ods.kdm2 l ON l.sucursal=m.sucursal AND l.c1=m.c1 AND l.c2=m.c2 AND l.c3=m.c3 AND l.c4=m.c4 AND l.c5=m.c5 AND l.c6=m.c6
                JOIN v ON v.suc = m.sucursal
               WHERE m.sucursal IN ('00','01','02','03','04','05','06','07','08') AND m.c1 = m.sucursal AND m.c2 = 'U' AND m.c43 <> 'C'
                 AND ((m.c3='D' AND m.c4=41) OR (m.c3='A' AND m.c4=50))
                 AND m.c9 >= v.desde AND m.c9 < date_trunc('day', now()) - interval '1 day') y
             GROUP BY 1,2,3,4,5,6),
      k AS (SELECT sucursal AS suc, c5 AS nat, c6 AS tipo, c7 AS serie, c8 AS folio, c3 AS sku, sum(c11)::numeric AS qty FROM kepler_ods.kdij
             WHERE sucursal IN ('00','01','02','03','04','05','06','07','08') AND c1 = sucursal AND c4 = 'U'
               AND ((c5='D' AND c6=41) OR (c5='A' AND c6=50)) GROUP BY 1,2,3,4,5,6)
      SELECT d.suc, 'U-' || d.nat || '-' || d.tipo AS doc, count(*) AS renglones_doc_sku, count(k.sku) AS en_kardex,
        count(*) FILTER (WHERE abs(k.qty - d.qty) < 0.001) AS misma_cantidad,
        round(sum(d.qty)) AS unidades_doc, round(sum(k.qty)) AS unidades_en_kardex
        FROM d LEFT JOIN k ON k.suc=d.suc AND k.nat=d.nat AND k.tipo=d.tipo AND k.serie=d.serie AND k.folio=d.folio AND k.sku=d.sku
       GROUP BY 1,2 ORDER BY 1,2`,
  },
  {
    id: 'A12c', titulo: 'CONTRASTE: los SKU «fantasma» de la sucursal 00 que el Balance de Kepler da en 0 — kdil, kardex y la existencia que Kepler calculó en su último movimiento',
    nota: 'Si kdil = kardex también aquí, el fantasma NO es «c9 no cuenta los traspasos»: es que la salida no está en el kardex de 00. '
      + 'kepler_tras_ultimo = kdij.c17 (existencia ANTES del movimiento, la calcula el cliente de Kepler) ± c11 del último renglón. '
      + 'Los cuatro primeros son los que el reporte da en 0; los cuatro últimos los que cuadran al dígito (memoria del 2026-12-01).',
    sql: `WITH s(sku, reporte) AS (VALUES ('42029',0),('65012',0),('02202',0),('42055',0),('08057',11648),('59038',64512),('63018',11544),('70070',12540)),
      j AS (SELECT c3 AS sku, sum(c11) FILTER (WHERE c30='E') - coalesce(sum(c11) FILTER (WHERE c30='S'),0) AS kardex,
                   sum(c11) FILTER (WHERE c30='S' AND c4='U' AND c5='D' AND c6=41) AS salidas_traspaso
              FROM kepler_ods.kdij WHERE sucursal='00' AND c1='00' AND c3 IN (SELECT sku FROM s) GROUP BY 1)
      SELECT s.sku, s.reporte AS balance_kepler, (l.c4 + l.c8 - l.c9) AS kdil, j.kardex, j.salidas_traspaso,
             (SELECT r.c17 + CASE WHEN r.c30='E' THEN r.c11 ELSE -r.c11 END FROM kepler_ods.kdij r
               WHERE r.sucursal='00' AND r.c1='00' AND r.c3=s.sku ORDER BY r.c10 DESC, r.c8 DESC LIMIT 1) AS kepler_tras_ultimo
        FROM s LEFT JOIN kepler_ods.kdil l ON l.sucursal='00' AND l.c1='00' AND l.c3=s.sku LEFT JOIN j ON j.sku=s.sku`,
  },
  // ── A13 · El factor de caja: ¿4.1 % o 17 de 17? ───────────────────────────────────────────────
  {
    id: 'A13', titulo: 'Factor de caja: el del código CJA del catálogo contra el del ERP (`display_box_factor`), con las DOS definiciones lado a lado',
    nota: 'Grano: un código de barras CJA vivo (`catalog.product_barcodes`). f_erp = GREATEST(COALESCE(resolved_product_box_factor.box_factor,1),1), la misma expresión de `v_erp_stock_on_hand`. '
      + 'def_M44 = coinciden / TODOS los códigos CJA (el ERP siempre «tiene» factor: su vacío se publica como 1). def_M56 = coinciden / códigos CJA que SÍ traen factor. '
      + 'cod_sin_factor = el código no trae factor (NULL): no puede coincidir ni contradecir. erp_default = el factor del ERP es el 1 de relleno (source=default). '
      + 'Árbitro tercero: la ficha de Kepler (v_kepler_unit_ladder, el peldaño rotulado CJA, 01–08; ficha_ambigua = plazas con factores distintos).',
    sql: `WITH cja AS (
        SELECT b.product_id, b.source AS bsrc, NULLIF(b.factor, 0) AS f_cod FROM catalog.product_barcodes b
         WHERE upper(btrim(b.unit)) = 'CJA' AND b.deleted_at IS NULL AND coalesce(b.activo, true) AND b.product_id IS NOT NULL),
      erp AS (SELECT r.product_id, GREATEST(COALESCE(r.box_factor, 1), 1) AS f_erp, r.source AS esrc FROM analytics.resolved_product_box_factor r),
      fic AS (SELECT p.id AS product_id, min(x.f) AS f_min, max(x.f) AS f_max
                FROM (SELECT l.sku, (CASE WHEN upper(btrim(l.u2_label)) = 'CJA' THEN l.f2_cap WHEN upper(btrim(l.u3_label)) = 'CJA' THEN l.f3_cap END)::numeric AS f
                        FROM analytics.v_kepler_unit_ladder l WHERE l.sucursal IN ${SUCS}) x
                JOIN catalog.products p ON p.sku = x.sku AND p.deleted_at IS NULL
               WHERE x.f > 1 GROUP BY 1),
      uni AS (
        SELECT '1 · folio INV-2026-00010 (01) — universo de M44'::text AS universo, i.product_id FROM commercial.inventory_count_items i
          JOIN commercial.inventory_counts c ON c.id = i.count_id WHERE c.folio = 'INV-2026-00010'
        UNION SELECT '2 · folio INV-2026-00017 (04) — el folio vivo de M56', i.product_id FROM commercial.inventory_count_items i
          JOIN commercial.inventory_counts c ON c.id = i.count_id WHERE c.folio = 'INV-2026-00017'
        UNION SELECT '3 · almacén 04 entero (kdil) — «los del almacén» de M56', p.id FROM kepler_ods.kdil l
          JOIN catalog.products p ON p.sku = btrim(l.c3) AND p.deleted_at IS NULL WHERE l.sucursal = '04' AND l.c1 = '04'
        UNION SELECT '4 · catálogo entero', product_id FROM cja)
      SELECT u.universo, count(*) AS codigos_cja,
        count(*) FILTER (WHERE c.f_cod = e.f_erp) AS coinciden,
        round(100.0 * count(*) FILTER (WHERE c.f_cod = e.f_erp) / count(*), 1) AS def_m44_pct,
        count(*) FILTER (WHERE c.f_cod IS NOT NULL) AS con_factor_en_codigo,
        round(100.0 * count(*) FILTER (WHERE c.f_cod = e.f_erp) / nullif(count(*) FILTER (WHERE c.f_cod IS NOT NULL), 0), 1) AS def_m56_pct,
        count(*) FILTER (WHERE c.f_cod IS NULL) AS cod_sin_factor,
        count(*) FILTER (WHERE c.f_cod IS NULL AND c.bsrc = 'wincaja') AS sin_factor_de_wincaja,
        count(*) FILTER (WHERE c.f_cod = e.f_erp AND c.f_cod = 1 AND coalesce(e.esrc, 'default') = 'default') AS coinciden_1_contra_relleno,
        count(*) FILTER (WHERE c.f_cod > 1 AND c.f_cod = e.f_erp) AS coinciden_mayor_a_1,
        count(*) FILTER (WHERE c.f_cod > 1) AS cod_mayor_a_1,
        count(*) FILTER (WHERE coalesce(e.esrc, 'default') = 'default') AS erp_default,
        count(*) FILTER (WHERE f.f_min = f.f_max) AS con_ficha_cja,
        count(*) FILTER (WHERE f.f_min = f.f_max AND e.f_erp = f.f_min) AS erp_igual_ficha,
        count(*) FILTER (WHERE f.f_min = f.f_max AND c.f_cod IS NOT NULL) AS cod_con_factor_y_ficha,
        count(*) FILTER (WHERE f.f_min = f.f_max AND c.f_cod = f.f_min) AS cod_igual_ficha,
        count(*) FILTER (WHERE f.f_min <> f.f_max) AS ficha_ambigua
        FROM uni u JOIN cja c ON c.product_id = u.product_id
        LEFT JOIN erp e ON e.product_id = c.product_id LEFT JOIN fic f ON f.product_id = c.product_id
       GROUP BY 1 ORDER BY 1`,
  },
];

const fmt = (v) => (v instanceof Date ? v.toISOString().slice(0, 10) : v == null ? '—' : String(v));

(async () => {
  const out = [];
  out.push(`# Análisis de línea base — cuadre a cero (generado ${new Date().toISOString().slice(0, 16)}Z)`, '');
  out.push(`Host: \`${new URL(url).host}\``);
  await knex.transaction(async (trx) => {
    await trx.raw('SET TRANSACTION READ ONLY');
    await trx.raw("SET LOCAL statement_timeout = '180s'");
    const { rows } = await trx.raw('SELECT system_identifier::text AS s FROM pg_control_system()');
    const sid = rows[0].s;
    out.push(`system_identifier: \`${sid}\` ${sid === SID_PROD ? '(prod viva)' : '⛔ NO es prod viva'}`, '');
    for (const q of A) {
      const t0 = Date.now();
      out.push(`## ${q.id} · ${q.titulo}`, '');
      if (q.nota) out.push(`> ${q.nota}`, '');
      try {
        await trx.raw('SAVEPOINT q');
        const { rows: rs } = await trx.raw(q.sql);
        if (!rs.length) { out.push('_Sin filas._', ''); continue; }
        const cols = Object.keys(rs[0]);
        out.push(`| ${cols.join(' | ')} |`, `|${cols.map(() => '---').join('|')}|`);
        for (const r of rs) out.push(`| ${cols.map((c) => fmt(r[c])).join(' | ')} |`);
        out.push('', `_${rs.length} filas · ${Date.now() - t0} ms_`, '');
      } catch (e) {
        await trx.raw('ROLLBACK TO SAVEPOINT q');
        out.push(`⛔ **NO MEDIDO**: ${e.message.slice(0, 200)}`, '');
      }
    }
  });
  await knex.destroy();
  const txt = out.join('\n');
  if (process.argv[2]) { fs.writeFileSync(process.argv[2], txt, 'utf8'); console.log('escrito', process.argv[2]); } else console.log(txt);
})().catch(async (e) => { console.error('ERR', e.message); await knex.destroy(); process.exit(1); });
