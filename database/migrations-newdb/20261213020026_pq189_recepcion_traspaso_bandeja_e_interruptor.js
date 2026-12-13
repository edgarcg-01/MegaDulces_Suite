'use strict';
/**
 * `[PQ.189]` — **La bandeja de la recepción del traspaso hacia Kepler, y su interruptor por sucursal destino.**
 *
 * Anexo T.5 (`docs/IMPLEMENTACION/FASES/FASE_PQ_ANEXO_TRASPASOS.md` §10), DT15 y DT14, validadas por Edgar el 2026-12-13.
 * Esta migración NO enciende nada.
 *
 * ── 1. La bandeja: un renglón por vale de traspaso cerrado ──────────────────────────────────────────────────
 * `commercial.transfer_receipt_kepler_writes`. Cerrar un vale de traspaso con su interruptor encendido inserta aquí, en
 * la MISMA transacción, lo que se va a escribir en Kepler (ley 6: la escritura completa o no ocurre, y lo que dispara
 * sale por una bandeja). La pasada del worker la toma y la lleva en tres pasos: la foto del pendiente del embarque
 * `U-D-41` en el Kepler del origen (sólo lectura), la recepción `U-A-50` en el Kepler del destino y, sólo cuando ésa
 * salió, el descuento del embarque en el origen. Las reglas viven en `recepcion-traspaso-kepler.pasada.ts`; los
 * estados son los de CSU.41 (`ticket_invoice_kepler_writes`).
 *  · `received`: lo que va a Kepler, por renglón del embarque y en unidad base, congelado al cerrar el vale. Los
 *    reintentos mandan lo mismo, no lo recalculan.
 *  · `surplus`: lo que llegó de más o de una clave que el embarque no trae (DT13): se reporta, no se escribe.
 *  · `pending_snapshot`: la foto del pendiente (`c24`) de cada renglón en el origen, tomada ANTES de la alta. El
 *    descuento escribe sólo si el pendiente sigue igual a la foto, y si ya es foto − recibido contesta «ya aplicado»:
 *    repetir el descuento (el COMMIT salió y se perdió la respuesta) no descuenta dos veces.
 *  · La llave del embarque es única: desde la Suite un embarque se recibe UNA vez (v1). Es la llave de idempotencia.
 *  · Los CHECK guardan el orden de DT15: no hay recepción sin foto, ni descuento sin recepción, ni `escrito` sin las dos.
 *
 * ── 2. El interruptor: tipo `recepcion_traspaso`, sólo la 07, APAGADO y con tope 1 ───────────────────────────
 * DT14: el piloto es Morelia Madero (07) recibiendo de Morelia Abastos (08). La llave del interruptor es la sucursal
 * que RECIBE. Sin renglón, las demás quedan apagadas (falla cerrada). Tope 1 al día: el primer día encendido es el
 * canario que corre Edgar con la clave.
 *
 * ── Lo medido antes (sólo lectura, prod, 2026-12-13) ─────────────────────────────────────────────────────────
 *  · `commercial.transfer_receipt_kepler_writes` no existe; `kepler_push_switch` acepta 20 tipos y ninguno es
 *    `recepcion_traspaso`.
 *  · Vales de traspaso del Andén: 1 abierto (2-dic) y 0 cerrados nunca; de compra, 10 cerrados (el último el 7-oct).
 *    La bandeja nace vacía y así seguirá hasta que se encienda la 07.
 *
 * Tabla nueva con `tenant_id` + auditoría + RLS (regla 18), y la llave foránea con el tenant. `app_runtime` no borra:
 * una escritura en Kepler no se olvida. Idempotente.
 *
 * @param { import("knex").Knex } knex
 */

const TENANT = '00000000-0000-0000-0000-00000000d01c';
const TABLA = 'transfer_receipt_kepler_writes';
const TIPO = 'recepcion_traspaso';
const SUCURSALES = ['07'];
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

  // ── 1. La bandeja ───────────────────────────────────────────────────────────────────────────────────
  if (!(await knex.schema.withSchema('commercial').hasTable(TABLA))) {
    await knex.schema.withSchema('commercial').createTable(TABLA, (t) => {
      t.uuid('id').primary().defaultTo(knex.raw('gen_random_uuid()'));
      t.uuid('tenant_id').notNullable();
      /** El vale del Andén que se cerró. */
      t.uuid('session_id').notNullable();
      /** La sucursal que embarcó (`kdm1.c1` del `U-D-41`) y la que recibe. */
      t.text('origin_branch').notNullable();
      t.text('destination_branch').notNullable();
      /** El embarque `U-D-41`: serie (`c5`) y folio (`c6`). */
      t.integer('shipment_series').notNullable();
      t.text('shipment_folio').notNullable();
      /** Lo que va a Kepler: `[{ renglon, recibidoBase }]`, en unidad base, congelado al cerrar. */
      t.jsonb('received').notNullable();
      /** DT13: `{ sobrantes: [{ sku, sobranteBase }], sinEmbarque: [{ sku, recibidoBase }] }`. No se escribe. */
      t.jsonb('surplus').notNullable().defaultTo(knex.raw(`'{"sobrantes":[],"sinEmbarque":[]}'::jsonb`));
      /** La foto: `[{ renglon, recibidoBase, pendienteAntes }]`, el `c24` del origen antes de la alta. */
      t.jsonb('pending_snapshot');
      t.text('status').notNullable().defaultTo('pendiente');
      t.integer('attempts').notNullable().defaultTo(0);
      /** Qué pasó, en llano: se lee en la pantalla. */
      t.text('note');
      /** La `U-A-50` que escribió la Suite en el destino (`kdm1.c6`). */
      t.text('receipt_folio');
      t.timestamp('receipt_written_at', { useTz: true });
      t.timestamp('discount_written_at', { useTz: true });
      /** Cómo quedó el embarque en el origen después del descuento: `R` con pendiente, `F` cerrado. */
      t.text('discount_state');
      /** Quién cerró el vale y cuándo: la persona que recibió. */
      t.uuid('closed_by');
      t.timestamp('closed_at', { useTz: true }).notNullable();
      t.timestamp('created_at', { useTz: true }).notNullable().defaultTo(knex.fn.now());
      t.uuid('created_by');
      t.timestamp('updated_at', { useTz: true }).notNullable().defaultTo(knex.fn.now());
      t.uuid('updated_by');
      t.unique(['tenant_id', 'session_id']);
      t.unique(['tenant_id', 'origin_branch', 'shipment_series', 'shipment_folio']);
    });
  }
  // Si la tabla ya existía de un `up` anterior sin la foto, se agrega (idempotente).
  if (!(await knex.schema.withSchema('commercial').hasColumn(TABLA, 'pending_snapshot'))) {
    await knex.schema.withSchema('commercial').alterTable(TABLA, (t) => { t.jsonb('pending_snapshot'); });
  }
  await knex.raw(`ALTER TABLE commercial.${TABLA} DROP CONSTRAINT IF EXISTS ${TABLA}_session_fk`);
  await knex.raw(`ALTER TABLE commercial.${TABLA} ADD CONSTRAINT ${TABLA}_session_fk
    FOREIGN KEY (tenant_id, session_id) REFERENCES commercial.receiving_sessions (tenant_id, id)`);

  const ck = async (nombre, expr) => {
    await knex.raw(`ALTER TABLE commercial.${TABLA} DROP CONSTRAINT IF EXISTS ${nombre}`);
    await knex.raw(`ALTER TABLE commercial.${TABLA} ADD CONSTRAINT ${nombre} CHECK (${expr})`);
  };
  await ck(`${TABLA}_status_ck`, `status IN (${ESTADOS.map((e) => `'${e}'`).join(',')})`);
  await ck(`${TABLA}_suc_ck`, `origin_branch ~ '^[0-9]{2}$' AND destination_branch ~ '^[0-9]{2}$' AND origin_branch <> destination_branch`);
  await ck(`${TABLA}_embarque_ck`, `shipment_series > 0 AND shipment_folio ~ '^[0-9]{7}$'`);
  // CASE y no AND: Postgres no promete el orden del AND, y jsonb_array_length revienta con algo que no es arreglo.
  await ck(`${TABLA}_received_ck`, `CASE WHEN jsonb_typeof(received) = 'array' THEN jsonb_array_length(received) > 0 ELSE false END`);
  await ck(`${TABLA}_snapshot_ck`, `pending_snapshot IS NULL OR CASE WHEN jsonb_typeof(pending_snapshot) = 'array' THEN jsonb_array_length(pending_snapshot) > 0 ELSE false END`);
  await ck(`${TABLA}_attempts_ck`, 'attempts >= 0');
  // La recepción escrita tiene su folio, y al revés.
  await ck(`${TABLA}_recepcion_ck`, `(receipt_folio IS NULL) = (receipt_written_at IS NULL) AND (receipt_folio IS NULL OR receipt_folio ~ '^[0-9]{7}$')`);
  // La alta va después de la foto: DT13 se comprueba contra el pendiente vivo antes de escribir en el destino.
  await ck(`${TABLA}_foto_ck`, 'receipt_written_at IS NULL OR pending_snapshot IS NOT NULL');
  // DT15: el origen sólo se descuenta cuando la recepción del destino ya salió.
  await ck(`${TABLA}_orden_ck`, 'discount_written_at IS NULL OR receipt_written_at IS NOT NULL');
  await ck(`${TABLA}_descuento_ck`, `(discount_state IS NULL OR discount_state IN ('R','F')) AND (discount_state IS NULL OR discount_written_at IS NOT NULL)`);
  await ck(`${TABLA}_escrito_ck`, `status <> 'escrito' OR (receipt_written_at IS NOT NULL AND discount_written_at IS NOT NULL)`);

  await knex.raw(`CREATE INDEX IF NOT EXISTS ${TABLA}_estado_idx ON commercial.${TABLA} (tenant_id, status, closed_at)`);

  await knex.raw(`ALTER TABLE commercial.${TABLA} ENABLE ROW LEVEL SECURITY`);
  await knex.raw(`ALTER TABLE commercial.${TABLA} FORCE ROW LEVEL SECURITY`);
  await knex.raw(`DROP POLICY IF EXISTS ${TABLA}_tenant ON commercial.${TABLA}`);
  await knex.raw(`CREATE POLICY ${TABLA}_tenant ON commercial.${TABLA}
                    USING (tenant_id = current_tenant_id())
                    WITH CHECK (tenant_id = current_tenant_id())`);
  await knex.raw(`REVOKE ALL ON commercial.${TABLA} FROM app_runtime`);
  await knex.raw(`GRANT SELECT, INSERT, UPDATE ON commercial.${TABLA} TO app_runtime`);
  await knex.raw(`COMMENT ON TABLE commercial.${TABLA} IS
    '[PQ.189] Un renglón por vale de traspaso cerrado con su interruptor encendido: lo recibido en unidad base por renglón del embarque, la foto del pendiente en el origen y el avance de las dos escrituras en Kepler (la U-A-50 en el destino y, después, el descuento del U-D-41 en el origen contra la foto). DT15, anexo T.5.'`);

  // ── 2. El interruptor ───────────────────────────────────────────────────────────────────────────────
  const tipos = await tiposActuales(knex);
  if (tipos.length && !tipos.includes(TIPO)) await rehacerCheck(knex, [...tipos, TIPO]);
  await knex.raw(`SELECT set_config('app.tenant_id', ?, true)`, [TENANT]);
  await knex('commercial.kepler_push_switch')
    .insert(SUCURSALES.map((s) => ({
      tenant_id: TENANT, sucursal: s, tipo: TIPO, encendida: false, tope_dia: 1,
      nota: 'Nace apagado (PQ.189, DT14: la 07 recibe de la 08). Se enciende con la clave de Kepler puesta y los GRANT en la 07 y la 08; tope 1 = el canario que corre Edgar.',
    })))
    .onConflict(['tenant_id', 'sucursal', 'tipo']).ignore();
};

/** Deshace EXACTAMENTE lo que hizo el `up`, ni una fila más. */
exports.down = async function down(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);
  await knex.raw(`SELECT set_config('app.tenant_id', ?, true)`, [TENANT]);
  await knex('commercial.kepler_push_switch').where({ tenant_id: TENANT, tipo: TIPO }).del();
  const tipos = (await tiposActuales(knex)).filter((t) => t !== TIPO);
  if (tipos.length) await rehacerCheck(knex, tipos);
  await knex.raw(`DROP TABLE IF EXISTS commercial.${TABLA}`);
};
