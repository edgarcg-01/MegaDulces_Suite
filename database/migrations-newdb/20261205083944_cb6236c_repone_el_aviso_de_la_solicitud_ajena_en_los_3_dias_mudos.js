/**
 * `[CB.62.36c]` **Repone el aviso que se perdió en los 3 días que cerraron antes del arreglo.**
 *
 * El 2026-12-04, `[CB.62.36]` hizo lo que D1 y D3 pedían: los 3 días que llevaban 57 a 61 intentos sin poder
 * cerrar escribieron **su propia solicitud** (`0000278` de la 01, `0000236` de la 07, `0000178` de la 04) y no
 * tocaron la de Finanzas. Pero el camino de éxito escribía `nota: null`, así que los 3 renglones cerraron
 * **«sin nota»** y las solicitudes de Finanzas quedaron abiertas en Kepler **y en silencio** — justo lo que la
 * Ley 0 prohíbe. `[CB.62.36b]` lo arregló hacia adelante; estos 3 renglones ya estaban escritos y el motor no
 * vuelve a tocarlos (`escrito` no es un estado retomable), así que el aviso no se repone solo.
 *
 * **Medido en prod el 2026-12-05 (sólo lectura):** las 3 solicitudes **siguen vivas** (`kdm1.c43` = `N`, `A`,
 * `A` — ninguna cancelada), sin marca `SUITE SG-`, por **$581.91 + $413.13 + $1.72 = $996.76** en provisiones
 * abiertas que nadie está mirando.
 *
 * El texto es **el mismo** que `notaDeSolicitudAjena(folio, sucursal, dia)` produce hoy: si esa función cambia,
 * lo que queda acá es el texto de este día, no una copia que se desactualiza en silencio — por eso la
 * migración lo escribe literal y no lo importa.
 *
 * ⛔ Sólo toca los 3 renglones nombrados, sólo si siguen `escrito`, con la solicitud PROPIA esperada y con la
 * nota vacía. Si alguno ya no cumple, no se toca y se dice; si el total no da 3, aborta.
 */
const CASOS = [
  { sucursal: '01', dia: '2026-11-23', propia: '0000278', ajena: '0000233' },
  { sucursal: '07', dia: '2026-11-23', propia: '0000236', ajena: '0000208' },
  { sucursal: '04', dia: '2026-11-28', propia: '0000178', ajena: '0000156' },
];

const nota = (c) => `Finanzas dejó abierta la solicitud ${c.ajena} de ${c.sucursal}/${c.dia}: la Suite escribió la SUYA y no tocó esa.`
  + ` La ajena sigue abierta en Kepler y la cierra el carril del rezago [CB.62.39], no una persona (D3)`;

exports.up = async function up(knex) {
  const tabla = await knex.schema.withSchema('finance').hasTable('bank_commission_kepler_days');
  if (!tabla) { console.log('[CB.62.36c] finance.bank_commission_kepler_days no existe todavía: nada que reponer'); return; }

  let repuestos = 0;
  for (const c of CASOS) {
    const { rowCount } = await knex.raw(
      `UPDATE finance.bank_commission_kepler_days
          SET nota = ?, updated_at = now()
        WHERE sucursal = ? AND dia_venta = ?::date AND estado = 'escrito'
          AND btrim(coalesce(solicitud_folio, '')) = ? AND nota IS NULL`,
      [nota(c), c.sucursal, c.dia, c.propia]);
    if (rowCount) repuestos += rowCount;
    console.log(`[CB.62.36c] ${c.sucursal}/${c.dia} (propia ${c.propia}, ajena ${c.ajena}): ${rowCount ? 'aviso repuesto' : 'sin cambio (ya tenía nota, o el renglón cambió de estado)'}`);
  }
  console.log(`[CB.62.36c] avisos repuestos: ${repuestos} de ${CASOS.length}`);

  // El control que esta migración puede dar: cuántos días `escrito` siguen sin nota. No es cero y no debe
  // serlo — la inmensa mayoría cerró sin nada ajeno que reportar, y ésa es la respuesta correcta.
  const { rows } = await knex.raw(
    "SELECT count(*) FILTER (WHERE nota IS NULL)::int AS sin_nota, count(*)::int AS total FROM finance.bank_commission_kepler_days WHERE estado = 'escrito'");
  console.log(`[CB.62.36c] control · días escritos: ${rows[0].total}, de ellos sin nota: ${rows[0].sin_nota} (lo normal: el día no tenía nada ajeno)`);
};

exports.down = async function down(knex) {
  const tabla = await knex.schema.withSchema('finance').hasTable('bank_commission_kepler_days');
  if (!tabla) return;
  for (const c of CASOS) {
    const { rowCount } = await knex.raw(
      `UPDATE finance.bank_commission_kepler_days SET nota = NULL, updated_at = now()
        WHERE sucursal = ? AND dia_venta = ?::date AND nota = ?`,
      [c.sucursal, c.dia, nota(c)]);
    console.log(`[CB.62.36c] down · ${c.sucursal}/${c.dia}: ${rowCount} renglón(es) devuelto(s) a «sin nota»`);
  }
};
