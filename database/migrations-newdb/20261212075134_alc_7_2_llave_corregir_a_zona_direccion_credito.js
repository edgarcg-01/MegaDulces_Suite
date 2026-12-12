'use strict';
/**
 * `[ALC.7.2]` — **La llave de corregir una ficha, repartida.** Ley 8: un módulo no está entregado
 * hasta que su permiso está repartido en prod. Plan: §7.4 del anexo del concentrador y **D27**.
 *
 * ── Por qué una llave propia y no `COMMERCIAL_CUSTOMERS_GESTIONAR` ───────────────────────────
 * Medido el 2026-12-12: a `GESTIONAR` la alcanzan **10 puestos** —entre ellos `cajero`,
 * `marketing`, `vendedor_telemarketing` y `administrativo`—. Corregir una ficha **escribe en las
 * nueve bases de Kepler**: el alcance de la llave vieja es demasiado ancho para este acto. Por eso
 * una llave por acto, repartida a los mismos tres puestos que ya tienen la baja y la escritura a
 * Kepler: Dirección, Gerencia de Zona (`supervisor_ventas`) y Crédito y Cobranza.
 *
 * ── Qué se verifica antes de dar por buena la migración ──────────────────────────────────────
 * Las **tres** vías del permiso, no sólo el `role_name` de la ficha: la excepción por persona
 * (`identity.user_permissions.allow`), el puesto de la ficha y los puestos de `identity.user_roles`.
 * Y la prueba de la ley 8: la cuenta **sin contar `superadmin`**. Si alguna da cero, aborta.
 *
 * ⚠️ Los afectados tienen que **volver a entrar**: el JWT trae los permisos.
 */

const LLAVE = 'COMMERCIAL_CUSTOMERS_CORREGIR';
const PUESTOS = ['supervisor_ventas', 'direccion', 'credito_cobranza'];

async function alcanzan(knex, { soloRoles = false, sinSuperadmin = false } = {}) {
  const r = await knex.raw(
    `SELECT count(*)::int AS n
       FROM identity.users u
      WHERE u.activo AND u.deleted_at IS NULL
        ${sinSuperadmin ? `AND coalesce(u.role_name,'') <> 'superadmin'` : ''}
        AND ( ${soloRoles ? 'FALSE' : `EXISTS (SELECT 1 FROM identity.user_permissions up
                      WHERE up.user_id = u.id AND up.permission_key = ? AND up.allow)`}
           OR EXISTS (SELECT 1 FROM identity.role_permissions rp
                       WHERE rp.deleted_at IS NULL AND rp.role_name = u.role_name
                         AND rp.permissions->>? = 'true')
           OR EXISTS (SELECT 1 FROM identity.user_roles ur
                        JOIN identity.role_permissions rp2 ON rp2.role_name = ur.role_name
                                                          AND rp2.deleted_at IS NULL
                       WHERE ur.user_id = u.id AND rp2.permissions->>? = 'true') )`,
    soloRoles ? [LLAVE, LLAVE] : [LLAVE, LLAVE, LLAVE],
  );
  return r.rows[0].n;
}

exports.up = async function up(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);

  const antes = await alcanzan(knex);
  // Lo que cada puesto decía: no se pisa una decisión previa sin decirlo.
  const previo = await knex.raw(
    `SELECT role_name, permissions->>?::text AS valor FROM identity.role_permissions
      WHERE deleted_at IS NULL AND role_name = ANY(?) ORDER BY role_name`,
    [LLAVE, PUESTOS],
  );
  for (const f of previo.rows) {
    console.log(`[ALC.7.2] ${f.role_name}: ${f.valor === null ? 'la llave estaba AUSENTE' : `decia ${f.valor}`}`);
  }

  await knex.raw(
    `UPDATE identity.role_permissions
        SET permissions = permissions || jsonb_build_object(?::text, true),
            updated_at = now()
      WHERE deleted_at IS NULL AND role_name = ANY(?)`,
    [LLAVE, PUESTOS],
  );

  const despues = await alcanzan(knex);
  const soloRoles = await alcanzan(knex, { soloRoles: true });
  const sinSuper = await alcanzan(knex, { sinSuperadmin: true });
  console.log(`[ALC.7.2] alcanzan ${LLAVE}: ${antes} → ${despues} por las tres vias · ${soloRoles} solo por rol · ${sinSuper} sin contar superadmin`);

  // Ley 8: probar como superusuario no prueba nada. Si sólo superadmin la alcanza, no se repartió.
  if (sinSuper < 1) throw new Error(`[ALC.7.2] nadie fuera de superadmin alcanza ${LLAVE}: el acto no lo puede ejercer una persona`);
  if (despues <= antes) throw new Error(`[ALC.7.2] el reparto no cambio nada (${antes} → ${despues})`);
  console.log('[ALC.7.2] ⚠️ los afectados tienen que volver a entrar: el JWT trae los permisos');
};

exports.down = async function down(knex) {
  await knex.raw(
    `UPDATE identity.role_permissions
        SET permissions = permissions - ?::text, updated_at = now()
      WHERE deleted_at IS NULL AND role_name = ANY(?)`,
    [LLAVE, PUESTOS],
  );
};
