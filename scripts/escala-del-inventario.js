#!/usr/bin/env node
/**
 * `[ICR.R6b]` (D47, Edgar 2026-12-16) **¿Este commit toca el inventario desde el último sello?**
 *
 * La escala del inventario (los casos reales de Yurécuaro y la escala de La Piedad) tarda demasiado para correr en
 * cada commit, así que el job `escala-inventario` la corre sólo cuando hace falta, y FRENA el sello. Esto decide.
 *
 * ⛔ Se compara contra `ci-green` (el último sello), NO contra el push anterior. Si se comparara contra el push, un
 * commit del inventario en rojo entraría a prod con el siguiente commit que no lo toca: ése sellaría verde y su sello
 * cubre a su ancestro. Contra el sello, mientras haya algo del inventario sin sellar, cada commit lo vuelve a medir.
 *
 * Ante la duda, SE MIDE: la API no contestó, la comparación se topó (GitHub lista 300 archivos como máximo), la
 * historia no es lineal, o una migración ya no está en el árbol para leerla.
 *
 *   gh api repos/<repo>/compare/<sello>...<sha> > cmp.json
 *   node scripts/escala-del-inventario.js --compare cmp.json   # imprime el porqué; con GITHUB_OUTPUT escribe toca=
 *   node scripts/escala-del-inventario.js --self               # prueba negativa
 *
 * `[ICR.R6a]` (D44) `--pantallas`: la misma pregunta para las e2e de las PANTALLAS del inventario (job `e2e-inventario`),
 * que arman el bundle del commit y corren playwright contra él con la API simulada en el navegador. Ahí no cuenta una
 * migración (la base no existe en esas pruebas): cuenta el código de la pantalla, lo que ella importa y las pruebas.
 */
const fs = require('fs');
const path = require('path');

const RAIZ = path.join(__dirname, '..');
/** Lo que, si cambia, puede cambiar el resultado de la escala. */
const DEL_INVENTARIO = [
  /^libs\/commercial\/src\/lib\/commercial-inventory\//,
  /^libs\/contracts\/src\/testing\/suite-contra-base-real/,
  /^database\/scripts\/dev-bootstrap-empty-db\.js$/,
  /^scripts\/escala-del-inventario\.js$/,
];
/** `[ICR.R6a]` Lo que, si cambia, puede cambiar lo que pintan las pantallas del inventario. */
const DE_LAS_PANTALLAS = [
  /^apps\/view\/src\/app\/modules\/comercial\//,
  /^apps\/view\/src\/app\/(core|shared)\//,
  /^apps\/view\/src\/app\/app\.[a-z.]+\.ts$/,
  /^apps\/view\/src\/[^/]+\.(ts|html|css|json)$/,
  /^apps\/view\/[^/]+\.json$/,
  /^libs\/(design-tokens|ui-web)\//,
  /^libs\/contracts\/src\/[^/]+\/[^/]*invent/i,
  /^e2e\/inventario-fisico\//,
  /^package(-lock)?\.json$/,
  /^scripts\/escala-del-inventario\.js$/,
  /^scripts\/check-pruebas-del-inventario\.js$/,
  /^scripts\/check-e2e-del-inventario\.deuda\.json$/,
];
const MIGRACION = /^database\/migrations-newdb\/[^/]+\.js$/;
const TOCA_LA_BASE_DEL_INVENTARIO = /inventory_count|inventory_rack|inventory_level|inventario/i;
/** GitHub corta la lista de archivos de una comparación en 300. */
const TOPE_DE_LA_API = 300;

/**
 * @param {unknown} cmp  la respuesta de `compare` (o null si la API no contestó)
 * @param {(ruta: string) => string | null} leer  el contenido de un archivo del árbol (null si no está)
 * @returns {{ toca: boolean, por: string }}
 */
function decidir(cmp, leer, { pantallas = false } = {}) {
  if (!cmp || typeof cmp !== 'object' || typeof cmp.status !== 'string') return { toca: true, por: 'la comparación contra el sello no contestó: se mide por si acaso' };
  if (cmp.status === 'identical') return { toca: false, por: 'este commit ES el último sello: no hay nada nuevo que medir' };
  if (cmp.status === 'behind') return { toca: false, por: 'el sello ya va adelante de este commit: lo cubre un commit más nuevo' };
  if (cmp.status !== 'ahead') return { toca: true, por: `la historia contra el sello es «${cmp.status}»: se mide por si acaso` };
  const archivos = Array.isArray(cmp.files) ? cmp.files : [];
  if (archivos.length >= TOPE_DE_LA_API) return { toca: true, por: `la comparación se topó en ${archivos.length} archivos (GitHub no lista más): se mide por si acaso` };
  const rutas = archivos.map((f) => String(f.filename || ''));
  const delInventario = rutas.filter((r) => (pantallas ? DE_LAS_PANTALLAS : DEL_INVENTARIO).some((x) => x.test(r)));
  if (delInventario.length) return { toca: true, por: `toca ${pantallas ? 'las pantallas del inventario' : 'el inventario'} desde el último sello: ${delInventario.slice(0, 5).join(', ')}${delInventario.length > 5 ? ` y ${delInventario.length - 5} más` : ''}` };
  if (pantallas) return { toca: false, por: `${rutas.length} archivo(s) desde el último sello, ninguno de las pantallas del inventario` };
  for (const r of rutas.filter((x) => MIGRACION.test(x))) {
    const t = leer(r);
    if (t === null) return { toca: true, por: `la migración ${r} ya no está en el árbol para leerla: se mide por si acaso` };
    if (TOCA_LA_BASE_DEL_INVENTARIO.test(t)) return { toca: true, por: `la migración ${r} toca tablas del inventario` };
  }
  return { toca: false, por: `${rutas.length} archivo(s) desde el último sello, ninguno del inventario` };
}

function leerDelArbol(ruta) {
  try {
    return fs.readFileSync(path.join(RAIZ, ruta), 'utf8');
  } catch {
    return null;
  }
}

function autoprueba() {
  const f = (...rutas) => rutas.map((filename) => ({ filename }));
  const leer = (mapa) => (r) => (r in mapa ? mapa[r] : null);
  const mig = 'database/migrations-newdb/20261216000000_x.js';
  const casos = [
    ['la API no contestó', null, {}, true],
    ['respuesta sin estado', { files: [] }, {}, true],
    ['este commit es el sello', { status: 'identical', files: [] }, {}, false],
    ['el sello va adelante', { status: 'behind', files: f('libs/commercial/src/lib/commercial-inventory/a.ts') }, {}, false],
    ['historia no lineal', { status: 'diverged', files: [] }, {}, true],
    ['toca un archivo del inventario', { status: 'ahead', files: f('docs/x.md', 'libs/commercial/src/lib/commercial-inventory/trece-mas-trece/piso.ts') }, {}, true],
    ['toca el arnés de la base real', { status: 'ahead', files: f('libs/contracts/src/testing/suite-contra-base-real.ts') }, {}, true],
    ['nada del inventario', { status: 'ahead', files: f('docs/x.md', 'apps/view/src/app/a.ts', 'libs/finance/src/b.ts') }, {}, false],
    ['una migración del inventario', { status: 'ahead', files: f(mig) }, { [mig]: "await knex.raw('ALTER TABLE commercial.inventory_count_lines …')" }, true],
    ['una migración ajena', { status: 'ahead', files: f(mig) }, { [mig]: "await knex.raw('ALTER TABLE finance.pagos …')" }, false],
    ['una migración que ya no está', { status: 'ahead', files: f(mig) }, {}, true],
    ['la comparación se topó', { status: 'ahead', files: f(...Array.from({ length: 300 }, (_, i) => `docs/${i}.md`)) }, {}, true],
  ];
  // `[ICR.R6a]` Las pantallas.
  const P = { pantallas: true };
  casos.push(
    ['pantallas · la API no contestó', null, {}, true, P],
    ['pantallas · este commit es el sello', { status: 'identical', files: [] }, {}, false, P],
    ['pantallas · toca la pantalla del contador', { status: 'ahead', files: f('apps/view/src/app/modules/comercial/pages/comercial-inventory-count.component.ts') }, {}, true, P],
    ['pantallas · toca un componente compartido', { status: 'ahead', files: f('apps/view/src/app/shared/components/metric-strip/metric-strip.component.ts') }, {}, true, P],
    ['pantallas · toca los estilos globales', { status: 'ahead', files: f('apps/view/src/styles.css') }, {}, true, P],
    ['pantallas · toca una e2e del inventario', { status: 'ahead', files: f('e2e/inventario-fisico/movil-contador.e2e.ts') }, {}, true, P],
    ['pantallas · toca el contrato del inventario', { status: 'ahead', files: f('libs/contracts/src/http/inventory-informe.contract.ts') }, {}, true, P],
    ['pantallas · sólo el servidor del inventario', { status: 'ahead', files: f('libs/commercial/src/lib/commercial-inventory/trece-mas-trece/piso.ts') }, {}, false, P],
    ['pantallas · una migración del inventario no cuenta', { status: 'ahead', files: f(mig) }, { [mig]: 'inventory_count_lines' }, false, P],
    ['pantallas · otra pantalla de otro módulo', { status: 'ahead', files: f('apps/view/src/app/modules/finanzas/a.component.ts') }, {}, false, P],
    ['pantallas · la comparación se topó', { status: 'ahead', files: f(...Array.from({ length: 300 }, (_, i) => `docs/${i}.md`)) }, {}, true, P],
    ['escala · una pantalla no la despierta', { status: 'ahead', files: f('apps/view/src/app/modules/comercial/pages/comercial-inventory-count.component.ts') }, {}, false],
  );
  let mal = 0;
  for (const [nombre, cmp, mapa, esperado, opciones] of casos) {
    const d = decidir(cmp, leer(mapa), opciones);
    const ok = d.toca === esperado;
    if (!ok) mal++;
    console.log(`${ok ? '✓' : '✗'} ${nombre}: toca=${d.toca} (se esperaba ${esperado}) · ${d.por}`);
  }
  console.log(mal ? `⛔ ${mal} caso(s) no dieron lo esperado` : '✓ la decisión de la escala mide cuando debe, y ante la duda mide');
  return mal === 0;
}

if (require.main === module) {
  if (process.argv.includes('--self')) process.exit(autoprueba() ? 0 : 1);
  const i = process.argv.indexOf('--compare');
  let cmp = null;
  if (i > 0 && process.argv[i + 1]) {
    try {
      cmp = JSON.parse(fs.readFileSync(process.argv[i + 1], 'utf8'));
    } catch {
      cmp = null;
    }
  }
  const d = decidir(cmp, leerDelArbol, { pantallas: process.argv.includes('--pantallas') });
  console.log(`${d.toca ? 'SE MIDE' : 'NO SE MIDE'}: ${d.por}`);
  if (process.env.GITHUB_OUTPUT) fs.appendFileSync(process.env.GITHUB_OUTPUT, `toca=${d.toca}\n`);
}

module.exports = { decidir };
