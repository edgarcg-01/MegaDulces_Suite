/* eslint-disable no-console */
/**
 * [OPS.PUSH.1] Precarga que anota QUÉ archivos del repo lee una compuerta y si lanza procesos.
 *
 * La usa `scripts/medir-ambito-compuertas.js` así:
 *   node --require scripts/lib/espia-lecturas.js scripts/check-x.js
 * con `ESPIA_SALIDA=<archivo>`. Al salir, agrega una línea JSON `{ leidos, hijos }` a ese archivo.
 *
 * ⚠️ Lo que NO ve, dicho a propósito: lo que entra por `require()` (el cargador de módulos no pasa
 * por estas funciones) y lo que lee un proceso hijo. Por eso:
 *   · una compuerta que lanza procesos no se acota con esta medición (va declarada a mano o «siempre»);
 *   · un push que toca `scripts/` corre TODAS las compuertas (ahí viven lo que se carga con `require`).
 */
'use strict';

const fs = require('fs');
const path = require('path');
const cp = require('child_process');

const RAIZ = process.cwd();
const SALIDA = process.env.ESPIA_SALIDA;
const leidos = new Set();
const hijos = [];

function nota(p) {
  try {
    if (typeof p !== 'string' && !(p instanceof URL) && !Buffer.isBuffer(p)) return;
    const abs = path.resolve(p instanceof URL ? p.pathname : String(p));
    const rel = path.relative(RAIZ, abs).replace(/\\/g, '/');
    if (rel && !rel.startsWith('..') && !path.isAbsolute(rel)) leidos.add(rel);
  } catch {
    /* una ruta rara no se anota: la medición queda corta y el --check lo dice */
  }
}

const envolver = (obj, nombres) => {
  for (const n of nombres) {
    const orig = obj[n];
    if (typeof orig !== 'function') continue;
    obj[n] = function espia(p, ...resto) {
      nota(p);
      return orig.call(this, p, ...resto);
    };
  }
};

envolver(fs, ['readFileSync', 'readFile', 'readdirSync', 'readdir', 'statSync', 'lstatSync', 'existsSync',
  'openSync', 'open', 'createReadStream', 'opendirSync', 'opendir', 'accessSync']);
envolver(fs.promises, ['readFile', 'readdir', 'stat', 'lstat', 'opendir', 'open', 'access']);

// `glob` devuelve rutas que esta precarga no ve leer: se anota como si fuera un proceso hijo, para que
// la compuerta quede «siempre» en vez de acotarse con una medición incompleta.
for (const [obj, n] of [[fs, 'globSync'], [fs, 'glob'], [fs.promises, 'glob']]) {
  const orig = obj[n];
  if (typeof orig !== 'function') continue;
  obj[n] = function espiaGlob(...a) {
    hijos.push(`fs.${n} ${String(a[0]).slice(0, 80)}`);
    return orig.apply(this, a);
  };
}

for (const n of ['execSync', 'execFileSync', 'spawnSync', 'exec', 'execFile', 'spawn', 'fork']) {
  const orig = cp[n];
  cp[n] = function espiaHijo(...a) {
    hijos.push(`${String(a[0]).slice(0, 80)} ${Array.isArray(a[1]) ? a[1].join(' ').slice(0, 120) : ''}`.trim());
    return orig.apply(this, a);
  };
}

process.on('exit', () => {
  if (!SALIDA) return;
  try {
    fs.appendFileSync(SALIDA, `${JSON.stringify({ leidos: [...leidos], hijos })}\n`);
  } catch (e) {
    console.error(`[espia-lecturas] no pude escribir ${SALIDA}: ${e.message}`);
  }
});
