#!/usr/bin/env node
/**
 * `[ICR.R1.1e]` — **Una suite contra base real que se salta sola sin que nadie lo vea.**
 *
 * ── La cifra ───────────────────────────────────────────────────────────────────────────────
 * Medido el 2026-12-15: **645 pruebas de 57 archivos** de la batería del inventario salían como
 * `skipped` y la corrida se leía **verde, exit 0**. Cada archivo creía declararlo así:
 *
 *     const URL = process.env.TP_IT_DB ?? '';
 *     const local = /@(localhost|127\.0\.0\.1):\d+\//.test(URL);
 *     if (!URL) console.log('NO MEDIDO: sin TP_IT_DB, … no se ejerce.');
 *     const suite = URL && local ? describe : describe.skip;
 *
 * ⛔ Dos defectos, los dos invisibles:
 *   1. **`console.log` a nivel de módulo NO SE VE en vitest** cuando el archivo no ejecuta
 *      ninguna prueba. Medido con un spec que imprimía por cinco vías: `console.log`, `.warn` y
 *      `.error` **no salen**; sólo `process.stdout.write` y `process.stderr.write`. El nombre de
 *      un `describe.skip` tampoco se lista. Resultado: **0 avisos** en 645 pruebas saltadas.
 *   2. Si la variable apunta a una base **que no es local**, el archivo se salta **en silencio**.
 *      Estas suites ESCRIBEN. Saltarse contra prod se lee igual que saltarse sin base.
 *
 * ── Qué exige, entonces ────────────────────────────────────────────────────────────────────
 * Que la decisión pase por la pieza compartida (ley 9), que declara por **stderr** y **lanza**
 * cuando la base no es local:
 *
 *     import { baseRealDisponible } from '@megadulces/contracts/testing/suite-contra-base-real';
 *     const suite = baseRealDisponible('<lo que no se mide>', '<[ETIQUETA]>').medir
 *       ? describe
 *       : describe.skip;
 *
 * Variantes que el helper ya acepta: `{ variable: 'OTRA_VAR' }` cuando la URL no sale de
 * `TP_IT_DB`; `{ admiteProdRevertida: true }` cuando la suite puede correr contra una base no
 * local con `TP_IT_PROD_ROLLBACK=revertir`; `{ exigeProdRevertida: true }` cuando SÓLO corre así.
 *
 * ── Qué marca, exactamente ─────────────────────────────────────────────────────────────────
 * Un `*.spec.ts` de `apps/` o `libs/` en el que, mirando **sólo el código** (cadenas y
 * comentarios en blanco, para no marcar un spec que cita el patrón en su cabecera):
 *   (a) el archivo importa un cliente de Postgres (`knex` o `pg`), Y
 *   (b) se lee una variable de entorno con pinta de URL de base — el nombre contiene `DB` o
 *       `DATABASE`, o termina en `_URL` —, Y
 *   (c) hay un `describe|it|test` con `.skip`, `.skipIf` o `.runIf`, Y
 *   (d) el archivo NO importa `suite-contra-base-real`.
 *
 * ⚠️ El filtro (a) se agregó el 2026-12-16 por un falso positivo propio: `sat-lists.config.spec.ts`
 * lee `EFOS_CSV_URL` —un CSV del SAT, no una base— y se salta al REVÉS, cuando la variable SÍ está.
 * El nombre termina en `_URL` y eso bastaba para marcarlo. Es el caso 17 del `--self-test`.
 *
 * ⛔ **Lo que NO cubre, declarado.** (1) Un spec que se salta con `if (!URL) return;` dentro de un
 * `beforeAll` o de cada `it`: el salto no pasa por `.skip` y esta compuerta no lo ve. Medido el
 * 2026-12-16 sobre los 2,158 specs del repo: **0 archivos** así hoy, pero nada lo impide mañana.
 * (2) No comprueba que el helper se use BIEN — un `baseRealDisponible(...)` cuyo `.medir` nadie
 * mira pasa. (3) Sólo `*.spec.ts` de `apps/` y `libs/`; en `scripts/` el patrón queda fuera.
 * (4) El filtro del nombre de la variable es sintáctico: una URL de base guardada en `PGHOST` o en
 * `CONEXION_PRUEBA` no la detecta. (5) Un spec que conecte con otro cliente (`postgres.js`,
 * `Client` de `pg` importado por otra ruta) no pasa el filtro (a) y queda fuera.
 *
 * Uso:
 *   node scripts/check-guardia-base-real.js                # el barrido (sólo lo NUEVO frena)
 *   node scripts/check-guardia-base-real.js --sellar-deuda # re-sella la línea base
 *   node scripts/check-guardia-base-real.js --self-test    # prueba negativa
 */
const fs = require('fs');
const path = require('path');
const { blanqueaCadenasYComentarios } = require('./lib/blanquea-fuente');

const RAIZ = path.resolve(__dirname, '..');
const RAICES = ['apps', 'libs'];
const DEUDA_FILE = path.join(__dirname, 'check-guardia-base-real.deuda.json');

/** El nombre de una variable de entorno que sostiene una URL de base. */
const NOMBRE_DE_BASE = /^(?:[A-Z0-9_]*(?:DB|DATABASE)[A-Z0-9_]*|[A-Z0-9_]+_URL)$/;
const LEE_ENV = /process\.env\.([A-Z][A-Z0-9_]*)/g;
const SE_SALTA = /\b(?:describe|it|test)\s*\.\s*(?:skip|skipIf|runIf)\b/;
const USA_EL_HELPER = /suite-contra-base-real/;
/** El archivo conecta de verdad a Postgres. Sin esto, un `EFOS_CSV_URL` (un CSV del SAT) se marcaba. */
const CLIENTE_DE_BASE = /from '(?:knex|pg)'|require\('(?:knex|pg)'\)/;

/**
 * Devuelve `null` si el archivo está bien, o el hallazgo. `fuente` es el texto crudo: el import
 * del helper se busca ahí (vive en una línea de código, nunca en una cadena), y el resto sobre el
 * texto blanqueado.
 */
function analizar(fuente) {
  // Filtro barato primero: sin las dos marcas crudas no hay nada que blanquear (2157 specs, 1282 → 180 ms).
  if (!fuente.includes('process.env.') || !(fuente.includes('skip') || fuente.includes('runIf'))) return null;
  if (USA_EL_HELPER.test(fuente)) return null;
  if (!CLIENTE_DE_BASE.test(fuente)) return null;
  const codigo = blanqueaCadenasYComentarios(fuente);
  const vars = new Set();
  for (const m of codigo.matchAll(LEE_ENV)) if (NOMBRE_DE_BASE.test(m[1])) vars.add(m[1]);
  if (!vars.size) return null;
  const salto = SE_SALTA.exec(codigo);
  if (!salto) return null;
  const linea = codigo.slice(0, salto.index).split('\n').length;
  return { variables: [...vars].sort(), linea, salto: salto[0].replace(/\s+/g, '') };
}

function barrer() {
  const mapa = {};
  let archivos = 0;
  const pila = RAICES.map((r) => path.join(RAIZ, r)).filter((d) => fs.existsSync(d));
  while (pila.length) {
    const dir = pila.pop();
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, e.name);
      if (e.isDirectory()) {
        if (e.name !== 'node_modules' && e.name !== 'dist' && !e.name.startsWith('.')) pila.push(p);
        continue;
      }
      if (!e.name.endsWith('.spec.ts')) continue;
      archivos++;
      const h = analizar(fs.readFileSync(p, 'utf8'));
      if (h) mapa[path.relative(RAIZ, p).replace(/\\/g, '/')] = h;
    }
  }
  return { archivos, mapa };
}

// ── los casos del --self-test ────────────────────────────────────────────────────────────────
const VIEJO = [
  "const URL = process.env.TP_IT_DB ?? '';",
  "const local = /@(localhost|127\\.0\\.0\\.1):\\d+\\//.test(URL);",
  "if (!URL) console.log('NO MEDIDO: sin TP_IT_DB.');",
  'const suite = URL && local ? describe : describe.skip;',
].join('\n');

const CASOS = [
  // ⛔ ROJOS — la guardia vieja, en sus formas medidas
  [VIEJO, 1],
  ["const URL = process.env.CAJA_TEST_DB_URL;\ndescribe.skipIf(!URL)('x', () => {});", 1],
  ["const U = process.env.CSU_TEST_DB_URL ?? '';\ndescribe.runIf(U)('x', () => {});", 1],
  ["const U = process.env.DATABASE_URL;\nit.skip('x', () => {});", 1],
  ["const U = process.env.CADUCIDADES_TEST_ADMIN_URL;\ntest.skip('x', () => {});", 1],
  ["const U = process.env.TP_IT_DB;\nconst s = U ? describe : describe . skip;", 1],
  // VERDES — ya pasa por el helper
  [
    "import { baseRealDisponible } from '@megadulces/contracts/testing/suite-contra-base-real';\n" +
      "const suite = baseRealDisponible('x', '[A.1]').medir ? describe : describe.skip;",
    0,
  ],
  [
    "import { baseRealDisponible } from '@megadulces/contracts/testing/suite-contra-base-real';\n" +
      "const URL = process.env.TP_IT_DB ?? '';\nconst suite = baseRealDisponible('x').medir ? describe : describe.skip;",
    0,
  ],
  // VERDES — no es este defecto
  ["const URL = process.env.TP_IT_DB ?? '';\ndescribe('siempre corre', () => {});", 0], // lee, no se salta
  ["describe.skip('pendiente', () => {});", 0], // se salta, no lee base
  ["const w = process.env.WORKER;\ndescribe.skip('x', () => {});", 0], // la var no es una base
  ["const f = process.env.TP_IT_PROD_ROLLBACK;\ndescribe.skip('x', () => {});", 0], // bandera, no URL
  // ⛔ los que hacen falta de verdad: el patrón CITADO no es el patrón
  [`// ${VIEJO.split('\n')[3]}\nconst x = 1;`, 0],
  [`const ayuda = \`process.env.TP_IT_DB … describe.skip\`;\nconst x = 1;`, 0],
  [`/**\n * const URL = process.env.TP_IT_DB;\n * const s = URL ? describe : describe.skip;\n */\nconst x = 1;`, 0],
  [`expect(F).toContain("process.env.TP_IT_DB");\nexpect(F).toContain('describe.skip');`, 0],
  // ⛔ el falso positivo que la primera version de esta compuerta cometio, medido el 2026-12-16:
  // `sat-lists.config.spec.ts` lee `EFOS_CSV_URL` -- un CSV del SAT, no una base -- y se saltaba al
  // REVES (cuando la variable SI esta). El nombre termina en _URL y eso bastaba. Ahora ademas hace
  // falta que el archivo conecte a Postgres.
  ["CASO SIN CLIENTE\nit.skipIf(!!process.env.EFOS_CSV_URL)('x', () => {});", 0],
];

function selfTest() {
  let fallas = 0;
  // Todo caso lleva el import del cliente, que es parte del filtro; el caso 17 prueba su ausencia.
  const conCliente = (src) => (src.includes('CASO SIN CLIENTE') ? src : "import knexFactory from 'knex';\n" + src);
  CASOS.forEach(([src, esperado], n) => {
    const real = analizar(conCliente(src)) ? 1 : 0;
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
  const deuda = Object.keys(mapa).sort();
  fs.writeFileSync(DEUDA_FILE, JSON.stringify(deuda, null, 2) + '\n');
  console.log(`Sellados ${deuda.length} spec(s) con la guardia vieja.`);
  process.exit(0);
}

let deuda = [];
try {
  deuda = JSON.parse(fs.readFileSync(DEUDA_FILE, 'utf8'));
} catch {
  console.error(`⛔ falta ${path.relative(RAIZ, DEUDA_FILE)}: sin línea base esto no mide nada.`);
  process.exit(1);
}

const nuevos = Object.keys(mapa).filter((f) => !deuda.includes(f)).sort();
// ⭐ Trinquete: un spec que ya pasó al helper sale de la lista. Sólo baja.
const vencidos = deuda.filter((f) => !mapa[f]).sort();

if (nuevos.length) {
  console.error(`⛔ ${nuevos.length} spec(s) que se saltan solos SIN declararlo donde se vea:\n`);
  for (const f of nuevos) console.error(`   ${f}:${mapa[f].linea}  ${mapa[f].salto}  (${mapa[f].variables.join(', ')})`);
  console.error(`
   Un console.log a nivel de módulo NO SE VE en vitest cuando el archivo no corre ninguna prueba:
   645 pruebas saltadas dieron 0 avisos y exit 0. Y si la base no es local, estas suites ESCRIBEN.
   La decisión pasa por la pieza compartida, que declara por stderr y LANZA contra una base ajena:

       import { baseRealDisponible } from '@megadulces/contracts/testing/suite-contra-base-real';
       const suite = baseRealDisponible('<lo que no se mide>', '<[ETIQUETA]>').medir
         ? describe
         : describe.skip;

   Si la URL no sale de TP_IT_DB:            baseRealDisponible('…', '[X]', { variable: 'OTRA_VAR' })
   Si puede correr contra prod revertida:    { admiteProdRevertida: true }
   Si SÓLO corre contra prod revertida:      { exigeProdRevertida: true }
`);
}
if (vencidos.length) {
  console.error(`⛔ ${vencidos.length} deuda(s) que ya no existen: sacalas de check-guardia-base-real.deuda.json\n`);
  for (const v of vencidos) console.error(`   ${v}`);
}
if (nuevos.length || vencidos.length) process.exit(1);

console.log(
  `✅ ${archivos} spec(s) · ninguna guardia vieja nueva · ${deuda.length} sellado(s) como deuda (${Date.now() - t0} ms).`,
);
console.log(
  '   ⛔ NO cubierto: un salto por `if (!URL) return` dentro de beforeAll o de cada it (no pasa por\n' +
    '      .skip; medido el 2026-12-16: 0 archivos así hoy); que el helper se use BIEN; specs fuera\n' +
    '      de apps/ y libs/; una URL de base en una variable cuyo nombre no diga DB/DATABASE ni\n' +
    '      termine en _URL; y un spec que conecte con un cliente que no sea `knex` ni `pg`.',
);
