'use strict';
/**
 * `[PDV.R0b]` — Reparto de las dos llaves del libro de la caja (ley 8: un módulo no está entregado hasta que su
 * permiso está repartido en prod). ADR-135, plan PDV §0.
 *
 *  · `STORE_POS_LIBRO_SUBIR` — la caja sube su libro con la sesión de quien esté en ella. Va a los MISMOS papeles
 *    que hoy capturan el arqueo de la caja (`STORE_ARQUEO_CAPTURAR`), medido en prod el 2026-12-12 (clúster
 *    `7688376744939610156`): cajero, auxiliar_tienda, piso_tienda, encargado_tienda y superadmin. `direccion` tiene
 *    la tienda en vivo pero no el arqueo: no opera una caja, y no la recibe.
 *  · `STORE_POS_CAJA_REGISTRAR` — dar de alta y de baja una caja: encargado_tienda y superadmin. Ata un equipo a una
 *    sucursal y a una numeración, así que no lo hace la cajera.
 *
 * Hoy ninguna pantalla usa las llaves (la caja escribe en su base local en R1): repartirlas antes no abre nada que no
 * exista, y el endpoint ya las exige. Sólo hace UPDATE del JSON de permisos, sin objetos de esquema: la compuerta del
 * despliegue la clasifica NO_MEDIDO y frena hasta que se aplique. Quien la recibe tiene que volver a entrar: el JWT
 * trae los permisos.
 *
 * Idempotente: sólo pone la llave donde no existe (`-> ? IS NULL`), así que un `false` puesto a mano desde
 * /admin/roles se respeta y se reporta. El `down` la quita sólo donde está en `true`.
 *
 * @param { import("knex").Knex } knex
 */

const REPARTO = [
  { clave: 'STORE_POS_LIBRO_SUBIR', roles: ['cajero', 'auxiliar_tienda', 'piso_tienda', 'encargado_tienda', 'superadmin'] },
  { clave: 'STORE_POS_CAJA_REGISTRAR', roles: ['encargado_tienda', 'superadmin'] },
];

/** Las PERSONAS vivas que alcanzan una clave por las TRES vías: rol de la ficha, roles complementarios y override. */
async function cuantas(knex, tenant, clave) {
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
    [tenant, clave, clave],
  );
  return r.rows[0].n;
}

exports.up = async function up(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);
  const tenant = (await knex.raw(`SELECT id FROM identity.tenants WHERE slug = 'mega_dulces'`)).rows[0]?.id;
  if (!tenant) {
    // Una base sin el tenant (la del CI la siembra aparte): no hay a quién repartir, y no es un error.
    console.log('  [PDV.R0b] sin el tenant mega_dulces en esta base: nada que repartir.');
    return;
  }
  // Con FORCE RLS, sin el tenant en la sesión las cuentas de abajo verían cero filas y pasarían en falso.
  await knex.raw(`SELECT set_config('app.tenant_id', ?, true)`, [tenant]);

  for (const { clave, roles } of REPARTO) {
    const puestas = [];
    for (const rol of roles) {
      const r = await knex.raw(
        `UPDATE identity.role_permissions
            SET permissions = permissions || jsonb_build_object(?::text, true), updated_at = now()
          WHERE tenant_id = ? AND role_name = ? AND deleted_at IS NULL AND permissions -> ? IS NULL
          RETURNING role_name`,
        [clave, tenant, rol, clave],
      );
      if (r.rows.length) puestas.push(rol);
    }
    const existen = (await knex('identity.role_permissions').where({ tenant_id: tenant }).whereNull('deleted_at')
      .whereIn('role_name', roles).select('role_name')).map((x) => x.role_name);
    const faltan = roles.filter((r) => !existen.includes(r));
    if (faltan.length) console.log(`  ⚠️ [PDV.R0b] ${clave}: roles que no existen en esta base (se saltan): ${faltan.join(', ')}`);
    const conFalse = await knex.raw(
      `SELECT role_name FROM identity.role_permissions
        WHERE tenant_id = ? AND deleted_at IS NULL AND role_name = ANY(?::text[]) AND (permissions -> ?)::text = 'false'`,
      [tenant, roles, clave],
    );
    if (conFalse.rows.length) console.log(`  ⚠️ [PDV.R0b] ${clave}: siguen en false explícito: ${conFalse.rows.map((x) => x.role_name).join(', ')}`);
    const n = await cuantas(knex, tenant, clave);
    console.log(`  [PDV.R0b] ${clave}: puesta en ${puestas.length ? puestas.join(', ') : '(ninguno: ya la tenían)'} · la alcanzan ${n} persona(s) viva(s).`);
    // ⛔ Ley 8: si hay gente viva en esos roles y nadie alcanza la llave, el endpoint queda mudo. (En una base sin
    // personas, como la del CI, el cero no dice nada y no frena.)
    const enRoles = (await knex.raw(
      `SELECT count(*)::int AS n FROM identity.users WHERE tenant_id = ? AND activo AND deleted_at IS NULL AND lower(role_name) = ANY(?::text[])`,
      [tenant, roles],
    )).rows[0].n;
    if (enRoles > 0 && n === 0) throw new Error(`[PDV.R0b] hay ${enRoles} persona(s) en esos roles y NADIE alcanza ${clave}. Revisa el reparto.`);
  }
};

/** Quita las claves sólo donde están en `true`: un `false` puesto a mano se respeta igual que en el `up`. */
exports.down = async function down(knex) {
  const tenant = (await knex.raw(`SELECT id FROM identity.tenants WHERE slug = 'mega_dulces'`)).rows[0]?.id;
  if (!tenant) return;
  for (const { clave } of REPARTO) {
    await knex.raw(
      `UPDATE identity.role_permissions SET permissions = permissions - ?::text, updated_at = now()
        WHERE tenant_id = ? AND (permissions -> ?)::text = 'true'`,
      [clave, tenant, clave],
    );
  }
};
