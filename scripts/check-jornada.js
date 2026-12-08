#!/usr/bin/env node
/**
 * ⭐ Compuerta `[LE.E1]` — **una jornada del libro de efectivo que no cierra se GRITA.**
 *
 * ── El incidente que la funda, medido en prod el 2026-12-06 ─────────────────────────────────
 *
 * La jornada del **27-oct lleva 40 días abierta**, y en esos 40 días el libro asentó **0**
 * movimientos: `cashbook.entries` tiene 960 asientos y **todos** son de esa fecha. El motor no
 * está lento: está **detenido**, y nada lo dijo.
 *
 * ⛔ **Y el control que debía decirlo no podía:** `cashbook.vigilar()` —los cinco detectores de
 * `[LE4.E7]`— se llama desde **un solo lugar en toda la base**, `cashbook.close_day`. O sea que
 * la vigilancia del libro corre **cuando la jornada cierra**. Un detector de «la jornada no
 * cierra» metido ahí adentro sería ciego por construcción: sólo hablaría en el momento en que el
 * problema deja de existir. Por eso este control vive **afuera**, y por eso no es un detector más.
 *
 * ── Qué mide ───────────────────────────────────────────────────────────────────────────────
 *
 * Sobre `cashbook.business_days`, en una transacción de **sólo lectura**:
 *
 *   · una jornada `abierta` que pasa de **36 horas** → ROJO, con sus horas y sus días
 *   · **dos o más** jornadas abiertas a la vez → ROJO: el libro admite una sola
 *   · **ninguna jornada en toda la tabla** → **NO MEDIDO**, nunca verde. Un libro que nunca abrió
 *     y un libro al día se ven igual desde acá, y confundirlos es el modo de falla de siempre.
 *
 * ⛔ **No entra a la compuerta del push**: necesita base, y el criterio de admisión de
 * `scripts/compuertas.js` es estático, sin red y sin DB. Se corre contra prod o contra el
 * entorno de pruebas, con `CHECK_DB_URL` o `PROD_DB_URL`.
 *
 * ── Prueba negativa (regla 12) ─────────────────────────────────────────────────────────────
 *
 * `--self-test` no necesita base: arma las jornadas en memoria y verifica que el veredicto se
 * ponga rojo donde debe y verde donde debe, **incluido el borde exacto de las 36 h**.
 *
 * uso:  node scripts/check-jornada.js --db
 *       node scripts/check-jornada.js --self-test
 */
'use strict';
const path = require('node:path');
const RAIZ = path.resolve(__dirname, '..');

/** El tope, en horas. Una jornada que lo pasa es un defecto, no una jornada larga. */
const TOPE_H = 36;

/**
 * El veredicto, puro: entra la lista de jornadas y el instante de medición, sale qué decir.
 * Separado a propósito del acceso a la base, para que la prueba negativa no necesite Postgres.
 *
 * @param {{business_date: string, state: string, opened_at: Date|string}[]} jornadas
 * @param {Date} ahora
 * @returns {{estado: 'verde'|'rojo'|'no_medido', universo: number, abiertas: number, lineas: string[]}}
 */
function veredicto(jornadas, ahora) {
  const universo = jornadas.length;
  if (universo === 0) {
    return {
      estado: 'no_medido',
      universo: 0,
      abiertas: 0,
      lineas: ['NO MEDIDO: `cashbook.business_days` no tiene ni una jornada. Un libro que nunca abrio',
               '           y un libro al dia se ven igual desde aca. Esto NO es verde.'],
    };
  }
  const abiertas = jornadas.filter((j) => j.state === 'abierta');
  const lineas = [];
  let rojo = false;

  if (abiertas.length > 1) {
    rojo = true;
    lineas.push('⛔ ' + abiertas.length + ' jornadas abiertas a la vez. El libro admite UNA: ' +
      abiertas.map((j) => j.business_date).sort().join(', '));
  }

  for (const j of abiertas) {
    const horas = (ahora.getTime() - new Date(j.opened_at).getTime()) / 3600000;
    if (horas > TOPE_H) {
      rojo = true;
      const dias = Math.floor(horas / 24);
      lineas.push('⛔ la jornada ' + j.business_date + ' lleva ' + horas.toFixed(1) + ' h abierta (' +
        dias + ' dia(s)), y el tope es ' + TOPE_H + ' h.');
    } else {
      lineas.push('·  la jornada ' + j.business_date + ' lleva ' + horas.toFixed(1) + ' h abierta, dentro del tope.');
    }
  }
  if (abiertas.length === 0) lineas.push('·  ninguna jornada abierta; la tabla tiene ' + universo + ' jornada(s).');

  return { estado: rojo ? 'rojo' : 'verde', universo, abiertas: abiertas.length, lineas };
}

// ── --self-test: la prueba negativa, sin base ──────────────────────────────────────────────
if (process.argv.includes('--self-test')) {
  const T0 = new Date('2026-12-06T18:00:00Z');
  const haceH = (h) => new Date(T0.getTime() - h * 3600000);
  const j = (fecha, state, h) => ({ business_date: fecha, state, opened_at: haceH(h) });

  const casos = [
    ['sin jornadas en la tabla NO es verde, es NO MEDIDO',
      veredicto([], T0).estado === 'no_medido'],
    ['y lo dice con esas palabras',
      /NO MEDIDO/.test(veredicto([], T0).lineas.join(' '))],
    ['ninguna abierta, con historia: verde',
      veredicto([j('2026-12-05', 'cerrada', 40)], T0).estado === 'verde'],
    ['una abierta hace 10 h: verde',
      veredicto([j('2026-12-06', 'abierta', 10)], T0).estado === 'verde'],
    ['el borde exacto de ' + TOPE_H + ' h NO se cruza: verde',
      veredicto([j('2026-12-05', 'abierta', TOPE_H)], T0).estado === 'verde'],
    ['un minuto mas que el tope: rojo',
      veredicto([j('2026-12-05', 'abierta', TOPE_H + 1 / 60)], T0).estado === 'rojo'],
    ['una abierta hace 40 dias: rojo, y dice los dias',
      (() => { const v = veredicto([j('2026-10-27', 'abierta', 960)], T0);
               return v.estado === 'rojo' && /40 dia/.test(v.lineas.join(' ')); })()],
    ['dos abiertas a la vez: rojo aunque las dos esten dentro del tope',
      veredicto([j('2026-12-06', 'abierta', 2), j('2026-12-05', 'abierta', 3)], T0).estado === 'rojo'],
    ['una cerrada hace 40 dias no cuenta: verde',
      veredicto([j('2026-10-27', 'cerrada', 960)], T0).estado === 'verde'],
    ['el universo se reporta: no se confunde "mire y no habia" con "no mire"',
      veredicto([j('2026-12-06', 'abierta', 1)], T0).universo === 1 && veredicto([], T0).universo === 0],
  ];

  let fallas = 0;
  for (const [txt, ok] of casos) { if (!ok) fallas++; console.log((ok ? '  ✓ ' : '  ✖ ') + txt); }
  console.log('');
  if (fallas) { console.log('✖ self-test: ' + fallas + ' caso(s) fallaron — la compuerta no sirve.'); process.exit(1); }
  console.log('✓ self-test: ' + casos.length + ' de ' + casos.length + ' — se pone roja donde debe y verde donde debe.');
  process.exit(0);
}

// ── --db: contra la base, que es lo unico que sabe si la jornada cerro ─────────────────────
if (process.argv.includes('--db')) {
  require('dotenv').config({ path: path.join(RAIZ, '.env'), quiet: true });
  const { Client } = require('pg');
  const url = process.env.CHECK_DB_URL || process.env.PROD_DB_URL;
  if (!url) {
    console.log('NO MEDIDO: sin CHECK_DB_URL ni PROD_DB_URL. La jornada no se reviso.');
    process.exit(1);
  }
  (async () => {
    const c = new Client({ connectionString: url, application_name: 'check-jornada' });
    await c.connect();
    try {
      await c.query('BEGIN TRANSACTION READ ONLY');
      const hay = (await c.query("SELECT to_regclass('cashbook.business_days') AS x")).rows[0].x;
      if (!hay) {
        console.log('NO MEDIDO: esta base no tiene `cashbook.business_days`.');
        process.exitCode = 1;
        return;
      }
      const r = await c.query(
        'SELECT business_date::text AS business_date, state, opened_at FROM cashbook.business_days ORDER BY business_date');
      const ahora = (await c.query('SELECT now() AS n')).rows[0].n;
      const v = veredicto(r.rows, new Date(ahora));
      console.log('');
      for (const l of v.lineas) console.log(l);
      console.log('');
      if (v.estado === 'no_medido') { console.log('⚠️  compuerta NO MEDIDA.\n'); process.exitCode = 1; }
      else if (v.estado === 'rojo') { console.log('⛔ compuerta en ROJO: el libro tiene una jornada que no cierra.\n'); process.exitCode = 1; }
      else { console.log('✓ check:jornada — ninguna jornada pasa de ' + TOPE_H + ' h (universo ' + v.universo + ').\n'); process.exitCode = 0; }
    } finally {
      // Cerrar no puede tapar el veredicto: si falla, ya está impreso y el exit code puesto.
      await c.query('ROLLBACK').catch(() => undefined);
      await c.end().catch(() => undefined);
    }
  })().catch((e) => { console.error('NO MEDIDO: ' + e.message); process.exit(1); });
} else if (!process.argv.includes('--self-test')) {
  console.log('check:jornada necesita una base. Corré:  node scripts/check-jornada.js --db');
  console.log('La prueba negativa no la necesita:        node scripts/check-jornada.js --self-test');
  process.exit(0);
}

module.exports = { veredicto, TOPE_H };
