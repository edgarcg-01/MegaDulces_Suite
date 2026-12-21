'use strict';
/**
 * `[RD.C2.5]` — El rol **prevencion** recibe `COMMERCIAL_COMMISSIONS_VER`, aunque lo tenía en `false`
 * explícito. Lo autorizó Edgar el 2026-12-20 («sí, dale ver comisiones al rol prevencion»).
 *
 * ── Por qué ──────────────────────────────────────────────────────────────────────────────────
 * Prevención es quien teclea cada catorcena las solicitudes de gasto de comisiones (GC002) y quien
 * explica en «Solicitudes» por qué difieren de lo que calcula la Suite. La migración del cotejo
 * (20261220185908) le dio la llave de explicar, pero respetó el `false` explícito de ver, así que la
 * persona no podía abrir la pantalla: la ruta y los endpoints de lectura piden VER.
 *
 * ── Lo medido antes (sólo lectura, 2026-12-20) ───────────────────────────────────────────────
 *  · `prevencion`: VER = false explícito, CONCILIAR = true.
 *  · Una persona tiene `prevencion` como rol principal, sin excepción personal sobre VER; otra lo
 *    tiene entre varios roles adicionales y ya ve comisiones por otro rol.
 *  · `prevencion_auxiliar` también está en false, pero NO se toca: no se pidió, y sus dos personas
 *    ven comisiones por excepción personal.
 *
 * Sólo cambia una llave de un rol: la compuerta del despliegue la clasifica NO_MEDIDO, así que se
 * aplica a mano en cuanto se empuja. Las personas afectadas tienen que volver a entrar (el JWT trae
 * los permisos). Idempotente.
 *
 * @param { import("knex").Knex } knex
 */

const VER = 'COMMERCIAL_COMMISSIONS_VER';
const ROL = 'prevencion';

const tenantDe = async (knex) =>
  (await knex.raw(`SELECT id FROM identity.tenants WHERE slug = 'mega_dulces'`)).rows[0]?.id;

exports.up = async function up(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);
  const tenant = await tenantDe(knex);
  if (!tenant) { console.log('  [RD.C2.5] sin tenant mega_dulces en esta base: nada que hacer'); return; }

  const r = await knex.raw(
    `UPDATE identity.role_permissions
        SET permissions = permissions || jsonb_build_object(?::text, true), updated_at = now()
      WHERE tenant_id = ? AND role_name = ? AND deleted_at IS NULL
        AND (permissions -> ?) IS DISTINCT FROM 'true'::jsonb
      RETURNING role_name`,
    [VER, tenant, ROL, VER],
  );
  console.log(`  [RD.C2.5] ${ROL} → ${r.rows.length ? `${VER} = true` : `${VER} ya estaba en true, o el rol no existe`}`);

  const alcance = await knex.raw(
    `SELECT count(*)::int AS personas
       FROM identity.users u
      WHERE u.deleted_at IS NULL AND u.tenant_id = ?
        AND (lower(u.role_name) = ? OR EXISTS (SELECT 1 FROM identity.user_roles ur
              WHERE ur.tenant_id = u.tenant_id AND ur.user_id = u.id AND lower(ur.role_name) = ?))
        AND COALESCE(
          (SELECT up.allow FROM identity.user_permissions up
            WHERE up.tenant_id = u.tenant_id AND up.user_id = u.id AND up.permission_key = ?),
          EXISTS (
            SELECT 1 FROM (
              SELECT ur.role_name FROM identity.user_roles ur WHERE ur.tenant_id = u.tenant_id AND ur.user_id = u.id
              UNION SELECT u.role_name) roles
            JOIN identity.role_permissions rp ON rp.tenant_id = u.tenant_id AND lower(rp.role_name) = lower(roles.role_name)
            WHERE rp.permissions ->> ? = 'true' AND rp.deleted_at IS NULL))`,
    [tenant, ROL, ROL, VER, VER],
  );
  console.log(`  [RD.C2.5] personas con ${ROL} que alcanzan ${VER} por las tres vías: ${alcance.rows[0]?.personas ?? 0}`);
};

/** Deshace exactamente lo que hizo el `up`: devuelve el `false` explícito que tenía el rol. */
exports.down = async function down(knex) {
  const tenant = await tenantDe(knex);
  if (!tenant) return;
  await knex.raw(
    `UPDATE identity.role_permissions
        SET permissions = permissions || jsonb_build_object(?::text, false), updated_at = now()
      WHERE tenant_id = ? AND role_name = ? AND (permissions -> ?) = 'true'::jsonb`,
    [VER, tenant, ROL, VER],
  );
};
