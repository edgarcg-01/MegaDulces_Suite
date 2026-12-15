'use strict';
/**
 * `[CAU.1.3]` — Reparto de `FINANCE_BANK_COBRO_CLIENTE_REGISTRAR` (ley 8: un módulo no está entregado hasta que su
 * permiso está repartido en prod).
 *
 * ## Por qué nace la llave
 * Registrar el cobro de un cliente desde un depósito del banco hace que la Suite le pida a Kepler el alta de un cobro
 * CFDI (`U-A-7`), y Kepler lo **timbra ante el SAT**: no hay vuelta atrás, sólo la cancelación. Ver Bancos es leer;
 * esto escribe y timbra. Llave propia por el acto (D4 de `[CC.38]`, firmada: «Registrar cobro CFDI desde el banco»).
 *
 * ## A quién se reparte
 * `credito_cobranza`, quien hoy teclea esos cobros en Kepler (D4). `superadmin` entra por el NOMBRE del rol en el
 * guard (ADR-054), pero se le pone igual para que medir «quién puede» no mienta. Otro reparto se decide en
 * `/admin/roles` («Registrar cobros de clientes en Kepler»), sin tocar código.
 *
 * ⚠️ La llave sola no escribe nada: el alta exige además el interruptor de la sucursal
 * (`KEPLER_COBRO_CFDI_BANCO_ESCRITURA_<NN>=encendida`), que nace apagado.
 *
 * ⚠️ Sólo hace UPDATE (no crea objetos de esquema): la compuerta del despliegue la clasifica NO_MEDIDO. Las personas
 *    afectadas tienen que **volver a entrar**: el JWT trae los permisos.
 *
 * Idempotente.
 *
 * @param { import("knex").Knex } knex
 */

const CLAVE = 'FINANCE_BANK_COBRO_CLIENTE_REGISTRAR';
const REPARTO = ['credito_cobranza', 'superadmin'];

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
  if (faltan.length) console.log(`  ⚠️ [CAU.1.3] roles que no existen en esta base (se saltan): ${faltan.join(', ')}`);

  for (const rol of REPARTO.filter((r) => existentes.has(r))) {
    const r = await knex.raw(
      `UPDATE identity.role_permissions
          SET permissions = permissions || jsonb_build_object(?::text, true), updated_at = now()
        WHERE tenant_id = ? AND role_name = ? AND deleted_at IS NULL AND permissions -> ? IS NULL
        RETURNING role_name`,
      [CLAVE, tenant, rol, CLAVE],
    );
    console.log(`  [CAU.1.3] ${rol} → ${r.rows.length ? CLAVE : '(ya la tenía o está en false explícito)'}`);
  }

  // Un `false` puesto a mano desde /admin/roles se respeta, pero se REPORTA.
  const conFalse = await knex.raw(
    `SELECT role_name FROM identity.role_permissions
      WHERE tenant_id = ? AND deleted_at IS NULL AND role_name = ANY(?::text[]) AND (permissions -> ?)::text = 'false'`,
    [tenant, REPARTO, CLAVE],
  );
  if (conFalse.rows.length) {
    console.log(`  ⚠️ [CAU.1.3] siguen en false explícito: ${conFalse.rows.map((r) => r.role_name).join(', ')}`);
  }

  // ⛔ El control de la regla 20, acá: si nadie alcanza la llave, ningún cobro de cliente se puede registrar
  // ([[feedback_una_sola_clave_para_todo_el_modulo_crea_abrazo_mortal]]).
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
  console.log(`  [CAU.1.3] la alcanzan ${personas} persona(s) sin borrar por las tres vías.`);
  if (!personas) throw new Error('[CAU.1.3] NADIE alcanza la llave: nadie podría registrar un cobro de cliente. Revisá el reparto antes de seguir.');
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
