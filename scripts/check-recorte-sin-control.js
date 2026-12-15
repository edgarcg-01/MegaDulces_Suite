#!/usr/bin/env node
/**
 * `[ICR.R1.1d]` — **Un recorte de código fuente cuyo límite nadie comprobó.**
 *
 * ── Los dos casos que la pagan, medidos el 2026-12-15 ──────────────────────────────────────
 * Decenas de pruebas de este repo afirman cosas sobre el CÓDIGO: leen un archivo, recortan el
 * cuerpo de una función y miran qué hay dentro. El recorte casi siempre se hace así:
 *
 *     const cuerpo = FUENTE.slice(i, FUENTE.indexOf('\n  }\n', i));
 *
 * ⛔ `indexOf` devuelve **−1** cuando no encuentra, y `slice(i, −1)` **no falla**: devuelve desde
 * `i` hasta el final del archivo. O sea que el instrumento, en vez de medir una función, mide
 * todo lo que viene después — y nadie se entera.
 *
 *   · `precedencia-del-factor.spec.ts` acusaba a `resolverFactorVerificado` (1,106 caracteres,
 *     limpio) por algo que estaba 200 líneas más abajo, en otra función, donde es correcto. El
 *     recorte devolvía **12,000 de 12,001** caracteres.
 *   · `anden-menu.spec.ts` medía **4,817** caracteres donde el método tiene **368** — 13 veces de
 *     más. Pasaba en verde sólo porque en lo que sobraba no había un `.cancel(`.
 *
 * En los dos, la causa inmediata fue el CRLF de Windows (`'\n  }\n'` no existe si el archivo
 * trae `\r\n`), así que **eran rojas en la máquina de cada dev y verdes en el CI**. Pero el CRLF
 * es sólo UNA de las formas de que el ancla no aparezca: la otra, que llega sola, es que alguien
 * renombre el método que sirve de cierre.
 *
 * ⚠️ **Y cómo falla depende de la aserción, lo que lo vuelve peor:** con `not.toContain` da
 * **falso rojo** (acusa a quien no fue); con `toContain` da **falso VERDE** — encuentra lo que
 * busca en otra función y nadie lo ve nunca.
 *
 * ── Qué marca, exactamente ─────────────────────────────────────────────────────────────────
 * Un `.slice(…)` que recibe un `.indexOf(` o `.lastIndexOf(` **dentro de sus propios argumentos**.
 * Ésa es justo la forma que hace imposible comprobar el −1: el valor nace y se usa en la misma
 * expresión. El arreglo es siempre el mismo y cabe en dos líneas:
 *
 *     const fin = FUENTE.indexOf('…', i);
 *     expect(fin, 'el recorte no halló el cierre').toBeGreaterThan(i);
 *     const cuerpo = FUENTE.slice(i, fin);
 *
 * ⛔ **Lo que NO cubre, declarado.** (1) Sólo mira `*.spec.ts` de `apps/` y `libs/`: ahí es donde
 * un recorte torcido se vuelve una afirmación falsa sobre el código. En `scripts/` el mismo
 * patrón existe y queda fuera. (2) No comprueba que la variable extraída se verifique de verdad
 * —sólo que el valor no nazca dentro del `slice`—, así que un `const fin = x.indexOf(…)` sin
 * `expect` pasa: es un paso, no la meta. (3) Si una expresión tiene paréntesis desbalanceados
 * para este lector (un literal de expresión regular con `(` suelto), se SALTA sin marcar.
 *
 * Uso:
 *   node scripts/check-recorte-sin-control.js                # el barrido (sólo lo NUEVO frena)
 *   node scripts/check-recorte-sin-control.js --sellar-deuda # re-sella la línea base
 *   node scripts/check-recorte-sin-control.js --self-test    # prueba negativa
 */
const fs = require('fs');
const path = require('path');

const RAIZ = path.resolve(__dirname, '..');
const RAICES = ['apps', 'libs'];
const DEUDA_FILE = path.join(__dirname, 'check-recorte-sin-control.deuda.json');

/**
 * Deja el texto con la MISMA longitud pero con el contenido de cadenas y comentarios en blanco.
 *
 * ⛔ Sin esto la compuerta sería inservible justo acá: estas pruebas citan código como texto todo
 * el tiempo, y un `'…slice(x.indexOf(…))…'` dentro de comillas se marcaría como si fuera código.
 * Mantener la longitud es lo que permite seguir reportando la línea real.
 */
function enBlancoCadenasYComentarios(src) {
  const out = src.split('');
  let i = 0;
  while (i < src.length) {
    const c = src[i];
    const d = src[i + 1];
    if (c === '/' && d === '/') {
      while (i < src.length && src[i] !== '\n') out[i++] = ' ';
      continue;
    }
    if (c === '/' && d === '*') {
      const fin = src.indexOf('*/', i + 2);
      const hasta = fin < 0 ? src.length : fin + 2;
      for (; i < hasta; i++) if (src[i] !== '\n') out[i] = ' ';
      continue;
    }
    if (c === "'" || c === '"' || c === '`') {
      out[i] = ' ';
      i++;
      while (i < src.length) {
        if (src[i] === '\\') {
          out[i] = ' ';
          if (i + 1 < src.length && src[i + 1] !== '\n') out[i + 1] = ' ';
          i += 2;
          continue;
        }
        if (src[i] === c) {
          out[i] = ' ';
          i++;
          break;
        }
        if (src[i] !== '\n') out[i] = ' ';
        i++;
      }
      continue;
    }
    i++;
  }
  return out.join('');
}

/** El paréntesis que cierra al que abre en `abre`, o −1. (Y sí: este −1 se comprueba.) */
function cierreDe(limpio, abre) {
  let nivel = 0;
  for (let i = abre; i < limpio.length; i++) {
    if (limpio[i] === '(') nivel++;
    else if (limpio[i] === ')') {
      nivel--;
      if (nivel === 0) return i;
    }
  }
  return -1;
}

const BUSCA_INDICE = /\.(?:lastIndexOf|indexOf)\s*\(/;

/** Devuelve `[{ linea, firma }]` — un hallazgo por `slice` cuyo límite nace dentro de él. */
function analizar(src) {
  const limpio = enBlancoCadenasYComentarios(src.replace(/\r\n/g, '\n'));
  const hallazgos = [];
  const MARCA = '.slice(';
  let desde = 0;
  for (;;) {
    const i = limpio.indexOf(MARCA, desde);
    if (i < 0) break;
    const abre = i + MARCA.length - 1;
    const cierre = cierreDe(limpio, abre);
    if (cierre < 0) {
      desde = abre + 1;
      continue;
    }
    const args = limpio.slice(abre + 1, cierre);
    if (BUSCA_INDICE.test(args)) {
      hallazgos.push({
        linea: limpio.slice(0, i).split('\n').length,
        // La firma sale del texto ORIGINAL, para que se pueda leer en la deuda.
        firma: src.replace(/\r\n/g, '\n').slice(abre + 1, cierre).replace(/\s+/g, ' ').trim().slice(0, 110),
      });
    }
    desde = cierre + 1;
  }
  return hallazgos;
}

function recorrer(dir, acc) {
  let entradas;
  try {
    entradas = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return acc;
  }
  for (const e of entradas) {
    if (e.name === 'node_modules' || e.name === 'dist' || e.name === '.git') continue;
    const p = path.join(dir, e.name);
    if (e.isDirectory()) recorrer(p, acc);
    else if (e.name.endsWith('.spec.ts')) acc.push(p);
  }
  return acc;
}

function barrer() {
  const archivos = [];
  for (const r of RAICES) recorrer(path.join(RAIZ, r), archivos);
  const mapa = {};
  for (const abs of archivos) {
    let src;
    try {
      src = fs.readFileSync(abs, 'utf8');
    } catch {
      continue;
    }
    if (!src.includes('.slice(')) continue;
    const h = analizar(src);
    if (h.length) {
      const rel = path.relative(RAIZ, abs).split(path.sep).join('/');
      mapa[rel] = h;
    }
  }
  return { archivos: archivos.length, mapa };
}

// ── Prueba negativa de la propia compuerta ───────────────────────────────────────────────────
const CASOS = [
  // ROJOS — el límite nace dentro del slice
  ["const c = S.slice(i, S.indexOf('\\n  }\\n', i));", 1],
  ["const c = S.slice(S.indexOf('a'), S.indexOf('b'));", 1],
  ["const c = S.slice(0, S.lastIndexOf('fin'));", 1],
  ['const c = S.slice(\n  S.indexOf("a"),\n  S.indexOf("b"),\n);', 1],
  ["const t = tool.slice(i, tool.indexOf('},', i));", 1],
  // VERDES — el límite se calculó antes, o no hay indexOf
  ["const fin = S.indexOf('x');\nexpect(fin).toBeGreaterThan(0);\nconst c = S.slice(i, fin);", 0],
  ['const c = S.slice(0, 100);', 0],
  ['const c = arr.slice(1);', 0],
  ['const c = S.slice(i);', 0],
  // ⛔ el que hace falta de verdad: estas pruebas CITAN código dentro de cadenas
  ["expect(F).toContain(\"const c = S.slice(i, S.indexOf('x'))\");", 0],
  ['expect(F).toContain(`const c = S.slice(i, S.indexOf("x"))`);', 0],
  ["// const c = S.slice(i, S.indexOf('x'));", 0],
  ["/* const c = S.slice(i, S.indexOf('x')); */", 0],
  // una cadena con comilla escapada no debe descolocar al lector
  ["const q = 'no\\'cierra';\nconst c = S.slice(i, S.indexOf('x', i));", 1],
];

function selfTest() {
  let fallas = 0;
  CASOS.forEach(([src, esperado], n) => {
    const real = analizar(src).length;
    const ok = real === esperado;
    if (!ok) fallas++;
    console.log(`${ok ? '  ok ' : '  ⛔ '} caso ${n + 1}: esperaba ${esperado}, dio ${real}`);
  });
  console.log(fallas ? `⛔ ${fallas} de ${CASOS.length} casos mal.` : `✅ ${CASOS.length}/${CASOS.length} casos.`);
  return fallas ? 1 : 0;
}

// ── main ─────────────────────────────────────────────────────────────────────────────────────
const arg = process.argv[2];

if (arg === '--self-test') process.exit(selfTest());

const t0 = Date.now();
const { archivos, mapa } = barrer();

if (arg === '--sellar-deuda') {
  const deuda = {};
  for (const [f, h] of Object.entries(mapa)) deuda[f] = h.map((x) => x.firma).sort();
  fs.writeFileSync(DEUDA_FILE, JSON.stringify(deuda, null, 2) + '\n');
  const total = Object.values(deuda).reduce((a, b) => a + b.length, 0);
  console.log(`Sellados ${total} recorte(s) en ${Object.keys(deuda).length} archivo(s).`);
  process.exit(0);
}

let deuda = {};
try {
  deuda = JSON.parse(fs.readFileSync(DEUDA_FILE, 'utf8'));
} catch {
  console.error(`⛔ falta ${path.relative(RAIZ, DEUDA_FILE)}: sin línea base esto no mide nada.`);
  process.exit(1);
}

const nuevos = [];
const vencidos = [];
for (const [f, h] of Object.entries(mapa)) {
  const selladas = deuda[f] || [];
  for (const x of h) if (!selladas.includes(x.firma)) nuevos.push(`${f}:${x.linea}  ${x.firma}`);
}
// ⭐ Trinquete: una deuda que ya no aparece se saca de la lista. Sólo baja.
for (const [f, firmas] of Object.entries(deuda)) {
  const vivas = (mapa[f] || []).map((x) => x.firma);
  for (const s of firmas) if (!vivas.includes(s)) vencidos.push(`${f}  ${s}`);
}

const sellados = Object.values(deuda).reduce((a, b) => a + b.length, 0);

if (nuevos.length) {
  console.error(`⛔ ${nuevos.length} recorte(s) NUEVOS cuyo límite nadie comprueba:\n`);
  for (const n of nuevos) console.error(`   ${n}`);
  console.error(`
   Un indexOf que no encuentra da −1, y slice(i, −1) devuelve el RESTO DEL ARCHIVO sin fallar.
   Sacá el valor a una variable y comprobalo antes de recortar:

       const fin = FUENTE.indexOf('…', i);
       expect(fin, 'el recorte no halló el cierre').toBeGreaterThan(i);
       const cuerpo = FUENTE.slice(i, fin);
`);
}
if (vencidos.length) {
  console.error(`⛔ ${vencidos.length} deuda(s) que ya no existen: sacalas de check-recorte-sin-control.deuda.json\n`);
  for (const v of vencidos) console.error(`   ${v}`);
}
if (nuevos.length || vencidos.length) process.exit(1);

console.log(
  `✅ ${archivos} spec(s) · ningún recorte nuevo sin control · ${sellados} sellado(s) como deuda (${Date.now() - t0} ms).`,
);
console.log(
  '   ⛔ NO cubierto: sólo `*.spec.ts` de apps/ y libs/ (en scripts/ el patrón queda fuera), y no\n' +
    '      verifica que la variable extraída SE COMPRUEBE, sólo que el valor no nazca dentro del slice.',
);
