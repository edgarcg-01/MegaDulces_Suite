'use strict';
/**
 * `[CAU.5]` — **La bandeja de salida de los recordatorios por atraso.**
 *
 * Plan: docs/IMPLEMENTACION/FASES/FASE_CAU_COBRANZA_AUTOMATICA.md (R5). Un renglón por cuenta (sucursal + cliente) y
 * por día de México:
 *   1. **Se anota antes de mandar** (ley 6): la pasada inserta los del día en `pendiente` en una transacción, y luego
 *      los manda uno por uno. La llave `(tenant_id, sucursal, cliente_code, reminder_date)` hace que repetir la pasada
 *      no mande dos.
 *   2. **Qué pasó:** `enviado` (el servidor de correo lo aceptó), `fallido` (no lo aceptó; el error se guarda y no se
 *      reintenta solo), `pendiente` (anotado, todavía no sale).
 *   3. **A quién y por cuánto:** el correo al que salió (o el buzón de ensayo), el saldo vencido y los días del atraso
 *      más viejo, congelados al anotarse.
 *
 * Tabla nueva con `tenant_id` + auditoría + RLS (ley 8). Idempotente.
 *
 * @param { import("knex").Knex } knex
 */
const ESTADOS = ['pendiente', 'enviado', 'fallido'];
exports.ESTADOS = ESTADOS;

const T = 'finance.customer_payment_reminders';
const P = 'customer_payment_reminders';

exports.up = async function up(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);
  if (!(await knex.schema.withSchema('finance').hasTable(P))) {
    await knex.schema.withSchema('finance').createTable(P, (t) => {
      t.uuid('id').primary().defaultTo(knex.raw('gen_random_uuid()'));
      t.uuid('tenant_id').notNullable();
      /** La sucursal de Kepler de la cuenta. */
      t.text('sucursal').notNullable();
      /** El código del cliente en esa sucursal (`kdud.c2`). */
      t.text('cliente_code').notNullable();
      /** El día de México del recordatorio: la llave que impide dos en un día. */
      t.date('reminder_date').notNullable();
      /** A dónde salió: el correo de la ficha de Kepler o, en ensayo, el buzón interno. */
      t.text('email').notNullable();
      /** El correo de la ficha del cliente, aunque haya salido al buzón de ensayo. */
      t.text('customer_email').notNullable();
      /** `true`: salió al buzón de ensayo, no al cliente. */
      t.boolean('rehearsal').notNullable().defaultTo(false);
      /** Con impuestos: lo vencido al anotarse. */
      t.decimal('overdue_amount', 14, 2).notNullable();
      /** Los días de la factura vencida más vieja, al anotarse. */
      t.integer('max_days_overdue').notNullable();
      t.text('status').notNullable().defaultTo('pendiente');
      t.integer('attempts').notNullable().defaultTo(0);
      /** Lo que contestó el servidor de correo si no lo aceptó. */
      t.text('error');
      t.timestamp('sent_at', { useTz: true });
      t.timestamp('created_at', { useTz: true }).notNullable().defaultTo(knex.fn.now());
      t.uuid('created_by');
      t.timestamp('updated_at', { useTz: true }).notNullable().defaultTo(knex.fn.now());
      t.uuid('updated_by');
      t.unique(['tenant_id', 'sucursal', 'cliente_code', 'reminder_date']);
    });
  }
  await knex.raw(`ALTER TABLE ${T} DROP CONSTRAINT IF EXISTS ${P}_status_ck`);
  await knex.raw(`ALTER TABLE ${T} ADD CONSTRAINT ${P}_status_ck CHECK (status IN (${ESTADOS.map((e) => `'${e}'`).join(',')}))`);
  await knex.raw(`ALTER TABLE ${T} DROP CONSTRAINT IF EXISTS ${P}_amount_ck`);
  await knex.raw(`ALTER TABLE ${T} ADD CONSTRAINT ${P}_amount_ck CHECK (overdue_amount > 0)`);
  // Enviado = el servidor lo aceptó a una hora: sin `sent_at` no se puede decir eso (un CHECK que da NULL pasa).
  await knex.raw(`ALTER TABLE ${T} DROP CONSTRAINT IF EXISTS ${P}_sent_ck`);
  await knex.raw(`ALTER TABLE ${T} ADD CONSTRAINT ${P}_sent_ck CHECK (status <> 'enviado' OR sent_at IS NOT NULL)`);
  await knex.raw(`CREATE INDEX IF NOT EXISTS ${P}_cuenta_idx ON ${T} (tenant_id, sucursal, cliente_code, reminder_date DESC)`);
  await knex.raw(`CREATE INDEX IF NOT EXISTS ${P}_estado_idx ON ${T} (tenant_id, status, reminder_date)`);

  await knex.raw(`ALTER TABLE ${T} ENABLE ROW LEVEL SECURITY`);
  await knex.raw(`ALTER TABLE ${T} FORCE ROW LEVEL SECURITY`);
  await knex.raw(`DROP POLICY IF EXISTS ${P}_tenant ON ${T}`);
  await knex.raw(`CREATE POLICY ${P}_tenant ON ${T}
                    USING (tenant_id = current_tenant_id())
                    WITH CHECK (tenant_id = current_tenant_id())`);
  // ⛔ Una tabla nueva de finance puede nacer con DELETE para app_runtime: se quita todo y se da sólo lo que se usa. Un
  // correo que salió no se olvida.
  await knex.raw(`REVOKE ALL ON ${T} FROM app_runtime`);
  await knex.raw(`GRANT SELECT, INSERT, UPDATE ON ${T} TO app_runtime`);
  await knex.raw(`COMMENT ON TABLE ${T} IS
    '[CAU.5] Bandeja de salida de los recordatorios por atraso: un renglón por cuenta y día, anotado antes de mandar; a quién salió, por cuánto y qué contestó el servidor de correo.'`);
};

/** Deshace EXACTAMENTE lo que hizo el `up`: la tabla (nadie más la usa). */
exports.down = async function down(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);
  await knex.schema.withSchema('finance').dropTableIfExists(P);
};
