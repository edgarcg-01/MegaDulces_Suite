#!/usr/bin/env node
/**
 * `[PGP.230]` COMPUERTA — **si un CFDI sirve o no lo decide la norma fiscal, no una comparación escrita a mano.**
 *
 * ── POR QUÉ (el incidente) ───────────────────────────────────────────────────────────────
 * 2026-11-30, `[PGP.228]`. El ajuste de abono filtraba sus complementos de pago con `estatus_sat <> 'Cancelado'`.
 * El CHECK de `fiscal.cfdis.estatus_sat` sólo admite minúsculas (`vigente`, `cancelado`, `desconocido`,
 * `en_proceso_cancelacion`, `rechazado`): esa comparación **no podía excluir nada**, y nadie lo vio en una revisión. Es
 * la misma familia que el anexo NF de PGP vino a cerrar: cada camino que usaba un CFDI decidía por su cuenta si servía
 * (estatus, uso S01, régimen 612), con su propia caja de letras y sus propias excepciones. La regla ahora vive en UN
 * lugar, `normaFiscalDelCfdi` (`libs/contracts/src/finance/norma-fiscal-cfdi.contract.ts`, anexo NF §3).
 *
 * ── LO QUE MIDE ──────────────────────────────────────────────────────────────────────────
 *  1. ⛔ **Un valor imposible** (rojo siempre, no se sella): `estatus_sat` comparado contra un literal que el CHECK de la
 *     columna no admite (`'Cancelado'`, `'Vigente'`, `'cancelada'`…). Un `LIKE` cuenta si su patrón no alcanza a ningún
 *     valor admitido. En `libs`, `apps` y `database/migrations-newdb`: una vista con un filtro muerto también se caza.
 *  2. **Una regla de la norma escrita a mano** (sellada por archivo): `estatus_sat`, `receptor_uso_cfdi`,
 *     `receptor_regimen` o `emisor_regimen` comparados contra un literal (SQL o TS, incluidos `.where(…)` de knex), en
 *     `libs` y `apps/api` fuera del contrato y sus lectores. Lo que ya existe queda en
 *     `check-norma-fiscal.deuda.json`; lo NUEVO frena: usá `normaFiscalDelCfdi` / `frenoDelRegistro` / `detieneElPago`,
 *     o, si es un candidato SQL (un superconjunto que la regla termina de decidir en TS, anexo NF §3.3), re-sellá la
 *     deuda con la prueba que demuestra que el SQL no pierde nada (el re-sello queda a la vista en el diff).
 *  ⚠️ Es una heurística de TEXTO: no sabe si una comparación está bien. Sólo hace que una nueva no entre sin que alguien
 *  la mire. Las pantallas (`apps/view`) no cuentan para la regla 2: ahí comparar el estatus es pintar, no decidir.
 *
 * Uso:
 *   node scripts/check-norma-fiscal.js                 # compara contra la deuda
 *   node scripts/check-norma-fiscal.js --todo          # lista cada hallazgo
 *   node scripts/check-norma-fiscal.js --sellar-deuda  # re-sella la línea base (la regla 1 no se sella)
 *   node scripts/check-norma-fiscal.js --self-test     # prueba negativa
 */
'use strict';
const fs = require('fs');
const path = require('path');

const RAIZ_REPO = path.resolve(__dirname, '..');
const DEUDA_FILE = path.join(__dirname, 'check-norma-fiscal.deuda.json');

/** Los valores que admite el CHECK `fiscal_cfdis_estatus_check` (igual en prod, medido el 2026-11-30). */
const ESTATUS_ADMITIDOS = ['vigente', 'cancelado', 'desconocido', 'en_proceso_cancelacion', 'rechazado'];
/** Donde la norma SÍ se escribe: el contrato y sus dos lectores compartidos. */
const PERMITIDOS = new Set([
  'libs/contracts/src/finance/norma-fiscal-cfdi.contract.ts',
  'libs/finance/src/lib/shared/norma-fiscal-del-registro.sql.ts',
  'libs/finance/src/lib/shared/norma-fiscal-autorizaciones.sql.ts',
]);
/** Regla 2: dónde se decide (servidor). Regla 1: además las pantallas y las migraciones. */
const RAICES_REGLA = ['libs', 'apps/api/src'];
const RAICES_IMPOSIBLE = ['libs', 'apps', 'database/migrations-newdb'];

const CAMPOS = '(?:estatus_sat|receptor_uso_cfdi|receptor_regimen|emisor_regimen)';
// Entre el campo y el operador puede haber envoltura (`)).toLowerCase()`, `, ''))`), nunca otro literal ni un `;`.
const ENVOLTURA = "(?:[^;\\n'\"`]|'')";
const OPERADOR = '(?:===|!==|==|!=|<>|\\bIS\\s+(?:NOT\\s+)?DISTINCT\\s+FROM\\b|\\bNOT\\s+LIKE\\b|\\bNOT\\s+IN\\b|\\bLIKE\\b|\\bIN\\b|=)';
// La cola es SÓLO la secuencia de literales (`'a'` o `'a', 'b'`): si se tragara el resto del renglón, la segunda
// comparación del mismo renglón no se vería (lo destapó el --self-test).
const LIT = "['\"`][^'\"`\\n]*['\"`]";
const SECUENCIA = `(${LIT}(?:\\s*,\\s*${LIT})*)`;
// `(?!\s*:(?!:))`: `estatus_sat: x === 'all'` es la LLAVE de un objeto que compara otra cosa; `estatus_sat::text` sí cuenta.
const CMP = new RegExp(`\\b(${CAMPOS})\\b(?!\\s*:(?!:))(${ENVOLTURA}{0,40}?)${OPERADOR}\\s*(?:ANY\\s*\\()?\\(?\\s*(?:ARRAY\\[)?\\s*${SECUENCIA}`, 'gi');
// knex: `.where('estatus_sat', 'x')`, `.andWhere('c.estatus_sat', '<>', 'x')`, `.whereIn('estatus_sat', ['x', 'y'])`.
const KNEX = new RegExp(`\\.(?:where|whereNot|andWhere|orWhere|andWhereNot|whereIn|whereNotIn)\\(\\s*['"\`](?:\\w+\\.)?(${CAMPOS})['"\`]\\s*,\\s*\\[?\\s*${SECUENCIA}`, 'g');
// knex con objeto: `.where({ …, receptor_uso_cfdi: 'G01' })`.
const KNEXOBJ = new RegExp(`\\.(?:where|whereNot|andWhere|orWhere)\\(\\s*\\{[^}]*?\\b(${CAMPOS})\\s*:\\s*(${LIT})`, 'g');

/** Los literales con que se compara, sin los operadores que knex recibe como texto (`'<>'`). */
function literales(cola) {
  return [...cola.matchAll(/'([^']*)'|"([^"]*)"|`([^`$]*)`/g)].map((m) => m[1] ?? m[2] ?? m[3])
    .filter((v) => !/^(=|<>|!=|like|not like|in|not in)$/i.test(v.trim()));
}

const comoLike = (p) => new RegExp(`^${p.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/%/g, '.*').replace(/_/g, '.')}$`, 's');
/** ¿Algún valor admitido puede ser igual a este literal (o caer en este patrón LIKE)? */
function admitido(lit, esLike) {
  if (lit === '' || /^(=|<>|!=)$/.test(lit)) return true;
  return esLike ? ESTATUS_ADMITIDOS.some((v) => comoLike(lit).test(v)) : ESTATUS_ADMITIDOS.includes(lit);
}

/** Hallazgos de un texto fuente: `{ linea, regla: 'imposible' | 'a_mano', que }`. */
function revisar(src) {
  const out = [];
  const lineas = src.split('\n');
  const inicio = [];
  for (let i = 0, p = 0; i < lineas.length; i++) { inicio.push(p); p += lineas[i].length + 1; }
  const lineaDe = (idx) => { let lo = 0, hi = inicio.length - 1; while (lo < hi) { const m = (lo + hi + 1) >> 1; if (inicio[m] <= idx) lo = m; else hi = m - 1; } return lo; };
  // Un comentario (JS o SQL) que CUENTA una comparación no es una comparación.
  const esComentario = (n) => /^\s*(\*|\/\/|\/\*|--)/.test(lineas[n]);
  const vistos = new Set();
  for (const [re, tipo] of [[CMP, 'cmp'], [KNEX, 'knex'], [KNEXOBJ, 'obj']]) {
    re.lastIndex = 0;
    for (let m; (m = re.exec(src));) {
      const n = lineaDe(m.index);
      if (esComentario(n)) continue;
      const clave = `${n}:${m.index}`;
      if (vistos.has(clave)) continue;
      vistos.add(clave);
      const campo = m[1];
      const cola = tipo === 'cmp' ? m[3] : m[2];
      const lits = literales(cola);
      if (!lits.length) continue; // contra una variable: es un filtro que pide alguien, no una regla
      const esLike = tipo === 'cmp' && /\bLIKE\b/i.test(m[0].slice(0, m[0].length - cola.length));
      const texto = m[0].replace(/\s+/g, ' ').slice(0, 90);
      if (campo.toLowerCase() === 'estatus_sat') {
        const malos = lits.filter((l) => !admitido(l, esLike));
        if (malos.length) {
          out.push({ linea: n + 1, regla: 'imposible', que: `estatus_sat contra ${malos.map((l) => `'${l}'`).join(', ')}: el CHECK de la columna no lo admite, el filtro está muerto — «${texto}»` });
          continue;
        }
      }
      out.push({ linea: n + 1, regla: 'a_mano', que: `${campo} escrito a mano — «${texto}»` });
    }
  }
  return out.sort((a, b) => a.linea - b.linea);
}

function archivos(dir, acc = []) {
  if (!fs.existsSync(dir)) return acc;
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (e.name === 'node_modules' || e.name.startsWith('.')) continue;
    const p = path.join(dir, e.name);
    if (e.isDirectory()) archivos(p, acc);
    else if (/\.(ts|js)$/.test(e.name) && !/\.(spec|test)\.(ts|js)$/.test(e.name)) acc.push(p);
  }
  return acc;
}
const rel = (f) => path.relative(RAIZ_REPO, f).split(path.sep).join('/');

function medir() {
  const imposibles = [];
  const aMano = {};
  const enRegla = (r) => RAICES_REGLA.some((x) => r.startsWith(`${x}/`)) && !PERMITIDOS.has(r);
  const todos = new Set(RAICES_IMPOSIBLE.flatMap((x) => archivos(path.join(RAIZ_REPO, x)).map(rel)));
  for (const r of todos) {
    const hs = revisar(fs.readFileSync(path.join(RAIZ_REPO, r), 'utf8'));
    for (const h of hs) if (h.regla === 'imposible') imposibles.push({ f: r, ...h });
    const mano = hs.filter((h) => h.regla === 'a_mano');
    if (mano.length && enRegla(r)) aMano[r] = mano;
  }
  return { imposibles, aMano };
}

if (process.argv.includes('--self-test')) {
  const casos = [
    // [fuente, imposibles, a mano]
    ["  WHERE c.rol = 'emitidas' AND coalesce(c.estatus_sat, '') <> 'Cancelado' AND c.xml LIKE '%'", 1, 0], // el incidente
    ["  AND lower(coalesce(c.estatus_sat, '')) NOT LIKE 'cancel%' AND c.xml LIKE '%' || ? || '%'", 0, 1],
    ["  AND c.estatus_sat NOT LIKE 'Cancel%'", 1, 0],                                    // LIKE que no alcanza a nadie
    ["  if (c.estatus_sat === 'cancelado') throw new Error('x');", 0, 1],
    ["  if (c.estatus_sat === 'Vigente') return true;", 1, 0],
    ["  .whereNot('estatus_sat', 'cancelado')", 0, 1],
    ["  .andWhere('c.estatus_sat', '<>', 'Cancelado')", 1, 0],
    ["  .whereIn('estatus_sat', ['vigente', 'cancelada'])", 1, 0],
    ["  .where('estatus_sat', f.estatus_sat)", 0, 0],                                   // filtro que pide alguien
    ["  .where({ tenant_id: t, rol: 'recibidas', receptor_uso_cfdi: 'G01' })", 0, 1],
    ["  WHERE receptor_uso_cfdi = 'S01' OR receptor_regimen IS DISTINCT FROM '612'", 0, 2],
    ["  CHECK (estatus_sat IN ('vigente','cancelado','desconocido'))", 0, 1],
    ["  CHECK (estatus_sat IN ('vigente','Cancelado'))", 1, 0],
    ["  return { estatus_sat: 'vigente', total: 1 };", 0, 0],                            // un objeto no es comparación
    ["  const q = { estatus_sat: this.estatus() === 'all' ? undefined : this.estatus() };", 0, 0], // la llave de un objeto
    ["  WHERE c.estatus_sat::text = 'Cancelado'", 1, 0],                                // el ::text de SQL sí es comparación
    ["   * la comparación contra estatus_sat <> 'Cancelado' no excluía nada", 0, 0],       // un comentario
    ["  -- estatus_sat = 'Vigente' en la versión vieja", 0, 0],
  ];
  let mal = 0;
  for (const [src, imp, mano] of casos) {
    const hs = revisar(src);
    const i = hs.filter((h) => h.regla === 'imposible').length;
    const a = hs.filter((h) => h.regla === 'a_mano').length;
    if (i !== imp || a !== mano) { mal++; console.error(`✗ esperaba ${imp} imposible(s) y ${mano} a mano, dio ${i} y ${a}: ${src.trim()}`); }
  }
  // Y el archivo de antes del arreglo, tal cual: tiene que salir el incidente.
  const viejo = "    SELECT c.fecha FROM fiscal.cfdis c\n     WHERE c.rol = 'emitidas' AND c.tipo_comprobante = 'P' AND c.xml IS NOT NULL\n       AND coalesce(c.estatus_sat, '') <> 'Cancelado' AND c.xml LIKE '%' || ? || '%'\n";
  if (revisar(viejo).filter((h) => h.regla === 'imposible').length !== 1) { mal++; console.error('✗ el INSOLUTO_SAT de antes de PGP.228 no sale como imposible'); }
  if (mal) { console.error(`[norma-fiscal:self] ❌ ${mal} caso(s) mal.`); process.exit(1); }
  const rojos = casos.filter((c) => c[1] > 0).length + 1;
  console.log(`[norma-fiscal:self] ✅ ${casos.length + 1} casos (${rojos} con un valor imposible, en rojo a propósito).`);
  process.exit(0);
}

const { imposibles, aMano } = medir();
const conteo = Object.fromEntries(Object.entries(aMano).map(([f, h]) => [f, h.length]));

if (process.argv.includes('--sellar-deuda')) {
  if (imposibles.length) {
    for (const h of imposibles) console.error(`${h.f}:${h.linea}  ${h.que}`);
    console.error(`\n[norma-fiscal] ❌ No se sella con ${imposibles.length} valor(es) imposible(s): se arreglan, no se declaran.`);
    process.exit(1);
  }
  fs.writeFileSync(DEUDA_FILE, JSON.stringify(Object.fromEntries(Object.entries(conteo).sort()), null, 2) + '\n');
  const tot = Object.values(conteo).reduce((s, n) => s + n, 0);
  console.log(`[norma-fiscal] deuda sellada: ${tot} comparación(es) a mano en ${Object.keys(conteo).length} archivo(s).`);
  process.exit(0);
}

if (process.argv.includes('--todo')) {
  for (const [f, hs] of Object.entries(aMano)) for (const h of hs) console.log(`${f}:${h.linea}  ${h.que}`);
}

const deuda = fs.existsSync(DEUDA_FILE) ? JSON.parse(fs.readFileSync(DEUDA_FILE, 'utf8')) : {};
const nuevos = Object.entries(aMano).filter(([f, hs]) => hs.length > (deuda[f] || 0));
if (imposibles.length || nuevos.length) {
  for (const h of imposibles) console.error(`${h.f}:${h.linea}  ⛔ ${h.que}`);
  for (const [f, hs] of nuevos) {
    console.error(`${f}  ${hs.length} comparación(es) a mano contra ${deuda[f] || 0} en deuda:`);
    for (const h of hs) console.error(`  ${f}:${h.linea}  ${h.que}`);
  }
  if (imposibles.length) {
    console.error(`\n[norma-fiscal] ❌ ${imposibles.length} comparación(es) de estatus_sat contra un valor que la base no admite`
      + ` (${ESTATUS_ADMITIDOS.join(' · ')}): el filtro no hace nada.`);
  }
  if (nuevos.length) {
    console.error('\n[norma-fiscal] ❌ Hay una regla NUEVA de la norma fiscal escrita a mano (estatus, uso o régimen del CFDI).');
    console.error('Si el CFDI sirve lo decide normaFiscalDelCfdi / frenoDelRegistro / detieneElPago (libs/contracts, anexo NF §3).');
    console.error('Si es un candidato SQL que la regla termina de decidir (§3.3), re-sellá con --sellar-deuda junto con la prueba.');
  }
  process.exit(1);
}
const tot = Object.values(conteo).reduce((s, n) => s + n, 0);
console.log(`[norma-fiscal] ✅ ningún valor imposible y ninguna regla nueva a mano (${tot} en deuda declarada).`);
