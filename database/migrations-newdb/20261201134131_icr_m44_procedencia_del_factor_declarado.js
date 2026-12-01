'use strict';
/**
 * `[ICR.M44]` — **De dónde salió el factor con el que se multiplicó una captura.**
 *
 * Edgar, 2026-12-01: *«que sí se pueda contar en cajas declarando las piezas»*.
 *
 * ── Por qué hace falta la columna ───────────────────────────────────────────────────────────
 *
 * Quien cuenta ya puede declarar «esta caja trae 12» y capturar 10 cajas = 120 piezas. El
 * número se guarda multiplicado en `quantity_native`, y `unit_factor` guarda el 12. Lo que
 * **no** se podía saber es si ese 12 salió del catálogo o lo declaró la persona que tenía la
 * caja en la mano — y esa diferencia es exactamente la que alguien va a querer auditar si el
 * conteo no cuadra.
 *
 * Es la regla de la procedencia (ADR-056) aplicada a una multiplicación: el número no sólo se
 * guarda, dice con qué se calculó.
 *
 * *Cifra que lo motiva: 1,420 de 2,016 productos de Yurécuaro (70.5 %) declaran UNA sola
 * unidad, así que contar en cajas exige declarar el factor. Y no se puede tomar el del
 * catálogo: medido, coincide con el del ERP en 21 de 511 casos (4.1 %).*
 *
 * ── Seguridad ───────────────────────────────────────────────────────────────────────────────
 *
 * Columna **nullable y sin valor por defecto**: no toca una sola fila existente, no reescribe
 * la tabla y la API que hoy corre en prod —que no la manda— sigue funcionando igual. Cumple la
 * regla de que una migración nunca exige lo que el código desplegado no manda.
 *
 * ⛔ El orden SÍ importa al revés: el código de `[ICR.M44]` **escribe** esta columna, así que
 * esta migración va ANTES de soltar ese código. Si se suelta primero el código, cada captura
 * revienta con «column unit_source does not exist» — y eso es el inventario entero parado.
 *
 * Idempotente.
 *
 * @param { import("knex").Knex } knex
 */

const TABLA = 'commercial.inventory_count_scan_log';
const COLUMNA = 'unit_source';

exports.up = async function up(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);

  const existe = await knex.schema.withSchema('commercial').hasColumn('inventory_count_scan_log', COLUMNA);
  if (existe) {
    console.log(`[ICR.M44] ${TABLA}.${COLUMNA} ya existía — nada que hacer`);
    return;
  }

  await knex.raw(`ALTER TABLE ${TABLA} ADD COLUMN ${COLUMNA} text`);
  // ⛔ `COMMENT ON` pide un LITERAL, no una expresión: con `'a' || 'b'` Postgres contesta
  //    «syntax error at or near "||"» y la migración entera se va al suelo. Así nació, y así
  //    falló al aplicarse en prod el 2026-12-01 (sin dejar nada: la transacción revirtió, ni
  //    columna ni renglón en el ledger).
  // ⭐ Y el texto va SIN comillas simples adentro, ni siquiera escapadas: el comentario es
  //    prosa y no vale la pena que su puntuación pueda romper una migración. ⛔ Tampoco va
  //    como parámetro (`IS ?`): `COMMENT ON` es un comando de utilería y no admite binds.
  await knex.raw(`COMMENT ON COLUMN ${TABLA}.${COLUMNA} IS 'De donde salio unit_factor. NULL = del catalogo (codigo de barras o del producto). El valor declarado_por_contador significa que lo declaro quien conto, con la caja en la mano (ICR.M44).'`);

  const [{ n }] = (await knex.raw(`SELECT count(*)::int AS n FROM ${TABLA}`)).rows;
  console.log(
    `[ICR.M44] ${TABLA}.${COLUMNA} agregada (nullable). ${n} captura(s) existentes quedan en ` +
      `NULL = «del catálogo», que es lo que eran: ninguna pudo declarar factor hasta hoy.`,
  );
};

/** Quita la columna. No se pierde ninguna captura: sólo la procedencia del factor. */
exports.down = async function down(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);
  await knex.raw(`ALTER TABLE ${TABLA} DROP COLUMN IF EXISTS ${COLUMNA}`);
};
