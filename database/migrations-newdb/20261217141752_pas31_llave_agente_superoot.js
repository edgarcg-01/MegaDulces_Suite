'use strict';
/**
 * `[PAS.3.1]` — **la llave de «Pregúntale a la Suite» a la cuenta piloto** (ADR-137, D1: piloto sólo Edgar).
 *
 * `PLATFORM_AGENTE_PREGUNTAR` no se abre por rol de administrador (`@SinGodMode()` en el servidor,
 * `explicitPermissionGuard` y `explicit: true` en la pantalla y el menú): el agente lee nómina y banco. El
 * servidor ya deja pasar a `superoot` como llave maestra, pero la pantalla pide la clave EXPLÍCITA, así que
 * sin esta fila Edgar no vería la entrada.
 *
 * Por PERSONA (`identity.user_permissions`), no por rol: el rol `superadmin` lo tienen 7 personas.
 * Dirección (D5) entra por otra migración cuando Edgar diga quiénes.
 *
 * FRENA si al final la cuenta no alcanza la llave. Hay que volver a entrar: el JWT trae los permisos. Idempotente.
 *
 * @param { import("knex").Knex } knex
 */

const CLAVE = 'PLATFORM_AGENTE_PREGUNTAR';
const PERSONAS = ['superoot'];
const MARCA = 'migracion_20261217141752';
const NOTA = '[PAS.3.1] Piloto de Pregúntale a la Suite (ADR-137, D1).';

exports.up = async function up(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);
  const tenant = (await knex.raw(`SELECT id FROM identity.tenants WHERE slug = 'mega_dulces'`)).rows[0]?.id;
  if (!tenant) throw new Error('[PAS.3.1] No se encontró el tenant mega_dulces.');

  for (const username of PERSONAS) {
    const u = (await knex.raw(
      `SELECT id FROM identity.users WHERE tenant_id = ? AND username = ? AND activo AND deleted_at IS NULL`,
      [tenant, username],
    )).rows[0];
    if (!u) throw new Error(`[PAS.3.1] No existe o está inactiva la cuenta '${username}'.`);

    await knex.raw(
      `INSERT INTO identity.user_permissions (tenant_id, user_id, permission_key, allow, nota, granted_by_username, created_at, updated_at)
            VALUES (?, ?, ?, true, ?, ?, now(), now())
       ON CONFLICT (tenant_id, user_id, permission_key)
       DO UPDATE SET allow = true, nota = EXCLUDED.nota, granted_by_username = EXCLUDED.granted_by_username, updated_at = now()`,
      [tenant, u.id, CLAVE, NOTA, MARCA],
    );
  }

  const r = await knex.raw(
    `SELECT u.username,
            COALESCE((SELECT up.allow FROM identity.user_permissions up
                       WHERE up.tenant_id = u.tenant_id AND up.user_id = u.id AND up.permission_key = ?), false) AS llave
       FROM identity.users u
      WHERE u.tenant_id = ? AND u.username = ANY(?::text[])`,
    [CLAVE, tenant, PERSONAS],
  );
  for (const x of r.rows) console.log(`  [PAS.3.1] ${x.username}: ${CLAVE}=${x.llave}`);
  const mal = PERSONAS.filter((p) => !r.rows.find((x) => x.username === p && x.llave === true));
  if (mal.length) throw new Error(`[PAS.3.1] No quedó la llave: ${mal.join(', ')}`);
};

/** Deshace EXACTAMENTE lo que hizo el `up`: sólo las filas con su marca. */
exports.down = async function down(knex) {
  const tenant = (await knex.raw(`SELECT id FROM identity.tenants WHERE slug = 'mega_dulces'`)).rows[0]?.id;
  if (!tenant) return;
  await knex.raw(
    `DELETE FROM identity.user_permissions WHERE tenant_id = ? AND permission_key = ? AND granted_by_username = ?`,
    [tenant, CLAVE, MARCA],
  );
};
