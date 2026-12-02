'use strict';
/**
 * `[ICR.Z.PERMISOS]` — Edgar, 2-dic: «recuerda que todos deben tener acceso al módulo de conteo». Medido en prod
 * (sólo lectura): de las 35 personas del inventario de Yurécuaro, 3 supervisores sólo podían supervisar
 * (jesus_carrillo, alejandra_oblea, dulce_alatorre): se les da CONTAR, por persona y temporal.
 *
 * ⚠️ Sólo datos: se aplica con `aplicar-migracion.sh`. Idempotente. El `down` borra sólo lo suyo.
 *
 * @param { import("knex").Knex } knex
 */
const TAG = '[icr_supervisores_tambien_cuentan]';
const TENANT = '00000000-0000-0000-0000-00000000d01c';
const OTORGADO_POR = 'migracion_20261202144128';
const NOTA = 'Inventario total de Yurécuaro (2-dic-2026): todos pueden contar (Edgar). Temporal: retirar al cerrar el folio.';
const PERSONAS = ['jesus_carrillo', 'alejandra_oblea', 'dulce_alatorre'];
const LLAVE = 'COMMERCIAL_INVENTORY_CONTAR';

exports.up = async function up(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);
  for (const username of PERSONAS) {
    const u = (await knex.raw(`SELECT id FROM identity.users WHERE tenant_id = ? AND username = ? AND deleted_at IS NULL`, [TENANT, username])).rows?.[0];
    if (!u) { console.log(`  ${TAG} ${username}: no existe, se omite.`); continue; }
    const r = await knex.raw(
      `INSERT INTO identity.user_permissions (tenant_id, user_id, permission_key, allow, nota, granted_by_username, created_at, updated_at)
            VALUES (?, ?, ?, true, ?, ?, now(), now())
       ON CONFLICT (tenant_id, user_id, permission_key)
       DO UPDATE SET allow = true, nota = EXCLUDED.nota, granted_by_username = EXCLUDED.granted_by_username, updated_at = now()
         RETURNING (xmax = 0) AS insertada`,
      [TENANT, u.id, LLAVE, NOTA, OTORGADO_POR],
    );
    console.log(`  ${TAG} ${LLAVE} a ${username}: ${r.rows?.[0]?.insertada ? 'nueva' : 'ya tenía fila (quedó en allow=true)'}.`);
  }
};

/** Deshace EXACTAMENTE lo que hizo el `up`: las filas que escribió esta migración. */
exports.down = async function down(knex) {
  const r = await knex.raw(`DELETE FROM identity.user_permissions WHERE tenant_id = ? AND granted_by_username = ?`, [TENANT, OTORGADO_POR]);
  console.log(`  ${TAG} down: ${r.rowCount ?? 0} fila(s) borradas.`);
};
