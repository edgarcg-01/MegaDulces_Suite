#!/usr/bin/env node
/**
 * `[EA.2.9]` — Las skills que viven en `.agents/skills/` (versionadas) se enlazan en `.claude/skills/`, que es de
 * donde Claude Code las carga. Corre dentro de `npm run hooks:install`, que ya es obligatorio por máquina.
 *
 * ⭐ POR QUÉ EXISTE (2026-12-07). `modern-web-guidance` está en git desde el 2026-11-18 (`.agents/skills/`, 211
 * archivos), pero el enlace que la vuelve skill se creó a mano en UNA máquina y no está en git. Resultado: la
 * skill `context7` la declara obligatoria y en las máquinas de los otros devs no existe. No se versiona el
 * enlace en sí porque en Windows `core.symlinks` es `false` y llegaría como un archivo de texto con una ruta.
 *
 * Sólo enlaza las carpetas de `.agents/skills/` que tienen un `SKILL.md` VERSIONADO: las demás de esa carpeta son
 * skills genéricas locales que `diseno` reemplaza a propósito. Si el enlace o la carpeta ya existen, no los toca.
 * En Windows crea una «junction» (no pide permisos de administrador); en lo demás, un enlace relativo.
 *
 * ⚠️ Una junction se borra con `cmd /c rmdir <ruta>`, nunca con un borrado recursivo: ése entraría al destino.
 *
 * Uso: node scripts/instalar-skills.js            · --self-test (prueba negativa en una carpeta temporal)
 */
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');

/** Las skills versionadas de `.agents/skills/` (las que tienen SKILL.md en git). */
function versionadas(raiz) {
  let salida = '';
  try {
    salida = execFileSync('git', ['ls-files', '.agents/skills'], { cwd: raiz, encoding: 'utf8' });
  } catch {
    return null; // sin git no se puede saber cuáles están versionadas: no se adivina
  }
  return [...new Set(salida.split('\n').map((l) => l.match(/^\.agents\/skills\/([^/]+)\/SKILL\.md$/)?.[1]).filter(Boolean))];
}

/** Enlaza cada skill; devuelve qué hizo con cada una. La decisión entera vive aquí para que la prueba la ejerza. */
function instalar(raiz, nombres) {
  const hecho = [];
  for (const n of nombres) {
    const destino = path.join(raiz, '.agents', 'skills', n);
    const enlace = path.join(raiz, '.claude', 'skills', n);
    if (!fs.existsSync(path.join(destino, 'SKILL.md'))) { hecho.push([n, 'sin SKILL.md en .agents: no se enlaza']); continue; }
    let existe = false;
    try { fs.lstatSync(enlace); existe = true; } catch { /* no existe */ }
    if (existe) { hecho.push([n, fs.existsSync(path.join(enlace, 'SKILL.md')) ? 'ya estaba' : 'EXISTE pero no lleva a una skill: revísalo a mano']); continue; }
    fs.mkdirSync(path.dirname(enlace), { recursive: true });
    if (process.platform === 'win32') fs.symlinkSync(destino, enlace, 'junction');
    else fs.symlinkSync(path.relative(path.dirname(enlace), destino), enlace, 'dir');
    hecho.push([n, 'enlazada']);
  }
  return hecho;
}

function selfTest() {
  const raiz = fs.mkdtempSync(path.join(os.tmpdir(), 'instalar-skills-'));
  const skill = path.join(raiz, '.agents', 'skills', 'a');
  fs.mkdirSync(skill, { recursive: true });
  fs.writeFileSync(path.join(skill, 'SKILL.md'), '---\nname: a\n---\n');
  fs.mkdirSync(path.join(raiz, '.agents', 'skills', 'sin-skill'), { recursive: true });
  fs.mkdirSync(path.join(raiz, '.claude', 'skills', 'propia'), { recursive: true });
  fs.writeFileSync(path.join(raiz, '.claude', 'skills', 'propia', 'SKILL.md'), 'mia');
  const r1 = Object.fromEntries(instalar(raiz, ['a', 'sin-skill']));
  const leida = fs.existsSync(path.join(raiz, '.claude', 'skills', 'a', 'SKILL.md'));
  const r2 = Object.fromEntries(instalar(raiz, ['a']));
  const casos = [
    ['enlaza la versionada', r1.a === 'enlazada' && leida],
    ['no enlaza sin SKILL.md', /no se enlaza/.test(r1['sin-skill']) && !fs.existsSync(path.join(raiz, '.claude', 'skills', 'sin-skill'))],
    ['la segunda vez no toca nada', r2.a === 'ya estaba'],
    ['no pisa una carpeta propia', fs.readFileSync(path.join(raiz, '.claude', 'skills', 'propia', 'SKILL.md'), 'utf8') === 'mia'],
  ];
  // ⚠️ Se quita el enlace ANTES de borrar la carpeta temporal: un borrado recursivo entraría por él.
  try { fs.unlinkSync(path.join(raiz, '.claude', 'skills', 'a')); } catch { try { fs.rmdirSync(path.join(raiz, '.claude', 'skills', 'a')); } catch { /* */ } }
  fs.rmSync(raiz, { recursive: true, force: true });
  let ok = true;
  for (const [nom, bien] of casos) { ok = ok && bien; console.log(`  ${bien ? '✔' : '✖'} ${nom}`); }
  const reales = versionadas(path.resolve(__dirname, '..'));
  const mwg = !!reales && reales.includes('modern-web-guidance');
  console.log(`  ${mwg ? '✔' : '✖'} en este repo, modern-web-guidance está entre las versionadas (${(reales || []).join(', ') || 'ninguna'})`);
  ok = ok && mwg;
  console.log(ok ? '\n  ✔ enlaza sólo lo versionado y no pisa nada' : '\n  ✖ CONTROL fallido');
  process.exit(ok ? 0 : 1);
}

if (require.main === module) {
  if (process.argv.includes('--self-test')) selfTest();
  const raiz = path.resolve(__dirname, '..');
  const nombres = versionadas(raiz);
  if (!nombres) { console.log('  ⓘ skills de .agents NO ENLAZADAS: no se pudo leer git aquí'); process.exit(0); }
  for (const [n, que] of instalar(raiz, nombres)) console.log(`  ✓ skill ${n}: ${que}`);
}

module.exports = { versionadas, instalar };
