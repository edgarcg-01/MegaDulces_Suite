'use strict';
/**
 * `[PQ.112.13]` — **Recibir contra la OC, en sombra** (E2a de la recepción por escaneo en CEDIS, anexo R §9b).
 *
 * Dos tablas nuevas y una columna; ninguna copia algo de Kepler:
 *
 *  1. `commercial.receiving_scan_lines` — lo recibido de UN producto de UNA OC en un envío del Andén: cuántas
 *     piezas sueltas (unidad base) y, si va por kilo, cuántos kilos. Las cajas de ese envío son filas de
 *     `receiving_boxes` que la apuntan (`scan_line_id`). Marca si el producto no venía en la OC (DR26).
 *     Repetir el envío no duplica: llave `request_key` única.
 *  2. `commercial.receiving_barcode_links` — un código de barras que Kepler no conoce, ligado por quien recibe a un
 *     producto de la OC (DR20). Nace `pendiente`; Compras lo confirma o lo rechaza en E3 (`[PQ.112.14]`). Mientras
 *     está pendiente, el Andén ya lo usa para ese producto en esa sucursal.
 *  3. `commercial.receiving_boxes.scan_line_id` — la caja dice de qué producto recibido salió. Nullable: las cajas
 *     de E1 (sin OC) no lo tienen.
 *
 * En sombra NADA de esto mueve existencia ni escribe en Kepler: Recepción sigue capturando la orden de entrada
 * X-A-40, y la comparación (E2c) cruza estas filas contra ella.
 *
 * ── Lo medido antes (sólo lectura, pg-prod, 2026-12-15) ─────────────────────────────────────
 *  · OC de CEDIS (`analytics.erp_purchase_orders`, sucursal 00): 120 abiertas en 120 días. Sus renglones de 30 días
 *    vienen en CJA 732, PAQ 560, PZA 230, KG 180 — todos con piezas por caja (`erp_purchase_doc_lines.unidades_por_caja`).
 *    ⇒ los kilos van en su propia columna con decimales (M5: casi todos traen fracción).
 *  · De 1,715 productos que llegan en caja, 8 tienen el código de su caja en la ficha (M1): casi todo pasa una vez
 *    por «código sin producto». `catalog.product_barcodes` lo llena un importador, sin quién ligó ni estado, y la
 *    bandeja del 13+13 (`inventory_count_unidentified_scans`) está atada al folio de conteo y no tiene la
 *    confirmación de Compras: por eso la tabla de ligas es nueva (ley 9, declarado en el anexo).
 *
 * ── Reglas que la base hace cumplir ─────────────────────────────────────────────────────────
 *  · Nada se borra: la línea se anula (estado + quién, cuándo, por qué); la liga se confirma o se rechaza.
 *  · Un código vive ligado a un solo producto por sucursal mientras no lo rechacen.
 *  · La app sólo puede actualizar el estado y sus columnas; lo capturado queda como se capturó (REVOKE explícito:
 *    las tablas nuevas de `commercial` nacen editables por `app_runtime`, `20260526100001`).
 *
 * Idempotente.
 *
 * @param { import("knex").Knex } knex
 */

exports.up = async function up(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);

  // ── 1. Lo recibido de un producto de la OC ───────────────────────────────────────────────
  if (!(await knex.schema.withSchema('commercial').hasTable('receiving_scan_lines'))) {
    await knex.raw(`
      CREATE TABLE commercial.receiving_scan_lines (
        id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        tenant_id        uuid NOT NULL,
        sucursal         text NOT NULL CHECK (sucursal ~ '^[0-9]{2}$'),
        oc_folio         text NOT NULL CHECK (length(btrim(oc_folio)) > 0),
        sku              text NOT NULL,
        nombre           text,
        unidad_base      text NOT NULL,
        codigo_escaneado text,
        fuera_de_oc      boolean NOT NULL DEFAULT false,
        sueltas          numeric(14,3) NOT NULL DEFAULT 0 CHECK (sueltas >= 0),
        kilos            numeric(12,3) CHECK (kilos IS NULL OR kilos > 0),
        request_key      uuid NOT NULL,
        dia_recepcion    date NOT NULL,
        estado           text NOT NULL DEFAULT 'vigente' CHECK (estado IN ('vigente', 'anulada')),
        anulada_at       timestamptz,
        anulada_by       text,
        anulada_motivo   text,
        created_by       text NOT NULL,
        created_at       timestamptz NOT NULL DEFAULT now(),
        updated_by       text,
        updated_at       timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT receiving_scan_lines_anulada_completa CHECK (
          (estado = 'vigente' AND anulada_at IS NULL AND anulada_by IS NULL AND anulada_motivo IS NULL)
          OR (estado = 'anulada' AND anulada_at IS NOT NULL AND anulada_by IS NOT NULL
              AND length(btrim(coalesce(anulada_motivo, ''))) > 0)
        )
      )`);
  }
  await knex.raw(`CREATE UNIQUE INDEX IF NOT EXISTS ux_receiving_scan_lines_llave ON commercial.receiving_scan_lines (tenant_id, request_key)`);
  await knex.raw(`CREATE INDEX IF NOT EXISTS ix_receiving_scan_lines_oc ON commercial.receiving_scan_lines (tenant_id, sucursal, oc_folio, sku)`);

  // ── 2. El código ligado en el andén ──────────────────────────────────────────────────────
  if (!(await knex.schema.withSchema('commercial').hasTable('receiving_barcode_links'))) {
    await knex.raw(`
      CREATE TABLE commercial.receiving_barcode_links (
        id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        tenant_id    uuid NOT NULL,
        sucursal     text NOT NULL CHECK (sucursal ~ '^[0-9]{2}$'),
        barcode      text NOT NULL CHECK (barcode ~ '^[0-9A-Za-z]+$'),
        sku          text NOT NULL,
        oc_folio     text,
        estado       text NOT NULL DEFAULT 'pendiente' CHECK (estado IN ('pendiente', 'confirmado', 'rechazado')),
        ligado_by    text NOT NULL,
        ligado_at    timestamptz NOT NULL DEFAULT now(),
        resuelto_by  text,
        resuelto_at  timestamptz,
        motivo       text,
        updated_by   text,
        updated_at   timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT receiving_barcode_links_resuelto_completo CHECK (
          (estado = 'pendiente' AND resuelto_by IS NULL AND resuelto_at IS NULL)
          OR (estado = 'confirmado' AND resuelto_by IS NOT NULL AND resuelto_at IS NOT NULL)
          OR (estado = 'rechazado' AND resuelto_by IS NOT NULL AND resuelto_at IS NOT NULL
              AND length(btrim(coalesce(motivo, ''))) > 0)
        )
      )`);
  }
  // Un código, un producto por sucursal mientras viva la liga.
  await knex.raw(`
    CREATE UNIQUE INDEX IF NOT EXISTS ux_receiving_barcode_links_vivo
      ON commercial.receiving_barcode_links (tenant_id, sucursal, barcode)
      WHERE estado IN ('pendiente', 'confirmado')`);
  await knex.raw(`CREATE INDEX IF NOT EXISTS ix_receiving_barcode_links_estado ON commercial.receiving_barcode_links (tenant_id, estado, ligado_at)`);

  // ── 3. La caja dice de qué producto recibido salió ───────────────────────────────────────
  if (!(await knex.schema.withSchema('commercial').hasColumn('receiving_boxes', 'scan_line_id'))) {
    await knex.raw(`ALTER TABLE commercial.receiving_boxes ADD COLUMN scan_line_id uuid REFERENCES commercial.receiving_scan_lines(id)`);
  }
  await knex.raw(`CREATE INDEX IF NOT EXISTS ix_receiving_boxes_scan_line ON commercial.receiving_boxes (tenant_id, scan_line_id)`);

  // ── RLS ──────────────────────────────────────────────────────────────────────────────────
  for (const tabla of ['receiving_scan_lines', 'receiving_barcode_links']) {
    await knex.raw(`ALTER TABLE commercial.${tabla} ENABLE ROW LEVEL SECURITY`);
    await knex.raw(`ALTER TABLE commercial.${tabla} FORCE ROW LEVEL SECURITY`);
    await knex.raw(`
      DO $$ BEGIN
        IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname='commercial' AND tablename='${tabla}' AND policyname='tenant_isolation') THEN
          CREATE POLICY tenant_isolation ON commercial.${tabla}
            USING (tenant_id = current_tenant_id()) WITH CHECK (tenant_id = current_tenant_id());
        END IF;
      END $$`);
  }

  // ── Permisos de la app ───────────────────────────────────────────────────────────────────
  await knex.raw(`
    DO $$ BEGIN
      IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'app_runtime') THEN
        REVOKE UPDATE, DELETE, TRUNCATE ON commercial.receiving_scan_lines FROM app_runtime;
        GRANT SELECT, INSERT ON commercial.receiving_scan_lines TO app_runtime;
        GRANT UPDATE (estado, anulada_at, anulada_by, anulada_motivo, updated_by, updated_at)
          ON commercial.receiving_scan_lines TO app_runtime;
        REVOKE UPDATE, DELETE, TRUNCATE ON commercial.receiving_barcode_links FROM app_runtime;
        GRANT SELECT, INSERT ON commercial.receiving_barcode_links TO app_runtime;
        GRANT UPDATE (estado, resuelto_by, resuelto_at, motivo, updated_by, updated_at)
          ON commercial.receiving_barcode_links TO app_runtime;
        -- La migración se verifica a sí misma: si un privilegio por omisión se cuela, no se aplica.
        IF has_table_privilege('app_runtime', 'commercial.receiving_scan_lines', 'DELETE')
           OR has_column_privilege('app_runtime', 'commercial.receiving_scan_lines', 'sku', 'UPDATE')
           OR has_column_privilege('app_runtime', 'commercial.receiving_scan_lines', 'kilos', 'UPDATE')
           OR has_table_privilege('app_runtime', 'commercial.receiving_barcode_links', 'DELETE')
           OR has_column_privilege('app_runtime', 'commercial.receiving_barcode_links', 'sku', 'UPDATE')
           OR has_column_privilege('app_runtime', 'commercial.receiving_barcode_links', 'barcode', 'UPDATE')
           OR has_column_privilege('app_runtime', 'commercial.receiving_boxes', 'scan_line_id', 'UPDATE')
           OR NOT has_column_privilege('app_runtime', 'commercial.receiving_scan_lines', 'estado', 'UPDATE')
           OR NOT has_column_privilege('app_runtime', 'commercial.receiving_barcode_links', 'estado', 'UPDATE') THEN
          RAISE EXCEPTION '[PQ.112.13] los permisos de app_runtime no quedaron como se pidieron';
        END IF;
      END IF;
    END $$`);

  await knex.raw(`COMMENT ON TABLE commercial.receiving_scan_lines IS
    '[PQ.112.13] Lo recibido de un producto de una OC en un envio del Anden (en sombra: no mueve existencia ni escribe en Kepler). Las cajas son filas de receiving_boxes con scan_line_id; aqui van las piezas sueltas (unidad base) y los kilos. No se borra: se anula.'`);
  await knex.raw(`COMMENT ON TABLE commercial.receiving_barcode_links IS
    '[PQ.112.13] Codigo de barras que Kepler no conoce, ligado por quien recibe a un producto (DR20). Pendiente hasta que Compras lo confirma o rechaza (E3).'`);
  console.log('  ✓ [PQ.112.13] receiving_scan_lines y receiving_barcode_links listas; receiving_boxes.scan_line_id (RLS forzada, permisos verificados)');
};

/** Deshace EXACTAMENTE lo que hizo el `up`: la columna y las dos tablas son nuevas. */
exports.down = async function down(knex) {
  await knex.raw(`DROP INDEX IF EXISTS commercial.ix_receiving_boxes_scan_line`);
  await knex.raw(`ALTER TABLE commercial.receiving_boxes DROP COLUMN IF EXISTS scan_line_id`);
  await knex.raw(`DROP TABLE IF EXISTS commercial.receiving_barcode_links`);
  await knex.raw(`DROP TABLE IF EXISTS commercial.receiving_scan_lines`);
};
