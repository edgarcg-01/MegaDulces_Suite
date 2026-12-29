#!/usr/bin/env node
/**
 * `[EA.2.7]` — **Cada pantalla de operación declara su tipo** (B1 del anexo de EA).
 *
 * ── Por qué existe ────────────────────────────────────────────────────────────────────────
 * La investigación del 2026-12-07 («qué nos falta para generar buenas interfaces») encontró que
 * cada pantalla se escribe desde cero y que la compuerta de pantallas pide a TODAS la misma receta
 * (tira de cifras y píldora de frescura), sea un tablero o un formulario. Las dos cosas empujan a
 * que todas se vean iguales y carguen lo que nadie pidió. La práctica externa (SAP Fiori,
 * Cloudscape) resuelve eso con pocos tipos fijos: cada pantalla declara el suyo antes de nacer, y
 * de ese tipo salen su anatomía y lo que se le exige.
 *
 * Los tipos y su anatomía viven en `docs/TIPOS_DE_PANTALLA.md`. Esta compuerta sólo verifica
 * la DECLARACIÓN —que exista y que sea uno de los de esa lista—, no que la pantalla cumpla su tipo. Eso lo
 * hará `check:pantalla` cuando lea el tipo (A5, `[EA.2.5]`).
 *
 * ── Qué es una pantalla ──────────────────────────────────────────────────────────────────
 * Un componente RUTEADO (`loadComponent: () => import('…')`) de `apps/view` o `apps/vendor`. No
 * cuenta un contenedor que pinta otras pantallas (su plantilla trae `<router-outlet>`). El portal
 * queda fuera: es la superficie Storefront y tiene otra gramática.
 *
 * Una ruta cuyo componente no se puede resolver leyendo el archivo (`loadComponent: cargar`) se
 * DECLARA como no medida, con su archivo; nunca se cuenta como declarada ni como en regla.
 *
 * ── Deuda ─────────────────────────────────────────────────────────────────────────────────
 * Las pantallas que ya existían al nacer la compuerta y nadie ha declarado viven en
 * `check-tipo-pantalla.deuda.json`. No frenan. Frena una pantalla NUEVA sin tipo. La lista sólo
 * debe bajar: se declara una pantalla y su renglón de deuda se borra.
 *
 * Uso:
 *   node scripts/check-tipo-pantalla.js                 # revisa
 *   node scripts/check-tipo-pantalla.js --resumen       # cuántas de cada tipo, y la deuda
 *   node scripts/check-tipo-pantalla.js --self-test     # prueba negativa
 *   node scripts/check-tipo-pantalla.js --sellar-deuda  # ⛔ sólo al nacer: sube el piso
 *
 * Salida: 0 en regla · 1 hay algo que corregir · 2 NO MEDIDO (no se pudo leer lo que se revisa).
 */
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawnSync } = require('child_process');

const TIPOS = ['bandeja', 'lista', 'detalle', 'captura', 'catalogo', 'tablero', 'piso'];
const APPS = ['view', 'vendor', 'ruta'];
const DECLARADAS = 'scripts/tipos-de-pantalla.json';
const DEUDA = 'scripts/check-tipo-pantalla.deuda.json';
const DOC = 'docs/TIPOS_DE_PANTALLA.md';

const norm = (p) => p.split(path.sep).join('/');
const IMPORTA = /loadComponent\s*:\s*(?:async\s*)?\(\)\s*=>\s*import\(\s*['"]([^'"]+)['"]\s*\)/g;
const CARGA = /loadComponent\s*:/g;

function archivosTs(dir, acc = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) { if (e.name !== 'node_modules') archivosTs(p, acc); }
    else if (/\.ts$/.test(e.name) && !/\.spec\.ts$/.test(e.name)) acc.push(p);
  }
  return acc;
}

/** La plantilla de un componente: la inline y, si la hay, la de `templateUrl`. */
function plantillaDe(archivo) {
  const s = fs.readFileSync(archivo, 'utf8');
  const tu = s.match(/templateUrl\s*:\s*['"]([^'"]+)['"]/);
  if (!tu) return s;
  const h = path.resolve(path.dirname(archivo), tu[1]);
  return fs.existsSync(h) ? s + '\n' + fs.readFileSync(h, 'utf8') : s;
}

/**
 * Las pantallas ruteadas de las apps de operación.
 * @returns {{ pantallas: string[], marcos: string[], sinResolver: string[] }}
 */
function pantallasDe(raiz) {
  const encontradas = new Set();
  const sinResolver = [];
  for (const app of APPS) {
    const dir = path.join(raiz, 'apps', app, 'src', 'app');
    if (!fs.existsSync(dir)) continue;
    for (const f of archivosTs(dir)) {
      const s = fs.readFileSync(f, 'utf8');
      const cargas = (s.match(CARGA) || []).length;
      if (!cargas) continue;
      const imports = [...s.matchAll(IMPORTA)];
      for (const m of imports) {
        let destino = path.resolve(path.dirname(f), m[1]);
        if (!/\.ts$/.test(destino)) destino += '.ts';
        if (!fs.existsSync(destino)) { sinResolver.push(`${norm(path.relative(raiz, f))} → ${m[1]} (no existe)`); continue; }
        encontradas.add(norm(path.relative(raiz, destino)));
      }
      // Un `loadComponent` que no es un import literal (`loadComponent: cargar`) no se puede leer.
      for (let i = imports.length; i < cargas; i++) sinResolver.push(`${norm(path.relative(raiz, f))} → (no es un import que se pueda leer)`);
    }
  }
  const pantallas = [];
  const marcos = [];
  for (const k of [...encontradas].sort()) {
    (/<router-outlet/.test(plantillaDe(path.join(raiz, k))) ? marcos : pantallas).push(k);
  }
  return { pantallas, marcos, sinResolver };
}

/** Los tipos que el doc enumera en su tabla (`| \`tipo\` |`). */
function tiposDelDoc(raiz) {
  const f = path.join(raiz, DOC);
  if (!fs.existsSync(f)) return null;
  return [...fs.readFileSync(f, 'utf8').matchAll(/^\|\s*`([a-z]+)`\s*\|/gm)].map((m) => m[1]);
}

function leerJson(raiz, rel, defecto) {
  const f = path.join(raiz, rel);
  if (!fs.existsSync(f)) return defecto;
  return JSON.parse(fs.readFileSync(f, 'utf8'));
}

/**
 * La revisión completa, en UN lugar, para que la prueba negativa ejerza la misma decisión que ve
 * quien empuja.
 */
function revisar(raiz) {
  const { pantallas, marcos, sinResolver } = pantallasDe(raiz);
  if (!pantallas.length) throw new Error('no encontré ninguna pantalla ruteada en apps/view ni apps/vendor');
  let decl;
  let deuda;
  try { decl = leerJson(raiz, DECLARADAS, { pantallas: {} }).pantallas || {}; }
  catch (e) { throw new Error(`${DECLARADAS} no es JSON válido: ${e.message}`); }
  try { deuda = new Set(leerJson(raiz, DEUDA, [])); }
  catch (e) { throw new Error(`${DEUDA} no es JSON válido: ${e.message}`); }

  const esPantalla = new Set(pantallas);
  const nuevas = pantallas.filter((k) => !(k in decl) && !deuda.has(k));
  const enDeuda = pantallas.filter((k) => !(k in decl) && deuda.has(k));
  const tipoMalo = Object.entries(decl).filter(([, t]) => !TIPOS.includes(t)).map(([k, t]) => ({ k, t }));
  const declaradasDeMas = Object.keys(decl).filter((k) => !esPantalla.has(k));
  const deudaDeMas = [...deuda].filter((k) => !esPantalla.has(k) || k in decl);
  const resumen = Object.fromEntries(TIPOS.map((t) => [t, 0]));
  for (const k of pantallas) if (TIPOS.includes(decl[k])) resumen[decl[k]]++;

  const delDoc = tiposDelDoc(raiz);
  const docDistinto = delDoc !== null
    && (delDoc.length !== TIPOS.length || TIPOS.some((t) => !delDoc.includes(t)));

  return { pantallas, marcos, sinResolver, nuevas, enDeuda, tipoMalo, declaradasDeMas, deudaDeMas, resumen, delDoc, docDistinto };
}

const COMO = [
  `   Escoge su tipo en ${DOC} y agrégala a ${DECLARADAS}:`,
  '     "apps/view/src/app/modules/<modulo>/pages/<pantalla>.component.ts": "<tipo>"',
  `   Tipos: ${TIPOS.join(' · ')}. Si necesita dos, son dos pantallas.`,
];

function informe(r) {
  const rojo = r.nuevas.length > 0 || r.tipoMalo.length > 0 || r.docDistinto;
  const lineas = [];
  if (r.nuevas.length) {
    lineas.push(`❌ ${r.nuevas.length} pantalla(s) sin tipo declarado:`);
    for (const k of r.nuevas) lineas.push(`   ${k}`);
    lineas.push(...COMO);
  }
  if (r.tipoMalo.length) {
    lineas.push(`❌ ${r.tipoMalo.length} declaración(es) con un tipo que no existe:`);
    for (const { k, t } of r.tipoMalo) lineas.push(`   ${k}: "${t}"`);
    lineas.push(`   Tipos: ${TIPOS.join(' · ')}.`);
  }
  if (r.docDistinto) {
    lineas.push(`❌ ${DOC} y esta compuerta no dicen los mismos tipos: el doc trae [${r.delDoc.join(', ')}], la compuerta [${TIPOS.join(', ')}].`);
  }
  const declaradas = Object.values(r.resumen).reduce((a, b) => a + b, 0);
  if (!rojo) {
    lineas.push(`✅ ${r.pantallas.length} pantalla(s) de operación: ${declaradas} con su tipo, ${r.enDeuda.length} de antes de la regla sin declarar todavía.`);
  }
  if (r.sinResolver.length) {
    lineas.push(`ℹ️  ${r.sinResolver.length} ruta(s) NO MEDIDAS: su componente no se puede leer del archivo de rutas.`);
    for (const k of r.sinResolver.slice(0, 5)) lineas.push(`   ${k}`);
  }
  if (r.declaradasDeMas.length) {
    lineas.push(`ℹ️  ${r.declaradasDeMas.length} declaración(es) de algo que ya no es una pantalla ruteada (¿la renombraste? mueve su renglón):`);
    for (const k of r.declaradasDeMas.slice(0, 5)) lineas.push(`   ${k}`);
  }
  if (r.deudaDeMas.length) lineas.push(`ℹ️  ${r.deudaDeMas.length} renglón(es) de ${DEUDA} sobran (ya declaradas o ya no existen): bórralos, la deuda sólo baja.`);
  return { rojo, texto: lineas.join('\n') };
}

// ── Prueba negativa ─────────────────────────────────────────────────────────────────────
function selfTest() {
  const casos = [];
  const caso = (nombre, ok) => casos.push({ nombre, ok: !!ok });
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'tipo-pantalla-'));
  const escribe = (rel, s) => { const f = path.join(tmp, rel); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, s); };
  const comp = (nombre, tpl) => `@Component({ selector: 'x-${nombre}', template: \`${tpl}\` }) export class X {}`;
  {
    escribe('apps/view/src/app/app.routes.ts', [
      "export const routes = [",
      "  { path: 'a', loadComponent: () => import('./pages/a.component').then((m) => m.A) },",
      "  { path: 'b', loadComponent: () => import('./pages/b.component').then((m) => m.B) },",
      "  { path: 'c', loadComponent: () => import('./pages/c.component').then((m) => m.C) },",
      "  { path: 'd', loadComponent: () =>",
      "      import('./pages/d.component').then((m) => m.D) },",
      "  { path: 'e', loadComponent: () => import('./pages/e.component').then((m) => m.E) },",
      "  { path: 'marco', loadComponent: () => import('./marco/marco.component').then((m) => m.M), children: [] },",
      "  { path: 'z', loadComponent: cargar },",
      "];",
    ].join('\n'));
    escribe('apps/view/src/app/pages/a.component.ts', comp('a', '<p-table></p-table>'));
    escribe('apps/view/src/app/pages/b.component.ts', comp('b', '<h1>B</h1>'));
    escribe('apps/view/src/app/pages/c.component.ts', comp('c', '<h1>C</h1>'));
    escribe('apps/view/src/app/pages/d.component.ts', comp('d', '<h1>D</h1>'));
    escribe('apps/view/src/app/pages/e.component.ts', comp('e', '<h1>E</h1>'));
    escribe('apps/view/src/app/marco/marco.component.ts', "@Component({ selector: 'x-m', templateUrl: './marco.component.html' }) export class M {}");
    escribe('apps/view/src/app/marco/marco.component.html', '<nav></nav><router-outlet></router-outlet>');
    // Un spec que importa algo que no existe: no es una ruta.
    escribe('apps/view/src/app/rutas.spec.ts', "const r = [{ path: 'q', loadComponent: () => import('./no-existe.component') }];");
    escribe('apps/vendor/src/app/app.routes.ts', "export const routes = [{ path: 'v', loadComponent: () => import('./pages/v.component').then((m) => m.V) }];");
    escribe('apps/vendor/src/app/pages/v.component.ts', comp('v', '<h1>V</h1>'));
    escribe('apps/portal/src/app/app.routes.ts', "export const routes = [{ path: 'p', loadComponent: () => import('./pages/p.component').then((m) => m.P) }];");
    escribe('apps/portal/src/app/pages/p.component.ts', comp('p', '<h1>P</h1>'));
    // El doc REAL: así la prueba también verifica que el doc vigente trae los mismos tipos.
    escribe(DOC, fs.readFileSync(path.join(__dirname, '..', DOC), 'utf8'));
  }
  const V = 'apps/view/src/app/pages/';
  const decl = (o) => escribe(DECLARADAS, JSON.stringify({ pantallas: o }, null, 2));
  const deuda = (xs) => escribe(DEUDA, JSON.stringify(xs, null, 2));

  // 1. La población: view y vendor sí, portal no, el marco no, el spec no, la ruta sin import se declara.
  decl({ [V + 'a.component.ts']: 'bandeja' });
  deuda([V + 'b.component.ts']);
  let r = revisar(tmp);
  caso('cuenta las pantallas de view y vendor (6), no las del portal', r.pantallas.length === 6 && !r.pantallas.some((k) => k.includes('/portal/')));
  caso('un contenedor con <router-outlet> en su templateUrl no es pantalla', r.marcos.length === 1 && !r.pantallas.some((k) => k.includes('marco')));
  caso('un import partido en dos líneas se resuelve', r.pantallas.includes(V + 'd.component.ts'));
  caso('un spec no aporta rutas', !r.sinResolver.some((k) => k.includes('spec')));
  caso('una ruta que no se puede leer se declara NO MEDIDA, no se cuenta', r.sinResolver.length === 1 && /app\.routes\.ts/.test(r.sinResolver[0]));
  // 2. Lo que frena.
  caso('una pantalla nueva sin tipo frena (c, d, e y la de vendor)', informe(r).rojo && r.nuevas.length === 4 && r.nuevas.includes('apps/vendor/src/app/pages/v.component.ts'));
  caso('la que está en deuda no frena', !r.nuevas.includes(V + 'b.component.ts') && r.enDeuda.includes(V + 'b.component.ts'));
  caso('el aviso dice dónde declararla', /tipos-de-pantalla\.json/.test(informe(r).texto) && informe(r).texto.includes(V + 'c.component.ts'));
  // 3. En regla.
  decl({ [V + 'a.component.ts']: 'bandeja', [V + 'c.component.ts']: 'captura', [V + 'd.component.ts']: 'tablero', [V + 'e.component.ts']: 'detalle', 'apps/vendor/src/app/pages/v.component.ts': 'piso' });
  r = revisar(tmp);
  caso('todas declaradas o en deuda: verde', !informe(r).rojo && /✅ 6 pantalla/.test(informe(r).texto));
  caso('el resumen cuenta por tipo', r.resumen.bandeja === 1 && r.resumen.piso === 1 && r.resumen.lista === 0);
  // 4. Un tipo que no existe.
  decl({ [V + 'a.component.ts']: 'pantallita', [V + 'c.component.ts']: 'captura', [V + 'd.component.ts']: 'tablero', [V + 'e.component.ts']: 'detalle', 'apps/vendor/src/app/pages/v.component.ts': 'piso' });
  r = revisar(tmp);
  caso('un tipo inventado frena', informe(r).rojo && r.tipoMalo.length === 1 && /pantallita/.test(informe(r).texto));
  // 5. Lo que sobra avisa, no frena.
  decl({ [V + 'a.component.ts']: 'bandeja', [V + 'b.component.ts']: 'lista', [V + 'c.component.ts']: 'captura', [V + 'd.component.ts']: 'tablero', [V + 'e.component.ts']: 'detalle', 'apps/vendor/src/app/pages/v.component.ts': 'piso', [V + 'vieja.component.ts']: 'lista' });
  r = revisar(tmp);
  caso('declarada y todavía en deuda: avisa que el renglón sobra, no frena', !informe(r).rojo && r.deudaDeMas.length === 1);
  caso('declarada pero ya no ruteada: avisa, no frena', !informe(r).rojo && r.declaradasDeMas.includes(V + 'vieja.component.ts'));
  // 6. El doc y la compuerta dicen los mismos tipos.
  const docOk = fs.readFileSync(path.join(tmp, DOC), 'utf8');
  caso('el doc real trae los mismos tipos que la compuerta', revisar(tmp).delDoc.length === TIPOS.length && !revisar(tmp).docDistinto);
  escribe(DOC, docOk.replace('| `piso` |', '| `escaneo` |'));
  r = revisar(tmp);
  caso('si el doc cambia un tipo y la compuerta no, frena', informe(r).rojo && r.docDistinto);
  escribe(DOC, docOk);
  // 7. La línea de comandos: los códigos de salida.
  const cli = () => spawnSync(process.execPath, [__filename, '--raiz', tmp], { encoding: 'utf8' });
  let x = cli();
  caso('CLI: en regla sale 0', x.status === 0);
  decl({ [V + 'a.component.ts']: 'bandeja' });
  x = cli();
  caso('CLI: una pantalla nueva sin tipo sale 1', x.status === 1 && /sin tipo declarado/.test(x.stdout));
  escribe(DECLARADAS, '{ "pantallas": { ');
  x = cli();
  caso('CLI: la declaración rota es NO MEDIDO (sale 2), nunca verde', x.status === 2 && /NO MEDID/.test(x.stdout + x.stderr));
  // Con la declaración sana otra vez: si no, el 2 de abajo lo daría el JSON roto y no la falta de pantallas.
  decl({});
  fs.rmSync(path.join(tmp, 'apps'), { recursive: true, force: true });
  x = cli();
  caso('CLI: sin ninguna pantalla que leer es NO MEDIDO (sale 2)', x.status === 2 && /ninguna pantalla/.test(x.stdout));

  fs.rmSync(tmp, { recursive: true, force: true });
  const malos = casos.filter((c) => !c.ok);
  for (const c of casos) if (!c.ok) console.log(`  ✗ ${c.nombre}`);
  if (malos.length) { console.log(`[tipo-pantalla:self] ❌ ${malos.length} de ${casos.length} casos fallan.`); process.exit(1); }
  console.log(`[tipo-pantalla:self] ✅ ${casos.length} casos (contra un repo de prueba: view, vendor y portal, marco, spec y ruta sin import).`);
}

// ── Principal ───────────────────────────────────────────────────────────────────────────
if (require.main === module) {
  const args = process.argv.slice(2);
  if (args.includes('--self-test') || args.includes('--self')) { selfTest(); process.exit(0); }
  const iRaiz = args.indexOf('--raiz');
  const raiz = iRaiz >= 0 ? path.resolve(args[iRaiz + 1]) : path.resolve(__dirname, '..');
  let r;
  try { r = revisar(raiz); }
  catch (e) { console.log(`[tipo-pantalla] ⚠️ NO MEDIDO: ${e.message}`); process.exit(2); }

  if (args.includes('--sellar-deuda')) {
    const lista = [...r.nuevas, ...r.enDeuda].sort();
    fs.writeFileSync(path.join(raiz, DEUDA), JSON.stringify(lista, null, 2) + '\n', 'utf8');
    console.log(`[tipo-pantalla] Sellado: ${lista.length} pantalla(s) sin tipo → ${DEUDA}`);
    console.log('  ⛔ Sellar NO es declarar: sube el piso. Di en el commit por qué.');
    process.exit(0);
  }
  if (args.includes('--resumen')) {
    for (const t of TIPOS) console.log(`  ${t.padEnd(8)} ${r.resumen[t]}`);
    console.log(`  sin tipo  ${r.enDeuda.length} (deuda) + ${r.nuevas.length} (nuevas)`);
    console.log(`  marcos    ${r.marcos.length} · rutas no medidas ${r.sinResolver.length}`);
  }
  const { rojo, texto } = informe(r);
  console.log(texto.split('\n').map((l, i) => (i === 0 ? `[tipo-pantalla] ${l}` : l)).join('\n'));
  process.exit(rojo ? 1 : 0);
}

module.exports = { TIPOS, APPS, revisar, pantallasDe, informe, tiposDelDoc };
