#!/usr/bin/env node
/* eslint-disable no-console */
/**
 * `[EA.2.3]` COMPUERTA — **el texto de pantalla no habla en jerga interna ni pinta el error crudo.**
 *
 * ── POR QUÉ ──────────────────────────────────────────────────────────────────────────────
 * La hoja corta (`docs/REGLAS_DE_INTERFAZ.md`, reglas 14, 18 y 20, firmada por Edgar el 2026-12-07)
 * prohíbe en pantalla los códigos internos, los nombres de tablas y la jerga de ingeniería, y pide
 * que el error del servidor pase SIEMPRE por `motivoHttp`. Medido el 2026-12-07 sobre `origin/main`
 * (investigación EA, `FASE_EA_INVESTIGACION_INTERFACES/02_TEXTOS.md`): **659 lugares** pintan el
 * mensaje del servidor tal cual (83 caen al inglés del navegador, «Http failure response…», que es
 * lo que ve un teléfono sin red), **312 avisos** se titulan sólo «Error», y hay códigos de decisión
 * (`ADR-051`) y nombres de tablas (`analytics.erp_purchase_orders`) en texto que lee un comprador.
 * Las reglas existían por escrito y ninguna se ejecutaba.
 *
 * ── LO QUE MIDE (sólo reglas que, revisadas a mano sobre todos sus hallazgos, no dan falsos
 *    positivos; una regla con dudas se queda fuera: un rojo falso enseña a saltarse la compuerta)
 *  · `codigo-interno`  ADR-NNN, y códigos del tracker entre corchetes o paréntesis ([PQ.165], (PGP.1)).
 *  · `tabla`           esquema.tabla (analytics.erp_x, kepler_ods.x, cashbook.x…) y tablas de Kepler
 *                      (kdm1, kdii, kdud…) escritas como texto, no como acceso a una propiedad.
 *  · `jerga`           «ODS», palabra de ingeniería que nadie fuera de Sistemas usa.
 *  · `titulo-error`    un aviso titulado sólo «Error» (`summary: 'Error'`): no dice qué falló.
 *  · `error-crudo`     `x.error.message` / `err.message` que llega a pantalla (propiedad de un aviso,
 *                      `.set(`, `.next(`, `.add(`, un `return`…). Lo correcto: `motivoHttp(e, 'acción')`
 *                      (`apps/view/src/app/modules/almacen/shared/http-motivo.ts`).
 *  Las dos últimas, sólo en `apps/view` (ahí vive `motivoHttp`).
 *
 * ── CÓMO LEE (y por qué no es un grep) ─────────────────────────────────────────────────────
 *  El `.ts` se lee con el árbol sintáctico de TypeScript: cuenta sólo cadenas y plantillas, y deja
 *  fuera comentarios, `console.*`, `Logger`, `throw`, comparaciones (`=== 'ODS'`), `case`, tipos,
 *  imports y nombres de propiedad. De una plantilla quita los comentarios HTML y CSS, las
 *  interpolaciones `{{ }}`, los valores de atributos enlazados (`[x]="…"`, `(x)="…"`) y las cabeceras
 *  de `@if/@for`. Medido al nacer: el tokenizador de `check-voseo.js` confundía un comentario con
 *  texto en `compras-captura-lote.component.ts` y un `console.warn('[SEG.3] …')` contaba como pantalla.
 *
 * ── LO QUE NO MIDE ─────────────────────────────────────────────────────────────────────────
 *  Si el texto se ve de verdad (una rama de `@if` puede no pintarse nunca), el texto armado en
 *  `computed()` con otras claves, y el resto de la jerga (motor, testigo, derivado, carril…): dan
 *  falsos positivos (un «testigo» de un acta es una persona) y se juzgan viendo la pantalla.
 *
 * ── DEUDA ──────────────────────────────────────────────────────────────────────────────────
 *  Nace sellada (`check-texto-pantalla.deuda.json`, conteo por archivo y por regla, sobre
 *  `origin/main`): frena lo NUEVO. Lo de hoy queda declarado como deuda y baja cuando alguien
 *  arregla el archivo (el conteo nunca obliga a subir).
 *
 * Uso:
 *   node scripts/check-texto-pantalla.js                 # compara contra la deuda
 *   node scripts/check-texto-pantalla.js --todo          # lista cada hallazgo
 *   node scripts/check-texto-pantalla.js --sellar-deuda  # re-sella la línea base
 *   node scripts/check-texto-pantalla.js --self-test     # prueba negativa
 */
'use strict';
const fs = require('fs');
const path = require('path');
const ts = require('typescript');

const RAIZ_REPO = path.resolve(__dirname, '..');
const AMBITOS = ['apps/view/src/app', 'apps/vendor/src/app', 'apps/portal/src/app', 'apps/ruta/src/app'];
const DEUDA_FILE = path.join(__dirname, 'check-texto-pantalla.deuda.json');
/** Los traductores: ahí leer `.message` ES el trabajo. */
const TRADUCTORES = new Set([
  'apps/view/src/app/modules/almacen/shared/http-motivo.ts',
  'apps/view/src/app/shared/util/toast.util.ts',
]);

const REGLAS_TEXTO = [
  {
    id: 'codigo-interno',
    re: /\bADR-\d{2,3}\b|\[[A-Z][A-Z0-9]{0,6}(?:-[A-Z0-9]{1,6})?(?:\.[A-Za-z0-9+]{1,6})+\]|\([A-Z]{1,6}(?:-[A-Z]{2,5})?\.\d+(?:\.\d+)*[a-z]?\)/g,
  },
  {
    id: 'tabla',
    re: /\b(?:analytics|kepler_ods|cashbook|servicedesk|finance|commercial|logistics|identity|trade)\.[a-z]+_[a-z0-9_]+\b|(?<![.\w])kd(?:m[1-5]|ii|ud|ij|il|cp|ue|ar)\b/g,
  },
  { id: 'jerga', re: /\bODS\b/g },
];

const lineaDe = (src, pos) => {
  let n = 1;
  for (let i = 0; i < pos && i < src.length; i++) if (src.charCodeAt(i) === 10) n++;
  return n;
};

/**
 * Deja sólo el texto que se pinta de un fragmento de plantilla, CONSERVANDO las posiciones (lo que
 * se quita se vuelve espacios) para que el número de línea siga siendo el del archivo.
 */
function limpiarPlantilla(t) {
  const blanco = (m) => m.replace(/[^\n]/g, ' ');
  return t
    .replace(/<!--[\s\S]*?-->/g, blanco)
    .replace(/\/\*[\s\S]*?\*\//g, blanco)
    .replace(/\{\{[\s\S]*?\}\}/g, blanco)
    .replace(/\s[[(*#][^\s=>]*\s*=\s*"[^"]*"/g, blanco)
    .replace(/@(?:if|else if|for|switch|case|let|defer)\b[^{]*\{/g, blanco);
}

/** ¿El nodo está dentro de algo que NO llega a pantalla? */
function fueraDePantalla(n) {
  for (let p = n.parent, hijo = n; p; hijo = p, p = p.parent) {
    if (ts.isImportDeclaration(p) || ts.isExportDeclaration(p) || ts.isLiteralTypeNode(p)) return true;
    if (ts.isThrowStatement(p) || ts.isCaseClause(p) && p.expression === hijo) return true;
    if (ts.isNewExpression(p) && /Error$/.test(p.expression.getText())) return true;
    if (ts.isCallExpression(p)) {
      const c = p.expression.getText();
      if (/^(console|this\.logger|logger|Logger|this\.log)\b/.test(c) || c === 'require') return true;
    }
    if (ts.isBinaryExpression(p) && [ts.SyntaxKind.EqualsEqualsEqualsToken, ts.SyntaxKind.ExclamationEqualsEqualsToken,
      ts.SyntaxKind.EqualsEqualsToken, ts.SyntaxKind.ExclamationEqualsToken].includes(p.operatorToken.kind)) return true;
    if (ts.isPropertyAssignment(p)) {
      if (p.name === hijo) return true; // la clave, no el valor
      const k = p.name.getText().replace(/['"]/g, '');
      if (['selector', 'templateUrl', 'styleUrl', 'styleUrls', 'styles'].includes(k)) return true;
    }
    if (ts.isElementAccessExpression(p) && p.argumentExpression === hijo) return true;
    if (ts.isFunctionLike(p) || ts.isClassDeclaration(p) || ts.isSourceFile(p)) return false;
  }
  return false;
}

/** Revisa un archivo. `rel` decide si aplican las reglas de error (sólo apps/view). */
function revisar(src, rel) {
  const out = [];
  const nota = (regla, pos, que) => out.push({ regla, linea: lineaDe(src, pos), que: que.replace(/\s+/g, ' ').trim().slice(0, 110) });
  const textoReglas = (texto, base) => {
    for (const { id, re } of REGLAS_TEXTO) {
      re.lastIndex = 0;
      for (let m; (m = re.exec(texto));) {
        nota(id, base + m.index, texto.slice(Math.max(0, m.index - 35), m.index + m[0].length + 35));
      }
    }
  };

  if (rel.endsWith('.html')) {
    textoReglas(limpiarPlantilla(src), 0);
    return out;
  }

  const sf = ts.createSourceFile('x.ts', src, ts.ScriptTarget.Latest, true);
  const errores = rel.startsWith('apps/view/') && !TRADUCTORES.has(rel);
  const visitar = (n) => {
    // ── Texto: cadenas y tramos de plantilla.
    if (ts.isStringLiteral(n) || ts.isNoSubstitutionTemplateLiteral(n) || ts.isTemplateHead(n) || ts.isTemplateMiddle(n) || ts.isTemplateTail(n)) {
      const nodo = ts.isTemplateHead(n) || ts.isTemplateMiddle(n) || ts.isTemplateTail(n) ? n.parent : n;
      if (!fueraDePantalla(nodo)) {
        // El texto crudo del archivo (no `n.text`): así las posiciones son las del archivo.
        const ini = n.getStart(sf);
        textoReglas(limpiarPlantilla(src.slice(ini, n.end)), ini);
      }
    }
    if (errores) {
      // ── Aviso titulado sólo «Error».
      if (ts.isPropertyAssignment(n) && n.name.getText().replace(/['"]/g, '') === 'summary'
        && (ts.isStringLiteral(n.initializer) || ts.isNoSubstitutionTemplateLiteral(n.initializer))
        && n.initializer.text.trim() === 'Error') {
        nota('titulo-error', n.getStart(sf), n.getText());
      }
      // ── El mensaje del servidor (o del navegador) que llega a pantalla tal cual.
      if (ts.isPropertyAccessExpression(n) && n.name.text === 'message') {
        const obj = n.expression;
        const esHttp = (ts.isPropertyAccessExpression(obj) && obj.name.text === 'error')
          || (ts.isIdentifier(obj) && /^(e|err|error|ex|er|_e|httpErr|errorResponse)$/.test(obj.text));
        if (esHttp && llegaAPantalla(n)) nota('error-crudo', n.getStart(sf), n.getText());
      }
    }
    ts.forEachChild(n, visitar);
  };
  visitar(sf);
  return out;
}

/**
 * Sube por la cadena del valor (`a || b`, `a ?? b`, `c ? a : b`, paréntesis, `${…}`) y decide por
 * dónde sale: a una propiedad de un objeto, a `.set/.next/.add/.push`, a un `return`, o a una
 * plantilla. Lo que se COMPARA o se PREGUNTA (`.includes`, `===`, `if (…)`) no se pinta.
 */
function llegaAPantalla(n) {
  let hijo = n;
  let p = n.parent;
  for (;;) {
    if (ts.isParenthesizedExpression(p) || ts.isNonNullExpression(p) || ts.isAsExpression(p)
      || ts.isTemplateSpan(p) || ts.isTemplateExpression(p)
      || (ts.isConditionalExpression(p) && p.condition !== hijo)
      || (ts.isBinaryExpression(p) && [ts.SyntaxKind.BarBarToken, ts.SyntaxKind.QuestionQuestionToken, ts.SyntaxKind.PlusToken].includes(p.operatorToken.kind))) {
      hijo = p; p = p.parent; continue;
    }
    break;
  }
  if (fueraDePantalla(hijo)) return false;
  if (ts.isPropertyAssignment(p) && p.initializer === hijo) return true;
  if (ts.isReturnStatement(p)) return true;
  if (ts.isArrowFunction(p) && p.body === hijo) return true;
  if (ts.isCallExpression(p) && p.arguments.includes(hijo)) {
    return /\.(set|next|add|push|emit|show|error|warn|info|success)$|^(alert|toast\w*|aviso\w*|this\.(aviso|mostrar|toast|notificar)\w*)$/.test(p.expression.getText());
  }
  if (ts.isBinaryExpression(p) && p.operatorToken.kind === ts.SyntaxKind.EqualsToken && p.right === hijo) return true;
  return false;
}

function archivos(dir, acc = []) {
  let ents;
  try { ents = fs.readdirSync(dir, { withFileTypes: true }); } catch { return acc; }
  for (const e of ents) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) { if (!['node_modules', 'dist', '.angular'].includes(e.name)) archivos(p, acc); }
    else if ((e.name.endsWith('.ts') && !/\.(spec|e2e)\.ts$/.test(e.name)) || e.name.endsWith('.html')) acc.push(p);
  }
  return acc;
}

/**
 * Corta antes de parsear: sólo se arma el árbol de un archivo donde alguna regla PUEDE caer. Parsear
 * es lo caro (medido el 2026-12-07: 2.4 s para 991 archivos). El prefiltro mira el archivo SIN
 * comentarios, quitados a lo bruto: el repo lleva códigos del tracker y ADR en casi todo comentario
 * (`<!-- [XX.n] -->` sólo, 226 archivos), y con ellos el filtro no filtraba. A lo bruto puede tirar
 * de más un archivo raro (una cadena con «//» antes del texto en la misma línea): se pierde un
 * hallazgo, nunca se inventa uno, porque el análisis de verdad lee el archivo entero con su árbol.
 */
const sinComentariosBruto = (s) => s
  .replace(/<!--[\s\S]*?-->/g, ' ')
  .replace(/\/\*[\s\S]*?\*\//g, ' ')
  .replace(/(^|[^:'"`\\])\/\/.*$/gm, '$1');
const PUEDE = /ADR-\d|[[(][A-Z][A-Z0-9-]{0,12}\.\d|\bODS\b|\b(?:analytics|kepler_ods|cashbook|servicedesk|finance|commercial|logistics|identity|trade)\.[a-z]+_|\bkd(?:m[1-5]|ii|ud|ij|il|cp|ue|ar)\b|\.error\??\.message\b|\b(?:e|err|error|ex|er|_e|httpErr|errorResponse)\??\.message\b|summary\s*['"]?\s*:\s*['"`]Error['"`]/;

function medir() {
  const por = {};
  for (const amb of AMBITOS) {
    for (const abs of archivos(path.join(RAIZ_REPO, amb))) {
      const src = fs.readFileSync(abs, 'utf8');
      if (!PUEDE.test(sinComentariosBruto(src))) continue;
      const rel = path.relative(RAIZ_REPO, abs).split(path.sep).join('/');
      const h = revisar(src, rel);
      if (h.length) por[rel] = h;
    }
  }
  return por;
}

const contar = (hs) => hs.reduce((a, h) => { a[h.regla] = (a[h.regla] || 0) + 1; return a; }, {});

/** Lo que supera la deuda, por archivo y por regla. */
function excedentes(por, deuda) {
  const nuevos = [];
  for (const [f, hs] of Object.entries(por)) {
    for (const [regla, n] of Object.entries(contar(hs))) {
      const base = (deuda[f] || {})[regla] || 0;
      if (n > base) nuevos.push({ f, regla, n, base, hs: hs.filter((h) => h.regla === regla) });
    }
  }
  return nuevos;
}

function selfTest() {
  const V = 'apps/view/src/app/x.component.ts';
  const casos = [
    // codigo-interno
    [V, "const t = 'El margen usa el costo del fact (ADR-051).';", ['codigo-interno']],
    [V, "const t = 'Lo pidió Compras (PGP.1) y entra [PQ.165] hoy';", ['codigo-interno', 'codigo-interno']],
    [V, "// Como en pagos ([PC.8]) y ADR-051\nconst a = 1;", []],
    [V, "console.warn(`[SEG.3] ${n} registro(s) sin sincronizar`);", []],
    [V, "@Component({ template: `<!-- ADR-051 --><p>Hola</p>` }) class X {}", []],
    [V, "const t = 'Monto (con IVA)';", []],
    // tabla
    [V, "const t = 'La vista analytics.erp_purchase_orders todavía no trae estado';", ['tabla']],
    [V, "const t = `<span>casó kdm1</span>`;", ['tabla']],
    [V, "const t = `@for (c of p.kdud; track c.columna) { <td>{{ c.v }}</td> }`;", []],
    [V, "const col = { field: 'kepler.kdm1', header: 'Folio' };", []],
    [V, 'const t = `<input [(ngModel)]="fiscal.legal_name" name="legal_name">`;', []],
    // jerga
    [V, "const t = 'Real del ODS: sin datos';", ['jerga']],
    [V, "if (fuente === 'ODS') { hacer(); }", []],
    // titulo-error
    [V, "this.toast.add({ severity: 'error', summary: 'Error', detail: 'x' });", ['titulo-error']],
    [V, "this.toast.add({ severity: 'error', summary: 'No se pudo guardar', detail: 'x' });", []],
    ['apps/portal/src/app/x.ts', "this.toast.add({ summary: 'Error', detail: 'x' });", []],
    // error-crudo
    [V, "this.toast.add({ severity: 'error', summary: 'No se pudo', detail: e?.error?.message || 'x' });", ['error-crudo']],
    [V, 'this.error.set(err.message);', ['error-crudo']],
    [V, 'const f = (e) => e?.error?.message ?? `No se pudo (${e.status})`;', ['error-crudo']],
    [V, "this.aviso.set(motivoHttp(e, 'guardar'));", []],
    [V, "if (e?.error?.message?.includes('duplicado')) { this.dup.set(true); }", []],
    [V, 'console.error(err.message);', []],
    [V, 'throw new Error(e.message);', []],
    [V, 'this.items.set(r.message);', []],
    ['apps/view/src/app/modules/almacen/shared/http-motivo.ts', 'return e?.error?.message;', []],
    // html
    ['apps/view/src/app/x.component.html', '<!-- ver ADR-051 --><p>Sale del ODS</p><td [title]="row.kdm1">x</td>', ['jerga']],
  ];
  let mal = 0;
  for (const [rel, src, esperado] of casos) {
    const vio = revisar(src, rel).map((h) => h.regla).sort();
    const ok = JSON.stringify(vio) === JSON.stringify([...esperado].sort());
    if (!ok) { mal++; console.error(`✗ esperaba [${esperado}], vio [${vio}]: ${src}`); }
  }
  // El trinquete: igual a la deuda pasa; uno más frena; menos pasa.
  const h = (n) => Array.from({ length: n }, () => ({ regla: 'jerga', linea: 1, que: '' }));
  const tr = [
    [{ a: h(2) }, { a: { jerga: 2 } }, 0],
    [{ a: h(3) }, { a: { jerga: 2 } }, 1],
    [{ a: h(1) }, { a: { jerga: 2 } }, 0],
    [{ b: h(1) }, {}, 1],
  ];
  for (const [por, deuda, n] of tr) {
    const vio = excedentes(por, deuda).length;
    if (vio !== n) { mal++; console.error(`✗ trinquete: esperaba ${n} excedente(s), dio ${vio}`); }
  }
  if (mal) { console.error(`[texto-pantalla:self] ❌ ${mal} caso(s) mal.`); process.exit(1); }
  const rojos = casos.filter((c) => c[2].length).length;
  console.log(`[texto-pantalla:self] ✅ ${casos.length} casos (${rojos} en rojo a propósito) y 4 del trinquete.`);
  process.exit(0);
}

if (require.main === module) {
  if (process.argv.includes('--self-test')) selfTest();
  const por = medir();
  const conteo = Object.fromEntries(Object.entries(por).map(([f, hs]) => [f, contar(hs)]));
  const total = Object.values(conteo).reduce((s, c) => s + Object.values(c).reduce((a, b) => a + b, 0), 0);

  if (process.argv.includes('--sellar-deuda')) {
    const orden = Object.fromEntries(Object.entries(conteo).sort().map(([f, c]) => [f, Object.fromEntries(Object.entries(c).sort())]));
    fs.writeFileSync(DEUDA_FILE, JSON.stringify(orden, null, 2) + '\n');
    console.log(`[texto-pantalla] deuda sellada: ${total} hallazgo(s) en ${Object.keys(conteo).length} archivo(s).`);
    process.exit(0);
  }
  if (process.argv.includes('--todo')) {
    for (const [f, hs] of Object.entries(por)) for (const h of hs) console.log(`${f}:${h.linea}  ${h.regla}  «${h.que}»`);
    const porRegla = {};
    for (const c of Object.values(conteo)) for (const [r, n] of Object.entries(c)) porRegla[r] = (porRegla[r] || 0) + n;
    console.log('\n' + Object.entries(porRegla).map(([r, n]) => `${r} ${n}`).join(' · '));
  }

  const deuda = fs.existsSync(DEUDA_FILE) ? JSON.parse(fs.readFileSync(DEUDA_FILE, 'utf8')) : {};
  const nuevos = excedentes(por, deuda);
  if (nuevos.length) {
    for (const { f, regla, n, base, hs } of nuevos) {
      console.error(`${f}  ${regla}: ${n} contra ${base} en deuda`);
      for (const x of hs) console.error(`  ${f}:${x.linea}  «${x.que}»`);
    }
    console.error('\n[texto-pantalla] ❌ Texto NUEVO que la hoja corta prohíbe (docs/REGLAS_DE_INTERFAZ.md, reglas 14, 18 y 20):');
    console.error('  codigo-interno / tabla / jerga → dilo con las palabras de quien usa la pantalla (docs/VOCABULARIO_DE_PANTALLA.md).');
    console.error("  titulo-error → el título dice qué falló («No se pudo guardar»), nunca «Error».");
    console.error("  error-crudo  → motivoHttp(e, 'guardar el pedido'), de modules/almacen/shared/http-motivo.ts.");
    process.exit(1);
  }
  console.log(`[texto-pantalla] ✅ sin texto nuevo prohibido (${total} en deuda declarada).`);
}

module.exports = { revisar, excedentes, limpiarPlantilla, PUEDE };
