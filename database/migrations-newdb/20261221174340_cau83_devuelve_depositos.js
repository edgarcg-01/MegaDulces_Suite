'use strict';
/**
 * `[CAU.8.3]` — Devuelve la llave de «Crédito › Depósitos» a los cuatro puestos de negocio. La retiró
 * `20261221111920_cau83_retira_depositos_hasta_cerrar` hasta cerrar la pantalla entera; Edgar la vio en prod y dio el «sí»
 * el 2026-12-21.
 *
 * Cerrado antes de abrirla: prueba del servidor con `app_runtime` y RLS contra la base real, pareo de un depósito con dos
 * cobros, ayuda de la pantalla, correcciones de la segunda auditoría y la pantalla mirada en prod (escritorio, 731 px, 390 px,
 * claro y oscuro). Tiempo medido en el registro de la API: 479 ms.
 *
 * Quien ya tenga la sesión abierta tiene que volver a entrar: el permiso viaja en el JWT.
 *
 * ⚠️ Sólo hace UPDATE: la compuerta del despliegue la clasifica NO_MEDIDO. Se aplica a mano en cuanto se empuja.
 *
 * Idempotente; no pisa un `false` puesto a mano.
 *
 * @param { import("knex").Knex } knex
 */

const CLAVE = 'FINANCE_CREDITO_DEPOSITOS_VER';
const ROLES = ['credito_cobranza', 'finanzas_operativo', 'tesoreria', 'direccion'];

const tenantMega = async (knex) => (await knex.raw(`SELECT id FROM identity.tenants WHERE slug = 'mega_dulces'`)).rows[0]?.id;

exports.up = async function up(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);
  const tenant = await tenantMega(knex);
  if (!tenant) throw new Error('No se encontró el tenant mega_dulces.');
  const r = await knex.raw(
    `UPDATE identity.role_permissions SET permissions = permissions || jsonb_build_object(?::text, true), updated_at = now()
      WHERE tenant_id = ? AND role_name = ANY(?::text[]) AND deleted_at IS NULL AND permissions -> ? IS NULL
      RETURNING role_name`,
    [CLAVE, tenant, ROLES, CLAVE],
  );
  console.log(`  [CAU.8.3] ${CLAVE} devuelta a: ${r.rows.map((x) => x.role_name).join(', ') || '(todos ya la tenían)'}`);
  const tienen = await knex.raw(
    `SELECT string_agg(role_name, ', ' ORDER BY role_name) AS roles FROM identity.role_permissions
      WHERE tenant_id = ? AND deleted_at IS NULL AND (permissions -> ?)::text = 'true'`,
    [tenant, CLAVE],
  );
  console.log(`  [CAU.8.3] la tienen: ${tienen.rows[0]?.roles ?? '(nadie)'}`);
  const personas = await knex.raw(
    `SELECT count(*)::int AS personas
       FROM identity.users u
      WHERE u.tenant_id = ? AND u.deleted_at IS NULL AND COALESCE(
        (SELECT up.allow FROM identity.user_permissions up
          WHERE up.tenant_id = u.tenant_id AND up.user_id = u.id AND up.permission_key = ?),
        EXISTS (
          SELECT 1 FROM (
            SELECT ur.role_name FROM identity.user_roles ur WHERE ur.tenant_id = u.tenant_id AND ur.user_id = u.id
            UNION SELECT u.role_name) roles
          JOIN identity.role_permissions rp ON rp.tenant_id = u.tenant_id AND lower(rp.role_name) = lower(roles.role_name)
          WHERE rp.permissions ->> ? = 'true' AND rp.deleted_at IS NULL))`,
    [tenant, CLAVE, CLAVE],
  );
  const n = personas.rows[0]?.personas ?? 0;
  console.log(`  [CAU.8.3] la alcanzan ${n} persona(s) sin borrar, por las tres vías (excepción personal, complemento y perfil base).`);
  if (n < 10) throw new Error(`[CAU.8.3] Sólo ${n} persona(s) alcanzan ${CLAVE}: revisa el reparto antes de seguir.`);
};

/** Vuelve a retirarla a los mismos cuatro roles; superadmin la conserva. */
exports.down = async function down(knex) {
  const tenant = await tenantMega(knex);
  if (!tenant) return;
  await knex.raw(
    `UPDATE identity.role_permissions SET permissions = permissions - ?::text, updated_at = now()
      WHERE tenant_id = ? AND role_name = ANY(?::text[]) AND deleted_at IS NULL AND (permissions -> ?)::text = 'true'`,
    [CLAVE, tenant, ROLES, CLAVE],
  );
};
