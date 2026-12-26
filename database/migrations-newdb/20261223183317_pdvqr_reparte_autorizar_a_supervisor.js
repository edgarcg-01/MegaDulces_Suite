/**
 * `[PDV.QR.1]` La llave de autorizar en la caja también va al rol `supervisor`.
 *
 * `20261223163241` la repartió sólo a `encargado_tienda`. Si la caja necesita que alguien
 * más autorice y esa persona no la alcanza, el síntoma que ve es «el QR no me sirve»: la
 * pantalla existe y la llave no llega. Pedido por Edgar el 2026-12-23.
 *
 * ── Qué se midió antes, en prod ─────────────────────────────────────────────
 *   supervisor         · 1 persona viva  · sin la llave
 *   supervisor_ventas  · 5 personas vivas · sin la llave
 *   la alcanzan hoy: 19 personas (por `encargado_tienda`)
 *
 * ⚠️ **`supervisor_ventas` NO entra acá.** Es otro rol, con otras cinco personas. Se nombró
 * `supervisor` y eso es lo que se reparte; si Ventas también tiene que autorizar, va en su
 * propia migración y con su propia decisión.
 *
 * Sigue el molde de `20261223163241`: cuenta por las TRES vías (rol de la ficha, roles
 * complementarios y override de la persona), no toca un `false` explícito, y frena si queda
 * gente viva en el rol sin que nadie alcance la llave (ley 8).
 */

const TAG = '[pdvqr_reparte_autorizar_a_supervisor]';
const LLAVE = 'STORE_POS_AUTORIZAR';
const ROLES = ['supervisor'];

/** Las PERSONAS vivas que alcanzan la llave por las TRES vías. */
async function cuantas(knex, tenant) {
  const r = await knex.raw(
    `SELECT count(*)::int AS n
       FROM identity.users u
      WHERE u.tenant_id = ? AND u.activo AND u.deleted_at IS NULL AND COALESCE(
        (SELECT up.allow FROM identity.user_permissions up
          WHERE up.tenant_id = u.tenant_id AND up.user_id = u.id AND up.permission_key = ?),
        EXISTS (
          SELECT 1 FROM (
            SELECT ur.role_name FROM identity.user_roles ur WHERE ur.tenant_id = u.tenant_id AND ur.user_id = u.id
            UNION SELECT u.role_name) roles
          JOIN identity.role_permissions rp ON rp.tenant_id = u.tenant_id AND lower(rp.role_name) = lower(roles.role_name)
          WHERE rp.permissions ->> ? = 'true' AND rp.deleted_at IS NULL))`,
    [tenant, LLAVE, LLAVE],
  );
  return r.rows[0].n;
}

async function elTenant(knex) {
  return (await knex.raw(`SELECT id FROM identity.tenants WHERE slug = 'mega_dulces'`)).rows[0]?.id;
}

exports.up = async function up(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);
  const tenant = await elTenant(knex);
  if (!tenant) { console.log(`${TAG} sin el tenant mega_dulces: nada que repartir.`); return; }
  await knex.raw(`SELECT set_config('app.tenant_id', ?, true)`, [tenant]);

  const antes = await cuantas(knex, tenant);

  const puestas = [];
  for (const rol of ROLES) {
    const r = await knex.raw(
      `UPDATE identity.role_permissions
          SET permissions = permissions || jsonb_build_object(?::text, true), updated_at = now()
        WHERE tenant_id = ? AND role_name = ? AND deleted_at IS NULL AND permissions -> ? IS NULL
        RETURNING role_name`,
      [LLAVE, tenant, rol, LLAVE],
    );
    if (r.rows.length) puestas.push(rol);
  }

  // Un rol que no existe en esta base se salta, pero se dice: callarlo es repartir al aire.
  const existen = (await knex('identity.role_permissions')
    .where({ tenant_id: tenant }).whereNull('deleted_at')
    .whereIn('role_name', ROLES).select('role_name')).map((x) => x.role_name);
  const faltan = ROLES.filter((r) => !existen.includes(r));
  if (faltan.length) console.log(`  ⚠️ ${TAG} roles que no existen en esta base (se saltan): ${faltan.join(', ')}`);

  // Un `false` explícito es una decisión de alguien: no se pisa, se denuncia.
  const conFalse = await knex.raw(
    `SELECT role_name FROM identity.role_permissions
      WHERE tenant_id = ? AND deleted_at IS NULL AND role_name = ANY(?::text[]) AND (permissions -> ?)::text = 'false'`,
    [tenant, ROLES, LLAVE],
  );
  if (conFalse.rows.length) {
    console.log(`  ⚠️ ${TAG} siguen en false explícito (no se pisan): ${conFalse.rows.map((x) => x.role_name).join(', ')}`);
  }

  const despues = await cuantas(knex, tenant);
  const enRoles = (await knex.raw(
    `SELECT count(*)::int AS n FROM identity.users
      WHERE tenant_id = ? AND activo AND deleted_at IS NULL AND lower(role_name) = ANY(?::text[])`,
    [tenant, ROLES],
  )).rows[0].n;

  console.log(`${TAG} roles con la llave puesta ahora: ${puestas.length ? puestas.join(', ') : '(ninguno nuevo)'}`);
  console.log(`${TAG} personas en ${ROLES.join(',')}: ${enRoles} · la alcanzan: ${antes} → ${despues}`);

  // Ley 8: con gente viva en el rol y nadie alcanzando la llave, la pantalla nace sin quién la use.
  if (enRoles > 0 && despues === 0) {
    throw new Error(`${TAG} hay ${enRoles} persona(s) en esos roles y NADIE alcanza ${LLAVE}. Revisa el reparto.`);
  }
  if (enRoles > 0 && despues <= antes && puestas.length) {
    throw new Error(`${TAG} se puso la llave en ${puestas.join(',')} y la cuenta no subió (${antes} → ${despues}).`);
  }
};

exports.down = async function down(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);
  const tenant = await elTenant(knex);
  if (!tenant) return;
  await knex.raw(`SELECT set_config('app.tenant_id', ?, true)`, [tenant]);
  const r = await knex.raw(
    `UPDATE identity.role_permissions
        SET permissions = permissions - ?::text, updated_at = now()
      WHERE tenant_id = ? AND role_name = ANY(?::text[]) AND deleted_at IS NULL AND permissions -> ? IS NOT NULL
      RETURNING role_name`,
    [LLAVE, tenant, ROLES, LLAVE],
  );
  console.log(`${TAG} revertido en: ${r.rows.length ? r.rows.map((x) => x.role_name).join(', ') : '(ninguno)'}`);
};
