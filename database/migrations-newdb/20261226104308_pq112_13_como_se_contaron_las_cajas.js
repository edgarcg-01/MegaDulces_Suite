'use strict';
/**
 * `[PQ.112.13]` — Lo recibido dice cómo se contaron sus cajas: una por una, o escribiendo el total.
 *
 * Desde el 2026-12-26 el total se puede escribir siempre (cambia DR12, decisión de Edgar); antes, con 10 cajas o menos
 * se pasaba cada una. La pantalla ya mandaba el dato y el servidor lo validaba, pero no se guardaba.
 *
 * ── Lo medido antes (sólo lectura) ──────────────────────────────────────────────────────────
 *  · 62 registros en `commercial.receiving_scan_lines`, sin esta columna: quedan en NULL («no se registró»). No se
 *    rellenan, porque no hay de dónde saberlo.
 *  · `app_runtime` inserta a nivel tabla y actualiza por columna: la nueva la puede escribir al registrar y no cambiar.
 *
 * Admite NULL a propósito: esta migración llega a producción antes que el código, y el que está sirviendo no la manda.
 *
 * Idempotente.
 *
 * @param { import("knex").Knex } knex
 */

exports.up = async function up(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);
  if (!(await knex.schema.withSchema('commercial').hasColumn('receiving_scan_lines', 'conteo'))) {
    await knex.raw(`
      ALTER TABLE commercial.receiving_scan_lines
        ADD COLUMN conteo text
        CONSTRAINT receiving_scan_lines_conteo_ck CHECK (conteo IN ('escaneado', 'tecleado'))`);
  }
  await knex.raw(`COMMENT ON COLUMN commercial.receiving_scan_lines.conteo IS
    '[PQ.112.13] Como se contaron las cajas del envio: escaneado = una por una (con el lector, o con un toque si el producto no trae codigo: codigo_escaneado NULL); tecleado = se escribio el total. NULL = el envio no lleva cajas, o es anterior a esta columna.'`);
  await knex.raw(`
    DO $$
    BEGIN
      IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'app_runtime') AND (
           NOT has_column_privilege('app_runtime', 'commercial.receiving_scan_lines', 'conteo', 'INSERT')
           OR has_column_privilege('app_runtime', 'commercial.receiving_scan_lines', 'conteo', 'UPDATE')) THEN
        RAISE EXCEPTION '[PQ.112.13] app_runtime debe poder registrar conteo y no cambiarlo';
      END IF;
    END $$`);
  console.log('  ✓ [PQ.112.13] receiving_scan_lines.conteo lista (la app lo registra y no lo cambia)');
};

/** Deshace EXACTAMENTE lo que hizo el `up`: la columna es nueva. */
exports.down = async function down(knex) {
  await knex.raw(`ALTER TABLE commercial.receiving_scan_lines DROP COLUMN IF EXISTS conteo`);
};
