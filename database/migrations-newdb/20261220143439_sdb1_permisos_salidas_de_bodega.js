'use strict';
/**
 * `[SDB.1]` — Reparto de las dos llaves de **Salidas de bodega** (ley 8: un módulo no está entregado hasta que su
 * permiso está repartido en prod). Decisión D3 de la ficha (fase SDB), con el «construyamos ya» de
 * Edgar del 2026-12-20.
 *
 *  · `ALMACEN_SALIDAS_BODEGA_REGISTRAR` — registra y cancela: `almacenista` y `encargado_bodega`, quienes sacan la
 *    mercancía de la bodega.
 *  · `ALMACEN_SALIDAS_BODEGA_VER` — consulta la lista: `encargado_tienda` (el gerente de la sucursal) y `supervisor`.
 *  · `superadmin` entra por el NOMBRE del rol en el guard (ADR-054), pero se le ponen las dos para que medir «quién
 *    puede» no mienta.
 *
 * Medido en prod el 2026-12-20 (sólo lectura): `almacenista` 10 personas, `encargado_bodega` 2, `encargado_tienda`
 * 10, `supervisor` 1. No existe un rol `gerente` de sucursal.
 *
 * ⚠️ Sólo hace UPDATE (no crea objetos de esquema): la compuerta del despliegue la clasifica NO_MEDIDO. Las personas
 *    afectadas tienen que **volver a entrar**: el JWT trae los permisos.
 *
 * Idempotente.
 *
 * @param { import("knex").Knex } knex
 */

const REPARTO = {
  ALMACEN_SALIDAS_BODEGA_REGISTRAR: ['almacenista', 'encargado_bodega', 'superadmin'],
  ALMACEN_SALIDAS_BODEGA_VER: ['encargado_tienda', 'supervisor', 'superadmin'],
};

exports.up = async function up(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);
  const tenant = (await knex.raw(`SELECT id FROM identity.tenants WHERE slug = 'mega_dulces'`)).rows[0]?.id;
  if (!tenant) throw new Error('No se encontró el tenant mega_dulces.');

  for (const [clave, roles] of Object.entries(REPARTO)) {
    const existentes = new Set(
      (
        await knex('identity.role_permissions')
          .where({ tenant_id: tenant })
          .whereNull('deleted_at')
          .whereIn('role_name', roles)
          .select('role_name')
      ).map((r) => r.role_name),
    );
    const faltan = roles.filter((r) => !existentes.has(r));
    if (faltan.length) console.log(`  ⚠️ [SDB.1] ${clave}: roles que no existen en esta base (se saltan): ${faltan.join(', ')}`);

    for (const rol of roles.filter((r) => existentes.has(r))) {
      const r = await knex.raw(
        `UPDATE identity.role_permissions
            SET permissions = permissions || jsonb_build_object(?::text, true), updated_at = now()
          WHERE tenant_id = ? AND role_name = ? AND deleted_at IS NULL AND permissions -> ? IS NULL
          RETURNING role_name`,
        [clave, tenant, rol, clave],
      );
      console.log(`  [SDB.1] ${rol} → ${r.rows.length ? clave : `(ya tenía ${clave} o está en false explícito)`}`);
    }

    // Un `false` puesto a mano desde /admin/roles se respeta, pero se REPORTA.
    const conFalse = await knex.raw(
      `SELECT role_name FROM identity.role_permissions
        WHERE tenant_id = ? AND deleted_at IS NULL AND role_name = ANY(?::text[]) AND (permissions -> ?)::text = 'false'`,
      [tenant, roles, clave],
    );
    if (conFalse.rows.length) {
      console.log(`  ⚠️ [SDB.1] ${clave} sigue en false explícito: ${conFalse.rows.map((r) => r.role_name).join(', ')}`);
    }

    // Quién la alcanza, por las TRES vías (permiso directo, rol del usuario, roles adicionales).
    const alcance = await knex.raw(
      `SELECT count(*)::int AS personas
         FROM identity.users u
        WHERE u.deleted_at IS NULL AND u.tenant_id = ? AND COALESCE(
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
    const personas = alcance.rows[0]?.personas ?? 0;
    console.log(`  [SDB.1] ${clave}: la alcanzan ${personas} persona(s) sin borrar por las tres vías.`);
    if (!personas) throw new Error(`[SDB.1] NADIE alcanza ${clave}. Revisá el reparto antes de seguir.`);
  }
};

/** Quita las claves sólo donde están en `true`: un `false` puesto a mano se respeta igual que en el `up`. */
exports.down = async function down(knex) {
  const tenant = (await knex.raw(`SELECT id FROM identity.tenants WHERE slug = 'mega_dulces'`)).rows[0]?.id;
  if (!tenant) return;
  for (const clave of Object.keys(REPARTO)) {
    await knex.raw(
      `UPDATE identity.role_permissions SET permissions = permissions - ?::text, updated_at = now()
        WHERE tenant_id = ? AND (permissions -> ?)::text = 'true'`,
      [clave, tenant, clave],
    );
  }
};
