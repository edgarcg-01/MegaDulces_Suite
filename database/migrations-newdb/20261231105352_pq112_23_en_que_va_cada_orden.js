'use strict';
/**
 * `[PQ.112.23]` — **Lo que las personas contestan de una orden de compra, y cómo se deshace un cierre** (DR46, Edgar 2026-12-31).
 *
 * ── 1. La bitácora de la orden: `commercial.receiving_order_events` ────────────────────────────────────────────
 * Sólo se agrega; nada se edita ni se borra (ley 3). En qué va una orden se sigue leyendo de Kepler y de lo escaneado; aquí
 * queda sólo lo que ningún documento dice:
 *  · `stopped`: la orden se detuvo y a Compras se le avisó. Un renglón por orden y por motivo.
 *  · `same_goods` / `separate_goods`: Compras contestó si lo escaneado es la misma mercancía que ya entró con otra orden.
 *  · `moved`: Recepción pasó lo escaneado a la orden con la que entró.
 *  · `rest_later`: al querer cerrar con faltantes, el resto viene después: la orden sigue abierta.
 *  · `closed_unlabeled` / `closed_missing`: se cerró con faltantes, que están aquí sin etiqueta o que no llegaron.
 *  · `arrived_different`: ya entró, pero no fue lo que se pidió. A Compras se le avisó.
 *  · `truck_without_order`: llegó un camión sin orden. `attended`: Compras ya atendió un aviso.
 *
 * ── 2. Un cierre se puede anular ───────────────────────────────────────────────────────────────────────────────
 * Si Compras dice que es la misma mercancía, el cierre de la orden equivocada no vale y la orden vuelve a «Por llegar». El
 * cierre no se borra: queda `anulado`, y la llave por orden sólo cuenta los que valen. Hasta hoy un cierre no tenía salida.
 *
 * ── 3. Lo escaneado cambia de orden ────────────────────────────────────────────────────────────────────────────
 * Las cajas ya llevan su etiqueta pegada, así que no se anulan y rehacen: se les cambia la orden, con su evento por caja.
 *
 * ── Medido antes (sólo lectura, prod, 2026-12-31) ──────────────────────────────────────────────────────────────
 *  · 15 cierres en `purchase_entry_kepler_writes`, todos de la 01; uno sigue `pendiente` y su mercancía ya entró con otras
 *    dos órdenes: si se captura su vale, la Suite la escribiría otra vez.
 *  · La app puede editar en las cajas y en los renglones sólo su estado y su caducidad, no su orden.
 *
 * Compatible con el código que ya está en prod: nadie escribe `anulado` hasta que llegue el nuevo. Idempotente.
 *
 * @param { import("knex").Knex } knex
 */

const EVENTOS = 'receiving_order_events';
const CIERRES = 'purchase_entry_kepler_writes';
const CLASES = ['stopped', 'same_goods', 'separate_goods', 'moved', 'rest_later', 'closed_unlabeled', 'closed_missing', 'arrived_different', 'truck_without_order', 'attended'];
exports.CLASES = CLASES;

/** La lista de valores que hoy acepta un CHECK, leída de la propia restricción: no se reescribe de memoria. */
async function valoresDe(knex, tabla, restriccion) {
  const { rows } = await knex.raw(
    `SELECT pg_get_constraintdef(oid) AS def FROM pg_constraint WHERE conrelid = ?::regclass AND conname = ?`, [`commercial.${tabla}`, restriccion]);
  return rows.length ? [...rows[0].def.matchAll(/'([a-z_]+)'::text/g)].map((m) => m[1]) : [];
}

async function check(knex, tabla, nombre, expresion) {
  await knex.raw(`ALTER TABLE commercial.${tabla} DROP CONSTRAINT IF EXISTS ${nombre}`);
  await knex.raw(`ALTER TABLE commercial.${tabla} ADD CONSTRAINT ${nombre} CHECK (${expresion})`);
}

/** El CHECK de los eventos de caja no lleva nombre propio en la migración que lo creó: se busca por su columna. */
async function checkDelEvento(knex) {
  const { rows } = await knex.raw(
    `SELECT conname FROM pg_constraint WHERE conrelid = 'commercial.receiving_box_events'::regclass AND contype = 'c' AND pg_get_constraintdef(oid) LIKE '%evento%'`);
  return rows.map((r) => r.conname);
}

const lista = (v) => v.map((x) => `'${x}'`).join(',');

exports.up = async function up(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);

  // ── 1. La bitácora ──────────────────────────────────────────────────────────────────────────────────
  if (!(await knex.schema.withSchema('commercial').hasTable(EVENTOS))) {
    await knex.raw(`
      CREATE TABLE commercial.${EVENTOS} (
        id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        tenant_id    uuid NOT NULL,
        sucursal     text NOT NULL,
        oc_folio     text,
        kind         text NOT NULL,
        detail       jsonb NOT NULL DEFAULT '{}'::jsonb,
        replies_to   uuid REFERENCES commercial.${EVENTOS} (id),
        request_key  text NOT NULL,
        created_at   timestamptz NOT NULL DEFAULT now(),
        created_by   text NOT NULL,
        CONSTRAINT ${EVENTOS}_request_uq UNIQUE (tenant_id, request_key)
      )`);
  }
  await check(knex, EVENTOS, `${EVENTOS}_kind_ck`, `kind IN (${lista(CLASES)})`);
  await check(knex, EVENTOS, `${EVENTOS}_suc_ck`, `sucursal ~ '^[0-9]{2}$'`);
  await check(knex, EVENTOS, `${EVENTOS}_request_ck`, `length(btrim(request_key)) BETWEEN 1 AND 120`);
  // Sólo el camión sin orden no tiene orden. El IS NOT NULL no sobra: con un nulo, la comparación da nulo y el CHECK lo deja pasar.
  await check(knex, EVENTOS, `${EVENTOS}_oc_ck`, `CASE WHEN kind = 'truck_without_order' THEN oc_folio IS NULL WHEN kind = 'attended' AND oc_folio IS NULL THEN true ELSE oc_folio IS NOT NULL AND oc_folio ~ '^[0-9A-Za-z-]{1,20}$' END`);
  await check(knex, EVENTOS, `${EVENTOS}_replies_ck`, `kind <> 'attended' OR replies_to IS NOT NULL`);
  // Un aviso se contesta una sola vez: dos personas a la vez, la segunda choca.
  await knex.raw(`CREATE UNIQUE INDEX IF NOT EXISTS ${EVENTOS}_una_respuesta_uq ON commercial.${EVENTOS} (tenant_id, replies_to) WHERE replies_to IS NOT NULL`);
  await knex.raw(`CREATE INDEX IF NOT EXISTS ${EVENTOS}_orden_idx ON commercial.${EVENTOS} (tenant_id, sucursal, oc_folio, created_at)`);
  await knex.raw(`ALTER TABLE commercial.${EVENTOS} ENABLE ROW LEVEL SECURITY`);
  await knex.raw(`ALTER TABLE commercial.${EVENTOS} FORCE ROW LEVEL SECURITY`);
  await knex.raw(`DROP POLICY IF EXISTS ${EVENTOS}_tenant ON commercial.${EVENTOS}`);
  await knex.raw(`CREATE POLICY ${EVENTOS}_tenant ON commercial.${EVENTOS}
      USING (tenant_id = public.current_tenant_id()) WITH CHECK (tenant_id = public.current_tenant_id())`);
  // Una tabla nueva de `commercial` nace editable por la app: se quita y se da sólo leer y agregar.
  await knex.raw(`REVOKE ALL ON commercial.${EVENTOS} FROM app_runtime`);
  await knex.raw(`GRANT SELECT, INSERT ON commercial.${EVENTOS} TO app_runtime`);

  // ── 2. Un cierre anulado ────────────────────────────────────────────────────────────────────────────
  const estados = await valoresDe(knex, CIERRES, `${CIERRES}_status_ck`);
  if (!estados.length) throw new Error(`No se encontró ${CIERRES}_status_ck: no se adivina qué estados acepta.`);
  if (!estados.includes('anulado')) await check(knex, CIERRES, `${CIERRES}_status_ck`, `status IN (${lista([...estados, 'anulado'])})`);
  // Primero la llave nueva y luego se suelta la anterior: en ningún momento queda sin llave.
  await knex.raw(`CREATE UNIQUE INDEX IF NOT EXISTS ${CIERRES}_oc_vale_uq ON commercial.${CIERRES} (tenant_id, sucursal, oc_folio) WHERE status <> 'anulado'`);
  await knex.raw(`ALTER TABLE commercial.${CIERRES} DROP CONSTRAINT IF EXISTS ${CIERRES}_oc_uq`);

  // ── 3. Cambiar de orden ─────────────────────────────────────────────────────────────────────────────
  await knex.raw(`GRANT UPDATE (oc_folio) ON commercial.receiving_boxes TO app_runtime`);
  await knex.raw(`GRANT UPDATE (oc_folio, fuera_de_oc) ON commercial.receiving_scan_lines TO app_runtime`);
  const nombres = await checkDelEvento(knex);
  if (nombres.length !== 1) throw new Error(`Se esperaba un CHECK de «evento» en receiving_box_events y hay ${nombres.length}.`);
  const eventos = await valoresDe(knex, 'receiving_box_events', nombres[0]);
  if (!eventos.includes('cambio_de_orden')) await check(knex, 'receiving_box_events', nombres[0], `evento IN (${lista([...eventos, 'cambio_de_orden'])})`);

  console.log(`[PQ.112.23] bitácora de la orden lista; ${CIERRES} acepta «anulado» y las cajas pueden cambiar de orden.`);
};

exports.down = async function down(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);
  const { rows } = await knex.raw(`SELECT
      (SELECT count(*)::int FROM commercial.${CIERRES} WHERE status = 'anulado') AS anulados,
      (SELECT count(*)::int FROM commercial.receiving_box_events WHERE evento = 'cambio_de_orden') AS cambios,
      (SELECT count(*)::int FROM commercial.${EVENTOS}) AS eventos`);
  const n = rows[0];
  if (n.anulados || n.cambios || n.eventos) throw new Error(`No se revierte: hay ${n.anulados} cierre(s) anulado(s), ${n.cambios} caja(s) cambiada(s) de orden y ${n.eventos} evento(s), y se perderían.`);
  await knex.raw(`DROP TABLE commercial.${EVENTOS}`);
  await knex.raw(`ALTER TABLE commercial.${CIERRES} ADD CONSTRAINT ${CIERRES}_oc_uq UNIQUE (tenant_id, sucursal, oc_folio)`);
  await knex.raw(`DROP INDEX commercial.${CIERRES}_oc_vale_uq`);
  await check(knex, CIERRES, `${CIERRES}_status_ck`, `status IN (${lista((await valoresDe(knex, CIERRES, `${CIERRES}_status_ck`)).filter((e) => e !== 'anulado'))})`);
  const [nombre] = await checkDelEvento(knex);
  await check(knex, 'receiving_box_events', nombre, `evento IN (${lista((await valoresDe(knex, 'receiving_box_events', nombre)).filter((e) => e !== 'cambio_de_orden'))})`);
  await knex.raw(`REVOKE UPDATE (oc_folio) ON commercial.receiving_boxes FROM app_runtime`);
  await knex.raw(`REVOKE UPDATE (oc_folio, fuera_de_oc) ON commercial.receiving_scan_lines FROM app_runtime`);
};
