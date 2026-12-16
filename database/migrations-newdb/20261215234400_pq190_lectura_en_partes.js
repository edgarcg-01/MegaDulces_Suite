'use strict';
/**
 * `[PQ.190]` R1 — **Una lectura de la carga puede quedar en dos embarques: la llave única pasa a ser llave + parte.**
 *
 * Anexo T §10.9 (`docs/IMPLEMENTACION/FASES/FASE_PQ_ANEXO_TRASPASOS.md`), DT23 y DT24 validadas por Edgar el 2026-12-15:
 * se cuenta la carga completa, «varias iguales» es UNA lectura con su cantidad, y si el producto viene en dos embarques
 * la lectura se parte. Las partes llevan la misma `client_uuid` y se deshacen juntas.
 *
 *  · `receiving_scans.part`: 1 en una lectura entera (todo lo que ya existe y lo que escribe el código de hoy).
 *  · `ux_receiving_scans_client_uuid` pasa de `(tenant_id, client_uuid)` a `(tenant_id, client_uuid, part)`, **con el
 *    mismo nombre**: el código que ya está en producción reconoce un reintento por ese nombre y escribe siempre la parte 1,
 *    así que esta migración se puede aplicar antes de soltar sin que se pierda la protección.
 *
 * Al terminar de contar, una lectura cambia de embarque deshaciendo su fila y guardando otra con la parte siguiente: la
 * historia queda completa (`app_runtime` no tiene DELETE) y nada se edita.
 *
 * Lo medido antes (sólo lectura, prod, 2026-12-15): `receiving_scans` tiene 0 filas. Idempotente.
 *
 * @param { import("knex").Knex } knex
 */

const TABLA = 'commercial.receiving_scans';
const INDICE = 'ux_receiving_scans_client_uuid';

const definicion = async (knex) =>
  (await knex.raw(`SELECT pg_get_indexdef(to_regclass('commercial.${INDICE}')) AS d`)).rows[0]?.d ?? '';

exports.up = async function up(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);
  if (!(await knex.schema.withSchema('commercial').hasColumn('receiving_scans', 'part')))
    await knex.raw(`ALTER TABLE ${TABLA} ADD COLUMN part smallint NOT NULL DEFAULT 1`);
  await knex.raw(`ALTER TABLE ${TABLA} DROP CONSTRAINT IF EXISTS receiving_scans_part_ck`);
  await knex.raw(`ALTER TABLE ${TABLA} ADD CONSTRAINT receiving_scans_part_ck CHECK (part >= 1)`);
  // Una parte sin llave no se podría juntar con las demás para deshacerla.
  await knex.raw(`ALTER TABLE ${TABLA} DROP CONSTRAINT IF EXISTS receiving_scans_part_llave_ck`);
  await knex.raw(`ALTER TABLE ${TABLA} ADD CONSTRAINT receiving_scans_part_llave_ck CHECK (part = 1 OR client_uuid IS NOT NULL)`);

  if (!/\(tenant_id, client_uuid, part\)/.test(await definicion(knex))) {
    await knex.raw(`DROP INDEX IF EXISTS commercial.${INDICE}`);
    await knex.raw(`CREATE UNIQUE INDEX ${INDICE} ON ${TABLA} (tenant_id, client_uuid, part) WHERE client_uuid IS NOT NULL`);
  }
  await knex.raw(`COMMENT ON COLUMN ${TABLA}.part IS
    '[PQ.190] Parte de la lectura (DT23): 1 si está entera. Las partes de una lectura comparten client_uuid y se deshacen juntas; al cambiar de embarque se guarda otra fila con la parte siguiente.'`);
};

/** Deshace EXACTAMENTE lo que hizo el `up`. Con lecturas ya partidas no se puede sin perderlas: se dice y no se hace. */
exports.down = async function down(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);
  const { rows } = await knex.raw(`SELECT count(*)::int AS n FROM ${TABLA} WHERE part > 1`);
  if (rows[0].n > 0) throw new Error(`[PQ.190] hay ${rows[0].n} lectura(s) partidas entre embarques: la llave de antes no las admite`);
  await knex.raw(`DROP INDEX IF EXISTS commercial.${INDICE}`);
  await knex.raw(`CREATE UNIQUE INDEX ${INDICE} ON ${TABLA} (tenant_id, client_uuid) WHERE client_uuid IS NOT NULL`);
  await knex.raw(`ALTER TABLE ${TABLA} DROP COLUMN IF EXISTS part`);
};
