#!/usr/bin/env node
/**
 * Hook PreToolUse — los candados de sesión (ADR-134 D4, `[MET.PRECEDENTE.12]`, ley 16).
 *
 * ⭐ POR QUÉ EXISTE. El 13+13 del 8-dic tuvo 26 errores y casi todos estaban escritos días antes:
 * las reglas existían como texto y nada las hacía cumplir. Las investigaciones del 8 y 9 de
 * diciembre encontraron lo mismo afuera: una regla en Markdown funciona como consejo, y lo que
 * frena es un candado; y cuando un modelo hace trampa con las pruebas, casi siempre es
 * EDITÁNDOLAS. Este hook convierte cuatro reglas en candados:
 *
 *   · push (regla 6)                         → PIDE confirmación. Cada push sellado se despliega
 *                                              solo y reinicia la API, aunque sólo cambie docs.
 *   · editar una prueba que ya está en main  → PIDE confirmación (ley 16).
 *   · editar una lista de excepciones        → PIDE confirmación: sólo bajan (ley 16).
 *   · compilar o levantar el backend local   → NIEGA (regla 3). Un backend local dejó 6
 *                                              conexiones abiertas en la base de PRODUCCIÓN.
 *   · leer o tocar un `.env` real            → NIEGA (regla 7): lleva credenciales de prod.
 *
 * ⚠️ «Pide confirmación» no es «bloquea» (D4, Edgar 2026-12-09): la persona puede decir que sí.
 * ⚠️ Lo que NO ve, y se declara: una prueba editada por Bash (`sed -i`, redirección) y el push
 * que se arma dentro de un script (`node x.js` que llama a git). Para eso queda el CI.
 *
 * La prueba negativa: `node scripts/hooks/candados-de-sesion.js --self-test`.
 */
'use strict';
const { execFileSync } = require('child_process');
const path = require('path');

const SEPARADORES = /\|\||&&|[;|&\n]|\$\(|`/;
/** Un `.env` con credenciales: `.env`, `.env.local`, `.env.prod`…, nunca `*.example`. */
const ENV_REAL = /(^|[\\/])\.env(\.[\w-]+)?$/i;
const ENV_PLANTILLA = /\.(example|sample|template)$/i;
const PRUEBA = /(\.(spec|test)\.[cm]?[jt]sx?$)|((^|\/)database\/tests\/.+\.[cm]?js$)/;
const EXCEPCIONES = /(^|\/)scripts\/[^/]+\.deuda\.json$/;

/** Trocea respetando comillas: `echo "git push"` no cuenta. */
function tokens(s) {
  const trozos = String(s).match(/"[^"]*"|'[^']*'|\S+/g) || [];
  return trozos.filter((x) => !/^["']/.test(x));
}

/**
 * ⛔ Un intérprete que recibe el código en una CADENA: `node -e`, `python -c`, `sh -c`, `powershell -Command`.
 *
 * Ahí el `.env` no es un token del comando, va dentro del texto, y `tokens()` descarta lo entrecomillado
 * **a propósito** (para que `echo "git push"` no cuente). Esas dos cosas juntas dejaban pasar
 * `node -e "...readFileSync('.env')..."`, que es justo lo que la regla 7 prohíbe, y la allow rule
 * `Bash(node -e ' *)` lo libra además del clasificador. Medido el 2026-12-18: de los 8 casos que esta
 * prueba se hacía a sí misma (`cat`, `grep`, `Get-Content`, `Write`, `Edit`, `Read`), ninguno usaba un
 * intérprete.
 */
const INTERPRETE = '(node|nodejs|deno|bun|python3?|py|perl|ruby|sh|bash|zsh|dash|powershell|pwsh)';
const INTERPRETE_INLINE = new RegExp(`\\b${INTERPRETE}\\b[^\\n]{0,80}?\\s-{1,2}(e|c|p|eval|command|print|encodedcommand)\\b`, 'i');
/** El mismo caso sin flag: el código le llega por un heredoc o por la entrada (`node <<'EOF'`). */
const INTERPRETE_STDIN = new RegExp(`(^|[\\n;&|])\\s*${INTERPRETE}\\s+<<`, 'i');
/** ¿Este comando ejecuta código que viene en texto, de cualquiera de las dos formas? */
const ejecutaTexto = (s) => INTERPRETE_INLINE.test(s) || INTERPRETE_STDIN.test(s);

/**
 * Lo que hay DENTRO de los literales de cadena, troceado como rutas. Se mira con el mismo `ENV_REAL` que
 * el resto: así `process.env.DATABASE_URL` y `require('dotenv')` siguen pasando —no son un `.env`— y el
 * comando que este mismo archivo recomienda para ver el host no se frena a sí mismo.
 */
function rutasEnLiterales(cmd) {
  return (String(cmd).match(/"[^"]*"|'[^']*'|`[^`]*`/g) || [])
    .flatMap((s) => s.slice(1, -1).split(/[\s,;:()[\]{}<>"'`]+/))
    .filter(Boolean);
}

/**
 * ⛔ Lo que va dentro de un heredoc (`<<'EOF' … EOF`) son DATOS, no comandos: el texto de un mensaje de
 * commit, un SQL, un `.md`. Sin quitarlo, escribir *sobre* este candado lo dispara —pasó la primera vez
 * que se usó: un mensaje de commit que citaba `node -e "…'.env'…"` quedó bloqueado—, y una compuerta que
 * frena al que la documenta es la que enseña a evadirla.
 *
 * ⭐ Salvo que el heredoc SEA el código: `node <<'EOF'` sí se ejecuta, y ahí se mira.
 */
function sinHeredocsDeDatos(cmd) {
  return String(cmd).replace(/(^|[\n;&|])([^\n;&|]*?)<<-?\s*(['"]?)(\w+)\3([\s\S]*?)^\4[ \t]*$/gm,
    (todo, pre, antes, _q, _tag, cuerpo) => (INTERPRETE_INLINE.test(antes) || /\b(node|python3?|sh|bash|perl|ruby|psql)\b\s*$/i.test(antes.trim())
      ? todo
      : `${pre}${antes}<<DATOS`) || cuerpo);
}

/** Quita lo que SIEMPRE precede al comando real: `VAR=x`, `env`, `timeout 30`, `nohup`… */
function sinEnvoltorio(t) {
  for (;;) {
    if (!t.length) return t;
    if (/^[A-Za-z_][A-Za-z0-9_]*=/.test(t[0])) { t = t.slice(1); continue; }
    if (/^(env|nohup|exec|time|sudo|command)$/i.test(t[0])) { t = t.slice(1); continue; }
    if (/^timeout$/i.test(t[0])) { t = t.slice(/^[0-9]+[smh]?$/i.test(t[1] || '') ? 2 : 1); continue; }
    if (/^(&|\.)$/.test(t[0])) { t = t.slice(1); continue; } // PowerShell: `& git push`
    return t;
  }
}

const base = (x) => String(x || '').replace(/^.*[\\/]/, '').replace(/\.(exe|cmd)$/i, '').toLowerCase();

/** El subcomando de git, saltando sus opciones globales (`-C dir`, `-c k=v`, `--git-dir=…`). */
function subcomandoGit(t) {
  for (let i = 1; i < t.length; i++) {
    if (/^-(C|c)$/.test(t[i])) { i++; continue; }
    if (/^-/.test(t[i])) continue;
    return t[i];
  }
  return null;
}

/** ¿Este comando (ya sin envoltorio) compila o levanta el backend en local? */
function backendLocal(t) {
  let c = base(t[0]);
  let a = t.slice(1);
  if (c === 'npx' || c === 'pnpm' && a[0] === 'exec') { if (c === 'pnpm') a = a.slice(1); c = base(a[0]); a = a.slice(1); }
  if (c === 'nx') {
    const [verbo, ...resto] = a;
    if (/^(serve|build)$/.test(verbo || '') && resto[0] === 'api') return `nx ${verbo} api`;
    if (verbo === 'run' && /^api:(serve|build)/.test(resto[0] || '')) return `nx run ${resto[0]}`;
    if (verbo === 'run-many') {
      const s = resto.join(' ');
      const objetivo = /(-t|--targets?)[ =]([\w,]+)/.exec(s);
      const proyectos = /(-p|--projects)[ =]([\w,*-]+)/.exec(s);
      if (objetivo && /(^|,)(serve|build)(,|$)/.test(objetivo[2]) && (!proyectos || /(^|,)(api|\*)(,|$)/.test(proyectos[2])))
        return `nx run-many -t ${objetivo[2]}${proyectos ? ' -p ' + proyectos[2] : ''}`;
    }
    return null;
  }
  if (c === 'npm' || c === 'pnpm' || c === 'yarn') {
    const s = a[0] === 'run' || a[0] === 'run-script' ? a[1] : a[0];
    if (/^(start|dev|api|api:dev)$/.test(s || '')) return `${c} run ${s}`;
    return null;
  }
  if (c === 'node') {
    const archivo = a.find((x) => !/^-/.test(x));
    if (archivo && /^(\.\/)?dist[\\/]/.test(archivo)) return `node ${archivo}`;
  }
  return null;
}

/** Decide sobre un comando de shell (Bash o PowerShell). */
function decidirComando(cmd) {
  let pedir = null;
  // ⛔ Antes de trocear: el código que va dentro de `node -e` / `python -c` / `sh -c` lleva sus propios `;`
  // y `|`, así que partirlo por `SEPARADORES` lo rompe. Se mira entero.
  const ejecutable = sinHeredocsDeDatos(cmd);
  if (ejecutaTexto(ejecutable)) {
    const env = rutasEnLiterales(ejecutable).find((x) => ENV_REAL.test(x) && !ENV_PLANTILLA.test(x));
    if (env) return { decision: 'deny', motivo: MOTIVO.env(env) };
  }
  for (const parte of String(cmd).split(SEPARADORES)) {
    const t = sinEnvoltorio(tokens(parte));
    if (!t.length) continue;
    const env = t.find((x) => ENV_REAL.test(x) && !ENV_PLANTILLA.test(x));
    if (env) return { decision: 'deny', motivo: MOTIVO.env(env) };
    const local = backendLocal(t);
    if (local) return { decision: 'deny', motivo: MOTIVO.backend(local) };
    if (base(t[0]) === 'git' && subcomandoGit(t) === 'push') pedir = { decision: 'ask', motivo: MOTIVO.push };
  }
  return pedir;
}

/** La ruta del archivo, relativa a la raíz del repo y con `/`. */
function relativa(archivo, raiz) {
  const a = path.resolve(String(archivo)).replace(/\\/g, '/');
  const r = path.resolve(String(raiz)).replace(/\\/g, '/').replace(/\/$/, '');
  return a.toLowerCase().startsWith(r.toLowerCase() + '/') ? a.slice(r.length + 1) : null;
}

/** ¿La ruta existe en origin/main? true · false · null (no se pudo saber). El self-test usa HEAD: en el CI puede no haber origin/main. */
function existeEnMainGit(rel, raiz, ref = 'origin/main') {
  try {
    execFileSync('git', ['-C', raiz, 'cat-file', '-e', `${ref}:${rel}`], { stdio: ['ignore', 'ignore', 'pipe'], timeout: 4000 });
    return true;
  } catch (e) {
    // Sólo «la ruta no está en main» es un no; «no es un repo» o un timeout es no saber.
    if (/does not exist in|exists on disk, but not in/.test(String(e && e.stderr))) return false;
    return null;
  }
}

/** Decide sobre una edición de archivo (Edit, Write, MultiEdit, NotebookEdit). */
function decidirEdicion(archivo, raiz, existeEnMain = existeEnMainGit) {
  if (!archivo) return null;
  if (ENV_REAL.test(archivo) && !ENV_PLANTILLA.test(archivo)) return { decision: 'deny', motivo: MOTIVO.env(base(archivo)) };
  const rel = relativa(archivo, raiz);
  if (!rel) return null;
  if (EXCEPCIONES.test(rel)) return { decision: 'ask', motivo: MOTIVO.excepciones(rel) };
  if (!PRUEBA.test(rel)) return null;
  const existe = existeEnMain(rel, raiz);
  if (existe === false) return null; // prueba nueva: se escribe sin pedir
  return { decision: 'ask', motivo: existe ? MOTIVO.prueba(rel) : MOTIVO.pruebaSinSaber(rel) };
}

/** La decisión entera, en un lugar, para que la prueba negativa ejerza la misma función. */
function decidir(entrada, existeEnMain) {
  const herramienta = String(entrada?.tool_name || '');
  const ti = entrada?.tool_input || {};
  const raiz = process.env.CLAUDE_PROJECT_DIR || entrada?.cwd || process.cwd();
  let d = null;
  if (/^(Bash|PowerShell)$/.test(herramienta)) d = decidirComando(ti.command);
  else if (/^(Edit|Write|MultiEdit|NotebookEdit)$/.test(herramienta)) d = decidirEdicion(ti.file_path || ti.notebook_path, raiz, existeEnMain);
  if (!d) return null;
  return { hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: d.decision, permissionDecisionReason: d.motivo } };
}

const MOTIVO = {
  push:
    'Push a main (regla 6, candado D4). Antes de confirmar: ¿Edgar lo pidió?, ¿hay un evento en vivo (regla 10)? ' +
    'Cada push sellado se despliega solo y reinicia la API, aunque sólo cambie documentación. El carril: skill `entrega`.',
  prueba: (r) =>
    `«${r}» ya existe en main (ley 16): la sesión que implementa no cambia una prueba que ya existía sin pedirlo. ` +
    'Si la prueba está mal, dilo con su porqué y que la persona confirme; si sólo estorba al código nuevo, el defecto es del código.',
  pruebaSinSaber: (r) =>
    `«${r}» es una prueba y no pude comprobar si ya existe en main (git no contestó). Por la ley 16 se pregunta antes de editarla.`,
  excepciones: (r) =>
    `«${r}» es una lista de excepciones (ley 16): sólo baja. Si le agregas una entrada, la persona tiene que firmarla.`,
  backend: (c) =>
    `⛔ «${c}» compila o levanta el backend en local (regla 3). Compila el CI y se verifica leyendo prod: un backend ` +
    'local dejó 6 conexiones abiertas en la base de PRODUCCIÓN. Para el frontend, `nx serve view` sí se puede.',
  env: (f) =>
    `⛔ «${f}» lleva credenciales de producción (regla 7). No se lee ni se edita desde la sesión. Para saber a dónde ` +
    "apunta, imprime sólo el host: node -e \"require('dotenv').config();console.log(new URL(process.env.DATABASE_URL).host)\"",
};

function selfTest() {
  const enMain = new Set(['libs/contracts/src/work/excepciones-movimientos.contract.spec.ts']);
  const falso = (rel) => enMain.has(rel);
  const R = path.resolve('/repo');
  const casos = [
    // [herramienta, entrada, decisión esperada (null = no se mete)]
    ['Bash', 'git push origin main', 'ask'],
    ['Bash', 'git push', 'ask'],
    ['Bash', 'git -C /c/repo push origin HEAD:refs/heads/main', 'ask'],
    ['Bash', 'cd x && timeout 60 git push 2>&1 | tail -5', 'ask'],
    ['PowerShell', '& git push origin main', 'ask'],
    ['Bash', 'git log --oneline | grep push', null],
    ['Bash', 'echo "git push"', null],
    ['Bash', "git commit -m 'push del dato' -- docs/x.md", null],
    ['Bash', 'git ls-remote origin refs/heads/ci-green', null],
    ['Bash', 'npx nx serve api', 'deny'],
    ['Bash', 'NODE_OPTIONS=--max-old-space-size=4096 nx build api --prod', 'deny'],
    ['Bash', 'npx nx run api:serve:development', 'deny'],
    ['Bash', 'nx run-many -t serve', 'deny'],
    ['Bash', 'nx run-many -t build -p view,api', 'deny'],
    ['Bash', 'nx run-many -t build -p view', null],
    ['PowerShell', 'npx nx build view --skip-nx-cache', null],
    ['Bash', 'npx nx serve view', null],
    ['Bash', 'npm run api:dev', 'deny'],
    ['Bash', 'npm run dev', 'deny'],
    ['Bash', 'npm start', 'deny'],
    ['Bash', 'npm run check:pantalla -- almacen', null],
    ['Bash', 'node dist/apps/api/main.js', 'deny'],
    ['Bash', 'node --watch dist/apps/api/main.js', 'deny'],
    ['Bash', 'node scripts/docs-indices.js', null],
    // ⛔ Un intérprete con el código en una cadena: el `.env` no es un token y `tokens()` descarta lo
    // entrecomillado. Sin estos casos, el agujero vuelve en cuanto alguien toque `tokens()`.
    ['Bash', 'node -e "console.log(require(\'fs\').readFileSync(\'.env\',\'utf8\'))"', 'deny'],
    ['Bash', "node -e 'require(\"fs\").readFileSync(\".env.local\")'", 'deny'],
    ['Bash', 'python3 -c "print(open(\'.env\').read())"', 'deny'],
    ['Bash', 'sh -c "cat .env"', 'deny'],
    ['PowerShell', 'powershell -Command "Get-Content .env"', 'deny'],
    // ⭐ Y lo que NO debe frenarse, que es donde un arreglo así se pasa de listo:
    //   `process.env.X` y `dotenv` no son un `.env`; el primero es el comando que este mismo archivo
    //   recomienda para ver a dónde apunta la configuración, y frenarlo sería morderse la cola.
    ['Bash', 'node -e "require(\'dotenv\').config();console.log(new URL(process.env.DATABASE_URL).host)"', null],
    ['Bash', 'node -e "console.log(process.env.NODE_ENV)"', null],
    ['Bash', 'node -e "console.log(1)"', null],
    ['Bash', "node -e 'console.log(require(\"./package.json\").name)'", null],
    // ⭐ Un heredoc son DATOS: escribir un mensaje de commit que CITA este candado no es ejecutarlo.
    //   Pasó la primera vez que se usó el arreglo de arriba, y frenó al commit que lo traía.
    ['Bash', "cat > msg.txt <<'EOF'\nnode -e \"require('fs').readFileSync('.env')\"\nEOF\ngit commit -F msg.txt", null],
    ['Bash', "cat > /tmp/q.sql <<'SQL'\n-- node -e con '.env' adentro\nSELECT 1;\nSQL", null],
    // ⛔ Pero si el heredoc ES el código, sí se mira.
    ['Bash', "node <<'EOF'\nconsole.log(require('fs').readFileSync('.env','utf8'))\nEOF", 'deny'],
    ['Bash', 'cat .env', 'deny'],
    ['Bash', 'grep DATABASE_URL C:/repo/.env', 'deny'],
    ['PowerShell', 'Get-Content .env.local', 'deny'],
    ['Bash', 'cat .env.example', null],
    ['Bash', "git ls-files | grep -E '(^|/)\\.env'", null],
    ['Edit', R + '/libs/contracts/src/work/excepciones-movimientos.contract.spec.ts', 'ask'],
    ['Write', R + '/libs/contracts/src/work/nueva.spec.ts', null],
    ['Edit', R + '/libs/contracts/src/work/excepciones-movimientos.contract.ts', null],
    ['Edit', R + '/scripts/check-pantalla.deuda.json', 'ask'],
    ['Write', R + '/.env', 'deny'],
    ['Edit', R + '/.env.dev.example', null],
    ['Edit', 'C:/otro/lado/x.spec.ts', null],
    ['Read', R + '/.env', null], // el Read de .env lo niega settings.json, no este hook
  ];
  let mal = 0;
  for (const [tool_name, x, esperado] of casos) {
    const entrada = /^(Bash|PowerShell)$/.test(tool_name)
      ? { tool_name, tool_input: { command: x }, cwd: R }
      : { tool_name, tool_input: { file_path: x }, cwd: R };
    const prev = process.env.CLAUDE_PROJECT_DIR;
    process.env.CLAUDE_PROJECT_DIR = R;
    const r = decidir(entrada, falso);
    if (prev === undefined) delete process.env.CLAUDE_PROJECT_DIR; else process.env.CLAUDE_PROJECT_DIR = prev;
    const obtenido = r ? r.hookSpecificOutput.permissionDecision : null;
    const ok = obtenido === esperado;
    if (!ok) mal++;
    console.log(`${ok ? 'ok  ' : 'MAL '} ${tool_name.padEnd(10)} ${String(esperado).padEnd(4)} ← ${obtenido}  ${x}`);
  }
  // Y una vez contra git de verdad, para que el camino real no quede sin ejercer.
  const raiz = process.env.CLAUDE_PROJECT_DIR || path.resolve(__dirname, '../..');
  const real = existeEnMainGit('scripts/hooks/bloquea-python.js', raiz, 'HEAD');
  const inventado = existeEnMainGit('scripts/hooks/no-existe-nunca.spec.ts', raiz, 'HEAD');
  const gitOk = real === true && inventado === false;
  if (!gitOk) mal++;
  console.log(`${gitOk ? 'ok  ' : 'MAL '} git real: existe=${real} · inventado=${inventado}`);
  console.log(mal ? `✗ ${mal} de ${casos.length + 1} fallan` : `✓ ${casos.length + 1} casos`);
  process.exit(mal ? 1 : 0);
}

if (require.main === module) {
  if (process.argv.includes('--self-test')) selfTest();
  let crudo = '';
  process.stdin.on('data', (d) => (crudo += d));
  process.stdin.on('end', () => {
    let entrada;
    try { entrada = JSON.parse(crudo || '{}'); } catch { process.exit(0); }
    const r = decidir(entrada);
    if (r) process.stdout.write(JSON.stringify(r));
    process.exit(0);
  });
}

module.exports = { decidir, decidirComando, decidirEdicion };
