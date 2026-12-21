'use strict';
/**
 * `[RD.C2.6]` — **A dónde va cada solicitud de comisiones**: en qué sucursal se pide y con qué proyecto
 * (presupuesto) y departamento de Kepler, por zona y tipo (ruta directa o vecinal). Tercera rebanada
 * del paso de pago (`FASE_RD_CIERRE.md`). Sigue siendo ensayo: nada va a Kepler.
 *
 * ── Por qué es un dato con dueño y no se deriva (ley 5) ──────────────────────────────────────
 * Medido en prod el 2026-12-20 sobre las solicitudes que tecleó Prevención (catorcenas 23 a 25): el
 * proyecto y el departamento NO se repiten. La misma zona y tipo cambió de proyecto de una catorcena
 * a la siguiente, y varias se pidieron con el presupuesto o el departamento de OTRO tipo (ruta
 * directa con el de telemarketing, vecinal con el de ruta directa). El nombre del catálogo de Kepler
 * dice para qué es cada uno, pero casarlo por parecido es moneda al aire: lo decide una persona,
 * queda quién y cuándo, y la pantalla lo pone frente a lo que se tecleó.
 *
 * ── Vigencia ─────────────────────────────────────────────────────────────────────────────────
 * Cada fila vale desde la catorcena en que se decidió (`valid_from` = su fecha de pago, la que
 * importa a Kepler porque el proyecto es el presupuesto de un AÑO). Para una catorcena manda la de
 * `valid_from` más reciente que no pase de su fecha de pago, y entre dos del mismo día, la última.
 * En enero se agrega otra fila con el presupuesto del año nuevo; la del año anterior queda.
 *
 * ── Sólo se agrega (ley 3) y repetir no duplica (ley 6) ─────────────────────────────────────
 * La app tiene SELECT e INSERT; el esquema `commercial` da UPDATE y DELETE por omisión y se quitan
 * ([[reference_tabla_nueva_en_commercial_nace_editable_por_la_app]]). `idempotency_key` única por tenant.
 *
 * ── La llave (ley 8) ─────────────────────────────────────────────────────────────────────────
 * `COMMERCIAL_COMMISSIONS_IMPUTAR` — decidir a qué presupuesto va el gasto no es explicar una
 * diferencia ni aprobar ni pagar. Se reparte a quien teclea hoy las solicitudes: **prevencion**,
 * **prevencion_auxiliar**, **direccion** y **superadmin**. Ajustable en `/admin/roles`. Quien la
 * recibe tiene que volver a entrar.
 *
 * Idempotente.
 *
 * @param { import("knex").Knex } knex
 */

const TABLA = 'commission_request_destinations';
const CLAVE = 'COMMERCIAL_COMMISSIONS_IMPUTAR';
const REPARTO = ['prevencion', 'prevencion_auxiliar', 'direccion', 'superadmin'];

exports.up = async function up(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);

  if (!(await knex.schema.withSchema('commercial').hasTable(TABLA))) {
    await knex.schema.withSchema('commercial').createTable(TABLA, (t) => {
      t.uuid('id').primary().defaultTo(knex.raw('gen_random_uuid()'));
      t.uuid('tenant_id').notNullable();
      // La solicitud de la Suite: zona|familia, la misma clave que la pareja del cotejo.
      t.text('group_key').notNullable();
      // La catorcena desde la que vale, y su fecha de pago (la que juzga el año del presupuesto).
      t.uuid('period_id').notNullable().references('id').inTable('commercial.commission_periods');
      t.date('valid_from').notNullable();
      // Sucursal de Kepler donde se pide (código de dos dígitos, como en kepler_ods).
      t.text('sucursal').notNullable();
      // Presupuesto (kepler_ods.kdcp.c1) y departamento (kepler_ods.kdc3.c1).
      t.text('project_code').notNullable();
      t.text('department_code').notNullable();
      t.text('note');
      t.uuid('idempotency_key').notNullable();
      t.timestamp('created_at', { useTz: true }).notNullable().defaultTo(knex.fn.now());
      t.uuid('created_by').notNullable();
    });
  }
  await knex.raw(`ALTER TABLE commercial.${TABLA} DROP CONSTRAINT IF EXISTS ${TABLA}_ck`);
  await knex.raw(`ALTER TABLE commercial.${TABLA} ADD CONSTRAINT ${TABLA}_ck
                    CHECK (length(btrim(group_key)) BETWEEN 3 AND 120
                           AND sucursal ~ '^[0-9]{2}$'
                           AND length(btrim(project_code)) BETWEEN 1 AND 30
                           AND length(btrim(department_code)) BETWEEN 1 AND 30
                           AND (note IS NULL OR length(note) <= 500))`);
  await knex.raw(`CREATE INDEX IF NOT EXISTS ix_${TABLA}_vigente
                    ON commercial.${TABLA} (tenant_id, group_key, valid_from DESC, created_at DESC)`);

  await knex.raw(`ALTER TABLE commercial.${TABLA} ENABLE ROW LEVEL SECURITY`);
  await knex.raw(`ALTER TABLE commercial.${TABLA} FORCE ROW LEVEL SECURITY`);
  await knex.raw(`DROP POLICY IF EXISTS ${TABLA}_tenant ON commercial.${TABLA}`);
  await knex.raw(`CREATE POLICY ${TABLA}_tenant ON commercial.${TABLA}
                    USING (tenant_id = current_tenant_id())
                    WITH CHECK (tenant_id = current_tenant_id())`);
  await knex.raw(`GRANT SELECT, INSERT ON commercial.${TABLA} TO app_runtime`);
  await knex.raw(`REVOKE UPDATE, DELETE, TRUNCATE ON commercial.${TABLA} FROM app_runtime`);
  await knex.raw(`CREATE UNIQUE INDEX IF NOT EXISTS ux_${TABLA}_idem ON commercial.${TABLA} (tenant_id, idempotency_key)`);
  const p = await knex.raw(
    `SELECT has_table_privilege('app_runtime', 'commercial.${TABLA}', 'UPDATE') AS u,
            has_table_privilege('app_runtime', 'commercial.${TABLA}', 'DELETE') AS d`,
  );
  if (p.rows[0].u || p.rows[0].d) throw new Error(`[RD.C2.6] app_runtime conserva UPDATE o DELETE sobre ${TABLA}`);

  // ── La llave, repartida (ley 8) ───────────────────────────────────────────────────────────
  const tenant = (await knex.raw(`SELECT id FROM identity.tenants WHERE slug = 'mega_dulces'`)).rows[0]?.id;
  if (!tenant) { console.log('  [RD.C2.6] sin tenant mega_dulces en esta base: no se reparte la llave'); return; }
  for (const rol of REPARTO) {
    const r = await knex.raw(
      `UPDATE identity.role_permissions
          SET permissions = permissions || jsonb_build_object(?::text, true), updated_at = now()
        WHERE tenant_id = ? AND role_name = ? AND deleted_at IS NULL AND permissions -> ? IS NULL
        RETURNING role_name`,
      [CLAVE, tenant, rol, CLAVE],
    );
    console.log(`  [RD.C2.6] ${rol} → ${r.rows.length ? CLAVE : `${CLAVE} (ya la tenía, en false explícito o el rol no existe)`}`);
  }
  const alcance = await knex.raw(
    `SELECT count(*)::int AS personas
       FROM identity.users u
      WHERE u.deleted_at IS NULL AND u.tenant_id = ? AND COALESCE(
        (SELECT up.allow FROM identity.user_permissions up
          WHERE up.tenant_id = u.tenant_id AND up.user_id = u.id AND up.permission_key = ?),
        EXISTS (
          SELECT 1 FROM (
            SELECT ur.role_name FROM identity.user_roles ur WHERE ur.tenant_id = u.tenant_id AND ur.user_id = u.id
            UNION SELECT u.role_name) roles
          JOIN identity.role_permissions rp ON rp.tenant_id = u.tenant_id AND lower(rp.role_name) = lower(roles.role_name)
          WHERE rp.permissions ->> ? = 'true' AND rp.deleted_at IS NULL))`,
    [tenant, CLAVE, CLAVE],
  );
  console.log(`  [RD.C2.6] ${CLAVE} la alcanzan ${alcance.rows[0]?.personas ?? 0} persona(s) por las tres vías.`);
};

/** Quita la llave donde está en `true` y la tabla. */
exports.down = async function down(knex) {
  const tenant = (await knex.raw(`SELECT id FROM identity.tenants WHERE slug = 'mega_dulces'`)).rows[0]?.id;
  if (tenant) {
    await knex.raw(
      `UPDATE identity.role_permissions SET permissions = permissions - ?::text, updated_at = now()
        WHERE tenant_id = ? AND (permissions -> ?)::text = 'true'`,
      [CLAVE, tenant, CLAVE],
    );
  }
  await knex.schema.withSchema('commercial').dropTableIfExists(TABLA);
};
