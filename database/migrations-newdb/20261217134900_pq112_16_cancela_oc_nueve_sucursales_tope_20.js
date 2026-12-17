'use strict';
/**
 * `[PQ.112.16]` — **«Cancelar en Kepler» de OC abiertas se enciende en las 9 sucursales, con tope de 20 al día.**
 *
 * Qué cambia, y nada más: las 9 filas `cancela_oc` de `commercial.kepler_push_switch` quedan `encendida = true` y
 * `tope_dia = 20`. Hasta hoy sólo la 08 estaba encendida, con tope 1.
 *
 * Por qué (Edgar, 2026-12-17: «sí, enciéndelo con tope 20»). El C0 de `[PQ.112.16]` encontró 81 OC viejas de la
 * Suite, escritas en cajas antes de `[PQ.112.7]`, que siguen sin vale en Kepler en las 9 sucursales y sólo se pueden
 * cerrar cancelándolas. Con tope 1 y sólo en la 08, cancelarlas tomaría meses. Compras confirma cada una antes
 * de cancelar (con Francisco preguntando a los proveedores), y cada cancelación lleva su motivo.
 *
 * ── Lo medido antes (sólo lectura, 2026-12-17) ──────────────────────────────────────────────
 *  · El canario de la 08 canceló 8 OC del 19-nov al 16-dic, sin ningún rechazo, y las 8 están en `C` en Kepler.
 *  · Los permisos de `kepler_push` para cancelar están en los 9 servidores (verificados el 2026-11-13, 11 de 11).
 *  · Las guardias del servidor no cambian: sólo una OC sin vale vivo, motivo obligatorio y la llave
 *    `COMPRAS_OC_CANCELAR` (`oc-cancelacion.service.ts`).
 *
 * ⛔ Lo que NO hace: no toca ningún otro tipo de interruptor (filtra `tipo = 'cancela_oc'`) ni agrega filas: si una
 *    sucursal no tiene la suya, se declara y no se inventa.
 *
 * ⚠️ Sólo hace UPDATE: la compuerta del despliegue la clasifica NO_MEDIDO. Se aplica a mano, una por una, en
 *    cuanto se empuja.
 *
 * Idempotente: correrla dos veces deja lo mismo.
 *
 * @param { import("knex").Knex } knex
 */

const TIPO = 'cancela_oc';
const TOPE = 20;
const SUCURSALES = ['00', '01', '02', '03', '04', '05', '06', '07', '08'];
const NOTA =
  '[PQ.112.16] Cancelar OC en Kepler desde oc-abiertas: ENCENDIDA en las 9 con tope 20/dia desde el 2026-12-17 ' +
  '(Edgar), para cancelar las OC viejas de la Suite en cajas sin vale. Canario previo: la 08 con tope 1, 8 de 8 sin rechazo.';
// Las notas tal como estaban en prod el 2026-12-17 (leídas en sólo lectura), para que el `down` las deje iguales.
const NOTA_ANTES_08 =
  '[PQ.110] Cancelar OC en Kepler desde oc-abiertas. ENCENDIDA el 2026-11-13 por orden de Edgar (PM): canario en la 08, ' +
  '1 por dia. Antes: apagada hasta el ensayo verde y los GRANT (ambos hechos el 2026-11-13).';
const NOTA_ANTES_OTRAS =
  '[PQ.110] Cancelar OC en Kepler desde oc-abiertas: apagada hasta el ensayo verde y los GRANT; canario de 1 por día';

async function leer(knex) {
  return (
    await knex.raw(
      `SELECT sucursal, encendida, tope_dia FROM commercial.kepler_push_switch WHERE tipo = ? ORDER BY sucursal`,
      [TIPO],
    )
  ).rows;
}
const linea = (rows) => rows.map((r) => `${r.sucursal}:${r.encendida ? 'on' : 'off'}/${r.tope_dia ?? 'NULL'}`).join(' ');

exports.up = async function up(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);
  if (!(await knex.schema.withSchema('commercial').hasTable('kepler_push_switch'))) {
    console.log('  commercial.kepler_push_switch no existe: nada que hacer');
    return;
  }
  const antes = await leer(knex);
  console.log(`  antes:   ${linea(antes)}`);
  const faltan = SUCURSALES.filter((s) => !antes.some((r) => r.sucursal === s));
  if (faltan.length) console.log(`  ⛔ sin fila ${TIPO} (no se inventa): ${faltan.join(', ')}`);

  const r = await knex.raw(
    `UPDATE commercial.kepler_push_switch
        SET encendida = true, tope_dia = ?, nota = ?, updated_at = now()
      WHERE tipo = ? AND sucursal = ANY(?)`,
    [TOPE, NOTA, TIPO, SUCURSALES],
  );
  console.log(`  filas tocadas: ${r.rowCount} (esperado ${SUCURSALES.length - faltan.length})`);

  const despues = await leer(knex);
  console.log(`  despues: ${linea(despues)}`);
  const mal = despues.filter((d) => SUCURSALES.includes(d.sucursal) && !(d.encendida && Number(d.tope_dia) === TOPE));
  if (mal.length) throw new Error(`no quedaron encendidas con tope ${TOPE}: ${linea(mal)}`);
  const otros = (
    await knex.raw(`SELECT count(*)::int n FROM commercial.kepler_push_switch WHERE tipo <> ? AND nota = ?`, [TIPO, NOTA])
  ).rows[0].n;
  console.log(`  control: interruptores de otro tipo con esta nota: ${otros} (esperado 0)`);
};

/** Deshace EXACTAMENTE lo que hizo el `up`: la 08 encendida con tope 1 y las otras 8 apagadas con tope 1. */
exports.down = async function down(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);
  if (!(await knex.schema.withSchema('commercial').hasTable('kepler_push_switch'))) return;
  await knex.raw(
    `UPDATE commercial.kepler_push_switch SET encendida = true, tope_dia = 1, nota = ?, updated_at = now()
      WHERE tipo = ? AND sucursal = '08'`,
    [NOTA_ANTES_08, TIPO],
  );
  await knex.raw(
    `UPDATE commercial.kepler_push_switch SET encendida = false, tope_dia = 1, nota = ?, updated_at = now()
      WHERE tipo = ? AND sucursal = ANY(?) AND sucursal <> '08'`,
    [NOTA_ANTES_OTRAS, TIPO, SUCURSALES],
  );
  console.log(`  revertido: ${linea(await leer(knex))}`);
};
