// [PAS.1] Las pruebas de las reglas del agente: `node --test` desde ops/agente. Cada candado con su
// prueba negativa (ley 16): lo que debe negarse se intenta y se mira que se niegue.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  PERMITIDAS, decidir, dentroDe, envolverConsulta, formatearFilas, autorizado, rutasDe,
} from './reglas.mjs';

const RAICES = ['/repo', '/memoria'];

test('lo permitido es exactamente leer, buscar y consultar', () => {
  assert.deepEqual([...PERMITIDAS].sort(), ['Glob', 'Grep', 'Read', 'mcp__suite__consultar_prod'].sort());
});

test('dentro del repo y de la memoria, sí', () => {
  assert.equal(decidir(RAICES, 'Read', { file_path: '/repo/CLAUDE.md' }), null);
  assert.equal(decidir(RAICES, 'Read', { file_path: 'docs/GOTCHAS.md' }), null);
  assert.equal(decidir(RAICES, 'Read', { file_path: '/memoria/MEMORY.md' }), null);
  assert.equal(decidir(RAICES, 'Grep', { pattern: 'tenant_id', path: 'libs' }), null);
  assert.equal(decidir(RAICES, 'Glob', { pattern: '**/*.md' }), null);
  assert.equal(decidir(RAICES, 'mcp__suite__consultar_prod', { sql: 'select 1' }), null);
});

test('NEGATIVA: escribir, correr comandos o salir a internet se niega', () => {
  for (const h of ['Bash', 'Edit', 'Write', 'MultiEdit', 'NotebookEdit', 'WebFetch', 'WebSearch', 'Task', 'Skill']) {
    assert.match(decidir(RAICES, h, {}), /no está permitida/, h);
  }
});

test('NEGATIVA: leer fuera del repo se niega, también con trucos de ruta', () => {
  assert.match(decidir(RAICES, 'Read', { file_path: '/proc/self/environ' }), /Fuera/);
  assert.match(decidir(RAICES, 'Read', { file_path: '../../proc/1/environ' }), /Fuera/);
  assert.match(decidir(RAICES, 'Read', { file_path: '/repo/../etc/passwd' }), /Fuera/);
  assert.match(decidir(RAICES, 'Read', { file_path: '/repositorio-falso/x' }), /Fuera/);
  assert.match(decidir(RAICES, 'Grep', { pattern: 'PASSWORD', path: '/proc' }), /Fuera/);
  assert.match(decidir(RAICES, 'Glob', { pattern: '/proc/**' }), /Fuera/);
  assert.match(decidir(RAICES, 'Glob', { pattern: '../../etc/*' }), /Fuera/);
  assert.match(decidir(RAICES, 'Glob', { pattern: '*', path: '/home' }), /Fuera/);
});

test('NEGATIVA: un .env no se lee ni dentro del repo', () => {
  assert.match(decidir(RAICES, 'Read', { file_path: '/repo/.env' }), /secretos/);
  assert.match(decidir(RAICES, 'Read', { file_path: '/repo/apps/api/.env.local' }), /secretos/);
  assert.equal(decidir(RAICES, 'Read', { file_path: '/repo/.env.dev.example' }) !== null, true);
});

test('rutasDe y dentroDe', () => {
  assert.deepEqual(rutasDe('Glob', { pattern: 'docs/**/*.md' }), ['docs/']);
  assert.equal(dentroDe(RAICES, '/repo'), true);
  assert.equal(dentroDe(RAICES, '/repox'), false);
});

test('la consulta va sola, envuelta y con tope de filas', () => {
  assert.equal(envolverConsulta('select 1;', 200), 'SELECT * FROM (\nselect 1\n) AS consulta LIMIT 201');
  assert.match(envolverConsulta('select 1 -- comentario'), /comentario\n\) AS consulta/);
  assert.throws(() => envolverConsulta(''), /vacía/);
  assert.throws(() => envolverConsulta('select 1; delete from commercial.orders'), /Una sola consulta/);
});

test('el corte de filas se declara, nunca se presenta como el total', () => {
  const filas = Array.from({ length: 5 }, (_, i) => ({ i }));
  assert.match(formatearFilas(filas, 3), /MÁS de 3 filas/);
  assert.match(formatearFilas(filas.slice(0, 2), 3), /2 fila\(s\), completas/);
  assert.match(formatearFilas([{ x: 10n }], 3), /"10"/);
  assert.match(formatearFilas([{ x: 'a'.repeat(100) }], 3, 20), /se cortó/);
});

test('NEGATIVA: sin el token correcto no se entra', () => {
  assert.equal(autorizado('Bearer abc', 'abc'), true);
  assert.equal(autorizado('Bearer abd', 'abc'), false);
  assert.equal(autorizado('abc', 'abc'), false);
  assert.equal(autorizado(undefined, 'abc'), false);
  assert.equal(autorizado('Bearer ', ''), false);
});
