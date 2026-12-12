'use strict';
/**
 * `[ALC.7.13]` — **La llave de dar de baja un cliente se reparte.** Decisión de Edgar, 2026-12-11:
 * Gerencia de Zona, Dirección y Credito y Cobranza.
 *
 * Por que existe esta migracion (ley 8): un modulo no esta entregado hasta que su permiso esta
 * repartido en prod. Medido el 2026-12-11, antes de aplicarla: `COMMERCIAL_CUSTOMERS_BAJA` la
 * alcanzaban **CERO personas** por las tres vias (excepcion por persona, el puesto de la ficha,
 * los puestos de `user_roles`) -- ni siquiera `superadmin`. O sea: el acto que `[ALC.7.13]`
 * construyo no lo podia ejercer nadie.
 *
 * Alcance exacto: los dos endpoints que ESCRIBEN (`POST .../deactivate` y `.../reactivate`) piden
 * SOLO esta llave, no `COMMERCIAL_CUSTOMERS_GESTIONAR`. Por eso con repartir esta alcanza, y por
 * eso no toco ninguna otra.
 *
 * ⚠️ «Jefes de zona» es el `role_name` **`supervisor_ventas`**, que en la matriz cubre tambien a
 * «Supervisor de Ventas Ruta Directa»: el modelo no los separa, asi que la llave alcanza a los dos.
 *
 * ⛔ Los afectados tienen que volver a entrar: el JWT trae los permisos.
 */

const LLAVE = 'COMMERCIAL_CUSTOMERS_BAJA';
const PUESTOS = ['supervisor_ventas', 'direccion', 'credito_cobranza'];

/** Cuantas personas ACTIVAS alcanzan la llave, por las tres vias. El `soloRoles` prueba la ley 8. */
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
  const antes = await alcanzan(knex);
  console.log(`[ALC.7.13c] antes: ${antes} persona(s) activa(s) alcanzan ${LLAVE}.`);

  for (const puesto of PUESTOS) {
    const prev = await knex.raw(
      `SELECT role_name, permissions->>? AS valor
         FROM identity.role_permissions
        WHERE role_name = ? AND deleted_at IS NULL`,
      [LLAVE, puesto],
    );
    if (prev.rows.length === 0) {
      console.log(`[ALC.7.13c] ⚠️ el puesto '${puesto}' no tiene ficha de permisos: NO se toca.`);
      continue;
    }
    const valor = prev.rows[0].valor;
    // Se dice QUE se pisa, no sólo que se escribió: un `false` explícito fue decisión de alguien.
    console.log(`[ALC.7.13c] ${puesto}: ${valor === null ? '(ausente)' : valor} → true`);
    await knex.raw(
      `UPDATE identity.role_permissions
          SET permissions = permissions || jsonb_build_object(?::text, true),
              updated_at = now()
        WHERE role_name = ? AND deleted_at IS NULL`,
      [LLAVE, puesto],
    );
  }

  const despues = await alcanzan(knex);
  const porRoles = await alcanzan(knex, { soloRoles: true });
  const sinSuper = await alcanzan(knex, { soloRoles: true, sinSuperadmin: true });
  console.log(`[ALC.7.13c] despues: ${despues} por las tres vias · ${porRoles} solo por rol · ${sinSuper} sin contar superadmin.`);

  // La prueba de la ley 8: el permiso no está repartido si sólo lo alcanza un superusuario.
  if (sinSuper < 1) {
    throw new Error(
      `[ALC.7.13c] ABORTA: sin contar superadmin, ${sinSuper} persona(s) alcanzan ${LLAVE}. ` +
      `Repartir un permiso que sólo alcanza un superusuario es no repartirlo (ley 8).`,
    );
  }
  if (despues <= antes) {
    throw new Error(`[ALC.7.13c] ABORTA: el alcance no creció (${antes} → ${despues}).`);
  }

  console.log('[ALC.7.13c] ⛔ los afectados tienen que volver a entrar: el JWT trae los permisos.');
  console.log('[ALC.7.13c] ⚠️ esto NO apaga nada en Kepler: la R2 sigue esperando el GRANT de UPDATE sobre md.kdud.');
};

exports.down = async function down(knex) {
  for (const puesto of PUESTOS) {
    await knex.raw(
      `UPDATE identity.role_permissions
          SET permissions = permissions - ?::text, updated_at = now()
        WHERE role_name = ? AND deleted_at IS NULL`,
      [LLAVE, puesto],
    );
  }
  console.log('[ALC.7.13c] revertido: la llave vuelve a quedar ausente en los tres puestos.');
};
