'use strict';
/**
 * [CGP] El pago a NO proveedor (`N-A-15`) es una SALIDA del libro.
 *
 * Medido en prod el 2026-12-22 (sólo lectura, clúster 7688376744939610156):
 * los documentos `N-A-15` caían al `ELSE` del CASE que reparte el flujo, quedaban
 * en `flujo='otro'` con `signo` NULL y por eso NO restaban de ningún libro. Los
 * conceptos son préstamos y devoluciones: todos sacan dinero.
 *
 * ⛔ `N-A-10` NO se toca, a propósito. Comparte folio, fecha e importe con el
 * `N-A-15`, pero su `c31` es `Sol` (la SOLICITUD) y el del pago es `Pag`. Marcar
 * los dos descontaría cada peso DOS veces.
 *
 * Son TRES piezas, y con menos de las tres el arreglo no hace nada (ensayado en
 * prod con ROLLBACK el 2026-12-22: reescribir sólo las funciones dejó todos los
 * documentos igual, porque la vista NO lee las funciones):
 *   1. las dos funciones que reparten el flujo — para lo que llegue de Kepler;
 *   2. las filas YA materializadas en `analytics.bank_movement_legs`, que es de
 *      donde lee la vista de verdad;
 *   3. `bank_movement_legs_drift()` como testigo: compara la tabla contra lo que
 *      las funciones producirían. Si el paso 2 no coincide con el 1, da distinto
 *      de cero y esta migración FRENA.
 */

const FUNCIONES = ['caja_movimientos_desde', 'kdm1_legs'];
const ANCLA = /WHEN 'N-A-26'(::text)? THEN/;

const definicion = async (knex, nombre) => {
  const r = await knex.raw(
    `SELECT pg_get_functiondef(p.oid) AS def
       FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
      WHERE n.nspname = 'analytics' AND p.prokind = 'f' AND p.proname = ?`,
    [nombre],
  );
  return r.rows.length === 1 ? r.rows[0].def : null;
};

exports.up = async function up(knex) {
  const hay = await knex.raw(`SELECT to_regclass('analytics.bank_movement_legs') AS t`);
  if (!hay.rows[0].t) {
    console.log('  · [CGP] sin analytics.bank_movement_legs en esta base: nada que reclasificar');
    return;
  }

  // 1 · las funciones, partiendo de la definición VIVA para no pisar un cambio ajeno
  for (const fn of FUNCIONES) {
    const def = await definicion(knex, fn);
    if (!def) { console.log(`  · [CGP] analytics.${fn} no existe aquí`); continue; }
    if (/WHEN 'N-A-15'/.test(def)) { console.log(`  · [CGP] analytics.${fn} ya clasifica N-A-15`); continue; }
    const anclas = (def.match(new RegExp(ANCLA.source, 'g')) || []).length;
    if (anclas !== 1) {
      throw new Error(`[CGP] analytics.${fn}: esperaba 1 ancla "WHEN 'N-A-26' THEN" y encontré ${anclas}.`
        + ' El CASE cambió de forma: revisar a mano (no adivino dónde insertar).');
    }
    const tipado = /WHEN 'N-A-26'::text THEN/.test(def) ? '::text' : '';
    await knex.raw(def.replace(ANCLA, `WHEN 'N-A-15'${tipado} THEN 'salida'${tipado}\n                    $&`));
    const despues = await definicion(knex, fn);
    if (!despues || !/WHEN 'N-A-15'/.test(despues)) {
      throw new Error(`[CGP] analytics.${fn}: quedó sin la regla de N-A-15 tras reescribirla`);
    }
    console.log(`  ✓ [CGP] analytics.${fn}: N-A-15 ahora es 'salida'`);
  }

  // 2 · las filas ya materializadas (acotado a N-A-15, no un rebuild de la tabla entera)
  const upd = await knex.raw(
    `UPDATE analytics.bank_movement_legs
        SET flujo = 'salida', signo = -1
      WHERE doc_tipo = 'N-A-15' AND (flujo IS DISTINCT FROM 'salida' OR signo IS DISTINCT FROM -1)`,
  );
  console.log(`  ✓ [CGP] ${upd.rowCount} fila(s) de N-A-15 reclasificadas como salida en bank_movement_legs`);

  // 3 · el testigo: la tabla tiene que coincidir con lo que las funciones producen
  const d = await knex.raw('SELECT * FROM analytics.bank_movement_legs_drift()').then((r) => r.rows[0]);
  if (Number(d.faltan) !== 0 || Number(d.sobran) !== 0) {
    throw new Error(`[CGP] la tabla no coincide con las funciones: faltan=${d.faltan} sobran=${d.sobran}.`
      + ' Se revierte: el UPDATE no reprodujo lo que el CASE genera.');
  }
  const fin = await knex.raw(
    `SELECT count(*)::int AS n, COALESCE(sum(importe),0) AS suma
       FROM analytics.bank_movement_legs WHERE doc_tipo = 'N-A-15' AND flujo = 'salida'`,
  ).then((r) => r.rows[0]);
  console.log(`  · [CGP] ${fin.n} documentos N-A-15 salen del libro por ${fin.suma} · drift 0/0`);
};

exports.down = async function down(knex) {
  const hay = await knex.raw(`SELECT to_regclass('analytics.bank_movement_legs') AS t`);
  if (hay.rows[0].t) {
    await knex.raw(
      `UPDATE analytics.bank_movement_legs SET flujo = 'otro', signo = NULL WHERE doc_tipo = 'N-A-15'`,
    );
  }
  for (const fn of FUNCIONES) {
    const def = await definicion(knex, fn);
    if (!def || !/WHEN 'N-A-15'/.test(def)) continue;
    await knex.raw(def.replace(/\s*WHEN 'N-A-15'(::text)? THEN 'salida'(::text)?/, ''));
    console.log(`  · [CGP] analytics.${fn}: N-A-15 vuelve a 'otro'`);
  }
};
