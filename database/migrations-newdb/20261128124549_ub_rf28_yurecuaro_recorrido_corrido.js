'use strict';
/**
 * `[UB.RF.28]` — **Yurécuaro no se capturó por pares y nones: se capturó CORRIDA**, bajando por una
 * cara y volviendo por la otra. Edgar, 2026-11-28: *«me equivoqué hoy en asignar los racks de la
 * sucursal de Yurécuaro, los puse seguidos y no por pares ni nones, fui corrido»*.
 *
 * ⭐ **Y resulta que la numeración está bien.** Si se bajó por los racks 1…8 y se volvió por los
 * 9…15, entonces **el orden corrido ES el recorrido físico del pasillo**. Lo que está mal es que
 * `defaultPickSequence` ordena TODA sucursal como Padre Hidalgo —nones de ida, pares de vuelta—, y
 * eso en Yurécuaro manda a caminar el pasillo saltando un rack sí y uno no, y a volver por los que
 * se saltó.
 *
 * Por eso esta migración **no toca un solo código de ubicación**: las etiquetas ya están impresas y
 * pegadas en los anaqueles (lo confirmó Edgar), y renumerar habría costado reimprimir la tienda
 * entera para quedar exactamente igual de bien.
 *
 * ── Lo medido antes, en prod y en sólo lectura (2026-11-28) ─────────────────────────────────
 *  · **286 ubicaciones**, todas de Yurécuaro, todas creadas **ese mismo día** por `claudia_mata`,
 *    todas en zona tienda: pasillos A y B con 15 racks, C con 9, D con 4 y E con 4.
 *  · Los cinco pasillos son **rectángulos perfectos** (15×6, 15×6, 9×6, 4×6, 4×7): es un andamio
 *    generado por rango, no un censo — y la captura masiva por rango **sólo sabe numerar corrido**.
 *  · **255 de 286** cambian de lugar en la fila. Pasillo A, nivel 1: antes
 *    `TA011→TA031→TA051→TA071→TA091→TA111→TA131→TA151→TA141→…→TA021`; después
 *    `TA011→TA021→TA031→…→TA151`, que es el orden en que se caminó.
 *  · **188 asignaciones vivas, 183 productos, en 24 ubicaciones** (los 6 niveles de los racks 1 a 4
 *    del pasillo A). No se tocan: cuelgan de la ubicación, no de su orden de recorrido.
 *  · CONTROL de que el «antes» es el real, no una reconstrucción: la fórmula vigente aplicada a
 *    Padre Hidalgo reproduce sus **471 de 471** `pick_sequence` con **cero** diferencias.
 *  · CONTROL de que el alcance discrimina: si el WHERE fallara y alcanzara a todos, Padre Hidalgo
 *    cambiaría 412 filas. Por eso el WHERE va por almacén y se imprime cuántas tocó.
 *  · CONTROL de que es una permutación: 286 ubicaciones → **286 valores distintos**, ninguna
 *    pisa a otra ni se pierde.
 *
 * ⛔ **Lo que esta migración NO arregla, y hay que decir:** `defaultPickSequence` sigue asumiendo
 *    pares y nones para todas las sucursales. Mientras eso no se configure (`[UB.RF.29]`), una
 *    ubicación **nueva** de Yurécuaro nace otra vez con el orden de Padre Hidalgo, y convivirían
 *    dos órdenes en el mismo pasillo — que es justo lo que `[UB.RF.18]` quiso evitar. Lo mismo vale
 *    para lo que la pantalla DICE: `describeLocationCode` seguirá afirmando «frente de nones,
 *    enfrente del TA10», que en Yurécuaro es falso.
 *
 * ⚠️ Sólo hace UPDATE: no crea ningún objeto de esquema, así que la compuerta del despliegue la
 *    clasifica `NO_MEDIDO` y frena hasta que alguien la aplique. **Aplicar antes de soltar**, con
 *    `ops/prod/aplicar-migracion.sh`.
 *
 * Idempotente: recalcula de los datos de la propia fila, así que correrla dos veces da lo mismo.
 *
 * @param { import("knex").Knex } knex
 */

/** El recorrido CORRIDO: zona → pasillo → rack tal cual → nivel. Es el orden en que se camina. */
const CORRIDO = `
  (CASE zona WHEN 'T' THEN 0 ELSE 1 END) * 1000000
  + (ascii(upper(pasillo)) - 64) * 2 * 10000
  + rack * 10
  + nivel`;

/** La serpentina de `[UB.RF.18]`, que es lo que hay hoy y a lo que vuelve el `down`. */
const SERPENTINA = `
  (CASE zona WHEN 'T' THEN 0 ELSE 1 END) * 1000000
  + (ascii(upper(pasillo)) - 64) * 2 * 10000
  + (CASE WHEN rack % 2 = 1 THEN (rack + 1) / 2 ELSE 100 - rack / 2 END) * 10
  + nivel`;

/**
 * Sólo Yurécuaro, y dentro de ella sólo la familia que tiene pasillo, rack y nivel.
 * Se busca por **código y nombre a la vez**: el código `04` solo podría machar otra cosa el día que
 * se renumeren sucursales, y el nombre solo depende de cómo esté escrito el acento.
 */
const ALCANCE = `
  warehouse_id IN (
    SELECT id FROM commercial.warehouses
     WHERE code = '04' AND name ILIKE 'yur%'
  )
  AND familia = 'ubicacion'
  AND zona IS NOT NULL AND pasillo IS NOT NULL AND rack IS NOT NULL AND nivel IS NOT NULL
  AND pasillo ~ '^[A-Z]$'`;

exports.up = async function up(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);
  // El control va ANTES del UPDATE: si el alcance no encuentra a Yurécuaro (otro tenant, otro
  // código), se para y lo dice, en vez de informar «0 filas» como si fuera un resultado.
  const alcance = await knex.raw(
    `SELECT count(*)::int AS n FROM commercial.warehouse_bins WHERE ${ALCANCE}`,
  );
  const n = alcance.rows[0].n;
  if (n === 0) {
    console.log('[UB.RF.28] no hay ubicaciones de Yurecuaro en esta base: no se toca nada');
    return;
  }
  const r = await knex.raw(
    `UPDATE commercial.warehouse_bins SET pick_sequence = ${CORRIDO} WHERE ${ALCANCE}`,
  );
  console.log(`[UB.RF.28] Yurecuaro pasa a recorrido corrido: ${r.rowCount} de ${n} ubicacion(es)`);

  // Testigo de que quedó como se esperaba: el pasillo A, nivel 1, tiene que ir 1,2,3,...,15.
  const a = await knex.raw(
    `SELECT string_agg(code, ' -> ' ORDER BY pick_sequence) AS ruta
       FROM commercial.warehouse_bins
      WHERE ${ALCANCE} AND pasillo = 'A' AND nivel = 1`,
  );
  console.log(`[UB.RF.28] pasillo A, nivel 1: ${a.rows[0].ruta}`);
};

/** Deshace EXACTAMENTE lo que hizo el `up`: vuelve a la serpentina, sobre las mismas filas. */
exports.down = async function down(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);
  const r = await knex.raw(
    `UPDATE commercial.warehouse_bins SET pick_sequence = ${SERPENTINA} WHERE ${ALCANCE}`,
  );
  console.log(`[UB.RF.28] Yurecuaro revertida a serpentina: ${r.rowCount} ubicacion(es)`);
};
