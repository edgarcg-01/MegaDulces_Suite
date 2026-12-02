'use strict';
/**
 * `[ICR.Z.PERMISOS]` — Inventario de Yurécuaro del 2-dic: las supervisoras que Edgar nombró pueden
 * SUPERVISAR el conteo. Se da a la PERSONA (`identity.user_permissions`, gana sobre el rol), no al rol:
 * darlo a `prevencion` o `auxiliar_tienda` abriría el módulo a todos los de ese puesto.
 *
 * Edgar, 2-dic: «adaptemos el sistema a los supervisores que son necesarios (4): pasillo A, B, C y uno
 * en bodega» · «Ale Oblea y Dulce María Alatorre también es supervisora».
 *
 * ── Lo medido antes (prod, sólo lectura, 2-dic) ─────────────────────────────────────────────
 *  · `alejandra_oblea` (rol prevencion) y `dulce_alatorre` (rol auxiliar_tienda): ninguno de sus roles
 *    trae COMMERCIAL_INVENTORY_SUPERVISAR ni _VER. De los 6 líderes de la lista del día, sólo
 *    `ivette_cruz` (superadmin) podía supervisar.
 *  · Las cuentas existen y son únicas por username (hay homónimas `mt.*` sin acceso que NO se tocan).
 *
 * ⚠️ Sólo datos: la compuerta del despliegue la clasifica NO_MEDIDO y FRENA hasta aplicarla. Se aplica
 *    con `aplicar-migracion.sh` en cuanto esté en `origin/main`. Las personas tienen que volver a entrar
 *    (el permiso viaja en el JWT).
 *
 * Idempotente (upsert). El `down` borra sólo las filas que escribió esta migración.
 *
 * @param { import("knex").Knex } knex
 */
const TAG = '[icr_supervisoras_yurecuaro_2_dic]';
const TENANT = '00000000-0000-0000-0000-00000000d01c';
const OTORGADO_POR = 'migracion_20261202140549';
const PERSONAS = ['alejandra_oblea', 'dulce_alatorre'];
const LLAVES = ['COMMERCIAL_INVENTORY_VER', 'COMMERCIAL_INVENTORY_SUPERVISAR'];
const NOTA = 'Supervisora del inventario total de Yurécuaro (2-dic-2026), pedido de Edgar. Temporal: retirar al cerrar el folio.';

exports.up = async function up(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);
  for (const username of PERSONAS) {
    const u = (await knex.raw(`SELECT id FROM identity.users WHERE tenant_id = ? AND username = ?`, [TENANT, username])).rows?.[0];
    if (!u) { console.log(`  ${TAG} ${username}: no existe, se omite.`); continue; }
    for (const llave of LLAVES) {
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
