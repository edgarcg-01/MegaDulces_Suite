'use strict';
/**
 * `[ICR.Z.PERMISOS]` — Los 11 contadores del inventario de Yurécuaro (2-dic) que sólo tenían cuenta de RH
 * (`mt.*`/`rh.*`, inactiva y sin contraseña): Edgar autorizó activarlas (se hizo en `md`, fuera del repo:
 * ninguna contraseña ni su hash vive aquí; las 11 quedaron con cambio obligatorio al entrar). Aquí sólo
 * el PERMISO de contar, por persona (no por rol: su rol es `sin_acceso`). Lista: INVENTARIO YURE.pdf.
 *
 * ⚠️ Sólo datos: se aplica con `aplicar-migracion.sh`. Idempotente. El `down` borra sólo lo suyo.
 *
 * @param { import("knex").Knex } knex
 */
const TAG = '[icr_contadores_yurecuaro_cuentas_rh]';
const TENANT = '00000000-0000-0000-0000-00000000d01c';
const OTORGADO_POR = 'migracion_20261202141416';
const NOTA = 'Inventario total de Yurécuaro (2-dic-2026), lista del día de Edgar. Temporal: retirar al cerrar el folio.';
const CONTAR = ['COMMERCIAL_INVENTORY_VER', 'COMMERCIAL_INVENTORY_CONTAR'];
const SUPERVISAR = ['COMMERCIAL_INVENTORY_VER', 'COMMERCIAL_INVENTORY_SUPERVISAR'];
const PERSONAS = [
  'mt.8-esquinas.105', 'rh.sucursal-ph.94', 'rh.yurecuaro-centro.19', 'mt.yurecuaro-centro.4', 'mt.sucursal-ph.81',
  'mt.8-esquinas.106', 'mt.sucursal-ph.13', 'mt.sucursal-ph.78', 'mt.yurecuaro-centro.14', 'mt.corporativo.140', 'mt.sucursal-ph.89',
].map((u) => [u, CONTAR]);

exports.up = async function up(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);
  for (const [username, llaves] of PERSONAS) {
    const u = (await knex.raw(`SELECT id FROM identity.users WHERE tenant_id = ? AND username = ? AND deleted_at IS NULL`, [TENANT, username])).rows?.[0];
    if (!u) { console.log(`  ${TAG} ${username}: no existe, se omite.`); continue; }
    for (const llave of llaves) {
      const r = await knex.raw(
        `INSERT INTO identity.user_permissions (tenant_id, user_id, permission_key, allow, nota, granted_by_username, created_at, updated_at)
              VALUES (?, ?, ?, true, ?, ?, now(), now())
         ON CONFLICT (tenant_id, user_id, permission_key)
         DO UPDATE SET allow = true, nota = EXCLUDED.nota, granted_by_username = EXCLUDED.granted_by_username, updated_at = now()
           RETURNING (xmax = 0) AS insertada`,
        [TENANT, u.id, llave, NOTA, OTORGADO_POR],
      );
      console.log(`  ${TAG} ${llave} a ${username}: ${r.rows?.[0]?.insertada ? 'nueva' : 'ya tenía fila (quedó en allow=true)'}.`);
    }
  }
};

/** Deshace EXACTAMENTE lo que hizo el `up`: las filas que escribió esta migración. */
exports.down = async function down(knex) {
  const r = await knex.raw(
    `DELETE FROM identity.user_permissions WHERE tenant_id = ? AND granted_by_username = ?`,
    [TENANT, OTORGADO_POR],
  );
  console.log(`  ${TAG} down: ${r.rowCount ?? 0} fila(s) borradas.`);
};
