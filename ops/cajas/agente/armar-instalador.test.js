'use strict';
/**
 * `[PDV.AGT]` R3 — El armador del instalador no deja pasar un `node.exe` que no sea el publicado por nodejs.org.
 * Corre en el CI, sin red: las huellas son de mentira, el formato es el de SHASUMS256.txt.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const { huellaPublicada, revisarNode } = require('./armar-instalador.js');

const bueno = Buffer.from('soy node.exe');
const h = crypto.createHash('sha256').update(bueno).digest('hex');
const SHASUMS = [
  `${'a'.repeat(64)}  win-x64/node.lib`,
  `${h}  win-x64/node.exe`,
  `${'b'.repeat(64)}  win-arm64/node.exe`,
  '',
].join('\n');

test('toma la huella de win-x64/node.exe, no la de su vecino de otro procesador', () => {
  assert.equal(huellaPublicada(SHASUMS, 'win-x64/node.exe'), h);
  assert.equal(huellaPublicada(SHASUMS, 'win-arm64/node.exe'), 'b'.repeat(64));
  assert.equal(huellaPublicada(SHASUMS, 'win-x86/node.exe'), null);
});

test('el node.exe publicado pasa (control); uno alterado no pasa y dice por qué', () => {
  assert.equal(revisarNode(bueno, SHASUMS), null);
  const malo = revisarNode(Buffer.from('soy node.exe con algo más'), SHASUMS);
  assert.match(malo, /no coincide/);
});

test('sin huella publicada no se arma (no se confía a ciegas)', () => {
  assert.match(revisarNode(bueno, `${'c'.repeat(64)}  win-x64/node.lib\n`), /no publica/);
});
