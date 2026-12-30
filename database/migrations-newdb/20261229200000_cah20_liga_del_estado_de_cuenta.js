/**
 * `[CAH.1.6]` **La liga del estado de cuenta del ahorrador** (Edgar, 2026-12-29).
 *
 * El socio ve su estado de cuenta en su teléfono, sin cuenta en la Suite (no hay liga entre un usuario y
 * su número de empleado). Servicios al Personal le genera una liga personal de SÓLO LECTURA desde Socios
 * y se la da por QR o WhatsApp; vence a los 30 días y se puede revocar. Es el mismo régimen que «Mi
 * semana» (`hr.attendance_sign_links`): el token NO se guarda, sólo su huella sha256.
 *
 *   viva → revocada   (a mano con motivo, o al generar otra: «reemplazada»)
 *   viva → vencida    (por el reloj: `expires_at`; no es un cambio de fila)
 *
 * Una sola liga viva por persona. Abrirla no cambia nada del dinero: sólo cuenta las veces.
 * ⛔ Nada se borra (ley 3). Sin cifras del negocio: el repo es público.
 */
const TAG = '[cah20_liga_del_estado_de_cuenta]';
const T = 'savings_statement_links';

exports.up = async function up(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);

  if (!(await knex.schema.withSchema('hr').hasTable(T))) {
    await knex.schema.withSchema('hr').createTable(T, (t) => {
      t.uuid('id').primary().defaultTo(knex.raw('gen_random_uuid()'));
      t.uuid('tenant_id').notNullable();
      t.uuid('member_id').notNullable().references('id').inTable('hr.savings_members');
      t.text('employee_code').notNullable();
      t.text('token_sha256').notNullable();          // el token NO se guarda: sólo su huella
      t.timestamp('expires_at', { useTz: true }).notNullable();
      t.timestamp('revoked_at', { useTz: true });
      t.uuid('revoked_by');
      t.text('revoke_reason');
      t.integer('opened_count').notNullable().defaultTo(0);
      t.timestamp('last_opened_at', { useTz: true });
      t.timestamp('created_at', { useTz: true }).notNullable().defaultTo(knex.fn.now());
      t.uuid('created_by').notNullable();
      t.timestamp('updated_at', { useTz: true }).notNullable().defaultTo(knex.fn.now());
      t.uuid('updated_by');
      t.timestamp('deleted_at', { useTz: true });
      t.uuid('deleted_by');
    });
  }
  const ck = async (nombre, def) => {
    await knex.raw(`ALTER TABLE hr.${T} DROP CONSTRAINT IF EXISTS ${T}_${nombre}`);
    await knex.raw(`ALTER TABLE hr.${T} ADD CONSTRAINT ${T}_${nombre} CHECK (${def})`);
  };
  await ck('huella_ck', `token_sha256 ~ '^[0-9a-f]{64}$'`);
  await ck('empleado_ck', `btrim(employee_code) <> ''`);
  await ck('vence_ck', `expires_at > created_at AND expires_at <= created_at + interval '31 days'`);
  await ck('revocada_ck', `(revoked_at IS NULL AND revoked_by IS NULL AND revoke_reason IS NULL)
    OR (revoked_at IS NOT NULL AND revoked_by IS NOT NULL AND revoke_reason IS NOT NULL AND btrim(revoke_reason) <> '')`);
  await ck('abierta_ck', `opened_count >= 0 AND (opened_count = 0) = (last_opened_at IS NULL)`);
  await ck('sin_borrar_ck', `deleted_at IS NULL AND deleted_by IS NULL`);

  await knex.raw(`CREATE UNIQUE INDEX IF NOT EXISTS ux_${T}_huella ON hr.${T} (token_sha256)`);
  // Una sola liga viva por persona: generar otra revoca la anterior en la misma transacción.
  await knex.raw(`CREATE UNIQUE INDEX IF NOT EXISTS ux_${T}_viva ON hr.${T} (tenant_id, employee_code) WHERE revoked_at IS NULL`);
  await knex.raw(`CREATE INDEX IF NOT EXISTS ix_${T}_socio ON hr.${T} (tenant_id, member_id)`);

  // La guardia: no se borra; lo que identifica a la liga no cambia; revocar no se deshace.
  await knex.raw(`
    CREATE OR REPLACE FUNCTION hr.${T}_guardia() RETURNS trigger LANGUAGE plpgsql AS $$
    BEGIN
      IF TG_OP = 'DELETE' THEN
        RAISE EXCEPTION 'cah20: una liga del estado de cuenta no se borra, se revoca' USING ERRCODE = 'check_violation';
      END IF;
      IF TG_OP = 'INSERT' THEN
        IF NEW.revoked_at IS NOT NULL OR NEW.opened_count <> 0 THEN
          RAISE EXCEPTION 'cah20: la liga nace viva y sin abrir' USING ERRCODE = 'check_violation';
        END IF;
        RETURN NEW;
      END IF;
      IF NEW.tenant_id IS DISTINCT FROM OLD.tenant_id OR NEW.member_id IS DISTINCT FROM OLD.member_id
         OR NEW.employee_code IS DISTINCT FROM OLD.employee_code OR NEW.token_sha256 IS DISTINCT FROM OLD.token_sha256
         OR NEW.expires_at IS DISTINCT FROM OLD.expires_at OR NEW.created_at IS DISTINCT FROM OLD.created_at
         OR NEW.created_by IS DISTINCT FROM OLD.created_by THEN
        RAISE EXCEPTION 'cah20: lo que identifica a la liga no cambia' USING ERRCODE = 'check_violation';
      END IF;
      IF OLD.revoked_at IS NOT NULL AND (NEW.revoked_at IS DISTINCT FROM OLD.revoked_at
         OR NEW.revoked_by IS DISTINCT FROM OLD.revoked_by OR NEW.revoke_reason IS DISTINCT FROM OLD.revoke_reason) THEN
        RAISE EXCEPTION 'cah20: una liga revocada no se vuelve a abrir' USING ERRCODE = 'check_violation';
      END IF;
      IF NEW.opened_count < OLD.opened_count THEN
        RAISE EXCEPTION 'cah20: las veces que se abrió no bajan' USING ERRCODE = 'check_violation';
      END IF;
      RETURN NEW;
    END $$`);
  await knex.raw(`DROP TRIGGER IF EXISTS ${T}_guardia ON hr.${T}`);
  await knex.raw(`CREATE TRIGGER ${T}_guardia BEFORE INSERT OR UPDATE OR DELETE ON hr.${T}
                    FOR EACH ROW EXECUTE FUNCTION hr.${T}_guardia()`);

  // Nace vacía (corre como postgres, que salta RLS: cuenta TODOS los tenants)
  const { rows: [c] } = await knex.raw(`SELECT count(*)::int AS n FROM hr.${T}`);
  if (c.n !== 0) throw new Error(`${TAG} hr.${T} nace con ${c.n} fila(s) y se esperaban 0`);

  // Aislamiento por tenant y permisos (ley 8)
  await knex.raw(`ALTER TABLE hr.${T} ENABLE ROW LEVEL SECURITY`);
  await knex.raw(`ALTER TABLE hr.${T} FORCE ROW LEVEL SECURITY`);
  await knex.raw(`DROP POLICY IF EXISTS ${T}_tenant ON hr.${T}`);
  await knex.raw(`CREATE POLICY ${T}_tenant ON hr.${T}
                    USING (tenant_id = current_tenant_id()) WITH CHECK (tenant_id = current_tenant_id())`);
  await knex.raw(`REVOKE ALL ON hr.${T} FROM app_runtime`);
  await knex.raw(`GRANT SELECT, INSERT, UPDATE ON hr.${T} TO app_runtime`);
  await knex.raw(`GRANT SELECT ON hr.${T} TO dev_ro`);
  console.log(`${TAG} hr.${T} creada, vacía, con RLS`);
};

exports.down = async function down(knex) {
  if (await knex.schema.withSchema('hr').hasTable(T)) {
    const { rows: [c] } = await knex.raw(`SELECT count(*)::int AS n FROM hr.${T}`);
    if (c.n > 0) throw new Error(`${TAG} hr.${T} tiene ${c.n} fila(s): una liga no se borra, se revoca`);
  }
  await knex.raw(`DROP TABLE IF EXISTS hr.${T}`);
  await knex.raw(`DROP FUNCTION IF EXISTS hr.${T}_guardia()`);
};
