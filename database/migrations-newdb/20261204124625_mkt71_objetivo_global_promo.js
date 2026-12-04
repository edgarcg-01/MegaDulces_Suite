'use strict';
/**
 * `[MKT.71]` — El OBJETIVO GLOBAL de una promoción del Ranking de Mercadotecnia: un número propio de la promoción
 * (paquetes a la semana), aparte de los objetivos por sucursal × canal × ruta (`mkt_ranking_objectives`). Lo pidió
 * el dev el 2026-12-04 y eligió «aparte de los renglones» sobre «repartirlo en los renglones».
 *
 * Cómo se usa (la regla vive en `armarRankings`, `mkt-venta.logic.ts`): sin filtros, el avance de la promoción se
 * mide contra el global; con un filtro de canal, sucursal o zona el global no se puede partir, y manda la suma de los
 * renglones de ese filtro. NULL = no hay global (como hasta hoy: la suma de los renglones).
 *
 * ── Lo medido antes (prod, sólo lectura, 2026-12-04) ─────────────────────────────────────────
 *  · `commercial.mkt_ranking_promos`: 2 renglones, ninguna columna de objetivo.
 *  · `commercial.mkt_ranking_objectives`: 2 promociones con 11 renglones de objetivo.
 *  Columna nullable sin default en una tabla de 2 renglones: el candado es instantáneo.
 *
 * Crea una columna (objeto de esquema): la compuerta del despliegue la puede medir.
 *
 * Idempotente.
 *
 * @param { import("knex").Knex } knex
 */

const ESQUEMA = 'commercial';
const TABLA = 'mkt_ranking_promos';
const COLUMNA = 'objetivo_global_semanal';
const CHECK = 'mkt_ranking_promos_objetivo_global_ck';

exports.up = async function up(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);
  if (!(await knex.schema.withSchema(ESQUEMA).hasColumn(TABLA, COLUMNA))) {
    await knex.raw(`ALTER TABLE ${ESQUEMA}.${TABLA} ADD COLUMN ${COLUMNA} numeric(12,2) NULL`);
    await knex.raw(`COMMENT ON COLUMN ${ESQUEMA}.${TABLA}.${COLUMNA} IS
      '[MKT.71] Objetivo global de la promoción, en paquetes a la semana. NULL = sin global: el objetivo es la suma de mkt_ranking_objectives.'`);
  }
  const ck = await knex.raw(`SELECT 1 FROM pg_constraint WHERE conname = ?`, [CHECK]);
  if (!ck.rows.length) {
    await knex.raw(`ALTER TABLE ${ESQUEMA}.${TABLA} ADD CONSTRAINT ${CHECK}
      CHECK (${COLUMNA} IS NULL OR (${COLUMNA} > 0 AND ${COLUMNA} <= 1000000))`);
  }
};

/** Deshace EXACTAMENTE lo que hizo el `up`, ni una fila más. */
exports.down = async function down(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);
  await knex.raw(`ALTER TABLE ${ESQUEMA}.${TABLA} DROP CONSTRAINT IF EXISTS ${CHECK}`);
  if (await knex.schema.withSchema(ESQUEMA).hasColumn(TABLA, COLUMNA)) {
    await knex.raw(`ALTER TABLE ${ESQUEMA}.${TABLA} DROP COLUMN ${COLUMNA}`);
  }
};
