'use strict';
/**
 * `[ICR.Z.PERMISOS]` — Diana Estefanía Venegas Estrada (`42deve`, cajera) se sumó al inventario total de
 * Yurécuaro del 2-dic (Edgar pidió su usuario a media cuenta). Medido en prod (sólo lectura): activa, con
 * contraseña, SIN la clave de contar y sin asignar al folio. Se le da CONTAR por persona y temporal.
 *
 * ⚠️ Sólo datos: se aplica con `aplicar-migracion.sh`. Idempotente. El `down` borra sólo lo suyo.
 *
 * @param { import("knex").Knex } knex
 */
const TAG = '[icr_contadora_diana_venegas]';
const TENANT = '00000000-0000-0000-0000-00000000d01c';
const OTORGADO_POR = 'migracion_20261202154500';
const NOTA = 'Inventario total de Yurécuaro (2-dic-2026), se sumó a media cuenta. Temporal: retirar al cerrar el folio.';
const LLAVES = ['COMMERCIAL_INVENTORY_VER', 'COMMERCIAL_INVENTORY_CONTAR'];

exports.up = async function up(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);
  const u = (await knex.raw(`SELECT id FROM identity.users WHERE tenant_id = ? AND username = '42deve' AND deleted_at IS NULL`, [TENANT])).rows?.[0];
  if (!u) { console.log(`  ${TAG} 42deve no existe, se omite.`); return; }
  for (const llave of LLAVES) {
    const r = await knex.raw(
      `INSERT INTO identity.user_permissions (tenant_id, user_id, permission_key, allow, nota, granted_by_username, created_at, updated_at)
            VALUES (?, ?, ?, true, ?, ?, now(), now())
       ON CONFLICT (tenant_id, user_id, permission_key)
       DO UPDATE SET allow = true, nota = EXCLUDED.nota, granted_by_username = EXCLUDED.granted_by_username, updated_at = now()
         RETURNING (xmax = 0) AS insertada`,
      [TENANT, u.id, llave, NOTA, OTORGADO_POR],
    );
    console.log(`  ${TAG} ${llave} a 42deve: ${r.rows?.[0]?.insertada ? 'nueva' : 'ya tenía fila (quedó en allow=true)'}.`);
  }
};

/** Deshace EXACTAMENTE lo que hizo el `up`. */
exports.down = async function down(knex) {
  const r = await knex.raw(`DELETE FROM identity.user_permissions WHERE tenant_id = ? AND granted_by_username = ?`, [TENANT, OTORGADO_POR]);
  console.log(`  ${TAG} down: ${r.rowCount ?? 0} fila(s) borradas.`);
};
