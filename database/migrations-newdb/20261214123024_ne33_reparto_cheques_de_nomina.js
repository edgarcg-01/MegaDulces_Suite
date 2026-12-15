'use strict';
/**
 * `[NE.3.3]` / `[PGP.172]` R1 · C4 — **se reparte `HR_NOMINA_CHEQUES` al rol `recursos_humanos`**
 * (Edgar, 2026-12-14). Ley 8: un módulo no está entregado hasta que su permiso está repartido.
 *
 * ── Lo medido antes (prod, sólo lectura, 2026-12-14) ───────────────────────────────────────
 *  · `recursos_humanos` ya tiene llaves de RH (asistencia, incidencias, reclutamiento, caja de
 *    ahorro): entra al espacio de RH y ve la entrada «Cheques de nómina» del menú.
 *  · No se reparte a `contabilidad` ni a `direccion`: con SÓLO esta llave el árbol de permisos no
 *    muestra el espacio de RH, y la decisión semanal es de RH.
 *
 * El molde es `20261211122006_cah12_reparto_claves_caja_de_ahorro.js`: no pisa un `false` puesto a
 * mano (lo reporta) y FRENA si al final nadie alcanza la llave por las tres vías.
 *
 * ⚠️ Sólo hace UPDATE: la compuerta del despliegue la clasifica NO_MEDIDO. Se aplica a mano, una
 *    sola, en cuanto se empuja.
 *
 * Idempotente.
 *
 * @param { import("knex").Knex } knex
 */

const CLAVE = 'HR_NOMINA_CHEQUES';
const ROLES = ['recursos_humanos'];

async function alcanzan(knex, clave) {
  const r = await knex.raw(
    `SELECT count(*)::int AS personas
       FROM identity.users u
      WHERE u.activo AND u.deleted_at IS NULL AND COALESCE(
        (SELECT up.allow FROM identity.user_permissions up
          WHERE up.tenant_id = u.tenant_id AND up.user_id = u.id AND up.permission_key = ?),
        EXISTS (
          SELECT 1 FROM (
            SELECT ur.role_name FROM identity.user_roles ur WHERE ur.tenant_id = u.tenant_id AND ur.user_id = u.id
            UNION SELECT u.role_name) roles
          JOIN identity.role_permissions rp ON rp.tenant_id = u.tenant_id AND lower(rp.role_name) = lower(roles.role_name)
          WHERE rp.permissions ->> ? = 'true' AND rp.deleted_at IS NULL))`,
    [clave, clave],
  );
  return r.rows[0]?.personas ?? 0;
}

exports.up = async function up(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);
  const tenant = (await knex.raw(`SELECT id FROM identity.tenants WHERE slug = 'mega_dulces'`)).rows[0]?.id;
  if (!tenant) throw new Error('[NE.3.3] No se encontró el tenant mega_dulces.');

  const puestas = [];
  for (const rol of ROLES) {
    const r = await knex.raw(
      `UPDATE identity.role_permissions
          SET permissions = permissions || jsonb_build_object(?::text, true), updated_at = now()
        WHERE tenant_id = ? AND role_name = ? AND deleted_at IS NULL AND permissions -> ? IS NULL
        RETURNING role_name`,
      [CLAVE, tenant, rol, CLAVE],
    );
    if (r.rows.length) puestas.push(rol);
  }
  console.log(`  [NE.3.3] ${CLAVE}: puesta en ${puestas.length ? puestas.join(', ') : '(ninguno: ya la tenían, no existen o están en false explícito)'}`);

  const conFalse = await knex.raw(
    `SELECT role_name FROM identity.role_permissions
      WHERE tenant_id = ? AND deleted_at IS NULL AND role_name = ANY(?::text[]) AND (permissions -> ?)::text = 'false'`,
    [tenant, ROLES, CLAVE],
  );
  if (conFalse.rows.length) console.log(`  ⚠️ [NE.3.3] ${CLAVE}: siguen en false explícito: ${conFalse.rows.map((r) => r.role_name).join(', ')}`);

  const personas = await alcanzan(knex, CLAVE);
  console.log(`  [NE.3.3] ${CLAVE}: la alcanzan ${personas} persona(s) viva(s) por las tres vías.`);
  if (!personas) throw new Error(`[NE.3.3] NADIE alcanza ${CLAVE}: la pantalla quedaría desplegada y sin poder usarse.`);
};

/** Quita la llave sólo donde quedó en `true`; un `false` puesto a mano no se toca. */
exports.down = async function down(knex) {
  const tenant = (await knex.raw(`SELECT id FROM identity.tenants WHERE slug = 'mega_dulces'`)).rows[0]?.id;
  if (!tenant) return;
  await knex.raw(
    `UPDATE identity.role_permissions SET permissions = permissions - ?::text, updated_at = now()
      WHERE tenant_id = ? AND role_name = ANY(?::text[]) AND (permissions -> ?)::text = 'true'`,
    [CLAVE, tenant, ROLES, CLAVE],
  );
};
