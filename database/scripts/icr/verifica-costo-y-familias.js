'use strict';

/**
 * [ICR.Z0.5][ICR.Z0.6] Verificación, en SÓLO LECTURA, de las dos vistas ANTES de crearlas en prod:
 * corre el SELECT exacto de cada migración como subconsulta (no crea nada) y lo contrasta.
 *
 *   Vista 1 · analytics.v_inventory_unit_cost   (mig 20261202073239)
 *     C.a  los CASOS de respuesta conocida del veredicto (el $949.25 de [A1b] incluido)
 *     C.b  PRUEBA NEGATIVA (regla 12): cuatro mutaciones del veredicto; cada una tiene que poner
 *          en ROJO al menos un caso. Si alguna sale verde, los casos no miden lo que dicen.
 *     C.c  el libro de cada sucursal 01–08 por veredicto (cuántos usables y cuántos no)
 *     C.d  invariantes: usable ⇒ costo > 0 · no usable ⇒ costo NULL (nunca $0)
 *     C.e  la regla de peldaños CRUZADA contra la otra implementación (`v_kepler_standard_cost.
 *          peldano_reposicion`): tiene que dar 0 diferencias
 *     C.f  el caso real: 20607 en Yurécuaro HOY, y el costo del acta de junio ($949.25) pasado por el
 *          veredicto con la ficha y las compras de hoy
 *     C.g  dinero: lo que hoy se valuaría con el costo de `v_erp_unit_cost` (el que leen el ajuste de
 *          E y la compuerta) en renglones que esta vista declara NO usables
 *   Vista 2 · analytics.v_product_family        (mig 20261202073241)
 *     F.a  los nombres de respuesta conocida · F.b  PRUEBA NEGATIVA: dos mutaciones de la regla
 *     F.c  cobertura en el libro de cada sucursal (familia, variante, pariente, departamento, categoría)
 *     F.d  la muestra para revisar a mano: 40 pares por llave, un compañero al azar por producto
 *   Tiempos de las lecturas como las hará quien las consuma.
 *
 * SÓLO LECTURA: transacción READ ONLY, statement_timeout; imprime el host (nunca la URL) y el
 * system_identifier. Prod viva = 7688376744939610156. Fija app.tenant_id (RLS forzado).
 *
 * Uso:  node database/scripts/icr/verifica-costo-y-familias.js [salida.md]   (lee PROD_DB_URL del .env)
 */
const path = require('path');
const fs = require('fs');
const R = path.join(__dirname, '..', '..', '..');
require(path.join(R, 'node_modules/dotenv')).config({ path: path.join(R, '.env'), quiet: true });
const url = process.env.PROD_DB_URL;
const pgTypes = require(path.join(R, 'node_modules/pg')).types;
pgTypes.setTypeParser(1082, (s) => s);
const knex = require(path.join(R, 'node_modules/knex'))({ client: 'pg', connection: url, pool: { min: 0, max: 1 } });
const MIG = path.join(R, 'database', 'migrations-newdb');
const COSTO = require(path.join(MIG, '20261202073239_icr_z0_5_costo_coherente_con_la_unidad_del_conteo.js'));
const FAM = require(path.join(MIG, '20261202073241_icr_z0_6_familias_de_productos_parecidos.js'));
const LIBRO = require(path.join(MIG, '20261201213231_icr_z_c0_existencia_sin_piso_para_el_folio_total.js')).SELECT_SQL;

const SID_PROD = '7688376744939610156';
const TENANT = '00000000-0000-0000-0000-00000000d01c';
const SALIDA = process.argv[2];
const VC = `(${COSTO.SELECT_SQL})`;
const VF = `(${FAM.SELECT_SQL})`;
const BOOK = `(${LIBRO})`;

/** Reemplazo LITERAL (split/join): `String.replace` interpreta `$'` del texto SQL como patrón. */
const reemplaza = (s, de, a) => {
  if (!s.includes(de)) throw new Error(`la mutación no encontró su blanco: ${de.slice(0, 60)}`);
  return s.split(de).join(a);
};

const MUTACIONES_COSTO = [
  ['todo con costo es usable', (s) => reemplaza(s, `vd.veredicto IN (${"'confirmado_por_compra','convertido_de_caja','confirmado_por_ficha','ficha_confirmada_por_compra'"}) AS usable`, 'true AS usable')],
  ['sin contraste contra lo pagado', (s) => reemplaza(s, `abs(nb.kb / nb.cb - 1) <= ${COSTO.TOLERANCIA}`, 'nb.kb IS NOT NULL')],
  ['sin la rama de incoherente', (s) => reemplaza(s, `WHEN pz.peldano_kepler IN ('testigo_inverosimil', 'no_resuelto') THEN 'kepler_incoherente'`, `WHEN false THEN 'kepler_incoherente'`)],
  ['costo crudo de Kepler sin convertir a la base', (s) => reemplaza(s, `'confirmado_por_ficha') THEN nb.kb`, `'confirmado_por_ficha') THEN b.costo_kepler`)],
];
const MUTACIONES_FAM = [
  ['la familia no quita los números', (s) => reemplaza(s, `'\\S*[0-9]\\S*'`, `'\\S*QQQQ\\S*'`)],
  ['la variante sin la firma de presentación', (s) => reemplaza(s, `nr.raiz || '|' || nf.firma || '|'`, `nr.raiz || '|' || '|'`)],
];

function evaluaCostos(rows) {
  return COSTO.CASOS.filter((c) => {
    const r = rows.find((x) => x.caso === c[0]);
    const costo = !r || r.costo_unitario == null ? null : Number(r.costo_unitario);
    return !r || r.veredicto !== c[6] || r.usable !== c[7] || costo !== c[8];
  }).map((c) => c[0]);
}
function evaluaFam(rows) {
  return FAM.CASOS.filter((c) => {
    const r = rows.find((x) => x.caso === c[0]);
    return !r || r.familia_id !== c[4] || r.variante_id !== c[5];
  }).map((c) => c[0]);
}

const fmt = (v) => (v == null ? '—' : typeof v === 'object' ? JSON.stringify(v) : String(v));

(async () => {
  const out = [];
  const t = (rs) => {
    if (!rs.length) return out.push('_Sin filas._', '');
    const cols = Object.keys(rs[0]);
    out.push(`| ${cols.join(' | ')} |`, `|${cols.map(() => '---').join('|')}|`);
    for (const r of rs) out.push(`| ${cols.map((c) => fmt(r[c])).join(' | ')} |`);
    out.push('');
  };
  out.push(`# Verificación ICR.Z0.5 / Z0.6 (generado ${new Date().toISOString().slice(0, 16)}Z)`, '');
  out.push(`Host: \`${new URL(url).host}\``);
  let rojo = 0;
  await knex.transaction(async (trx) => {
    await trx.raw('SET TRANSACTION READ ONLY');
    await trx.raw("SET LOCAL statement_timeout = '180s'");
    await trx.raw(`SELECT set_config('app.tenant_id', '${TENANT}', true)`);
    const { rows: sidr } = await trx.raw('SELECT system_identifier::text AS s FROM pg_control_system()');
    const sid = sidr[0].s;
    out.push(`system_identifier: \`${sid}\` ${sid === SID_PROD ? '(prod viva)' : '⛔ NO es prod viva'}`, '');
    const q = async (titulo, sql) => {
      const t0 = Date.now();
      const { rows } = await trx.raw(sql);
      const ms = Date.now() - t0;
      if (titulo) out.push(`### ${titulo}`, '');
      return { rows, ms };
    };

    // ── C.a / C.b ──
    let r = await q('C.a · casos de respuesta conocida del veredicto', COSTO.SQL_CASOS);
    t(r.rows);
    let mal = evaluaCostos(r.rows);
    out.push(mal.length ? `⛔ ROJO: ${mal.join(', ')}` : `✅ ${COSTO.CASOS.length} de ${COSTO.CASOS.length} como se esperaba`, '');
    if (mal.length) rojo++;
    out.push('### C.b · PRUEBA NEGATIVA: cada mutación tiene que poner algún caso en rojo', '');
    for (const [nombre, mutar] of MUTACIONES_COSTO) {
      const sql = mutar(COSTO.SQL_CASOS);
      const { rows } = await trx.raw(sql);
      const m = evaluaCostos(rows);
      out.push(`- ${m.length ? '✅ rojo' : '⛔ VERDE (el caso no mide)'} · «${nombre}» → ${m.join(', ') || 'ninguno'}`);
      if (!m.length) rojo++;
    }
    out.push('');

    // ── C.c ──
    r = await q('C.c · el libro de cada sucursal por veredicto', `
      SELECT v.warehouse_code AS suc, count(*) AS renglones,
             count(*) FILTER (WHERE v.usable) AS usables,
             round(100.0 * count(*) FILTER (WHERE v.usable) / count(*), 1) AS pct_usable,
             count(*) FILTER (WHERE v.veredicto = 'confirmado_por_compra') AS por_compra,
             count(*) FILTER (WHERE v.veredicto = 'convertido_de_caja') AS de_caja_convertido,
             count(*) FILTER (WHERE v.veredicto = 'confirmado_por_ficha') AS solo_ficha,
             count(*) FILTER (WHERE v.veredicto = 'ficha_confirmada_por_compra') AS ficha_por_compra,
             count(*) FILTER (WHERE v.veredicto = 'kepler_incoherente') AS incoherente,
             count(*) FILTER (WHERE v.veredicto = 'contradicho_por_compra') AS contradicho,
             count(*) FILTER (WHERE v.veredicto = 'compra_en_otra_unidad') AS compra_otra_unidad,
             count(*) FILTER (WHERE v.veredicto = 'caja_sin_compra') AS caja_sin_compra,
             count(*) FILTER (WHERE v.veredicto = 'difiere_de_la_ficha') AS difiere_ficha,
             count(*) FILTER (WHERE v.veredicto IN ('sin_costo', 'sin_ficha', 'sin_costo_kepler')) AS sin_costo_o_ficha
        FROM ${VC} v JOIN ${BOOK} bk ON bk.warehouse_id = v.warehouse_id AND bk.product_id = v.product_id
       WHERE v.warehouse_code IN ('01','02','03','04','05','06','07','08')
       GROUP BY 1 ORDER BY 1`);
    t(r.rows);
    out.push(`_${r.ms} ms (8 sucursales)_`, '');

    // ── C.d ──
    r = await q('C.d · invariantes (deben ser 0)', `
      SELECT count(*) FILTER (WHERE v.usable AND (v.costo_unitario IS NULL OR v.costo_unitario <= 0)) AS usable_sin_costo,
             count(*) FILTER (WHERE NOT v.usable AND v.costo_unitario IS NOT NULL) AS no_usable_con_costo,
             count(*) FILTER (WHERE v.costo_unitario = 0) AS costo_cero
        FROM ${VC} v WHERE v.warehouse_code IN ('01','02','03','04','05','06','07','08')`);
    t(r.rows);
    if (Object.values(r.rows[0]).some((x) => Number(x) !== 0)) rojo++;

    // ── C.e ──
    r = await q('C.e · peldaño de Kepler contra la otra implementación (v_kepler_standard_cost) — debe ser 0', `
      SELECT count(*) AS comparados,
             count(*) FILTER (WHERE v.peldano_kepler IS DISTINCT FROM s.peldano_reposicion) AS difieren
        FROM ${VC} v JOIN analytics.v_kepler_standard_cost s ON s.sucursal = v.kepler_code AND s.sku = v.sku
       WHERE v.warehouse_code IN ('01','02','03','04','05','06','07','08')`);
    t(r.rows);
    if (Number(r.rows[0].difieren) !== 0) rojo++;

    // ── C.f ──
    r = await q('C.f · el caso real: 20607 en Yurécuaro hoy, y el $949.25 del acta de junio con la ficha y las compras de hoy', `
      SELECT 'hoy' AS costo_de, v.costo_kepler, v.peldano_kepler, v.costo_ficha, v.compra_mediana, v.compras_usadas,
             v.veredicto, v.usable, v.costo_unitario
        FROM ${VC} v WHERE v.warehouse_code = '04' AND v.sku = '20607'
      UNION ALL
      SELECT 'acta 15-jun-2026 ($949.25)', b.costo_kepler, pz.peldano_kepler, b.costo_ficha, b.compra_mediana, NULL,
             vd.veredicto, v.usable, v.costo_unitario
        FROM (SELECT 949.25::numeric AS costo_kepler, x.costo_ficha, x.factor_dos, x.factor_tres, x.compra_mediana
                FROM ${VC} x WHERE x.warehouse_code = '04' AND x.sku = '20607') b
      ${COSTO.VEREDICTO_SQL}`);
    t(r.rows);

    // ── C.g ──
    r = await q('C.g · dinero: el libro valuado con v_erp_unit_cost (lo que usan hoy el ajuste y la compuerta), separado por el veredicto de esta vista', `
      SELECT v.warehouse_code AS suc,
             round(sum(abs(bk.qty_stock_units) * u.costo_unitario) FILTER (WHERE v.usable))::bigint AS valor_usable,
             round(sum(abs(bk.qty_stock_units) * u.costo_unitario) FILTER (WHERE NOT v.usable))::bigint AS valor_no_usable,
             count(*) FILTER (WHERE NOT v.usable AND u.costo_unitario > 0) AS renglones_no_usables_con_costo_hoy,
             round(sum(abs(bk.qty_stock_units) * v.costo_unitario) FILTER (WHERE v.usable))::bigint AS valor_usable_con_esta_vista,
             count(*) FILTER (WHERE v.usable AND abs(v.costo_unitario / NULLIF(u.costo_unitario, 0) - 1) > 0.25) AS usables_que_difieren_de_hoy
        FROM ${VC} v
        JOIN ${BOOK} bk ON bk.warehouse_id = v.warehouse_id AND bk.product_id = v.product_id
        LEFT JOIN analytics.v_erp_unit_cost u ON u.warehouse_id = v.warehouse_id AND u.product_id = v.product_id
       WHERE v.warehouse_code IN ('01','02','03','04','05','06','07','08')
       GROUP BY 1 ORDER BY 1`);
    t(r.rows);
    out.push('_Montos a costo, sin IVA, sobre |existencia del libro|; sólo para dimensionar, no son diferencias de inventario._', '');

    // ── F.a / F.b ──
    r = await q('F.a · nombres de respuesta conocida', FAM.SQL_CASOS);
    t(r.rows);
    mal = evaluaFam(r.rows);
    out.push(mal.length ? `⛔ ROJO: ${mal.join(', ')}` : `✅ ${FAM.CASOS.length} de ${FAM.CASOS.length} como se esperaba`, '');
    if (mal.length) rojo++;
    out.push('### F.b · PRUEBA NEGATIVA de la regla del nombre', '');
    for (const [nombre, mutar] of MUTACIONES_FAM) {
      const { rows } = await trx.raw(mutar(FAM.SQL_CASOS));
      const m = evaluaFam(rows);
      out.push(`- ${m.length ? '✅ rojo' : '⛔ VERDE (el caso no mide)'} · «${nombre}» → ${m.join(', ') || 'ninguno'}`);
      if (!m.length) rojo++;
    }
    out.push('');

    // ── F.c ──
    r = await q('F.c · cobertura de familias y jerarquía en el libro de cada sucursal', `
      WITH f AS (SELECT v.*, bk.product_id AS en_libro
                   FROM ${BOOK} bk LEFT JOIN ${VF} v ON v.warehouse_id = bk.warehouse_id AND v.product_id = bk.product_id
                  WHERE bk.warehouse_code IN ('01','02','03','04','05','06','07','08')),
           c AS (SELECT f.*, count(*) OVER (PARTITION BY f.warehouse_id, f.familia_id) AS nf,
                        count(*) OVER (PARTITION BY f.warehouse_id, f.variante_id) AS nv FROM f)
      SELECT (SELECT code FROM commercial.warehouses w WHERE w.id = c.warehouse_id) AS suc,
             count(*) AS renglones, count(*) FILTER (WHERE c.kepler_code IS NULL) AS sin_ficha,
             count(c.familia_id) AS con_familia, count(c.variante_id) AS con_variante,
             count(*) FILTER (WHERE (c.familia_id IS NOT NULL AND c.nf > 1) OR (c.variante_id IS NOT NULL AND c.nv > 1)) AS con_pariente_en_el_libro,
             round(100.0 * count(*) FILTER (WHERE (c.familia_id IS NOT NULL AND c.nf > 1) OR (c.variante_id IS NOT NULL AND c.nv > 1)) / count(*), 1) AS pct_pariente,
             count(c.departamento) AS con_departamento, count(c.categoria) AS con_categoria,
             count(*) FILTER (WHERE c.linea_code = '341') AS codigos_de_promocion
        FROM c WHERE c.warehouse_id IS NOT NULL GROUP BY c.warehouse_id ORDER BY 1`);
    t(r.rows);
    out.push(`_${r.ms} ms_ · «con pariente» = comparte familia_id o variante_id con otro renglón del MISMO libro. Línea 341 = «PROMOCIONES MKT» (códigos simbólicos).`, '');

    // ── F.d ──
    r = await q('F.d · muestra para revisar a mano (Yurécuaro, libro): un compañero al azar por producto, 40 por llave', `
      WITH g AS (SELECT v.* FROM ${VF} v JOIN ${BOOK} bk ON bk.warehouse_id = v.warehouse_id AND bk.product_id = v.product_id
                  WHERE v.kepler_code = '04'),
           p AS (SELECT 'familia' AS llave, a.sku AS sa, a.nombre AS a, b.nombre AS b FROM g a JOIN g b ON a.familia_id = b.familia_id AND a.sku <> b.sku
                 UNION ALL
                 SELECT 'variante', a.sku, a.nombre, b.nombre FROM g a JOIN g b ON a.variante_id = b.variante_id AND a.sku <> b.sku
                    AND a.familia_id IS DISTINCT FROM b.familia_id),
           u AS (SELECT DISTINCT ON (llave, sa) llave, sa, a, b FROM p ORDER BY llave, sa, md5(a || b))
      SELECT llave, a, b FROM (SELECT u.*, row_number() OVER (PARTITION BY llave ORDER BY md5(sa || 'x')) AS rn FROM u) z
       WHERE rn <= 40 ORDER BY llave, rn`);
    t(r.rows);

    // ── Tiempos ──
    out.push('### Tiempos (como las leerá quien las consuma)', '');
    const W = `(SELECT id FROM commercial.warehouses WHERE code = '04' AND deleted_at IS NULL)`;
    const { rows: s50 } = await trx.raw(`SELECT product_id, sku FROM ${BOOK} b WHERE b.warehouse_code = '04' ORDER BY sku LIMIT 50`);
    const ids = s50.map((x) => `'${x.product_id}'`).join(',');
    const skus = s50.map((x) => `'${x.sku}'`).join(',');
    const { rows: todo } = await trx.raw(`SELECT product_id, sku FROM ${BOOK} b WHERE b.warehouse_code = '04'`);
    const idsLibro = todo.map((x) => `'${x.product_id}'`).join(',');
    const skusLibro = todo.map((x) => `'${x.sku}'`).join(',');
    const tiempos = [
      [`costo · el libro entero de Yurécuaro (${todo.length} productos, 2 corridas)`, `SELECT v.* FROM ${VC} v WHERE v.warehouse_id = ${W} AND v.product_id IN (${idsLibro})`],
      [`costo · el libro entero de Yurécuaro (${todo.length} productos, 2 corridas)`, `SELECT v.* FROM ${VC} v WHERE v.warehouse_id = ${W} AND v.product_id IN (${idsLibro})`],
      [`familia · el libro entero de Yurécuaro (${todo.length} productos)`, `SELECT v.* FROM ${VF} v WHERE v.kepler_code = '04' AND v.sku IN (${skusLibro})`],
      ['costo · el CATÁLOGO entero de un almacén (no es un uso: sin filtro de producto)', `SELECT v.* FROM ${VC} v WHERE v.warehouse_id = ${W}`],
      ['costo · 50 productos de un folio', `SELECT v.* FROM ${VC} v WHERE v.warehouse_id = ${W} AND v.product_id IN (${ids})`],
      ['familia · 50 productos por sucursal + sku', `SELECT v.* FROM ${VF} v WHERE v.kepler_code = '04' AND v.sku IN (${skus})`],
      ['familia · sucursal entera (9.6 mil fichas)', `SELECT v.* FROM ${VF} v WHERE v.kepler_code = '04'`],
    ];
    for (const [n, sql] of tiempos) {
      const t0 = Date.now();
      const { rows } = await trx.raw(sql);
      out.push(`- ${n}: ${rows.length} filas · **${Date.now() - t0} ms**`);
    }
    out.push('');
  });
  await knex.destroy();
  out.push(rojo ? `## ⛔ ${rojo} control(es) en ROJO` : '## ✅ Todos los controles en verde', '');
  const txt = out.join('\n');
  if (SALIDA) { fs.writeFileSync(SALIDA, txt, 'utf8'); console.log('escrito', SALIDA, rojo ? `· ${rojo} en ROJO` : '· verde'); } else console.log(txt);
  process.exit(rojo ? 1 : 0);
})().catch(async (e) => { console.error('ERR', e.message); await knex.destroy(); process.exit(1); });
