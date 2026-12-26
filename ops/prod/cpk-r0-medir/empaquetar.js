#!/usr/bin/env node
/**
 * `[CPK.0.2]` Empaqueta `medir.ts` —con `pg` y nada más— en UN archivo `.cjs` que corre con `node` pelón dentro de un
 * contenedor en `md`. Mismo esquema que `ops/prod/ensayo-autorizacion-kepler/empaquetar.js`. No lleva credenciales.
 *
 *   node ops/prod/cpk-r0-medir/empaquetar.js <salida.cjs>
 */
const path = require('node:path');
const esbuild = require('esbuild');

const salida = process.argv[2];
if (!salida) { console.error('Uso: node empaquetar.js <salida.cjs>'); process.exit(1); }

esbuild.build({
  entryPoints: [path.join(__dirname, 'medir.ts')],
  bundle: true,
  platform: 'node',
  target: 'node20',
  format: 'cjs',
  outfile: salida,
  external: ['pg-native'],
  logLevel: 'warning',
}).then(() => console.log(`ok → ${salida}`)).catch(() => process.exit(1));
