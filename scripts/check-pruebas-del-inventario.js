#!/usr/bin/env node
/* eslint-disable no-console */
'use strict';
/**
 * `[ICR.13+13.O3]` La compuerta de las pruebas del inventario: lee el reporte JSON de vitest y decide.
 *
 * ── Por qué existe ──────────────────────────────────────────────────────────────────────────────
 * Medido el 2026-12-04 en la corrida 47408137122 de `main`: contra Postgres real, **19 pruebas del
 * inventario en rojo y 19 saltadas**, y el job en VERDE. El paso guardaba `rc=$?` después de un `| tee`
 * (el código de `tee`, siempre 0) y el job entero tenía `continue-on-error`. Ninguna prueba del
 * inventario contra la base podía poner nada en rojo. El 8 de diciembre se cuenta La Piedad con este código.
 *
 * ── Qué exige ───────────────────────────────────────────────────────────────────────────────────
 *  1. Que haya corrido algo (cero pruebas = un filtro que no encontró nada, no un verde).
 *  2. Ninguna prueba en rojo, salvo las DECLARADAS en `check-pruebas-del-inventario.deuda.json`.
 *  3. ⭐ Ninguna SALTADA, salvo declarada: una saltada se lee igual que una verde y no midió nada.
 *  4. Ningún archivo que no cargó (falla de suite sin pruebas).
 *  5. ⭐ Trinquete: una declarada que ya PASA, o que ya no existe, también es rojo. La deuda se borra al
 *     pagarse; si no, la lista se pudre y vuelve a tapar lo que dice declarar.
 *
 * Cada entrada de la deuda lleva `archivo`, `prueba`, `motivo`, `objetivo` (quién la saca) y `desde`.
 *
 *     node scripts/check-pruebas-del-inventario.js --reporte inventario.json
 *     node scripts/check-pruebas-del-inventario.js --reporte escala.json --parcial
 *     node scripts/check-pruebas-del-inventario.js --self     # prueba negativa: cada regla se rompe a propósito
 *
 * `[ICR.R6b]` `--parcial`: el reporte trae SÓLO algunos archivos (la escala del inventario corre aparte, D47). La
 * deuda de los archivos que no vienen en el reporte no se exige; la de los que sí vienen, toda, trinquete incluido.
 * `[ICR.R6b]` (D49) `--parte <p>`: una entrada de deuda con `parte` sólo existe en ESA parte de la escala (sus pruebas
 * se registran sólo cuando se pide esa parte). En cualquier otra corrida no excusa nada y no se exige.
 * `[ICR.R6a]` (D44) `--playwright --deuda <lista>`: el reporte es el JSON de playwright (las e2e de las pantallas del
 * inventario, contra el bundle del commit). Se traduce a la forma de vitest y se juzga con las MISMAS reglas, contra su
 * propia lista de deuda. La prueba se nombra con sus `describe` y su título, unidos por « › ».
 * `[ICR.R6a]` `estado: "intermitente"`: una prueba que, MEDIDO, a veces pasa y a veces no con el mismo código (el
 * motivo dice en qué corridas). No frena ni si pasa ni si falla, pero sigue exigida: saltada o huérfana es rojo, y el
 * resumen dice cuántas intermitentes pasaron. Se saca de la lista cuando se arregla la causa, no cuando pasa una vez.
 */
const fs = require('fs');
const path = require('path');

const DEUDA = path.join(__dirname, 'check-pruebas-del-inventario.deuda.json');
const RAIZ = 'src/lib/commercial-inventory/';

/** `c:/…/libs/commercial/src/lib/commercial-inventory/x/y.spec.ts` → `x/y.spec.ts` */
function relativo(nombre) {
  const n = String(nombre).replace(/\\/g, '/');
  const i = n.indexOf(RAIZ);
  return i >= 0 ? n.slice(i + RAIZ.length) : n;
}

function validarDeuda(deuda) {
  const errores = [];
  if (!Array.isArray(deuda)) return ['la deuda no es una lista'];
  const vistas = new Set();
  deuda.forEach((d, i) => {
    for (const k of ['archivo', 'prueba', 'motivo', 'objetivo', 'desde']) {
      if (typeof d[k] !== 'string' || !d[k].trim()) errores.push(`deuda[${i}] sin «${k}»`);
    }
    if (d.estado && !['falla', 'saltada', 'intermitente'].includes(d.estado)) errores.push(`deuda[${i}] estado inválido: ${d.estado}`);
    if (d.parte !== undefined && (typeof d.parte !== 'string' || !d.parte.trim())) errores.push(`deuda[${i}] parte inválida`);
    const llave = `${d.archivo} › ${d.prueba}`;
    if (vistas.has(llave)) errores.push(`deuda repetida: ${llave}`);
    vistas.add(llave);
  });
  return errores;
}

/**
 * @returns {{ ok: boolean, errores: string[], resumen: object }}
 */
function evaluar(reporte, deudaEntera, { parcial = false, parte = null } = {}) {
  const errores = [...validarDeuda(deudaEntera)];
  // `[ICR.R6b]` (D49) La deuda de una parte de la escala sólo cuenta en esa parte.
  const deuda = Array.isArray(deudaEntera) ? deudaEntera.filter((d) => !d.parte || d.parte === parte) : deudaEntera;
  if (!reporte || typeof reporte !== 'object' || !Array.isArray(reporte.testResults)) {
    return { ok: false, errores: ['el reporte no es un JSON de vitest'], resumen: {} };
  }
  const pruebas = [];
  for (const f of reporte.testResults) {
    const archivo = relativo(f.name);
    const casos = f.assertionResults || [];
    if (f.status === 'failed' && casos.length === 0) {
      errores.push(`⛔ el archivo no cargó: ${archivo} — ${String(f.message || '').split('\n')[0].slice(0, 200)}`);
    }
    for (const a of casos) pruebas.push({ archivo, prueba: a.title, estado: a.status, mensaje: (a.failureMessages || [])[0] || '' });
  }
  if (pruebas.length === 0) errores.push('⛔ no corrió NINGUNA prueba: un filtro que no encontró nada no es un verde');

  const declarada = new Map(deuda.map((d) => [`${d.archivo} › ${d.prueba}`, d]));

  let rojas = 0;
  let saltadas = 0;
  let verdes = 0;
  let intermitentesVerdes = 0;
  for (const p of pruebas) {
    const llave = `${p.archivo} › ${p.prueba}`;
    const d = declarada.get(llave);
    const saltada = p.estado === 'pending' || p.estado === 'skipped' || p.estado === 'todo';
    if (p.estado === 'passed') {
      verdes++;
      if (d && d.estado === 'intermitente') intermitentesVerdes++;
      else if (d) errores.push(`⛔ deuda VENCIDA (ya pasa, sácala de la lista): ${llave}`);
    } else if (p.estado === 'failed') {
      rojas++;
      if (!d) errores.push(`⛔ ROJA: ${llave}\n     ${p.mensaje.split('\n')[0].slice(0, 220)}`);
      else if (d.estado === 'saltada') errores.push(`⛔ declarada como SALTADA y ahora está en ROJO: ${llave}`);
    } else if (saltada) {
      saltadas++;
      if (!d || d.estado !== 'saltada') errores.push(`⛔ SALTADA (no midió nada; se lee igual que verde): ${llave}`);
    }
  }
  const archivosDelReporte = new Set(reporte.testResults.map((f) => relativo(f.name)));
  for (const d of deuda) {
    // `[ICR.R6b]` Con `--parcial`, la deuda de un archivo que el reporte no trae no se exige aquí: la exige su corrida.
    if (parcial && !archivosDelReporte.has(d.archivo)) continue;
    const llave = `${d.archivo} › ${d.prueba}`;
    if (!pruebas.some((p) => `${p.archivo} › ${p.prueba}` === llave)) errores.push(`⛔ deuda HUÉRFANA (la prueba ya no existe o cambió de nombre): ${llave}`);
  }
  return { ok: errores.length === 0, errores, resumen: { pruebas: pruebas.length, verdes, rojas, saltadas, declaradas: deuda.length, intermitentesVerdes } };
}

/**
 * `[ICR.R6a]` El reporte JSON de playwright, con la forma del de vitest que `evaluar` lee. `expected` es verde,
 * `skipped` es saltada y todo lo demás (`unexpected`, `flaky`) es rojo: con `retries: 0` un «flaky» no debería existir,
 * y si existe no es un verde. Un error de la corrida entera (config, un archivo que no compila) es un archivo que no cargó.
 */
function desdePlaywright(r) {
  if (!r || typeof r !== 'object' || !Array.isArray(r.suites)) return null;
  const porArchivo = new Map();
  const del = (f) => {
    if (!porArchivo.has(f)) porArchivo.set(f, { name: f, status: 'passed', assertionResults: [] });
    return porArchivo.get(f);
  };
  const recorrer = (s, file, ruta) => {
    const f = s.file || file;
    for (const sp of s.specs || [])
      for (const t of sp.tests || []) {
        const res = (t.results || [])[(t.results || []).length - 1] || {};
        const status = t.status === 'expected' ? 'passed' : t.status === 'skipped' ? 'skipped' : 'failed';
        const mensajes = (res.errors || []).map((e) => String(e.message || '').replace(/\x1b\[[0-9;]*m/g, ''));
        const archivo = del(f);
        if (status === 'failed') archivo.status = 'failed';
        archivo.assertionResults.push({ title: [...ruta, sp.title].join(' › '), status, failureMessages: mensajes });
      }
    for (const c of s.suites || []) recorrer(c, f, [...ruta, c.title]);
  };
  for (const s of r.suites) recorrer(s, s.file, []);
  const testResults = [...porArchivo.values()];
  for (const e of r.errors || [])
    testResults.push({ name: '(la corrida de playwright)', status: 'failed', message: String(e.message || '').replace(/\x1b\[[0-9;]*m/g, ''), assertionResults: [] });
  return { testResults };
}

// ── prueba negativa: cada regla se rompe a propósito y tiene que dar rojo ──────────────────────
function autoprueba() {
  const caso = (estado, title = 'x', name = 'c:/r/libs/commercial/src/lib/commercial-inventory/a.it.spec.ts') => ({
    name,
    status: estado === 'failed' ? 'failed' : 'passed',
    assertionResults: [{ title, status: estado, failureMessages: estado === 'failed' ? ['boom'] : [] }],
  });
  const d = (prueba, extra = {}) => ({ archivo: 'a.it.spec.ts', prueba, motivo: 'm', objetivo: 'O5', desde: '2026-12-04', ...extra });
  const tabla = [
    ['todo verde, sin deuda', { testResults: [caso('passed')] }, [], true],
    ['⛔ una roja sin declarar', { testResults: [caso('failed')] }, [], false],
    ['una roja declarada', { testResults: [caso('failed')] }, [d('x')], true],
    ['⛔ una saltada sin declarar', { testResults: [caso('skipped')] }, [], false],
    ['⛔ una saltada declarada como falla (no como saltada)', { testResults: [caso('pending')] }, [d('x')], false],
    ['una saltada declarada como saltada', { testResults: [caso('pending')] }, [d('x', { estado: 'saltada' })], true],
    ['⛔ deuda vencida: ya pasa', { testResults: [caso('passed')] }, [d('x')], false],
    ['⛔ deuda huérfana', { testResults: [caso('passed', 'y')] }, [d('x')], false],
    ['⛔ cero pruebas', { testResults: [] }, [], false],
    ['⛔ archivo que no cargó', { testResults: [{ name: 'a.it.spec.ts', status: 'failed', message: 'SyntaxError', assertionResults: [] }] }, [], false],
    ['⛔ deuda sin motivo', { testResults: [caso('failed')] }, [{ archivo: 'a.it.spec.ts', prueba: 'x', objetivo: 'O5', desde: 'h' }], false],
    ['⛔ reporte que no es de vitest', { nada: true }, [], false],
    // `[ICR.R6b]` El reporte parcial (la escala): sólo se exige la deuda de los archivos que trae.
    ['⛔ sin --parcial, la deuda de otro archivo es huérfana', { testResults: [caso('passed', 'y')] }, [d('x', { archivo: 'otro.it.spec.ts' })], false],
    ['--parcial: la deuda de otro archivo no se exige', { testResults: [caso('passed', 'y')] }, [d('x', { archivo: 'otro.it.spec.ts' })], true, { parcial: true }],
    ['⛔ --parcial: la deuda huérfana de SU archivo sigue en rojo', { testResults: [caso('passed', 'y')] }, [d('x')], false, { parcial: true }],
    ['⛔ --parcial: una roja sin declarar sigue en rojo', { testResults: [caso('failed')] }, [], false, { parcial: true }],
    ['⛔ --parcial: cero pruebas sigue en rojo', { testResults: [] }, [], false, { parcial: true }],
    // `[ICR.R6b]` (D49) La deuda de una parte de la escala.
    ['⛔ deuda de la parte R-, en la batería: no excusa la roja', { testResults: [caso('failed')] }, [d('x', { parte: 'R-' })], false],
    ['deuda de la parte R-, en la batería: no se exige (no es huérfana)', { testResults: [caso('passed', 'y')] }, [d('x', { parte: 'R-' })], true],
    ['deuda de la parte R-, en la parte L-: no se exige', { testResults: [caso('passed', 'y')] }, [d('x', { parte: 'R-' })], true, { parcial: true, parte: 'L-' }],
    ['con --parte R-: la roja declarada para R- pasa', { testResults: [caso('failed')] }, [d('x', { parte: 'R-' })], true, { parcial: true, parte: 'R-' }],
    ['⛔ con --parte R-: la deuda de R- huérfana sigue en rojo', { testResults: [caso('passed', 'y')] }, [d('x', { parte: 'R-' })], false, { parcial: true, parte: 'R-' }],
    ['⛔ con --parte R-: la deuda de R- vencida sigue en rojo', { testResults: [caso('passed')] }, [d('x', { parte: 'R-' })], false, { parcial: true, parte: 'R-' }],
  ];
  // `[ICR.R6a]` El reporte de playwright: la traducción no puede convertir un rojo ni una saltada en verde.
  const pw = (status, extra = {}) => ({
    suites: [{ title: 'a.e2e.ts', file: 'a.e2e.ts', specs: [], suites: [{ title: 'grupo', specs: [{ title: 'x', tests: [{ status, results: [{ errors: status === 'unexpected' ? [{ message: 'boom' }] : [] }] }] }] }] }],
    errors: [],
    ...extra,
  });
  const dpw = (extra = {}) => ({ archivo: 'a.e2e.ts', prueba: 'grupo › x', motivo: 'm', objetivo: 'R6a', desde: '2026-12-16', ...extra });
  tabla.push(
    ['playwright: verde, sin deuda', desdePlaywright(pw('expected')), [], true],
    ['playwright: intermitente que falla', desdePlaywright(pw('unexpected')), [dpw({ estado: 'intermitente' })], true],
    ['playwright: intermitente que pasa (no es vencida)', desdePlaywright(pw('expected')), [dpw({ estado: 'intermitente' })], true],
    ['⛔ playwright: intermitente que se salta', desdePlaywright(pw('skipped')), [dpw({ estado: 'intermitente' })], false],
    ['⛔ playwright: intermitente huérfana', desdePlaywright(pw('expected')), [dpw({ prueba: 'otra', estado: 'intermitente' })], false],
    ['⛔ un estado inventado', desdePlaywright(pw('unexpected')), [dpw({ estado: 'a veces' })], false],
    ['⛔ playwright: una roja sin declarar', desdePlaywright(pw('unexpected')), [], false],
    ['⛔ playwright: un «flaky» no es verde', desdePlaywright(pw('flaky')), [], false],
    ['⛔ playwright: una saltada sin declarar', desdePlaywright(pw('skipped')), [], false],
    ['playwright: una roja declarada con su describe', desdePlaywright(pw('unexpected')), [dpw()], true],
    ['⛔ playwright: declarada sin su describe no la excusa', desdePlaywright(pw('unexpected')), [dpw({ prueba: 'x' })], false],
    ['⛔ playwright: declarada y ya verde (vencida)', desdePlaywright(pw('expected')), [dpw()], false],
    ['⛔ playwright: un error de la corrida entera', desdePlaywright(pw('expected', { errors: [{ message: 'no compila' }] })), [], false],
    ['⛔ playwright: un reporte sin suites', desdePlaywright({ errors: [] }), [], false],
  );
  let mal = 0;
  for (const [nombre, reporte, deuda, esperado, opciones] of tabla) {
    const r = evaluar(reporte, deuda, opciones);
    const bien = r.ok === esperado;
    if (!bien) mal++;
    console.log(`${bien ? '✓' : '✗'} ${nombre} → ${r.ok ? 'pasa' : 'rojo'}${bien ? '' : `  (se esperaba ${esperado ? 'pasa' : 'rojo'})`}`);
  }
  console.log(mal ? `\n⛔ ${mal} regla(s) de la compuerta NO se pusieron en rojo` : `\n${tabla.length} casos: cada regla rota da rojo`);
  return mal === 0;
}

function main() {
  const argv = process.argv.slice(2);
  if (argv.includes('--self')) process.exit(autoprueba() ? 0 : 1);
  const i = argv.indexOf('--reporte');
  const archivo = i >= 0 ? argv[i + 1] : '';
  if (!archivo) {
    console.error('uso: node scripts/check-pruebas-del-inventario.js --reporte <vitest.json> | --self');
    process.exit(2);
  }
  let reporte = null;
  try {
    reporte = JSON.parse(fs.readFileSync(archivo, 'utf8'));
  } catch (e) {
    console.error(`⛔ no se pudo leer el reporte ${archivo}: ${e.message} (¿vitest no llegó a escribirlo?)`);
    process.exit(1);
  }
  // `[ICR.R6a]` Las e2e de las pantallas: reporte de playwright y su propia lista de deuda.
  const e2e = argv.includes('--playwright');
  if (e2e) reporte = desdePlaywright(reporte);
  const kd = argv.indexOf('--deuda');
  const rutaDeuda = kd >= 0 && argv[kd + 1] ? path.resolve(argv[kd + 1]) : DEUDA;
  const deuda = JSON.parse(fs.readFileSync(rutaDeuda, 'utf8'));
  const parcial = argv.includes('--parcial');
  const k = argv.indexOf('--parte');
  const parte = k >= 0 && argv[k + 1] ? argv[k + 1] : null;
  const r = evaluar(reporte, deuda, { parcial, parte });
  const s = r.resumen;
  console.log(`${e2e ? 'Pantallas del inventario (e2e)' : 'Inventario contra Postgres real'}${parcial ? ' (reporte parcial)' : ''}: ${s.pruebas} pruebas · ${s.verdes} verdes · ${s.rojas} rojas · ${s.saltadas} saltadas · ${s.declaradas} declaradas como deuda${s.intermitentesVerdes ? ` (${s.intermitentesVerdes} intermitente(s) pasaron esta vez)` : ""}`);
  for (const e of r.errores) console.log(e);
  if (process.env.GITHUB_ACTIONS) {
    const titulo = r.ok ? 'Inventario' : 'Inventario: ROJO';
    console.log(`::${r.ok ? 'notice' : 'error'} title=${titulo}::${s.verdes} verdes · ${s.rojas} rojas (${s.declaradas} declaradas) · ${s.saltadas} saltadas · ${r.errores.length} problema(s)`);
  }
  process.exit(r.ok ? 0 : 1);
}

if (require.main === module) main();
module.exports = { evaluar, autoprueba, desdePlaywright };
