#!/usr/bin/env node
/* eslint-disable no-console */
/**
 * [OPS.PUSH.1] El ÁMBITO de cada compuerta del pre-push: qué archivos puede culpar.
 *
 * ── Por qué ──────────────────────────────────────────────────────────────────
 * `gate-push.js` corría las 43 compuertas en CADA push, aunque el push fuera sólo de documentos u
 * operación: medido el 2026-12-10, ~14 s con la máquina tranquila, y más con otras sesiones
 * trabajando. Pero una compuerta en rojo sólo FRENA si su salida nombra un archivo del push
 * (`clasificar()`), y sólo puede nombrar archivos que LEE. Si el push no trae ningún archivo del
 * tipo que la compuerta lee, correrla no puede cambiar el resultado: se salta.
 *
 * ── Qué produce ──────────────────────────────────────────────────────────────
 * `scripts/compuertas-ambito.json`, una entrada por compuerta del push:
 *   claves   «<primera carpeta>|<extensión>» de cada archivo que leyó (p. ej. `apps|.ts`). MEDIDO
 *            con `lib/espia-lecturas.js`, no declarado.
 *   ambito   regex de las rutas que puede culpar, DECLARADA a mano (abajo) para las que lanzan
 *            procesos: esas leen por `git`, y la espía no lo ve.
 *   siempre  true = no se puede acotar: lanza procesos sin ámbito declarado, usa `fs.glob` o no
 *            leyó ningún archivo (no hay medición que respalde saltarla). Corre en todo push.
 *   ms       lo que tardó en la medición (sola entre 8 a la vez). El pre-push la usa para ORDENAR:
 *            las lentas arrancan primero.
 *
 * ── Uso ──────────────────────────────────────────────────────────────────────
 *   node scripts/medir-ambito-compuertas.js --escribir   mide y reescribe el JSON
 *   node scripts/medir-ambito-compuertas.js --check      mide y FALLA si el JSON se quedó corto
 *                                                        (una compuerta lee un tipo de archivo que
 *                                                        el JSON no declara, o no está en el JSON)
 * El --check corre en el CI (job `verify`): una compuerta que empieza a leer otra cosa y no
 * regenera el JSON se saltaría en el push justo donde ahora aplica. Ése es el candado.
 */
'use strict';

const { execFile, execFileSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { DEL_PUSH } = require('./compuertas');

const RAIZ = path.resolve(__dirname, '..');
const ARCHIVO = path.join(__dirname, 'compuertas-ambito.json');
const ESPIA = path.join(__dirname, 'lib', 'espia-lecturas.js');

/**
 * Ámbito DECLARADO de las que lanzan procesos (leen por `git`, que la espía no ve). Cada regex
 * sale de leer el filtro de la compuerta, y es la de las rutas que su salida puede nombrar.
 */
const DECLARADO = {
  // lista los .controller.ts/.service.ts del diff y les corre eslint: sólo puede nombrar ésos.
  'lint-boundary-gate.js': '^(libs|apps)/.*\\.(controller|service)\\.ts$',
  // recorren `.ts` (no `.spec.ts`) y el diff; nombran componentes y sus estilos.
  'check-dense-tables.js': '^(apps|libs)/.*\\.(ts|css|scss|html)$',
  'check-css-tokens.js': '^(apps|libs)/.*\\.(ts|css|scss|html)$',
  // `git grep` sobre *.ts *.tsx *.js *.mjs *.cjs versionados.
  'check-import-colgado.js': '\\.(ts|tsx|js|mjs|cjs)$',
  // sólo la carpeta de migraciones.
  'check-migration-collisions.js': '^database/migrations-newdb/',
};

const clave = (f) => `${f.split('/')[0]}|${path.extname(f).toLowerCase()}`;
/** Sólo cuentan las rutas que `gate-push` reconoce en una salida (su regex RUTA). */
const PREFIJO = /^(apps|libs|database|scripts|ops|tools)\//;

function medirUna(g) {
  const sal = path.join(os.tmpdir(), `espia-${process.pid}-${g.script}.jsonl`);
  try { fs.unlinkSync(sal); } catch { /* no existía */ }
  const t0 = Date.now();
  return new Promise((resolve) => {
    execFile(process.execPath, ['--require', ESPIA, path.join(RAIZ, 'scripts', g.script)],
      { cwd: RAIZ, maxBuffer: 64 * 1024 * 1024, timeout: 300_000, env: { ...process.env, ESPIA_SALIDA: sal } },
      (err) => {
        const ms = Date.now() - t0;
        let lineas = [];
        try { lineas = fs.readFileSync(sal, 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l)); } catch { /* sin salida */ }
        try { fs.unlinkSync(sal); } catch { /* ya no está */ }
        const propio = `scripts/${g.script}`;
        const leidos = [...new Set(lineas.flatMap((x) => x.leidos))]
          .filter((f) => f !== propio && !f.startsWith('node_modules/') && !f.startsWith('.git/'));
        const hijos = lineas.flatMap((x) => x.hijos);
        resolve({ g, ms, murio: Boolean(err && err.killed), sinEspia: lineas.length === 0, leidos, hijos });
      });
  });
}

/**
 * ⛔⛔ **Lo que `.gitignore` excluye NO entra en el ámbito.** La espía ve el disco, no el repo: cuenta
 * los artefactos locales de cada máquina igual que el código. *Medido el 2026-12-15:* un
 * `libs/graphify-out/cache/ast/v0.9.11` —caché de una skill, ignorado desde `.gitignore:170`— le
 * agregó la clave `libs|.11` a **20 de las 46** compuertas. Commitear eso declara en el repo un
 * ámbito que nadie más tiene, y el `--check` del CI pasa a dar rojo o verde según de qué máquina
 * salió el JSON: un instrumento que mide el entorno, no la compuerta.
 *
 * `git check-ignore --stdin` sale con **1 cuando ninguna ruta está ignorada** —eso no es un error, es
 * la respuesta «ninguna»— y con 128 cuando de verdad no pudo. Ahí se lanza: un ámbito que no se pudo
 * medir no se escribe en verde.
 */
function ignoradosPorGit(rutas) {
  if (!rutas.length) return new Set();
  const aSet = (txt) => new Set(txt.split('\n').map((s) => s.trim().split(path.sep).join('/')).filter(Boolean));
  try {
    return aSet(execFileSync('git', ['check-ignore', '--stdin'], {
      cwd: RAIZ, input: rutas.join('\n'), encoding: 'utf8', maxBuffer: 64 * 1024 * 1024,
    }));
  } catch (e) {
    if (e.status === 1) return aSet(e.stdout || ''); // ninguna ignorada
    throw new Error(`git check-ignore falló (status ${e.status}): ${e.stderr || e.message}`);
  }
}

async function medirTodas() {
  const n = Math.max(2, Math.min(8, os.cpus().length));
  const res = [];
  let i = 0;
  await Promise.all(Array.from({ length: n }, async () => {
    while (i < DEL_PUSH.length) { const g = DEL_PUSH[i++]; res.push(await medirUna(g)); }
  }));
  return res;
}

function aEntrada(r) {
  const declarado = DECLARADO[r.g.script];
  const claves = [...new Set(r.leidos.filter((f) => PREFIJO.test(f) && path.extname(f)).map(clave))].sort();
  if (declarado) return { nombre: r.g.nombre, ambito: declarado, ms: r.ms };
  const siempre = r.sinEspia || r.murio || r.hijos.length > 0 || claves.length === 0;
  const e = { nombre: r.g.nombre, ms: r.ms };
  if (siempre) {
    e.siempre = true;
    e.porque = r.sinEspia || r.murio ? 'la medición no terminó'
      : r.hijos.length ? `lanza procesos o usa glob (${r.hijos[0].slice(0, 60)})`
        : 'no leyó ningún archivo revisable';
  } else e.claves = claves;
  return e;
}

async function main() {
  const modo = process.argv.includes('--escribir') ? 'escribir' : process.argv.includes('--check') ? 'check' : null;
  if (!modo) { console.error('uso: medir-ambito-compuertas.js --escribir | --check'); process.exit(2); }
  const t0 = Date.now();
  const res = await medirTodas();
  // Una sola consulta a git para todas las compuertas: lo ignorado sale del ámbito (ver arriba).
  const ignorados = ignoradosPorGit([...new Set(res.flatMap((r) => r.leidos))]);
  for (const r of res) r.leidos = r.leidos.filter((f) => !ignorados.has(f));
  const nuevo = {};
  for (const r of res.sort((a, b) => a.g.script.localeCompare(b.g.script))) nuevo[r.g.script] = aEntrada(r);

  if (modo === 'escribir') {
    fs.writeFileSync(ARCHIVO, `${JSON.stringify(nuevo, null, 2)}\n`);
    const n = Object.values(nuevo);
    console.log(`✓ ${path.relative(RAIZ, ARCHIVO)}: ${n.length} compuertas · ${n.filter((e) => e.claves).length} medidas · ` +
      `${n.filter((e) => e.ambito).length} declaradas · ${n.filter((e) => e.siempre).length} siempre · ${Date.now() - t0} ms`);
    return;
  }

  let viejo;
  try { viejo = JSON.parse(fs.readFileSync(ARCHIVO, 'utf8')); } catch (e) {
    console.error(`✗ no pude leer ${path.relative(RAIZ, ARCHIVO)}: ${e.message}`); process.exit(1);
  }
  const fallas = [];
  for (const [script, e] of Object.entries(nuevo)) {
    const v = viejo[script];
    if (!v) { fallas.push(`${script}: no está en el JSON (el pre-push la corre siempre, pero el JSON está viejo)`); continue; }
    if (v.siempre) continue; // lo más conservador: nada que se pueda haber quedado corto
    if (v.ambito !== undefined || e.ambito !== undefined) {
      if (v.ambito !== e.ambito) fallas.push(`${script}: ámbito declarado distinto (JSON «${v.ambito}» · código «${e.ambito}»)`);
      continue;
    }
    if (e.siempre) { fallas.push(`${script}: ahora no se puede acotar (${e.porque}) y el JSON la acota`); continue; }
    const faltan = e.claves.filter((k) => !v.claves.includes(k));
    if (faltan.length) fallas.push(`${script}: ahora lee ${faltan.join(', ')} y el JSON no lo declara`);
  }
  for (const script of Object.keys(viejo)) if (!nuevo[script]) fallas.push(`${script}: está en el JSON y ya no es compuerta del push`);

  if (fallas.length) {
    console.error(`✗ el ámbito de las compuertas se quedó corto — el pre-push saltaría una que aplica:\n${fallas.map((f) => `   · ${f}`).join('\n')}`);
    console.error('\n   Arreglo: node scripts/medir-ambito-compuertas.js --escribir  (y commitear scripts/compuertas-ambito.json)');
    process.exit(1);
  }
  console.log(`✓ ámbito de las compuertas al día: ${Object.keys(nuevo).length} compuertas medidas en ${Date.now() - t0} ms`);
}

main().catch((e) => { console.error(`✗ medir-ambito-compuertas reventó: ${e.stack || e}`); process.exit(1); });
