'use strict';

/**
 * [ICR.Z0.1][ICR.Z0.4] Verificación, en SÓLO LECTURA, de las dos vistas C0 del cuadre a cero ANTES de
 * crearlas en prod: corre el SELECT exacto de cada migración como subconsulta (no crea nada) y lo
 * contrasta con testigos independientes.
 *
 *   Vista 1 · analytics.v_inventory_count_book   (mig 20261201213231)
 *     V1.a  testigo A2 de analisis-cuadre-a-cero.js (kdil crudo, positivos y negativos por sucursal)
 *     V1.b  la vista, por sucursal
 *     V1.c  el puente A2 → vista: lo que A2 cuenta y la vista no, con su motivo (pseudo-SKU, sin ficha)
 *     V1.d  contra la hermana v_erp_stock_on_hand: positivos idénticos, negativos aplastados a 0 allá
 *     V1.e  CONTROL NEGATIVO (regla 12): la hermana, con su piso, pasada por el mismo puente → tiene
 *           que salir en ROJO (0 negativos donde A2 ve cientos). Si sale verde, el puente no mide.
 *     V1.f  tiempo de la siembra de UN almacén (como la lee openCount)
 *
 *   Vista 2 · analytics.v_inventory_cut_documents (mig 20261201213233)
 *     V2.a  filas = documentos vivos de la fuente (30 d), sin duplicar, todos con clase y hora
 *     V2.b  la lista de tipos contra el KARDEX (180 d): un tipo que mueve inventario y no está, aparece
 *     V2.c  tránsito contra la OTRA implementación (IC.26, v_kepler_transfers_in_transit, 60 d)
 *     V2.d  ejemplo de uso: último/primer folio por tipo y tránsito al corte, con su tiempo
 *
 * SÓLO LECTURA: transacción READ ONLY, statement_timeout; imprime el host (nunca la URL) y el
 * system_identifier. Prod viva = 7688376744939610156. Fija app.tenant_id (las vistas son
 * security_invoker y catalog.products / commercial.warehouses tienen RLS forzado).
 *
 * Uso:  node database/scripts/icr/verifica-libro-y-documentos-del-corte.js [sucursal] [corte 'YYYY-MM-DD HH:MM'] [salida.md]
 *       (lee PROD_DB_URL del .env). Por omisión: sucursal 04, corte = hoy 00:00.
 */
const path = require('path');
const fs = require('fs');
const R = path.join(__dirname, '..', '..', '..');
require(path.join(R, 'node_modules/dotenv')).config({ path: path.join(R, '.env'), quiet: true });
const url = process.env.PROD_DB_URL;
// Los timestamp SIN zona (captured_at: hora local de la sucursal) y las fechas se leen como TEXTO:
// node-pg los convertiría con la zona de la laptop y los imprimiría corridos 6 horas.
const pgTypes = require(path.join(R, 'node_modules/pg')).types;
pgTypes.setTypeParser(1114, (s) => s);
pgTypes.setTypeParser(1082, (s) => s);
const knex = require(path.join(R, 'node_modules/knex'))({ client: 'pg', connection: url, pool: { min: 0, max: 1 } });
const MIG = path.join(R, 'database', 'migrations-newdb');
const LIBRO = require(path.join(MIG, '20261201213231_icr_z_c0_existencia_sin_piso_para_el_folio_total.js')).SELECT_SQL;
const DOCS = require(path.join(MIG, '20261201213233_icr_z_c0_documentos_del_corte_y_transito.js')).SELECT_SQL;

const SID_PROD = '7688376744939610156';
const TENANT = '00000000-0000-0000-0000-00000000d01c';
const SUCS = `('01','02','03','04','05','06','07','08')`;
const SUC = process.argv[2] || '04';
const CORTE = process.argv[3] || null; // null = hoy 00:00

// Copia TEXTUAL de A2 en analisis-cuadre-a-cero.js (no se importa: ese archivo no exporta). Si allá
// cambia, el testigo de aquí deja de ser el mismo: se nota en V1.a contra el reporte del análisis.
const EXISTENCIA = `
  SELECT l.sucursal AS suc, btrim(l.c3) AS sku, (l.c4 + l.c8 - l.c9)::numeric AS qty,
         l.c6 AS ult_compra, l.c7 AS ult_venta
    FROM kepler_ods.kdil l WHERE l.c1 = l.sucursal`;
const COSTO = `SELECT k.sucursal AS suc, btrim(k.c2) AS sku, k.c16::numeric AS costo FROM kepler_ods.kdik k WHERE k.c1 = k.sucursal`;

/** El puente: kdil por (sucursal, SKU) → lo que la vista DEBE contener, con el motivo de lo que no. */
const puente = (libro) => `
  WITH e AS (${EXISTENCIA}),
       ficha AS (SELECT DISTINCT ON (sku) sku::text AS sku, id FROM catalog.products
                  WHERE deleted_at IS NULL ORDER BY sku, created_at),
       esperado AS (
         SELECT e.suc, f.id AS product_id, sum(e.qty) AS qty
           FROM e JOIN ficha f ON f.sku = e.sku
          WHERE e.suc IN ${SUCS} AND e.sku NOT IN ('00001','00002','00022')
          GROUP BY 1, 2 HAVING sum(e.qty) <> 0),
       libro AS (SELECT w.kepler_code AS suc, l.product_id, l.qty_stock_units AS qty
                   FROM (${libro}) l JOIN commercial.warehouses w ON w.id = l.warehouse_id
                  WHERE w.kepler_code IN ${SUCS} AND l.qty_stock_units <> 0)
  SELECT coalesce(x.suc, l.suc) AS suc,
         count(*) FILTER (WHERE x.qty > 0)                                AS esperados_pos,
         count(*) FILTER (WHERE x.qty < 0)                                AS esperados_neg,
         count(*) FILTER (WHERE l.qty > 0)                                AS libro_pos,
         count(*) FILTER (WHERE l.qty < 0)                                AS libro_neg,
         count(*) FILTER (WHERE x.qty IS NOT NULL AND l.qty IS NULL)      AS faltan_en_libro,
         count(*) FILTER (WHERE x.qty IS NULL AND l.qty IS NOT NULL)      AS sobran_en_libro,
         count(*) FILTER (WHERE x.qty <> l.qty)                           AS cantidad_distinta,
         CASE WHEN count(*) FILTER (WHERE x.qty IS NULL OR l.qty IS NULL OR x.qty <> l.qty) = 0
              THEN 'VERDE' ELSE 'ROJO' END                                AS veredicto
    FROM esperado x FULL JOIN libro l ON l.suc = x.suc AND l.product_id = x.product_id
   GROUP BY 1 ORDER BY 1`;

const corteSql = CORTE ? `'${CORTE.replace(/'/g, '')}'::timestamp` : `current_date::timestamp`;

const Q = [
  {
    id: 'V1.a', titulo: 'Testigo A2 (copia textual): positivos y negativos por sucursal, kdil crudo',
    sql: `WITH e AS (${EXISTENCIA}), c AS (${COSTO})
      SELECT e.suc, count(*) FILTER (WHERE qty > 0) AS positivos, count(*) FILTER (WHERE qty < 0) AS negativos,
             count(*) FILTER (WHERE qty <> 0 AND (costo IS NULL OR costo <= 0)) AS sin_costo
        FROM e LEFT JOIN c USING (suc, sku) WHERE e.suc IN ${SUCS} GROUP BY 1 ORDER BY 1`,
  },
  {
    id: 'V1.b', titulo: 'La vista v_inventory_count_book, por sucursal (01–08 y CEDIS)',
    sql: `SELECT w.kepler_code AS suc, count(*) FILTER (WHERE l.qty_stock_units > 0) AS positivos,
                 count(*) FILTER (WHERE l.qty_stock_units < 0) AS negativos,
                 round(sum(l.qty_stock_units) FILTER (WHERE l.qty_stock_units < 0)) AS unidades_negativas
            FROM (${LIBRO}) l JOIN commercial.warehouses w ON w.id = l.warehouse_id GROUP BY 1 ORDER BY 1`,
  },
  {
    id: 'V1.c0', titulo: 'Lo que A2 cuenta y la vista no puede sembrar: pseudo-SKU y SKU sin ficha en catalog.products',
    sql: `WITH e AS (${EXISTENCIA})
      SELECT e.suc,
             count(*) FILTER (WHERE e.sku IN ('00001','00002','00022'))                                   AS pseudo_sku,
             count(*) FILTER (WHERE e.sku NOT IN ('00001','00002','00022')
                                AND NOT EXISTS (SELECT 1 FROM catalog.products p WHERE p.sku::text = e.sku AND p.deleted_at IS NULL)) AS sin_ficha,
             count(*) FILTER (WHERE e.sku NOT IN ('00001','00002','00022') AND e.qty < 0
                                AND NOT EXISTS (SELECT 1 FROM catalog.products p WHERE p.sku::text = e.sku AND p.deleted_at IS NULL)) AS sin_ficha_negativos
        FROM e WHERE e.suc IN ${SUCS} AND e.qty <> 0 GROUP BY 1 ORDER BY 1`,
  },
  { id: 'V1.c', titulo: 'Puente A2 → vista: lo esperado (A2 menos pseudo-SKU y sin ficha) contra la vista', sql: puente(LIBRO) },
  {
    id: 'V1.d', titulo: 'Contra la hermana v_erp_stock_on_hand (pierna kepler): positivos idénticos, negativos = 0 allá',
    sql: `WITH libro AS (SELECT warehouse_id, product_id, qty_stock_units AS q FROM (${LIBRO}) x),
               hermana AS (SELECT warehouse_id, product_id, qty_stock_units AS q FROM analytics.v_erp_stock_on_hand
                            WHERE source = 'kepler_ods' AND tenant_id = '${TENANT}')
          SELECT count(*) FILTER (WHERE l.q > 0) AS libro_pos, count(*) FILTER (WHERE l.q < 0) AS libro_neg,
                 count(*) FILTER (WHERE l.q > 0 AND (h.q IS NULL OR h.q <> l.q)) AS pos_distintos,
                 count(*) FILTER (WHERE l.q < 0 AND h.q = 0) AS neg_que_alla_son_0,
                 count(*) FILTER (WHERE l.q < 0 AND (h.q IS NULL OR h.q <> 0)) AS neg_no_aplastados,
                 (SELECT count(*) FROM hermana h2 WHERE h2.q > 0 AND NOT EXISTS
                    (SELECT 1 FROM libro l2 WHERE l2.warehouse_id = h2.warehouse_id AND l2.product_id = h2.product_id)) AS hermana_pos_que_faltan,
                 (SELECT count(*) FROM hermana h3 WHERE h3.q = 0) AS hermana_en_cero
            FROM libro l LEFT JOIN hermana h ON h.warehouse_id = l.warehouse_id AND h.product_id = l.product_id`,
  },
  {
    id: 'V1.e', titulo: 'CONTROL NEGATIVO: la hermana (con piso en 0) por el mismo puente — DEBE salir ROJO',
    sql: puente(`SELECT * FROM analytics.v_erp_stock_on_hand WHERE source = 'kepler_ods'`),
  },
  {
    id: 'V1.f', titulo: `Siembra de UN almacén (sucursal ${SUC}), como la leería openCount`,
    sql: `SELECT count(*) AS renglones, count(*) FILTER (WHERE qty_stock_units < 0) AS negativos
            FROM (${LIBRO}) l WHERE l.warehouse_id = (SELECT id FROM commercial.warehouses WHERE kepler_code = '${SUC}' AND deleted_at IS NULL)`,
  },
  {
    id: 'V2.a', titulo: 'Documentos del corte: la vista contra su fuente (30 d), sin duplicar, con clase y hora',
    sql: `WITH v AS (SELECT * FROM (${DOCS}) d WHERE d.document_date >= current_date - 30)
          SELECT (SELECT count(*) FROM v) AS vista, (SELECT count(DISTINCT doc_label) FROM v) AS llaves,
                 (SELECT count(*) FROM kepler_ods.kdm1 m JOIN commercial.warehouses w ON w.kepler_code = m.sucursal AND w.deleted_at IS NULL
                   WHERE m.c1 = m.sucursal AND btrim(coalesce(m.c43,'')) <> 'C' AND m.c9::date >= current_date - 30
                     AND (m.c2, m.c3, m.c4) IN (('U','D',10),('U','D',9),('U','D',41),('U','A',50),('X','A',40),('X','D',40),
                                               ('U','A',21),('U','A',25),('N','A',20),('N','D',5),('N','A',30),('N','D',30))) AS fuente,
                 (SELECT count(*) FROM v WHERE doc_class IS NULL) AS sin_clase,
                 (SELECT count(*) FROM v WHERE captured_at IS NULL) AS sin_hora`,
  },
  {
    id: 'V2.a2', titulo: 'Documentos por clase (30 d)',
    sql: `SELECT doc_class, doc_type, direction, count(*) AS docs,
                 count(*) FILTER (WHERE doc_class = 'traspaso_salida' AND receipt_count = 0) AS sin_recepcion,
                 count(*) FILTER (WHERE receipt_count > 1) AS recepcion_multiple
            FROM (${DOCS}) d WHERE d.document_date >= current_date - 30 GROUP BY 1, 2, 3 ORDER BY 1, 2`,
  },
  {
    id: 'V2.b', titulo: 'Tipos que el KARDEX mueve (180 d, almacén principal) y la vista NO tiene — debe salir vacío',
    sql: `SELECT j.c4||'-'||j.c5||'-'||j.c6 AS doc_type, count(*) AS renglones
            FROM kepler_ods.kdij j
           WHERE j.c1 = j.sucursal AND j.c10 >= current_date - 180
             AND (j.c4, j.c5, j.c6::int) NOT IN (('U','D',10),('U','D',9),('U','D',41),('U','A',50),('X','A',40),('X','D',40),
                                                 ('U','A',21),('U','A',25),('N','A',20),('N','D',5),('N','A',30),('N','D',30))
           GROUP BY 1 ORDER BY 2 DESC`,
  },
  {
    id: 'V2.c', titulo: 'Tránsito hoy contra IC.26 (otra implementación): embarques a sucursal sin recepción, 60 d, por (destino, folio)',
    nota: 'IC.26 cuenta como «en camino» también las cargas a RUTA (destino 01-00x, nunca tienen U-A-50) y no filtra recepciones canceladas; sólo ve embarques con renglones no-SER. Lo comparable es la columna *_a_sucursal.',
    sql: `WITH mia AS (SELECT DISTINCT counterpart_kepler_code AS destino, kepler_code AS origen, folio
                        FROM (${DOCS}) d
                       WHERE d.doc_genre = 'U' AND d.doc_nature = 'D' AND d.doc_group = 41 AND d.doc_class = 'traspaso_salida' AND d.receipt_count = 0 AND d.document_date >= current_date - 60),
               ic26 AS (SELECT DISTINCT t.kepler_code AS destino, btrim(f) AS folio
                          FROM analytics.v_kepler_transfers_in_transit t, unnest(string_to_array(t.folios, ',')) f),
               solo_ic26 AS (SELECT i.* FROM ic26 i WHERE NOT EXISTS (SELECT 1 FROM mia m WHERE m.destino = i.destino AND m.folio = i.folio)),
               solo_ic26_cancel AS (SELECT s.* FROM solo_ic26 s WHERE EXISTS (
                  SELECT 1 FROM kepler_ods.kdm1 h WHERE h.c2='U' AND h.c3='D' AND h.c4=41 AND h.c1=h.sucursal AND btrim(h.c6)=s.folio
                     AND btrim(coalesce(h.c43,''))='C'))
          SELECT (SELECT count(*) FROM mia) AS mia, (SELECT count(*) FROM ic26) AS ic26,
                 (SELECT count(*) FROM ic26 WHERE destino ~ '^[0-9]{2}$') AS ic26_a_sucursal,
                 (SELECT count(*) FROM solo_ic26 WHERE destino ~ '^[0-9]{2}$') AS solo_ic26_a_sucursal,
                 (SELECT count(*) FROM mia m JOIN ic26 i ON i.destino = m.destino AND i.folio = m.folio) AS en_las_dos,
                 (SELECT count(*) FROM solo_ic26) AS solo_ic26, (SELECT count(*) FROM solo_ic26_cancel) AS solo_ic26_cancelados,
                 (SELECT count(*) FROM mia m WHERE NOT EXISTS (SELECT 1 FROM ic26 i WHERE i.destino = m.destino AND i.folio = m.folio)) AS solo_mia`,
  },
  {
    id: 'V2.c2', titulo: 'Los que sólo ve la vista nueva (muestra): ¿tienen renglones de mercancía?',
    sql: `WITH mia AS (SELECT counterpart_kepler_code AS destino, kepler_code AS origen, serie, folio, document_date
                        FROM (${DOCS}) d
                       WHERE d.doc_genre = 'U' AND d.doc_nature = 'D' AND d.doc_group = 41 AND d.doc_class = 'traspaso_salida' AND d.receipt_count = 0 AND d.document_date >= current_date - 60),
               ic26 AS (SELECT DISTINCT t.kepler_code AS destino, btrim(f) AS folio
                          FROM analytics.v_kepler_transfers_in_transit t, unnest(string_to_array(t.folios, ',')) f)
          SELECT m.*, (SELECT count(*) FROM kepler_ods.kdm2 l WHERE l.sucursal = m.origen AND l.c1 = m.origen AND l.c2='U' AND l.c3='D'
                         AND l.c4=41 AND l.c5 = m.serie AND btrim(l.c6) = m.folio) AS renglones,
                      (SELECT count(*) FROM kepler_ods.kdm2 l WHERE l.sucursal = m.origen AND l.c1 = m.origen AND l.c2='U' AND l.c3='D'
                         AND l.c4=41 AND l.c5 = m.serie AND btrim(l.c6) = m.folio AND coalesce(btrim(l.c11),'') <> 'SER') AS renglones_no_ser
            FROM mia m WHERE NOT EXISTS (SELECT 1 FROM ic26 i WHERE i.destino = m.destino AND i.folio = m.folio)
           ORDER BY m.document_date DESC LIMIT 15`,
  },
  {
    id: 'V2.d1', titulo: `Último documento ANTES del corte, por tipo y serie (sucursal ${SUC}, corte ${CORTE || 'hoy 00:00'})`,
    sql: `SELECT DISTINCT ON (doc_type, serie) doc_type, serie, doc_class, folio, captured_at, document_date
            FROM (${DOCS}) d
           WHERE d.kepler_code = '${SUC}' AND d.captured_at < ${corteSql} AND d.document_date >= (${corteSql})::date - 31
           ORDER BY doc_type, serie, captured_at DESC, folio DESC`,
  },
  {
    id: 'V2.d2', titulo: `Primer documento DESPUÉS del corte, por tipo y serie (sucursal ${SUC})`,
    sql: `SELECT DISTINCT ON (doc_type, serie) doc_type, serie, doc_class, folio, captured_at, document_date
            FROM (${DOCS}) d
           WHERE d.kepler_code = '${SUC}' AND d.captured_at >= ${corteSql} AND d.document_date >= (${corteSql})::date - 31
           ORDER BY doc_type, serie, captured_at ASC, folio ASC`,
  },
  {
    id: 'V2.d3', titulo: `Tránsito AL CORTE que toca a la sucursal ${SUC} (entrante y saliente)`,
    sql: `SELECT CASE WHEN d.counterpart_kepler_code = '${SUC}' THEN 'entrante' ELSE 'saliente' END AS sentido,
                 d.kepler_code AS origen, d.counterpart_kepler_code AS destino, d.doc_label, d.captured_at,
                 d.receipt_count, d.first_receipt_folio, d.first_receipt_captured_at
            FROM (${DOCS}) d
           WHERE d.doc_genre = 'U' AND d.doc_nature = 'D' AND d.doc_group = 41 AND d.doc_class = 'traspaso_salida' AND (d.counterpart_kepler_code = '${SUC}' OR d.kepler_code = '${SUC}')
             AND d.document_date >= (${corteSql})::date - 90 AND d.captured_at < ${corteSql}
             AND (d.first_receipt_captured_at IS NULL OR d.first_receipt_captured_at >= ${corteSql})
           ORDER BY d.captured_at`,
  },
  {
    id: 'V2.d4', titulo: 'Recepción capturada ANTES que su embarque (90 d): el caso que la cabecera declara',
    sql: `SELECT count(*) FILTER (WHERE first_receipt_captured_at < captured_at) AS recepcion_antes,
                 count(*) FILTER (WHERE receipt_count > 0) AS recibidos, count(*) AS traspasos
            FROM (${DOCS}) d WHERE d.doc_genre = 'U' AND d.doc_nature = 'D' AND d.doc_group = 41 AND d.doc_class = 'traspaso_salida' AND d.document_date >= current_date - 90`,
  },
];

const fmt = (v) => (v instanceof Date ? v.toISOString().replace('T', ' ').slice(0, 16) : v == null ? '—' : String(v));

(async () => {
  const out = [];
  out.push(`# Verificación de las vistas C0 del cuadre a cero (generado ${new Date().toISOString().slice(0, 16)}Z)`, '');
  out.push(`Host: \`${new URL(url).host}\``);
  await knex.transaction(async (trx) => {
    await trx.raw('SET TRANSACTION READ ONLY');
    await trx.raw("SET LOCAL statement_timeout = '180s'");
    await trx.raw(`SELECT set_config('app.tenant_id', ?, true)`, [TENANT]);
    const { rows } = await trx.raw('SELECT system_identifier::text AS s FROM pg_control_system()');
    const sid = rows[0].s;
    out.push(`system_identifier: \`${sid}\` ${sid === SID_PROD ? '(prod viva)' : '⛔ NO es prod viva'}`, '');
    for (const q of Q) {
      const t0 = Date.now();
      out.push(`## ${q.id} · ${q.titulo}`, '');
      if (q.nota) out.push(`> ${q.nota}`, '');
      try {
        await trx.raw('SAVEPOINT q');
        const { rows: rs } = await trx.raw(q.sql);
        if (!rs.length) { out.push('_Sin filas._', '', `_${Date.now() - t0} ms_`, ''); continue; }
        const cols = Object.keys(rs[0]);
        out.push(`| ${cols.join(' | ')} |`, `|${cols.map(() => '---').join('|')}|`);
        for (const r of rs) out.push(`| ${cols.map((c) => fmt(r[c])).join(' | ')} |`);
        out.push('', `_${rs.length} filas · ${Date.now() - t0} ms_`, '');
      } catch (e) {
        await trx.raw('ROLLBACK TO SAVEPOINT q');
        out.push(`⛔ **NO MEDIDO**: ${String(e.message).slice(-300)}`, '');
      }
    }
  });
  await knex.destroy();
  const txt = out.join('\n');
  const salida = process.argv[4];
  if (salida) { fs.writeFileSync(salida, txt, 'utf8'); console.log('escrito', salida); } else console.log(txt);
})().catch(async (e) => { console.error('ERR', String(e.message).slice(-300)); await knex.destroy(); process.exit(1); });
