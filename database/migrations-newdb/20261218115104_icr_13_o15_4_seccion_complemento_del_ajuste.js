'use strict';
/**
 * `[ICR.13+13.O15.4]` — **La sección `complemento` del lote de ajuste a Kepler** (C0).
 *
 * Edgar, 2026-12-18, sobre INV-2026-00027 (La Piedad Abastos): lo pedido fue «salida a cero y entrada con lo contado»;
 * el cierre «tal cual» dejó como Kepler lo que no confirmó. El complemento es un par N-A-30/N-D-30 aparte, ligado al
 * folio y fechado al corte, con sólo lo que faltó. No es tabla nueva (ley 9): es una sección más del lote que ya existe.
 *
 * Sólo AMPLÍA el CHECK de la sección. El índice de «un lote vivo por sección» (`uq_iab_vivo`) ya cubre la sección nueva:
 * un solo complemento vivo por folio y documento, que es lo que se quiere. Compatible con la API desplegada (no manda la
 * sección). Idempotente.
 *
 * @param { import("knex").Knex } knex
 */
const LOTE = 'commercial.inventory_adjustment_batches';
const SECCIONES = ['folio', 'negativos_fuera_del_folio', 'seguimiento'];
const lista = (xs) => xs.map((x) => `'${x}'::text`).join(', ');

async function cambiarCheck(knex, tabla, nombre, definicion) {
  await knex.raw(`ALTER TABLE ${tabla} DROP CONSTRAINT IF EXISTS ${nombre}`);
  await knex.raw(`ALTER TABLE ${tabla} ADD CONSTRAINT ${nombre} CHECK (${definicion})`);
}

exports.up = async function up(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);
  await cambiarCheck(knex, LOTE, 'ck_iab_seccion', `seccion = ANY (ARRAY[${lista([...SECCIONES, 'complemento'])}])`);
};

/** Deshace lo propio. ⛔ Si ya hay lotes del complemento, NO baja: el CHECK angosto los rechazaría (ley 3). */
exports.down = async function down(knex) {
  const { rows } = await knex.raw(`SELECT count(*)::int AS n FROM ${LOTE} WHERE seccion = 'complemento'`);
  if (rows[0].n > 0) throw new Error(`[ICR.13+13.O15.4] hay ${rows[0].n} lote(s) del complemento: no se deshace.`);
  await cambiarCheck(knex, LOTE, 'ck_iab_seccion', `seccion = ANY (ARRAY[${lista(SECCIONES)}])`);
};
