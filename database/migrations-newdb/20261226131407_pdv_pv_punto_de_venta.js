'use strict';
/**
 * `[PDV.PV]` DM — Quién ve «Punto de venta» (`STORE_POS_PANEL_VER`): vendido, tickets, turnos y efectivo de las cajas.
 *
 * Edgar, 2026-12-26: encargadas (sólo su sucursal, lo aplica el servidor), jefes de zona, Prevención y Dirección. Las
 * cajeras no: la pantalla dice cuánto debe haber en la gaveta y su corte es ciego.
 *
 *  · Se pone en los roles de abajo. Los jefes de zona la alcanzan como `supervisor` o `superadmin`.
 *  · ⛔ La base suma los permisos de TODOS los roles de una persona: a quien es cajera y además tiene uno de esos roles se le
 *    niega por persona, que es lo único que gana sobre la suma. Quien ya tenga una excepción escrita no se toca.
 *
 * Sólo pone la llave donde no está (un `false` explícito no se pisa: se avisa). Las personas tienen que volver a entrar.
 * Idempotente. No crea ningún objeto de esquema: el despliegue frena hasta que se aplique.
 *
 * @param { import("knex").Knex } knex
 */
const TAG = '[pdv_pv_punto_de_venta]';
const LLAVE = 'STORE_POS_PANEL_VER';
const ROLES = ['encargado_tienda', 'supervisor', 'prevencion', 'prevencion_auxiliar', 'direccion', 'superadmin'];
const NOTA = '[PDV.PV] DM: cajera con otro rol; su corte es ciego y esta pantalla dice cuanto debe haber';

/** Las PERSONAS vivas que alcanzan la llave por las TRES vías: rol de la ficha, roles complementarios y override. */
async function alcanzan(knex, tenant) {
  const r = await knex.raw(
    `SELECT u.id, u.username, lower(u.role_name) AS rol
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
  return r.rows;
}

exports.up = async function up(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);
  const tenant = (await knex.raw(`SELECT id FROM identity.tenants WHERE slug = 'mega_dulces'`)).rows[0]?.id;
  if (!tenant) { console.log(`${TAG} sin el tenant mega_dulces: nada que repartir.`); return; }
  await knex.raw(`SELECT set_config('app.tenant_id', ?, true)`, [tenant]);
  const antes = (await alcanzan(knex, tenant)).length;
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

  // Las cajeras que la alcanzarían por un segundo rol. Un `true` escrito para una persona es una decisión: se respeta.
  const negadas = [];
  for (const u of (await alcanzan(knex, tenant)).filter((x) => x.rol === 'cajero')) {
    const r = await knex.raw(
      `INSERT INTO identity.user_permissions (tenant_id, user_id, permission_key, allow, nota, granted_by_username, created_at, updated_at)
       VALUES (?, ?, ?, false, ?, 'migracion', now(), now()) ON CONFLICT (tenant_id, user_id, permission_key) DO NOTHING RETURNING user_id`,
      [tenant, u.id, LLAVE, NOTA],
    );
    if (r.rows.length) negadas.push(u.username);
  }

  const quedan = await alcanzan(knex, tenant), n = quedan.length;
  const cajeras = quedan.filter((x) => x.rol === 'cajero').map((x) => x.username);
  if (cajeras.length) console.log(`  ⚠️ ${TAG} cajeras con la llave dada a mano, no se tocan: ${cajeras.join(', ')}`);
  const enRoles = (await knex.raw(
    `SELECT count(*)::int AS n FROM identity.users WHERE tenant_id = ? AND activo AND deleted_at IS NULL AND lower(role_name) = ANY(?::text[])`,
    [tenant, ROLES],
  )).rows[0].n;
  // Ley 8: con gente viva en esos roles y nadie alcanzando la llave, la pantalla nacería sin quién la vea.
  if (enRoles > 0 && n === 0) throw new Error(`${TAG} hay ${enRoles} persona(s) en esos roles y NADIE alcanza ${LLAVE}. Revisa el reparto.`);
  // Control: el reparto tiene que haber SUBIDO el conteo (o ya estaba puesto): si no, el instrumento no midió nada.
  if (enRoles > 0 && puestas.length && n <= antes) throw new Error(`${TAG} se puso la llave en ${puestas.join(', ')} y el conteo no subió (${antes} → ${n}).`);
  console.log(`${TAG} ${LLAVE} puesta en ${puestas.length ? puestas.join(', ') : '(ninguno: ya la tenían)'} · la alcanzan ${antes} → ${n} persona(s) viva(s) · negada a ${negadas.length} cajera(s) con otro rol. Tienen que volver a entrar.`);
};

/** Quita la llave de los roles (sólo donde vale true) y las negativas que puso esta migración. */
exports.down = async function down(knex) {
  const tenant = (await knex.raw(`SELECT id FROM identity.tenants WHERE slug = 'mega_dulces'`)).rows[0]?.id;
  if (!tenant) return;
  await knex.raw(`SELECT set_config('app.tenant_id', ?, true)`, [tenant]);
  await knex.raw(`DELETE FROM identity.user_permissions WHERE tenant_id = ? AND permission_key = ? AND nota = ?`, [tenant, LLAVE, NOTA]);
  await knex.raw(
    `UPDATE identity.role_permissions SET permissions = permissions - ?::text, updated_at = now()
      WHERE tenant_id = ? AND role_name = ANY(?::text[]) AND (permissions -> ?)::text = 'true'`,
    [LLAVE, tenant, ROLES, LLAVE],
  );
};
