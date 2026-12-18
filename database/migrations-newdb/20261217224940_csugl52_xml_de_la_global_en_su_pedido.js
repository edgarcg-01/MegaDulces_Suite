'use strict';
/**
 * `[CSU.GL.5.2]` — **El XML de la factura global, guardado en su pedido al timbrarla.** Anexo TF
 * (`docs/IMPLEMENTACION/FASES/FASE_CSU_ANEXO_TICKETS_SIN_FACTURA_2026-12-01.md` §8i, R5b), D9 a (Edgar, 2026-12-17): el XML de
 * una global recién timbrada sale de la respuesta de Kepler y se guarda en su pedido, en la misma escritura que la pasa a
 * `escrito`. Así se imprime y se baja en cuanto se timbra, sin esperar a que llegue por ContPAQi.
 *
 * ── Lo medido antes (sólo lectura, 2026-12-17) ──────────────────────────────────────────────
 *  · De las 758 globales de los 90 días anteriores, 23 no tienen XML en `fiscal.cfdis`; la del piloto tardó más de 14 h.
 *  · La respuesta de Kepler trae el CFDI completo: con 734 globales reales, la verificación del sello que usa el código valida
 *    las 734 y rechaza las 734 con un centavo cambiado.
 *
 * Una columna que puede ir vacía (`kepler_cfdi_xml`): vacía mientras no se timbra, si el comprobante no pasó las comprobaciones
 * o si la respuesta se perdió. La restricción dice que sólo hay XML en un pedido escrito (o dado de baja después) y con su UUID.
 * `app_runtime` ya tiene SELECT, INSERT y UPDATE sobre la tabla: alcanzan a la columna nueva. No toca filas.
 *
 * Idempotente.
 *
 * @param { import("knex").Knex } knex
 */
exports.up = async function up(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);
  if (!(await knex.schema.withSchema('finance').hasColumn('global_invoice_kepler_writes', 'kepler_cfdi_xml'))) {
    await knex.schema.withSchema('finance').alterTable('global_invoice_kepler_writes', (t) => {
      t.text('kepler_cfdi_xml');
    });
  }
  await knex.raw(`ALTER TABLE finance.global_invoice_kepler_writes DROP CONSTRAINT IF EXISTS global_invoice_kepler_writes_xml_ck`);
  await knex.raw(`ALTER TABLE finance.global_invoice_kepler_writes ADD CONSTRAINT global_invoice_kepler_writes_xml_ck
    CHECK (kepler_cfdi_xml IS NULL OR (status IN ('escrito', 'de_baja') AND kepler_uuid IS NOT NULL))`);
  await knex.raw(`COMMENT ON COLUMN finance.global_invoice_kepler_writes.kepler_cfdi_xml IS
    '[CSU.GL.5.2] El CFDI timbrado (sólo el nodo cfdi:Comprobante) que trajo la respuesta de Kepler, guardado al pasar a escrito después de comprobar su sello, su timbre y que UUID, serie, folio y total son los de esta global. Vacío si no pasó o si la respuesta se perdió: su XML llega por ContPAQi.'`);
};

/** Deshace EXACTAMENTE lo que hizo el `up`, ni una fila más. */
exports.down = async function down(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);
  await knex.raw(`ALTER TABLE finance.global_invoice_kepler_writes DROP CONSTRAINT IF EXISTS global_invoice_kepler_writes_xml_ck`);
  if (await knex.schema.withSchema('finance').hasColumn('global_invoice_kepler_writes', 'kepler_cfdi_xml')) {
    await knex.schema.withSchema('finance').alterTable('global_invoice_kepler_writes', (t) => {
      t.dropColumn('kepler_cfdi_xml');
    });
  }
};
