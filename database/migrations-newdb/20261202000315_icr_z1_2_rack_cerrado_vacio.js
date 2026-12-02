'use strict';
/**
 * `[ICR.Z1.2]` — **Una ubicación se puede cerrar VACÍA a propósito**, y eso queda escrito con
 * autor y hora en la fila de la cola (`commercial.inventory_count_rack_state`).
 *
 * En el cuadre a cero la cola reparte TODOS los racks del mapa (`[ICR.Z1.15]`), incluidos los que
 * no tienen producto asignado. Un rack sin una sola captura puede querer decir dos cosas muy
 * distintas: «fui, miré y aquí no hay nada» o «nadie llegó». Sin esta columna las dos se ven
 * iguales —`done` con cero capturas— y la compuerta de cobertura no las puede separar. Con ella,
 * «vacía» es una afirmación de una persona con nombre, y la segunda vuelta (que igual nace) la
 * confirma otra persona.
 *
 * ── Lo medido antes (pg-prod, sólo lectura, `system_identifier` 7688376744939610156, 2026-12-02)
 *  · Yurécuaro: **56 racks** activos en el mapa; un folio total nuevo los siembra los 56 (antes, 48).
 *  · La tabla de la cola tiene filas vivas de folios de prueba (25 del INV-2026-00017): por eso la
 *    columna es NULLABLE y sin backfill — `NULL` = «no se dijo» (cerrado con el código anterior, o
 *    todavía no cerrado), que es la verdad de esas filas. No se inventa un `false` para ellas.
 *
 * ── Semántica (contrato con la compuerta `[ICR.Z1.C]`, su `PIEZAS_QUE_FALTAN.vacia_a_proposito`)
 *  · `closed_empty = true`  → la persona cerró la ubicación declarándola vacía. Exige `done`,
 *    `closed_empty_by` y `closed_empty_at`.
 *  · `closed_empty = false` → se cerró normal («Terminé», con lo que haya capturado).
 *  · `closed_empty IS NULL` → no se dijo.
 *  Un CHECK lo hace física: un `true` sin autor, o un vacío en una fila que no está `done`, no se
 *  puede escribir.
 *
 * Compatible con la API desplegada: la columna nace NULL y el código viejo no la menciona.
 * Idempotente.
 *
 * @param { import("knex").Knex } knex
 */

const TABLA = 'commercial.inventory_count_rack_state';

exports.up = async function up(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);

  // ⛔ Se pregunta por information_schema y NO con `knex.schema.hasColumn('commercial.…')`: knex no
  // parte el nombre por el punto y contesta `false` siempre (el defecto de `[IC.F24]`).
  const { rows } = await knex.raw(
    `SELECT column_name FROM information_schema.columns
      WHERE table_schema = 'commercial' AND table_name = 'inventory_count_rack_state'
        AND column_name IN ('closed_empty', 'closed_empty_by', 'closed_empty_at')`,
  );
  const ya = new Set(rows.map((r) => r.column_name));
  if (!ya.has('closed_empty')) await knex.raw(`ALTER TABLE ${TABLA} ADD COLUMN closed_empty boolean NULL`);
  if (!ya.has('closed_empty_by')) await knex.raw(`ALTER TABLE ${TABLA} ADD COLUMN closed_empty_by uuid NULL`);
  if (!ya.has('closed_empty_at'))
    await knex.raw(`ALTER TABLE ${TABLA} ADD COLUMN closed_empty_at timestamptz NULL`);

  await knex.raw(`
    ALTER TABLE ${TABLA} DROP CONSTRAINT IF EXISTS ck_rack_state_vacio_con_autor;
    ALTER TABLE ${TABLA} ADD CONSTRAINT ck_rack_state_vacio_con_autor CHECK (
      (closed_empty IS NULL OR status = 'done')
      AND (closed_empty IS NOT TRUE OR (closed_empty_by IS NOT NULL AND closed_empty_at IS NOT NULL))
      AND (closed_empty IS TRUE OR (closed_empty_by IS NULL AND closed_empty_at IS NULL))
    );
  `);

  await knex.raw(
    `COMMENT ON COLUMN ${TABLA}.closed_empty IS '[ICR.Z1.2] true = la persona cerró esta ubicación declarándola VACÍA a propósito (sin capturas vivas en esa vuelta); false = se cerró normal; NULL = no se dijo (no cerrada, o cerrada antes de esta columna). Lo lee la compuerta de cobertura [ICR.Z1.C].'`,
  );
  await knex.raw(`COMMENT ON COLUMN ${TABLA}.closed_empty_by IS '[ICR.Z1.2] Quién la declaró vacía.'`);
  await knex.raw(`COMMENT ON COLUMN ${TABLA}.closed_empty_at IS '[ICR.Z1.2] Cuándo la declaró vacía.'`);

  const { rows: e } = await knex.raw(
    `SELECT count(*)::int AS filas, count(*) FILTER (WHERE closed_empty IS NOT NULL)::int AS dichas FROM ${TABLA}`,
  );
  console.log(`[ICR.Z1.2] OK — ${e[0].filas} fila(s) en la cola, ${e[0].dichas} con closed_empty dicho (NULL = no se dijo).`);
};

/** Deshace EXACTAMENTE lo que hizo el `up`: el CHECK y las tres columnas. */
exports.down = async function down(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);
  await knex.raw(`ALTER TABLE ${TABLA} DROP CONSTRAINT IF EXISTS ck_rack_state_vacio_con_autor`);
  await knex.raw(`ALTER TABLE ${TABLA} DROP COLUMN IF EXISTS closed_empty_at`);
  await knex.raw(`ALTER TABLE ${TABLA} DROP COLUMN IF EXISTS closed_empty_by`);
  await knex.raw(`ALTER TABLE ${TABLA} DROP COLUMN IF EXISTS closed_empty`);
};
