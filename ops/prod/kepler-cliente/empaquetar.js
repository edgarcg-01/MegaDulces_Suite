#!/usr/bin/env node
/**
 * `[CC.40]` Empaqueta un script de `ops/prod/kepler-cliente/` en UN `.cjs` que corre con `node` pelón en
 * un contenedor de `md`. No lleva credenciales. `@megadulces/platform-core` se resuelve a
 * `platform-core-minimo.ts` (sólo el folio y el cliente de Kepler); `pg` va dentro del paquete.
 *
 *   node ops/prod/kepler-cliente/empaquetar.js <entrada.ts> <salida.cjs>
 */
const path = require('node:path');
const esbuild = require('esbuild');
const [entrada, salida] = process.argv.slice(2);
if (!entrada || !salida) { console.error('Uso: node empaquetar.js <entrada.ts> <salida.cjs>'); process.exit(1); }
esbuild.build({
  entryPoints: [path.join(__dirname, entrada)],
  bundle: true,
  platform: 'node',
  target: 'node20',
  format: 'cjs',
  outfile: salida,
  logLevel: 'error',
  alias: { '@megadulces/platform-core': path.join(__dirname, 'platform-core-minimo.ts') },
  external: ['pg-native'],
}).then(() => console.log('empaquetado:', salida), (e) => { console.error(e.message); process.exit(1); });
