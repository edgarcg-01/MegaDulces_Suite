'use strict';
/**
 * `[PQ.112.6]` — **La bandeja de la orden de entrada `X-A-40` hacia Kepler, y su interruptor** (E4b, anexo R §9b, ficha de E4).
 *
 * Esta migración NO enciende nada.
 *
 * ── 1. La bandeja: un renglón por OC cerrada ─────────────────────────────────────────────────────────────────
 * `commercial.purchase_entry_kepler_writes`. «Cerrar recepción» (DR30, E4c) inserta aquí, en la MISMA transacción, lo
 * recibido de la OC (ley 6): la pasada del worker (E4d) busca el vale `X-A-37` que Recepción capturó en Kepler para esa
 * OC, lo cuadra contra lo recibido (DR31) y escribe la orden con `escribirOrdenEntrada` (`kepler-orden-entrada.ts`).
 *  · `received`: lo recibido por producto en la unidad base, congelado al cerrar (sueltas + kilos + piezas de sus cajas
 *    vigentes). Los reintentos mandan lo mismo, no lo recalculan.
 *  · `nearest_expiry`: la caducidad más próxima de las cajas (DR15). Se guarda; NO se escribe en Kepler mientras su
 *    columna en `kdm1` esté NO MEDIDA (M11).
 *  · La llave es la OC: desde la Suite una OC se cierra UNA vez (v1). Es la llave de idempotencia; la del lado de Kepler es
 *    el vale (una orden por vale, `ordenDelVale`).
 *  · `voucher_*`: el vale que encontró la pasada; `entry_folio`: la orden que quedó (`kdm1.c6`) y quién la capturó (la
 *    Suite, o una persona si Recepción la capturó a mano antes).
 *  · Los CHECK guardan el orden: no hay orden sin vale, ni `escrito` sin orden.
 *
 * ── 2. El interruptor: tipo `orden_entrada`, sólo la 01, APAGADO y con tope 1 ──────────────────────────────────
 * DR32: el canario de la escritura es Padre Hidalgo (01), donde están los permisos (`pq1126`) y los dos ensayos verdes.
 * Sin renglón, las demás quedan apagadas (falla cerrada).
 *
 * ── Lo medido antes (sólo lectura, prod, 2026-12-16) ─────────────────────────────────────────────────────────
 *  · `commercial.purchase_entry_kepler_writes` no existe; ningún renglón de `kepler_push_switch` es `orden_entrada`.
 *
 * Tabla nueva con `tenant_id` + auditoría + RLS forzada. `app_runtime` no borra: una escritura en Kepler no se olvida.
 * Idempotente.
 *
 * @param { import("knex").Knex } knex
 */

const TENANT = '00000000-0000-0000-0000-00000000d01c';
const TABLA = 'purchase_entry_kepler_writes';
const TIPO = 'orden_entrada';
const SUCURSALES = ['01'];
const ESTADOS = ['pendiente', 'escribiendo', 'escrito', 'rechazado', 'en_duda', 'apagado', 'a_mano'];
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
    await knex.raw(`
      CREATE TABLE commercial.${TABLA} (
        id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        tenant_id          uuid NOT NULL,
        sucursal           text NOT NULL,
        oc_folio           text NOT NULL,
        received           jsonb NOT NULL,
        nearest_expiry     date,
        voucher_series     integer,
        voucher_folio      text,
        status             text NOT NULL DEFAULT 'pendiente',
        attempts           integer NOT NULL DEFAULT 0,
        note               text,
        entry_folio        text,
        entry_captured_by  text,
        entry_written_at   timestamptz,
        closed_by          text NOT NULL,
        closed_at          timestamptz NOT NULL,
        created_at         timestamptz NOT NULL DEFAULT now(),
        created_by         text,
        updated_at         timestamptz NOT NULL DEFAULT now(),
        updated_by         text,
        CONSTRAINT ${TABLA}_oc_uq UNIQUE (tenant_id, sucursal, oc_folio)
      )`);
  }

  const ck = async (nombre, expr) => {
    await knex.raw(`ALTER TABLE commercial.${TABLA} DROP CONSTRAINT IF EXISTS ${nombre}`);
    await knex.raw(`ALTER TABLE commercial.${TABLA} ADD CONSTRAINT ${nombre} CHECK (${expr})`);
  };
  await ck(`${TABLA}_status_ck`, `status IN (${ESTADOS.map((e) => `'${e}'`).join(',')})`);
  await ck(`${TABLA}_suc_ck`, `sucursal ~ '^[0-9]{2}$'`);
  await ck(`${TABLA}_oc_ck`, `oc_folio ~ '^[0-9A-Za-z-]{1,20}$'`);
  // CASE y no AND: Postgres no promete el orden del AND, y jsonb_array_length revienta con algo que no es arreglo.
  await ck(`${TABLA}_received_ck`, `CASE WHEN jsonb_typeof(received) = 'array' THEN jsonb_array_length(received) > 0 ELSE false END`);
  await ck(`${TABLA}_attempts_ck`, 'attempts >= 0');
  await ck(`${TABLA}_vale_ck`, `(voucher_folio IS NULL) = (voucher_series IS NULL) AND (voucher_folio IS NULL OR (voucher_folio ~ '^[0-9]{7}$' AND voucher_series > 0))`);
  // La orden escrita tiene su folio, su vale y quién la capturó; y al revés.
  await ck(`${TABLA}_orden_ck`, `(entry_folio IS NULL) = (entry_written_at IS NULL) AND (entry_folio IS NULL) = (entry_captured_by IS NULL)
    AND (entry_folio IS NULL OR (entry_folio ~ '^[0-9]{7}$' AND voucher_folio IS NOT NULL))`);
  await ck(`${TABLA}_escrito_ck`, `status <> 'escrito' OR entry_folio IS NOT NULL`);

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
    '[PQ.112.6] Un renglón por OC cuya recepción se cerró en la Suite: lo recibido por producto en unidad base, la caducidad más próxima y el avance de la orden de entrada X-A-40 que la pasada escribe en Kepler contra el vale X-A-37 de esa OC. E4, anexo R §9b.'`);

  // ── 2. El interruptor ───────────────────────────────────────────────────────────────────────────────
  const tipos = await tiposActuales(knex);
  if (tipos.length && !tipos.includes(TIPO)) await rehacerCheck(knex, [...tipos, TIPO]);
  await knex.raw(`SELECT set_config('app.tenant_id', ?, true)`, [TENANT]);
  await knex('commercial.kepler_push_switch')
    .insert(SUCURSALES.map((s) => ({
      tenant_id: TENANT, sucursal: s, tipo: TIPO, encendida: false, tope_dia: 1,
      nota: 'Nace apagado (PQ.112.6, DR32: canario en Padre Hidalgo). Se enciende con el ensayo del escritor verde en la 01; tope 1 = el canario.',
    })))
    .onConflict(['tenant_id', 'sucursal', 'tipo']).ignore();
  const { rows: [sw] } = await knex.raw(
    `SELECT count(*)::int n, count(*) FILTER (WHERE encendida)::int encendidas FROM commercial.kepler_push_switch WHERE tipo = ?`, [TIPO]);
  console.log(`  [PQ.112.6] bandeja ${TABLA} lista · interruptor '${TIPO}': ${sw.n} renglón(es), ${sw.encendidas} encendido(s)`);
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
