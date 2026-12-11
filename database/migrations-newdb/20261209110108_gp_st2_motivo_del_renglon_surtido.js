'use strict';
/**
 * `[GP.ST.2]` — El renglón de una ola guarda **por qué** no se surtió completo, con la clave del
 * catálogo `MOTIVOS_SURTIDO` (`libs/contracts/src/http/order-justification.contract.ts`), el mismo
 * que ya usa el surtido de preventa (GP.12.0c: se reusa, no se inventa otro).
 *
 * Hasta hoy la ola sólo distinguía `agotado|danado|faltante` en `status` y una `note` libre: el
 * motivo del surtidor (no había · no lo encontré · no había en esa presentación · dañado · lo pidió
 * quitar) no quedaba en ningún lado. Lo necesita el checado (GP.ST.5: «pedido → surtido → motivo»)
 * y la escritura de SURTIDO en Kepler (GP.12.1: «motivo de la diferencia»).
 *
 * ── Lo medido antes ─────────────────────────────────────────────────────────────────────────────
 *  · Plan GP §2 (GP.12.0c, prod 2026-11-19): en 60 días, 106 renglones de olas con su causa en el
 *    vocabulario propio de `wave_lines.status`, 5 de ellos con faltante; ninguno con motivo.
 *
 * Sin CHECK contra el catálogo a propósito: el catálogo vive en `libs/contracts` y lo valida el
 * servidor (`errorDeMotivo`); una clave que sale del catálogo después no debe romper la historia.
 * Nullable: un renglón surtido completo no lleva motivo, y las filas viejas tampoco.
 *
 * Caminos que escriben `commercial.wave_lines` (regla 14; la columna es NULL, no los rompe):
 * `PickingService.startPicking` (INSERT) y `PickingService.pickLine` (UPDATE).
 *
 * Idempotente.
 *
 * @param { import("knex").Knex } knex
 */

exports.up = async function up(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);
  const tiene = await knex.schema.withSchema('commercial').hasColumn('wave_lines', 'reason_code');
  if (!tiene) {
    await knex.schema.withSchema('commercial').alterTable('wave_lines', (t) => {
      t.text('reason_code').nullable();
    });
  }
  await knex.raw(`COMMENT ON COLUMN commercial.wave_lines.reason_code IS
    '[GP.ST.2] Por qué no se surtió completo: clave de MOTIVOS_SURTIDO (libs/contracts). La nota va en note.'`);
};

/** Deshace EXACTAMENTE lo que hizo el `up`, ni una fila más. */
exports.down = async function down(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);
  const tiene = await knex.schema.withSchema('commercial').hasColumn('wave_lines', 'reason_code');
  if (tiene) {
    await knex.schema.withSchema('commercial').alterTable('wave_lines', (t) => {
      t.dropColumn('reason_code');
    });
  }
};
