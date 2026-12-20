'use strict';
/**
 * `[PDV.VAL]` R2 de la factura por QR — reparte la llave `STORE_POS_FACTURA_ATENDER` («Atender los pedidos de factura del
 * QR», pantalla /tienda/facturas-pedidas) a cajero y encargado de tienda. Decisión de Edgar, 2026-12-20: «sí, dale la llave
 * a cajero y encargado de tienda» (D2 a: la sucursal del ticket factura). Ley 8: un módulo no está entregado hasta que su
 * permiso está repartido.
 *
 * ── Lo medido antes (sólo lectura, prod, 2026-12-20) ─────────────────────────────────────────
 *  · `cajero`: 28 personas activas con ese rol en su ficha; `encargado_tienda`: 10. Ninguno de los dos roles tiene la llave.
 *  · Hay más personas que la alcanzan por roles complementarios (`identity.user_roles`): se cuentan por las TRES vías.
 *
 * Sólo pone la llave donde no está (un `false` explícito no se pisa: se avisa). Las personas tienen que volver a entrar: el
 * permiso viaja en la sesión. Idempotente.
 *
 * ⚠️ No crea ningún objeto de esquema: la compuerta del despliegue la clasifica NO_MEDIDO y frena hasta que se aplique.
 * Se aplica en cuanto se empuja.
 *
 * @param { import("knex").Knex } knex
 */
const TAG = '[pdv_val_r2_reparte_llave_facturas_pedidas]';
const LLAVE = 'STORE_POS_FACTURA_ATENDER';
const ROLES = ['cajero', 'encargado_tienda'];

/** Las PERSONAS vivas que alcanzan la llave por las TRES vías: rol de la ficha, roles complementarios y override. */
async function cuantas(knex, tenant) {
  const r = await knex.raw(
    `SELECT count(*)::int AS n
       FROM identity.users u
      WHERE u.tenant_id = ? AND u.activo AND u.deleted_at IS NULL AND COALESCE(
        (SELECT up.allow FROM identity.user_permissions up
          WHERE up.tenant_id = u.tenant_id AND up.user_id = u.id AND up.permission_key = ?),
        EXISTS (
          SELECT 1 FROM (
            SELECT ur.role_name FROM identity.user_roles ur WHERE ur.tenant_id = u.tenant_id AND ur.user_id = u.id
            UNION SELECT u.role_name) roles
          JOIN identity.role_permissions rp ON rp.tenant_id = u.tenant_id AND lower(rp.role_name) = lower(roles.role_name)
          WHERE rp.permissions ->> ? = 'true' AND rp.deleted_at IS NULL))`,
    [tenant, LLAVE, LLAVE],
  );
  return r.rows[0].n;
}

exports.up = async function up(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);
  const tenant = (await knex.raw(`SELECT id FROM identity.tenants WHERE slug = 'mega_dulces'`)).rows[0]?.id;
  if (!tenant) { console.log(`${TAG} sin el tenant mega_dulces: nada que repartir.`); return; }
  await knex.raw(`SELECT set_config('app.tenant_id', ?, true)`, [tenant]);
  const antes = await cuantas(knex, tenant);
  const puestas = [];
  for (const rol of ROLES) {
    const r = await knex.raw(
      `UPDATE identity.role_permissions
          SET permissions = permissions || jsonb_build_object(?::text, true), updated_at = now()
        WHERE tenant_id = ? AND role_name = ? AND deleted_at IS NULL AND permissions -> ? IS NULL
        RETURNING role_name`,
      [LLAVE, tenant, rol, LLAVE],
    );
    if (r.rows.length) puestas.push(rol);
  }
  const existen = (await knex('identity.role_permissions').where({ tenant_id: tenant }).whereNull('deleted_at')
    .whereIn('role_name', ROLES).select('role_name')).map((x) => x.role_name);
  const faltan = ROLES.filter((r) => !existen.includes(r));
  if (faltan.length) console.log(`  ⚠️ ${TAG} roles que no existen en esta base (se saltan): ${faltan.join(', ')}`);
  const conFalse = await knex.raw(
    `SELECT role_name FROM identity.role_permissions
      WHERE tenant_id = ? AND deleted_at IS NULL AND role_name = ANY(?::text[]) AND (permissions -> ?)::text = 'false'`,
    [tenant, ROLES, LLAVE],
  );
  if (conFalse.rows.length) console.log(`  ⚠️ ${TAG} siguen en false explícito: ${conFalse.rows.map((x) => x.role_name).join(', ')}`);
  const n = await cuantas(knex, tenant);
  const enRoles = (await knex.raw(
    `SELECT count(*)::int AS n FROM identity.users WHERE tenant_id = ? AND activo AND deleted_at IS NULL AND lower(role_name) = ANY(?::text[])`,
    [tenant, ROLES],
  )).rows[0].n;
  // Ley 8: con gente viva en esos roles y nadie alcanzando la llave, la pantalla nacería sin quién la use.
  if (enRoles > 0 && n === 0) throw new Error(`${TAG} hay ${enRoles} persona(s) en esos roles y NADIE alcanza ${LLAVE}. Revisa el reparto.`);
  // Control: el reparto tiene que haber SUBIDO el conteo (o ya estaba puesto): si no, el instrumento no midió nada.
  if (puestas.length && n <= antes) throw new Error(`${TAG} se puso la llave en ${puestas.join(', ')} y el conteo no subió (${antes} → ${n}).`);
  console.log(`${TAG} ${LLAVE} puesta en ${puestas.length ? puestas.join(', ') : '(ninguno: ya la tenían)'} · la alcanzan ${antes} → ${n} persona(s) viva(s). Tienen que volver a entrar.`);
};

/** Quita la llave de los dos roles (sólo donde vale true). */
exports.down = async function down(knex) {
  const tenant = (await knex.raw(`SELECT id FROM identity.tenants WHERE slug = 'mega_dulces'`)).rows[0]?.id;
  if (!tenant) return;
  await knex.raw(
    `UPDATE identity.role_permissions SET permissions = permissions - ?::text, updated_at = now()
      WHERE tenant_id = ? AND role_name = ANY(?::text[]) AND (permissions -> ?)::text = 'true'`,
    [LLAVE, tenant, ROLES, LLAVE],
  );
};
