/**
 * `[CAH.1.5]` **El cierre del ciclo de la caja de ahorro** (Edgar, 2026-12-29).
 *
 * Una vez al año el fondo se reparte entero. Lo que se reparte lo manda el banco: Finanzas captura el
 * saldo del estado de cuenta del fondo al corte y la Suite calcula el rendimiento, la parte de cada
 * socio (a prorrata de lo ahorrado) y lo que se le entrega. El fondo regresa el total a la cuenta de
 * la empresa en UNA transferencia, y Tesorería transfiere a cada socio.
 *
 *   por_autorizar → autorizado   (Finanzas, otra persona: se fija el reparto y se asienta)
 *   por_autorizar → cancelado    (con motivo)
 *   autorizado    → regresado    (Tesorería registra la transferencia de regreso del fondo)
 *   regresado     → entregado    (cuando el último socio recibió lo suyo)
 *
 * Y cada socio tiene su renglón: por_entregar → entregado. Un préstamo que su ahorro y su parte cubren
 * queda saldado por el cierre (`settled_closing_line_id`).
 *
 * ⛔ Lo autorizado no se edita ni se borra (ley 3). Sin cifras del negocio: el repo es público.
 */
const TAG = '[cah19_cierre_de_ciclo]';
const C = 'savings_closings';
const R = 'savings_closing_lines';
const L = 'savings_loans';
const ESTADOS = ['por_autorizar', 'autorizado', 'regresado', 'entregado', 'cancelado'];
const ESTADOS_RENGLON = ['por_entregar', 'entregado'];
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

  // ── 1. El cierre ──────────────────────────────────────────────────────────────────────────
  if (!(await knex.schema.withSchema('hr').hasTable(C))) {
    await knex.schema.withSchema('hr').createTable(C, (t) => {
      t.uuid('id').primary().defaultTo(knex.raw('gen_random_uuid()'));
      t.uuid('tenant_id').notNullable();
      t.text('folio').notNullable();
      t.uuid('cycle_id').notNullable().references('id').inTable('hr.savings_cycles');
      t.text('status').notNullable().defaultTo('por_autorizar');
      // Lo que captura Finanzas: el saldo del estado de cuenta del fondo al corte (centavos)
      t.bigInteger('bank_balance_minor').notNullable();
      t.date('bank_statement_on').notNullable();
      t.text('bank_statement_ref').notNullable();
      // Lo que calcula la Suite al abrir (y vuelve a calcular, igual, al autorizar)
      t.bigInteger('savings_minor').notNullable();
      t.bigInteger('retained_minor').notNullable();
      t.bigInteger('fund_debt_minor').notNullable();
      t.bigInteger('not_distributable_minor').notNullable();
      t.bigInteger('yield_minor').notNullable();
      t.bigInteger('explained_minor').notNullable();
      t.bigInteger('payout_minor').notNullable();
      t.bigInteger('offset_minor').notNullable();
      t.bigInteger('return_minor').notNullable();
      t.integer('members').notNullable();
      // La autorización
      t.uuid('authorized_by');
      t.timestamp('authorized_at', { useTz: true });
      t.uuid('yield_entry_id');
      // El regreso del fondo
      t.uuid('return_account_id');
      t.text('return_reference');
      t.uuid('return_entry_id');
      t.uuid('returned_by');
      t.timestamp('returned_at', { useTz: true });
      t.timestamp('finished_at', { useTz: true });
      // La cancelación
      t.uuid('cancelled_by');
      t.timestamp('cancelled_at', { useTz: true });
      t.text('cancel_reason');
      auditoria(t, knex);
    });
  }
  await ck(C, 'folio_ck', noVacio('folio'));
  await ck(C, 'estado_ck', `status IN (${lista(ESTADOS)})`);
  await ck(C, 'banco_ck', `bank_balance_minor >= 0 AND ${noVacio('bank_statement_ref')}`);
  // Cada peso, una explicación: lo que se entrega más lo cobrado es lo ahorrado más el rendimiento, y
  // lo que regresa el fondo es lo que se entrega más lo que le debe a la empresa menos lo que ella retuvo.
  await ck(C, 'importes_ck', `savings_minor >= 0 AND retained_minor >= 0 AND fund_debt_minor >= 0
      AND not_distributable_minor >= 0 AND yield_minor >= 0 AND explained_minor >= 0
      AND payout_minor >= 0 AND offset_minor >= 0 AND return_minor >= 0 AND members > 0
      AND payout_minor + offset_minor = savings_minor + yield_minor
      AND return_minor = payout_minor + fund_debt_minor - retained_minor`);
  await ck(C, 'autorizado_ck', `(status IN ('autorizado', 'regresado', 'entregado'))
        = (authorized_by IS NOT NULL AND authorized_at IS NOT NULL)
      AND (yield_entry_id IS NULL OR authorized_by IS NOT NULL)
      AND (status NOT IN ('autorizado', 'regresado', 'entregado') OR yield_minor = 0 OR yield_entry_id IS NOT NULL)
      AND (authorized_by IS NULL OR authorized_by IS DISTINCT FROM created_by)`);
  await ck(C, 'regreso_ck', `(status IN ('regresado', 'entregado'))
        = (returned_by IS NOT NULL AND returned_at IS NOT NULL)
      AND (returned_by IS NULL OR return_minor = 0
           OR (return_account_id IS NOT NULL AND ${noVacio('return_reference')} AND return_entry_id IS NOT NULL))`);
  await ck(C, 'terminado_ck', `(status = 'entregado') = (finished_at IS NOT NULL)`);
  await ck(C, 'cancelado_ck', `(status = 'cancelado') = (cancelled_by IS NOT NULL AND cancelled_at IS NOT NULL AND ${noVacio('cancel_reason')})
      AND (status = 'cancelado' OR (cancelled_by IS NULL AND cancelled_at IS NULL AND cancel_reason IS NULL))`);
  await knex.raw(`CREATE UNIQUE INDEX IF NOT EXISTS ux_${C}_folio ON hr.${C} (tenant_id, folio)`);
  // Un ciclo se cierra UNA vez.
  await knex.raw(`CREATE UNIQUE INDEX IF NOT EXISTS ux_${C}_ciclo ON hr.${C} (tenant_id, cycle_id) WHERE status <> 'cancelado'`);

  await knex.raw(`
    CREATE OR REPLACE FUNCTION hr.savings_closings_guardia() RETURNS trigger
    LANGUAGE plpgsql AS $fn$
    BEGIN
      IF TG_OP = 'DELETE' THEN
        RAISE EXCEPTION 'cah19: un cierre no se borra, se cancela (folio %)', OLD.folio;
      END IF;
      IF TG_OP = 'INSERT' THEN
        IF NEW.status <> 'por_autorizar' THEN
          RAISE EXCEPTION 'cah19: un cierre nace por autorizar (folio %)', NEW.folio;
        END IF;
        RETURN NEW;
      END IF;
      IF OLD.status IN ('entregado', 'cancelado') AND ROW(NEW.*) IS DISTINCT FROM ROW(OLD.*) THEN
        RAISE EXCEPTION 'cah19: el cierre % está «%» y ya no cambia', OLD.folio, OLD.status;
      END IF;
      IF (NEW.tenant_id, NEW.folio, NEW.cycle_id, NEW.created_at, NEW.created_by, NEW.bank_balance_minor, NEW.bank_statement_on,
          NEW.bank_statement_ref, NEW.savings_minor, NEW.retained_minor, NEW.fund_debt_minor, NEW.not_distributable_minor,
          NEW.yield_minor, NEW.explained_minor, NEW.payout_minor, NEW.offset_minor, NEW.return_minor, NEW.members)
         IS DISTINCT FROM
         (OLD.tenant_id, OLD.folio, OLD.cycle_id, OLD.created_at, OLD.created_by, OLD.bank_balance_minor, OLD.bank_statement_on,
          OLD.bank_statement_ref, OLD.savings_minor, OLD.retained_minor, OLD.fund_debt_minor, OLD.not_distributable_minor,
          OLD.yield_minor, OLD.explained_minor, OLD.payout_minor, OLD.offset_minor, OLD.return_minor, OLD.members) THEN
        RAISE EXCEPTION 'cah19: lo capturado y lo calculado del cierre % no se edita: se cancela y se abre otro', OLD.folio;
      END IF;
      IF OLD.status <> 'por_autorizar' AND (NEW.authorized_by, NEW.authorized_at, NEW.yield_entry_id)
           IS DISTINCT FROM (OLD.authorized_by, OLD.authorized_at, OLD.yield_entry_id) THEN
        RAISE EXCEPTION 'cah19: la autorización del cierre % no se edita', OLD.folio;
      END IF;
      IF OLD.status IN ('regresado', 'entregado') AND (NEW.return_account_id, NEW.return_reference, NEW.return_entry_id, NEW.returned_by, NEW.returned_at)
           IS DISTINCT FROM (OLD.return_account_id, OLD.return_reference, OLD.return_entry_id, OLD.returned_by, OLD.returned_at) THEN
        RAISE EXCEPTION 'cah19: el regreso del fondo del cierre % no se edita', OLD.folio;
      END IF;
      IF NEW.status IS DISTINCT FROM OLD.status
         AND (OLD.status, NEW.status) NOT IN (('por_autorizar', 'autorizado'), ('por_autorizar', 'cancelado'),
                                              ('autorizado', 'regresado'), ('regresado', 'entregado')) THEN
        RAISE EXCEPTION 'cah19: el cierre % no pasa de «%» a «%»', OLD.folio, OLD.status, NEW.status;
      END IF;
      IF NEW.status = 'entregado' AND OLD.status <> 'entregado'
         AND EXISTS (SELECT 1 FROM hr.savings_closing_lines r WHERE r.closing_id = NEW.id AND r.status <> 'entregado') THEN
        RAISE EXCEPTION 'cah19: el cierre % todavía tiene socios por entregar', OLD.folio;
      END IF;
      NEW.updated_at := now();
      RETURN NEW;
    END
    $fn$`);
  await knex.raw(`DROP TRIGGER IF EXISTS ${C}_guardia ON hr.${C}`);

  // ── 2. Lo de cada socio ─────────────────────────────────────────────────────────────────────
  if (!(await knex.schema.withSchema('hr').hasTable(R))) {
    await knex.schema.withSchema('hr').createTable(R, (t) => {
      t.uuid('id').primary().defaultTo(knex.raw('gen_random_uuid()'));
      t.uuid('tenant_id').notNullable();
      t.uuid('closing_id').notNullable().references('id').inTable(`hr.${C}`);
      t.uuid('member_id').notNullable().references('id').inTable('hr.savings_members');
      t.text('employee_code').notNullable();
      t.text('employee_name').notNullable();
      t.text('status').notNullable().defaultTo('por_entregar');
      t.bigInteger('savings_minor').notNullable();
      t.bigInteger('share_minor').notNullable();
      t.uuid('loan_id').references('id').inTable('hr.savings_loans');
      t.bigInteger('loan_pending_minor').notNullable();
      t.bigInteger('offset_minor').notNullable();
      t.bigInteger('payout_minor').notNullable();
      t.bigInteger('shortfall_minor').notNullable();
      t.text('delivery_method');
      t.uuid('transfer_account_id');
      t.text('transfer_reference');
      t.uuid('cashbook_entry_id');
      t.uuid('delivered_by');
      t.timestamp('delivered_at', { useTz: true });
      auditoria(t, knex);
    });
  }
  await ck(R, 'persona_ck', `${noVacio('employee_code')} AND ${noVacio('employee_name')}`);
  await ck(R, 'estado_ck', `status IN (${lista(ESTADOS_RENGLON)})`);
  await ck(R, 'medio_ck', `delivery_method IS NULL OR delivery_method IN (${lista(MEDIOS)})`);
  await ck(R, 'importes_ck', `savings_minor >= 0 AND share_minor >= 0 AND loan_pending_minor >= 0 AND offset_minor >= 0
      AND payout_minor >= 0 AND shortfall_minor >= 0
      AND offset_minor + payout_minor = savings_minor + share_minor
      AND offset_minor + shortfall_minor = loan_pending_minor
      AND (loan_id IS NOT NULL OR loan_pending_minor = 0)
      AND (payout_minor = 0 OR shortfall_minor = 0)`);
  await ck(R, 'entrega_ck', `CASE WHEN status = 'entregado' THEN
        delivered_by IS NOT NULL AND delivered_at IS NOT NULL AND delivery_method IS NOT NULL
        AND (delivery_method = 'transferencia') = (payout_minor > 0)
        AND ((cashbook_entry_id IS NOT NULL) = (offset_minor + payout_minor > 0))
      ELSE delivered_by IS NULL AND delivered_at IS NULL AND delivery_method IS NULL AND cashbook_entry_id IS NULL END`);
  await ck(R, 'transferencia_ck', `(delivery_method IS NOT DISTINCT FROM 'transferencia')
        = (transfer_account_id IS NOT NULL AND ${noVacio('transfer_reference')})
      AND (delivery_method IS NOT DISTINCT FROM 'transferencia' OR (transfer_account_id IS NULL AND transfer_reference IS NULL))`);
  await knex.raw(`CREATE UNIQUE INDEX IF NOT EXISTS ux_${R}_socio ON hr.${R} (tenant_id, closing_id, member_id)`);
  await knex.raw(`CREATE UNIQUE INDEX IF NOT EXISTS ux_${R}_asiento ON hr.${R} (tenant_id, cashbook_entry_id) WHERE cashbook_entry_id IS NOT NULL`);
  await knex.raw(`CREATE INDEX IF NOT EXISTS ix_${R}_persona ON hr.${R} (tenant_id, employee_code)`);

  await knex.raw(`
    CREATE OR REPLACE FUNCTION hr.savings_closing_lines_guardia() RETURNS trigger
    LANGUAGE plpgsql AS $fn$
    DECLARE v_estado text;
    BEGIN
      IF TG_OP = 'DELETE' THEN
        RAISE EXCEPTION 'cah19: lo de un socio en el cierre no se borra (%)', OLD.employee_code;
      END IF;
      SELECT status INTO v_estado FROM hr.savings_closings WHERE id = NEW.closing_id;
      IF TG_OP = 'INSERT' THEN
        IF NEW.status <> 'por_entregar' THEN
          RAISE EXCEPTION 'cah19: lo de un socio nace por entregar (%)', NEW.employee_code;
        END IF;
        IF v_estado IS DISTINCT FROM 'por_autorizar' THEN
          RAISE EXCEPTION 'cah19: el reparto se fija sólo al autorizar (el cierre está «%»)', v_estado;
        END IF;
        RETURN NEW;
      END IF;
      IF OLD.status = 'entregado' AND ROW(NEW.*) IS DISTINCT FROM ROW(OLD.*) THEN
        RAISE EXCEPTION 'cah19: lo de % ya se entregó y no cambia', OLD.employee_code;
      END IF;
      IF (NEW.tenant_id, NEW.closing_id, NEW.member_id, NEW.employee_code, NEW.savings_minor, NEW.share_minor, NEW.loan_id,
          NEW.loan_pending_minor, NEW.offset_minor, NEW.payout_minor, NEW.shortfall_minor, NEW.created_at, NEW.created_by)
         IS DISTINCT FROM
         (OLD.tenant_id, OLD.closing_id, OLD.member_id, OLD.employee_code, OLD.savings_minor, OLD.share_minor, OLD.loan_id,
          OLD.loan_pending_minor, OLD.offset_minor, OLD.payout_minor, OLD.shortfall_minor, OLD.created_at, OLD.created_by) THEN
        RAISE EXCEPTION 'cah19: lo que le toca a % en el cierre no se edita', OLD.employee_code;
      END IF;
      IF NEW.status IS DISTINCT FROM OLD.status THEN
        IF (OLD.status, NEW.status) <> ('por_entregar', 'entregado') THEN
          RAISE EXCEPTION 'cah19: lo de % no pasa de «%» a «%»', OLD.employee_code, OLD.status, NEW.status;
        END IF;
        IF v_estado IS DISTINCT FROM 'regresado' THEN
          RAISE EXCEPTION 'cah19: se entrega cuando el fondo ya regresó el dinero (el cierre está «%»)', v_estado;
        END IF;
      END IF;
      NEW.updated_at := now();
      RETURN NEW;
    END
    $fn$`);
  await knex.raw(`DROP TRIGGER IF EXISTS ${R}_guardia ON hr.${R}`);
  await knex.raw(`CREATE TRIGGER ${R}_guardia BEFORE INSERT OR UPDATE OR DELETE ON hr.${R}
                    FOR EACH ROW EXECUTE FUNCTION hr.savings_closing_lines_guardia()`);
  await knex.raw(`CREATE TRIGGER ${C}_guardia BEFORE INSERT OR UPDATE OR DELETE ON hr.${C}
                    FOR EACH ROW EXECUTE FUNCTION hr.savings_closings_guardia()`);

  // ── 3. Un préstamo que el cierre cubre queda saldado por el cierre ──────────────────────────
  if (!(await knex.schema.withSchema('hr').hasColumn(L, 'settled_closing_line_id'))) {
    await knex.schema.withSchema('hr').alterTable(L, (t) => {
      t.uuid('settled_closing_line_id').references('id').inTable(`hr.${R}`);
    });
  }
  // Saldado por el cierre: la semana es la última del ciclo, aunque el primer abono no haya llegado.
  await ck(L, 'saldado_ck', `status <> 'saldado' OR (settled_by IS NOT NULL AND settled_at IS NOT NULL
      AND settled_week IS NOT NULL AND extract(isodow FROM settled_week) = 6
      AND (settled_week >= first_payment_on OR settled_withdrawal_id IS NOT NULL OR settled_closing_line_id IS NOT NULL))`);
  await ck(L, 'saldado_por_cierre_ck', `settled_closing_line_id IS NULL OR (status = 'saldado' AND settled_withdrawal_id IS NULL)`);

  // ── 4. Nacen vacías (corre como postgres, que salta RLS: cuenta TODOS los tenants) ──────────
  for (const t of [C, R]) {
    const { rows: [c] } = await knex.raw(`SELECT count(*)::int AS n FROM hr.${t}`);
    if (c.n !== 0) throw new Error(`${TAG} hr.${t} nace con ${c.n} fila(s) y se esperaban 0`);
  }

  // ── 5. Aislamiento por tenant y permisos (ley 8) ──────────────────────────────────────────
  for (const t of [C, R]) {
    await knex.raw(`ALTER TABLE hr.${t} ENABLE ROW LEVEL SECURITY`);
    await knex.raw(`ALTER TABLE hr.${t} FORCE ROW LEVEL SECURITY`);
    await knex.raw(`DROP POLICY IF EXISTS ${t}_tenant ON hr.${t}`);
    await knex.raw(`CREATE POLICY ${t}_tenant ON hr.${t}
                      USING (tenant_id = current_tenant_id()) WITH CHECK (tenant_id = current_tenant_id())`);
    await knex.raw(`REVOKE ALL ON hr.${t} FROM app_runtime`);
    await knex.raw(`GRANT SELECT, INSERT, UPDATE ON hr.${t} TO app_runtime`);
    await knex.raw(`GRANT SELECT ON hr.${t} TO dev_ro`);
  }
  console.log(`${TAG} hr.${C} y hr.${R} creadas, vacías, con RLS; savings_loans acepta saldarse por un cierre`);
};

exports.down = async function down(knex) {
  for (const t of [R, C]) {
    if (await knex.schema.withSchema('hr').hasTable(t)) {
      const { rows: [c] } = await knex.raw(`SELECT count(*)::int AS n FROM hr.${t}`);
      if (c.n > 0) throw new Error(`${TAG} hr.${t} tiene ${c.n} fila(s): un cierre no se borra, se cancela`);
    }
  }
  if (await knex.schema.withSchema('hr').hasColumn(L, 'settled_closing_line_id')) {
    const { rows: [u] } = await knex.raw(`SELECT count(*)::int AS n FROM hr.${L} WHERE settled_closing_line_id IS NOT NULL`);
    if (u.n > 0) throw new Error(`${TAG} hay ${u.n} préstamo(s) saldados por un cierre: no se deshace`);
    await knex.raw(`ALTER TABLE hr.${L} DROP CONSTRAINT IF EXISTS ${L}_saldado_por_cierre_ck`);
    await knex.raw(`ALTER TABLE hr.${L} DROP CONSTRAINT IF EXISTS ${L}_saldado_ck`);
    await knex.raw(`ALTER TABLE hr.${L} ADD CONSTRAINT ${L}_saldado_ck CHECK (status <> 'saldado' OR (settled_by IS NOT NULL AND settled_at IS NOT NULL
      AND settled_week IS NOT NULL AND extract(isodow FROM settled_week) = 6
      AND (settled_week >= first_payment_on OR settled_withdrawal_id IS NOT NULL)))`);
    await knex.raw(`ALTER TABLE hr.${L} DROP COLUMN settled_closing_line_id`);
  }
  await knex.raw(`DROP TABLE IF EXISTS hr.${R}`);
  await knex.raw(`DROP TABLE IF EXISTS hr.${C}`);
  await knex.raw('DROP FUNCTION IF EXISTS hr.savings_closing_lines_guardia()');
  await knex.raw('DROP FUNCTION IF EXISTS hr.savings_closings_guardia()');
};
