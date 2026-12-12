'use strict';
/**
 * `[CSU.46]` C2 — **Los tickets de un cliente con nombre entran a la misma cola que los de CONTADO, con su interruptor
 * propio por sucursal.** Anexo TF (`docs/IMPLEMENTACION/FASES/FASE_CSU_ANEXO_TICKETS_SIN_FACTURA_2026-12-01.md` §8f),
 * ficha firmada por Edgar el 2026-12-11 (D3). Esta migración NO enciende nada.
 *
 * ── 1. La clave del cliente en la cola ───────────────────────────────────────────────────────────────────────
 * `finance.ticket_invoice_kepler_writes.customer_code` (texto, NULL): la clave del cliente del ticket (`kdm1.c10`) cuando
 * NO es CONTADO. NULL = CONTADO, así que las filas de hoy (2,924, todas `escrito`, medido en prod el 2026-12-11) quedan
 * igual. Sirve a dos cosas:
 *   1. la pasada sabe qué interruptor y qué tope aplican a cada ticket sin preguntarle a Kepler;
 *   2. el escritor comprueba que el ticket sigue siendo de ese cliente (si alguien le cambió el cliente en Kepler, no se
 *      factura a nombre de otro).
 * La restricción impide los dos valores ambiguos: vacía o «CONTADO» (los de CONTADO van con NULL, uno solo camino).
 *
 * ── 2. El interruptor: tipo `factura_no_fiscal_con_nombre`, sólo la 08, APAGADO y con tope 1 ─────────────────────
 * D3: la escritura de CONTADO ya está encendida en las ocho tiendas sin tope (medido en prod el 2026-12-11), y los
 * tickets con nombre empiezan aparte, con el canario en la 08 (donde más hay en curso) y tope 1: una factura, y la cajera
 * la da de baja en Kepler antes de subirlo. Sin renglón, las demás tiendas quedan apagadas (falla cerrada).
 *
 * Idempotente. `SET LOCAL lock_timeout` corto: la cola la usa el worker cada hora y no se hace fila delante de él.
 *
 * @param { import("knex").Knex } knex
 */

const TENANT = '00000000-0000-0000-0000-00000000d01c';
const TABLA = 'ticket_invoice_kepler_writes';
const COLUMNA = 'customer_code';
const CK_COLUMNA = 'ticket_invoice_kepler_writes_customer_ck';
const TIPO = 'factura_no_fiscal_con_nombre';
const SUCURSALES = ['08'];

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

  // ── 1. La clave del cliente ──────────────────────────────────────────────────────────────────────────────────
  if (!(await knex.schema.withSchema('finance').hasColumn(TABLA, COLUMNA))) {
    await knex.schema.withSchema('finance').alterTable(TABLA, (t) => t.text(COLUMNA).nullable());
  }
  await knex.raw(`ALTER TABLE finance.${TABLA} DROP CONSTRAINT IF EXISTS ${CK_COLUMNA}`);
  await knex.raw(`ALTER TABLE finance.${TABLA} ADD CONSTRAINT ${CK_COLUMNA}
    CHECK (${COLUMNA} IS NULL OR (btrim(${COLUMNA}) <> '' AND btrim(${COLUMNA}) <> 'CONTADO'))`);
  await knex.raw(`COMMENT ON COLUMN finance.${TABLA}.${COLUMNA} IS
    '[CSU.46] La clave del cliente del ticket (kdm1.c10) cuando no es CONTADO. NULL = CONTADO. La pasada elige con ella el interruptor (factura_no_fiscal o factura_no_fiscal_con_nombre) y el escritor comprueba que el ticket siga siendo de ese cliente.'`);

  // ── 2. El interruptor ────────────────────────────────────────────────────────────────────────────────────────
  const tipos = await tiposActuales(knex);
  if (tipos.length && !tipos.includes(TIPO)) await rehacerCheck(knex, [...tipos, TIPO]);
  await knex.raw(`SELECT set_config('app.tenant_id', ?, true)`, [TENANT]);
  await knex('commercial.kepler_push_switch')
    .insert(SUCURSALES.map((s) => ({
      tenant_id: TENANT, sucursal: s, tipo: TIPO, encendida: false, tope_dia: 1,
      nota: 'Nace apagado (CSU.46, D3). Se enciende DESPUÉS del ensayo verde en md, de los GRANT de kduj y de la baja ensayada; tope 1 = el canario: una factura, y la cajera la da de baja antes de subirlo.',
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
  await knex.raw(`ALTER TABLE finance.${TABLA} DROP CONSTRAINT IF EXISTS ${CK_COLUMNA}`);
  if (await knex.schema.withSchema('finance').hasColumn(TABLA, COLUMNA)) {
    await knex.schema.withSchema('finance').alterTable(TABLA, (t) => t.dropColumn(COLUMNA));
  }
};
