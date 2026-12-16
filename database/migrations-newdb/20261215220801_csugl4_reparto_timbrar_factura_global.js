'use strict';
/**
 * `[CSU.GL.4]` C4 — **se reparte `FINANCE_CORTES_TIMBRAR_GLOBAL` al rol `contabilidad`** (D4, Edgar, 2026-12-14: la pide
 * Contabilidad). Ley 8: un módulo no está entregado hasta que su permiso está repartido.
 *
 * Y a DOS CUENTAS por su nombre, `superoot` y `superuser` (Francisco, 2026-12-16), como permiso propio en `identity.user_permissions`:
 * la ruta exige la llave de la persona, así que el acceso total por sí solo no timbra y los demás que lo tienen se quedan fuera.
 *
 * La llave sola no timbra nada: cada sucursal sigue apagada en `commercial.kepler_push_switch` y el worker no tiene el usuario de
 * Kepler. El botón vive en Cortes, así que de nada sirve sin `FINANCE_CORTES_VER`: se cuenta quién alcanza las dos.
 *
 * Medido en prod el 2026-12-15: las 6 personas con el puesto ya tienen `FINANCE_CORTES_VER`. Lo vuelve a contar al aplicarse, y FRENA
 * si nadie alcanza las dos.
 * No pisa un `false` puesto a mano, ni en el puesto ni en la persona: lo reporta. Las personas tienen que volver a entrar (el permiso viaja en la sesión).
 *
 * El molde es `20261214154135_pgp259_reparto_reclamar_rep.js`. Idempotente.
 *
 * @param { import("knex").Knex } knex
 */

const CLAVE = 'FINANCE_CORTES_TIMBRAR_GLOBAL';
const PARA_VERLA = 'FINANCE_CORTES_VER';
const ROLES = ['contabilidad'];
const CUENTAS = ['superoot', 'superuser'];
const OTORGADO_POR = 'migración [CSU.GL.4]';

/** Las personas vivas, sin contar las dos CUENTAS, que alcanzan TODAS esas llaves, cada una por su excepción personal o por cualquiera de sus roles. */
async function alcanzan(knex, claves) {
  const una = `COALESCE(
        (SELECT up.allow FROM identity.user_permissions up
          WHERE up.tenant_id = u.tenant_id AND up.user_id = u.id AND up.permission_key = ?),
        EXISTS (
          SELECT 1 FROM (
            SELECT ur.role_name FROM identity.user_roles ur WHERE ur.tenant_id = u.tenant_id AND ur.user_id = u.id
            UNION SELECT u.role_name) roles
          JOIN identity.role_permissions rp ON rp.tenant_id = u.tenant_id AND lower(rp.role_name) = lower(roles.role_name)
          WHERE rp.permissions ->> ? = 'true' AND rp.deleted_at IS NULL))`;
  const r = await knex.raw(
    `SELECT count(*)::int AS personas FROM identity.users u WHERE u.activo AND u.deleted_at IS NULL AND NOT lower(u.username) = ANY(?::text[]) AND ${claves.map(() => una).join(' AND ')}`,
    [CUENTAS, ...claves.flatMap((c) => [c, c])],
  );
  return r.rows[0]?.personas ?? 0;
}

const tenantDe = async (knex) => (await knex.raw(`SELECT id FROM identity.tenants WHERE slug = 'mega_dulces'`)).rows[0]?.id;

exports.up = async function up(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);
  const tenant = await tenantDe(knex);
  if (!tenant) throw new Error('[CSU.GL.4] No se encontró el tenant mega_dulces.');

  const puestas = await knex.raw(
    `UPDATE identity.role_permissions
        SET permissions = permissions || jsonb_build_object(?::text, true), updated_at = now()
      WHERE tenant_id = ? AND role_name = ANY(?::text[]) AND deleted_at IS NULL AND permissions -> ? IS NULL
      RETURNING role_name`,
    [CLAVE, tenant, ROLES, CLAVE],
  );
  console.log(`  [CSU.GL.4] ${CLAVE}: puesta en ${puestas.rows.map((r) => r.role_name).join(', ') || '(ninguno: ya la tenían, no existen o están en false explícito)'}`);

  const conFalse = await knex.raw(
    `SELECT role_name FROM identity.role_permissions
      WHERE tenant_id = ? AND deleted_at IS NULL AND role_name = ANY(?::text[]) AND (permissions -> ?)::text = 'false'`,
    [tenant, ROLES, CLAVE],
  );
  if (conFalse.rows.length) console.log(`  ⚠️ [CSU.GL.4] ${CLAVE}: siguen en false explícito: ${conFalse.rows.map((r) => r.role_name).join(', ')}`);

  for (const cuenta of CUENTAS) {
    const u = (await knex.raw(`SELECT id FROM identity.users WHERE tenant_id = ? AND lower(username) = ? AND deleted_at IS NULL`, [tenant, cuenta])).rows[0];
    if (!u) { console.log(`  ⚠️ [CSU.GL.4] ${cuenta}: no existe en esta base, se omite.`); continue; }
    const r = await knex.raw(
      `INSERT INTO identity.user_permissions (tenant_id, user_id, permission_key, allow, nota, granted_by_username)
            VALUES (?, ?, ?, true, ?, ?) ON CONFLICT (tenant_id, user_id, permission_key) DO NOTHING`,
      [tenant, u.id, CLAVE, 'Timbrar la factura global además de Contabilidad (Francisco, 2026-12-16)', OTORGADO_POR],
    );
    const { allow } = (await knex.raw(`SELECT allow FROM identity.user_permissions WHERE tenant_id = ? AND user_id = ? AND permission_key = ?`, [tenant, u.id, CLAVE])).rows[0];
    console.log(`  ${allow ? '' : '⚠️ '}[CSU.GL.4] ${cuenta}: ${r.rowCount ? 'permiso propio puesto' : allow ? 'ya lo tenía' : 'sigue en false explícito'}.`);
  }

  const conLlave = await alcanzan(knex, [CLAVE]);
  const conLasDos = await alcanzan(knex, [CLAVE, PARA_VERLA]);
  console.log(`  [CSU.GL.4] ${CLAVE}: sin contar esas cuentas, la alcanzan ${conLlave} persona(s) viva(s); con ${PARA_VERLA}, que abre la pantalla, ${conLasDos}.`);
  if (!conLasDos) throw new Error(`[CSU.GL.4] NADIE de Contabilidad alcanza ${CLAVE} y ${PARA_VERLA}: el botón quedaría desplegado y sin que lo vea quien timbra.`);
};

/** Quita la llave sólo donde quedó en `true`, y de las cuentas sólo lo que puso esta migración; un `false` puesto a mano no se toca. */
exports.down = async function down(knex) {
  const tenant = await tenantDe(knex);
  if (!tenant) return;
  await knex.raw(
    `UPDATE identity.role_permissions SET permissions = permissions - ?::text, updated_at = now()
      WHERE tenant_id = ? AND role_name = ANY(?::text[]) AND (permissions -> ?)::text = 'true'`,
    [CLAVE, tenant, ROLES, CLAVE],
  );
  await knex.raw(`DELETE FROM identity.user_permissions WHERE tenant_id = ? AND permission_key = ? AND granted_by_username = ?`, [tenant, CLAVE, OTORGADO_POR]);
};
