'use strict';
/**
 * `[CB-TR.5]` — Reparto de `FINANCE_BANK_TRASPASO_CONFIRMAR` (regla 20: un módulo no está entregado hasta que
 * su permiso está repartido en prod).
 *
 * ## Por qué nace la llave
 * Confirmar un traspaso entre cuentas propias hace que la Suite escriba un `N-A-26` en Kepler, con su póliza
 * en el mes del movimiento. Hasta hoy colgaba de `FINANCE_BANK_GESTIONAR`, que es la llave de **gestionar
 * nuestros libros** (subir estados de cuenta, reclasificar, editar catálogo). Es el mismo corte que ya se
 * hizo en `FINANCE_CORTES_CONVERTIR` (ADR-129): ver es leer, esto escribe en el ERP.
 *
 * ── Medido en prod ANTES de escribir esto (sólo lectura, 2026-12-05, por las TRES vías: rol base,
 *    `identity.user_roles` y el override de `identity.user_permissions`) ──────────────────────────
 *  · `FINANCE_BANK_VER` = 37 filas de `identity.users` (35 sin borrar, 34 en `status=active`).
 *    `FINANCE_BANK_GESTIONAR` = los MISMOS 37 / 35 / 34.
 *  · Y son las mismas personas: `solo VER` = 0, `solo GESTIONAR` = 0. Nadie tenía Bancos de sólo lectura,
 *    así que **cualquiera que podía abrir Bancos podía escribir un documento en Kepler**.
 *  · Los roles que lo daban: superadmin 11, finanzas_operativo 10, contabilidad 6, gerente_compras 5,
 *    finanzas 5, **marketing 5**, credito_cobranza 3, tesoreria 2 (suman 47 porque hay gente con dos roles).
 *  · Control del instrumento: la clave inventada `NO_EXISTE_CONTROL_XYZ` dio **0** — la consulta distingue.
 *
 * ## A quién se reparte, y a quién NO
 * `REPARTO` = quien hace este trabajo: **tesoreria** (los 2 que hoy teclean los traspasos a mano),
 * **finanzas** y **finanzas_operativo** (quienes llevan la conciliación día a día). `superadmin` entra por
 * el NOMBRE del rol en el guard (ADR-054), pero se le pone igual para que medir «quién puede» no mienta.
 *
 * ⛔ **Quedan FUERA y ése es el punto del cambio**: `contabilidad`, `marketing`, `gerente_compras` y
 * `credito_cobranza`. Simulado contra el padrón de hoy: **25 personas conservan** la facultad (23 sin borrar)
 * y **12 la pierden** (12 sin borrar) — menos de 19, porque varias tienen además un rol que sí la conserva.
 * Siguen viendo Bancos y siguen gestionándolo; lo único que pierden es escribir el documento en el ERP.
 * Para devolvérsela a alguien basta `/admin/roles` («Confirmar traspasos a Kepler»), sin tocar código.
 *
 * ## Orden de aplicación ⚠️
 * Esta migración va **ANTES** de que se despliegue el código que exige la llave nueva. Si el código llegara
 * primero, el botón de confirmar quedaría muerto para todos hasta que corriera esto
 * ([[feedback_migracion_compatible_con_codigo_desplegado]]). El carril de entrega ya aplica las migraciones
 * antes de soltar, así que el orden sale solo — pero si alguien suelta a mano, éste es el orden.
 *
 * ⚠️ Sólo hace UPDATE (no crea objetos de esquema): la compuerta del despliegue la clasifica NO_MEDIDO.
 *    Las personas afectadas tienen que **volver a entrar**: el JWT trae los permisos.
 *
 * Idempotente.
 *
 * @param { import("knex").Knex } knex
 */

const CLAVE = 'FINANCE_BANK_TRASPASO_CONFIRMAR';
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
  if (faltan.length) console.log(`  ⚠️ [CB-TR.5] roles que no existen en esta base (se saltan): ${faltan.join(', ')}`);

  for (const rol of REPARTO.filter((r) => existentes.has(r))) {
    const r = await knex.raw(
      `UPDATE identity.role_permissions
          SET permissions = permissions || jsonb_build_object(?::text, true), updated_at = now()
        WHERE tenant_id = ? AND role_name = ? AND deleted_at IS NULL AND permissions -> ? IS NULL
        RETURNING role_name`,
      [CLAVE, tenant, rol, CLAVE],
    );
    console.log(`  [CB-TR.5] ${rol} → ${r.rows.length ? CLAVE : '(ya la tenía o está en false explícito)'}`);
  }

  // Un `false` puesto a mano desde /admin/roles se respeta — pero se REPORTA, porque deja al rol sin poder
  // confirmar y eso no se puede descubrir después mirando el botón apagado.
  const conFalse = await knex.raw(
    `SELECT role_name FROM identity.role_permissions
      WHERE tenant_id = ? AND deleted_at IS NULL AND role_name = ANY(?::text[]) AND (permissions -> ?)::text = 'false'`,
    [tenant, REPARTO, CLAVE],
  );
  if (conFalse.rows.length) {
    console.log(`  ⚠️ [CB-TR.5] siguen en false explícito: ${conFalse.rows.map((r) => r.role_name).join(', ')}`);
  }

  // ⛔ El control de la regla 20, acá y no en un documento: si nadie alcanza la llave, los traspasos que la
  // Suite no resuelve sola se quedan sin que NADIE pueda confirmarlos, y el módulo queda entregado a medias
  // ([[feedback_una_sola_clave_para_todo_el_modulo_crea_abrazo_mortal]]). Se dice en voz alta al aplicar.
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
  console.log(`  [CB-TR.5] la alcanzan ${personas} persona(s) sin borrar por las tres vías (simulado el 2026-12-05: 23; antes podían 35).`);
  if (!personas) throw new Error('[CB-TR.5] NADIE alcanza la llave: nadie podría confirmar un traspaso. Revisá el reparto antes de seguir.');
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
