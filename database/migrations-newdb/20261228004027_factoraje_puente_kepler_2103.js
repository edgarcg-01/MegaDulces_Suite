/**
 * [CB.134] FACTORAJE: darle la clave de Kepler como etiqueta, para que el puente la encuentre.
 *
 * POR QUÉ. El puente Suite↔Kepler vive en la vista `analytics.kepler_bank_movements` y resuelve en
 * tres pasos: (1) `account_label = clave_banco`, (2) un caso en duro `'0011' -> 'CG'`, (3) por
 * sufijo, `clave LIKE '%' || account_label` con `length(account_label) >= 3`.
 * FACTORAJE tiene la etiqueta `FAC` y Kepler lo llama `2103`: no es match exacto ni sufijo, así que
 * sus movimientos salen con `account_label = NULL` y ninguna conciliación los ve.
 *
 * QUÉ CAMBIA. Sólo la etiqueta de esa cuenta, de `FAC` a `2103`, con lo que el paso (1) la resuelve.
 * No toca el alias, que es lo que leen las personas.
 *
 * POR QUÉ ES SEGURO (medido en prod el 2026-12-28, sólo lectura):
 *   - `FAC` no aparece en el código: `grep -rn "'FAC'" libs apps` -> 0.
 *   - `FAC` no está guardado en ninguna de las tablas que llevan `account_label`:
 *     `caja_bank_crosswalk` 0, `bank_card_purchase_kepler_writes` 0, la vista 0.
 *   - Ninguna otra cuenta usa ya la etiqueta `2103` -> no hay colisión.
 *   - La cuenta no recibe movimientos desde el 2026-08-19 (236 en total, todos anteriores).
 *
 * LO QUE NO ARREGLA. El paso (3) sigue casando por sufijo sin prueba negativa: una clave nueva de
 * Kepler terminada en `506` mapearía a `BB 506` sin que nadie se entere. Queda declarado, no tocado.
 */

exports.up = async function (knex) {
  const antes = await knex('finance.bank_accounts')
    .where({ account_label: 'FAC' })
    .select('id', 'alias', 'account_label');

  if (antes.length === 0) {
    console.log('[CB.134] no hay ninguna cuenta con etiqueta FAC: nada que hacer.');
    return;
  }

  const choque = await knex('finance.bank_accounts').where({ account_label: '2103' }).first();
  if (choque) {
    throw new Error(`[CB.134] ya existe una cuenta con la etiqueta 2103 (alias ${choque.alias}): no se cambia nada.`);
  }

  const n = await knex('finance.bank_accounts')
    .where({ account_label: 'FAC' })
    .update({ account_label: '2103', updated_at: knex.fn.now() });

  console.log(`[CB.134] etiqueta FAC -> 2103 en ${n} cuenta(s): ${antes.map((a) => a.alias).join(', ')}.`);

  // ⛔ La comprobación del efecto NO se hace aquí. Contarlo exige `analytics.kepler_bank_movements`,
  // una VISTA VIVA sobre Kepler por FDW que, medido el 2026-12-29, se cuelga con un join amplio. Dentro
  // de la migración eso es peor que inútil: knex corre esto en UNA transacción, así que un timeout la
  // ABORTA y el UPDATE de arriba se pierde en silencio. Se verifica DESPUÉS, por fuera, con:
  //   SELECT alias, account_label FROM finance.bank_accounts WHERE alias = 'FACTORAJE';  -- debe decir 2103
  //   SELECT count(*) FROM analytics.kepler_bank_movements
  //     WHERE btrim(clave_banco) = '2103' AND account_label IS NOT NULL;                 -- antes: 0
};

exports.down = async function (knex) {
  const n = await knex('finance.bank_accounts')
    .where({ account_label: '2103' })
    .update({ account_label: 'FAC', updated_at: knex.fn.now() });
  console.log(`[CB.134] down: etiqueta 2103 -> FAC en ${n} cuenta(s).`);
};
