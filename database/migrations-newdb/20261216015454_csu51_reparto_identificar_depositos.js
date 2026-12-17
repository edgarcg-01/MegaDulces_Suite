'use strict';
/**
 * `[CSU.51]` R1 — Reparto de las tres llaves de «Depósitos por identificar» (ley 8: un módulo no está entregado hasta que su
 * permiso está repartido en prod). D10, firmada por Edgar el 2026-12-16: «la gestora, las tiendas; telemarketing, sus
 * clientes; Tesorería, el resto; los clientes que no son de telemarketing, Crédito y Cobranza».
 *
 *  · `FINANCE_BANK_IDENTIFICAR_TIENDAS`: la lista de las sucursales. ⚠️ **El puesto de la gestora de ingresos no está
 *    confirmado** (ficha, NO MEDIDO): se le da desde `/admin` en cuanto Francisco lo diga. Mientras, esa lista la atiende
 *    Tesorería, que con `RESTO` ve las tres.
 *  · `FINANCE_BANK_IDENTIFICAR_CLIENTES`: la lista de los clientes. `telemarketing` y `credito_cobranza`.
 *  · `FINANCE_BANK_IDENTIFICAR_RESTO`: las tres listas y «no es venta». `tesoreria`.
 *
 * `superadmin` entra por el NOMBRE del rol en el guard (ADR-054), pero se le ponen igual para que medir «quién puede» no
 * mienta. Otro reparto se decide en `/admin/roles`, sin tocar código. Ninguna abre Bancos ni enseña un saldo.
 *
 * ⚠️ Sólo hace UPDATE (no crea objetos de esquema): la compuerta del despliegue la clasifica NO_MEDIDO. Se aplica a mano en
 *    cuanto se empuja. Las personas afectadas vuelven a entrar: la pantalla lee los permisos del token.
 *
 * Idempotente.
 *
 * @param { import("knex").Knex } knex
 */
const REPARTO = [
  { clave: 'FINANCE_BANK_IDENTIFICAR_TIENDAS', roles: ['superadmin'] },
  { clave: 'FINANCE_BANK_IDENTIFICAR_CLIENTES', roles: ['telemarketing', 'credito_cobranza', 'superadmin'] },
  { clave: 'FINANCE_BANK_IDENTIFICAR_RESTO', roles: ['tesoreria', 'superadmin'] },
];

exports.REPARTO = REPARTO;

const tenantMega = async (knex) => (await knex.raw(`SELECT id FROM identity.tenants WHERE slug = 'mega_dulces'`)).rows[0]?.id;

/** Cuántas personas sin borrar alcanzan la clave por las tres vías: excepción personal, complemento y perfil base. */
async function personasCon(knex, clave) {
  const r = await knex.raw(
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
    [clave, clave],
  );
  return r.rows[0]?.personas ?? 0;
}

exports.up = async function up(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);
  const tenant = await tenantMega(knex);
  if (!tenant) throw new Error('No se encontró el tenant mega_dulces.');

  for (const { clave, roles } of REPARTO) {
    const existentes = new Set(
      (await knex('identity.role_permissions').where({ tenant_id: tenant }).whereNull('deleted_at').whereIn('role_name', roles).select('role_name'))
        .map((r) => r.role_name),
    );
    const faltan = roles.filter((r) => !existentes.has(r));
    if (faltan.length) console.log(`  ⚠️ [CSU.51] roles que no existen en esta base (se saltan): ${faltan.join(', ')}`);
    for (const rol of roles.filter((r) => existentes.has(r))) {
      // Un `false` puesto a mano desde /admin/roles se respeta (`-> clave IS NULL`), pero se dice.
      const r = await knex.raw(
        `UPDATE identity.role_permissions
            SET permissions = permissions || jsonb_build_object(?::text, true), updated_at = now()
          WHERE tenant_id = ? AND role_name = ? AND deleted_at IS NULL AND permissions -> ? IS NULL
          RETURNING role_name`,
        [clave, tenant, rol, clave],
      );
      console.log(`  [CSU.51] ${rol} → ${r.rows.length ? clave : `${clave} (ya la tenía o está en false explícito)`}`);
    }
    const personas = await personasCon(knex, clave);
    console.log(`  [CSU.51] ${clave}: la alcanzan ${personas} persona(s) sin borrar.`);
    // ⛔ Si nadie alcanza la llave del resto, los depósitos que no son de nadie se quedan sin quien los vea.
    if (!personas && clave.endsWith('_RESTO')) throw new Error(`[CSU.51] NADIE alcanza ${clave}: revisa el reparto antes de seguir.`);
  }
};

/** Quita cada clave sólo donde está en `true` y sólo a los roles de este reparto: lo que se dio después a mano se queda. */
exports.down = async function down(knex) {
  const tenant = await tenantMega(knex);
  if (!tenant) return;
  for (const { clave, roles } of REPARTO) {
    await knex.raw(
      `UPDATE identity.role_permissions SET permissions = permissions - ?::text, updated_at = now()
        WHERE tenant_id = ? AND role_name = ANY(?::text[]) AND (permissions -> ?)::text = 'true'`,
      [clave, tenant, roles, clave],
    );
  }
};
