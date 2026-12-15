'use strict';
/**
 * `[PGP.259]` R2 · C4 — **se reparte `FISCAL_REP_RECLAMAR` al rol `contabilidad`** (Edgar, 2026-12-14: lo
 * reclama Contabilidad). Ley 8: un módulo no está entregado hasta que su permiso está repartido.
 *
 * ── Lo medido antes (prod, sólo lectura, 2026-12-14) ───────────────────────────────────────
 *  · `contabilidad` ya tiene `FISCAL_CONCILIACION_VER`: ve la lista «REP por reclamar» donde se marca.
 *  · 4 personas vivas tienen `contabilidad` como su puesto.
 *
 * El molde es `20261214123024_ne33_reparto_cheques_de_nomina.js`: no pisa un `false` puesto a mano (lo
 * reporta) y FRENA si al final nadie alcanza la llave por las tres vías.
 *
 * Idempotente.
 *
 * @param { import("knex").Knex } knex
 */

const CLAVE = 'FISCAL_REP_RECLAMAR';
const ROLES = ['contabilidad'];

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
  if (!tenant) throw new Error('[PGP.259] No se encontró el tenant mega_dulces.');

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
  console.log(`  [PGP.259] ${CLAVE}: puesta en ${puestas.length ? puestas.join(', ') : '(ninguno: ya la tenían, no existen o están en false explícito)'}`);

  const conFalse = await knex.raw(
    `SELECT role_name FROM identity.role_permissions
      WHERE tenant_id = ? AND deleted_at IS NULL AND role_name = ANY(?::text[]) AND (permissions -> ?)::text = 'false'`,
    [tenant, ROLES, CLAVE],
  );
  if (conFalse.rows.length) console.log(`  ⚠️ [PGP.259] ${CLAVE}: siguen en false explícito: ${conFalse.rows.map((r) => r.role_name).join(', ')}`);

  const personas = await alcanzan(knex, CLAVE);
  console.log(`  [PGP.259] ${CLAVE}: la alcanzan ${personas} persona(s) viva(s) por las tres vías.`);
  if (!personas) throw new Error(`[PGP.259] NADIE alcanza ${CLAVE}: la pantalla quedaría desplegada y sin poder usarse.`);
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
