/**
 * `[ICR.8E.9]` El motivo de una captura que el supervisor agrega en un nivel YA CERRADO («se saltaron este producto»).
 *
 * Quién y cuándo ya los guarda la captura (`applied_by`, `applied_at`); faltaba el porqué. Vacío en las capturas de siempre.
 * Una columna que admite nulos y sin valor por omisión: no reescribe la tabla ni frena a quien cuenta.
 */
const T = 'inventory_count_scan_log';

exports.up = async function up(knex) {
  if (!(await knex.schema.withSchema('commercial').hasColumn(T, 'late_reason'))) {
    await knex.schema.withSchema('commercial').alterTable(T, (t) => {
      t.text('late_reason').nullable();
    });
  }
  await knex.raw(
    `COMMENT ON COLUMN commercial.${T}.late_reason IS '[ICR.8E.9] Por qué se agregó esta captura con el nivel ya cerrado (la agrega un supervisor del folio). NULL = una captura normal.'`,
  );
  const { rows } = await knex.raw(`SELECT count(*)::int AS n FROM commercial.${T} WHERE late_reason IS NOT NULL`);
  console.log(`[ICR.8E.9] ${T}.late_reason lista; ${rows[0].n} capturas con motivo.`);
};

exports.down = async function down(knex) {
  if (await knex.schema.withSchema('commercial').hasColumn(T, 'late_reason')) {
    await knex.schema.withSchema('commercial').alterTable(T, (t) => {
      t.dropColumn('late_reason');
    });
  }
};
