'use strict';
/**
 * `[PGP.122.19]` — Reparte la clave `FINANCE_EXPENSES_IMPUESTOS` (regla 20: un módulo no está entregado hasta que su
 * permiso está repartido en prod, no sólo declarado en el enum).
 *
 * Pedir el pago de impuestos y del SUA desde «Mis gastos» es **sólo de Contabilidad** (DS60, Francisco, 2026-12-02):
 * la llave va al perfil `contabilidad`. Medido en prod (sólo lectura) ese día: 3 usuarios con ese rol principal y 5 con
 * el rol asignado; en Kepler, 120 de las 151 solicitudes de impuestos de 12 meses las pidió «CONTABILIDAD». La clave es
 * nueva: nadie la tiene. superadmin pasa por el modo dios.
 *
 * Sólo AGREGA donde la clave falta (`permissions -> 'KEY' IS NULL`, nunca el operador `?`): a quien alguien ya se la
 * puso en `false` a mano no se le pisa. Después VERIFICA y falla si no quedó en ningún rol existente.
 *
 * ⚠️ Sólo toca datos: la compuerta del despliegue la clasifica NO_MEDIDO y frena hasta que se aplique a mano con
 *    `apply-one-migration-prod.js`, DESPUÉS de `20261202092718_pgp122_19_impuestos_formato_de_pago.js`. Después esas
 *    personas tienen que volver a entrar: el permiso viaja en el JWT armado al login.
 *
 * @param { import("knex").Knex } knex
 */

const CLAVE = 'FINANCE_EXPENSES_IMPUESTOS';
const ROLES = ['contabilidad'];

exports.up = async function up(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);
  const r = await knex.raw(
    `UPDATE identity.role_permissions
        SET permissions = COALESCE(permissions, '{}'::jsonb) || jsonb_build_object(?::text, true)
      WHERE role_name = ANY(?) AND deleted_at IS NULL
        AND permissions -> ?::text IS NULL`,
    [CLAVE, ROLES, CLAVE],
  );
  const { rows } = await knex.raw(
    `SELECT count(DISTINCT rp.role_name)::int AS roles, count(DISTINCT u.id)::int AS personas
       FROM identity.role_permissions rp
       LEFT JOIN identity.users u ON u.tenant_id = rp.tenant_id AND u.role_name = rp.role_name
                                 AND u.activo IS TRUE AND u.deleted_at IS NULL
      WHERE rp.role_name = ANY(?) AND rp.deleted_at IS NULL
        AND (rp.permissions ->> ?::text)::boolean IS TRUE`,
    [ROLES, CLAVE],
  );
  console.log(`  [PGP.122.19] ${CLAVE}: ${r.rowCount} fila(s) tocadas · ${rows[0].roles} rol(es) con la clave · ${rows[0].personas} persona(s) activa(s)`);
  const existen = await knex('identity.role_permissions').whereIn('role_name', ROLES).whereNull('deleted_at').first('role_name');
  if (existen && rows[0].roles === 0) throw new Error(`[PGP.122.19] ${CLAVE} no quedó en ningún rol: revisar identity.role_permissions.`);
};

/** Deshace EXACTAMENTE lo que hizo el `up`: quita la clave en esos roles (sólo donde está en true). */
exports.down = async function down(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);
  await knex.raw(
    `UPDATE identity.role_permissions SET permissions = permissions - ?::text
      WHERE role_name = ANY(?) AND (permissions ->> ?::text)::boolean IS TRUE`,
    [CLAVE, ROLES, CLAVE],
  );
};
