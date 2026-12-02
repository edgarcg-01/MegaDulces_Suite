'use strict';
/**
 * `[ICR.Z1.14]` — **La captura dice qué ES: suma, reemplazo o deshacer.**
 *
 * Edgar, 2026-12-01: *«en vez de reemplazar es mejor sumarlos»*. Hasta hoy la identidad de una
 * captura `(renglón, rack, persona, vuelta)` se resolvía con «gana la más reciente», así que la
 * bitácora no necesitaba decir nada: la última pisaba. Desde `[ICR.Z1.14]` la misma persona en el
 * mismo rack **suma** por defecto, **reemplaza** sólo cuando lo pide («Corregir») y puede
 * **deshacer** una captura suya. La suma se recompone RELEYENDO la bitácora, así que cada fila
 * tiene que decir qué es; si no, «12 y después 6» no se distingue de «12, corregido a 6».
 *
 * ── Lo medido antes (prod, sólo lectura, 2026-12-01) ───────────────────────────────────────
 *  · folios 00016 y 00017: 48 recapturas del mismo producto/rack/persona; 21 con la MISMA
 *    cantidad (casi todas a < 30 s: doble toque) y el resto correcciones o casos ambiguos.
 *
 * ── Las dos columnas ────────────────────────────────────────────────────────────────────────
 *  · `capture_kind` text: `add` suma · `replace` deja la identidad en este número · `undo`
 *    deshace la captura `undoes_scan_uuid` (la fila de deshacer no trae cantidad).
 *    ⭐ **NULL = como siempre fue: reemplaza.** Todas las filas existentes y las que mande una
 *    pantalla vieja (PWA sin actualizar) conservan su significado; nada se reinterpreta.
 *  · `undoes_scan_uuid` uuid: a qué captura deshace. Sin llave foránea a propósito: la cola sin
 *    red puede subir el deshacer antes que la captura, y el pliegue lo resuelve al leer.
 *
 * ── Seguridad ───────────────────────────────────────────────────────────────────────────────
 * Columnas **nullable y sin valor por defecto**: no reescribe la tabla ni toca una fila. La API
 * que hoy corre no las manda y sigue igual (una migración nunca exige lo que el código desplegado
 * no manda). ⛔ El orden SÍ importa al revés: el código de `[ICR.Z1.14]` las ESCRIBE, así que esta
 * migración va ANTES de soltarlo, o cada captura revienta con «column capture_kind does not exist».
 *
 * La tabla sigue append-only (GRANT SELECT, INSERT): deshacer es una fila más, no un DELETE.
 *
 * Idempotente.
 *
 * @param { import("knex").Knex } knex
 */

const ESQUEMA = 'commercial';
const TABLA = 'inventory_count_scan_log';
const T = `${ESQUEMA}.${TABLA}`;

exports.up = async function up(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);

  if (!(await knex.schema.withSchema(ESQUEMA).hasColumn(TABLA, 'capture_kind'))) {
    await knex.raw(`ALTER TABLE ${T} ADD COLUMN capture_kind text`);
    // ⛔ `COMMENT ON` pide un LITERAL sin comillas simples adentro (así falló ICR.M44 en prod).
    await knex.raw(`COMMENT ON COLUMN ${T}.capture_kind IS 'ICR.Z1.14 Que es la captura dentro de su identidad (renglon, rack, persona, vuelta): add suma, replace deja la identidad en este numero, undo deshace la captura undoes_scan_uuid. NULL = como antes de ICR.Z1.14: reemplaza.'`);
  }
  if (!(await knex.schema.withSchema(ESQUEMA).hasColumn(TABLA, 'undoes_scan_uuid'))) {
    await knex.raw(`ALTER TABLE ${T} ADD COLUMN undoes_scan_uuid uuid`);
    await knex.raw(`COMMENT ON COLUMN ${T}.undoes_scan_uuid IS 'ICR.Z1.14 Con capture_kind = undo: el scan_uuid de la captura que se deshace. Sin llave foranea: la cola sin red puede subir el deshacer antes que la captura.'`);
  }
  // El CHECK va con nombre y se crea sólo si falta: NOT VALID no hace falta (todas las filas
  // existentes traen NULL, que pasa el CHECK).
  const { rows } = await knex.raw(
    `SELECT 1 FROM pg_constraint WHERE conname = 'ck_inv_scanlog_capture_kind' AND conrelid = ?::regclass`,
    [T],
  );
  if (!rows.length) {
    await knex.raw(
      `ALTER TABLE ${T} ADD CONSTRAINT ck_inv_scanlog_capture_kind CHECK (
         capture_kind IS NULL
         OR (capture_kind IN ('add', 'replace') AND undoes_scan_uuid IS NULL)
         OR (capture_kind = 'undo' AND undoes_scan_uuid IS NOT NULL AND quantity_native IS NULL))`,
    );
  }

  const [{ n }] = (await knex.raw(`SELECT count(*)::int AS n FROM ${T}`)).rows;
  console.log(`[ICR.Z1.14] ${T}: capture_kind + undoes_scan_uuid (nullable). ${n} captura(s) existentes quedan en NULL = reemplaza, como fueron capturadas.`);
};

/** Deshace EXACTAMENTE lo que hizo el `up`, ni una fila más. */
exports.down = async function down(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);
  await knex.raw(`ALTER TABLE ${T} DROP CONSTRAINT IF EXISTS ck_inv_scanlog_capture_kind`);
  await knex.raw(`ALTER TABLE ${T} DROP COLUMN IF EXISTS undoes_scan_uuid`);
  await knex.raw(`ALTER TABLE ${T} DROP COLUMN IF EXISTS capture_kind`);
};
