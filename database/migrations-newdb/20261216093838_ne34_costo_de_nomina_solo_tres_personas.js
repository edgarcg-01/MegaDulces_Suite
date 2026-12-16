'use strict';
/**
 * `[NE.3.4]` R2 · C4 — **hoy el costo de nómina lo ven sólo tres personas**: `jesus_carrillo`,
 * `superuser` y `tania_solorio`. Edgar, 2026-12-16: «hoy sólo lo debe ver jesus_carrillo, superuser y
 * pocos más», y al preguntarle quiénes más: «tania_solorio de rh».
 *
 * Reemplaza el reparto de `20261216092824_ne34_reparto_costo_de_nomina.js` (aplicado el mismo día):
 *  · le QUITA la llave a los roles `direccion` y `recursos_humanos` (sólo donde quedó en `true`);
 *  · el `false` que esa migración le puso a `jesus_carrillo` se vuelve `true` (mismo renglón);
 *  · da la llave por PERSONA (`identity.user_permissions`, `allow = true`) a las tres.
 * Pierden el acceso que tuvieron unas horas: `aaron_alejo` y `guillermo_lopez` (Dirección),
 * `lupita_macias` y `miguel_garnica` (RH). Los 7 superadmin la siguen viendo (ADR-054).
 *
 * ⚠️ Es un reparto por persona, no por rol: se pierde si la persona cambia de cuenta y el candado de
 *    reparto lo reporta como frágil. Es a propósito y temporal («hoy»): cuando Edgar decida quién la
 *    ve de fijo, vuelve a un rol.
 *
 * Medido antes (prod, sólo lectura, 2026-12-16): las tres cuentas existen y están activas;
 * `tania_solorio` (puesto `administrativo`) ya entra al espacio «Personal» por su rol
 * `reclutamiento_asistencia`, así que le aparece la entrada del menú.
 *
 * FRENA si al final la llave la alcanza alguien distinto de las tres, o si falta alguna.
 * Las personas tienen que volver a entrar: el JWT trae los permisos. Idempotente.
 *
 * @param { import("knex").Knex } knex
 */

const CLAVE = 'HR_NOMINA_COSTO_VER';
const ROLES = ['direccion', 'recursos_humanos'];
const PERSONAS = ['jesus_carrillo', 'superuser', 'tania_solorio'];
const MARCA = 'migracion_20261216093838';
const MARCA_ANTERIOR = 'migracion_20261216092824';
const NOTA = '[NE.3.4] Costo de nómina: hoy lo ven sólo jesus_carrillo, superuser y tania_solorio '
  + '(Edgar, 2026-12-16). Reparto por persona y temporal.';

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
          WHERE rp.permissions ->> ? = 'true' AND rp.deleted_at IS NULL))
      ORDER BY 1`,
    [clave, clave],
  );
  return r.rows.map((x) => x.username);
}

exports.up = async function up(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);
  const tenant = (await knex.raw(`SELECT id FROM identity.tenants WHERE slug = 'mega_dulces'`)).rows[0]?.id;
  if (!tenant) throw new Error('[NE.3.4] No se encontró el tenant mega_dulces.');

  // 1. Las tres personas, por persona. Primero, para que ninguna se quede sin la llave en medio.
  for (const username of PERSONAS) {
    const u = (await knex.raw(
      `SELECT id FROM identity.users WHERE tenant_id = ? AND username = ? AND activo AND deleted_at IS NULL`,
      [tenant, username],
    )).rows[0];
    if (!u) throw new Error(`[NE.3.4] No existe o está inactiva la cuenta '${username}'.`);
    await knex.raw(
      `INSERT INTO identity.user_permissions (tenant_id, user_id, permission_key, allow, nota, granted_by_username, created_at, updated_at)
            VALUES (?, ?, ?, true, ?, ?, now(), now())
       ON CONFLICT (tenant_id, user_id, permission_key)
       DO UPDATE SET allow = true, nota = EXCLUDED.nota, granted_by_username = EXCLUDED.granted_by_username, updated_at = now()`,
      [tenant, u.id, CLAVE, NOTA, MARCA],
    );
    console.log(`  [NE.3.4] ${CLAVE} -> ${username}: dada por persona.`);
  }

  // 2. Se le quita a los roles.
  const r = await knex.raw(
    `UPDATE identity.role_permissions SET permissions = permissions - ?::text, updated_at = now()
      WHERE tenant_id = ? AND role_name = ANY(?::text[]) AND deleted_at IS NULL AND (permissions -> ?)::text = 'true'
      RETURNING role_name`,
    [CLAVE, tenant, ROLES, CLAVE],
  );
  console.log(`  [NE.3.4] ${CLAVE}: quitada de ${r.rows.length ? r.rows.map((x) => x.role_name).join(', ') : '(ningún rol la tenía)'}`);

  // 3. Lo que importa, medido DESPUÉS de escribir: exactamente las tres.
  const quienes = await alcanzan(knex, CLAVE);
  console.log(`  [NE.3.4] ${CLAVE}: la alcanzan ${quienes.length} persona(s): ${quienes.join(', ')}`);
  const sobran = quienes.filter((x) => !PERSONAS.includes(x));
  const faltan = PERSONAS.filter((x) => !quienes.includes(x));
  if (sobran.length || faltan.length) {
    throw new Error(`[NE.3.4] El reparto no quedó en las tres personas. Sobran: ${sobran.join(', ') || '-'} · faltan: ${faltan.join(', ') || '-'}`);
  }
};

/** Regresa al reparto anterior: la llave en los dos roles y el `false` de jesus_carrillo. */
exports.down = async function down(knex) {
  const tenant = (await knex.raw(`SELECT id FROM identity.tenants WHERE slug = 'mega_dulces'`)).rows[0]?.id;
  if (!tenant) return;
  await knex.raw(
    `UPDATE identity.role_permissions SET permissions = permissions || jsonb_build_object(?::text, true), updated_at = now()
      WHERE tenant_id = ? AND role_name = ANY(?::text[]) AND deleted_at IS NULL AND permissions -> ? IS NULL`,
    [CLAVE, tenant, ROLES, CLAVE],
  );
  await knex.raw(
    `DELETE FROM identity.user_permissions WHERE tenant_id = ? AND permission_key = ? AND granted_by_username = ?`,
    [tenant, CLAVE, MARCA],
  );
  await knex.raw(
    `INSERT INTO identity.user_permissions (tenant_id, user_id, permission_key, allow, nota, granted_by_username, created_at, updated_at)
     SELECT tenant_id, id, ?, false, 'restaurado por el down de 20261216093838', ?, now(), now()
       FROM identity.users WHERE tenant_id = ? AND username = 'jesus_carrillo'
     ON CONFLICT (tenant_id, user_id, permission_key) DO NOTHING`,
    [CLAVE, MARCA_ANTERIOR, tenant],
  );
};
