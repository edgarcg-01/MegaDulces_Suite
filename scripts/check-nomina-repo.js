#!/usr/bin/env node
/**
 * Compuerta `[CAH.0.1c]`: **nadie suma sobre las vistas de nómina del ODS sin decir qué repositorio.**
 *
 * ── Por qué existe ────────────────────────────────────────────────────────────────────────────
 *
 * El ODS de ContPAQi trae la **misma nómina tres veces**, en tres `_repo`. Medido en prod el
 * 2026-12-10: de 5,112 pares (persona, fecha) del descuento de caja de ahorro de 2026, **5,108
 * están en dos repos** y 4,986 con el importe idéntico. No son pagos distintos: son copias, con el
 * `guiddocument` re-llaveado. Sumar sin filtrar da **2.64** donde el testigo contable dice **1.00**.
 *
 * ⛔ Y lo que lo vuelve invisible: las vistas hermanas (`v_nomina_empleado`,
 * `v_nomina_pago_periodo`) **no exponen la columna** (AUD-DAT.39), así que la consulta se ve bien,
 * corre bien y miente. Los conteos de personas no se duplican —`GROUP BY` sobre la persona da lo
 * mismo—, así que el único síntoma es el dinero.
 *
 * ── Qué vigila ────────────────────────────────────────────────────────────────────────────────
 *
 * Los `.ts` de `libs/` y `apps/` (sin pruebas) que nombran una vista `contpaqi_ods.v_nomina_*` y,
 * **cerca de esa mención**, agregan de una forma que la duplicación infla: `count(…)`, `sum(…)` o
 * `avg(…)` sin `DISTINCT`. No marca `max`/`min` ni `count(DISTINCT …)`, que sobreviven a la copia.
 *
 * Se absuelve si en la misma consulta aparece el filtro: `source_repo`, `whereRepoVigente`,
 * `REPO_NOMINA_VIGENTE` o `SQL_REPO_VIGENTE` (`libs/hr/src/lib/nomina/repo-de-nomina.ts`).
 *
 * ⚠️ **Recorte declarado** (que un recorte es una afirmación): mira `libs/` y `apps/`, no
 * `database/scripts/` —ahí se mide a propósito repo por repo— ni el SQL de las migraciones. Y
 * trabaja por ventana de texto, así que un agregado de OTRA tabla a menos de 900 caracteres de la
 * vista se marca: eso se resuelve declarándolo en `PERMITIDOS`, no ampliando la ventana.
 *
 * ── Prueba negativa ───────────────────────────────────────────────────────────────────────────
 *
 * `node scripts/check-nomina-repo.js --self-test` arma los casos en memoria —los que deben marcar
 * y los que no, incluidos el comentario, el `DISTINCT`, el `max()` y el agregado lejano— y verifica
 * el rojo.
 */
const fs = require('node:fs');
const path = require('node:path');

const IGNORAR = /(node_modules|dist|\.angular|\.nx|coverage)/;
/** La familia de vistas que trae la nómina repetida. */
const RE_VISTA = /(?:contpaqi_ods\.)?v_nomina_[a-z_]+/gi;
/** Un agregado que la copia infla: sin `DISTINCT` adentro. `max`/`min` no entran a propósito. */
const RE_AGREGADO = /\b(?:count|sum|avg)\s*\(\s*(?!distinct\b)/i;
/** Cualquiera de estos en la misma consulta dice qué repositorio se leyó. */
const RE_FILTRO = /source_repo|whereRepoVigente|REPO_NOMINA_VIGENTE|SQL_REPO_VIGENTE/;
/** Cuánto texto alrededor de la vista se considera «la misma consulta». */
const VENTANA = 900;

/** Archivo → por qué puede agregar sin filtrar el repositorio. */
const PERMITIDOS = {
  'libs/hr/src/lib/nomina/nomina-periodos.service.ts':
    'cuenta filas para una PROPORCIÓN (modal / total de la misma fecha de pago): la copia infla ' +
    'numerador y denominador por igual, así que la razón sobrevive (VERDAD_ABSOLUTA §40.8). ' +
    'Ninguna de las dos cifras se publica sola',
};

function sinComentarios(src) {
  return src.replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/(^|[^:'"`\\])\/\/[^\n]*/g, '$1');
}

/** ¿Agrega cerca de una vista de nómina y sin decir el repositorio? */
function agregaSinRepo(src) {
  const texto = sinComentarios(src);
  RE_VISTA.lastIndex = 0;
  let m;
  while ((m = RE_VISTA.exec(texto)) !== null) {
    const desde = Math.max(0, m.index - VENTANA);
    const ventana = texto.slice(desde, m.index + m[0].length + VENTANA);
    if (RE_FILTRO.test(ventana)) continue;
    if (RE_AGREGADO.test(ventana)) return true;
  }
  return false;
}

function* archivos(dir) {
  let entradas;
  try { entradas = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
  for (const e of entradas) {
    const p = path.join(dir, e.name);
    if (IGNORAR.test(p)) continue;
    if (e.isDirectory()) yield* archivos(p);
    else if (e.name.endsWith('.ts') && !e.name.endsWith('.spec.ts')) yield p;
  }
}

if (process.argv.includes('--self-test')) {
  const lejos = 'const nada = 1;\n'.repeat(80); // > 900 caracteres de distancia
  const casos = [
    ["await trx.raw('SELECT count(*) FROM contpaqi_ods.v_nomina_pago_periodo');", true, 'count(*) crudo'],
    ["await trx.raw(`SELECT sum(amount) FROM contpaqi_ods.v_nomina_detalle_concepto WHERE concept_code = '056'`);", true, 'sum sin filtro'],
    ["await trx('contpaqi_ods.v_nomina_detalle_concepto').sum('amount');", true, 'sum por knex'],
    ["await trx.raw('SELECT avg(net_paid) FROM v_nomina_pago_periodo');", true, 'la vista sin esquema'],
    ["await trx.raw(`SELECT sum(amount) FROM contpaqi_ods.v_nomina_detalle_concepto WHERE source_repo = ?`, [r]);", false, 'suma diciendo el repositorio'],
    ['whereRepoVigente(trx(\'contpaqi_ods.v_nomina_detalle_concepto\').sum(\'amount\'));', false, 'suma con el ayudante'],
    ["await trx.raw('SELECT count(DISTINCT paid_on) FROM contpaqi_ods.v_nomina_pago_periodo');", false, 'count DISTINCT'],
    ["await trx.raw('SELECT max(paid_on) FROM contpaqi_ods.v_nomina_pago_periodo');", false, 'max sobrevive a la copia'],
    ["await trx('contpaqi_ods.v_nomina_empleado').select('employee_code', 'full_name');", false, 'sin agregar nada'],
    ['// Ojo: count(*) sobre contpaqi_ods.v_nomina_pago_periodo triplica.\nconst x = 1;', false, 'sólo lo dice un comentario'],
    ['/** No uses sum() en contpaqi_ods.v_nomina_detalle_concepto. */\nconst y = 2;', false, 'comentario de bloque'],
    [`await trx('contpaqi_ods.v_nomina_empleado').select('full_name');\n${lejos}\nawait trx('cashbook.entries').sum('amount');`, false, 'el agregado es de OTRA tabla y está lejos'],
  ];
  let malos = 0;
  for (const [src, esperado, que] of casos) {
    const dio = agregaSinRepo(src);
    if (dio !== esperado) { malos++; console.log(`   ✗ ${que}: esperaba ${esperado}, dio ${dio}`); }
  }
  if (malos) { console.log(`\n[X] self-test: ${malos} caso(s) mal.`); process.exit(1); }
  console.log(`OK self-test: ${casos.length} casos (4 que marcan, 8 que no — comentarios, DISTINCT, max, el ayudante y el agregado lejano).`);
  process.exit(0);
}

const hallazgos = [];
const vistos = new Set();
for (const raiz of ['libs', 'apps']) {
  for (const f of archivos(raiz)) {
    const rel = f.replace(/\\/g, '/');
    if (!agregaSinRepo(fs.readFileSync(f, 'utf8'))) continue;
    if (PERMITIDOS[rel]) { vistos.add(rel); continue; }
    hallazgos.push(rel);
  }
}

if (hallazgos.length) {
  console.log('\n[X] Suman sobre la nómina del ODS sin decir qué repositorio ([CAH.0.1c]):\n');
  for (const f of hallazgos) console.log(`   ${f}`);
  console.log('\n   El ODS trae la misma nómina hasta TRES veces: sin filtrar, la razón contra la');
  console.log('   contabilidad pasa de 1.00 a 2.64. Filtra con `whereRepoVigente()` o con');
  console.log('   `source_repo = ?` y `REPO_NOMINA_VIGENTE` (libs/hr/src/lib/nomina/repo-de-nomina.ts).');
  console.log('   Si de verdad la copia no afecta a esa cifra, agrégalo a PERMITIDOS con su motivo.\n');
  process.exit(1);
}
const sobran = Object.keys(PERMITIDOS).filter((f) => !vistos.has(f));
if (sobran.length) {
  console.log('⚠️ PERMITIDOS que ya no agregan sobre la nómina (sácalos, que la lista no quede abierta):');
  for (const f of sobran) console.log(`   ${f}`);
}
console.log(`OK nómina: nadie suma sin decir el repositorio (${vistos.size} excepción(es) declarada(s) con motivo).`);
