'use strict';
/**
 * `[ICR.Z.PERMISOS]` — El equipo del inventario total de Yurécuaro del 2-dic: contadores y el 4.º supervisor.
 * Permiso por PERSONA (`identity.user_permissions`), no por rol: darlo a cajero, administrativo o
 * encargado_tienda abriría el módulo a todos los de ese puesto en las 9 sucursales.
 *
 * Edgar, 2-dic: «los supervisores serán Juan Jesús, Claudia Mata, Ale Oblea y María Alatorre; los demás
 * son contadores, de la lista del PDF» (INVENTARIO YURE.pdf, 6 equipos, 30 personas).
 *
 * ── Lo medido antes (prod, sólo lectura, 2-dic) ─────────────────────────────────────────────
 *  · De los 29 contadores, 18 tienen cuenta ACTIVA con contraseña; 4 ya podían contar (ivette_cruz,
 *    luis_callejas, luis_navarro; claudia_mata supervisa). Aquí van los 14 restantes, por username,
 *    elegidos por nombre completo contra `identity.users.nombre`.
 *  · 11 sólo tienen una cuenta de RH (`mt.*`/`rh.*`) INACTIVA y sin contraseña: no se tocan (activarlas es
 *    dar credenciales, no permisos). Cuentan en pareja con quien sí tiene cuenta.
 *  · `jesus_carrillo` (Juan Jesús Carrillo Contreras, finanzas_operativo) no tenía VER ni SUPERVISAR.
 *
 * ⚠️ Sólo datos: se aplica con `aplicar-migracion.sh` en cuanto esté en `origin/main`. Las personas tienen
 *    que volver a entrar (el permiso viaja en el JWT). Idempotente (upsert). El `down` borra sólo lo suyo.
 *
 * @param { import("knex").Knex } knex
 */
const TAG = '[icr_equipo_yurecuaro_2_dic]';
const TENANT = '00000000-0000-0000-0000-00000000d01c';
const OTORGADO_POR = 'migracion_20261202140935';
const NOTA = 'Inventario total de Yurécuaro (2-dic-2026), lista del día de Edgar. Temporal: retirar al cerrar el folio.';
const CONTAR = ['COMMERCIAL_INVENTORY_VER', 'COMMERCIAL_INVENTORY_CONTAR'];
const SUPERVISAR = ['COMMERCIAL_INVENTORY_VER', 'COMMERCIAL_INVENTORY_SUPERVISAR'];
const PERSONAS = [
  ['jesus_carrillo', SUPERVISAR],
  ...[
    'paula_alanis', 'monse_frausto', '01_deliciate', 'ivonne_cruz', 'camila_verdines', 'cinthia_valle',
    'veronica_magana', '42midr', 'ernesto_zarate', 'juana_valadez', 'guadalupe_sanchez', 'gerardo_ramirez',
    'tania_solorio', 'cynthia_lopez', '10c04',
  ].map((u) => [u, CONTAR]),
];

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
