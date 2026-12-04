'use strict';
/**
 * `[AU.47]` — El rol `encargado_tienda` deja de ver «Perfiles y permisos» (`ROLES_VER`, `/admin/roles`). Pedido de
 * David (2026-12-04): a las encargadas, bloquear la parte de accesos de Administración. Siguen viendo a SU personal en
 * Personas (`USUARIOS_VER`, abierta a propósito en `[AU.1]`) y Control de ruta (`ROUTE_CONTROL_VER`, Comercial).
 *
 * ── Lo medido antes (prod, sólo lectura, sysid 7688376744939610156, 2026-12-04) ─────────────────────────────────
 *  · `encargado_tienda` tiene ROLES_VER, ROUTE_CONTROL_VER y USUARIOS_VER; `auxiliar_tienda`, ninguna de las tres.
 *  · `analytics.ui_usage`, 60 días (30-sep a 04-dic): encargadas y auxiliares hicieron 0 llamadas a `/roles`;
 *    `GET /api/users` (Personas) 15 de 60 días; route-tickets 5 de 60 días.
 *
 * No crea objetos de esquema (sólo UPDATE a role_permissions): la compuerta del despliegue la clasifica NO_MEDIDO.
 * En prod la autoriza y aplica Edgar, ANTES de mergear. Las encargadas deben volver a entrar para que su sesión
 * deje de traer la llave.
 *
 * Idempotente: el `up` sólo toca filas que todavía la tienen; el `down` se la devuelve sólo a las que no la tienen.
 *
 * @param { import("knex").Knex } knex
 */

const ROL = 'encargado_tienda';
const CLAVE = 'ROLES_VER';

exports.up = async function up(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);
  const res = await knex.raw(
    `UPDATE identity.role_permissions
        SET permissions = permissions - ?::text,
            updated_at  = now()
      WHERE role_name = ?
        AND (permissions -> ?::text) IS NOT NULL`,
    [CLAVE, ROL, CLAVE]
  );
  console.log(`[AU.47] ${ROL}: ${res.rowCount} fila(s) sin ${CLAVE}`);

  // Gate: ninguna fila del rol puede quedar con la llave.
  const quedan = await knex.raw(
    `SELECT count(*)::int AS n FROM identity.role_permissions
      WHERE role_name = ? AND (permissions -> ?::text) IS NOT NULL`,
    [ROL, CLAVE]
  );
  if (quedan.rows[0].n > 0) throw new Error(`[AU.47] ${quedan.rows[0].n} fila(s) de ${ROL} siguen con ${CLAVE} — abortado`);
};

/** Devuelve la llave a las filas del rol que no la tienen (lo que el `up` quitó), nada más. */
exports.down = async function down(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);
  await knex.raw(
    `UPDATE identity.role_permissions
        SET permissions = permissions || jsonb_build_object(?::text, true),
            updated_at  = now()
      WHERE role_name = ?
        AND (permissions -> ?::text) IS NULL`,
    [CLAVE, ROL, CLAVE]
  );
};
