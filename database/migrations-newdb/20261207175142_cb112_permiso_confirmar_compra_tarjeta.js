'use strict';
/**
 * `[CB.112]` — Reparto de `FINANCE_BANK_COMPRA_TARJETA_CONFIRMAR` (regla 20: un módulo no está entregado hasta que
 * su permiso está repartido en prod).
 *
 * ## Por qué nace la llave
 * Confirmar el reparto de una compra con la tarjeta (DTJ5) hace que la Suite escriba en Kepler una solicitud
 * `X-A-15`, su gasto `X-A-10` con póliza y el pago `X-D-26`. Es el mismo corte que `[CB-TR.5]` hizo con los
 * traspasos (`FINANCE_BANK_TRASPASO_CONFIRMAR`): `FINANCE_BANK_GESTIONAR` es la llave de gestionar nuestros libros,
 * y medido el 2026-12-05 la tenían las mismas personas que podían ver Bancos —`marketing` y `gerente_compras`
 * incluidos—. Ver es leer; esto escribe tres documentos con póliza en el ERP. Llave propia, y no la de los traspasos:
 * quien confirma un traspaso no decide por eso a qué departamento va la gasolina.
 *
 * ## A quién se reparte
 * `REPARTO` = los mismos roles que hacen hoy el trabajo de Bancos contra Kepler (`[CB-TR.5]`): **tesoreria**,
 * **finanzas** y **finanzas_operativo**. `superadmin` entra por el NOMBRE del rol en el guard (ADR-054), pero se le
 * pone igual para que medir «quién puede» no mienta. Para dársela o quitársela a alguien basta `/admin/roles`
 * («Confirmar compras con tarjeta»), sin tocar código.
 *
 * ⚠️ Quién confirma es una decisión de personas: si Edgar decide otro reparto (p. ej. que confirme Flotilla, que
 * conoce la unidad), se corrige en `/admin/roles`; esta migración sólo deja a alguien capaz de confirmar.
 *
 * ## Orden de aplicación ⚠️
 * Va **ANTES** de que se despliegue el código que exige la llave. El carril de entrega ya aplica las migraciones
 * antes de soltar ([[feedback_migracion_compatible_con_codigo_desplegado]]).
 *
 * ⚠️ Sólo hace UPDATE (no crea objetos de esquema): la compuerta del despliegue la clasifica NO_MEDIDO.
 *    Las personas afectadas tienen que **volver a entrar**: el JWT trae los permisos.
 *
 * Idempotente.
 *
 * @param { import("knex").Knex } knex
 */

const CLAVE = 'FINANCE_BANK_COMPRA_TARJETA_CONFIRMAR';
const REPARTO = ['tesoreria', 'finanzas', 'finanzas_operativo', 'superadmin'];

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
  if (faltan.length) console.log(`  ⚠️ [CB.112] roles que no existen en esta base (se saltan): ${faltan.join(', ')}`);

  for (const rol of REPARTO.filter((r) => existentes.has(r))) {
    const r = await knex.raw(
      `UPDATE identity.role_permissions
          SET permissions = permissions || jsonb_build_object(?::text, true), updated_at = now()
        WHERE tenant_id = ? AND role_name = ? AND deleted_at IS NULL AND permissions -> ? IS NULL
        RETURNING role_name`,
      [CLAVE, tenant, rol, CLAVE],
    );
    console.log(`  [CB.112] ${rol} → ${r.rows.length ? CLAVE : '(ya la tenía o está en false explícito)'}`);
  }

  // Un `false` puesto a mano desde /admin/roles se respeta, pero se REPORTA.
  const conFalse = await knex.raw(
    `SELECT role_name FROM identity.role_permissions
      WHERE tenant_id = ? AND deleted_at IS NULL AND role_name = ANY(?::text[]) AND (permissions -> ?)::text = 'false'`,
    [tenant, REPARTO, CLAVE],
  );
  if (conFalse.rows.length) {
    console.log(`  ⚠️ [CB.112] siguen en false explícito: ${conFalse.rows.map((r) => r.role_name).join(', ')}`);
  }

  // ⛔ El control de la regla 20, acá: si nadie alcanza la llave, ninguna compra se puede confirmar y el motor no
  // escribe nunca ([[feedback_una_sola_clave_para_todo_el_modulo_crea_abrazo_mortal]]).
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
  console.log(`  [CB.112] la alcanzan ${personas} persona(s) sin borrar por las tres vías.`);
  if (!personas) throw new Error('[CB.112] NADIE alcanza la llave: nadie podría confirmar una compra con tarjeta. Revisá el reparto antes de seguir.');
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
