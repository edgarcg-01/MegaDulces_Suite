#!/usr/bin/env node
/**
 * `[EA.2.4]` LA FICHA DE PANTALLA — las cinco preguntas, escritas en el commit que cambia una pantalla.
 *
 * ── Por qué existe ──────────────────────────────────────────────────────────────────────────────
 * La skill `diseno` §0b pide contestar por escrito, ANTES de generar, cinco preguntas (Edgar, 2026-10-29,
 * después de encontrar él los errores de `/compras/oc-abiertas`): qué ve el usuario y en qué orden, qué no
 * ve, qué accesibilidad necesita la información, si está ligada a otro proceso y si le toca a esta pantalla.
 * Medido el 2026-12-07 en `origin/main`: desde ese día entraron **964 commits que cambian una pantalla**
 * (36 % de 2,699; ~25 por día) y **ninguno** trae la ficha. La investigación de EA había contado 40 de 936
 * que al menos MENCIONAN las preguntas. Ningún instrumento lo pedía (`diseno/SKILL.md`: «las cinco
 * preguntas no tienen instrumento»). Esto es el instrumento.
 *
 * ── Qué verifica: que la ficha EXISTA, no que sea buena ─────────────────────────────────────────
 * Un commit de pantalla (no-merge que agrega o modifica un `*.component.ts` —no `.spec`— o un `.html`
 * bajo `apps/{view,vendor,portal,ruta}/src/app/`) lleva en su mensaje UNA de dos formas:
 *
 *     Ficha de pantalla: /compras/oc-abiertas
 *     1. Ve, en orden: la OC que acaba de salir, arriba; luego las que esperan proveedor
 *     2. No ve: las internas cerradas (quedan a un clic, con su conteo)
 *     3. Alcance: buscable por folio y proveedor; la requisición de origen a un clic
 *     4. Ligas: viene de la requisición (folio en la fila), va a la recepción
 *     5. Le toca: sí; el pago vive en Calendario de pagos
 *
 *     Ficha de pantalla: no aplica — sólo corrige el tipo de una entrada, no cambia qué se ve
 *
 * Cada respuesta, no vacía y no el `<…>` de la plantilla. «No aplica» lleva su motivo (10+ caracteres):
 * se DECLARA, no se calla (regla 11), y `--medir` lo cuenta aparte para que se vea si se vuelve la salida
 * de siempre. El nombre del archivo basta para reconocer un componente: los 650 `@Component` de las tres
 * apps se llaman `*.component.ts`, sin excepción, y `libs/` no tiene ninguno (medido el 2026-12-07).
 *
 * ── Dónde corre, y por qué así (el patrón de `[CAMBIOS.1]`, `check-commit-codigo.js`) ───────────
 *   · `.githooks/commit-msg` → `--mensaje`: **FRENA** antes de que el commit exista, que es lo más cerca
 *     de «antes de generar» que un instrumento llega. Lee lo que va en el commit del índice que git le da
 *     al hook (con `git commit -- <rutas>` es un índice temporal sólo con esas rutas; probado en `:self`).
 *   · `gate-push.js` → **AVISA**: ahí el commit ya existe, y corregirlo exige reescribirlo (`--amend`/
 *     `rebase`), prohibido en el checkout compartido. Lo que se coló (sin hook, `commit-tree`,
 *     `--no-verify`) queda a la vista.
 *   · CI, `--rango` desde `ci-green`: el último commit sellado. ⚠️ No `nx-set-shas`: `main` nunca tiene una
 *     corrida entera verde y su base cae al commit padre, que pierde los commits de las corridas que la
 *     cola canceló (15 de las últimas 30, medido el 2026-12-07).
 *
 * ── Lo que NO hace, declarado ───────────────────────────────────────────────────────────────────
 *   · No juzga la ficha. Que sea buena se ve al revisar la pantalla (`auditoria-diseno`).
 *   · No mira el doc de fase: si las respuestas viven ahí, el commit las resume o dice dónde.
 *   · Un `Revert "…"` y los merges no la piden (no son un cambio de diseño propio).
 *
 * Uso:
 *   node scripts/check-ficha-pantalla.js                  commits locales sin empujar (origin/main..HEAD)
 *   node scripts/check-ficha-pantalla.js --rango A..B     los commits de pantalla del rango (CI)
 *   node scripts/check-ficha-pantalla.js --mensaje <arch> modo hook commit-msg
 *   node scripts/check-ficha-pantalla.js --medir [desde]  cuántos commits de pantalla traen ficha (origin/main)
 *   node scripts/check-ficha-pantalla.js --self-test      prueba negativa, con un repo git temporal
 */
'use strict';

const { execFileSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const RAIZ = path.resolve(__dirname, '..');

const ES_COMPONENTE = /^apps\/(?:view|vendor|portal|ruta)\/src\/app\/(?:.+\/)?[^/]+\.component\.ts$/;
const ES_PLANTILLA = /^apps\/(?:view|vendor|portal|ruta)\/src\/app\/(?:.+\/)?[^/]+\.html$/;
// Un `x.component.spec.ts` no termina en `.component.ts`: la regex ya lo deja fuera (mutante equivalente, 2026-12-07).
const esPantalla = (f) => ES_COMPONENTE.test(f) || ES_PLANTILLA.test(f);

const PLANTILLA = `Ficha de pantalla: /ruta/de/la/pantalla
1. Ve, en orden: <lo que viene a buscar, primero>
2. No ve: <lo que sale de la vista, y a cuántos clics queda>
3. Alcance: <a cuántos clics, buscable por qué, en qué orden>
4. Ligas: <de dónde viene y a dónde va; folios en la fila>
5. Le toca: <por qué vive aquí y no en otra pantalla>
6. Sigue: <quién continúa el trabajo y cómo se entera>
7. Distinto: <qué puede salir distinto, y su salida>
8. Mejora: <qué número va a mejorar, y cuánto vale hoy>`;
// Los renglones 6 a 8 (aprobados por Edgar el 2026-12-30) se piden pero todavía no frenan: `fichaDe` exige del 1 al 5.

const ENCABEZADO = /^\s*ficha de pantalla\s*:\s*(.*?)\s*$/i;
const RESPUESTA = /^\s*([1-8])\s*[.)]\s*(.*?)\s*$/;
const SIN_LLENAR = (s) => /^<[^>]*>$/.test(s) || s === '/ruta/de/la/pantalla';

/** Un `Revert "…"` deshace un cambio que ya tuvo su ficha; no se le pide otra. */
const exento = (titulo) => /^Revert "/.test(titulo) || /^Merge /.test(titulo);

/**
 * ¿El mensaje trae una ficha válida? Devuelve { ok, tipo: 'ficha' | 'no-aplica' | null, motivo }.
 * Basta UNA ficha válida (un commit puede tocar varias pantallas y contestar por la principal).
 * `hasta`: cuántas respuestas exige. El commit, cinco; el candado de maquetas (`hooks/frena-maqueta.js`), las ocho.
 */
function fichaDe(mensaje, hasta = 5) {
  const pedidas = Array.from({ length: hasta }, (_, k) => String(k + 1));
  // Un comentario de git (`# Ficha…`) no cuenta: el encabezado exige que el renglón EMPIECE con «Ficha».
  const lineas = String(mensaje || '').split(/\r?\n/);
  const problemas = [];
  for (let i = 0; i < lineas.length; i++) {
    const m = lineas[i].match(ENCABEZADO);
    if (!m) continue;
    const valor = m[1];
    const na = valor.match(/^no aplica\b\s*[—–\-:,.;]*\s*(.*)$/i);
    if (na) {
      const motivo = na[1].trim();
      if (motivo.length >= 10 && !SIN_LLENAR(motivo)) return { ok: true, tipo: 'no-aplica', motivo };
      problemas.push('«no aplica» sin su motivo (escribe por qué, en una frase)');
      continue;
    }
    if (valor.length < 2 || SIN_LLENAR(valor)) { problemas.push('la ficha no dice qué pantalla es'); continue; }
    const resp = {};
    for (let j = i + 1; j < lineas.length && j <= i + (hasta > 5 ? 60 : 12); j++) {
      if (ENCABEZADO.test(lineas[j])) break;
      const r = lineas[j].match(RESPUESTA);
      if (!r || resp[r[1]] !== undefined) continue;
      const cuerpo = r[2].includes(':') ? r[2].slice(r[2].indexOf(':') + 1).trim() : r[2];
      resp[r[1]] = cuerpo;
    }
    const faltan = pedidas.filter((k) => resp[k] === undefined);
    const vacias = pedidas.filter((k) => resp[k] !== undefined && (resp[k].length < 3 || SIN_LLENAR(resp[k])));
    if (!faltan.length && !vacias.length) return { ok: true, tipo: 'ficha', motivo: valor };
    if (faltan.length) problemas.push(`le faltan las respuestas ${faltan.join(', ')}`);
    if (vacias.length) problemas.push(`las respuestas ${vacias.join(', ')} están vacías o son la plantilla`);
  }
  return { ok: false, tipo: null, motivo: problemas.length ? problemas.join('; ') : 'no trae el renglón «Ficha de pantalla:»' };
}

function git(args, cwd = RAIZ) {
  return execFileSync('git', args, { cwd, encoding: 'utf8', maxBuffer: 256 << 20, stdio: ['ignore', 'pipe', 'pipe'] });
}

/** Los commits (sin merges) de un rango o de `git log` con sus argumentos, con sus pantallas. */
function commitsDe(argsLog, cwd = RAIZ) {
  const salida = git(['log', '--no-merges', '--diff-filter=AMR', '--name-only', '--format=%x1e%H%x1f%an%x1f%ad%x1f%B%x1d', '--date=short', ...argsLog], cwd);
  const res = [];
  for (const reg of salida.split('\x1e')) {
    if (!reg.trim()) continue;
    const [cab, nombres = ''] = reg.split('\x1d');
    const [sha, autor, fecha, ...cuerpo] = cab.split('\x1f');
    const mensaje = cuerpo.join('\x1f');
    const titulo = mensaje.split(/\r?\n/)[0].trim();
    const pantallas = nombres.split(/\r?\n/).map((s) => s.trim()).filter(esPantalla);
    res.push({ sha, autor, fecha, titulo, mensaje, pantallas });
  }
  return res;
}

/**
 * El commit que trajo esta compuerta, visto desde la punta del rango. Lo anterior a él se hizo sin la regla y
 * no se le cobra: sin este corte, el CI nacería rojo por commits de otras sesiones que no podían saberla
 * (medido el 2026-12-07: `ci-green..main` traía uno de LE, de esa misma tarde). Se corta por TOPOLOGÍA, no
 * por fecha: dos commits del mismo segundo no empatan, y una rama vieja mezclada después no carga la regla.
 * Cuesta 100–190 ms.
 */
function corteDe(rango, cwd = RAIZ) {
  const punta = rango.includes('..') ? rango.split(/\.\.\.?/).pop() || 'HEAD' : rango;
  try {
    const intro = git(['log', '--diff-filter=A', '-1', '--format=%H', punta, '--', 'scripts/check-ficha-pantalla.js'], cwd).trim();
    if (!intro) return null;
    git(['rev-parse', '-q', '--verify', `${intro}^`], cwd); // ¿tiene padre? (si es raíz no hay qué cortar)
    return `^${intro}^`;
  } catch { return null; }
}

/**
 * Los commits de pantalla del rango, partidos en los que la regla cobra (`vigentes`, con su veredicto) y
 * cuántos quedaron ANTES de ella. Los anteriores se cuentan aparte para no afirmar «todos con su ficha» de
 * commits que no la traen y sólo no se les cobra.
 */
function revisar(rango, cwd = RAIZ) {
  const dePantalla = (c) => c.pantallas.length && !exento(c.titulo);
  const corte = corteDe(rango, cwd);
  const vigentes = commitsDe(corte ? [rango, corte] : [rango], cwd).filter(dePantalla)
    .map((c) => ({ ...c, ficha: fichaDe(c.mensaje) }));
  const anteriores = corte ? commitsDe([rango], cwd).filter(dePantalla).length - vigentes.length : 0;
  return { vigentes, anteriores, malos: vigentes.filter((c) => !c.ficha.ok) };
}

/** Los commits de pantalla del rango que NO traen ficha (desde que la regla existe). */
const sinFicha = (rango, cwd = RAIZ) => revisar(rango, cwd).malos;

function avisoDe(malos) {
  return malos.map((c) => `   · ${c.sha.slice(0, 9)} ${c.titulo.slice(0, 90)} (${c.autor})\n       ${c.ficha.motivo}\n` +
    c.pantallas.slice(0, 4).map((p) => `       ${p}`).join('\n') + (c.pantallas.length > 4 ? `\n       … y ${c.pantallas.length - 4} más` : '')).join('\n');
}

const COMO = `   Las preguntas de la skill diseno §0b, en el mensaje del commit (que exista; no se juzga; frenan de la 1 a la 5):

${PLANTILLA.split('\n').map((l) => '     ' + l).join('\n')}

   O, si el cambio no toca ninguna decisión de diseño, una línea con su motivo:
     Ficha de pantalla: no aplica — sólo corrige el tipo de una entrada, no cambia qué se ve`;

module.exports = { fichaDe, esPantalla, sinFicha, revisar, commitsDe, exento, PLANTILLA, COMO, avisoDe };

// ─────────────────────────────────────────────────────────────────────────────── modos de línea de comandos

function modoMensaje(archivo) {
  let mensaje;
  try { mensaje = fs.readFileSync(archivo, 'utf8'); } catch { return 0; } // sin mensaje legible no se inventa un rechazo
  for (const ref of ['MERGE_HEAD', 'REVERT_HEAD', 'CHERRY_PICK_HEAD']) {
    try { git(['rev-parse', '-q', '--verify', ref], process.cwd()); return 0; } catch { /* no hay */ }
  }
  const titulo = (mensaje.split(/\r?\n/).find((l) => l.trim() && !l.startsWith('#')) || '').trim();
  if (exento(titulo)) return 0;
  let staged = [];
  try { staged = git(['diff', '--cached', '--name-only', '--diff-filter=AMR'], process.cwd()).split(/\r?\n/).filter(Boolean); } catch { return 0; }
  const pantallas = staged.filter(esPantalla);
  if (!pantallas.length) return 0;
  const f = fichaDe(mensaje);
  if (f.ok) return 0;
  console.error(`
⛔ [EA.2.4] Este commit cambia una pantalla y su mensaje no trae la ficha (${f.motivo}):
${pantallas.slice(0, 5).map((p) => '     ' + p).join('\n')}${pantallas.length > 5 ? `\n     … y ${pantallas.length - 5} más` : ''}

${COMO}

   El commit NO se creó: vuelve a correrlo con la ficha en el mensaje.
`);
  return 1;
}

function modoRango(rango) {
  let r;
  try { r = revisar(rango); } catch (e) {
    console.error(`[ficha-pantalla] NO MEDIDO: el rango ${rango} no se pudo leer (${String(e.message).split('\n')[0]}).`);
    return 2;
  }
  const n = r.vigentes.length;
  const fuera = r.anteriores ? ` (${r.anteriores} de antes de la regla no se cobran)` : '';
  if (!r.malos.length) {
    console.log(n
      ? `[ficha-pantalla] ✅ ${n} commit(s) de pantalla en ${rango}, todos con su ficha${fuera}.`
      : `[ficha-pantalla] ✅ ningún commit de pantalla que cobrar en ${rango}${fuera}.`);
    return 0;
  }
  console.log(`[ficha-pantalla] ❌ ${r.malos.length} de ${n} commit(s) de pantalla en ${rango} sin ficha${fuera}:\n\n${avisoDe(r.malos)}\n\n${COMO}\n`);
  return 1;
}

function modoMedir(desde) {
  const cs = commitsDe([`--since=${desde}`, 'origin/main']).filter((c) => c.pantallas.length && !exento(c.titulo));
  const cuenta = { ficha: 0, 'no-aplica': 0, sin: 0 };
  const porAutor = {};
  for (const c of cs) {
    const t = fichaDe(c.mensaje).tipo || 'sin';
    cuenta[t]++;
    porAutor[c.autor] = porAutor[c.autor] || { ficha: 0, 'no-aplica': 0, sin: 0 };
    porAutor[c.autor][t]++;
  }
  console.log(`commits de pantalla en origin/main desde ${desde}: ${cs.length}`);
  console.log(`  con ficha: ${cuenta.ficha} · «no aplica» con motivo: ${cuenta['no-aplica']} · sin ficha: ${cuenta.sin}`);
  for (const [a, n] of Object.entries(porAutor).sort((x, y) => (y[1].sin + y[1].ficha) - (x[1].sin + x[1].ficha))) {
    console.log(`  ${a.padEnd(24)} ficha ${n.ficha} · no aplica ${n['no-aplica']} · sin ${n.sin}`);
  }
  return 0;
}

// ─────────────────────────────────────────────────────────────────────────────── prueba negativa

function autoPrueba() {
  const casos = [];
  const caso = (nombre, ok) => casos.push([nombre, !!ok]);

  // 1. El lector de la ficha
  const buena = 'feat([PQ.28]): la OC nueva arriba\n\nFicha de pantalla: /compras/oc-abiertas\n1. Ve, en orden: la OC que acaba de salir\n2. No ve: las internas cerradas\n3. Alcance: buscable por folio y proveedor\n4. Ligas: folio de la requisición en la fila\n5. Le toca: sí, el pago vive en Calendario\n';
  caso('la ficha completa pasa', fichaDe(buena).ok && fichaDe(buena).tipo === 'ficha');
  caso('con CRLF y numeración «1)» también pasa', fichaDe(buena.replace(/\n/g, '\r\n').replace(/\n(\d)\./g, '\n$1)')).ok);
  caso('sin etiqueta («3. buscable por folio») pasa', fichaDe(buena.replace('3. Alcance: buscable', '3. buscable')).ok);
  caso('le falta la 4 → no pasa, y lo dice', /faltan las respuestas 4/.test(fichaDe(buena.replace(/\n4\. .*/, '')).motivo) && !fichaDe(buena.replace(/\n4\. .*/, '')).ok);
  caso('una respuesta vacía no pasa', !fichaDe(buena.replace('No ve: las internas cerradas', 'No ve:')).ok);
  caso('la plantilla pegada sin llenar no pasa', !fichaDe('feat([X.1]): y\n\n' + PLANTILLA).ok);
  caso('sólo la pantalla llenada, respuestas de plantilla: no pasa', !fichaDe('x\n\n' + PLANTILLA.replace('/ruta/de/la/pantalla', '/compras/oc')).ok);
  caso('«no aplica» con motivo pasa como no-aplica', fichaDe('fix([UB.3]): z\n\nFicha de pantalla: no aplica — sólo corrige el tipo de una entrada').tipo === 'no-aplica');
  caso('«no aplica» pelón no pasa', !fichaDe('fix([UB.3]): z\n\nFicha de pantalla: no aplica').ok);
  caso('«no aplica — <por qué>» de plantilla no pasa', !fichaDe('fix([UB.3]): z\n\nFicha de pantalla: no aplica — <por qué>').ok);
  caso('sin renglón de ficha no pasa', fichaDe('feat([A.1]): pantalla nueva').motivo.includes('Ficha de pantalla:'));
  caso('una ficha en un comentario de git (#) no cuenta', !fichaDe('feat([A.1]): x\n# Ficha de pantalla: no aplica — esto es un comentario del editor').ok);
  caso('las respuestas de OTRA ficha no completan la primera', !fichaDe('x\n\nFicha de pantalla: /a\n1. Ve: algo útil\n\nFicha de pantalla: /b\n2. No ve: otra cosa\n3. Alcance: aaa\n4. Ligas: bbb\n5. Le toca: ccc').ok);

  // 2. Qué es una pantalla
  caso('un .component.ts de view es pantalla', esPantalla('apps/view/src/app/modules/compras/pages/compras-oc.component.ts'));
  caso('un .html de vendor es pantalla', esPantalla('apps/vendor/src/app/pages/ruta/ruta.component.html'));
  caso('un .component.spec.ts NO es pantalla', !esPantalla('apps/view/src/app/x/x.component.spec.ts'));
  caso('un servicio NO es pantalla', !esPantalla('apps/view/src/app/x/x.service.ts'));
  caso('index.html de la app NO es pantalla', !esPantalla('apps/view/src/index.html'));
  caso('un manual en assets NO es pantalla', !esPantalla('apps/view/src/assets/manuales/caja.html'));
  caso('apps/api NO es pantalla', !esPantalla('apps/api/src/app/x.component.ts'));
  caso('libs NO es pantalla', !esPantalla('libs/commercial/src/lib/x.component.ts'));
  caso('Revert y Merge están exentos; feat no', exento('Revert "feat([A]): x"') && exento('Merge branch main') && !exento('feat([A]): Revert'));

  // 3. Contra git de verdad: rango y hook commit-msg con `git commit -- <rutas>` (índice temporal)
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ficha-pantalla-'));
  let gitOk = true;
  try {
    const g = (...a) => git(a, dir);
    g('init', '-q', '-b', 'main');
    g('config', 'user.email', 'prueba@local'); g('config', 'user.name', 'prueba'); g('config', 'commit.gpgsign', 'false');
    const escribir = (rel, txt) => { fs.mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true }); fs.writeFileSync(path.join(dir, rel), txt); };
    const comp = 'apps/view/src/app/m/a.component.ts';
    escribir('README.md', 'x\n'); g('add', 'README.md'); g('commit', '-q', '-m', 'raiz');
    const base = g('rev-parse', 'HEAD').trim();
    escribir(comp, '// 1\n'); g('add', comp); g('commit', '-q', '-m', buena);
    escribir(comp, '// 2\n'); g('add', comp); g('commit', '-q', '-m', 'fix([A.2]): sin ficha');
    escribir('apps/view/src/app/m/a.component.spec.ts', '// s\n'); g('add', '.'); g('commit', '-q', '-m', 'test([A.3]): sólo el spec');
    escribir(comp, '// 3\n'); g('add', comp); g('commit', '-q', '-m', 'fix([A.4]): z\n\nFicha de pantalla: no aplica — sólo cambia un comentario del archivo');
    const c = 'apps/view/src/app/m/c.component.ts';
    escribir(c, '// c1\n'); g('add', c); g('commit', '-q', '-m', buena);
    escribir(c, '// c2\n'); g('add', c); g('commit', '-q', '-m', buena);
    g('revert', '--no-edit', 'HEAD'); // modifica una pantalla con título Revert "…": exento
    const malos = sinFicha(`${base}..HEAD`, dir);
    caso('en el rango, sólo el commit sin ficha queda marcado', malos.length === 1 && malos[0].titulo === 'fix([A.2]): sin ficha');
    caso('y nombra su pantalla', malos[0] && malos[0].pantallas.includes(comp));

    // El hook real del repo, copiado con sus dos scripts (el hook los busca en la raíz del repo).
    fs.mkdirSync(path.join(dir, '.githooks'), { recursive: true });
    fs.copyFileSync(path.join(RAIZ, '.githooks', 'commit-msg'), path.join(dir, '.githooks', 'commit-msg'));
    fs.chmodSync(path.join(dir, '.githooks', 'commit-msg'), 0o755); // en Linux (CI) un hook sin +x no corre
    fs.mkdirSync(path.join(dir, 'scripts'), { recursive: true });
    for (const s of ['check-commit-codigo.js', 'check-ficha-pantalla.js']) fs.copyFileSync(path.join(RAIZ, 'scripts', s), path.join(dir, 'scripts', s));
    g('config', 'core.hooksPath', '.githooks');
    const commitea = (msg, ...rutas) => {
      fs.writeFileSync(path.join(dir, '.msg'), msg);
      try { g('commit', '-q', '-F', '.msg', '--', ...rutas); return true; } catch { return false; }
    };
    const otra = 'apps/view/src/app/m/b.component.ts';
    escribir(comp, '// 4\n'); escribir(otra, '// b\n'); escribir('docs/x.md', 'd\n');
    // ⚠️ Una pantalla AJENA ya en el índice real, y el .md también (`git commit -- <ruta>` exige que git la
    // conozca). Medido: el hook recibe GIT_INDEX_FILE=.git/next-index-*.lock, con HEAD + sólo las rutas pedidas.
    g('add', otra, 'docs/x.md');
    caso('hook: pantalla sin ficha → el commit NO se crea', !commitea('fix([A.5]): sin ficha', comp));
    caso('hook: la misma pantalla con ficha → se crea', commitea(buena, comp));
    caso('hook: sólo un .md por pathspec, con una pantalla ajena en el índice → se crea (lee el índice del commit)', commitea('docs([A.6]): nota', 'docs/x.md'));
    caso('hook: sin código de tarjeta sigue frenando (no se perdió [CAMBIOS.1])', !commitea('sin codigo\n\nFicha de pantalla: no aplica — sólo un comentario del archivo', otra));

    // El corte: lo anterior al commit que trajo la compuerta no se cobra; lo posterior, sí (aunque evada el hook).
    // (con rutas: `b.component.ts` sigue en el índice real desde el caso anterior)
    g('add', 'scripts/check-ficha-pantalla.js'); g('commit', '-q', '--no-verify', '-m', 'chore([EA.2.4]): llega la compuerta', '--', 'scripts/check-ficha-pantalla.js');
    caso('corte: tras llegar la compuerta, el «sin ficha» de antes ya no se cobra', sinFicha(`${base}..HEAD`, dir).length === 0);
    const rc = revisar(`${base}..HEAD`, dir);
    caso('corte: los de antes se CUENTAN aparte, no se dan por «con ficha»', rc.vigentes.length === 0 && rc.anteriores >= 5);
    escribir(comp, '// 6\n'); g('add', comp); g('commit', '-q', '--no-verify', '-m', 'fix([A.7]): evade el hook', '--', comp);
    const tras = sinFicha(`${base}..HEAD`, dir);
    caso('corte: el commit posterior que evade el hook (--no-verify) sí se cobra', tras.length === 1 && tras[0].titulo === 'fix([A.7]): evade el hook');
  } catch (e) {
    gitOk = false;
    caso(`el repo git temporal corrió (${String(e.message).split('\n')[0]})`, false);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }

  for (const [n, ok] of casos) if (!ok) console.log(`✗ ${n}`);
  const fallas = casos.filter(([, ok]) => !ok).length;
  console.log(fallas
    ? `[ficha-pantalla:self] ✗ ${fallas} de ${casos.length} caso(s) fallaron`
    : `[ficha-pantalla:self] ✅ ${casos.length} casos${gitOk ? ' (9 contra un repo git temporal, con el hook commit-msg real)' : ''}.`);
  return fallas ? 1 : 0;
}

if (require.main === module) {
  const a = process.argv.slice(2);
  const tras = (f) => a[a.indexOf(f) + 1];
  let codigo;
  if (a.includes('--self-test') || a.includes('--self')) codigo = autoPrueba();
  else if (a.includes('--mensaje')) codigo = modoMensaje(tras('--mensaje'));
  else if (a.includes('--medir')) codigo = modoMedir(tras('--medir') || '2026-10-29');
  else if (a.includes('--rango')) codigo = modoRango(tras('--rango'));
  else codigo = modoRango('origin/main..HEAD');
  process.exit(codigo);
}
