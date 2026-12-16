'use strict';
/**
 * `[NE.3.4]` R2 · C4 — **se reparte `HR_NOMINA_COSTO_VER` a `direccion` y `recursos_humanos`, y se
 * le niega a `jesus_carrillo`** (D4, Edgar, 2026-12-15: «lo ven Dirección y RH»; el reparto y la
 * excepción, Edgar, 2026-12-16: «déjalo fuera y reparte a Dirección y RH»). Ley 8: un módulo no
 * está entregado hasta que su permiso está repartido.
 *
 * ── Lo medido antes (prod, sólo lectura y una simulación deshecha, 2026-12-16) ───────────────
 *  · Hoy nadie alcanza la llave por las tres vías; sólo la ven los 7 superadmin (ADR-054).
 *  · Repartida a los dos roles, la alcanzan 3 personas de `direccion`, 2 de `recursos_humanos` y
 *    **una más**: `jesus_carrillo` (puesto `finanzas_operativo`), que tiene 35 roles complementarios,
 *    entre ellos `direccion` y `recursos_humanos`. La pantalla muestra sueldos por persona y D4 la
 *    limita a Dirección y RH, así que a él se le pone un `false` por PERSONA, que gana sobre sus
 *    roles (`permiso-efectivo.ts`). No se le quita ningún rol: eso es otra decisión.
 *  · NO se reparte a `superadmin` ni a nadie más.
 *
 * El molde es `20261214123024_ne33_reparto_cheques_de_nomina.js`: no pisa un `false` de rol puesto a
 * mano (lo reporta) y FRENA si al final nadie alcanza la llave, o si la alcanza la persona excluida.
 * El `false` se escribe ANTES de dar la llave a los roles, para que no haya un instante en que la tenga.
 *
 * ⚠️ Sólo hace UPDATE/INSERT de permisos: la compuerta del despliegue la clasifica NO_MEDIDO. Se
 *    aplica a mano, una sola, en cuanto se empuja. Las personas tienen que volver a entrar: el JWT
 *    trae los permisos.
 *
 * Idempotente.
 *
 * @param { import("knex").Knex } knex
 */

const CLAVE = 'HR_NOMINA_COSTO_VER';
const ROLES = ['direccion', 'recursos_humanos'];
const EXCLUIDOS = ['jesus_carrillo'];
const NOTA = '[NE.3.4] D4: el costo de nómina (sueldos por persona) lo ven sólo Dirección y RH. '
  + 'Llega a esta persona por roles complementarios; Edgar la deja fuera el 2026-12-16.';

/** Quién alcanza la llave por las tres vías: override de la persona, rol base y roles complementarios. */
async function alcanzan(knex, clave) {
  const r = await knex.raw(
    `SELECT u.username
       FROM identity.users u
      WHERE u.activo AND u.deleted_at IS NULL AND COALESCE(
        (SELECT up.allow FROM identity.user_permissions up
          WHERE up.tenant_id = u.tenant_id AND up.user_id = u.id AND up.permission_key = ?),
        EXISTS (
          SELECT 1 FROM (
            SELECT ur.role_name FROM identity.user_roles ur WHERE ur.tenant_id = u.tenant_id AND ur.user_id = u.id
            UNION SELECT u.role_name) roles
          JOIN identity.role_permissions rp ON rp.tenant_id = u.tenant_id AND lower(rp.role_name) = lower(roles.role_name)
          WHERE rp.permissions ->> ? = 'true' AND rp.deleted_at IS NULL))`,
    [clave, clave],
  );
  return r.rows.map((x) => x.username);
}

exports.up = async function up(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);
  const tenant = (await knex.raw(`SELECT id FROM identity.tenants WHERE slug = 'mega_dulces'`)).rows[0]?.id;
  if (!tenant) throw new Error('[NE.3.4] No se encontró el tenant mega_dulces.');

  // 1. Primero el «no» de las personas excluidas.
  for (const username of EXCLUIDOS) {
    const u = (await knex.raw(
      `SELECT id FROM identity.users WHERE tenant_id = ? AND username = ? AND deleted_at IS NULL`,
      [tenant, username],
    )).rows[0];
    if (!u) {
      console.log(`  ⚠️ [NE.3.4] NO MEDIDO: no existe '${username}' en este tenant; no se le negó nada.`);
      continue;
    }
    await knex.raw(
      `INSERT INTO identity.user_permissions (tenant_id, user_id, permission_key, allow, nota, granted_by_username, created_at, updated_at)
            VALUES (?, ?, ?, false, ?, 'migracion_20261216092824', now(), now())
       ON CONFLICT (tenant_id, user_id, permission_key)
       DO UPDATE SET allow = false, nota = EXCLUDED.nota, updated_at = now()`,
      [tenant, u.id, CLAVE, NOTA],
    );
    console.log(`  [NE.3.4] ${CLAVE} -> ${username}: negada por persona.`);
  }

  // 2. La llave a los roles de D4.
  const puestas = [];
  for (const rol of ROLES) {
    const r = await knex.raw(
      `UPDATE identity.role_permissions
          SET permissions = permissions || jsonb_build_object(?::text, true), updated_at = now()
        WHERE tenant_id = ? AND role_name = ? AND deleted_at IS NULL AND permissions -> ? IS NULL
        RETURNING role_name`,
      [CLAVE, tenant, rol, CLAVE],
    );
    if (r.rows.length) puestas.push(rol);
  }
  console.log(`  [NE.3.4] ${CLAVE}: puesta en ${puestas.length ? puestas.join(', ') : '(ninguno: ya la tenían, no existen o están en false explícito)'}`);

  const conFalse = await knex.raw(
    `SELECT role_name FROM identity.role_permissions
      WHERE tenant_id = ? AND deleted_at IS NULL AND role_name = ANY(?::text[]) AND (permissions -> ?)::text = 'false'`,
    [tenant, ROLES, CLAVE],
  );
  if (conFalse.rows.length) console.log(`  ⚠️ [NE.3.4] ${CLAVE}: siguen en false explícito: ${conFalse.rows.map((r) => r.role_name).join(', ')}`);

  // 3. Lo que importa, medido DESPUÉS de escribir.
  const quienes = await alcanzan(knex, CLAVE);
  console.log(`  [NE.3.4] ${CLAVE}: la alcanzan ${quienes.length} persona(s) viva(s) por las tres vías.`);
  if (!quienes.length) throw new Error(`[NE.3.4] NADIE alcanza ${CLAVE}: la pantalla quedaría desplegada y sin poder usarse.`);
  const colados = quienes.filter((x) => EXCLUIDOS.includes(x));
  if (colados.length) throw new Error(`[NE.3.4] La alcanza quien D4 deja fuera: ${colados.join(', ')}.`);
};

/** Quita la llave de los roles sólo donde quedó en `true`, y el `false` que esta migración puso. */
exports.down = async function down(knex) {
  const tenant = (await knex.raw(`SELECT id FROM identity.tenants WHERE slug = 'mega_dulces'`)).rows[0]?.id;
  if (!tenant) return;
  await knex.raw(
    `UPDATE identity.role_permissions SET permissions = permissions - ?::text, updated_at = now()
      WHERE tenant_id = ? AND role_name = ANY(?::text[]) AND (permissions -> ?)::text = 'true'`,
    [CLAVE, tenant, ROLES, CLAVE],
  );
  await knex.raw(
    `DELETE FROM identity.user_permissions
      WHERE tenant_id = ? AND permission_key = ? AND allow = false AND granted_by_username = 'migracion_20261216092824'`,
    [tenant, CLAVE],
  );
};
