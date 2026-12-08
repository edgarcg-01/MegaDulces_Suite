'use strict';
/**
 * `[CB.112]` — **Las compras con la tarjeta empresarial: lo que una persona confirmó y lo que pasó al escribirlo en
 * Kepler.** La bitácora, el dial por cuenta (DTJ3) y el interruptor por sucursal. NO enciende nada.
 *
 * Plan: `docs/IMPLEMENTACION/FASES/FASE_CB_ANEXO_COMPRAS_CON_TARJETA.md` §4 C2. DTJ5 (Edgar, 2026-12-07): la Suite arma
 * la compra entera y **una persona confirma el reparto**; sin esa confirmación el escritor no escribe nada.
 *
 * ── Lo medido antes (`pg-prod`, sólo lectura, 2026-12-07) ───────────────────────────────────────────────────────
 *  · 504 compras con la tarjeta del 1-nov al 6-dic: 347 ya en Kepler, 144 por confirmar, 5 fuera del frente y 8
 *    detenidas (`leerComprasTarjeta`).
 *  · Las capturó Finanzas en SIETE servidores: 00, 01, 02, 03, 06, 07 y 08 (pagos casados desde octubre). Por eso el
 *    interruptor nace en 00–08 y no, como el de comisiones, sólo en 01–08.
 *  · Los renglones del banco son estables: `finance.bank_statement_lines` se inserta con `ON CONFLICT (tenant_id,
 *    bank_account_id, line_key) DO NOTHING`, así que el `id` de una compra no cambia al volver a cargar la descarga.
 *
 * ── 1. El dial de DTJ3, en la cuenta ────────────────────────────────────────────────────────────────────────────
 * `compras_tarjeta_kepler_desde`: desde qué día las compras de esa tarjeta las escribe la Suite. Una FECHA y no un
 * sí/no, por lo mismo que D3 en comisiones: un interruptor escribiría también el atraso que Finanzas tiene a medio
 * capturar. `NULL` = las sigue capturando Finanzas (el default, y lo que queda en todas las cuentas).
 *
 * ── 2. El interruptor por sucursal ──────────────────────────────────────────────────────────────────────────────
 * `commercial.kepler_push_switch` gana el tipo `compras_tarjeta`, sembrado APAGADO en 00–08 con un tope de 10 compras
 * al día: quien lo encienda arranca con un límite, no sin él.
 *
 * ── 3. La bitácora: un renglón por compra ───────────────────────────────────────────────────────────────────────
 * `finance.bank_card_purchase_kepler_writes` nace cuando una persona confirma (estado `confirmada`) y guarda LO QUE
 * CONFIRMÓ —sucursal, acreedor, reparto, factura o «sin factura», la unidad— y lo que pasó al escribir: los tres
 * folios en el orden en que se escriben (solicitud `X-A-15`, gasto `X-A-10`, pagos `X-D-26`), porque entre el COMMIT
 * y el ODS pasan minutos y sin ellos el reintento no sabría desde dónde seguir.
 *
 * ⛔ `en_duda` es un estado, no un error: el COMMIT salió y la respuesta no volvió. NO se retoma solo.
 * ⛔ `cedido`: Kepler ya tenía la compra (la capturó Finanzas) antes de que la Suite empezara: no se escribe.
 *
 * Idempotente.
 *
 * @param { import("knex").Knex } knex
 */

const TENANT = '00000000-0000-0000-0000-00000000d01c';
const SUCURSALES = ['00', '01', '02', '03', '04', '05', '06', '07', '08'];
const TIPO = 'compras_tarjeta';
const T = 'finance.bank_card_purchase_kepler_writes';
const ESTADOS = ['confirmada', 'escribiendo', 'escrito', 'en_duda', 'rechazado', 'reintento', 'declarado', 'cedido'];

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

  // ── 1. El dial de DTJ3, en la cuenta ─────────────────────────────────────────────────────────────────────────
  if (!(await knex.schema.withSchema('finance').hasColumn('bank_accounts', 'compras_tarjeta_kepler_desde'))) {
    await knex.schema.withSchema('finance').alterTable('bank_accounts', (t) => {
      t.date('compras_tarjeta_kepler_desde');
      t.uuid('compras_tarjeta_kepler_set_by');
      t.timestamp('compras_tarjeta_kepler_set_at', { useTz: true });
    });
  }
  await knex.raw(`COMMENT ON COLUMN finance.bank_accounts.compras_tarjeta_kepler_desde IS
    '[CB.112] DTJ3: desde qué día las compras con la tarjeta de esta cuenta las escribe la Suite en Kepler. NULL = las sigue capturando Finanzas. Una compra anterior a esta fecha no se escribe.'`);

  // ── 2. El interruptor por sucursal ───────────────────────────────────────────────────────────────────────────
  if (await knex.schema.withSchema('commercial').hasTable('kepler_push_switch')) {
    const tipos = await tiposActuales(knex);
    if (tipos.length && !tipos.includes(TIPO)) await rehacerCheck(knex, [...tipos, TIPO]);
    // Sólo donde existe el tenant (una base de pruebas vacía no lo tiene, y el renglón no tendría a quién servir).
    const hay = (await knex.raw(`SELECT to_regclass('identity.tenants') IS NOT NULL
        AND EXISTS (SELECT 1 FROM identity.tenants WHERE id = ?) AS hay`, [TENANT]).catch(() => ({ rows: [{ hay: false }] }))).rows[0]?.hay;
    if (hay) {
      await knex.raw(`SELECT set_config('app.tenant_id', ?, true)`, [TENANT]);
      await knex('commercial.kepler_push_switch')
        .insert(SUCURSALES.map((s) => ({
          tenant_id: TENANT, sucursal: s, tipo: TIPO, encendida: false, tope_dia: 10,
          nota: 'Nace apagado (CB.112). Se enciende por sucursal DESPUÉS del ensayo verde, y sólo escribe las compras confirmadas por una persona (DTJ5) de las cuentas con compras_tarjeta_kepler_desde puesta (DTJ3).',
        })))
        .onConflict(['tenant_id', 'sucursal', 'tipo']).ignore();
    }
  }

  // ── 3. La bitácora por compra ────────────────────────────────────────────────────────────────────────────────
  if (!(await knex.schema.withSchema('finance').hasTable('bank_card_purchase_kepler_writes'))) {
    await knex.schema.withSchema('finance').createTable('bank_card_purchase_kepler_writes', (t) => {
      t.uuid('id').primary().defaultTo(knex.raw('gen_random_uuid()'));
      t.uuid('tenant_id').notNullable();
      /** El renglón de la descarga (`finance.bank_statement_lines.id`): la compra. */
      t.uuid('statement_line_id').notNullable();
      /** La cuenta de la tarjeta (`bank_accounts.account_label`): el grano del dial de DTJ3. */
      t.text('account_label').notNullable();
      /** El día del cargo en el banco: el del pago `X-D-26`. */
      t.date('bank_date').notNullable();
      /** El día de la compra (del concepto, o el del banco si no lo trae): el de la solicitud y el gasto. */
      t.date('purchase_date').notNullable();
      /** Con IVA: lo que cobró el banco. */
      t.decimal('amount', 14, 2).notNullable();
      // ── Lo que confirmó la persona (DTJ5) ──
      t.text('kepler_branch').notNullable();
      /** El acreedor de gasto del comercio (`G…`). */
      t.text('creditor').notNullable();
      /** El reparto: `[{concepto, cuenta, texto, proyecto, departamento, importe}]`. Suma el importe al centavo. */
      t.jsonb('parts').notNullable();
      t.uuid('invoice_uuid');
      /** La persona confirmó expresamente que la compra no tiene factura. */
      t.boolean('without_invoice').notNullable().defaultTo(false);
      /** La unidad, si la persona la dio (va al comentario `c24`). */
      t.text('unit');
      t.uuid('confirmed_by');
      t.text('confirmed_by_name').notNullable();
      t.timestamp('confirmed_at', { useTz: true }).notNullable();
      // ── Lo que pasó al escribir ──
      t.text('status').notNullable().defaultTo('confirmada');
      t.text('kepler_solicitud');
      t.text('kepler_gasto');
      /** Los `X-D-26` del pago (uno por concepto, P7). */
      t.jsonb('kepler_pagos').notNullable().defaultTo('[]');
      t.integer('attempts').notNullable().defaultTo(0);
      t.timestamp('next_at', { useTz: true });
      /** Qué pasó, o por qué no se escribió: se lee en la pantalla, en llano. */
      t.text('note');
      t.timestamp('written_at', { useTz: true });
      t.timestamp('created_at', { useTz: true }).notNullable().defaultTo(knex.fn.now());
      t.uuid('created_by');
      t.timestamp('updated_at', { useTz: true }).notNullable().defaultTo(knex.fn.now());
      t.uuid('updated_by');
      t.unique(['tenant_id', 'statement_line_id']);
    });
  }
  const ck = async (nombre, expr) => {
    await knex.raw(`ALTER TABLE ${T} DROP CONSTRAINT IF EXISTS ${nombre}`);
    await knex.raw(`ALTER TABLE ${T} ADD CONSTRAINT ${nombre} CHECK (${expr})`);
  };
  await ck('bank_card_purchase_kepler_writes_status_ck', `status IN (${ESTADOS.map((e) => `'${e}'`).join(',')})`);
  await ck('bank_card_purchase_kepler_writes_amount_ck', 'amount > 0');
  // ⛔ Los `IS NOT NULL` no sobran: `NULL ~ '…'` da NULL, y un CHECK que da NULL PASA.
  await ck('bank_card_purchase_kepler_writes_branch_ck', `kepler_branch IS NOT NULL AND kepler_branch ~ '^[0-9]{2}$'`);
  await ck('bank_card_purchase_kepler_writes_creditor_ck', `creditor IS NOT NULL AND creditor ~ '^G'`);
  await ck('bank_card_purchase_kepler_writes_parts_ck', `jsonb_typeof(parts) = 'array' AND jsonb_array_length(parts) > 0`);
  // O trae su factura, o la persona dijo que no la tiene: nunca las dos, nunca ninguna.
  await ck('bank_card_purchase_kepler_writes_invoice_ck', `(invoice_uuid IS NULL) = without_invoice`);
  await ck('bank_card_purchase_kepler_writes_unit_ck', `unit IS NULL OR char_length(unit) <= 60`);
  await ck('bank_card_purchase_kepler_writes_written_ck',
    `status <> 'escrito' OR (kepler_solicitud IS NOT NULL AND kepler_gasto IS NOT NULL AND jsonb_array_length(kepler_pagos) > 0)`);

  await knex.raw(`CREATE INDEX IF NOT EXISTS bank_card_purchase_kepler_writes_cola_idx ON ${T} (tenant_id, status, next_at)`);

  await knex.raw(`ALTER TABLE ${T} ENABLE ROW LEVEL SECURITY`);
  await knex.raw(`ALTER TABLE ${T} FORCE ROW LEVEL SECURITY`);
  await knex.raw(`DROP POLICY IF EXISTS bank_card_purchase_kepler_writes_tenant ON ${T}`);
  await knex.raw(`CREATE POLICY bank_card_purchase_kepler_writes_tenant ON ${T}
                    USING (tenant_id = current_tenant_id())
                    WITH CHECK (tenant_id = current_tenant_id())`);
  await knex.raw(`GRANT SELECT, INSERT, UPDATE ON ${T} TO app_runtime`);
  await knex.raw(`COMMENT ON TABLE ${T} IS
    '[CB.112] Compras con la tarjeta empresarial: lo que una persona confirmó (DTJ5) y lo que pasó al escribirlo en Kepler (solicitud X-A-15, gasto X-A-10, pago X-D-26). Sin confirmación no hay renglón y no se escribe nada.'`);
};

/** Deshace EXACTAMENTE lo que hizo el `up`, ni una fila más. */
exports.down = async function down(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);
  await knex.schema.withSchema('finance').dropTableIfExists('bank_card_purchase_kepler_writes');

  if (await knex.schema.withSchema('commercial').hasTable('kepler_push_switch')) {
    await knex.raw(`SELECT set_config('app.tenant_id', ?, true)`, [TENANT]);
    await knex('commercial.kepler_push_switch').where({ tenant_id: TENANT, tipo: TIPO }).del();
    const tipos = (await tiposActuales(knex)).filter((t) => t !== TIPO);
    if (tipos.length) await rehacerCheck(knex, tipos);
  }

  if (await knex.schema.withSchema('finance').hasColumn('bank_accounts', 'compras_tarjeta_kepler_desde')) {
    await knex.schema.withSchema('finance').alterTable('bank_accounts', (t) => {
      t.dropColumn('compras_tarjeta_kepler_desde');
      t.dropColumn('compras_tarjeta_kepler_set_by');
      t.dropColumn('compras_tarjeta_kepler_set_at');
    });
  }
};
