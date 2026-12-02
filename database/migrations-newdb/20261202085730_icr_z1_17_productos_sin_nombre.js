'use strict';
/**
 * `[ICR.Z1.17]` — **Lo que se anota sin nombre lo ve el supervisor, y no se pierde.**
 *
 * En cuadre a cero, lo que no se anota con su producto pasa a cero: es una merma falsa. Cuando un
 * código de barras no casa con ningún producto, el servidor contesta 404 `CODIGO_DESCONOCIDO` y la
 * captura se queda SÓLO en el teléfono (Dexie, bandeja «ambiguo» sin candidatos): el supervisor no
 * se entera y, si el contador no la resuelve, la mercancía contada no entra al folio.
 *
 * ── Lo que agrega (aditivo) ─────────────────────────────────────────────────────────────────
 *  1. `commercial.inventory_count_unidentified_scans` (dato PROPIO: la anotación de una persona,
 *     no una copia del ODS). Una fila por escaneo rechazado con `CODIGO_DESCONOCIDO` (llave
 *     `count_id + scan_uuid`, el mismo `scan_uuid` del teléfono): código, cantidad, unidad, rack,
 *     nivel, vuelta, quién y cuándo. Se resuelve cuando ese `scan_uuid` entra a la bitácora
 *     (lo resuelva el contador o el supervisor); `resolved_*` dice quién le puso nombre.
 *  2. `commercial.inventory_count_scan_log.scanned_barcode` varchar(64) NULL: el código que se
 *     ESCANEÓ cuando la captura entra con `product_id` («¿No es este producto?»). Sin él no se
 *     pueden leer los códigos cruzados. NULL = no lo mandó (pantalla vieja): nada se reinterpreta.
 *
 * ── Lo medido antes (sólo lectura, base local) ──────────────────────────────────────────────
 *  · `inventory_count_scan_log` no guarda el código escaneado: no existe ninguna columna con él.
 *  · La bandeja de ambiguos vive en `inventory-offline.service.ts` (`ambiguousFor`), sólo en Dexie.
 *
 * Seguridad: tabla nueva + columna nullable sin default (no reescribe la tabla). La API desplegada
 * no las usa. ⛔ El código de ICR.Z1.17 SÍ las lee (compuerta y panel): va ANTES de soltarlo; sin
 * ella la compuerta bloquea con «no se pudo saber si quedan productos sin nombre».
 *
 * Idempotente. tenant_id + audit + RLS forzado; grant sin DELETE.
 *
 * @param { import("knex").Knex } knex
 */

const ESQ = 'commercial';
const SIN = `${ESQ}.inventory_count_unidentified_scans`;
const LOG = `${ESQ}.inventory_count_scan_log`;

exports.up = async function up(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);

  if (!(await knex.schema.withSchema(ESQ).hasTable('inventory_count_unidentified_scans'))) {
    await knex.schema.withSchema(ESQ).createTable('inventory_count_unidentified_scans', (t) => {
      t.uuid('id').notNullable().defaultTo(knex.raw('gen_random_uuid()')).primary();
      t.uuid('tenant_id').notNullable();
      t.uuid('count_id').notNullable();
      t.uuid('scan_uuid').notNullable();
      t.string('barcode', 64).notNullable();
      t.decimal('quantity', 14, 3).notNullable();
      t.string('unit', 16);
      t.decimal('unit_factor', 14, 4);
      t.string('capture_kind', 10);
      t.smallint('capture_pass');
      t.uuid('aisle_id');
      t.uuid('bin_id');
      t.uuid('counted_by').notNullable();
      t.timestamp('client_captured_at', { useTz: true });
      t.uuid('resolved_product_id');
      t.uuid('resolved_by');
      t.timestamp('resolved_at', { useTz: true });
      t.timestamp('created_at', { useTz: true }).notNullable().defaultTo(knex.fn.now());
      t.uuid('created_by');
      t.timestamp('updated_at', { useTz: true }).notNullable().defaultTo(knex.fn.now());
      t.uuid('updated_by');
      t.unique(['tenant_id', 'count_id', 'scan_uuid'], { indexName: 'commercial_inv_unidentified_unica' });
      t.index(['count_id'], 'idx_inv_unidentified_count');
    });
    await knex.raw(`ALTER TABLE ${SIN} ADD CONSTRAINT fk_inv_unidentified_tenant FOREIGN KEY (tenant_id) REFERENCES identity.tenants(id) ON DELETE RESTRICT`);
    await knex.raw(`ALTER TABLE ${SIN} ADD CONSTRAINT fk_inv_unidentified_count FOREIGN KEY (count_id) REFERENCES ${ESQ}.inventory_counts(id) ON DELETE CASCADE`);
    await knex.raw(`ALTER TABLE ${SIN} ENABLE ROW LEVEL SECURITY`);
    await knex.raw(`ALTER TABLE ${SIN} FORCE ROW LEVEL SECURITY`);
    await knex.raw(`DROP POLICY IF EXISTS tenant_isolation ON ${SIN}`);
    await knex.raw(`
      CREATE POLICY tenant_isolation ON ${SIN}
        USING (tenant_id = public.current_tenant_id())
        WITH CHECK (tenant_id = public.current_tenant_id())`);
    await knex.raw(`COMMENT ON TABLE ${SIN} IS 'ICR.Z1.17 Escaneo con un codigo que no casa con ningun producto (404 CODIGO_DESCONOCIDO). El supervisor lo ve y le pone nombre; mientras su scan_uuid no este en la bitacora, esta pendiente y la compuerta no firma.'`);
  }
  await knex.raw(`GRANT SELECT, INSERT, UPDATE ON ${SIN} TO app_runtime`);

  if (!(await knex.schema.withSchema(ESQ).hasColumn('inventory_count_scan_log', 'scanned_barcode'))) {
    await knex.raw(`ALTER TABLE ${LOG} ADD COLUMN scanned_barcode text NULL`);
    await knex.raw(`COMMENT ON COLUMN ${LOG}.scanned_barcode IS 'ICR.Z1.17 El codigo que se escaneo cuando la captura entro con product_id. Sirve para leer codigos cruzados. NULL = no lo mando.'`);
  }
};

/** Deshace EXACTAMENTE lo que hizo el `up`, ni una fila más. */
exports.down = async function down(knex) {
  await knex.raw(`ALTER TABLE ${LOG} DROP COLUMN IF EXISTS scanned_barcode`);
  await knex.schema.withSchema(ESQ).dropTableIfExists('inventory_count_unidentified_scans');
};
