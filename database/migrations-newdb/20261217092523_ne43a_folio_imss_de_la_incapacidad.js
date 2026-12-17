'use strict';
/**
 * `[NE.4.3]` R3 — **La incapacidad guarda su folio del IMSS**, para poder mandarla a NomiPAQ.
 *
 * En NomiPAQ cada día de incapacidad (enfermedad general, maternidad, riesgo de trabajo) cuelga de una
 * tarjeta con el folio del IMSS (`nom_nom10018`). La Suite no lo guardaba: sin él, una incapacidad
 * capturada en la Suite no se puede mandar y RH tendría que volver a teclearla. Edgar decidió el
 * 2026-12-17 que el primer archivo para NomiPAQ lleve también las incapacidades, con su folio.
 *
 * Dos columnas en `hr.attendance_incidents`, las dos opcionales: el folio llega cuando la persona trae
 * el papel del IMSS, a veces días después de faltar, así que se puede capturar después (la Suite lo
 * pide antes de mandar, no al capturar).
 *  · `imss_folio`: dos letras y seis dígitos (`AB123456`), la forma de 109 de los 110 folios que RH
 *    tecleó en NomiPAQ en 2026.
 *  · `imss_case`: `inicial` o `subsecuente` (la primera incapacidad del caso o una continuación).
 *  · Sólo en incapacidad, maternidad y riesgo de trabajo.
 *
 * ── Lo medido antes (prod, sólo lectura, 2026-12-17) ────────────────────────────────────────────
 *  · `app_runtime` tiene INSERT y UPDATE de tabla completa: las columnas nuevas no piden permiso aparte.
 *  · 21 incapacidades y 97 vacaciones capturadas en la Suite, ninguna con folio en la nota.
 *
 * Compatible con el código desplegado: columnas opcionales; el código de hoy no las lee ni las escribe.
 * Las pruebas negativas corren aquí mismo y se deshacen. Idempotente.
 *
 * @param { import("knex").Knex } knex
 */

const TAG = '[ne43a_folio_imss]';
const TIPOS = `('incapacidad', 'maternidad', 'riesgo_trabajo')`;

exports.up = async function up(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);
  await knex.raw(`ALTER TABLE hr.attendance_incidents ADD COLUMN IF NOT EXISTS imss_folio text`);
  await knex.raw(`ALTER TABLE hr.attendance_incidents ADD COLUMN IF NOT EXISTS imss_case text`);
  await knex.raw(`COMMENT ON COLUMN hr.attendance_incidents.imss_folio IS
    '[NE.4.3] Folio del IMSS de la incapacidad (AB123456). Sólo incapacidad, maternidad y riesgo de trabajo. Se pide antes de mandar a NomiPAQ.'`);
  await knex.raw(`COMMENT ON COLUMN hr.attendance_incidents.imss_case IS
    '[NE.4.3] inicial = primera incapacidad del caso; subsecuente = continuación.'`);

  await knex.raw(`ALTER TABLE hr.attendance_incidents DROP CONSTRAINT IF EXISTS attendance_incidents_imss_ck`);
  await knex.raw(`ALTER TABLE hr.attendance_incidents ADD CONSTRAINT attendance_incidents_imss_ck CHECK (
      (imss_folio IS NULL OR imss_folio ~ '^[A-Z]{2}[0-9]{6}$')
      AND (imss_case IS NULL OR imss_case IN ('inicial', 'subsecuente'))
      AND ((imss_folio IS NULL AND imss_case IS NULL) OR incident_type IN ${TIPOS})
    )`);
  console.log(`${TAG} columnas imss_folio e imss_case y su restricción puestas`);

  // ── Pruebas negativas: la base rechaza lo que no es un folio, aunque lo intente la app ────────
  const { rows: [inc] } = await knex.raw(`SELECT id FROM hr.attendance_incidents WHERE incident_type IN ${TIPOS} LIMIT 1`);
  const { rows: [otra] } = await knex.raw(`SELECT id FROM hr.attendance_incidents WHERE incident_type NOT IN ${TIPOS} LIMIT 1`);
  const casos = [];
  if (inc) {
    casos.push(['folio_sin_forma', `UPDATE hr.attendance_incidents SET imss_folio = 'ab12' WHERE id = '${inc.id}'`]);
    casos.push(['caso_inventado', `UPDATE hr.attendance_incidents SET imss_folio = 'AB123456', imss_case = 'otro' WHERE id = '${inc.id}'`]);
  }
  if (otra) casos.push(['folio_en_vacaciones', `UPDATE hr.attendance_incidents SET imss_folio = 'AB123456' WHERE id = '${otra.id}'`]);
  for (const [nombre, sql] of casos) {
    await knex.raw('SAVEPOINT ne43a');
    let acepto = true;
    try { await knex.raw(sql); } catch { acepto = false; }
    await knex.raw('ROLLBACK TO SAVEPOINT ne43a');
    if (acepto) throw new Error(`${TAG} la base ACEPTÓ ${nombre}`);
  }
  if (inc) {
    // Control: un folio bien formado en una incapacidad sí entra.
    await knex.raw('SAVEPOINT ne43a');
    await knex.raw(`UPDATE hr.attendance_incidents SET imss_folio = 'AB123456', imss_case = 'inicial' WHERE id = ?`, [inc.id]);
    await knex.raw('ROLLBACK TO SAVEPOINT ne43a');
  }
  console.log(`${TAG} ${casos.length} rechazos probados en rojo${casos.length ? `: ${casos.map((c) => c[0]).join(', ')}` : ' (base sin filas para probar)'}`);
};

exports.down = async function down(knex) {
  await knex.raw(`ALTER TABLE hr.attendance_incidents DROP CONSTRAINT IF EXISTS attendance_incidents_imss_ck`);
  await knex.raw(`ALTER TABLE hr.attendance_incidents DROP COLUMN IF EXISTS imss_case`);
  await knex.raw(`ALTER TABLE hr.attendance_incidents DROP COLUMN IF EXISTS imss_folio`);
};
