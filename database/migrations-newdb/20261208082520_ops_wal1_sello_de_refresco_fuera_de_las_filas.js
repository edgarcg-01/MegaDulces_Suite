'use strict';
/**
 * `[OPS.WAL.1]` — **El sello del refresco de una matvista sale de las filas y vive en su propia tabla.**
 *
 * Una matvista que lleva `now() AS refreshed_at` (o `computed_at`) en CADA fila cambia TODAS sus filas en
 * cada refresco, aunque el dato no se haya movido. `REFRESH … CONCURRENTLY` compara fila por fila, así que
 * borra y vuelve a insertar la matvista entera: WAL, páginas sucias, índices y vacuum, cada 30 minutos.
 *
 * ── Lo medido antes (prod, sólo lectura, 2026-12-08) ────────────────────────────────────────────────
 *  · `pg_stat_statements` de 00:00 a 08:20: `mv_logistics_guide_cost` escribió **2,351 MB** de WAL en 18
 *    refrescos (131 MB cada uno) y `mv_unit_truth` **2,264 MB** (126 MB cada uno). Las dos juntas: **45 %**
 *    de los 10,209 MB de WAL de toda la base en ese lapso.
 *  · `pg_stat_user_tables`: cada una lleva ~4.5 M de inserciones y ~4.5 M de borrados para ~250 mil filas
 *    vivas, o sea la matvista entera reescrita en cada refresco.
 *  · Filas que cambian DE VERDAD entre dos refrescos (contenido de la matvista sin el sello contra su
 *    definición evaluada 20 min después, `EXCEPT ALL` en los dos sentidos): `mv_unit_truth` **0 de
 *    251,372**; `mv_logistics_guide_cost` 1,988 nuevas o cambiadas y 1,932 que se irían, de 262,358 (1.5 %).
 *
 * ── Qué crea (sin tocar ninguna fila de lo que hay) ──────────────────────────────────────────────────
 *  · `analytics.mv_refresh_stamps`: una fila por matvista, con la hora en que ARRANCÓ su último refresco
 *    bueno. La escribe `AnalyticsRefreshService` después de cada `REFRESH` que termina bien; la lee
 *    `materializedAt()` de `platform-core`, que se queda con la más nueva entre este sello y la columna de
 *    la matvista (si todavía la tiene).
 *  · La hora es la del ARRANQUE, no la del final: la foto de un `REFRESH` es la de su arranque, y un sello
 *    más nuevo que la foto diría «más fresco» de lo que es. Arrancar es un poco antes que la foto: el
 *    sello puede decir «un poco más viejo», nunca «más nuevo».
 *  · Sin RLS, como `analytics.cron_runs`: el refresco de una matvista es uno solo para todos los tenants.
 *
 * Esta migración NO quita la columna de ninguna matvista: eso va aparte, fuera de horario, y DESPUÉS de que
 * el código que escribe el sello esté desplegado (si no, la edad de `mv_unit_truth` quedaría sin medir
 * hasta el siguiente refresco).
 *
 * Idempotente.
 *
 * @param { import("knex").Knex } knex
 */

const M = '00000000-0000-0000-0000-00000000d01c';

exports.up = async function up(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);
  await knex.raw(`
    CREATE TABLE IF NOT EXISTS analytics.mv_refresh_stamps (
      tenant_id     uuid NOT NULL DEFAULT '${M}'::uuid,
      mv_name       text NOT NULL,
      refreshed_at  timestamptz NOT NULL,
      duration_ms   bigint,
      created_at    timestamptz NOT NULL DEFAULT now(),
      updated_at    timestamptz NOT NULL DEFAULT now(),
      created_by    uuid,
      updated_by    uuid,
      PRIMARY KEY (tenant_id, mv_name)
    )`);
  await knex.raw(`COMMENT ON TABLE analytics.mv_refresh_stamps IS
    '[OPS.WAL.1] Hora de ARRANQUE del último REFRESH bueno de cada matvista. Reemplaza al now() por fila, que obligaba a REFRESH CONCURRENTLY a reescribir la matvista entera. La escribe AnalyticsRefreshService; la lee materializedAt() de platform-core.'`);
  await knex.raw(`GRANT SELECT ON analytics.mv_refresh_stamps TO app_runtime`);
  await knex.raw(`DO $$ BEGIN IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'dev_ro') THEN
    GRANT SELECT ON analytics.mv_refresh_stamps TO dev_ro; END IF; END $$`);
};

/** Deshace EXACTAMENTE lo que hizo el `up`, ni una fila más. */
exports.down = async function down(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);
  await knex.raw('DROP TABLE IF EXISTS analytics.mv_refresh_stamps');
};
