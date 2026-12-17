#!/usr/bin/env node
'use strict';
/**
 * `[PDV.AGT]` R3 — Arma la carpeta del instalador del programa de la caja, la que Sistemas lleva a cada caja en una USB o
 * por la carpeta compartida (D5). Lo corre Sistemas UNA vez, en cualquier PC con internet:
 *
 *   node ops/cajas/agente/armar-instalador.js <carpeta-de-salida>
 *
 * La carpeta lleva `node.exe` (Node para Windows de 64 bits, la versión fija de abajo), el programa y los tres scripts.
 * `node.exe` se baja de nodejs.org y se compara contra la huella que publica nodejs.org para esa versión: si no coincide,
 * no se arma nada. Así la caja no necesita internet ni tener Node instalado.
 *
 * `--node-local` usa el `node.exe` de esta PC en lugar de bajarlo, sólo si es exactamente la misma versión, de Windows
 * y de 64 bits; su huella se compara igual contra la publicada.
 */
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { VERSION } = require('./agente-caja.js');

/** La versión de Node que lleva el instalador. Node 24 pide Windows 10 u 11 de 64 bits. */
const NODE = '24.14.1';
const BASE = `https://nodejs.org/dist/v${NODE}`;
const ARCHIVOS = ['agente-caja.js', 'instalar.ps1', 'iniciar.ps1', 'desinstalar.ps1', 'detener.ps1'];

/** La huella que nodejs.org publica para `nombre` en su SHASUMS256.txt, o `null` si no la trae. */
function huellaPublicada(shasums, nombre) {
  for (const linea of String(shasums).split(/\r?\n/)) {
    const m = linea.match(/^([0-9a-f]{64})\s+\*?(\S+)$/);
    if (m && m[2] === nombre) return m[1];
  }
  return null;
}

const huella = (buf) => crypto.createHash('sha256').update(buf).digest('hex');

/** `null` si `buf` es el archivo publicado; si no, el porqué. */
function revisarNode(buf, shasums) {
  const esperada = huellaPublicada(shasums, 'win-x64/node.exe');
  if (!esperada) return `nodejs.org no publica la huella de win-x64/node.exe para v${NODE}`;
  const real = huella(buf);
  return real === esperada ? null : `la huella de node.exe no coincide (esperada ${esperada}, bajada ${real})`;
}

async function bajar(url) {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`${url} contestó ${r.status}`);
  return Buffer.from(await r.arrayBuffer());
}

async function principal(argv) {
  const salida = argv.find((a) => !a.startsWith('--'));
  const local = argv.includes('--node-local');
  if (!salida) throw new Error('falta la carpeta de salida: node ops/cajas/agente/armar-instalador.js <carpeta>');
  if (fs.existsSync(salida) && fs.readdirSync(salida).length) throw new Error(`${salida} ya tiene archivos: usa una carpeta vacía`);

  const shasums = (await bajar(`${BASE}/SHASUMS256.txt`)).toString('utf8');
  let nodeExe;
  if (local) {
    if (process.platform !== 'win32' || process.arch !== 'x64' || process.version !== `v${NODE}`) {
      throw new Error(`--node-local pide Node v${NODE} de Windows x64; esta PC tiene ${process.version} ${process.platform}-${process.arch}`);
    }
    nodeExe = fs.readFileSync(process.execPath);
  } else {
    nodeExe = await bajar(`${BASE}/win-x64/node.exe`);
  }
  const mal = revisarNode(nodeExe, shasums);
  if (mal) throw new Error(mal);

  fs.mkdirSync(salida, { recursive: true });
  fs.writeFileSync(path.join(salida, 'node.exe'), nodeExe);
  for (const f of ARCHIVOS) fs.copyFileSync(path.join(__dirname, f), path.join(salida, f));
  fs.writeFileSync(
    path.join(salida, 'LEEME.txt'),
    [
      `Programa de la caja ${VERSION} (Node ${NODE}, huella ${huella(nodeExe)})`,
      '',
      'En la caja, en PowerShell (no ISE), desde esta carpeta:',
      '  powershell -ExecutionPolicy Bypass -File instalar.ps1 -Impresora 192.168.0.240',
      '',
      'No sabes la IP de la impresora:  ... instalar.ps1 -Buscar',
      'Volver a emparejar con la caja:  ... instalar.ps1 -Reemparejar',
      'Quitarlo:                        ... desinstalar.ps1',
      '',
      'Pide Windows 10 u 11 de 64 bits. Hecho para no pedir administrador (todavia no probado sin el).',
      '',
    ].join('\r\n'),
  );
  return { salida, version: VERSION, node: NODE, huella: huella(nodeExe) };
}

module.exports = { huellaPublicada, revisarNode, NODE };

if (require.main === module) {
  principal(process.argv.slice(2)).then(
    (r) => console.log(`Listo: ${r.salida} · programa ${r.version} · Node ${r.node} · node.exe ${r.huella}`),
    (e) => { console.error('No se armó: ' + e.message); process.exit(1); },
  );
}
