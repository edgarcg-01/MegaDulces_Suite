'use strict';
/**
 * `[RD.C2.5]` — **El cotejo de las solicitudes de comisiones**: con qué solicitud tecleada se compara
 * cada solicitud que armaría la Suite, y por qué difiere cada renglón. Segunda rebanada del paso de
 * pago (`FASE_RD_CIERRE.md`, RD.C1.5 → RD.C3.11 → ésta). Sigue siendo ensayo: nada va a Kepler.
 *
 * ── Por qué dos tablas y no una ──────────────────────────────────────────────────────────────
 * Son dos actos (ley 9): elegir la pareja de una solicitud y explicar un renglón. La pareja se decide
 * una vez por solicitud; la explicación, una vez por renglón, y guarda los dos montos con los que se
 * explicó para que, si la corrida o lo tecleado cambian, la pantalla diga «se explicó con otros
 * montos» en vez de dar por explicada una diferencia que ya no es la misma (ley 12).
 *
 * ── Sólo se agrega (ley 3) ───────────────────────────────────────────────────────────────────
 * Cambiar una pareja o una explicación asienta una fila nueva; vale la última por llave. Así queda
 * quién dijo qué y cuándo, sin columna de historia. Por eso la app tiene SELECT e INSERT y nada más:
 * el esquema `commercial` da UPDATE y DELETE por omisión, y no conceder no es quitar
 * ([[reference_tabla_nueva_en_commercial_nace_editable_por_la_app]]).
 *
 * ── Repetir no duplica (ley 6) ───────────────────────────────────────────────────────────────
 * Cada acto trae su `idempotency_key` desde la pantalla; el índice único por tenant la hace valer.
 *
 * ── La llave (ley 8) ─────────────────────────────────────────────────────────────────────────
 * `COMMERCIAL_COMMISSIONS_CONCILIAR` — explicar las diferencias no es calcular, aprobar ni pagar.
 * Se reparte a quien hace el trabajo: **prevencion** (teclea las solicitudes), **prevencion_auxiliar**,
 * **direccion** y **superadmin**. Además `prevencion` recibe `COMMERCIAL_COMMISSIONS_VER`: medido el
 * 2026-12-20, la persona que teclea las solicitudes no podía ni abrir Comisiones. Ajustable en
 * `/admin/roles` sin tocar código. Las personas afectadas tienen que volver a entrar (el JWT trae
 * los permisos).
 *
 * Idempotente.
 *
 * @param { import("knex").Knex } knex
 */

const PAREJAS = 'commission_request_pairings';
const NOTAS = 'commission_request_explanations';
const CLAVE = 'COMMERCIAL_COMMISSIONS_CONCILIAR';
const VER = 'COMMERCIAL_COMMISSIONS_VER';
const REPARTO = ['prevencion', 'prevencion_auxiliar', 'direccion', 'superadmin'];
const REPARTO_VER = ['prevencion'];
// ⛔ La misma lista que `MOTIVOS_DIFERENCIA` en commission-cotejo.service.ts; la prueba las cruza.
const MOTIVOS = ['rounding', 'other_deduction', 'different_person', 'not_in_suite', 'typing_error', 'suite_error', 'other'];
const lista = (xs) => xs.map((x) => `'${x}'`).join(', ');

async function tablaSoloAgregar(knex, tabla) {
  await knex.raw(`ALTER TABLE commercial.${tabla} ENABLE ROW LEVEL SECURITY`);
  await knex.raw(`ALTER TABLE commercial.${tabla} FORCE ROW LEVEL SECURITY`);
  await knex.raw(`DROP POLICY IF EXISTS ${tabla}_tenant ON commercial.${tabla}`);
  await knex.raw(`CREATE POLICY ${tabla}_tenant ON commercial.${tabla}
                    USING (tenant_id = current_tenant_id())
                    WITH CHECK (tenant_id = current_tenant_id())`);
  await knex.raw(`GRANT SELECT, INSERT ON commercial.${tabla} TO app_runtime`);
  await knex.raw(`REVOKE UPDATE, DELETE, TRUNCATE ON commercial.${tabla} FROM app_runtime`);
  await knex.raw(`CREATE UNIQUE INDEX IF NOT EXISTS ux_${tabla}_idem
                    ON commercial.${tabla} (tenant_id, idempotency_key)`);
  const p = await knex.raw(
    `SELECT has_table_privilege('app_runtime', 'commercial.${tabla}', 'UPDATE') AS u,
            has_table_privilege('app_runtime', 'commercial.${tabla}', 'DELETE') AS d`,
  );
  if (p.rows[0].u || p.rows[0].d) throw new Error(`[RD.C2.5] app_runtime conserva UPDATE o DELETE sobre ${tabla}`);
}

exports.up = async function up(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);

  if (!(await knex.schema.withSchema('commercial').hasTable(PAREJAS))) {
    await knex.schema.withSchema('commercial').createTable(PAREJAS, (t) => {
      t.uuid('id').primary().defaultTo(knex.raw('gen_random_uuid()'));
      t.uuid('tenant_id').notNullable();
      t.uuid('period_id').notNullable().references('id').inTable('commercial.commission_periods');
      // La solicitud de la Suite: zona|familia, la misma clave que arma la pantalla.
      t.text('group_key').notNullable();
      // La tecleada (finance.expense_proofs.id). NULL = «no se compara con ninguna», dicho a propósito.
      t.uuid('proof_id');
      t.uuid('idempotency_key').notNullable();
      t.timestamp('created_at', { useTz: true }).notNullable().defaultTo(knex.fn.now());
      t.uuid('created_by').notNullable();
    });
  }
  await knex.raw(`ALTER TABLE commercial.${PAREJAS} DROP CONSTRAINT IF EXISTS ${PAREJAS}_group_ck`);
  await knex.raw(`ALTER TABLE commercial.${PAREJAS} ADD CONSTRAINT ${PAREJAS}_group_ck
                    CHECK (length(btrim(group_key)) BETWEEN 3 AND 120)`);
  await knex.raw(`CREATE INDEX IF NOT EXISTS ix_${PAREJAS}_vigente
                    ON commercial.${PAREJAS} (tenant_id, period_id, group_key, created_at DESC)`);
  await tablaSoloAgregar(knex, PAREJAS);

  if (!(await knex.schema.withSchema('commercial').hasTable(NOTAS))) {
    await knex.schema.withSchema('commercial').createTable(NOTAS, (t) => {
      t.uuid('id').primary().defaultTo(knex.raw('gen_random_uuid()'));
      t.uuid('tenant_id').notNullable();
      t.uuid('period_id').notNullable().references('id').inTable('commercial.commission_periods');
      t.text('group_key').notNullable();
      // El renglón: `r:<ruta>` si tiene lado de la Suite, `t:<proof_id>:<renglón>` si sólo está tecleado.
      t.text('row_key').notNullable();
      t.text('route_code');
      t.uuid('proof_id');
      t.integer('line_no');
      // Los montos con los que se explicó, sin impuestos (una comisión no lleva IVA). NULL = ese lado no existía.
      t.decimal('suite_amount', 14, 2);
      t.decimal('typed_amount', 14, 2);
      // NULL = se quitó la explicación (la fila anterior sigue en el libro).
      t.text('reason_code');
      t.text('note');
      t.uuid('idempotency_key').notNullable();
      t.timestamp('created_at', { useTz: true }).notNullable().defaultTo(knex.fn.now());
      t.uuid('created_by').notNullable();
    });
  }
  await knex.raw(`ALTER TABLE commercial.${NOTAS} DROP CONSTRAINT IF EXISTS ${NOTAS}_reason_ck`);
  await knex.raw(`ALTER TABLE commercial.${NOTAS} ADD CONSTRAINT ${NOTAS}_reason_ck
                    CHECK (reason_code IS NULL OR reason_code IN (${lista(MOTIVOS)}))`);
  // «Otra» sin decir cuál no explica nada.
  await knex.raw(`ALTER TABLE commercial.${NOTAS} DROP CONSTRAINT IF EXISTS ${NOTAS}_otra_ck`);
  await knex.raw(`ALTER TABLE commercial.${NOTAS} ADD CONSTRAINT ${NOTAS}_otra_ck
                    CHECK (reason_code IS DISTINCT FROM 'other' OR length(btrim(coalesce(note, ''))) >= 3)`);
  await knex.raw(`ALTER TABLE commercial.${NOTAS} DROP CONSTRAINT IF EXISTS ${NOTAS}_keys_ck`);
  await knex.raw(`ALTER TABLE commercial.${NOTAS} ADD CONSTRAINT ${NOTAS}_keys_ck
                    CHECK (length(btrim(group_key)) BETWEEN 3 AND 120 AND length(btrim(row_key)) BETWEEN 3 AND 120
                           AND (note IS NULL OR length(note) <= 500))`);
  await knex.raw(`CREATE INDEX IF NOT EXISTS ix_${NOTAS}_vigente
                    ON commercial.${NOTAS} (tenant_id, period_id, group_key, row_key, created_at DESC)`);
  await tablaSoloAgregar(knex, NOTAS);

  // ── La llave, repartida (ley 8: sin reparto el módulo no está entregado) ─────────────────────
  const tenant = (await knex.raw(`SELECT id FROM identity.tenants WHERE slug = 'mega_dulces'`)).rows[0]?.id;
  if (!tenant) { console.log('  [RD.C2.5] sin tenant mega_dulces en esta base: no se reparte la llave'); return; }

  const repartir = async (clave, roles) => {
    for (const rol of roles) {
      const r = await knex.raw(
        `UPDATE identity.role_permissions
            SET permissions = permissions || jsonb_build_object(?::text, true), updated_at = now()
          WHERE tenant_id = ? AND role_name = ? AND deleted_at IS NULL AND permissions -> ? IS NULL
          RETURNING role_name`,
        [clave, tenant, rol, clave],
      );
      console.log(`  [RD.C2.5] ${rol} → ${r.rows.length ? clave : `${clave} (ya la tenía, en false explícito o el rol no existe)`}`);
    }
  };
  await repartir(CLAVE, REPARTO);
  await repartir(VER, REPARTO_VER);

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
  console.log(`  [RD.C2.5] ${CLAVE} la alcanzan ${alcance.rows[0]?.personas ?? 0} persona(s) por las tres vías.`);
};

/** Quita la llave sólo donde está en `true`. VER de prevencion se deja: quitarla no es parte de deshacer esto. */
exports.down = async function down(knex) {
  const tenant = (await knex.raw(`SELECT id FROM identity.tenants WHERE slug = 'mega_dulces'`)).rows[0]?.id;
  if (tenant) {
    await knex.raw(
      `UPDATE identity.role_permissions SET permissions = permissions - ?::text, updated_at = now()
        WHERE tenant_id = ? AND (permissions -> ?)::text = 'true'`,
      [CLAVE, tenant, CLAVE],
    );
  }
  await knex.schema.withSchema('commercial').dropTableIfExists(NOTAS);
  await knex.schema.withSchema('commercial').dropTableIfExists(PAREJAS);
};
