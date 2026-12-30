'use strict';
/**
 * ⭐⭐ `[PGP.267]` — **Ningún escritor de Kepler lleva escrito el año de una tabla: sale de la tabla de SU póliza.**
 *
 * Kepler estrena cada enero `kdc1AA` (acumulado por cuenta) y `kdcnAA` (por centro de costo). Medido el 2026-12-30: siete
 * caminos que escriben (pagos, gastos, notas, traspasos, cobros, facturas no fiscales y tickets) llevaban `kdc126` y
 * `kdcn26` fijos en el SQL, con la póliza calculada por fecha. En enero de 2027 la póliza se iba a `kdc22701` y su suma al
 * acumulado de 2026, sin error y con las pruebas en verde, porque todas vivían en 2026.
 *
 * Lo correcto: `tablaCuentasDe(tablaPoliza)` y `tablaCentrosDe(tablaPoliza)` (platform-core, `kepler-contable.ts`).
 *
 * Qué mira: `apps/` y `libs/` (TS/JS, sin pruebas ni comentarios): `md.kdc126`, `kepler_ods.kdcn26`, `'kdc126'` y la póliza
 * de un mes fijo (`md.kdc22611`). No marca un campo que sólo se LLAMA así (`plan.kdc126`, `Foto['kdc126']`) ni un texto que
 * lo explica. No hay lista de excepciones: nació en cero.
 *
 * uso:  node scripts/check-tabla-del-anio.js [--probar-negativo]
 */
const fs = require('fs');
const path = require('path');

const RAIZ = path.resolve(__dirname, '..');
const DIRS = ['apps', 'libs'];
const EXT = new Set(['.ts', '.js', '.mjs', '.cjs']);
const IGNORAR = new Set(['node_modules', 'dist', '.git', '.nx', 'coverage', 'tmp']);
const TABLA = '(?:kdc1\\d{2}|kdcn\\d{2}|kdc2\\d{4})';
/** Con su schema delante, o como un texto completo que termina siendo el nombre de una tabla. */
const PATRONES = [new RegExp(`\\b(?:md|kepler_ods)\\.${TABLA}\\b`), new RegExp(`(?<!\\w\\[)(['"\`])${TABLA}\\1`)];

const sinComentario = (l) => (/^\s*(?:\/\/|\*|\/\*|--)/.test(l) ? '' : l.replace(/\/\*.*?\*\//g, '').replace(/(^|\s)\/\/.*$/, ''));
const esFija = (l) => { const s = sinComentario(l); return PATRONES.some((p) => p.test(s)); };

function archivos(dir, acc) {
  let entradas;
  try { entradas = fs.readdirSync(dir, { withFileTypes: true }); } catch { return acc; }
  for (const e of entradas) {
    if (IGNORAR.has(e.name)) continue;
    const p = path.join(dir, e.name);
    if (e.isDirectory()) archivos(p, acc);
    else if (EXT.has(path.extname(e.name)) && !/\.(spec|test)\.[cm]?[jt]s$/.test(e.name)) acc.push(p);
  }
  return acc;
}

if (process.argv.includes('--probar-negativo')) {
  const malos = [
    '        `UPDATE md.kdc126 SET ${k.cargo[0]} = ${k.cargo[0]} + $1`,',
    "        await insertarCompleta(c, 'md.kdcn27', { c1: m.concepto });",
    "    ...cols.map((col) => ['md.kdc126', 'UPDATE', col]),",
    "  const tocadas = ['kdil', 'sqliov', 'kdc126'];",
    "  .from('kepler_ods.kdc127 as a')",
    '  `INSERT INTO md.kdc22701 (c1) VALUES ($1)`',
  ];
  const buenos = [
    '        `UPDATE md.${tablaCuentas} SET ${k.cargo[0]} = 0`,',
    ' * | `md.kdc126` | acumulado de 201 y 102 |',
    '    // antes: UPDATE md.kdc126 SET c1 = 1',
    '    for (const m of plan.kdc126.movimientos) {',
    "  const kdc126: FotoDeAcumulados['kdc126'] = {};",
    '    if (r.rowCount !== 1) no.push(`kdc126 de la cuenta ${m.cuenta}: ${r.rowCount} filas`);',
    '  kdc126: { cuenta: string }[]; // sale de md.kdc126',
  ];
  let fallas = 0;
  for (const l of malos) if (!esFija(l)) { console.error(`  ✗ NO detectó: ${l.trim()}`); fallas++; }
  for (const l of buenos) if (esFija(l)) { console.error(`  ✗ FALSO POSITIVO: ${l.trim()}`); fallas++; }
  if (fallas) { console.error(`\n⛔ la prueba negativa falló en ${fallas} caso(s).`); process.exit(1); }
  console.log(`✓ prueba negativa: detecta los ${malos.length} casos malos y no marca los ${buenos.length} buenos.`);
  process.exit(0);
}

const lista = DIRS.flatMap((d) => archivos(path.join(RAIZ, d), []));
// Un escaneo que no encontró nada que leer no es un verde.
if (lista.length < 100) { console.error(`⛔ sólo encontré ${lista.length} archivos en ${DIRS.join(' y ')}: no medí nada.`); process.exit(1); }
const hallazgos = [];
for (const f of lista) {
  const texto = fs.readFileSync(f, 'utf8');
  if (!/kdc[12n]\d{2}/.test(texto)) continue;
  texto.split(/\r?\n/).forEach((l, i) => { if (esFija(l)) hallazgos.push(`${path.relative(RAIZ, f).split(path.sep).join('/')}:${i + 1}  ${l.trim().slice(0, 120)}`); });
}
if (hallazgos.length) {
  console.error(`⛔ [PGP.267] ${hallazgos.length} tabla(s) de Kepler con el año escrito a mano. En enero escribirían en el año equivocado, sin error:\n`);
  for (const h of hallazgos) console.error(`  ${h}`);
  console.error('\n  Usa `tablaCuentasDe(tablaPoliza)`, `tablaCentrosDe(tablaPoliza)` o `tablaPolizaDelMes(fecha)` (libs/platform-core/src/lib/kepler/kepler-contable.ts).');
  process.exit(1);
}
console.log(`✓ [PGP.267] ningún escritor lleva escrito el año de una tabla de Kepler (${lista.length} archivos).`);
