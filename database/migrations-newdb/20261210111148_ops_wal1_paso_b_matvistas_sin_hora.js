'use strict';
/**
 * `[OPS.WAL.1]` paso B — `mv_unit_truth` y `mv_logistics_guide_cost` sin la hora en sus filas.
 *
 * Las dos llevaban `now()` en CADA fila (`refreshed_at` / `computed_at`), así que
 * `REFRESH … CONCURRENTLY`, que compara fila por fila, las borraba y reinsertaba enteras cada 30 min
 * aunque el dato no se hubiera movido. El paso A (`20261208082520`, ya desplegado) sacó el sello a
 * `analytics.mv_refresh_stamps`, que el refresco escribe y `materializedAt()` lee: la columna ya no
 * hace falta para declarar la edad (y si falta, `materializedAt()` se queda con el sello).
 *
 * ── Lo medido antes (prod, 2026-12-10) ──────────────────────────────────────────────────────
 *  · WAL de la base: 33 GB/día desde el 2026-12-07; estas dos = 41 % (15.7 + 15.0 GB en ~114
 *    refrescos cada una, `pg_stat_statements.wal_bytes`).
 *  · Nadie lee la columna: los consumidores seleccionan columnas por nombre (`unitTruth()` en
 *    commercial-analytics y commercial-bi-almacen; guide-cost.service no toca `computed_at`), y el
 *    respaldo de `preferMaterialized()` es `v_unit_truth`, que nunca la tuvo. Ninguna vista depende
 *    de estas dos matvistas (`pg_depend`).
 *  · Ensayo en prod dentro de BEGIN … ROLLBACK (system_identifier 7688376744939610156): las dos
 *    definiciones nuevas construidas con otro nombre dieron las MISMAS filas (251,548 y 269,531;
 *    0 distintas en los dos sentidos contra las actuales sin la hora), y un REFRESH CONCURRENTLY
 *    sin cambios escribió 0.7 MB y 1.4 MB de WAL, contra 126 MB y 131 MB con la hora.
 *
 * `mv_logistics_guide_cost` se redefine desde su definición VIVA (`pg_get_viewdef`) quitando sólo
 * la hora, para no copiar a mano 260 líneas que ya existen: si la forma no es la esperada (las
 * `now() AS computed_at` y un `computed_at,` afuera), la migración aborta sin tocar nada.
 *
 * ⚠️ Toma un candado exclusivo de las dos matvistas ~25 s (DROP + CREATE … WITH DATA): fuera de
 *    horario. Todo en la transacción de la migración: si algo falla, quedan como estaban.
 *
 * Idempotente: una matvista que ya no lleva su columna de hora se salta.
 *
 * @param { import("knex").Knex } knex
 */

const UT = 'analytics.mv_unit_truth';
const GC = 'analytics.mv_logistics_guide_cost';

async function columnas(knex, rel) {
  const r = await knex.raw(
    `SELECT a.attname FROM pg_attribute a
      WHERE a.attrelid = ?::regclass AND a.attnum > 0 AND NOT a.attisdropped ORDER BY a.attnum`, [rel]);
  return r.rows.map((x) => x.attname);
}
const contar = async (knex, rel) => Number((await knex.raw(`SELECT count(*) AS n FROM ${rel}`)).rows[0].n);
const comentarioDe = async (knex, rel) =>
  (await knex.raw(`SELECT obj_description(?::regclass, 'pg_class') AS c`, [rel])).rows[0].c;
async function comentar(knex, rel, texto) {
  if (!texto) return;
  // `COMMENT ON … IS` no acepta parámetro: literal escapado a mano.
  await knex.raw(`COMMENT ON MATERIALIZED VIEW ${rel} IS '${texto.replace(/'/g, "''")}'`);
}
async function sellar(knex, rel) {
  // El refresco que hace esta migración también es un refresco bueno: su sello, para que la edad
  // no se lea «más vieja» que la copia hasta el siguiente ciclo. Nunca retrocede.
  // Igual que `sellarRefresco()` del servicio: `now()` es la hora de ARRANQUE de esta transacción.
  await knex.raw(
    `INSERT INTO analytics.mv_refresh_stamps AS s (mv_name, refreshed_at, duration_ms)
     VALUES (?, now(), NULL)
     ON CONFLICT (tenant_id, mv_name) DO UPDATE SET refreshed_at = EXCLUDED.refreshed_at, updated_at = now()
      WHERE s.refreshed_at < EXCLUDED.refreshed_at`, [rel]);
}

/** Quita la hora de la definición viva de guide_cost. Aborta si la forma no es la esperada. */
function sinHora(def) {
  const internas = (def.match(/,\s*now\(\) AS computed_at\b/g) || []).length;
  const externa = (def.match(/^\s*computed_at,\s*$/m) || []).length;
  if (internas < 1 || externa !== 1) {
    throw new Error(`${GC}: esperaba «now() AS computed_at» (al menos 1) y «computed_at,» (1); hay ${internas} y ${externa}`);
  }
  const nueva = def.replace(/,\s*now\(\) AS computed_at\b/g, '').replace(/^\s*computed_at,\s*\n/m, '').trim().replace(/;$/, '');
  if (/computed_at|now\(\)/.test(nueva)) throw new Error(`${GC}: la definición nueva todavía nombra computed_at o now()`);
  return nueva;
}

async function concederLectura(knex, rel) {
  for (const rol of ['app_runtime', 'dev_ro']) {
    const hay = (await knex.raw(`SELECT 1 FROM pg_roles WHERE rolname = ?`, [rol])).rows.length;
    if (hay) await knex.raw(`GRANT SELECT ON ${rel} TO ${rol}`);
  }
}

exports.up = async function up(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '30s'`);

  // ── 1. mv_unit_truth: SELECT * de la vista canónica, sin refreshed_at ──
  if (await knex.raw(`SELECT to_regclass(?) t`, [UT]).then((r) => r.rows[0].t)
      && (await columnas(knex, UT)).includes('refreshed_at')) {
    const antes = await contar(knex, UT);
    const comentario = await comentarioDe(knex, UT);
    // Sin CASCADE a propósito: hoy nada depende de ella; si algo empezara a depender, que falle aquí.
    await knex.raw(`DROP MATERIALIZED VIEW ${UT}`);
    await knex.raw(`CREATE MATERIALIZED VIEW ${UT} AS SELECT v.* FROM analytics.v_unit_truth v`);
    await knex.raw(`CREATE UNIQUE INDEX mv_unit_truth_pk ON ${UT} (tenant_id, warehouse_id, product_id)`);
    await knex.raw(`ANALYZE ${UT}`);
    await concederLectura(knex, UT);
    await comentar(knex, UT, comentario && `${comentario.replace(/\s*Quien la lea DEBE declarar refreshed_at\.?/, '')} `
      + `[OPS.WAL.1] Sin refreshed_at en las filas: su edad es analytics.mv_refresh_stamps (materializedAt).`);

    const despues = await contar(knex, UT);
    const cv = await columnas(knex, 'analytics.v_unit_truth');
    const cm = await columnas(knex, UT);
    if (cv.join(',') !== cm.join(',')) throw new Error(`${UT} no tiene las columnas de la vista: ${cm.join(',')}`);
    // Un CREATE con cero filas es el modo de fallar conocido (GOTCHAS §87.1): se aborta.
    if (despues < 1000 || despues < antes * 0.9) throw new Error(`${UT}: ${despues} filas, tenía ${antes}`);
    await sellar(knex, UT);
    console.log(`  [${UT}] ${despues} filas (tenía ${antes}), ${cm.length} columnas, sin refreshed_at`);
  } else {
    console.log(`  [${UT}] ya no lleva refreshed_at: nada que hacer`);
  }

  // ── 2. mv_logistics_guide_cost: su definición viva, sin computed_at ──
  if (await knex.raw(`SELECT to_regclass(?) t`, [GC]).then((r) => r.rows[0].t)
      && (await columnas(knex, GC)).includes('computed_at')) {
    const antes = await contar(knex, GC);
    const colsAntes = (await columnas(knex, GC)).filter((c) => c !== 'computed_at');
    const comentario = await comentarioDe(knex, GC);
    const def = (await knex.raw(`SELECT pg_get_viewdef(?::regclass, true) AS d`, [GC])).rows[0].d;
    const nueva = sinHora(def);

    await knex.raw(`DROP MATERIALIZED VIEW ${GC}`);
    await knex.raw(`CREATE MATERIALIZED VIEW ${GC} AS ${nueva}`);
    await knex.raw(`CREATE UNIQUE INDEX ux_mv_logistics_guide_cost ON ${GC}
                      (tenant_id, dia, sucursal, guia, canal, concepto, cuenta_mayor, fuente, ventana)`);
    await knex.raw(`CREATE INDEX ix_mv_logistics_guide_cost_dia ON ${GC} (tenant_id, dia)`);
    await knex.raw(`ANALYZE ${GC}`);
    await concederLectura(knex, GC);
    await comentar(knex, GC, comentario && `${comentario} [OPS.WAL.1] Sin computed_at en las filas: su edad es analytics.mv_refresh_stamps.`);

    const despues = await contar(knex, GC);
    const colsDespues = await columnas(knex, GC);
    if (colsAntes.join(',') !== colsDespues.join(',')) {
      throw new Error(`${GC}: columnas distintas.\n  antes: ${colsAntes.join(',')}\n  ahora: ${colsDespues.join(',')}`);
    }
    if (despues < 1000 || despues < antes * 0.9) throw new Error(`${GC}: ${despues} filas, tenía ${antes}`);
    await sellar(knex, GC);
    console.log(`  [${GC}] ${despues} filas (tenía ${antes}), ${colsDespues.length} columnas, sin computed_at`);
  } else {
    console.log(`  [${GC}] ya no lleva computed_at: nada que hacer`);
  }
};

/**
 * Deshace la forma (vuelve a poner la hora en las filas), no los datos: las dos son copias que se
 * reconstruyen de su vista. Sólo `mv_unit_truth` se puede rehacer sin copiar su definición; la de
 * `guide_cost` vive en `20260930200000_logistics_cost_families.js`, que se vuelve a aplicar.
 */
exports.down = async function down(knex) {
  if ((await columnas(knex, UT)).includes('refreshed_at')) return;
  await knex.raw(`DROP MATERIALIZED VIEW ${UT}`);
  await knex.raw(`CREATE MATERIALIZED VIEW ${UT} AS SELECT v.*, now() AS refreshed_at FROM analytics.v_unit_truth v`);
  await knex.raw(`CREATE UNIQUE INDEX mv_unit_truth_pk ON ${UT} (tenant_id, warehouse_id, product_id)`);
  await concederLectura(knex, UT);
  console.log(`  [${UT}] con refreshed_at otra vez; ${GC}: reaplicar 20260930200000_logistics_cost_families`);
};

exports._sinHora = sinHora;
