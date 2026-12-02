'use strict';

/**
 * [ICR.Z.A] Análisis de línea base del inventario físico total con «cuadre a cero».
 *
 * TODA cifra del plan `FASE_ICR_PLAN_CUADRE_A_CERO.md` sale de una de estas consultas (A1…A9).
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
