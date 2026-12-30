'use strict';
/**
 * `[PQ.112.13]` — Lo recibido dice contra qué vale de Kepler se llenó su cantidad y cuánto faltaba en ese momento.
 *
 * Desde DR39 (Edgar, 2026-12-29) «Recibir compra» se llena con el vale y la persona sólo confirma o corrige. Sin esto no se
 * podría saber después qué se contó y qué sólo se aceptó, que es lo que Compras necesita cuando algo no cuadra:
 *  · `conteo` admite `vale`: se aceptó la cantidad que faltaba, sin cambiarla.
 *  · `voucher_folio` y `voucher_missing`: el vale y lo que faltaba (en la unidad base de la ficha) cuando se registró. Si la
 *    persona cambió la cantidad, la diferencia contra `voucher_missing` es lo que corrigió.
 *
 * ── Lo medido antes (sólo lectura, 2026-12-29) ──────────────────────────────────────────────
 *  · En la 01, 15 de las 20 OC recibidas en la Suite ya tenían su vale al empezar.
 *  · La cantidad del vale (`kdm2.c9`) va siempre en unidad base: 58 de 58 productos ya recibidos coinciden.
 *
 * Las columnas admiten NULL a propósito: la migración llega a producción antes que el código, y NULL es «sin vale» o
 * «anterior a esta columna». No se rellena lo de antes.
 *
 * Idempotente.
 *
 * @param { import("knex").Knex } knex
 */

const TABLA = 'receiving_scan_lines';

async function reglaDelConteo(knex, valores) {
  await knex.raw(`ALTER TABLE commercial.${TABLA} DROP CONSTRAINT IF EXISTS receiving_scan_lines_conteo_ck`);
  await knex.raw(`ALTER TABLE commercial.${TABLA} ADD CONSTRAINT receiving_scan_lines_conteo_ck CHECK (conteo IN (${valores}))`);
}

exports.up = async function up(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);
  if (!(await knex.schema.withSchema('commercial').hasColumn(TABLA, 'voucher_folio'))) {
    await knex.raw(`ALTER TABLE commercial.${TABLA} ADD COLUMN voucher_folio text`);
  }
  if (!(await knex.schema.withSchema('commercial').hasColumn(TABLA, 'voucher_missing'))) {
    await knex.raw(`
      ALTER TABLE commercial.${TABLA}
        ADD COLUMN voucher_missing numeric(14, 3)
        CONSTRAINT receiving_scan_lines_voucher_missing_ck CHECK (voucher_missing >= 0)`);
  }
  await reglaDelConteo(knex, `'escaneado', 'tecleado', 'vale'`);
  await knex.raw(`COMMENT ON COLUMN commercial.${TABLA}.conteo IS
    '[PQ.112.13] De donde salio la cantidad del envio: escaneado = una por una (con el lector, o con un toque si el producto no trae codigo: codigo_escaneado NULL); tecleado = se escribio; vale = se acepto la que faltaba del vale de Kepler, sin cambiarla. NULL = se escribio sin cajas y sin vale, o es anterior a esta columna.'`);
  await knex.raw(`COMMENT ON COLUMN commercial.${TABLA}.voucher_folio IS
    '[PQ.112.13] Folio del vale X-A-37 de Kepler con que se lleno la cantidad. NULL = no habia vale, no traia el producto, o es anterior a esta columna.'`);
  await knex.raw(`COMMENT ON COLUMN commercial.${TABLA}.voucher_missing IS
    '[PQ.112.13] Lo que faltaba de ese vale al registrar, en la unidad base de la ficha (unidad_base). Lo registrado menos esto es lo que la persona corrigio.'`);
  await knex.raw(`
    DO $$
    DECLARE col text;
    BEGIN
      IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'app_runtime') THEN RETURN; END IF;
      FOREACH col IN ARRAY ARRAY['conteo', 'voucher_folio', 'voucher_missing'] LOOP
        IF NOT has_column_privilege('app_runtime', 'commercial.${TABLA}', col, 'INSERT')
           OR has_column_privilege('app_runtime', 'commercial.${TABLA}', col, 'UPDATE') THEN
          RAISE EXCEPTION '[PQ.112.13] app_runtime debe poder registrar % y no cambiarlo', col;
        END IF;
      END LOOP;
    END $$`);
  console.log('  ✓ [PQ.112.13] receiving_scan_lines guarda el vale, lo que faltaba y si la cantidad se acepto');
};

/** Deshace lo que hizo el `up`. Si ya hay cantidades aceptadas del vale, la regla vieja no cabe y se dice. */
exports.down = async function down(knex) {
  const { rows } = await knex.raw(`SELECT count(*)::int AS n FROM commercial.${TABLA} WHERE conteo = 'vale'`);
  if (rows[0].n > 0) throw new Error(`[PQ.112.13] ${rows[0].n} registros ya dicen conteo = 'vale': no se deshace`);
  await reglaDelConteo(knex, `'escaneado', 'tecleado'`);
  await knex.raw(`ALTER TABLE commercial.${TABLA} DROP COLUMN IF EXISTS voucher_missing, DROP COLUMN IF EXISTS voucher_folio`);
};
