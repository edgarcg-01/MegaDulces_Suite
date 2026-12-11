/**
 * [OPS.LAT.1] `analytics.cron_runs` acepta el estado `off`: un job APAGADO a propósito lo dice.
 *
 * Medido el 2026-12-10: dos jobs apagados por su interruptor (`caos_ingreso_conciliar`,
 * `caja_autollenado`) no escribían latido y el tablero de Salud BD los pintaba CRÍTICOS desde
 * octubre. Con `off` escriben «estoy apagado y por qué», y el tablero los pinta gris
 * (`veredictoApagado` en db-health).
 *
 * Sólo AGRANDA la lista de estados válidos: el código desplegado nunca escribe `off`, así que es
 * compatible en las dos direcciones. La bitácora `cron_run_log` no cambia: su trigger sólo copia
 * `ok` y `error`, y su propia restricción sigue igual.
 *
 * Idempotente: quita la restricción si existe y la pone con la lista nueva.
 */
const NUEVA = `CHECK (status = ANY (ARRAY['running'::text, 'ok'::text, 'error'::text, 'off'::text]))`;
const VIEJA = `CHECK (status = ANY (ARRAY['running'::text, 'ok'::text, 'error'::text]))`;

exports.up = async function up(knex) {
  await knex.raw('ALTER TABLE analytics.cron_runs DROP CONSTRAINT IF EXISTS cron_runs_status_valid');
  await knex.raw(`ALTER TABLE analytics.cron_runs ADD CONSTRAINT cron_runs_status_valid ${NUEVA}`);
  const { rows } = await knex.raw(
    `SELECT pg_get_constraintdef(oid) AS def FROM pg_constraint
      WHERE conrelid = 'analytics.cron_runs'::regclass AND conname = 'cron_runs_status_valid'`);
  console.log(`[OPS.LAT.1] cron_runs_status_valid = ${rows[0] && rows[0].def}`);
};

exports.down = async function down(knex) {
  // Un renglón `off` violaría la lista vieja: se borra (es un aviso, no una corrida; el job lo
  // vuelve a escribir si sigue apagado).
  const r = await knex.raw(`DELETE FROM analytics.cron_runs WHERE status = 'off'`);
  console.log(`[OPS.LAT.1] down: ${r.rowCount} aviso(s) de apagado borrados`);
  await knex.raw('ALTER TABLE analytics.cron_runs DROP CONSTRAINT IF EXISTS cron_runs_status_valid');
  await knex.raw(`ALTER TABLE analytics.cron_runs ADD CONSTRAINT cron_runs_status_valid ${VIEJA}`);
};
