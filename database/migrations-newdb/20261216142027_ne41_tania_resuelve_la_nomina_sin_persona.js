'use strict';
/**
 * `[NE.4.1]` R1 · C4 — **la cola del puente de nómina la resuelve `tania_solorio`** (D6, firmada por
 * Edgar el 2026-12-16: «la cola la resuelve tania_solorio»).
 *
 * Le da `HR_NOMINA_GESTIONAR` por PERSONA (`identity.user_permissions`, `allow = true`). Hasta hoy
 * la llave no la tenía nadie (medido en prod, sólo lectura, 2026-12-16: 0 roles y 0 personas; sólo
 * los superadmin por ADR-054), porque devuelve nombres y un alias equivocado liga a una persona con
 * el sueldo de otra. Se reparte junto con su pantalla, `/rh/nomina-sin-persona`: sin pantalla, la
 * llave no abría nada.
 *
 * ⚠️ Lo que la llave abre además de la cola: el puente (`GET/POST hr/nomina/puente`) y la
 *    prenómina en sombra (`GET hr/nomina/prenomina/sombra`). Ninguno tiene pantalla todavía, y la
 *    cola es el mismo acto (decidir quién es quién en la nómina), que es de RH por D6.
 * ⚠️ Es por persona, no por rol: el candado de reparto lo reporta como frágil. Es a propósito: D6
 *    nombra a una persona.
 *
 * Medido antes: la cuenta existe y está activa (puesto `administrativo`); ya entra al espacio
 * «Personal» y ya alcanza `HR_ATTENDANCE_VER` por su rol `reclutamiento_asistencia`, que es lo que
 * pide el buscador de personas que usa la pantalla.
 *
 * FRENA si al final la llave la alcanza alguien distinto de ella, o si no la alcanza.
 * Tiene que volver a entrar: el JWT trae los permisos. Idempotente.
 *
 * @param { import("knex").Knex } knex
 */

const CLAVE = 'HR_NOMINA_GESTIONAR';
const PERSONAS = ['tania_solorio'];
const MARCA = 'migracion_20261216142027';
const NOTA = '[NE.4.1] Nómina sin persona: la cola del puente la resuelve tania_solorio (D6, Edgar, 2026-12-16).';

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
  if (!tenant) throw new Error('[NE.4.1] No se encontró el tenant mega_dulces.');

  for (const username of PERSONAS) {
    const u = (await knex.raw(
      `SELECT id FROM identity.users WHERE tenant_id = ? AND username = ? AND activo AND deleted_at IS NULL`,
      [tenant, username],
    )).rows[0];
    if (!u) throw new Error(`[NE.4.1] No existe o está inactiva la cuenta '${username}'.`);
    await knex.raw(
      `INSERT INTO identity.user_permissions (tenant_id, user_id, permission_key, allow, nota, granted_by_username, created_at, updated_at)
            VALUES (?, ?, ?, true, ?, ?, now(), now())
       ON CONFLICT (tenant_id, user_id, permission_key)
       DO UPDATE SET allow = true, nota = EXCLUDED.nota, granted_by_username = EXCLUDED.granted_by_username, updated_at = now()`,
      [tenant, u.id, CLAVE, NOTA, MARCA],
    );
    console.log(`  [NE.4.1] ${CLAVE} -> ${username}: dada por persona.`);
  }

  // Lo que importa, medido DESPUÉS de escribir: exactamente ella.
  const quienes = await alcanzan(knex, CLAVE);
  console.log(`  [NE.4.1] ${CLAVE}: la alcanzan ${quienes.length} persona(s): ${quienes.join(', ')}`);
  const sobran = quienes.filter((x) => !PERSONAS.includes(x));
  const faltan = PERSONAS.filter((x) => !quienes.includes(x));
  if (sobran.length || faltan.length) {
    throw new Error(`[NE.4.1] El reparto no quedó en tania_solorio. Sobran: ${sobran.join(', ') || '-'} · faltan: ${faltan.join(', ') || '-'}`);
  }
};

/** Le quita lo que esta migración le dio, y nada más. */
exports.down = async function down(knex) {
  const tenant = (await knex.raw(`SELECT id FROM identity.tenants WHERE slug = 'mega_dulces'`)).rows[0]?.id;
  if (!tenant) return;
  await knex.raw(
    `DELETE FROM identity.user_permissions WHERE tenant_id = ? AND permission_key = ? AND granted_by_username = ?`,
    [tenant, CLAVE, MARCA],
  );
};
