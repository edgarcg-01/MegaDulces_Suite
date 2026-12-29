'use strict';
/**
 * `[ICR.8E.44]` — **La rectificación de Prevención lleva salida de lo viejo y entrada de lo rectificado** (C0).
 *
 * Edgar, 2026-12-29: «se hace un ajuste de salida de todo el inventario, se cuenta, se hace una entrada por lo contado; en
 * rectificación se le hace una salida por lo viejo y una entrada por lo rectificado».
 *
 * El renglón admite un caso más (`salida_de_lo_viejo`) y dos orígenes de cantidad (`cierre_y_movimientos`, `recuento`). Sin su
 * propio nombre, esa salida quedaría guardada como «entrada de Prevención».
 *
 * ── Lo medido antes (sólo lectura, 2026-12-29) ──────────────────────────────────────────────
 *  · Los dos CHECK son listas simples, como las dejó `20261228030000`; ningún documento de la sección `prevencion` existe todavía.
 *
 * Los CHECK se AMPLÍAN sobre lo que ya admiten hoy, sin copiar la lista: si otra migración agregó un valor, se queda.
 * Compatible con la API desplegada (no manda nada de esto). Idempotente. No toca renglones.
 *
 * @param { import("knex").Knex } knex
 */
const RENGLON = 'commercial.inventory_adjustment_batch_lines';
const AMPLIAR = [
  ['ck_iabl_caso', 'caso', ['salida_de_lo_viejo']],
  ['ck_iabl_fuente', 'fuente_cantidad', ['cierre_y_movimientos', 'recuento']],
];

/** Los valores que el CHECK admite hoy. Truena si no es la lista simple que esperamos: no se adivina. */
async function valoresDe(knex, nombre) {
  const { rows } = await knex.raw(`SELECT pg_get_constraintdef(oid) AS d FROM pg_constraint WHERE conrelid = ?::regclass AND conname = ?`, [RENGLON, nombre]);
  const m = /^CHECK \(\((\w+) = ANY \(ARRAY\[(.+)\]\)\)\)$/.exec(rows[0]?.d ?? '');
  if (!m) throw new Error(`[ICR.8E.44] no reconozco ${nombre} de ${RENGLON}: ${rows[0]?.d ?? 'no existe'}. No se tocó.`);
  return m[2].split(',').map((x) => x.trim().replace(/^'(.*)'::text$/, '$1'));
}
async function escribir(knex, nombre, columna, valores) {
  await knex.raw(`ALTER TABLE ${RENGLON} DROP CONSTRAINT ${nombre}`);
  await knex.raw(`ALTER TABLE ${RENGLON} ADD CONSTRAINT ${nombre} CHECK (${columna} = ANY (ARRAY[${valores.map((x) => `'${x}'::text`).join(', ')}]))`);
}

exports.up = async function up(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);
  for (const [nombre, columna, nuevos] of AMPLIAR) {
    const hoy = await valoresDe(knex, nombre);
    const faltan = nuevos.filter((x) => !hoy.includes(x));
    if (faltan.length) await escribir(knex, nombre, columna, [...hoy, ...faltan]);
  }
};

/** Deshace lo propio. ⛔ Con un renglón ya guardado así, NO baja: el documento quedaría sin su caso (ley 3). */
exports.down = async function down(knex) {
  for (const [, columna, nuevos] of AMPLIAR) {
    const { rows } = await knex.raw(`SELECT count(*)::int AS n FROM ${RENGLON} WHERE ${columna} = ANY(?::text[])`, [nuevos]);
    if (rows[0].n > 0) throw new Error(`[ICR.8E.44] hay ${rows[0].n} renglón(es) con ${nuevos.join(' o ')}: no se deshace.`);
  }
  for (const [nombre, columna, nuevos] of AMPLIAR)
    await escribir(knex, nombre, columna, (await valoresDe(knex, nombre)).filter((x) => !nuevos.includes(x)));
};
