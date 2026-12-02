'use strict';
/**
 * `[CSU.41]` — **La bitácora de los tickets que la Suite convierte en factura no fiscal (`UD1201`) en Kepler, y su
 * interruptor por sucursal.**
 *
 * Plan: docs/IMPLEMENTACION/FASES/FASE_CSU_ANEXO_TICKETS_SIN_FACTURA_2026-12-01.md (anexo TF), ADR-129. Esta migración
 * NO enciende nada.
 *
 * ── 1. La bitácora: un renglón por ticket ─────────────────────────────────────────────────────────────────────
 * `finance.ticket_invoice_kepler_writes` sirve a tres cosas:
 *   1. **La confirmación de una persona** (quién, cuándo): confirmar un día encola sus tickets (`pendiente`).
 *   2. **Reclamar antes de escribir**: la pasada del worker pone `escribiendo` en una transacción propia ANTES de llamar
 *      a Kepler, exigiendo el estado y los intentos que leyó; dos pasadas no escriben el mismo ticket. La llave
 *      `(tenant_id, sucursal, caja, ticket_folio)` impide encolarlo dos veces.
 *   3. **Lo que quedó en Kepler**: el folio de la `UD1201`, el número de póliza y su tabla (`kdc2AAMM`, el mes del
 *      ticket: D2). De aquí sale la lista de pólizas por mes que necesita Contabilidad: entre el `COMMIT` y el ODS pasan
 *      minutos, y sin esto nadie sabría qué escribió la Suite en un mes ya cerrado.
 *
 * ── 2. El interruptor: tipo `factura_no_fiscal`, sólo la 03, APAGADO y con tope 1 ──────────────────────────────────
 * Sólo la 03 porque la v1 sólo convierte 8 Esquinas (fuera de ella la cuenta de ventas depende del vendedor: anexo TF
 * §5); sin renglón, las demás quedan apagadas (falla cerrada). Tope 1 al día: el primer día encendido es el canario
 * (CSU.40) y una persona lo da de baja en Kepler antes de subir el tope (como `traspaso` y `cancela_oc`, que nacieron en 1).
 *
 * ── Lo medido antes (sólo lectura, prod, 2026-12-01) ─────────────────────────────────────────────────────────
 *  · 2,332 tickets de contado convertibles en la red ($513,458.21 con impuestos), 2,320 en la 03: un renglón por cada
 *    uno que se confirme. `finance.ticket_invoice_kepler_writes` no existe.
 *  · `kepler_push_switch` tiene 15 tipos y ninguno es `factura_no_fiscal`. El catálogo de la `UD1201` (`kdmm`) es el
 *    medido (115 / 401-001 / 205-001 / 205-002, sin cartera) en las 9 sucursales.
 *
 * Tabla nueva con `tenant_id` + auditoría + RLS (regla 18). `app_runtime` no borra: una escritura en Kepler no se
 * olvida. Idempotente.
 *
 * @param { import("knex").Knex } knex
 */

const TENANT = '00000000-0000-0000-0000-00000000d01c';
const TIPO = 'factura_no_fiscal';
const SUCURSALES = ['03'];
const ESTADOS = ['pendiente', 'escribiendo', 'escrito', 'rechazado', 'en_duda', 'apagado'];

exports.ESTADOS = ESTADOS;

/** Los tipos que hoy acepta el CHECK, leídos de la propia restricción: no se reescribe una lista de memoria. */
async function tiposActuales(knex) {
  const { rows } = await knex.raw(`SELECT pg_get_constraintdef(oid) AS def FROM pg_constraint
      WHERE conrelid = 'commercial.kepler_push_switch'::regclass AND conname = 'kepler_push_switch_tipo_ck'`);
  if (!rows.length) return [];
  return [...rows[0].def.matchAll(/'([a-z_]+)'::text/g)].map((m) => m[1]);
}

async function rehacerCheck(knex, tipos) {
  const lista = tipos.map((t) => `'${t.replace(/[^a-z_]/g, '')}'`).join(',');
  await knex.raw(`ALTER TABLE commercial.kepler_push_switch DROP CONSTRAINT IF EXISTS kepler_push_switch_tipo_ck`);
  await knex.raw(`ALTER TABLE commercial.kepler_push_switch ADD CONSTRAINT kepler_push_switch_tipo_ck CHECK (tipo IN (${lista}))`);
}

exports.up = async function up(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);

  // ── 1. La bitácora ───────────────────────────────────────────────────────────────────────────────────────────
  if (!(await knex.schema.withSchema('finance').hasTable('ticket_invoice_kepler_writes'))) {
    await knex.schema.withSchema('finance').createTable('ticket_invoice_kepler_writes', (t) => {
      t.uuid('id').primary().defaultTo(knex.raw('gen_random_uuid()'));
      t.uuid('tenant_id').notNullable();
      /** El servidor de Kepler (`md_NN`) y la plaza del ticket (`kdm1.c1`). */
      t.text('sucursal').notNullable();
      /** El ticket `U-D-10`: caja (`c5`) y folio (`c6`). */
      t.integer('caja').notNullable();
      t.text('ticket_folio').notNullable();
      /** `kdm1.c9` del ticket = la fecha de la factura y de su póliza (D2): el mes contable. */
      t.date('ticket_date').notNullable();
      /** El total del ticket, con impuestos (`kdm1.c16`), al confirmar: el cargo a la `115`. */
      t.decimal('amount', 14, 2).notNullable();
      t.text('status').notNullable();
      t.uuid('confirmed_by');
      /** El nombre de usuario de quien confirmó el día. */
      t.text('confirmed_by_name');
      t.timestamp('confirmed_at', { useTz: true });
      /** La `UD1201` en Kepler (`kdm1.c6`). */
      t.text('kepler_folio');
      t.integer('kepler_poliza');
      /** `kdc2AAMM`. */
      t.text('kepler_poliza_table');
      t.integer('attempts').notNullable().defaultTo(0);
      /** Qué pasó, en llano: se lee en la pantalla. */
      t.text('note');
      t.timestamp('written_at', { useTz: true });
      t.timestamp('created_at', { useTz: true }).notNullable().defaultTo(knex.fn.now());
      t.uuid('created_by');
      t.timestamp('updated_at', { useTz: true }).notNullable().defaultTo(knex.fn.now());
      t.uuid('updated_by');
      t.unique(['tenant_id', 'sucursal', 'caja', 'ticket_folio']);
    });
  }
  const ck = async (nombre, expr) => {
    await knex.raw(`ALTER TABLE finance.ticket_invoice_kepler_writes DROP CONSTRAINT IF EXISTS ${nombre}`);
    await knex.raw(`ALTER TABLE finance.ticket_invoice_kepler_writes ADD CONSTRAINT ${nombre} CHECK (${expr})`);
  };
  await ck('ticket_invoice_kepler_writes_status_ck', `status IN (${ESTADOS.map((e) => `'${e}'`).join(',')})`);
  await ck('ticket_invoice_kepler_writes_suc_ck', `sucursal ~ '^[0-9]{2}$'`);
  await ck('ticket_invoice_kepler_writes_folio_ck', `ticket_folio ~ '^[0-9]{7}$' AND caja > 0`);
  await ck('ticket_invoice_kepler_writes_amount_ck', 'amount > 0');
  // Escrito = Kepler tiene la factura: sin folio no se puede decir eso.
  await ck('ticket_invoice_kepler_writes_escrito_ck', `status <> 'escrito' OR (kepler_folio ~ '^[0-9]{7}$' AND written_at IS NOT NULL)`);
  await knex.raw(`CREATE INDEX IF NOT EXISTS ticket_invoice_kepler_writes_estado_idx
    ON finance.ticket_invoice_kepler_writes (tenant_id, status, ticket_date)`);
  await knex.raw(`CREATE INDEX IF NOT EXISTS ticket_invoice_kepler_writes_dia_idx
    ON finance.ticket_invoice_kepler_writes (tenant_id, sucursal, ticket_date)`);

  await knex.raw('ALTER TABLE finance.ticket_invoice_kepler_writes ENABLE ROW LEVEL SECURITY');
  await knex.raw('ALTER TABLE finance.ticket_invoice_kepler_writes FORCE ROW LEVEL SECURITY');
  await knex.raw('DROP POLICY IF EXISTS ticket_invoice_kepler_writes_tenant ON finance.ticket_invoice_kepler_writes');
  await knex.raw(`CREATE POLICY ticket_invoice_kepler_writes_tenant ON finance.ticket_invoice_kepler_writes
                    USING (tenant_id = current_tenant_id())
                    WITH CHECK (tenant_id = current_tenant_id())`);
  await knex.raw('REVOKE ALL ON finance.ticket_invoice_kepler_writes FROM app_runtime');
  await knex.raw('GRANT SELECT, INSERT, UPDATE ON finance.ticket_invoice_kepler_writes TO app_runtime');
  await knex.raw(`COMMENT ON TABLE finance.ticket_invoice_kepler_writes IS
    '[CSU.41] Un renglón por ticket de contado (U-D-10) que se confirmó para convertir en factura no fiscal (UD1201) en Kepler: quién lo confirmó, el reclamo de la pasada antes de escribir y el folio y la póliza que quedaron (ADR-129).'`);

  // ── 2. El interruptor ────────────────────────────────────────────────────────────────────────────────────────
  const tipos = await tiposActuales(knex);
  if (tipos.length && !tipos.includes(TIPO)) await rehacerCheck(knex, [...tipos, TIPO]);
  await knex.raw(`SELECT set_config('app.tenant_id', ?, true)`, [TENANT]);
  await knex('commercial.kepler_push_switch')
    .insert(SUCURSALES.map((s) => ({
      tenant_id: TENANT, sucursal: s, tipo: TIPO, encendida: false, tope_dia: 1,
      nota: 'Nace apagado (CSU.41). Se enciende DESPUÉS del ensayo verde en md y de los GRANT; tope 1 = el canario (CSU.40): una factura, y Kepler la da de baja antes de subirlo.',
    })))
    .onConflict(['tenant_id', 'sucursal', 'tipo']).ignore();
};

/** Deshace EXACTAMENTE lo que hizo el `up`, ni una fila más. */
exports.down = async function down(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);
  await knex.schema.withSchema('finance').dropTableIfExists('ticket_invoice_kepler_writes');
  await knex.raw(`SELECT set_config('app.tenant_id', ?, true)`, [TENANT]);
  await knex('commercial.kepler_push_switch').where({ tenant_id: TENANT, tipo: TIPO }).del();
  const tipos = (await tiposActuales(knex)).filter((t) => t !== TIPO);
  if (tipos.length) await rehacerCheck(knex, tipos);
};
