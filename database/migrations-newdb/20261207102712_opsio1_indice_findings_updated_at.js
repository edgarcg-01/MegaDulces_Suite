'use strict';
/**
 * `[OPS.IO.1]` — Índice en `finance.findings (updated_at)`: el sensor de frescura `maat_findings` del escáner de
 * salud (`db-health.service.ts`, `tsCandidates: ['updated_at', …]`) pregunta `SELECT max("updated_at")` y, sin
 * índice en esa columna, RECORRE LA TABLA ENTERA cada vez — para vigilar una tabla que cambia una vez por noche.
 *
 * ── Lo medido antes (sólo lectura, prod `md`, 2026-12-07, `pg_stat_statements` desde el 2026-11-30) ────────
 *  · La consulta: **2,228 llamadas · 1,378 ms de media · 600 GB leídos del disco** (parallel seq scan de 363 MB).
 *    Es la que más disco lee de los 52 sensores (juntos: 1.1 TB y ~85 min de base al día).
 *  · El costo del índice, del lado de la escritura: `finance.findings` recibe ~150 mil upserts al día (el
 *    `INSERT … ON CONFLICT` del escáner de Maat, 1,028,427 en 7 días) y sólo el **20.5 %** de sus updates ya es
 *    HOT; el 80 % ya escribe en sus 5 índices. Uno más cuesta ~1 entrada de índice por upsert.
 *  · El disco es el cuello de `md` (PSI io `full` ~8 %; 39 TB leídos en 7 días): por eso va esta antes que nada.
 *
 * ── Después de aplicar ──────────────────────────────────────────────────────────────────────
 * Medir la misma fila de `pg_stat_statements`: `mean_exec_time` debe caer de ~1.4 s a ~0 y `shared_blks_read`
 * dejar de crecer. Si no baja, `down()` borra el índice: no cambia ni una fila.
 *
 * `CONCURRENTLY` no bloquea las escrituras, pero no puede correr dentro de una transacción (`transaction: false`)
 * y, si falla a la mitad, deja el índice INVALID: en ese caso se NIEGA y dice qué borrar (receta de la skill
 * `entrega` §5). Idempotente.
 *
 * @param { import("knex").Knex } knex
 */

exports.config = { transaction: false };

const NOMBRE = 'ix_fin_findings_updated_at';

exports.up = async function up(knex) {
  const tabla = (await knex.raw(`SELECT to_regclass('finance.findings') AS t`)).rows[0].t;
  if (!tabla) { console.log('  · [OPS.IO.1] no existe finance.findings en esta base: nada que hacer'); return; }
  const inval = (await knex.raw(`
    SELECT 1 FROM pg_index i JOIN pg_class c ON c.oid = i.indexrelid JOIN pg_namespace n ON n.oid = c.relnamespace
     WHERE n.nspname = 'finance' AND c.relname = ? AND NOT i.indisvalid`, [NOMBRE])).rows.length;
  if (inval) throw new Error(`[OPS.IO.1] el índice finance.${NOMBRE} quedó INVALID (un CONCURRENTLY anterior falló): bórralo con DROP INDEX CONCURRENTLY finance.${NOMBRE} y vuelve a aplicar esta migración (skill entrega §5)`);
  await knex.raw(`CREATE INDEX CONCURRENTLY IF NOT EXISTS ${NOMBRE} ON finance.findings (updated_at)`);
  const ok = (await knex.raw(`
    SELECT i.indisvalid AS valido FROM pg_index i JOIN pg_class c ON c.oid = i.indexrelid JOIN pg_namespace n ON n.oid = c.relnamespace
     WHERE n.nspname = 'finance' AND c.relname = ?`, [NOMBRE])).rows[0];
  if (!ok || !ok.valido) throw new Error(`[OPS.IO.1] el índice finance.${NOMBRE} no quedó válido`);
  console.log(`  ✓ [OPS.IO.1] finance.${NOMBRE} listo: max(updated_at) deja de recorrer la tabla`);
};

/** Deshace EXACTAMENTE lo que hizo el `up`: borra el índice. No cambia filas. */
exports.down = async function down(knex) {
  await knex.raw(`DROP INDEX CONCURRENTLY IF EXISTS finance.${NOMBRE}`);
};
