'use strict';
/**
 * `[CAU.8.3]` — Retira la llave de «Crédito › Depósitos» a los cuatro puestos de negocio hasta que la pantalla esté cerrada
 * entera. Orden de Edgar, 2026-12-21: *«necesitamos tener todo listo antes de seguir sacando interfaces a producción»*.
 *
 * La pantalla llega a prod sola al sellar (ADR-133); sin la llave nadie de Crédito, Finanzas operativo, Tesorería ni Dirección
 * la ve en el menú ni la abre. `superadmin` la conserva para revisarla en prod antes de abrirla. Cuando esté cerrada
 * (prueba contra base real, pareo de grupo, tiempo, ayuda, auditoría y pantalla mirada), una migración nueva la vuelve a
 * repartir; esta no se deshace a mano.
 *
 * ── Lo medido antes (sólo lectura) ──────────────────────────────────────────────────────────
 *  · `20261221100316` la dio a 5 roles: 22 personas sin borrar la alcanzan; 7 de ellas son superadmin.
 *
 * ⚠️ Sólo hace UPDATE: la compuerta del despliegue la clasifica NO_MEDIDO. Se aplica a mano en cuanto se empuja.
 *
 * Idempotente.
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
    `UPDATE identity.role_permissions SET permissions = permissions - ?::text, updated_at = now()
      WHERE tenant_id = ? AND role_name = ANY(?::text[]) AND deleted_at IS NULL AND (permissions -> ?)::text = 'true'
      RETURNING role_name`,
    [CLAVE, tenant, ROLES, CLAVE],
  );
  console.log(`  [CAU.8.3] ${CLAVE} retirada a: ${r.rows.map((x) => x.role_name).join(', ') || '(nadie la tenía)'}`);
  const quedan = await knex.raw(
    `SELECT string_agg(role_name, ', ' ORDER BY role_name) AS roles FROM identity.role_permissions
      WHERE tenant_id = ? AND deleted_at IS NULL AND (permissions -> ?)::text = 'true'`,
    [tenant, CLAVE],
  );
  console.log(`  [CAU.8.3] la conservan: ${quedan.rows[0]?.roles ?? '(nadie)'}`);
};

/** Devuelve la llave a los mismos cuatro roles, sin pisar un `false` puesto a mano. */
exports.down = async function down(knex) {
  const tenant = await tenantMega(knex);
  if (!tenant) return;
  await knex.raw(
    `UPDATE identity.role_permissions SET permissions = permissions || jsonb_build_object(?::text, true), updated_at = now()
      WHERE tenant_id = ? AND role_name = ANY(?::text[]) AND deleted_at IS NULL AND permissions -> ? IS NULL`,
    [CLAVE, tenant, ROLES, CLAVE],
  );
};
