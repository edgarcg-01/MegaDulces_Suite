'use strict';
/**
 * `[RD.C1.6]` — **La revisión de Prevención antes de que Dirección autorice.** Cuarta rebanada del paso
 * de pago (`FASE_RD_CIERRE.md`). Medido el 2026-12-19: quien usa Comisiones es Prevención, el día de
 * pago, y su revisión no dejaba rastro en el sistema; Dirección podía aprobar una catorcena que nadie
 * había mirado.
 *
 * ── El acto ─────────────────────────────────────────────────────────────────────────────────
 * Prevención da su **visto bueno** a la corrida de una catorcena, o la **devuelve** diciendo por qué.
 * Es una fila por acto, atada a la corrida (`run_id`), con el total que se revisó.
 *
 * ── Sin llave foránea a la corrida, a propósito ─────────────────────────────────────────────
 * Recalcular una catorcena BORRA la corrida y crea otra (`persistRun` con `replace`). Con FK, el
 * recálculo fallaría; con `ON DELETE CASCADE`, la revisión desaparecería del libro. Sin FK, la
 * revisión queda en la historia y **no vale para la corrida nueva**, que es lo correcto: lo que
 * Prevención revisó ya no es lo que se va a aprobar. La catorcena sí lleva FK.
 *
 * ── El candado vive en la base (ley 16) ─────────────────────────────────────────────────────
 * `commercial.tg_commission_run_requiere_visto_bueno` frena el paso a `aprobado` si la última revisión
 * de ESA corrida no es un visto bueno, o si quien aprueba es quien revisó. Va en la base y no sólo en
 * el servicio porque así no lo salta ningún camino que escriba el estado. El servicio traduce el
 * error (`RD_REVISION:`) a un 409 con el mismo texto.
 *
 * ── Sólo se agrega (ley 3) y repetir no duplica (ley 6) ────────────────────────────────────
 * La app tiene SELECT e INSERT y nada más ([[reference_tabla_nueva_en_commercial_nace_editable_por_la_app]]).
 * Cada acto trae su `idempotency_key`.
 *
 * ── La llave (ley 8) ────────────────────────────────────────────────────────────────────────
 * `COMMERCIAL_COMMISSIONS_REVISAR`, a **prevencion** y **prevencion_auxiliar**. No a dirección: quien
 * autoriza no revisa su propia autorización. Las personas tienen que volver a entrar (el JWT trae los
 * permisos).
 *
 * Idempotente.
 *
 * @param { import("knex").Knex } knex
 */

const TABLA = 'commission_run_reviews';
const CLAVE = 'COMMERCIAL_COMMISSIONS_REVISAR';
const REPARTO = ['prevencion', 'prevencion_auxiliar'];
// ⛔ La misma lista que `VEREDICTOS` en commission-revision.service.ts; la prueba las cruza.
const VEREDICTOS = ['visto_bueno', 'devuelta'];
const lista = (xs) => xs.map((x) => `'${x}'`).join(', ');

exports.up = async function up(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);

  if (!(await knex.schema.withSchema('commercial').hasTable(TABLA))) {
    await knex.schema.withSchema('commercial').createTable(TABLA, (t) => {
      t.uuid('id').primary().defaultTo(knex.raw('gen_random_uuid()'));
      t.uuid('tenant_id').notNullable();
      t.uuid('period_id').notNullable().references('id').inTable('commercial.commission_periods');
      // Sin FK: ver la cabecera. La corrida puede desaparecer al recalcular; la revisión, no.
      t.uuid('run_id').notNullable();
      t.text('verdict').notNullable();
      t.text('note');
      // Lo que se revisó, sin impuestos (una comisión no lleva IVA): el total tras nómina y el neto.
      t.decimal('total_a_pagar', 14, 2);
      t.decimal('total_neto', 14, 2);
      t.uuid('idempotency_key').notNullable();
      t.timestamp('created_at', { useTz: true }).notNullable().defaultTo(knex.fn.now());
      t.uuid('created_by').notNullable();
    });
  }
  await knex.raw(`ALTER TABLE commercial.${TABLA} DROP CONSTRAINT IF EXISTS ${TABLA}_verdict_ck`);
  await knex.raw(`ALTER TABLE commercial.${TABLA} ADD CONSTRAINT ${TABLA}_verdict_ck
                    CHECK (verdict IN (${lista(VEREDICTOS)}))`);
  // Devolver sin decir por qué no le dice a nadie qué arreglar.
  await knex.raw(`ALTER TABLE commercial.${TABLA} DROP CONSTRAINT IF EXISTS ${TABLA}_motivo_ck`);
  await knex.raw(`ALTER TABLE commercial.${TABLA} ADD CONSTRAINT ${TABLA}_motivo_ck
                    CHECK ((verdict <> 'devuelta' OR length(btrim(coalesce(note, ''))) >= 5)
                           AND (note IS NULL OR length(note) <= 1000))`);
  await knex.raw(`CREATE INDEX IF NOT EXISTS ix_${TABLA}_vigente
                    ON commercial.${TABLA} (tenant_id, run_id, created_at DESC)`);
  await knex.raw(`CREATE INDEX IF NOT EXISTS ix_${TABLA}_periodo
                    ON commercial.${TABLA} (tenant_id, period_id, created_at DESC)`);
  await knex.raw(`CREATE UNIQUE INDEX IF NOT EXISTS ux_${TABLA}_idem
                    ON commercial.${TABLA} (tenant_id, idempotency_key)`);

  await knex.raw(`ALTER TABLE commercial.${TABLA} ENABLE ROW LEVEL SECURITY`);
  await knex.raw(`ALTER TABLE commercial.${TABLA} FORCE ROW LEVEL SECURITY`);
  await knex.raw(`DROP POLICY IF EXISTS ${TABLA}_tenant ON commercial.${TABLA}`);
  await knex.raw(`CREATE POLICY ${TABLA}_tenant ON commercial.${TABLA}
                    USING (tenant_id = current_tenant_id())
                    WITH CHECK (tenant_id = current_tenant_id())`);
  await knex.raw(`GRANT SELECT, INSERT ON commercial.${TABLA} TO app_runtime`);
  await knex.raw(`REVOKE UPDATE, DELETE, TRUNCATE ON commercial.${TABLA} FROM app_runtime`);
  const p = await knex.raw(
    `SELECT has_table_privilege('app_runtime', 'commercial.${TABLA}', 'UPDATE') AS u,
            has_table_privilege('app_runtime', 'commercial.${TABLA}', 'DELETE') AS d`,
  );
  if (p.rows[0].u || p.rows[0].d) throw new Error(`[RD.C1.6] app_runtime conserva UPDATE o DELETE sobre ${TABLA}`);

  // ── El candado ──────────────────────────────────────────────────────────────────────────
  // SECURITY INVOKER (por omisión): lee las revisiones con el tenant de la sesión, igual que la app.
  await knex.raw(`
    CREATE OR REPLACE FUNCTION commercial.tg_commission_run_requiere_visto_bueno()
    RETURNS trigger LANGUAGE plpgsql
    SET search_path = pg_catalog, commercial
    AS $fn$
    DECLARE
      v_verdict text;
      v_por uuid;
    BEGIN
      IF NEW.status IS DISTINCT FROM 'aprobado' OR OLD.status IS NOT DISTINCT FROM 'aprobado' THEN
        RETURN NEW;
      END IF;
      SELECT r.verdict, r.created_by INTO v_verdict, v_por
        FROM commercial.${TABLA} r
       WHERE r.tenant_id = NEW.tenant_id AND r.run_id = NEW.id
       ORDER BY r.created_at DESC, r.id DESC
       LIMIT 1;
      IF v_verdict IS NULL THEN
        RAISE EXCEPTION 'RD_REVISION: Prevención no ha revisado esta corrida. Se aprueba después de su visto bueno.';
      END IF;
      IF v_verdict <> 'visto_bueno' THEN
        RAISE EXCEPTION 'RD_REVISION: Prevención devolvió esta corrida. Se aprueba cuando vuelva a darle su visto bueno.';
      END IF;
      IF NEW.approved_by IS NOT NULL AND NEW.approved_by = v_por THEN
        RAISE EXCEPTION 'RD_REVISION: Tú diste el visto bueno a esta corrida: la aprueba otra persona de Dirección.';
      END IF;
      RETURN NEW;
    END
    $fn$`);
  await knex.raw(`DROP TRIGGER IF EXISTS tg_commission_run_requiere_visto_bueno ON commercial.commission_runs`);
  await knex.raw(`CREATE TRIGGER tg_commission_run_requiere_visto_bueno
                    BEFORE UPDATE OF status ON commercial.commission_runs
                    FOR EACH ROW EXECUTE FUNCTION commercial.tg_commission_run_requiere_visto_bueno()`);

  // ── La llave, repartida (ley 8) ─────────────────────────────────────────────────────────
  const tenant = (await knex.raw(`SELECT id FROM identity.tenants WHERE slug = 'mega_dulces'`)).rows[0]?.id;
  if (!tenant) { console.log('  [RD.C1.6] sin tenant mega_dulces en esta base: no se reparte la llave'); return; }

  for (const rol of REPARTO) {
    const r = await knex.raw(
      `UPDATE identity.role_permissions
          SET permissions = permissions || jsonb_build_object(?::text, true), updated_at = now()
        WHERE tenant_id = ? AND role_name = ? AND deleted_at IS NULL AND permissions -> ? IS NULL
        RETURNING role_name`,
      [CLAVE, tenant, rol, CLAVE],
    );
    console.log(`  [RD.C1.6] ${rol} → ${r.rows.length ? CLAVE : `${CLAVE} (ya la tenía, en false explícito o el rol no existe)`}`);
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
  console.log(`  [RD.C1.6] ${CLAVE} la alcanzan ${alcance.rows[0]?.personas ?? 0} persona(s) por las tres vías.`);
};

exports.down = async function down(knex) {
  await knex.raw(`DROP TRIGGER IF EXISTS tg_commission_run_requiere_visto_bueno ON commercial.commission_runs`);
  await knex.raw(`DROP FUNCTION IF EXISTS commercial.tg_commission_run_requiere_visto_bueno()`);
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
