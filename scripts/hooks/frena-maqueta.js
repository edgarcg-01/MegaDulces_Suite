#!/usr/bin/env node
/**
 * Hook PreToolUse `[EA.2.11]` — una maqueta de la suite no se sube sin su ficha de ocho preguntas ni sin que un
 * agente nuevo haya visto sus capturas.
 *
 * ⭐ POR QUÉ EXISTE (2026-12-31, Edgar: «sí, que frene las maquetas sin ficha ni revisión»). El aviso de
 * `recuerda-diseno.js` recuerda y no obliga. Medido ese día: en 5 de las 11 sesiones que subieron algo la última
 * semana, ningún agente vio una captura antes de enseñarla.
 *
 * Qué pide: un `ficha.md` en la carpeta de la maqueta (o hasta dos arriba), con las ocho respuestas y su renglón
 * «Revisión:»; y que en la conversación conste un agente al que se le dieron capturas. La ficha vive junto a la
 * maqueta para que valga también en la siguiente subida, en otra sesión o después de compactar.
 *
 * Qué es una maqueta: un lienzo de diseño (`*.dc.html`) o una página que dice de sí misma que es una maqueta, un
 * prototipo o «cómo quedaría». Medido contra las subidas reales de dos semanas: manuales, reportes y capacitaciones
 * no usan esas palabras. Lo que no es una maqueta pasa sin que se le pida nada.
 *
 * ⚠️ Salida declarada, la misma del commit: `Ficha de pantalla: no aplica — <por qué>` en ese `ficha.md`.
 * ⚠️ Lo que NO ve: una maqueta que nunca se nombra como tal; si la revisión fue de ESTA maqueta o de otra de la misma
 *    sesión (el renglón «Revisión:» sí es por carpeta); los retoques con `edit_version`; y lo que se dibuja en Stitch.
 * ⚠️ Verifica que la ficha exista, no que sea buena. Si el candado falla o no entiende la entrada, deja pasar.
 * La prueba negativa: `npm run hooks:frena-maqueta:self`.
 */
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const { fichaDe } = require('../check-ficha-pantalla.js');

const PREGUNTAS = 8;
const SUBEN = /^(mcp__claude-artifacts__)?(publish_files|publish_version|create_from_type)$/;
const SE_NOMBRA = /\b(maquetas?|prototipos?|mock-?ups?|wireframes?)\b/i;
const PROPONE = /c[oó]mo (quedar[ií]an?|deber[ií]an? (ser|quedar|verse))|redise[nñ]|hoy y la propuesta|\binterfaces de\b/i;
const CAPTURA = /captura|screenshot|pantallazo|\.(png|jpe?g|webp)\b/i;

/** `/c/x` → `C:/x`: Git Bash escribe así las rutas y Node en Windows no las abre. */
const ruta = (p) => String(p || '').replace(/^\/([a-z])\//i, (_, d) => `${d.toUpperCase()}:/`);

/** Junta lo que trae la subida, venga de la herramienta nativa o de la de MCP. `null` si no sube nada. */
function subida(entrada) {
  const nombre = entrada?.tool_name;
  const datos = entrada?.tool_input || {};
  const mcp = datos.mcp_call;
  const real = mcp?.tool_name || nombre;
  const d = { ...datos, ...(mcp?.tool_input || {}) };
  if (real === 'Artifact') {
    if (datos.action && !/^(publish|create|update)/.test(datos.action)) return null;
  } else if (!SUBEN.test(String(real || ''))) return null;
  let files = d.files;
  if (typeof files === 'string') {
    try { files = JSON.parse(files); } catch { files = [files]; }
  }
  const lista = (Array.isArray(files) ? files : []).map((f) => (typeof f === 'string' ? { path: f } : f || {}));
  if (d.file_path) lista.push({ path: d.file_path });
  const raiz = d.root ? ruta(d.root) : '';
  const archivos = lista.map((f) => ({ as: String(f.as || f.path || ''), path: f.path ? (raiz && !path.isAbsolute(ruta(f.path)) ? path.join(raiz, f.path) : ruta(f.path)) : '' }));
  return { titulo: `${d.title || ''} ${d.artifact_title || ''}`, contenido: String(d.content || ''), archivos };
}

function leer(p) {
  try { return fs.readFileSync(p, 'utf8'); } catch { return ''; }
}

/** ¿Lo que se sube es una maqueta? Lienzo de diseño, o una página que lo dice en su título, su encabezado o su texto. */
function esMaqueta(s) {
  if (s.archivos.some((a) => /\.dc\.html$/i.test(a.as) || /\.dc\.html$/i.test(a.path))) return true;
  const paginas = s.archivos.filter((a) => /\.html?$/i.test(a.path || a.as)).map((a) => leer(a.path));
  if (s.contenido) paginas.push(s.contenido);
  if (!paginas.length) return false;
  if (SE_NOMBRA.test(s.titulo) || PROPONE.test(s.titulo)) return true;
  return paginas.some((h) => {
    const cabeza = [/<title[^>]*>([\s\S]*?)<\/title>/i, /<h1[^>]*>([\s\S]*?)<\/h1>/i].map((r) => (h.match(r) || [])[1] || '').join(' ');
    return SE_NOMBRA.test(h) || PROPONE.test(cabeza.replace(/<[^>]+>/g, ''));
  });
}

/** El `ficha.md` más cercano: la carpeta de lo que se sube y hasta dos arriba (un lienzo vive en `root/project/`). */
function buscaFicha(s) {
  const vistas = new Set();
  for (const a of s.archivos) {
    let dir = a.path ? path.dirname(a.path) : '';
    for (let n = 0; dir && n < 3; n++, dir = path.dirname(dir)) {
      if (vistas.has(dir)) continue;
      vistas.add(dir);
      const f = path.join(dir, 'ficha.md');
      if (fs.existsSync(f)) return { archivo: f, texto: leer(f) };
    }
  }
  return null;
}

/** Qué le falta a la ficha. Acepta la escrita como lista, en negritas o como tabla. */
function faltaEnFicha(texto) {
  const limpio = String(texto).split(/\r?\n/).map((l) => l.replace(/\*\*|`/g, '').replace(/^[\s|>#*-]+/, '')).join('\n');
  const f = fichaDe(limpio, PREGUNTAS);
  if (f.tipo === 'no-aplica') return { exenta: true, falta: [] };
  const falta = f.ok ? [] : [`la ficha: ${f.motivo}`];
  const rev = (limpio.match(/^revisi[oó]n\s*[:|]\s*(.+)$/im) || [])[1] || '';
  if (rev.trim().length < 20 || /^<[^>]*>$/.test(rev.trim())) falta.push('el renglón «Revisión:», con quién vio sólo las capturas, qué no entendió y qué corregiste');
  return { exenta: false, falta };
}

/**
 * ¿En la conversación consta un agente al que se le dieron capturas? `null` si no se pudo leer (no se acusa sin medir).
 * Lee la cola del archivo: las conversaciones pasan de 300 MB. Medido: 170 ms la más larga.
 */
function huboRevision(transcript, tope = 80e6) {
  let fd;
  try {
    fd = fs.openSync(ruta(transcript), 'r');
    const total = fs.fstatSync(fd).size;
    const n = Math.min(total, tope);
    const b = Buffer.alloc(n);
    fs.readSync(fd, b, 0, n, total - n);
    for (const nombre of ['"name":"Agent"', '"name":"Task"']) {
      for (let i = b.lastIndexOf(nombre); i >= 0; i = i > 0 ? b.lastIndexOf(nombre, i - 1) : -1) {
        const ini = b.lastIndexOf(10, i) + 1;
        const fin = b.indexOf(10, i);
        let j;
        try { j = JSON.parse(b.toString('utf8', ini, fin < 0 ? n : fin)); } catch { continue; }
        const usos = Array.isArray(j?.message?.content) ? j.message.content : [];
        if (usos.some((u) => u.type === 'tool_use' && /^(Agent|Task)$/.test(u.name) && CAPTURA.test(`${u.input?.description || ''} ${u.input?.prompt || ''}`))) return true;
      }
    }
    return false;
  } catch {
    return null;
  } finally {
    if (fd !== undefined) fs.closeSync(fd);
  }
}

const COMO = (dir) =>
  (dir ? '' : 'Guárdala en una carpeta y súbela con publish_files: con el contenido en línea no hay dónde buscar su ficha.\n') +
  `Escribe ${path.join(dir || '<carpeta de la maqueta>', 'ficha.md')} (no se sube) y vuelve a intentarlo:\n\n` +
  'Ficha de pantalla: <qué recorrido o pantalla es>\n' +
  '1. Ve, en orden: <…>\n2. No ve: <…>\n3. Alcance: <…>\n4. Ligas: <…>\n5. Le toca: <…>\n' +
  '6. Sigue: <quién continúa y cómo se entera>\n7. Distinto: <qué puede salir distinto y su salida>\n8. Mejora: <qué número, y cuánto vale hoy>\n' +
  'Revisión: <quién vio sólo las capturas, qué no entendió y qué corregiste>\n\n' +
  'La revisión la hace un agente nuevo (herramienta Agent): dale sólo las rutas de las capturas, sin explicarle, y que diga qué es, qué haría, qué no entiende, qué no cuadra y cuánto tiene que leer.\n' +
  'Contéstala de verdad: es para que la maqueta no llegue a Edgar con esos errores. Si no es una maqueta de la suite: «Ficha de pantalla: no aplica — <por qué>». No la subas por otra herramienta para saltarte esto.';

/** La decisión entera, en un lugar, para que la prueba negativa ejerza la misma función. `null` = pasa. */
function decidir(entrada) {
  const s = subida(entrada);
  if (!s || !esMaqueta(s)) return null;
  const dir = s.archivos.map((a) => a.path && path.dirname(a.path)).find(Boolean);
  const ficha = buscaFicha(s);
  let falta;
  if (!ficha) falta = ['su ficha de ocho preguntas'];
  else {
    const r = faltaEnFicha(ficha.texto);
    if (r.exenta) return null;
    falta = r.falta;
  }
  if (huboRevision(entrada?.transcript_path) === false) falta.push('que un agente nuevo vea las capturas (no consta ninguno en esta conversación)');
  if (!falta.length) return null;
  return {
    hookSpecificOutput: {
      hookEventName: 'PreToolUse',
      permissionDecision: 'deny',
      permissionDecisionReason: `⛔ Esta maqueta no se sube todavía (Edgar, 2026-12-31). Le falta:\n${falta.map((x) => `- ${x}`).join('\n')}\n\n${COMO(dir)}`,
    },
  };
}

function selfTest() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'frena-maqueta-'));
  const pon = (r, c) => { const p = path.join(dir, r); fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, c); return p; };
  const buena = ['Ficha de pantalla: recorrido del pedido', '1. Ve, en orden: lo que pidió y cuánto cuesta', '2. No ve: folios internos', '3. Alcance: un clic', '4. Ligas: requisición y orden', '5. Le toca: sí, a Compras', '6. Sigue: el proveedor, por correo', '7. Distinto: no se envió; se reintenta aquí', '8. Mejora: de 7 clics a 4', 'Revisión: un agente nuevo no entendió «regresar a pedir»; se cambió a «Hacer otro pedido»'].join('\n');
  const conv = (n, usos) => pon(n, usos.map((u) => JSON.stringify({ type: 'assistant', message: { content: [{ type: 'tool_use', ...u }] } })).join('\n') + '\n');
  const reviso = conv('si.jsonl', [{ name: 'Bash', input: { command: 'ls' } }, { name: 'Agent', input: { description: 'Ojos nuevos', prompt: 'Mira sólo C:/x/1.png y di qué es' } }]);
  const noReviso = conv('no.jsonl', [{ name: 'Agent', input: { description: 'Buscar', prompt: 'Lee el servicio de compras' } }, { name: 'Bash', input: { command: 'echo "\\"name\\":\\"Agent\\"" 1.png' } }]);
  // la forma en que llegan de verdad: todas se llaman «Artifact» y lo suyo viene en mcp_call
  const sube = (files, t = reviso, extra = {}) => ({ hook_event_name: 'PreToolUse', tool_name: 'Artifact', transcript_path: t, tool_input: { action: 'publish', mcp_call: { tool_name: 'mcp__claude-artifacts__publish_files', tool_input: { files, ...extra } } } });
  const lienzo = (n, ficha) => { if (ficha) pon(n + '/ficha.md', ficha); return [{ as: 'project/Main.dc.html', path: pon(n + '/root/project/Main.dc.html', '<div>hola</div>') }]; };
  const pagina = (n, html, ficha) => { if (ficha) pon(n + '/ficha.md', ficha); return [{ as: 'index.html', path: pon(n + '/index.html', html) }]; };
  const maq = '<title>Vales</title><h1>Vales</h1><p>Maqueta con datos inventados</p>';
  const casos = [
    // lo que frena
    ['lienzo sin ficha', sube(lienzo('a1')), /ficha de ocho preguntas/],
    ['página que se dice maqueta, sin ficha', sube(pagina('a2', maq)), /ficha de ocho preguntas/],
    ['título «cómo debería quedar»', sube(pagina('a3', '<h1>x</h1>'), reviso, { title: 'Equivalencias: cómo debería quedar' }), /ficha/],
    ['le falta la 8', sube(lienzo('a4', buena.replace(/\n8\. .*/, ''))), /faltan las respuestas 8/],
    ['la 7 está sin llenar', sube(lienzo('a5', buena.replace(/7\. .*/, '7. Distinto: <qué puede salir distinto>'))), /respuestas 7 están vacías/],
    ['ficha sin su renglón de revisión', sube(lienzo('a6', buena.replace(/\nRevisión.*/, ''))), /«Revisión:»/],
    ['revisión de dos palabras', sube(lienzo('a7', buena.replace(/Revisión: .*/, 'Revisión: ya quedó'))), /«Revisión:»/],
    ['dice que la revisaron y no consta un agente', sube(lienzo('a8', buena), noReviso), /no consta ninguno/],
    ['«no aplica» sin motivo', sube(lienzo('a9', 'Ficha de pantalla: no aplica')), /ficha/],
    ['por la herramienta nativa', { tool_name: 'Artifact', transcript_path: reviso, tool_input: { file_path: pagina('a10', maq)[0].path } }, /ficha/],
    ['con el contenido en línea', { tool_name: 'mcp__claude-artifacts__publish_version', transcript_path: reviso, tool_input: { title: 'x', content: maq } }, /ficha/],
    // lo que pasa
    ['lienzo con todo', sube(lienzo('b1', buena)), null],
    ['con todo, escrita como tabla y en negritas', sube(lienzo('b2', '## ' + buena.replace(/^(\d)\. ([^:\n]+): (.*)$/gm, '| **$1. $2** | $3 |'))), null],
    ['con todo y CRLF', sube(lienzo('b3', buena.replace(/\n/g, '\r\n'))), null],
    ['no aplica, con motivo', sube(lienzo('b4', 'Ficha de pantalla: no aplica — es el cartel de la posada')), null],
    ['un manual con botones', sube(pagina('b5', '<title>Manual del contador</title><h1>Manual</h1><button>Abrir</button><input>')), null],
    ['un reporte de cómo quedaron las pantallas', sube(pagina('b6', '<h1>Crédito — cómo quedaron las pantallas</h1><img>')), null],
    ['crear el lienzo vacío', { tool_name: 'Artifact', transcript_path: noReviso, tool_input: { action: 'publish', mcp_call: { tool_name: 'mcp__claude-artifacts__create_from_type', tool_input: { slug: 'x', title: 'Maqueta de bandeja' } } } }, null],
    ['leer una maqueta', { tool_name: 'Artifact', transcript_path: noReviso, tool_input: { action: 'read', mcp_call: { tool_name: 'mcp__claude-artifacts__read_file', tool_input: { title: 'maqueta' } } } }, null],
    ['un retoque con edit_version', { tool_name: 'Artifact', transcript_path: noReviso, tool_input: { action: 'publish', mcp_call: { tool_name: 'mcp__claude-artifacts__edit_version', tool_input: { slug: 'x', edits: [] } } } }, null],
    ['un retoque que trae texto de maqueta', { tool_name: 'Artifact', transcript_path: noReviso, tool_input: { action: 'publish', mcp_call: { tool_name: 'mcp__claude-artifacts__edit_version', tool_input: { title: 'maqueta', content: maq } } } }, null],
    ['la nativa, al leer', { tool_name: 'Artifact', transcript_path: noReviso, tool_input: { action: 'read', file_path: pagina('b8', maq)[0].path } }, null],
    ['no se pudo leer la conversación: no se acusa', sube(lienzo('b7', buena), path.join(dir, 'no-existe.jsonl')), null],
    ['otra herramienta', { tool_name: 'Bash', tool_input: { command: 'echo maqueta' } }, null],
    ['entrada vacía', {}, null],
  ];
  let ok = true;
  for (const [nom, e, espera] of casos) {
    const r = decidir(e);
    const motivo = r ? r.hookSpecificOutput.permissionDecisionReason.split('Escribe ')[0] : '';
    const bien = espera ? !!r && r.hookSpecificOutput.permissionDecision === 'deny' && espera.test(motivo) : r === null;
    ok = ok && bien;
    console.log(`  ${bien ? '✔' : '✖'} ${nom.padEnd(46)} -> ${r ? 'frena' : 'pasa'}`);
  }
  fs.rmSync(dir, { recursive: true, force: true });
  console.log(ok ? `\n  ✔ ${casos.length} casos: frena la maqueta incompleta y deja pasar lo demás` : '\n  ✖ CONTROL fallido');
  process.exit(ok ? 0 : 1);
}

if (require.main === module) {
  if (process.argv.includes('--self-test')) selfTest();
  let crudo = '';
  process.stdin.on('data', (d) => (crudo += d));
  process.stdin.on('end', () => {
    try {
      const r = decidir(JSON.parse(crudo || '{}'));
      if (r) process.stdout.write(JSON.stringify(r));
    } catch {
      /* un candado roto no detiene el trabajo de nadie: deja pasar */
    }
    process.exit(0);
  });
}

module.exports = { decidir, esMaqueta, faltaEnFicha, huboRevision, subida };
