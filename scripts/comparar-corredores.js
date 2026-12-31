#!/usr/bin/env node
'use strict';
/**
 * [BUN.1.1] La compuerta de la fase BUN: compara `vitest` contra `bun test`,
 * archivo por archivo, y falla si no cuentan las mismas pruebas o no dan el
 * mismo veredicto.
 *
 * ⛔ POR QUÉ EXISTE. `bun test` no registra las pruebas de un archivo que no
 * logra cargar: cuenta un solo fallo y sigue. Medido el 2026-12-30 sobre 30
 * specs de `libs/commercial`, vitest ve 334 pruebas y bun 134, con sólo 8
 * archivos cargando enteros. Leído sin esta compuerta, bun «pasa el 95,5 %»
 * habiendo corrido un tercio del trabajo. Un instrumento que no puede dar rojo
 * no está midiendo.
 *
 * Uso:
 *   node scripts/comparar-corredores.js --config apps/view/vitest.config.ts <spec…>
 *   node scripts/comparar-corredores.js --config <cfg> --lista <archivo-con-rutas>
 *   node scripts/comparar-corredores.js --config <cfg> --lista <l> --autoprueba
 *
 * Sale 1 con una sola diferencia. `--autoprueba` corre antes el control negativo.
 */

const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const RAIZ = path.resolve(__dirname, '..');

/** Toda ruta se compara en el mismo dialecto: relativa a la raíz y con `/`. */
function normalizar(p) {
  const abs = path.isAbsolute(p) ? p : path.join(RAIZ, p);
  return path.relative(RAIZ, abs).split(path.sep).join('/');
}

function tmp(nombre) {
  return path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'bun11-')), nombre);
}

/**
 * ⛔ Nada se invoca por el intérprete de comandos. `shell: true` concatena los
 * argumentos sin escaparlos (DEP0190), y Node 24 ya ni siquiera deja arrancar un
 * `.cmd` sin él (`npx.cmd` devuelve EINVAL). Así que a vitest se le llama por su
 * módulo, con el mismo `node` que corre este script, y a bun por el ejecutable
 * de `node_modules` (npm lo llama `bun.exe` en los tres sistemas): así se mide
 * la versión fijada en el lock, no la que cada quien tenga en su máquina.
 */
const BUN = path.join(RAIZ, 'node_modules', 'bun', 'bin', 'bun.exe');
const VITEST = path.join(RAIZ, 'node_modules', 'vitest', 'vitest.mjs');

/**
 * Corre un comando y devuelve lo que escribió en el error estándar. Un corredor
 * sale con 1 cuando una prueba está en rojo —eso es normal y su informe igual se
 * escribe—, así que el fallo de verdad se detecta por la ausencia del informe.
 * Lo que no se puede hacer es tragarse el error: sin él, «no arrancó» y «corrió
 * y hubo rojos» se leen igual.
 */
function correr(exe, args) {
  try {
    execFileSync(exe, args, { cwd: RAIZ, stdio: 'pipe', timeout: 30 * 60 * 1000 });
    return null;
  } catch (e) {
    return (e.stderr || e.stdout || '').toString() || e.message;
  }
}

/** Corre vitest y devuelve Map<ruta, {pruebas, fallan}>. */
function correrVitest(config, specs) {
  const salida = tmp('vitest.json');
  const err = correr(process.execPath, [
    VITEST, 'run', '--config', config, '--reporter=json', '--outputFile', salida, ...specs,
  ]);
  if (!fs.existsSync(salida)) {
    throw new Error(`vitest no escribió su informe JSON.\n${(err || '(sin salida)').slice(0, 900)}`);
  }
  const j = JSON.parse(fs.readFileSync(salida, 'utf8'));
  const m = new Map();
  for (const r of j.testResults || []) {
    const casos = r.assertionResults || [];
    m.set(normalizar(r.name), {
      pruebas: casos.length,
      fallan: casos.filter((c) => c.status === 'failed').length,
    });
  }
  return m;
}

/** Corre bun test y devuelve Map<ruta, {pruebas, fallan}>. */
function correrBun(specs) {
  const salida = tmp('bun.xml');
  // ⛔ `--no-env-file`: esto corre en la raíz, y Bun carga solo el archivo de entorno de ahí.
  // `--parallel` aísla cada archivo, como vitest; sin eso comparten módulos y el veredicto cambia.
  const err = correr(BUN, [
    '--no-env-file', '--no-install', 'test', '--parallel=3', '--reporter=junit', '--reporter-outfile', salida, ...specs,
  ]);
  if (!fs.existsSync(salida)) {
    throw new Error(`bun no escribió su informe JUnit.\n${(err || '(sin salida)').slice(0, 900)}`);
  }
  const xml = fs.readFileSync(salida, 'utf8');
  const m = new Map();
  // Cada <testcase> trae su propio file=; un <failure>/<error> antes del cierre lo marca en rojo.
  const re = /<testcase\b([^>]*?)(\/>|>([\s\S]*?)<\/testcase>)/g;
  for (const [, attrs, cierre, cuerpo] of xml.matchAll(re)) {
    const f = /\bfile="([^"]*)"/.exec(attrs);
    if (!f) continue;
    const ruta = normalizar(f[1].replace(/\\/g, '/'));
    const e = m.get(ruta) || { pruebas: 0, fallan: 0 };
    e.pruebas += 1;
    if (cierre !== '/>' && /<(failure|error)\b/.test(cuerpo || '')) e.fallan += 1;
    m.set(ruta, e);
  }
  return m;
}

function comparar(specs, vi, bu) {
  const filas = [];
  for (const spec of specs.map(normalizar)) {
    const v = vi.get(spec) || { pruebas: 0, fallan: 0 };
    const b = bu.get(spec) || { pruebas: 0, fallan: 0 };
    let causa = null;
    if (b.pruebas === 0 && v.pruebas > 0) causa = 'bun NO CARGÓ el archivo';
    else if (v.pruebas !== b.pruebas) causa = `ve ${b.pruebas} de ${v.pruebas} pruebas`;
    else if (v.fallan !== b.fallan) causa = `veredicto distinto (vitest ${v.fallan} rojas, bun ${b.fallan})`;
    filas.push({ spec, v, b, causa });
  }
  return filas;
}

/**
 * Control negativo: el comparador tiene que dar ROJO cuando los conteos difieren.
 * Se corre contra datos armados, sin tocar disco ni los corredores.
 */
function autoprueba() {
  const specs = ['a.spec.ts', 'b.spec.ts', 'c.spec.ts'];
  const vi = new Map([
    ['a.spec.ts', { pruebas: 5, fallan: 0 }],
    ['b.spec.ts', { pruebas: 3, fallan: 0 }],
    ['c.spec.ts', { pruebas: 2, fallan: 0 }],
  ]);
  const bu = new Map([
    ['a.spec.ts', { pruebas: 5, fallan: 0 }], // igual  → sin hallazgo
    ['b.spec.ts', { pruebas: 1, fallan: 0 }], // ve menos
    // c.spec.ts ausente                       → no cargó
  ]);
  const r = comparar(specs, vi, bu);
  const con = r.filter((x) => x.causa);
  const ok =
    con.length === 2 &&
    !r[0].causa &&
    /ve 1 de 3/.test(r[1].causa) &&
    /NO CARGÓ/.test(r[2].causa);
  console.log(ok
    ? '  control negativo: OK — el comparador da rojo con conteos distintos y con un archivo ausente'
    : `  ⛔ control negativo FALLÓ: ${JSON.stringify(con)}`);
  if (!ok) process.exit(2);
}

function main() {
  const argv = process.argv.slice(2);
  const leer = (k) => { const i = argv.indexOf(k); return i >= 0 ? argv[i + 1] : null; };
  if (argv.includes('--autoprueba')) autoprueba();

  const config = leer('--config');
  if (!config) { console.error('falta --config <vitest.config.ts>'); process.exit(2); }

  const lista = leer('--lista');
  const specs = lista
    ? fs.readFileSync(lista, 'utf8').split(/\r?\n/).filter(Boolean)
    : argv.filter((a) => a.endsWith('.spec.ts'));
  if (!specs.length) { console.error('no se dio ningún spec'); process.exit(2); }

  console.log(`  specs a comparar: ${specs.length}  ·  config: ${config}`);
  const vi = correrVitest(config, specs);
  const bu = correrBun(specs);
  const filas = comparar(specs, vi, bu);

  const vTot = filas.reduce((s, f) => s + f.v.pruebas, 0);
  const bTot = filas.reduce((s, f) => s + f.b.pruebas, 0);
  const dif = filas.filter((f) => f.causa);

  console.log(`\n  vitest ve ${vTot} pruebas en ${filas.filter((f) => f.v.pruebas).length} archivos`);
  console.log(`  bun    ve ${bTot} pruebas en ${filas.filter((f) => f.b.pruebas).length} archivos`);
  if (vTot > 0) console.log(`  bun cubre el ${((bTot / vTot) * 100).toFixed(1)} % de lo que vitest corre`);

  if (!dif.length) { console.log('\n  ✅ los dos corredores cuentan lo mismo, archivo por archivo'); return; }

  console.log(`\n  ⛔ ${dif.length} archivo(s) difieren:`);
  for (const f of dif.slice(0, 40)) console.log(`     ${f.spec}\n        ${f.causa}`);
  if (dif.length > 40) console.log(`     … y ${dif.length - 40} más`);
  process.exit(1);
}

if (require.main === module) main();
module.exports = { comparar, normalizar };
