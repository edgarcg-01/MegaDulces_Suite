'use strict';
/**
 * `[PQ.112.13]` — **quienes reciben mercancía en Padre Hidalgo reciben sólo ahí.** Edgar, 2026-12-16: «rafael
 * quirino y juan elizarraras son los encargados de recepcionar mercancía en PH. Recuerda que sólo debe salir la
 * sucursal correspondiente según su usuario».
 *
 * A cada una de las dos cuentas:
 *  · la llave de «Entradas» (`COMMERCIAL_INVENTORY_RECIBIR`) por PERSONA (`identity.user_permissions`);
 *  · su alcance del área `almacen` (la que revisa «Recibir camión» desde este mismo cambio): sucursal `01`,
 *    para leer y para escribir (`identity.user_scopes`).
 * No se les pone `warehouse_code`: son de Compras y eso les cerraría las otras sucursales en ~41 módulos. Fuera
 * del área almacén su alcance sigue igual.
 *
 * ── Lo medido antes (prod, sólo lectura, 2026-12-16) ───────────────────────────────────────────────────────
 *  · las dos cuentas existen y están activas, sin sucursal asignada, sin regla propia de alcance y sin la llave
 *    (por rol: `compras` no la tiene; `auxiliar_compras` la tiene en `false`);
 *  · nadie ha recibido todavía por orden de compra (`commercial.receiving_scan_lines`: 0 renglones).
 *
 * FRENA si al final alguna de las dos no alcanza la llave o no queda con Padre Hidalgo en el área almacén.
 * Las personas tienen que volver a entrar: el JWT trae los permisos. Idempotente.
 *
 * @param { import("knex").Knex } knex
 */

const CLAVE = 'COMMERCIAL_INVENTORY_RECIBIR';
const PERSONAS = ['rafael_quirino', 'juan_elizarraras'];
const SUCURSALES = ['01'];
const MARCA = 'migracion_20261216163731';
const NOTA = '[PQ.112.13] Recibe mercancía sólo en Padre Hidalgo (Edgar, 2026-12-16).';

exports.up = async function up(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);
  const tenant = (await knex.raw(`SELECT id FROM identity.tenants WHERE slug = 'mega_dulces'`)).rows[0]?.id;
  if (!tenant) throw new Error('[PQ.112.13] No se encontró el tenant mega_dulces.');

  for (const username of PERSONAS) {
    const u = (await knex.raw(
      `SELECT id FROM identity.users WHERE tenant_id = ? AND username = ? AND activo AND deleted_at IS NULL`,
      [tenant, username],
    )).rows[0];
    if (!u) throw new Error(`[PQ.112.13] No existe o está inactiva la cuenta '${username}'.`);

    await knex.raw(
      `INSERT INTO identity.user_permissions (tenant_id, user_id, permission_key, allow, nota, granted_by_username, created_at, updated_at)
            VALUES (?, ?, ?, true, ?, ?, now(), now())
       ON CONFLICT (tenant_id, user_id, permission_key)
       DO UPDATE SET allow = true, nota = EXCLUDED.nota, granted_by_username = EXCLUDED.granted_by_username, updated_at = now()`,
      [tenant, u.id, CLAVE, NOTA, MARCA],
    );
    await knex.raw(
      `INSERT INTO identity.user_scopes (tenant_id, user_id, dimension, area, mode, values, mode_write, nota, created_at, updated_at)
            VALUES (?, ?, 'warehouse', 'almacen', 'listed', ?::varchar[], 'listed', ?, now(), now())
       ON CONFLICT (tenant_id, user_id, dimension, area)
       DO UPDATE SET mode = 'listed', values = EXCLUDED.values, mode_write = 'listed', nota = EXCLUDED.nota, updated_at = now()`,
      [tenant, u.id, SUCURSALES, NOTA],
    );
    console.log(`  [PQ.112.13] ${username}: ${CLAVE} por persona · área almacén = Padre Hidalgo.`);
  }

  // Lo que importa, medido DESPUÉS de escribir.
  const r = await knex.raw(
    `SELECT u.username,
            COALESCE((SELECT up.allow FROM identity.user_permissions up
                       WHERE up.tenant_id = u.tenant_id AND up.user_id = u.id AND up.permission_key = ?), false) AS llave,
            (SELECT array_to_string(us.values, ',') || ':' || us.mode || ':' || COALESCE(us.mode_write, '-')
               FROM identity.user_scopes us
              WHERE us.tenant_id = u.tenant_id AND us.user_id = u.id AND us.dimension = 'warehouse' AND us.area = 'almacen') AS alcance
       FROM identity.users u
      WHERE u.tenant_id = ? AND u.username = ANY(?::text[])`,
    [CLAVE, tenant, PERSONAS],
  );
  const mal = PERSONAS.filter((p) => {
    const x = r.rows.find((y) => y.username === p);
    return !x || !x.llave || x.alcance !== '01:listed:listed';
  });
  for (const x of r.rows) console.log(`  [PQ.112.13] ${x.username}: llave=${x.llave} · almacén=${x.alcance}`);
  if (mal.length) throw new Error(`[PQ.112.13] No quedó bien: ${mal.join(', ')}`);
};

/** Deshace EXACTAMENTE lo que hizo el `up`: sólo las filas con su marca o su nota. */
exports.down = async function down(knex) {
  const tenant = (await knex.raw(`SELECT id FROM identity.tenants WHERE slug = 'mega_dulces'`)).rows[0]?.id;
  if (!tenant) return;
  await knex.raw(
    `DELETE FROM identity.user_permissions WHERE tenant_id = ? AND permission_key = ? AND granted_by_username = ?`,
    [tenant, CLAVE, MARCA],
  );
  await knex.raw(
    `DELETE FROM identity.user_scopes WHERE tenant_id = ? AND dimension = 'warehouse' AND area = 'almacen' AND nota = ?`,
    [tenant, NOTA],
  );
};
