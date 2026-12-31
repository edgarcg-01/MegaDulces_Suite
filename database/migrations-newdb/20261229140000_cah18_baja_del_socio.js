/**
 * `[CAH.1.1c]` **La liquidación de quien se da de baja** (Edgar, 2026-12-29).
 *
 * Al darse de baja, el socio deja una liquidación **por entregar** que ve Tesorería. Al entregarla
 * se fijan los importes, que hasta entonces se calculan en vivo (la nómina de su última semana puede
 * llegar después de la baja):
 *
 *   - **su ahorro**, sin intereses (los reparte el cierre entre quienes siguen);
 *   - **lo que se cobra de él para su préstamo**, si debe uno;
 *   - **lo que se le transfiere**, desde la cuenta de la empresa a su cuenta de nómina;
 *   - **lo que falta**: lo descuenta Nóminas del finiquito, y si no alcanza, al aval.
 *
 *   por_entregar → entregado      (Tesorería, con el asiento `retiro_caja_ahorro`)
 *   por_entregar → cancelado      (con motivo; no salió dinero)
 *
 * Y un préstamo que su ahorro cubre completo queda **saldado por la baja**: `settled_withdrawal_id`.
 * Como puede pasar antes de su primer abono, el candado `saldado_ck` acepta esa semana cuando la
 * saldó una baja.
 *
 * ⛔ Lo entregado no se edita ni se borra (ley 3). Sin cifras del negocio: el repo es público.
 */
const TAG = '[cah18_baja_del_socio]';
const W = 'savings_withdrawals';
const L = 'savings_loans';
const ESTADOS = ['por_entregar', 'entregado', 'cancelado'];
const MEDIOS = ['transferencia', 'sin_dinero'];
const lista = (xs) => xs.map((x) => `'${String(x).replace(/'/g, "''")}'`).join(',');

const auditoria = (t, knex) => {
  t.timestamp('created_at', { useTz: true }).notNullable().defaultTo(knex.fn.now());
  t.uuid('created_by');
  t.timestamp('updated_at', { useTz: true }).notNullable().defaultTo(knex.fn.now());
  t.uuid('updated_by');
  t.timestamp('deleted_at', { useTz: true });
  t.uuid('deleted_by');
};

exports.up = async function up(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);
  const ck = async (tabla, nombre, def) => {
    await knex.raw(`ALTER TABLE hr.${tabla} DROP CONSTRAINT IF EXISTS ${tabla}_${nombre}`);
    await knex.raw(`ALTER TABLE hr.${tabla} ADD CONSTRAINT ${tabla}_${nombre} CHECK (${def})`);
  };
  const noVacio = (col) => `${col} IS NOT NULL AND btrim(${col}) <> ''`;

  // ── 1. La liquidación ─────────────────────────────────────────────────────────────────────
  if (!(await knex.schema.withSchema('hr').hasTable(W))) {
    await knex.schema.withSchema('hr').createTable(W, (t) => {
      t.uuid('id').primary().defaultTo(knex.raw('gen_random_uuid()'));
      t.uuid('tenant_id').notNullable();
      t.text('folio').notNullable();
      t.uuid('member_id').notNullable().references('id').inTable('hr.savings_members');
      t.text('employee_code').notNullable();
      t.text('employee_name').notNullable();
      t.date('left_on').notNullable();
      t.text('status').notNullable().defaultTo('por_entregar');
      // Lo que se fija al entregar (centavos, sin impuestos)
      t.bigInteger('savings_minor');
      t.uuid('loan_id').references('id').inTable('hr.savings_loans');
      t.bigInteger('loan_pending_minor');
      t.bigInteger('offset_minor');
      t.bigInteger('payout_minor');
      t.bigInteger('shortfall_minor');
      t.uuid('cashbook_entry_id');
      // La entrega
      t.text('delivery_method');
      t.uuid('transfer_account_id');
      t.text('transfer_reference');
      t.uuid('delivered_by');
      t.timestamp('delivered_at', { useTz: true });
      // La cancelación
      t.uuid('cancelled_by');
      t.timestamp('cancelled_at', { useTz: true });
      t.text('cancel_reason');
      auditoria(t, knex);
    });
  }
  await ck(W, 'folio_ck', noVacio('folio'));
  await ck(W, 'persona_ck', `${noVacio('employee_code')} AND ${noVacio('employee_name')}`);
  await ck(W, 'estado_ck', `status IN (${lista(ESTADOS)})`);
  await ck(W, 'medio_ck', `delivery_method IS NULL OR delivery_method IN (${lista(MEDIOS)})`);
  // Mientras está por entregar, nada está fijado; entregada, todo, y las cuentas cierran.
  await ck(W, 'importes_ck', `CASE WHEN status = 'entregado' THEN
        savings_minor >= 0 AND loan_pending_minor >= 0 AND offset_minor >= 0 AND payout_minor >= 0 AND shortfall_minor >= 0
        AND offset_minor + payout_minor = savings_minor
        AND offset_minor + shortfall_minor = loan_pending_minor
        AND (loan_id IS NOT NULL OR loan_pending_minor = 0)
        AND (payout_minor = 0 OR shortfall_minor = 0)
      ELSE savings_minor IS NULL AND loan_id IS NULL AND loan_pending_minor IS NULL AND offset_minor IS NULL
        AND payout_minor IS NULL AND shortfall_minor IS NULL AND cashbook_entry_id IS NULL END`);
  await ck(W, 'entrega_ck', `CASE WHEN status = 'entregado' THEN
        delivered_by IS NOT NULL AND delivered_at IS NOT NULL AND delivery_method IS NOT NULL
        AND (delivery_method = 'transferencia') = (payout_minor > 0)
        AND ((cashbook_entry_id IS NOT NULL) = (offset_minor + payout_minor > 0))
      ELSE delivered_by IS NULL AND delivered_at IS NULL AND delivery_method IS NULL END`);
  await ck(W, 'transferencia_ck', `(delivery_method IS NOT DISTINCT FROM 'transferencia')
        = (transfer_account_id IS NOT NULL AND ${noVacio('transfer_reference')})
      AND (delivery_method IS NOT DISTINCT FROM 'transferencia' OR (transfer_account_id IS NULL AND transfer_reference IS NULL))`);
  await ck(W, 'cancelado_ck', `(status = 'cancelado') = (cancelled_by IS NOT NULL AND cancelled_at IS NOT NULL AND ${noVacio('cancel_reason')})
      AND (status = 'cancelado' OR (cancelled_by IS NULL AND cancelled_at IS NULL AND cancel_reason IS NULL))`);
  await knex.raw(`CREATE UNIQUE INDEX IF NOT EXISTS ux_${W}_folio ON hr.${W} (tenant_id, folio)`);
  // Una baja de un socio deja UNA liquidación viva.
  await knex.raw(`CREATE UNIQUE INDEX IF NOT EXISTS ux_${W}_baja ON hr.${W} (tenant_id, member_id, left_on) WHERE status <> 'cancelado'`);
  await knex.raw(`CREATE UNIQUE INDEX IF NOT EXISTS ux_${W}_asiento ON hr.${W} (tenant_id, cashbook_entry_id) WHERE cashbook_entry_id IS NOT NULL`);
  await knex.raw(`CREATE INDEX IF NOT EXISTS ix_${W}_estado ON hr.${W} (tenant_id, status)`);
  await knex.raw(`CREATE INDEX IF NOT EXISTS ix_${W}_persona ON hr.${W} (tenant_id, employee_code)`);

  // La máquina de estados, por cualquier camino (ley 3).
  await knex.raw(`
    CREATE OR REPLACE FUNCTION hr.savings_withdrawals_guardia() RETURNS trigger
    LANGUAGE plpgsql AS $fn$
    BEGIN
      IF TG_OP = 'DELETE' THEN
        RAISE EXCEPTION 'cah18: una liquidación no se borra, se cancela (folio %)', OLD.folio;
      END IF;
      IF TG_OP = 'INSERT' THEN
        IF NEW.status <> 'por_entregar' THEN
          RAISE EXCEPTION 'cah18: una liquidación nace por entregar (folio %)', NEW.folio;
        END IF;
        RETURN NEW;
      END IF;
      IF OLD.status IN ('entregado', 'cancelado') AND ROW(NEW.*) IS DISTINCT FROM ROW(OLD.*) THEN
        RAISE EXCEPTION 'cah18: la liquidación % está «%» y ya no cambia', OLD.folio, OLD.status;
      END IF;
      IF (NEW.tenant_id, NEW.folio, NEW.member_id, NEW.employee_code, NEW.left_on, NEW.created_at, NEW.created_by)
           IS DISTINCT FROM (OLD.tenant_id, OLD.folio, OLD.member_id, OLD.employee_code, OLD.left_on, OLD.created_at, OLD.created_by) THEN
        RAISE EXCEPTION 'cah18: de quién es la liquidación % no se edita', OLD.folio;
      END IF;
      IF NEW.status IS DISTINCT FROM OLD.status
         AND (OLD.status, NEW.status) NOT IN (('por_entregar', 'entregado'), ('por_entregar', 'cancelado')) THEN
        RAISE EXCEPTION 'cah18: la liquidación % no pasa de «%» a «%»', OLD.folio, OLD.status, NEW.status;
      END IF;
      NEW.updated_at := now();
      RETURN NEW;
    END
    $fn$`);
  await knex.raw(`DROP TRIGGER IF EXISTS ${W}_guardia ON hr.${W}`);
  await knex.raw(`CREATE TRIGGER ${W}_guardia BEFORE INSERT OR UPDATE OR DELETE ON hr.${W}
                    FOR EACH ROW EXECUTE FUNCTION hr.savings_withdrawals_guardia()`);

  // ── 2. Un préstamo que su ahorro cubre queda saldado por la baja ──────────────────────────
  if (!(await knex.schema.withSchema('hr').hasColumn(L, 'settled_withdrawal_id'))) {
    await knex.schema.withSchema('hr').alterTable(L, (t) => {
      t.uuid('settled_withdrawal_id').references('id').inTable(`hr.${W}`);
    });
  }
  await ck(L, 'saldado_ck', `status <> 'saldado' OR (settled_by IS NOT NULL AND settled_at IS NOT NULL
      AND settled_week IS NOT NULL AND extract(isodow FROM settled_week) = 6
      AND (settled_week >= first_payment_on OR settled_withdrawal_id IS NOT NULL))`);
  await ck(L, 'saldado_por_baja_ck', `settled_withdrawal_id IS NULL OR status = 'saldado'`);

  // ── 3. Nace vacía (corre como postgres, que salta RLS: cuenta TODOS los tenants) ──────────
  const { rows: [c] } = await knex.raw(`SELECT count(*)::int AS n FROM hr.${W}`);
  if (c.n !== 0) throw new Error(`${TAG} hr.${W} nace con ${c.n} fila(s) y se esperaban 0`);

  // ── 4. Aislamiento por tenant y permisos (ley 8) ──────────────────────────────────────────
  await knex.raw(`ALTER TABLE hr.${W} ENABLE ROW LEVEL SECURITY`);
  await knex.raw(`ALTER TABLE hr.${W} FORCE ROW LEVEL SECURITY`);
  await knex.raw(`DROP POLICY IF EXISTS ${W}_tenant ON hr.${W}`);
  await knex.raw(`CREATE POLICY ${W}_tenant ON hr.${W}
                    USING (tenant_id = current_tenant_id()) WITH CHECK (tenant_id = current_tenant_id())`);
  await knex.raw(`REVOKE ALL ON hr.${W} FROM app_runtime`);
  await knex.raw(`GRANT SELECT, INSERT, UPDATE ON hr.${W} TO app_runtime`);
  await knex.raw(`GRANT SELECT ON hr.${W} TO dev_ro`);
  console.log(`${TAG} hr.${W} creada, vacía, con RLS; savings_loans acepta saldarse por una baja`);
};

exports.down = async function down(knex) {
  if (await knex.schema.withSchema('hr').hasTable(W)) {
    const { rows: [c] } = await knex.raw(`SELECT count(*)::int AS n FROM hr.${W}`);
    if (c.n > 0) throw new Error(`${TAG} hr.${W} tiene ${c.n} fila(s): una liquidación no se borra, se cancela`);
  }
  const { rows: [s] } = await knex.raw(
    `SELECT count(*)::int AS n FROM information_schema.columns
      WHERE table_schema = 'hr' AND table_name = '${L}' AND column_name = 'settled_withdrawal_id'`);
  if (s.n) {
    const { rows: [u] } = await knex.raw(`SELECT count(*)::int AS n FROM hr.${L} WHERE settled_withdrawal_id IS NOT NULL`);
    if (u.n > 0) throw new Error(`${TAG} hay ${u.n} préstamo(s) saldados por una baja: no se deshace`);
    await knex.raw(`ALTER TABLE hr.${L} DROP CONSTRAINT IF EXISTS ${L}_saldado_por_baja_ck`);
    await knex.raw(`ALTER TABLE hr.${L} DROP CONSTRAINT IF EXISTS ${L}_saldado_ck`);
    await knex.raw(`ALTER TABLE hr.${L} ADD CONSTRAINT ${L}_saldado_ck CHECK (status <> 'saldado' OR (settled_by IS NOT NULL AND settled_at IS NOT NULL
      AND settled_week IS NOT NULL AND extract(isodow FROM settled_week) = 6 AND settled_week >= first_payment_on))`);
    await knex.raw(`ALTER TABLE hr.${L} DROP COLUMN settled_withdrawal_id`);
  }
  await knex.raw(`DROP TABLE IF EXISTS hr.${W}`);
  await knex.raw('DROP FUNCTION IF EXISTS hr.savings_withdrawals_guardia()');
};
