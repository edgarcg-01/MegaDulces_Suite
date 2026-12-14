/**
 * `[MCP.40.4.1]` — **El ticket de preventa deja de tener tope por día en Padre Hidalgo (01).**
 *
 * Qué cambia, y nada más: la fila `ticket_preventa` / `01` de `commercial.kepler_push_switch` pasa de
 * `tope_dia = 1` a `tope_dia = NULL`. La compuerta sólo frena cuando el tope NO es nulo
 * (`ticket-kepler.compuerta.ts`: `if (e.interruptor.tope != null && e.interruptor.escritosHoy >= e.interruptor.tope)`),
 * así que con `NULL` deja de contar escrituras y la cajera puede cobrar los pedidos del día.
 *
 * Por qué ahora (Edgar, 2026-12-14). El canario corrió: con tope 1 la Suite escribió DOS tickets reales en
 * Kepler, los dos en la 01 caja 4 — `PD-2026-03546` → folio `0004206` (11-dic) y `PD-2026-03707` → folio
 * `0004250` (14-dic). Detrás del tope esperan 589 pedidos `confirmed` de preventa de la 01 en 30 días, y 7 de
 * hoy; con tope 1 el carril cobra uno por día.
 *
 * ⛔ Lo que esta migración NO hace, para que nadie lo suponga:
 *   - **No amplía sucursales.** `SUCURSALES_V1 = ['01']` y `CAJA_RUTA_V1 = { '01': 4 }` son constantes del
 *     CÓDIGO (`ticket-kepler.compuerta.ts`), no datos: agregar filas aquí para la 02, 05 o 07 no serviría de
 *     nada hasta que se despliegue el código, y hace falta el dato de qué caja es la de la ruta en cada una.
 *   - **No toca ningún otro interruptor**: filtra por `tipo = 'ticket_preventa'` y `sucursal = '01'`.
 *   - **No quita las guardias de correctitud**, que siguen enteras: pedido confirmado y revisado, cliente con
 *     clave de Kepler, ruta con vendedor, caja 4 abierta con la apertura de hoy, granel pesado y —la que
 *     importa— «ya tiene ticket en Kepler: se liga, no se escribe otro».
 *
 * ⚠️ NO MEDIDO: que los importes de los dos tickets del canario cuadren con su pedido. Se intentó el 14-dic y
 * el instrumento resultó inválido (el join `kdm1`/`kdm2` por `c6` devolvió 61 renglones y $770 para un pedido
 * de $995.84, que no es creíble). Queda como control a correr con el mapa de `docs/ERP_KEPLER.md`.
 */
const TIPO = 'ticket_preventa';
const SUCURSAL = '01';
const NOTA =
  '[MCP.40.4.1] Sin tope por dia desde el 2026-12-14 (Edgar: «activemos la escritura y quitemos restricciones»). ' +
  'El canario con tope 1 escribio 2 tickets: 0004206 (PD-2026-03546, 11-dic) y 0004250 (PD-2026-03707, 14-dic). ' +
  'Las guardias de correctitud siguen enteras; el alcance sigue siendo la 01 caja 4 por SUCURSALES_V1 del codigo.';

exports.up = async function up(knex) {
  await knex.raw("SET LOCAL lock_timeout = '5s'");

  const existe = await knex.schema.withSchema('commercial').hasTable('kepler_push_switch');
  if (!existe) {
    console.log('  commercial.kepler_push_switch no existe: nada que hacer');
    return;
  }

  const antes = await knex.raw(
    `SELECT sucursal, encendida, tope_dia FROM commercial.kepler_push_switch WHERE tipo = ? AND sucursal = ?`,
    [TIPO, SUCURSAL],
  );
  if (!antes.rows.length) {
    console.log(`  ⛔ no hay fila ${TIPO}/${SUCURSAL}: no se inventa, se declara y se sale`);
    return;
  }
  const a = antes.rows[0];
  console.log(`  antes: encendida=${a.encendida} tope_dia=${a.tope_dia === null ? 'NULL' : a.tope_dia}`);

  const r = await knex.raw(
    `UPDATE commercial.kepler_push_switch
        SET tope_dia = NULL, encendida = true, nota = ?, updated_at = now()
      WHERE tipo = ? AND sucursal = ?`,
    [NOTA, TIPO, SUCURSAL],
  );
  console.log(`  filas tocadas: ${r.rowCount} (esperado 1)`);

  const d = (
    await knex.raw(`SELECT sucursal, encendida, tope_dia FROM commercial.kepler_push_switch WHERE tipo = ? AND sucursal = ?`, [
      TIPO,
      SUCURSAL,
    ])
  ).rows[0];
  console.log(`  despues: encendida=${d.encendida} tope_dia=${d.tope_dia === null ? 'NULL (sin tope)' : d.tope_dia}`);

  const otros = (
    await knex.raw(`SELECT count(*)::int n FROM commercial.kepler_push_switch WHERE tipo = ? AND sucursal <> ?`, [TIPO, SUCURSAL])
  ).rows[0].n;
  console.log(`  control: otras sucursales de ${TIPO} sin tocar: ${otros}`);
};

exports.down = async function down(knex) {
  await knex.raw("SET LOCAL lock_timeout = '5s'");
  const existe = await knex.schema.withSchema('commercial').hasTable('kepler_push_switch');
  if (!existe) return;
  const r = await knex.raw(
    `UPDATE commercial.kepler_push_switch
        SET tope_dia = 1, nota = '[MCP.40.4.1] Vuelta al canario de tope 1 por el down de la migracion.', updated_at = now()
      WHERE tipo = ? AND sucursal = ?`,
    [TIPO, SUCURSAL],
  );
  console.log(`  revertido a tope 1: ${r.rowCount} fila(s)`);
};
