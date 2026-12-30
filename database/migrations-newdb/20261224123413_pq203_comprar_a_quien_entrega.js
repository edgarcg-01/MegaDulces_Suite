'use strict';
/**
 * `[PQ.203]` — **Comprarle a quien de verdad entrega: la marca de la línea y lo que se eligió** (R1, ficha
 * `FASE_PQ_PEDIDO_VERDAD_Y_CIERRE.md` §23, D57–D66 firmadas por Edgar el 2026-12-23).
 *
 * La mesa de Pedido compra a nombre de la línea del producto, y hay líneas que entrega otro proveedor.
 *
 * ⛔ Esta migración NO enciende ninguna línea: sin renglón vivo en la tabla, todo sale como hoy.
 *
 * ── 1. `commercial.purchase_open_supplier_lines` (D60) ──────────────────────────────────────────────────
 * Un renglón por cada vez que una línea se enciende. Apagar cierra el renglón (`disabled_*`) y volver a
 * encender abre otro: queda quién y cuándo, cada vez. Un índice único deja una sola marca viva por línea.
 *
 * ── 2. Tres columnas en `commercial.purchase_requisition_lines` (D58, D61) ──────────────────────────────
 *  · `line_supplier_id`: la línea del producto cuando se compró. `supplier_id` sigue siendo a quién se le compra.
 *    La necesitan el freno «ya está en Kepler» y el Calendario (D63).
 *  · `supplier_cost_source`: de dónde salió `unit_cost` — `last_receipt` (última entrada del elegido) o `captured`
 *    (lo tecleó el comprador).
 *  · `supplier_choice`: qué propuso la Suite y qué opciones vio el comprador.
 * Van las tres o ninguna. NULL = línea apagada, o renglón anterior a esto.
 *
 * ── Lo medido antes (sólo lectura, prod, 2026-12-23) ────────────────────────────────────────────────────
 *  · 0 de 10 órdenes a `CD012` recibidas en 90 días entraron a nombre de `CD012`.
 *
 * Tabla nueva con `tenant_id` + auditoría + RLS forzada; `app_runtime` no borra. Idempotente.
 *
 * @param { import("knex").Knex } knex
 */

const TABLA = 'purchase_open_supplier_lines';
const COLUMNAS = { line_supplier_id: 'uuid', supplier_cost_source: 'text', supplier_choice: 'jsonb' };
const CK = 'chk_purch_req_lines_supplier_choice';
const FK = 'fk_purch_req_lines_line_supplier';

exports.up = async function up(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);

  if (!(await knex.schema.withSchema('commercial').hasTable(TABLA))) {
    await knex.raw(`
      CREATE TABLE commercial.${TABLA} (
        id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        tenant_id    uuid NOT NULL,
        supplier_id  uuid NOT NULL,
        enabled_at   timestamptz NOT NULL DEFAULT now(),
        enabled_by   uuid NOT NULL,
        disabled_at  timestamptz,
        disabled_by  uuid,
        created_at   timestamptz NOT NULL DEFAULT now(),
        created_by   uuid,
        updated_at   timestamptz NOT NULL DEFAULT now(),
        updated_by   uuid,
        CONSTRAINT ${TABLA}_supplier_fk FOREIGN KEY (tenant_id, supplier_id)
          REFERENCES catalog.suppliers (tenant_id, id) ON DELETE RESTRICT,
        CONSTRAINT ${TABLA}_apagado_ck CHECK ((disabled_at IS NULL) = (disabled_by IS NULL)
          AND (disabled_at IS NULL OR disabled_at >= enabled_at))
      )`);
  }
  await knex.raw(`CREATE UNIQUE INDEX IF NOT EXISTS ${TABLA}_viva_uq
                    ON commercial.${TABLA} (tenant_id, supplier_id) WHERE disabled_at IS NULL`);
  await knex.raw(`ALTER TABLE commercial.${TABLA} ENABLE ROW LEVEL SECURITY`);
  await knex.raw(`ALTER TABLE commercial.${TABLA} FORCE ROW LEVEL SECURITY`);
  await knex.raw(`DROP POLICY IF EXISTS ${TABLA}_tenant ON commercial.${TABLA}`);
  await knex.raw(`CREATE POLICY ${TABLA}_tenant ON commercial.${TABLA}
                    USING (tenant_id = current_tenant_id())
                    WITH CHECK (tenant_id = current_tenant_id())`);
  await knex.raw(`REVOKE ALL ON commercial.${TABLA} FROM app_runtime`);
  await knex.raw(`GRANT SELECT, INSERT, UPDATE ON commercial.${TABLA} TO app_runtime`);
  await knex.raw(`COMMENT ON TABLE commercial.${TABLA} IS
    '[PQ.203] Lineas (proveedor del producto) en las que el comprador elige a quien se le compra. disabled_at NULL = encendida. D60.'`);

  for (const [col, tipo] of Object.entries(COLUMNAS)) {
    if (!(await knex.schema.withSchema('commercial').hasColumn('purchase_requisition_lines', col))) {
      await knex.raw(`ALTER TABLE commercial.purchase_requisition_lines ADD COLUMN ${col} ${tipo}`);
    }
  }
  await knex.raw(`ALTER TABLE commercial.purchase_requisition_lines DROP CONSTRAINT IF EXISTS ${CK}`);
  await knex.raw(`ALTER TABLE commercial.purchase_requisition_lines ADD CONSTRAINT ${CK} CHECK (
      (line_supplier_id IS NULL AND supplier_cost_source IS NULL AND supplier_choice IS NULL)
      OR (line_supplier_id IS NOT NULL AND supplier_cost_source IS NOT NULL AND supplier_choice IS NOT NULL
          AND supplier_id IS NOT NULL AND source_type = 'supplier'
          AND supplier_cost_source IN ('last_receipt', 'captured') AND jsonb_typeof(supplier_choice) = 'object'))`);
  const { rows } = await knex.raw(
    `SELECT 1 FROM pg_constraint WHERE conname = ? AND conrelid = 'commercial.purchase_requisition_lines'::regclass`, [FK]);
  if (!rows.length) {
    await knex.raw(`ALTER TABLE commercial.purchase_requisition_lines
        ADD CONSTRAINT ${FK} FOREIGN KEY (tenant_id, line_supplier_id)
        REFERENCES catalog.suppliers (tenant_id, id) ON DELETE RESTRICT`);
  }
  await knex.raw(`COMMENT ON COLUMN commercial.purchase_requisition_lines.line_supplier_id IS
    '[PQ.203] La linea del producto cuando se compro. supplier_id es a quien se le compra. NULL = linea apagada o renglon anterior.'`);
  await knex.raw(`COMMENT ON COLUMN commercial.purchase_requisition_lines.supplier_cost_source IS
    '[PQ.203] De donde salio unit_cost: last_receipt (ultima entrada del proveedor elegido) | captured (lo tecleo el comprador).'`);
  await knex.raw(`COMMENT ON COLUMN commercial.purchase_requisition_lines.supplier_choice IS
    '[PQ.203] Lo que propuso la Suite y las opciones que vio el comprador al elegir proveedor (D58).'`);
};

/** Deshace EXACTAMENTE lo que hizo el `up`, ni una fila más. */
exports.down = async function down(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);
  await knex.raw(`ALTER TABLE commercial.purchase_requisition_lines DROP CONSTRAINT IF EXISTS ${CK}`);
  await knex.raw(`ALTER TABLE commercial.purchase_requisition_lines DROP CONSTRAINT IF EXISTS ${FK}`);
  for (const col of Object.keys(COLUMNAS)) {
    await knex.raw(`ALTER TABLE commercial.purchase_requisition_lines DROP COLUMN IF EXISTS ${col}`);
  }
  await knex.raw(`DROP TABLE IF EXISTS commercial.${TABLA}`);
};
