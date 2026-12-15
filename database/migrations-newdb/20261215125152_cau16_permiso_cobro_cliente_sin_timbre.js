'use strict';
/**
 * `[CAU.1.6]` — Reparto de `FINANCE_BANK_COBRO_CLIENTE_SIN_TIMBRE` (ley 8: un módulo no está entregado hasta que su
 * permiso está repartido en prod).
 *
 * ## Por qué nace la llave
 * Desde el 2026-12-15 la 06 registra cobros de clientes desde el banco: la Suite pide el alta a Kepler y Kepler la
 * timbra. Si Kepler la guarda sin timbre, no la vuelve a timbrar: hay que cancelarla en Kepler y registrarla a mano.
 * Quien atiende eso recibe el aviso en la campana a las 48 h. Edgar, 2026-12-15: «a Crédito y Cobranza y a Tesorería».
 * Un puesto se acota con una llave, no por su nombre (ley 8), y ninguna llave existente es de los dos.
 *
 * ## A quién se reparte
 * `credito_cobranza` y `tesoreria`. `superadmin` entra por el NOMBRE del rol en el guard (ADR-054), pero se le pone
 * igual para que medir «quién puede» no mienta. Otro reparto se decide en `/admin/roles` («Atender cobros de clientes
 * sin timbre»), sin tocar código.
 *
 * ── Lo medido antes (sólo lectura, 2026-12-15) ──────────────────────────────────────────────
 *  · Los tres puestos existen y los tres tienen `FINANCE_BANK_VER`: la campana lleva a Bancos y nadie rebota.
 *  · `credito_cobranza` (2 personas en su ficha) y `tesoreria` (1) no tenían ninguna llave en común de cobros.
 *
 * ⚠️ Sólo hace UPDATE (no crea objetos de esquema): la compuerta del despliegue la clasifica NO_MEDIDO. Se aplica a
 *    mano en cuanto se empuja. Las personas afectadas tienen que **volver a entrar**: el JWT trae los permisos.
 *
 * Idempotente.
 *
 * @param { import("knex").Knex } knex
 */

const CLAVE = 'FINANCE_BANK_COBRO_CLIENTE_SIN_TIMBRE';
const REPARTO = ['credito_cobranza', 'tesoreria', 'superadmin'];

exports.up = async function up(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);
  const tenant = (await knex.raw(`SELECT id FROM identity.tenants WHERE slug = 'mega_dulces'`)).rows[0]?.id;
  if (!tenant) throw new Error('No se encontró el tenant mega_dulces.');

  const existentes = new Set(
    (
      await knex('identity.role_permissions')
        .where({ tenant_id: tenant })
        .whereNull('deleted_at')
        .whereIn('role_name', REPARTO)
        .select('role_name')
    ).map((r) => r.role_name),
  );
  const faltan = REPARTO.filter((r) => !existentes.has(r));
  if (faltan.length) console.log(`  ⚠️ [CAU.1.6] roles que no existen en esta base (se saltan): ${faltan.join(', ')}`);

  for (const rol of REPARTO.filter((r) => existentes.has(r))) {
    const r = await knex.raw(
      `UPDATE identity.role_permissions
          SET permissions = permissions || jsonb_build_object(?::text, true), updated_at = now()
        WHERE tenant_id = ? AND role_name = ? AND deleted_at IS NULL AND permissions -> ? IS NULL
        RETURNING role_name`,
      [CLAVE, tenant, rol, CLAVE],
    );
    console.log(`  [CAU.1.6] ${rol} → ${r.rows.length ? CLAVE : '(ya la tenía o está en false explícito)'}`);
  }

  // Un `false` puesto a mano desde /admin/roles se respeta, pero se REPORTA.
  const conFalse = await knex.raw(
    `SELECT role_name FROM identity.role_permissions
      WHERE tenant_id = ? AND deleted_at IS NULL AND role_name = ANY(?::text[]) AND (permissions -> ?)::text = 'false'`,
    [tenant, REPARTO, CLAVE],
  );
  if (conFalse.rows.length) {
    console.log(`  ⚠️ [CAU.1.6] siguen en false explícito: ${conFalse.rows.map((r) => r.role_name).join(', ')}`);
  }

  // ⛔ El control de la regla 20: si nadie alcanza la llave, nadie se entera de un cobro sin timbre.
  const alcance = await knex.raw(
    `SELECT count(*)::int AS personas
       FROM identity.users u
      WHERE u.deleted_at IS NULL AND COALESCE(
        (SELECT up.allow FROM identity.user_permissions up
          WHERE up.tenant_id = u.tenant_id AND up.user_id = u.id AND up.permission_key = ?),
        EXISTS (
          SELECT 1 FROM (
            SELECT ur.role_name FROM identity.user_roles ur WHERE ur.tenant_id = u.tenant_id AND ur.user_id = u.id
            UNION SELECT u.role_name) roles
          JOIN identity.role_permissions rp ON rp.tenant_id = u.tenant_id AND lower(rp.role_name) = lower(roles.role_name)
          WHERE rp.permissions ->> ? = 'true' AND rp.deleted_at IS NULL))`,
    [CLAVE, CLAVE],
  );
  const personas = alcance.rows[0]?.personas ?? 0;
  console.log(`  [CAU.1.6] la alcanzan ${personas} persona(s) sin borrar por las tres vías.`);
  if (!personas) throw new Error('[CAU.1.6] NADIE alcanza la llave: nadie se enteraría de un cobro sin timbre. Revisá el reparto antes de seguir.');
};

/** Quita la clave sólo donde está en `true`: un `false` puesto a mano se respeta igual que en el `up`. */
exports.down = async function down(knex) {
  const tenant = (await knex.raw(`SELECT id FROM identity.tenants WHERE slug = 'mega_dulces'`)).rows[0]?.id;
  if (!tenant) return;
  await knex.raw(
    `UPDATE identity.role_permissions SET permissions = permissions - ?::text, updated_at = now()
      WHERE tenant_id = ? AND (permissions -> ?)::text = 'true'`,
    [CLAVE, tenant, CLAVE],
  );
};
